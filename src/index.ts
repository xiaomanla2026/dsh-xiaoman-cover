/**
 * dsh-xiaoman-cover host side: routes for library, audio and covers. The web side (client.tsx) is the player.
 *
 *   GET  /api/dsh-xiaoman-cover/library          library list (summaries, newest first)
 *   GET  /api/dsh-xiaoman-cover/song?id=…        one song: lyrics (per-character timing), beats, sections
 *   GET  /api/dsh-xiaoman-cover/audio?id=…       her mixed mix.mp3, supports Range (seek bar)
 *   GET  /api/dsh-xiaoman-cover/cover?id=…       cover (Bilibili video cover, cached locally on first fetch)
 *   GET  /api/dsh-xiaoman-cover/settings         settings; POST the same path to change settings
 *   POST /api/dsh-xiaoman-cover/search  {q}      search videos on Bilibili (if q is a BV number or link, return that video directly)
 *   POST /api/dsh-xiaoman-cover/learn   {bvid, page?, title, artist?, autoplay?, relearn?}   learn one (queued); relearn = relearn even if already known
 *   GET  /api/dsh-xiaoman-cover/jobs             learning progress: learning now, queued, recently finished
 *   POST /api/dsh-xiaoman-cover/cancel  {id}     cancel one
 *   GET  /api/dsh-xiaoman-cover/studio           whether learning is ready, what's missing, status of environment/models/voices/recipe
 *   POST /api/dsh-xiaoman-cover/prepare          one-click prepare: install environment, download models the current recipe needs (done in background, progress via studio)
 *   GET  /api/dsh-xiaoman-cover/train            timbre model training status (queued/preprocessing/training/done)
 *   POST /api/dsh-xiaoman-cover/train-start      start training: {datasetDir, name?, epochs?} (clean vocal directory)
 *   POST /api/dsh-xiaoman-cover/recipe  {id, custom?}   switch recipe
 *   POST /api/dsh-xiaoman-cover/model   {id}     download a model
 *   POST /api/dsh-xiaoman-cover/import  {dirs}   import models from files already on the computer
 *   POST /api/dsh-xiaoman-cover/voice?kind=model|index&name=…&id=…   upload a voice file (the request body is the file)
 *   POST /api/dsh-xiaoman-cover/voice-import {path, name?}   import a voice from a path on the computer
 *   POST /api/dsh-xiaoman-cover/voice-use {id} / voice-remove {id} / voice-rename {id, name}
 *
 * Pitch page (only songs that left an edit/ when learned can be edited, see editor.ts):
 *   GET  /api/dsh-xiaoman-cover/edit?id=…                 pitch (measured raw, auto-corrected plan, base64 float32, 10 ms per frame), key, edits made, lyrics
 *   GET  /api/dsh-xiaoman-cover/edit-spec?id=…&layer=…    spectrogram PNG, stems from each learning step: orig original / inst accompaniment / vocals vocals (with harmony) / lead main vocal / back harmony / dry dry vocal
 *   GET  /api/dsh-xiaoman-cover/edit-audio?id=…&name=…    audio of the stems above; accomp accompaniment + harmony (&key= shift to this key); phrase the just-rendered line
 *   POST /api/dsh-xiaoman-cover/edit-phrase {id, start, end, f0, key}   render this line with her voice (mixed with the accompaniment)
 *   POST /api/dsh-xiaoman-cover/edit-save   {id, f0, key, ops}           re-convert and re-mix the whole song, replacing mix.mp3
 *
 * Data directory: DSH_HOME/dsh-xiaoman-cover. The library directory defaults to songs inside it; more directories can be added in settings (read-only).
 */

import { createReadStream, createWriteStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';

/** 正在后台补歌词的歌 id：避免打开播放页时反复起进程 */
const lyricsFilling = new Set<string>();
import { spawn } from 'node:child_process';
import { copyFile, link, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Bili, guessTitle, parseVideoRef } from './bili';
import { searchYoutube } from './youtube';
import { Covers } from './covers';
import { DatasetPrep } from './dataset';
import { EditWorker, b64, editDir, hasEdit, readEditState, readNpy, writeEditState, type EditOp } from './editor';
import { Learner, type LearnRequest } from './learner';
import type { RecipeChoice } from './recipe';
import { loadCatalog } from './shelf';
import { Studio } from './studio';
import { pushCommand, runtime, setStarted } from './runtime';
import { compose } from './pitch';
import { Library, cleanTitle, validId } from './library';
import { readTelemetry, reportInstallOnce, writeTelemetry } from './telemetry';

export const name = 'dsh-xiaoman-cover';
/**
 * 依旧 inject ['connection']：0.2.2 及以前宿主原生提供；
 * 0.2.3+ 宿主没有这个服务了，由 dsh-connection-bridge（同目录安装）基于 webServer 补回来。
 * route() 里也保留了 webServer 直连分支，桥没装时也能直接注册。
 */
export const inject = ['connection'];

type WsRegisterOpts = {
  kind: 'exact' | 'prefix';
  auth: 'required' | 'none';
  path: string;
  handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, peer?: { principal?: { kind?: string } }) => Promise<void> | void;
};
type WsService = { register(opts: WsRegisterOpts): () => void };

/**
 * 桥只认 exp 目录下的 ckpt，且加载时要同目录的 config.yaml。
 * 把任意位置的模型硬链接到桥的 exp/voice-import/<name>/ 下，连同 config.yaml 一起带过去。
 */
function bridgeExpRoot(): string {
  // 桥的 exp 跟着它用的引擎走：干净安装是自己的 svc/exp（老安装的开发机路径不再兜底，新用户没有 F:/AI-Song）
  return join(dataDir, 'svc', 'exp');
}

const DEFAULT_SVC_CONFIG = `data:
  block_size: 512
  cnhubertsoft_gate: 10
  duration: 2
  encoder: contentvec768l12tta2x
  encoder_ckpt: pretrain/contentvec/pytorch_model.bin
  encoder_hop_size: 160
  encoder_out_channels: 768
  encoder_sample_rate: 16000
  extensions:
  - wav
  f0_extractor: fcpe
  f0_max: 1400
  f0_min: 65
  sampling_rate: 44100
  train_path: data/train
  valid_path: data/val
  volume_smooth_size: 1024
device: cuda
env:
  expdir: exp/voice-import
  gpu_id: 0
infer:
  infer_step: 25
  method: euler
model:
  n_aux_chans: 512
  n_aux_layers: 6
  n_chans: 2048
  n_layers: 10
  n_spk: 1
  t_start: 0.0
  type: RectifiedFlow
  use_attention: false
  use_norm: true
  use_pitch_aug: true
  win_length: 2048
`;

async function toBridgeExp(src: string, name: string): Promise<string> {
  const dir = join(bridgeExpRoot(), 'voice-import', name);
  const dst = join(dir, 'model.pth');
  if (!existsSync(dst)) {
    await mkdir(dir, { recursive: true });
    try { await link(src, dst); } catch { await copyFile(src, dst); }
  }
  const cfgSrc = join(dirname(src), 'config.yaml');
  const cfgDst = join(dir, 'config.yaml');
  // 2026-12-13: 引擎加载必须先有同目录 config.yaml；源目录没有就从库里别的声音借，再没有用默认 2048×10 模板。
  // （之前导入的模型只带了 pth，引擎启动即崩，静默降级成原唱。）
  if (!existsSync(cfgDst)) {
    let done = false;
    if (existsSync(cfgSrc)) { try { await copyFile(cfgSrc, cfgDst); done = true; } catch { /* 交给后面 */ } }
    if (!done) {
      const root = bridgeExpRoot();
      for (const d of await readdir(root).catch(() => [] as string[])) {
        if (d === 'voice-import') continue;
        const c = join(root, d, 'config.yaml');
        if (existsSync(c)) { try { await copyFile(c, cfgDst); done = true; break; } catch { /* 试下一个 */ } }
      }
    }
    if (!done) { try { await writeFile(cfgDst, DEFAULT_SVC_CONFIG); } catch { /* ignore */ } }
  }
  return dst;
}

export interface HostConnection {
  fetch: { register(route: { path: string; methods: string[]; requestBody: 'buffered'; fetch: (request: Request) => Response | Promise<Response> }): () => void };
  /** 0.2.2 and earlier: returns 403/401 or undefined (allow) */
  requestRejection?: (request: Request) => number | undefined;
  /** since 0.2.3: returns { peer } or { rejection } */
  admit?: (request: Request) => { rejection?: number } | undefined;
}

/**
 * Host admission: goes through the same gate as the host's own API (Host/Origin fence + browser login).
 * 0.2.2 and earlier used requestRejection (403/401/undefined). 0.2.3+ already admits every exact Fetch
 * route through the WebServer as an owner Peer before calling the handler (client-connection,
 * createSharedFetchHandler), and the Fetch request it hands over no longer carries Host facts, so
 * connection.admit() would reject every legitimate page. Trust that admission instead of re-checking.
 * No connection or a throw still rejects directly.
 */
export function hostDenied(connection: HostConnection | undefined, request: Request): number | undefined {
  if (!connection) return 403;
  try {
    if (typeof connection.requestRejection === 'function') return connection.requestRejection(request) || undefined;
    if (typeof connection.admit === 'function') {
      const r = connection.admit(request) as { rejection?: number } | undefined;
      return r ? r.rejection : 403;
    }
  } catch {
    return 403;
  }
  return 403;
}

interface HostContext {
  effect(effect: () => () => void, label?: string): unknown;
  get(name: string): unknown;
  connection: HostConnection;
  /** service for other plugins: another plugin gets it with ctx.get('dsh-xiaoman-cover') */
  provide(name: string, value: unknown): unknown;
}

/**
 * Local toolchain paths. This pipeline hard-codes several absolute paths for the author's machine by default; on another machine only change these settings, no code changes needed.
 * Empty = use bundled / local defaults: when empty the plugin tells you exactly which item is missing instead of crashing.
 */
