/**
 * dsh-xiaoman-sing 宿主端：歌库、音频、封面的路由。网页端（client.tsx）是播放器。
 *
 *   GET  /api/dsh-xiaoman-sing/library          歌库列表（摘要，新学的在前）
 *   GET  /api/dsh-xiaoman-sing/song?id=…        一首歌：歌词（逐字时间）、节拍、段落
 *   GET  /api/dsh-xiaoman-sing/audio?id=…       她唱的混音 mix.mp3，支持 Range（拖进度条）
 *   GET  /api/dsh-xiaoman-sing/cover?id=…       封面（B 站视频封面，第一次取时缓存到本地）
 *   GET  /api/dsh-xiaoman-sing/settings         设置；POST 同路径改设置
 *   POST /api/dsh-xiaoman-sing/search  {q}      在 B 站搜视频（q 是 BV 号或链接时直接给那个视频）
 *   POST /api/dsh-xiaoman-sing/learn   {bvid, page?, title, artist?, autoplay?, relearn?}   学一首（排队）；relearn = 会唱也重学
 *   GET  /api/dsh-xiaoman-sing/jobs             学歌进度：正在学的、排队的、最近学完的
 *   POST /api/dsh-xiaoman-sing/cancel  {id}     取消一首
 *   GET  /api/dsh-xiaoman-sing/studio           学歌准备好了没有、缺什么、环境/模型/声音/配方的状态
 *   POST /api/dsh-xiaoman-sing/prepare          一键准备：装环境、下当前配方要的模型（后台做，进度看 studio）
 *   GET  /api/dsh-xiaoman-sing/train            训练音色模型的状态（排队/预处理/训练/完成）
 *   POST /api/dsh-xiaoman-sing/train-start      开始训练：{datasetDir, name?, epochs?}（干声目录）
 *   POST /api/dsh-xiaoman-sing/recipe  {id, custom?}   换配方
 *   POST /api/dsh-xiaoman-sing/model   {id}     下一个模型
 *   POST /api/dsh-xiaoman-sing/import  {dirs}   从电脑里已有的文件导入模型
 *   POST /api/dsh-xiaoman-sing/voice?kind=model|index&name=…&id=…   上传声音文件（请求体就是文件）
 *   POST /api/dsh-xiaoman-sing/voice-import {path, name?}   从电脑上的路径导入声音
 *   POST /api/dsh-xiaoman-sing/voice-use {id} / voice-remove {id} / voice-rename {id, name}
 *
 * 修音页（一首歌学的时候留下了 edit/ 才能修，见 editor.ts）：
 *   GET  /api/dsh-xiaoman-sing/edit?id=…                 音高（测到的 raw、自动修过的 plan，base64 float32，10 ms 一帧）、调、做过的改动、歌词
 *   GET  /api/dsh-xiaoman-sing/edit-spec?id=…&layer=…    频谱图 PNG，学歌每一步的分轨：orig 原曲 / inst 伴奏 / vocals 人声（含和声）/ lead 主唱 / back 和声 / dry 干声
 *   GET  /api/dsh-xiaoman-sing/edit-audio?id=…&name=…    上面这些分轨的音频；accomp 伴奏 + 和声（&key= 移到这个调）；phrase 刚渲染的那一句
 *   POST /api/dsh-xiaoman-sing/edit-phrase {id, start, end, f0, key}   用她的声音渲染这一句（和伴奏混好）
 *   POST /api/dsh-xiaoman-sing/edit-save   {id, f0, key, ops}           整首重新转、重新混音，换掉 mix.mp3
 *
 * 数据目录：DSH_HOME/dsh-xiaoman-sing。歌库目录默认是其中的 songs，设置里可以再加别的目录（只读）。
 */

import { createReadStream, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Bili, guessTitle, parseVideoRef } from './bili';
import { Covers } from './covers';
import { EditWorker, b64, editDir, hasEdit, readEditState, readNpy, writeEditState, type EditOp } from './editor';
import { Learner, type LearnRequest } from './learner';
import type { RecipeChoice } from './recipe';
import { loadCatalog } from './shelf';
import { Studio } from './studio';
import { pushCommand, runtime, setStarted } from './runtime';
import { compose } from './pitch';
import { Library, validId } from './library';

