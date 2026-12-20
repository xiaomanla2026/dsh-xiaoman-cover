/** Display defaults for Settings → path fields (pure, no class state). Empty setting = this resolved path. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { msstComplete } from '../recipe';
import { ASR_CLI_NAME } from '../setup';
import type { ToolPaths } from '../paths';

export interface PathDefaultInput {
  paths: ToolPaths;
  dataDir: string;
  setupPython: string;
  shelfDir: string;
}

export function computePathDefaults({ paths: p, dataDir, setupPython, shelfDir }: PathDefaultInput): Record<string, string> {
  const MSST = p.msstHome && msstComplete(p.msstHome) ? p.msstHome
    : p.installDir && msstComplete(join(p.installDir, 'msst')) ? join(p.installDir, 'msst')
      : join(dataDir, 'msst');
  const pick = (v: string | undefined, d: string) => (v && v.trim() ? v.trim() : d);
  const karaFraz = join(MSST, 'pretrain', 'bs_roformer_karaoke_frazer_becruily.ckpt');
  const karaCfgFraz = join(MSST, 'configs', 'config_karaoke_frazer_becruily.yaml');
  const uvrModels = [
    join(shelfDir, 'uvr5', 'app', 'models'),
    join('F:\\', 'UVR5', 'app', 'models'),
    join('C:\\', 'UVR5', 'app', 'models'),
  ].find((x) => existsSync(x)) ?? '';
  const uvrManaged = join(shelfDir, 'uvr6');
  const uvrManagedReady = ['MDX_Net_Models/Kim_Vocal_2.onnx', 'MDX_Net_Models/UVR_MDXNET_KARA.onnx', 'VR_Models/UVR-DeEcho-DeReverb.pth']
    .every((rel) => existsSync(join(uvrManaged, rel)));
  return {
    msstPython: pick(p.msstPython, setupPython),
    msstHome: MSST,
    logicCfg: pick(p.logicCfg, join(MSST, 'configs', 'logic_pro_config_v1.yaml')),
    logicCkpt: pick(p.logicCkpt, join(MSST, 'pretrain', 'logic_roformer.pt')),
    karaCkpt: pick(p.karaCkpt, existsSync(karaFraz) ? karaFraz : join(MSST, 'pretrain', 'mel_band_roformer_karaoke_becruily.ckpt')),
    karaCfg: pick(p.karaCfg, existsSync(karaCfgFraz) ? karaCfgFraz : join(MSST, 'configs', 'config_karaoke_becruily.yaml')),
    dereverbCkpt: pick(p.dereverbCkpt, join(MSST, 'pretrain', 'dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt')),
    dereverbCfg: pick(p.dereverbCfg, join(MSST, 'configs', 'dereverb_mel_band_roformer_anvuew.yaml')),
    msstEntry: pick(p.msstEntry, ''),
    svcUrl: pick(p.svcUrl, 'http://127.0.0.1:9881'),
    asrCli: pick(p.asrCli, join(dataDir, 'asr', ASR_CLI_NAME)),
    asrModel: pick(p.asrModel, join(dataDir, 'asr', 'qwen3-asr-1.7b-q8_0.gguf')),
    asrAligner: pick(p.asrAligner, join(dataDir, 'asr', 'qwen3-forced-aligner-0.6b-q8_0.gguf')),
    whisperCli: pick(p.whisperCli, join(dataDir, 'asr', 'whisper-cli.exe')),
    whisperGgml: pick(p.whisperGgml, join(dataDir, 'asr', 'ggml-large-v3.bin')),
    modelsDir: shelfDir,
    // 留空 = 用插件内置的 UVR6 推理源码（约 21MB）+ 学歌环境的 torch/ROCm，不依赖 UVR6 安装包
    uvr6Cli: pick(p.uvr6Cli, ''),
    uvr6ModelsDir: pick(p.uvr6ModelsDir, uvrManagedReady ? uvrManaged : (uvrModels || (existsSync(uvrManaged) ? uvrManaged : ''))),
  };
}
