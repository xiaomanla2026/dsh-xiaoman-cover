/** setup 的常量与数据类型：下载地址、模型清单、步骤类型。 */
export type StepState = 'pending' | 'running' | 'done' | 'failed' | 'skipped';
export interface SetupStep { id: string; name: string; state: StepState; detail?: string; sec?: number }
export type Uvr6ModelUse = 'separate' | 'karaoke' | 'dereverb' | 'other';
export interface Uvr6ModelInfo { name: string; method: string; use: Uvr6ModelUse }

export const TSINGHUA = 'https://pypi.tuna.tsinghua.edu.cn/simple';
export const PY_MIRROR = 'https://registry.npmmirror.com/-/binary/python-build-standalone';
export const TORCH = '2.11.0';
// AMD: on Windows only AMD's official ROCm wheels (packaged by TheRock), named torch==<version>+rocm<version>.
// 2.10.0 measured working for MSST separation (17 seconds for 30 seconds of audio); 2.11+rocm fails on bs_roformer with hipErrorInvalidValue, don't upgrade.
export const TORCH_AMD = '2.10.0';
export const AMD_FLAVOR = 'rocm7.13.0';
export const AMD_INDEX = 'https://repo.amd.com/rocm/whl-multi-arch/';   // official source (1.3MB/s, fallback)
export const AMD_MIRROR = 'https://mirrors.nju.edu.cn/rocm-pypi';        // domestic mirror (measured 24MB/s)
/** audio.cpp official Windows Vulkan prebuilt (v0.9.6, measured 87 MB, works on NVIDIA/AMD/Intel; with CPU only it can fall back to the cpu backend) */

// OpenTune（AGPL-3.0 修音软件）带本机控制接口的构建：官方发行版默认关掉了 Control API，
// 这份由我们用官方源码 OPENTUNE_ENABLE_CONTROL_API=ON 编出来，放在 ModelScope 公开模型仓，
// 源码补丁与构建步骤在仓库 README 里（AGPL 要求）。
export const OPENTUNE_REPO = 'https://modelscope.cn/api/v1/models/xiaomanla2026/opentune-control/repo?Revision=master&FilePath=';
/** 国际站（modelscope.ai）同一份文件：国内用户先走 .cn，海外慢或失败时自动换 .ai */
export const OPENTUNE_REPO_INTL = 'https://modelscope.ai/api/v1/models/xiaomanla2026/opentune-control/repo?Revision=master&FilePath=';
export const OPENTUNE_FILES: { name: string; size: number; sha256?: string }[] = [
  { name: 'OpenTune.exe', size: 39339520, sha256: 'ad4919ba321d2bb278d41fa8453c83d4958809e9e7f2f0705fc43c9f8f470fc9' },
  { name: 'OpenTuneOnnxRuntime_1_24_4.dll', size: 17328152, sha256: 'e7eedec6a6f26dc39dc948276a75ef6d2bee3fff944d874ceed0bbd3b97bff40' },
  { name: 'DirectML.dll', size: 18527776, sha256: '9c9e6d822561c6c41b90e6994b3e8857cf1d66dbfb1e0c4c799c7c89b4e92da1' },
  { name: 'fcpe.onnx', size: 43340548, sha256: '013b507acd406de122b61ee497300ac6be082511101bc2136b886e48d9737e5d' },
  { name: 'hifigan.onnx', size: 56616643, sha256: 'b297c0c790dbcfe6b2123d87cc20bf8718969f91ffa3170a198c8fb53686155d' },
];

/** 校验一个已存在的文件：大小必须对；给了 sha256 就再验内容（`.pt`/`.onnx` 这类会被反序列化的产物，光验大小防不住镜像劫持或篡改）。 */

/** audio.cpp's CLI binary name differs by platform (Windows ships audiocpp_cli.exe) */
export const ASR_CLI_NAME = process.platform === 'win32' ? 'audiocpp_cli.exe' : 'audiocpp_cli';
export const AUDIOCPP_VERSION = 'v0.9.6';
// audio.cpp ships both platforms: windows-x64-vulkan.zip and ubuntu-x64-vulkan-portable.tar.gz
export const AUDIOCPP_ASSET = process.platform === 'win32' ? 'windows-x64-vulkan.zip' : 'ubuntu-x64-vulkan-portable.tar.gz';
/**
 * 2026-12-20：audio.cpp 官方发行包先走我们自己的魔搭镜像（原样转载，Apache-2.0，校验值与 GitHub Releases 官方 digest 一致）——
 * 仓库 xiaomanla2026/xiaoman-sing-app 的 third-party/audio.cpp/v0.9.6/（v0.9.6 目录下两份文件）；国内实测单连接 ~4.4–4.7MB/s，分片 36MB/s。国际站 .ai 也传了一份（国内测 ~0.16MB/s，海外用），只作第二顺位兜底。
 * 官方 GitHub 直链/代理（ghfast.top、gh-proxy.com）只留兜底；下载后强制校验大小与 SHA-256（防镜像被替换）。
 */
