import { describe, expect, it } from 'vitest';
import { buildConfig, chainOf, STEP_PARAM_MAP, validateStepParams, normalizeUse } from '../src/recipe';
import { STEP_SCHEMAS, STEP_SCHEMA_BY_ID } from '../src/stepSchema';
import type { RecipeUse } from '../src/shelf';

const FAST: RecipeUse = { separate: 'sep-deux', karaoke: null, dereverb: null, lyrics: null, pitch: true };
const uvr6 = {
  cli: '', modelsDir: '', model: 'Kim Vocal 2', method: 'mdx',
  karaokeModel: 'UVR-MDX-NET Karaoke', karaokeMethod: 'mdx',
  dereverbModel: 'UVR-DeEcho-DeReverb', dereverbMethod: 'vr',
  ensembleModels: [], ensembleAlgorithm: 'Max Spec/Min Spec',
};
const shelf = { installed: async () => true, model: () => undefined, dir: '/tmp/models' } as any;
const setup = { gpu: null, python: 'py', engineSrc: '/tmp/engine' } as any;
const catalog = { mirror: '', models: [], steps: [], recipes: [] } as any;

describe('步骤参数 schema（M0）', () => {
  it('16 个步骤都有 schema，id 与步骤库一致', () => {
    expect(STEP_SCHEMAS.length).toBe(16);
    expect(Object.keys(STEP_SCHEMA_BY_ID).sort()).toEqual([
      'analyze', 'convert', 'deess', 'denoise', 'dereverb', 'duet', 'duet2', 'enhance', 'karaoke', 'load',
      'loudnorm', 'lyrics', 'mix', 'opentune', 'pitch', 'separate',
    ]);
    for (const s of STEP_SCHEMAS) {
      expect(Array.isArray(s.params)).toBe(true);
      expect(typeof s.group).toBe('string');
    }
  });

  it('参数键名后端都认识：schema 键与 STEP_PARAM_MAP 一一对应', () => {
    for (const s of STEP_SCHEMAS) {
      const mapped = STEP_PARAM_MAP[s.id] ?? {};
      for (const p of s.params) {
        expect(mapped[p.key], `${s.id}.${p.key} 没有映射到 cfg 键`).toBeTruthy();
      }
      for (const k of Object.keys(mapped)) {
        expect(s.params.some((p) => p.key === k), `${s.id}.${k} 不在 schema 白名单里`).toBe(true);
      }
    }
    const pitch = Object.fromEntries(STEP_SCHEMA_BY_ID.pitch.params.map((p) => [p.key, p.default]));
    expect(pitch).toMatchObject({ toleranceCents: 10, strength: 0.2, maxCorrectionCents: 30, preserveVibrato: true });
  });
});

describe('validateStepParams：白名单 + 类型 + 范围 clamp', () => {
  it('超范围 clamp，数字字符串转数字', () => {
    expect(validateStepParams('pitch', { toleranceCents: 80, strength: '0.5', preserveVibrato: false }))
      .toEqual({ toleranceCents: 50, strength: 0.5, preserveVibrato: false });
    expect(validateStepParams('mix', { harmonyMix: -1, accompanimentMix: 9 }))
      .toEqual({ harmonyMix: 0, accompanimentMix: 1.5 });
    expect(validateStepParams('pitch', {})).toEqual({});
    expect(validateStepParams('pitch', undefined)).toEqual({});
  });

  it('未知键 / 类型错 / 未知步骤给中文错误', () => {
    expect(() => validateStepParams('pitch', { madeUp: 1 })).toThrow(/madeUp/);
    expect(() => validateStepParams('pitch', { strength: '很准' })).toThrow(/strength/);
    expect(() => validateStepParams('pitch', { preserveVibrato: 'yes' })).toThrow(/preserveVibrato/);
    expect(() => validateStepParams('madeUp', { x: 1 })).toThrow(/不认识的步骤/);
  });
});

describe('chainOf / normalizeUse（M1）', () => {
  it('旧自定义配方只有 id：输出与原样一致，不凭空多出 params', () => {
    const use: RecipeUse = { ...FAST, steps: [{ id: 'load' }, { id: 'separate' }, { id: 'pitch' }, { id: 'convert' }, { id: 'mix' }] };
    expect(chainOf(use)).toEqual([{ id: 'load' }, { id: 'separate' }, { id: 'pitch' }, { id: 'convert' }, { id: 'mix' }]);
  });

  it('没有 steps 的旧配方（推荐/快速/轻量）链不变', () => {
    const fast = chainOf(FAST).map((s) => s.id);
    expect(fast).toEqual(['load', 'separate', 'pitch', 'convert', 'analyze', 'mix', 'lyrics']);
    const rec = chainOf({ separate: 'logic-roformer', karaoke: 'kara-becruily', dereverb: 'derev-anvuew', lyrics: 'whisper-large-v3', pitch: true, opentune: false });
    expect(rec.every((s) => !('params' in s))).toBe(true);
    expect(rec.map((s) => s.id)).toEqual(['load', 'separate', 'karaoke', 'dereverb', 'pitch', 'convert', 'analyze', 'mix', 'lyrics']);
  });

  it('自定义 steps 的 params 保留并 clamp', () => {
    const use: RecipeUse = { ...FAST, steps: [
      { id: 'load', params: { maxSec: 300 } }, { id: 'separate' },
      { id: 'pitch', params: { toleranceCents: 999, strength: 0.5 } },
      { id: 'convert' }, { id: 'mix', params: {} },
    ] };
    expect(chainOf(use)).toEqual([
      { id: 'load', params: { maxSec: 300 } }, { id: 'separate' },
      { id: 'pitch', params: { toleranceCents: 50, strength: 0.5 } },
      { id: 'convert' }, { id: 'mix' },
    ]);
    const normalized = normalizeUse(use);
    expect(normalized.steps?.[2]).toEqual({ id: 'pitch', params: { toleranceCents: 50, strength: 0.5 } });
    expect(normalized.steps?.[4]).toEqual({ id: 'mix' });
  });

  it('非法参数在 chainOf 就报错', () => {
    expect(() => chainOf({ ...FAST, steps: [
      { id: 'load' }, { id: 'separate' }, { id: 'pitch', params: { bogus: 1 } }, { id: 'convert' }, { id: 'mix' },
    ] })).toThrow(/bogus/);
  });
});

