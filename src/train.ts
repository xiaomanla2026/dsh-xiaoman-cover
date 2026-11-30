/**
 * 训练页的后台：把干声变成她的音色模型。
 *
 * 走引擎目录里官方 DDSP-SVC 6.3 的两步：
 *   1) preprocess.py  切特征（内容向量、F0、音量）
 *   2) train_reflow.py 训练（RectifiedFlow）
 *
 * 数据放在 <引擎>/data/train/audio 与 data/val/audio；配置和产物在 <引擎>/exp/<名字>/。
 * 一次只训一个（显卡就一块），排队。
 */
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, link } from 'node:fs/promises';
import { basename, join } from 'node:path';

export type TrainState = 'queued' | 'preparing' | 'training' | 'done' | 'failed';

export interface TrainJob {
  id: string;
  name: string;
  dataset: string;
  state: TrainState;
  /** 当前阶段说明（预处理中 / 训练到第几步 / 完成） */
  label: string;
  /** 训练日志最后几行 */
  tail: string[];
  dir: string;
  startedAt: number;
  updatedAt: number;
  reason?: string;
  /** 开始训练时 exp 目录里已有的 model_*.pt（用来区分「这次练出来的」和旧模型） */
  baseline?: string[];
}

interface TrainerOptions {
  /** 跑训练的 python（学歌环境），动态取：手动模式用用户自己的，托管模式用插件的 */
  python: () => string;
  /** 引擎目录：里面要有 preprocess.py、train_reflow.py、configs/reflow.yaml、pretrain/ */
  svcDir: string;
  /** 训练用哪块设备：有显卡用 cuda（A 卡的 ROCm torch 也认这个），纯 CPU 机器用 cpu */
  device?: () => string;
  /** 状态变了通知（让 studio 的 status 能反映） */
  onChange: () => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 把一个目录里的 wav 收出来（不递归太深，两层够） */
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

/** 把模板 yaml 里几个键改掉（只改我们关心的，其余原样） */
function patchYaml(tpl: string, kv: Record<string, string>): string {
  let out = tpl;
  for (const [key, val] of Object.entries(kv)) {
    const re = new RegExp(`^(\\s*)${key}:.*$`, 'm');
    out = out.replace(re, `$1${key}: ${val}`);
  }
  return out;
}

export class Trainer {
  /** 练好了：把新模型交给宿主（一般用来把「她的声音」自动指过去） */
  onDone?: (ckpt: string) => void;
  jobs: TrainJob[] = [];
  private running = false;

  constructor(private readonly opts: TrainerOptions) {
    // 最后一次训练被重启打断：把卡在中间的任务标掉，别让页面永远显示「训练中」
    try {
      const raw = JSON.parse(readFileSync(join(opts.svcDir, 'train-jobs.json'), 'utf8')) as TrainJob[];
      if (Array.isArray(raw)) {
        this.jobs = raw.map((j) =>
          j.state === 'queued' || j.state === 'preparing' || j.state === 'training'
            ? { ...j, state: 'failed' as const, label: '上次训练被打断了' }
            : j,
        );
      }
    } catch { /* 没有历史文件 */ }
  }

  get active(): TrainJob | undefined {
    return this.jobs.find((j) => j.state === 'preparing' || j.state === 'training');
  }

  /** 起一个训练任务。名字用来建 exp 目录，也当模型名。 */
  start(input: { datasetDir: string; name?: string; epochs?: number }): TrainJob {
    const dataset = String(input.datasetDir ?? '').trim();
    if (!dataset) throw new Error('没给干声目录');
    if (!existsSync(dataset)) throw new Error(`目录不存在：${dataset}`);
    const name = (String(input.name ?? '').trim() || `voice-${new Date().toISOString().slice(5, 10).replace('-', '')}`).replace(/[^\w\u4e00-\u9fa5.-]+/g, '-');
    const job: TrainJob = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name,
      dataset,
      state: 'queued',
      label: '排队中',
      tail: [],
      dir: join(this.opts.svcDir, 'exp', name),
      startedAt: Date.now(),
      updatedAt: Date.now(),
    };
    job.baseline = this.ckptNames(job.dir);
    this.jobs.push(job);
    this.save();
    void this.run(job, input.epochs ?? 100);
    return job;
  }

  /** 当前状态（给工具和页面看） */
  snapshot(): { jobs: TrainJob[] } {
    return { jobs: this.jobs.slice(-10) };
  }

  private save(): void {
    try { writeFileSync(join(this.opts.svcDir, 'train-jobs.json'), JSON.stringify(this.jobs, null, 1)); } catch { /* 存不了不影响训练 */ }
  }

