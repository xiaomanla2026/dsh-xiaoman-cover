import { describe, expect, it } from 'vitest';
import {
  autoLayout, canToggle, diffSteps, effectiveSteps, enableAll, onlyRequired, resetNodeParams,
  setStepParam, validateWorkflow, type WfStep, type WfUse,
} from '../src/ui2/studio/workflowModel';
import { STEP_SCHEMAS } from '../src/stepSchema';

const FAST: WfUse = { separate: 'sep-deux', karaoke: null, dereverb: null, lyrics: null, pitch: true };
const REC: WfUse = { separate: 'logic-roformer', karaoke: 'kara-becruily', dereverb: 'derev-anvuew', lyrics: 'whisper-large-v3', pitch: true, opentune: false };
const ids = (steps: WfStep[]) => steps.map((s) => s.id);

describe('effectiveSteps：当前生效链', () => {
  it('预设没有 steps 时按开关推导（与旧 TS 链推导一致）', () => {
    expect(ids(effectiveSteps(FAST))).toEqual(['load', 'separate', 'pitch', 'convert', 'analyze', 'mix', 'lyrics']);
    expect(ids(effectiveSteps(REC))).toEqual(['load', 'separate', 'karaoke', 'dereverb', 'pitch', 'convert', 'analyze', 'mix', 'lyrics']);
    expect(ids(effectiveSteps({ ...REC, opentune: true }))).toContain('opentune');
  });
  it('自定义配方有 steps 时原样保留 params', () => {
    const use: WfUse = { ...FAST, steps: [{ id: 'load', params: { maxSec: 300 } }, { id: 'separate' }, { id: 'pitch', params: { toleranceCents: 20 } }, { id: 'convert' }, { id: 'mix', params: { harmonyMix: 0.3 } }] };
    const got = effectiveSteps(use);
    expect(ids(got)).toEqual(['load', 'separate', 'pitch', 'convert', 'mix']);
    expect(got[0].params).toEqual({ maxSec: 300 });
    expect(got[2].params).toEqual({ toleranceCents: 20 });
  });
});

describe('autoLayout：按依赖分层自动布局', () => {
  it('16 个节点都有位置，按依赖层从左到右，节点不重叠', () => {
    const laid = autoLayout(STEP_SCHEMAS);
    expect(Object.keys(laid.positions).sort()).toEqual(STEP_SCHEMAS.map((s) => s.id).sort());
    const x = (id: string) => laid.positions[id].x;
    expect(x('load')).toBeLessThan(x('separate'));
    expect(x('separate')).toBeLessThan(x('karaoke'));
    expect(x('karaoke')).toBeLessThan(x('dereverb'));
    expect(x('dereverb')).toBeLessThan(x('pitch'));
    // pitch 与 convert 都依赖 dereverb → 同一层竖排
    expect(x('pitch')).toBe(x('convert'));
    expect(x('convert')).toBeLessThan(x('mix'));
    expect(x('mix')).toBeLessThan(x('loudnorm'));
    expect(laid.width).toBeGreaterThan(800);
    expect(laid.height).toBeGreaterThan(300);
    const list = Object.entries(laid.positions);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const [a, pa] = list[i]; const [b, pb] = list[j];
      const overlap = Math.abs(pa.x - pb.x) < laid.nodeW && Math.abs(pa.y - pb.y) < laid.nodeH;
      expect(overlap, `${a} 与 ${b} 重叠`).toBe(false);
    }
  });
});

describe('validateWorkflow：链路校验', () => {
  it('合法链：ok，给出启用的必选/可选数', () => {
    const v = validateWorkflow({ ...REC, steps: effectiveSteps(REC) }, STEP_SCHEMAS);
    expect(v.ok).toBe(true);
    expect(v.requiredOn).toBe(5);
    expect(v.optionalOn).toBe(4);
    expect(v.issues.some((i) => i.level === 'error')).toBe(false);
  });
  it('缺必选步骤是 error', () => {
    const v = validateWorkflow({ ...FAST, steps: [{ id: 'load' }, { id: 'separate' }, { id: 'convert' }, { id: 'mix' }] }, STEP_SCHEMAS);
    expect(v.ok).toBe(false);
    expect(v.issues.some((i) => i.level === 'error' && i.text.includes('修音高'))).toBe(true);
  });
  it('依赖顺序反了是 error', () => {
    const v = validateWorkflow({ ...REC, steps: [{ id: 'load' }, { id: 'separate' }, { id: 'karaoke' }, { id: 'dereverb' }, { id: 'pitch' }, { id: 'convert' }, { id: 'analyze' }, { id: 'mix' }].reverse() as WfStep[] }, STEP_SCHEMAS);
    expect(v.ok).toBe(false);
    expect(v.issues.some((i) => i.level === 'error' && i.text.includes('顺序'))).toBe(true);
  });
  it('快速链没有拆主唱/去混响但不算错（兼容 fast 语义），只给提示', () => {
    const v = validateWorkflow({ ...FAST, steps: effectiveSteps(FAST) }, STEP_SCHEMAS);
    expect(v.ok).toBe(true);
    expect(v.issues.some((i) => i.level === 'warn')).toBe(true);
  });
});

