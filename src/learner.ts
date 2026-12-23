/**
 * Song learning: one song at a time (there is only one GPU), the rest queue up.
 * One song = fetch audio from Bilibili → run assets/sing/prepare.py (separation, vocal extraction, dereverb, lyrics alignment, pitch correction, key detection, quality check, voice conversion to her voice, mixing)
 * → song.json and mix.mp3 appear in <library>/<BV>-p<part>/, and the song is in the library.
 * prepare.py prints one JSON line per finished step; progress and the step name are forwarded to the page verbatim. If learning fails (quality check fails), prepare.py states the reason, shown to the user verbatim.
 *
 * Learns locally by default; if remote (user@host:port) is filled in settings, send the audio over to learn on that machine, then fetch the song package back.
 */

import { cleanTitle } from './library';
import { downloadYoutube } from './youtube';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, copyFileSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { constants, setPriority, tmpdir, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Bili } from './bili';

export type JobState = 'queued' | 'running' | 'done' | 'failed';

/** M4-1（2026-12-20）：学歌任务里每个节点（阶段）的运行态 */
export type JobNodeState = 'waiting' | 'running' | 'done' | 'cached' | 'skipped' | 'failed';
export interface JobNode {
  id: string;
  state: JobNodeState;
  /** 该节点耗时（秒；run_pipeline 的 done 事件给出） */
  sec?: number;
  /** 失败原因（失败节点才有） */
  reason?: string;
}

export interface Job {
  /** 2026-12-24：任务来源（QQ 群/私聊点歌时由点歌插件写入 job.origin）；普通学歌没有。桌面主页据此提示「哪个群递交的、要翻唱哪首歌」 */
  origin?: { via?: string; groupId?: string; groupName?: string; userId?: string; nick?: string };
  /** 2026-12-22：任务类型；缺省=学歌，'resing'=修音页的整首重唱（后台任务） */
  kind?: string;
  /** resing 任务（kind='resing'）：真正对应的歌曲 id（任务 id 是 resing::<歌曲id>） */
  songId?: string;
  id: string;
  bvid: string;
  page: number;
  /** learn from a local file (absolute path); absent = learn from Bilibili */
  file?: string;
  /** learn from YouTube: video id (youtube.com/watch?v=<id>) */
  ytId?: string;
  title: string;
  artist: string;
  who: string;
  cover: string;
  state: JobState;
  /** the step being done (display name) */
  label: string;
  /** 0..1 */
  progress: number;
  reason?: string;
  /** 2026-12-23 Batch 52：多人/双人合唱提示（拆主唱没分干净）→ 任务卡显示完整建议 */
  warning?: string;
  /** play it right away once learned */
  autoplay: boolean;
  /** which DSH session asked for it: when done (or failed), tell her in that session */
  session?: string;
  /** relearn even if already learned (older songs didn't keep the stems the pitch page needs) */
  relearn?: boolean;
  queuedAt: number;
  startedAt?: number;
  endedAt?: number;
  /** M4-1：本次学歌每个节点的运行态（按执行链顺序） */
  nodes?: JobNode[];
  /** M4-2：单节点重跑任务——对哪首歌、从哪个节点起重算（该节点+下游，上游用缓存） */
  rerun?: { songId: string; step: string };
}

export interface LearnRequest {
  /** learn from Bilibili: BV number */
  bvid?: string;
  /** learn from a local file: absolute path (wav/mp3/flac/m4a all work; ffmpeg converts to one format) */
  file?: string;
  /** learn from YouTube: video id */
  ytId?: string;
  page?: number;
  title: string;
  artist?: string;
  autoplay?: boolean;
  session?: string;
  relearn?: boolean;
}

export interface LearnerOptions {
  /** learned songs go here (library directory) */
  songsDir: string;
  /** keep recent learning records */
  stateFile: string;
  /** assets/sing/prepare.py */
  script: string;
  maxSec(): number;
  /** what's still missing for learning (environment not installed, models not downloaded, no voice...); null = can learn */
  check(): Promise<string | null>;
  /** 缺什么（分类列出来；学歌前只自动补模型，不自动装 5GB 环境） */
  needs?(): Promise<Array<{ kind: string; name: string }>>;
  /** 一键准备：补齐环境/模型 */
  prepare?(): Promise<void>;
  /** what to run to learn this one: recipe mode generates the config on the fly and writes it into out; manual mode uses the Python and sing.json from settings */
  /** 2026-12-20：opts.lyricsOnly=true 表示只是后台补歌词，不需要换声桥/引擎（否则学完补歌词会误把桥重新拉起来一直不关） */
  plan(out: string, opts?: { lyricsOnly?: boolean }): Promise<Plan>;
  /** 2026-12-20 #12：单节点重跑只要「运行这首歌的 python + 环境」（从歌曲自己的 recipe.json 读，不按当前设置 buildConfig、不改 recipe.json）；没有时退回 plan() */
  rerunRuntime?(songDir: string): Promise<{ python: string; env: NodeJS.ProcessEnv }>;
  onChange(): void;
  /** 2026-12-20：所有学歌/重跑任务都结束（队列也空了）时回调——用来收掉按需拉起的换声桥 */
  onIdle?(): void;
}

export interface Plan {
  python: string;
  config: string;
  /** null = auto key detection */
  key: number | null;
  /** learn on another machine: user@host:port; empty = local */
  remote: string;
  env: NodeJS.ProcessEnv;
  /** which recipe was used (recorded in the learning record) */
  recipe: string;
}

