/**
 * Song-learning studio: combines "environment", "model shelf", "voices" and "recipe"; exposes only three things:
 *   status()     can we learn now, what's missing, status of each item (both the page and she read this)
 *   prepare()    fill in everything missing with one click: install environment → download models the current recipe needs. No choices for the user
 *   plan(out)    what to run when learning a song (for Learner)
 * Manual mode (python and sing.json filled in settings) is for people who like tinkering: use their own environment, skip all this.
 */

import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildConfig, modelsFor, msstComplete, resolveRecipe, type RecipeChoice } from './recipe';
import { Setup } from './setup';
import { Shelf, type Catalog } from './shelf';
import { Voices } from './voices';
import type { Plan } from './learner';
import type { ToolPaths } from './index';
import { Trainer } from './train';

export interface StudioSettings {
  python: string;
  config: string;
  remote: string;
  recipe: RecipeChoice;
  voice: string | null;
  /** 换声时测音高用哪个提取器：fcpe 快、rmvpe 八度更稳 */
  pitchEngine?: 'fcpe' | 'rmvpe';
  /** 训练底模包 id（决定网络结构） */
  pretrainModel?: string;
  /** our own model mirror (on ModelScope); empty = use the one written in the catalog */
  mirror: string;
  /** local toolchain path (empty = bundled default) */
  paths: ToolPaths;
}

