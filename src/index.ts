/**
 * 2026-12-23 Batch 32：DSH 薄插件宿主端（Rust 核心 + 薄 JS）。
 *
 * 这里不再有任何学歌/修音/训练/设置编排——那 8000+ 行 TS 已退役（旧源码留在 src/legacy-full/ 备查）。
 * 只做两件事：
 *   1. 把 `/api/dsh-xiaoman-cover/*` 的请求原样代理给本机 Rust 核心（127.0.0.1:17890；按需拉起/复用）；
 *   2. 给下游插件（QQ 点歌等）保留 `dsh-xiaoman-cover` / `dsh-xiaoman-sing` capsule 接口（内部改走 Rust HTTP）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir, proxyToCore, svcJson } from './backend';

export const name = 'dsh-xiaoman-cover';
/** 0.2.2 及以前宿主原生提供 connection；0.2.3+ 由 dsh-connection-bridge 基于 webServer 补回来 */
export const inject = ['connection'];

interface WsRegisterOpts {
  kind: 'exact' | 'prefix';
  auth: 'required' | 'none';
  path: string;
  handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, peer?: { principal?: { kind?: string } }) => Promise<void> | void;
}
interface WsService { register(opts: WsRegisterOpts): () => void }
interface HostConnection { fetch?: { register(opts: { path: string; methods: string[]; requestBody?: string; fetch: (request: Request) => Promise<Response> | Response }): () => void } }
interface HostContext {
  effect(effect: () => () => void, label?: string): unknown;
  get(name: string): unknown;
  provide(name: string, value: unknown): unknown;
}

const UNAUTH = '仅允许本机 DSH 页面访问';

/** 全部代理路径（旧 61 条 + Rust 新增的 voice-profile / voice-range）；methods 与旧插件一致 */
const ROUTES: Array<[string, string[]]> = [
  ['status', ['GET']], ['library', ['GET']], ['song', ['GET']], ['audio', ['GET']], ['cover', ['GET']],
  ['settings', ['GET', 'POST']], ['studio', ['GET']], ['jobs', ['GET']], ['learn', ['POST']], ['rerun', ['POST']],
  ['cancel', ['POST']], ['job-remove', ['POST']], ['player', ['POST']], ['cache', ['GET']], ['cache-clear', ['POST']], ['cache-tidy', ['POST']],
  ['edit', ['GET']], ['edit-spec', ['GET']], ['edit-audio', ['GET']], ['edit-phrase', ['POST']], ['edit-save', ['POST']], ['edit-auto', ['POST']],
  ['asset', ['GET']], ['telemetry', ['GET', 'POST']], ['tour', ['POST']], ['img', ['GET']], ['search', ['POST']], ['browse', ['GET']],
  ['update', ['GET']], ['lyrics-fill', ['POST']], ['lyrics-match', ['POST']], ['local-scan', ['POST']], ['local-audio', ['GET']], ['local-lyrics', ['POST']],
  ['song-delete', ['POST']], ['song-slim', ['POST']], ['song-import', ['POST']], ['open-dir', ['POST']], ['open-song-dir', ['POST']],
  ['reveal', ['POST']], ['export', ['POST']], ['two-track', ['POST']], ['two-track-status', ['GET']],
  ['voice-check', ['POST']], ['voice-import', ['POST']], ['voice-use', ['POST']], ['voice-remove', ['POST']], ['voice-rename', ['POST']], ['voice-sync', ['POST']], ['voice-download', ['POST']],
  ['voice-profile', ['GET']], ['voice-range', ['POST']], ['svc-model', ['POST']],
  ['prepare', ['POST']], ['pretrain', ['GET']], ['pretrain-download', ['POST']], ['recipe', ['POST']], ['model', ['POST']], ['import', ['POST']],
  ['dataset', ['GET']], ['dataset-start', ['POST']], ['dataset-stop', ['POST']], ['train', ['GET']], ['train-start', ['POST']], ['train-stop', ['POST']],
  // 2026-12-23 Batch 48：Rust 的 SSE 路由 /api/events（原来漏在代理表外，经 DSH 的 /api/dsh-xiaoman-cover/events 会 404）。
  ['events', ['GET']],
  // 2026-12-24 接入审核：DSH 里的「小满的歌」页面也要能看接入名单/调用记录、点允许（之前漏在代理表外 → DSH 页面里 404 "not found"）
  ['access', ['GET']], ['access/ui', ['GET']], ['access/log', ['GET']], ['access/set', ['POST']], ['access/serve', ['POST']],
];