export const name = 'dsh-xiaoman-sing';
export const inject = ['connection'];

export interface HostConnection {
  fetch: { register(route: { path: string; methods: string[]; requestBody: 'buffered'; fetch: (request: Request) => Response | Promise<Response> }): () => void };
  /** 0.2.2 及以前：返回 403/401 或 undefined（放行） */
  requestRejection?: (request: Request) => number | undefined;
  /** 0.2.3 起：返回 { peer } 或 { rejection } */
  admit?: (request: Request) => { rejection?: number } | undefined;
}

/**
 * 宿主准入：和宿主自己的 API 走同一道门（Host/Origin 围栏 + 浏览器登录）。
 * 0.2.2 及以前用 requestRejection（403/401/undefined），0.2.3 起改用 admit（{ rejection } / { peer }）。
 * 拿不到连接、接口缺失或抛错都直接拒绝，不退回只看 Host、Origin 或回环地址。
 */
export function hostDenied(connection: HostConnection | undefined, request: Request): number | undefined {
  if (!connection) return 403;
  try {
    if (typeof connection.requestRejection === 'function') return connection.requestRejection(request) || undefined;
    if (typeof connection.admit === 'function') {
      const answer = connection.admit(request);
      if (answer && typeof answer.rejection === 'number') return answer.rejection;
      return answer === undefined ? 403 : undefined;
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
  /** 给别的插件用的服务：别的插件 ctx.get('dsh-xiaoman-sing') 就能拿到 */
  provide(name: string, value: unknown): unknown;
}

/**
 * 本机工具链路径。这套链路默认按作者的机器写死了几处绝对路径，换机器只改设置里的这几项，代码不用动。
 * 留空 = 用包内 / 本机默认值：留空时插件会明确告诉你缺哪一项，而不是直接崩。
 */
export interface ToolPaths {
  /** MSST-GUI 的 python（分离、拆主唱、去混响都用它跑） */
  msstPython: string;
  /** MSST-GUI 根目录（inference.py 所在） */
  msstHome: string;
  /** 启动脚本，空 = 包里自带的 assets/sing/run_msst.py */
  msstEntry: string;
  /** 六轨分离的配置与权重 */
  logicCfg: string;
  logicCkpt: string;
  /** 拆主唱的配置与权重 */
  karaCfg: string;
  karaCkpt: string;
  /** 去混响的配置与权重 */
  dereverbCfg: string;
  dereverbCkpt: string;
  /** Diffusion-SVC 桥地址，空 = http://127.0.0.1:9881 */
  svcUrl: string;
  /** 桥用的音色模型（自己训出来的 .pt），空 = 桥自己默认 */
  svcCkpt: string;
  /** Vulkan 版 whisper.cpp 的 whisper-cli.exe：AMD 显卡靠它认歌词，空 = 用 faster-whisper（只吃 N 卡） */
  whisperCli: string;
  /** whisper.cpp 的模型（ggml-large-v3.bin 之类），要跟 whisperCli 一起填 */
  whisperGgml: string;
  /** audio.cpp 的 audiocpp_cli.exe（Qwen3-ASR 听词 + Qwen3-ForcedAligner 对时间，比 whisper 快）；空 = <数据目录>/asr/audiocpp_cli.exe */
  asrCli: string;
  /** Qwen3-ASR 的 gguf（听词）；空 = <数据目录>/asr/qwen3-asr-1.7b-q8_0.gguf */
  asrModel: string;
  /** Qwen3-ForcedAligner 的 gguf（对时间）；空 = <数据目录>/asr/qwen3-forced-aligner-0.6b-q8_0.gguf */
  asrAligner: string;
}

/** lib/index.js 旁边的 ../assets */
const assetsDir = fileURLToPath(new URL('../assets/', import.meta.url));
/** 学歌引擎（MSST / Applio 的推理代码，开源版给外人的）：lib/index.js 旁边的 ../engine */
const engineDir = fileURLToPath(new URL('../engine/', import.meta.url));

const EMPTY_PATHS: ToolPaths = {
  msstPython: '', msstHome: '', msstEntry: '', logicCfg: '', logicCkpt: '', karaCfg: '', karaCkpt: '', dereverbCfg: '', dereverbCkpt: '', svcUrl: '', svcCkpt: '', whisperCli: '', whisperGgml: '', asrCli: '', asrModel: '', asrAligner: '',
};

export interface Settings {
  /** 额外的歌库目录（只读），排在自己的 songs 后面 */
  libraries: string[];
  /** 学歌：装好 librosa、torch 的 Python */
  python: string;
  /** 学歌：sing.json（分离、拆主唱、去混响、换声桥、whisper 模型的路径） */
  config: string;
  /** 学歌放到另一台机器：user@host:port；空 = 在本机学 */
  remote: string;
  /** 最长学几秒的歌 */
  maxSec: number;
  /** 学好的歌放哪（空 = <数据目录>/songs）。学歌程序在 Windows、DSH 在 WSL 时要放在两边都读得到的盘上 */
  songsDir: string;
  /** 学歌配方（默认「推荐」） */
  recipe: RecipeChoice;
  /** 用哪个声音（空 = 最新导入的那个） */
  voice: string | null;
  /** 模型镜像（我们在 ModelScope 上的），空 = 用目录里写的 */
  mirror: string;
  /** 本机工具链路径（空 = 包内默认） */
  paths: ToolPaths;
}

const DEFAULTS: Settings = { libraries: [], python: '', config: '', remote: '', maxSec: 600, songsDir: '', recipe: { id: 'recommended' }, voice: null, mirror: '', paths: EMPTY_PATHS };

// 2026-11-29 fork 自 dsh-singinglab：沿用旧家目录（歌库/声音/模型都在里面），DSH_SING_HOME 可覆盖
const dataDir = process.env.DSH_SING_HOME ?? join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'dsh-singinglab');
const ASSET_TYPES: Record<string, string> = {
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
};
const settingsFile = join(dataDir, 'settings.json');

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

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
    mirror: str(raw?.mirror, DEFAULTS.mirror),
    paths: {
      msstPython: str(raw?.paths?.msstPython, EMPTY_PATHS.msstPython),
      msstHome: str(raw?.paths?.msstHome, EMPTY_PATHS.msstHome),
      // 没填就用包里自带的启动脚本：它只负责找到 inference.py，路径可移植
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
    },
  };
}

