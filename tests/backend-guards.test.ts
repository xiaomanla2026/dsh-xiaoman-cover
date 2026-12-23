import { describe, expect, it } from 'vitest';
import { normalizeUvr6Ensemble } from '../src/recipe';
import { readFileSync } from 'node:fs';
import { CONTENTVEC_URLS, DDSP_SRC_URLS, NSF_URLS, RMVPE_URLS, RMVPE_ZIP_URLS, SEP_MODELS } from '../src/setup/constants';
import { join } from 'node:path';

// 2026-12-23 Batch 60：Batch32 薄插件化后，旧 full-TS 后端的 audioContentType / clampMaxSec / validRecipeChoice /
// hostDenied 等导出已退役（对应的响应 Content-Type、maxSec 夹取、配方校验、宿主准入由 Rust 核心及宿主自己负责，
// 有 cargo test 与 thin-e2e/实机覆盖）；本文件只保留新代码里仍存在、能直接跑的纯函数与货架常量断言。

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

describe('推荐配方当前默认（2026-12-23 定版）：推荐 = sep-kim；fast/light/custom = sep-deux', () => {
  const cat = JSON.parse(readFileSync(join(__dirname, '..', 'assets', 'catalog.json'), 'utf8')) as {
    recipes: Array<{ id: string; use: { separate: string; svc?: { step?: number; chunkSec?: number }; steps?: Array<{ id: string }> } }>;
  };
  const recipe = (id: string) => cat.recipes.find((r) => r.id === id)!;
  it('推荐用 Kim Mel-RoFormer，其余用 deux 双轨直出伴奏', () => {
    expect(recipe('recommended').use.separate).toBe('sep-kim');
    expect(recipe('fast').use.separate).toBe('sep-deux');
    expect(recipe('light').use.separate).toBe('sep-deux');
    expect(recipe('custom').use.separate).toBe('sep-deux');
  });
  it('推荐配方 9 步、25 步换声 / chunkSec 60、不含 denoise/deess', () => {
    const u = recipe('recommended').use;
    expect(u.svc).toEqual({ chunkSec: 60, step: 25 });
    const ids = (u.steps ?? []).map((s) => s.id);
    expect(ids).toEqual(['load', 'separate', 'karaoke', 'dereverb', 'pitch', 'convert', 'analyze', 'mix', 'lyrics']);
    expect(ids).not.toContain('denoise');
    expect(ids).not.toContain('deess');
    expect(ids).not.toContain('opentune');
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