function readSettingsJson(): any {
  try {
    return JSON.parse(readFileSync(join(dataDir, 'settings.json'), 'utf-8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}
function libraryDirs(): string[] {
  const s = readSettingsJson();
  const out: string[] = [];
  const sd = typeof s.songsDir === 'string' && s.songsDir.trim() ? s.songsDir.trim() : join(dataDir, 'songs');
  out.push(sd);
  if (Array.isArray(s.libraries)) for (const x of s.libraries) if (typeof x === 'string' && x.trim()) out.push(x.trim());
  return out;
}
function findInLibrary(id: string, names: string[]): string | null {
  for (const dir of libraryDirs()) {
    for (const name of names) {
      const p = join(dir, id, name);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

export function apply(ctx: HostContext): void {
  // 2026-12-23 Batch 45：不再随插件加载预热 Rust 核心——DSH 一启动就占 17890 会害得桌面版串库/被拒。
  // 只有首次实际请求/工具调用时才 ensureService()（svcJson/proxyToCore 内部都会调）。capsule.ready 保留为已解决 Promise。
  const ready = Promise.resolve();

  const capsule = {
    ready,
    async search(query: string) {
      const r = await svcJson<{ hits?: unknown[] }>('/api/dsh-xiaoman-cover/search', { body: { q: String(query ?? '') } });
      return r?.hits ?? [];
    },
    async learn(req: Record<string, unknown>) {
      // 2026-12-24 接入审核：QQ 层转发的任务以「qq」接入的凭据发出，其它（DSH 聊天自己点歌）用「dsh」
      const via = String((req as any)?.origin?.via || '') === 'qq' ? 'qq' as const : 'dsh' as const;
      const r = await svcJson<{ job?: unknown }>('/api/dsh-xiaoman-cover/learn', { body: req, via });
      return r?.job ?? null;
    },
    async cancel(id: string) {
      const r = await svcJson<{ ok?: boolean }>('/api/dsh-xiaoman-cover/cancel', { body: { id: String(id ?? '') } });
      return !!r?.ok;
    },
    async jobs() {
      return await svcJson('/api/dsh-xiaoman-cover/jobs');
    },
    async songFile(id: string) {
      return findInLibrary(id, ['mix.flac', 'mix.mp3', 'mix.wav']);
    },
    async originalFile(id: string) {
      return findInLibrary(id, ['original.flac', 'original.mp3', 'original.m4a', 'original.wav', 'original.aac', 'original.ogg']);
    },
    async songs() {
      const r = await svcJson<{ songs?: unknown[] }>('/api/dsh-xiaoman-cover/library');
      return r?.songs ?? [];
    },
    /** 给 QQ 点歌等下游插件读当前生效参数（与 /studio 同源） */
    async params() {
      const s = await svcJson<any>('/api/dsh-xiaoman-cover/studio');
      const rawSteps = s?.recipe?.use?.steps ?? s?.recipe?.steps ?? [];
      const steps = (Array.isArray(rawSteps) ? rawSteps : [])
        .map((x: any) => (typeof x === 'string' ? x : x?.id || ''))
        .filter(Boolean);
      const v = (s?.voices ?? []).find((x: any) => x.id === s?.voice);
      return {
        ready: !!s?.ready,
        preparing: !!s?.preparing,
        recipe: { id: s?.recipe?.id ?? '', name: s?.recipe?.name ?? '', steps },
        harmonyMix: s?.harmonyMix,
        accompanimentMix: s?.accompanimentMix,
        pitchEngine: s?.pitchEngine,
        separatorEngine: s?.separatorEngine,
        lyricsEngine: s?.lyricsEngine,
        voice: s?.voice ?? null,
        voiceName: v?.name ?? null,
        outputFormat: 'flac' as const,
      };
    },
  };
  ctx.provide('dsh-xiaoman-cover', capsule);
  // 兼容旧名：老版本 QQ 点歌插件用 ctx.get('dsh-xiaoman-sing') 找主插件
  try { ctx.provide('dsh-xiaoman-sing', capsule); } catch { /* 旧名被占了就算了 */ }

  const hostConn = ctx.get('connection') as HostConnection | undefined;
  const webServer = ctx.get('webServer') as WsService | undefined;

  const route = (path: string, methods: string[]) => {
    const proxy = async (request: Request): Promise<Response> => {
      try {
        return await proxyToCore(request);
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: (err as Error).message }), {
          status: 502, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        });
      }
    };
    // 0.2.2 及以前：connection.fetch.register（Fetch 风格）
    if (hostConn?.fetch && typeof hostConn.fetch.register === 'function') {
      return ctx.effect(() => hostConn!.fetch!.register({
        path, methods, requestBody: 'buffered',
        fetch: async (request) => proxy(request),
      }), `dsh-xiaoman-cover ${path}`);
    }
    // 0.2.3 起：webServer.register（Node http 风格），准入由宿主 auth:'required' + peer.principal 负责
    if (webServer && typeof webServer.register === 'function') {
      return ctx.effect(() => webServer.register({
        kind: 'exact', auth: 'required', path,
        handler: async (nreq, nres, peer) => {
          try {
            if (peer?.principal?.kind !== 'owner') {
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
            const limit = 4_000_000;
            const declared = Number(nreq.headers['content-length'] ?? 0);
            if (Number.isFinite(declared) && declared > limit) {
              nres.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
              nres.end(JSON.stringify({ ok: false, error: '请求太大了（超过上限 ' + Math.round(limit / 1e6) + 'MB）' }));
              return;
            }
            const chunks: Buffer[] = [];
            let received = 0;
            for await (const chunk of nreq) {
              received += chunk.length;
              if (received > limit) {
                nres.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
                nres.end(JSON.stringify({ ok: false, error: '请求太大了（超过上限 ' + Math.round(limit / 1e6) + 'MB）' }));
                return;
              }
              chunks.push(Buffer.from(chunk));
            }
            const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
            const hostHeader = nreq.headers.host ?? '127.0.0.1';
            const origin = `http://${hostHeader}`;
            const request = new Request(`${origin}${nreq.url || path}`, {
              method,
              headers: Object.fromEntries(Object.entries(nreq.headers).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
              body: body && method !== 'GET' && method !== 'HEAD' ? body : undefined,
            });
            const response = await proxy(request);
            const headers: Record<string, string> = {};
            response.headers.forEach((value, key) => { headers[key] = value; });
            nres.writeHead(response.status, headers);
            if (!response.body) { nres.end(); return; }
            const reader = response.body.getReader();
            // 2026-12-23 Batch 48：客户端中途断开（换歌/取消音频流/SSE 关页）→ 取消上游 reader，别让 Rust 继续读完整段；监听器在结束时都摘掉。
            let closed = false;
            const onClose = () => { closed = true; try { void reader.cancel(); } catch { /* ignore */ } };
            nres.once('close', onClose);
            try {
              for (;;) {
                if (closed) break;
                const { done, value } = await reader.read();
                if (done || closed) break;
                if (value && value.byteLength) {
                  if (!nres.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength))) {
                    await new Promise<void>((resolve) => {
                      const doneWait = () => { nres.off('drain', doneWait); nres.off('close', doneWait); resolve(); };
                      nres.once('drain', doneWait); nres.once('close', doneWait);
                    });
                  }
                }
              }
            } catch (err) {
              try { await reader.cancel(); } catch { /* ignore */ }
              try { nres.destroy(err as Error); } catch { /* ignore */ }
              return;
            } finally {
              nres.off('close', onClose);
            }
            nres.end();
          } catch (err) {
            try {
              nres.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
              nres.end(JSON.stringify({ ok: false, error: (err as Error).message }));
            } catch { /* 头已发就断掉 */ }
          }
        },
      }), `dsh-xiaoman-cover ${path}`);
    }
    console.warn(`[dsh-xiaoman-cover] 宿主没有 connection/webServer 服务，路由 ${path} 未注册`);
    return () => {};
  };

  for (const [n, methods] of ROUTES) route('/api/dsh-xiaoman-cover/' + n, methods);
}
