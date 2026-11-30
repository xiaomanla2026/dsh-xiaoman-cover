/**
 * 一键装学歌环境（插件自己管的独立环境，不碰用户电脑上别的 Python）：
 *   显卡  nvidia-smi 看有没有 N 卡、显存、驱动版本（驱动太老就装 cu126 的 torch）
 *   uv    从清华 PyPI 取 uv 的安装包，解出 uv 可执行文件
 *   Python  uv 装 Python 3.11（npmmirror 的 python-build-standalone 镜像）
 *   环境  uv venv
 *   torch  PyTorch 官方 CUDA 源（国内实测能连），不行再试阿里云镜像
 *   依赖  engine/requirements.txt，清华 PyPI
 *   引擎  把插件里的 engine/（Applio、MSST 的推理代码）拷到 <数据目录>/engine/code
 *   自检  导入一遍、看 CUDA 能不能用
 * 每一步都记状态（页面和她都能看），失败了说哪一步、为什么，可以从失败那步重试。
 */

import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, openSync, statSync } from 'node:fs';
import { chmod, copyFile, cp, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

export type StepState = 'pending' | 'running' | 'done' | 'failed' | 'skipped';
export interface SetupStep { id: string; name: string; state: StepState; detail?: string; sec?: number }

const TSINGHUA = 'https://pypi.tuna.tsinghua.edu.cn/simple';
const PY_MIRROR = 'https://registry.npmmirror.com/-/binary/python-build-standalone';
const TORCH = '2.11.0';
// AMD：Windows 上只有 AMD 官方的 ROCm 轮子（TheRock 打包），命名 torch==<版本>+rocm<版本>。
// 2.10.0 实测能跑 MSST 分离（30 秒音频 17 秒）；2.11+rocm 跑 bs_roformer 会报 hipErrorInvalidValue，别升。
const TORCH_AMD = '2.10.0';
const AMD_FLAVOR = 'rocm7.13.0';
const AMD_INDEX = 'https://repo.amd.com/rocm/whl-multi-arch/';   // 官方源（1.3MB/s，兜底）
const AMD_MIRROR = 'https://mirrors.nju.edu.cn/rocm-pypi';        // 国内镜像（实测 24MB/s）
/** audio.cpp 官方 Windows Vulkan 预编译包（v0.9.6，实测 87 MB，N/A/I 卡通用；纯 CPU 也能退到 cpu 后端） */
const AUDIOCPP_URL = 'https://github.com/0xShug0/audio.cpp/releases/download/v0.9.6/audio-v0.9.6-bin-windows-x64-vulkan.zip';
/** 听词/对时间两个 gguf：官方 audio.cpp 的 GGUF 包；HF 慢就走 hf-mirror */
const ASR_MODELS = [
  {
    name: 'qwen3-asr-1.7b-q8_0.gguf',
    size: 2473017600,
    url: 'https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf',
  },
  {
    name: 'qwen3-forced-aligner-0.6b-q8_0.gguf',
    size: 1142622368,
    url: 'https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf',
  },
];

/** 换声引擎：官方 DDSP-SVC 6.3（不是 SVC Fusion 魔改版） */
const DDSP_SRC_URL = 'https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip';
/** 官方 6.3 的预训练三件套（contentvec / rmvpe / nsf_hifigan），合计约 770 MB。
 *  contentvec 先走 HF 正式源（实测 378MB 十几秒），国内直连慢再退 hf-mirror。 */
const CONTENTVEC_URLS = [
  'https://huggingface.co/lengyue233/content-vec-best/resolve/main/pytorch_model.bin',
  'https://hf-mirror.com/lengyue233/content-vec-best/resolve/main/pytorch_model.bin',
];
const RMVPE_URL = 'https://github.com/yxlllc/RMVPE/releases/download/230917/rmvpe.zip';
const NSF_URL =
  'https://github.com/openvpi/vocoders/releases/download/pc-nsf-hifigan-44.1k-hop512-128bin-2025.02/pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.zip';

/** 分离模型三件套（六轨分离 + 拆主唱 + 去混响）：权重走国内镜像优先，HF 直链备用 */
const SEP_MODELS = [
  {
    name: 'logic_roformer.pt',
    size: 699446752,
    urls: [
      'https://hf-mirror.com/ChenTechnology/logic_bsroformer/resolve/main/logic_roformer.pt',
      'https://huggingface.co/ChenTechnology/logic_bsroformer/resolve/main/logic_roformer.pt',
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
    name: 'dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
    size: 913107578,
    urls: [
      'https://hf-mirror.com/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
      'https://huggingface.co/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt',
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
    { id: 'sep', name: '装分离模型（约 3.3 GB）', state: 'pending' },
    { id: 'asr', name: '装听词组件（可选，约 3.6 GB）', state: 'pending' },
    { id: 'bridge', name: '架好换声桥（可选）', state: 'pending' },
    { id: 'svc', name: '装换声引擎（可选，约 770 MB）', state: 'pending' },
    { id: 'check', name: '自检', state: 'pending' },
  ];
  running = false;
  gpu: Gpu | null = null;
  private gpuTried = false;

  constructor(
    readonly root: string,
    readonly engineSrc: string,
    private readonly onChange: () => void,
    /** 设置里已经填了的听词三件套：在就别再下一遍（别人的机器没填，才走自动下载） */
    private readonly asrPaths?: () => { cli: string; model: string; aligner: string },
    /** 用户自己填的 MSST 目录（填了就装到那儿，别装一半默认一半） */
    private readonly sepTarget?: () => string,
    /** 设置里配的换声桥地址（改过端口就按这个探活，别写死 9881） */
    private readonly svcUrl?: () => string,
  ) {}

  /** 数据目录（root 是数据目录下的 engine/） */
  private get home(): string { return join(this.root, '..'); }

  get python(): string {
    return process.platform === 'win32' ? join(this.root, 'venv', 'Scripts', 'python.exe') : join(this.root, 'venv', 'bin', 'python');
  }
  get codeDir(): string { return join(this.root, 'code'); }

  /** 显卡只认一次（状态页每次都会问，查一次就缓存；没显卡也缓存，别反复 spawn） */
  async ensureGpu(): Promise<Gpu | null> {
    if (!this.gpuTried) {
      this.gpuTried = true;
      this.gpu = await detectGpu();
    }
    return this.gpu;
  }
  private get uv(): string { return join(this.root, process.platform === 'win32' ? 'uv.exe' : 'uv'); }
  private get readyFile(): string { return join(this.root, 'ready.json'); }

  /** 装好了没有（自检通过过一次，且 Python 还在） */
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

  /** 从头装（已经做好的步骤会很快过去）；同时只跑一次 */
  async install(): Promise<void> {
    if (this.running) return;
    this.running = true;
    // 每次重装都重新看一眼显卡（装过驱动/换过卡之后别还拿着旧的「没显卡」结论）
    this.gpuTried = false;
    for (const s of this.steps) { s.state = 'pending'; s.detail = undefined; s.sec = undefined; }
    this.onChange();
    try {
      await mkdir(this.root, { recursive: true });
      await this.step('gpu', async () => {
        const gpu = await this.ensureGpu();
        if (!gpu) return '没找到独立显卡（N 卡/A 卡都没有）：分离一首歌要几个小时，这套插件不推荐装';
        if (gpu.vendor === 'amd') return `${gpu.name}（AMD）：会装 AMD 官方 ROCm 版 torch（2.10+rocm7.13），分离/修音/训练都走显卡`;
        return `${gpu.name}，显存 ${Math.round(gpu.memoryMB / 1024)} GB，驱动 ${gpu.driver}`;
      });
      await this.step('uv', () => this.installUv());
      const env = this.env();
      await this.step('python', async () => {
        // 国内镜像偶尔 TLS 抖一下，装两次再放弃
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
        // 已经装了对的那种就跳过；装错了（比如以前没认出显卡、装成了 CPU 版）就换掉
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
        // 依赖都在就别再全量重装（重新检查时这步最贵）
        const depsOk = await run(this.python, ['-c', DEPS_CHECK], env).then(() => true, () => false);
        if (!depsOk) await run(this.uv, ['pip', 'install', '--python', this.python, '-r', join(this.engineSrc, 'requirements.txt'), '--index-url', TSINGHUA], env);
        // ffmpeg：用 imageio-ffmpeg 包里自带的那个，放到 engine/bin 下叫 ffmpeg，学歌时加进 PATH
        const ff = (await run(this.python, ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], env)).trim().split(/\r?\n/).pop()!.trim();
        await mkdir(join(this.root, 'bin'), { recursive: true });
        const ffTo = join(this.root, 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
        await copyFile(ff, ffTo);
        if (process.platform !== 'win32') await chmod(ffTo, 0o755);
        // 下载缓存和环境一样大（约 5 GB），真装了东西才清
        if (!depsOk) await run(this.uv, ['cache', 'clean'], env).catch(() => '');
        return '';
      });
      await this.step('code', async () => {
        await rm(this.codeDir, { recursive: true, force: true });
        await cp(this.engineSrc, this.codeDir, { recursive: true });
        return '';
      });
      await this.step('sep', () => this.installSep());
      await this.step('asr', () => this.installAsr());
      await this.step('bridge', () => this.installBridge());
      await this.step('svc', () => this.installSvc());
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
   * 换声桥：把插件里的 bridge/（零依赖 Node，52KB）摆到 <数据目录>/bridge 并起起来。
   * 桥只负责转发和排队；真正换声的引擎（Diffusion-SVC / DDSP）要用户自己有环境，
   * 没有也不影响学歌——出原声，设置里可以随时填自己的换声服务地址。
   */
  private async installBridge(): Promise<string | { detail: string; state: StepState }> {
    const health = async () => {
      try {
        const base = (this.svcUrl?.() ?? '').replace(/\/+$/, '') || 'http://127.0.0.1:9881';
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) });
        return (await r.json()) as { ready?: boolean; engine?: string; lastError?: string | null };
      } catch {
        return null;
      }
    };
    const alive = await health();
    if (alive) return alive.ready ? `桥已经在跑（换声引擎 ${alive.engine || '就绪'}）` : '桥已经在跑（引擎空闲，换声时自己起）';

    const src = fileURLToPath(new URL('../bridge', import.meta.url));
    if (!existsSync(join(src, 'server.mjs'))) {
      return { detail: '插件包里没有 bridge/，跳过（不影响学歌，会用原声）', state: 'skipped' };
    }
    const dst = join(this.home, 'bridge');
    await mkdir(dst, { recursive: true });
    for (const f of ['server.mjs', 'dsvc_server.py', 'README.md']) {
      if (existsSync(join(src, f))) await copyFile(join(src, f), join(dst, f));
    }

    const bin = ['node', 'node.exe'].find((c) => spawnSync(c, ['-v'], { windowsHide: true }).status === 0);
    if (!bin) return { detail: '没找到 Node.js，桥没起（可以在设置里填你自己的换声服务地址）', state: 'skipped' };
    const log = openSync(join(this.home, 'bridge.log'), 'a');
    try {
      // 桥要能自己拉引擎：引擎目录、python、端口都得告诉它（不传的话它只会转发）
      const port = (() => {
        try { return new URL(((this.svcUrl?.() ?? '').trim()) || 'http://127.0.0.1:9881').port || '9881'; } catch { return '9881'; }
      })();
      spawn(bin, [join(dst, 'server.mjs')], {
        detached: true,
        stdio: ['ignore', log, log],
        windowsHide: true,
        env: {
          ...process.env,
          SVC_HOME: dst,
          DSVC_HOME: join(this.home, 'svc'),
          DSVC_PY: this.python,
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

  /** 换声引擎：官方 DDSP-SVC 6.3 源码 + 官方预训练 + 我们的 ddsp_server.py。
   *  别人的音色模型要自己用官方流程训（preprocess.py → train_reflow.py），训好填 DSVC_CKPT。 */
  private async installSvc(): Promise<string | { detail: string; state: StepState }> {
    const dir = join(this.home, 'svc');
    const depsOk = await run(
      this.python,
      ['-c', 'import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml'],
      { ...process.env, cwd: dir },
    ).then(() => true, () => false);
    if (existsSync(join(dir, 'ddsp', 'vocoder.py')) && depsOk) {
      // 老版本装的引擎：补上我们的单进程预处理（官方 preprocess.py 在 Windows 上 spawn 会踩 DotDict pickle）
      const one = fileURLToPath(new URL('../bridge/preprocess_one.py', import.meta.url));
      if (existsSync(one) && !existsSync(join(dir, 'preprocess_one.py'))) await copyFile(one, join(dir, 'preprocess_one.py')).catch(() => '');
      return `换声引擎源码已经在（${dir}），模型要你自己训`;
    }
    const unzip = async (zip: string, to: string) => {
      await mkdir(to, { recursive: true });
      await run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${to}' -Force`], process.env);
    };
    try {
      await mkdir(dir, { recursive: true });
      // 1) 官方源码（zip 顶层是 DDSP-SVC-6.3/）
      const srcZip = join(this.home, 'ddsp-svc-63.zip');
      const tmp = join(this.home, '_svc_unzip');
      await rm(tmp, { recursive: true, force: true });
      await downloadTo(DDSP_SRC_URL, srcZip);
      await unzip(srcZip, tmp);
      const inner = (await readdir(tmp)).find((n) => existsSync(join(tmp, n, 'ddsp', 'vocoder.py')));
      if (!inner) throw new Error('源码包里没找到 ddsp/vocoder.py');
      await cp(join(tmp, inner), dir, { recursive: true });
      await rm(tmp, { recursive: true, force: true });
      await unlink(srcZip).catch(() => '');
      // 2) 官方预训练三件套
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
      if (!existsSync(join(pre, 'rmvpe', 'model.pt'))) {
        const z = join(this.home, 'rmvpe.zip');
        await downloadTo(RMVPE_URL, z);
        await unzip(z, join(pre, 'rmvpe'));
        await unlink(z).catch(() => '');
      }
      if (!existsSync(join(pre, 'nsf_hifigan', 'model'))) {
        const z = join(this.home, 'nsf_hifigan.zip');
        await downloadTo(NSF_URL, z);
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
      // 3) 我们的服务脚本（接口跟桥约定不变）
      const srv = fileURLToPath(new URL('../bridge/ddsp_server.py', import.meta.url));
      if (existsSync(srv)) await copyFile(srv, join(dir, 'ddsp_server.py'));
      const one = fileURLToPath(new URL('../bridge/preprocess_one.py', import.meta.url));
      if (existsSync(one)) await copyFile(one, join(dir, 'preprocess_one.py'));
      // 4) 服务依赖（torch/librosa 学歌环境里已有，不重复装）
      const env = process.env;
      const probe = await run(this.python, ['-c', 'import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml'], env).then(() => true, () => false);
      if (!probe) {
        await run(this.uv, ['pip', 'install', '--python', this.python, 'fastapi', 'uvicorn', 'python-multipart', 'torchcrepe', 'torchfcpe', 'pyworld', 'praat-parselmouth', 'soundfile', 'resampy', 'scikit-learn', 'transformers', 'PyYAML', '--index-url', TSINGHUA], env);
      }
      // 5) 源码能导入（说明预训练路径对）
      await run(this.python, ['-c', 'import ddsp.vocoder, reflow.vocoder'], { ...env, cwd: dir, PYTHONPATH: dir });
      return `DDSP-SVC 6.3 引擎（${dir}）：源码 + 官方预训练 + 我们的 ddsp_server.py；音色模型要你自己训`;
    } catch (err) {
      return { state: 'skipped', detail: `没装成：${(err as Error).message.slice(-220)}（不影响学歌，只是没换成你唱的音色）` };
    }
  }

  /** 听词组件：audio.cpp 的 Windows Vulkan 包（N/A/I 卡通吃，纯 CPU 时自己退 cpu）+ 两个 Qwen gguf。
   *  装不上不影响学歌（自动回落 whisper），所以失败标 skipped、不中断「一键准备」。 */
  private async installAsr(): Promise<string | { detail: string; state: StepState }> {
    const dir = join(this.home, 'asr');
    const set = this.asrPaths?.();
    if (set && existsSync(set.cli) && existsSync(set.model) && existsSync(set.aligner)) {
      return '设置里已经配好听词路径，不用再下';
    }
    const exe = join(dir, process.platform === 'win32' ? 'audiocpp_cli.exe' : 'audiocpp_cli');
    const models = ASR_MODELS.map((m) => ({ ...m, to: join(dir, m.name) }));
    const ok = existsSync(exe) && models.every((m) => existsSync(m.to) && statSync(m.to).size === m.size);
    if (ok) return '听词组件已经装好（Qwen3-ASR）';
    try {
      await mkdir(dir, { recursive: true });
      if (!existsSync(exe)) {
        const zip = join(this.home, 'audiocpp.zip');
        await downloadTo(AUDIOCPP_URL, zip);
        await run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${dir}' -Force`], process.env);
        await unlink(zip).catch(() => '');
        if (!existsSync(exe)) throw new Error('压缩包里没找到 audiocpp_cli.exe');
      }
      for (const m of models) {
        if (existsSync(m.to) && statSync(m.to).size === m.size) continue;
        await downloadTo(m.url, m.to);
        if (statSync(m.to).size !== m.size) throw new Error(`${m.name} 大小不对，删掉重下`);
      }
      return 'Qwen3-ASR 1.7B + ForcedAligner 0.6B + audio.cpp（听词/对时间走 GPU）';
    } catch (err) {
      return { state: 'skipped', detail: `没装成：${(err as Error).message.slice(-200)}（不影响学歌，会回落 whisper）` };
    }
  }

  /**
   * 装分离模型：MSST 的推理代码（插件自带 assets/msst，约 1 MB）拷到 <数据目录>/msst/，
   * 三个权重（六轨分离 / 拆主唱 / 去混响，约 3.3 GB）下到 <数据目录>/msst/pretrain/。
   */
  private async installSep(): Promise<string | { detail: string; state: StepState }> {
    // 一键准备只往插件自己的数据目录装；用户填的外部 MSST-GUI 目录只读不写（别覆盖人家环境）
    const userDir = this.sepTarget?.()?.trim() ?? '';
    const dir = join(this.home, 'msst');
    const pretrain = join(dir, 'pretrain');
    if (userDir && userDir !== dir && existsSync(join(userDir, 'inference.py')) && existsSync(join(userDir, 'pretrain'))) {
      return `用你自己的 MSST 目录（${userDir}），不重复装`;
    }
    const src = join(this.engineSrc, '..', 'assets', 'msst');
    const codeOk = existsSync(join(dir, 'inference.py')) && existsSync(join(dir, 'utils')) && existsSync(join(dir, 'models'));
    const modelsOk = SEP_MODELS.every(
      (m) => existsSync(join(pretrain, m.name)) && statSync(join(pretrain, m.name)).size === m.size,
    );
    if (codeOk && modelsOk) return '分离模型已经装好（六轨分离 + 拆主唱 + 去混响）';
    if (!existsSync(src)) return { state: 'skipped', detail: '插件包里没带 assets/msst，这个版本装不了分离模型' };
    try {
      await mkdir(pretrain, { recursive: true });
      if (!codeOk) await cp(src, dir, { recursive: true, force: true });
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
      return '六轨分离 + 拆主唱 + 去混响（约 3.3 GB，装在数据目录）';
    } catch (err) {
      return { state: 'failed', detail: `分离模型没装成：${(err as Error).message.slice(-200)}（可以重试一键准备）` };
    }
  }

  /** uv 的安装包（wheel）就是个 zip，里面有 uv 可执行文件 */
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

/** nvidia-smi 不一定在 PATH 里：WSL 在 /usr/lib/wsl/lib，Windows 在 System32 */
const NVIDIA_SMI = ['nvidia-smi', '/usr/lib/wsl/lib/nvidia-smi', 'C:\\Windows\\System32\\nvidia-smi.exe', 'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe'];

async function detectGpu(): Promise<Gpu | null> {
  for (const smi of NVIDIA_SMI) {
    try {
      const out = await run(smi, ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'], process.env);
      const rows = out.trim().split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim()));
      // 设了 CUDA_VISIBLE_DEVICES 就看它指的那一块
      const pick = Number(process.env.CUDA_VISIBLE_DEVICES?.split(',')[0]);
      const [name, mem, driver] = rows[Number.isInteger(pick) && rows[pick] ? pick : 0];
      if (name) return { name, memoryMB: Number(mem) || 0, driver, vendor: 'nvidia' };
    } catch { /* 换下一个位置 */ }
  }
  // 没有 N 卡再看有没有 A 卡（Windows 用 CIM 查显卡名）
  try {
    const out = await run('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_VideoController | Where-Object { $_.Name -match 'AMD|Radeon' } | Select-Object -First 1 -ExpandProperty Name"], process.env);
    const name = out.trim();
    if (name) return { name, memoryMB: 0, driver: '', vendor: 'amd' };
  } catch { /* 查不到就当没有 */ }
  return null;
}

/** AMD 显卡型号 → 要装的设备内核包（gfx 架构）。认不出就按 RDNA3 兜底。 */
/** AMD 显卡 → ROCm 镜像通道（NJU 按显卡代划分）。认不出就按 RDNA3 独显。 */
function amdChannel(name: string): string {
  if (/9070|9060|9050/.test(name)) return 'gfx120X-all';
  if (/7\d{3}/.test(name)) return 'gfx110X-all';
  if (/6\d{3}/.test(name)) return 'gfx103X-all';
  return 'gfx110X-all';
}

/** 跑一个命令，成功返回输出；失败带上最后几行 */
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

/** 流式下到文件（先写 .part，下完改名；卡住 2 分钟算失败，删掉重来） */
export async function downloadTo(url: string, dest: string): Promise<void> {
  const part = dest + '.part';
  // 先走系统 curl：同样的地址实测 curl 11–34MB/s，Node 的 fetch 只有 0.1MB/s（Windows 上很常见）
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
  // curl 不可用（或失败）时回落 fetch 流式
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

/** 从 zip 里取一个文件（只支持 stored / deflate，够 wheel 用） */
export function unzipOne(zip: Buffer, match: (name: string) => boolean): Buffer | null {
  // 找中央目录结尾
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