/** name and progress share of each step (based on measured time: separation 15, vocal extraction 30, dereverb 13, lyrics 36, pitch correction 30, voice conversion 13, analysis 2, mixing 6 seconds) */
const STEPS: Array<{ step: string; label: string; weight: number }> = [
  { step: 'download', label: '去 B 站取这首歌', weight: 3 },
  { step: 'separate', label: '把人声和伴奏分开', weight: 11 },
  { step: 'karaoke', label: '找出主唱', weight: 21 },
  { step: 'dereverb', label: '擦干净人声', weight: 9 },
  { step: 'gate', label: '确认是一首歌', weight: 1 },
  { step: 'pitch', label: '听准每个音', weight: 20 },
  { step: 'key', label: '找适合她的调', weight: 1 },
  { step: 'quality', label: '检查学得好不好', weight: 1 },
  { step: 'convert', label: '换成她的声音', weight: 9 },
  { step: 'analyze', label: '找节拍', weight: 1 },
  { step: 'mix', label: '混音', weight: 4 },
  // 2026-11-30 21:30: lyrics moved to the end — once mixing is done the result is complete; lyrics only affect the word PV inside the plugin page
  { step: 'lyrics', label: '对歌词（成品已出来）', weight: 4 },
];
const TOTAL = STEPS.reduce((s, x) => s + x.weight, 0);

/** 取歌这一步按来源显示：本地文件 / YouTube / B 站（默认）。 */
export function fetchStepLabel(job?: { file?: string; ytId?: string }): string {
  if (job?.file) return '读取本地音源';
  if (job?.ytId) return '去 YouTube 取这首歌';
  return STEPS[0].label;
}
const LEARN_TIMEOUT_MS = 25 * 60_000;

/** 2026-12-03: PolarFormer+PoPE once grew to 44 GB and froze Windows; never let a learn child do that again. Cap at 60% of physical RAM, clamped to 6-24 GB. */
function learnMemLimitMb(): number {
  const totalMb = Math.round(totalmem() / (1024 * 1024));
  return Math.max(6 * 1024, Math.min(24 * 1024, Math.round(totalMb * 0.6)));
}

function watchMemory(child: ChildProcess, onOver: (mb: number) => void): () => void {
  if (process.platform !== 'win32' || !child.pid) return () => {};
  const pid = String(child.pid);
  const timer = setInterval(() => {
    const ps = spawn('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let buf = '';
    ps.stdout?.setEncoding('utf8').on('data', (c: string) => { buf += c; });
    ps.on('error', () => {});
    ps.on('close', () => {
      const m = /"([0-9,]+) K"/.exec(buf);
      const mb = m ? Number(m[1].replace(/,/g, '')) / 1024 : 0;
      if (mb >= learnMemLimitMb()) onOver(mb);
    });
  }, 10_000);
  return () => clearInterval(timer);
}

/** stop a learning process: on Windows child.kill() only kills python itself, and the ffmpeg / msst child processes stay in the background eating the GPU for nothing; only taskkill /T uproots them. */
function killTree(child: ChildProcess): void {
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      return;
    }
    child.kill();
  } catch {
    child.kill();
  }
}
const KEEP_FINISHED = 30;

/** one line of prepare.py → overall progress and the next step's name; unknown lines return null */
export function stepProgress(line: { step?: string; state?: string }, job?: { file?: string; ytId?: string }): { progress: number; label: string } | null {
  const at = STEPS.findIndex((s) => s.step === line.step);
  if (at < 0 || !line.state) return null;
  const passed = STEPS.slice(0, at).reduce((sum, s) => sum + s.weight, 0);
  const finished = line.state === 'done' || line.state === 'cached' || line.state === 'skipped' || line.state === 'report';
  return {
    progress: (passed + (finished ? STEPS[at].weight : STEPS[at].weight * 0.15)) / TOTAL,
    label: finished ? STEPS[at + 1]?.label ?? '收尾' : (at === 0 ? fetchStepLabel(job) : STEPS[at].label),
  };
}

/** 2026-12-20：学歌分步缓存（work/）默认保留策略：最近 3 首，总占用上限 5GB。 */
/** 2026-12-22（哥哥）：中间产物只保留最新 1 首的完整版（供不满意时修音/单节点重跑）；更早的歌只留成品、歌词、封面、伴奏、干声（见 slimOldSongs）。 */
export const WORK_CACHE_KEEP = 1;
export const WORK_CACHE_MAX_BYTES = 5 * 1024 ** 3;

/** 单个文件或目录的字节数（不跟着 junction/符号链接跑，读不到算 0）。 */
function pathBytes(p: string): number {
  try {
    const st = statSync(p);
    return st.isFile() ? st.size : dirBytes(p);
  } catch { return 0; }
}

/** 2026-12-22：“学成时间”用于排序最新一首——优先用成品 mix.* 的 mtime；补歌词只会改 song.json，不该因此把旧歌当成最新。 */
function learnedAtMs(songsDir: string, id: string, workDir: string): number {
  for (const name of ['mix.flac', 'mix.mp3', 'mix.wav', 'mix.m4a']) {
    try { const st = statSync(join(songsDir, id, name)); if (st.isFile()) return st.mtimeMs; } catch { /* 没有这个格式 */ }
  }
  try { return statSync(join(songsDir, id, 'song.json')).mtimeMs; } catch { try { return statSync(workDir).mtimeMs; } catch { return 0; } }
}

function dirBytes(dir: string): number {
  let total = 0;
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) total += dirBytes(p);
      else { try { total += statSync(p).size; } catch { /* 读不到大小就算了 */ } }
    }
  } catch { /* 目录不在就算了 */ }
  return total;
}

export interface WorkCacheStats { bytes: number; count: number; limitBytes: number; keep: number; songs: Array<{ id: string; bytes: number }> }

/** 学歌分步缓存（work/）的占用：给设置页「学歌分步缓存」显示用（2026-12-20）。 */
export function workCacheStats(songsDir: string): WorkCacheStats {
  const songs: Array<{ id: string; bytes: number }> = [];
  let names: string[] = [];
  try { names = readdirSync(songsDir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name); } catch { /* 没目录 */ }
  for (const id of names) {
    const work = join(songsDir, id, 'work');
    if (!existsSync(work)) continue;
    songs.push({ id, bytes: dirBytes(work) });
  }
  songs.sort((a, b) => b.bytes - a.bytes);
  return { bytes: songs.reduce((n, s) => n + s.bytes, 0), count: songs.length, limitBytes: WORK_CACHE_MAX_BYTES, keep: WORK_CACHE_KEEP, songs };
}