export const AUDIOCPP_MIRROR = 'https://modelscope.cn/api/v1/models/xiaomanla2026/xiaoman-sing-app/repo?Revision=master&FilePath=';
/** 魔搭国际站（.ai）单独的一份（.cn 与 .ai 仓库不互通，2026-12-20 也上传了同目录同文件；海外/国内站故障时兜底） */
export const AUDIOCPP_MIRROR_INTL = 'https://modelscope.ai/api/v1/models/xiaomanla2026/xiaoman-sing-app/repo?Revision=master&FilePath=';
const AUDIOCPP_PATH = `third-party/audio.cpp/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`;
export const AUDIOCPP_URLS = [
  AUDIOCPP_MIRROR + encodeURIComponent(AUDIOCPP_PATH),
  AUDIOCPP_MIRROR_INTL + encodeURIComponent(AUDIOCPP_PATH),
  `https://ghfast.top/https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
  `https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
  `https://gh-proxy.com/https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
];
/** 官方 GitHub Releases API 给出的 digest（sha256），以及文件字节数 */
export const AUDIOCPP_SHA256 = process.platform === 'win32'
  ? '94c6e1df6d98176eb5f0e3ad6c16e419f548bce3c65ccd8da97abf4c3966a7aa'
  : '9effac5d30a24b86a5de9a9ec37a5b2db77695590cb96ae5e6a580f5588be361';
export const AUDIOCPP_SIZE = process.platform === 'win32' ? 87148788 : 93520711;

/** the two ggufs for lyrics/timing: official audio.cpp GGUF package; if HF is slow use hf-mirror */

export const ASR_MODELS = [
  {
    name: 'qwen3-asr-1.7b-q8_0.gguf',
    size: 2473017600,
    sha256: '3bc2462eca3a3a8f56abcd860d0943ffdc0546547dde55a9d08589607d6f3936',
    urls: [
      'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf',
      'https://modelscope.ai/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf',
      'https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf',
      'https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf',
    ],
  },
  {
    name: 'qwen3-forced-aligner-0.6b-q8_0.gguf',
    size: 1142622368,
    sha256: 'd37d7be5f34ee71a495fe7f391267f1cab88e91b7b7b257df07061eecdea936e',
    urls: [
      'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf',
      'https://modelscope.ai/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf',
      'https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf',
    ],
  },
];

/** voice-conversion engine: official DDSP-SVC 6.3 (not the modified SVC Fusion) */

export const DDSP_SRC_URLS = [
  'https://gh-proxy.com/https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip',
  'https://ghfast.top/https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip',
  'https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip',
];
/** Official 6.3's pretrained pieces we actually use (contentvec / nsf_hifigan), about 400 MB. rmvpe is no longer downloaded: bridge dsvc_server.py defaults to fcpe and train.ts forces fcpe.
 *  contentvec uses the official HF source first (measured 378MB in a dozen seconds); fall back to hf-mirror if direct access from China is slow. */
export const CONTENTVEC_URLS = [
  'https://hf-mirror.com/lengyue233/content-vec-best/resolve/main/pytorch_model.bin',
  'https://huggingface.co/lengyue233/content-vec-best/resolve/main/pytorch_model.bin',
];

export const NSF_URLS = [
  'https://gh-proxy.com/https://github.com/openvpi/vocoders/releases/download/pc-nsf-hifigan-44.1k-hop512-128bin-2025.02/pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.zip',
  'https://ghfast.top/https://github.com/openvpi/vocoders/releases/download/pc-nsf-hifigan-44.1k-hop512-128bin-2025.02/pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.zip',
  'https://github.com/openvpi/vocoders/releases/download/pc-nsf-hifigan-44.1k-hop512-128bin-2025.02/pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.zip',
];

/** DDSP-SVC 6.3 base model: SVCFusion publishes 7 packages on HF (license cc), one per model structure.
 *  `6x512_10x2048` is the 2048×10 one our trainer uses; it unpacks to a plain {'global_step':0,'model':...}
 *  checkpoint, so dropping it in the experiment as model_0.pt makes the official trainer fine-tune from it
 *  instead of training from scratch (from scratch on a few minutes of audio is what produced noisy tails).
 *  Not shipped in the npm package: 1.03 GB, downloaded during one-click prep. */
/** All seven structure packages in SVCFusion/DDSP6.3-Pretrain (the name is <aux layers>x<aux chans>_<layers>x<chans>).
 *  Training's n_aux_layers/n_aux_chans/n_layers/n_chans must match the chosen package, so the UI lets the user pick. */
export interface PretrainPack { id: string; auxLayers: number; auxChans: number; layers: number; chans: number; size: number }
export const PRETRAIN_PACKS: PretrainPack[] = [
  { id: 'ddsp6.3_6x512_6x512', auxLayers: 6, auxChans: 512, layers: 6, chans: 512, size: 98915227 },
  { id: 'ddsp6.3_6x512_6x768', auxLayers: 6, auxChans: 512, layers: 6, chans: 768, size: 149364635 },
  { id: 'ddsp6.3_6x512_6x1024', auxLayers: 6, auxChans: 512, layers: 6, chans: 1024, size: 219737219 },
  { id: 'ddsp6.3_6x512_10x2048', auxLayers: 6, auxChans: 512, layers: 10, chans: 2048, size: 1037295691 },
  { id: 'ddsp6.3_6x1024_6x1024', auxLayers: 6, auxChans: 1024, layers: 6, chans: 1024, size: 329303339 },
  { id: 'ddsp6.3_10x1024_6x1024', auxLayers: 10, auxChans: 1024, layers: 6, chans: 1024, size: 413847323 },
  { id: 'ddsp6.3_10x1024_6x512', auxLayers: 10, auxChans: 1024, layers: 6, chans: 512, size: 293025291 },
];
export const pretrainUrls = (id: string) => [
  `https://hf-mirror.com/SVCFusion/DDSP6.3-Pretrain/resolve/main/${id}.sf_dlc`,
  `https://huggingface.co/SVCFusion/DDSP6.3-Pretrain/resolve/main/${id}.sf_dlc`,
];

