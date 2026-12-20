import { describe, expect, it } from 'vitest';
import { autoNotes, compose, composeDetailed, hzOf, midiOf, noteName, notesOf, TUNE_PRESETS } from '../src/pitch';
import type { EditOp } from '../src/editor';

const a4 = 440;
const near = (x: number, y: number, eps = 1e-9) => expect(Math.abs(x - y)).toBeLessThan(eps);

/** n 帧同一个频率的连续音，0 = 没在唱 */
const held = (hz: number, n: number) => Float32Array.from({ length: n }, () => hz);

describe('音高换算 midiOf / hzOf', () => {
  it('A4 往返', () => {
    near(midiOf(a4), 69);
    near(hzOf(69), 440);
  });

  it('A3 / A5 各差一个八度', () => {
    near(midiOf(220), 57);
    near(hzOf(57), 220);
    near(midiOf(880), 81);
  });
});

describe('noteName', () => {
  it('中央 C 与常见音名', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(61)).toBe('C#4');
    expect(noteName(69)).toBe('A4');
    expect(noteName(48)).toBe('C3');
    expect(noteName(41)).toBe('F2');
  });
});

describe('autoNotes：连续帧归成一个音', () => {
  it('30 帧同一音 → 一个 note，midi 正确', () => {
    const notes = autoNotes(held(a4, 30));
    expect(notes).toHaveLength(1);
    expect(notes[0].a).toBe(0);
    expect(notes[0].b).toBe(30);
    near(notes[0].midi, 69, 1e-6);
  });

  it('中间断开超过 40 ms 就分成两个音', () => {
    const f = new Float32Array([...held(a4, 10), ...held(0, 8), ...held(a4, 10)]);
    const notes = autoNotes(f);
    expect(notes).toHaveLength(2);
    expect(notes[1].a).toBe(18);
  });

  it('跳超过 0.8 个半音算新音', () => {
    const g4 = 440 / 2 ** (2 / 12); // 比 A4 低两个半音
    const f = new Float32Array([...held(a4, 10), ...held(g4, 10)]);
    expect(autoNotes(f)).toHaveLength(2);
  });

  it('40ms 内的短暂掉音续成同一个音（实验室新增）', () => {
    const f = new Float32Array([...held(a4, 10), ...held(0, 4), ...held(a4, 10)]);
    const notes = autoNotes(f);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ a: 0, b: 24 });
    near(notes[0].midi, 69, 1e-6);
  });

  it('1 帧八度检测毛刺被忽略（实验室新增）', () => {
    const f = new Float32Array([...held(a4, 10), 880, ...held(a4, 10)]);
    const notes = autoNotes(f);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ a: 0, b: 21 });
    near(notes[0].midi, 69, 1e-6);
  });

  it('很短（<80ms）的过门音并回相邻音，不单独成音（实验室新增）', () => {
    const a5 = hzOf(70); // A#4，比 A4 高 1 个半音
    const f = new Float32Array([...held(a4, 20), ...held(a5, 2), ...held(a4, 20)]);
    const notes = autoNotes(f);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ a: 0, b: 42 });
    near(notes[0].midi, 69, 1e-6);
  });
});

describe('notesOf：剪刀', () => {
  it('切一刀 → 两个音，两半的音高各自取中位数', () => {
    const f = held(a4, 20);
    const notes = notesOf(f, [{ kind: 'cut', a: 10 }]);
    expect(notes).toHaveLength(2);
    expect(notes[0].b).toBe(10);
    expect(notes[1].a).toBe(10);
    near(notes[0].midi, 69, 1e-6);
    near(notes[1].midi, 69, 1e-6);
  });
});

describe('compose：修音操作', () => {
  it('shift 升 1 个半音，整段 ×2^(1/12)', () => {
    const raw = held(a4, 20);
    const ops: EditOp[] = [{ kind: 'shift', a: 0, b: 20, semitones: 1 }];
    const out = compose(raw, null, ops);
    near(out[0], a4 * 2 ** (1 / 12), 1e-4);
  });

  it('snap 100% 对到最近半音（A4 附近的小偏差被拉回 440）', () => {
    const off = a4 * 2 ** (0.1 / 12); // 高 0.1 个半音
    const raw = held(off, 20);
    const ops: EditOp[] = [{ kind: 'snap', a: 0, b: 20 }];
    const out = compose(raw, null, ops);
    near(out[0], a4, 1e-4);
  });

  it('没在唱的帧（0）保持 0', () => {
    const raw = new Float32Array([0, a4, 0]);
    const ops: EditOp[] = [{ kind: 'shift', a: 0, b: 3, semitones: 1 }];
    const out = compose(raw, null, ops);
    expect(out[0]).toBe(0);
    expect(out[2]).toBe(0);
  });

  it('source 切回原唱', () => {
    const raw = held(a4, 10);
    const plan = held(880, 10);
    const ops: EditOp[] = [{ kind: 'source', a: 0, b: 10, source: 'raw' }];
    const out = compose(raw, plan, ops);
    near(out[0], a4, 1e-4);
  });
});

