/**
 * Recipe: nine stages of song learning, each choosing one approach (or off). Built-in "recommended" and "fast", plus custom.
 * When learning a song, translate the current recipe + downloaded models + installed engines + selected voice into the config prepare.py needs (one per song, stored in the song's directory).
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { type Catalog, type RecipeUse, type Shelf } from './shelf';
import type { Setup } from './setup';
import type { Voice } from './voices';
import type { ToolPaths } from './paths';
import { STEP_SCHEMA_BY_ID, type StepParamDef, type StepParamValue, type StepSchema } from './stepSchema';

export interface RecipeChoice {
  /** built-in recipe id, or custom */
  id: string;
  /** used when id is custom */
  custom?: RecipeUse;
}

export function resolveRecipe(catalog: Catalog, choice: RecipeChoice): { id: string; name: string; use: RecipeUse } {
  if (choice.id === 'custom' && choice.custom) return { id: 'custom', name: '自定义', use: choice.custom };
  const r = catalog.recipes.find((x) => x.id === choice.id) ?? catalog.recipes[0];
  return { id: r.id, name: r.name, use: r.use };
}

/** which models this recipe still needs from the shelf */
export function modelsFor(use: RecipeUse): string[] {
  // 2026-11-29 fork: the weights for separation / vocal extraction / dereverb all live on the MSST-GUI side (paths in settings); the shelf only handles the lyrics model.
  // dereverb used to be downloaded from the shelf, now it uses paths.dereverbCkpt, so it's no longer required here — otherwise people switching machines would get stuck on "still missing models".
  return [use.lyrics].filter((x): x is string => !!x);
}

/** ids of the execution steps (kept in sync with assets/steps.json and STEP_IDS in prepare.py) */
const KNOWN_STEPS = new Set(['load', 'separate', 'duet', 'duet2', 'karaoke', 'dereverb', 'opentune', 'lyrics', 'pitch', 'convert', 'analyze', 'mix', 'denoise', 'deess', 'enhance', 'loudnorm']);

/** (stepId, 参数键) → cfg 键路径；与 pipeline.py 的 apply_step_params_to_cfg 一一对应。 */
export const STEP_PARAM_MAP: Record<string, Record<string, string>> = {
  load: { maxSec: 'maxSec' },
  pitch: {
    toleranceCents: 'pitchParams.tuning.toleranceCents',
    strength: 'pitchParams.tuning.strength',
    maxCorrectionCents: 'pitchParams.tuning.maxCorrectionCents',
    preserveVibrato: 'pitchParams.tuning.preserveVibrato',
  },
  convert: { step: 'svc.step', chunkSec: 'svc.chunkSec' },
  mix: { harmonyMix: 'harmonyMix', accompanimentMix: 'accompanimentMix' },
  denoise: { nf: 'denoiseNf' },
  deess: { intensity: 'deessIntensity' },
  enhance: { highpassHz: 'enhanceParams.highpassHz', presenceGainDb: 'enhanceParams.presenceGainDb', compressorRatio: 'enhanceParams.compressorRatio' },
  loudnorm: { I: 'loudnormParams.I', TP: 'loudnormParams.TP', LRA: 'loudnormParams.LRA' },
};

/** 旧版自定义配方里用 params 直接覆盖 cfg 的 4 个键：继续由 prepare.py 提升，不算工作流参数 */
const LEGACY_LIFT_KEYS = new Set(['separator', 'karaoke', 'dereverb', 'whisperModel']);

export type StepChainEntry = { id: string; params?: Record<string, StepParamValue>; backend?: string };

