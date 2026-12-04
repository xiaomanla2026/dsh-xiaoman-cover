/**
 * DatasetPrep: turn a song (or your own recordings) into a dry-vocal training corpus.
 *
 *   song  : logic 6-stem -> lead vocal -> dereverb -> slice
 *   clean : dereverb -> slice
 *   slice : slice only (recordings already clean)
 *
 * Runs assets/sing/dataset.py in the background; progress lines are the same JSON events prepare.py emits.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export type DatasetMode = 'song' | 'clean' | 'slice';

export interface DatasetJob {
  id: string;
  state: 'running' | 'done' | 'failed';
  mode: DatasetMode;
  step: string;
  name?: string;
  index?: number;
  total?: number;
  segs: number;
  out: string;
  error?: string;
  startedAt: number;
  endedAt?: number;
  tail: string[];
}

export interface DatasetPlan {
  python: string;
  config: string;
  env: Record<string, string>;
}

export class DatasetPrep {
  private job: DatasetJob | null = null;
  private child: ChildProcess | null = null;

  constructor(private readonly opts: {
    script: string;
    plan: (out: string) => Promise<DatasetPlan>;
    defaultOut: () => string;
    statePath?: string;
  }) {
    // 记住上一次的任务：DSH 重启后还能知道语料在哪、能不能接着训
    if (!opts.statePath) return;
    try {
      const saved = JSON.parse(readFileSync(opts.statePath, 'utf8')) as DatasetJob;
      if (saved?.state === 'running') { saved.state = 'failed'; saved.error = '上次拆干声被打断了，重新点一次就行'; saved.endedAt = Date.now(); }
      this.job = saved;
    } catch { /* 没有存档就从空开始 */ }
  }

  private save(): void {
    const p = this.opts.statePath;
    if (!p || !this.job) return;
    try { writeFileSync(p, JSON.stringify(this.job)); } catch { /* 写不进去不影响处理 */ }
  }

  snapshot(): { job: DatasetJob | null } {
    return { job: this.job };
  }

  async start(input: { mode: DatasetMode; src: string | string[]; out?: string; minSec?: number; maxSec?: number; dereverb?: boolean }): Promise<DatasetJob> {
    if (this.job?.state === 'running') throw new Error('上一批还在处理，等它跑完再来');
    // 可以一次给几首歌（一行一个），也可以给文件夹；合并后一首首处理
    const srcs = (Array.isArray(input.src) ? input.src : [input.src]).map((x) => String(x ?? '').trim()).filter(Boolean);
    if (!srcs.length) throw new Error('先选至少一个音频文件或文件夹');
    for (const one of srcs) if (!existsSync(one)) throw new Error('找不到这个路径：' + one);
    const out = resolve(String(input.out ?? '').trim() || this.opts.defaultOut());
    const plan = await this.opts.plan(out);
    mkdirSync(out, { recursive: true });
    const job: DatasetJob = {
      id: randomUUID(), state: 'running', mode: input.mode, step: '准备', segs: 0, out, startedAt: Date.now(), tail: [],
    };
    this.job = job;
    this.save();
    const args = [this.opts.script, '--config', plan.config, '--mode', input.mode, '--out', out,
      '--min-sec', String(input.minSec ?? 2), '--max-sec', String(input.maxSec ?? 12),
      ...srcs.flatMap((one) => ['--src', one])];
    if (input.dereverb === false) args.push('--no-dereverb');
    const child = spawn(plan.python, args, { cwd: join(plan.config, '..'), env: { ...process.env, ...plan.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
    this.child = child;
    let buf = '';
    const onLine = (line: string) => {
      const t = line.trim();
      if (!t) return;
      let e: Record<string, unknown> | null = null;
      try { if (t.startsWith('{')) e = JSON.parse(t) as Record<string, unknown>; } catch { e = null; }
      if (!e) { job.tail = [...job.tail, t.slice(0, 200)].slice(-4); return; }
      const step = String(e.step ?? '');
      if (step === 'done') { job.state = 'done'; job.step = '完成'; job.segs = Number(e.segs ?? job.segs) || job.segs; job.endedAt = Date.now(); this.save(); return; }
      if (step === 'file') { job.index = Number(e.index) || job.index; job.total = Number(e.total) || job.total; job.name = String(e.name ?? ''); }
      if (step === 'slice' && e.state === 'done') job.segs += Number(e.segs ?? 0) || 0;
      const label = String(e.name ?? '');
      job.step = e.state === 'done' ? (step === 'file' ? '下一个' : '') : label || stepName(step);
      if (job.step === '') job.step = '切段';
    };
    const feed = (chunk: Buffer) => {
      buf += chunk.toString('utf8');
      let i = buf.indexOf('\n');
      while (i >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); i = buf.indexOf('\n'); }
    };
    child.stdout?.on('data', feed);
    child.stderr?.on('data', feed);
    child.on('error', (err) => { job.state = 'failed'; job.error = err.message; job.endedAt = Date.now(); });
    child.on('close', (codeNo) => {
      if (buf.trim()) onLine(buf);
      if (job.state === 'running') {
        job.state = codeNo === 0 ? 'done' : 'failed';
        job.error = codeNo === 0 ? undefined : (job.tail.slice(-1)[0] ?? ('退出码 ' + codeNo));
        job.endedAt = Date.now();
        job.step = codeNo === 0 ? '完成' : '失败';
      }
      this.child = null;
      this.save();
    });
    return job;
  }

  stop(): void {
    this.child?.kill();
    this.child = null;
    if (this.job?.state === 'running') { this.job.state = 'failed'; this.job.error = '已停止'; this.job.endedAt = Date.now(); this.save(); }
  }
}

function stepName(step: string): string {
  switch (step) {
    case 'scan': return '找文件';
    case 'separate': return '六轨分离';
    case 'karaoke': return '拆主唱';
    case 'dereverb': return '去混响';
    case 'slice': return '切段';
    default: return step || '处理中';
  }
}
