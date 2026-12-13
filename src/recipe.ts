/**
 * Recipe: nine stages of song learning, each choosing one approach (or off). Built-in "recommended" and "fast", plus custom.
 * When learning a song, translate the current recipe + downloaded models + installed engines + selected voice into the config prepare.py needs (one per song, stored in the song's directory).
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { type Catalog, type RecipeUse, type Shelf } from './shelf';
import type { Setup } from './setup';
import type { Voice } from './voices';
import type { ToolPaths } from './index';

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
const KNOWN_STEPS = new Set(['load', 'separate', 'karaoke', 'dereverb', 'opentune', 'lyrics', 'pitch', 'key', 'convert', 'analyze', 'mix', 'denoise', 'deess', 'enhance', 'loudnorm']);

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
export function chainOf(use: RecipeUse): Array<{ id: string; params?: Record<string, unknown> }> {
  if (use.steps?.length) {
    const bad = use.steps.filter((s) => !KNOWN_STEPS.has(s.id)).map((s) => s.id);
    if (bad.length) throw new Error(`链路里有不认识的步骤：${bad.join('、')}（可用的见 assets/steps.json）`);
    for (const need of ['load', 'separate', 'key', 'convert', 'mix']) {
      if (!use.steps.some((s) => s.id === need)) throw new Error(`链路缺少必选步骤「${need}」——后面的步骤要用它的结果`);
    }
    if (use.steps.some((s) => s.id === 'karaoke') && !use.karaoke) throw new Error('链路里有「拆主唱」，但配方没选拆主唱模型');
    if (use.steps.some((s) => s.id === 'dereverb') && !use.dereverb) throw new Error('链路里有「去混响」，但配方没选去混响模型');
    return use.steps;
  }
  const out: Array<{ id: string }> = [{ id: 'load' }, { id: 'separate' }];
  if (use.karaoke) out.push({ id: 'karaoke' });
  if (use.dereverb) out.push({ id: 'dereverb' });
  // 修音准修的是原唱干声，放在换声前；换声会重新生成唱腔，修音痕迹不会留在成品上
  if (use.opentune) out.push({ id: 'opentune' });
  if (use.pitch) out.push({ id: 'pitch' });
  out.push({ id: 'key' }, { id: 'convert' });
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

export async function buildConfig(catalog: Catalog, use: RecipeUse, shelf: Shelf, setup: Setup, voice: Voice | null, paths: Partial<ToolPaths> = {}, dataDir = '', lyricCovered = false): Promise<{ config: Record<string, unknown>; key: number | null }> {
  // 2026-11-29 portability: songs can be learned without an imported voice model (the voice conversion step degrades to the original vocal), no longer a hard blocker.
  for (const id of modelsFor(use)) {
    if (lyricCovered && id === 'whisper-large-v3') continue;   // lyrics go through Qwen; the whisper fallback is allowed even if its model isn't downloaded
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
  const sep = use.separate === 'logic-roformer'
    ? { type: 'bs_roformer', config: GPU.logicCfg, checkpoint: GPU.logicCkpt, msst: true }
    : use.separate === 'sep-deux'
      ? { type: 'mel_band_roformer', config: MSST + '/configs/config_deux_becruily.yaml', checkpoint: MSST + '/pretrain/becruily_deux.ckpt', msst: true }
      : { ...needModel(use.separate, 'PolarFormer 分离'), msst: false };
  const kara = use.karaoke === 'kara-becruily'
    ? { type: 'mel_band_roformer', config: GPU.karaCfg, checkpoint: GPU.karaCkpt }
    : use.karaoke === 'kara-frazer'
      ? { type: 'bs_roformer', config: MSST + '/configs/config_karaoke_frazer_becruily.yaml', checkpoint: MSST + '/pretrain/bs_roformer_karaoke_frazer_becruily.ckpt' }
      : use.karaoke ? needModel(use.karaoke, '拆主唱') : null;
  const derev = use.dereverb
    ? (use.dereverb === 'derev-anvuew' ? { type: 'mel_band_roformer', config: GPU.dereverbCfg, checkpoint: GPU.dereverbCkpt } : needModel(use.dereverb, '去混响'))
    : null;
  // when the machine changed but the path wasn't filled in, stop and say clearly what's missing, instead of waiting for python to report "file not found"
  if (!existsSync(GPU.py)) throw new Error('还没装分离模型：找不到 ' + GPU.py + '。去学歌页点一次「一键准备」');
  if (!existsSync(GPU.home)) throw new Error('还没装分离模型：' + GPU.home + ' 不存在。去学歌页点一次「一键准备」，它会自动装（约 1.8GB）');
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
  const config: Record<string, unknown> = {
    msstPython: GPU.py,
    msstDir: GPU.home,
    msstEntry: GPU.entry,
    separator: { type: sep.type, config: sep.config, checkpoint: sep.checkpoint },
    separateInstrumental: use.separate === 'sep-deux',
    ...(kara ? { karaoke: kara } : {}),
    ...(derev ? { dereverb: derev } : {}),
    python: setup.python,
    home: dataDir,
    opentune: use.opentune === true,
    model: voice?.model ?? '',
    ...(use.lyrics ? { whisperModel: shelf.path(use.lyrics) } : {}),
    pitchFix: use.pitch, svc: svcFor(use, setup),
    steps: chainOf(use),
  };
  const key = use.key === 'auto' ? null : use.key === 'none' ? 0 : Number(use.key) || 0;
  return { config, key };
}