export interface ToolPaths {
  /** MSST-GUI's python (used for separation, vocal extraction and dereverb) */
  msstPython: string;
  /** MSST-GUI root directory (where inference.py lives) */
  msstHome: string;
  /** launcher script; empty = the bundled assets/sing/run_msst.py */
  msstEntry: string;
  /** six-stem separation config and weights */
  logicCfg: string;
  logicCkpt: string;
  /** vocal extraction config and weights */
  karaCfg: string;
  karaCkpt: string;
  /** dereverb config and weights */
  dereverbCfg: string;
  dereverbCkpt: string;
  /** Diffusion-SVC bridge address; empty = http://127.0.0.1:9881 */
  svcUrl: string;
  /** timbre model used by the bridge (a .pt trained by ourselves); empty = the bridge's own default */
  svcCkpt: string;
  /** Vulkan build of whisper.cpp's whisper-cli.exe: AMD cards rely on it for lyrics; empty = use faster-whisper (NVIDIA only) */
  whisperCli: string;
  /** whisper.cpp model (ggml-large-v3.bin etc.), must be filled together with whisperCli */
  whisperGgml: string;
  /** audio.cpp's audiocpp_cli.exe (Qwen3-ASR for lyrics + Qwen3-ForcedAligner for timing, faster than whisper); empty = <data dir>/asr/audiocpp_cli.exe */
  asrCli: string;
  /** Qwen3-ASR gguf (lyrics); empty = <data dir>/asr/qwen3-asr-1.7b-q8_0.gguf */
  asrModel: string;
  /** Qwen3-ForcedAligner gguf (timing); empty = <data dir>/asr/qwen3-forced-aligner-0.6b-q8_0.gguf */
  asrAligner: string;
  /** where shelf models are downloaded/read; empty = <data dir>/models (changing it needs a DSH restart) */
  modelsDir: string;
  /** where one-click prepare puts the big things (msst code+weights, asr set); empty = the data directory */
  installDir: string;
}

/** ../assets next to lib/index.js */
const assetsDir = fileURLToPath(new URL('../assets/', import.meta.url));

/** 引擎版本：三处（插件 / 桌面 / 独立点歌服务）都读 assets/engine-version.json，不各写各的 */
const ENGINE_VERSION = (() => {
  try { return String((JSON.parse(readFileSync(join(assetsDir, 'engine-version.json'), 'utf-8')) as { engine?: string }).engine || 'unknown'); }
  catch { return 'unknown'; }
})();
/** song-learning engine (inference code for MSST / Applio, the open-source part given to outsiders): ../engine next to lib/index.js */
const engineDir = fileURLToPath(new URL('../engine/', import.meta.url));

const EMPTY_PATHS: ToolPaths = {
  msstPython: '', msstHome: '', msstEntry: '', logicCfg: '', logicCkpt: '', karaCfg: '', karaCkpt: '', dereverbCfg: '', dereverbCkpt: '', svcUrl: '', svcCkpt: '', whisperCli: '', whisperGgml: '', asrCli: '', asrModel: '', asrAligner: '', modelsDir: '', installDir: '',
};

export interface Settings {
  /** extra library directories (read-only), listed after its own songs */
  libraries: string[];
  /** song learning: a Python with librosa and torch installed */
  python: string;
  /** song learning: sing.json (paths for separation, vocal extraction, dereverb, the voice-conversion bridge and the whisper model) */
  config: string;
  /** learn on another machine: user@host:port; empty = learn locally */
  remote: string;
  /** longest song to learn, in seconds */
  maxSec: number;
  /** where learned songs go (empty = <data dir>/songs). When the learning program runs on Windows and DSH on WSL, put it on a disk readable from both sides */
  songsDir: string;
  /** learning recipe (default "recommended") */
  recipe: RecipeChoice;
  /** which voice to use (empty = the most recently imported one) */
  voice: string | null;
  /** 换声时测音高用哪个提取器：fcpe 快、rmvpe 八度更稳 */
  pitchEngine: 'fcpe' | 'rmvpe';
  /** 伴唱（原曲里的和声）保留比例：0 = 不要和声；默认 0.6 */
  harmonyMix: number;
  /** 伴奏相对人声的音量：默认 0.9（人声 1 : 伴奏 0.9） */
  accompanimentMix: number;
  /** 训练用的底模包（决定网络结构；默认 2048×10，和 xiaoman63 同款） */
  pretrainModel: string;
  /** model mirror (ours on ModelScope); empty = use the one written in the catalog */
  mirror: string;
  /** 第一次安装后的引导提示看过没有；只在第一次打开插件时弹一次 */
  tourSeen: boolean;
  /** local toolchain path (empty = bundled default) */
  paths: ToolPaths;
}

const DEFAULTS: Settings = { libraries: [], python: '', config: '', remote: '', maxSec: 600, songsDir: '', recipe: { id: 'recommended' }, voice: null, pitchEngine: 'fcpe', harmonyMix: 0.6, accompanimentMix: 0.9, pretrainModel: 'ddsp6.3_6x512_10x2048', mirror: '', paths: EMPTY_PATHS, tourSeen: false };

// 2026-12-03 改名为 dsh-xiaoman-cover：用自己的家目录；DSH_SING_HOME 可以覆盖。
const dataDir = (() => {
  const override = process.env.XIAOMAN_SING_HOME || process.env.DSH_SING_HOME;
  if (override) return override;
  const root = process.env.DSH_HOME ?? join(homedir(), '.dsh');
  return join(root, 'dsh-xiaoman-cover');
})();
const ASSET_TYPES: Record<string, string> = {
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
};
const settingsFile = join(dataDir, 'settings.json');

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
// 2026-12-14: 0.3.x 升级后旧 cookie 会被拒，别把英文 unauthorized 直接甩给用户
const UNAUTH = '登录状态失效：刷新页面，或重启 DSH 后再试';

function normalize(raw: any): Settings {
  const str = (v: unknown, d: string) => (typeof v === 'string' ? v.trim() : d);
  return {
    libraries: Array.isArray(raw?.libraries) ? raw.libraries.filter((d: unknown) => typeof d === 'string' && d.trim()) : DEFAULTS.libraries,
    python: str(raw?.python, DEFAULTS.python),
    config: str(raw?.config, DEFAULTS.config),
    remote: str(raw?.remote, DEFAULTS.remote),
    maxSec: Number(raw?.maxSec) > 0 ? Number(raw.maxSec) : DEFAULTS.maxSec,
    songsDir: str(raw?.songsDir, DEFAULTS.songsDir),
    recipe: raw?.recipe && typeof raw.recipe.id === 'string' ? { id: raw.recipe.id, ...(raw.recipe.custom ? { custom: raw.recipe.custom } : {}) } : DEFAULTS.recipe,
    voice: typeof raw?.voice === 'string' && raw.voice ? raw.voice : null,
    pitchEngine: raw?.pitchEngine === 'rmvpe' ? 'rmvpe' : 'fcpe',
    harmonyMix: typeof raw?.harmonyMix === 'number' ? Math.max(0, Math.min(1, raw.harmonyMix)) : DEFAULTS.harmonyMix,
    accompanimentMix: typeof raw?.accompanimentMix === 'number' ? Math.max(0, Math.min(1.5, raw.accompanimentMix)) : DEFAULTS.accompanimentMix,
    pretrainModel: str(raw?.pretrainModel, DEFAULTS.pretrainModel),
    mirror: str(raw?.mirror, DEFAULTS.mirror),
    tourSeen: raw?.tourSeen === true,
    paths: {
      msstPython: str(raw?.paths?.msstPython, EMPTY_PATHS.msstPython),
      msstHome: str(raw?.paths?.msstHome, EMPTY_PATHS.msstHome),
      // if empty, use the bundled launcher script: it only has to locate inference.py, so the path stays portable
      msstEntry: str(raw?.paths?.msstEntry, '') || join(assetsDir, 'sing', 'run_msst.py'),
      logicCfg: str(raw?.paths?.logicCfg, EMPTY_PATHS.logicCfg),
      logicCkpt: str(raw?.paths?.logicCkpt, EMPTY_PATHS.logicCkpt),
      karaCfg: str(raw?.paths?.karaCfg, EMPTY_PATHS.karaCfg),
      karaCkpt: str(raw?.paths?.karaCkpt, EMPTY_PATHS.karaCkpt),
      dereverbCfg: str(raw?.paths?.dereverbCfg, EMPTY_PATHS.dereverbCfg),
      dereverbCkpt: str(raw?.paths?.dereverbCkpt, EMPTY_PATHS.dereverbCkpt),
      svcUrl: str(raw?.paths?.svcUrl, EMPTY_PATHS.svcUrl),
      svcCkpt: str(raw?.paths?.svcCkpt, EMPTY_PATHS.svcCkpt),
      whisperCli: str(raw?.paths?.whisperCli, EMPTY_PATHS.whisperCli),
      whisperGgml: str(raw?.paths?.whisperGgml, EMPTY_PATHS.whisperGgml),
      asrCli: str(raw?.paths?.asrCli, EMPTY_PATHS.asrCli),
      asrModel: str(raw?.paths?.asrModel, EMPTY_PATHS.asrModel),
      asrAligner: str(raw?.paths?.asrAligner, EMPTY_PATHS.asrAligner),
      modelsDir: str(raw?.paths?.modelsDir, EMPTY_PATHS.modelsDir),
      installDir: str(raw?.paths?.installDir, EMPTY_PATHS.installDir),
    },
  };
}

async function readSettings(): Promise<Settings> {
  try {
    // files written by Windows PowerShell often carry a BOM
    return normalize(JSON.parse((await readFile(settingsFile, 'utf8')).replace(/^\uFEFF/, '')));
  } catch {
    return { ...DEFAULTS };
  }
}

const songsDirOf = (s: Settings) => s.songsDir || join(dataDir, 'songs');
const libraryDirs = (s: Settings) => [songsDirOf(s), ...s.libraries];