async function readSettings(): Promise<Settings> {
  try {
    // Windows PowerShell 写的文件常带 BOM
    return normalize(JSON.parse((await readFile(settingsFile, 'utf8')).replace(/^\uFEFF/, '')));
  } catch {
    return { ...DEFAULTS };
  }
}

const songsDirOf = (s: Settings) => s.songsDir || join(dataDir, 'songs');
const libraryDirs = (s: Settings) => [songsDirOf(s), ...s.libraries];

/** 音频按 Range 回一段；浏览器拖进度条、边下边放都靠它 */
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
  // 写设置：串成队列（两个请求交错会互相覆盖），先写临时文件再改名（写一半崩了不会丢配置）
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
      settings = { ...settings, paths: { ...settings.paths, svcCkpt: ckpt } };
      void save();
    };
    const st = studio;
    learner = new Learner(bili, {
      songsDir: songsDirOf(settings),
      stateFile: join(dataDir, 'jobs.json'),
      script: join(assetsDir, 'sing', 'prepare.py'),
      maxSec: () => settings.maxSec,
      check: () => st.check(),
      plan: (out) => st.plan(out),
      onChange: () => {},
    });
    Object.assign(runtime, { studio, learner, library, bili });
    setStarted();
  })();
  runtime.ready = ready;

  // 给别的插件用：QQ 点歌这类插件通过 ctx.get('dsh-xiaoman-sing') 直接搜歌、学歌、看进度、取成品。
  // 不走 HTTP：DSH 每次重启端口都会变，进程内拿服务才不会因为端口变了就断。
  ctx.provide('dsh-xiaoman-sing', {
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
    /** 学完的成品在哪：<歌库>/<id>/mix.mp3；没有就 null */
    async songFile(id: string) {
      await ready;
      for (const dir of libraryDirs(settings)) {
        const p = join(dir, id, 'mix.mp3');
        if (existsSync(p)) return p;
      }
      return null;
    },
    async songs() {
      await ready;
      return library.list();
    },
  });

  ctx.effect(() => () => learner?.close(), 'dsh-xiaoman-sing learner');
  const worker = new EditWorker(join(assetsDir, 'sing', 'edit_worker.py'));
  ctx.effect(() => () => worker.close(), 'dsh-xiaoman-sing edit worker');

  const denyByHost = (request: Request): number | undefined => {
    try {
      return hostDenied(ctx.get('connection') as HostConnection | undefined, request);
    } catch {
      return 403;
    }
  };

  const route = (path: string, methods: string[], fetch: (request: Request) => Response | Promise<Response>) =>
    ctx.effect(() => ctx.connection.fetch.register({
      path, methods, requestBody: 'buffered',
      fetch: async (request) => {
        const denied = denyByHost(request);
        if (denied) return json({ ok: false, error: 'unauthorized' }, denied);
        await ready;
        try {
          return await fetch(request);
        } catch (err) {
          return json({ ok: false, error: (err as Error).message }, 500);
        }
      },
    }), `dsh-xiaoman-sing ${path}`);
  const idOf = (request: Request) => new URL(request.url).searchParams.get('id');

  route('/api/dsh-xiaoman-sing/library', ['GET'], async () => json({ ok: true, songs: await library.list() }));

  route('/api/dsh-xiaoman-sing/song', ['GET'], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const song = await library.detail(id);
    return song ? json({ ok: true, song }) : json({ ok: false, error: '歌库里没有这首' }, 404);
  });

  route('/api/dsh-xiaoman-sing/audio', ['GET'], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const file = await library.audioPath(id);
    // 修音保存后 mix.mp3 会换：不让浏览器拿旧的缓存
    return file ? serveFile(request, file, 'audio/mpeg', 'no-cache') : json({ ok: false, error: '没有音频' }, 404);
  });

  // ── 修音页 ──
  /** 能修的歌：在自己的歌库目录里（别的目录只读），学的时候留下了 edit/ */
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
  /** 学歌每一步的分轨（按流水线的顺序）；以前学的歌可能只有其中几轨 */
  const STEMS: Array<[string, string, string]> = [
    ['orig', 'orig.mp3', 'audio/mpeg'], ['inst', 'inst.mp3', 'audio/mpeg'], ['vocals', 'vocals.mp3', 'audio/mpeg'],
    ['lead', 'lead.mp3', 'audio/mpeg'], ['back', 'back.mp3', 'audio/mpeg'], ['dry', 'dry.flac', 'audio/flac'],
  ];
  const stemsIn = async (edit: string) => (await Promise.all(STEMS.map(async ([k, f]) => ((await stat(join(edit, f)).then(() => true, () => false)) ? k : null)))).filter((k): k is string => !!k);

  // 大肥鱼修音用：和修音页同一份数据、同一个常驻进程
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

  route('/api/dsh-xiaoman-sing/edit', ['GET'], async (request) => {
    const id = idOf(request);
    try {
      const { dir, edit, rt } = await editable(id);
      const info = await worker.call(rt, { cmd: 'info', dir: edit, cfg: rt.cfg });
      const [raw, plan, state, song] = await Promise.all([readNpy(join(edit, 'raw.npy')), readNpy(join(edit, 'plan.npy')), readEditState(dir), library.detail(id!)]);
      if (!raw) return json({ ok: false, error: '没有测到的音高' }, 500);
      // 后台先把声音模型、移好调的伴奏准备好（排在队里，第一句试听会等它）
      void worker.call(rt, { cmd: 'warm', dir: edit, cfg: rt.cfg, key: state.key }).catch(() => {});
      return json({
        ok: true, id, title: song?.title ?? id, artist: song?.artist ?? '', durationSec: info.durationSec, frames: info.frames,
        raw: b64(raw), plan: plan ? b64(plan) : null, state, lyrics: song?.lyrics ?? [],
        layers: await stemsIn(edit),
      });
    } catch (err) {
      return json({ ok: false, error: (err as Error).message, relearn: !!(err as { relearn?: boolean }).relearn }, 409);
    }
  });

  route('/api/dsh-xiaoman-sing/edit-spec', ['GET'], async (request) => {
    const layer = new URL(request.url).searchParams.get('layer') ?? 'vocals';
    if (!STEMS.some(([k]) => k === layer)) return json({ ok: false, error: 'bad layer' }, 400);
    const { edit, rt } = await editable(idOf(request));
    const out = await worker.call(rt, { cmd: 'spec', dir: edit, layer });
    return new Response(await readFile(out.file) as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=600' } });
  });

  route('/api/dsh-xiaoman-sing/edit-audio', ['GET'], async (request) => {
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

  route('/api/dsh-xiaoman-sing/edit-phrase', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string; start?: number; end?: number; f0?: string; key?: number };
    const { edit, rt } = await editable(body.id ?? null);
    const f0 = f0In(body.f0);
    if (!f0 || !(Number(body.end) > Number(body.start))) return json({ ok: false, error: '要渲染哪一段？' }, 400);
    const out = await worker.call(rt, { cmd: 'phrase', dir: edit, cfg: rt.cfg, start: Number(body.start), end: Math.min(Number(body.end), Number(body.start) + 60), f0, key: Number(body.key) || 0 });
    return json({ ok: true, start: out.start, end: out.end, renderSec: out.renderSec });
  });

  route('/api/dsh-xiaoman-sing/edit-save', ['POST'], async (request) => {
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

  route('/api/dsh-xiaoman-sing/cover', ['GET'], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: 'bad id' }, 400);
    const song = await library.detail(id);
    // 还在学的歌（歌库里还没有）也给封面：id 就是 <BV号>-p<分P>
    const bvid = song?.bvid ?? /^(BV[0-9A-Za-z]{10})-p\d+$/.exec(id)?.[1] ?? null;
    const bytes = bvid ? await covers.get(bvid) : null;
    if (bytes) return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
    // 本地文件学的歌（没有 B 站封面）：先用学歌时从音频里抽出来的专辑封面
    const coverDir = join(songsDirOf(settings), id);
    const coverFile = join(coverDir, 'cover.jpg');
    const localCover = await readFile(coverFile).catch(() => null);
    if (localCover) return new Response(localCover as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
    // 没有专辑封面就按歌名生成一张（深蓝底 + 歌名，PIL），缓存成 cover.jpg，只生成一次
    if (song && existsSync(coverDir)) {
      // 网上找：QQ 音乐优先，网易云兜底（下载的音乐内嵌封面常被换成广告，不用它）
      // 没有歌手名就别搜：同名歌太多（搜「轻轻」会拿到别人的版本），找不到歌手就老实生成背景图
      const online = song.artist ? await covers.search(song.title, song.artist).catch(() => null) : null;
      if (online) {
        await writeFile(coverFile, online).catch(() => {});
        return new Response(online as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
      }
      const py = join(dataDir, 'engine', 'venv', 'Scripts', 'python.exe');
      if (existsSync(py)) {
        await new Promise<void>((resolve) => {
          const child = spawn(py, [join(assetsDir, 'sing', 'cover_gen.py'), '--title', song.title, '--artist', song.artist ?? '', '--out', coverFile], {
            cwd: assetsDir,
            stdio: 'ignore',
            windowsHide: true,
          });
          const timer = setTimeout(() => { child.kill(); resolve(); }, 30_000);
          child.on('close', () => { clearTimeout(timer); resolve(); });
          child.on('error', () => { clearTimeout(timer); resolve(); });
        });
        const made = await readFile(coverFile).catch(() => null);
        if (made) return new Response(made as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
      }
    }
    return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  });

  // 插件自带的美术（场景插画、scene.json），在包里的 assets 目录
  route('/api/dsh-xiaoman-sing/asset', ['GET'], async (request) => {
    const name = new URL(request.url).searchParams.get('name');
    if (!name || !/^[\w.-]{1,80}$/.test(name) || name.startsWith('.')) return json({ ok: false, error: 'bad name' }, 400);
    const file = join(assetsDir, name);
    if (!(await stat(file).then((s) => s.isFile(), () => false))) return json({ ok: false, error: '没有这个文件' }, 404);
    const type = ASSET_TYPES[name.slice(name.lastIndexOf('.')).toLowerCase()] ?? 'application/octet-stream';
    return new Response(await readFile(file), { headers: { 'content-type': type, 'cache-control': 'private, max-age=600' } });
  });

  route('/api/dsh-xiaoman-sing/settings', ['GET', 'POST'], async (request) => {
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({})) as Partial<Settings>;
      settings = normalize({ ...settings, ...body, paths: { ...settings.paths, ...(body.paths ?? {}) } });
      await save();
      library.setDirs(libraryDirs(settings));
    }
    return json({ ok: true, settings, dataDir, missing: await studio!.check() });
  });

  // B 站搜索结果的封面：由这边去取（只认 B 站图床），浏览器直连图床时常拿不到
  route('/api/dsh-xiaoman-sing/img', ['GET'], async (request) => {
    const u = new URL(request.url).searchParams.get('u') ?? '';
    if (!/^https:\/\/i\d\.hdslb\.com\/bfs\/[\w/.-]+\.(?:jpe?g|png|webp)$/i.test(u)) return json({ ok: false, error: 'bad url' }, 400);
    const res = await fetch(`${u}@480w_300h_1c.jpg`, { headers: { Referer: 'https://www.bilibili.com/' }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!res?.ok) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(await res.arrayBuffer()), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
  });

  route('/api/dsh-xiaoman-sing/search', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { q?: string };
    const q = String(body.q ?? '').trim().slice(0, 80);
    if (!q) return json({ ok: false, error: '要搜什么？' }, 400);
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

  route('/api/dsh-xiaoman-sing/learn', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { bvid?: string; file?: string; page?: number; title?: string; artist?: string; autoplay?: boolean; relearn?: boolean };
    const local = String(body.file ?? '').trim();
    const ref = local ? null : parseVideoRef(String(body.bvid ?? ''));
    if ((!local && !ref) || !learner) return json({ ok: false, error: local ? '找不到这个文件' : '没有 BV 号' }, 400);
    const lack = await studio!.check();
    if (lack) return json({ ok: false, error: lack, needs: await studio!.needs() }, 409);
    const job = learner.learn({ bvid: ref?.bvid ?? '', ...(local ? { file: local } : {}), page: body.page ?? ref?.page ?? 1, title: String(body.title ?? ''), artist: body.artist, autoplay: body.autoplay !== false, relearn: body.relearn === true });
    return json({ ok: true, job });
  });

  route('/api/dsh-xiaoman-sing/player', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { action?: string; song?: string; value?: number };
    const action = String(body.action ?? '').trim();
    const allowed = ['play', 'pause', 'resume', 'stop', 'next', 'prev', 'seek', 'volume'] as const;
    if (!allowed.includes(action as typeof allowed[number])) return json({ ok: false, error: '不认识这个动作' }, 400);
    pushCommand({ type: action as typeof allowed[number], ...(body.song ? { songId: String(body.song) } : {}), ...(typeof body.value === 'number' ? { value: body.value } : {}) });
    return json({ ok: true });
  });

  route('/api/dsh-xiaoman-sing/jobs', ['GET'], async (request) => {
    // 网页带上它已经执行过的最后一条指令编号，这里只给新的（她说「放这首」）
    const after = Number(new URL(request.url).searchParams.get('after') ?? 0);
    return json({ ok: true, jobs: learner?.jobs ?? [], missing: await studio!.check(), commands: runtime.commands.filter((c) => c.id > after) });
  });

  // ── 学歌准备 ──
  route('/api/dsh-xiaoman-sing/studio', ['GET'], async () => json({ ok: true, ...(await studio!.status()) }));

  // 换声模型：把训练出来的 .pt 交给桥。桥收到后重启引擎、用新模型起，下一次学歌就是这个音色
  route('/api/dsh-xiaoman-sing/svc-model', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { path?: string };
    const ckpt = (body.path ?? '').trim();
    if (!ckpt) return json({ ok: false, error: '要填一个 .pt 文件的绝对路径' }, 400);
    settings = normalize({ ...settings, paths: { ...settings.paths, svcCkpt: ckpt } });
    await save();
    const base = (settings.paths.svcUrl || 'http://127.0.0.1:9881').replace(/\/+$/, '');
    try {
      const r = await fetch(base + '/reload', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ckpt }),
        signal: AbortSignal.timeout(20000),
      });
      const j = await r.json().catch(() => ({})) as object;
      return json({ ok: r.ok, ...j });
    } catch (err) {
      const why = (err as any)?.cause?.code ?? (err as any)?.cause?.message ?? (err as Error).message;
      return json({ ok: false, error: '桥没连上（' + base + ' → ' + why + '）。先把桥起来（见 INSTALL 第 3 节），再点一次「换上」' });
    }
  });

  route('/api/dsh-xiaoman-sing/prepare', ['POST'], async () => {
    void studio!.prepare();
    return json({ ok: true, started: true });
  });

  // ── 训练音色模型（官方 6.3：proprocess → train_reflow）──
  route('/api/dsh-xiaoman-sing/train', ['GET'], async () => json({ ok: true, ...studio!.trainer.snapshot() }));
  route('/api/dsh-xiaoman-sing/train-start', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { datasetDir?: string; name?: string; epochs?: number };
    try {
      const job = studio!.trainer.start({ datasetDir: String(body.datasetDir ?? ''), name: body.name, epochs: body.epochs });
      return json({ ok: true, job });
    } catch (err) {
      return json({ ok: false, error: (err as Error).message }, 400);
    }
  });

  route('/api/dsh-xiaoman-sing/recipe', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as RecipeChoice;
    if (typeof body.id !== 'string') return json({ ok: false, error: '要哪个配方？' }, 400);
    settings = normalize({ ...settings, recipe: body });
    await save();
    return json({ ok: true, recipe: studio!.recipe(), needs: await studio!.needs() });
  });

  route('/api/dsh-xiaoman-sing/model', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    if (!body.id || !studio!.shelf.model(body.id)) return json({ ok: false, error: '货架上没有这个模型' }, 404);
    void studio!.shelf.download(body.id, studio!.mirror).catch(() => {});
    return json({ ok: true, started: true });
  });

  route('/api/dsh-xiaoman-sing/import', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { dirs?: string[] };
    const dirs = (body.dirs ?? []).filter((d) => typeof d === 'string' && d.trim());
    if (!dirs.length) return json({ ok: false, error: '要从哪个文件夹导入？' }, 400);
    return json({ ok: true, imported: await studio!.shelf.importFrom(dirs) });
  });

  route('/api/dsh-xiaoman-sing/voice', ['POST'], async (request) => {
    const q = new URL(request.url).searchParams;
    const kind = q.get('kind') === 'index' ? 'index' : 'model';
    const name = (q.get('name') ?? 'voice').slice(0, 80);
    const len = Number(request.headers.get('content-length') ?? 0);
    if (len > 2_000_000_000) return json({ ok: false, error: '文件太大了（音色模型一般不到 1 GB）' }, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > 2_000_000_000) return json({ ok: false, error: '文件太大了' }, 413);
    if (bytes.length < 1000) return json({ ok: false, error: '文件是空的' }, 400);
    const id = await studio!.voices.put(q.get('id'), name, kind, bytes);
    if (kind === 'model' && !settings.voice) { settings = normalize({ ...settings, voice: id }); await save(); }
    return json({ ok: true, id });
  });

  route('/api/dsh-xiaoman-sing/voice-import', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { path?: string; name?: string };
    if (!body.path) return json({ ok: false, error: '模型文件在哪？' }, 400);
    const id = await studio!.voices.importPath(body.path, body.name);
    settings = normalize({ ...settings, voice: id });
    await save();
    return json({ ok: true, id });
  });

  route('/api/dsh-xiaoman-sing/voice-use', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    settings = normalize({ ...settings, voice: body.id ?? null });
    await save();
    return json({ ok: true });
  });

  route('/api/dsh-xiaoman-sing/voice-remove', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    if (body.id) await studio!.voices.remove(body.id);
    if (settings.voice === body.id) { settings = normalize({ ...settings, voice: null }); await save(); }
    return json({ ok: true });
  });

  route('/api/dsh-xiaoman-sing/voice-rename', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string; name?: string };
    if (body.id && body.name) await studio!.voices.rename(body.id, body.name);
    return json({ ok: true });
  });

  route('/api/dsh-xiaoman-sing/cancel', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({})) as { id?: string };
    return json({ ok: !!learner?.cancel(String(body.id ?? '')) });
  });
}
