/**
 * 配方：学歌九个环节，每个环节选一种做法（或者关掉）。内置「推荐」「快速」，也可以自定义。
 * 学一首歌时，把当前配方 + 下好的模型 + 装好的引擎 + 选中的声音，翻译成 prepare.py 要的配置（每首歌一份，记在歌的目录里）。
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { type Catalog, type RecipeUse, type Shelf } from './shelf';
import type { Setup } from './setup';
import type { Voice } from './voices';
import type { ToolPaths } from './index';

export interface RecipeChoice {
  /** 内置配方的 id，或者 custom */
  id: string;
  /** id 是 custom 时用这个 */
  custom?: RecipeUse;
}

export function resolveRecipe(catalog: Catalog, choice: RecipeChoice): { id: string; name: string; use: RecipeUse } {
  if (choice.id === 'custom' && choice.custom) return { id: 'custom', name: '自定义', use: choice.custom };
  const r = catalog.recipes.find((x) => x.id === choice.id) ?? catalog.recipes[0];
  return { id: r.id, name: r.name, use: r.use };
}

/** 这个配方还要从货架下载哪些模型 */
export function modelsFor(use: RecipeUse): string[] {
  // 2026-11-29 fork：分离 / 拆主唱 / 去混响的权重都在 MSST-GUI 那边（设置里的 paths），货架只管歌词模型。
  // 去混响以前要从货架下一份，现在用 paths.dereverbCkpt，所以这里不再要求它，否则换机器的人会卡在「还缺模型」。
  return [use.lyrics].filter((x): x is string => !!x);
}

/** 执行步骤的 id（和 assets/steps.json、prepare.py 的 STEP_IDS 保持一致） */
const KNOWN_STEPS = new Set(['load', 'separate', 'karaoke', 'dereverb', 'lyrics', 'pitch', 'key', 'convert', 'analyze', 'mix']);

/**
 * 一个 MSST 目录是不是「能跑」：推理代码 + 三套配置 + 三套权重都在。
 * 用户自己填的 MSST-GUI 目录和一键准备装的目录结构一样，所以只认这一种判定。
 */
export function msstComplete(home: string): boolean {
  if (!home.trim() || !existsSync(home)) return false;
  const need = [
    'inference.py',
    'utils/audio_utils.py',
    'models',
    'configs/logic_pro_config_v1.yaml',
    'configs/config_karaoke_becruily.yaml',
    'configs/dereverb_mel_band_roformer_anvuew.yaml',
    'pretrain/logic_roformer.pt',
    'pretrain/mel_band_roformer_karaoke_becruily.ckpt',
    'pretrain/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
  ];
  return need.every((f) => existsSync(join(home, f)));
}

