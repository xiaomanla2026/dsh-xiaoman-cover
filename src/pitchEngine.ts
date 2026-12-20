/** Node 侧适配：把独立 Python 修音引擎 pitch_engine.py 当成一个部件调用。 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readNpy, type EditOp, type WorkerRuntime } from './editor';

export interface AutoTuneResult {
  plan: Float32Array;
  report: any;
}

/** 运行 pitch_engine.py 子命令，解析 stdout 最后一行的 JSON；失败抛出带 stderr 的错误。 */
export function runPitchEngine(python: string, script: string, args: string[],
                               env: NodeJS.ProcessEnv = process.env, timeoutMs = 300_000): Promise<any> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [script, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    });
    let out = '';
    let err = '';
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(() => reject(new Error('修音引擎超时')));
    }, timeoutMs);
    timer.unref?.();
    child.stdout.setEncoding('utf8').on('data', (c: string) => { out = (out + c).slice(-200_000); });
    child.stderr.setEncoding('utf8').on('data', (c: string) => { err = (err + c).slice(-8_000); });
    child.on('error', (e) => finish(() => reject(new Error(`修音引擎起不来：${e.message}`))));
    child.on('close', (code) => finish(() => {
      let data: any = null;
      for (const line of out.trim().split(/\r?\n/).reverse()) {
        try { data = JSON.parse(line); break; } catch { /* keep scanning */ }
      }
      if (code !== 0 || !data || data.ok === false) {
        const msg = data?.error || err.trim().split(/\r?\n/).slice(-3).join(' ') || `修音引擎退出码 ${code}`;
        reject(new Error(String(msg).slice(-500)));
        return;
      }
      resolve(data);
    }));
  });
}

/** 写 1-D float32 .npy（供 pitch_engine 的 --raw/--plan 输入）。 */
export async function writeNpy(file: string, arr: Float32Array): Promise<void> {
  const dict = `{'descr': '<f4', 'fortran_order': False, 'shape': (${arr.length},), }`;
  const padBase = 10 + Buffer.byteLength(dict, 'ascii') + 1;
  const pad = (64 - (padBase % 64)) % 64;
  const header = Buffer.from(dict + ' '.repeat(pad) + '\n', 'ascii');
  const prefix = Buffer.alloc(10);
  prefix.write('\x93NUMPY', 0, 'latin1');
  prefix[6] = 1; prefix[7] = 0;
  prefix.writeUInt16LE(header.length, 8);
  const body = Buffer.from(arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength));
  await writeFile(file, Buffer.concat([prefix, header, body]));
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then((s) => s.isFile(), () => false);
}

async function atomicCopy(src: string, dst: string): Promise<void> {
  const tmp = `${dst}.tmp-${process.pid}`;
  try {
    await writeFile(tmp, await readFile(src));
    await rename(tmp, dst);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

async function atomicWrite(dst: string, data: string): Promise<void> {
  const tmp = `${dst}.tmp-${process.pid}`;
  try {
    await writeFile(tmp, data, 'utf8');
    await rename(tmp, dst);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

/** 手动修音 ops 统一交给 pitch_engine apply-ops 计算（替代前端 compose 的最终结果）。 */
export async function applyOpsWithEngine(rt: WorkerRuntime, script: string, raw: Float32Array,
                                         plan: Float32Array | null, ops: EditOp[],
                                         params?: Record<string, unknown>): Promise<Float32Array> {
  const dir = await mkdtemp(join(tmpdir(), 'xm-pitch-ops-'));
  try {
    const rawPath = join(dir, 'raw.npy');
    const opsPath = join(dir, 'ops.json');
    const outPath = join(dir, 'f0.npy');
    await writeNpy(rawPath, raw);
    await writeFile(opsPath, JSON.stringify(ops), 'utf8');
    const args = ['apply-ops', '--raw', rawPath, '--ops', opsPath, '--out', outPath];
    if (plan) {
      const planPath = join(dir, 'plan.npy');
      await writeNpy(planPath, plan);
      args.push('--plan', planPath);
    }
    if (params) {
      const paramsPath = join(dir, 'params.json');
      await writeFile(paramsPath, JSON.stringify(params), 'utf8');
      args.push('--params', paramsPath);
    }
    await runPitchEngine(rt.python, script, args, rt.env);
    const f0 = await readNpy(outPath);
    if (!f0) throw new Error('修音引擎没有写出 F0');
    return f0;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** 调 pitch_engine auto：缺 raw 时先 analyze，成功后原子写回 edit/raw.npy、plan.npy、pitch-report.json。 */
export async function autoTuneWithEngine(rt: WorkerRuntime, script: string, editDir: string,
                                         params?: Record<string, unknown>, dryPath?: string): Promise<AutoTuneResult> {
  const dir = await mkdtemp(join(tmpdir(), 'xm-pitch-auto-'));
  try {
    const rawInEdit = join(editDir, 'raw.npy');
    let rawPath = rawInEdit;
    const dry = dryPath && await exists(dryPath) ? dryPath : join(editDir, 'dry.flac');
    if (!(await exists(rawInEdit))) {
      if (!(await exists(dry))) throw new Error('缺干声和 raw.npy，无法修音');
      rawPath = join(dir, 'raw.npy');
      await runPitchEngine(rt.python, script, ['analyze', '--audio', dry, '--out', rawPath], rt.env);
      await atomicCopy(rawPath, rawInEdit);
    }
    const planTmp = join(dir, 'plan.npy');
    const reportTmp = join(dir, 'report.json');
    const args = ['auto', '--raw', rawPath, '--out-plan', planTmp, '--out-report', reportTmp];
    if (await exists(dry)) args.push('--dry', dry);
    if (params && Object.keys(params).length) {
      const paramsPath = join(dir, 'params.json');
      await writeFile(paramsPath, JSON.stringify(params), 'utf8');
      args.push('--params', paramsPath);
    }
    await runPitchEngine(rt.python, script, args, rt.env);
    const plan = await readNpy(planTmp);
    if (!plan) throw new Error('修音引擎没有写出目标 F0');
    const reportText = await readFile(reportTmp, 'utf8');
    const report = JSON.parse(reportText);
    await atomicCopy(planTmp, join(editDir, 'plan.npy'));
    await atomicWrite(join(editDir, 'pitch-report.json'), reportText);
    return { plan, report };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
