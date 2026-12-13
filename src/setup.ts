/**
 * One-click install of the song-learning environment (an independent environment managed by the plugin, not touching other Python installs on the user's computer):
 *   GPU    check with nvidia-smi for an NVIDIA card, VRAM, driver version (if the driver is too old, install the cu126 torch)
 *   uv     fetch the uv installer from Tsinghua PyPI, extract the uv executable
 *   Python uv installs Python 3.11 (python-build-standalone mirror on npmmirror)
 *   env    uv venv
 *   torch  PyTorch official CUDA source (measured workable from China); if it fails, try the Aliyun mirror
 *   deps   engine/requirements.txt, Tsinghua PyPI
 *   engine copy the plugin's engine/ (Applio, MSST inference code) to <data dir>/engine/code
 *   check  import once, see whether CUDA works
 * Every step records its status (visible to both the page and her); on failure it says which step and why, and you can retry from the failed step.
 */

import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, createReadStream, createWriteStream, existsSync, openSync, readSync, closeSync, readFileSync, statSync } from 'node:fs';
import { chmod, copyFile, cp, link, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';

export type StepState = 'pending' | 'running' | 'done' | 'failed' | 'skipped';
export interface SetupStep { id: string; name: string; state: StepState; detail?: string; sec?: number }

const TSINGHUA = 'https://pypi.tuna.tsinghua.edu.cn/simple';
const PY_MIRROR = 'https://registry.npmmirror.com/-/binary/python-build-standalone';
const TORCH = '2.11.0';
// AMD: on Windows only AMD's official ROCm wheels (packaged by TheRock), named torch==<version>+rocm<version>.
// 2.10.0 measured working for MSST separation (17 seconds for 30 seconds of audio); 2.11+rocm fails on bs_roformer with hipErrorInvalidValue, don't upgrade.
const TORCH_AMD = '2.10.0';
const AMD_FLAVOR = 'rocm7.13.0';
const AMD_INDEX = 'https://repo.amd.com/rocm/whl-multi-arch/';   // official source (1.3MB/s, fallback)
const AMD_MIRROR = 'https://mirrors.nju.edu.cn/rocm-pypi';        // domestic mirror (measured 24MB/s)
/** audio.cpp official Windows Vulkan prebuilt (v0.9.6, measured 87 MB, works on NVIDIA/AMD/Intel; with CPU only it can fall back to the cpu backend) */

// OpenTune（AGPL-3.0 修音软件）带本机控制接口的构建：官方发行版默认关掉了 Control API，
// 这份由我们用官方源码 OPENTUNE_ENABLE_CONTROL_API=ON 编出来，放在 ModelScope 公开模型仓，
// 源码补丁与构建步骤在仓库 README 里（AGPL 要求）。
const OPENTUNE_REPO = 'https://modelscope.cn/api/v1/models/xiaomanla2026/opentune-control/repo?Revision=master&FilePath=';
/** 国际站（modelscope.ai）同一份文件：国内用户先走 .cn，海外慢或失败时自动换 .ai */
const OPENTUNE_REPO_INTL = 'https://modelscope.ai/api/v1/models/xiaomanla2026/opentune-control/repo?Revision=master&FilePath=';
const OPENTUNE_FILES: { name: string; size: number; sha256?: string }[] = [
  { name: 'OpenTune.exe', size: 39339520, sha256: 'ad4919ba321d2bb278d41fa8453c83d4958809e9e7f2f0705fc43c9f8f470fc9' },
  { name: 'OpenTuneOnnxRuntime_1_24_4.dll', size: 17328152, sha256: 'e7eedec6a6f26dc39dc948276a75ef6d2bee3fff944d874ceed0bbd3b97bff40' },
  { name: 'DirectML.dll', size: 18527776, sha256: '9c9e6d822561c6c41b90e6994b3e8857cf1d66dbfb1e0c4c799c7c89b4e92da1' },
  { name: 'fcpe.onnx', size: 43340548, sha256: '013b507acd406de122b61ee497300ac6be082511101bc2136b886e48d9737e5d' },
  { name: 'hifigan.onnx', size: 56616643, sha256: 'b297c0c790dbcfe6b2123d87cc20bf8718969f91ffa3170a198c8fb53686155d' },
];

/** 校验一个已存在的文件：大小必须对；给了 sha256 就再验内容（`.pt`/`.onnx` 这类会被反序列化的产物，光验大小防不住镜像劫持或篡改）。 */
function verifyFile(p: string, size: number, sha256?: string): boolean {
  if (!existsSync(p) || statSync(p).size !== size) return false;
  if (!sha256) return true;
  const h = createHash('sha256');
  const fd = openSync(p, 'r');
  try {
    const buf = Buffer.alloc(4 * 1024 * 1024);
    let n: number;
    while ((n = readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return h.digest('hex') === sha256;
}

/** audio.cpp's CLI binary name differs by platform (Windows ships audiocpp_cli.exe) */
export const ASR_CLI_NAME = process.platform === 'win32' ? 'audiocpp_cli.exe' : 'audiocpp_cli';
const AUDIOCPP_VERSION = 'v0.9.6';
// audio.cpp ships both platforms: windows-x64-vulkan.zip and ubuntu-x64-vulkan-portable.tar.gz
const AUDIOCPP_ASSET = process.platform === 'win32' ? 'windows-x64-vulkan.zip' : 'ubuntu-x64-vulkan-portable.tar.gz';
const AUDIOCPP_URLS = [
  `https://gh-proxy.com/https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
  `https://ghfast.top/https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
  `https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
];
/** the two ggufs for lyrics/timing: official audio.cpp GGUF package; if HF is slow use hf-mirror */

const ASR_MODELS = [
  {
    name: 'qwen3-asr-1.7b-q8_0.gguf',
    size: 2473017600,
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
    urls: [
      'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf',
      'https://modelscope.ai/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf',
      'https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf',
    ],
  },
];

/** voice-conversion engine: official DDSP-SVC 6.3 (not the modified SVC Fusion) */

const DDSP_SRC_URLS = [
  'https://ghfast.top/https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip',
  'https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip',
];
/** Official 6.3's pretrained pieces we actually use (contentvec / nsf_hifigan), about 400 MB. rmvpe is no longer downloaded: bridge dsvc_server.py defaults to fcpe and train.ts forces fcpe.
 *  contentvec uses the official HF source first (measured 378MB in a dozen seconds); fall back to hf-mirror if direct access from China is slow. */
const CONTENTVEC_URLS = [
  'https://huggingface.co/lengyue233/content-vec-best/resolve/main/pytorch_model.bin',
  'https://hf-mirror.com/lengyue233/content-vec-best/resolve/main/pytorch_model.bin',
];

const NSF_URLS = [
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
const pretrainUrls = (id: string) => [
  `https://hf-mirror.com/SVCFusion/DDSP6.3-Pretrain/resolve/main/${id}.sf_dlc`,
  `https://huggingface.co/SVCFusion/DDSP6.3-Pretrain/resolve/main/${id}.sf_dlc`,
];

/** RMVPE: the steadier pitch extractor (fewer octave errors), only downloaded when the user picks it */
const RMVPE_URLS = [
  'https://hf-mirror.com/yxlllc/RMVPE/resolve/main/rmvpe.pt',
  'https://huggingface.co/yxlllc/RMVPE/resolve/main/rmvpe.pt',
];

/** 2026-12-13: 推荐链路 = kim（分离）+ becruily（拆主唱）+ anvuew（去混响）——一键准备把这三个都下好，用户不用再去货架点 */
const SEP_MODELS = [
  {
    name: 'dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
    size: 913107578,
    urls: [
      'https://hf-mirror.com/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
      'https://huggingface.co/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
    ],
  },
  {
    name: 'MelBandRoformer.ckpt',
    size: 913106900,
    urls: [
      'https://hf-mirror.com/KimberleyJSN/melbandroformer/resolve/main/MelBandRoformer.ckpt',
      'https://huggingface.co/KimberleyJSN/melbandroformer/resolve/main/MelBandRoformer.ckpt',
    ],
  },
  {
    name: 'config_vocals_mel_band_roformer_kj.yaml',
    size: 1721,
    urls: [
      'https://ghfast.top/https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml',
      'https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml',
    ],
  },
  {
    name: 'mel_band_roformer_karaoke_becruily.ckpt',
    size: 1719139254,
    urls: [
      'https://hf-mirror.com/becruily/mel-band-roformer-karaoke/resolve/main/mel_band_roformer_karaoke_becruily.ckpt',
      'https://huggingface.co/becruily/mel-band-roformer-karaoke/resolve/main/mel_band_roformer_karaoke_becruily.ckpt',
    ],
  },
  {
    name: 'config_karaoke_becruily.yaml',
    size: 1724,
    urls: [
      'https://hf-mirror.com/becruily/mel-band-roformer-karaoke/resolve/main/config_karaoke_becruily.yaml',
      'https://huggingface.co/becruily/mel-band-roformer-karaoke/resolve/main/config_karaoke_becruily.yaml',
    ],
  },
];

export interface Gpu { name: string; memoryMB: number; driver: string; vendor: 'nvidia' | 'amd' }

export class Setup {
  steps: SetupStep[] = [
    { id: 'gpu', name: '看看显卡', state: 'pending' },
    { id: 'uv', name: '安装工具 uv', state: 'pending' },
    { id: 'python', name: '安装 Python 3.11', state: 'pending' },
    { id: 'venv', name: '建学歌专用环境', state: 'pending' },
    { id: 'torch', name: '安装 PyTorch（约 3 GB）', state: 'pending' },
    { id: 'deps', name: '安装其余依赖', state: 'pending' },
    { id: 'code', name: '放好学歌引擎', state: 'pending' },
    { id: 'sep', name: '装分离模型（推荐配方约 3.5 GB）', state: 'pending' },
    { id: 'asr', name: '装听词组件（推荐配方装，约 3.6 GB）', state: 'pending' },
    { id: 'bridge', name: '架好换声桥', state: 'pending' },
    { id: 'svc', name: '装换声引擎（约 770 MB）', state: 'pending' },
    { id: 'pretrain', name: '装底模（约 1 GB）', state: 'pending' },
    { id: 'opentune', name: '装修音软件 OpenTune（约 200 MB）', state: 'pending' },
    { id: 'voice', name: '装默认音色小满（约 1.0 GB）', state: 'pending' },
    { id: 'check', name: '自检', state: 'pending' },
  ];
  running = false;
  gpu: Gpu | null = null;
  private gpuTried = false;

  constructor(
    readonly root: string,
    readonly engineSrc: string,
    private readonly onChange: () => void,
    /** the lyrics trio already filled in settings: if present, don't download again (only other people's machines without it go through auto download) */
    private readonly asrPaths?: () => { cli: string; model: string; aligner: string },
    /** the user-filled MSST directory (if filled, install there; don't install half in one place and half in the default) */
    private readonly sepTarget?: () => string,
    /** the voice-conversion bridge address from settings (if the port was changed, probe that one; don't hard-code 9881) */
    private readonly svcUrl?: () => string,
    /** pitch extractor for the conversion engine: fcpe (fast) or rmvpe (fewer octave errors) */
    private readonly pitchEngine?: () => 'fcpe' | 'rmvpe',
  ) {}

  /** data directory (root is engine/ under the data directory) */
  private get home(): string { return join(this.root, '..'); }

  get python(): string {
    return process.platform === 'win32' ? join(this.root, 'venv', 'Scripts', 'python.exe') : join(this.root, 'venv', 'bin', 'python');
  }
  get codeDir(): string { return join(this.root, 'code'); }

  /** check the GPU only once (the status page asks every time; cache after one check; cache "no GPU" too, don't spawn repeatedly) */
  async ensureGpu(): Promise<Gpu | null> {
    if (!this.gpuTried) {
      this.gpuTried = true;
      this.gpu = await detectGpu();
    }
    return this.gpu;
  }
  private get uv(): string { return join(this.root, process.platform === 'win32' ? 'uv.exe' : 'uv'); }
  private get readyFile(): string { return join(this.root, 'ready.json'); }

  /** whether it's installed (self-check passed once, and Python is still there) */
  async ready(): Promise<{ ok: boolean; info?: any }> {
    try {
      const info = JSON.parse(await readFile(this.readyFile, 'utf8'));
      return { ok: existsSync(this.python) && existsSync(join(this.codeDir, 'msst')), info };
    } catch {
      return { ok: false };
    }
  }

  private mark(id: string, state: StepState, detail?: string, sec?: number) {
    const s = this.steps.find((x) => x.id === id)!;
    s.state = state;
    s.detail = detail;
    if (sec !== undefined) s.sec = sec;
    this.onChange();
  }

  /** install from scratch (already-done steps pass quickly); only one run at a time */
  async install(opts: { sep?: boolean; asr?: boolean; dir?: string; pretrain?: boolean; opentune?: boolean; defaultVoice?: boolean } = {}): Promise<void> {
    if (this.running) return;
    this.running = true;
    // look at the GPU again on every reinstall (after installing a driver / changing cards, don't keep the stale "no GPU" conclusion)
    this.gpuTried = false;
    for (const s of this.steps) { s.state = 'pending'; s.detail = undefined; s.sec = undefined; }
    this.onChange();
    try {
      await mkdir(this.root, { recursive: true });
      await this.step('gpu', async () => {
        const gpu = await this.ensureGpu();
        if (!gpu) return '没找到独立显卡（N 卡/A 卡都没有）：分离一首歌要几个小时，这套插件不推荐装';
        if (gpu.vendor === 'amd') return `${gpu.name}（AMD）：会装 AMD 官方 ROCm 版 torch（2.10+rocm7.13），分离/修音/训练都走显卡${/6\d{3}/.test(gpu.name) ? '。注意：6000 系（RDNA2）在 Windows 上的 ROCm 支持是实验性的，学歌时可能驱动崩溃、甚至电脑重启' : ''}`;
        return `${gpu.name}，显存 ${Math.round(gpu.memoryMB / 1024)} GB，驱动 ${gpu.driver}`;
      });
      await this.step('uv', () => this.installUv());
      const env = this.env();
      await this.step('python', async () => {
        // domestic mirrors occasionally hiccup on TLS; try installing twice before giving up
        try { await run(this.uv, ['python', 'install', '3.11'], env); }
        catch { await run(this.uv, ['python', 'install', '3.11'], env); }
        return 'Python 3.11';
      });
      await this.step('venv', async () => {
        if (existsSync(this.python)) return '已经有了';
        await run(this.uv, ['venv', join(this.root, 'venv'), '--python', '3.11'], env);
        return '';
      });
      await this.step('torch', async () => {
        const have = await run(this.python, ['-c', 'import torch; print(torch.__version__)'], env).then((o) => o.trim(), () => '');
        if (this.gpu?.vendor === 'amd') {
          if (have.startsWith(TORCH_AMD) && have.includes('+rocm')) return `PyTorch ${have}（AMD ROCm，已经有了）`;
          const pkgs = [`torch==${TORCH_AMD}+${AMD_FLAVOR}`, `torchaudio==${TORCH_AMD}+${AMD_FLAVOR}`];
          const base = ['pip', 'install', '--python', this.python, ...pkgs, ...(have ? ['--reinstall-package', 'torch', '--reinstall-package', 'torchaudio'] : [])];
          const chan = amdChannel(this.gpu.name);
          try {
            await run(this.uv, [...base, '--index-url', `${AMD_MIRROR}/${chan}/`, '--extra-index-url', TSINGHUA, '--index-strategy', 'unsafe-best-match'], env);
            return `PyTorch ${TORCH_AMD}+${AMD_FLAVOR}（AMD ROCm，国内镜像）`;
          } catch {
            await run(this.uv, [...base, '--index-url', AMD_INDEX, '--extra-index-url', TSINGHUA, '--index-strategy', 'unsafe-best-match'], env);
            return `PyTorch ${TORCH_AMD}+${AMD_FLAVOR}（AMD ROCm，官方源）`;
          }
        }
        const flavor = this.gpu?.vendor === 'nvidia' ? (Number(this.gpu.driver.split('.')[0]) >= 570 ? 'cu128' : 'cu126') : 'cpu';
        // skip if the right one is already installed; if the wrong one is installed (e.g. previously failed to detect the GPU and installed the CPU build), replace it
        if (have.startsWith(TORCH) && have.includes(`+${flavor}`)) return `PyTorch ${have}（已经有了）`;
        const pkgs = [`torch==${TORCH}`, `torchaudio==${TORCH}`];
        const base = ['pip', 'install', '--python', this.python, ...pkgs, ...(have ? ['--reinstall-package', 'torch', '--reinstall-package', 'torchaudio'] : [])];
        try {
          await run(this.uv, [...base, '--index-url', `https://download.pytorch.org/whl/${flavor}`], env);
        } catch {
          await run(this.uv, [...base, '--index-url', TSINGHUA, '--find-links', `https://mirrors.aliyun.com/pytorch-wheels/${flavor}/`], env);
        }
        return `PyTorch ${TORCH}（${flavor}）`;
      });
      await this.step('deps', async () => {
        // skip a full reinstall if all dependencies are there (this is the most expensive step when re-checking)
        const depsOk = await run(this.python, ['-c', DEPS_CHECK], env).then(() => true, () => false);
        if (!depsOk) await run(this.uv, ['pip', 'install', '--python', this.python, '-r', join(this.engineSrc, 'requirements.txt'), '--index-url', TSINGHUA], env);
        // ffmpeg: use the one bundled in the imageio-ffmpeg package, put it under engine/bin as ffmpeg, and add it to PATH during learning
        const ff = (await run(this.python, ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], env)).trim().split(/\r?\n/).pop()!.trim();
        await mkdir(join(this.root, 'bin'), { recursive: true });
        const ffTo = join(this.root, 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
        await copyFile(ff, ffTo);
        if (process.platform !== 'win32') await chmod(ffTo, 0o755);
        // the download cache is as big as the environment (about 5 GB); only clean it after something was actually installed
        if (!depsOk) await run(this.uv, ['cache', 'clean'], env).catch(() => '');
        return '';
      });
      await this.step('code', async () => {
        await rm(this.codeDir, { recursive: true, force: true });
        await cp(this.engineSrc, this.codeDir, { recursive: true });
        return '';
      });
      await this.step('sep', () => this.installSep({ weights: opts.sep, dir: opts.dir }));
      if (opts.asr === false) this.mark('asr', 'skipped', '当前配方不用听词组件');
      else await this.step('asr', () => this.installAsr({ dir: opts.dir }));
      await this.step('bridge', () => this.installBridge());
      await this.step('svc', () => this.installSvc());
      if (opts.pretrain === false) this.mark('pretrain', 'skipped', '当前配方不装底模（训练时在训练页自己选、自己下）');
      else await this.step('pretrain', () => this.installPretrain());
      if (opts.opentune === false) this.mark('opentune', 'skipped', '当前配方不装修音软件');
      else await this.step('opentune', () => this.installOpenTune());
      if (opts.defaultVoice === false) this.mark('voice', 'skipped', '当前配方不装默认音色');
      else await this.step('voice', () => this.installDefaultVoice());
      await this.step('check', async () => {
        const out = await run(this.python, ['-c', CHECK], env);
        const info = JSON.parse(out.trim().split('\n').pop()!);
        await writeFile(this.readyFile, JSON.stringify({ ...info, at: Date.now() }, null, 2));
        return info.cuda ? `能用显卡：${info.device}` : '只能用 CPU（会很慢）';
      });
    } finally {
      this.running = false;
      this.onChange();
    }
  }

  private async step(id: string, body: () => Promise<string | { detail: string; state: StepState }>): Promise<void> {
    const t = Date.now();
    this.mark(id, 'running');
    try {
      const r = await body();
      const detail = typeof r === 'string' ? r : r.detail;
      this.mark(id, typeof r === 'string' ? 'done' : r.state, detail, Math.round((Date.now() - t) / 1000));
    } catch (err) {
      this.mark(id, 'failed', (err as Error).message.slice(-400), Math.round((Date.now() - t) / 1000));
      throw err;
    }
  }

  private env(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      UV_PYTHON_INSTALL_MIRROR: PY_MIRROR,
      UV_PYTHON_INSTALL_DIR: join(this.root, 'python'),
      UV_CACHE_DIR: join(this.root, 'uv-cache'),
      UV_LINK_MODE: 'copy',
      UV_HTTP_TIMEOUT: '120',
      PYTHONUTF8: '1',
    };
  }

  /**
   * Voice-conversion bridge: place the plugin's bridge/ (dependency-free Node, 52KB) at <data dir>/bridge and start it.
   * The bridge only forwards and queues; the actual voice-conversion engine (Diffusion-SVC / DDSP) needs the user's own environment,
   * and without it learning still works — output the original voice; the user can fill in their own voice-conversion service address in settings any time.
   */
  /**
   * The bridge dies together with DSH when it restarts (its process still sits in DSH's job object).
   * Plugins call this on start: if the bridge was already installed, bring it back up; never touch
   * a fresh install (the one-click prep does that).
   */
  async ensureBridge(): Promise<string> {
    if (!existsSync(join(this.home, 'bridge', 'server.mjs'))) return '还没装过桥，跳过';
    const r = await this.installBridge();
    return typeof r === 'string' ? r : r.detail;
  }

  /** 桥的地址：设置里填了就用填的；没填就看桥自己写的 port（它可能从 9881 往后让过端口）；都没有才回到 9881 */
  resolvedSvcUrl(): string {
    const explicit = (this.svcUrl?.() ?? '').trim();
    if (explicit) return explicit.replace(/\/+$/, '');
    try {
      const port = readFileSync(join(this.home, 'bridge', 'port'), 'utf8').trim();
      if (port) return `http://127.0.0.1:${port}`;
    } catch {
      /* 还没装过桥 */
    }
    return 'http://127.0.0.1:9881';
  }

  private async installBridge(): Promise<string | { detail: string; state: StepState }> {
    const health = async () => {
      try {
        const base = this.resolvedSvcUrl();
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) });
        return (await r.json()) as { ready?: boolean; engine?: string; lastError?: string | null; home?: string };
      } catch {
        return null;
      }
    };
    const dst = join(this.home, 'bridge');
    // 干净安装的引擎目录（svc/ 有官方源码、还没有 exp/）也要有起引擎的脚本，否则桥会找不到自己的引擎
    const svcDir = join(this.home, 'svc');
    // svc/ 里只要有引擎源码（ddsp/ 或已解压的 exp/）就得补上起引擎的脚本：老条件要求「有 ddsp/ 且没 exp/」，exp/ 一存在就永远不复制，桥只能回退到开发机路径
    if (existsSync(svcDir) && !existsSync(join(svcDir, 'ddsp63_server.py'))) {
      const srv63 = fileURLToPath(new URL('../bridge/ddsp63_server.py', import.meta.url));
      if (existsSync(srv63)) await copyFile(srv63, join(svcDir, 'ddsp63_server.py')).catch(() => '');
    }
    // 只有「自己起的桥」活着才算就绪：9881 上可能是别的 DSH 实例起的桥，口令不通，拿它当自己的会悄悄降级成原声
    const mine = existsSync(join(dst, 'server.mjs'));
    const alive = await health();
    // 9881 上可能是别的 DSH 实例起的桥；它 /health 里带 home，home 不对就不算自己的（否则会连到别人的引擎和模型）
    const rightHome = !alive?.home || alive.home === dst;
    if (alive && mine && rightHome) return alive.ready ? `桥已经在跑（换声引擎 ${alive.engine || '就绪'}）` : '桥已经在跑（引擎空闲，换声时自己起）';

    const src = fileURLToPath(new URL('../bridge', import.meta.url));
    if (!existsSync(join(src, 'server.mjs'))) {
      return { detail: '插件包里没有 bridge/，跳过（不影响学歌，会用原声）', state: 'skipped' };
    }
    await mkdir(dst, { recursive: true });
    for (const f of ['server.mjs', 'dsvc_server.py', 'README.md']) {
      if (existsSync(join(src, f))) await copyFile(join(src, f), join(dst, f));
    }

    const bin = ['node', 'node.exe'].find((c) => spawnSync(c, ['-v'], { windowsHide: true }).status === 0);
    if (!bin) return { detail: '没找到 Node.js，桥没起（可以在设置里填你自己的换声服务地址）', state: 'skipped' };
    const log = openSync(join(this.home, 'bridge.log'), 'a');
    try {
      // the bridge must be able to launch the engine itself: engine directory, python and port all have to be told to it (otherwise it only forwards)
      const port = (() => {
        try { return new URL(this.resolvedSvcUrl()).port || '9881'; } catch { return '9881'; }
      })();
      // 只有本数据目录里有完整引擎（ddsp63_server.py）时才把引擎目录交给桥；老安装仍回退到桥里写死的开发机路径
      const ownEngine = existsSync(join(this.home, 'svc', 'ddsp63_server.py'));
      spawn(bin, [join(dst, 'server.mjs')], {
        detached: true,
        stdio: ['ignore', log, log],
        windowsHide: true,
        env: {
          ...process.env,
          SVC_HOME: dst,
          ...(ownEngine ? { DSVC_HOME: join(this.home, 'svc'), DSVC_PY: this.python } : {}),
          DSVC_PITCH: this.pitchEngine?.() ?? 'fcpe',
          PORT: port,
        },
      }).unref();
    } catch (e) {
      return { detail: `桥起不来：${(e as Error).message}`, state: 'skipped' };
    }
    await new Promise((r) => setTimeout(r, 2500));
    const up = await health();
    if (!up) return { detail: '桥没起来（看数据目录里的 bridge.log）', state: 'skipped' };
    return up.ready
      ? `桥起好了（换声引擎 ${up.engine || '就绪'}）`
      : '桥起好了，但换声引擎没配（想换成你唱的音色得有自己的 Diffusion-SVC 环境，见文档）';
  }

  /** Voice-conversion engine: official DDSP-SVC 6.3 source + official pretrained + our ddsp_server.py.
   *  Other people's timbre models must be trained with the official flow (preprocess.py → train_reflow.py), then set DSVC_CKPT. */
  private async installSvc(): Promise<string | { detail: string; state: StepState }> {
    const dir = join(this.home, 'svc');
    const depsOk = await run(
      this.python,
      ['-c', 'import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml'],
      { ...process.env, cwd: dir },
    ).then(() => true, () => false);
    if (existsSync(join(dir, 'ddsp', 'vocoder.py')) && depsOk) {
      // engine installed by an older version: add our single-process preprocessing (official preprocess.py spawns on Windows and hits the DotDict pickle issue)
      const one = fileURLToPath(new URL('../bridge/preprocess_one.py', import.meta.url));
      if (existsSync(one) && !existsSync(join(dir, 'preprocess_one.py'))) await copyFile(one, join(dir, 'preprocess_one.py')).catch(() => '');
      const srv63 = fileURLToPath(new URL('../bridge/ddsp63_server.py', import.meta.url));
      if (existsSync(srv63) && !existsSync(join(dir, 'ddsp63_server.py'))) await copyFile(srv63, join(dir, 'ddsp63_server.py')).catch(() => '');
      return `换声引擎源码已经在（${dir}），模型要你自己训`;
    }
    const unzip = async (zip: string, to: string) => {
      await mkdir(to, { recursive: true });
      if (process.platform === 'win32') {
        await run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${to}' -Force`], process.env);
      } else {
        await run('unzip', ['-o', '-q', zip, '-d', to], process.env);
      }
    };
    try {
      await mkdir(dir, { recursive: true });
      // 1) official source (the zip's top level is DDSP-SVC-6.3/)
      const srcZip = join(this.home, 'ddsp-svc-63.zip');
      const tmp = join(this.home, '_svc_unzip');
      await rm(tmp, { recursive: true, force: true });
      await downloadAny(DDSP_SRC_URLS, srcZip);
      await unzip(srcZip, tmp);
      const inner = (await readdir(tmp)).find((n) => existsSync(join(tmp, n, 'ddsp', 'vocoder.py')));
      if (!inner) throw new Error('源码包里没找到 ddsp/vocoder.py');
      await cp(join(tmp, inner), dir, { recursive: true });
      await rm(tmp, { recursive: true, force: true });
      // 桥要用它起引擎（干净安装没有开发机上那份）；旧版没带就补上
      const srv63 = fileURLToPath(new URL('../bridge/ddsp63_server.py', import.meta.url));
      if (existsSync(srv63) && !existsSync(join(dir, 'ddsp63_server.py'))) await copyFile(srv63, join(dir, 'ddsp63_server.py')).catch(() => '');
      await unlink(srcZip).catch(() => '');
      // 2) official three pretrained pieces
      const pre = join(dir, 'pretrain');
      await mkdir(join(pre, 'contentvec'), { recursive: true });
      const cv = join(pre, 'contentvec', 'pytorch_model.bin');
      if (!existsSync(cv)) {
        let lastErr: Error | null = null;
        for (const url of CONTENTVEC_URLS) {
          try { await downloadTo(url, cv); lastErr = null; break; } catch (e) { lastErr = e as Error; }
        }
        if (lastErr) throw lastErr;
      }
      // DDSP 6.3 的 config.yaml 里 encoder_ckpt 写的是 checkpoint_best_legacy_500.pt：
      // 同一个文件多给一个名字（硬链接），桥加载模型时才不报 FileNotFoundError
      const cvAlias = join(pre, 'contentvec', 'checkpoint_best_legacy_500.pt');
      if (existsSync(cv) && !existsSync(cvAlias)) {
        try { await link(cv, cvAlias); } catch { await copyFile(cv, cvAlias).catch(() => ''); }
      }
      // RMVPE：选了「更稳」才下（368MB），没选就不占用户硬盘
    if (this.pitchEngine?.() === 'rmvpe') {
      const rp = join(pre, 'rmvpe', 'model.pt');
      if (!existsSync(rp)) {
        await mkdir(join(pre, 'rmvpe'), { recursive: true });
        await downloadAny(RMVPE_URLS, rp);
      }
    }
    if (!existsSync(join(pre, 'nsf_hifigan', 'model'))) {
        const z = join(this.home, 'nsf_hifigan.zip');
        await downloadAny(NSF_URLS, z);
        const ntmp = join(this.home, '_nsf_unzip');
        await rm(ntmp, { recursive: true, force: true });
        await unzip(z, ntmp);
        const ndir = (await readdir(ntmp)).find((n) => existsSync(join(ntmp, n, 'model.ckpt')));
        if (ndir) {
          await mkdir(join(pre, 'nsf_hifigan'), { recursive: true });
          await cp(join(ntmp, ndir), join(pre, 'nsf_hifigan'), { recursive: true });
          await rename(join(pre, 'nsf_hifigan', 'model.ckpt'), join(pre, 'nsf_hifigan', 'model'));
        }
        await rm(ntmp, { recursive: true, force: true });
        await unlink(z).catch(() => '');
      }
      // 3) our service script (interface contract with the bridge unchanged)
      const srv = fileURLToPath(new URL('../bridge/ddsp_server.py', import.meta.url));
      if (existsSync(srv)) await copyFile(srv, join(dir, 'ddsp_server.py'));
      const one = fileURLToPath(new URL('../bridge/preprocess_one.py', import.meta.url));
      if (existsSync(one)) await copyFile(one, join(dir, 'preprocess_one.py'));
      // 4) service dependencies (torch/librosa already exist in the learning environment, don't install again)
      const env = process.env;
      const probe = await run(this.python, ['-c', 'import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml, yt_dlp'], env).then(() => true, () => false);
      if (!probe) {
        await run(this.uv, ['pip', 'install', '--python', this.python, 'fastapi', 'uvicorn', 'python-multipart', 'torchcrepe', 'torchfcpe', 'pyworld', 'praat-parselmouth', 'soundfile', 'resampy', 'scikit-learn', 'transformers', 'PyYAML', 'yt-dlp', '--index-url', TSINGHUA], env);
      }
      // 5) the source imports (which means the pretrained paths are right)
      await run(this.python, ['-c', 'import ddsp.vocoder, reflow.vocoder'], { ...env, cwd: dir, PYTHONPATH: dir });
      return `DDSP-SVC 6.3 引擎（${dir}）：源码 + 官方预训练 + 我们的 ddsp_server.py；音色模型要你自己训`;
    } catch (err) {
      return { state: 'skipped', detail: `没装成：${(err as Error).message.slice(-220)}（不影响学歌，只是没换成你唱的音色）` };
    }
  }

  /** DDSP-SVC 6.3 base model: so training fine-tunes from a model that already sings, instead of from scratch
   *  (scratch + a few minutes of audio = the noisy-tail / timbre-drift models from 2026-12-04).
   *  .sf_dlc is a zip; Windows tar (bsdtar) unpacks it. Result: <data>/svc/pretrain/ddsp63_2048x10.pt,
   *  and the trainer copies it into the experiment as model_0.pt. */
  /** installed / missing pretrain packages (the training page's picker reads this) */
  pretrainState(): Array<{ id: string; size: number; ready: boolean }> {
    const dir = join(this.home, 'svc', 'pretrain');
    return PRETRAIN_PACKS.map((p) => ({ id: p.id, size: p.size, ready: existsSync(join(dir, `${p.id}.pt`)) }));
  }

  /** OpenTune 带控制接口的构建：从 ModelScope 公开仓逐文件下载到 <home>/opentune（不跑安装器） */
  /** 默认音色（小满，我们自己的模型）：从 ModelScope 下到 voices/xiaoman-dsvc，新用户不训练也能直接学歌 */
  private async installDefaultVoice(): Promise<string | { detail: string; state: StepState }> {
    // 引擎认的模型必须在 <home>/svc/exp 下，所以模型放这里；「她的声音」列表里用硬链接指过来
    const expDir = join(this.home, 'svc', 'exp', 'xiaoman-dsvc');
    const voiceDir = join(this.home, 'voices', 'xiaoman-dsvc');
    const model = join(expDir, 'model.pth');
    const voiceModel = join(voiceDir, 'model.pth');
    if (existsSync(voiceModel) && existsSync(join(voiceDir, 'voice.json'))) return '默认音色已经在（小满）';
    try {
      await mkdir(expDir, { recursive: true });
      await mkdir(voiceDir, { recursive: true });
      const base = 'https://modelscope.cn/api/v1/models/xiaomanla2026/xiaoman-voice/repo?Revision=master&FilePath=';
      const baseIntl = 'https://modelscope.ai/api/v1/models/xiaomanla2026/xiaoman-voice/repo?Revision=master&FilePath=';
      if (!existsSync(model)) await downloadAny([base + 'model_3000.pt', baseIntl + 'model_3000.pt'], model);
      if (!existsSync(join(expDir, 'config.yaml'))) await downloadAny([base + 'config.yaml', baseIntl + 'config.yaml'], join(expDir, 'config.yaml'));
      if (!existsSync(voiceModel)) { try { await link(model, voiceModel); } catch { await copyFile(model, voiceModel); } }
      if (!existsSync(join(voiceDir, 'voice.json'))) await writeFile(join(voiceDir, 'voice.json'), JSON.stringify({ name: '小满（DDSP-SVC 6.3 · 3000 步）', addedAt: Date.now() }, null, 2));
      return '默认音色装好了（小满）';
    } catch (e) {
      return { detail: '默认音色没下下来（' + (e as Error).message + '），可以之后在「她的声音」里自己导入', state: 'skipped' };
    }
  }

  private async installOpenTune(): Promise<string | { detail: string; state: StepState }> {
    if (process.platform !== 'win32') return { detail: 'OpenTune 只提供 Windows 版本，这台机器跳过', state: 'skipped' };
    const dir = join(this.home, 'opentune');
    const exe = join(dir, 'OpenTune.exe');
    if (verifyFile(exe, OPENTUNE_FILES[0].size, OPENTUNE_FILES[0].sha256)) return '已经装好了';
    await mkdir(dir, { recursive: true });
    let done = 0;
    for (const f of OPENTUNE_FILES) {
      const dest = join(dir, f.name);
      if (verifyFile(dest, f.size, f.sha256)) { done++; continue; }
      const url = OPENTUNE_REPO + encodeURIComponent(f.name);
      await downloadAny([url, OPENTUNE_REPO_INTL + encodeURIComponent(f.name)], dest);
      if (!verifyFile(dest, f.size, f.sha256)) throw new Error(`${f.name} 校验没过（大小或 sha256 不对），删掉重下`);
      done++;
    }
    return `装好了 ${done} 个文件：${dir}`;
  }

  async installPretrain(id = 'ddsp6.3_6x512_10x2048'): Promise<string | { detail: string; state: StepState }> {
    const pack = PRETRAIN_PACKS.find((p) => p.id === id);
    if (!pack) return { detail: `不认识的底模：${id}`, state: 'skipped' };
    const svc = join(this.home, 'svc');
    if (!existsSync(join(svc, 'ddsp', 'vocoder.py'))) return { detail: '换声引擎没装，底模先跳过（学歌不受影响）', state: 'skipped' };
    const dir = join(svc, 'pretrain');
    const dest = join(dir, `${pack.id}.pt`);
    if (existsSync(dest) && statSync(dest).size >= pack.size - 4096 * 4) return `${pack.id} 已经在了`;
    await mkdir(dir, { recursive: true });
    const zip = join(this.home, `${pack.id}.sf_dlc`);
    await downloadAny(pretrainUrls(pack.id), zip);
    const tmp = join(this.home, '_pretrain_unzip');
    await rm(tmp, { recursive: true, force: true });
    await mkdir(tmp, { recursive: true });
    try {
      await run('tar', ['-xf', zip, '-C', tmp], process.env);
      const find = async (d: string): Promise<string | null> => {
        for (const n of await readdir(d, { withFileTypes: true })) {
          const p = join(d, n.name);
          if (n.isDirectory()) { const r = await find(p); if (r) return r; }
          else if (n.name === 'data.pkl') return p;
        }
        return null;
      };
      const pkl = await find(tmp);
      if (!pkl) throw new Error('底模包里没找到 data.pkl');
      await rename(pkl, dest);
    } finally {
      await rm(tmp, { recursive: true, force: true }).catch(() => '');
      await unlink(zip).catch(() => '');
    }
    return '底模就位（DDSP 6.3 2048×10，约 1 GB）：以后训练从它起，不从零训';
  }

  /** Lyrics component: audio.cpp's Windows Vulkan package (works on NVIDIA/AMD/Intel, falls back to cpu with CPU only) + two Qwen ggufs.
   *  Failure doesn't affect learning (it falls back to whisper automatically), so mark it skipped and don't abort "one-click prepare". */
  private async installAsr(opts: { dir?: string } = {}): Promise<string | { detail: string; state: StepState }> {
    // 2026-12-11: audio.cpp ships a Linux build too (ubuntu-x64-vulkan-portable); same CLI, no .exe suffix.
    // 2026-12-03: put it on the drive the user picked for one-click prepare
    const dir = opts.dir?.trim() ? join(opts.dir.trim(), 'asr') : join(this.home, 'asr');
    const set = this.asrPaths?.();
    if (set && existsSync(set.cli) && existsSync(set.model) && existsSync(set.aligner)) {
      return '设置里已经配好听词路径，不用再下';
    }
    const exe = join(dir, ASR_CLI_NAME);
    const models = ASR_MODELS.map((m) => ({ ...m, to: join(dir, m.name) }));
    const ok = existsSync(exe) && models.every((m) => existsSync(m.to) && statSync(m.to).size === m.size);
    if (ok) return '听词组件已经装好（Qwen3-ASR）';
    try {
      await mkdir(dir, { recursive: true });
      if (!existsSync(exe)) {
        const archive = join(this.home, process.platform === 'win32' ? 'audiocpp.zip' : 'audiocpp.tar.gz');
        await downloadAny(AUDIOCPP_URLS, archive);
        if (process.platform === 'win32') {
          await run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${archive}' -DestinationPath '${dir}' -Force`], process.env);
        } else {
          await run('tar', ['xzf', archive, '-C', dir], process.env);
          chmodSync(exe, 0o755);
        }
        await unlink(archive).catch(() => '');
        if (!existsSync(exe)) throw new Error(`压缩包里没找到 ${ASR_CLI_NAME}`);
      }
      for (const m of models) {
        if (existsSync(m.to) && statSync(m.to).size === m.size) continue;
        await downloadAny(m.urls, m.to);
        if (statSync(m.to).size !== m.size) throw new Error(`${m.name} 大小不对，删掉重下`);
      }
      return 'Qwen3-ASR 1.7B + ForcedAligner 0.6B + audio.cpp（听词/对时间走 GPU）';
    } catch (err) {
      return { state: 'skipped', detail: `没装成：${(err as Error).message.slice(-200)}（不影响学歌，会回落 whisper）` };
    }
  }

  /**
   * Install separation models: copy MSST's inference code (bundled assets/msst, about 1 MB) to <data dir>/msst/,
   * and download the three weights (six-stem separation / vocal extraction / dereverb, about 1.8 GB) to <data dir>/msst/pretrain/.
   */
  private async installSep(opts: { weights?: boolean; dir?: string } = {}): Promise<string | { detail: string; state: StepState }> {
    // 2026-12-03: fast/light recipes only need MSST's inference code; the small PolarFormer weights come from the shelf, so skip the 1.8 GB six-stem download
    const wantWeights = opts.weights !== false;
    // one-click prepare installs into the plugin's data directory, or the drive picked on the prepare panel; a user-filled external MSST-GUI directory stays read-only (don't overwrite their environment)
    const picked = opts.dir?.trim();
    const userDir = this.sepTarget?.()?.trim() ?? '';
    const dir = picked ? join(picked, 'msst') : join(this.home, 'msst');
    // a picked install drive wins over a hand-filled MSST directory
    const useUserDir = !picked && !!userDir && userDir !== dir;
    const pretrain = join(dir, 'pretrain');
    if (useUserDir && existsSync(join(userDir, 'inference.py')) && existsSync(join(userDir, 'pretrain'))) {
      return `用你自己的 MSST 目录（${userDir}），不重复装`;
    }
    const src = join(this.engineSrc, '..', 'assets', 'msst');
    // 2026-12-12: 新版插件自带的模型配置（如 frazer）要能补进已装好的数据目录。
    // 原来只有 codeOk=false 才整目录复制，老安装升级后 configs 永远缺新 yaml，
    // 表现为「货架显示已下好，学歌却说缺拆主唱的配置」。
    if (existsSync(src)) {
      const cfgSrc = join(src, 'configs');
      const cfgDst = join(dir, 'configs');
      if (existsSync(cfgSrc)) {
        await mkdir(cfgDst, { recursive: true });
        for (const f of await readdir(cfgSrc)) {
          const to = join(cfgDst, f);
          if (!existsSync(to)) await copyFile(join(cfgSrc, f), to).catch(() => '');
        }
      }
    }
    const codeOk = existsSync(join(dir, 'inference.py')) && existsSync(join(dir, 'utils')) && existsSync(join(dir, 'models'));
    const modelsOk = SEP_MODELS.every(
      (m) => existsSync(join(pretrain, m.name)) && statSync(join(pretrain, m.name)).size === m.size,
    );
    if (codeOk && (!wantWeights || modelsOk)) return wantWeights ? '分离模型已经装好（分离 + 拆主唱 + 去混响）' : '分离代码已经放好（权重用配方自带的小模型）';
    if (!existsSync(src)) return { state: 'skipped', detail: '插件包里没带 assets/msst，这个版本装不了分离模型' };
    try {
      await mkdir(pretrain, { recursive: true });
      if (!codeOk) await cp(src, dir, { recursive: true, force: true });
      if (!wantWeights) return '分离代码放好（快速/轻量配方只下载小模型，不装六轨那 1.8 GB）';
      for (const m of SEP_MODELS) {
        const to = join(pretrain, m.name);
        if (existsSync(to) && statSync(to).size === m.size) continue;
        let last = '';
        for (const url of m.urls) {
          try {
            await downloadTo(url, to);
            if (statSync(to).size !== m.size) throw new Error(`大小不对（${statSync(to).size} / ${m.size}）`);
            last = '';
            break;
          } catch (err) {
            last = (err as Error).message;
            await unlink(to).catch(() => '');
          }
        }
        if (last) throw new Error(`${m.name}：${last.slice(-120)}`);
      }
      return '分离 + 拆主唱 + 去混响（约 3.5 GB，装在数据目录）';
    } catch (err) {
      return { state: 'failed', detail: `分离模型没装成：${(err as Error).message.slice(-200)}（可以重试一键准备）` };
    }
  }

  /** the uv installer package (wheel) is just a zip containing the uv executable */
  private async installUv(): Promise<string> {
    if (existsSync(this.uv)) return '已经有了';
    const tag = process.platform === 'win32' ? 'win_amd64' : process.arch === 'arm64' ? 'manylinux_2_17_aarch64' : 'manylinux_2_17_x86_64';
    const index = await (await fetch(`${TSINGHUA}/uv/`, { signal: AbortSignal.timeout(30_000) })).text();
    const links = [...index.matchAll(/href="([^"]+\/(uv-([\d.]+)-py3-none-[^"#]*?\.whl))(#[^"]*)?"/g)].filter((m) => m[2].includes(tag));
    const last = links.at(-1);
    if (!last) throw new Error(`清华源上找不到 uv 的安装包（${tag}）`);
    const url = new URL(last[1], `${TSINGHUA}/uv/`).href;
    const zip = Buffer.from(await (await fetch(url, { signal: AbortSignal.timeout(180_000) })).arrayBuffer());
    const want = process.platform === 'win32' ? /\/scripts\/uv\.exe$/ : /\/scripts\/uv$/;
    const bin = unzipOne(zip, (name) => want.test(name));
    if (!bin) throw new Error('uv 安装包里没找到 uv');
    await writeFile(this.uv, bin, { mode: 0o755 });
    return `uv ${last[3]}`;
  }
}

const DEPS_CHECK = 'import librosa, soundfile, torchcrepe, faiss, faster_whisper, resampy, numpy, scipy, transformers, pedalboard, loralib';

const CHECK = `
import json, torch, librosa, faiss, faster_whisper, einops, rotary_embedding_torch, PoPE_pytorch, ml_collections, transformers
ok = torch.cuda.is_available()
print(json.dumps({"torch": torch.__version__, "cuda": ok, "device": torch.cuda.get_device_name(0) if ok else None}))
`;

/** nvidia-smi may not be in PATH: on WSL it's in /usr/lib/wsl/lib, on Windows in System32 */
const NVIDIA_SMI = ['nvidia-smi', '/usr/lib/wsl/lib/nvidia-smi', 'C:\\Windows\\System32\\nvidia-smi.exe', 'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe'];

async function detectGpu(): Promise<Gpu | null> {
  for (const smi of NVIDIA_SMI) {
    try {
      const out = await run(smi, ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'], process.env);
      const rows = out.trim().split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim()));
      // if CUDA_VISIBLE_DEVICES is set, look at the card it points to
      const pick = Number(process.env.CUDA_VISIBLE_DEVICES?.split(',')[0]);
      const [name, mem, driver] = rows[Number.isInteger(pick) && rows[pick] ? pick : 0];
      if (name) return { name, memoryMB: Number(mem) || 0, driver, vendor: 'nvidia' };
    } catch { /* try the next location */ }
  }
  // Linux: no nvidia-smi / powershell — read the DRM sysfs; an AMD card shows vendor 0x1002
  if (process.platform === 'linux') {
    try {
      for (const entry of await readdir('/sys/class/drm')) {
        if (!/^card\d+$/.test(entry)) continue;
        const dev = join('/sys/class/drm', entry, 'device');
        try {
          if ((await readFile(join(dev, 'vendor'), 'utf8')).trim() !== '0x1002') continue;
          // amdgpu exposes the codename ("Navi 31") in product_name; the marketing name only lives in lspci
          let name = await readFile(join(dev, 'product_name'), 'utf8').then((s) => s.trim(), () => '');
          const out = await run('lspci', ['-nn'], process.env).catch(() => '');
          const line = out.split(/\r?\n/).find((l) => /VGA|3D controller|Display controller/.test(l) && /1002:/.test(l));
          const m = line?.match(/AMD\/ATI\]\s+(.+?)\s+\[1002:[0-9a-f]{4}\]/i);
          if (m) name = m[1];
          const mem = Number(await readFile(join(dev, 'mem_info_vram_total'), 'utf8').then((s) => s.trim(), () => '0'));
          return { name: name || 'AMD Radeon', memoryMB: Number.isFinite(mem) && mem > 0 ? Math.round(mem / 1048576) : 0, driver: '', vendor: 'amd' };
        } catch { /* next card */ }
      }
    } catch { /* no /sys/class/drm */ }
  }
  // with no NVIDIA card, check for an AMD card (on Windows query the card name with CIM)
  try {
    const out = await run('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_VideoController | Where-Object { $_.Name -match 'AMD|Radeon' } | Select-Object -First 1 -ExpandProperty Name"], process.env);
    const name = out.trim();
    let mem = 0;
    try {
      // AdapterRAM is 32-bit and caps near 4GB on big cards; the display-adapter class key keeps a 64-bit QWORD (bytes)
      const q = (await run('powershell.exe', ['-NoProfile', '-Command', "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { $_.'HardwareInformation.qwMemorySize' } | Where-Object { $_ -gt 0 } | Sort-Object -Descending | Select-Object -First 1"], process.env)).trim();
      const bytes = Number(q);
      if (Number.isFinite(bytes) && bytes > 0) mem = Math.round(bytes / 1048576);
    } catch { /* stay 0; the caller then picks the safest chunk size */ }
    if (name) return { name, memoryMB: mem, driver: '', vendor: 'amd' };
  } catch { /* treat it as absent if we can't find out */ }
  return null;
}

