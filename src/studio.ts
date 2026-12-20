/**
 * Song-learning studio: combines "environment", "model shelf", "voices" and "recipe"; exposes only three things:
 *   status()     can we learn now, what's missing, status of each item (both the page and she read this)
 *   prepare()    fill in everything missing with one click: install environment → download models the current recipe needs. No choices for the user
 *   plan(out)    what to run when learning a song (for Learner)
 * Manual mode (python and sing.json filled in settings) is for people who like tinkering: use their own environment, skip all this.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { buildConfig, modelsFor, msstComplete, resolveRecipe, type RecipeChoice } from './recipe';
import { ASR_CLI_NAME, Setup } from './setup';
import { OPENTUNE_FILES } from './setup/constants';
import { Shelf, type Catalog } from './shelf';
import { Voices, type Voice } from './voices';
import type { Plan } from './learner';
import type { ToolPaths } from './paths';
import { Trainer } from './train';
import { resolveAsrRoute } from './studio/asr';
import { computePathDefaults } from './studio/defaults';
import { buildProcessEnv } from './studio/env';
import { readBridgeToken, syncSvcModelRemote, restSvcRemote } from './studio/bridge';
import { findUvr6CatalogModel, isUvr6Installed, uvr6Requirements } from './studio/uvr6check';
import { STEP_SCHEMAS } from './stepSchema';

export interface StudioSettings {
  python: string;
  config: string;
  remote: string;
  recipe: RecipeChoice;
  voice: string | null;
  /** 换声时测音高用哪个提取器：rmvpe 默认；其余为可选音高提取器（judge=三裁判多数） */
  pitchEngine?: 'fcpe' | 'rmvpe' | 'swiftf0' | 'pesto' | 'pitchy-sing' | 'judge';
  /** 对歌词听词线路：auto 默认（Qwen3-ASR 优先，Whisper 兜底）/ qwen / whisper */
  lyricsEngine?: 'auto' | 'qwen' | 'whisper';
  /** 分离后端：msst 默认；uvr6 实验（主分离、拆主唱、去混响走 UVR6） */
  separatorEngine?: 'msst' | 'uvr6';
  uvr6Model?: string;
  uvr6Method?: 'mdx' | 'vr' | 'demucs';
  uvr6KaraokeModel?: string;
  uvr6KaraokeMethod?: 'mdx' | 'vr' | 'demucs';
  uvr6DereverbModel?: string;
  uvr6DereverbMethod?: 'mdx' | 'vr' | 'demucs';
  /** UVR6 主分离合奏（>=2 个「架构: 模型名」时生效） */
  uvr6EnsembleModels?: string[];
  uvr6EnsembleAlgorithm?: string;
  /** 伴唱（原曲和声）保留比例：0 = 不要和声 */
  harmonyMix?: number;
  /** 伴奏相对人声的音量（人声 1 : 伴奏 0.9 默认） */
  accompanimentMix?: number;
  /** 训练底模包 id（决定网络结构） */
  pretrainModel?: string;
  /** our own model mirror (on ModelScope); empty = use the one written in the catalog */
  mirror: string;
  /** local toolchain path (empty = bundled default) */
  paths: ToolPaths;
  /** 引导卡是否看过 */
  tourSeen?: boolean;
}

export interface Need { kind: 'env' | 'model' | 'voice' | 'msst' | 'asr' | 'uvr6'; id?: string; name: string; bytes?: number }

export class Studio {
  readonly setup: Setup;
  readonly shelf: Shelf;
  readonly voices: Voices;
  /** the bench for training timbre models (official 6.3's two pythons: preprocess / train_reflow) */
  readonly trainer: Trainer;
  preparing = false;
  prepareError: string | null = null;