/** serve a chunk of audio according to Range; the browser's seek bar and progressive playback rely on it */
async function serveFile(request: Request, file: string, type: string, cache = 'private, max-age=3600'): Promise<Response> {
  const size = (await stat(file)).size;
  const range = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
  const base = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': cache };
  if (!range || (range[1] === '' && range[2] === '')) {
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, { headers: { ...base, 'content-length': String(size) } });
  }
  let start = range[1] === '' ? size - Number(range[2]) : Number(range[1]);
  let end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
  start = Math.max(0, start);
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
    status: 206,
    headers: { ...base, 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${size}` },
  });
}

export function apply(ctx: HostContext): void {
  let settings: Settings = { ...DEFAULTS };
  const library = new Library(libraryDirs(settings));
  const covers = new Covers(join(dataDir, 'covers'));
  const bili = new Bili();
  let learner: Learner | null = null;
  let studio: Studio | null = null;
let datasetPrep: DatasetPrep | null = null;
  // writing settings: chain into a queue (interleaved requests would overwrite each other), write a temp file first then rename (a crash mid-write won't lose the config)
  let saveChain: Promise<void> = Promise.resolve();
  const save = (): Promise<void> => {
    saveChain = saveChain.catch(() => undefined).then(async () => {
      await mkdir(dataDir, { recursive: true });
      const tmp = `${settingsFile}.tmp`;
      await writeFile(tmp, JSON.stringify(settings, null, 2));
      await rename(tmp, settingsFile);
    });
    return saveChain;
  };
  const ready = (async () => {
    settings = await readSettings();
    await mkdir(songsDirOf(settings), { recursive: true }).catch(() => {});
    library.setDirs(libraryDirs(settings));
    studio = new Studio(await loadCatalog(join(assetsDir, 'catalog.json')), dataDir, engineDir, () => settings, () => {});
    studio.trainer.onDone = (ckpt: string) => {
      // 训练完自动：收进「她的声音」、选中它、桥换成它 —— 用户不用再手动找目录和点「用这个」
      const tr = studio;
      void (async () => {
        try {
          const name = basename(ckpt).replace(/\.(pt|pth)$/i, '');
          const id = await tr?.voices.importPath(ckpt, name);
          const safe = await toBridgeExp(ckpt, id || name);
          settings = normalize({ ...settings, voice: id ?? settings.voice, paths: { ...settings.paths, svcCkpt: safe } });
          await save();
          const base = studio!.svcBase();
          await fetch(base + '/reload', {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...(studio!.bridgeToken() ? { 'x-svc-token': studio!.bridgeToken() } : {}) },
            body: JSON.stringify({ ckpt: safe }),
            signal: AbortSignal.timeout(20000),
          }).catch(() => undefined);
        } catch { /* 训练产物有问题就只留文件，不影响下一首学歌 */ }
      })();
    };
    const st = studio;
    /**
     * Make the bridge use the voice model from settings. DSH restarts take the bridge with them, so
     * the fresh bridge starts with no ckpt and learning would fall back to the original singer; link
     * the model into the bridge's exp/ (the only place it may read from) and point the bridge there.
     */
    const ensureVoiceCkpt = async (): Promise<void> => {
      const id = settings.voice;
      if (!st || !id) return;
      try {
        const v = (await st.voices.list()).find((x) => x.id === id);
        if (!v?.model || !existsSync(v.model)) return;
        const safe = await toBridgeExp(v.model, id);
        if (settings.paths?.svcCkpt !== safe) {
          settings = normalize({ ...settings, paths: { ...settings.paths, svcCkpt: safe } });
          await save();
        }
        st.syncSvcModel(settings.paths);
      } catch { /* no model or no bridge: just keep the original voice */ }
    };
    learner = new Learner(bili, {
      songsDir: songsDirOf(settings),
      stateFile: join(dataDir, 'jobs.json'),
      script: join(assetsDir, 'sing', 'prepare.py'),
      maxSec: () => settings.maxSec,
      check: () => st.check(),
      needs: () => st.needs(),
      prepare: async () => { await st.prepare(); },
      plan: async (out) => { await ensureVoiceCkpt(); return st.plan(out); },
      onChange: () => {},
    });
    datasetPrep = new DatasetPrep({
      script: join(assetsDir, 'sing', 'dataset.py'),
      plan: (out) => st.datasetPlan(out),
      statePath: join(dataDir, 'voices', 'train', '.dataset-job.json'),
      defaultOut: () => join(dataDir, 'voices', 'train', 'corpus-' + new Date().toISOString().slice(5, 10).replace('-', '')),
    });
    Object.assign(runtime, { studio, learner, library, bili });
    // DSH 重启会把桥一起带走（它挂在本进程的 job object 里），插件起来时自己补一次；桥是新进程、没带模型，顺手把当前音色接上
    void st.ensureBridge().then(() => ensureVoiceCkpt());
    setStarted();
  })();
  runtime.ready = ready;

  // for other plugins: plugins like QQ song request use ctx.get('dsh-xiaoman-cover') to search, learn, check progress and fetch results directly.
  // no HTTP: the DSH port changes on every restart, so taking the service in-process never breaks when the port changes.
  const capsule = {
    ready,
    async search(query: string) {
      await ready;
      return bili.search(query);
    },
    async learn(req: LearnRequest) {
      await ready;
      if (!learner) throw new Error('学歌器还没起来');
      return learner.learn(req);
    },
    async cancel(id: string) {
      await ready;
      return learner ? learner.cancel(id) : false;
    },
    async jobs() {
      await ready;
      return { jobs: learner?.jobs ?? [], missing: await studio!.check() };
    },
    /** where a finished song is: <library>/<id>/mix.mp3; null if absent */
    async songFile(id: string) {
      await ready;
      for (const dir of libraryDirs(settings)) {
        for (const name of ['mix.flac', 'mix.mp3', 'mix.wav']) {
          const p = join(dir, id, name);
          if (existsSync(p)) return p;
        }
      }
      return null;
    },
    /** 歌库里已经下载过的原曲文件；没有就 null（不放、不学） */
    async originalFile(id: string) {
      await ready;
      for (const dir of libraryDirs(settings)) {
        for (const ext of ['flac', 'mp3', 'm4a', 'wav', 'aac', 'ogg']) {
          const p = join(dir, id, 'original.' + ext);
          if (existsSync(p)) return p;
        }
      }
      return null;
    },
    async songs() {
      await ready;
      return library.list();
    },
  };
  ctx.provide('dsh-xiaoman-cover', capsule);
  // 兼容旧名：QQ 点歌插件（0.1.13）用 ctx.get('dsh-xiaoman-sing') 找主插件，改名后不能断它
  try {
    ctx.provide('dsh-xiaoman-sing', capsule);
  } catch {
    /* 旧名被别人占了就算了 */
  }

  ctx.effect(() => () => learner?.close(), 'dsh-xiaoman-cover learner');
  const worker = new EditWorker(join(assetsDir, 'sing', 'edit_worker.py'));
  ctx.effect(() => () => worker.close(), 'dsh-xiaoman-cover edit worker');

  const denyByHost = (request: Request): number | undefined => {
    try {
      return hostDenied(ctx.get('connection') as HostConnection | undefined, request);
    } catch {
      return 403;
    }
  };

  const hostConn = ctx.get('connection') as HostConnection | undefined;
  const webServer = ctx.get('webServer') as WsService | undefined;

  const route = (path: string, methods: string[], fetch: (request: Request) => Response | Promise<Response>) => {
    // 0.2.2 及以前：connection.fetch.register（Fetch 风格）
    if (hostConn?.fetch && typeof hostConn.fetch.register === 'function') {
      return ctx.effect(() => hostConn.fetch.register({
        path, methods, requestBody: 'buffered',
        fetch: async (request) => {
          // 0.2.3+/0.3.x：这条 fetch 路由已由 connection.createSharedFetchHandler 以 owner Peer 准入，
          // 交到插件手里的 Request 不再带 Host 事实，再调 admit() 会误判成 401/403。
          // 只有老宿主（提供 requestRejection 的）才需要插件自己复查来源。
          if (hostConn && typeof (hostConn as { requestRejection?: unknown }).requestRejection === 'function') {
            const denied = denyByHost(request);
            if (denied) return json({ ok: false, error: UNAUTH }, denied);
          }
          await ready;
          try {
            return await fetch(request);
          } catch (err) {
            return json({ ok: false, error: (err as Error).message }, 500);
          }
        },
      }), `dsh-xiaoman-cover ${path}`);
    }
    // 0.2.3 起：webServer.register（Node http 风格），准入由宿主 auth:'required' + peer.principal 负责
    if (webServer && typeof webServer.register === 'function') {
      return ctx.effect(() => webServer.register({
        kind: 'exact',
        auth: 'required',
        path,
        handler: async (nreq, nres, peer) => {
          try {
            if (peer?.principal?.kind && peer.principal.kind !== 'owner') {
              nres.writeHead(403, { 'content-type': 'application/json' });
              nres.end(JSON.stringify({ ok: false, error: UNAUTH }));
              return;
            }
            const method = (nreq.method ?? 'GET').toUpperCase();
            if (!methods.map((m) => m.toUpperCase()).includes(method)) {
              nres.writeHead(405);
              nres.end();
              return;
            }
            const chunks: Buffer[] = [];
            for await (const chunk of nreq) chunks.push(Buffer.from(chunk));
            const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
            const hostHeader = nreq.headers.host ?? '127.0.0.1';
            const origin = `http://${hostHeader}`;
            const request = new Request(`${origin}${nreq.url || path}`, {
              method,
              headers: Object.fromEntries(Object.entries(nreq.headers).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
              body: body && method !== 'GET' && method !== 'HEAD' ? body : undefined,
            });
            await ready;
            const response = await fetch(request);
            const headers: Record<string, string> = {};
            response.headers.forEach((value, key) => { headers[key] = value; });
            nres.writeHead(response.status, headers);
            nres.end(Buffer.from(await response.arrayBuffer()));
          } catch (err) {
            nres.writeHead(500, { 'content-type': 'application/json' });
            nres.end(JSON.stringify({ ok: false, error: (err as Error).message }));
          }
        },
      }), `dsh-xiaoman-cover ${path}`);
    }
    // 两个服务都没有：跳过注册，别让整个插件崩掉
    console.warn(`[dsh-xiaoman-cover] 宿主没有 connection/webServer 服务，路由 ${path} 未注册`);
    return () => {};
  };

  const idOf = (request: Request) => new URL(request.url).searchParams.get('id');

  route('/api/dsh-xiaoman-cover/status', ['GET'], async () => json({ ok: true, engineVersion: ENGINE_VERSION, dataDir }));

  route('/api/dsh-xiaoman-cover/library', ['GET'], async () => json({ ok: true, songs: await library.list() }));

  /** 删掉一首学过的歌（只删自己歌库目录里的，只读歌库不碰） */
  route('/api/dsh-xiaoman-cover/song-delete', ['POST'], async (request) => {
    const body = (await request.json().catch(() => ({}))) as { id?: string };
    const id = String(body.id ?? '');
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const root = songsDirOf(settings);
    const dir = join(root, id);
    if (!dir.startsWith(root + sep)) return json({ ok: false, error: 'bad id' }, 400);
    try {
      await rm(dir, { recursive: true, force: true });
    } catch (err) {
      return json({ ok: false, error: (err as Error).message }, 500);
    }
    return json({ ok: true });
  });

  /** 瘦身：只留成品歌曲、歌词和封面（删 edit 分轨、recipe、中间产物）；不影响 QQ 点歌（songFile / originalFile 都还在） */
  route('/api/dsh-xiaoman-cover/song-slim', ['POST'], async (request) => {
    const body = (await request.json().catch(() => ({}))) as { id?: string };
    const id = String(body.id ?? '');
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const root = songsDirOf(settings);
    const dir = join(root, id);
    if (!dir.startsWith(root + sep)) return json({ ok: false, error: 'bad id' }, 400);
    if (!existsSync(join(dir, 'song.json'))) return json({ ok: false, error: '不是歌库里的成品' }, 404);
    // 成品（mix.*）、歌词（song.json）、封面（cover.*）、原曲（original.*，QQ 点歌要用）、修音可选的分轨里只留 edit/ 可修音，但瘦身就是删它
    const keep = (name: string) => name === 'song.json' || name.startsWith('mix.') || name.startsWith('original.') || name.startsWith('cover.') || name === 'status.json';
    let removed = 0;
    for (const name of readdirSync(dir)) {
      if (keep(name)) continue;
      await rm(join(dir, name), { recursive: true, force: true }).catch(() => {});
      removed++;
    }
    return json({ ok: true, removed });
  });

  // 路径页「打开模型目录」：只按枚举打开插件自己的几个目录，不接受任意路径
  route('/api/dsh-xiaoman-cover/open-dir', ['POST'], async (request) => {
    const body = (await request.json().catch(() => ({}))) as { which?: string };
    const p = settings.paths;
    const msstHome = p.msstHome && p.msstHome.trim() ? p.msstHome.trim() : join(dataDir, 'msst');
    const modelsDir = p.modelsDir && p.modelsDir.trim() ? p.modelsDir.trim() : join(dataDir, 'models');
    const dir = body.which === 'models' ? modelsDir
      : body.which === 'pretrain' ? join(msstHome, 'pretrain')
        : body.which === 'configs' ? join(msstHome, 'configs')
          : body.which === 'asr' ? join(dataDir, 'asr')
            : msstHome;
    if (!existsSync(dir)) return json({ ok: false, error: '目录不存在：' + dir }, 404);
    spawn(process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
    return json({ ok: true, dir });
  });
  // Two-track cover: the caller brings a vocal track and an accompaniment, we only convert + mix (no separation, so a CPU-only machine can use it).
  route('/api/dsh-xiaoman-cover/two-track', ['POST'], async (request) => {
    const body = (await request.json().catch(() => ({}))) as { vocals?: string; inst?: string; title?: string; key?: number };
    const vocals = String(body.vocals ?? '');
    const inst = String(body.inst ?? '');
    const title = String(body.title ?? '').trim();
    if (!vocals || !inst || !existsSync(vocals) || !existsSync(inst)) return json({ ok: false, error: '没找到这两个音频文件' }, 400);
    if (!title) return json({ ok: false, error: '先给这首歌起个名' }, 400);
    const slug = title.replace(/[^\w\u4e00-\u9fa5.-]+/g, '-').slice(0, 50) || 'song';
    const id = `two-${slug}`;
    const root = songsDirOf(settings);
    const dir = join(root, id);
    await mkdir(dir, { recursive: true });
    const py = join(dataDir, 'engine', 'venv', process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python');
    const key = Number(body.key) || 0;
    void spawn(py, [
      '-u', join(assetsDir, 'sing', 'cover_two.py'),
      '--vocals', vocals, '--inst', inst, '--title', title, '--outdir', dir, '--key', String(key),
    ], {
      cwd: dir,
      env: { ...process.env, DSH_SING_SVC: studio!.svcBase(), DSH_SING_SVC_TOKEN: (studio as unknown as { bridgeToken?: () => string }).bridgeToken?.() ?? '' },
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
    return json({ ok: true, id });
  });

  // progress of a two-track cover: the python script writes status.json in the song directory
  route('/api/dsh-xiaoman-cover/two-track-status', ['GET'], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const file = join(songsDirOf(settings), id, 'status.json');
    const raw = await readFile(file, 'utf-8').catch(() => '');
    if (!raw) return json({ ok: true, state: 'waiting', label: '排队中' });
    try { return json(JSON.parse(raw)); } catch { return json({ ok: true, state: 'running', label: '换声中' }); }
  });

  // Add a local audio file to the library as an ORIGINAL track: copied in, never processed. Used by the "+ 原曲" button for machines without a GPU.
  // 打开一首没有歌词的歌：后台补一次（独立步骤，不阻塞播放；补中/已有歌词都直接返回）
  route('/api/dsh-xiaoman-cover/lyrics-fill', ['POST'], async (request) => {
    const body = (await request.json().catch(() => ({}))) as { id?: string };
    const id = String(body.id ?? '');
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const root = songsDirOf(settings);
    const dir = join(root, id);
    if (!dir.startsWith(root + sep)) return json({ ok: false, error: 'bad id' }, 400);
    let song: { title?: string; artist?: string; lyrics?: unknown[] } = {};
    try { song = JSON.parse(await readFile(join(dir, 'song.json'), 'utf8')); } catch { return json({ ok: false, error: '这首不在本机歌库' }, 404); }
    if (Array.isArray(song.lyrics) && song.lyrics.length) return json({ ok: true, filling: false, lines: song.lyrics.length });
    if (lyricsFilling.has(id)) return json({ ok: true, filling: true });
    lyricsFilling.add(id);
    try {
      const started = await learner?.fillLyrics(dir, String(song.title ?? ''), String(song.artist ?? ''));
      if (!started) { lyricsFilling.delete(id); return json({ ok: false, error: '没有学歌配方，补不了' }, 400); }
    } catch (err) {
      lyricsFilling.delete(id);
      return json({ ok: false, error: (err as Error).message.slice(-160) }, 500);
    }
    setTimeout(() => lyricsFilling.delete(id), 180_000);
    return json({ ok: true, filling: true });
  });

  route('/api/dsh-xiaoman-cover/song-import', ['POST'], async (request) => {
    const body = (await request.json().catch(() => ({}))) as { file?: string; title?: string };
    const file = String(body.file ?? '');
    const ext = (/\.(wav|mp3|flac|m4a|aac|ogg)$/i.exec(file) ?? [''])[0].toLowerCase();
    if (!file || !ext || !existsSync(file)) return json({ ok: false, error: '没找到这个音频文件' }, 400);
    const root = songsDirOf(settings);
    const base = basename(file, ext);
    const safe = base.replace(/[^\w\u4e00-\u9fa5.-]+/g, '-').slice(0, 50) || 'song';
    const id = `orig-${safe}`;
    const dir = join(root, id);
    const target = join(dir, `original${ext}`);
    await mkdir(dir, { recursive: true });
    if (resolve(file) !== resolve(target)) await copyFile(file, target);
    const title = cleanTitle(String(body.title ?? '').trim() || base);
    let durationSec = 0;
    // keep the known duration if this file was imported before
    try { durationSec = Number((JSON.parse(await readFile(join(dir, 'song.json'), 'utf-8')) as { durationSec?: number }).durationSec) || 0; } catch { /* new */ }
    await writeFile(join(dir, 'song.json'), JSON.stringify({ title, artist: '', who: '本地', kind: 'original', source: 'local', durationSec, learnedAt: Date.now() }, null, 2), 'utf-8');
    return json({ ok: true, id, title });
  });

  // 浏览器原生文件框选好的音频传到这里，落盘后返回路径（浏览器拿不到本地绝对路径，只能这么绕）
  route('/api/dsh-xiaoman-cover/upload-audio', ['POST'], async (request) => {
    const name = decodeURIComponent(request.headers.get('x-filename') ?? '');
    const ext = (/\.(wav|mp3|flac|m4a|aac|ogg)$/i.exec(name) ?? [''])[0].toLowerCase();
    if (!ext) return json({ ok: false, error: '只能上传 wav / mp3 / flac / m4a 音频' }, 400);
    if (!request.body) return json({ ok: false, error: '没收到文件' }, 400);
    const dir = join(dataDir, 'uploads');
    await mkdir(dir, { recursive: true });
    const target = join(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
    const MAX = 300 * 1024 * 1024;
    let size = 0;
    const out = createWriteStream(target);
    try {
      await new Promise<void>((resolve, reject) => {
        out.on('error', reject);
        out.on('finish', () => resolve());
        void (async () => {
          const reader = request.body!.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > MAX) { await reader.cancel().catch(() => {}); reject(new Error('文件超过 300MB，先切一段再学')); return; }
            if (!out.write(Buffer.from(value))) await new Promise<void>((r) => out.once('drain', () => r()));
          }
          out.end();
        })().catch(reject);
      });
    } catch (err) {
      await rm(target, { force: true }).catch(() => {});
      return json({ ok: false, error: (err as Error).message }, 413);
    }
    return json({ ok: true, path: target, name, size });
  });

  // 只读列目录：让「浏览…」在插件里直接挑歌（浏览器拿不到系统文件框时用）
  route('/api/dsh-xiaoman-cover/browse', ['GET'], async (request) => {
    const raw = new URL(request.url).searchParams.get('path') ?? '';
    // "F" / "F:" alone should mean the drive root, not a relative path under the profile
    const pickPath = (() => {
      const t = raw.trim().replace(/^["'“”]+|["'“”]+$/g, '');
      if (process.platform !== 'win32') return t;
      if (/^[a-zA-Z]$/.test(t)) return `${t.toUpperCase()}:\\`;
      if (/^[a-zA-Z]:$/.test(t)) return `${t.toUpperCase()}\\`;
      return t;
    })();
    // "@corpus"：最近切好的语料目录（训练页「选干声目录」默认停这里；还没有就直接列盘符）
    let pick = pickPath;
    if (pick === '@corpus') {
      let latest = '';
      try {
        const tr = join(dataDir, 'voices', 'train');
        const dirs = readdirSync(tr).filter((x) => x.startsWith('corpus-')).sort();
        latest = dirs.length ? join(tr, dirs[dirs.length - 1]) : '';
      } catch { /* 没有语料 */ }
      pick = latest || '@drives';
    }
    // "@drives" is the top level: 用户看着舒服的「常用位置」，不是一串系统路径
    if (pick === '@drives') {
      const AUDIO = /\.(wav|mp3|flac|m4a|aac|ogg)$/i;
      const countAudio = (dir: string) => {
        let n = 0;
        try { for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isFile() && AUDIO.test(e.name)) n++; } catch { /* 读不了就当 0 */ }
        return n;
      };
      const countDirs = (dir: string) => {
        let n = 0;
        try { for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.')) n++; } catch { /* 读不了就当 0 */ }
        return n;
      };
      const place = (name: string, path: string) => ({ name, path, audios: countAudio(path), dirs: countDirs(path) });
      const places: { name: string; path: string; audios: number; dirs: number }[] = [];
      if (process.platform === 'win32') {
        for (let c = 65; c <= 90; c++) {
          const d = String.fromCharCode(c) + ':\\';
          if (existsSync(d)) places.push(place(`${String.fromCharCode(c)} 盘`, d));
        }
      } else {
        for (const m of [join(homedir(), 'Music'), join(homedir(), '音乐')]) {
          if (existsSync(m)) { places.push(place('音乐', m)); break; }
        }
        try {
          for (const e of readdirSync('/mnt', { withFileTypes: true })) {
            if (e.isDirectory() && !e.name.startsWith('.')) {
              const p2 = join('/mnt', e.name);
              places.push(place(/^[A-Za-z]$/.test(e.name) ? `${e.name.toUpperCase()} 盘` : e.name, p2));
            }
          }
        } catch { /* 没有 /mnt */ }
        try {
          for (const u of readdirSync('/media', { withFileTypes: true })) {
            if (!u.isDirectory()) continue;
            const up = join('/media', u.name);
            let subs: string[] = [];
            try { subs = readdirSync(up).filter((x) => !x.startsWith('.')); } catch { /* skip */ }
            if (!subs.length) { places.push(place(u.name, up)); continue; }
            for (const sub of subs) places.push(place(sub.length > 14 ? sub.slice(0, 14) + '…' : sub, join(up, sub)));
          }
        } catch { /* 没有 /media */ }
        places.push(place('主目录', homedir()));
      }
      places.sort((a, b) => b.audios - a.audios || b.dirs - a.dirs);
      return json({ ok: true, dir: '', parent: '', dirs: places.map((x) => x.path), places, files: [] });
    }
    const extRaw = new URL(request.url).searchParams.get('ext') ?? '';
    const extRe = extRaw.trim()
      ? new RegExp('\\.(' + extRaw.split(',').map((x) => x.trim().replace(/[^a-z0-9]/gi, '')).filter(Boolean).join('|') + ')$', 'i')
      : /\.(wav|mp3|flac|m4a|aac|ogg)$/i;
    const musicDir = join(homedir(), 'Music');
    const target = pick ? resolve(pick) : existsSync(musicDir) ? musicDir : homedir();
    const dirs: string[] = [];
    const files: { name: string; path: string; size: number }[] = [];
    try {
      for (const e of await readdir(target, { withFileTypes: true })) {
        if (e.name.startsWith('.')) continue;
        const p = join(target, e.name);
        if (e.isDirectory()) { dirs.push(p); continue; }
        if (extRe.test(e.name)) {
          const st = await stat(p).catch(() => null);
          if (st) files.push({ name: e.name, path: p, size: st.size });
        }
      }
    } catch (err) {
      return json({ ok: false, error: `读不了这个目录：${(err as Error).message}` }, 400);
    }
    // a drive/filesystem root's parent is the top list, not itself
    const atRoot = process.platform === 'win32' ? /^[A-Za-z]:\\?$/.test(target) : target === '/';
    return json({ ok: true, dir: target, parent: atRoot ? '@drives' : dirname(target), dirs: dirs.sort().slice(0, 300), files: files.slice(0, 500) });
  });

  route('/api/dsh-xiaoman-cover/song', ['GET'], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const song = await library.detail(id);
    if (!song) return json({ ok: false, error: '歌库里没有这首' }, 404);
    // 重学后歌词会变：不让浏览器用缓存的旧 song.json
    return new Response(JSON.stringify({ ok: true, song }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  });

  // 2026-12-14: 版本检查（关于页 / 打开时的更新提示；查 npm 最新版，优先国内镜像，缓存 6 小时）
  // 同时从 ModelScope 的 CHANGELOG.json 拿最新版的更新说明（GitHub raw 兜底）；拿不到就只给版本号。
  let updateCache: { at: number; local: string; latest: string | null; notes: string[] } | null = null;
  const fetchChangelogNotes = async (version: string): Promise<string[]> => {
    for (const url of [
      'https://www.modelscope.cn/models/xiaomanla2026/xiaoman-sing-app/resolve/master/CHANGELOG.json',
      'https://www.modelscope.ai/models/xiaomanla2026/xiaoman-sing-app/resolve/master/CHANGELOG.json',
      'https://huggingface.co/datasets/mmsljy/xiaoman-sing-app/resolve/main/CHANGELOG.json',
      'https://raw.githubusercontent.com/xiaomanla2026/xiaoman-sing-app/refs/heads/main/CHANGELOG.json',
    ]) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!r.ok) continue;
        const j = await r.json() as Record<string, unknown>;
        const entry = j && j[version];
        if (Array.isArray(entry)) return entry.map(String);
        if (entry && typeof entry === 'object') {
          const n = (entry as { notes?: unknown }).notes;
          if (Array.isArray(n)) return n.map(String);
        }
        return [];
      } catch { /* 换下一个源 */ }
    }
    return [];
  };
  route('/api/dsh-xiaoman-cover/update', ['GET'], async (request) => {
    const force = new URL(request.url).searchParams.get('force') === '1';
    const pkgVersion = (() => {
      try { return String((JSON.parse(readFileSync(join(assetsDir, '..', 'package.json'), 'utf-8')) as { version?: string }).version || ''); } catch { return ''; }
    })();
    if (!force && updateCache && Date.now() - updateCache.at < 6 * 3600_000 && updateCache.local === pkgVersion) {
      return json({ ok: true, ...updateCache, update: !!updateCache.latest && updateCache.local !== updateCache.latest });
    }
    let latest: string | null = null;
    for (const url of ['https://registry.npmmirror.com/dsh-xiaoman-cover/latest', 'https://registry.npmjs.org/dsh-xiaoman-cover/latest']) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (r.ok) { const j = await r.json() as { version?: string }; latest = String(j.version || ''); if (latest) break; }
      } catch { /* 换下一个源 */ }
    }
    const notes = latest && latest !== pkgVersion ? await fetchChangelogNotes(latest) : [];
    updateCache = { at: Date.now(), local: pkgVersion, latest, notes };
    return json({ ok: true, ...updateCache, update: !!latest && pkgVersion !== latest });
  });

  route('/api/dsh-xiaoman-cover/audio', ['GET'], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const file = await library.audioPath(id);
    // after a pitch save mix.* changes: don't let the browser serve the old cache
    const type = file && /\\.flac$/i.test(file) ? 'audio/flac' : file && /\\.wav$/i.test(file) ? 'audio/wav' : 'audio/mpeg';
    return file ? serveFile(request, file, type, 'no-cache') : json({ ok: false, error: '没有音频' }, 404);
  });

  // ── pitch page ──
  /** songs that can be edited: in its own library directory (others are read-only), with an edit/ left from learning */
  const editable = async (id: string | null) => {
    if (!validId(id)) throw new Error('bad id');
    const dir = await library.dirOf(id);
    if (!dir) throw new Error('歌库里没有这首');
    const root = songsDirOf(settings);
    if (!(dir === root || dir.startsWith(root + sep))) throw new Error('这首在只读的歌库目录里，修不了');
    if (!(await hasEdit(dir))) throw Object.assign(new Error('这首是以前学的，没留下修音要用的分轨：重学一遍就能修'), { relearn: true });
    return { dir, edit: editDir(dir), rt: await studio!.editRuntime(dir) };
  };
  const f0In = (s: unknown) => (typeof s === 'string' && s.length < 4_000_000 ? s : null);
  /** stems from each learning step (in pipeline order); songs learned earlier may have only some of them */
  const STEMS: Array<[string, string, string]> = [
    ['orig', 'orig.mp3', 'audio/mpeg'], ['inst', 'inst.mp3', 'audio/mpeg'], ['vocals', 'vocals.mp3', 'audio/mpeg'],
    ['lead', 'lead.mp3', 'audio/mpeg'], ['back', 'back.mp3', 'audio/mpeg'], ['dry', 'dry.flac', 'audio/flac'],
  ];
  const stemsIn = async (edit: string) => (await Promise.all(STEMS.map(async ([k, f]) => ((await stat(join(edit, f)).then(() => true, () => false)) ? k : null)))).filter((k): k is string => !!k);

  // for 大肥鱼's pitch editing: same data and same resident process as the pitch page
  runtime.pitch = {
    async open(id) {
      const { dir, edit } = await editable(id);
      const [raw, plan, state, song] = await Promise.all([readNpy(join(edit, 'raw.npy')), readNpy(join(edit, 'plan.npy')), readEditState(dir), library.detail(id)]);
      if (!raw || !song) throw new Error('这首的音高读不到');
      return { song, raw, plan, state };
    },
    async save(id, ops, key) {
      const { dir, edit, rt } = await editable(id);
      const [raw, plan, state] = await Promise.all([readNpy(join(edit, 'raw.npy')), readNpy(join(edit, 'plan.npy')), readEditState(dir)]);
      if (!raw) throw new Error('这首的音高读不到');
      const k = Math.max(-24, Math.min(24, Math.round(key)));
      await writeEditState(dir, { ...state, key: k, ops: ops.slice(0, 2000) });
      const out = await worker.call(rt, { cmd: 'save', dir: edit, cfg: rt.cfg, f0: b64(compose(raw, plan, ops)), key: k });
      pushCommand({ type: 'edited', songId: id });
      return { sec: out.sec };
    },
  };

  const measuringPitch = new Set<string>(); // 后台补测中的歌，别让前端的轮询把它重复测一遍
  route('/api/dsh-xiaoman-cover/edit', ['GET'], async (request) => {
    const id = idOf(request);
    try {
      const { dir, edit, rt } = await editable(id);
      // 这里不再等修音进程（第一次启动要 import numpy/librosa，几十秒），帧数直接从 raw 推（10ms 一帧）
      const [raw, plan, state, song] = await Promise.all([readNpy(join(edit, 'raw.npy')), readNpy(join(edit, 'plan.npy')), readEditState(dir), library.detail(id!)]);
      if (!raw) {
        // 这首以前没留音高：让修音进程在后台现场测一次（几十秒），前端隔几秒再来问，别把这个请求挂住
        if (id && !measuringPitch.has(id)) {
          measuringPitch.add(id);
          void worker.call(rt, { cmd: 'info', dir: edit, cfg: rt.cfg }).catch(() => {}).finally(() => measuringPitch.delete(id));
        }
        return json({ ok: false, measuring: true, error: '正在测这首歌的音高，第一次要一两分钟' }, 202);
      }
      // prepare the voice model and the transposed accompaniment in the background first (queued; the first phrase preview waits for it)
      void worker.call(rt, { cmd: 'warm', dir: edit, cfg: rt.cfg, key: state.key }).catch(() => {});
      return json({
        ok: true, id, title: song?.title ?? id, artist: song?.artist ?? '', durationSec: Math.round(raw.length / 100 * 10) / 10, frames: raw.length,
        raw: b64(raw), plan: plan ? b64(plan) : null, state, lyrics: song?.lyrics ?? [],
        layers: await stemsIn(edit),
      });
    } catch (err) {
      return json({ ok: false, error: (err as Error).message, relearn: !!(err as { relearn?: boolean }).relearn }, 409);
    }
  });

  route('/api/dsh-xiaoman-cover/edit-spec', ['GET'], async (request) => {
    const layer = new URL(request.url).searchParams.get('layer') ?? 'vocals';
    if (!STEMS.some(([k]) => k === layer)) return json({ ok: false, error: 'bad layer' }, 400);
    const { edit, rt } = await editable(idOf(request));
    const out = await worker.call(rt, { cmd: 'spec', dir: edit, layer });
    return new Response(await readFile(out.file) as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=600' } });
  });

  route('/api/dsh-xiaoman-cover/edit-audio', ['GET'], async (request) => {
    const q = new URL(request.url).searchParams;
    const { edit, rt } = await editable(idOf(request));
    const name = q.get('name');
    const stem = STEMS.find(([k]) => k === name);
    if (stem) return serveFile(request, join(edit, stem[1]), stem[2]);
    if (name === 'phrase') return serveFile(request, join(edit, 'phrase.wav'), 'audio/wav', 'no-store');
    if (name === 'accomp') {
      const out = await worker.call(rt, { cmd: 'accomp', dir: edit, key: Number(q.get('key')) || 0 });
      return serveFile(request, out.file, 'audio/mpeg');
    }
    return json({ ok: false, error: 'bad name' }, 400);
  });

  route('/api/dsh-xiaoman-cover/edit-phrase', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string; start?: number; end?: number; f0?: string; key?: number };
    const { edit, rt } = await editable(body.id ?? null);
    const f0 = f0In(body.f0);
    if (!f0 || !(Number(body.end) > Number(body.start))) return json({ ok: false, error: '要渲染哪一段？' }, 400);
    const out = await worker.call(rt, { cmd: 'phrase', dir: edit, cfg: rt.cfg, start: Number(body.start), end: Math.min(Number(body.end), Number(body.start) + 60), f0, key: Number(body.key) || 0 });
    return json({ ok: true, start: out.start, end: out.end, renderSec: out.renderSec });
  });

  route('/api/dsh-xiaoman-cover/edit-save', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string; f0?: string; key?: number; ops?: EditOp[] };
    const { dir, edit, rt } = await editable(body.id ?? null);
    const f0 = f0In(body.f0);
    if (!f0) return json({ ok: false, error: '没有音高' }, 400);
    const key = Math.max(-24, Math.min(24, Math.round(Number(body.key) || 0)));
    const state = await readEditState(dir);
    await writeEditState(dir, { ...state, key, ops: Array.isArray(body.ops) ? body.ops.slice(0, 2000) : state.ops });
    const out = await worker.call(rt, { cmd: 'save', dir: edit, cfg: rt.cfg, f0, key });
    return json({ ok: true, sec: out.sec, editedAt: out.editedAt });
  });

  route('/api/dsh-xiaoman-cover/cover', ['GET'], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const song = await library.detail(id);
    // songs still learning (not yet in the library) also get a cover: id is <BV>-p<part>
    const bvid = song?.bvid ?? /^(BV[0-9A-Za-z]{10})-p\d+$/.exec(id)?.[1] ?? null;
    const bytes = bvid ? await covers.get(bvid) : null;
    if (bytes) return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
    // 本地学的歌没有 B 站封面。不从下载音频里提内嵌图（常被换成广告），只用线上搜到并缓存的封面。
    // 封面会换（先搜到真专辑图、后来补一张），缓存别卡一整天：正常用有一分钟缓存，换图一分钟内生效
    const jpg = (b: Uint8Array, maxAge = 60) => new Response(b as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/jpeg', 'cache-control': `private, max-age=${maxAge}` } });
    const coverDir = join(songsDirOf(settings), id);
    const onlineCache = join(coverDir, 'cover.online.jpg');
    const cachedOnline = await readFile(onlineCache).catch(() => null);
    if (cachedOnline) return jpg(cachedOnline);
    // 还是没有：先按「歌手 + 歌名」上网搜（QQ 音乐优先、网易云兜底），搜到就缓存；都没有才按歌名生成一张
    if (song && existsSync(coverDir)) {
      // without an artist name don't search: too many songs share titles (searching "轻轻" gets someone else's version); if no artist is found, honestly generate a background image
      // 本地学的歌歌手字段常常是空的，标题却是「歌手-歌名」；先把歌手猜出来再搜，不然只能落回生成的标题图
      const guess = /^\s*([^-–—_]{1,24}?)\s*[-–—_]\s*(.{1,80}?)\s*$/.exec(song.title ?? '');
      const artistIn = (song.artist ?? '').trim();
      const cArtist = artistIn || (guess ? guess[1].trim() : '');
      // 标题常是「歌手-歌名」：就算歌手字段已知，也要把前缀剥掉再搜（「张靓颖-我的路」搜不到）
      const cTitle = guess && cArtist && guess[1].trim() === cArtist ? guess[2].trim() : song.title;
      // 没有歌手也能搜：标题够长（>=5 个汉字/字符）时按标题搜，标题匹配就算——
      // 「寂寞寂寞就好」这类独特歌名能搜到原唱专辑图；短名（轻轻）仍生成标题图，免得抓错别人的版本
      const dur = song.durationSec;
      // 短歌名也搜：没有歌手字段时按歌名直接找原唱封面（搜到就用，匹配靠 covers.search 内部规则守住）
      const online = cArtist ? await covers.search(cTitle, cArtist, dur).catch(() => null) : await covers.search(cTitle, '', dur).catch(() => null);
      if (online) {
        await writeFile(onlineCache, online).catch(() => {});
        return jpg(online);
      }
      const genFile = join(coverDir, 'cover.gen.jpg');
      const cachedGen = await readFile(genFile).catch(() => null);
      if (cachedGen) return jpg(cachedGen);
      const py = join(dataDir, 'engine', 'venv', process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python');
      if (existsSync(py)) {
        await new Promise<void>((resolve) => {
          const child = spawn(py, [join(assetsDir, 'sing', 'cover_gen.py'), '--title', song.title, '--artist', song.artist ?? '', '--out', genFile], {
            cwd: assetsDir,
            stdio: 'ignore',
            windowsHide: true,
          });
          const timer = setTimeout(() => { child.kill(); resolve(); }, 30_000);
          child.on('close', () => { clearTimeout(timer); resolve(); });
          child.on('error', () => { clearTimeout(timer); resolve(); });
        });
        const made = await readFile(genFile).catch(() => null);
        if (made) return jpg(made);
      }
    }



    // 还是什么都没有：用插件自带的默认封面兜底（跟生成图同一套深蓝星空风格），别让歌显示成破图
    const fallback = await readFile(join(assetsDir, 'default-cover.jpg')).catch(() => null);
    if (fallback) return new Response(fallback as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=60' } });

    return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  });

  // artwork bundled with the plugin (scene illustrations, scene.json), in the assets directory inside the package
  route('/api/dsh-xiaoman-cover/asset', ['GET'], async (request) => {
    const name = new URL(request.url).searchParams.get('name');
    if (!name || !/^[\w.-]{1,80}$/.test(name) || name.startsWith('.')) return json({ ok: false, error: 'bad name' }, 400);
    const file = join(assetsDir, name);
    if (!(await stat(file).then((s) => s.isFile(), () => false))) return json({ ok: false, error: '没有这个文件' }, 404);
    const type = ASSET_TYPES[name.slice(name.lastIndexOf('.')).toLowerCase()] ?? 'application/octet-stream';
    return new Response(await readFile(file), { headers: { 'content-type': type, 'cache-control': 'private, max-age=600' } });
  });

  // 第一次安装的引导提示：看过一次就记下来，之后不再弹
  route('/api/dsh-xiaoman-cover/tour', ['POST'], async () => {
    if (!settings.tourSeen) { settings = { ...settings, tourSeen: true }; await save(); }
    return json({ ok: true });
  });

  // 匿名安装统计：默认关；用户明确打开后才发一次，发过就不再发。
  route('/api/dsh-xiaoman-cover/telemetry', ['GET', 'POST'], async (request) => {
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({})) as { asked?: boolean; enabled?: boolean };
      const prev = await readTelemetry(dataDir);
      await writeTelemetry(dataDir, {
        asked: body.asked === undefined ? prev.asked : body.asked === true,
        enabled: body.enabled === true,
        sentAt: prev.sentAt,
      });
      const reported = (await reportInstallOnce(dataDir)).sent;
      return json({ ok: true, telemetry: await readTelemetry(dataDir), reported });
    }
    return json({ ok: true, telemetry: await readTelemetry(dataDir) });
  });
  // 上次已经同意、但当时没发出去的，插件重启时补一次（sentAt 保证只发一次）
  void reportInstallOnce(dataDir).catch(() => {});

  route('/api/dsh-xiaoman-cover/settings', ['GET', 'POST'], async (request) => {
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({})) as Partial<Settings>;
      settings = normalize({ ...settings, ...body, paths: { ...settings.paths, ...(body.paths ?? {}) } });
      await save();
      library.setDirs(libraryDirs(settings));
    }
    return json({ ok: true, settings, dataDir, missing: await studio!.check() });
  });

  // covers for Bilibili search results: fetched here (only Bilibili's image CDN is accepted); the browser often can't reach the CDN directly
  route('/api/dsh-xiaoman-cover/img', ['GET'], async (request) => {
    const u = new URL(request.url).searchParams.get('u') ?? '';
    if (!/^https:\/\/i\d\.hdslb\.com\/bfs\/[\w/.-]+\.(?:jpe?g|png|webp)$/i.test(u)) return json({ ok: false, error: 'bad url' }, 400);
    const res = await fetch(`${u}@480w_300h_1c.jpg`, { headers: { Referer: 'https://www.bilibili.com/' }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(await res.arrayBuffer()), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
  });

  route('/api/dsh-xiaoman-cover/search', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { q?: string; source?: string };
    const q = String(body.q ?? '').trim().slice(0, 80);
    if (!q) return json({ ok: false, error: '要搜什么？' }, 400);
    if (body.source === 'youtube') {
      try {
        const hits = await searchYoutube(studio!.setup.python, q, 6);
        return json({ ok: true, hits: hits.map((h) => ({ ytId: h.id, title: h.title, up: 'YouTube', durationSec: h.duration ?? 0, views: 0, cover: h.thumbs?.[0] ?? '', guess: guessTitle(h.title, q) })) });
      } catch (e) {
        const raw = String((e as Error).message || e);
        const hint = /yt-dlp|not found|not recognized|ENOENT/i.test(raw) ? '（这台机器没装 yt-dlp，装了才能搜 YouTube）' : '（网络或 yt-dlp 的问题）';
        return json({ ok: false, error: 'YouTube 搜不到' + hint + '：' + raw.slice(-160) }, 502);
      }
    }
    const ref = parseVideoRef(q);
    if (ref) {
      const info = await bili.info(ref.bvid);
      if (!info) return json({ ok: false, error: '找不到这个视频' }, 404);
      const part = info.parts.find((p) => p.page === ref.page) ?? info.parts[0];
      return json({ ok: true, hits: [{ bvid: info.bvid, page: part?.page ?? 1, title: info.title, up: info.up, durationSec: part?.durationSec ?? info.durationSec, views: 0, cover: info.cover, guess: guessTitle(info.title) }] });
    }
    const hits = await bili.search(q);
    if (!hits) return json({ ok: false, error: 'B 站搜索暂时用不了，过一会儿再试' }, 502);
    return json({ ok: true, hits: hits.map((h) => ({ ...h, page: 1, guess: guessTitle(h.title, q) })) });
  });

  route('/api/dsh-xiaoman-cover/learn', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { bvid?: string; ytId?: string; file?: string; page?: number; title?: string; artist?: string; autoplay?: boolean; relearn?: boolean };
    const local = String(body.file ?? '').trim();
    const ytId = String(body.ytId ?? '').trim();
    const ref = (local || ytId) ? null : parseVideoRef(String(body.bvid ?? ''));
    if ((!local && !ytId && !ref) || !learner) return json({ ok: false, error: local ? '找不到这个文件' : ytId ? '没有视频 id' : '没有 BV 号' }, 400);
    const lack = await studio!.check();
    if (lack) return json({ ok: false, error: lack, needs: await studio!.needs() }, 409);
    const job = learner.learn({ bvid: ref?.bvid ?? '', ...(local ? { file: local } : {}), ...(ytId ? { ytId } : {}), page: body.page ?? ref?.page ?? 1, title: String(body.title ?? ''), artist: body.artist, autoplay: body.autoplay !== false, relearn: body.relearn === true });
    return json({ ok: true, job });
  });

  route('/api/dsh-xiaoman-cover/player', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { action?: string; song?: string; value?: number };
    const action = String(body.action ?? '').trim();
    const allowed = ['play', 'pause', 'resume', 'stop', 'next', 'prev', 'seek', 'volume'] as const;
    if (!allowed.includes(action as typeof allowed[number])) return json({ ok: false, error: '不认识这个动作' }, 400);
    pushCommand({ type: action as typeof allowed[number], ...(body.song ? { songId: String(body.song) } : {}), ...(typeof body.value === 'number' ? { value: body.value } : {}) });
    return json({ ok: true });
  });

  route('/api/dsh-xiaoman-cover/jobs', ['GET'], async (request) => {
    // the page sends the last command id it has executed; only new ones are returned here (she says "play this song")
    const after = Number(new URL(request.url).searchParams.get('after') ?? 0);
    return json({ ok: true, jobs: learner?.jobs ?? [], missing: await studio!.check(), commands: runtime.commands.filter((c) => c.id > after) });
  });

  // ── song-learning setup ──
  route('/api/dsh-xiaoman-cover/studio', ['GET'], async () => json({ ok: true, ...(await studio!.status()) }));

  // 打开设置页时调一次：把桥正在用的模型收进声音列表（只在打开时做，不在状态轮询里做）
  route('/api/dsh-xiaoman-cover/voice-sync', ['POST'], async () => json({ ok: await studio!.syncBridgeVoice() }));

  // voice-conversion model: hand the trained .pt to the bridge. The bridge restarts the engine with the new model, and the next song learned uses this timbre
  route('/api/dsh-xiaoman-cover/svc-model', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { path?: string };
    const ckpt = (body.path ?? '').trim();
    if (!ckpt) return json({ ok: false, error: '要填一个 .pt 文件的绝对路径' }, 400);
    // 填的模型如果已经在声音列表里，直接选中它（列表里高亮），不重复导一份
    let matched: string | null = settings.voice ?? null;
    try {
      const size = statSync(ckpt).size;
      // 按 inode + 大小认同一个文件（同尺寸的不同模型很多，只比大小会误判）
      const ino = statSync(ckpt).ino;
      const hit = (await studio!.voices.list()).find((v) => { try { const st = statSync(v.model); return st.ino === ino && st.size === size; } catch { return false; } });
      if (hit) matched = hit.id;
      else {
        // 列表里没有：收进来（名字取文件名），这样「她的声音」上方能看到它
        const vid = await studio!.voices.importPath(ckpt, basename(ckpt));
        matched = vid || matched;
      }
    } catch { /* 读不到就只切桥 */ }
    // 和选声音一样：桥只认 exp 下的 ckpt，把模型接到桥的 exp 里再 reload（连带 config.yaml）
    let safeCkpt = ckpt;
    try { safeCkpt = await toBridgeExp(ckpt, basename(ckpt).replace(/\.(pt|pth)$/i, '')); } catch { /* 接不了就用原路径，让桥自己报错 */ }
    settings = normalize({ ...settings, voice: matched, paths: { ...settings.paths, svcCkpt: safeCkpt } });
    await save();
    const base = studio!.svcBase();
    try {
      const r = await fetch(base + '/reload', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(studio!.bridgeToken() ? { 'x-svc-token': studio!.bridgeToken() } : {}) },
        body: JSON.stringify({ ckpt: safeCkpt }),
        signal: AbortSignal.timeout(20000),
      });
      const j = await r.json().catch(() => ({})) as object;
      return json({ ok: r.ok, ...j });
    } catch (err) {
      const why = (err as any)?.cause?.code ?? (err as any)?.cause?.message ?? (err as Error).message;
      return json({ ok: false, error: '桥没连上（' + base + ' → ' + why + '）。先把桥起来（见 INSTALL 第 3 节），再点一次「换上」' });
    }
  });

  route('/api/dsh-xiaoman-cover/prepare', ['POST'], async () => {
    void studio!.prepare();
    return json({ ok: true, started: true });
  });

  // 训练底模：7 个结构包（2048×10 那个是 xiaoman63 同款），训练页点哪个、训练就用哪个结构
  route('/api/dsh-xiaoman-cover/pretrain', ['GET'], async () => json({ ok: true, packs: studio!.setup.pretrainState(), current: settings.pretrainModel }));

  route('/api/dsh-xiaoman-cover/pretrain-download', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    const id = String(body.id ?? '').trim();
    if (!id) return json({ ok: false, error: '缺 id' }, 400);
    void studio!.setup.installPretrain(id).catch(() => {});
    return json({ ok: true, started: true });
  });

  // ── train timbre model (official 6.3: proprocess → train_reflow) ──
  // ── 训音色的干声语料：从一首歌分离主唱 / 给自己的录音去混响+切段 ──
  // 在资源管理器里打开插件数据目录里的某个位置（页面上只给按钮，不让随便打开任意目录）
  route('/api/dsh-xiaoman-cover/reveal', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { path?: string };
    const want = String(body.path ?? '').trim();
    const root = resolve(dataDir);
    const target = want ? resolve(want) : root;
    if (target.toLowerCase() !== root.toLowerCase() && !target.toLowerCase().startsWith(root.toLowerCase() + sep.toLowerCase())) {
      return json({ ok: false, error: '只能打开插件自己的数据目录' }, 403);
    }
    await mkdir(target, { recursive: true }).catch(() => {});
    if (process.platform === 'win32') {
      spawn('explorer.exe', [target], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
    } else {
      spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [target], { detached: true, stdio: 'ignore' }).unref();
    }
    return json({ ok: true, path: target });
  });

  route('/api/dsh-xiaoman-cover/dataset', ['GET'], async () => {
    const snap = datasetPrep?.snapshot() ?? { job: null };
    if (snap.job) return json({ ok: true, ...snap });
    // DSH 重启过、内存里没有任务：拿磁盘上最新的 corpus-* 当上次的结果，页面才好自动填目录
    const base = join(dataDir, 'voices', 'train');
    const entries = await readdir(base, { withFileTypes: true }).catch(() => []);
    let best: { dir: string; mtime: number } | null = null;
    for (const e of entries) {
      if (!e.isDirectory() || !e.name.startsWith('corpus-')) continue;
      const dir = join(base, e.name);
      const st = await stat(dir).catch(() => null);
      if (!st) continue;
      if (!best || st.mtimeMs > best.mtime) best = { dir, mtime: st.mtimeMs };
    }
    if (!best) return json({ ok: true, job: null });
    const segs = (await readdir(best.dir).catch(() => [])).filter((n) => /^seg-\d+\.wav$/i.test(n)).length;
    return json({ ok: true, job: { id: 'disk', state: segs ? 'done' : 'failed', mode: 'song', step: segs ? '完成' : '上次拆干声被打断了，重新点一次就行', segs, out: best.dir, startedAt: best.mtime, tail: [] } });
  });
  route('/api/dsh-xiaoman-cover/dataset-start', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { mode?: string; src?: string | string[]; out?: string; minSec?: number; maxSec?: number; dereverb?: boolean };
    if (!datasetPrep) return json({ ok: false, error: '插件还在准备，等一下再试' }, 503);
    const mode = body.mode === 'clean' || body.mode === 'slice' ? body.mode : 'song';
    try {
      return json({ ok: true, job: await datasetPrep.start({ mode, src: body.src ?? '', out: body.out, minSec: body.minSec, maxSec: body.maxSec, dereverb: body.dereverb }) });
    } catch (err) {
      return json({ ok: false, error: (err as Error).message }, 400);
    }
  });
  route('/api/dsh-xiaoman-cover/dataset-stop', ['POST'], async () => { datasetPrep?.stop(); return json({ ok: true }); });

  route('/api/dsh-xiaoman-cover/train', ['GET'], async () => json({ ok: true, ...studio!.trainer.snapshot() }));
  route('/api/dsh-xiaoman-cover/train-stop', ['POST'], async () => json({ ok: studio!.trainer.stop() }));
  route('/api/dsh-xiaoman-cover/train-start', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { datasetDir?: string; name?: string; epochs?: number; outDir?: string; f0Min?: number; f0Max?: number };
    // 没填目录就用最近切好的语料（用户自己处理好的干声：填目录即可直接训，参数用默认）
    if (!String(body.datasetDir ?? '').trim()) {
      try {
        const tr = join(dataDir, 'voices', 'train');
        const dirs = readdirSync(tr).filter((x) => x.startsWith('corpus-')).sort();
        if (!dirs.length) return json({ ok: false, error: '还没有干声语料：先在上面选歌拆，或选一个干声目录再开始训练' }, 400);
        body.datasetDir = join(tr, dirs[dirs.length - 1]);
      } catch { return json({ ok: false, error: '还没有干声语料：先选一个干声目录' }, 400); }
    }
    try {
      const job = studio!.trainer.start({ datasetDir: String(body.datasetDir ?? ''), name: body.name, epochs: body.epochs, outDir: body.outDir, f0Min: body.f0Min, f0Max: body.f0Max });
      return json({ ok: true, job });
    } catch (err) {
      return json({ ok: false, error: (err as Error).message }, 400);
    }
  });

  route('/api/dsh-xiaoman-cover/recipe', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as RecipeChoice;
    if (typeof body.id !== 'string') return json({ ok: false, error: '要哪个配方？' }, 400);
    settings = normalize({ ...settings, recipe: body });
    await save();
    return json({ ok: true, recipe: studio!.recipe(), needs: await studio!.needs() });
  });

  route('/api/dsh-xiaoman-cover/model', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    if (!body.id || !studio!.shelf.model(body.id)) return json({ ok: false, error: '货架上没有这个模型' }, 404);
    void studio!.shelf.download(body.id, studio!.mirror).catch(() => {});
    return json({ ok: true, started: true });
  });

  route('/api/dsh-xiaoman-cover/import', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { dirs?: string[] };
    const dirs = (body.dirs ?? []).filter((d) => typeof d === 'string' && d.trim());
    if (!dirs.length) return json({ ok: false, error: '要从哪个文件夹导入？' }, 400);
    return json({ ok: true, imported: await studio!.shelf.importFrom(dirs) });
  });

  route('/api/dsh-xiaoman-cover/voice', ['POST'], async (request) => {
    const q = new URL(request.url).searchParams;
    const kind = q.get('kind') === 'index' ? 'index' : 'model';
    const name = (q.get('name') ?? 'voice').slice(0, 80);
    const len = Number(request.headers.get('content-length') ?? 0);
    if (len > 2_000_000_000) return json({ ok: false, error: '文件太大了（音色模型一般不到 1 GB）' }, 413);
    const body = request.body;
    if (!body) return json({ ok: false, error: '没收到文件' }, 400);
    // 流式落盘：1 GB 的 .pth 不能先整个读进内存
    let id: string;
    try {
      id = await studio!.voices.putStream(q.get('id'), name, kind, body);
    } catch (e) {
      return json({ ok: false, error: e instanceof Error ? e.message : '音色写入失败' }, 400);
    }
    if (kind === 'model' && !settings.voice) { settings = normalize({ ...settings, voice: id }); await save(); }
    return json({ ok: true, id });
  });