  private patch(job: TrainJob, p: Partial<TrainJob>): void {
    Object.assign(job, p, { updatedAt: Date.now() });
    this.save();
    this.opts.onChange();
  }

  /** 真的开始：备数据 → 写配置 → 预处理 → 训练 */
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
        // 预处理优先用我们的单进程版（官方版在 Windows 上 spawn 会踩 DotDict pickle 的坑）
        const preScript = existsSync(join(svc, 'preprocess_one.py')) ? 'preprocess_one.py' : 'preprocess.py';
        if (!existsSync(join(svc, preScript))) throw new Error('引擎里缺 preprocess.py / preprocess_one.py');
        // 1) 数据：train 90% / val 10%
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
            // 同盘用硬链接省空间；跨盘退回复制
            await link(src, dst).catch(() => copyFile(src, dst));
          } catch { /* 单个失败跳过 */ }
        }
        // 2) 配置
        const cfgDir = job.dir;
        mkdirSync(cfgDir, { recursive: true });
        const tpl = readFileSync(join(svc, 'configs/reflow.yaml'), 'utf8');
        // 数据、产物、设备、轮数都改掉；换声用学歌那套模型结构（与 svc 引擎一致）
        let cfg = patchYaml(tpl, {
          train_path: 'data/train',
          valid_path: 'data/val',
          expdir: `exp/${job.name}`,
          device: `'${this.opts.device?.() ?? 'cuda'}'`,
          infer_step: '25',
        });
        // 轮数：官方模板 epochs 是 100000（等于按步数跑），这里按用户给的轮数
        cfg = cfg.replace(/^(\s*)epochs:.*$/m, `$1epochs: ${epochs}`);
        // 验证/保存间隔：短训练 5 步（保证能出模型），长训练按轮数放大（验证本身每一步要几十秒，太密就全是验证）
        const iv = epochs >= 100 ? Math.max(50, Math.floor(epochs / 10)) : 5;
        cfg = cfg.replace(/^(\s*)interval_val:.*$/m, `$1interval_val: ${iv}`);
        writeFileSync(join(cfgDir, 'config.yaml'), cfg);
        // 3) 预处理
        this.patch(job, { state: 'preparing', label: `预处理（${wavs.length} 段）` });
        const preLog = join(cfgDir, 'preprocess.log');
        const pre = await this.spawnLog(
          [join(svc, preScript), '-c', join(cfgDir, 'config.yaml')],
          preLog,
          job,
        );
        if (pre !== 0) throw new Error(`预处理失败（退出码 ${pre}），看 ${preLog}`);
        // 4) 训练
        this.patch(job, { state: 'training', label: '训练中' });
        const trainLog = join(cfgDir, 'train.log');
        const code = await this.spawnLog(
          [join(svc, 'train_reflow.py'), '-c', join(cfgDir, 'config.yaml')],
          trainLog,
          job,
        );
        if (code !== 0) throw new Error(`训练进程退出（码 ${code}），看 ${trainLog}`);
        // 5) 收尾：最新 model_*.pt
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

  /** 跑一个 python 脚本，stdout/stderr 进日志文件，顺手更新进度尾巴 */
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
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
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
          this.patch(job, { tail, ...(job.state === 'training' ? { label: this.labelFromLog(done.at(-1) ?? '') } : {}) });
        }
      };
      child.stdout?.on('data', feed);
      child.stderr?.on('data', feed);
      // 日志文件写不进去（磁盘满/被占）不能把宿主带崩，训练也得停
      out.on('error', (e) => {
        this.patch(job, { tail: ['日志写不进去：' + (e as Error).message] });
        try { child.kill(); } catch { /* 已经退了 */ }
        finish(-3);
      });
      // 训练可以几十分钟，但别无限占着：6 小时没结束就停
      timer = setTimeout(() => {
        try { child.kill(); } catch { /* 已经退了 */ }
        finish(-2);
      }, 6 * 3600_000);
      child.on('error', () => finish(-1));
      child.on('close', (code) => {
        if (buffer.trim()) feed(Buffer.from(buffer + '\n')); // 最后半行别丢
        finish(code ?? -1);
      });
    });
  }

  /** 从一行日志里猜进度（训练时 logger 会打印 epoch/step） */
  private labelFromLog(line: string): string {
    const m = /(?:Epoch|epoch|step|Step)[^\d]*(\d+)/.exec(line);
    return m ? `训练中：${m[0].trim()}` : '训练中';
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
