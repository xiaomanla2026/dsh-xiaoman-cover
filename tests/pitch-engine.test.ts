import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyOpsWithEngine, autoTuneWithEngine, runPitchEngine, writeNpy } from '../src/pitchEngine';
import { readNpy, type EditOp, type WorkerRuntime } from '../src/editor';
import { compose } from '../src/pitch';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = join(ROOT, 'assets', 'sing', 'pitch_engine.py');
const PY = process.env.XIAOMAN_TEST_PYTHON || 'C:\\Users\\Administrator\\.dsh\\dsh-xiaoman-cover\\engine\\venv\\Scripts\\python.exe';
const rt: WorkerRuntime = { python: PY, env: { ...process.env } };
const hasPy = existsSync(PY);

describe('Node pitchEngine 适配', () => {
  it('runPitchEngine 解析 stdout JSON，失败时抛出错误', async () => {
    const td = await mkdtemp(join(tmpdir(), 'xm-pitch-test-'));
    try {
      const okScript = join(td, 'ok.mjs');
      await writeFile(okScript, "console.log(JSON.stringify({ok:true,args:process.argv.slice(2)}));\n", 'utf8');
      const j = await runPitchEngine(process.execPath, okScript, ['--x', '1']);
      expect(j.ok).toBe(true);
      expect(j.args).toEqual(['--x', '1']);
      const badScript = join(td, 'bad.mjs');
      await writeFile(badScript, "console.log(JSON.stringify({ok:false,error:'bad thing'}));\nprocess.exit(2);\n", 'utf8');
      await expect(runPitchEngine(process.execPath, badScript, [])).rejects.toThrow(/bad thing/);
    } finally {
      await rm(td, { recursive: true, force: true });
    }
  });

  it('writeNpy 写出可被 Node/Python 读取的 float32 npy', async () => {
    const td = await mkdtemp(join(tmpdir(), 'xm-pitch-npy-'));
    try {
      const p = join(td, 'x.npy');
      const arr = Float32Array.from([440, 0, 880]);
      await writeNpy(p, arr);
      const back = await readNpy(p);
      expect(back).not.toBeNull();
      expect(Array.from(back!)).toEqual(Array.from(arr));
    } finally {
      await rm(td, { recursive: true, force: true });
    }
  });

  it.skipIf(!hasPy)('applyOpsWithEngine 调 pitch_engine apply-ops 得到 shift 结果', async () => {
    const raw = Float32Array.from({ length: 100 }, () => 440);
    const plan = Float32Array.from({ length: 100 }, () => 440);
    const ops: EditOp[] = [{ a: 10, b: 20, kind: 'shift', semitones: 12 }];
    const out = await applyOpsWithEngine(rt, SCRIPT, raw, plan, ops);
    expect(out.length).toBe(100);
    expect(out[15] / 440).toBeCloseTo(2, 4);
    expect(out[50] / 440).toBeCloseTo(1, 4);
  });

  it.skipIf(!hasPy)('autoTuneWithEngine 写回 plan.npy 和 pitch-report.json', async () => {
    const td = await mkdtemp(join(tmpdir(), 'xm-pitch-auto-'));
    try {
      const editDir = join(td, 'edit');
      await mkdir(editDir, { recursive: true });
      await writeNpy(join(editDir, 'raw.npy'), Float32Array.from({ length: 200 }, () => 988)); // B5
      const res = await autoTuneWithEngine(rt, SCRIPT, editDir);
      expect(res.plan.length).toBe(200);
      expect(res.report.engine).toBe('pitch_engine');
      expect(await readNpy(join(editDir, 'plan.npy'))).not.toBeNull();
      const report = JSON.parse(await readFile(join(editDir, 'pitch-report.json'), 'utf8'));
      expect(report.engine).toBe('pitch_engine');
      const plan = await readNpy(join(editDir, 'plan.npy'));
      const voiced = Array.from(plan!).filter((x) => x > 0);
      expect(voiced[0]).toBeGreaterThan(800); // high note not folded down to ~494 Hz
    } finally {
      await rm(td, { recursive: true, force: true });
    }
  });

  it.skipIf(!hasPy)('applyOpsWithEngine 与前端 compose 对拍（所有手动 ops 类型）', async () => {
    const N = 240;
    const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
    const raw = Float32Array.from({ length: N }, (_, i) => {
      if (i < 10 || i >= 220) return 0;
      if (i < 60) return hz(69.15);
      if (i < 120) return hz(71.82);
      if (i < 180) return hz(67.9);
      return hz(74.1);
    });
    const plan = Float32Array.from(raw, (v, i) => (v > 0 ? v * 2 ** (((i % 7) - 3) * 0.005 / 12) : 0));
    const ops: EditOp[] = [
      { a: 0, b: N, kind: 'snap' },
      { a: 55, b: 90, kind: 'tune', center: 0.8, flatten: 0.5 },
      { a: 95, b: 115, kind: 'shift', semitones: -2 },
      { a: 115, b: 130, kind: 'source', source: 'raw' },
      { a: 130, b: 150, kind: 'draw', hz: Array.from({ length: 20 }, (_, k) => hz(72 + (k % 3) * 0.1)) },
      { a: 80, b: 81, kind: 'cut' },
      { a: 170, b: 205, kind: 'join' },
      { a: 0, b: N, kind: 'key', key: 2 },
    ];
    const ts = compose(raw, plan, ops);
    const py = await applyOpsWithEngine(rt, SCRIPT, raw, plan, ops);
    expect(py.length).toBe(ts.length);
    let maxRel = 0;
    for (let i = 0; i < ts.length; i++) {
      const denom = Math.max(1, Math.abs(ts[i]));
      maxRel = Math.max(maxRel, Math.abs(py[i] - ts[i]) / denom);
    }
    expect(maxRel).toBeLessThan(1e-3);
  });
});
