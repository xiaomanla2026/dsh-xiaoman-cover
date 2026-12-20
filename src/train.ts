/**
 * Training page backend: turn dry vocals into her timbre model.
 *
 * Uses the two steps of official DDSP-SVC 6.3 in the engine directory:
 *   1) preprocess.py  extract features (content vectors, F0, volume)
 *   2) train_reflow.py training (RectifiedFlow)
 *
 * Data lives in <engine>/data/train/audio and data/val/audio; configs and outputs in <engine>/exp/<name>/.
 * Only one at a time (there is only one GPU), queued.
 */
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { sep as pathSep } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { PRETRAIN_PACKS } from './setup.js';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, link } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

export type TrainState = 'queued' | 'preparing' | 'training' | 'done' | 'failed';

export interface TrainJob {
  id: string;
  name: string;
  dataset: string;
  state: TrainState;
  /** current stage description (preprocessing / training step N / done) */
  label: string;
  /** last few lines of the training log */
  tail: string[];
  dir: string;
  startedAt: number;
  updatedAt: number;
  reason?: string;
  /** model_*.pt already in the exp directory when training starts (to tell "trained this time" from old models) */
  baseline?: string[];
  /** 训练进度：当前第几步 / 一共多少步 / 开始训练的时刻（页面据此算百分比和预计剩余） */
  step?: number;
  steps?: number;
  trainStartedAt?: number;
}

interface TrainerOptions {
  /** the python that runs training (learning environment), chosen dynamically: manual mode uses the user's own, managed mode uses the plugin's */
  python: () => string;
  /** engine directory: must contain preprocess.py, train_reflow.py, configs/reflow.yaml, pretrain/ */
  svcDir: string;
  /** which device training uses: cuda when there is a GPU (AMD's ROCm torch accepts this too), cpu on CPU-only machines */
  device?: () => string;
  /** chosen pretrain package id (structure must match it) */
  pretrainModel?: () => string;
  /** notify when status changes (so studio's status can reflect it) */
  onChange: () => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** collect wav files from a directory (don't recurse too deep; two levels are enough) */
function collectWav(dir: string, out: string[] = [], depth = 0): string[] {
  if (depth > 2 || !existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) collectWav(p, out, depth + 1);
    else if (/\.wav$/i.test(n)) out.push(p);
  }
  return out;
}

/** change a few keys in the template yaml (only the ones we care about, leave the rest as-is) */
function patchYaml(tpl: string, kv: Record<string, string>): string {
  let out = tpl;
  for (const [key, val] of Object.entries(kv)) {
    const re = new RegExp(`^(\\s*)${key}:.*$`, 'm');
    out = out.replace(re, `$1${key}: ${val}`);
  }
  return out;
}

export class Trainer {
  /** done: hand the new model to the host (usually used to point "her voice" at it automatically) */
  onDone?: (ckpt: string) => void;
  jobs: TrainJob[] = [];
  private running = false;
  /** 正在跑的训练/预处理进程，取消时用 */
  private child: ChildProcess | null = null;
  private activeJob: TrainJob | null = null;
  private cancelled = new Set<string>();

  constructor(private readonly opts: TrainerOptions) {
    // the last training was interrupted by a restart: mark the stuck task, so the page doesn't show "training" forever
    try {
      const raw = JSON.parse(readFileSync(join(opts.svcDir, 'train-jobs.json'), 'utf8')) as TrainJob[];
      if (Array.isArray(raw)) {
        this.jobs = raw.map((j) =>
          j.state === 'queued' || j.state === 'preparing' || j.state === 'training'
            ? { ...j, state: 'failed' as const, label: '上次训练被打断了' }
            : j,
        );
        // 不再凭「exp 里有 model_N.pt」就把所有失败/中断任务标成 done：那只是磁盘上的旧模型或另一包底模，
        // 会产生「被标已取消的任务又变成练好了」和覆盖正在训练的状态。只有正常退出码 0 才在 run() 里标 done。
      }
    } catch { /* no history file */ }
  }

  get active(): TrainJob | undefined {
    return this.jobs.find((j) => j.state === 'preparing' || j.state === 'training');
  }

