import { describe, expect, it } from 'vitest';
import { findUvr6CatalogModel, isUvr6Installed, normUvr6Name, uvr6Requirements, type Uvr6PlanLike } from '../src/studio/uvr6check';

const plan: Uvr6PlanLike = {
  model: 'voc_fv7.ckpt', method: 'mdx',
  karaokeModel: 'mel_band_roformer_karaoke_becruily.ckpt', karaokeMethod: 'mdx',
  dereverbModel: 'dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt', dereverbMethod: 'mdx',
  ensembleModels: [],
};

describe('UVR6 needs：计划要用的模型（P1-2）', () => {
  it('名称归一化：忽略大小写、扩展名、标点', () => {
    expect(normUvr6Name('voc_fv7.ckpt')).toBe(normUvr6Name('VOC-FV7'));
    expect(normUvr6Name('MB-Roformer-Kim')).toBe('mbroformerkim');
    expect(normUvr6Name('')).toBe('');
  });

  it('推荐配方的单模型计划：分离 + 拆主唱 + 去混响都要', () => {
    const reqs = uvr6Requirements(plan, { karaoke: 'kara-becruily', dereverb: 'derev-anvuew' });
    expect(reqs.map((r) => r.key)).toEqual(['separate', 'karaoke', 'dereverb']);
    expect(reqs[0].label).toBe('人声/伴奏分离');
    expect(reqs[1].name).toBe(plan.karaokeModel);
    expect(reqs[2].name).toBe(plan.dereverbModel);
  });

  it('快速/轻量配方没开拆主唱或去混响时，不把它们算缺件', () => {
    expect(uvr6Requirements(plan, { karaoke: null, dereverb: null }).map((r) => r.key)).toEqual(['separate']);
    expect(uvr6Requirements(plan, { karaoke: null, dereverb: 'derev-anvuew' }).map((r) => r.key)).toEqual(['separate', 'dereverb']);
  });

  it('合奏 >=2 个合法标签时：要求每个合奏模型（带架构对应的方法），不再要求单模型', () => {
    const reqs = uvr6Requirements({ ...plan, ensembleModels: ['MDX-Net: MB-Roformer-Kim', 'MDX-Net: voc_fv7.ckpt', 'MDX-Net: MB-Roformer-Kim'] }, { karaoke: null, dereverb: null });
    expect(reqs.map((r) => [r.key, r.name, r.method])).toEqual([
      ['ensemble', 'MB-Roformer-Kim', 'mdx'],
      ['ensemble', 'voc_fv7.ckpt', 'mdx'],
    ]);
    const v = uvr6Requirements({ ...plan, ensembleModels: ['VR Arc: UVR-DeEcho-DeReverb', 'MDX-Net: x'] }, { karaoke: null, dereverb: null });
    expect(v[0].method).toBe('vr');
  });

  it('合奏标签非法或不足 2 个：回退到单模型要求，不误报', () => {
    expect(uvr6Requirements({ ...plan, ensembleModels: ['bad', 'MDX-Net: one'] }, { karaoke: null, dereverb: null }).map((r) => r.key)).toEqual(['separate']);
  });

  it('已装列表匹配：扩展名/大小写不同也算有；方法不同或名字不同算缺', () => {
    const installed = [
      { name: 'UVR-DeEcho-DeReverb', method: 'vr', use: 'dereverb' as const },
      { name: 'MB-Roformer-Kim', method: 'mdx', use: 'separate' as const },
      { name: 'voc_fv7.ckpt', method: 'mdx', use: 'separate' as const },
    ];
    const [ens1, ens2] = uvr6Requirements({ ...plan, ensembleModels: ['MDX-Net: MB-Roformer-Kim', 'MDX-Net: voc_fv7.ckpt'] }, { karaoke: null, dereverb: null });
    expect(isUvr6Installed(ens1, installed)).toBe(true);
    expect(isUvr6Installed(ens2, installed)).toBe(true);
    expect(isUvr6Installed({ key: 'separate', label: '分离', name: 'voc_fv7', method: 'vr' }, installed)).toBe(false);
    expect(isUvr6Installed({ key: 'separate', label: '分离', name: 'Kim Vocal 2', method: 'mdx' }, installed)).toBe(false);
  });

  it('按 uvr6Model 找回 catalog 条目（prepare 下载用）', () => {
    const catalog = { models: [
      { id: 'uvr6-voc-fv7', name: 'voc', uvr6Model: 'voc_fv7.ckpt', bytes: 490000000 },
      { id: 'sep-kim', name: 'Kim', uvr6Model: 'MB-Roformer-Kim', bytes: 100 },
    ] };
    expect(findUvr6CatalogModel(catalog, 'VOC_FV7')?.id).toBe('uvr6-voc-fv7');
    expect(findUvr6CatalogModel(catalog, 'mb-roformer-kim.pt')?.id).toBe('sep-kim');
    expect(findUvr6CatalogModel(catalog, 'kim vocal 2')).toBeUndefined();
  });
});