/** 一键清理全部学歌分步缓存（2026-12-20）：不删歌曲/成品，只删各首歌目录下的 work/；正在学/重跑的歌保护。 */
export function clearWorkCache(songsDir: string, protect: string[] = []): { freedBytes: number; removed: string[] } {
  const guarded = new Set(protect);
  const removed: string[] = [];
  let freedBytes = 0;
  let names: string[] = [];
  try { names = readdirSync(songsDir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name); } catch { return { freedBytes, removed }; }
  for (const id of names) {
    if (guarded.has(id)) continue;
    const work = join(songsDir, id, 'work');
    if (!existsSync(work)) continue;
    const bytes = dirBytes(work);
    try { rmSync(work, { recursive: true, force: true }); removed.push(id); freedBytes += bytes; } catch { /* 清不掉就算了 */ }
  }
  return { freedBytes, removed };
}

/**
 * M4-2（2026-12-20）：学完保留分步缓存（歌曲目录里的 work/），按「最近 keep 首 + 总容量上限 maxBytes」自动清：
 * 从最新到最旧挑要留的，超出数量或容量上限的更旧 work 删掉；排队/正在重跑的歌受保护不动。返回被清掉缓存的歌曲 id。
 */
export function pruneWorkCache(songsDir: string, keep = WORK_CACHE_KEEP, protect: string[] = [], maxBytes = WORK_CACHE_MAX_BYTES): string[] {
  const removed: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(songsDir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name);
  } catch { return removed; }
  const guarded = new Set(protect);
  const withWork: Array<{ id: string; mtime: number; bytes: number }> = [];
  for (const id of names) {
    const work = join(songsDir, id, 'work');
    if (!existsSync(work)) continue;
    const dir = join(songsDir, id);
    // 2026-12-22：只有成品歌（有 song.json 或 mix.*）才参与“最新 keep 首”的保留；取消/失败留下的半成品目录的 work 直接清掉（否则会顶掉成品歌的名额）
    const isSong = existsSync(join(dir, 'song.json')) || ['mix.flac', 'mix.mp3', 'mix.wav', 'mix.m4a'].some((n) => existsSync(join(dir, n)));
    if (!isSong) {
      if (!guarded.has(id)) { try { rmSync(work, { recursive: true, force: true }); removed.push(id); } catch { /* 删不掉就留着 */ } }
      continue;
    }
    withWork.push({ id, mtime: learnedAtMs(songsDir, id, work), bytes: dirBytes(work) });
  }
  withWork.sort((a, b) => b.mtime - a.mtime);
  let keptCount = 0;
  let keptBytes = 0;
  for (const item of withWork) {
    // 排队/正在重跑的歌不能被清掉 work（清掉轮到它时就失败）
    if (guarded.has(item.id)) { keptCount++; keptBytes += item.bytes; continue; }
    // 最新的一首即使超过上限也留着（刚学完的总不能立刻清掉）；其余按「数量 ≤ keep 且累计 ≤ maxBytes」保留
    const fits = keptCount < keep && (keptCount === 0 || keptBytes + item.bytes <= maxBytes);
    if (fits) { keptCount++; keptBytes += item.bytes; continue; }
    try { rmSync(join(songsDir, item.id, 'work'), { recursive: true, force: true }); removed.push(item.id); } catch { /* 清不掉就算了 */ }
  }
  return removed;
}

/** 2026-12-22（哥哥）：旧歌瘦身时 edit/ 里只留这两样：伴奏 inst.mp3、干声 dry.flac（原文件不转码：无损仍无损、MP3 仍 MP3）。 */
export const EDIT_KEEP_WHEN_SLIMMED = ['inst.mp3', 'dry.flac'];

export interface SlimOldSongsResult {
  freedBytes: number;
  slimmed: Array<{ id: string; freedBytes: number; removed: string[] }>;
}

/**
 * 2026-12-22（哥哥）：中间产物只保留最新 keep(=1) 首的完整版（work/ + edit/ 全部，供修音和单节点重跑）；
 * 更早的成品歌：删掉 work/ 和 edit/ 里除“伴奏 inst.mp3、干声 dry.flac”之外的文件（频谱 png、orig/vocals/lead/back mp3、plan/raw npy、edit.json 等）；
 * 顶层只留原来的成品（mix.* 原格式）、歌词/元数据（song.json、recipe.json、workflow-run.json）、封面（cover.*）、原曲（original.*）——这些都是小文件，不动。
 * 排序按成品 mix.* 的 mtime（learnedAtMs）降序；protect 里的歌（正在学/排队/正在重跑）一律不动；没有成品/元数据的半成品目录不动。
 */
export function slimOldSongs(songsDir: string, keep = WORK_CACHE_KEEP, protect: string[] = []): SlimOldSongsResult {
  const out: SlimOldSongsResult = { freedBytes: 0, slimmed: [] };
  const guarded = new Set(protect);
  let names: string[] = [];
  try { names = readdirSync(songsDir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name); } catch { return out; }
  const songs: Array<{ id: string; mtime: number }> = [];
  for (const id of names) {
    const dir = join(songsDir, id);
    const hasSong = existsSync(join(dir, 'song.json'));
    const hasMix = ['mix.flac', 'mix.mp3', 'mix.wav', 'mix.m4a'].some((n) => existsSync(join(dir, n)));
    if (!hasSong && !hasMix) continue;
    songs.push({ id, mtime: learnedAtMs(songsDir, id, join(dir, 'work')) });
  }
  songs.sort((a, b) => b.mtime - a.mtime);
  const keepEdit = new Set(EDIT_KEEP_WHEN_SLIMMED);
  let kept = 0;
  for (const item of songs) {
    if (guarded.has(item.id)) continue; // 正在学/排队/重跑的歌不动
    if (kept < keep) { kept++; continue; } // 最新的 keep 首保持完整
    const dir = join(songsDir, item.id);
    const removed: string[] = [];
    let freed = 0;
    const edit = join(dir, 'edit');
    if (existsSync(edit)) {
      let entries: Array<{ name: string; isFile(): boolean }> = [];
      try { entries = readdirSync(edit, { withFileTypes: true }); } catch { entries = []; }
      for (const e of entries) {
        if (e.isFile() && keepEdit.has(e.name)) continue; // 只留伴奏和干声
        const target = join(edit, e.name);
        const bytes = pathBytes(target);
        try { rmSync(target, { recursive: true, force: true }); removed.push('edit/' + e.name); freed += bytes; } catch { /* 删不掉就留着 */ }
      }
    }
    const work = join(dir, 'work');
    if (existsSync(work)) {
      const bytes = dirBytes(work);
      try { rmSync(work, { recursive: true, force: true }); removed.push('work/'); freed += bytes; } catch { /* 删不掉就留着 */ }
    }
    if (removed.length) { out.slimmed.push({ id: item.id, freedBytes: freed, removed }); out.freedBytes += freed; }
  }
  return out;
}