describe('buildConfig：参数落到 cfg 兼容键（M1）', () => {
  it('所有步骤参数都进了 cfg，steps 里保留 params', async () => {
    const use: RecipeUse = { ...FAST, steps: [
      { id: 'load', params: { maxSec: 300 } },
      { id: 'separate' },
      { id: 'pitch', params: { toleranceCents: 20, strength: 0.5, maxCorrectionCents: 80, preserveVibrato: false } },
      { id: 'convert', params: { step: 30, chunkSec: 0 } },
      { id: 'mix', params: { harmonyMix: 0.3, accompanimentMix: 0.7 } },
      { id: 'denoise', params: { nf: -35 } },
      { id: 'deess', params: { intensity: 0.8 } },
      { id: 'enhance', params: { highpassHz: 90, presenceGainDb: 4, compressorRatio: 3 } },
      { id: 'loudnorm', params: { I: -16, TP: -2, LRA: 8 } },
    ] };
    const { config } = await buildConfig(catalog, use, shelf, setup, null, {}, '', false, uvr6);
    expect(config.maxSec).toBe(300);
    expect(config.pitchParams).toEqual({ tuning: { toleranceCents: 20, strength: 0.5, maxCorrectionCents: 80, preserveVibrato: false } });
    expect(config.svc).toMatchObject({ step: 30, chunkSec: 0 });
    expect(config.harmonyMix).toBe(0.3);
    expect(config.accompanimentMix).toBe(0.7);
    expect(config.denoiseNf).toBe(-35);
    expect(config.deessIntensity).toBe(0.8);
    expect(config.enhanceParams).toEqual({ highpassHz: 90, presenceGainDb: 4, compressorRatio: 3 });
    expect(config.loudnormParams).toEqual({ I: -16, TP: -2, LRA: 8 });
    const steps = config.steps as Array<{ id: string; params?: Record<string, unknown> }>;
    expect(steps.find((s) => s.id === 'pitch')?.params).toEqual({ toleranceCents: 20, strength: 0.5, maxCorrectionCents: 80, preserveVibrato: false });
    expect(steps.find((s) => s.id === 'load')?.params).toEqual({ maxSec: 300 });
  });

  it('旧配方不回归：没有 params 时 cfg 不带新键，svc 仍走旧规则', async () => {
    const a = await buildConfig(catalog, FAST, shelf, setup, null, {}, '', false, uvr6);
    expect(a.config.steps).toEqual([{ id: 'load' }, { id: 'separate' }, { id: 'pitch' }, { id: 'convert' }, { id: 'analyze' }, { id: 'mix' }, { id: 'lyrics' }]);
    expect(a.config.svc).toEqual({ chunkSec: 0, step: 25 });
    for (const k of ['maxSec', 'pitchParams', 'harmonyMix', 'accompanimentMix', 'denoiseNf', 'deessIntensity', 'enhanceParams', 'loudnormParams']) {
      expect(a.config[k], k).toBeUndefined();
    }
    const b = await buildConfig(catalog, { ...FAST, svc: { step: 50, chunkSec: 60 } }, shelf, setup, null, {}, '', false, uvr6);
    expect(b.config.svc).toEqual({ chunkSec: 60, step: 50 });
  });

  it('旧自定义配方（steps 只有 id）仍按旧规则，写进 steps 的参数优先于 use.svc', async () => {
    const old: RecipeUse = { ...FAST, svc: { step: 50, chunkSec: 60 }, steps: [{ id: 'load' }, { id: 'separate' }, { id: 'pitch' }, { id: 'convert' }, { id: 'mix' }] };
    const a = await buildConfig(catalog, old, shelf, setup, null, {}, '', false, uvr6);
    expect(a.config.svc).toEqual({ chunkSec: 60, step: 50 });
    const withParam: RecipeUse = { ...old, steps: old.steps!.map((s) => s.id === 'convert' ? { ...s, params: { step: 35 } } : s) };
    const b = await buildConfig(catalog, withParam, shelf, setup, null, {}, '', false, uvr6);
    expect(b.config.svc).toEqual({ chunkSec: 60, step: 35 });
  });

  it('buildConfig 遇到非法参数抛中文错误', async () => {
    const bad: RecipeUse = { ...FAST, steps: [{ id: 'load' }, { id: 'separate' }, { id: 'pitch', params: { bogus: 1 } }, { id: 'convert' }, { id: 'mix' }] };
    await expect(buildConfig(catalog, bad, shelf, setup, null, {}, '', false, uvr6)).rejects.toThrow(/bogus/);
  });
});
