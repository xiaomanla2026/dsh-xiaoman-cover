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
import { Shelf, type Catalog } from './shelf';
import { Voices, type Voice } from './voices';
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

export interface Need { kind: 'env' | 'model' | 'voice' | 'msst' | 'asr'; id?: string; name: string; bytes?: number }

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
    // 2026-12-13: 去混响统一用 msst 的 anvuew（推荐链路也一样），缺了要提示
    if (use.dereverb && (await this.msstMissing())) out.push({ kind: 'msst', name: '去混响模型（anvuew，约 0.9 GB）', bytes: 913e6 });
    if (use.separate === 'logic-roformer') {
      const logicW = join(this.dataDir, 'msst', 'pretrain', 'logic_roformer.pt');
      if ((await this.msstMissing()) || !existsSync(logicW)) out.push({ kind: 'msst', name: '六轨分离模型（logic，约 1.8 GB）', bytes: 1.8e9 });
      // 2026-12-03: prepare() also installs the optional ASR set for this recipe — list it (unless a Qwen route is already wired) so the button size isn't a surprise
      if (this.asrRoute().route !== 'qwen') out.push({ kind: 'asr', name: '听词组件（Qwen3 ASR + 对齐，可选，约 3.6 GB）', bytes: 3.6e9 });
    } else if (!(await this.shelf.installed(use.separate))) {
      const m = this.shelf.model(use.separate);
      out.push({ kind: 'model', id: use.separate, name: m?.name ?? use.separate, bytes: this.shelf.bytes(use.separate) });
    }
    // 2026-12-14: 拆主唱模型也要列出来（一键准备据此补下载）
    if (use.karaoke && !(await this.shelf.installed(use.karaoke))) {
      const mk = this.shelf.model(use.karaoke);
      out.push({ kind: 'model', id: use.karaoke, name: mk?.name ?? use.karaoke, bytes: this.shelf.bytes(use.karaoke) });
    }
    for (const id of modelsFor(use)) {
      // Whisper 只是听词的兜底，不塞进一键准备（3.1GB 太重）；想用的人去「模型货架」自己装
      if (id === 'whisper-large-v3') continue;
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
        if (this.lyricCovered() && need.id === 'whisper-large-v3') continue;
        await this.shelf.download(need.id, this.mirror);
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
  private env(managed: boolean): Record<string, string> {
    const clean = (e: NodeJS.ProcessEnv): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(e)) if (typeof v === 'string') out[k] = v;
      return out;
    };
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
    if (!managed) return clean(baseEnv);
    const sep = process.platform === 'win32' ? ';' : ':';
    // 2026-12-01: the child process must know the plugin's own data directory, otherwise the default ASR/whisper paths in prepare.py point at ~/.dsh
    return clean({ ...baseEnv, XIAOMAN_SING_HOME: this.dataDir, KMP_DUPLICATE_LIB_OK: 'TRUE', HF_HUB_OFFLINE: '1', PATH: `${join(this.setup.root, 'bin')}${sep}${process.env.PATH ?? ''}` });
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
    // 还没选声音时用默认音色（一键准备装的小满），学歌开箱即用
    const voice = (await this.voices.get(s.voice)) ?? (await this.voices.get('xiaoman-dsvc')) ?? null;
    const paths = { ...(s.paths ?? {}) };
    if (voice && !(paths.svcCkpt ?? '').trim()) paths.svcCkpt = join(this.dataDir, 'svc', 'exp', 'xiaoman-dsvc', 'model.pth');
    // before learning, sync the voice model from settings to the bridge (lost if the bridge process restarted; restore it automatically here; on failure stay silent, the learning step will degrade)
    this.syncSvcModel(paths);
    const { config, key } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, paths, this.dataDir, this.lyricCovered());
    // 2026-12-14: 混音比例跟设置页走（伴唱保留、伴奏相对人声）
    config.harmonyMix = s.harmonyMix;
    config.accompanimentMix = s.accompanimentMix;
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
  syncSvcModel(paths: Partial<ToolPaths>): void {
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
    const cli = p.asrCli?.trim() || asr(ASR_CLI_NAME);
    const model = p.asrModel?.trim() || asr('qwen3-asr-1.7b-q8_0.gguf');
    const aligner = p.asrAligner?.trim() || asr('qwen3-forced-aligner-0.6b-q8_0.gguf');
    const missing = [cli, model, aligner].filter((f) => !existsSync(f));
    if (!missing.length) return { route: 'qwen', cli, model, aligner, missing };
    const wcli = p.whisperCli?.trim();
    const wggml = p.whisperGgml?.trim();
    if (wcli && wggml && existsSync(wcli) && existsSync(wggml)) return { route: 'whisper-cpp', missing };
    return { route: 'faster-whisper', missing };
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
    const p = this.settings().paths;
    const MSST = p.msstHome && msstComplete(p.msstHome) ? p.msstHome
      : p.installDir && msstComplete(join(p.installDir, 'msst')) ? join(p.installDir, 'msst')
        : join(this.dataDir, 'msst');
    const pick = (v: string | undefined, d: string) => (v && v.trim() ? v.trim() : d);
    const karaFraz = join(MSST, 'pretrain', 'bs_roformer_karaoke_frazer_becruily.ckpt');
    const karaCfgFraz = join(MSST, 'configs', 'config_karaoke_frazer_becruily.yaml');
    return {
      msstPython: pick(p.msstPython, this.setup.python),
      msstHome: MSST,
      logicCfg: pick(p.logicCfg, join(MSST, 'configs', 'logic_pro_config_v1.yaml')),
      logicCkpt: pick(p.logicCkpt, join(MSST, 'pretrain', 'logic_roformer.pt')),
      karaCkpt: pick(p.karaCkpt, existsSync(karaFraz) ? karaFraz : join(MSST, 'pretrain', 'mel_band_roformer_karaoke_becruily.ckpt')),
      karaCfg: pick(p.karaCfg, existsSync(karaCfgFraz) ? karaCfgFraz : join(MSST, 'configs', 'config_karaoke_becruily.yaml')),
      dereverbCkpt: pick(p.dereverbCkpt, join(MSST, 'pretrain', 'dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt')),
      dereverbCfg: pick(p.dereverbCfg, join(MSST, 'configs', 'dereverb_mel_band_roformer_anvuew.yaml')),
      msstEntry: pick(p.msstEntry, ''),
      svcUrl: pick(p.svcUrl, 'http://127.0.0.1:9881'),
      asrCli: pick(p.asrCli, join(this.dataDir, 'asr', ASR_CLI_NAME)),
      asrModel: pick(p.asrModel, join(this.dataDir, 'asr', 'qwen3-asr-1.7b-q8_0.gguf')),
      asrAligner: pick(p.asrAligner, join(this.dataDir, 'asr', 'qwen3-forced-aligner-0.6b-q8_0.gguf')),
      whisperCli: pick(p.whisperCli, join(this.dataDir, 'asr', 'whisper-cli.exe')),
      whisperGgml: pick(p.whisperGgml, join(this.dataDir, 'asr', 'ggml-large-v3.bin')),
      modelsDir: this.shelf.dir,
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
      models: [
        ...this.catalog.models.map((m) => ({ ...m, files: undefined, msst: undefined, place: undefined, ...models.find((x) => x.id === m.id) })),
        {
          id: 'opentune-control',
          step: 'opentune',
          name: 'OpenTune 修音准',
          note: '把跑调的音拉回准星（真改干声）；「一键准备」会跟着装，约 200 MB。想加它进链路就在高级设置里勾上。',
          license: 'MIT',
          installed: existsSync(join(this.dataDir, 'opentune', 'OpenTune.exe')),
          bytes: 0,
        },
      ],
      ...(await this.voiceState()),
      paths: this.settings().paths,
      pathDefaults: this.pathDefaults(),
      asr: this.asrRoute(),
      tourSeen: this.settings().tourSeen === true,
      mirror: !!this.mirror,
    pitchEngine: this.settings().pitchEngine ?? 'fcpe',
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
