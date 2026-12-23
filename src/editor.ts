/**
 * Host side of the pitch page: manages the resident assets/sing/edit_worker.py process (the voice model is loaded once, rendering one line takes under a second).
 * Started on first use, shut down after 5 minutes idle (to release VRAM). Handles one thing at a time, in order.
 *
 * Whether a song can be pitch-edited depends on whether its directory has edit/ (the dry vocal, original vocal, harmony, accompaniment and pitch left by song learning).
 * Songs learned before don't have it and need to be relearned.
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const IDLE_MS = 5 * 60_000;
const CALL_TIMEOUT_MS = 15 * 60_000; // whole-song save can exceed 5min; keep >= bridge's 900s timeout

export interface WorkerRuntime { python: string; env: NodeJS.ProcessEnv }

interface Pending { resolve(v: any): void; reject(e: Error): void; timer: NodeJS.Timeout }

export class EditWorker {
  private child: ChildProcessWithoutNullStreams | null = null;
  private python = '';
  private runtimeKey = '';
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private idle: NodeJS.Timeout | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private stderr = '';

  constructor(private readonly script: string) {}

  /** queue one command; start the process if it isn't running */
  call<T = any>(rt: WorkerRuntime, msg: Record<string, unknown>): Promise<T> {
    const run = this.queue.then(() => this.send<T>(rt, msg));
    this.queue = run.catch(() => {});
    return run;
  }

  close(): void {
    if (this.idle) clearTimeout(this.idle);
    this.child?.kill();
    this.child = null;
  }

  private start(rt: WorkerRuntime): ChildProcessWithoutNullStreams {
    const runtimeKey = JSON.stringify([rt.python, rt.env.DSH_SING_SVC ?? '', rt.env.DSH_SING_SVC_TOKEN ?? '', rt.env.XIAOMAN_SING_HOME ?? '']);
    if (this.child && this.python === rt.python && this.runtimeKey === runtimeKey) return this.child;
    this.close();
    const child = spawn(rt.python, [this.script], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...rt.env, PYTHONUNBUFFERED: '1' } });
    this.child = child;
    this.python = rt.python;
    this.runtimeKey = runtimeKey;
    this.stderr = '';
    child.stderr.setEncoding('utf8').on('data', (c: string) => { this.stderr = (this.stderr + c).slice(-2000); });
    createInterface({ input: child.stdout }).on('line', (line) => {
      let reply: any;
      try { reply = JSON.parse(line); } catch { return; }
      const p = this.pending.get(reply.id);
      if (!p) return;
      this.pending.delete(reply.id);
      clearTimeout(p.timer);
      if (reply.ok) p.resolve(reply);
      else p.reject(new Error(reply.error ?? '修音进程出错了'));
    });
    const failChild = (reason: string) => {
      // 旧子进程晚到的 exit/error 不能拒绝新子进程的请求
      if (this.child !== child) return;
      this.child = null;
      const tail = this.stderr.trim().split('\n').slice(-3).join(' ');
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`${reason}${tail ? `：${tail.slice(-300)}` : ''}`));
        this.pending.delete(id);
      }
    };
    child.on('exit', (code) => failChild(`修音进程退出了（${code}）`));
    child.on('error', (err) => failChild(`修音进程起不来：${err.message}`));
    return child;
  }

  private send<T>(rt: WorkerRuntime, msg: Record<string, unknown>): Promise<T> {
    const child = this.start(rt);
    if (this.idle) clearTimeout(this.idle);
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('修音进程太久没回话'));
        this.close();
      }, CALL_TIMEOUT_MS);
      this.pending.set(id, {
        resolve: (v) => { this.armIdle(); resolve(v); },
        reject: (e) => { this.armIdle(); reject(e); },
        timer,
      });
      child.stdin.write(`${JSON.stringify({ ...msg, id })}\n`);
    });
  }

  private armIdle(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), IDLE_MS);
    this.idle.unref?.();
  }
}

/** what the pitch page stores: how many semitones the whole song is shifted, which edits were made (continue editing when reopened) */
export interface EditState {
  format: 1;
  autoKey: number;
  key: number;
  keyScores?: Record<string, number>;
  ops: EditOp[];
}

/** one edit: how to treat the pitch over a time range (10 ms per frame) */
export type EditOp =
  | { a: number; b: number; kind: 'shift'; semitones: number }
  | { a: number; b: number; kind: 'source'; source: 'raw' | 'plan' }
  /** hand-drawn pitch line: pitch per frame starting from frame a (Hz, rounded to 0.1); only frames that originally had sound are changed */
  | { a: number; b: number; kind: 'draw'; hz: number[] }
  /** snap: move every note in this range to the nearest semitone as a whole (vibrato and portamento are kept) */
  | { a: number; b: number; kind: 'snap' }
  /** Melodyne-style pitch correction: move each note's center toward the nearest semitone by center (0–1), flatten the variation inside the note (vibrato, drift) by flatten (0–1) */
  | { a: number; b: number; kind: 'tune'; center: number; flatten: number }
  /** scissors: split the note at frame a into two (b = a + 1). Doesn't change pitch, only which frames count as one note */
  | { a: number; b: number; kind: 'cut' }
  /** merge: merge the notes touched in this range into one (drag and snap treat them as one note) */
  | { a: number; b: number; kind: 'join' }
  /** undo marker for whole-song key changes (no pitch effect; stores the key before the change) */
  | { a: number; b: number; kind: 'key'; key: number };

export const editDir = (songDir: string) => join(songDir, 'edit');

export async function hasEdit(songDir: string): Promise<boolean> {
  // 2026-12-22：完整修音要 dry.flac + edit.json；旧歌瘦身后 edit/ 里只剩 dry.flac、inst.mp3，不算可修音（提示重学）
  const dry = await stat(join(editDir(songDir), 'dry.flac')).then((s) => s.isFile(), () => false);
  if (!dry) return false;
  return stat(join(editDir(songDir), 'edit.json')).then((s) => s.isFile(), () => false);
}

export async function readEditState(songDir: string): Promise<EditState> {
  const raw = JSON.parse((await readFile(join(editDir(songDir), 'edit.json'), 'utf8')).replace(/^﻿/, ''));
  return { format: 1, autoKey: Number(raw.autoKey) || 0, key: Number(raw.key ?? raw.autoKey) || 0, keyScores: raw.keyScores, ops: Array.isArray(raw.ops) ? raw.ops : [] };
}

export async function writeEditState(songDir: string, state: EditState): Promise<void> {
  await writeFile(join(editDir(songDir), 'edit.json'), JSON.stringify(state));
}

/** read a numpy .npy (1-D float32/float64) and convert to float32 */
export async function readNpy(file: string): Promise<Float32Array | null> {
  const buf = await readFile(file).catch(() => null);
  if (!buf || buf.toString('latin1', 1, 6) !== 'NUMPY') return null;
  const major = buf[6];
  const headerLen = major === 1 ? buf.readUInt16LE(8) : buf.readUInt32LE(8);
  const start = (major === 1 ? 10 : 12) + headerLen;
  const header = buf.toString('latin1', major === 1 ? 10 : 12, start);
  const descr = /'descr':\s*'([<>|]?)(f4|f8)'/.exec(header)?.[2];
  const body = buf.subarray(start);
  if (descr === 'f4') return new Float32Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
  if (descr === 'f8') {
    const f64 = new Float64Array(body.buffer.slice(body.byteOffset, body.byteOffset + (body.byteLength - (body.byteLength % 8))));
    return Float32Array.from(f64);
  }
  return null;
}

export const b64 = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
