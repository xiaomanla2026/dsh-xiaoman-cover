// src/backend.ts
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
var PORT = 17890;
var BASE = `http://127.0.0.1:${PORT}`;
var ALT_PORT_START = 17900;
var ALT_PORT_END = 17920;
var pluginRoot = (() => {
  let d = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(d, "package.json")) && (existsSync(join(d, "runtime")) || existsSync(join(d, "assets")))) return d;
    const p = dirname(d);
    if (p === d) break;
    d = p;
  }
  return resolve(dirname(fileURLToPath(import.meta.url)), "..");
})();
function realish(p) {
  const abs = resolve(p);
  try {
    return realpathSync.native(abs);
  } catch {
  }
  const tail = [];
  let cur = abs;
  for (; ; ) {
    const parent = dirname(cur);
    if (parent === cur) break;
    tail.unshift(basename(cur));
    if (existsSync(parent)) {
      try {
        return join(realpathSync.native(parent), ...tail);
      } catch {
        break;
      }
    }
    cur = parent;
  }
  return abs;
}
function norm(s) {
  const r = realish(s);
  return process.platform === "win32" ? r.toLowerCase() : r;
}
var dataDir = (() => {
  const exact = process.env.XIAOMAN_DATA_DIR || process.env.XIAOMAN_SING_HOME || process.env.DSH_SING_HOME;
  if (exact) return resolve(exact);
  const root = process.env.XIAOMAN_HOME || process.env.DSH_HOME || join(homedir(), ".dsh");
  return resolve(join(root, "dsh-xiaoman-cover"));
})();
var homeForCore = (() => {
  const dd = resolve(dataDir);
  if (basename(dd).toLowerCase() === "dsh-xiaoman-cover") return dirname(dd);
  return resolve(process.env.XIAOMAN_HOME || process.env.DSH_HOME || join(homedir(), ".dsh"));
})();
var LOG_HINT = "%LOCALAPPDATA%\\XiaomanSingData\\rust-shell.log";
function runtimeDir() {
  const env = process.env.XIAOMAN_SING_APP_DIR;
  if (env && existsSync(join(env, "plugin", "assets"))) return env;
  const bundled = join(pluginRoot, "runtime");
  if (existsSync(join(bundled, "plugin", "assets"))) return bundled;
  for (const cand of [
    resolve(pluginRoot, "..", "..", "rust-shell", "bundle-runtime"),
    resolve(pluginRoot, "..", "..", "..", "xiaoman-pitch-engine", "rust-shell", "bundle-runtime")
  ]) {
    if (existsSync(join(cand, "plugin", "assets"))) return cand;
  }
  return bundled;
}
function coreExe() {
  const env = process.env.XIAOMAN_RUST_EXE;
  if (env) return env;
  const rt = runtimeDir();
  const name = process.platform === "win32" ? "xiaoman-rust-shell.exe" : "xiaoman-rust-shell";
  for (const cand of [
    join(rt, name),
    join(pluginRoot, "runtime", name),
    resolve(runtimeDir(), "..", name),
    resolve(runtimeDir(), "..", "target", "release", name)
    // 开发机兜底
  ]) {
    if (existsSync(cand)) return cand;
  }
  return join(rt, name);
}
async function probeAlive(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/alive`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.ok === true ? j : null;
  } catch {
    return null;
  }
}
async function statusOn(port) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/dsh-xiaoman-cover/status`, { signal: AbortSignal.timeout(3e3) });
      if (r.ok) {
        const j = await r.json();
        if (j && typeof j.dataDir === "string") return j;
        return j && typeof j.dataDir === "string" ? j : null;
      }
    } catch {
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  return null;
}
var corePort = PORT;
var connected = false;
var quitToken = randomBytes(16).toString("hex");
var spawning = null;
function baseUrl() {
  return `http://127.0.0.1:${corePort}`;
}
async function ensureService() {
  if (connected && await probeAlive(corePort)) return;
  connected = false;
  if (!spawning) {
    spawning = (async () => {
      const a = await probeAlive(PORT);
      if (a && a.service === "xiaoman-sing") {
        if (typeof a.dataDir === "string" && norm(a.dataDir) === norm(dataDir)) {
          corePort = PORT;
          connected = true;
          return;
        }
      } else if (!a) {
        try {
          await startCore(PORT);
          return;
        } catch (e) {
          if (/数据目录/.test(String(e?.message ?? e))) throw e;
        }
      }
      await startOnAltPorts();
    })().finally(() => {
      spawning = null;
    });
  }
  await spawning;
}
async function startOnAltPorts() {
  let lastErr = null;
  for (let p = ALT_PORT_START; p <= ALT_PORT_END; p++) {
    if (await probeAlive(p)) continue;
    try {
      await startCore(p);
      return;
    } catch (e) {
      lastErr = e;
      const msg = String(e?.message ?? e);
      if (/数据目录/.test(msg)) throw e;
    }
  }
  throw new Error(
    `\u5C0F\u6EE1\u7684\u6B4C Rust \u6838\u5FC3\u6CA1\u8D77\u6765\uFF1A17890 \u88AB\u5176\u5B83\u670D\u52A1/\u5176\u5B83\u6570\u636E\u76EE\u5F55\u5360\u7528\uFF0C\u5907\u7528\u7AEF\u53E3 ${ALT_PORT_START}\u2013${ALT_PORT_END} \u4E5F\u90FD\u6CA1\u6709\u6210\u529F\u3002\u6700\u540E\u4E00\u6B21\u9519\u8BEF\uFF1A${lastErr ? String(lastErr?.message ?? lastErr) : "\u672A\u77E5"}\uFF1B\u65E5\u5FD7\u5728 ${LOG_HINT}`
  );
}
async function startCore(port) {
  const rt = runtimeDir();
  const exe = coreExe();
  if (!existsSync(join(rt, "plugin", "assets"))) {
    throw new Error(`\u5C0F\u6EE1\u7684\u6B4C Rust \u6838\u5FC3\u7F3A\u5C11\u8FD0\u884C\u65F6\u8D44\u6E90\u76EE\u5F55\uFF1A${rt}\uFF08\u7F3A plugin/assets\uFF09`);
  }
  if (!existsSync(exe)) {
    throw new Error(`\u627E\u4E0D\u5230\u5C0F\u6EE1\u7684\u6B4C Rust \u6838\u5FC3\uFF1A${exe}\uFF08\u63D2\u4EF6\u5305 runtime/ \u91CC\u5E94\u5E26 xiaoman-rust-shell\uFF1B\u5F00\u53D1\u65F6\u53EF\u7528 XIAOMAN_RUST_EXE \u6307\u5B9A\uFF09`);
  }
  const child = spawn(exe, ["--headless"], {
    // Batch 33：告诉 headless 自己的宿主 pid，宿主（DSH）退出后它自己退出；
    // Batch 45：XIAOMAN_DATA_DIR 精确数据目录 + XIAOMAN_PORT 指定端口（与另一个数据目录的桌面版共存）。
    env: {
      ...process.env,
      XIAOMAN_SING_APP_DIR: rt,
      XIAOMAN_HOME: homeForCore,
      XIAOMAN_DATA_DIR: dataDir,
      XIAOMAN_PORT: String(port),
      XIAOMAN_HEADLESS_PARENT_PID: String(process.pid),
      XIAOMAN_QUIT_TOKEN: quitToken
    },
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  let exitCode = null;
  let spawnErr = "";
  child.on("error", (e) => {
    spawnErr = e.message;
    console.warn("[dsh-xiaoman-cover] \u62C9\u8D77 Rust \u6838\u5FC3\u5931\u8D25\uFF1A" + e.message);
  });
  child.on("exit", (c) => {
    exitCode = c ?? -1;
  });
  child.unref();
  const deadline = Date.now() + 25e3;
  for (; ; ) {
    const a = await probeAlive(port);
    if (a && a.service === "xiaoman-sing") {
      const st = await statusOn(port);
      if (!st || typeof st.dataDir !== "string") {
        throw new Error(`\u5C0F\u6EE1\u7684\u6B4C\u670D\u52A1\uFF08\u7AEF\u53E3 ${port}\uFF09\u6CA1\u6709\u62A5\u544A\u6570\u636E\u76EE\u5F55\uFF0C\u65E0\u6CD5\u786E\u8BA4\u662F\u4E0D\u662F\u5F53\u524D DSH \u7684\u5E93\uFF08${dataDir}\uFF09\uFF1B\u53EF\u80FD\u7248\u672C\u592A\u65E7`);
      }
      if (norm(st.dataDir) !== norm(dataDir)) {
        throw new Error(`\u5C0F\u6EE1\u7684\u6B4C\u670D\u52A1\uFF08\u7AEF\u53E3 ${port}\uFF09\u7684\u6570\u636E\u76EE\u5F55\uFF08${st.dataDir}\uFF09\u4E0E\u5F53\u524D DSH \u7684\uFF08${dataDir}\uFF09\u4E0D\u4E00\u81F4`);
      }
      corePort = port;
      connected = true;
      return;
    }
    if (exitCode !== null) {
      throw new Error(`\u5C0F\u6EE1\u7684\u6B4C Rust \u6838\u5FC3\uFF08\u7AEF\u53E3 ${port}\uFF09\u542F\u52A8\u540E\u7ACB\u5373\u9000\u51FA\uFF08code=${exitCode}${spawnErr ? "\uFF0C" + spawnErr : ""}\uFF09\uFF1B\u65E5\u5FD7\u5728 ${LOG_HINT}`);
    }
    if (Date.now() > deadline) {
      throw new Error(`\u5C0F\u6EE1\u7684\u6B4C Rust \u6838\u5FC3\u6CA1\u6709\u5728 25 \u79D2\u5185\u5C31\u7EEA\uFF08\u7AEF\u53E3 ${port}\uFF09\uFF1B\u65E5\u5FD7\u5728 ${LOG_HINT}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}
function accessHeaders(via = "dsh") {
  try {
    const j = JSON.parse(readFileSync(join(dataDir, "access.json"), "utf8"));
    const c = (j.clients || []).find((x) => x && x.id === via && typeof x.token === "string" && x.token);
    if (c) return { "x-xiaoman-client": String(c.id), "x-xiaoman-token": c.token };
  } catch {
  }
  return {};
}
function errCode(e) {
  let x = e;
  for (let i = 0; i < 5 && x; i++) {
    if (x.code) return String(x.code);
    x = x.cause;
  }
  return "";
}
async function svcJson(path, opts = {}) {
  const method = (opts.method ?? (opts.body !== void 0 ? "POST" : "GET")).toUpperCase();
  await ensureService();
  const run = () => fetch(baseUrl() + path, {
    method,
    headers: method === "GET" || method === "HEAD" ? void 0 : { "content-type": "application/json", ...accessHeaders(opts.via ?? "dsh") },
    body: opts.body !== void 0 ? JSON.stringify(opts.body) : void 0,
    signal: AbortSignal.timeout(15 * 6e4)
  });
  let res;
  try {
    res = await run();
  } catch (e) {
    const idempotent = method === "GET" || method === "HEAD";
    const code = errCode(e);
    const isTimeout = e?.name === "TimeoutError" || /timeout|aborted/i.test(String(e?.message ?? ""));
    if (idempotent || code === "ECONNREFUSED" && !isTimeout) {
      connected = false;
      await ensureService();
      res = await run();
    } else {
      throw new Error(`\u8BF7\u6C42\u6CA1\u6709\u6210\u529F\uFF08${isTimeout ? "\u8D85\u65F6" : e?.message || code || "\u7F51\u7EDC\u9519\u8BEF"}\uFF09\uFF1B\u52A8\u4F5C\u53EF\u80FD\u5DF2\u6267\u884C\u4E5F\u53EF\u80FD\u6CA1\u6709\uFF0C\u8BF7\u5148\u770B\u4EFB\u52A1/\u64AD\u653E\u72B6\u6001\u518D\u51B3\u5B9A\u662F\u5426\u91CD\u8BD5`);
    }
  }
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`\u5C0F\u6EE1\u7684\u6B4C\u670D\u52A1\u8FD4\u56DE\u4E86\u975E JSON\uFF08HTTP ${res.status}\uFF09\uFF1A${text.slice(0, 160)}`);
  }
  if (!res.ok) {
    throw new Error(typeof data?.error === "string" && data.error ? data.error : `HTTP ${res.status}`);
  }
  return data;
}
async function proxyToCore(request) {
  await ensureService();
  const u = new URL(request.url);
  const method = request.method.toUpperCase();
  const headers = new Headers();
  for (const k of ["content-type", "accept", "range", "if-range", "accept-language"]) {
    const v = request.headers.get(k);
    if (v) headers.set(k, v);
  }
  if (method !== "GET" && method !== "HEAD") {
    for (const [k, v] of Object.entries(accessHeaders("dsh"))) headers.set(k, v);
  }
  let body;
  if (method !== "GET" && method !== "HEAD") {
    const ab = await request.arrayBuffer().catch(() => null);
    if (ab && ab.byteLength) body = ab;
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }
  const res = await fetch(baseUrl() + u.pathname + u.search, { method, headers, body, redirect: "manual" });
  const out = new Headers();
  res.headers.forEach((v, k) => {
    const lk = k.toLowerCase();
    if (lk === "transfer-encoding" || lk === "connection" || lk === "keep-alive" || lk === "content-encoding") return;
    out.set(k, v);
  });
  const noBody = method === "HEAD" || [101, 204, 205, 304].includes(res.status);
  if (noBody) return new Response(null, { status: res.status, headers: out });
  const ctype = (res.headers.get("content-type") ?? "").toLowerCase();
  if (ctype.startsWith("text/event-stream")) return new Response(res.body, { status: res.status, headers: out });
  const buf = await res.arrayBuffer();
  return new Response(buf, { status: res.status, headers: out });
}

export {
  dataDir,
  svcJson,
  proxyToCore
};
//# sourceMappingURL=chunk-PMQQKT5I.js.map