function coerceParam(schema: StepSchema, def: StepParamDef, value: unknown): StepParamValue {
  const where = `步骤「${schema.name}」的参数「${def.label}」（${def.key}）`;
  if (def.type === 'number') {
    if (typeof value === 'boolean') throw new Error(`${where}要是数字`);
    let v: number;
    if (typeof value === 'number') v = value;
    else if (typeof value === 'string' && value.trim() !== '') v = Number(value);
    else throw new Error(`${where}要是数字`);
    if (!Number.isFinite(v)) throw new Error(`${where}要是有限数字`);
    if (def.min !== undefined) v = Math.max(def.min, v);
    if (def.max !== undefined) v = Math.min(def.max, v);
    return v;
  }
  if (def.type === 'switch') {
    if (typeof value !== 'boolean') throw new Error(`${where}要是 true/false`);
    return value;
  }
  if (def.type === 'select') {
    const opts = (def.options ?? []).map((o) => o.value);
    if (!opts.includes(String(value))) throw new Error(`${where}只能是：${opts.join('、')}`);
    return String(value);
  }
  return String(value);
}

/**
 * 白名单 + 类型 + 范围 clamp（与 pipeline.py normalize_step_params 一致）：
 * 只返回显式设置的合法参数；未知键/类型错抛中文错误；超范围钳到 min/max。
 */
export function validateStepParams(stepId: string, raw: unknown): Record<string, StepParamValue> {
  const schema = STEP_SCHEMA_BY_ID[stepId];
  if (!schema) throw new Error(`链路里有不认识的步骤：${stepId}`);
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`步骤「${schema.name}」的参数要是对象`);
  const defs = new Map(schema.params.map((p) => [p.key, p]));
  const out: Record<string, StepParamValue> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (LEGACY_LIFT_KEYS.has(key)) continue;
    if (value === undefined) continue;
    const def = defs.get(key);
    if (!def) throw new Error(`步骤「${schema.name}」没有参数「${key}」`);
    out[key] = coerceParam(schema, def, value);
  }
  return out;
}

/** 校验并规范化一份配方：steps 的 params clamp、空 params 去掉；旧配方（没有 steps）原样浅拷贝。 */
export function normalizeUse(use: RecipeUse): RecipeUse {
  if (!use.steps?.length) return { ...use };
  return { ...use, steps: chainOf(use) };
}

function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (!cur[k] || typeof cur[k] !== 'object' || Array.isArray(cur[k])) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1]] = value;
}

/** 把步骤参数落到 cfg 兼容键（mix → harmonyMix、convert → svc、pitch → pitchParams.tuning…），旧扁平键保留。 */
export function applyStepParamsToConfig(config: Record<string, unknown>, steps: StepChainEntry[]): void {
  for (const step of steps) {
    if (!step.params) continue;
    const map = STEP_PARAM_MAP[step.id] ?? {};
    for (const [key, value] of Object.entries(step.params)) {
      const path = map[key];
      if (path) setPath(config, path, value);
    }
  }
}

/**
 * Whether an MSST directory is "runnable": inference code + three config sets + three weight sets are all there.
 * The MSST-GUI directory filled in by the user has the same structure as the one installed by one-click prepare, so only this check is recognized.
 */
export function msstComplete(home: string): boolean {
  if (!home.trim() || !existsSync(home)) return false;
  // 2026-12-13: 推荐链路改成 kim（货架）+ becruily（货架）；msst 只负责推理代码 + 去混响，
  // 不再强制六轨 logic / 拆主唱权重（快速/轻量配方用货架小模型，旧安装的 MSST-GUI 里多出来的文件也不影响判断）
  const need = [
    'inference.py',
    'utils/audio_utils.py',
    'models',
    'configs/dereverb_mel_band_roformer_anvuew.yaml',
    'pretrain/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
  ];
  return need.every((f) => existsSync(join(home, f)));
}

/**
 * Pipeline: if steps are given, use them as-is (can run one step less, or add a registered step),
 * otherwise infer the default route from the recipe switches — one-to-one with default_chain in prepare.py.
 */
