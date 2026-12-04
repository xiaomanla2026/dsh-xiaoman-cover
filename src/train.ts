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
      }
    } catch { /* no history file */ }
  }

  get active(): TrainJob | undefined {
    return this.jobs.find((j) => j.state === 'preparing' || j.state === 'training');
  }

  /** start a training task. The name is used for the exp directory and also as the model name. */
  start(input: { datasetDir: string; name?: string; epochs?: number; outDir?: string }): TrainJob {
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
    name = name.replace(/[^\w\u4e00-\u9fa5.-]+/g, '-');
    const job: TrainJob = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name,
      dataset,
      state: 'queued',
      label: '排队中',
      tail: [],
      dir: root ? join(resolve(root), name) : join(this.opts.svcDir, 'exp', name),
      startedAt: Date.now(),
      updatedAt: Date.now(),
    };
    job.baseline = this.ckptNames(job.dir);
    this.jobs.push(job);
    this.save();
    void this.run(job, input.epochs ?? 100);
    return job;
  }

  /** current status (for the tools and the page) */
  snapshot(): { jobs: TrainJob[] } {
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
  private async run(job: TrainJob, epochs: number): Promise<void> {
    try {
      while (this.running) await sleep(3000);
      this.running = true;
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
          const dst = join(i < cut ? trainDir : valDir, basename(src));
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
          expdir: `exp/${job.name}`,
          device: `'${this.opts.device?.() ?? 'cuda'}'`,
          infer_step: '25',
        });
        // epochs: the official template's epochs is 100000 (meaning run by steps); here use the user-given epochs
        cfg = cfg.replace(/^(\s*)epochs:.*$/m, `$1epochs: ${epochs}`);
        // validation/save interval: 5 steps for short training (guarantee a model comes out), scaled up for long training by epochs (validation itself takes tens of seconds per step; too dense and it's all validation)
        const iv = epochs >= 100 ? Math.max(50, Math.floor(epochs / 10)) : 5;
        cfg = cfg.replace(/^(\s*)interval_val:.*$/m, `$1interval_val: ${iv}`);
    // 和已经练好的 xiaoman63 同一套结构：插件自带模板是 1024/6 的小模型，尾音会发毛发噪，
    // 老的 3000 步模型是 2048/10。这里显式对齐，别再用模板默认值。
    cfg = cfg.replace(/^(\s*)n_chans:.*$/m, '$1n_chans: 2048');
    cfg = cfg.replace(/^(\s*)n_layers:.*$/m, '$1n_layers: 10');
    cfg = cfg.replace(/^(\s*)f0_extractor:.*$/m, "$1f0_extractor: 'fcpe'");
    cfg = cfg.replace(/^(\s*)batch_size:.*$/m, '$1batch_size: 30');
    cfg = cfg.replace(/^(\s*)lr:.*$/m, '$1lr: 0.0002');
    cfg = cfg.replace(/^(\s*)cache_all_data:.*$/m, '$1cache_all_data: false');
        writeFileSync(join(cfgDir, 'config.yaml'), cfg);
        // 3) preprocessing
        this.patch(job, { state: 'preparing', label: `预处理（${wavs.length} 段）` });
        const preLog = join(cfgDir, 'preprocess.log');
        const pre = await this.spawnLog(
          [join(svc, preScript), '-c', join(cfgDir, 'config.yaml')],
          preLog,
          job,
        );
        if (pre !== 0) throw new Error(`预处理失败（退出码 ${pre}），看 ${preLog}`);
        // 4) training
        // 先算出总步数，页面才能显示进度条和预计剩余
        const stepsPerEpoch = Math.max(1, Math.ceil(cut / 30));
        this.patch(job, { state: 'training', label: '训练中', step: 0, steps: stepsPerEpoch * epochs, trainStartedAt: Date.now() });
        const trainLog = join(cfgDir, 'train.log');
        const code = await this.spawnLog(
          [join(svc, 'train_reflow.py'), '-c', join(cfgDir, 'config.yaml')],
          trainLog,
          job,
        );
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
      }
    } catch (err) {
      this.patch(job, { state: 'failed', label: '没练成', reason: (err as Error).message.slice(-300) });
      this.running = false;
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
      const feed = (buf: Buffer) => {
        out.write(buf);
        buffer += buf.toString('utf8');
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
      child.stdout?.on('data', feed);
      child.stderr?.on('data', feed);
      // failing to write the log file (disk full/locked) must not crash the host, and training must stop
      out.on('error', (e) => {
        this.patch(job, { tail: ['日志写不进去：' + (e as Error).message] });
        try { child.kill(); } catch { /* already exited */ }
        finish(-3);
      });
      // training can take tens of minutes, but not forever: stop after 6 hours
      timer = setTimeout(() => {
        try { child.kill(); } catch { /* already exited */ }
        finish(-2);
      }, 6 * 3600_000);
      child.on('error', () => finish(-1));
      child.on('close', (code) => {
        if (buffer.trim()) feed(Buffer.from(buffer + '\n')); // don't lose the last half line
        this.child = null;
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
    const m = /(?:Epoch|epoch|step|Step)[^\d]*(\d+)/.exec(line);
    return m ? `训练中：${m[0].trim()}` : '训练中';
  }

  /** 用户取消训练：杀掉当前进程，页面标成已取消 */
  stop(): boolean {
    if (!this.child) return false;
    try { this.child.kill(); } catch { /* 已经退出 */ }
    const job = this.jobs[this.jobs.length - 1];
    if (job && (job.state === 'training' || job.state === 'preparing' || job.state === 'queued')) {
      this.patch(job, { state: 'failed', label: '已取消', reason: '你自己取消的' });
    }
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
