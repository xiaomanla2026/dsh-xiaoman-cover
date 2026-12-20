/**
 * One-click install of the song-learning environment (an independent environment managed by the plugin, not touching other Python installs on the user's computer).
 *   Constants/model URLs live in ./setup/constants.ts; low-level IO/GPU/command helpers live in ./setup/runtime.ts; this file keeps the Setup orchestration class.
 */

import { chmodSync, createReadStream, createWriteStream, existsSync, openSync, readSync, closeSync, readFileSync, statSync } from 'node:fs';
import { chmod, copyFile, cp, link, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

import {
  TSINGHUA, PY_MIRROR, TORCH, TORCH_AMD, AMD_FLAVOR, AMD_INDEX, AMD_MIRROR,
  OPENTUNE_REPO, OPENTUNE_REPO_INTL, OPENTUNE_FILES, ASR_CLI_NAME, AUDIOCPP_VERSION,
  AUDIOCPP_ASSET, AUDIOCPP_URLS, ASR_MODELS, DDSP_SRC_URLS, CONTENTVEC_URLS, NSF_URLS,
  PRETRAIN_PACKS, pretrainUrls, RMVPE_URLS, SEP_MODELS,
  type StepState, type SetupStep, type Uvr6ModelUse, type Uvr6ModelInfo, type PretrainPack, type Gpu,
} from './setup/constants';
import { run, downloadAny, downloadTo, detectGpu, amdChannel, unzipOne, verifyFile, DEPS_CHECK, CHECK } from './setup/runtime';
import { installBridgeCtx, installSvcCtx } from './setup/bridge';
import { ensurePitchBackendCtx, ensureUvr6RuntimeCtx, listUvr6ModelsCtx, probeUvr6RuntimeCtx } from './setup/uvr6';
import { installDefaultVoice as installDefaultVoiceFn, installOpenTune as installOpenTuneFn, installPretrain as installPretrainFn, installAsr as installAsrFn, installSep as installSepFn, pretrainStateFor } from './setup/installers';

export type { StepState, SetupStep, Uvr6ModelInfo, Gpu } from './setup/constants';
export { PRETRAIN_PACKS, ASR_CLI_NAME } from './setup/constants';

export class Setup {
  steps: SetupStep[] = [
    { id: 'gpu', name: '看看显卡', state: 'pending' },
    { id: 'uv', name: '安装工具 uv', state: 'pending' },
    { id: 'python', name: '安装 Python 3.11', state: 'pending' },
    { id: 'venv', name: '建学歌专用环境', state: 'pending' },
    { id: 'torch', name: '安装 PyTorch（约 3 GB）', state: 'pending' },
    { id: 'deps', name: '安装其余依赖', state: 'pending' },
    { id: 'code', name: '放好学歌引擎', state: 'pending' },
    { id: 'sep', name: '装分离模型（推荐配方约 4.2 GB）', state: 'pending' },
    { id: 'asr', name: '装听词组件（推荐配方装，约 3.6 GB）', state: 'pending' },
    { id: 'svc', name: '装换声引擎（约 770 MB）', state: 'pending' },
    { id: 'bridge', name: '架好换声桥', state: 'pending' },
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
/** pitch extractor for the conversion engine: rmvpe is the default; fcpe / swiftf0 / pesto / pitchy-sing are alternatives */
  private readonly pitchEngine?: () => 'fcpe' | 'rmvpe' | 'swiftf0' | 'pesto' | 'pitchy-sing' | 'judge',
  ) {}

  /** data directory (root is engine/ under the data directory) */
  private get home(): string { return join(this.root, '..'); }

  get python(): string {
    return process.platform === 'win32' ? join(this.root, 'venv', 'Scripts', 'python.exe') : join(this.root, 'venv', 'bin', 'python');
  }
  get codeDir(): string { return join(this.root, 'code'); }

  /** Extra pitch extractors are fetched only when chosen: their small pip dependency is not installed during "一键准备". */
  async ensurePitchBackend(name: string): Promise<void> {
    await ensurePitchBackendCtx({ python: this.python, uv: this.uv, home: this.home }, name);
  }

  private uvr6Ready = false;
  private uvr6Probe: { at: number; ok: boolean } | null = null;
  /** Slim UVR6 (bundled 21MB source) reuses the engine venv's Python/torch/ROCm. Its additional runtime deps are small. */
  async ensureUvr6Runtime(): Promise<void> {
    if (this.uvr6Ready) return;
    await ensureUvr6RuntimeCtx({ python: this.python, uv: this.uv, home: this.home, ensureGpu: () => this.ensureGpu() });
    this.uvr6Ready = true;
    this.uvr6Probe = { at: Date.now(), ok: true };
    this.uvrModelsCache = null;
  }

  /** Read-only status check for UVR6's extra Python deps (cached 10s; installs nothing). */
  async uvr6RuntimeReady(): Promise<boolean> {
    if (this.uvr6Ready) return true;
    if (this.uvr6Probe && Date.now() - this.uvr6Probe.at < 10000) return this.uvr6Probe.ok;
    let ok = false;
    try { ok = await probeUvr6RuntimeCtx({ python: this.python, home: this.home }); } catch { ok = false; }
    this.uvr6Probe = { at: Date.now(), ok };
    return ok;
  }

  private uvrModelsCache: { key: string; at: number; list: Uvr6ModelInfo[] } | null = null;
  /** Models currently readable by UVR6's list-models (bundled source + engine venv). Cached briefly. */
  async listUvr6Models(modelsDir: string): Promise<Uvr6ModelInfo[]> {
    const key = (modelsDir || '').trim();
    if (this.uvrModelsCache && this.uvrModelsCache.key === key && Date.now() - this.uvrModelsCache.at < 10000) return this.uvrModelsCache.list;
    const root = fileURLToPath(new URL('../assets/uvr6', import.meta.url));
    try {
      const list = await listUvr6ModelsCtx({ python: this.python, home: this.home, root }, key);
      this.uvrModelsCache = { key, at: Date.now(), list };
      return list;
    } catch {
      return [];
    }
  }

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
      // 2026-12-17: 干净安装先装 svc 引擎再起桥：桥启动时才知道 DSVC_HOME/DSVC_PY；原先顺序反了，首次换声找不到 python 直接崩
      await this.step('svc', () => this.installSvc());
      await this.step('bridge', () => this.installBridge(false)); // 只放桥的脚本，不在这里起常驻桥；学歌/重唱时才拉起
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

  private async installBridge(start = true): Promise<string | { detail: string; state: StepState }> {
    const bridgeDir = fileURLToPath(new URL('../bridge', import.meta.url));
    const bridgeSrcDir = fileURLToPath(new URL('../bridge', import.meta.url));
    return installBridgeCtx({
      home: this.home, python: this.python, resolvedSvcUrl: () => this.resolvedSvcUrl(),
      pitchEngine: this.pitchEngine ? () => this.pitchEngine!() : undefined,
      bridgeSrcDir, bridgeDir,
      ddsp63ServerPath: fileURLToPath(new URL('../bridge/ddsp63_server.py', import.meta.url)),
      preprocessOnePath: fileURLToPath(new URL('../bridge/preprocess_one.py', import.meta.url)),
      ddspServerPath: fileURLToPath(new URL('../bridge/ddsp_server.py', import.meta.url)),
      pitchAssetsDir: fileURLToPath(new URL('../assets/pitch', import.meta.url)),
    }, start);
  }

  /** Voice-conversion engine: official DDSP-SVC 6.3 source + official pretrained + our ddsp_server.py.
   *  Other people's timbre models must be trained with the official flow (preprocess.py → train_reflow.py), then set DSVC_CKPT. */
  private async installSvc(): Promise<string | { detail: string; state: StepState }> {
    return installSvcCtx({
      home: this.home, python: this.python, uv: this.uv,
      bridgeDir: fileURLToPath(new URL('../bridge', import.meta.url)),
      ddsp63ServerPath: fileURLToPath(new URL('../bridge/ddsp63_server.py', import.meta.url)),
      preprocessOnePath: fileURLToPath(new URL('../bridge/preprocess_one.py', import.meta.url)),
      ddspServerPath: fileURLToPath(new URL('../bridge/ddsp_server.py', import.meta.url)),
      pitchAssetsDir: fileURLToPath(new URL('../assets/pitch', import.meta.url)),
    });
  }

  /** DDSP-SVC 6.3 base model: so training fine-tunes from a model that already sings, instead of from scratch
   *  (scratch + a few minutes of audio = the noisy-tail / timbre-drift models from 2026-12-04).
   *  .sf_dlc is a zip; Windows tar (bsdtar) unpacks it. Result: <data>/svc/pretrain/ddsp63_2048x10.pt,
   *  and the trainer copies it into the experiment as model_0.pt. */
  /** installed / missing pretrain packages (the training page's picker reads this) */
  pretrainState(): Array<{ id: string; size: number; ready: boolean }> {
    return pretrainStateFor(this.home);
  }

  /** OpenTune 带控制接口的构建：从 ModelScope 公开仓逐文件下载到 <home>/opentune（不跑安装器） */
  /** 默认音色（小满，我们自己的模型）：从 ModelScope 下到 voices/xiaoman-dsvc，新用户不训练也能直接学歌 */
  private async installDefaultVoice(): Promise<string | { detail: string; state: StepState }> {
    return installDefaultVoiceFn(this.home);
  }

  private async installOpenTune(): Promise<string | { detail: string; state: StepState }> {
    return installOpenTuneFn(this.home);
  }

  async installPretrain(id = 'ddsp6.3_6x512_10x2048'): Promise<string | { detail: string; state: StepState }> {
    return installPretrainFn(this.home, id);
  }

  /** Lyrics component: audio.cpp's Windows Vulkan package (works on NVIDIA/AMD/Intel, falls back to cpu with CPU only) + two Qwen ggufs.
   *  Failure doesn't affect learning (it falls back to whisper automatically), so mark it skipped and don't abort "one-click prepare". */
  private async installAsr(opts: { dir?: string } = {}): Promise<string | { detail: string; state: StepState }> {
    return installAsrFn(this.home, opts, this.asrPaths);
  }

  /**
   * Install separation models: copy MSST's inference code (bundled assets/msst, about 1 MB) to <data dir>/msst/,
   * and download the three weights (six-stem separation / vocal extraction / dereverb, about 1.8 GB) to <data dir>/msst/pretrain/.
   */
  private async installSep(opts: { weights?: boolean; dir?: string } = {}): Promise<string | { detail: string; state: StepState }> {
    return installSepFn(this.home, this.engineSrc, opts, this.sepTarget);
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
