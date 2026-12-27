/**
 * 2026-12-23 Batch 32 + Batch 45：薄 DSH 插件的 Rust 核心连接层。
 *
 * DSH 插件本身只做三件事：注册工具/路由、把这层薄 JS 当入口、按需把随包带的
 * `xiaoman-rust-shell.exe --headless` 拉起来（或复用 17890 上「同一个数据目录」的已有服务）。
 * 所有真正的编排（学歌队列、修音、训练、设置、模型、桥……）都在 Rust 核心里。
 *
 * Batch 45（数据目录隔离）：
 *  - 数据目录比较前做真实路径规范化（解析 junction/短链——本机 C:\Users\...\.dsh 是指向 F:\... 的 junction）；
 *  - 只复用 /api/alive 报告同一 dataDir 的 xiaoman-sing 服务；拿不到 dataDir 视为不一致（fail-closed）；
 *  - 17890 被另一个数据目录的服务/别的程序占着时不抢不复用：自己在备用端口 17900–17920 起 headless（XIAOMAN_PORT），
 *    与桌面版共存、各写各的库；
 *  - 数据目录：XIAOMAN_DATA_DIR（精确 dataDir）→ XIAOMAN_SING_HOME / DSH_SING_HOME（精确）→ (XIAOMAN_HOME || DSH_HOME || ~/.dsh)/dsh-xiaoman-cover。
 *  - 不再随插件加载预热（apply 不再先 ensureService），只有首次实际请求/工具调用时才拉起。
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PORT = 17890;
/** 兼容旧导出（默认端口 base）；实际地址请用 baseUrl()（可能因隔离在备用端口）。 */
export const BASE = `http://127.0.0.1:${PORT}`;
const ALT_PORT_START = 17900;
const ALT_PORT_END = 17920;

/** 插件包根：esbuild 代码分割后本模块可能在 lib/chunks/ 里，所以从当前文件往上找到含 package.json 的插件目录 */
const pluginRoot = (() => {
  let d = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(d, 'package.json')) && (existsSync(join(d, 'runtime')) || existsSync(join(d, 'assets')))) return d;
    const p = dirname(d);
    if (p === d) break;
    d = p;
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), '..');
})();

/** 真实路径（解析 junction / 短链接 / 大小写）；目录还不存在时真实化最近的已存在祖先再拼剩余段。 */
function realish(p: string): string {
  const abs = resolve(p);
  try { return realpathSync.native(abs); } catch { /* 不存在：往下找祖先 */ }
  const tail: string[] = [];
  let cur = abs;
  for (;;) {
    const parent = dirname(cur);
    if (parent === cur) break;
    tail.unshift(basename(cur));
    if (existsSync(parent)) {
      try { return join(realpathSync.native(parent), ...tail); } catch { break; }
    }
    cur = parent;
  }
  return abs;
}