/** RMVPE: the steadier pitch extractor (fewer octave errors), only downloaded when the user picks it */
// 2026-12-17: 原来的 yxlllc/RMVPE 在 HF/hf-mirror 都已 404；改用 lj1995/VoiceConversionWebUI 里的同一份 rmvpe.pt（181,184,272 字节，实测 hf-mirror 无代理可下）
/** 2026-12-20：一键准备所有核心下载的大小 + SHA-256（sha256 来自官方发布/实测校验过的文件；用于强制校验，防止再出现把错版本模型当成功） */
export const CONTENTVEC_SIZE = 378342945;
export const CONTENTVEC_SHA256 = 'd8dd400e054ddf4e6be75dab5a2549db748cc99e756a097c496c099f65a4854e';
/** DDSP-SVC 6.3 官方源码里的 ddsp/vocoder.py（下载源码 zip 解压后校验这一关键文件，确保拿到的是正确的 6.3 版） */
export const DDSP_VOCODER_SIZE = 19228;
export const DDSP_VOCODER_SHA256 = 'd213291f1a97c9f3f9cbe1fb7a6b30426f1f78b06653257c6f9930784d526c72';
/** NSF-HiFiGAN 解码器权重（NSF zip 解出的 nsf_hifigan/model） */
export const NSF_MODEL_SIZE = 56663267;
export const NSF_MODEL_SHA256 = 'd6dd28909d2a1a2dcf74b3e3aa0b82b48695b87979fdf41561940aeecd85c67f';
/** 默认音色「小满」的模型与配置（xiaomanla2026/xiaoman-voice） */
export const VOICE_MODEL_SIZE = 1037295771;
export const VOICE_MODEL_SHA256 = '98dc105b0f25c259546b0db2bf68f7b6d490109414da843860eaf83a4586f046';
export const VOICE_CONFIG_SIZE = 1178;
export const VOICE_CONFIG_SHA256 = '1ee17c37223ddc54d339a53f3604f0f35bb023093e1f2930660d90982868c697';