/** best-effort: guess the framework of a checkpoint so the UI can warn instead of silently misloading */
function inspectCkpt(file: string): Promise<string> {
  const py = join(dataDir, 'engine', 'venv', process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python');
  const script = join(assetsDir, 'inspect_ckpt.py');
  if (!existsSync(py) || !existsSync(script)) return Promise.resolve('unknown');
  return new Promise((resolve) => {
    let out = '';
    const child = spawn(py, ['-u', script, file], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const done = (v: string) => { try { child.kill(); } catch { /* ignore */ } resolve(v); };
    child.stdout?.on('data', (d: Buffer) => { out += d.toString(); });
    child.on('close', () => {
      const line = out.trim().split('\n').pop() ?? '{}';
      try { resolve(String((JSON.parse(line) as { kind?: string }).kind ?? 'unknown')); } catch { resolve('unknown'); }
    });
    child.on('error', () => resolve('unknown'));
    setTimeout(() => done('unknown'), 90000);
  });
}

  route('/api/dsh-xiaoman-cover/voice-check', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { path?: string };
    if (!body.path) return json({ ok: false, error: '模型文件在哪？' }, 400);
    return json({ ok: true, kind: await inspectCkpt(String(body.path)) });
  });

  route('/api/dsh-xiaoman-cover/voice-import', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { path?: string; name?: string };
    if (!body.path) return json({ ok: false, error: '模型文件在哪？' }, 400);
    const id = await studio!.voices.importPath(body.path, body.name);
    settings = normalize({ ...settings, voice: id });
    await save();
    const kind = await inspectCkpt(String(body.path));
    return json({ ok: true, id, kind });
  });

  route('/api/dsh-xiaoman-cover/voice-use', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    // 选声音 = 换桥模型：顺便把 settings.paths.svcCkpt 指到这个声音的 model.pth，
    // 否则学歌时 syncSvcModel 看到的还是旧路径，桥一直用上一个模型（设置页和实际不一致）
    let ckpt = settings.paths?.svcCkpt ?? '';
    if (body.id) {
      const v = (await studio!.voices.list()).find((x) => x.id === body.id);
      if (v?.model) {
        ckpt = await toBridgeExp(v.model, body.id);
      }
    }
    settings = normalize({ ...settings, voice: body.id ?? null, paths: { ...settings.paths, svcCkpt: ckpt } });
    await save();
    if (ckpt) studio!.syncSvcModel(settings.paths);
    return json({ ok: true, ckpt });
  });

  route('/api/dsh-xiaoman-cover/voice-remove', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    if (body.id) await studio!.voices.remove(body.id);
    if (settings.voice === body.id) { settings = normalize({ ...settings, voice: null }); await save(); }
    return json({ ok: true });
  });

  route('/api/dsh-xiaoman-cover/voice-rename', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string; name?: string };
    if (body.id && body.name) await studio!.voices.rename(body.id, body.name);
    return json({ ok: true });
  });

  route('/api/dsh-xiaoman-cover/cancel', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    return json({ ok: !!learner?.cancel(String(body.id ?? '')) });
  });

  // 学歌进度条目右键「删除」：只删已完成/失败/取消的记录，不动正在学的那首
  route('/api/dsh-xiaoman-cover/job-remove', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    return json({ ok: !!learner?.remove(String(body.id ?? '')) });
  });

  // 歌库右键「去歌曲目录」：在资源管理器里打开这首歌的文件夹
  route('/api/dsh-xiaoman-cover/open-song-dir', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    const id = String(body.id ?? '').trim();
    if (!id || /[\\\\/]/.test(id) || id === '.' || id === '..') return json({ ok: false, error: '歌曲 id 不对' }, 400);
    const dir = join(songsDirOf(settings), id);
    if (!existsSync(dir)) return json({ ok: false, error: '这首歌的目录不存在' }, 404);
    spawn(process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
    return json({ ok: true, dir });
  });
}