function norm(s: string): string {
  const r = realish(s);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

/** DSH 数据目录（精确路径） */
export const dataDir = (() => {
  const exact = process.env.XIAOMAN_DATA_DIR || process.env.XIAOMAN_SING_HOME || process.env.DSH_SING_HOME;
  if (exact) return resolve(exact);
  const root = process.env.XIAOMAN_HOME || process.env.DSH_HOME || join(homedir(), '.dsh');
  return resolve(join(root, 'dsh-xiaoman-cover'));
})();

/** 传给 Rust 的 XIAOMAN_HOME（仅作回退；精确路径用 XIAOMAN_DATA_DIR 传）与日志提示 */
const homeForCore = (() => {
  const dd = resolve(dataDir);
  if (basename(dd).toLowerCase() === 'dsh-xiaoman-cover') return dirname(dd);
  return resolve(process.env.XIAOMAN_HOME || process.env.DSH_HOME || join(homedir(), '.dsh'));
})();
const LOG_HINT = '%LOCALAPPDATA%\\XiaomanSingData\\rust-shell.log';

/** Rust 运行时资源目录：里面有 plugin/assets 与 ui；exe 默认也在这里 */
export function runtimeDir(): string {
  const env = process.env.XIAOMAN_SING_APP_DIR;
  if (env && existsSync(join(env, 'plugin', 'assets'))) return env;
  const bundled = join(pluginRoot, 'runtime');
  if (existsSync(join(bundled, 'plugin', 'assets'))) return bundled;
  // 开发机兜底（发布包不会走到这里）
  for (const cand of [
    resolve(pluginRoot, '..', '..', 'rust-shell', 'bundle-runtime'),
    resolve(pluginRoot, '..', '..', '..', 'xiaoman-pitch-engine', 'rust-shell', 'bundle-runtime'),
  ]) {
    if (existsSync(join(cand, 'plugin', 'assets'))) return cand;
  }
  return bundled;
}

/** Rust 核心可执行文件 */
export function coreExe(): string {
  const env = process.env.XIAOMAN_RUST_EXE;
  if (env) return env;
  const rt = runtimeDir();
  const name = process.platform === 'win32' ? 'xiaoman-rust-shell.exe' : 'xiaoman-rust-shell';
  for (const cand of [
    join(rt, name),
    join(pluginRoot, 'runtime', name),
    resolve(runtimeDir(), '..', name),
    resolve(runtimeDir(), '..', 'target', 'release', name), // 开发机兜底
  ]) {
    if (existsSync(cand)) return cand;
  }
  return join(rt, name);
}

type AliveInfo = { ok?: boolean; service?: string; dataDir?: string; port?: number; pid?: number };
type RemoteStatus = { dataDir?: string };

async function probeAlive(port: number): Promise<AliveInfo | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/alive`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    const j = (await r.json()) as AliveInfo;
    return j && j.ok === true ? j : null;
  } catch {
    return null;
  }
}

async function statusOn(port: number): Promise<RemoteStatus | null> {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/dsh-xiaoman-cover/status`, { signal: AbortSignal.timeout(3000) });
      if (r.ok) {
        const j = (await r.json()) as RemoteStatus;
        if (j && typeof j.dataDir === 'string') return j;
        return j && typeof j.dataDir === 'string' ? j : null; // 没有 dataDir（旧版服务）→ 不能确认，按 null 处理
      }
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 800));
  }
  return null;
}

let corePort = PORT;
let connected = false;
/** 2026-12-23 Batch 49：每个插件进程一份停止令牌；headless 带 XIAOMAN_QUIT_TOKEN 启动后 /api/quit 需带 x-xiaoman-quit-token 头（外部脚本不再能随意停掉 DSH 核心）。 */
const quitToken = randomBytes(16).toString('hex');
let spawning: Promise<void> | null = null;

export function baseUrl(): string {
  return `http://127.0.0.1:${corePort}`;
}

export async function alive(): Promise<boolean> {
  return !!(await probeAlive(corePort));
}

/**
 * 确保 Rust 核心在跑（只在真正用到时调用；插件加载不再预热）：
 *  - 17890 上是同一数据目录的 xiaoman-sing → 直接复用；
 *  - 17890 被别的数据目录/别的程序占着 → 不抢不复用，自己在备用端口 17900–17920 起独立 headless；
 *  - 17890 空着 → 先在 17890 起；绑定失败（被抢）再试备用端口。
 */
export async function ensureService(): Promise<void> {
  if (connected && (await probeAlive(corePort))) return;
  connected = false;
  if (!spawning) {
    spawning = (async () => {
      const a = await probeAlive(PORT);
      if (a && a.service === 'xiaoman-sing') {
        if (typeof a.dataDir === 'string' && norm(a.dataDir) === norm(dataDir)) {
          corePort = PORT;
          connected = true;
          return;
        }
        // 另一个数据目录的服务（或旧版没报 dataDir）：不复用、不抢端口
      } else if (!a) {
        // 17890 空着（或不是可识别的服务）：先试默认端口
        try {
          await startCore(PORT);
          return;
        } catch (e) {
          if (/数据目录/.test(String((e as Error)?.message ?? e))) throw e;
          // 端口被抢/别的程序占了/启动失败：继续试备用端口
        }
      }
      await startOnAltPorts();
    })().finally(() => { spawning = null; });
  }
  await spawning;
}

async function startOnAltPorts(): Promise<void> {
  let lastErr: unknown = null;
  for (let p = ALT_PORT_START; p <= ALT_PORT_END; p++) {
    if (await probeAlive(p)) continue; // 已有服务占着这个端口
    try {
      await startCore(p);
      return;
    } catch (e) {
      lastErr = e;
      const msg = String((e as Error)?.message ?? e);
      if (/数据目录/.test(msg)) throw e;
      // 端口被非 HTTP 服务占着/绑定失败/启动即退：试下一个
    }
  }
  throw new Error(
    `小满的歌 Rust 核心没起来：17890 被其它服务/其它数据目录占用，备用端口 ${ALT_PORT_START}–${ALT_PORT_END} 也都没有成功。` +
      `最后一次错误：${lastErr ? String((lastErr as Error)?.message ?? lastErr) : '未知'}；日志在 ${LOG_HINT}`,
  );
}