export function chainOf(use: RecipeUse): StepChainEntry[] {
  if (use.steps?.length) {
    const bad = use.steps.filter((s) => !KNOWN_STEPS.has(s.id)).map((s) => s.id);
    if (bad.length) throw new Error(`链路里有不认识的步骤：${bad.join('、')}（可用的见 assets/steps.json）`);
    for (const need of ['load', 'separate', 'pitch', 'convert', 'mix']) {
      if (!use.steps.some((s) => s.id === need)) throw new Error(`链路缺少必选步骤「${need}」——后面的步骤要用它的结果`);
    }
    if (use.steps.some((s) => s.id === 'karaoke') && !use.karaoke) throw new Error('链路里有「拆主唱」，但配方没选拆主唱模型');
    if (use.steps.some((s) => s.id === 'dereverb') && !use.dereverb) throw new Error('链路里有「去混响」，但配方没选去混响模型');
    return use.steps.map((s) => {
      const params = validateStepParams(s.id, s.params);
      const out: StepChainEntry = { id: s.id };
      if (Object.keys(params).length) out.params = params;
      if (s.backend !== undefined) {
        const schema = STEP_SCHEMA_BY_ID[s.id];
        if (schema && !schema.backends.includes(s.backend)) throw new Error(`步骤「${schema.name}」不支持后端「${s.backend}」`);
        out.backend = s.backend;
      }
      return out;
    });
  }
  const out: StepChainEntry[] = [{ id: 'load' }, { id: 'separate' }];
  if (use.karaoke) out.push({ id: 'karaoke' });
  if (use.dereverb) out.push({ id: 'dereverb' });
  // 修音准修的是原唱干声，放在换声前；新自动修音引擎始终在默认链路中
  if (use.opentune) out.push({ id: 'opentune' });
  out.push({ id: 'pitch' });
  out.push({ id: 'convert' });
  out.push({ id: 'analyze' }, { id: 'mix' });
  // 2026-11-30: lyrics go last — once mixing is done the result is complete; lyrics only affect the word PV inside the plugin page
  out.push({ id: 'lyrics' });
  return out;
}

/** build the prepare.py config; throw a human-readable message when something is missing */
/** Chunk length for voice conversion: long songs convert piece by piece so VRAM follows the piece, not the song. */
function svcFor(use: RecipeUse, setup: Setup): { step?: number; chunkSec?: number } {
  // 2026-12-06: 默认整首一次换声（分段会在段边界掉音量、音色变亮，听感明显）。
  // 显存小的卡（<12GB）才默认分段；整首失败时 prepare.py 也会自己退回分段。
  // 推荐/自定义默认 50 步（音色细节比 25 好一截）；快速/轻量本来就图快，默认 25
  const fast = use.separate !== 'logic-roformer';
  const svc: { step?: number; chunkSec?: number } = { chunkSec: 0, step: fast ? 25 : 50, ...(use.svc ?? {}) };
  const mem = setup.gpu?.memoryMB ?? 0;
  if (mem > 0 && mem < 12000) svc.chunkSec = mem < 9000 ? 45 : 75;
  return svc;
}

/** UVR6 合奏（Ensemble）配置校验：>=2 个去重后的 "架构: 模型显示名"，算法是 UVR6 认识的两种组合。 */
const UVR6_ARCHES = new Set(['VR Arc', 'MDX-Net', 'Demucs', 'Apollo']);
const UVR6_ALGS = new Set(['Max Spec', 'Min Spec', 'Median Spec', 'Average Spec', 'Max Wave', 'Min Wave', 'Median Wave', 'Average']);
export function normalizeUvr6Ensemble(models: string[] | undefined, algorithm: string | undefined): { models: string[]; algorithm: string } {
  const clean = [...new Set((models ?? []).map((x) => String(x).trim()).filter(Boolean))];
  if (clean.length < 2) return { models: [], algorithm: '' };
  for (const tag of clean) {
    const m = /^([^:]+): (.+)$/.exec(tag);
    if (!m || !UVR6_ARCHES.has(m[1]) || !m[2].trim()) throw new Error(`UVR6 合奏模型格式不对：${tag}（应像 "MDX-Net: MB-Roformer-Kim"）`);
  }
  const alg = String(algorithm ?? '').trim() || 'Max Spec/Min Spec';
  const parts = alg.split('/').map((x) => x.trim());
  if (parts.length !== 2 || !parts.every((x) => UVR6_ALGS.has(x))) throw new Error(`UVR6 合奏算法不认识：${alg}（应像 "Max Spec/Min Spec"）`);
  return { models: clean, algorithm: parts.join('/') };
}