type JobLine = { step?: string; state?: string; reason?: string; sec?: number; steps?: unknown };

/**
 * M4-1：把 prepare.py 的一行事件并进节点表（纯函数，任务页/工作流页依赖它的结果）。
 *  - chain start：初始化链上所有节点为 waiting；
 *  - 某节点的 start → running；done/cached/skipped → 终态（带 sec 就记下）；
 *  - failed → failed + reason；error failed → 归因到文本里的 stage（或当前 running 的节点）。
 * 其它行（log/report/warning、或不是链上节点的事件）原样返回同一个数组。
 */
export function applyJobEvent(nodes: JobNode[] | undefined, line: JobLine): JobNode[] | undefined {
  const step = line.step; const state = line.state;
  if (step === 'chain' && state === 'start' && Array.isArray(line.steps)) {
    const ids = line.steps.filter((x): x is string => typeof x === 'string' && x.length > 0);
    if (ids.length) return ids.map((id) => ({ id, state: 'waiting' as const }));
  }
  if (!nodes || !step || !state) return nodes;
  if ((state === 'start' || state === 'done' || state === 'cached' || state === 'skipped' || state === 'failed') && nodes.some((n) => n.id === step)) {
    return nodes.map((n) => {
      if (n.id !== step) return n;
      if (state === 'start') { const c = { ...n }; delete c.sec; delete c.reason; return { ...c, state: 'running' as const }; }
      if (state === 'failed') return { ...n, state: 'failed' as const, reason: String(line.reason ?? '').slice(0, 300) };
      return { ...n, state: state as JobNodeState, ...(typeof line.sec === 'number' ? { sec: line.sec } : {}) };
    });
  }
  if (step === 'error' && state === 'failed') {
    const reason = String(line.reason ?? '').slice(0, 300);
    const m = /stage\s+(\w+)\s+失败/.exec(reason);
    const target = (m && nodes.some((n) => n.id === m[1])) ? m[1] : nodes.find((n) => n.state === 'running')?.id;
    if (!target) return nodes;
    return nodes.map((n) => n.id === target ? { ...n, state: 'failed' as const, reason: n.reason || reason } : n);
  }
  return nodes;
}

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let tail = '';
    child.stderr.setEncoding('utf8').on('data', (c: string) => { tail = (tail + c).slice(-300); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${command} 失败（${code}）：${tail.trim().slice(-200)}`))));
  });
}

export class Learner {
  jobs: Job[] = [];
  /** notification when one song finishes or fails (the AI tools use it to tell the session that asked) */
  readonly ended = new Set<(job: Job) => void>();
  private stopRunning: (() => void) | null = null;
  private busy = false;

  constructor(private readonly bili: Bili, private readonly options: LearnerOptions) {
    mkdirSync(options.songsDir, { recursive: true });
    try {
      const saved = JSON.parse(readFileSync(options.stateFile, 'utf8')) as Job[];
      // 2026-12-03: do NOT re-queue unfinished jobs. A crash/OOM loop used to restart itself on every DSH launch and freeze Windows again.
      this.jobs = saved.map((j) => (j.state === 'running' ? { ...j, state: 'failed' as const, label: '上次没跑完', reason: '上次学歌被中断（重启或崩溃），没有自动续跑；点「重学」再来一次' } : j));
    } catch { /* first run */ }
    void this.next();
  }


  private save(): void {
    try { writeFileSync(this.options.stateFile, JSON.stringify(this.jobs, null, 1)); } catch { /* failing to save doesn't affect learning */ }
    this.options.onChange();
  }

  private patch(job: Job, p: Partial<Job>): void {
    // progress only moves forward: after lyrics moved to the end, mix's 0.99 would be pushed back by lyrics' 0.96
    if (typeof p.progress === 'number' && typeof job.progress === 'number') {
      p = { ...p, progress: Math.max(job.progress, p.progress) };
    }
    Object.assign(job, p);
    this.save();
  }

  learn(req: LearnRequest): Job {
    const page = Math.max(1, Math.floor(req.page ?? 1));
    // 2026-11-29 fork: support learning from local files (file gives an absolute path), id slugged from the file name
    const file = req.file
      ? String(req.file).trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim()
      : '';
    const slug = file ? file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').replace(/[^\w\u4e00-\u9fa5-]+/g, '-').slice(0, 48) || '本地歌曲' : '';
    let id = file ? `local-${slug}` : `${req.bvid ?? ''}-p${page}`;
    // 不同目录的同名本地文件不能共用一个 id（会误判「已学过」/吞任务）：已有同名歌但来源不同就加路径短哈希
    if (file) {
      const abs = resolve(file);
      let existingSrc = '';
      try { existingSrc = String(JSON.parse(readFileSync(join(this.options.songsDir, id, 'song.json'), 'utf8')).source ?? ''); } catch { /* 还没有这首歌 */ }
      const clash = this.jobs.some((j) => j.id === id && j.file && resolve(j.file) !== abs)
        || (!!existingSrc && resolve(existingSrc) !== abs);
      if (clash) id = `local-${slug}-${createHash('sha1').update(abs.toLowerCase()).digest('hex').slice(0, 8)}`;
    }
    const active = this.jobs.find((j) => j.id === id && (j.state === 'queued' || j.state === 'running'));
    if (active) {
      if (req.autoplay) active.autoplay = true;
      if (req.session) active.session = req.session;
      return active;
    }
    this.jobs = this.jobs.filter((j) => j.id !== id);
    const job: Job = {
      id, bvid: req.bvid ?? '', page, ...(file ? { file } : {}), title: cleanTitle((req.title ?? '').trim()).slice(0, 60) || (file ? slug : req.bvid ?? ''), artist: (req.artist ?? '').trim().slice(0, 40), who: '', cover: '',
      state: 'queued', label: '排队中', progress: 0, autoplay: req.autoplay ?? true, ...(req.session ? { session: req.session } : {}), ...(req.relearn ? { relearn: true } : {}), queuedAt: Date.now(),
    };
    this.jobs.push(job);
    const finished = this.jobs.filter((j) => j.state === 'done' || j.state === 'failed');
    if (finished.length > KEEP_FINISHED) {
      const drop = new Set(finished.slice(0, finished.length - KEEP_FINISHED));
      this.jobs = this.jobs.filter((j) => !drop.has(j));
    }
    this.save();
    void this.next();
    return job;
  }

  /**
   * M4-2：单节点重跑——对刚学完、保留了分步缓存的歌，从指定节点起重新算（该节点 + 下游，上游用缓存）。
   * 生成一个普通学歌任务（id 用歌曲 id，替换掉它旧的已完成记录），进入同一条队列；
   * 重跑沿用这首歌当时保存的 recipe.json，不改它的配方。
   */
  rerun(songId: string, step: string): Job {
    const id = String(songId ?? '').trim();
    const sid = String(step ?? '').trim();
    if (!id || /[\\/]|\.\./.test(id)) throw new Error('歌曲 id 不合法');
    if (!sid) throw new Error('要指定重跑哪个节点');
    const dir = join(this.options.songsDir, id);
    const songFile = join(dir, 'song.json');
    if (!existsSync(songFile)) throw new Error('这首歌不存在或还没学完，不能重跑节点');
    if (!existsSync(join(dir, 'work'))) throw new Error('这首歌没有保留分步缓存（以前学的歌、或缓存已清理），不能单独重跑节点；整首重学一次就会保留缓存');
    if (!existsSync(join(dir, 'recipe.json'))) throw new Error('这首歌缺少当时的配方文件，不能重跑节点');
    if (!existsSync(join(dir, 'edit', 'orig.mp3')) && !existsSync(join(dir, 'work', 'mix.wav'))) throw new Error('这首歌缺少可用的原始音频，不能重跑节点');
    const busy = this.jobs.find((j) => j.id === id && (j.state === 'queued' || j.state === 'running'));
    if (busy) throw new Error('这首歌已经在学歌/重跑队列里了，等它跑完再试');
    let song: { title?: string; artist?: string; bvid?: string } = {};
    try { song = JSON.parse(readFileSync(songFile, 'utf8')); } catch { /* 用 id 当标题 */ }
    // 2026-12-20：重跑任务沿用这首歌原来的来源字段（bvid/ytId/file/page）——以前清空后，右键「重新学」这条记录
    // 会报「没有 BV 号」，YouTube 的歌和本地文件也重学不了。
    const prev = this.jobs.find((j) => j.id === id);
    this.jobs = this.jobs.filter((j) => j.id !== id);
    const job: Job = {
      id, bvid: prev?.bvid ?? String(song.bvid ?? ''), page: prev?.page ?? 1,
      ...(prev?.ytId ? { ytId: prev.ytId } : {}), ...(prev?.file ? { file: prev.file } : {}),
      title: String(song.title ?? id), artist: String(song.artist ?? ''), who: '', cover: '',
      state: 'queued', label: `排队重跑「${sid}」`, progress: 0, autoplay: false, queuedAt: Date.now(), rerun: { songId: id, step: sid },
    };
    this.jobs.push(job);
    this.save();
    void this.next();
    return job;
  }

  /** cancel: remove queued ones directly, stop the one being learned */
  cancel(id: string): boolean {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return false;
    if (job.state === 'queued') {
      this.jobs = this.jobs.filter((j) => j !== job);
      this.save();
      return true;
    }
    if (job.state === 'running') {
      this.patch(job, { reason: '取消了' });
      this.stopRunning?.();
      return true;
    }
    this.jobs = this.jobs.filter((j) => j !== job);
    this.save();
    return true;
  }

  /** remove one finished job record (right-click → 删除); running/queued ones must be cancelled first */
  remove(id: string): boolean {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return false;
    if (job.state === 'running' || job.state === 'queued') return false;
    this.jobs = this.jobs.filter((j) => j !== job);
    this.save();
    return true;
  }

  close(): void {
    this.stopRunning?.();
  }

  private async next(): Promise<void> {
    if (this.busy) return;
    const job = this.jobs.find((j) => j.state === 'queued');
    if (!job) return;
    this.busy = true;
    this.patch(job, { state: 'running', startedAt: Date.now(), label: job.rerun ? `重跑「${job.rerun.step}」…` : fetchStepLabel(job), progress: 0, reason: undefined });
    try {
      await this.work(job);
      // 2026-12-20：成品如果是原唱（换声失败退化 passthrough / 没带引擎），别只报「学会了」——把提示写进进度标签，用户一眼能看到
      let warn = '';
      try {
        const sj = JSON.parse(readFileSync(join(this.options.songsDir, job.id, 'song.json'), 'utf8')) as { voiceEngine?: string };
        if (sj.voiceEngine === 'passthrough') warn = '（注意：换声失败，成品是原唱）';
      } catch { /* 读不到 song.json 就不加提示 */ }
      const settled = job.nodes ? job.nodes.map((n) => n.state === 'running' ? { ...n, state: 'done' as const } : n.state === 'waiting' ? { ...n, state: 'skipped' as const } : n) : undefined;
      this.patch(job, { state: 'done', progress: 1, label: (job.rerun ? '重跑完成' : '学会了') + warn, endedAt: Date.now(), ...(settled ? { nodes: settled } : {}) });
    } catch (err) {
      const e = err as Error & { skipped?: boolean };
      if (e.skipped) {
        // this song was learned before: don't relearn, but say so clearly so the user doesn't think it was just learned
        this.patch(job, { state: 'done', progress: 1, label: e.message, reason: undefined, endedAt: Date.now() });
      } else {
        const msg = job.reason === '取消了' ? '取消了' : e.message;
        const settled = job.nodes ? job.nodes.map((n) => n.state === 'running' ? { ...n, state: 'failed' as const, reason: (n.reason || msg || '').slice(0, 300) } : n) : undefined;
        this.patch(job, { state: 'failed', reason: msg, endedAt: Date.now(), ...(settled ? { nodes: settled } : {}) });
      }
    } finally {
      this.busy = false;
      this.stopRunning = null;
      for (const listener of this.ended) {
        try { listener(job); } catch { /* a failed notification doesn't affect learning the next song */ }
      }
      const more = this.jobs.some((j) => j.state === 'queued');
      void this.next();
      if (!more) { try { this.options.onIdle?.(); } catch { /* 收桥失败不影响学歌 */ } }
    }
  }

  /** 队列里正在/等着重跑的歌 id（pruneWorkCache 要保护它们的 work 缓存，2026-12-20） */
  private rerunProtected(): string[] {
    return this.jobs.filter((j) => j.rerun && (j.state === 'queued' || j.state === 'running')).map((j) => j.rerun!.songId);
  }

  /** M4-2：单节点重跑的实际执行——prepare.py --from <step>，上游命中缓存（cached 事件），目标节点及下游重算 */
  private async rerunWork(job: Job): Promise<void> {
    const rr = job.rerun!;
    const dir = join(this.options.songsDir, rr.songId);
    const songFile = join(dir, 'song.json');
    const recipePath = join(dir, 'recipe.json');
    if (!existsSync(songFile) || !existsSync(join(dir, 'work')) || !existsSync(recipePath)) throw new Error('这首歌的分步缓存不在了（可能被清理或以前学的歌没保留），不能单节点重跑');
    const lack = await this.options.check();
    if (lack) throw new Error(lack);
    let song: { title?: string; artist?: string; source?: string; who?: string; keyShift?: number; audio?: string } = {};
    try { song = JSON.parse(readFileSync(songFile, 'utf8')); } catch { /* 用 job 的标题 */ }
    const audioEdit = join(dir, 'edit', 'orig.mp3');
    const audioIn = existsSync(audioEdit) ? audioEdit : join(dir, 'work', 'mix.wav');
    if (!existsSync(audioIn)) throw new Error('这首歌缺少可用的原始音频，不能单节点重跑');
    // 2026-12-20 #12：重跑不再走 options.plan(dir)——那会按「当前设置」buildConfig 校验模型/环境并重写 recipe.json（设置缺模型/改动时会卡或改配方）；
    // 现在优先用 rerunRuntime：直接读这首歌自己的 recipe.json 取 python + 环境，配方原样不动。旧调用方没有 rerunRuntime 时退回 plan()。
    const rt = this.options.rerunRuntime ? await this.options.rerunRuntime(dir) : await this.options.plan(dir);
    if ((rt as { remote?: string }).remote) throw new Error('远程学歌的歌暂不支持单节点重跑（先在本机整首重学一次）');
    const outFormat = /\.flac$/i.test(String(song.audio ?? '')) ? 'flac' : 'mp3';
    const args = [this.options.script, '--config', recipePath, '--audio', audioIn, '--out', dir,
      '--title', String(song.title ?? job.title), '--artist', String(song.artist ?? ''), '--source', String(song.source ?? ''), '--who', String(song.who ?? ''),
      '--max-sec', '99999', ...(rr.step === 'lyrics' ? [] : ['--no-lyrics']), '--out-format', outFormat, '--key', String(Number(song.keyShift ?? 0) || 0), '--from', rr.step];
    await this.runPrepare(job, rt.python, args, rt.env);
    if (!existsSync(songFile) || (!existsSync(join(dir, 'mix.mp3')) && !existsSync(join(dir, 'mix.flac')))) throw new Error('重跑完了却没有生成歌曲文件');
    try { pruneWorkCache(this.options.songsDir, WORK_CACHE_KEEP, this.rerunProtected()); } catch { /* 清缓存失败不影响结果 */ }
    try { slimOldSongs(this.options.songsDir, WORK_CACHE_KEEP, this.rerunProtected()); } catch { /* 旧歌瘦身失败不影响结果 */ }
  }

  private async work(job: Job): Promise<void> {
    if (job.rerun) return this.rerunWork(job);
    const lack = await this.options.check();
    if (lack) {
      // 2026-12-14: 只缺模型（不是环境）就自动补，补完再过闸；环境（5GB）仍让用户点一键准备
      const needs = (await this.options.needs?.()) ?? [];
      if (needs.length && needs.every((n) => n.kind !== 'env') && this.options.prepare) {
        this.patch(job, { label: '正在补' + needs.map((n) => n.name).join('、') + '…', progress: 0.02 });
        await this.options.prepare();
      }
      const lack2 = await this.options.check();
      if (lack2) throw new Error(lack2);
    }
    const final = join(this.options.songsDir, job.id);
    const learned = existsSync(join(final, 'song.json')) && (existsSync(join(final, 'mix.mp3')) || existsSync(join(final, 'mix.flac')));
    if (learned && !job.relearn) throw Object.assign(new Error('这首以前学过，没重学（要重学就跟我说「重学」）'), { skipped: true }); // already learned
    // relearn: learn into the adjacent .relearn-<id> first (the library doesn't list dot-prefixed directories), then swap out the old one; if learning fails the old one remains
    const out = learned ? join(this.options.songsDir, `.relearn-${job.id}`) : final;
    if (learned) rmSync(out, { recursive: true, force: true });
    // 2026-12-17: 上一次失败留下的 work 缓存可能来自旧配方/旧分离模型，重试时不能复用（否则新设置不生效）
    if (!learned) rmSync(join(out, 'work'), { recursive: true, force: true });
    const maxSec = this.options.maxSec();
    mkdirSync(out, { recursive: true });
    // 先拿 plan：YouTube 下载要用学歌环境的 python（recipe 模式在这生成配置，放在下载前不影响结果）
    const plan = await this.options.plan(out);
    const audio = job.ytId ? join(out, 'source.wav') : join(out, 'source.m4a');
    let meta: { title: string; artist: string; source: string; who: string };
    let lossless = false;
    if (job.file) {
      // 2026-11-29 fork: local files (wav/mp3/flac/m4a all work; ffmpeg converts later)
      if (!existsSync(job.file)) throw new Error(`找不到这个文件：${job.file}`);
      // 本地无损源：成品也存无损（flac），MP3 只在 QQ 点歌侧需要时再转
      lossless = /\.(flac|wav|ape|aiff)$/i.test(job.file);   // 2026-12-13: \\. 是「反斜杠+任意字符」，永远不匹配；要 \. 才是「点」
      this.patch(job, { who: '本地', cover: '' });
      // 每次都覆盖：同名不同内容的本地文件重试/重学也要用最新源
      copyFileSync(job.file, audio);
      meta = { title: job.title, artist: job.artist, source: job.file, who: '本地' };
    } else if (job.ytId) {
      // YouTube：用学歌环境里的 yt-dlp 搜/下，下载成 44.1k wav 再走同一条链路
      if (!existsSync(audio)) {
        await downloadYoutube(plan.python, job.ytId, dirname(audio), 'source');
      }
      meta = { title: job.title, artist: job.artist, source: 'https://www.youtube.com/watch?v=' + job.ytId, who: 'YouTube' };
    } else {
      const info = await this.bili.info(job.bvid);
      if (!info) throw new Error('B 站上找不到这个视频（可能删了或者要登录才能看）');
      const part = info.parts.find((p) => p.page === job.page) ?? info.parts[0];
      if (!part) throw new Error('这个视频没有可以播放的分 P');
      this.patch(job, { who: info.up, cover: info.cover });
      if (part.durationSec > maxSec) throw new Error(`这首有 ${Math.round(part.durationSec / 60)} 分钟，太长了（最长 ${Math.round(maxSec / 60)} 分钟）`);
      if (!existsSync(audio)) {
        const src = await this.bili.audio(job.bvid, part.cid);
        if (!src) throw new Error('B 站没给这个视频的音频');
        const res = await fetch(src.url, { headers: src.headers, signal: AbortSignal.timeout(120_000) });
        if (!res.ok || !res.body) throw new Error(`音频下载失败（${res.status}）`);
        await pipeline(Readable.fromWeb(res.body as import('node:stream/web').ReadableStream), createWriteStream(`${audio}.part`));
        renameSync(`${audio}.part`, audio);
      }
      meta = { title: job.title, artist: job.artist, source: `https://www.bilibili.com/video/${job.bvid}?p=${part.page}`, who: info.up };
    }
    this.patch(job, { progress: 3 / TOTAL, label: STEPS[1].label });
    if (plan.remote) await this.prepareRemote(job, out, audio, meta, plan, maxSec);
    else {
      await this.runPrepare(job, plan.python, [this.options.script, '--config', plan.config, '--audio', audio, '--out', out,
        '--title', meta.title, '--artist', meta.artist, '--source', meta.source, '--who', meta.who, '--max-sec', String(maxSec), '--no-lyrics',
        '--out-format', lossless ? 'flac' : 'mp3',
        ...(plan.key !== null ? ['--key', String(plan.key)] : [])], plan.env);
    }
    rmSync(audio, { force: true });
    if (!existsSync(join(out, 'song.json')) || (!existsSync(join(out, 'mix.mp3')) && !existsSync(join(out, 'mix.flac')))) throw new Error('学完了却没有生成歌曲文件');
    if (out !== final) {
      for (const name of readdirSync(out)) {
        rmSync(join(final, name), { recursive: true, force: true });
        renameSync(join(out, name), join(final, name));
      }
      rmSync(out, { recursive: true, force: true });
    }
    // 歌词不挡播放：换声混音完就算学完，歌词放到后台补（独立步骤，不算进学歌完成）
    try {
      // pythonw 没有控制台窗口：后台补歌词时不会闪黑窗
      const pyw = plan.python.replace(/python\.exe$/i, 'pythonw.exe');
      const exe = existsSync(pyw) ? pyw : plan.python;
      // --lyrics-only 需要 --audio（听词对时间用干声；没有干声就用原曲）
      const dryForLyr = join(final, 'edit', 'dry.flac');
      const srcForLyr = existsSync(dryForLyr) ? dryForLyr : join(final, 'orig.mp3');
      const logPath = join(this.options.songsDir, '..', 'lyrics-spawn.log');
      const logFd = openSync(logPath, 'a');
      // 重学时 plan.config 在临时 .relearn-<id> 里，歌换好之后那个目录就没了 —— 用最终目录里的 recipe.json
      const lyr = spawn(exe, [this.options.script, '--lyrics-only', '--config', join(final, 'recipe.json'), '--audio', srcForLyr, '--out', final,
        '--title', meta.title, '--artist', meta.artist], { stdio: ['ignore', logFd, logFd], windowsHide: true, detached: true, env: plan.env });
      lyr.on('error', (e) => { try { appendFileSync(logPath, new Date().toISOString() + ' spawn error ' + (e as Error).message + ' exe=' + exe + ' script=' + this.options.script + '\n'); } catch { /* 记不了日志就算了 */ } });
      lyr.on('exit', (code) => { try { appendFileSync(logPath, new Date().toISOString() + ' exit ' + String(code) + '\n'); } catch { /* 同上 */ } });
      lyr.unref();
    } catch (e) { try { appendFileSync(join(this.options.songsDir, '..', 'lyrics-spawn.log'), new Date().toISOString() + ' spawn threw ' + String(e) + ' script=' + this.options.script + '\n'); } catch { /* 同上 */ } }
    // M4-2 / 2026-12-22：学完只留最新 1 首的完整中间产物（work/ + edit/ 全，供修音/单节点重跑）；更早的歌只留成品、歌词、封面、伴奏、干声
    try { pruneWorkCache(this.options.songsDir, WORK_CACHE_KEEP, this.rerunProtected()); } catch { /* 清缓存失败不影响学歌 */ }
    try { slimOldSongs(this.options.songsDir, WORK_CACHE_KEEP, this.rerunProtected()); } catch { /* 旧歌瘦身失败不影响学歌 */ }
  }

  /** 打开一首歌发现没有歌词：后台补一次（独立步骤，不算学歌完成；已经在补就不重复） */
  async fillLyrics(dir: string, title: string, artist: string, onExit?: () => void): Promise<boolean> {
    const cfg = join(dir, 'recipe.json');
    if (!existsSync(cfg)) return false;
    const dry = join(dir, 'edit', 'dry.flac');
    const audio = existsSync(dry) ? dry : join(dir, 'orig.mp3');
    // 用临时目录生成补歌词用的配置：不再把当前设置写回这首歌的 recipe.json（会覆盖学歌当时的配方）
    const planDir = mkdtempSync(join(tmpdir(), 'xm-lyrics-'));
    let plan;
    try {
      plan = await this.options.plan(planDir, { lyricsOnly: true });
    } catch (e) {
      rmSync(planDir, { recursive: true, force: true });
      throw e;
    }
    const pyw = plan.python.replace(/python\.exe$/i, 'pythonw.exe');
    const exe = existsSync(pyw) ? pyw : plan.python;
    try {
      const ch = spawn(exe, [this.options.script, '--lyrics-only', '--config', plan.config, '--audio', audio, '--out', dir,
        '--title', title, '--artist', artist], { stdio: 'ignore', windowsHide: true, detached: true, env: plan.env });
      const done = () => { try { rmSync(planDir, { recursive: true, force: true }); } catch { /* ignore */ } try { onExit?.(); } catch { /* ignore */ } };
      ch.once('exit', done);
      ch.once('error', done);
      ch.unref();
      return true;
    } catch (e) {
      rmSync(planDir, { recursive: true, force: true });
      throw e;
    }
  }

  /** send the audio over, run prepare.py on that machine (the same prepare.py must sit next to sing.json on that machine), and fetch the song package back */
  private async prepareRemote(job: Job, out: string, audio: string, meta: object, s: Plan, maxSec: number): Promise<void> {
    // 2026-12-14: 远程分支原来引用未定义的 lossless（tsc 一直报 TS2304）；本地无损源在远端也成品无损
    const lossless = /\.(flac|wav|ape|aiff)$/i.test(job.file ?? '');
    const at = s.remote.lastIndexOf(':');
    const host = at > 0 ? s.remote.slice(0, at) : s.remote, port = at > 0 ? s.remote.slice(at + 1) : '22';
    const ssh = ['-p', port, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', host];
    const scp = ['-P', port, '-q', '-o', 'BatchMode=yes'];
    const dir = s.config.slice(0, s.config.lastIndexOf('/'));
    const root = `${dir}/jobs/dsh-xiaoman-cover-${job.id}`;
    writeFileSync(join(out, 'meta.json'), JSON.stringify(meta));
    await run('ssh', [...ssh, `mkdir -p ${root}`]);
    await run('scp', [...scp, audio, join(out, 'meta.json'), `${host}:${root}/`]);
    await this.runPrepare(job, 'ssh', [...ssh,
      `${s.python} ${dir}/prepare.py --config ${s.config} --audio ${root}/source.m4a --out ${root}/out --meta ${root}/meta.json --max-sec ${maxSec} --out-format ${lossless ? 'flac' : 'mp3'}${s.key !== null ? ` --key ${s.key}` : ''}`], s.env);
    await run('scp', [...scp, `${host}:${root}/out/song.json`, `${host}:${root}/out/${lossless ? 'mix.flac' : 'mix.mp3'}`, out]);
    rmSync(join(out, 'meta.json'), { force: true });
    await run('ssh', [...ssh, `rm -rf ${root}`]).catch(() => {});
  }

  private runPrepare(job: Job, command: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
      // low priority: don't compete with foreground (playback, DSH itself)
      try { if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* can't change it, never mind */ }
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; killTree(child); }, LEARN_TIMEOUT_MS);
      this.stopRunning = () => killTree(child);
      let reason = '', tail = '', buffer = '', memOver = 0;
      const stopMem = watchMemory(child, (mb) => { memOver = Math.round(mb / 1024); killTree(child); });
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        buffer += chunk;
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const raw of lines) {
          try {
            const line = JSON.parse(raw) as JobLine;
            if (line.state === 'failed') reason = line.reason ?? '';
            // M4-1：节点运行态（chain 初始化、start/done/cached/skipped/failed、error 归因）
            const nextNodes = applyJobEvent(job.nodes, line);
            if (nextNodes !== job.nodes) this.patch(job, { nodes: nextNodes });
            const p = stepProgress(line, job);
            if (p) this.patch(job, p);
            // once the result (mix) is out, lyrics no longer matter: give out the "learned" perception first; lyrics only fill in the word PV
            if (line.step === 'mix' && line.state === 'done') this.patch(job, { label: '成品出来了，正在补歌词', progress: 0.99 });
          } catch { /* not a progress line */ }
        }
      });
      child.stderr.setEncoding('utf8').on('data', (c: string) => { tail = (tail + c).slice(-500); });
      child.on('error', (err) => { clearTimeout(timer); stopMem(); reject(err); });
      child.on('close', (code) => {
        clearTimeout(timer);
        stopMem();
        if (memOver) return reject(new Error('内存超限：学歌程序占用 ' + memOver + ' GB，已自动停下（这个配方不适合这台显卡，换「推荐」配方）'));
        if (code === 0) return resolve();
        if (timedOut) return reject(new Error('学得太久，停了（超过 25 分钟）'));
        const tailText = tail.trim();
        reject(new Error(reason || (code === null ? '学歌进程意外结束' : tailText
          ? `学歌程序出错（${code}）：${tailText.slice(-200)}`
          : `学歌程序出错（${code}），但没有错误输出——多半是显卡显存不够、进程被系统结束了。关掉别的占显存的程序（或换「推荐」配方）再试`)));
      });
    });
  }
}