  /** start a training task. The name is used for the exp directory and also as the model name. */
  start(input: { datasetDir: string; name?: string; epochs?: number; outDir?: string; f0Min?: number; f0Max?: number }): TrainJob {
    const dataset = String(input.datasetDir ?? '').trim();
    if (!dataset) throw new Error('没给干声目录');
    if (!existsSync(dataset)) throw new Error(`目录不存在：${dataset}`);
    // 训练目录默认在换声引擎的 exp/ 下；用户在页面上指定了保存位置就放到那里
    const root = String(input.outDir ?? '').trim();
    // 没起名就按序号排：voice-1、voice-2……
    // 已经存在的目录如果「还没练出模型」，就复用它——训练脚本会自动从最新 ckpt 续训
    let name = String(input.name ?? '').trim();
    if (!name) {
      const where = root ? resolve(root) : join(this.opts.svcDir, 'exp');
      let n = 1;
      for (;;) {
        const dir = join(where, `voice-${n}`);
        if (!existsSync(dir)) break;
        if (!this.ckptNames(dir).length) break;
        n += 1;
      }
      name = `voice-${n}`;
    }
    name = name.replace(/[^\w\u4e00-\u9fa5.-]+/g, '-').replace(/^\.+|\.+$/g, '');
    if (!name || name === '.' || name === '..' || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) throw new Error('模型名不合法（不能是 . / .. 或系统保留名）');
    const baseRoot = root ? resolve(root) : resolve(this.opts.svcDir, 'exp');
    const jobDir = resolve(baseRoot, name);
    if (!jobDir.startsWith(baseRoot + pathSep)) throw new Error('模型保存位置不合法');
    const job: TrainJob = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name,
      dataset,
      state: 'queued',
      label: '排队中',
      tail: [],
      dir: jobDir,
      startedAt: Date.now(),
      updatedAt: Date.now(),
    };
    job.baseline = this.ckptNames(job.dir);
    this.jobs.push(job);
    this.save();
    void this.run(job, input.epochs ?? 100, input.f0Min ?? 65, input.f0Max ?? 800);
    return job;
  }

  /** current status (for the tools and the page) */
  snapshot(): { jobs: TrainJob[] } {
    // 插件重启后，正在跑的训练会变成孤儿进程：本进程不再更新它，但 python 还在写日志。
    // 这里按日志文件的修改时间判断它是不是还活着，活着就恢复状态并把日志尾部补回来。
    for (const j of this.jobs) {
      const orphanCandidate = j.label === '上次训练被打断了' || j.label === '插件重启过，但训练进程还在跑';
      if (!orphanCandidate) continue;
      let newest = 0;
      let newestPath = '';
      for (const name of ['train.log', 'preprocess.log']) {
        const p = join(j.dir, name);
        try { const m = statSync(p).mtimeMs; if (m > newest) { newest = m; newestPath = p; } } catch { /* 还没写过 */ }
      }
      if (newest && Date.now() - newest <= 180000) {
        j.state = newestPath.endsWith('train.log') ? 'training' : 'preparing';
        j.label = '插件重启过，但训练进程还在跑';
        try { j.tail = readFileSync(newestPath, 'utf8').split(/\r?\n/).filter(Boolean).slice(-12); } catch { /* 读不到就算了 */ }
      } else if (j.state === 'training' || j.state === 'preparing') {
        // 日志已经超过 3 分钟没动：恢复成可重试的中断状态，不能永久卡在「还在跑」
        j.state = 'failed'; j.label = '上次训练被打断了'; j.reason = '插件重启过，训练进程已不在或已结束；要续训请重新开始';
      }
    }
    return { jobs: this.jobs.slice(-10) };
  }

  private save(): void {
    try { writeFileSync(join(this.opts.svcDir, 'train-jobs.json'), JSON.stringify(this.jobs, null, 1)); } catch { /* failing to save doesn't affect training */ }
  }

  private patch(job: TrainJob, p: Partial<TrainJob>): void {
    Object.assign(job, p, { updatedAt: Date.now() });
    this.save();
    this.opts.onChange();
  }