  constructor(readonly catalog: Catalog, private readonly dataDir: string, engineSrc: string, private readonly settings: () => StudioSettings, onChange: () => void) {
    this.setup = new Setup(join(dataDir, 'engine'), engineSrc, onChange, () => {
      const p = this.settings().paths ?? {};
      const asr = (name: string) => join(dataDir, 'asr', name);
      return {
        cli: p.asrCli?.trim() || asr(ASR_CLI_NAME),
        model: p.asrModel?.trim() || asr('qwen3-asr-1.7b-q8_0.gguf'),
        aligner: p.asrAligner?.trim() || asr('qwen3-forced-aligner-0.6b-q8_0.gguf'),
      };
  }, () => this.settings().paths?.msstHome ?? '', () => this.settings().paths?.svcUrl ?? '', () => this.settings().pitchEngine ?? 'rmvpe');
    // 2026-12-03: let people keep the shelf on another drive; empty keeps the data directory
    const modelsDir = this.settings().paths?.modelsDir?.trim();
    this.shelf = new Shelf(catalog, modelsDir || join(dataDir, 'models'), onChange, () => {
      const p = this.settings().paths;
      return join(p.msstHome || join(dataDir, 'msst'), 'pretrain');
    });
    this.voices = new Voices(join(dataDir, 'voices'));
    this.trainer = new Trainer({
      python: () => (this.manual ? this.settings().python : this.setup.python),
      svcDir: join(dataDir, 'svc'),
      device: () => (this.setup.gpu ? 'cuda' : 'cpu'),
      pretrainModel: () => this.settings().pretrainModel ?? 'ddsp6.3_6x512_10x2048',
      onChange,
    });
  }

  get manual(): boolean {
    const s = this.settings();
    return !!(s.python && s.config);
  }

  get mirror(): string {
    return this.settings().mirror || this.catalog.mirror || '';
  }

  recipe() {
    return resolveRecipe(this.catalog, this.settings().recipe);
  }

  /** what's still missing (in the order to fill) */
  async needs(): Promise<Need[]> {
    if (this.manual) return [];
    const out: Need[] = [];
    const envOk = (await this.setup.ready()).ok;
    if (!envOk) out.push({ kind: 'env', name: '学歌环境（Python + PyTorch，约 5 GB）', bytes: 5e9 });
    // 2026-12-03: what the current recipe needs decides the download — the recommended one wants the six-stem set, fast/light only the small PolarFormer
    const use = this.recipe().use;
    const uvr = (this.settings().separatorEngine ?? 'msst') === 'uvr6';
    // 去混响是货架模型（如 derev-anvuew）时按 model 列出，prepare 才会走 shelf.download；
    // 旧 hardcoded MSST 去混响（setup 的 SEP_MODELS）才用 msst 提示。
    if (!uvr && use.dereverb) {
      const dm = this.shelf.model(use.dereverb);
      if (dm && !(await this.shelf.installed(use.dereverb))) {
        out.push({ kind: 'model', id: use.dereverb, name: dm.name, bytes: this.shelf.bytes(use.dereverb) });
      } else if (!dm && (await this.msstMissing())) {
        out.push({ kind: 'msst', name: '去混响模型（anvuew，约 0.9 GB）', bytes: 913e6 });
      }
    }
    if (!uvr) {
      if (use.separate === 'logic-roformer') {
        const logicW = join(this.dataDir, 'msst', 'pretrain', 'logic_roformer.pt');
        if ((await this.msstMissing()) || !existsSync(logicW)) out.push({ kind: 'msst', name: '六轨分离模型（logic，约 0.7 GB）', bytes: 7e8 });
        // 2026-12-03: prepare() also installs the optional ASR set for this recipe — list it (unless a Qwen route is already wired) so the button size isn't a surprise
        if (this.asrRoute().route !== 'qwen') out.push({ kind: 'asr', name: '听词组件（Qwen3 ASR + 对齐，可选，约 3.6 GB）', bytes: 3.6e9 });
      } else if (!(await this.shelf.installed(use.separate))) {
        const m = this.shelf.model(use.separate);
        out.push({ kind: 'model', id: use.separate, name: m?.name ?? use.separate, bytes: this.shelf.bytes(use.separate) });
      }
    }
    // 2026-12-14: 拆主唱模型也要列出来（一键准备据此补下载）；UVR6 派不走货架 MSST 模型
    if (!uvr && use.karaoke && !(await this.shelf.installed(use.karaoke))) {
      const mk = this.shelf.model(use.karaoke);
      out.push({ kind: 'model', id: use.karaoke, name: mk?.name ?? use.karaoke, bytes: this.shelf.bytes(use.karaoke) });
    }
    // 2026-12-18 审计 P1-2: UVR6 也要查缺件 —— 运行时小依赖 + 计划要用的权重/合奏（只读探测；装的东西留给 prepare）
    if (uvr && envOk) {
      const plan = this.uvr6Plan();
      if (plan) {
        const installed = await this.setup.listUvr6Models(plan.modelsDir || this.pathDefaults().uvr6ModelsDir || '');
        const runtimeOk = installed.length > 0 || await this.setup.uvr6RuntimeReady();
        if (!runtimeOk) {
          out.push({ kind: 'uvr6', id: 'runtime', name: 'UVR6 运行环境（natsort / onnx / torchvision 等小依赖）' });
        } else {
          for (const req of uvr6Requirements(plan, use)) {
            if (isUvr6Installed(req, installed)) continue;
            const cm = findUvr6CatalogModel(this.catalog, req.name);
            out.push({ kind: 'uvr6', id: cm?.id, name: `UVR6 ${req.label}「${cm?.uvr6Model ?? req.name}」`, bytes: cm ? this.shelf.bytes(cm.id) : undefined });
          }
        }
      }
    }
    for (const id of modelsFor(use)) {
      // 2026-12-19: Whisper large-v3 只是货架备选兜底（听词默认走 Qwen3-ASR 听词组件，上面已经单独列入 needs），
      // 不在一键准备清单里，用户想要再去货架自己下。
      if (id === 'whisper-large-v3') continue;
      if (uvr && (id === use.separate || id === use.karaoke || id === use.dereverb)) continue;
      if (!(await this.shelf.installed(id))) out.push({ kind: 'model', id, name: this.shelf.model(id)?.name ?? id, bytes: this.shelf.bytes(id) });
    }
    // 默认音色（一键准备装的「小满」）：没有就列出来，让一键准备按钮把 1 GB 也算进去
    if (!existsSync(join(this.dataDir, 'voices', 'xiaoman-dsvc', 'model.pth'))) {
      out.push({ kind: 'voice', name: '默认音色小满（约 1.0 GB）', bytes: 1.05e9 });
    }
    // 2026-11-29 portability: voice is no longer "required" — songs can be learned without a timbre model (voice conversion degrades to the original vocal); don't block people.
    return out;
  }

