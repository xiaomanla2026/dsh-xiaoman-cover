import {
  dataDir,
  proxyToCore,
  svcJson
} from "./chunks/chunk-SQDURVES.js";

// src/index.ts
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
var name = "dsh-xiaoman-cover";
var inject = ["connection"];
var UNAUTH = "\u4EC5\u5141\u8BB8\u672C\u673A DSH \u9875\u9762\u8BBF\u95EE";
var ROUTES = [
  ["status", ["GET"]],
  ["library", ["GET"]],
  ["song", ["GET"]],
  ["audio", ["GET"]],
  ["cover", ["GET"]],
  ["settings", ["GET", "POST"]],
  ["studio", ["GET"]],
  ["jobs", ["GET"]],
  ["learn", ["POST"]],
  ["rerun", ["POST"]],
  ["cancel", ["POST"]],
  ["job-remove", ["POST"]],
  ["player", ["POST"]],
  ["cache", ["GET"]],
  ["cache-clear", ["POST"]],
  ["cache-tidy", ["POST"]],
  ["edit", ["GET"]],
  ["edit-spec", ["GET"]],
  ["edit-audio", ["GET"]],
  ["edit-phrase", ["POST"]],
  ["edit-save", ["POST"]],
  ["edit-auto", ["POST"]],
  ["asset", ["GET"]],
  ["telemetry", ["GET", "POST"]],
  ["tour", ["POST"]],
  ["img", ["GET"]],
  ["search", ["POST"]],
  ["browse", ["GET"]],
  ["update", ["GET"]],
  ["lyrics-fill", ["POST"]],
  ["lyrics-match", ["POST"]],
  ["local-scan", ["POST"]],
  ["local-audio", ["GET"]],
  ["local-lyrics", ["POST"]],
  ["song-delete", ["POST"]],
  ["song-slim", ["POST"]],
  ["song-import", ["POST"]],
  ["open-dir", ["POST"]],
  ["open-song-dir", ["POST"]],
  ["reveal", ["POST"]],
  ["export", ["POST"]],
  ["two-track", ["POST"]],
  ["two-track-status", ["GET"]],
  ["voice-check", ["POST"]],
  ["voice-import", ["POST"]],
  ["voice-use", ["POST"]],
  ["voice-remove", ["POST"]],
  ["voice-rename", ["POST"]],
  ["voice-sync", ["POST"]],
  ["voice-download", ["POST"]],
  ["voice-profile", ["GET"]],
  ["voice-range", ["POST"]],
  ["svc-model", ["POST"]],
  ["prepare", ["POST"]],
  ["pretrain", ["GET"]],
  ["pretrain-download", ["POST"]],
  ["recipe", ["POST"]],
  ["model", ["POST"]],
  ["import", ["POST"]],
  ["dataset", ["GET"]],
  ["dataset-start", ["POST"]],
  ["dataset-stop", ["POST"]],
  ["train", ["GET"]],
  ["train-start", ["POST"]],
  ["train-stop", ["POST"]],
  // 2026-12-23 Batch 48：Rust 的 SSE 路由 /api/events（原来漏在代理表外，经 DSH 的 /api/dsh-xiaoman-cover/events 会 404）。
  ["events", ["GET"]],
  // 2026-12-24 接入审核：DSH 里的「小满的歌」页面也要能看接入名单/调用记录、点允许（之前漏在代理表外 → DSH 页面里 404 "not found"）
  ["access", ["GET"]],
  ["access/ui", ["GET"]],
  ["access/log", ["GET"]],
  ["access/set", ["POST"]],
  ["access/serve", ["POST"]]
];
function readSettingsJson() {
  try {
    return JSON.parse(readFileSync(join(dataDir, "settings.json"), "utf-8").replace(/^\uFEFF/, ""));
  } catch {
    return {};
  }
}
function libraryDirs() {
  const s = readSettingsJson();
  const out = [];
  const sd = typeof s.songsDir === "string" && s.songsDir.trim() ? s.songsDir.trim() : join(dataDir, "songs");
  out.push(sd);
  if (Array.isArray(s.libraries)) {
    for (const x of s.libraries) if (typeof x === "string" && x.trim()) out.push(x.trim());
  }
  return out;
}
function findInLibrary(id, names) {
  for (const dir of libraryDirs()) {
    for (const name2 of names) {
      const p = join(dir, id, name2);
      if (existsSync(p)) return p;
    }
  }
  return null;
}
function apply(ctx) {
  const ready = Promise.resolve();
  const capsule = {
    ready,
    async search(query) {
      const r = await svcJson("/api/dsh-xiaoman-cover/search", { body: { q: String(query ?? "") } });
      return r?.hits ?? [];
    },
    async learn(req) {
      const via = String(req?.origin?.via || "") === "qq" ? "qq" : "dsh";
      const r = await svcJson("/api/dsh-xiaoman-cover/learn", { body: req, via });
      return r?.job ?? null;
    },
    async cancel(id) {
      const r = await svcJson("/api/dsh-xiaoman-cover/cancel", { body: { id: String(id ?? "") } });
      return !!r?.ok;
    },
    async jobs() {
      return await svcJson("/api/dsh-xiaoman-cover/jobs");
    },
    async songFile(id) {
      return findInLibrary(id, ["mix.flac", "mix.mp3", "mix.wav"]);
    },
    async originalFile(id) {
      return findInLibrary(id, ["original.flac", "original.mp3", "original.m4a", "original.wav", "original.aac", "original.ogg"]);
    },
    async songs() {
      const r = await svcJson("/api/dsh-xiaoman-cover/library");
      return r?.songs ?? [];
    },
    /** 给 QQ 点歌等下游插件读当前生效参数（与 /studio 同源） */
    async params() {
      const s = await svcJson("/api/dsh-xiaoman-cover/studio");
      const rawSteps = s?.recipe?.use?.steps ?? s?.recipe?.steps ?? [];
      const steps = (Array.isArray(rawSteps) ? rawSteps : []).map((x) => typeof x === "string" ? x : x?.id || "").filter(Boolean);
      const v = (s?.voices ?? []).find((x) => x.id === s?.voice);
      return {
        ready: !!s?.ready,
        preparing: !!s?.preparing,
        recipe: { id: s?.recipe?.id ?? "", name: s?.recipe?.name ?? "", steps },
        harmonyMix: s?.harmonyMix,
        accompanimentMix: s?.accompanimentMix,
        pitchEngine: s?.pitchEngine,
        separatorEngine: s?.separatorEngine,
        lyricsEngine: s?.lyricsEngine,
        voice: s?.voice ?? null,
        voiceName: v?.name ?? null,
        outputFormat: "flac"
      };
    }
  };
  ctx.provide("dsh-xiaoman-cover", capsule);
  try {
    ctx.provide("dsh-xiaoman-sing", capsule);
  } catch {
  }
  const hostConn = ctx.get("connection");
  const webServer = ctx.get("webServer");
  const route = (path, methods) => {
    const proxy = async (request) => {
      try {
        return await proxyToCore(request);
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: err.message }), {
          status: 502,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
        });
      }
    };
    if (hostConn?.fetch && typeof hostConn.fetch.register === "function") {
      return ctx.effect(() => hostConn.fetch.register({
        path,
        methods,
        requestBody: "buffered",
        fetch: async (request) => proxy(request)
      }), `dsh-xiaoman-cover ${path}`);
    }
    if (webServer && typeof webServer.register === "function") {
      return ctx.effect(() => webServer.register({
        kind: "exact",
        auth: "required",
        path,
        handler: async (nreq, nres, peer) => {
          try {
            if (peer?.principal?.kind !== "owner") {
              nres.writeHead(403, { "content-type": "application/json" });
              nres.end(JSON.stringify({ ok: false, error: UNAUTH }));
              return;
            }
            const method = (nreq.method ?? "GET").toUpperCase();
            if (!methods.map((m) => m.toUpperCase()).includes(method)) {
              nres.writeHead(405);
              nres.end();
              return;
            }
            const limit = 4e6;
            const declared = Number(nreq.headers["content-length"] ?? 0);
            if (Number.isFinite(declared) && declared > limit) {
              nres.writeHead(413, { "content-type": "application/json; charset=utf-8" });
              nres.end(JSON.stringify({ ok: false, error: "\u8BF7\u6C42\u592A\u5927\u4E86\uFF08\u8D85\u8FC7\u4E0A\u9650 " + Math.round(limit / 1e6) + "MB\uFF09" }));
              return;
            }
            const chunks = [];
            let received = 0;
            for await (const chunk of nreq) {
              received += chunk.length;
              if (received > limit) {
                nres.writeHead(413, { "content-type": "application/json; charset=utf-8" });
                nres.end(JSON.stringify({ ok: false, error: "\u8BF7\u6C42\u592A\u5927\u4E86\uFF08\u8D85\u8FC7\u4E0A\u9650 " + Math.round(limit / 1e6) + "MB\uFF09" }));
                return;
              }
              chunks.push(Buffer.from(chunk));
            }
            const body = chunks.length > 0 ? Buffer.concat(chunks) : void 0;
            const hostHeader = nreq.headers.host ?? "127.0.0.1";
            const origin = `http://${hostHeader}`;
            const request = new Request(`${origin}${nreq.url || path}`, {
              method,
              headers: Object.fromEntries(Object.entries(nreq.headers).filter(([, v]) => typeof v === "string")),
              body: body && method !== "GET" && method !== "HEAD" ? body : void 0
            });
            const response = await proxy(request);
            const headers = {};
            response.headers.forEach((value, key) => {
              headers[key] = value;
            });
            nres.writeHead(response.status, headers);
            if (!response.body) {
              nres.end();
              return;
            }
            const reader = response.body.getReader();
            let closed = false;
            const onClose = () => {
              closed = true;
              try {
                void reader.cancel();
              } catch {
              }
            };
            nres.once("close", onClose);
            try {
              for (; ; ) {
                if (closed) break;
                const { done, value } = await reader.read();
                if (done || closed) break;
                if (value && value.byteLength) {
                  if (!nres.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength))) {
                    await new Promise((resolve) => {
                      const doneWait = () => {
                        nres.off("drain", doneWait);
                        nres.off("close", doneWait);
                        resolve();
                      };
                      nres.once("drain", doneWait);
                      nres.once("close", doneWait);
                    });
                  }
                }
              }
            } catch (err) {
              try {
                await reader.cancel();
              } catch {
              }
              try {
                nres.destroy(err);
              } catch {
              }
              return;
            } finally {
              nres.off("close", onClose);
            }
            nres.end();
          } catch (err) {
            try {
              nres.writeHead(502, { "content-type": "application/json; charset=utf-8" });
              nres.end(JSON.stringify({ ok: false, error: err.message }));
            } catch {
            }
          }
        }
      }), `dsh-xiaoman-cover ${path}`);
    }
    console.warn(`[dsh-xiaoman-cover] \u5BBF\u4E3B\u6CA1\u6709 connection/webServer \u670D\u52A1\uFF0C\u8DEF\u7531 ${path} \u672A\u6CE8\u518C`);
    return () => {
    };
  };
  for (const [n, methods] of ROUTES) route("/api/dsh-xiaoman-cover/" + n, methods);
}
export {
  apply,
  inject,
  name
};
//# sourceMappingURL=index.js.map