  /** really start: prepare data → write config → preprocess → train */
  private async run(job: TrainJob, epochs: number, f0Min: number, f0Max: number): Promise<void> {
    try {
      while (this.running) await sleep(3000);
      if (this.cancelled.has(job.id)) return;
      this.running = true;
      this.activeJob = job;
      this.patch(job, { state: 'preparing', label: '准备数据' });
      try {
        const svc = this.opts.svcDir;
        for (const f of ['train_reflow.py', 'configs/reflow.yaml']) {
          if (!existsSync(join(svc, f))) throw new Error(`引擎里缺 ${f}（先在一键准备里装换声引擎）`);
        }
        // use our single-process version of preprocessing first (the official one spawns on Windows and hits the DotDict pickle pit)
        const preScript = existsSync(join(svc, 'preprocess_one.py')) ? 'preprocess_one.py' : 'preprocess.py';
        if (!existsSync(join(svc, preScript))) throw new Error('引擎里缺 preprocess.py / preprocess_one.py');
        // 1) data: train 90% / val 10%
        const wavs = collectWav(job.dataset);
        if (wavs.length < 3) throw new Error(`干声只有 ${wavs.length} 个 wav，至少要 3 个`);
        const trainDir = join(svc, 'data', 'train', 'audio');
        const valDir = join(svc, 'data', 'val', 'audio');
        rmSync(join(svc, 'data', 'train'), { recursive: true, force: true });
        rmSync(join(svc, 'data', 'val'), { recursive: true, force: true });
        mkdirSync(trainDir, { recursive: true });
        mkdirSync(valDir, { recursive: true });
        const cut = Math.max(1, Math.floor(wavs.length * 0.9));
        for (let i = 0; i < wavs.length; i += 1) {
          const src = wavs[i]!;
          const dst = join(i < cut ? trainDir : valDir, `${String(i + 1).padStart(4, '0')}-${basename(src)}`);
          try {
            // hard link on the same disk to save space; fall back to copying across disks
            await link(src, dst).catch(() => copyFile(src, dst));
          } catch { /* skip individual failures */ }
        }
        // 2) config
        const cfgDir = job.dir;
        mkdirSync(cfgDir, { recursive: true });
        const tpl = readFileSync(join(svc, 'configs/reflow.yaml'), 'utf8');
        // change data, outputs, device and epochs; voice conversion uses the same model structure as song learning (consistent with the svc engine)
        let cfg = patchYaml(tpl, {
          train_path: 'data/train',
          valid_path: 'data/val',
          expdir: job.dir.replace(/\\/g, '/'),
          device: `'${this.opts.device?.() ?? 'cuda'}'`,
          infer_step: '25',
        });
        // epochs: the official template's epochs is 100000 (meaning run by steps); here use the user-given epochs
        cfg = cfg.replace(/^(\s*)epochs:.*$/m, `$1epochs: ${epochs}`);
        // validation/save interval: 5 steps for short training (guarantee a model comes out), scaled up for long training by epochs (validation itself takes tens of seconds per step; too dense and it's all validation)
        const iv = epochs >= 100 ? Math.max(50, Math.floor(epochs / 10)) : 5;
        cfg = cfg.replace(/^(\s*)interval_val:.*$/m, `$1interval_val: ${iv}`);
    // 结构必须跟选中的底模对得上，否则底模加载不进去（模板默认 1024/6 是没底模时代的小模型）
    const pack = PRETRAIN_PACKS.find((p) => p.id === (this.opts.pretrainModel?.() ?? '')) ?? PRETRAIN_PACKS[3]!;
    cfg = cfg.replace(/^(\s*)n_chans:.*$/m, `$1n_chans: ${pack.chans}`);
    cfg = cfg.replace(/^(\s*)n_layers:.*$/m, `$1n_layers: ${pack.layers}`);
    cfg = cfg.replace(/^(\s*)n_aux_chans:.*$/m, `$1n_aux_chans: ${pack.auxChans}`);
    cfg = cfg.replace(/^(\s*)n_aux_layers:.*$/m, `$1n_aux_layers: ${pack.auxLayers}`);
    // 底模起点：官方 load_model 会读 exp 里步数最大的 model_*.pt，把底模放成 model_0.pt 就是从它微调；
    // 没有底模就照旧从零训（几分钟语料从零训会出尾音噪音，装底模那步就是为这个）。
    const baseModel = join(svc, 'pretrain', `${pack.id}.pt`);
    const seed = join(cfgDir, 'model_0.pt');
    const seedPackFile = join(cfgDir, '.seed-pack');
    let oldPack = '';
    try { oldPack = readFileSync(seedPackFile, 'utf8').trim(); } catch { /* old job */ }
    if (existsSync(seed) && oldPack !== pack.id) {
      // 上一次选了别的底模包留下的 model_0.pt：结构/形状不同，不能拿 strict=False 硬加载
      rmSync(seed, { force: true });
    }
    if (existsSync(baseModel) && !existsSync(seed)) {
      try {
        await link(baseModel, seed).catch(() => copyFile(baseModel, seed));
        writeFileSync(seedPackFile, pack.id);
        job.baseline = [...(job.baseline ?? []), 'model_0.pt'];
      } catch { /* 没拷上就退回零训，不拦训练 */ }
    }
    cfg = cfg.replace(/^(\s*)f0_extractor:.*$/m, "$1f0_extractor: 'fcpe'");
    // 音高范围由用户定：普通女声 65–800 够用；有海豚音的语料要把上限提到 1300–1400
    cfg = cfg.replace(/^(\s*)f0_min:.*$/m, `$1f0_min: ${Math.round(f0Min)}`);
    cfg = cfg.replace(/^(\s*)f0_max:.*$/m, `$1f0_max: ${Math.round(f0Max)}`);
    // 大结构显存吃得多，小结构可以多塞一点；用户不用自己改这些
    const batch = pack.chans >= 2048 ? 30 : pack.chans >= 1024 ? 48 : 64;
    cfg = cfg.replace(/^(\s*)batch_size:.*$/m, `$1batch_size: ${batch}`);
    cfg = cfg.replace(/^(\s*)lr:.*$/m, '$1lr: 0.0002');
    cfg = cfg.replace(/^(\s*)cache_all_data:.*$/m, '$1cache_all_data: false');
        writeFileSync(join(cfgDir, 'config.yaml'), cfg);
        // Windows 的 Python 默认按 GBK 读文件；实验名带中文时读 config.yaml 会 UnicodeDecodeError。
        // 这里顺手把官方 load_config 的读取改成 UTF-8（幂等，改过就不再动）。
        try {
          const utilPath = join(svc, 'logger', 'utils.py');
          const src = readFileSync(utilPath, 'utf8');
          if (src.includes('open(path_config, "r")')) {
            writeFileSync(utilPath, src.replace('open(path_config, "r")', 'open(path_config, "r", encoding="utf-8")'));
          }
        } catch { /* 改不了也不拦训练 */ }
        // 官方 DDSP-SVC 6.3 的 fcpe 分支原来没把 f0_min/f0_max 传给 torchfcpe，页面设的音高范围等于没用。
        // 训练前幂等打补丁（只改我们生成的 engine/svc 目录里的官方源码副本）
        try {
          const vocPath = join(svc, 'ddsp', 'vocoder.py');
          const src = readFileSync(vocPath, 'utf8');
          const oldCall = 'f0 = self.fcpe(_audio, sr=self.sample_rate, decoder_mode="local_argmax", threshold=0.006)';
          const newCall = 'f0 = self.fcpe.infer(_audio, sr=self.sample_rate, f0_min=self.f0_min, f0_max=self.f0_max, decoder_mode="local_argmax", threshold=0.006)';
          if (src.includes(oldCall)) writeFileSync(vocPath, src.replace(oldCall, newCall));
        } catch { /* 改不了也不拦训练 */ }
        // 3) preprocessing
        this.patch(job, { state: 'preparing', label: `预处理（${wavs.length} 段）` });
        const preLog = join(cfgDir, 'preprocess.log');
        const pre = await this.spawnLog(
          [join(svc, preScript), '-c', join(cfgDir, 'config.yaml')],
          preLog,
          job,
        );
        if (this.cancelled.has(job.id)) return;
        if (pre !== 0) throw new Error(`预处理失败（退出码 ${pre}），看 ${preLog}`);
        // 4) training
        // 先算出总步数，页面才能显示进度条和预计剩余
        const stepsPerEpoch = Math.max(1, Math.ceil(cut / batch)); // actual batch size depends on model size (30/48/64)
        this.patch(job, { state: 'training', label: '训练中', step: 0, steps: stepsPerEpoch * epochs, trainStartedAt: Date.now() });
        const trainLog = join(cfgDir, 'train.log');
        const code = await this.spawnLog(
          [join(svc, 'train_reflow.py'), '-c', join(cfgDir, 'config.yaml')],
          trainLog,
          job,
        );
        if (this.cancelled.has(job.id)) return;
        if (code !== 0) throw new Error(`训练进程退出（码 ${code}），看 ${trainLog}`);
        // 5) wrap up: the latest model_*.pt
        const ckpt = this.latestCkpt(cfgDir, job.baseline);
        this.patch(job, {
          state: 'done',
          label: ckpt ? `练好了：${basename(ckpt)}` : '训练结束了，但没到保存点（模型没存）——把 epochs 调大（比如 300）再训一次',
        });
        if (ckpt) this.onDone?.(ckpt);
      } finally {
        this.running = false;
        if (this.activeJob === job) this.activeJob = null;
      }
    } catch (err) {
      if (!this.cancelled.has(job.id)) this.patch(job, { state: 'failed', label: '没练成', reason: (err as Error).message.slice(-300) });
      this.running = false;
      if (this.activeJob === job) this.activeJob = null;
    }
  }

