import { describe, expect, it } from 'vitest';
import { audioContentType, clampMaxSec, validRecipeChoice } from '../src/index';
import { normalizeUvr6Ensemble } from '../src/recipe';
import { readFileSync } from 'node:fs';
import { CONTENTVEC_URLS, DDSP_SRC_URLS, NSF_URLS, RMVPE_URLS, RMVPE_ZIP_URLS, SEP_MODELS } from '../src/setup/constants';
import { join } from 'node:path';

describe('audioContentType：/audio 按扩展名给正确 MIME', () => {
  it('flac / wav / mp3 三种都对（含大写扩展名）', () => {
    expect(audioContentType('F:/songs/01/mix.flac')).toBe('audio/flac');
    expect(audioContentType('F:\\songs\\01\\MIX.FLAC')).toBe('audio/flac');
    expect(audioContentType('F:/songs/01/edit/dry.wav')).toBe('audio/wav');
    expect(audioContentType('F:/songs/01/mix.mp3')).toBe('audio/mpeg');
  });
});

describe('normalizeUvr6Ensemble：合奏配置校验', () => {
  it('去重并保留合法标签与算法', () => {
    const r = normalizeUvr6Ensemble(['MDX-Net: MB-Roformer-Kim', 'MDX-Net: voc_fv7.ckpt', 'MDX-Net: MB-Roformer-Kim', ' '], ' Max Spec/Min Spec ');
    expect(r.models).toEqual(['MDX-Net: MB-Roformer-Kim', 'MDX-Net: voc_fv7.ckpt']);
    expect(r.algorithm).toBe('Max Spec/Min Spec');
  });
  it('少于 2 个模型视为未启用合奏', () => {
    expect(normalizeUvr6Ensemble(['MDX-Net: A'], 'Max Spec/Min Spec')).toEqual({ models: [], algorithm: '' });
    expect(normalizeUvr6Ensemble(undefined, undefined)).toEqual({ models: [], algorithm: '' });
  });
  it('非法标签 / 架构 / 算法会报清楚的中文错误', () => {
    expect(() => normalizeUvr6Ensemble(['foo', 'bar'], 'Max Spec/Min Spec')).toThrow(/合奏模型格式不对/);
    expect(() => normalizeUvr6Ensemble(['Unknown: A', 'MDX-Net: B'], 'Max Spec/Min Spec')).toThrow(/合奏模型格式不对/);
    expect(() => normalizeUvr6Ensemble(['MDX-Net: A', 'MDX-Net: B'], 'Bogus/Thing')).toThrow(/合奏算法不认识/);
    expect(() => normalizeUvr6Ensemble(['MDX-Net: A', 'MDX-Net: B'], 'Max Spec')).toThrow(/合奏算法不认识/);
  });
});


describe('MSST 默认配方：不再用单输出模型走相减伴奏', () => {
  const cat = JSON.parse(readFileSync(join(__dirname, '..', 'assets', 'catalog.json'), 'utf8')) as { recipes: Array<{ id: string; use: { separate: string } }> };
  const use = (id: string) => cat.recipes.find((r) => r.id === id)!.use.separate;
  it('推荐 = Logic 六轨；fast/light/custom = deux 直出双轨', () => {
    expect(use('recommended')).toBe('logic-roformer');
    expect(use('fast')).toBe('sep-deux');
    expect(use('light')).toBe('sep-deux');
    expect(use('custom')).toBe('sep-deux');
  });
});


describe('配置白名单校验（maxSec / 配方）', () => {
  it('maxSec 拒绝 Infinity/NaN/负数，并把过大值夹到 7200', () => {
    expect(clampMaxSec(Infinity)).toBe(600);
    expect(clampMaxSec(NaN)).toBe(600);
    expect(clampMaxSec(-5)).toBe(600);
    expect(clampMaxSec(1e309)).toBe(600);
    expect(clampMaxSec(99999)).toBe(7200);
    expect(clampMaxSec(300)).toBe(300);
    expect(clampMaxSec(1)).toBe(10);
  });
  it('配方只允许 known id；custom 必须是对象', () => {
    expect(validRecipeChoice({ id: 'recommended' })).toBe(true);
    expect(validRecipeChoice({ id: 'light' })).toBe(true);
    expect(validRecipeChoice({ id: 'custom', custom: { separate: 'sep-deux' } })).toBe(true);
    expect(validRecipeChoice({ id: 'custom' })).toBe(false);
    expect(validRecipeChoice({ id: 'custom', custom: [] })).toBe(false);
    expect(validRecipeChoice({ id: 'nope' })).toBe(false);
    expect(validRecipeChoice(null)).toBe(false);
  });
});


describe('国内无代理下载源（首源必须国内可达）', () => {
  it('ContentVec / DDSP / NSF / RMVPE / Kim 配置首源不依赖被墙外站', () => {
    expect(CONTENTVEC_URLS[0]).toContain('hf-mirror.com');
    expect(DDSP_SRC_URLS[0]).toContain('gh-proxy.com');
    expect(NSF_URLS[0]).toContain('gh-proxy.com');
    // 2026-12-20：lj1995 的 rmvpe.pt 现在是 rmvpe2（181MB，缺 model 键）不能用；改走自己的魔搭镜像（国内可达），GitHub 官方 230917 zip 兜底
    expect(RMVPE_URLS[0]).toContain('modelscope.cn');
    expect(RMVPE_URLS.join(' ')).not.toContain('lj1995/VoiceConversionWebUI');
    expect(RMVPE_ZIP_URLS[0]).toContain('yxlllc/RMVPE/releases/download/230917/rmvpe.zip');
    const kimCfg = SEP_MODELS.find((m) => m.name === 'config_vocals_mel_band_roformer_kj.yaml');
    expect(kimCfg?.urls[0]).toContain('gh-proxy.com');
  });
});