describe('composeDetailed：容差 / 超范围 / 报告（实验室新增）', () => {
  it('默认输出与旧 compose 一致，并给出修正报告', () => {
    const off = a4 * 2 ** (0.1 / 12); // 高 10 cents
    const raw = held(off, 20);
    const { f0, report } = composeDetailed(raw, null, [{ kind: 'snap', a: 0, b: 20 }]);
    near(f0[0], a4, 1e-4);
    expect(report.decisions).toHaveLength(1);
    expect(report.decisions[0]).toMatchObject({ kind: 'snap', status: 'corrected', a: 0, b: 20 });
    near(Math.abs(report.decisions[0].correctionCents), 10, 1e-4);
    expect(report.summary).toMatchObject({ notesTotal: 1, notesCorrected: 1, notesWithinTolerance: 0, notesOutOfRange: 0 });
    near(report.summary.meanAbsCorrectionCents, 10, 1e-3);
    near(report.summary.maxAbsCorrectionCents, 10, 1e-3);
  });

  it('容差内的音不动（status=within_tolerance）', () => {
    const off = a4 * 2 ** (0.09 / 12); // 高 9 cents
    const raw = held(off, 20);
    const { f0, report } = composeDetailed(raw, null, [{ kind: 'snap', a: 0, b: 20 }], { toleranceCents: 10 });
    near(f0[0], off, 1e-4);
    expect(report.decisions[0].status).toBe('within_tolerance');
    expect(report.summary).toMatchObject({ notesTotal: 1, notesCorrected: 0, notesWithinTolerance: 1, notesOutOfRange: 0 });
  });

  it('超范围默认保持原样；outOfRange=snap 时才强吸', () => {
    const off = a4 * 2 ** (0.4 / 12); // 高 40 cents
    const raw = held(off, 20);
    const keep = composeDetailed(raw, null, [{ kind: 'snap', a: 0, b: 20 }], { maxCorrectionCents: 30 });
    near(keep.f0[0], off, 1e-4);
    expect(keep.report.decisions[0].status).toBe('out_of_range');
    expect(keep.report.decisions[0].targetMidi).toBeNull();
    expect(keep.report.summary.notesOutOfRange).toBe(1);
    const snap = composeDetailed(raw, null, [{ kind: 'snap', a: 0, b: 20 }], { maxCorrectionCents: 30, outOfRange: 'snap' });
    near(snap.f0[0], a4, 1e-4);
    expect(snap.report.decisions[0].status).toBe('corrected');
  });

  it('预设：hard 即时贴合；natural 起始不会瞬间跳满', () => {
    const off = a4 * 2 ** (0.5 / 12); // 高 50 cents
    const raw = held(off, 30);
    const hard = compose(raw, null, [{ kind: 'snap', a: 0, b: 30 }], TUNE_PRESETS.hard);
    near(hard[0], a4, 1e-4);
    const natural = compose(raw, null, [{ kind: 'snap', a: 0, b: 30 }], TUNE_PRESETS.natural);
    // 第一帧只走一小段（S 曲线从静止/零速度起步，不会像 hard 那样瞬间跳满）
    expect(natural[0]).toBeGreaterThan(a4);
    expect(off - natural[0]).toBeLessThan((off - a4) * 0.3);
    // 300ms 后基本到位
    expect(Math.abs(midiOf(natural[29]) - 69)).toBeLessThan(0.01);
  });

  it('retuneMs 一阶平滑：开始渐入、后段贴近目标，且不改变 unvoiced 0 帧', () => {
    const off = a4 * 2 ** (0.4 / 12); // +40 cents
    const raw = new Float32Array([...held(off, 30), 0, off]);
    const out = compose(raw, null, [{ kind: 'snap', a: 0, b: 32 }], { retuneMs: 60, toleranceCents: 0 });
    expect(out[0]).toBeLessThan(off);
    expect(out[0]).toBeGreaterThan(a4);
    expect(Math.abs(midiOf(out[28]) - 69)).toBeLessThan(0.02);
    expect(out[30]).toBe(0);
    expect(out[31]).toBeLessThan(off);
  });
});