export interface Need { kind: 'env' | 'model' | 'voice' | 'msst'; id?: string; name: string; bytes?: number }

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
        cli: p.asrCli?.trim() || asr('audiocpp_cli.exe'),
        model: p.asrModel?.trim() || asr('qwen3-asr-1.7b-q8_0.gguf'),
        aligner: p.asrAligner?.trim() || asr('qwen3-forced-aligner-0.6b-q8_0.gguf'),
      };
    }, () => this.settings().paths?.msstHome ?? '', () => this.settings().paths?.svcUrl ?? '', () => this.settings().pitchEngine ?? 'fcpe');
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
    if (!(await this.setup.ready()).ok) out.push({ kind: 'env', name: '学歌环境（Python + PyTorch，约 5 GB）', bytes: 5e9 });
    // 2026-12-03: what the current recipe needs decides the download — the recommended one wants the six-stem set, fast/light only the small PolarFormer
    const use = this.recipe().use;
    if (use.separate === 'logic-roformer') {
      if (await this.msstMissing()) out.push({ kind: 'msst', name: '六轨分离模型（logic，约 3.3 GB）', bytes: 3.3e9 });
      // 2026-12-03: prepare() also installs the optional ASR set for this recipe — list it (unless a Qwen route is already wired) so the button size isn't a surprise
      if (this.asrRoute().route !== 'qwen') out.push({ kind: 'asr', name: '听词组件（Qwen3 ASR + 对齐，可选，约 3.6 GB）', bytes: 3.6e9 });
    } else if (!(await this.shelf.installed(use.separate))) {
      const m = this.shelf.model(use.separate);
      out.push({ kind: 'model', id: use.separate, name: m?.name ?? use.separate, bytes: this.shelf.bytes(use.separate) });
    }
    for (const id of modelsFor(use)) {
      if (this.lyricCovered() && id === 'whisper-large-v3') continue;
      if (!(await this.shelf.installed(id))) out.push({ kind: 'model', id, name: this.shelf.model(id)?.name ?? id, bytes: this.shelf.bytes(id) });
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
  async ensureBridge(): Promise<void> {
    try {
      if (!existsSync(join(this.dataDir, 'bridge', 'server.mjs'))) return;
      await this.setup.ensureBridge();
    } catch {
      // a missing bridge only means the original voice stays — learning must not fail because of it
    }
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
    const first = n[0];
    return `学歌还没准备好：还缺${n.map((x) => x.name).join('、')}。在「学歌设置」点「一键准备」就行`;
  }

  /** one-click prepare: fill in what's missing, without asking the user */
  async prepare(): Promise<void> {
    if (this.preparing) return;
    this.preparing = true;
    this.prepareError = null;
    try {
      // run every time (each step is idempotent): if some step failed last time, it can be fixed this time; ready() only handles the environment, not separation/lyrics models
      const use = this.recipe().use;
      const sixStem = use.separate === 'logic-roformer';
      // 2026-12-03: don't pull the six-stem 3.3 GB set and the 3.6 GB ASR set when the recipe only needs the small separator
      const installDir = this.settings().paths?.installDir?.trim();
      // 底模只在「推荐」配方下一键带：轻量/快速配方不占这 1 GB，训练页里想用再自己下
      const withPretrain = this.recipe().id === 'recommended';
      // 修音软件也只在「推荐」配方下默认装：快速/轻量不占这 200 MB
      await this.setup.install({ sep: sixStem, asr: sixStem, dir: installDir || undefined, pretrain: withPretrain, opentune: withPretrain });
      const bad = this.setup.steps.filter((x) => x.state === 'failed');
      if (bad.length) this.prepareError = bad.map((x) => `${x.name}：${x.detail ?? '没装成'}`).join('；');
      for (const id of modelsFor(this.recipe().use)) {
        // with the lyrics component installed it goes through Qwen, no need to download the 3GB whisper fallback
        if (this.lyricCovered() && id === 'whisper-large-v3') continue;
        await this.shelf.download(id, this.mirror);
      }
    } catch (err) {
      this.prepareError = (err as Error).message;
    } finally {
      this.preparing = false;
    }
  }

  /** 桥的实际地址：设置里填了用填的，否则用桥自己写的 port（可能从 9881 往后让过） */
  svcBase(): string {
    return this.setup.resolvedSvcUrl();
  }

  /** the bridge's call token: written by the bridge to <data dir>/bridge/token; empty when there is none */
  bridgeToken(): string {
    try { return readFileSync(join(this.dataDir, 'bridge', 'token'), 'utf8').trim(); } catch { return ''; }
  }

  /** env vars for running the learning program: the plugin's own environment needs the bin directory containing ffmpeg */
  private env(managed: boolean): NodeJS.ProcessEnv {
    // voice-conversion bridge address: the python side (svc_convert.py / edit_worker.py) reads this env var, default 9881
    // 桥可能从 9881 往后让过端口：给 python 的地址要跟桥实际监听的一致
    const svc = this.setup.resolvedSvcUrl();
    // which route lyrics take: if whisper.cpp is filled in use it (Vulkan works on AMD cards), otherwise faster-whisper
    const wcli = this.settings().paths?.whisperCli?.trim();
    const wggml = this.settings().paths?.whisperGgml?.trim();
    // lyrics/timing: if the Qwen trio is filled in, hand it to audio.cpp (fast); otherwise look under the data directory convention, falling back to whisper
    const acli = this.settings().paths?.asrCli?.trim();
    const amodel = this.settings().paths?.asrModel?.trim();
    const aalign = this.settings().paths?.asrAligner?.trim();
    const baseEnv = {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      ...(svc ? { DSH_SING_SVC: svc } : {}),
      ...(this.bridgeToken() ? { DSH_SING_SVC_TOKEN: this.bridgeToken() } : {}),
      ...(wcli && wggml ? { DSH_SING_WHISPER_CLI: wcli, DSH_SING_WHISPER_GGML: wggml } : {}),
      ...(acli ? { DSH_SING_ASR_CLI: acli } : {}),
      ...(amodel ? { DSH_SING_ASR_MODEL: amodel } : {}),
      ...(aalign ? { DSH_SING_ALIGNER: aalign } : {}),
    };
    if (!managed) return baseEnv;
    const sep = process.platform === 'win32' ? ';' : ':';
    // 2026-12-01: the child process must know the plugin's own data directory, otherwise the default ASR/whisper paths in prepare.py point at ~/.dsh
    return { ...baseEnv, DSH_SING_HOME: this.dataDir, KMP_DUPLICATE_LIB_OK: 'TRUE', HF_HUB_OFFLINE: '1', PATH: `${join(this.setup.root, 'bin')}${sep}${process.env.PATH ?? ''}` };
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

  async plan(out: string): Promise<Plan> {
    const s = this.settings();
    // learning a song needs exclusive VRAM: the resident voice-conversion engine takes 18 GB, and squeezed together with separation / vocal extraction / dereverb, conversion is twice as slow (measured 21.7 → 52.6 s).
    // when learning on a remote machine it uses the other side's VRAM, so the local bridge needs no change.
    if (!s.remote.trim()) await this.restSvc();
    if (this.manual) return { python: s.python, config: s.config, key: null, remote: s.remote, env: this.env(false), recipe: 'manual' };
    const recipe = this.recipe();
    const voice = await this.voices.get(s.voice);
    // before learning, sync the voice model from settings to the bridge (lost if the bridge process restarted; restore it automatically here; on failure stay silent, the learning step will degrade)
    this.syncSvcModel(s.paths ?? {});
    const { config, key } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, s.paths ?? {}, this.dataDir, this.lyricCovered());
    await mkdir(out, { recursive: true });
    const file = join(out, 'recipe.json');
    await writeFile(file, JSON.stringify({ recipe: recipe.id, voice: voice?.name, ...config }, null, 2));
    return { python: this.setup.python, config: file, key, remote: '', recipe: recipe.id, env: this.env(true) };
  }

  /** config for preparing a dry-vocal corpus: same separation / karaoke / dereverb models as learning, no voice conversion */
  async datasetPlan(out: string): Promise<{ python: string; config: string; env: Record<string, string> }> {
    const s = this.settings();
    if (this.manual) throw new Error('现在是手动配置模式；干声语料要用「推荐」那套分离模型，先把配方切回推荐');
    const recipe = this.recipe();
    const voice = await this.voices.get(s.voice);
    const { config } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, s.paths ?? {}, this.dataDir, this.lyricCovered());
    await mkdir(out, { recursive: true });
    const file = join(out, 'dataset.json');
    await writeFile(file, JSON.stringify(config, null, 2));
    return { python: this.setup.python, config: file, env: this.env(true) };
  }

  /** the bridge's voice-conversion model: if settings has svcCkpt and it differs from the bridge's current one, make it switch; doesn't block learning */
  private syncSvcModel(paths: Partial<ToolPaths>): void {
    const ckpt = (paths.svcCkpt ?? '').trim();
    if (!ckpt) return;
    const base = this.setup.resolvedSvcUrl();
    void (async () => {
      try {
        const h = await (await fetch(base + '/health', { signal: AbortSignal.timeout(1500) })).json() as { ckpt?: string | null };
        if (h?.ckpt === ckpt) return;
        await fetch(base + '/reload', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(this.bridgeToken() ? { 'x-svc-token': this.bridgeToken() } : {}) },
          body: JSON.stringify({ ckpt }),
          signal: AbortSignal.timeout(15000),
        });
      } catch { /* bridge not up: the learning step naturally degrades to the original vocal */ }
    })();
  }

  /** before learning, have the voice-conversion bridge unload the engine to give VRAM back to this run; the conversion step's convert() calls ensureEngine(), and it comes back in a dozen seconds */
  private async restSvc(): Promise<void> {
    const base = this.setup.resolvedSvcUrl();
    try {
      await fetch(base + '/stop-engine', { method: 'POST', headers: { ...(this.bridgeToken() ? { 'x-svc-token': this.bridgeToken() } : {}) }, signal: AbortSignal.timeout(5000) });
    } catch { /* bridge not up, or an old bridge without /stop-engine: ignore, learning proceeds */ }
  }

  /** which route lyrics/timing currently take: qwen (default) / whisper.cpp / faster-whisper, with missing files listed */
  private asrRoute() {
    const p = this.settings().paths ?? {};
    const asrBase = this.settings().paths?.installDir?.trim() ? join(this.settings().paths!.installDir.trim(), 'asr') : join(this.setup.root, '..', 'asr');
    const asr = (name: string) => join(asrBase, name);
    const cli = p.asrCli?.trim() || asr('audiocpp_cli.exe');
    const model = p.asrModel?.trim() || asr('qwen3-asr-1.7b-q8_0.gguf');
    const aligner = p.asrAligner?.trim() || asr('qwen3-forced-aligner-0.6b-q8_0.gguf');
    const missing = [cli, model, aligner].filter((f) => !existsSync(f));
    if (!missing.length) return { route: 'qwen', cli, model, aligner, missing };
    const wcli = p.whisperCli?.trim();
    const wggml = p.whisperGgml?.trim();
    if (wcli && wggml && existsSync(wcli) && existsSync(wggml)) return { route: 'whisper-cpp', missing };
    return { route: 'faster-whisper', missing };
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
      models: this.catalog.models.map((m) => ({ ...m, files: undefined, msst: undefined, place: undefined, ...models.find((x) => x.id === m.id) })),
      voices: await this.voices.list(),
      voice: (await this.voices.get(this.settings().voice))?.id ?? null,
      paths: this.settings().paths,
      asr: this.asrRoute(),
      tourSeen: this.settings().tourSeen === true,
      mirror: !!this.mirror,
    pitchEngine: this.settings().pitchEngine ?? 'fcpe',
    pretrainModel: this.settings().pretrainModel ?? 'ddsp6.3_6x512_10x2048',
    pretrain: this.setup.pretrainState(),
    };
  }
}