  /** whether the separation models are complete: if either the user-filled directory or the one installed by one-click prepare under data dir/msst is runnable, nothing is missing */
  private async msstMissing(): Promise<boolean> {
    const user = this.settings().paths?.msstHome?.trim() ?? '';
    if (user && msstComplete(user)) return false;
    const inst = this.settings().paths?.installDir?.trim();
    if (inst && msstComplete(join(inst, 'msst'))) return false;
    return !msstComplete(join(this.dataDir, 'msst'));
  }

  /** when lyrics already go through Qwen (lyrics component installed), the whisper fallback model no longer needs downloading */
  private lyricCovered(): boolean {
    return this.asrRoute().route === 'qwen';
  }

  /**
   * On plugin start: the voice-conversion bridge is a child of this DSH process, so every DSH restart
   * takes it down with it. Bring it back if it was installed before; never install it here.
   */
  /** 2026-12-20：桥的起/停在这个宿主里排队串行执行，避免并发 ensureBridge 同时起出多个桥、或 stop 撞上 start */
  private bridgeOps: Promise<unknown> = Promise.resolve();
  private bridgeOp<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.bridgeOps.then(fn, fn);
    this.bridgeOps = run.then(() => undefined, () => undefined);
    return run;
  }
  async ensureBridge(): Promise<void> {
    await this.bridgeOp(async () => {
      try {
        if (!existsSync(join(this.dataDir, 'bridge', 'server.mjs'))) return;
        await this.setup.ensureBridge();
      } catch {
        // a missing bridge only means the original voice stays — learning must not fail because of it
      }
    });
  }

  /** for Learner: one sentence saying what's missing */
  /** some separators need flash-attn (PolarFormer); refuse on unsupported cards instead of eating all RAM */
  async recipeCompat(): Promise<string | null> {
    const recipe = this.recipe();
    const sep = (recipe.use as { separate?: string | null }).separate;
    if (!sep) return null;
    const m = this.catalog.models.find((x) => x.id === sep);
    if (!m || m.requires !== 'flash-attn') return null;
    const gpu = await this.setup.ensureGpu();
    if (gpu?.vendor === 'nvidia') return null;
    return `「${recipe.name}」配方要用 ${m.name} 分离人声，它依赖 flash-attn，只有 NVIDIA 显卡跑得动；这台是 ${gpu?.name ?? '没有独显'}，硬跑几秒就会吃光内存。到「配方」里换成「推荐」（Logic BS-RoFormer 六轨，质量更好）。`;
  }

  async check(): Promise<string | null> {
    const compat = await this.recipeCompat();
    if (compat) return compat;
    const n = await this.needs();
    if (!n.length) return null;
    return `学歌还没准备好：还缺${n.map((x) => x.name).join('、')}。在「学歌设置」点「一键准备」就行`;
  }

  /** one-click prepare: fill in what's missing, without asking the user */
  async prepare(): Promise<void> {
    if (this.preparing) return;
    this.preparing = true;
    this.prepareError = null;
    try {
      // 2026-12-14: 配方不兼容（如 flash-attn 配非 N 卡）就别装，别等装完才开始报错
      const compat = await this.recipeCompat();
      if (compat) { this.prepareError = compat; return; }
      // run every time (each step is idempotent): if some step failed last time, it can be fixed this time; ready() only handles the environment, not separation/lyrics models
      const use = this.recipe().use;
      const sixStem = use.separate === 'logic-roformer';
      // 2026-12-03: don't pull the six-stem 1.8 GB set and the 3.6 GB ASR set when the recipe only needs the small separator
      const installDir = this.settings().paths?.installDir?.trim();
      // 底模只在「推荐」配方下一键带：轻量/快速配方不占这 1 GB，训练页里想用再自己下
      const withPretrain = this.recipe().id === 'recommended';
      // 修音软件也只在「推荐」配方下默认装：快速/轻量不占这 200 MB
      await this.setup.install({ sep: sixStem, asr: sixStem, dir: installDir || undefined, pretrain: withPretrain, opentune: withPretrain });
      const bad = this.setup.steps.filter((x) => x.state === 'failed');
      if (bad.length) this.prepareError = bad.map((x) => `${x.name}：${x.detail ?? '没装成'}`).join('；');
      // 2026-12-14: 一键准备 = 把 needs() 里所有「模型」类都补齐（分离/拆主唱/歌词/默认音色）
      // 原来只补 modelsFor()（歌词），导致它自己报「还缺 Kim」却永远不下
      for (const need of await this.needs()) {
        if (need.kind !== 'model' || !need.id) continue;
        if (need.id === 'whisper-large-v3') continue;
        await this.shelf.download(need.id, this.mirror);
      }
      // 2026-12-18 审计 P1-2: UVR6 的一键准备 —— 先确保运行环境，再按清单补权重/合奏模型
      const uvrPlan = this.uvr6Plan();
      if (uvrPlan) {
        try {
          await this.setup.ensureUvr6Runtime();
        } catch (e) {
          this.prepareError = [this.prepareError, 'UVR6 运行环境：' + ((e as Error).message || String(e))].filter(Boolean).join('；');
        }
        const installed = await this.setup.listUvr6Models(uvrPlan.modelsDir || this.pathDefaults().uvr6ModelsDir || '');
        for (const req of uvr6Requirements(uvrPlan, use)) {
          if (isUvr6Installed(req, installed)) continue;
          const cm = findUvr6CatalogModel(this.catalog, req.name);
          if (!cm) {
            this.prepareError = [this.prepareError, `UVR6 ${req.label}「${req.name}」找不到下载源，请手动放进 UVR6 模型目录`].filter(Boolean).join('；');
            continue;
          }
          try {
            await this.shelf.download(cm.id, this.mirror);
          } catch (e) {
            this.prepareError = [this.prepareError, `UVR6 ${req.label}「${req.name}」没下成：${((e as Error).message || String(e))}`].filter(Boolean).join('；');
          }
        }
      }
    } catch (err) {
      this.prepareError = (err as Error).message;
    } finally {
      this.preparing = false;
    }
  }

  /** 2026-12-20：翻唱/重唱完成后收桥（只关本数据目录的桥；v4 走 /shutdown 先停引擎与 F0 再退出，旧桥直接结束进程） */
  stopBridge(): Promise<void> { return this.bridgeOp(() => this.stopBridgeNow()); }
  private async stopBridgeNow(): Promise<void> {
    try {
      const base = this.setup.resolvedSvcUrl();
      const h = await fetch(base + '/health', { signal: AbortSignal.timeout(1200) }).then((r) => r.json()).catch(() => null) as { home?: string; bridgePid?: number; bridgeVersion?: number } | null;
      if (!h || !h.bridgePid || h.home !== join(this.dataDir, 'bridge')) return;
      if ((h.bridgeVersion ?? 0) >= 4) {
        try {
          const r = await fetch(base + '/shutdown', { method: 'POST', headers: { ...(this.bridgeToken() ? { 'x-svc-token': this.bridgeToken() } : {}) }, signal: AbortSignal.timeout(6000) });
          if (r.ok) {
            for (let i = 0; i < 20; i++) {
              await new Promise((res) => setTimeout(res, 150));
              const alive = await fetch(base + '/health', { signal: AbortSignal.timeout(400) }).then(() => true, () => false);
              if (!alive) return;
            }
          }
        } catch { /* 已经退出，或旧桥不支持 /shutdown */ }
      }
      try { process.kill(h.bridgePid); } catch { /* 已经没了 */ }
    } catch { /* 桥不在就算了 */ }
  }

  /** 2026-12-20：升级后清掉旧版（v3 及以前、detached 会留孤儿）的本数据目录桥；不拉起新桥 */
  async cleanupLegacyBridge(): Promise<void> {
    try {
      const base = this.setup.resolvedSvcUrl();
      const h = await fetch(base + '/health', { signal: AbortSignal.timeout(1200) }).then((r) => r.json()).catch(() => null) as { home?: string; bridgePid?: number; bridgeVersion?: number } | null;
      if (h && h.home === join(this.dataDir, 'bridge') && h.bridgePid && (h.bridgeVersion ?? 0) < 4) {
        try { process.kill(h.bridgePid); } catch { /* 已经没了 */ }
      }
    } catch { /* 没有旧桥 */ }
  }

  /** 桥的实际地址：设置里填了用填的，否则用桥自己写的 port（可能从 9881 往后让过） */
  svcBase(): string {
    return this.setup.resolvedSvcUrl();
  }

  /** the bridge's call token: written by the bridge to <data dir>/bridge/token; empty when there is none */
  bridgeToken(): string {
    return readBridgeToken(this.dataDir);
  }

  /** env vars for running the learning program: the plugin's own environment needs the bin directory containing ffmpeg */
  private env(managed: boolean): Record<string, string> {
    return buildProcessEnv({
      paths: this.settings().paths ?? {},
      dataDir: this.dataDir,
      setupRoot: this.setup.root,
      svc: this.setup.resolvedSvcUrl(),
      token: this.bridgeToken(),
      managed,
    });
  }

  /** what runs the pitch page's resident process: the config used when learning this song (recipe mode has recipe.json in the song directory; manual mode uses sing.json from settings) */
  async editRuntime(songDir: string): Promise<{ python: string; env: NodeJS.ProcessEnv; cfg: string }> {
    const own = join(songDir, 'recipe.json');
    const managed = await stat(own).then((st) => st.isFile(), () => false);
    const cfgPath = managed ? own : this.settings().config;
    if (!cfgPath) throw new Error('找不到学这首歌时用的配置，修不了');
    const cfg = JSON.parse((await readFile(cfgPath, 'utf8')).replace(/^\uFEFF/, ''));
    const python = String(cfg.python || cfg.rvcPython || (managed ? this.setup.python : this.settings().python));
    return { python, env: this.env(managed), cfg: cfgPath };
  }

  /** 单节点重跑用（2026-12-20 #12）：只从这首歌自己的 recipe.json 取解释器 + 进程环境；不走 buildConfig、不改 recipe.json，当前设置缺模型也不影响重跑。 */
  async rerunRuntime(songDir: string): Promise<{ python: string; env: Record<string, string> }> {
    await this.ensureBridge();
    const own = join(songDir, 'recipe.json');
    const cfg = JSON.parse((await readFile(own, 'utf8')).replace(/^\uFEFF/, ''));
    const python = String(cfg.python || cfg.rvcPython || this.setup.python);
    return { python, env: this.env(true) };
  }

  async plan(out: string): Promise<Plan> {
    const s = this.settings();
    // learning a song wants exclusive GPU: the resident voice-conversion engine competes with separation / vocal extraction / dereverb, making conversion twice as slow (measured 21.7 → 52.6 s).
    // when learning on a remote machine it uses the other side's VRAM, so the local bridge needs no change.
    if (!s.remote.trim()) await this.restSvc();
    if (this.manual) return { python: s.python, config: s.config, key: null, remote: s.remote, env: this.env(false), recipe: 'manual' };
    const recipe = this.recipe();
    // 还没选声音时用默认音色（一键准备装的小满），学歌开箱即用
    const voice = (await this.voices.get(s.voice)) ?? (await this.voices.get('xiaoman-dsvc')) ?? null;
    const paths = { ...(s.paths ?? {}) };
    if (voice && !(paths.svcCkpt ?? '').trim()) paths.svcCkpt = join(this.dataDir, 'svc', 'exp', 'xiaoman-dsvc', 'model.pth');
    // before learning, sync the voice model from settings to the bridge (lost if the bridge process restarted; restore it automatically here; on failure stay silent, the learning step will degrade)
    this.syncSvcModel(paths);
    const { config, key } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, paths, this.dataDir, this.lyricCovered(), this.uvr6Plan());
    // 2026-12-14: 混音比例跟设置页走（伴唱保留、伴奏相对人声）
    // 2026-12-20 工作流：mix 节点显式设过参数时以节点为准，否则仍跟设置页
    if (config.harmonyMix === undefined) config.harmonyMix = s.harmonyMix;
    if (config.accompanimentMix === undefined) config.accompanimentMix = s.accompanimentMix;
    // 2026-12-20 第 6 步：歌词听词线路写进这首的 recipe.json（默认 auto，不改变旧行为）
    config.lyricsEngine = s.lyricsEngine ?? 'auto';
    // 2026-12-20 M4-2：学完保留 work 中间产物，单节点重跑才能复用上游缓存；learner 学完后只保留最近 3 首（pruneWorkCache），旧的自动清
    config.keepWork = true;
    await mkdir(out, { recursive: true });
    const file = join(out, 'recipe.json');
    await writeFile(file, JSON.stringify({ recipe: recipe.id, voice: voice?.name, ...config }, null, 2));
    return { python: this.setup.python, config: file, key, remote: '', recipe: recipe.id, env: this.env(true) };
  }

  /** config for preparing a dry-vocal corpus: same separation / karaoke / dereverb models as learning, no voice conversion */
  async datasetPlan(out: string): Promise<{ python: string; config: string; env: Record<string, string> }> {
    const s = this.settings();
    if (this.manual) throw new Error('现在是手动配置模式；干声语料要用「推荐」那套分离模型，先把配方切回推荐');
    // dataset.py 只跑 MSST 模型；UVR6 的 separator 结构不同，会直接 KeyError，先明确拦住
    if ((s.separatorEngine ?? 'msst') === 'uvr6') throw new Error('切干声语料目前只支持 MSST 引擎；请先到学歌设置把分离引擎切回 MSST 再用');
    const recipe = this.recipe();
    const voice = await this.voices.get(s.voice);
    const { config } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, s.paths ?? {}, this.dataDir, this.lyricCovered(), this.uvr6Plan());
    await mkdir(out, { recursive: true });
    const file = join(out, 'dataset.json');
    await writeFile(file, JSON.stringify(config, null, 2));
    return { python: this.setup.python, config: file, env: this.env(true) };
  }

  /** the bridge's voice-conversion model: if settings has svcCkpt and it differs from the bridge's current one, make it switch; doesn't block learning */
  syncSvcModel(paths: Partial<ToolPaths>): void {
    syncSvcModelRemote(this.setup.resolvedSvcUrl(), this.bridgeToken(), (paths.svcCkpt ?? '').trim());
  }

  /** before learning, have the voice-conversion bridge unload the engine to give VRAM back to this run; the conversion step's convert() calls ensureEngine(), and it comes back in a dozen seconds */
  private async restSvc(): Promise<void> {
    await restSvcRemote(this.setup.resolvedSvcUrl(), this.bridgeToken());
  }

  /** which route lyrics/timing currently take: qwen (default) / whisper.cpp / faster-whisper, with missing files listed */
  private asrRoute() {
    return resolveAsrRoute(this.settings().paths ?? {}, this.setup.root);
  }

  /** 上一次自动导入的桥 ckpt：避免每次状态轮询都重复导入 */
  private lastBridgeCkpt = '';
  /** 正在导入的桥 ckpt：挡掉并发的重复导入 */
  private importingVoice = '';
  /** 声音列表 + 桥实际用的那个：桥在用的模型如果还不在列表里就自动导入，并高亮它（设置页看到的就是真在用的） */
  /** 打开设置页时同步一次：桥在用的模型不在声音列表里就导入（带锁、按名字判断，轮询路径不碰这里） */
  async syncBridgeVoice(): Promise<boolean> {
    try {
      // 没有自己的桥（干净环境）就别去连 9881 上别人的桥，否则会把别人的模型导进来
      if (!existsSync(join(this.dataDir, 'bridge', 'port')) && !existsSync(join(this.dataDir, 'bridge', 'server.mjs'))) return false;
      const base = this.setup.resolvedSvcUrl();
      const h = await (await fetch(base + '/health', { signal: AbortSignal.timeout(1500) })).json() as { ckpt?: string | null };
      const ckpt = (h?.ckpt ?? '').trim();
      if (!ckpt) return false;
      const name = basename(ckpt);
      const list = await this.voices.list();
      if (list.some((v) => v.name === name)) return true;
      // 同大小就当已经收过（同一个模型换了文件名，别再存一份 1GB 副本）
      try { const size = statSync(ckpt).size; if (list.some((v) => statSync(v.model).size === size)) return true; } catch { /* 读不到就不比 */ }
      if (this.importingVoice === ckpt) return false;
      this.importingVoice = ckpt;
      try { await this.voices.importPath(ckpt, name); } finally { this.importingVoice = ''; }
      return true;
    } catch {
      return false;
    }
  }

  private async voiceState(): Promise<{ voices: Voice[]; voice: string | null; bridgeCkpt: string; bridgeVoice: string | null }> {
    try {
      return await this.voiceStateInner();
    } catch {
      // 声音列表读失败（目录权限、桥返回怪东西）不能拖垮整个设置页
      return { voices: [], voice: null, bridgeCkpt: '', bridgeVoice: null };
    }
  }

  private async voiceStateInner(): Promise<{ voices: Voice[]; voice: string | null; bridgeCkpt: string; bridgeVoice: string | null }> {
    let bridgeCkpt = '';
    // 只有「这个数据目录自己的桥」才算数：端口可能被别的 DSH 实例的桥占着，连上去会显示别人的模型（干净环境误连）
    const ownBridge = existsSync(join(this.dataDir, 'bridge', 'port')) || existsSync(join(this.dataDir, 'bridge', 'server.mjs'));
    if (!ownBridge) return { voices: await this.voices.list(), voice: (await this.voices.get(this.settings().voice))?.id ?? null, bridgeCkpt: '', bridgeVoice: null };
    try {
      const h = await (await fetch(this.setup.resolvedSvcUrl() + '/health', { signal: AbortSignal.timeout(1200) })).json() as { ckpt?: string | null };
      bridgeCkpt = h?.ckpt ?? '';
    } catch { /* 桥没起 */ }
    let voices = await this.voices.list();
    // 同一系列的旧步数不占地方：model_750 被 model_1200 超过后只显示 1200（名字完全不同才都留）
    // 只把「同一个文件」的多份副本合并成一个：不同步数的模型是不同模型（model_1200 和 model_3000 要都留着）
    const seenIno = new Set<string>();
    voices = voices.filter((v) => {
      try { const st = statSync(v.model); const k = String(st.ino) + ':' + st.size; if (seenIno.has(k)) return false; seenIno.add(k); return true; }
      catch { return true; }
    });
    // 用户明确选过的声音优先显示（别被「桥在用的」覆盖，否则点了没反应就是它改回去的）
    const chosen = this.settings().voice;
    let picked = (chosen && voices.some((v) => v.id === chosen)) ? chosen : null;
    if (!picked && bridgeCkpt) {
      // 没选过就看桥在用的；列表里有同名的就高亮（没有也不导入）
      picked = voices.find((v) => v.name === basename(bridgeCkpt))?.id ?? null;
    }
    if (!picked) picked = voices[0]?.id ?? null;
    // 桥 ckpt 是硬链接过去的 model.pth，文件名和声音名对不上：按文件大小认定是哪个声音
    let bridgeVoice: string | null = null;
    if (bridgeCkpt) {
      try {
        const st0 = statSync(bridgeCkpt);
        bridgeVoice = voices.find((v) => { try { const st = statSync(v.model); return st.ino === st0.ino && st.size === st0.size; } catch { return false; } })?.id ?? null;
      } catch { /* 读不到就算了 */ }
    }
    return { voices, voice: picked, bridgeCkpt, bridgeVoice };
  }

  /** 路径页显示用：每个字段留空时实际会用到哪个路径（空 = 用这里的默认值） */
  private pathDefaults(): Record<string, string> {
    return computePathDefaults({
      paths: this.settings().paths,
      dataDir: this.dataDir,
      setupPython: this.setup.python,
      shelfDir: this.shelf.dir,
    });
  }

  /** UVR6 headless backend for the first separation step; null = keep MSST. */
  private uvr6Plan(): { cli: string; modelsDir: string; model: string; method: string; karaokeModel: string; karaokeMethod: string; dereverbModel: string; dereverbMethod: string; ensembleModels: string[]; ensembleAlgorithm: string } | null {
    const s = this.settings();
    if ((s.separatorEngine ?? 'msst') !== 'uvr6') return null;
    const defaults = this.pathDefaults();
    return {
      cli: (s.paths?.uvr6Cli ?? '').trim(),
      modelsDir: (s.paths?.uvr6ModelsDir ?? '').trim() || defaults.uvr6ModelsDir || '',
      model: (s.uvr6Model ?? '').trim() || 'Kim Vocal 2',
      method: s.uvr6Method ?? 'mdx',
      karaokeModel: (s.uvr6KaraokeModel ?? '').trim() || 'UVR-MDX-NET Karaoke',
      karaokeMethod: s.uvr6KaraokeMethod ?? 'mdx',
      dereverbModel: (s.uvr6DereverbModel ?? '').trim() || 'UVR-DeEcho-DeReverb',
      dereverbMethod: s.uvr6DereverbMethod ?? 'vr',
      ensembleModels: Array.isArray(s.uvr6EnsembleModels) ? s.uvr6EnsembleModels : [],
      ensembleAlgorithm: (s.uvr6EnsembleAlgorithm ?? '').trim() || 'Max Spec/Min Spec',
    };
  }

  async status() {
    const recipe = this.recipe();
    const models = await this.shelf.status();
    const needs = await this.needs();
    return {
      mode: this.manual ? 'manual' : 'recipe',
      ready: !needs.length,
      needs,
      preparing: this.preparing || this.setup.running,
      prepareError: this.prepareError,
      env: { ready: (await this.setup.ready()).ok, steps: this.setup.steps, gpu: await this.setup.ensureGpu() },
      recipe,
      recipes: this.catalog.recipes,
      steps: this.catalog.steps,
      stepSchema: STEP_SCHEMAS,
      models: [
        ...this.catalog.models.map((m) => ({ ...m, files: undefined, msst: undefined, place: undefined, shared: !!(m.msst && m.uvrDir), ...models.find((x) => x.id === m.id) })),
        {
          id: 'opentune-control',
          step: 'opentune',
          name: 'OpenTune 修音准',
          note: '把跑调的音拉回准星（真改干声）；「一键准备」会跟着装，约 200 MB。想加它进链路就在高级设置里勾上。',
          license: 'MIT',
          installed: existsSync(join(this.dataDir, 'opentune', 'OpenTune.exe')),
          bytes: OPENTUNE_FILES.reduce((n, f) => n + f.size, 0),
        },
      ],
      ...(await this.voiceState()),
      paths: this.settings().paths,
      pathDefaults: this.pathDefaults(),
      asr: this.asrRoute(),
      tourSeen: this.settings().tourSeen === true,
      mirror: !!this.mirror,
    pitchEngine: this.settings().pitchEngine ?? 'rmvpe',
    lyricsEngine: this.settings().lyricsEngine ?? 'auto',
    separatorEngine: this.settings().separatorEngine ?? 'msst',
    uvr6Model: this.settings().uvr6Model ?? 'Kim Vocal 2',
    uvr6Method: this.settings().uvr6Method ?? 'mdx',
    uvr6KaraokeModel: this.settings().uvr6KaraokeModel ?? 'UVR-MDX-NET Karaoke',
    uvr6KaraokeMethod: this.settings().uvr6KaraokeMethod ?? 'mdx',
    uvr6DereverbModel: this.settings().uvr6DereverbModel ?? 'UVR-DeEcho-DeReverb',
    uvr6DereverbMethod: this.settings().uvr6DereverbMethod ?? 'vr',
    uvr6EnsembleModels: Array.isArray(this.settings().uvr6EnsembleModels) ? this.settings().uvr6EnsembleModels : [],
    uvr6EnsembleAlgorithm: this.settings().uvr6EnsembleAlgorithm ?? 'Max Spec/Min Spec',
    uvrModels: (this.settings().separatorEngine ?? 'msst') === 'uvr6' ? await this.setup.listUvr6Models(this.pathDefaults().uvr6ModelsDir || '') : [],
    harmonyMix: this.settings().harmonyMix ?? 0.4,
    accompanimentMix: this.settings().accompanimentMix ?? 0.9,
    pretrainModel: this.settings().pretrainModel ?? 'ddsp6.3_6x512_10x2048',
    pretrain: this.setup.pretrainState(),
    // 最近切好的语料目录：训练页「选干声目录」默认停在这里，不用从盘符翻
    lastCorpus: (() => {
      try {
        const tr = join(this.dataDir, 'voices', 'train');
        const dirs = readdirSync(tr).filter((x) => x.startsWith('corpus-')).sort();
        return dirs.length ? join(tr, dirs[dirs.length - 1]) : '';
      } catch { return ''; }
    })(),
    };
  }
}