describe('canToggle：开关可选步骤的依赖校验', () => {
  it('关闭必选步骤不行', () => {
    const steps = effectiveSteps(REC);
    const r = canToggle(steps, STEP_SCHEMAS, 'pitch', false);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/必选/);
  });
  it('关闭仍被下游依赖的可选步骤不行，先关下游才行', () => {
    let steps = effectiveSteps(REC);
    const r1 = canToggle(steps, STEP_SCHEMAS, 'karaoke', false);
    expect(r1.ok).toBe(false);
    expect(r1.reason).toMatch(/去混响/);
    // 去混响还被「对歌词」依赖着：先关歌词
    const rLyrics = canToggle(steps, STEP_SCHEMAS, 'lyrics', false);
    expect(rLyrics.ok).toBe(true);
    steps = rLyrics.steps!;
    const r2 = canToggle(steps, STEP_SCHEMAS, 'dereverb', false);
    expect(r2.ok).toBe(true);
    steps = r2.steps!;
    const r3 = canToggle(steps, STEP_SCHEMAS, 'karaoke', false);
    expect(r3.ok).toBe(true);
  });
  it('开启节点要求依赖都在链里', () => {
    let steps = effectiveSteps(FAST);
    const r1 = canToggle(steps, STEP_SCHEMAS, 'dereverb', true);
    expect(r1.ok).toBe(false);
    expect(r1.reason).toMatch(/拆主唱/);
    const r2 = canToggle(steps, STEP_SCHEMAS, 'karaoke', true);
    expect(r2.ok).toBe(true);
    steps = r2.steps!;
    expect(steps.some((s) => s.id === 'karaoke')).toBe(true);
    const r3 = canToggle(steps, STEP_SCHEMAS, 'dereverb', true);
    expect(r3.ok).toBe(true);
    const r4 = canToggle(r3.steps!, STEP_SCHEMAS, 'lyrics', true);
    expect(r4.ok).toBe(true);
  });
  it('开关时保留其它步骤的 params', () => {
    const steps: WfStep[] = effectiveSteps(REC).map((s) => s.id === 'pitch' ? { ...s, params: { toleranceCents: 20 } } : s);
    const r = canToggle(steps, STEP_SCHEMAS, 'opentune', true);
    expect(r.ok).toBe(true);
    expect(r.steps!.find((s) => s.id === 'pitch')?.params).toEqual({ toleranceCents: 20 });
  });
});