async function startCore(port: number): Promise<void> {
  const rt = runtimeDir();
  const exe = coreExe();
  if (!existsSync(join(rt, 'plugin', 'assets'))) {
    throw new Error(`小满的歌 Rust 核心缺少运行时资源目录：${rt}（缺 plugin/assets）`);
  }
  if (!existsSync(exe)) {
    throw new Error(`找不到小满的歌 Rust 核心：${exe}（插件包 runtime/ 里应带 xiaoman-rust-shell；开发时可用 XIAOMAN_RUST_EXE 指定）`);
  }
  const child = spawn(exe, ['--headless'], {
    // Batch 33：告诉 headless 自己的宿主 pid，宿主（DSH）退出后它自己退出；
    // Batch 45：XIAOMAN_DATA_DIR 精确数据目录 + XIAOMAN_PORT 指定端口（与另一个数据目录的桌面版共存）。
    env: {
      ...process.env,
      XIAOMAN_SING_APP_DIR: rt,
      XIAOMAN_HOME: homeForCore,
      XIAOMAN_DATA_DIR: dataDir,
      XIAOMAN_PORT: String(port),
      XIAOMAN_HEADLESS_PARENT_PID: String(process.pid),
      XIAOMAN_QUIT_TOKEN: quitToken,
    },
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  let exitCode: number | null = null;
  let spawnErr = '';
  child.on('error', (e) => { spawnErr = e.message; console.warn('[dsh-xiaoman-cover] 拉起 Rust 核心失败：' + e.message); });
  child.on('exit', (c) => { exitCode = c ?? -1; });
  child.unref();
  const deadline = Date.now() + 25_000;
  for (;;) {
    const a = await probeAlive(port);
    if (a && a.service === 'xiaoman-sing') {
      const st = await statusOn(port);
      if (!st || typeof st.dataDir !== 'string') {
        throw new Error(`小满的歌服务（端口 ${port}）没有报告数据目录，无法确认是不是当前 DSH 的库（${dataDir}）；可能版本太旧`);
      }
      if (norm(st.dataDir) !== norm(dataDir)) {
        throw new Error(`小满的歌服务（端口 ${port}）的数据目录（${st.dataDir}）与当前 DSH 的（${dataDir}）不一致`);
      }
      corePort = port;
      connected = true;
      return;
    }
    if (exitCode !== null) {
      throw new Error(`小满的歌 Rust 核心（端口 ${port}）启动后立即退出（code=${exitCode}${spawnErr ? '，' + spawnErr : ''}）；日志在 ${LOG_HINT}`);
    }
    if (Date.now() > deadline) {
      throw new Error(`小满的歌 Rust 核心没有在 25 秒内就绪（端口 ${port}）；日志在 ${LOG_HINT}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

export interface SvcOptions {
  method?: string;
  body?: unknown;
  /** 2026-12-24 接入审核：这次请求以哪个登记的接入身份发出（默认 dsh；QQ 层转发时用 qq） */
  via?: 'dsh' | 'qq' | 'astrbot' | 'coopanion' | 'desktop';
}

/**
 * 2026-12-24 接入审核：从 dataDir/access.json 读指定接入的凭据头。
 * 文件不存在 / 没有这一项就不带头（旧数据目录照旧工作，新核心里会被拦下并留痕）。
 */
export function accessHeaders(via: 'dsh' | 'qq' | 'astrbot' | 'coopanion' | 'desktop' = 'dsh'): Record<string, string> {
  try {
    const j = JSON.parse(readFileSync(join(dataDir, 'access.json'), 'utf8'));
    const c = (j.clients || []).find((x: any) => x && x.id === via && typeof x.token === 'string' && x.token);
    if (c) return { 'x-xiaoman-client': String(c.id), 'x-xiaoman-token': c.token };
  } catch { /* 还没生成 access.json：不带 */ }
  return {};
}

function errCode(e: unknown): string {
  let x: any = e;
  for (let i = 0; i < 5 && x; i++) {
    if (x.code) return String(x.code);
    x = x.cause;
  }
  return '';
}

/** 调 Rust 核心的 JSON 接口。只对幂等请求/连接从未建立的错误重试一次（POST 超时不重试，避免重复学歌/重唱/播放命令）；HTTP 非 2xx 抛 error 文本。 */
export async function svcJson<T = any>(path: string, opts: SvcOptions = {}): Promise<T> {
  const method = (opts.method ?? (opts.body !== undefined ? 'POST' : 'GET')).toUpperCase();
  await ensureService();
  const run = () =>
    fetch(baseUrl() + path, {
      method,
      headers: method === 'GET' || method === 'HEAD' ? undefined : { 'content-type': 'application/json', ...accessHeaders(opts.via ?? 'dsh') },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(15 * 60_000),
    });
  let res: Response;
  try {
    res = await run();
  } catch (e) {
    const idempotent = method === 'GET' || method === 'HEAD';
    const code = errCode(e);
    const isTimeout = (e as Error)?.name === 'TimeoutError' || /timeout|aborted/i.test(String((e as Error)?.message ?? ''));
    if (idempotent || (code === 'ECONNREFUSED' && !isTimeout)) {
      connected = false;
      await ensureService();
      res = await run();
    } else {
      throw new Error(`请求没有成功（${isTimeout ? '超时' : (e as Error)?.message || code || '网络错误'}）；动作可能已执行也可能没有，请先看任务/播放状态再决定是否重试`);
    }
  }
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`小满的歌服务返回了非 JSON（HTTP ${res.status}）：${text.slice(0, 160)}`);
  }
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' && data.error ? data.error : `HTTP ${res.status}`);
  }
  return data as T;
}

/** 把 DSH 侧收到的同源 Request 原样转给 Rust 核心（只带白名单头；Host/Origin 交给本地 fetch） */
export async function proxyToCore(request: Request): Promise<Response> {
  await ensureService();
  const u = new URL(request.url);
  const method = request.method.toUpperCase();
  const headers = new Headers();
  for (const k of ['content-type', 'accept', 'range', 'if-range', 'accept-language']) {
    const v = request.headers.get(k);
    if (v) headers.set(k, v);
  }
  // 2026-12-24 接入审核：DSH 页面经代理转进核心的写请求，统一以「dsh」接入的身份带凭据（浏览器的自定义头不转发、也不让它接触 token）
  if (method !== 'GET' && method !== 'HEAD') {
    for (const [k, v] of Object.entries(accessHeaders('dsh'))) headers.set(k, v);
  }
  let body: ArrayBuffer | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    const ab = await request.arrayBuffer().catch(() => null);
    if (ab && ab.byteLength) body = ab;
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  }
  const res = await fetch(baseUrl() + u.pathname + u.search, { method, headers, body, redirect: 'manual' });
  const out = new Headers();
  res.headers.forEach((v, k) => {
    const lk = k.toLowerCase();
    if (lk === 'transfer-encoding' || lk === 'connection' || lk === 'keep-alive' || lk === 'content-encoding') return;
    out.set(k, v);
  });
  const noBody = method === 'HEAD' || [101, 204, 205, 304].includes(res.status);
  if (noBody) return new Response(null, { status: res.status, headers: out });
  // 2026-12-27：有限响应先整体读进内存再回，不再把 undici 的 res.body 流直接交给下游慢消费者。
  // 原因：DSH 宿主（Electron 内 Node 的 undici）在响应体被背压暂停（paused）时，若 Rust 核心已经写完并关连接，
  // 会在 Socket.onHttpSocketEnd → Parser.finish 触发 `assert(!this.paused)`，异常从 socket 回调抛出、业务 catch 不到，
  // DSH fail-loud 直接退出（nodejs/undici#5360；用户 0.4.5 + DSH 0.3.0-rc4 在放歌/修音拉 5MB 的 /audio 206 时复现）。
  // 只有 SSE（text/event-stream，无限流）继续透传；其余（audio/edit-audio/cover/img/asset/access/serve 等）缓冲后返回。
  const ctype = (res.headers.get('content-type') ?? '').toLowerCase();
  if (ctype.startsWith('text/event-stream')) return new Response(res.body, { status: res.status, headers: out });
  const buf = await res.arrayBuffer();
  return new Response(buf, { status: res.status, headers: out });
}
