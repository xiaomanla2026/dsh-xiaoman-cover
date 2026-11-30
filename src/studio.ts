/**
 * 学歌工作室：把「环境」「模型货架」「声音」「配方」合在一起，对外只回答三件事：
 *   status()     现在能不能学、缺什么、每一项的状态（页面和她都看这个）
 *   prepare()    一键把缺的都补上：装环境 → 下当前配方要的模型。不用用户做任何选择
 *   plan(out)    学一首歌时用什么跑（给 Learner）
 * 手动模式（设置里填了 python 和 sing.json）给愿意折腾的人：用他自己的环境，不走这些。
 */

import { existsSync } from 'node:fs';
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
  /** 我们自己的模型镜像（ModelScope 上），空 = 用目录里写的 */
  mirror: string;
  /** 本机工具链路径（空 = 包内默认） */
  paths: ToolPaths;
}

export interface Need { kind: 'env' | 'model' | 'voice' | 'msst'; id?: string; name: string; bytes?: number }

export class Studio {
  readonly setup: Setup;
  readonly shelf: Shelf;
  readonly voices: Voices;
  /** 训练音色模型的台子（官方 6.3 的两种 python：preprocess / train_reflow） */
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
    }, () => this.settings().paths?.msstHome ?? '', () => this.settings().paths?.svcUrl ?? '');
    this.shelf = new Shelf(catalog, join(dataDir, 'models'), onChange, () => {
      const p = this.settings().paths;
      return join(p.msstHome || join(dataDir, 'msst'), 'pretrain');
    });
    this.voices = new Voices(join(dataDir, 'voices'));
    this.trainer = new Trainer({
      python: () => (this.manual ? this.settings().python : this.setup.python),
      svcDir: join(dataDir, 'svc'),
      device: () => (this.setup.gpu ? 'cuda' : 'cpu'),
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

  /** 还缺什么（按要补的顺序） */
  async needs(): Promise<Need[]> {
    if (this.manual) return [];
    const out: Need[] = [];
    if (!(await this.setup.ready()).ok) out.push({ kind: 'env', name: '学歌环境（Python + PyTorch，约 5 GB）', bytes: 5e9 });
    // 分离模型：学歌第一步就是把伴奏和人声分开，没有它永远卡在第一步；设置里填了半截路径也算缺
    if (await this.msstMissing()) out.push({ kind: 'msst', name: '分离模型（六轨分离 + 拆主唱 + 去混响，约 3.3 GB）', bytes: 3.3e9 });
    for (const id of modelsFor(this.recipe().use)) {
      if (this.lyricCovered() && id === 'whisper-large-v3') continue;
      if (!(await this.shelf.installed(id))) out.push({ kind: 'model', id, name: this.shelf.model(id)?.name ?? id, bytes: this.shelf.bytes(id) });
    }
    // 2026-11-29 可移植：声音不再算「必需」——没有音色模型也能学（换声那步降级成原唱），别拦人。
    return out;
  }

  /** 分离模型齐不齐：用户填的目录、或一键准备装的数据目录/msst，任一个能跑就不缺 */
  private async msstMissing(): Promise<boolean> {
    const user = this.settings().paths?.msstHome?.trim() ?? '';
    if (user && msstComplete(user)) return false;
    return !msstComplete(join(this.dataDir, 'msst'));
  }

  /** 听词已经能走 Qwen（听词组件装好了）时，whisper 兜底模型就不必再下 */
  private lyricCovered(): boolean {
    return this.asrRoute().route === 'qwen';
  }

  /** 给 Learner：一句话说缺什么 */
  async check(): Promise<string | null> {
    const n = await this.needs();
    if (!n.length) return null;
    const first = n[0];
    return `学歌还没准备好：还缺${n.map((x) => x.name).join('、')}。在「学歌设置」点「一键准备」就行`;
  }

  /** 一键准备：缺什么补什么，不问用户 */
  async prepare(): Promise<void> {
    if (this.preparing) return;
    this.preparing = true;
    this.prepareError = null;
    try {
      // 每次都跑一遍（每一步自己幂等检查）：上次有哪步没装成，这次能补上；ready() 只管环境，不管分离/听词模型
      await this.setup.install();
      const bad = this.setup.steps.filter((x) => x.state === 'failed');
      if (bad.length) this.prepareError = bad.map((x) => `${x.name}：${x.detail ?? '没装成'}`).join('；');
      for (const id of modelsFor(this.recipe().use)) {
        // 听词组件装好了就走 Qwen，不用再下 3GB 的 whisper 兜底
        if (this.lyricCovered() && id === 'whisper-large-v3') continue;
        await this.shelf.download(id, this.mirror);
      }
    } catch (err) {
      this.prepareError = (err as Error).message;
    } finally {
      this.preparing = false;
    }
  }

  /** 跑学歌程序的环境变量：插件自己的环境要带上 ffmpeg 所在的 bin 目录 */
  private env(managed: boolean): NodeJS.ProcessEnv {
    // 换声桥地址：python 那边（svc_convert.py / edit_worker.py）读这个环境变量，默认 9881
    const svc = this.settings().paths?.svcUrl?.trim();
    // 认歌词走哪条路：填了 whisper.cpp 就用它（Vulkan 能吃 AMD 卡），没填就用 faster-whisper
    const wcli = this.settings().paths?.whisperCli?.trim();
    const wggml = this.settings().paths?.whisperGgml?.trim();
    // 听词/对时间：填了 Qwen 三件套就交给 audio.cpp（快），没填就按数据目录约定找，找不到回落 whisper
    const acli = this.settings().paths?.asrCli?.trim();
    const amodel = this.settings().paths?.asrModel?.trim();
    const aalign = this.settings().paths?.asrAligner?.trim();
    const baseEnv = {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      ...(svc ? { DSH_SING_SVC: svc } : {}),
      ...(wcli && wggml ? { DSH_SING_WHISPER_CLI: wcli, DSH_SING_WHISPER_GGML: wggml } : {}),
      ...(acli ? { DSH_SING_ASR_CLI: acli } : {}),
      ...(amodel ? { DSH_SING_ASR_MODEL: amodel } : {}),
      ...(aalign ? { DSH_SING_ALIGNER: aalign } : {}),
    };
    if (!managed) return baseEnv;
    const sep = process.platform === 'win32' ? ';' : ':';
    // 2026-12-01：子进程必须知道插件自己的数据目录，否则 prepare.py 里 ASR/whisper 的默认路径会指到 ~/.dsh 去
    return { ...baseEnv, DSH_SING_HOME: this.dataDir, KMP_DUPLICATE_LIB_OK: 'TRUE', HF_HUB_OFFLINE: '1', PATH: `${join(this.setup.root, 'bin')}${sep}${process.env.PATH ?? ''}` };
  }

  /** 修音页的常驻进程用什么跑：学这首歌时的配置（配方模式在歌的目录里有 recipe.json；手动模式用设置里的 sing.json） */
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
    // 学歌要独占显存：换声引擎常驻吃 18 GB，和分离/拆主唱/去混响挤在一起时换声会慢一倍（实测 21.7 → 52.6 秒）。
    // 学到远程机器上的时候用的是对方显存，本机桥不用动。
    if (!s.remote.trim()) await this.restSvc();
    if (this.manual) return { python: s.python, config: s.config, key: null, remote: s.remote, env: this.env(false), recipe: 'manual' };
    const recipe = this.recipe();
    const voice = await this.voices.get(s.voice);
    // 学歌前把设置里的换声模型同步给桥（桥进程重启过就丢了，这里自动补一次；失败就静默，学歌那步会降级）
    this.syncSvcModel(s.paths ?? {});
    const { config, key } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, s.paths ?? {}, this.dataDir, this.lyricCovered());
    await mkdir(out, { recursive: true });
    const file = join(out, 'recipe.json');
    await writeFile(file, JSON.stringify({ recipe: recipe.id, voice: voice?.name, ...config }, null, 2));
    return { python: this.setup.python, config: file, key, remote: '', recipe: recipe.id, env: this.env(true) };
  }

  /** 桥的换声模型：设置里有 svcCkpt 且跟桥当前的不一样就让它换上，不阻塞学歌 */
  private syncSvcModel(paths: Partial<ToolPaths>): void {
    const ckpt = (paths.svcCkpt ?? '').trim();
    if (!ckpt) return;
    const base = (paths.svcUrl?.trim() || 'http://127.0.0.1:9881').replace(/\/+$/, '');
    void (async () => {
      try {
        const h = await (await fetch(base + '/health', { signal: AbortSignal.timeout(1500) })).json() as { ckpt?: string | null };
        if (h?.ckpt === ckpt) return;
        await fetch(base + '/reload', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ckpt }),
          signal: AbortSignal.timeout(15000),
        });
      } catch { /* 桥没起：学歌那步自然降级成原唱 */ }
    })();
  }

  /** 学歌前让换声桥把引擎退掉，把显存还给这一次学歌；换声那一步 convert() 里会 ensureEngine()，十几秒自己装回来 */
  private async restSvc(): Promise<void> {
    const base = (this.settings().paths?.svcUrl?.trim() || 'http://127.0.0.1:9881').replace(/\/+$/, '');
    try {
      await fetch(base + '/stop-engine', { method: 'POST', signal: AbortSignal.timeout(5000) });
    } catch { /* 桥没起，或者还是不带 /stop-engine 的老桥：ignore，学歌照跑 */ }
  }

  /** 听词/对时间现在走哪条：qwen（默认）/ whisper.cpp / faster-whisper，缺的文件列出来 */
  private asrRoute() {
    const p = this.settings().paths ?? {};
    const asr = (name: string) => join(this.setup.root, '..', 'asr', name);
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
      mirror: !!this.mirror,
    };
  }
}