describe('预设快捷操作与参数编辑', () => {
  it('onlyRequired：只留 5 个必选，保留它们已有的 params', () => {
    const steps: WfStep[] = [
      { id: 'load', params: { maxSec: 240 } }, { id: 'separate' }, { id: 'karaoke' }, { id: 'dereverb' },
      { id: 'pitch', params: { toleranceCents: 15 } }, { id: 'convert' }, { id: 'denoise' }, { id: 'mix', params: { harmonyMix: 0.4 } }, { id: 'lyrics' },
    ];
    const got = onlyRequired(steps);
    expect(ids(got)).toEqual(['load', 'separate', 'pitch', 'convert', 'mix']);
    expect(got.find((s) => s.id === 'pitch')?.params).toEqual({ toleranceCents: 15 });
    expect(got.find((s) => s.id === 'mix')?.params).toEqual({ harmonyMix: 0.4 });
  });
  it('enableAll：16 个步骤都可能启用，顺序符合执行顺序，保留 params', () => {
    const steps: WfStep[] = [...effectiveSteps(FAST).filter((s, i, a) => a.findIndex((x) => x.id === s.id) === i), { id: 'mix', params: { accompanimentMix: 0.5 } }];
    const got = enableAll(steps, STEP_SCHEMAS);
    expect(got.length).toBe(16);
    expect(ids(got)).toEqual(['load', 'separate', 'duet', 'karaoke', 'dereverb', 'pitch', 'convert', 'duet2', 'opentune', 'denoise', 'deess', 'enhance', 'analyze', 'mix', 'loudnorm', 'lyrics']);
    expect(got.find((s) => s.id === 'mix')?.params).toEqual({ accompanimentMix: 0.5 });
  });
  it('setStepParam：设值、改回默认自动去覆盖、清空 params 不带空对象', () => {
    const steps: WfStep[] = effectiveSteps(REC).map((s) => s.id === 'pitch' ? { ...s, params: { toleranceCents: 20 } } : s);
    const def = STEP_SCHEMAS.find((s) => s.id === 'pitch')!.params.find((p) => p.key === 'toleranceCents')!;
    const a = setStepParam(steps, 'pitch', 'toleranceCents', 15, def);
    expect(a.find((s) => s.id === 'pitch')?.params).toEqual({ toleranceCents: 15 });
    const b = setStepParam(steps, 'pitch', 'toleranceCents', Number(def.default), def);
    expect(b.find((s) => s.id === 'pitch')?.params).toBeUndefined();
    const c = setStepParam(steps, 'pitch', 'strength', 0.5, STEP_SCHEMAS.find((s) => s.id === 'pitch')!.params.find((p) => p.key === 'strength')!);
    expect(c.find((s) => s.id === 'pitch')?.params).toEqual({ toleranceCents: 20, strength: 0.5 });
  });
  it('setStepParam：inherit 参数始终显式保存；resetNodeParams 清掉该节点覆盖', () => {
    const def = STEP_SCHEMAS.find((s) => s.id === 'convert')!.params.find((p) => p.key === 'step')!;
    const steps: WfStep[] = effectiveSteps(REC).map((s) => s.id === 'convert' ? { ...s, params: { chunkSec: 90 } } : s);
    const a = setStepParam(steps, 'convert', 'step', 50, def);
    expect(a.find((s) => s.id === 'convert')?.params).toEqual({ chunkSec: 90, step: 50 });
    const b = resetNodeParams(a, 'convert');
    expect(b.find((s) => s.id === 'convert')?.params).toBeUndefined();
  });
});

describe('diffSteps：草稿 vs 已保存，列清楚改了什么（第 7 步）', () => {
  it('没有改动 → 空', () => {
    const saved = effectiveSteps(REC);
    expect(diffSteps(saved, effectiveSteps(REC), STEP_SCHEMAS, REC)).toEqual([]);
  });
  it('改参数 → 混音 · 伴奏比例 → 0.8', () => {
    const saved = effectiveSteps(REC);
    const draft = saved.map((s) => s.id === 'mix' ? { ...s, params: { accompanimentMix: 0.8 } } : s);
    const d = diffSteps(saved, draft, STEP_SCHEMAS, REC, { harmonyMix: 0.6, accompanimentMix: 0.9 });
    expect(d).toEqual(['混音 · 伴奏比例 → 0.8']);
  });
  it('关掉可选节点、开启可选节点、参数恢复默认都各自列一条', () => {
    let draft = effectiveSteps(REC).filter((s) => s.id !== 'lyrics');
    expect(diffSteps(effectiveSteps(REC), draft, STEP_SCHEMAS, REC)).toContain('关闭「对歌词」');
    draft = effectiveSteps(FAST).concat([{ id: 'denoise' }]);
    expect(diffSteps(effectiveSteps(FAST), draft, STEP_SCHEMAS, FAST)).toEqual(['开启「降噪」']);
    const saved = effectiveSteps(REC).map((s) => s.id === 'pitch' ? { ...s, params: { toleranceCents: 25 } } : s);
    const back = saved.map((s) => s.id === 'pitch' ? { id: 'pitch' } : s);
    const d = diffSteps(saved, back, STEP_SCHEMAS, REC);
    expect(d.length).toBe(1);
    expect(d[0]).toContain('修音高 · 音准容差');
    expect(d[0]).toContain('默认');
  });
});