/**
 * 链路：给了 steps 就以它为准（能少跑一步、加一步已登记的步骤），
 * 没给就按配方里的开关推默认路线——和 prepare.py 的 default_chain 一一对应。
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
  if (use.pitch) out.push({ id: 'pitch' });
  out.push({ id: 'key' }, { id: 'convert' }, { id: 'analyze' }, { id: 'mix' });
  // 2026-11-30：对歌词放最后——混音出来成品就完整了，歌词只影响插件页面里的字 PV
  out.push({ id: 'lyrics' });
  return out;
}

/** 生成 prepare.py 的配置；缺什么就抛出一句人话 */
export async function buildConfig(catalog: Catalog, use: RecipeUse, shelf: Shelf, setup: Setup, voice: Voice | null, paths: Partial<ToolPaths> = {}, dataDir = '', lyricCovered = false): Promise<{ config: Record<string, unknown>; key: number | null }> {
  // 2026-11-29 可移植：没导入音色模型也能学歌（换声那步降级成原唱），不再把门堵死。
  for (const id of modelsFor(use)) {
    if (lyricCovered && id === 'whisper-large-v3') continue;   // 听词走 Qwen，whisper 兜底模型没下也放行
    if (!(await shelf.installed(id))) throw new Error(`还缺模型「${shelf.model(id)?.name ?? id}」，先在学歌设置里下载`);
  }
  // 2026-11-29 fork：分轨走本机 MSST（logic_roformer 六轨 + becruily 拆主唱 + anvuew 去混响），
  // 推理代码与权重都在 MSST-GUI 里，不走货架、也不用插件自带的 engine/。
  // 2026-11-29 可移植：默认值仍是作者这台机器的路径，换了机器就在设置 paths 里填自己的（留空会在这里报人话，不崩）。
  // 2026-12-01：默认用数据目录下的 msst/（一键准备的「装分离模型」把代码和权重都放在这里），
  // 作者机器上的 MSST-GUI 路径只在设置里显式填了才用。
  // 用户填的 msstHome 只有在「那个目录能跑」时才用；填了半截/删了目录，退回一键准备装的那份，别让人卡死
  const DD = dataDir || process.cwd();
  const MSST = paths.msstHome && msstComplete(paths.msstHome) ? paths.msstHome : join(DD, 'msst');
  const pick = (v: string | undefined, d: string) => (v && v.trim() ? v.trim() : d);
  const GPU = {
    py: pick(paths.msstPython, setup.python),
    home: MSST,
    // ROCm 版 torch.distributed 残缺，MSST 必须走插件带来的 run_msst.py 垫一层（它自己会按 config_path 找回 inference.py）
    entry: pick(paths.msstEntry, existsSync(join(setup.engineSrc, '..', 'assets', 'sing', 'run_msst.py')) ? join(setup.engineSrc, '..', 'assets', 'sing', 'run_msst.py') : ''),
    logicCfg: pick(paths.logicCfg, MSST + '/configs/logic_pro_config_v1.yaml'),
    logicCkpt: pick(paths.logicCkpt, MSST + '/pretrain/logic_roformer.pt'),
    karaCfg: pick(paths.karaCfg, MSST + '/configs/config_karaoke_becruily.yaml'),
    karaCkpt: pick(paths.karaCkpt, MSST + '/pretrain/mel_band_roformer_karaoke_becruily.ckpt'),
    dereverbCfg: pick(paths.dereverbCfg, MSST + '/configs/dereverb_mel_band_roformer_anvuew.yaml'),
    dereverbCkpt: pick(paths.dereverbCkpt, MSST + '/pretrain/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt'),
  };
  // 换了机器却没填路径时，先停下来说清楚缺什么，别等 python 报“文件不存在”
  if (!existsSync(GPU.py)) throw new Error('还没装分离模型：找不到 ' + GPU.py + '。去学歌页点一次「一键准备」');
  if (!existsSync(GPU.home)) throw new Error('还没装分离模型：' + GPU.home + ' 不存在。去学歌页点一次「一键准备」，它会自动装（约 3.3GB）');
  for (const [label, v] of [
    ['分离的六轨配置（logicCfg）', GPU.logicCfg],
    ['六轨权重（logicCkpt）', GPU.logicCkpt],
    ['拆主唱的配置（karaCfg）', GPU.karaCfg],
    ['拆主唱的权重（karaCkpt）', GPU.karaCkpt],
    ['去混响的配置（dereverbCfg）', GPU.dereverbCfg],
    ['去混响的权重（dereverbCkpt）', GPU.dereverbCkpt],
  ] as const) {
    if (!existsSync(v)) throw new Error(`还缺「${label}」：${v} 不存在。留空用插件装的那套，或去「学歌设置 → 路径」填对`);
  }
  const config: Record<string, unknown> = {
    msstPython: GPU.py,
    msstDir: GPU.home,
    msstEntry: GPU.entry,
    separator: { type: 'bs_roformer', config: GPU.logicCfg, checkpoint: GPU.logicCkpt },
    ...(use.karaoke ? { karaoke: { type: 'mel_band_roformer', config: GPU.karaCfg, checkpoint: GPU.karaCkpt } } : {}),
    ...(use.dereverb ? { dereverb: { type: 'mel_band_roformer', config: GPU.dereverbCfg, checkpoint: GPU.dereverbCkpt } } : {}),
    python: setup.python,
    model: voice?.model ?? '',
    ...(use.lyrics ? { whisperModel: shelf.path(use.lyrics) } : {}),
    pitchFix: use.pitch,
    steps: chainOf(use),
  };
  const key = use.key === 'auto' ? null : use.key === 'none' ? 0 : Number(use.key) || 0;
  return { config, key };
}