export async function buildConfig(catalog: Catalog, use: RecipeUse, shelf: Shelf, setup: Setup, voice: Voice | null, paths: Partial<ToolPaths> = {}, dataDir = '', lyricCovered = false, uvr6: { cli: string; modelsDir: string; model: string; method: string; karaokeModel: string; karaokeMethod: string; dereverbModel: string; dereverbMethod: string; ensembleModels?: string[]; ensembleAlgorithm?: string } | null = null): Promise<{ config: Record<string, unknown>; key: number | null }> {
  // 2026-12-16: optional UVR6 backend for separation, karaoke and dereverb. MSST stays the default.
  if (uvr6) {
    // 留空 = 用插件内置的 UVR6 推理源码 + 学歌环境的 torch/ROCm，不需要安装 3GB 的 UVR6
    if (uvr6.cli.trim() && !existsSync(uvr6.cli.trim())) throw new Error('UVR_CLI.exe 不存在：' + uvr6.cli + '（留空则用插件内置 UVR6 推理代码）');
    if (uvr6.modelsDir.trim() && !existsSync(uvr6.modelsDir.trim())) throw new Error('UVR6 模型目录不存在：' + uvr6.modelsDir);
    if (!uvr6.model.trim()) throw new Error('UVR6 分离模型名为空');
    if (use.karaoke && !uvr6.karaokeModel.trim()) throw new Error('UVR6 拆主唱模型名为空');
    if (use.dereverb && !uvr6.dereverbModel.trim()) throw new Error('UVR6 去混响模型名为空');
  }
  // 2026-11-29 portability: songs can be learned without an imported voice model (the voice conversion step degrades to the original vocal), no longer a hard blocker.
  for (const id of modelsFor(use)) {
    if (uvr6 && (id === use.separate || id === use.karaoke || id === use.dereverb)) continue;   // UVR6 replaces these three separation stages
    // 2026-12-19: whisper-large-v3 只是货架备选兜底，不强制下载也不卡学歌（听词走 Qwen 听词组件；没下它时 lyrics.py 会回落 Qwen/无歌词）
    if (id === 'whisper-large-v3') continue;
    if (!(await shelf.installed(id))) throw new Error(`还缺模型「${shelf.model(id)?.name ?? id}」，先在学歌设置里下载`);
  }
  // 2026-11-29 fork: stems go through local MSST (logic_roformer six stems + becruily vocal extraction + anvuew dereverb),
  // inference code and weights both live in MSST-GUI; not from the shelf, and not the plugin's bundled engine/.
  // 2026-11-29 portability: defaults are still the author's machine paths; on another machine fill in your own under settings paths (empty is reported here as a human-readable message, not a crash).
  // 2026-12-01: default to msst/ under the data directory (the "install separation models" step of one-click prepare puts both code and weights here),
  // the MSST-GUI path on the author's machine is only used when filled in explicitly in settings.
  // the user-provided msstHome is used only if "that directory is runnable"; half-filled or deleted falls back to the one installed by one-click prepare, so nobody gets stuck
  const DD = dataDir || process.cwd();
  const MSST = paths.msstHome && msstComplete(paths.msstHome) ? paths.msstHome
    : paths.installDir && msstComplete(join(paths.installDir, 'msst')) ? join(paths.installDir, 'msst')
    : join(DD, 'msst');
  const pick = (v: string | undefined, d: string) => (v && v.trim() ? v.trim() : d);
  const GPU = {
    py: pick(paths.msstPython, setup.python),
    home: MSST,
    // the ROCm build of torch.distributed is incomplete; MSST must go through the plugin's run_msst.py shim (it finds inference.py itself via config_path)
    entry: pick(paths.msstEntry, existsSync(join(setup.engineSrc, '..', 'assets', 'sing', 'run_msst.py')) ? join(setup.engineSrc, '..', 'assets', 'sing', 'run_msst.py') : ''),
    logicCfg: pick(paths.logicCfg, MSST + '/configs/logic_pro_config_v1.yaml'),
    logicCkpt: pick(paths.logicCkpt, MSST + '/pretrain/logic_roformer.pt'),
    karaCfg: pick(paths.karaCfg, MSST + '/configs/config_karaoke_becruily.yaml'),
    karaCkpt: pick(paths.karaCkpt, MSST + '/pretrain/mel_band_roformer_karaoke_becruily.ckpt'),
    dereverbCfg: pick(paths.dereverbCfg, MSST + '/configs/dereverb_mel_band_roformer_anvuew.yaml'),
    dereverbCkpt: pick(paths.dereverbCkpt, MSST + '/pretrain/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt'),
  };
  // 2026-12-03: fast/light recipes take the small models from the shelf (PolarFormer separation, anvuew small karaoke, room dereverb);
  // the recommended recipe keeps the six-stem Logic + becruily + anvuew in the MSST directory.
  const fromShelf = (id: string | null) => {
    if (!id) return null;
    const m = shelf.model(id);
    if (!m?.msst) return null;
    // 2026-12-13: 分离/拆主唱模型的权重随 MSST 放在 msst/pretrain（货架下载就放这里），也要认；老版本在 models/<id>/
    const cands = [
      { cfg: join(MSST, 'pretrain', m.msst.config), ckpt: join(MSST, 'pretrain', m.msst.checkpoint) },
      { cfg: join(shelf.dir, id, m.msst.config), ckpt: join(shelf.dir, id, m.msst.checkpoint) },
    ];
    for (const { cfg, ckpt } of cands) {
      if (existsSync(cfg) && existsSync(ckpt)) return { type: m.msst.type, config: cfg, checkpoint: ckpt };
    }
    return null;
  };
  const needModel = (id: string | null, name: string) => {
    const e = fromShelf(id);
    if (!e) throw new Error(`这个配方要用小模型「${name}」，但还没下载。去「学歌设置 → 模型货架」下载它，或者换回推荐配方`);
    return e;
  };
  const uvrBase = uvr6 ? { engine: 'uvr6', cli: uvr6.cli.trim(), modelsDir: uvr6.modelsDir.trim() } : null;
  // 2026-12-17: UVR6 合奏（Ensemble）：选 >=2 个主分离模型时把人声/伴奏按算法合并；只作用于主分离，拆主唱/去混响仍是单模型
  const uvrEnsemble = uvr6 ? normalizeUvr6Ensemble(uvr6.ensembleModels, uvr6.ensembleAlgorithm) : { models: [], algorithm: '' };
  if (uvrEnsemble.models.length >= 2) {
    // validated tags & algorithm; model count >= 2 → ensemble separator
  }
  const sep: Record<string, any> = uvr6 && uvrBase
    ? { ...uvrBase, model: uvr6.model.trim(), method: uvr6.method || 'mdx', msst: false,
        ...(uvrEnsemble.models.length >= 2 ? { ensembleModels: uvrEnsemble.models, ensembleAlgorithm: uvrEnsemble.algorithm } : {}) }
    : use.separate === 'logic-roformer'
      ? { type: 'bs_roformer', config: GPU.logicCfg, checkpoint: GPU.logicCkpt, msst: true }
      : use.separate === 'sep-deux'
        ? { type: 'mel_band_roformer', config: MSST + '/configs/config_deux_becruily.yaml', checkpoint: MSST + '/pretrain/becruily_deux.ckpt', msst: true }
        : { ...needModel(use.separate, 'PolarFormer 分离'), msst: false };
  const kara: Record<string, any> | null = use.karaoke
    ? (uvr6 && uvrBase
      ? { ...uvrBase, model: uvr6.karaokeModel.trim(), method: uvr6.karaokeMethod || 'mdx', leadStem: 'vocals', backStem: 'instrumental' }
      : use.karaoke === 'kara-becruily'
        ? { type: 'mel_band_roformer', config: GPU.karaCfg, checkpoint: GPU.karaCkpt }
        : use.karaoke === 'kara-frazer'
          ? { type: 'bs_roformer', config: MSST + '/configs/config_karaoke_frazer_becruily.yaml', checkpoint: MSST + '/pretrain/bs_roformer_karaoke_frazer_becruily.ckpt' }
          : needModel(use.karaoke, '拆主唱'))
    : null;
  const derev: Record<string, any> | null = use.dereverb
    ? (uvr6 && uvrBase
      ? { ...uvrBase, model: uvr6.dereverbModel.trim(), method: uvr6.dereverbMethod || 'vr', dryStem: 'no reverb' }
      : use.dereverb === 'derev-anvuew' ? { type: 'mel_band_roformer', config: GPU.dereverbCfg, checkpoint: GPU.dereverbCkpt } : needModel(use.dereverb, '去混响'))
    : null;
  // when the machine changed but the path wasn't filled in, stop and say clearly what's missing, instead of waiting for python to report "file not found"
  if (!uvr6 && !existsSync(GPU.py)) throw new Error('还没装分离模型：找不到 ' + GPU.py + '。去学歌页点一次「一键准备」');
  if (!uvr6 && !existsSync(GPU.home)) throw new Error('还没装分离模型：' + GPU.home + ' 不存在。去学歌页点一次「一键准备」，它会自动装（约 1.8GB）');
  const karaChecks = kara?.type === 'bs_roformer'
    ? [['拆主唱的配置（frazer）', kara.config], ['拆主唱的权重（frazer）', kara.checkpoint]] as const
    : [['拆主唱的配置（karaCfg）', GPU.karaCfg], ['拆主唱的权重（karaCkpt）', GPU.karaCkpt]] as const;
  if (sep.msst) for (const [label, v] of [
    ...(use.separate === 'logic-roformer' ? [
      ['分离的六轨配置（logicCfg）', GPU.logicCfg],
      ['六轨权重（logicCkpt）', GPU.logicCkpt],
    ] as const : []),
    ...(use.separate === 'sep-deux' ? [
      ['deux 的配置', MSST + '/configs/config_deux_becruily.yaml'],
      ['deux 的权重', MSST + '/pretrain/becruily_deux.ckpt'],
    ] as const : []),
    ...karaChecks,
    ['去混响的配置（dereverbCfg）', GPU.dereverbCfg],
    ['去混响的权重（dereverbCkpt）', GPU.dereverbCkpt],
  ] as const) {
    if (!existsSync(v)) throw new Error(`还缺「${label}」：${v} 不存在。留空用插件装的那套，或去「学歌设置 → 路径」填对`);
  }
  const steps = chainOf(use);
  const config: Record<string, unknown> = {
    msstPython: GPU.py,
    msstDir: GPU.home,
    msstEntry: GPU.entry,
    separator: uvr6
      ? { engine: 'uvr6', cli: sep.cli, modelsDir: sep.modelsDir, model: sep.model, method: sep.method,
          ...(sep.ensembleModels ? { ensembleModels: sep.ensembleModels, ensembleAlgorithm: sep.ensembleAlgorithm } : {}) }
      : { type: sep.type, config: sep.config, checkpoint: sep.checkpoint },
    separateInstrumental: !uvr6 && use.separate === 'sep-deux',
    ...(kara ? { karaoke: kara } : {}),
    ...(derev ? { dereverb: derev } : {}),
    python: setup.python,
    home: dataDir,
    opentune: use.opentune === true,
    model: voice?.model ?? '',
    ...(use.lyrics ? { whisperModel: shelf.path(use.lyrics) } : {}),
    pitch: use.pitch, svc: svcFor(use, setup),
    steps,
  };
  // 2026-12-20 工作流：steps[].params 落到 cfg 兼容键（显式参数优先于 use.svc / 显存启发式）；旧配方无 params 时什么都不加
  applyStepParamsToConfig(config, steps);
  // 2026-12-19: 原调翻唱，不再自动移调（伴奏不动）
  const key = 0;
  return { config, key };
}