/** AMD card model → the device kernel package to install (gfx architecture). Fall back to RDNA3 if unrecognized. */
/** AMD card → ROCm mirror channel (NJU divides by card generation). Fall back to RDNA3 discrete if unrecognized. */
function amdChannel(name: string): string {
  if (/9070|9060|9050/.test(name)) return 'gfx120X-all';
  if (/7\d{3}/.test(name)) return 'gfx110X-all';
  if (/6\d{3}/.test(name)) return 'gfx103X-all';
  return 'gfx110X-all';
}

/** run a command, return the output on success; on failure include the last few lines */
export function run(cmd: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.setEncoding('utf8').on('data', (c: string) => { out = (out + c).slice(-20000); });
    child.stderr.setEncoding('utf8').on('data', (c: string) => { err = (err + c).slice(-4000); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd.split(/[\\/]/).pop()} 失败（${code}）：${(err || out).trim().split('\n').slice(-6).join(' / ')}`))));
  });
}


/** try each mirror in order (domestic first); throws the last error when all fail */
export async function downloadAny(urls: string[], dest: string): Promise<void> {
  let lastErr: Error | null = null;
  for (const u of urls) {
    try { await downloadTo(u, dest); return; } catch (e) { lastErr = e as Error; }
  }
  throw lastErr ?? new Error('下载失败');
}

/** multi-connection download for big files: probe size, fetch several ranges in parallel, then stitch. false = caller falls back to a plain download */
async function chunkedDownload(url: string, dest: string): Promise<boolean> {
  const part = dest + '.part';
  let total = 0;
  try {
    const out = await run('curl', ['-sIL', '--connect-timeout', '15', url], process.env);
    const m = out.match(/content-length:\s*(\d+)/i);
    if (m) total = Number(m[1]);
  } catch {
    return false;
  }
  if (!(total > 64 * 1024 * 1024)) return false;
  const n = Math.min(6, Math.max(2, Math.ceil(total / (128 * 1024 * 1024))));
  const size = Math.ceil(total / n);
  const chunks: string[] = [];
  const jobs: Promise<boolean>[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * size;
    const b = Math.min(total - 1, (i + 1) * size - 1);
    const f = part + '.' + i;
    chunks.push(f);
    jobs.push(new Promise<boolean>((resolve) => {
      const ch = spawn('curl', ['-L', '--fail', '--retry', '3', '--retry-all-errors', '--connect-timeout', '20', '-s', '-r', a + '-' + b, '-o', f, url], { windowsHide: true, stdio: 'ignore' });
      ch.on('error', () => resolve(false));
      ch.on('close', (code) => resolve(code === 0));
    }));
  }
  const oks = await Promise.all(jobs);
  if (!oks.every(Boolean)) {
    await Promise.all(chunks.map((f) => rm(f, { force: true }).catch(() => '')));
    return false;
  }
  const stitched = await new Promise<boolean>((resolve) => {
    const out = createWriteStream(part);
    let i = 0;
    const next = () => {
      if (i >= chunks.length) { out.end(() => resolve(true)); return; }
      const rs = createReadStream(chunks[i++]);
      rs.on('error', () => resolve(false));
      rs.pipe(out, { end: false });
      rs.on('end', next);
    };
    out.on('error', () => resolve(false));
    next();
  });
  await Promise.all(chunks.map((f) => rm(f, { force: true }).catch(() => '')));
  if (!stitched || !existsSync(part) || statSync(part).size !== total) {
    await rm(part, { force: true });
    return false;
  }
  await rename(part, dest);
  return true;
}

/** stream-download to a file (write .part first, rename when done; stuck for 2 minutes counts as failure, delete and retry) */
export async function downloadTo(url: string, dest: string): Promise<void> {
  if (await chunkedDownload(url, dest)) return;
  const part = dest + '.part';
  // use the system curl first: at the same URL, curl measured 11–34MB/s while Node's fetch only got 0.1MB/s (very common on Windows)
  const ok = await new Promise<boolean>((resolve) => {
    let p: ReturnType<typeof spawn>;
    try {
      p = spawn(
        'curl',
        [
          '-L', '--fail',
          '--retry', '3', '--retry-delay', '2', '--retry-all-errors',
          '--connect-timeout', '20',
          '--speed-limit', '50000', '--speed-time', '60',
          '-C', '-',
          '-s', '-o', part, url,
        ],
        { windowsHide: true, stdio: 'ignore' },
      );
    } catch {
      resolve(false);
      return;
    }
    p.on('error', () => resolve(false));
    p.on('close', (code) => resolve(code === 0));
  });
  if (ok && existsSync(part) && statSync(part).size > 0) {
    await rename(part, dest);
    return;
  }
  await rm(part, { force: true }).catch(() => '');
  // fall back to fetch streaming when curl is unavailable (or fails)
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(600_000) });
  if (!res.ok || !res.body) throw new Error(`下载失败 HTTP ${res.status}`);
  const out = createWriteStream(part);
  const reader = res.body.getReader();
  try {
    for (;;) {
      const chunk = await Promise.race([reader.read(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('下载卡住了')), 120_000))]);
      if (chunk.done) break;
      if (!out.write(chunk.value)) await new Promise<void>((r) => out.once('drain', () => r()));
    }
  } catch (err) {
    await new Promise((r) => out.end(r));
    await unlink(part).catch(() => '');
    throw err;
  }
  await new Promise((r) => out.end(r));
  await rename(part, dest);
}

/** extract one file from a zip (only stored / deflate, enough for wheels) */
export function unzipOne(zip: Buffer, match: (name: string) => boolean): Buffer | null {
  // find the end of central directory
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(p + 10);
    const csize = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28), extraLen = zip.readUInt16LE(p + 30), commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen);
    if (match(name)) {
      const lNameLen = zip.readUInt16LE(local + 26), lExtraLen = zip.readUInt16LE(local + 28);
      const data = zip.subarray(local + 30 + lNameLen + lExtraLen, local + 30 + lNameLen + lExtraLen + csize);
      return method === 0 ? Buffer.from(data) : inflateRawSync(data);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}
