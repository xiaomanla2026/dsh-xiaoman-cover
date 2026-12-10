import { describe, expect, it } from 'vitest';
import { autoNotes, compose, hzOf, midiOf, noteName, notesOf } from '../src/pitch';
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

  it('中间断开（0）就分成两个音', () => {
    const f = new Float32Array([...held(a4, 10), ...held(0, 4), ...held(a4, 10)]);
    const notes = autoNotes(f);
    expect(notes).toHaveLength(2);
    expect(notes[1].a).toBe(14);
  });

  it('跳超过 0.8 个半音算新音', () => {
    const g4 = 440 / 2 ** (2 / 12); // 比 A4 低两个半音
    const f = new Float32Array([...held(a4, 10), ...held(g4, 10)]);
    expect(autoNotes(f)).toHaveLength(2);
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