/**
 * 2026-12-20 修复：RMVPE 音高模型必须用 DDSP-SVC 6.3 的 RMVPE 类能加载的 230917 官方版（model_70000，368,492,925 字节，sha256 19dc…）。
 * 旧地址 lj1995/VoiceConversionWebUI 的 rmvpe.pt 现在是另一版 rmvpe2（181MB，state_dict 没有 'model' 键）→ 引擎启动 KeyError → 换声/修音失败退回原唱！
 * 第一优先：我们自己的魔搭镜像（原样转载同一份文件）；兜底：GitHub 官方 release 的 rmvpe.zip（解出里面的 model.pt）。
 */
export const RMVPE_MIRROR = 'https://modelscope.cn/api/v1/models/xiaomanla2026/xiaoman-sing-app/repo?Revision=master&FilePath=';
export const RMVPE_URLS = [
  RMVPE_MIRROR + encodeURIComponent('third-party/rmvpe/rmvpe-230917.pt'),
];
export const RMVPE_ZIP_URLS = [
  'https://github.com/yxlllc/RMVPE/releases/download/230917/rmvpe.zip',
  'https://ghfast.top/https://github.com/yxlllc/RMVPE/releases/download/230917/rmvpe.zip',
  'https://gh-proxy.com/https://github.com/yxlllc/RMVPE/releases/download/230917/rmvpe.zip',
];
export const RMVPE_SIZE = 368492925;
export const RMVPE_SHA256 = '19dc1809cf4cdb0a18db93441816bc327e14e5644b72eeaae5220560c6736fe2';

/** 2026-12-13: 推荐链路 = kim（分离）+ becruily（拆主唱）+ anvuew（去混响）——一键准备把这三个都下好，用户不用再去货架点 */
export const SEP_MODELS = [
  {
    // 2026-12-17: 推荐配方改回 Logic 六轨，六轨权重必须由一键准备下载（之前 SEP_MODELS 漏了它，干净目录会一直缺 logic_roformer.pt）
    name: 'logic_roformer.pt',
    size: 699446752,
    sha256: '57c4a987b7e99b4d313018eabf7a8b7b585bfbb64e809657a7e94faede62333a',
    urls: [
      'https://hf-mirror.com/ChenTechnology/logic_bsroformer/resolve/main/logic_roformer.pt',
      'https://huggingface.co/ChenTechnology/logic_bsroformer/resolve/main/logic_roformer.pt',
    ],
  },
  {
    name: 'dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
    size: 913107578,
    sha256: '9262877b87e9ebb0fb808a456b0a411fa677f5df31c8383c1254af531c078970',
    urls: [
      'https://hf-mirror.com/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
      'https://huggingface.co/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
    ],
  },
  {
    name: 'MelBandRoformer.ckpt',
    size: 913106900,
    sha256: '87201f4d31afb5bc79993230fc49446918425574db48c01c405e44f365c7559e',
    urls: [
      'https://hf-mirror.com/KimberleyJSN/melbandroformer/resolve/main/MelBandRoformer.ckpt',
      'https://huggingface.co/KimberleyJSN/melbandroformer/resolve/main/MelBandRoformer.ckpt',
    ],
  },
  {
    name: 'config_vocals_mel_band_roformer_kj.yaml',
    size: 1721,
    sha256: 'f63f38eb1e6e40a7db0dade714a5ae257555dd8748f4e774eae8679275a81926',
    urls: [
      'https://gh-proxy.com/https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml',
      'https://ghfast.top/https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml',
      'https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml',
    ],
  },
  {
    name: 'mel_band_roformer_karaoke_becruily.ckpt',
    size: 1719139254,
    sha256: 'd3aa262ac01df870b9fc033e9c7b6cad33fe04fc9c148b6c40841326a515a0e0',
    urls: [
      'https://hf-mirror.com/becruily/mel-band-roformer-karaoke/resolve/main/mel_band_roformer_karaoke_becruily.ckpt',
      'https://huggingface.co/becruily/mel-band-roformer-karaoke/resolve/main/mel_band_roformer_karaoke_becruily.ckpt',
    ],
  },
  {
    name: 'config_karaoke_becruily.yaml',
    size: 1724,
    sha256: 'cd37b0dcc285fc22d88090415722ac7127ee1d9ea2f3346c3b8d8fcc61e0c74b',
    urls: [
      'https://hf-mirror.com/becruily/mel-band-roformer-karaoke/resolve/main/config_karaoke_becruily.yaml',
      'https://huggingface.co/becruily/mel-band-roformer-karaoke/resolve/main/config_karaoke_becruily.yaml',
    ],
  },
];

export interface Gpu { name: string; memoryMB: number; driver: string; vendor: 'nvidia' | 'amd' }