  /** run a python script, stdout/stderr go to the log file, and update the progress tail along the way */
  private spawnLog(args: string[], logFile: string, job: TrainJob): Promise<number> {
    return new Promise((resolve) => {
      const out = createWriteStream(logFile, { flags: 'w' });
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (code: number): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        out.end();
        resolve(code);
      };
      const child = spawn(this.opts.python(), args, {
        cwd: this.opts.svcDir,
        // AMD ROCm：默认的卷积自动调优（MIOpen find）有时会报 elapsed <= 0 直接崩，改成 FAST 并禁用 find 缓存
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1', MIOPEN_FIND_MODE: 'FAST', MIOPEN_DEBUG_DISABLE_FIND_DB: '1' },
        windowsHide: true,
      });
      let buffer = '';
      const decoder = new StringDecoder('utf8');
      const feed = (buf: Buffer) => {
        out.write(buf);
        if (this.cancelled.has(job.id) || job.state === 'failed') return; // 已取消/已结束：晚到的子进程输出不能覆盖状态标签
        buffer += decoder.write(buf);
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        const done = lines.filter(Boolean);
        if (done.length) {
          const tail = [...job.tail, ...done].slice(-6);
          const last = done.at(-1) ?? '';
          if (job.state === 'training') {
            const p = this.parseStep(last);
            this.patch(job, { tail, label: this.labelFromLog(last), ...(p.step ? { step: p.step } : {}) });
          } else {
            this.patch(job, { tail });
          }
        }
      };
      this.child = child;
      const killTree = () => { try { if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else child.kill(); } catch { try { child.kill(); } catch { /* gone */ } } };
      child.stdout?.on('data', feed);
      child.stderr?.on('data', feed);
      // failing to write the log file (disk full/locked) must not crash the host, and training must stop
      out.on('error', (e) => {
        this.patch(job, { tail: ['日志写不进去：' + (e as Error).message] });
        killTree();
        finish(-3);
      });
      // training can take tens of minutes, but not forever: stop after 6 hours
      timer = setTimeout(() => {
        killTree();
        finish(-2);
      }, 6 * 3600_000);
      child.on('error', () => finish(-1));
      child.on('close', (code) => {
        const rest = decoder.end();
        if (rest) buffer += rest;
        if (buffer.trim()) { out.write(buffer + '\n'); buffer = ''; } // don't lose the last half line
        if (this.child === child) this.child = null;
        finish(code ?? -1);
      });
    });
  }

  /** guess progress from a log line (the logger prints epoch/step during training) */
  /** 日志里 `epoch: 12 | 1/ 2 | ... | step: 45`，取末尾的 step */
  private parseStep(line: string): { step?: number } {
    const m = /step[:\s]+(\d+)/i.exec(line);
    return m ? { step: Number(m[1]) } : {};
  }

  private labelFromLog(line: string): string {
    const m = /step[:\s]+(\d+)/i.exec(line) ?? /epoch[^\d]*(\d+)/i.exec(line);
    return m ? `训练中：${m[0].trim()}` : '训练中';
  }

  /** 用户取消训练：杀掉当前进程，页面标成已取消 */
  stop(): boolean {
    const job = this.activeJob ?? this.active;
    if (!job) return false;
    this.cancelled.add(job.id);
    const child = this.child;
    if (child) {
      try {
        if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        else child.kill();
      } catch { try { child.kill(); } catch { /* 已经退出 */ } }
    }
    this.patch(job, { state: 'failed', label: '已取消', reason: '你自己取消的' });
    return true;
  }

  private ckptNames(dir: string): string[] {
    try { return readdirSync(dir).filter((n) => /^model_\d+\.pt$/.test(n)); } catch { return []; }
  }

  private latestCkpt(dir: string, baseline: string[] = []): string | null {
    try {
      const files = readdirSync(dir).filter((n) => /^model_\d+\.pt$/.test(n) && !baseline.includes(n));
      if (!files.length) return null;
      files.sort((a, b) => parseInt(a.slice(6), 10) - parseInt(b.slice(6), 10));
      return join(dir, files.at(-1)!);
    } catch { return null; }
  }
}
