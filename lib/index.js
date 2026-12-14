import {
  Bili,
  compose,
  guessTitle,
  parseVideoRef,
  pushCommand,
  runtime,
  setStarted
} from "./chunks/chunk-SBTM5DU5.js";

// src/index.ts
import { createReadStream as createReadStream3, createWriteStream as createWriteStream6, existsSync as existsSync8, readFileSync as readFileSync6, readdirSync as readdirSync4, statSync as statSync4 } from "node:fs";
import { spawn as spawn7 } from "node:child_process";
import { copyFile as copyFile5, link as link4, mkdir as mkdir6, readdir as readdir5, readFile as readFile8, rename as rename4, rm as rm3, stat as stat6, writeFile as writeFile7 } from "node:fs/promises";
import { homedir } from "node:os";
import { basename as basename4, dirname as dirname2, join as join14, resolve as resolve4, sep as sep2 } from "node:path";
import { Readable as Readable3 } from "node:stream";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// src/youtube.ts
import { spawn } from "node:child_process";
import { join } from "node:path";
function run(exe, args, opts = {}) {
  return new Promise((resolve5) => {
    const p = spawn(exe, args, { cwd: opts.cwd, windowsHide: true });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => {
      out += String(d);
    });
    p.stderr.on("data", (d) => {
      err += String(d);
    });
    p.on("close", (code) => resolve5({ code: code ?? -1, out, err }));
    p.on("error", (e) => resolve5({ code: -1, out: "", err: String(e.message) }));
  });
}
async function searchYoutube(python, query, n = 6) {
  const r = await run(python, ["-m", "yt_dlp", "--flat-playlist", "--dump-single-json", "--no-warnings", "ytsearch" + n + ":" + query]);
  if (r.code !== 0) {
    const err = (r.err || "").slice(-400);
    if (/No module named '?yt_dlp'?/i.test(err)) throw new Error("\u5B66\u6B4C\u73AF\u5883\u91CC\u6CA1\u6709 yt-dlp\uFF08YouTube \u641C\u7D22\u7EC4\u4EF6\uFF09\u3002\u6253\u5F00\u8BBE\u7F6E \u2192 \u4E00\u952E\u51C6\u5907\uFF0C\u5B83\u4F1A\u8865\u88C5\uFF1B\u6216\u5148\u6539\u7528\u300CB \u7AD9\u627E\u300D\u3002");
    if (/URL open error|timed out|getaddrinfo|Name or service not known|Connection refused|Unable to download|proxy/i.test(err)) throw new Error("\u8FDE\u4E0D\u4E0A YouTube\u3002\u56FD\u5185\u7F51\u7EDC\u8BBF\u95EE YouTube \u9700\u8981\u4EE3\u7406\uFF1A\u8BF7\u5148\u5F00\u4EE3\u7406\u518D\u641C\uFF0C\u6216\u6539\u7528\u300CB \u7AD9\u627E\u300D\u3002");
    throw new Error("YouTube \u641C\u7D22\u5931\u8D25\uFF1A" + err.slice(-200));
  }
  const j = JSON.parse(r.out);
  return (j.entries ?? []).map((e) => ({
    id: String(e.id ?? ""),
    title: String(e.title ?? ""),
    duration: typeof e.duration === "number" ? e.duration : void 0,
    url: "https://www.youtube.com/watch?v=" + String(e.id ?? ""),
    thumbs: Array.isArray(e.thumbnails) ? e.thumbnails.map((t) => String(t.url ?? "")).filter(Boolean) : []
  })).filter((h) => h.id);
}
async function downloadYoutube(python, id, outDir, name2 = "source") {
  const out = join(outDir, name2 + ".%(ext)s");
  const r = await run(python, [
    "-m",
    "yt_dlp",
    "--no-warnings",
    "-f",
    "bestaudio/best",
    "-x",
    "--audio-format",
    "wav",
    "--audio-quality",
    "0",
    "--postprocessor-args",
    "-ar 44100 -ac 2",
    "-o",
    out,
    "https://www.youtube.com/watch?v=" + id
  ]);
  if (r.code !== 0) throw new Error("YouTube \u4E0B\u8F7D\u5931\u8D25\uFF1A" + (r.err || "").slice(-300));
  return join(outDir, name2 + ".wav");
}

// src/covers.ts
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join as join2 } from "node:path";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
var RETRY_MS = 60 * 60 * 1e3;
var Covers = class {
  constructor(dir) {
    this.dir = dir;
  }
  dir;
  inflight = /* @__PURE__ */ new Map();
  failedAt = /* @__PURE__ */ new Map();
  /** at most 3 lookups at once, so a library suddenly scrolling out hundreds of covers doesn't hammer the Bilibili API */
  running = 0;
  waiting = [];
  async slot(job) {
    if (this.running >= 3) await new Promise((resolve5) => this.waiting.push(resolve5));
    this.running++;
    try {
      return await job();
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }
  async get(bvid) {
    const file2 = join2(this.dir, `${bvid}.jpg`);
    const cached = await readFile(file2).catch(() => null);
    if (cached) return cached;
    if (Date.now() - (this.failedAt.get(bvid) ?? 0) < RETRY_MS) return null;
    let job = this.inflight.get(bvid);
    if (!job) {
      job = this.slot(() => this.fetchCover(bvid, file2)).finally(() => this.inflight.delete(bvid));
      this.inflight.set(bvid, job);
    }
    return job;
  }
  /** Locally learned songs have no Bilibili cover: search the web by title + artist for an album cover (QQ Music first, NetEase Cloud Music as fallback). */
  async search(title, artist, durationSec) {
    const q = [title, artist].map((s) => (s ?? "").trim()).filter(Boolean).join(" ");
    if (!q) return null;
    return await this.fetchQqCover(q, title, artist, durationSec).catch(() => null) ?? await this.fetchNeteaseCover(q, title, artist, durationSec).catch(() => null);
  }
  /** 同一个歌名有好几个版本时，用时长相认（±3 秒）：我们自己的歌有准确时长，比只看标题可靠得多 */
  sameDuration(a, b) {
    if (typeof b !== "number" || !(b > 0) || !(a > 0)) return true;
    return Math.abs(a - b) <= Math.max(5, b * 0.02);
  }
  /** does the search result match the wanted song: titles contain each other, and if there is an artist it must match too (so we don't take someone else's cover when the search misses). */
  isSameSong(name2, singer, title, artist) {
    const norm = (s) => (s ?? "").replace(/[\s\-_·.,，。!！?？'"“”‘’()（）\[\]【】]/g, "").toLowerCase();
    const n = norm(name2);
    const t = norm(title);
    if (!n || !t) return false;
    if (/伴奏|纯音乐|instrumental|karaoke|off\s*vocal/i.test(name2)) return false;
    if (!(n === t || n.includes(t) && t.length >= 3 || t.includes(n) && n.length >= 4)) return false;
    if (!artist) return true;
    const sg = norm(singer);
    const a = norm(artist);
    return !sg || sg.includes(a) || a.includes(sg);
  }
  async fetchQqCover(q, title, artist, durationSec) {
    const url = `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=${encodeURIComponent(q)}&format=json&n=5&cr=1&p=1&new_json=1`;
    const j = await fetch(url, { headers: { "user-agent": UA, referer: "https://y.qq.com/" }, signal: AbortSignal.timeout(8e3) }).then((r) => r.json());
    for (const s of j.data?.song?.list ?? []) {
      const mid = s.albummid || s.album?.mid;
      if (!mid) continue;
      if (!this.isSameSong(String(s.name ?? s.title ?? ""), String((s.singer ?? []).map((x) => x.name).join("/")), title, artist)) continue;
      const dur = Number(s.interval ?? 0);
      if (!this.sameDuration(dur, durationSec)) continue;
      const res = await fetch(`https://y.gtimg.cn/music/photo_new/T002R500x500M000${mid}.jpg`, {
        headers: { "user-agent": UA, referer: "https://y.qq.com/" },
        signal: AbortSignal.timeout(15e3)
      });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    }
    return null;
  }
  async fetchNeteaseCover(q, title, artist, durationSec) {
    const url = `https://music.163.com/api/search/get?s=${encodeURIComponent(q)}&type=1&limit=5`;
    const j = await fetch(url, { headers: { "user-agent": UA, referer: "https://music.163.com/" }, signal: AbortSignal.timeout(8e3) }).then((r) => r.json());
    for (const s of j.result?.songs ?? []) {
      const pic = s.al?.picUrl;
      if (!pic) continue;
      const label = String(s.al?.name ?? "") + String(s.name ?? "");
      if (/公众号|QQ群|群号|微信号|加群/i.test(label)) continue;
      if (!this.isSameSong(String(s.name ?? ""), String((s.artists ?? []).map((x) => x.name).join("/")), title, artist)) continue;
      const dur = Number(s.duration ?? 0) / 1e3;
      if (!this.sameDuration(dur, durationSec)) continue;
      const res = await fetch(pic, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15e3) });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    }
    return null;
  }
  async fetchCover(bvid, file2) {
    try {
      const info = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`, {
        headers: { "user-agent": UA, referer: "https://www.bilibili.com/" },
        signal: AbortSignal.timeout(1e4)
      }).then((r) => r.json());
      const pic = info.code === 0 ? info.data?.pic : void 0;
      if (!pic) throw new Error(`no cover (${info.code})`);
      const url = `${pic.replace(/^http:/, "https:")}@960w_600h_1c.jpg`;
      const res = await fetch(url, { headers: { "user-agent": UA, referer: "https://www.bilibili.com/" }, signal: AbortSignal.timeout(15e3) });
      if (!res.ok) throw new Error(`cover http ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      await mkdir(this.dir, { recursive: true });
      await writeFile(file2, bytes);
      return bytes;
    } catch {
      this.failedAt.set(bvid, Date.now());
      return null;
    }
  }
};

// src/dataset.ts
import { spawn as spawn2 } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join as join3, resolve } from "node:path";
import { randomUUID } from "node:crypto";
var DatasetPrep = class {
  constructor(opts) {
    this.opts = opts;
    if (!opts.statePath) return;
    try {
      const saved = JSON.parse(readFileSync(opts.statePath, "utf8"));
      if (saved?.state === "running") {
        saved.state = "failed";
        saved.error = "\u4E0A\u6B21\u62C6\u5E72\u58F0\u88AB\u6253\u65AD\u4E86\uFF0C\u91CD\u65B0\u70B9\u4E00\u6B21\u5C31\u884C";
        saved.endedAt = Date.now();
      }
      this.job = saved;
    } catch {
    }
  }
  opts;
  job = null;
  child = null;
  save() {
    const p = this.opts.statePath;
    if (!p || !this.job) return;
    try {
      writeFileSync(p, JSON.stringify(this.job));
    } catch {
    }
  }
  snapshot() {
    return { job: this.job };
  }
  async start(input) {
    if (this.job?.state === "running") throw new Error("\u4E0A\u4E00\u6279\u8FD8\u5728\u5904\u7406\uFF0C\u7B49\u5B83\u8DD1\u5B8C\u518D\u6765");
    const srcs = (Array.isArray(input.src) ? input.src : [input.src]).map((x) => String(x ?? "").trim()).filter(Boolean);
    if (!srcs.length) throw new Error("\u5148\u9009\u81F3\u5C11\u4E00\u4E2A\u97F3\u9891\u6587\u4EF6\u6216\u6587\u4EF6\u5939");
    for (const one of srcs) if (!existsSync(one)) throw new Error("\u627E\u4E0D\u5230\u8FD9\u4E2A\u8DEF\u5F84\uFF1A" + one);
    const out = resolve(String(input.out ?? "").trim() || this.opts.defaultOut());
    const plan = await this.opts.plan(out);
    mkdirSync(out, { recursive: true });
    const job = {
      id: randomUUID(),
      state: "running",
      mode: input.mode,
      step: "\u51C6\u5907",
      segs: 0,
      out,
      startedAt: Date.now(),
      tail: []
    };
    this.job = job;
    this.save();
    const args = [
      this.opts.script,
      "--config",
      plan.config,
      "--mode",
      input.mode,
      "--out",
      out,
      "--min-sec",
      String(input.minSec ?? 2),
      "--max-sec",
      String(input.maxSec ?? 12),
      ...srcs.flatMap((one) => ["--src", one])
    ];
    if (input.dereverb === false) args.push("--no-dereverb");
    const child = spawn2(plan.python, args, { cwd: join3(plan.config, ".."), env: { ...process.env, ...plan.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" }, windowsHide: true });
    this.child = child;
    let buf = "";
    const onLine = (line) => {
      const t = line.trim();
      if (!t) return;
      let e = null;
      try {
        if (t.startsWith("{")) e = JSON.parse(t);
      } catch {
        e = null;
      }
      if (!e) {
        job.tail = [...job.tail, t.slice(0, 200)].slice(-4);
        return;
      }
      const step = String(e.step ?? "");
      if (step === "done") {
        job.state = "done";
        job.step = "\u5B8C\u6210";
        job.segs = Number(e.segs ?? job.segs) || job.segs;
        job.endedAt = Date.now();
        this.save();
        return;
      }
      if (step === "file") {
        job.index = Number(e.index) || job.index;
        job.total = Number(e.total) || job.total;
        job.name = String(e.name ?? "");
      }
      if (step === "slice" && e.state === "done") job.segs += Number(e.segs ?? 0) || 0;
      const label = String(e.name ?? "");
      job.step = e.state === "done" ? step === "file" ? "\u4E0B\u4E00\u4E2A" : "" : label || stepName(step);
      if (job.step === "") job.step = "\u5207\u6BB5";
    };
    const feed = (chunk) => {
      buf += chunk.toString("utf8");
      let i = buf.indexOf("\n");
      while (i >= 0) {
        onLine(buf.slice(0, i));
        buf = buf.slice(i + 1);
        i = buf.indexOf("\n");
      }
    };
    child.stdout?.on("data", feed);
    child.stderr?.on("data", feed);
    child.on("error", (err) => {
      job.state = "failed";
      job.error = err.message;
      job.endedAt = Date.now();
    });
    child.on("close", (codeNo) => {
      if (buf.trim()) onLine(buf);
      if (job.state === "running") {
        job.state = codeNo === 0 ? "done" : "failed";
        job.error = codeNo === 0 ? void 0 : job.tail.slice(-1)[0] ?? "\u9000\u51FA\u7801 " + codeNo;
        job.endedAt = Date.now();
        job.step = codeNo === 0 ? "\u5B8C\u6210" : "\u5931\u8D25";
      }
      this.child = null;
      this.save();
    });
    return job;
  }
  stop() {
    this.child?.kill();
    this.child = null;
    if (this.job?.state === "running") {
      this.job.state = "failed";
      this.job.error = "\u5DF2\u505C\u6B62";
      this.job.endedAt = Date.now();
      this.save();
    }
  }
};
function stepName(step) {
  switch (step) {
    case "scan":
      return "\u627E\u6587\u4EF6";
    case "separate":
      return "\u516D\u8F68\u5206\u79BB";
    case "karaoke":
      return "\u62C6\u4E3B\u5531";
    case "dereverb":
      return "\u53BB\u6DF7\u54CD";
    case "slice":
      return "\u5207\u6BB5";
    default:
      return step || "\u5904\u7406\u4E2D";
  }
}

// src/editor.ts
import { spawn as spawn3 } from "node:child_process";
import { readFile as readFile2, stat, writeFile as writeFile2 } from "node:fs/promises";
import { join as join4 } from "node:path";
import { createInterface } from "node:readline";
var IDLE_MS = 5 * 6e4;
var CALL_TIMEOUT_MS = 5 * 6e4;
var EditWorker = class {
  constructor(script) {
    this.script = script;
  }
  script;
  child = null;
  python = "";
  pending = /* @__PURE__ */ new Map();
  nextId = 1;
  idle = null;
  queue = Promise.resolve();
  stderr = "";
  /** queue one command; start the process if it isn't running */
  call(rt, msg) {
    const run4 = this.queue.then(() => this.send(rt, msg));
    this.queue = run4.catch(() => {
    });
    return run4;
  }
  close() {
    if (this.idle) clearTimeout(this.idle);
    this.child?.kill();
    this.child = null;
  }
  start(rt) {
    if (this.child && this.python === rt.python) return this.child;
    this.close();
    const child = spawn3(rt.python, [this.script], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: { ...rt.env, PYTHONUNBUFFERED: "1" } });
    this.child = child;
    this.python = rt.python;
    this.stderr = "";
    child.stderr.setEncoding("utf8").on("data", (c) => {
      this.stderr = (this.stderr + c).slice(-2e3);
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      let reply;
      try {
        reply = JSON.parse(line);
      } catch {
        return;
      }
      const p = this.pending.get(reply.id);
      if (!p) return;
      this.pending.delete(reply.id);
      clearTimeout(p.timer);
      if (reply.ok) p.resolve(reply);
      else p.reject(new Error(reply.error ?? "\u4FEE\u97F3\u8FDB\u7A0B\u51FA\u9519\u4E86"));
    });
    child.on("exit", (code) => {
      if (this.child === child) this.child = null;
      const tail = this.stderr.trim().split("\n").slice(-3).join(" ");
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`\u4FEE\u97F3\u8FDB\u7A0B\u9000\u51FA\u4E86\uFF08${code}\uFF09${tail ? `\uFF1A${tail.slice(-300)}` : ""}`));
        this.pending.delete(id);
      }
    });
    child.on("error", () => {
    });
    return child;
  }
  send(rt, msg) {
    const child = this.start(rt);
    if (this.idle) clearTimeout(this.idle);
    const id = this.nextId++;
    return new Promise((resolve5, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("\u4FEE\u97F3\u8FDB\u7A0B\u592A\u4E45\u6CA1\u56DE\u8BDD"));
        this.close();
      }, CALL_TIMEOUT_MS);
      this.pending.set(id, {
        resolve: (v) => {
          this.armIdle();
          resolve5(v);
        },
        reject: (e) => {
          this.armIdle();
          reject(e);
        },
        timer
      });
      child.stdin.write(`${JSON.stringify({ ...msg, id })}
`);
    });
  }
  armIdle() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), IDLE_MS);
    this.idle.unref?.();
  }
};
var editDir = (songDir) => join4(songDir, "edit");
async function hasEdit(songDir) {
  return stat(join4(editDir(songDir), "dry.flac")).then((s) => s.isFile(), () => false);
}
async function readEditState(songDir) {
  const raw = JSON.parse((await readFile2(join4(editDir(songDir), "edit.json"), "utf8")).replace(/^﻿/, ""));
  return { format: 1, autoKey: Number(raw.autoKey) || 0, key: Number(raw.key ?? raw.autoKey) || 0, keyScores: raw.keyScores, ops: Array.isArray(raw.ops) ? raw.ops : [] };
}
async function writeEditState(songDir, state) {
  await writeFile2(join4(editDir(songDir), "edit.json"), JSON.stringify(state));
}
async function readNpy(file2) {
  const buf = await readFile2(file2).catch(() => null);
  if (!buf || buf.toString("latin1", 1, 6) !== "NUMPY") return null;
  const major = buf[6];
  const headerLen = major === 1 ? buf.readUInt16LE(8) : buf.readUInt32LE(8);
  const start = (major === 1 ? 10 : 12) + headerLen;
  const header = buf.toString("latin1", major === 1 ? 10 : 12, start);
  const descr = /'descr':\s*'([<>|]?)(f4|f8)'/.exec(header)?.[2];
  const body = buf.subarray(start);
  if (descr === "f4") return new Float32Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
  if (descr === "f8") {
    const f64 = new Float64Array(body.buffer.slice(body.byteOffset, body.byteOffset + (body.byteLength - body.byteLength % 8)));
    return Float32Array.from(f64);
  }
  return null;
}
var b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");

// src/library.ts
import { readdir, readFile as readFile3, stat as stat2 } from "node:fs/promises";
import { join as join5 } from "node:path";
var ID = /^[\w\u4e00-\u9fa5-][\w.\u4e00-\u9fa5-]{0,79}$/;
var validId = (id) => !!id && ID.test(id) && id !== "." && id !== "..";
var bvidOf = (id, source) => (id.match(/^(BV[0-9A-Za-z]{10})/) ?? source.match(/(BV[0-9A-Za-z]{10})/))?.[1] ?? null;
function summarize(id, d, learnedAt) {
  const source = typeof d.source === "string" ? d.source : "";
  const lyrics = Array.isArray(d.lyrics) ? d.lyrics.filter((l) => typeof l?.start === "number" && typeof l?.text === "string") : [];
  return {
    id,
    title: String(d.title ?? id),
    artist: String(d.artist ?? ""),
    who: String(d.who ?? ""),
    durationSec: Number(d.durationSec) || 0,
    bvid: bvidOf(id, source),
    hasLyrics: lyrics.length > 0,
    keyShift: Number(d.keyShift) || 0,
    kind: d.kind === "original" ? "original" : "cover",
    learnedAt,
    bpm: typeof d.bpm === "number" ? d.bpm : null,
    beats: Array.isArray(d.beats) ? d.beats : [],
    downbeats: Array.isArray(d.downbeats) ? d.downbeats : [],
    sections: Array.isArray(d.sections) ? d.sections : [],
    lyrics,
    source
  };
}
var brief = (s) => ({
  id: s.id,
  title: s.title,
  artist: s.artist,
  who: s.who,
  source: s.source,
  durationSec: s.durationSec,
  bvid: s.bvid,
  hasLyrics: s.hasLyrics,
  keyShift: s.keyShift,
  learnedAt: s.learnedAt,
  kind: s.kind
});
var Library = class {
  dirs;
  cache = /* @__PURE__ */ new Map();
  constructor(dirs) {
    this.dirs = dirs;
  }
  setDirs(dirs) {
    this.dirs = dirs;
    this.cache.clear();
  }
  /** the directory the song lives in (null if not found) */
  async locate(id) {
    const hit = this.cache.get(id);
    if (hit) return hit.dir;
    for (const root of this.dirs) {
      const dir = join5(root, id);
      if (await stat2(join5(dir, "song.json")).then((s) => s.isFile(), () => false)) return dir;
    }
    return null;
  }
  async load(id, dir) {
    const file2 = join5(dir, "song.json");
    const st = await stat2(file2).catch(() => null);
    if (!st) return null;
    const hit = this.cache.get(id);
    if (hit && hit.mtime === st.mtimeMs) return hit.song;
    try {
      const song = summarize(id, JSON.parse(await readFile3(file2, "utf8")), st.mtimeMs);
      this.cache.set(id, { mtime: st.mtimeMs, song, dir });
      return song;
    } catch {
      return null;
    }
  }
  async list() {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const root of this.dirs) {
      const names = await readdir(root).catch(() => []);
      await Promise.all(names.map(async (name2) => {
        if (!validId(name2) || seen.has(name2)) return;
        seen.add(name2);
        const song = await this.load(name2, join5(root, name2));
        if (song) out.push(brief(song));
      }));
    }
    return out.sort((a, b) => b.learnedAt - a.learnedAt);
  }
  async detail(id) {
    const dir = await this.locate(id);
    return dir ? this.load(id, dir) : null;
  }
  /** the directory the song lives in (the pitch page needs to read/write edit/ inside it) */
  async dirOf(id) {
    return this.locate(id);
  }
  async audioPath(id) {
    const dir = await this.locate(id);
    if (!dir) return null;
    for (const name2 of ["mix.flac", "mix.mp3", "mix.wav"]) {
      const file2 = join5(dir, name2);
      if (await stat2(file2).then((s) => s.isFile(), () => false)) return file2;
    }
    const names = await readdir(dir).catch(() => []);
    const orig = names.find((n) => /^original\.(wav|mp3|flac|m4a|aac|ogg)$/i.test(n));
    return orig ? join5(dir, orig) : null;
  }
};
function cleanTitle(raw) {
  const t = raw.trim();
  const m = /^(\d{1,3})(?:[.\-_、:：]\s*|\s+)(\S.*)$/.exec(t);
  return m ? m[2].trim() : t;
}

// src/learner.ts
import { spawn as spawn4 } from "node:child_process";
import { appendFileSync, copyFileSync, createWriteStream, existsSync as existsSync2, mkdirSync as mkdirSync2, openSync, readdirSync, readFileSync as readFileSync2, renameSync, rmSync, writeFileSync as writeFileSync2 } from "node:fs";
import { constants, setPriority, totalmem } from "node:os";
import { dirname, join as join6 } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
var STEPS = [
  { step: "download", label: "\u53BB B \u7AD9\u53D6\u8FD9\u9996\u6B4C", weight: 3 },
  { step: "separate", label: "\u628A\u4EBA\u58F0\u548C\u4F34\u594F\u5206\u5F00", weight: 11 },
  { step: "karaoke", label: "\u627E\u51FA\u4E3B\u5531", weight: 21 },
  { step: "dereverb", label: "\u64E6\u5E72\u51C0\u4EBA\u58F0", weight: 9 },
  { step: "gate", label: "\u786E\u8BA4\u662F\u4E00\u9996\u6B4C", weight: 1 },
  { step: "pitch", label: "\u542C\u51C6\u6BCF\u4E2A\u97F3", weight: 20 },
  { step: "key", label: "\u627E\u9002\u5408\u5979\u7684\u8C03", weight: 1 },
  { step: "quality", label: "\u68C0\u67E5\u5B66\u5F97\u597D\u4E0D\u597D", weight: 1 },
  { step: "convert", label: "\u6362\u6210\u5979\u7684\u58F0\u97F3", weight: 9 },
  { step: "analyze", label: "\u627E\u8282\u62CD", weight: 1 },
  { step: "mix", label: "\u6DF7\u97F3", weight: 4 },
  // 2026-11-30 21:30: lyrics moved to the end — once mixing is done the result is complete; lyrics only affect the word PV inside the plugin page
  { step: "lyrics", label: "\u5BF9\u6B4C\u8BCD\uFF08\u6210\u54C1\u5DF2\u51FA\u6765\uFF09", weight: 4 }
];
var TOTAL = STEPS.reduce((s, x) => s + x.weight, 0);
var LEARN_TIMEOUT_MS = 25 * 6e4;
function learnMemLimitMb() {
  const totalMb = Math.round(totalmem() / (1024 * 1024));
  return Math.max(6 * 1024, Math.min(24 * 1024, Math.round(totalMb * 0.6)));
}
function watchMemory(child, onOver) {
  if (process.platform !== "win32" || !child.pid) return () => {
  };
  const pid = String(child.pid);
  const timer = setInterval(() => {
    const ps = spawn4("tasklist", ["/FI", "PID eq " + pid, "/FO", "CSV", "/NH"], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let buf = "";
    ps.stdout?.setEncoding("utf8").on("data", (c) => {
      buf += c;
    });
    ps.on("error", () => {
    });
    ps.on("close", () => {
      const m = /"([0-9,]+) K"/.exec(buf);
      const mb = m ? Number(m[1].replace(/,/g, "")) / 1024 : 0;
      if (mb >= learnMemLimitMb()) onOver(mb);
    });
  }, 1e4);
  return () => clearInterval(timer);
}
function killTree(child) {
  try {
    if (process.platform === "win32" && child.pid) {
      spawn4("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      return;
    }
    child.kill();
  } catch {
    child.kill();
  }
}
var KEEP_FINISHED = 30;
function stepProgress(line) {
  const at = STEPS.findIndex((s) => s.step === line.step);
  if (at < 0 || !line.state) return null;
  const passed = STEPS.slice(0, at).reduce((sum, s) => sum + s.weight, 0);
  const finished = line.state === "done" || line.state === "cached" || line.state === "skipped" || line.state === "report";
  return {
    progress: (passed + (finished ? STEPS[at].weight : STEPS[at].weight * 0.15)) / TOTAL,
    label: finished ? STEPS[at + 1]?.label ?? "\u6536\u5C3E" : STEPS[at].label
  };
}
function run2(command, args) {
  return new Promise((resolve5, reject) => {
    const child = spawn4(command, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let tail = "";
    child.stderr.setEncoding("utf8").on("data", (c) => {
      tail = (tail + c).slice(-300);
    });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve5() : reject(new Error(`${command} \u5931\u8D25\uFF08${code}\uFF09\uFF1A${tail.trim().slice(-200)}`)));
  });
}
var Learner = class {
  constructor(bili, options) {
    this.bili = bili;
    this.options = options;
    mkdirSync2(options.songsDir, { recursive: true });
    try {
      const saved = JSON.parse(readFileSync2(options.stateFile, "utf8"));
      this.jobs = saved.map((j) => j.state === "running" ? { ...j, state: "failed", label: "\u4E0A\u6B21\u6CA1\u8DD1\u5B8C", reason: "\u4E0A\u6B21\u5B66\u6B4C\u88AB\u4E2D\u65AD\uFF08\u91CD\u542F\u6216\u5D29\u6E83\uFF09\uFF0C\u6CA1\u6709\u81EA\u52A8\u7EED\u8DD1\uFF1B\u70B9\u300C\u91CD\u5B66\u300D\u518D\u6765\u4E00\u6B21" } : j);
    } catch {
    }
    void this.next();
  }
  bili;
  options;
  jobs = [];
  /** notification when one song finishes or fails (the AI tools use it to tell the session that asked) */
  ended = /* @__PURE__ */ new Set();
  stopRunning = null;
  busy = false;
  save() {
    try {
      writeFileSync2(this.options.stateFile, JSON.stringify(this.jobs, null, 1));
    } catch {
    }
    this.options.onChange();
  }
  patch(job, p) {
    if (typeof p.progress === "number" && typeof job.progress === "number") {
      p = { ...p, progress: Math.max(job.progress, p.progress) };
    }
    Object.assign(job, p);
    this.save();
  }
  learn(req) {
    const page = Math.max(1, Math.floor(req.page ?? 1));
    const file2 = req.file ? String(req.file).trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim() : "";
    const slug = file2 ? file2.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "").replace(/[^\w\u4e00-\u9fa5-]+/g, "-").slice(0, 48) || "\u672C\u5730\u6B4C\u66F2" : "";
    const id = file2 ? `local-${slug}` : `${req.bvid ?? ""}-p${page}`;
    const active = this.jobs.find((j) => j.id === id && (j.state === "queued" || j.state === "running"));
    if (active) {
      if (req.autoplay) active.autoplay = true;
      if (req.session) active.session = req.session;
      return active;
    }
    this.jobs = this.jobs.filter((j) => j.id !== id);
    const job = {
      id,
      bvid: req.bvid ?? "",
      page,
      ...file2 ? { file: file2 } : {},
      title: cleanTitle((req.title ?? "").trim()).slice(0, 60) || (file2 ? slug : req.bvid ?? ""),
      artist: (req.artist ?? "").trim().slice(0, 40),
      who: "",
      cover: "",
      state: "queued",
      label: "\u6392\u961F\u4E2D",
      progress: 0,
      autoplay: req.autoplay ?? true,
      ...req.session ? { session: req.session } : {},
      ...req.relearn ? { relearn: true } : {},
      queuedAt: Date.now()
    };
    this.jobs.push(job);
    const finished = this.jobs.filter((j) => j.state === "done" || j.state === "failed");
    if (finished.length > KEEP_FINISHED) {
      const drop = new Set(finished.slice(0, finished.length - KEEP_FINISHED));
      this.jobs = this.jobs.filter((j) => !drop.has(j));
    }
    this.save();
    void this.next();
    return job;
  }
  /** cancel: remove queued ones directly, stop the one being learned */
  cancel(id) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return false;
    if (job.state === "queued") {
      this.jobs = this.jobs.filter((j) => j !== job);
      this.save();
      return true;
    }
    if (job.state === "running") {
      this.patch(job, { reason: "\u53D6\u6D88\u4E86" });
      this.stopRunning?.();
      return true;
    }
    this.jobs = this.jobs.filter((j) => j !== job);
    this.save();
    return true;
  }
  /** remove one finished job record (right-click → 删除); running/queued ones must be cancelled first */
  remove(id) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return false;
    if (job.state === "running" || job.state === "queued") return false;
    this.jobs = this.jobs.filter((j) => j !== job);
    this.save();
    return true;
  }
  close() {
    this.stopRunning?.();
  }
  async next() {
    if (this.busy) return;
    const job = this.jobs.find((j) => j.state === "queued");
    if (!job) return;
    this.busy = true;
    this.patch(job, { state: "running", startedAt: Date.now(), label: STEPS[0].label, progress: 0, reason: void 0 });
    try {
      await this.work(job);
      this.patch(job, { state: "done", progress: 1, label: "\u5B66\u4F1A\u4E86", endedAt: Date.now() });
    } catch (err) {
      const e = err;
      if (e.skipped) {
        this.patch(job, { state: "done", progress: 1, label: e.message, reason: void 0, endedAt: Date.now() });
      } else {
        this.patch(job, { state: "failed", reason: job.reason === "\u53D6\u6D88\u4E86" ? "\u53D6\u6D88\u4E86" : e.message, endedAt: Date.now() });
      }
    } finally {
      this.busy = false;
      this.stopRunning = null;
      for (const listener of this.ended) {
        try {
          listener(job);
        } catch {
        }
      }
      void this.next();
    }
  }
  async work(job) {
    const lack = await this.options.check();
    if (lack) {
      const needs = await this.options.needs?.() ?? [];
      if (needs.length && needs.every((n) => n.kind !== "env") && this.options.prepare) {
        this.patch(job, { label: "\u6B63\u5728\u8865" + needs.map((n) => n.name).join("\u3001") + "\u2026", progress: 0.02 });
        await this.options.prepare();
      }
      const lack2 = await this.options.check();
      if (lack2) throw new Error(lack2);
    }
    const final = join6(this.options.songsDir, job.id);
    const learned = existsSync2(join6(final, "song.json")) && (existsSync2(join6(final, "mix.mp3")) || existsSync2(join6(final, "mix.flac")));
    if (learned && !job.relearn) throw Object.assign(new Error("\u8FD9\u9996\u4EE5\u524D\u5B66\u8FC7\uFF0C\u6CA1\u91CD\u5B66\uFF08\u8981\u91CD\u5B66\u5C31\u8DDF\u6211\u8BF4\u300C\u91CD\u5B66\u300D\uFF09"), { skipped: true });
    const out = learned ? join6(this.options.songsDir, `.relearn-${job.id}`) : final;
    if (learned) rmSync(out, { recursive: true, force: true });
    const maxSec = this.options.maxSec();
    mkdirSync2(out, { recursive: true });
    const plan = await this.options.plan(out);
    const audio = job.ytId ? join6(out, "source.wav") : join6(out, "source.m4a");
    let meta;
    let lossless = false;
    if (job.file) {
      if (!existsSync2(job.file)) throw new Error(`\u627E\u4E0D\u5230\u8FD9\u4E2A\u6587\u4EF6\uFF1A${job.file}`);
      lossless = /\.(flac|wav|ape|aiff)$/i.test(job.file);
      this.patch(job, { who: "\u672C\u5730", cover: "" });
      if (!existsSync2(audio)) copyFileSync(job.file, audio);
      meta = { title: job.title, artist: job.artist, source: job.file, who: "\u672C\u5730" };
    } else if (job.ytId) {
      if (!existsSync2(audio)) {
        await downloadYoutube(plan.python, job.ytId, dirname(audio), "source");
      }
      meta = { title: job.title, artist: job.artist, source: "https://www.youtube.com/watch?v=" + job.ytId, who: "YouTube" };
    } else {
      const info = await this.bili.info(job.bvid);
      if (!info) throw new Error("B \u7AD9\u4E0A\u627E\u4E0D\u5230\u8FD9\u4E2A\u89C6\u9891\uFF08\u53EF\u80FD\u5220\u4E86\u6216\u8005\u8981\u767B\u5F55\u624D\u80FD\u770B\uFF09");
      const part = info.parts.find((p) => p.page === job.page) ?? info.parts[0];
      if (!part) throw new Error("\u8FD9\u4E2A\u89C6\u9891\u6CA1\u6709\u53EF\u4EE5\u64AD\u653E\u7684\u5206 P");
      this.patch(job, { who: info.up, cover: info.cover });
      if (part.durationSec > maxSec) throw new Error(`\u8FD9\u9996\u6709 ${Math.round(part.durationSec / 60)} \u5206\u949F\uFF0C\u592A\u957F\u4E86\uFF08\u6700\u957F ${Math.round(maxSec / 60)} \u5206\u949F\uFF09`);
      if (!existsSync2(audio)) {
        const src = await this.bili.audio(job.bvid, part.cid);
        if (!src) throw new Error("B \u7AD9\u6CA1\u7ED9\u8FD9\u4E2A\u89C6\u9891\u7684\u97F3\u9891");
        const res = await fetch(src.url, { headers: src.headers, signal: AbortSignal.timeout(12e4) });
        if (!res.ok || !res.body) throw new Error(`\u97F3\u9891\u4E0B\u8F7D\u5931\u8D25\uFF08${res.status}\uFF09`);
        await pipeline(Readable.fromWeb(res.body), createWriteStream(`${audio}.part`));
        renameSync(`${audio}.part`, audio);
      }
      meta = { title: job.title, artist: job.artist, source: `https://www.bilibili.com/video/${job.bvid}?p=${part.page}`, who: info.up };
    }
    this.patch(job, { progress: 3 / TOTAL, label: STEPS[1].label });
    if (plan.remote) await this.prepareRemote(job, out, audio, meta, plan, maxSec);
    else {
      await this.runPrepare(job, plan.python, [
        this.options.script,
        "--config",
        plan.config,
        "--audio",
        audio,
        "--out",
        out,
        "--title",
        meta.title,
        "--artist",
        meta.artist,
        "--source",
        meta.source,
        "--who",
        meta.who,
        "--max-sec",
        String(maxSec),
        "--no-lyrics",
        "--out-format",
        lossless ? "flac" : "mp3",
        ...plan.key !== null ? ["--key", String(plan.key)] : []
      ], plan.env);
    }
    rmSync(audio, { force: true });
    if (!existsSync2(join6(out, "song.json")) || !existsSync2(join6(out, "mix.mp3")) && !existsSync2(join6(out, "mix.flac"))) throw new Error("\u5B66\u5B8C\u4E86\u5374\u6CA1\u6709\u751F\u6210\u6B4C\u66F2\u6587\u4EF6");
    if (out !== final) {
      for (const name2 of readdirSync(out)) {
        rmSync(join6(final, name2), { recursive: true, force: true });
        renameSync(join6(out, name2), join6(final, name2));
      }
      rmSync(out, { recursive: true, force: true });
    }
    try {
      const pyw = plan.python.replace(/python\.exe$/i, "pythonw.exe");
      const exe = existsSync2(pyw) ? pyw : plan.python;
      const dryForLyr = join6(final, "edit", "dry.flac");
      const srcForLyr = existsSync2(dryForLyr) ? dryForLyr : join6(final, "orig.mp3");
      const logPath = join6(this.options.songsDir, "..", "lyrics-spawn.log");
      const logFd = openSync(logPath, "a");
      const lyr = spawn4(exe, [
        this.options.script,
        "--lyrics-only",
        "--config",
        join6(final, "recipe.json"),
        "--audio",
        srcForLyr,
        "--out",
        final,
        "--title",
        meta.title,
        "--artist",
        meta.artist
      ], { stdio: ["ignore", logFd, logFd], windowsHide: true, detached: true, env: plan.env });
      lyr.on("error", (e) => {
        try {
          appendFileSync(logPath, (/* @__PURE__ */ new Date()).toISOString() + " spawn error " + e.message + " exe=" + exe + " script=" + this.options.script + "\n");
        } catch {
        }
      });
      lyr.on("exit", (code) => {
        try {
          appendFileSync(logPath, (/* @__PURE__ */ new Date()).toISOString() + " exit " + String(code) + "\n");
        } catch {
        }
      });
      lyr.unref();
    } catch (e) {
      try {
        appendFileSync(join6(this.options.songsDir, "..", "lyrics-spawn.log"), (/* @__PURE__ */ new Date()).toISOString() + " spawn threw " + String(e) + " script=" + this.options.script + "\n");
      } catch {
      }
    }
  }
  /** 打开一首歌发现没有歌词：后台补一次（独立步骤，不算学歌完成；已经在补就不重复） */
  async fillLyrics(dir, title, artist) {
    const cfg = join6(dir, "recipe.json");
    if (!existsSync2(cfg)) return false;
    const dry = join6(dir, "edit", "dry.flac");
    const audio = existsSync2(dry) ? dry : join6(dir, "orig.mp3");
    const plan = await this.options.plan(dir);
    const pyw = plan.python.replace(/python\.exe$/i, "pythonw.exe");
    const exe = existsSync2(pyw) ? pyw : plan.python;
    const ch = spawn4(exe, [
      this.options.script,
      "--lyrics-only",
      "--config",
      cfg,
      "--audio",
      audio,
      "--out",
      dir,
      "--title",
      title,
      "--artist",
      artist
    ], { stdio: "ignore", windowsHide: true, detached: true, env: plan.env });
    ch.unref();
    return true;
  }
  /** send the audio over, run prepare.py on that machine (the same prepare.py must sit next to sing.json on that machine), and fetch the song package back */
  async prepareRemote(job, out, audio, meta, s, maxSec) {
    const lossless = /\.(flac|wav|ape|aiff)$/i.test(job.file ?? "");
    const at = s.remote.lastIndexOf(":");
    const host = at > 0 ? s.remote.slice(0, at) : s.remote, port = at > 0 ? s.remote.slice(at + 1) : "22";
    const ssh = ["-p", port, "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", host];
    const scp = ["-P", port, "-q", "-o", "BatchMode=yes"];
    const dir = s.config.slice(0, s.config.lastIndexOf("/"));
    const root = `${dir}/jobs/dsh-xiaoman-cover-${job.id}`;
    writeFileSync2(join6(out, "meta.json"), JSON.stringify(meta));
    await run2("ssh", [...ssh, `mkdir -p ${root}`]);
    await run2("scp", [...scp, audio, join6(out, "meta.json"), `${host}:${root}/`]);
    await this.runPrepare(job, "ssh", [
      ...ssh,
      `${s.python} ${dir}/prepare.py --config ${s.config} --audio ${root}/source.m4a --out ${root}/out --meta ${root}/meta.json --max-sec ${maxSec} --out-format ${lossless ? "flac" : "mp3"}${s.key !== null ? ` --key ${s.key}` : ""}`
    ], s.env);
    await run2("scp", [...scp, `${host}:${root}/out/song.json`, `${host}:${root}/out/${lossless ? "mix.flac" : "mix.mp3"}`, out]);
    rmSync(join6(out, "meta.json"), { force: true });
    await run2("ssh", [...ssh, `rm -rf ${root}`]).catch(() => {
    });
  }
  runPrepare(job, command, args, env) {
    return new Promise((resolve5, reject) => {
      const child = spawn4(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env });
      try {
        if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
      }
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child);
      }, LEARN_TIMEOUT_MS);
      this.stopRunning = () => killTree(child);
      let reason = "", tail = "", buffer = "", memOver = 0;
      const stopMem = watchMemory(child, (mb) => {
        memOver = Math.round(mb / 1024);
        killTree(child);
      });
      child.stdout.setEncoding("utf8").on("data", (chunk) => {
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const raw of lines) {
          try {
            const line = JSON.parse(raw);
            if (line.state === "failed") reason = line.reason ?? "";
            const p = stepProgress(line);
            if (p) this.patch(job, p);
            if (line.step === "mix" && line.state === "done") this.patch(job, { label: "\u6210\u54C1\u51FA\u6765\u4E86\uFF0C\u6B63\u5728\u8865\u6B4C\u8BCD", progress: 0.99 });
          } catch {
          }
        }
      });
      child.stderr.setEncoding("utf8").on("data", (c) => {
        tail = (tail + c).slice(-500);
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        stopMem();
        reject(err);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        stopMem();
        if (memOver) return reject(new Error("\u5185\u5B58\u8D85\u9650\uFF1A\u5B66\u6B4C\u7A0B\u5E8F\u5360\u7528 " + memOver + " GB\uFF0C\u5DF2\u81EA\u52A8\u505C\u4E0B\uFF08\u8FD9\u4E2A\u914D\u65B9\u4E0D\u9002\u5408\u8FD9\u53F0\u663E\u5361\uFF0C\u6362\u300C\u63A8\u8350\u300D\u914D\u65B9\uFF09"));
        if (code === 0) return resolve5();
        if (timedOut) return reject(new Error("\u5B66\u5F97\u592A\u4E45\uFF0C\u505C\u4E86\uFF08\u8D85\u8FC7 25 \u5206\u949F\uFF09"));
        const tailText = tail.trim();
        reject(new Error(reason || (code === null ? "\u5B66\u6B4C\u8FDB\u7A0B\u610F\u5916\u7ED3\u675F" : tailText ? `\u5B66\u6B4C\u7A0B\u5E8F\u51FA\u9519\uFF08${code}\uFF09\uFF1A${tailText.slice(-200)}` : `\u5B66\u6B4C\u7A0B\u5E8F\u51FA\u9519\uFF08${code}\uFF09\uFF0C\u4F46\u6CA1\u6709\u9519\u8BEF\u8F93\u51FA\u2014\u2014\u591A\u534A\u662F\u663E\u5361\u663E\u5B58\u4E0D\u591F\u3001\u8FDB\u7A0B\u88AB\u7CFB\u7EDF\u7ED3\u675F\u4E86\u3002\u5173\u6389\u522B\u7684\u5360\u663E\u5B58\u7684\u7A0B\u5E8F\uFF08\u6216\u6362\u300C\u63A8\u8350\u300D\u914D\u65B9\uFF09\u518D\u8BD5`)));
      });
    });
  }
};

// src/shelf.ts
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream as createWriteStream2, existsSync as existsSync3 } from "node:fs";
import { copyFile, link, mkdir as mkdir2, readdir as readdir2, readFile as readFile4, rename, stat as stat3, unlink, writeFile as writeFile3 } from "node:fs/promises";
import { join as join7 } from "node:path";
var UA2 = "dsh-xiaoman-cover";
var Shelf = class {
  constructor(catalog, dir, onChange, pretrain = () => "") {
    this.catalog = catalog;
    this.dir = dir;
    this.onChange = onChange;
    this.pretrain = pretrain;
  }
  catalog;
  dir;
  onChange;
  pretrain;
  busy = /* @__PURE__ */ new Map();
  errors = /* @__PURE__ */ new Map();
  queue = Promise.resolve();
  /** weights of separation models live together with MSST (<data dir>/msst/pretrain); other models go to <data dir>/models/<id>/ */
  target(m, file2) {
    if (m.msst && this.pretrain()) {
      const base = this.pretrain();
      return file2 ? join7(base, file2) : base;
    }
    return this.path(m.id, file2);
  }
  model(id) {
    return this.catalog.models.find((m) => m.id === id);
  }
  path(id, file2) {
    return file2 ? join7(this.dir, id, file2) : join7(this.dir, id);
  }
  bytes(id) {
    return this.model(id)?.files.reduce((s, f) => s + f.size, 0) ?? 0;
  }
  async installed(id) {
    const m = this.model(id);
    if (!m) return false;
    for (const f of m.files) {
      if (m.msst && /\.ya?ml$/i.test(f.name)) continue;
      const cands = m.msst && this.pretrain() ? [join7(this.pretrain(), f.name), join7(this.dir, id, f.name)] : [join7(this.dir, id, f.name)];
      let hit = false;
      for (const p of cands) {
        const st = await stat3(p).catch(() => null);
        if (st && st.size === f.size) {
          hit = true;
          break;
        }
      }
      if (!hit) return false;
    }
    return true;
  }
  async status() {
    return Promise.all(this.catalog.models.map(async (m) => ({
      id: m.id,
      installed: await this.installed(m.id),
      bytes: this.bytes(m.id),
      ...this.busy.has(m.id) ? { downloading: this.busy.get(m.id) } : {},
      ...this.errors.has(m.id) ? { error: this.errors.get(m.id) } : {}
    })));
  }
  /** next model (queued, one at a time); already-downloaded ones return immediately */
  download(id, mirror) {
    const job = this.queue.then(() => this.downloadNow(id, mirror));
    this.queue = job.catch(() => {
    });
    return job;
  }
  async downloadNow(id, mirror) {
    const m = this.model(id);
    if (!m) throw new Error(`\u8D27\u67B6\u4E0A\u6CA1\u6709 ${id}`);
    if (await this.installed(id)) return;
    this.errors.delete(id);
    const total = this.bytes(id);
    let base = 0;
    try {
      await mkdir2(m.msst && this.pretrain() ? this.pretrain() : this.path(id), { recursive: true });
      for (const f of m.files) {
        const target = this.target(m, f.name);
        const st = await stat3(target).catch(() => null);
        if (st?.size === f.size) {
          base += f.size;
          continue;
        }
        const sources = f.sources.map((s) => s.replace("{mirror}", mirror.replace(/\/$/, ""))).filter((s) => !s.startsWith("{") && !(s.startsWith("/") && !mirror));
        let lastErr = "\u6CA1\u6709\u80FD\u7528\u7684\u4E0B\u8F7D\u5730\u5740\uFF08\u56FD\u5185\u955C\u50CF\u8FD8\u6CA1\u914D\u7F6E\uFF09";
        let ok = false;
        for (const url of sources.filter((s) => /^https?:\/\//.test(s))) {
          try {
            await this.fetchFile(url, target, f, (done) => {
              this.busy.set(id, { done: base + done, total, file: f.name });
              this.onChange();
            });
            ok = true;
            break;
          } catch (err) {
            lastErr = `${new URL(url).host}\uFF1A${err.message}`;
          }
        }
        if (!ok) throw new Error(lastErr);
        base += f.size;
      }
    } catch (err) {
      this.errors.set(id, err.message);
      throw err;
    } finally {
      this.busy.delete(id);
      this.onChange();
    }
  }
  /** resume the next file, computing sha256 while downloading; delete and retry if it doesn't match */
  async fetchFile(url, target, f, progress) {
    const part = `${target}.part`;
    const hash = createHash("sha256");
    let have = (await stat3(part).catch(() => null))?.size ?? 0;
    if (have > f.size) {
      await unlink(part).catch(() => {
      });
      have = 0;
    }
    if (have > 0) {
      await new Promise((resolve5, reject) => createReadStream(part).on("data", (c) => hash.update(c)).on("end", resolve5).on("error", reject));
    }
    const ctl = new AbortController();
    const connectTimer = setTimeout(() => ctl.abort(), 3e4);
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": UA2, ...have ? { Range: `bytes=${have}-` } : {} }, redirect: "follow", signal: ctl.signal });
    } finally {
      clearTimeout(connectTimer);
    }
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    if (have && res.status !== 206) {
      await res.body.cancel().catch(() => {
      });
      await unlink(part).catch(() => {
      });
      return this.fetchFile(url, target, f, progress);
    }
    const out = createWriteStream2(part, { flags: have ? "a" : "w" });
    const outErr = new Promise((_, reject) => out.once("error", reject));
    let done = have;
    let last = 0;
    const reader = res.body.getReader();
    try {
      for (; ; ) {
        let timer;
        const chunk = await Promise.race([
          reader.read(),
          outErr,
          new Promise((_, rej) => {
            timer = setTimeout(() => rej(new Error("\u4E0B\u8F7D\u5361\u4F4F\u4E86")), 6e4);
          })
        ]).finally(() => clearTimeout(timer));
        if (chunk.done) break;
        hash.update(chunk.value);
        done += chunk.value.length;
        if (!out.write(chunk.value)) await new Promise((r) => out.once("drain", () => r()));
        if (Date.now() - last > 400) {
          last = Date.now();
          progress(done);
        }
      }
    } finally {
      await new Promise((r) => out.end(r));
    }
    progress(done);
    if (done !== f.size) throw new Error(`\u5927\u5C0F\u4E0D\u5BF9\uFF08${done} / ${f.size}\uFF09`);
    const sha = hash.digest("hex");
    if (f.sha256 && sha !== f.sha256) {
      await unlink(part).catch(() => {
      });
      throw new Error("\u6821\u9A8C\u4E0D\u5BF9\uFF08\u6587\u4EF6\u5185\u5BB9\u548C\u9884\u671F\u7684\u4E0D\u4E00\u6837\uFF09");
    }
    await rename(part, target);
  }
  /** import from files already on the computer: look in these directories (three levels deep) by filename and size; link/copy over when sha256 matches. Returns which models were imported */
  async importFrom(dirs) {
    const found = /* @__PURE__ */ new Map();
    const walk = async (dir, depth) => {
      const entries = await readdir2(dir, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        const p = join7(dir, e.name);
        if (e.isDirectory() && depth < 3) await walk(p, depth + 1);
        else if (e.isFile()) {
          const st = await stat3(p).catch(() => null);
          if (st) found.set(`${e.name}|${st.size}`, p);
        }
      }
    };
    for (const d of dirs) await walk(d, 0);
    const done = [];
    for (const m of this.catalog.models) {
      if (await this.installed(m.id)) continue;
      const hits = m.files.map((f) => found.get(`${f.name}|${f.size}`));
      if (hits.some((h) => !h)) continue;
      let ok = true;
      for (let i = 0; i < m.files.length && ok; i++) {
        if (m.files[i].sha256 && await sha256(hits[i]) !== m.files[i].sha256) ok = false;
      }
      if (!ok) continue;
      await mkdir2(m.msst && this.pretrain() ? this.pretrain() : this.path(m.id), { recursive: true });
      for (let i = 0; i < m.files.length; i++) await linkOrCopy(hits[i], this.target(m, m.files[i].name));
      done.push(m.id);
    }
    this.onChange();
    return done;
  }
};
function sha256(file2) {
  return new Promise((resolve5, reject) => {
    const h = createHash("sha256");
    createReadStream(file2).on("data", (c) => h.update(c)).on("end", () => resolve5(h.digest("hex"))).on("error", reject);
  });
}
async function linkOrCopy(from, to) {
  if (existsSync3(to)) await unlink(to).catch(() => {
  });
  try {
    await link(from, to);
  } catch {
    await copyFile(from, to);
  }
}
async function loadCatalog(file2) {
  return JSON.parse(await readFile4(file2, "utf8"));
}

// src/studio.ts
import { existsSync as existsSync7, readdirSync as readdirSync3, readFileSync as readFileSync5, statSync as statSync3 } from "node:fs";
import { mkdir as mkdir5, readFile as readFile7, stat as stat5, writeFile as writeFile6 } from "node:fs/promises";
import { basename as basename3, join as join12 } from "node:path";

// src/recipe.ts
import { existsSync as existsSync4 } from "node:fs";
import { join as join8 } from "node:path";
function resolveRecipe(catalog, choice) {
  if (choice.id === "custom" && choice.custom) return { id: "custom", name: "\u81EA\u5B9A\u4E49", use: choice.custom };
  const r = catalog.recipes.find((x) => x.id === choice.id) ?? catalog.recipes[0];
  return { id: r.id, name: r.name, use: r.use };
}
function modelsFor(use) {
  return [use.lyrics].filter((x) => !!x);
}
var KNOWN_STEPS = /* @__PURE__ */ new Set(["load", "separate", "karaoke", "dereverb", "opentune", "lyrics", "pitch", "key", "convert", "analyze", "mix", "denoise", "deess", "enhance", "loudnorm"]);
function msstComplete(home) {
  if (!home.trim() || !existsSync4(home)) return false;
  const need = [
    "inference.py",
    "utils/audio_utils.py",
    "models",
    "configs/dereverb_mel_band_roformer_anvuew.yaml",
    "pretrain/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt"
  ];
  return need.every((f) => existsSync4(join8(home, f)));
}
function chainOf(use) {
  if (use.steps?.length) {
    const bad = use.steps.filter((s) => !KNOWN_STEPS.has(s.id)).map((s) => s.id);
    if (bad.length) throw new Error(`\u94FE\u8DEF\u91CC\u6709\u4E0D\u8BA4\u8BC6\u7684\u6B65\u9AA4\uFF1A${bad.join("\u3001")}\uFF08\u53EF\u7528\u7684\u89C1 assets/steps.json\uFF09`);
    for (const need of ["load", "separate", "key", "convert", "mix"]) {
      if (!use.steps.some((s) => s.id === need)) throw new Error(`\u94FE\u8DEF\u7F3A\u5C11\u5FC5\u9009\u6B65\u9AA4\u300C${need}\u300D\u2014\u2014\u540E\u9762\u7684\u6B65\u9AA4\u8981\u7528\u5B83\u7684\u7ED3\u679C`);
    }
    if (use.steps.some((s) => s.id === "karaoke") && !use.karaoke) throw new Error("\u94FE\u8DEF\u91CC\u6709\u300C\u62C6\u4E3B\u5531\u300D\uFF0C\u4F46\u914D\u65B9\u6CA1\u9009\u62C6\u4E3B\u5531\u6A21\u578B");
    if (use.steps.some((s) => s.id === "dereverb") && !use.dereverb) throw new Error("\u94FE\u8DEF\u91CC\u6709\u300C\u53BB\u6DF7\u54CD\u300D\uFF0C\u4F46\u914D\u65B9\u6CA1\u9009\u53BB\u6DF7\u54CD\u6A21\u578B");
    return use.steps;
  }
  const out = [{ id: "load" }, { id: "separate" }];
  if (use.karaoke) out.push({ id: "karaoke" });
  if (use.dereverb) out.push({ id: "dereverb" });
  if (use.opentune) out.push({ id: "opentune" });
  if (use.pitch) out.push({ id: "pitch" });
  out.push({ id: "key" }, { id: "convert" });
  out.push({ id: "analyze" }, { id: "mix" });
  out.push({ id: "lyrics" });
  return out;
}
function svcFor(use, setup) {
  const fast = use.separate !== "logic-roformer";
  const svc = { chunkSec: 0, step: fast ? 25 : 50, ...use.svc ?? {} };
  const mem = setup.gpu?.memoryMB ?? 0;
  if (mem > 0 && mem < 12e3) svc.chunkSec = mem < 9e3 ? 45 : 75;
  return svc;
}
async function buildConfig(catalog, use, shelf, setup, voice, paths = {}, dataDir2 = "", lyricCovered = false) {
  for (const id of modelsFor(use)) {
    if (lyricCovered && id === "whisper-large-v3") continue;
    if (!await shelf.installed(id)) throw new Error(`\u8FD8\u7F3A\u6A21\u578B\u300C${shelf.model(id)?.name ?? id}\u300D\uFF0C\u5148\u5728\u5B66\u6B4C\u8BBE\u7F6E\u91CC\u4E0B\u8F7D`);
  }
  const DD = dataDir2 || process.cwd();
  const MSST = paths.msstHome && msstComplete(paths.msstHome) ? paths.msstHome : paths.installDir && msstComplete(join8(paths.installDir, "msst")) ? join8(paths.installDir, "msst") : join8(DD, "msst");
  const pick = (v, d) => v && v.trim() ? v.trim() : d;
  const GPU = {
    py: pick(paths.msstPython, setup.python),
    home: MSST,
    // the ROCm build of torch.distributed is incomplete; MSST must go through the plugin's run_msst.py shim (it finds inference.py itself via config_path)
    entry: pick(paths.msstEntry, existsSync4(join8(setup.engineSrc, "..", "assets", "sing", "run_msst.py")) ? join8(setup.engineSrc, "..", "assets", "sing", "run_msst.py") : ""),
    logicCfg: pick(paths.logicCfg, MSST + "/configs/logic_pro_config_v1.yaml"),
    logicCkpt: pick(paths.logicCkpt, MSST + "/pretrain/logic_roformer.pt"),
    karaCfg: pick(paths.karaCfg, MSST + "/configs/config_karaoke_becruily.yaml"),
    karaCkpt: pick(paths.karaCkpt, MSST + "/pretrain/mel_band_roformer_karaoke_becruily.ckpt"),
    dereverbCfg: pick(paths.dereverbCfg, MSST + "/configs/dereverb_mel_band_roformer_anvuew.yaml"),
    dereverbCkpt: pick(paths.dereverbCkpt, MSST + "/pretrain/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt")
  };
  const fromShelf = (id) => {
    if (!id) return null;
    const m = shelf.model(id);
    if (!m?.msst) return null;
    const cands = [
      { cfg: join8(MSST, "pretrain", m.msst.config), ckpt: join8(MSST, "pretrain", m.msst.checkpoint) },
      { cfg: join8(shelf.dir, id, m.msst.config), ckpt: join8(shelf.dir, id, m.msst.checkpoint) }
    ];
    for (const { cfg, ckpt } of cands) {
      if (existsSync4(cfg) && existsSync4(ckpt)) return { type: m.msst.type, config: cfg, checkpoint: ckpt };
    }
    return null;
  };
  const needModel = (id, name2) => {
    const e = fromShelf(id);
    if (!e) throw new Error(`\u8FD9\u4E2A\u914D\u65B9\u8981\u7528\u5C0F\u6A21\u578B\u300C${name2}\u300D\uFF0C\u4F46\u8FD8\u6CA1\u4E0B\u8F7D\u3002\u53BB\u300C\u5B66\u6B4C\u8BBE\u7F6E \u2192 \u6A21\u578B\u8D27\u67B6\u300D\u4E0B\u8F7D\u5B83\uFF0C\u6216\u8005\u6362\u56DE\u63A8\u8350\u914D\u65B9`);
    return e;
  };
  const sep3 = use.separate === "logic-roformer" ? { type: "bs_roformer", config: GPU.logicCfg, checkpoint: GPU.logicCkpt, msst: true } : use.separate === "sep-deux" ? { type: "mel_band_roformer", config: MSST + "/configs/config_deux_becruily.yaml", checkpoint: MSST + "/pretrain/becruily_deux.ckpt", msst: true } : { ...needModel(use.separate, "PolarFormer \u5206\u79BB"), msst: false };
  const kara = use.karaoke === "kara-becruily" ? { type: "mel_band_roformer", config: GPU.karaCfg, checkpoint: GPU.karaCkpt } : use.karaoke === "kara-frazer" ? { type: "bs_roformer", config: MSST + "/configs/config_karaoke_frazer_becruily.yaml", checkpoint: MSST + "/pretrain/bs_roformer_karaoke_frazer_becruily.ckpt" } : use.karaoke ? needModel(use.karaoke, "\u62C6\u4E3B\u5531") : null;
  const derev = use.dereverb ? use.dereverb === "derev-anvuew" ? { type: "mel_band_roformer", config: GPU.dereverbCfg, checkpoint: GPU.dereverbCkpt } : needModel(use.dereverb, "\u53BB\u6DF7\u54CD") : null;
  if (!existsSync4(GPU.py)) throw new Error("\u8FD8\u6CA1\u88C5\u5206\u79BB\u6A21\u578B\uFF1A\u627E\u4E0D\u5230 " + GPU.py + "\u3002\u53BB\u5B66\u6B4C\u9875\u70B9\u4E00\u6B21\u300C\u4E00\u952E\u51C6\u5907\u300D");
  if (!existsSync4(GPU.home)) throw new Error("\u8FD8\u6CA1\u88C5\u5206\u79BB\u6A21\u578B\uFF1A" + GPU.home + " \u4E0D\u5B58\u5728\u3002\u53BB\u5B66\u6B4C\u9875\u70B9\u4E00\u6B21\u300C\u4E00\u952E\u51C6\u5907\u300D\uFF0C\u5B83\u4F1A\u81EA\u52A8\u88C5\uFF08\u7EA6 1.8GB\uFF09");
  const karaChecks = kara?.type === "bs_roformer" ? [["\u62C6\u4E3B\u5531\u7684\u914D\u7F6E\uFF08frazer\uFF09", kara.config], ["\u62C6\u4E3B\u5531\u7684\u6743\u91CD\uFF08frazer\uFF09", kara.checkpoint]] : [["\u62C6\u4E3B\u5531\u7684\u914D\u7F6E\uFF08karaCfg\uFF09", GPU.karaCfg], ["\u62C6\u4E3B\u5531\u7684\u6743\u91CD\uFF08karaCkpt\uFF09", GPU.karaCkpt]];
  if (sep3.msst) for (const [label, v] of [
    ...use.separate === "logic-roformer" ? [
      ["\u5206\u79BB\u7684\u516D\u8F68\u914D\u7F6E\uFF08logicCfg\uFF09", GPU.logicCfg],
      ["\u516D\u8F68\u6743\u91CD\uFF08logicCkpt\uFF09", GPU.logicCkpt]
    ] : [],
    ...use.separate === "sep-deux" ? [
      ["deux \u7684\u914D\u7F6E", MSST + "/configs/config_deux_becruily.yaml"],
      ["deux \u7684\u6743\u91CD", MSST + "/pretrain/becruily_deux.ckpt"]
    ] : [],
    ...karaChecks,
    ["\u53BB\u6DF7\u54CD\u7684\u914D\u7F6E\uFF08dereverbCfg\uFF09", GPU.dereverbCfg],
    ["\u53BB\u6DF7\u54CD\u7684\u6743\u91CD\uFF08dereverbCkpt\uFF09", GPU.dereverbCkpt]
  ]) {
    if (!existsSync4(v)) throw new Error(`\u8FD8\u7F3A\u300C${label}\u300D\uFF1A${v} \u4E0D\u5B58\u5728\u3002\u7559\u7A7A\u7528\u63D2\u4EF6\u88C5\u7684\u90A3\u5957\uFF0C\u6216\u53BB\u300C\u5B66\u6B4C\u8BBE\u7F6E \u2192 \u8DEF\u5F84\u300D\u586B\u5BF9`);
  }
  const config = {
    msstPython: GPU.py,
    msstDir: GPU.home,
    msstEntry: GPU.entry,
    separator: { type: sep3.type, config: sep3.config, checkpoint: sep3.checkpoint },
    separateInstrumental: use.separate === "sep-deux",
    ...kara ? { karaoke: kara } : {},
    ...derev ? { dereverb: derev } : {},
    python: setup.python,
    home: dataDir2,
    opentune: use.opentune === true,
    model: voice?.model ?? "",
    ...use.lyrics ? { whisperModel: shelf.path(use.lyrics) } : {},
    pitchFix: use.pitch,
    svc: svcFor(use, setup),
    steps: chainOf(use)
  };
  const key = use.key === "auto" ? null : use.key === "none" ? 0 : Number(use.key) || 0;
  return { config, key };
}

// src/setup.ts
import { spawn as spawn5, spawnSync } from "node:child_process";
import { chmodSync, createReadStream as createReadStream2, createWriteStream as createWriteStream3, existsSync as existsSync5, openSync as openSync2, readSync, closeSync as closeSync2, readFileSync as readFileSync3, statSync } from "node:fs";
import { chmod, copyFile as copyFile2, cp, link as link2, mkdir as mkdir3, readFile as readFile5, readdir as readdir3, rename as rename2, rm, unlink as unlink2, writeFile as writeFile4 } from "node:fs/promises";
import { join as join9 } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { createHash as createHash2 } from "node:crypto";
var TSINGHUA = "https://pypi.tuna.tsinghua.edu.cn/simple";
var PY_MIRROR = "https://registry.npmmirror.com/-/binary/python-build-standalone";
var TORCH = "2.11.0";
var TORCH_AMD = "2.10.0";
var AMD_FLAVOR = "rocm7.13.0";
var AMD_INDEX = "https://repo.amd.com/rocm/whl-multi-arch/";
var AMD_MIRROR = "https://mirrors.nju.edu.cn/rocm-pypi";
var OPENTUNE_REPO = "https://modelscope.cn/api/v1/models/xiaomanla2026/opentune-control/repo?Revision=master&FilePath=";
var OPENTUNE_REPO_INTL = "https://modelscope.ai/api/v1/models/xiaomanla2026/opentune-control/repo?Revision=master&FilePath=";
var OPENTUNE_FILES = [
  { name: "OpenTune.exe", size: 39339520, sha256: "ad4919ba321d2bb278d41fa8453c83d4958809e9e7f2f0705fc43c9f8f470fc9" },
  { name: "OpenTuneOnnxRuntime_1_24_4.dll", size: 17328152, sha256: "e7eedec6a6f26dc39dc948276a75ef6d2bee3fff944d874ceed0bbd3b97bff40" },
  { name: "DirectML.dll", size: 18527776, sha256: "9c9e6d822561c6c41b90e6994b3e8857cf1d66dbfb1e0c4c799c7c89b4e92da1" },
  { name: "fcpe.onnx", size: 43340548, sha256: "013b507acd406de122b61ee497300ac6be082511101bc2136b886e48d9737e5d" },
  { name: "hifigan.onnx", size: 56616643, sha256: "b297c0c790dbcfe6b2123d87cc20bf8718969f91ffa3170a198c8fb53686155d" }
];
function verifyFile(p, size, sha2562) {
  if (!existsSync5(p) || statSync(p).size !== size) return false;
  if (!sha2562) return true;
  const h = createHash2("sha256");
  const fd = openSync2(p, "r");
  try {
    const buf = Buffer.alloc(4 * 1024 * 1024);
    let n;
    while ((n = readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    closeSync2(fd);
  }
  return h.digest("hex") === sha2562;
}
var ASR_CLI_NAME = process.platform === "win32" ? "audiocpp_cli.exe" : "audiocpp_cli";
var AUDIOCPP_VERSION = "v0.9.6";
var AUDIOCPP_ASSET = process.platform === "win32" ? "windows-x64-vulkan.zip" : "ubuntu-x64-vulkan-portable.tar.gz";
var AUDIOCPP_URLS = [
  `https://gh-proxy.com/https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
  `https://ghfast.top/https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
  `https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`
];
var ASR_MODELS = [
  {
    name: "qwen3-asr-1.7b-q8_0.gguf",
    size: 2473017600,
    urls: [
      "https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf",
      "https://modelscope.ai/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf",
      "https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf",
      "https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf"
    ]
  },
  {
    name: "qwen3-forced-aligner-0.6b-q8_0.gguf",
    size: 1142622368,
    urls: [
      "https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf",
      "https://modelscope.ai/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf",
      "https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf"
    ]
  }
];
var DDSP_SRC_URLS = [
  "https://ghfast.top/https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip",
  "https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip"
];
var CONTENTVEC_URLS = [
  "https://huggingface.co/lengyue233/content-vec-best/resolve/main/pytorch_model.bin",
  "https://hf-mirror.com/lengyue233/content-vec-best/resolve/main/pytorch_model.bin"
];
var NSF_URLS = [
  "https://ghfast.top/https://github.com/openvpi/vocoders/releases/download/pc-nsf-hifigan-44.1k-hop512-128bin-2025.02/pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.zip",
  "https://github.com/openvpi/vocoders/releases/download/pc-nsf-hifigan-44.1k-hop512-128bin-2025.02/pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.zip"
];
var PRETRAIN_PACKS = [
  { id: "ddsp6.3_6x512_6x512", auxLayers: 6, auxChans: 512, layers: 6, chans: 512, size: 98915227 },
  { id: "ddsp6.3_6x512_6x768", auxLayers: 6, auxChans: 512, layers: 6, chans: 768, size: 149364635 },
  { id: "ddsp6.3_6x512_6x1024", auxLayers: 6, auxChans: 512, layers: 6, chans: 1024, size: 219737219 },
  { id: "ddsp6.3_6x512_10x2048", auxLayers: 6, auxChans: 512, layers: 10, chans: 2048, size: 1037295691 },
  { id: "ddsp6.3_6x1024_6x1024", auxLayers: 6, auxChans: 1024, layers: 6, chans: 1024, size: 329303339 },
  { id: "ddsp6.3_10x1024_6x1024", auxLayers: 10, auxChans: 1024, layers: 6, chans: 1024, size: 413847323 },
  { id: "ddsp6.3_10x1024_6x512", auxLayers: 10, auxChans: 1024, layers: 6, chans: 512, size: 293025291 }
];
var pretrainUrls = (id) => [
  `https://hf-mirror.com/SVCFusion/DDSP6.3-Pretrain/resolve/main/${id}.sf_dlc`,
  `https://huggingface.co/SVCFusion/DDSP6.3-Pretrain/resolve/main/${id}.sf_dlc`
];
var RMVPE_URLS = [
  "https://hf-mirror.com/yxlllc/RMVPE/resolve/main/rmvpe.pt",
  "https://huggingface.co/yxlllc/RMVPE/resolve/main/rmvpe.pt"
];
var SEP_MODELS = [
  {
    name: "dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt",
    size: 913107578,
    urls: [
      "https://hf-mirror.com/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt",
      "https://huggingface.co/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt"
    ]
  },
  {
    name: "MelBandRoformer.ckpt",
    size: 913106900,
    urls: [
      "https://hf-mirror.com/KimberleyJSN/melbandroformer/resolve/main/MelBandRoformer.ckpt",
      "https://huggingface.co/KimberleyJSN/melbandroformer/resolve/main/MelBandRoformer.ckpt"
    ]
  },
  {
    name: "config_vocals_mel_band_roformer_kj.yaml",
    size: 1721,
    urls: [
      "https://ghfast.top/https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml",
      "https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml"
    ]
  },
  {
    name: "mel_band_roformer_karaoke_becruily.ckpt",
    size: 1719139254,
    urls: [
      "https://hf-mirror.com/becruily/mel-band-roformer-karaoke/resolve/main/mel_band_roformer_karaoke_becruily.ckpt",
      "https://huggingface.co/becruily/mel-band-roformer-karaoke/resolve/main/mel_band_roformer_karaoke_becruily.ckpt"
    ]
  },
  {
    name: "config_karaoke_becruily.yaml",
    size: 1724,
    urls: [
      "https://hf-mirror.com/becruily/mel-band-roformer-karaoke/resolve/main/config_karaoke_becruily.yaml",
      "https://huggingface.co/becruily/mel-band-roformer-karaoke/resolve/main/config_karaoke_becruily.yaml"
    ]
  }
];
var Setup = class {
  constructor(root, engineSrc, onChange, asrPaths, sepTarget, svcUrl, pitchEngine) {
    this.root = root;
    this.engineSrc = engineSrc;
    this.onChange = onChange;
    this.asrPaths = asrPaths;
    this.sepTarget = sepTarget;
    this.svcUrl = svcUrl;
    this.pitchEngine = pitchEngine;
  }
  root;
  engineSrc;
  onChange;
  asrPaths;
  sepTarget;
  svcUrl;
  pitchEngine;
  steps = [
    { id: "gpu", name: "\u770B\u770B\u663E\u5361", state: "pending" },
    { id: "uv", name: "\u5B89\u88C5\u5DE5\u5177 uv", state: "pending" },
    { id: "python", name: "\u5B89\u88C5 Python 3.11", state: "pending" },
    { id: "venv", name: "\u5EFA\u5B66\u6B4C\u4E13\u7528\u73AF\u5883", state: "pending" },
    { id: "torch", name: "\u5B89\u88C5 PyTorch\uFF08\u7EA6 3 GB\uFF09", state: "pending" },
    { id: "deps", name: "\u5B89\u88C5\u5176\u4F59\u4F9D\u8D56", state: "pending" },
    { id: "code", name: "\u653E\u597D\u5B66\u6B4C\u5F15\u64CE", state: "pending" },
    { id: "sep", name: "\u88C5\u5206\u79BB\u6A21\u578B\uFF08\u63A8\u8350\u914D\u65B9\u7EA6 3.5 GB\uFF09", state: "pending" },
    { id: "asr", name: "\u88C5\u542C\u8BCD\u7EC4\u4EF6\uFF08\u63A8\u8350\u914D\u65B9\u88C5\uFF0C\u7EA6 3.6 GB\uFF09", state: "pending" },
    { id: "bridge", name: "\u67B6\u597D\u6362\u58F0\u6865", state: "pending" },
    { id: "svc", name: "\u88C5\u6362\u58F0\u5F15\u64CE\uFF08\u7EA6 770 MB\uFF09", state: "pending" },
    { id: "pretrain", name: "\u88C5\u5E95\u6A21\uFF08\u7EA6 1 GB\uFF09", state: "pending" },
    { id: "opentune", name: "\u88C5\u4FEE\u97F3\u8F6F\u4EF6 OpenTune\uFF08\u7EA6 200 MB\uFF09", state: "pending" },
    { id: "voice", name: "\u88C5\u9ED8\u8BA4\u97F3\u8272\u5C0F\u6EE1\uFF08\u7EA6 1.0 GB\uFF09", state: "pending" },
    { id: "check", name: "\u81EA\u68C0", state: "pending" }
  ];
  running = false;
  gpu = null;
  gpuTried = false;
  /** data directory (root is engine/ under the data directory) */
  get home() {
    return join9(this.root, "..");
  }
  get python() {
    return process.platform === "win32" ? join9(this.root, "venv", "Scripts", "python.exe") : join9(this.root, "venv", "bin", "python");
  }
  get codeDir() {
    return join9(this.root, "code");
  }
  /** check the GPU only once (the status page asks every time; cache after one check; cache "no GPU" too, don't spawn repeatedly) */
  async ensureGpu() {
    if (!this.gpuTried) {
      this.gpuTried = true;
      this.gpu = await detectGpu();
    }
    return this.gpu;
  }
  get uv() {
    return join9(this.root, process.platform === "win32" ? "uv.exe" : "uv");
  }
  get readyFile() {
    return join9(this.root, "ready.json");
  }
  /** whether it's installed (self-check passed once, and Python is still there) */
  async ready() {
    try {
      const info = JSON.parse(await readFile5(this.readyFile, "utf8"));
      return { ok: existsSync5(this.python) && existsSync5(join9(this.codeDir, "msst")), info };
    } catch {
      return { ok: false };
    }
  }
  mark(id, state, detail, sec) {
    const s = this.steps.find((x) => x.id === id);
    s.state = state;
    s.detail = detail;
    if (sec !== void 0) s.sec = sec;
    this.onChange();
  }
  /** install from scratch (already-done steps pass quickly); only one run at a time */
  async install(opts = {}) {
    if (this.running) return;
    this.running = true;
    this.gpuTried = false;
    for (const s of this.steps) {
      s.state = "pending";
      s.detail = void 0;
      s.sec = void 0;
    }
    this.onChange();
    try {
      await mkdir3(this.root, { recursive: true });
      await this.step("gpu", async () => {
        const gpu = await this.ensureGpu();
        if (!gpu) return "\u6CA1\u627E\u5230\u72EC\u7ACB\u663E\u5361\uFF08N \u5361/A \u5361\u90FD\u6CA1\u6709\uFF09\uFF1A\u5206\u79BB\u4E00\u9996\u6B4C\u8981\u51E0\u4E2A\u5C0F\u65F6\uFF0C\u8FD9\u5957\u63D2\u4EF6\u4E0D\u63A8\u8350\u88C5";
        if (gpu.vendor === "amd") return `${gpu.name}\uFF08AMD\uFF09\uFF1A\u4F1A\u88C5 AMD \u5B98\u65B9 ROCm \u7248 torch\uFF082.10+rocm7.13\uFF09\uFF0C\u5206\u79BB/\u4FEE\u97F3/\u8BAD\u7EC3\u90FD\u8D70\u663E\u5361${/6\d{3}/.test(gpu.name) ? "\u3002\u6CE8\u610F\uFF1A6000 \u7CFB\uFF08RDNA2\uFF09\u5728 Windows \u4E0A\u7684 ROCm \u652F\u6301\u662F\u5B9E\u9A8C\u6027\u7684\uFF0C\u5B66\u6B4C\u65F6\u53EF\u80FD\u9A71\u52A8\u5D29\u6E83\u3001\u751A\u81F3\u7535\u8111\u91CD\u542F" : ""}`;
        return `${gpu.name}\uFF0C\u663E\u5B58 ${Math.round(gpu.memoryMB / 1024)} GB\uFF0C\u9A71\u52A8 ${gpu.driver}`;
      });
      await this.step("uv", () => this.installUv());
      const env = this.env();
      await this.step("python", async () => {
        try {
          await run3(this.uv, ["python", "install", "3.11"], env);
        } catch {
          await run3(this.uv, ["python", "install", "3.11"], env);
        }
        return "Python 3.11";
      });
      await this.step("venv", async () => {
        if (existsSync5(this.python)) return "\u5DF2\u7ECF\u6709\u4E86";
        await run3(this.uv, ["venv", join9(this.root, "venv"), "--python", "3.11"], env);
        return "";
      });
      await this.step("torch", async () => {
        const have = await run3(this.python, ["-c", "import torch; print(torch.__version__)"], env).then((o) => o.trim(), () => "");
        if (this.gpu?.vendor === "amd") {
          if (have.startsWith(TORCH_AMD) && have.includes("+rocm")) return `PyTorch ${have}\uFF08AMD ROCm\uFF0C\u5DF2\u7ECF\u6709\u4E86\uFF09`;
          const pkgs2 = [`torch==${TORCH_AMD}+${AMD_FLAVOR}`, `torchaudio==${TORCH_AMD}+${AMD_FLAVOR}`];
          const base2 = ["pip", "install", "--python", this.python, ...pkgs2, ...have ? ["--reinstall-package", "torch", "--reinstall-package", "torchaudio"] : []];
          const chan = amdChannel(this.gpu.name);
          try {
            await run3(this.uv, [...base2, "--index-url", `${AMD_MIRROR}/${chan}/`, "--extra-index-url", TSINGHUA, "--index-strategy", "unsafe-best-match"], env);
            return `PyTorch ${TORCH_AMD}+${AMD_FLAVOR}\uFF08AMD ROCm\uFF0C\u56FD\u5185\u955C\u50CF\uFF09`;
          } catch {
            await run3(this.uv, [...base2, "--index-url", AMD_INDEX, "--extra-index-url", TSINGHUA, "--index-strategy", "unsafe-best-match"], env);
            return `PyTorch ${TORCH_AMD}+${AMD_FLAVOR}\uFF08AMD ROCm\uFF0C\u5B98\u65B9\u6E90\uFF09`;
          }
        }
        const flavor = this.gpu?.vendor === "nvidia" ? Number(this.gpu.driver.split(".")[0]) >= 570 ? "cu128" : "cu126" : "cpu";
        if (have.startsWith(TORCH) && have.includes(`+${flavor}`)) return `PyTorch ${have}\uFF08\u5DF2\u7ECF\u6709\u4E86\uFF09`;
        const pkgs = [`torch==${TORCH}`, `torchaudio==${TORCH}`];
        const base = ["pip", "install", "--python", this.python, ...pkgs, ...have ? ["--reinstall-package", "torch", "--reinstall-package", "torchaudio"] : []];
        try {
          await run3(this.uv, [...base, "--index-url", `https://download.pytorch.org/whl/${flavor}`], env);
        } catch {
          await run3(this.uv, [...base, "--index-url", TSINGHUA, "--find-links", `https://mirrors.aliyun.com/pytorch-wheels/${flavor}/`], env);
        }
        return `PyTorch ${TORCH}\uFF08${flavor}\uFF09`;
      });
      await this.step("deps", async () => {
        const depsOk = await run3(this.python, ["-c", DEPS_CHECK], env).then(() => true, () => false);
        if (!depsOk) await run3(this.uv, ["pip", "install", "--python", this.python, "-r", join9(this.engineSrc, "requirements.txt"), "--index-url", TSINGHUA], env);
        const ff = (await run3(this.python, ["-c", "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"], env)).trim().split(/\r?\n/).pop().trim();
        await mkdir3(join9(this.root, "bin"), { recursive: true });
        const ffTo = join9(this.root, "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
        await copyFile2(ff, ffTo);
        if (process.platform !== "win32") await chmod(ffTo, 493);
        if (!depsOk) await run3(this.uv, ["cache", "clean"], env).catch(() => "");
        return "";
      });
      await this.step("code", async () => {
        await rm(this.codeDir, { recursive: true, force: true });
        await cp(this.engineSrc, this.codeDir, { recursive: true });
        return "";
      });
      await this.step("sep", () => this.installSep({ weights: opts.sep, dir: opts.dir }));
      if (opts.asr === false) this.mark("asr", "skipped", "\u5F53\u524D\u914D\u65B9\u4E0D\u7528\u542C\u8BCD\u7EC4\u4EF6");
      else await this.step("asr", () => this.installAsr({ dir: opts.dir }));
      await this.step("bridge", () => this.installBridge());
      await this.step("svc", () => this.installSvc());
      if (opts.pretrain === false) this.mark("pretrain", "skipped", "\u5F53\u524D\u914D\u65B9\u4E0D\u88C5\u5E95\u6A21\uFF08\u8BAD\u7EC3\u65F6\u5728\u8BAD\u7EC3\u9875\u81EA\u5DF1\u9009\u3001\u81EA\u5DF1\u4E0B\uFF09");
      else await this.step("pretrain", () => this.installPretrain());
      if (opts.opentune === false) this.mark("opentune", "skipped", "\u5F53\u524D\u914D\u65B9\u4E0D\u88C5\u4FEE\u97F3\u8F6F\u4EF6");
      else await this.step("opentune", () => this.installOpenTune());
      if (opts.defaultVoice === false) this.mark("voice", "skipped", "\u5F53\u524D\u914D\u65B9\u4E0D\u88C5\u9ED8\u8BA4\u97F3\u8272");
      else await this.step("voice", () => this.installDefaultVoice());
      await this.step("check", async () => {
        const out = await run3(this.python, ["-c", CHECK], env);
        const info = JSON.parse(out.trim().split("\n").pop());
        await writeFile4(this.readyFile, JSON.stringify({ ...info, at: Date.now() }, null, 2));
        return info.cuda ? `\u80FD\u7528\u663E\u5361\uFF1A${info.device}` : "\u53EA\u80FD\u7528 CPU\uFF08\u4F1A\u5F88\u6162\uFF09";
      });
    } finally {
      this.running = false;
      this.onChange();
    }
  }
  async step(id, body) {
    const t = Date.now();
    this.mark(id, "running");
    try {
      const r = await body();
      const detail = typeof r === "string" ? r : r.detail;
      this.mark(id, typeof r === "string" ? "done" : r.state, detail, Math.round((Date.now() - t) / 1e3));
    } catch (err) {
      this.mark(id, "failed", err.message.slice(-400), Math.round((Date.now() - t) / 1e3));
      throw err;
    }
  }
  env() {
    return {
      ...process.env,
      UV_PYTHON_INSTALL_MIRROR: PY_MIRROR,
      UV_PYTHON_INSTALL_DIR: join9(this.root, "python"),
      UV_CACHE_DIR: join9(this.root, "uv-cache"),
      UV_LINK_MODE: "copy",
      UV_HTTP_TIMEOUT: "120",
      PYTHONUTF8: "1"
    };
  }
  /**
   * Voice-conversion bridge: place the plugin's bridge/ (dependency-free Node, 52KB) at <data dir>/bridge and start it.
   * The bridge only forwards and queues; the actual voice-conversion engine (Diffusion-SVC / DDSP) needs the user's own environment,
   * and without it learning still works — output the original voice; the user can fill in their own voice-conversion service address in settings any time.
   */
  /**
   * The bridge dies together with DSH when it restarts (its process still sits in DSH's job object).
   * Plugins call this on start: if the bridge was already installed, bring it back up; never touch
   * a fresh install (the one-click prep does that).
   */
  async ensureBridge() {
    if (!existsSync5(join9(this.home, "bridge", "server.mjs"))) return "\u8FD8\u6CA1\u88C5\u8FC7\u6865\uFF0C\u8DF3\u8FC7";
    const r = await this.installBridge();
    return typeof r === "string" ? r : r.detail;
  }
  /** 桥的地址：设置里填了就用填的；没填就看桥自己写的 port（它可能从 9881 往后让过端口）；都没有才回到 9881 */
  resolvedSvcUrl() {
    const explicit = (this.svcUrl?.() ?? "").trim();
    if (explicit) return explicit.replace(/\/+$/, "");
    try {
      const port = readFileSync3(join9(this.home, "bridge", "port"), "utf8").trim();
      if (port) return `http://127.0.0.1:${port}`;
    } catch {
    }
    return "http://127.0.0.1:9881";
  }
  async installBridge() {
    const health = async () => {
      try {
        const base = this.resolvedSvcUrl();
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2e3) });
        return await r.json();
      } catch {
        return null;
      }
    };
    const dst = join9(this.home, "bridge");
    const svcDir = join9(this.home, "svc");
    if (existsSync5(svcDir) && !existsSync5(join9(svcDir, "ddsp63_server.py"))) {
      const srv63 = fileURLToPath(new URL("../bridge/ddsp63_server.py", import.meta.url));
      if (existsSync5(srv63)) await copyFile2(srv63, join9(svcDir, "ddsp63_server.py")).catch(() => "");
    }
    const mine = existsSync5(join9(dst, "server.mjs"));
    const alive = await health();
    const rightHome = !alive?.home || alive.home === dst;
    if (alive && mine && rightHome) return alive.ready ? `\u6865\u5DF2\u7ECF\u5728\u8DD1\uFF08\u6362\u58F0\u5F15\u64CE ${alive.engine || "\u5C31\u7EEA"}\uFF09` : "\u6865\u5DF2\u7ECF\u5728\u8DD1\uFF08\u5F15\u64CE\u7A7A\u95F2\uFF0C\u6362\u58F0\u65F6\u81EA\u5DF1\u8D77\uFF09";
    const src = fileURLToPath(new URL("../bridge", import.meta.url));
    if (!existsSync5(join9(src, "server.mjs"))) {
      return { detail: "\u63D2\u4EF6\u5305\u91CC\u6CA1\u6709 bridge/\uFF0C\u8DF3\u8FC7\uFF08\u4E0D\u5F71\u54CD\u5B66\u6B4C\uFF0C\u4F1A\u7528\u539F\u58F0\uFF09", state: "skipped" };
    }
    await mkdir3(dst, { recursive: true });
    for (const f of ["server.mjs", "dsvc_server.py", "README.md"]) {
      if (existsSync5(join9(src, f))) await copyFile2(join9(src, f), join9(dst, f));
    }
    const bin = ["node", "node.exe"].find((c) => spawnSync(c, ["-v"], { windowsHide: true }).status === 0);
    if (!bin) return { detail: "\u6CA1\u627E\u5230 Node.js\uFF0C\u6865\u6CA1\u8D77\uFF08\u53EF\u4EE5\u5728\u8BBE\u7F6E\u91CC\u586B\u4F60\u81EA\u5DF1\u7684\u6362\u58F0\u670D\u52A1\u5730\u5740\uFF09", state: "skipped" };
    const log = openSync2(join9(this.home, "bridge.log"), "a");
    try {
      const port = (() => {
        try {
          return new URL(this.resolvedSvcUrl()).port || "9881";
        } catch {
          return "9881";
        }
      })();
      const ownEngine = existsSync5(join9(this.home, "svc", "ddsp63_server.py"));
      spawn5(bin, [join9(dst, "server.mjs")], {
        detached: true,
        stdio: ["ignore", log, log],
        windowsHide: true,
        env: {
          ...process.env,
          SVC_HOME: dst,
          ...ownEngine ? { DSVC_HOME: join9(this.home, "svc"), DSVC_PY: this.python } : {},
          DSVC_PITCH: this.pitchEngine?.() ?? "fcpe",
          PORT: port
        }
      }).unref();
    } catch (e) {
      return { detail: `\u6865\u8D77\u4E0D\u6765\uFF1A${e.message}`, state: "skipped" };
    }
    await new Promise((r) => setTimeout(r, 2500));
    const up = await health();
    if (!up) return { detail: "\u6865\u6CA1\u8D77\u6765\uFF08\u770B\u6570\u636E\u76EE\u5F55\u91CC\u7684 bridge.log\uFF09", state: "skipped" };
    return up.ready ? `\u6865\u8D77\u597D\u4E86\uFF08\u6362\u58F0\u5F15\u64CE ${up.engine || "\u5C31\u7EEA"}\uFF09` : "\u6865\u8D77\u597D\u4E86\uFF0C\u4F46\u6362\u58F0\u5F15\u64CE\u6CA1\u914D\uFF08\u60F3\u6362\u6210\u4F60\u5531\u7684\u97F3\u8272\u5F97\u6709\u81EA\u5DF1\u7684 Diffusion-SVC \u73AF\u5883\uFF0C\u89C1\u6587\u6863\uFF09";
  }
  /** Voice-conversion engine: official DDSP-SVC 6.3 source + official pretrained + our ddsp_server.py.
   *  Other people's timbre models must be trained with the official flow (preprocess.py → train_reflow.py), then set DSVC_CKPT. */
  async installSvc() {
    const dir = join9(this.home, "svc");
    const depsOk = await run3(
      this.python,
      ["-c", "import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml"],
      { ...process.env, cwd: dir }
    ).then(() => true, () => false);
    if (existsSync5(join9(dir, "ddsp", "vocoder.py")) && depsOk) {
      const one = fileURLToPath(new URL("../bridge/preprocess_one.py", import.meta.url));
      if (existsSync5(one) && !existsSync5(join9(dir, "preprocess_one.py"))) await copyFile2(one, join9(dir, "preprocess_one.py")).catch(() => "");
      const srv63 = fileURLToPath(new URL("../bridge/ddsp63_server.py", import.meta.url));
      if (existsSync5(srv63) && !existsSync5(join9(dir, "ddsp63_server.py"))) await copyFile2(srv63, join9(dir, "ddsp63_server.py")).catch(() => "");
      return `\u6362\u58F0\u5F15\u64CE\u6E90\u7801\u5DF2\u7ECF\u5728\uFF08${dir}\uFF09\uFF0C\u6A21\u578B\u8981\u4F60\u81EA\u5DF1\u8BAD`;
    }
    const unzip = async (zip, to) => {
      await mkdir3(to, { recursive: true });
      if (process.platform === "win32") {
        await run3("powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${to}' -Force`], process.env);
      } else {
        await run3("unzip", ["-o", "-q", zip, "-d", to], process.env);
      }
    };
    try {
      await mkdir3(dir, { recursive: true });
      const srcZip = join9(this.home, "ddsp-svc-63.zip");
      const tmp = join9(this.home, "_svc_unzip");
      await rm(tmp, { recursive: true, force: true });
      await downloadAny(DDSP_SRC_URLS, srcZip);
      await unzip(srcZip, tmp);
      const inner = (await readdir3(tmp)).find((n) => existsSync5(join9(tmp, n, "ddsp", "vocoder.py")));
      if (!inner) throw new Error("\u6E90\u7801\u5305\u91CC\u6CA1\u627E\u5230 ddsp/vocoder.py");
      await cp(join9(tmp, inner), dir, { recursive: true });
      await rm(tmp, { recursive: true, force: true });
      const srv63 = fileURLToPath(new URL("../bridge/ddsp63_server.py", import.meta.url));
      if (existsSync5(srv63) && !existsSync5(join9(dir, "ddsp63_server.py"))) await copyFile2(srv63, join9(dir, "ddsp63_server.py")).catch(() => "");
      await unlink2(srcZip).catch(() => "");
      const pre = join9(dir, "pretrain");
      await mkdir3(join9(pre, "contentvec"), { recursive: true });
      const cv = join9(pre, "contentvec", "pytorch_model.bin");
      if (!existsSync5(cv)) {
        let lastErr = null;
        for (const url of CONTENTVEC_URLS) {
          try {
            await downloadTo(url, cv);
            lastErr = null;
            break;
          } catch (e) {
            lastErr = e;
          }
        }
        if (lastErr) throw lastErr;
      }
      const cvAlias = join9(pre, "contentvec", "checkpoint_best_legacy_500.pt");
      if (existsSync5(cv) && !existsSync5(cvAlias)) {
        try {
          await link2(cv, cvAlias);
        } catch {
          await copyFile2(cv, cvAlias).catch(() => "");
        }
      }
      if (this.pitchEngine?.() === "rmvpe") {
        const rp = join9(pre, "rmvpe", "model.pt");
        if (!existsSync5(rp)) {
          await mkdir3(join9(pre, "rmvpe"), { recursive: true });
          await downloadAny(RMVPE_URLS, rp);
        }
      }
      if (!existsSync5(join9(pre, "nsf_hifigan", "model"))) {
        const z = join9(this.home, "nsf_hifigan.zip");
        await downloadAny(NSF_URLS, z);
        const ntmp = join9(this.home, "_nsf_unzip");
        await rm(ntmp, { recursive: true, force: true });
        await unzip(z, ntmp);
        const ndir = (await readdir3(ntmp)).find((n) => existsSync5(join9(ntmp, n, "model.ckpt")));
        if (ndir) {
          await mkdir3(join9(pre, "nsf_hifigan"), { recursive: true });
          await cp(join9(ntmp, ndir), join9(pre, "nsf_hifigan"), { recursive: true });
          await rename2(join9(pre, "nsf_hifigan", "model.ckpt"), join9(pre, "nsf_hifigan", "model"));
        }
        await rm(ntmp, { recursive: true, force: true });
        await unlink2(z).catch(() => "");
      }
      const srv = fileURLToPath(new URL("../bridge/ddsp_server.py", import.meta.url));
      if (existsSync5(srv)) await copyFile2(srv, join9(dir, "ddsp_server.py"));
      const one = fileURLToPath(new URL("../bridge/preprocess_one.py", import.meta.url));
      if (existsSync5(one)) await copyFile2(one, join9(dir, "preprocess_one.py"));
      const env = process.env;
      const probe = await run3(this.python, ["-c", "import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml, yt_dlp"], env).then(() => true, () => false);
      if (!probe) {
        await run3(this.uv, ["pip", "install", "--python", this.python, "fastapi", "uvicorn", "python-multipart", "torchcrepe", "torchfcpe", "pyworld", "praat-parselmouth", "soundfile", "resampy", "scikit-learn", "transformers", "PyYAML", "yt-dlp", "--index-url", TSINGHUA], env);
      }
      await run3(this.python, ["-c", "import ddsp.vocoder, reflow.vocoder"], { ...env, cwd: dir, PYTHONPATH: dir });
      return `DDSP-SVC 6.3 \u5F15\u64CE\uFF08${dir}\uFF09\uFF1A\u6E90\u7801 + \u5B98\u65B9\u9884\u8BAD\u7EC3 + \u6211\u4EEC\u7684 ddsp_server.py\uFF1B\u97F3\u8272\u6A21\u578B\u8981\u4F60\u81EA\u5DF1\u8BAD`;
    } catch (err) {
      return { state: "skipped", detail: `\u6CA1\u88C5\u6210\uFF1A${err.message.slice(-220)}\uFF08\u4E0D\u5F71\u54CD\u5B66\u6B4C\uFF0C\u53EA\u662F\u6CA1\u6362\u6210\u4F60\u5531\u7684\u97F3\u8272\uFF09` };
    }
  }
  /** DDSP-SVC 6.3 base model: so training fine-tunes from a model that already sings, instead of from scratch
   *  (scratch + a few minutes of audio = the noisy-tail / timbre-drift models from 2026-12-04).
   *  .sf_dlc is a zip; Windows tar (bsdtar) unpacks it. Result: <data>/svc/pretrain/ddsp63_2048x10.pt,
   *  and the trainer copies it into the experiment as model_0.pt. */
  /** installed / missing pretrain packages (the training page's picker reads this) */
  pretrainState() {
    const dir = join9(this.home, "svc", "pretrain");
    return PRETRAIN_PACKS.map((p) => ({ id: p.id, size: p.size, ready: existsSync5(join9(dir, `${p.id}.pt`)) }));
  }
  /** OpenTune 带控制接口的构建：从 ModelScope 公开仓逐文件下载到 <home>/opentune（不跑安装器） */
  /** 默认音色（小满，我们自己的模型）：从 ModelScope 下到 voices/xiaoman-dsvc，新用户不训练也能直接学歌 */
  async installDefaultVoice() {
    const expDir = join9(this.home, "svc", "exp", "xiaoman-dsvc");
    const voiceDir = join9(this.home, "voices", "xiaoman-dsvc");
    const model = join9(expDir, "model.pth");
    const voiceModel = join9(voiceDir, "model.pth");
    if (existsSync5(voiceModel) && existsSync5(join9(voiceDir, "voice.json"))) return "\u9ED8\u8BA4\u97F3\u8272\u5DF2\u7ECF\u5728\uFF08\u5C0F\u6EE1\uFF09";
    try {
      await mkdir3(expDir, { recursive: true });
      await mkdir3(voiceDir, { recursive: true });
      const base = "https://modelscope.cn/api/v1/models/xiaomanla2026/xiaoman-voice/repo?Revision=master&FilePath=";
      const baseIntl = "https://modelscope.ai/api/v1/models/xiaomanla2026/xiaoman-voice/repo?Revision=master&FilePath=";
      if (!existsSync5(model)) await downloadAny([base + "model_3000.pt", baseIntl + "model_3000.pt"], model);
      if (!existsSync5(join9(expDir, "config.yaml"))) await downloadAny([base + "config.yaml", baseIntl + "config.yaml"], join9(expDir, "config.yaml"));
      if (!existsSync5(voiceModel)) {
        try {
          await link2(model, voiceModel);
        } catch {
          await copyFile2(model, voiceModel);
        }
      }
      if (!existsSync5(join9(voiceDir, "voice.json"))) await writeFile4(join9(voiceDir, "voice.json"), JSON.stringify({ name: "\u5C0F\u6EE1\uFF08DDSP-SVC 6.3 \xB7 3000 \u6B65\uFF09", addedAt: Date.now() }, null, 2));
      return "\u9ED8\u8BA4\u97F3\u8272\u88C5\u597D\u4E86\uFF08\u5C0F\u6EE1\uFF09";
    } catch (e) {
      return { detail: "\u9ED8\u8BA4\u97F3\u8272\u6CA1\u4E0B\u4E0B\u6765\uFF08" + e.message + "\uFF09\uFF0C\u53EF\u4EE5\u4E4B\u540E\u5728\u300C\u5979\u7684\u58F0\u97F3\u300D\u91CC\u81EA\u5DF1\u5BFC\u5165", state: "skipped" };
    }
  }
  async installOpenTune() {
    if (process.platform !== "win32") return { detail: "OpenTune \u53EA\u63D0\u4F9B Windows \u7248\u672C\uFF0C\u8FD9\u53F0\u673A\u5668\u8DF3\u8FC7", state: "skipped" };
    const dir = join9(this.home, "opentune");
    const exe = join9(dir, "OpenTune.exe");
    if (verifyFile(exe, OPENTUNE_FILES[0].size, OPENTUNE_FILES[0].sha256)) return "\u5DF2\u7ECF\u88C5\u597D\u4E86";
    await mkdir3(dir, { recursive: true });
    let done = 0;
    for (const f of OPENTUNE_FILES) {
      const dest = join9(dir, f.name);
      if (verifyFile(dest, f.size, f.sha256)) {
        done++;
        continue;
      }
      const url = OPENTUNE_REPO + encodeURIComponent(f.name);
      await downloadAny([url, OPENTUNE_REPO_INTL + encodeURIComponent(f.name)], dest);
      if (!verifyFile(dest, f.size, f.sha256)) throw new Error(`${f.name} \u6821\u9A8C\u6CA1\u8FC7\uFF08\u5927\u5C0F\u6216 sha256 \u4E0D\u5BF9\uFF09\uFF0C\u5220\u6389\u91CD\u4E0B`);
      done++;
    }
    return `\u88C5\u597D\u4E86 ${done} \u4E2A\u6587\u4EF6\uFF1A${dir}`;
  }
  async installPretrain(id = "ddsp6.3_6x512_10x2048") {
    const pack = PRETRAIN_PACKS.find((p) => p.id === id);
    if (!pack) return { detail: `\u4E0D\u8BA4\u8BC6\u7684\u5E95\u6A21\uFF1A${id}`, state: "skipped" };
    const svc = join9(this.home, "svc");
    if (!existsSync5(join9(svc, "ddsp", "vocoder.py"))) return { detail: "\u6362\u58F0\u5F15\u64CE\u6CA1\u88C5\uFF0C\u5E95\u6A21\u5148\u8DF3\u8FC7\uFF08\u5B66\u6B4C\u4E0D\u53D7\u5F71\u54CD\uFF09", state: "skipped" };
    const dir = join9(svc, "pretrain");
    const dest = join9(dir, `${pack.id}.pt`);
    if (existsSync5(dest) && statSync(dest).size >= pack.size - 4096 * 4) return `${pack.id} \u5DF2\u7ECF\u5728\u4E86`;
    await mkdir3(dir, { recursive: true });
    const zip = join9(this.home, `${pack.id}.sf_dlc`);
    await downloadAny(pretrainUrls(pack.id), zip);
    const tmp = join9(this.home, "_pretrain_unzip");
    await rm(tmp, { recursive: true, force: true });
    await mkdir3(tmp, { recursive: true });
    try {
      await run3("tar", ["-xf", zip, "-C", tmp], process.env);
      const find = async (d) => {
        for (const n of await readdir3(d, { withFileTypes: true })) {
          const p = join9(d, n.name);
          if (n.isDirectory()) {
            const r = await find(p);
            if (r) return r;
          } else if (n.name === "data.pkl") return p;
        }
        return null;
      };
      const pkl = await find(tmp);
      if (!pkl) throw new Error("\u5E95\u6A21\u5305\u91CC\u6CA1\u627E\u5230 data.pkl");
      await rename2(pkl, dest);
    } finally {
      await rm(tmp, { recursive: true, force: true }).catch(() => "");
      await unlink2(zip).catch(() => "");
    }
    return "\u5E95\u6A21\u5C31\u4F4D\uFF08DDSP 6.3 2048\xD710\uFF0C\u7EA6 1 GB\uFF09\uFF1A\u4EE5\u540E\u8BAD\u7EC3\u4ECE\u5B83\u8D77\uFF0C\u4E0D\u4ECE\u96F6\u8BAD";
  }
  /** Lyrics component: audio.cpp's Windows Vulkan package (works on NVIDIA/AMD/Intel, falls back to cpu with CPU only) + two Qwen ggufs.
   *  Failure doesn't affect learning (it falls back to whisper automatically), so mark it skipped and don't abort "one-click prepare". */
  async installAsr(opts = {}) {
    const dir = opts.dir?.trim() ? join9(opts.dir.trim(), "asr") : join9(this.home, "asr");
    const set = this.asrPaths?.();
    if (set && existsSync5(set.cli) && existsSync5(set.model) && existsSync5(set.aligner)) {
      return "\u8BBE\u7F6E\u91CC\u5DF2\u7ECF\u914D\u597D\u542C\u8BCD\u8DEF\u5F84\uFF0C\u4E0D\u7528\u518D\u4E0B";
    }
    const exe = join9(dir, ASR_CLI_NAME);
    const models = ASR_MODELS.map((m) => ({ ...m, to: join9(dir, m.name) }));
    const ok = existsSync5(exe) && models.every((m) => existsSync5(m.to) && statSync(m.to).size === m.size);
    if (ok) return "\u542C\u8BCD\u7EC4\u4EF6\u5DF2\u7ECF\u88C5\u597D\uFF08Qwen3-ASR\uFF09";
    try {
      await mkdir3(dir, { recursive: true });
      if (!existsSync5(exe)) {
        const archive = join9(this.home, process.platform === "win32" ? "audiocpp.zip" : "audiocpp.tar.gz");
        await downloadAny(AUDIOCPP_URLS, archive);
        if (process.platform === "win32") {
          await run3("powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${archive}' -DestinationPath '${dir}' -Force`], process.env);
        } else {
          await run3("tar", ["xzf", archive, "-C", dir], process.env);
          chmodSync(exe, 493);
        }
        await unlink2(archive).catch(() => "");
        if (!existsSync5(exe)) throw new Error(`\u538B\u7F29\u5305\u91CC\u6CA1\u627E\u5230 ${ASR_CLI_NAME}`);
      }
      for (const m of models) {
        if (existsSync5(m.to) && statSync(m.to).size === m.size) continue;
        await downloadAny(m.urls, m.to);
        if (statSync(m.to).size !== m.size) throw new Error(`${m.name} \u5927\u5C0F\u4E0D\u5BF9\uFF0C\u5220\u6389\u91CD\u4E0B`);
      }
      return "Qwen3-ASR 1.7B + ForcedAligner 0.6B + audio.cpp\uFF08\u542C\u8BCD/\u5BF9\u65F6\u95F4\u8D70 GPU\uFF09";
    } catch (err) {
      return { state: "skipped", detail: `\u6CA1\u88C5\u6210\uFF1A${err.message.slice(-200)}\uFF08\u4E0D\u5F71\u54CD\u5B66\u6B4C\uFF0C\u4F1A\u56DE\u843D whisper\uFF09` };
    }
  }
  /**
   * Install separation models: copy MSST's inference code (bundled assets/msst, about 1 MB) to <data dir>/msst/,
   * and download the three weights (six-stem separation / vocal extraction / dereverb, about 1.8 GB) to <data dir>/msst/pretrain/.
   */
  async installSep(opts = {}) {
    const wantWeights = opts.weights !== false;
    const picked = opts.dir?.trim();
    const userDir = this.sepTarget?.()?.trim() ?? "";
    const dir = picked ? join9(picked, "msst") : join9(this.home, "msst");
    const useUserDir = !picked && !!userDir && userDir !== dir;
    const pretrain = join9(dir, "pretrain");
    if (useUserDir && existsSync5(join9(userDir, "inference.py")) && existsSync5(join9(userDir, "pretrain"))) {
      return `\u7528\u4F60\u81EA\u5DF1\u7684 MSST \u76EE\u5F55\uFF08${userDir}\uFF09\uFF0C\u4E0D\u91CD\u590D\u88C5`;
    }
    const src = join9(this.engineSrc, "..", "assets", "msst");
    if (existsSync5(src)) {
      const cfgSrc = join9(src, "configs");
      const cfgDst = join9(dir, "configs");
      if (existsSync5(cfgSrc)) {
        await mkdir3(cfgDst, { recursive: true });
        for (const f of await readdir3(cfgSrc)) {
          const to = join9(cfgDst, f);
          if (!existsSync5(to)) await copyFile2(join9(cfgSrc, f), to).catch(() => "");
        }
      }
    }
    const codeOk = existsSync5(join9(dir, "inference.py")) && existsSync5(join9(dir, "utils")) && existsSync5(join9(dir, "models"));
    const modelsOk = SEP_MODELS.every(
      (m) => existsSync5(join9(pretrain, m.name)) && statSync(join9(pretrain, m.name)).size === m.size
    );
    if (codeOk && (!wantWeights || modelsOk)) return wantWeights ? "\u5206\u79BB\u6A21\u578B\u5DF2\u7ECF\u88C5\u597D\uFF08\u5206\u79BB + \u62C6\u4E3B\u5531 + \u53BB\u6DF7\u54CD\uFF09" : "\u5206\u79BB\u4EE3\u7801\u5DF2\u7ECF\u653E\u597D\uFF08\u6743\u91CD\u7528\u914D\u65B9\u81EA\u5E26\u7684\u5C0F\u6A21\u578B\uFF09";
    if (!existsSync5(src)) return { state: "skipped", detail: "\u63D2\u4EF6\u5305\u91CC\u6CA1\u5E26 assets/msst\uFF0C\u8FD9\u4E2A\u7248\u672C\u88C5\u4E0D\u4E86\u5206\u79BB\u6A21\u578B" };
    try {
      await mkdir3(pretrain, { recursive: true });
      if (!codeOk) await cp(src, dir, { recursive: true, force: true });
      if (!wantWeights) return "\u5206\u79BB\u4EE3\u7801\u653E\u597D\uFF08\u5FEB\u901F/\u8F7B\u91CF\u914D\u65B9\u53EA\u4E0B\u8F7D\u5C0F\u6A21\u578B\uFF0C\u4E0D\u88C5\u516D\u8F68\u90A3 1.8 GB\uFF09";
      for (const m of SEP_MODELS) {
        const to = join9(pretrain, m.name);
        if (existsSync5(to) && statSync(to).size === m.size) continue;
        let last = "";
        for (const url of m.urls) {
          try {
            await downloadTo(url, to);
            if (statSync(to).size !== m.size) throw new Error(`\u5927\u5C0F\u4E0D\u5BF9\uFF08${statSync(to).size} / ${m.size}\uFF09`);
            last = "";
            break;
          } catch (err) {
            last = err.message;
            await unlink2(to).catch(() => "");
          }
        }
        if (last) throw new Error(`${m.name}\uFF1A${last.slice(-120)}`);
      }
      return "\u5206\u79BB + \u62C6\u4E3B\u5531 + \u53BB\u6DF7\u54CD\uFF08\u7EA6 3.5 GB\uFF0C\u88C5\u5728\u6570\u636E\u76EE\u5F55\uFF09";
    } catch (err) {
      return { state: "failed", detail: `\u5206\u79BB\u6A21\u578B\u6CA1\u88C5\u6210\uFF1A${err.message.slice(-200)}\uFF08\u53EF\u4EE5\u91CD\u8BD5\u4E00\u952E\u51C6\u5907\uFF09` };
    }
  }
  /** the uv installer package (wheel) is just a zip containing the uv executable */
  async installUv() {
    if (existsSync5(this.uv)) return "\u5DF2\u7ECF\u6709\u4E86";
    const tag = process.platform === "win32" ? "win_amd64" : process.arch === "arm64" ? "manylinux_2_17_aarch64" : "manylinux_2_17_x86_64";
    const index = await (await fetch(`${TSINGHUA}/uv/`, { signal: AbortSignal.timeout(3e4) })).text();
    const links = [...index.matchAll(/href="([^"]+\/(uv-([\d.]+)-py3-none-[^"#]*?\.whl))(#[^"]*)?"/g)].filter((m) => m[2].includes(tag));
    const last = links.at(-1);
    if (!last) throw new Error(`\u6E05\u534E\u6E90\u4E0A\u627E\u4E0D\u5230 uv \u7684\u5B89\u88C5\u5305\uFF08${tag}\uFF09`);
    const url = new URL(last[1], `${TSINGHUA}/uv/`).href;
    const zip = Buffer.from(await (await fetch(url, { signal: AbortSignal.timeout(18e4) })).arrayBuffer());
    const want = process.platform === "win32" ? /\/scripts\/uv\.exe$/ : /\/scripts\/uv$/;
    const bin = unzipOne(zip, (name2) => want.test(name2));
    if (!bin) throw new Error("uv \u5B89\u88C5\u5305\u91CC\u6CA1\u627E\u5230 uv");
    await writeFile4(this.uv, bin, { mode: 493 });
    return `uv ${last[3]}`;
  }
};
var DEPS_CHECK = "import librosa, soundfile, torchcrepe, faiss, faster_whisper, resampy, numpy, scipy, transformers, pedalboard, loralib";
var CHECK = `
import json, torch, librosa, faiss, faster_whisper, einops, rotary_embedding_torch, PoPE_pytorch, ml_collections, transformers
ok = torch.cuda.is_available()
print(json.dumps({"torch": torch.__version__, "cuda": ok, "device": torch.cuda.get_device_name(0) if ok else None}))
`;
var NVIDIA_SMI = ["nvidia-smi", "/usr/lib/wsl/lib/nvidia-smi", "C:\\Windows\\System32\\nvidia-smi.exe", "C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe"];
async function detectGpu() {
  for (const smi of NVIDIA_SMI) {
    try {
      const out = await run3(smi, ["--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"], process.env);
      const rows = out.trim().split(/\r?\n/).map((l) => l.split(",").map((x) => x.trim()));
      const pick = Number(process.env.CUDA_VISIBLE_DEVICES?.split(",")[0]);
      const [name2, mem, driver] = rows[Number.isInteger(pick) && rows[pick] ? pick : 0];
      if (name2) return { name: name2, memoryMB: Number(mem) || 0, driver, vendor: "nvidia" };
    } catch {
    }
  }
  if (process.platform === "linux") {
    try {
      for (const entry of await readdir3("/sys/class/drm")) {
        if (!/^card\d+$/.test(entry)) continue;
        const dev = join9("/sys/class/drm", entry, "device");
        try {
          if ((await readFile5(join9(dev, "vendor"), "utf8")).trim() !== "0x1002") continue;
          let name2 = await readFile5(join9(dev, "product_name"), "utf8").then((s) => s.trim(), () => "");
          const out = await run3("lspci", ["-nn"], process.env).catch(() => "");
          const line = out.split(/\r?\n/).find((l) => /VGA|3D controller|Display controller/.test(l) && /1002:/.test(l));
          const m = line?.match(/AMD\/ATI\]\s+(.+?)\s+\[1002:[0-9a-f]{4}\]/i);
          if (m) name2 = m[1];
          const mem = Number(await readFile5(join9(dev, "mem_info_vram_total"), "utf8").then((s) => s.trim(), () => "0"));
          return { name: name2 || "AMD Radeon", memoryMB: Number.isFinite(mem) && mem > 0 ? Math.round(mem / 1048576) : 0, driver: "", vendor: "amd" };
        } catch {
        }
      }
    } catch {
    }
  }
  try {
    const out = await run3("powershell.exe", ["-NoProfile", "-Command", "Get-CimInstance Win32_VideoController | Where-Object { $_.Name -match 'AMD|Radeon' } | Select-Object -First 1 -ExpandProperty Name"], process.env);
    const name2 = out.trim();
    let mem = 0;
    try {
      const q = (await run3("powershell.exe", ["-NoProfile", "-Command", "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { $_.'HardwareInformation.qwMemorySize' } | Where-Object { $_ -gt 0 } | Sort-Object -Descending | Select-Object -First 1"], process.env)).trim();
      const bytes = Number(q);
      if (Number.isFinite(bytes) && bytes > 0) mem = Math.round(bytes / 1048576);
    } catch {
    }
    if (name2) return { name: name2, memoryMB: mem, driver: "", vendor: "amd" };
  } catch {
  }
  return null;
}
function amdChannel(name2) {
  if (/9070|9060|9050/.test(name2)) return "gfx120X-all";
  if (/7\d{3}/.test(name2)) return "gfx110X-all";
  if (/6\d{3}/.test(name2)) return "gfx103X-all";
  return "gfx110X-all";
}
function run3(cmd, args, env) {
  return new Promise((resolve5, reject) => {
    const child = spawn5(cmd, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.setEncoding("utf8").on("data", (c) => {
      out = (out + c).slice(-2e4);
    });
    child.stderr.setEncoding("utf8").on("data", (c) => {
      err = (err + c).slice(-4e3);
    });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve5(out) : reject(new Error(`${cmd.split(/[\\/]/).pop()} \u5931\u8D25\uFF08${code}\uFF09\uFF1A${(err || out).trim().split("\n").slice(-6).join(" / ")}`)));
  });
}
async function downloadAny(urls, dest) {
  let lastErr = null;
  for (const u of urls) {
    try {
      await downloadTo(u, dest);
      return;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("\u4E0B\u8F7D\u5931\u8D25");
}
async function chunkedDownload(url, dest) {
  const part = dest + ".part";
  let total = 0;
  try {
    const out = await run3("curl", ["-sIL", "--connect-timeout", "15", url], process.env);
    const m = out.match(/content-length:\s*(\d+)/i);
    if (m) total = Number(m[1]);
  } catch {
    return false;
  }
  if (!(total > 64 * 1024 * 1024)) return false;
  const n = Math.min(6, Math.max(2, Math.ceil(total / (128 * 1024 * 1024))));
  const size = Math.ceil(total / n);
  const chunks = [];
  const jobs = [];
  for (let i = 0; i < n; i++) {
    const a = i * size;
    const b = Math.min(total - 1, (i + 1) * size - 1);
    const f = part + "." + i;
    chunks.push(f);
    jobs.push(new Promise((resolve5) => {
      const ch = spawn5("curl", ["-L", "--fail", "--retry", "3", "--retry-all-errors", "--connect-timeout", "20", "-s", "-r", a + "-" + b, "-o", f, url], { windowsHide: true, stdio: "ignore" });
      ch.on("error", () => resolve5(false));
      ch.on("close", (code) => resolve5(code === 0));
    }));
  }
  const oks = await Promise.all(jobs);
  if (!oks.every(Boolean)) {
    await Promise.all(chunks.map((f) => rm(f, { force: true }).catch(() => "")));
    return false;
  }
  const stitched = await new Promise((resolve5) => {
    const out = createWriteStream3(part);
    let i = 0;
    const next = () => {
      if (i >= chunks.length) {
        out.end(() => resolve5(true));
        return;
      }
      const rs = createReadStream2(chunks[i++]);
      rs.on("error", () => resolve5(false));
      rs.pipe(out, { end: false });
      rs.on("end", next);
    };
    out.on("error", () => resolve5(false));
    next();
  });
  await Promise.all(chunks.map((f) => rm(f, { force: true }).catch(() => "")));
  if (!stitched || !existsSync5(part) || statSync(part).size !== total) {
    await rm(part, { force: true });
    return false;
  }
  await rename2(part, dest);
  return true;
}
async function downloadTo(url, dest) {
  if (await chunkedDownload(url, dest)) return;
  const part = dest + ".part";
  const ok = await new Promise((resolve5) => {
    let p;
    try {
      p = spawn5(
        "curl",
        [
          "-L",
          "--fail",
          "--retry",
          "3",
          "--retry-delay",
          "2",
          "--retry-all-errors",
          "--connect-timeout",
          "20",
          "--speed-limit",
          "50000",
          "--speed-time",
          "60",
          "-C",
          "-",
          "-s",
          "-o",
          part,
          url
        ],
        { windowsHide: true, stdio: "ignore" }
      );
    } catch {
      resolve5(false);
      return;
    }
    p.on("error", () => resolve5(false));
    p.on("close", (code) => resolve5(code === 0));
  });
  if (ok && existsSync5(part) && statSync(part).size > 0) {
    await rename2(part, dest);
    return;
  }
  await rm(part, { force: true }).catch(() => "");
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(6e5) });
  if (!res.ok || !res.body) throw new Error(`\u4E0B\u8F7D\u5931\u8D25 HTTP ${res.status}`);
  const out = createWriteStream3(part);
  const reader = res.body.getReader();
  try {
    for (; ; ) {
      const chunk = await Promise.race([reader.read(), new Promise((_, rej) => setTimeout(() => rej(new Error("\u4E0B\u8F7D\u5361\u4F4F\u4E86")), 12e4))]);
      if (chunk.done) break;
      if (!out.write(chunk.value)) await new Promise((r) => out.once("drain", () => r()));
    }
  } catch (err) {
    await new Promise((r) => out.end(r));
    await unlink2(part).catch(() => "");
    throw err;
  }
  await new Promise((r) => out.end(r));
  await rename2(part, dest);
}
function unzipOne(zip, match) {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 101010256) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 33639248) return null;
    const method = zip.readUInt16LE(p + 10);
    const csize = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28), extraLen = zip.readUInt16LE(p + 30), commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name2 = zip.toString("utf8", p + 46, p + 46 + nameLen);
    if (match(name2)) {
      const lNameLen = zip.readUInt16LE(local + 26), lExtraLen = zip.readUInt16LE(local + 28);
      const data = zip.subarray(local + 30 + lNameLen + lExtraLen, local + 30 + lNameLen + lExtraLen + csize);
      return method === 0 ? Buffer.from(data) : inflateRawSync(data);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

// src/voices.ts
import { copyFile as copyFile3, mkdir as mkdir4, readdir as readdir4, readFile as readFile6, rename as rename3, rm as rm2, stat as stat4, writeFile as writeFile5 } from "node:fs/promises";
import { createWriteStream as createWriteStream4 } from "node:fs";
import { Readable as Readable2 } from "node:stream";
import { pipeline as pipeline2 } from "node:stream/promises";
import { basename, join as join10, resolve as resolve2, sep } from "node:path";
var ID2 = /^[\w.-]{1,60}$/;
function voicePath(root, id) {
  if (!ID2.test(id) || id === "." || id === "..") return null;
  const p = resolve2(root, id);
  const r = resolve2(root);
  return p.startsWith(r + sep) ? p : null;
}
var Voices = class {
  constructor(dir) {
    this.dir = dir;
  }
  dir;
  async list() {
    const names = await readdir4(this.dir).catch(() => []);
    const out = [];
    for (const id of names) {
      try {
        const meta = JSON.parse(await readFile6(join10(this.dir, id, "voice.json"), "utf8"));
        const model = join10(this.dir, id, "model.pth");
        const index = join10(this.dir, id, "model.index");
        if (!await stat4(model).catch(() => null)) continue;
        out.push({ id, name: meta.name ?? id, model, ...await stat4(index).catch(() => null) ? { index } : {}, indexRate: meta.indexRate, addedAt: meta.addedAt ?? 0 });
      } catch {
      }
    }
    return out.sort((a, b) => b.addedAt - a.addedAt);
  }
  async get(id) {
    const all = await this.list();
    return all.find((v) => v.id === id) ?? all[0] ?? null;
  }
  newId(name2) {
    const base = name2.replace(/\.(pth|pt|index)$/i, "").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "voice";
    return `${base}-${Date.now().toString(36)}`;
  }
  /** web upload: write the file contents directly. kind is either model or index */
  async put(id, name2, kind, bytes) {
    let vid = this.newId(name2);
    if (id) {
      if (!voicePath(this.dir, id)) throw new Error("\u58F0\u97F3 id \u4E0D\u5408\u6CD5");
      vid = id;
    }
    const dir = voicePath(this.dir, vid);
    if (!dir) throw new Error("\u58F0\u97F3 id \u4E0D\u5408\u6CD5");
    await mkdir4(dir, { recursive: true });
    await writeFile5(join10(dir, kind === "model" ? "model.pth" : "model.index"), bytes);
    const metaFile = join10(dir, "voice.json");
    const meta = await readFile6(metaFile, "utf8").then(JSON.parse).catch(() => ({ name: name2.replace(/\.(pth|index)$/i, ""), addedAt: Date.now() }));
    await writeFile5(metaFile, JSON.stringify(meta, null, 2));
    return vid;
  }
  /**
   * web upload, streamed: a 1 GB voice model must not sit in memory first (request.arrayBuffer() would).
   * Writes straight to <dir>/model.* via a .part file; over 2 GB or under 1 KB is rejected and cleaned up.
   */
  async putStream(id, name2, kind, body) {
    let vid = this.newId(name2);
    if (id) {
      if (!voicePath(this.dir, id)) throw new Error("\u58F0\u97F3 id \u4E0D\u5408\u6CD5");
      vid = id;
    }
    const dir = voicePath(this.dir, vid);
    if (!dir) throw new Error("\u58F0\u97F3 id \u4E0D\u5408\u6CD5");
    await mkdir4(dir, { recursive: true });
    const dest = join10(dir, kind === "model" ? "model.pth" : "model.index");
    const tmp = dest + ".part";
    let n = 0;
    try {
      const stream = Readable2.fromWeb(body);
      await pipeline2(stream, async function* (src) {
        for await (const chunk of src) {
          n += chunk.length;
          if (n > 2e9) throw new Error("\u6587\u4EF6\u592A\u5927\u4E86\uFF08\u97F3\u8272\u6A21\u578B\u4E00\u822C\u4E0D\u5230 1 GB\uFF09");
          yield chunk;
        }
      }, createWriteStream4(tmp));
      if (n < 1e3) throw new Error("\u6587\u4EF6\u662F\u7A7A\u7684");
      await rename3(tmp, dest);
    } catch (e) {
      await rm2(tmp, { force: true }).catch(() => void 0);
      throw e;
    }
    const metaFile = join10(dir, "voice.json");
    const meta = await readFile6(metaFile, "utf8").then(JSON.parse).catch(() => ({ name: name2.replace(/\.(pth|index)$/i, ""), addedAt: Date.now() }));
    await writeFile5(metaFile, JSON.stringify(meta, null, 2));
    return vid;
  }
  /** import from a path on the computer (.pth or .pt; bring along the same-named or only .index next to the .pth) */
  async importPath(pth, name2) {
    if (!/\.pth?$/i.test(pth)) throw new Error("\u58F0\u97F3\u6A21\u578B\u662F .pt \u6216 .pth \u6587\u4EF6");
    const vid = this.newId(name2 || basename(pth));
    const dir = join10(this.dir, vid);
    await mkdir4(dir, { recursive: true });
    await copyFile3(pth, join10(dir, "model.pth"));
    const folder = join10(pth, "..");
    const idx = (await readdir4(folder).catch(() => [])).filter((f) => /\.index$/i.test(f));
    if (idx.length) await copyFile3(join10(folder, idx.length === 1 ? idx[0] : idx.find((f) => f.includes(basename(pth, ".pth"))) ?? idx[0]), join10(dir, "model.index"));
    await writeFile5(join10(dir, "voice.json"), JSON.stringify({ name: name2 || basename(pth, ".pth"), addedAt: Date.now() }, null, 2));
    return vid;
  }
  async remove(id) {
    const p = voicePath(this.dir, id);
    if (!p) return;
    await rm2(p, { recursive: true, force: true });
  }
  async rename(id, name2) {
    const p = voicePath(this.dir, id);
    if (!p) throw new Error("\u58F0\u97F3 id \u4E0D\u5408\u6CD5");
    const metaFile = join10(p, "voice.json");
    const meta = JSON.parse(await readFile6(metaFile, "utf8"));
    await writeFile5(metaFile, JSON.stringify({ ...meta, name: name2.slice(0, 40) }, null, 2));
  }
};

// src/train.ts
import { spawn as spawn6 } from "node:child_process";
import { createWriteStream as createWriteStream5, existsSync as existsSync6, mkdirSync as mkdirSync3, readdirSync as readdirSync2, readFileSync as readFileSync4, rmSync as rmSync2, statSync as statSync2, writeFileSync as writeFileSync3 } from "node:fs";
import { copyFile as copyFile4, link as link3 } from "node:fs/promises";
import { basename as basename2, join as join11, resolve as resolve3 } from "node:path";
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function collectWav(dir, out = [], depth = 0) {
  if (depth > 2 || !existsSync6(dir)) return out;
  for (const n of readdirSync2(dir)) {
    const p = join11(dir, n);
    let st;
    try {
      st = statSync2(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) collectWav(p, out, depth + 1);
    else if (/\.wav$/i.test(n)) out.push(p);
  }
  return out;
}
function patchYaml(tpl, kv) {
  let out = tpl;
  for (const [key, val] of Object.entries(kv)) {
    const re = new RegExp(`^(\\s*)${key}:.*$`, "m");
    out = out.replace(re, `$1${key}: ${val}`);
  }
  return out;
}
var Trainer = class {
  constructor(opts) {
    this.opts = opts;
    try {
      const raw = JSON.parse(readFileSync4(join11(opts.svcDir, "train-jobs.json"), "utf8"));
      if (Array.isArray(raw)) {
        this.jobs = raw.map(
          (j) => j.state === "queued" || j.state === "preparing" || j.state === "training" ? { ...j, state: "failed", label: "\u4E0A\u6B21\u8BAD\u7EC3\u88AB\u6253\u65AD\u4E86" } : j
        );
        let reconciled = false;
        for (const j of this.jobs) {
          if (j.state !== "failed") continue;
          try {
            const dir = join11(opts.svcDir, "exp", j.name);
            if (!existsSync6(dir)) continue;
            let best = j.step ?? 0;
            let bestName = "";
            for (const file2 of readdirSync2(dir)) {
              const m = /^model_(\d+)\.pt$/.exec(file2);
              if (m && Number(m[1]) > best) {
                best = Number(m[1]);
                bestName = file2;
              }
            }
            if (bestName) {
              j.state = "done";
              j.step = best;
              j.label = "\u7EC3\u597D\u4E86\uFF1A" + bestName;
              reconciled = true;
            }
          } catch {
          }
        }
        if (reconciled) this.save();
      }
    } catch {
    }
  }
  opts;
  /** done: hand the new model to the host (usually used to point "her voice" at it automatically) */
  onDone;
  jobs = [];
  running = false;
  /** 正在跑的训练/预处理进程，取消时用 */
  child = null;
  get active() {
    return this.jobs.find((j) => j.state === "preparing" || j.state === "training");
  }
  /** start a training task. The name is used for the exp directory and also as the model name. */
  start(input) {
    const dataset = String(input.datasetDir ?? "").trim();
    if (!dataset) throw new Error("\u6CA1\u7ED9\u5E72\u58F0\u76EE\u5F55");
    if (!existsSync6(dataset)) throw new Error(`\u76EE\u5F55\u4E0D\u5B58\u5728\uFF1A${dataset}`);
    const root = String(input.outDir ?? "").trim();
    let name2 = String(input.name ?? "").trim();
    if (!name2) {
      const where = root ? resolve3(root) : join11(this.opts.svcDir, "exp");
      let n = 1;
      for (; ; ) {
        const dir = join11(where, `voice-${n}`);
        if (!existsSync6(dir)) break;
        if (!this.ckptNames(dir).length) break;
        n += 1;
      }
      name2 = `voice-${n}`;
    }
    name2 = name2.replace(/[^\w\u4e00-\u9fa5.-]+/g, "-");
    const job = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: name2,
      dataset,
      state: "queued",
      label: "\u6392\u961F\u4E2D",
      tail: [],
      dir: root ? join11(resolve3(root), name2) : join11(this.opts.svcDir, "exp", name2),
      startedAt: Date.now(),
      updatedAt: Date.now()
    };
    job.baseline = this.ckptNames(job.dir);
    this.jobs.push(job);
    this.save();
    void this.run(job, input.epochs ?? 100, input.f0Min ?? 65, input.f0Max ?? 800);
    return job;
  }
  /** current status (for the tools and the page) */
  snapshot() {
    for (const j of this.jobs) {
      if (j.state !== "failed" || j.label !== "\u4E0A\u6B21\u8BAD\u7EC3\u88AB\u6253\u65AD\u4E86") continue;
      let newest = 0;
      let newestPath = "";
      for (const name2 of ["train.log", "preprocess.log"]) {
        const p = join11(j.dir, name2);
        try {
          const m = statSync2(p).mtimeMs;
          if (m > newest) {
            newest = m;
            newestPath = p;
          }
        } catch {
        }
      }
      if (!newest || Date.now() - newest > 18e4) continue;
      j.state = newestPath.endsWith("train.log") ? "training" : "preparing";
      j.label = "\u63D2\u4EF6\u91CD\u542F\u8FC7\uFF0C\u4F46\u8BAD\u7EC3\u8FDB\u7A0B\u8FD8\u5728\u8DD1";
      try {
        j.tail = readFileSync4(newestPath, "utf8").split(/\r?\n/).filter(Boolean).slice(-12);
      } catch {
      }
    }
    return { jobs: this.jobs.slice(-10) };
  }
  save() {
    try {
      writeFileSync3(join11(this.opts.svcDir, "train-jobs.json"), JSON.stringify(this.jobs, null, 1));
    } catch {
    }
  }
  patch(job, p) {
    Object.assign(job, p, { updatedAt: Date.now() });
    this.save();
    this.opts.onChange();
  }
  /** really start: prepare data → write config → preprocess → train */
  async run(job, epochs, f0Min, f0Max) {
    try {
      while (this.running) await sleep(3e3);
      this.running = true;
      this.patch(job, { state: "preparing", label: "\u51C6\u5907\u6570\u636E" });
      try {
        const svc = this.opts.svcDir;
        for (const f of ["train_reflow.py", "configs/reflow.yaml"]) {
          if (!existsSync6(join11(svc, f))) throw new Error(`\u5F15\u64CE\u91CC\u7F3A ${f}\uFF08\u5148\u5728\u4E00\u952E\u51C6\u5907\u91CC\u88C5\u6362\u58F0\u5F15\u64CE\uFF09`);
        }
        const preScript = existsSync6(join11(svc, "preprocess_one.py")) ? "preprocess_one.py" : "preprocess.py";
        if (!existsSync6(join11(svc, preScript))) throw new Error("\u5F15\u64CE\u91CC\u7F3A preprocess.py / preprocess_one.py");
        const wavs = collectWav(job.dataset);
        if (wavs.length < 3) throw new Error(`\u5E72\u58F0\u53EA\u6709 ${wavs.length} \u4E2A wav\uFF0C\u81F3\u5C11\u8981 3 \u4E2A`);
        const trainDir = join11(svc, "data", "train", "audio");
        const valDir = join11(svc, "data", "val", "audio");
        rmSync2(join11(svc, "data", "train"), { recursive: true, force: true });
        rmSync2(join11(svc, "data", "val"), { recursive: true, force: true });
        mkdirSync3(trainDir, { recursive: true });
        mkdirSync3(valDir, { recursive: true });
        const cut = Math.max(1, Math.floor(wavs.length * 0.9));
        for (let i = 0; i < wavs.length; i += 1) {
          const src = wavs[i];
          const dst = join11(i < cut ? trainDir : valDir, basename2(src));
          try {
            await link3(src, dst).catch(() => copyFile4(src, dst));
          } catch {
          }
        }
        const cfgDir = job.dir;
        mkdirSync3(cfgDir, { recursive: true });
        const tpl = readFileSync4(join11(svc, "configs/reflow.yaml"), "utf8");
        let cfg = patchYaml(tpl, {
          train_path: "data/train",
          valid_path: "data/val",
          expdir: `exp/${job.name}`,
          device: `'${this.opts.device?.() ?? "cuda"}'`,
          infer_step: "25"
        });
        cfg = cfg.replace(/^(\s*)epochs:.*$/m, `$1epochs: ${epochs}`);
        const iv = epochs >= 100 ? Math.max(50, Math.floor(epochs / 10)) : 5;
        cfg = cfg.replace(/^(\s*)interval_val:.*$/m, `$1interval_val: ${iv}`);
        const pack = PRETRAIN_PACKS.find((p) => p.id === (this.opts.pretrainModel?.() ?? "")) ?? PRETRAIN_PACKS[3];
        cfg = cfg.replace(/^(\s*)n_chans:.*$/m, `$1n_chans: ${pack.chans}`);
        cfg = cfg.replace(/^(\s*)n_layers:.*$/m, `$1n_layers: ${pack.layers}`);
        cfg = cfg.replace(/^(\s*)n_aux_chans:.*$/m, `$1n_aux_chans: ${pack.auxChans}`);
        cfg = cfg.replace(/^(\s*)n_aux_layers:.*$/m, `$1n_aux_layers: ${pack.auxLayers}`);
        const baseModel = join11(svc, "pretrain", `${pack.id}.pt`);
        const seed = join11(cfgDir, "model_0.pt");
        if (existsSync6(baseModel) && !existsSync6(seed)) {
          try {
            await link3(baseModel, seed).catch(() => copyFile4(baseModel, seed));
            job.baseline = [...job.baseline ?? [], "model_0.pt"];
          } catch {
          }
        }
        cfg = cfg.replace(/^(\s*)f0_extractor:.*$/m, "$1f0_extractor: 'fcpe'");
        cfg = cfg.replace(/^(\s*)f0_min:.*$/m, `$1f0_min: ${Math.round(f0Min)}`);
        cfg = cfg.replace(/^(\s*)f0_max:.*$/m, `$1f0_max: ${Math.round(f0Max)}`);
        const batch = pack.chans >= 2048 ? 30 : pack.chans >= 1024 ? 48 : 64;
        cfg = cfg.replace(/^(\s*)batch_size:.*$/m, `$1batch_size: ${batch}`);
        cfg = cfg.replace(/^(\s*)lr:.*$/m, "$1lr: 0.0002");
        cfg = cfg.replace(/^(\s*)cache_all_data:.*$/m, "$1cache_all_data: false");
        writeFileSync3(join11(cfgDir, "config.yaml"), cfg);
        try {
          const utilPath = join11(svc, "logger", "utils.py");
          const src = readFileSync4(utilPath, "utf8");
          if (src.includes('open(path_config, "r")')) {
            writeFileSync3(utilPath, src.replace('open(path_config, "r")', 'open(path_config, "r", encoding="utf-8")'));
          }
        } catch {
        }
        this.patch(job, { state: "preparing", label: `\u9884\u5904\u7406\uFF08${wavs.length} \u6BB5\uFF09` });
        const preLog = join11(cfgDir, "preprocess.log");
        const pre = await this.spawnLog(
          [join11(svc, preScript), "-c", join11(cfgDir, "config.yaml")],
          preLog,
          job
        );
        if (pre !== 0) throw new Error(`\u9884\u5904\u7406\u5931\u8D25\uFF08\u9000\u51FA\u7801 ${pre}\uFF09\uFF0C\u770B ${preLog}`);
        const stepsPerEpoch = Math.max(1, Math.ceil(cut / 30));
        this.patch(job, { state: "training", label: "\u8BAD\u7EC3\u4E2D", step: 0, steps: stepsPerEpoch * epochs, trainStartedAt: Date.now() });
        const trainLog = join11(cfgDir, "train.log");
        const code = await this.spawnLog(
          [join11(svc, "train_reflow.py"), "-c", join11(cfgDir, "config.yaml")],
          trainLog,
          job
        );
        if (code !== 0) throw new Error(`\u8BAD\u7EC3\u8FDB\u7A0B\u9000\u51FA\uFF08\u7801 ${code}\uFF09\uFF0C\u770B ${trainLog}`);
        const ckpt = this.latestCkpt(cfgDir, job.baseline);
        this.patch(job, {
          state: "done",
          label: ckpt ? `\u7EC3\u597D\u4E86\uFF1A${basename2(ckpt)}` : "\u8BAD\u7EC3\u7ED3\u675F\u4E86\uFF0C\u4F46\u6CA1\u5230\u4FDD\u5B58\u70B9\uFF08\u6A21\u578B\u6CA1\u5B58\uFF09\u2014\u2014\u628A epochs \u8C03\u5927\uFF08\u6BD4\u5982 300\uFF09\u518D\u8BAD\u4E00\u6B21"
        });
        if (ckpt) this.onDone?.(ckpt);
      } finally {
        this.running = false;
      }
    } catch (err) {
      this.patch(job, { state: "failed", label: "\u6CA1\u7EC3\u6210", reason: err.message.slice(-300) });
      this.running = false;
    }
  }
  /** run a python script, stdout/stderr go to the log file, and update the progress tail along the way */
  spawnLog(args, logFile, job) {
    return new Promise((resolve5) => {
      const out = createWriteStream5(logFile, { flags: "w" });
      let settled = false;
      let timer;
      const finish = (code) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        out.end();
        resolve5(code);
      };
      const child = spawn6(this.opts.python(), args, {
        cwd: this.opts.svcDir,
        // AMD ROCm：默认的卷积自动调优（MIOpen find）有时会报 elapsed <= 0 直接崩，改成 FAST 并禁用 find 缓存
        env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1", MIOPEN_FIND_MODE: "FAST", MIOPEN_DEBUG_DISABLE_FIND_DB: "1" },
        windowsHide: true
      });
      let buffer = "";
      const feed = (buf) => {
        out.write(buf);
        buffer += buf.toString("utf8");
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        const done = lines.filter(Boolean);
        if (done.length) {
          const tail = [...job.tail, ...done].slice(-6);
          const last = done.at(-1) ?? "";
          if (job.state === "training") {
            const p = this.parseStep(last);
            this.patch(job, { tail, label: this.labelFromLog(last), ...p.step ? { step: p.step } : {} });
          } else {
            this.patch(job, { tail });
          }
        }
      };
      this.child = child;
      child.stdout?.on("data", feed);
      child.stderr?.on("data", feed);
      out.on("error", (e) => {
        this.patch(job, { tail: ["\u65E5\u5FD7\u5199\u4E0D\u8FDB\u53BB\uFF1A" + e.message] });
        try {
          child.kill();
        } catch {
        }
        finish(-3);
      });
      timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
        }
        finish(-2);
      }, 6 * 36e5);
      child.on("error", () => finish(-1));
      child.on("close", (code) => {
        if (buffer.trim()) feed(Buffer.from(buffer + "\n"));
        this.child = null;
        finish(code ?? -1);
      });
    });
  }
  /** guess progress from a log line (the logger prints epoch/step during training) */
  /** 日志里 `epoch: 12 | 1/ 2 | ... | step: 45`，取末尾的 step */
  parseStep(line) {
    const m = /step[:\s]+(\d+)/i.exec(line);
    return m ? { step: Number(m[1]) } : {};
  }
  labelFromLog(line) {
    const m = /(?:Epoch|epoch|step|Step)[^\d]*(\d+)/.exec(line);
    return m ? `\u8BAD\u7EC3\u4E2D\uFF1A${m[0].trim()}` : "\u8BAD\u7EC3\u4E2D";
  }
  /** 用户取消训练：杀掉当前进程，页面标成已取消 */
  stop() {
    if (!this.child) return false;
    try {
      this.child.kill();
    } catch {
    }
    const job = this.jobs[this.jobs.length - 1];
    if (job && (job.state === "training" || job.state === "preparing" || job.state === "queued")) {
      this.patch(job, { state: "failed", label: "\u5DF2\u53D6\u6D88", reason: "\u4F60\u81EA\u5DF1\u53D6\u6D88\u7684" });
    }
    return true;
  }
  ckptNames(dir) {
    try {
      return readdirSync2(dir).filter((n) => /^model_\d+\.pt$/.test(n));
    } catch {
      return [];
    }
  }
  latestCkpt(dir, baseline = []) {
    try {
      const files = readdirSync2(dir).filter((n) => /^model_\d+\.pt$/.test(n) && !baseline.includes(n));
      if (!files.length) return null;
      files.sort((a, b) => parseInt(a.slice(6), 10) - parseInt(b.slice(6), 10));
      return join11(dir, files.at(-1));
    } catch {
      return null;
    }
  }
};

// src/studio.ts
var Studio = class {
  constructor(catalog, dataDir2, engineSrc, settings, onChange) {
    this.catalog = catalog;
    this.dataDir = dataDir2;
    this.settings = settings;
    this.setup = new Setup(join12(dataDir2, "engine"), engineSrc, onChange, () => {
      const p = this.settings().paths ?? {};
      const asr = (name2) => join12(dataDir2, "asr", name2);
      return {
        cli: p.asrCli?.trim() || asr(ASR_CLI_NAME),
        model: p.asrModel?.trim() || asr("qwen3-asr-1.7b-q8_0.gguf"),
        aligner: p.asrAligner?.trim() || asr("qwen3-forced-aligner-0.6b-q8_0.gguf")
      };
    }, () => this.settings().paths?.msstHome ?? "", () => this.settings().paths?.svcUrl ?? "", () => this.settings().pitchEngine ?? "fcpe");
    const modelsDir = this.settings().paths?.modelsDir?.trim();
    this.shelf = new Shelf(catalog, modelsDir || join12(dataDir2, "models"), onChange, () => {
      const p = this.settings().paths;
      return join12(p.msstHome || join12(dataDir2, "msst"), "pretrain");
    });
    this.voices = new Voices(join12(dataDir2, "voices"));
    this.trainer = new Trainer({
      python: () => this.manual ? this.settings().python : this.setup.python,
      svcDir: join12(dataDir2, "svc"),
      device: () => this.setup.gpu ? "cuda" : "cpu",
      pretrainModel: () => this.settings().pretrainModel ?? "ddsp6.3_6x512_10x2048",
      onChange
    });
  }
  catalog;
  dataDir;
  settings;
  setup;
  shelf;
  voices;
  /** the bench for training timbre models (official 6.3's two pythons: preprocess / train_reflow) */
  trainer;
  preparing = false;
  prepareError = null;
  get manual() {
    const s = this.settings();
    return !!(s.python && s.config);
  }
  get mirror() {
    return this.settings().mirror || this.catalog.mirror || "";
  }
  recipe() {
    return resolveRecipe(this.catalog, this.settings().recipe);
  }
  /** what's still missing (in the order to fill) */
  async needs() {
    if (this.manual) return [];
    const out = [];
    if (!(await this.setup.ready()).ok) out.push({ kind: "env", name: "\u5B66\u6B4C\u73AF\u5883\uFF08Python + PyTorch\uFF0C\u7EA6 5 GB\uFF09", bytes: 5e9 });
    const use = this.recipe().use;
    if (use.dereverb && await this.msstMissing()) out.push({ kind: "msst", name: "\u53BB\u6DF7\u54CD\u6A21\u578B\uFF08anvuew\uFF0C\u7EA6 0.9 GB\uFF09", bytes: 913e6 });
    if (use.separate === "logic-roformer") {
      const logicW = join12(this.dataDir, "msst", "pretrain", "logic_roformer.pt");
      if (await this.msstMissing() || !existsSync7(logicW)) out.push({ kind: "msst", name: "\u516D\u8F68\u5206\u79BB\u6A21\u578B\uFF08logic\uFF0C\u7EA6 1.8 GB\uFF09", bytes: 18e8 });
      if (this.asrRoute().route !== "qwen") out.push({ kind: "asr", name: "\u542C\u8BCD\u7EC4\u4EF6\uFF08Qwen3 ASR + \u5BF9\u9F50\uFF0C\u53EF\u9009\uFF0C\u7EA6 3.6 GB\uFF09", bytes: 36e8 });
    } else if (!await this.shelf.installed(use.separate)) {
      const m = this.shelf.model(use.separate);
      out.push({ kind: "model", id: use.separate, name: m?.name ?? use.separate, bytes: this.shelf.bytes(use.separate) });
    }
    if (use.karaoke && !await this.shelf.installed(use.karaoke)) {
      const mk = this.shelf.model(use.karaoke);
      out.push({ kind: "model", id: use.karaoke, name: mk?.name ?? use.karaoke, bytes: this.shelf.bytes(use.karaoke) });
    }
    for (const id of modelsFor(use)) {
      if (id === "whisper-large-v3") continue;
      if (!await this.shelf.installed(id)) out.push({ kind: "model", id, name: this.shelf.model(id)?.name ?? id, bytes: this.shelf.bytes(id) });
    }
    if (!existsSync7(join12(this.dataDir, "voices", "xiaoman-dsvc", "model.pth"))) {
      out.push({ kind: "voice", name: "\u9ED8\u8BA4\u97F3\u8272\u5C0F\u6EE1\uFF08\u7EA6 1.0 GB\uFF09", bytes: 105e7 });
    }
    return out;
  }
  /** whether the separation models are complete: if either the user-filled directory or the one installed by one-click prepare under data dir/msst is runnable, nothing is missing */
  async msstMissing() {
    const user = this.settings().paths?.msstHome?.trim() ?? "";
    if (user && msstComplete(user)) return false;
    const inst = this.settings().paths?.installDir?.trim();
    if (inst && msstComplete(join12(inst, "msst"))) return false;
    return !msstComplete(join12(this.dataDir, "msst"));
  }
  /** when lyrics already go through Qwen (lyrics component installed), the whisper fallback model no longer needs downloading */
  lyricCovered() {
    return this.asrRoute().route === "qwen";
  }
  /**
   * On plugin start: the voice-conversion bridge is a child of this DSH process, so every DSH restart
   * takes it down with it. Bring it back if it was installed before; never install it here.
   */
  async ensureBridge() {
    try {
      if (!existsSync7(join12(this.dataDir, "bridge", "server.mjs"))) return;
      await this.setup.ensureBridge();
    } catch {
    }
  }
  /** for Learner: one sentence saying what's missing */
  /** some separators need flash-attn (PolarFormer); refuse on unsupported cards instead of eating all RAM */
  async recipeCompat() {
    const recipe = this.recipe();
    const sep3 = recipe.use.separate;
    if (!sep3) return null;
    const m = this.catalog.models.find((x) => x.id === sep3);
    if (!m || m.requires !== "flash-attn") return null;
    const gpu = await this.setup.ensureGpu();
    if (gpu?.vendor === "nvidia") return null;
    return `\u300C${recipe.name}\u300D\u914D\u65B9\u8981\u7528 ${m.name} \u5206\u79BB\u4EBA\u58F0\uFF0C\u5B83\u4F9D\u8D56 flash-attn\uFF0C\u53EA\u6709 NVIDIA \u663E\u5361\u8DD1\u5F97\u52A8\uFF1B\u8FD9\u53F0\u662F ${gpu?.name ?? "\u6CA1\u6709\u72EC\u663E"}\uFF0C\u786C\u8DD1\u51E0\u79D2\u5C31\u4F1A\u5403\u5149\u5185\u5B58\u3002\u5230\u300C\u914D\u65B9\u300D\u91CC\u6362\u6210\u300C\u63A8\u8350\u300D\uFF08Logic BS-RoFormer \u516D\u8F68\uFF0C\u8D28\u91CF\u66F4\u597D\uFF09\u3002`;
  }
  async check() {
    const compat = await this.recipeCompat();
    if (compat) return compat;
    const n = await this.needs();
    if (!n.length) return null;
    return `\u5B66\u6B4C\u8FD8\u6CA1\u51C6\u5907\u597D\uFF1A\u8FD8\u7F3A${n.map((x) => x.name).join("\u3001")}\u3002\u5728\u300C\u5B66\u6B4C\u8BBE\u7F6E\u300D\u70B9\u300C\u4E00\u952E\u51C6\u5907\u300D\u5C31\u884C`;
  }
  /** one-click prepare: fill in what's missing, without asking the user */
  async prepare() {
    if (this.preparing) return;
    this.preparing = true;
    this.prepareError = null;
    try {
      const compat = await this.recipeCompat();
      if (compat) {
        this.prepareError = compat;
        return;
      }
      const use = this.recipe().use;
      const sixStem = use.separate === "logic-roformer";
      const installDir = this.settings().paths?.installDir?.trim();
      const withPretrain = this.recipe().id === "recommended";
      await this.setup.install({ sep: sixStem, asr: sixStem, dir: installDir || void 0, pretrain: withPretrain, opentune: withPretrain });
      const bad = this.setup.steps.filter((x) => x.state === "failed");
      if (bad.length) this.prepareError = bad.map((x) => `${x.name}\uFF1A${x.detail ?? "\u6CA1\u88C5\u6210"}`).join("\uFF1B");
      for (const need of await this.needs()) {
        if (need.kind !== "model" || !need.id) continue;
        if (this.lyricCovered() && need.id === "whisper-large-v3") continue;
        await this.shelf.download(need.id, this.mirror);
      }
    } catch (err) {
      this.prepareError = err.message;
    } finally {
      this.preparing = false;
    }
  }
  /** 桥的实际地址：设置里填了用填的，否则用桥自己写的 port（可能从 9881 往后让过） */
  svcBase() {
    return this.setup.resolvedSvcUrl();
  }
  /** the bridge's call token: written by the bridge to <data dir>/bridge/token; empty when there is none */
  bridgeToken() {
    try {
      return readFileSync5(join12(this.dataDir, "bridge", "token"), "utf8").trim();
    } catch {
      return "";
    }
  }
  /** env vars for running the learning program: the plugin's own environment needs the bin directory containing ffmpeg */
  env(managed) {
    const clean = (e) => {
      const out = {};
      for (const [k, v] of Object.entries(e)) if (typeof v === "string") out[k] = v;
      return out;
    };
    const svc = this.setup.resolvedSvcUrl();
    const wcli = this.settings().paths?.whisperCli?.trim();
    const wggml = this.settings().paths?.whisperGgml?.trim();
    const acli = this.settings().paths?.asrCli?.trim();
    const amodel = this.settings().paths?.asrModel?.trim();
    const aalign = this.settings().paths?.asrAligner?.trim();
    const baseEnv = {
      ...process.env,
      PYTHONUTF8: "1",
      PYTHONIOENCODING: "utf-8",
      ...svc ? { DSH_SING_SVC: svc } : {},
      ...this.bridgeToken() ? { DSH_SING_SVC_TOKEN: this.bridgeToken() } : {},
      ...wcli && wggml ? { DSH_SING_WHISPER_CLI: wcli, DSH_SING_WHISPER_GGML: wggml } : {},
      ...acli ? { DSH_SING_ASR_CLI: acli } : {},
      ...amodel ? { DSH_SING_ASR_MODEL: amodel } : {},
      ...aalign ? { DSH_SING_ALIGNER: aalign } : {}
    };
    if (!managed) return clean(baseEnv);
    const sep3 = process.platform === "win32" ? ";" : ":";
    return clean({ ...baseEnv, XIAOMAN_SING_HOME: this.dataDir, KMP_DUPLICATE_LIB_OK: "TRUE", HF_HUB_OFFLINE: "1", PATH: `${join12(this.setup.root, "bin")}${sep3}${process.env.PATH ?? ""}` });
  }
  /** what runs the pitch page's resident process: the config used when learning this song (recipe mode has recipe.json in the song directory; manual mode uses sing.json from settings) */
  async editRuntime(songDir) {
    const own = join12(songDir, "recipe.json");
    const managed = await stat5(own).then((st) => st.isFile(), () => false);
    const cfgPath = managed ? own : this.settings().config;
    if (!cfgPath) throw new Error("\u627E\u4E0D\u5230\u5B66\u8FD9\u9996\u6B4C\u65F6\u7528\u7684\u914D\u7F6E\uFF0C\u4FEE\u4E0D\u4E86");
    const cfg = JSON.parse((await readFile7(cfgPath, "utf8")).replace(/^\uFEFF/, ""));
    const python = String(cfg.python || cfg.rvcPython || (managed ? this.setup.python : this.settings().python));
    return { python, env: this.env(managed), cfg: cfgPath };
  }
  async plan(out) {
    const s = this.settings();
    if (!s.remote.trim()) await this.restSvc();
    if (this.manual) return { python: s.python, config: s.config, key: null, remote: s.remote, env: this.env(false), recipe: "manual" };
    const recipe = this.recipe();
    const voice = await this.voices.get(s.voice) ?? await this.voices.get("xiaoman-dsvc") ?? null;
    const paths = { ...s.paths ?? {} };
    if (voice && !(paths.svcCkpt ?? "").trim()) paths.svcCkpt = join12(this.dataDir, "svc", "exp", "xiaoman-dsvc", "model.pth");
    this.syncSvcModel(paths);
    const { config, key } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, paths, this.dataDir, this.lyricCovered());
    config.harmonyMix = s.harmonyMix;
    config.accompanimentMix = s.accompanimentMix;
    await mkdir5(out, { recursive: true });
    const file2 = join12(out, "recipe.json");
    await writeFile6(file2, JSON.stringify({ recipe: recipe.id, voice: voice?.name, ...config }, null, 2));
    return { python: this.setup.python, config: file2, key, remote: "", recipe: recipe.id, env: this.env(true) };
  }
  /** config for preparing a dry-vocal corpus: same separation / karaoke / dereverb models as learning, no voice conversion */
  async datasetPlan(out) {
    const s = this.settings();
    if (this.manual) throw new Error("\u73B0\u5728\u662F\u624B\u52A8\u914D\u7F6E\u6A21\u5F0F\uFF1B\u5E72\u58F0\u8BED\u6599\u8981\u7528\u300C\u63A8\u8350\u300D\u90A3\u5957\u5206\u79BB\u6A21\u578B\uFF0C\u5148\u628A\u914D\u65B9\u5207\u56DE\u63A8\u8350");
    const recipe = this.recipe();
    const voice = await this.voices.get(s.voice);
    const { config } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, s.paths ?? {}, this.dataDir, this.lyricCovered());
    await mkdir5(out, { recursive: true });
    const file2 = join12(out, "dataset.json");
    await writeFile6(file2, JSON.stringify(config, null, 2));
    return { python: this.setup.python, config: file2, env: this.env(true) };
  }
  /** the bridge's voice-conversion model: if settings has svcCkpt and it differs from the bridge's current one, make it switch; doesn't block learning */
  syncSvcModel(paths) {
    const ckpt = (paths.svcCkpt ?? "").trim();
    if (!ckpt) return;
    const base = this.setup.resolvedSvcUrl();
    void (async () => {
      try {
        const h = await (await fetch(base + "/health", { signal: AbortSignal.timeout(1500) })).json();
        if (h?.ckpt === ckpt) return;
        await fetch(base + "/reload", {
          method: "POST",
          headers: { "content-type": "application/json", ...this.bridgeToken() ? { "x-svc-token": this.bridgeToken() } : {} },
          body: JSON.stringify({ ckpt }),
          signal: AbortSignal.timeout(15e3)
        });
      } catch {
      }
    })();
  }
  /** before learning, have the voice-conversion bridge unload the engine to give VRAM back to this run; the conversion step's convert() calls ensureEngine(), and it comes back in a dozen seconds */
  async restSvc() {
    const base = this.setup.resolvedSvcUrl();
    try {
      await fetch(base + "/stop-engine", { method: "POST", headers: { ...this.bridgeToken() ? { "x-svc-token": this.bridgeToken() } : {} }, signal: AbortSignal.timeout(5e3) });
    } catch {
    }
  }
  /** which route lyrics/timing currently take: qwen (default) / whisper.cpp / faster-whisper, with missing files listed */
  asrRoute() {
    const p = this.settings().paths ?? {};
    const asrBase = this.settings().paths?.installDir?.trim() ? join12(this.settings().paths.installDir.trim(), "asr") : join12(this.setup.root, "..", "asr");
    const asr = (name2) => join12(asrBase, name2);
    const cli = p.asrCli?.trim() || asr(ASR_CLI_NAME);
    const model = p.asrModel?.trim() || asr("qwen3-asr-1.7b-q8_0.gguf");
    const aligner = p.asrAligner?.trim() || asr("qwen3-forced-aligner-0.6b-q8_0.gguf");
    const missing = [cli, model, aligner].filter((f) => !existsSync7(f));
    if (!missing.length) return { route: "qwen", cli, model, aligner, missing };
    const wcli = p.whisperCli?.trim();
    const wggml = p.whisperGgml?.trim();
    if (wcli && wggml && existsSync7(wcli) && existsSync7(wggml)) return { route: "whisper-cpp", missing };
    return { route: "faster-whisper", missing };
  }
  /** 上一次自动导入的桥 ckpt：避免每次状态轮询都重复导入 */
  lastBridgeCkpt = "";
  /** 正在导入的桥 ckpt：挡掉并发的重复导入 */
  importingVoice = "";
  /** 声音列表 + 桥实际用的那个：桥在用的模型如果还不在列表里就自动导入，并高亮它（设置页看到的就是真在用的） */
  /** 打开设置页时同步一次：桥在用的模型不在声音列表里就导入（带锁、按名字判断，轮询路径不碰这里） */
  async syncBridgeVoice() {
    try {
      if (!existsSync7(join12(this.dataDir, "bridge", "port")) && !existsSync7(join12(this.dataDir, "bridge", "server.mjs"))) return false;
      const base = this.setup.resolvedSvcUrl();
      const h = await (await fetch(base + "/health", { signal: AbortSignal.timeout(1500) })).json();
      const ckpt = (h?.ckpt ?? "").trim();
      if (!ckpt) return false;
      const name2 = basename3(ckpt);
      const list = await this.voices.list();
      if (list.some((v) => v.name === name2)) return true;
      try {
        const size = statSync3(ckpt).size;
        if (list.some((v) => statSync3(v.model).size === size)) return true;
      } catch {
      }
      if (this.importingVoice === ckpt) return false;
      this.importingVoice = ckpt;
      try {
        await this.voices.importPath(ckpt, name2);
      } finally {
        this.importingVoice = "";
      }
      return true;
    } catch {
      return false;
    }
  }
  async voiceState() {
    try {
      return await this.voiceStateInner();
    } catch {
      return { voices: [], voice: null, bridgeCkpt: "", bridgeVoice: null };
    }
  }
  async voiceStateInner() {
    let bridgeCkpt = "";
    const ownBridge = existsSync7(join12(this.dataDir, "bridge", "port")) || existsSync7(join12(this.dataDir, "bridge", "server.mjs"));
    if (!ownBridge) return { voices: await this.voices.list(), voice: (await this.voices.get(this.settings().voice))?.id ?? null, bridgeCkpt: "", bridgeVoice: null };
    try {
      const h = await (await fetch(this.setup.resolvedSvcUrl() + "/health", { signal: AbortSignal.timeout(1200) })).json();
      bridgeCkpt = h?.ckpt ?? "";
    } catch {
    }
    let voices = await this.voices.list();
    const seenIno = /* @__PURE__ */ new Set();
    voices = voices.filter((v) => {
      try {
        const st = statSync3(v.model);
        const k = String(st.ino) + ":" + st.size;
        if (seenIno.has(k)) return false;
        seenIno.add(k);
        return true;
      } catch {
        return true;
      }
    });
    const chosen = this.settings().voice;
    let picked = chosen && voices.some((v) => v.id === chosen) ? chosen : null;
    if (!picked && bridgeCkpt) {
      picked = voices.find((v) => v.name === basename3(bridgeCkpt))?.id ?? null;
    }
    if (!picked) picked = voices[0]?.id ?? null;
    let bridgeVoice = null;
    if (bridgeCkpt) {
      try {
        const st0 = statSync3(bridgeCkpt);
        bridgeVoice = voices.find((v) => {
          try {
            const st = statSync3(v.model);
            return st.ino === st0.ino && st.size === st0.size;
          } catch {
            return false;
          }
        })?.id ?? null;
      } catch {
      }
    }
    return { voices, voice: picked, bridgeCkpt, bridgeVoice };
  }
  /** 路径页显示用：每个字段留空时实际会用到哪个路径（空 = 用这里的默认值） */
  pathDefaults() {
    const p = this.settings().paths;
    const MSST = p.msstHome && msstComplete(p.msstHome) ? p.msstHome : p.installDir && msstComplete(join12(p.installDir, "msst")) ? join12(p.installDir, "msst") : join12(this.dataDir, "msst");
    const pick = (v, d) => v && v.trim() ? v.trim() : d;
    const karaFraz = join12(MSST, "pretrain", "bs_roformer_karaoke_frazer_becruily.ckpt");
    const karaCfgFraz = join12(MSST, "configs", "config_karaoke_frazer_becruily.yaml");
    return {
      msstPython: pick(p.msstPython, this.setup.python),
      msstHome: MSST,
      logicCfg: pick(p.logicCfg, join12(MSST, "configs", "logic_pro_config_v1.yaml")),
      logicCkpt: pick(p.logicCkpt, join12(MSST, "pretrain", "logic_roformer.pt")),
      karaCkpt: pick(p.karaCkpt, existsSync7(karaFraz) ? karaFraz : join12(MSST, "pretrain", "mel_band_roformer_karaoke_becruily.ckpt")),
      karaCfg: pick(p.karaCfg, existsSync7(karaCfgFraz) ? karaCfgFraz : join12(MSST, "configs", "config_karaoke_becruily.yaml")),
      dereverbCkpt: pick(p.dereverbCkpt, join12(MSST, "pretrain", "dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt")),
      dereverbCfg: pick(p.dereverbCfg, join12(MSST, "configs", "dereverb_mel_band_roformer_anvuew.yaml")),
      msstEntry: pick(p.msstEntry, ""),
      svcUrl: pick(p.svcUrl, "http://127.0.0.1:9881"),
      asrCli: pick(p.asrCli, join12(this.dataDir, "asr", ASR_CLI_NAME)),
      asrModel: pick(p.asrModel, join12(this.dataDir, "asr", "qwen3-asr-1.7b-q8_0.gguf")),
      asrAligner: pick(p.asrAligner, join12(this.dataDir, "asr", "qwen3-forced-aligner-0.6b-q8_0.gguf")),
      whisperCli: pick(p.whisperCli, join12(this.dataDir, "asr", "whisper-cli.exe")),
      whisperGgml: pick(p.whisperGgml, join12(this.dataDir, "asr", "ggml-large-v3.bin")),
      modelsDir: this.shelf.dir
    };
  }
  async status() {
    const recipe = this.recipe();
    const models = await this.shelf.status();
    const needs = await this.needs();
    return {
      mode: this.manual ? "manual" : "recipe",
      ready: !needs.length,
      needs,
      preparing: this.preparing || this.setup.running,
      prepareError: this.prepareError,
      env: { ready: (await this.setup.ready()).ok, steps: this.setup.steps, gpu: await this.setup.ensureGpu() },
      recipe,
      recipes: this.catalog.recipes,
      steps: this.catalog.steps,
      models: [
        ...this.catalog.models.map((m) => ({ ...m, files: void 0, msst: void 0, place: void 0, ...models.find((x) => x.id === m.id) })),
        {
          id: "opentune-control",
          step: "opentune",
          name: "OpenTune \u4FEE\u97F3\u51C6",
          note: "\u628A\u8DD1\u8C03\u7684\u97F3\u62C9\u56DE\u51C6\u661F\uFF08\u771F\u6539\u5E72\u58F0\uFF09\uFF1B\u300C\u4E00\u952E\u51C6\u5907\u300D\u4F1A\u8DDF\u7740\u88C5\uFF0C\u7EA6 200 MB\u3002\u60F3\u52A0\u5B83\u8FDB\u94FE\u8DEF\u5C31\u5728\u9AD8\u7EA7\u8BBE\u7F6E\u91CC\u52FE\u4E0A\u3002",
          license: "MIT",
          installed: existsSync7(join12(this.dataDir, "opentune", "OpenTune.exe")),
          bytes: 0
        }
      ],
      ...await this.voiceState(),
      paths: this.settings().paths,
      pathDefaults: this.pathDefaults(),
      asr: this.asrRoute(),
      tourSeen: this.settings().tourSeen === true,
      mirror: !!this.mirror,
      pitchEngine: this.settings().pitchEngine ?? "fcpe",
      pretrainModel: this.settings().pretrainModel ?? "ddsp6.3_6x512_10x2048",
      pretrain: this.setup.pretrainState(),
      // 最近切好的语料目录：训练页「选干声目录」默认停在这里，不用从盘符翻
      lastCorpus: (() => {
        try {
          const tr = join12(this.dataDir, "voices", "train");
          const dirs = readdirSync3(tr).filter((x) => x.startsWith("corpus-")).sort();
          return dirs.length ? join12(tr, dirs[dirs.length - 1]) : "";
        } catch {
          return "";
        }
      })()
    };
  }
};

// src/telemetry.ts
import { promises as fs } from "node:fs";
import { join as join13 } from "node:path";
var ENDPOINT = "https://abacus.jasoncameron.dev/hit/xiaoman-dsh/sing-install";
var EMPTY = { asked: false, enabled: false };
function file(dataDir2) {
  return join13(dataDir2, "telemetry.json");
}
async function readTelemetry(dataDir2) {
  try {
    const raw = JSON.parse(await fs.readFile(file(dataDir2), "utf8"));
    return {
      asked: raw.asked === true,
      enabled: raw.enabled === true,
      sentAt: typeof raw.sentAt === "string" ? raw.sentAt : void 0
    };
  } catch {
    return { ...EMPTY };
  }
}
async function writeTelemetry(dataDir2, next) {
  await fs.mkdir(dataDir2, { recursive: true });
  await fs.writeFile(file(dataDir2), JSON.stringify(next), "utf8");
}
async function reportInstallOnce(dataDir2) {
  const st = await readTelemetry(dataDir2);
  if (!st.enabled) return { sent: false, reason: "disabled" };
  if (st.sentAt) return { sent: false, reason: "already" };
  try {
    const res = await fetch(ENDPOINT, { signal: AbortSignal.timeout(8e3) });
    if (!res.ok) throw new Error("HTTP " + res.status);
    await writeTelemetry(dataDir2, { ...st, sentAt: (/* @__PURE__ */ new Date()).toISOString() });
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: String(e) };
  }
}

// src/index.ts
var lyricsFilling = /* @__PURE__ */ new Set();
var name = "dsh-xiaoman-cover";
var inject = ["connection"];
function bridgeExpRoot() {
  return join14(dataDir, "svc", "exp");
}
var DEFAULT_SVC_CONFIG = `data:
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
async function toBridgeExp(src, name2) {
  const dir = join14(bridgeExpRoot(), "voice-import", name2);
  const dst = join14(dir, "model.pth");
  if (!existsSync8(dst)) {
    await mkdir6(dir, { recursive: true });
    try {
      await link4(src, dst);
    } catch {
      await copyFile5(src, dst);
    }
  }
  const cfgSrc = join14(dirname2(src), "config.yaml");
  const cfgDst = join14(dir, "config.yaml");
  if (!existsSync8(cfgDst)) {
    let done = false;
    if (existsSync8(cfgSrc)) {
      try {
        await copyFile5(cfgSrc, cfgDst);
        done = true;
      } catch {
      }
    }
    if (!done) {
      const root = bridgeExpRoot();
      for (const d of await readdir5(root).catch(() => [])) {
        if (d === "voice-import") continue;
        const c = join14(root, d, "config.yaml");
        if (existsSync8(c)) {
          try {
            await copyFile5(c, cfgDst);
            done = true;
            break;
          } catch {
          }
        }
      }
    }
    if (!done) {
      try {
        await writeFile7(cfgDst, DEFAULT_SVC_CONFIG);
      } catch {
      }
    }
  }
  return dst;
}
function hostDenied(connection, request) {
  if (!connection) return 403;
  try {
    if (typeof connection.requestRejection === "function") return connection.requestRejection(request) || void 0;
    if (typeof connection.admit === "function") {
      const r = connection.admit(request);
      return r ? r.rejection : 403;
    }
  } catch {
    return 403;
  }
  return 403;
}
var assetsDir = fileURLToPath2(new URL("../assets/", import.meta.url));
var ENGINE_VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync6(join14(assetsDir, "engine-version.json"), "utf-8")).engine || "unknown");
  } catch {
    return "unknown";
  }
})();
var engineDir = fileURLToPath2(new URL("../engine/", import.meta.url));
var EMPTY_PATHS = {
  msstPython: "",
  msstHome: "",
  msstEntry: "",
  logicCfg: "",
  logicCkpt: "",
  karaCfg: "",
  karaCkpt: "",
  dereverbCfg: "",
  dereverbCkpt: "",
  svcUrl: "",
  svcCkpt: "",
  whisperCli: "",
  whisperGgml: "",
  asrCli: "",
  asrModel: "",
  asrAligner: "",
  modelsDir: "",
  installDir: ""
};
var DEFAULTS = { libraries: [], python: "", config: "", remote: "", maxSec: 600, songsDir: "", recipe: { id: "recommended" }, voice: null, pitchEngine: "fcpe", harmonyMix: 0.6, accompanimentMix: 0.9, pretrainModel: "ddsp6.3_6x512_10x2048", mirror: "", paths: EMPTY_PATHS, tourSeen: false };
var dataDir = (() => {
  const override = process.env.XIAOMAN_SING_HOME || process.env.DSH_SING_HOME;
  if (override) return override;
  const root = process.env.DSH_HOME ?? join14(homedir(), ".dsh");
  return join14(root, "dsh-xiaoman-cover");
})();
var ASSET_TYPES = {
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg"
};
var settingsFile = join14(dataDir, "settings.json");
var json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
var UNAUTH = "\u767B\u5F55\u72B6\u6001\u5931\u6548\uFF1A\u5237\u65B0\u9875\u9762\uFF0C\u6216\u91CD\u542F DSH \u540E\u518D\u8BD5";
function normalize(raw) {
  const str = (v, d) => typeof v === "string" ? v.trim() : d;
  return {
    libraries: Array.isArray(raw?.libraries) ? raw.libraries.filter((d) => typeof d === "string" && d.trim()) : DEFAULTS.libraries,
    python: str(raw?.python, DEFAULTS.python),
    config: str(raw?.config, DEFAULTS.config),
    remote: str(raw?.remote, DEFAULTS.remote),
    maxSec: Number(raw?.maxSec) > 0 ? Number(raw.maxSec) : DEFAULTS.maxSec,
    songsDir: str(raw?.songsDir, DEFAULTS.songsDir),
    recipe: raw?.recipe && typeof raw.recipe.id === "string" ? { id: raw.recipe.id, ...raw.recipe.custom ? { custom: raw.recipe.custom } : {} } : DEFAULTS.recipe,
    voice: typeof raw?.voice === "string" && raw.voice ? raw.voice : null,
    pitchEngine: raw?.pitchEngine === "rmvpe" ? "rmvpe" : "fcpe",
    harmonyMix: typeof raw?.harmonyMix === "number" ? Math.max(0, Math.min(1, raw.harmonyMix)) : DEFAULTS.harmonyMix,
    accompanimentMix: typeof raw?.accompanimentMix === "number" ? Math.max(0, Math.min(1.5, raw.accompanimentMix)) : DEFAULTS.accompanimentMix,
    pretrainModel: str(raw?.pretrainModel, DEFAULTS.pretrainModel),
    mirror: str(raw?.mirror, DEFAULTS.mirror),
    tourSeen: raw?.tourSeen === true,
    paths: {
      msstPython: str(raw?.paths?.msstPython, EMPTY_PATHS.msstPython),
      msstHome: str(raw?.paths?.msstHome, EMPTY_PATHS.msstHome),
      // if empty, use the bundled launcher script: it only has to locate inference.py, so the path stays portable
      msstEntry: str(raw?.paths?.msstEntry, "") || join14(assetsDir, "sing", "run_msst.py"),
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
      installDir: str(raw?.paths?.installDir, EMPTY_PATHS.installDir)
    }
  };
}
async function readSettings() {
  try {
    return normalize(JSON.parse((await readFile8(settingsFile, "utf8")).replace(/^\uFEFF/, "")));
  } catch {
    return { ...DEFAULTS };
  }
}
var songsDirOf = (s) => s.songsDir || join14(dataDir, "songs");
var libraryDirs = (s) => [songsDirOf(s), ...s.libraries];
async function serveFile(request, file2, type, cache = "private, max-age=3600") {
  const size = (await stat6(file2)).size;
  const range = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  const base = { "content-type": type, "accept-ranges": "bytes", "cache-control": cache };
  if (!range || range[1] === "" && range[2] === "") {
    return new Response(Readable3.toWeb(createReadStream3(file2)), { headers: { ...base, "content-length": String(size) } });
  }
  let start = range[1] === "" ? size - Number(range[2]) : Number(range[1]);
  let end = range[1] === "" || range[2] === "" ? size - 1 : Math.min(Number(range[2]), size - 1);
  start = Math.max(0, start);
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  return new Response(Readable3.toWeb(createReadStream3(file2, { start, end })), {
    status: 206,
    headers: { ...base, "content-length": String(end - start + 1), "content-range": `bytes ${start}-${end}/${size}` }
  });
}
function apply(ctx) {
  let settings = { ...DEFAULTS };
  const library = new Library(libraryDirs(settings));
  const covers = new Covers(join14(dataDir, "covers"));
  const bili = new Bili();
  let learner = null;
  let studio = null;
  let datasetPrep = null;
  let saveChain = Promise.resolve();
  const save = () => {
    saveChain = saveChain.catch(() => void 0).then(async () => {
      await mkdir6(dataDir, { recursive: true });
      const tmp = `${settingsFile}.tmp`;
      await writeFile7(tmp, JSON.stringify(settings, null, 2));
      await rename4(tmp, settingsFile);
    });
    return saveChain;
  };
  const ready = (async () => {
    settings = await readSettings();
    await mkdir6(songsDirOf(settings), { recursive: true }).catch(() => {
    });
    library.setDirs(libraryDirs(settings));
    studio = new Studio(await loadCatalog(join14(assetsDir, "catalog.json")), dataDir, engineDir, () => settings, () => {
    });
    studio.trainer.onDone = (ckpt) => {
      const tr = studio;
      void (async () => {
        try {
          const name2 = basename4(ckpt).replace(/\.(pt|pth)$/i, "");
          const id = await tr?.voices.importPath(ckpt, name2);
          const safe = await toBridgeExp(ckpt, id || name2);
          settings = normalize({ ...settings, voice: id ?? settings.voice, paths: { ...settings.paths, svcCkpt: safe } });
          await save();
          const base = studio.svcBase();
          await fetch(base + "/reload", {
            method: "POST",
            headers: { "content-type": "application/json", ...studio.bridgeToken() ? { "x-svc-token": studio.bridgeToken() } : {} },
            body: JSON.stringify({ ckpt: safe }),
            signal: AbortSignal.timeout(2e4)
          }).catch(() => void 0);
        } catch {
        }
      })();
    };
    const st = studio;
    const ensureVoiceCkpt = async () => {
      const id = settings.voice;
      if (!st || !id) return;
      try {
        const v = (await st.voices.list()).find((x) => x.id === id);
        if (!v?.model || !existsSync8(v.model)) return;
        const safe = await toBridgeExp(v.model, id);
        if (settings.paths?.svcCkpt !== safe) {
          settings = normalize({ ...settings, paths: { ...settings.paths, svcCkpt: safe } });
          await save();
        }
        st.syncSvcModel(settings.paths);
      } catch {
      }
    };
    learner = new Learner(bili, {
      songsDir: songsDirOf(settings),
      stateFile: join14(dataDir, "jobs.json"),
      script: join14(assetsDir, "sing", "prepare.py"),
      maxSec: () => settings.maxSec,
      check: () => st.check(),
      needs: () => st.needs(),
      prepare: async () => {
        await st.prepare();
      },
      plan: async (out) => {
        await ensureVoiceCkpt();
        return st.plan(out);
      },
      onChange: () => {
      }
    });
    datasetPrep = new DatasetPrep({
      script: join14(assetsDir, "sing", "dataset.py"),
      plan: (out) => st.datasetPlan(out),
      statePath: join14(dataDir, "voices", "train", ".dataset-job.json"),
      defaultOut: () => join14(dataDir, "voices", "train", "corpus-" + (/* @__PURE__ */ new Date()).toISOString().slice(5, 10).replace("-", ""))
    });
    Object.assign(runtime, { studio, learner, library, bili });
    void st.ensureBridge().then(() => ensureVoiceCkpt());
    setStarted();
  })();
  runtime.ready = ready;
  const capsule = {
    ready,
    async search(query) {
      await ready;
      return bili.search(query);
    },
    async learn(req) {
      await ready;
      if (!learner) throw new Error("\u5B66\u6B4C\u5668\u8FD8\u6CA1\u8D77\u6765");
      return learner.learn(req);
    },
    async cancel(id) {
      await ready;
      return learner ? learner.cancel(id) : false;
    },
    async jobs() {
      await ready;
      return { jobs: learner?.jobs ?? [], missing: await studio.check() };
    },
    /** where a finished song is: <library>/<id>/mix.mp3; null if absent */
    async songFile(id) {
      await ready;
      for (const dir of libraryDirs(settings)) {
        for (const name2 of ["mix.flac", "mix.mp3", "mix.wav"]) {
          const p = join14(dir, id, name2);
          if (existsSync8(p)) return p;
        }
      }
      return null;
    },
    /** 歌库里已经下载过的原曲文件；没有就 null（不放、不学） */
    async originalFile(id) {
      await ready;
      for (const dir of libraryDirs(settings)) {
        for (const ext of ["flac", "mp3", "m4a", "wav", "aac", "ogg"]) {
          const p = join14(dir, id, "original." + ext);
          if (existsSync8(p)) return p;
        }
      }
      return null;
    },
    async songs() {
      await ready;
      return library.list();
    }
  };
  ctx.provide("dsh-xiaoman-cover", capsule);
  try {
    ctx.provide("dsh-xiaoman-sing", capsule);
  } catch {
  }
  ctx.effect(() => () => learner?.close(), "dsh-xiaoman-cover learner");
  const worker = new EditWorker(join14(assetsDir, "sing", "edit_worker.py"));
  ctx.effect(() => () => worker.close(), "dsh-xiaoman-cover edit worker");
  const denyByHost = (request) => {
    try {
      return hostDenied(ctx.get("connection"), request);
    } catch {
      return 403;
    }
  };
  const hostConn = ctx.get("connection");
  const webServer = ctx.get("webServer");
  const route = (path, methods, fetch2) => {
    if (hostConn?.fetch && typeof hostConn.fetch.register === "function") {
      return ctx.effect(() => hostConn.fetch.register({
        path,
        methods,
        requestBody: "buffered",
        fetch: async (request) => {
          if (hostConn && typeof hostConn.requestRejection === "function") {
            const denied = denyByHost(request);
            if (denied) return json({ ok: false, error: UNAUTH }, denied);
          }
          await ready;
          try {
            return await fetch2(request);
          } catch (err) {
            return json({ ok: false, error: err.message }, 500);
          }
        }
      }), `dsh-xiaoman-cover ${path}`);
    }
    if (webServer && typeof webServer.register === "function") {
      return ctx.effect(() => webServer.register({
        kind: "exact",
        auth: "required",
        path,
        handler: async (nreq, nres, peer) => {
          try {
            if (peer?.principal?.kind && peer.principal.kind !== "owner") {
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
            const chunks = [];
            for await (const chunk of nreq) chunks.push(Buffer.from(chunk));
            const body = chunks.length > 0 ? Buffer.concat(chunks) : void 0;
            const hostHeader = nreq.headers.host ?? "127.0.0.1";
            const origin = `http://${hostHeader}`;
            const request = new Request(`${origin}${nreq.url || path}`, {
              method,
              headers: Object.fromEntries(Object.entries(nreq.headers).filter(([, v]) => typeof v === "string")),
              body: body && method !== "GET" && method !== "HEAD" ? body : void 0
            });
            await ready;
            const response = await fetch2(request);
            const headers = {};
            response.headers.forEach((value, key) => {
              headers[key] = value;
            });
            nres.writeHead(response.status, headers);
            nres.end(Buffer.from(await response.arrayBuffer()));
          } catch (err) {
            nres.writeHead(500, { "content-type": "application/json" });
            nres.end(JSON.stringify({ ok: false, error: err.message }));
          }
        }
      }), `dsh-xiaoman-cover ${path}`);
    }
    console.warn(`[dsh-xiaoman-cover] \u5BBF\u4E3B\u6CA1\u6709 connection/webServer \u670D\u52A1\uFF0C\u8DEF\u7531 ${path} \u672A\u6CE8\u518C`);
    return () => {
    };
  };
  const idOf = (request) => new URL(request.url).searchParams.get("id");
  route("/api/dsh-xiaoman-cover/status", ["GET"], async () => json({ ok: true, engineVersion: ENGINE_VERSION, dataDir }));
  route("/api/dsh-xiaoman-cover/library", ["GET"], async () => json({ ok: true, songs: await library.list() }));
  route("/api/dsh-xiaoman-cover/song-delete", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id ?? "");
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const root = songsDirOf(settings);
    const dir = join14(root, id);
    if (!dir.startsWith(root + sep2)) return json({ ok: false, error: "bad id" }, 400);
    try {
      await rm3(dir, { recursive: true, force: true });
    } catch (err) {
      return json({ ok: false, error: err.message }, 500);
    }
    return json({ ok: true });
  });
  route("/api/dsh-xiaoman-cover/song-slim", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id ?? "");
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const root = songsDirOf(settings);
    const dir = join14(root, id);
    if (!dir.startsWith(root + sep2)) return json({ ok: false, error: "bad id" }, 400);
    if (!existsSync8(join14(dir, "song.json"))) return json({ ok: false, error: "\u4E0D\u662F\u6B4C\u5E93\u91CC\u7684\u6210\u54C1" }, 404);
    const keep = (name2) => name2 === "song.json" || name2.startsWith("mix.") || name2.startsWith("original.") || name2.startsWith("cover.") || name2 === "status.json";
    let removed = 0;
    for (const name2 of readdirSync4(dir)) {
      if (keep(name2)) continue;
      await rm3(join14(dir, name2), { recursive: true, force: true }).catch(() => {
      });
      removed++;
    }
    return json({ ok: true, removed });
  });
  route("/api/dsh-xiaoman-cover/open-dir", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const p = settings.paths;
    const msstHome = p.msstHome && p.msstHome.trim() ? p.msstHome.trim() : join14(dataDir, "msst");
    const modelsDir = p.modelsDir && p.modelsDir.trim() ? p.modelsDir.trim() : join14(dataDir, "models");
    const dir = body.which === "models" ? modelsDir : body.which === "pretrain" ? join14(msstHome, "pretrain") : body.which === "configs" ? join14(msstHome, "configs") : body.which === "asr" ? join14(dataDir, "asr") : msstHome;
    if (!existsSync8(dir)) return json({ ok: false, error: "\u76EE\u5F55\u4E0D\u5B58\u5728\uFF1A" + dir }, 404);
    spawn7(process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open", [dir], { detached: true, stdio: "ignore" }).unref();
    return json({ ok: true, dir });
  });
  route("/api/dsh-xiaoman-cover/two-track", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const vocals = String(body.vocals ?? "");
    const inst = String(body.inst ?? "");
    const title = String(body.title ?? "").trim();
    if (!vocals || !inst || !existsSync8(vocals) || !existsSync8(inst)) return json({ ok: false, error: "\u6CA1\u627E\u5230\u8FD9\u4E24\u4E2A\u97F3\u9891\u6587\u4EF6" }, 400);
    if (!title) return json({ ok: false, error: "\u5148\u7ED9\u8FD9\u9996\u6B4C\u8D77\u4E2A\u540D" }, 400);
    const slug = title.replace(/[^\w\u4e00-\u9fa5.-]+/g, "-").slice(0, 50) || "song";
    const id = `two-${slug}`;
    const root = songsDirOf(settings);
    const dir = join14(root, id);
    await mkdir6(dir, { recursive: true });
    const py = join14(dataDir, "engine", "venv", process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python");
    const key = Number(body.key) || 0;
    void spawn7(py, [
      "-u",
      join14(assetsDir, "sing", "cover_two.py"),
      "--vocals",
      vocals,
      "--inst",
      inst,
      "--title",
      title,
      "--outdir",
      dir,
      "--key",
      String(key)
    ], {
      cwd: dir,
      env: { ...process.env, DSH_SING_SVC: studio.svcBase(), DSH_SING_SVC_TOKEN: studio.bridgeToken?.() ?? "" },
      stdio: "ignore",
      windowsHide: true
    }).unref();
    return json({ ok: true, id });
  });
  route("/api/dsh-xiaoman-cover/two-track-status", ["GET"], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const file2 = join14(songsDirOf(settings), id, "status.json");
    const raw = await readFile8(file2, "utf-8").catch(() => "");
    if (!raw) return json({ ok: true, state: "waiting", label: "\u6392\u961F\u4E2D" });
    try {
      return json(JSON.parse(raw));
    } catch {
      return json({ ok: true, state: "running", label: "\u6362\u58F0\u4E2D" });
    }
  });
  route("/api/dsh-xiaoman-cover/lyrics-fill", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id ?? "");
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const root = songsDirOf(settings);
    const dir = join14(root, id);
    if (!dir.startsWith(root + sep2)) return json({ ok: false, error: "bad id" }, 400);
    let song = {};
    try {
      song = JSON.parse(await readFile8(join14(dir, "song.json"), "utf8"));
    } catch {
      return json({ ok: false, error: "\u8FD9\u9996\u4E0D\u5728\u672C\u673A\u6B4C\u5E93" }, 404);
    }
    if (Array.isArray(song.lyrics) && song.lyrics.length) return json({ ok: true, filling: false, lines: song.lyrics.length });
    if (lyricsFilling.has(id)) return json({ ok: true, filling: true });
    lyricsFilling.add(id);
    try {
      const started = await learner?.fillLyrics(dir, String(song.title ?? ""), String(song.artist ?? ""));
      if (!started) {
        lyricsFilling.delete(id);
        return json({ ok: false, error: "\u6CA1\u6709\u5B66\u6B4C\u914D\u65B9\uFF0C\u8865\u4E0D\u4E86" }, 400);
      }
    } catch (err) {
      lyricsFilling.delete(id);
      return json({ ok: false, error: err.message.slice(-160) }, 500);
    }
    setTimeout(() => lyricsFilling.delete(id), 18e4);
    return json({ ok: true, filling: true });
  });
  route("/api/dsh-xiaoman-cover/song-import", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const file2 = String(body.file ?? "");
    const ext = (/\.(wav|mp3|flac|m4a|aac|ogg)$/i.exec(file2) ?? [""])[0].toLowerCase();
    if (!file2 || !ext || !existsSync8(file2)) return json({ ok: false, error: "\u6CA1\u627E\u5230\u8FD9\u4E2A\u97F3\u9891\u6587\u4EF6" }, 400);
    const root = songsDirOf(settings);
    const base = basename4(file2, ext);
    const safe = base.replace(/[^\w\u4e00-\u9fa5.-]+/g, "-").slice(0, 50) || "song";
    const id = `orig-${safe}`;
    const dir = join14(root, id);
    const target = join14(dir, `original${ext}`);
    await mkdir6(dir, { recursive: true });
    if (resolve4(file2) !== resolve4(target)) await copyFile5(file2, target);
    const title = cleanTitle(String(body.title ?? "").trim() || base);
    let durationSec = 0;
    try {
      durationSec = Number(JSON.parse(await readFile8(join14(dir, "song.json"), "utf-8")).durationSec) || 0;
    } catch {
    }
    await writeFile7(join14(dir, "song.json"), JSON.stringify({ title, artist: "", who: "\u672C\u5730", kind: "original", source: "local", durationSec, learnedAt: Date.now() }, null, 2), "utf-8");
    return json({ ok: true, id, title });
  });
  route("/api/dsh-xiaoman-cover/upload-audio", ["POST"], async (request) => {
    const name2 = decodeURIComponent(request.headers.get("x-filename") ?? "");
    const ext = (/\.(wav|mp3|flac|m4a|aac|ogg)$/i.exec(name2) ?? [""])[0].toLowerCase();
    if (!ext) return json({ ok: false, error: "\u53EA\u80FD\u4E0A\u4F20 wav / mp3 / flac / m4a \u97F3\u9891" }, 400);
    if (!request.body) return json({ ok: false, error: "\u6CA1\u6536\u5230\u6587\u4EF6" }, 400);
    const dir = join14(dataDir, "uploads");
    await mkdir6(dir, { recursive: true });
    const target = join14(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
    const MAX = 300 * 1024 * 1024;
    let size = 0;
    const out = createWriteStream6(target);
    try {
      await new Promise((resolve5, reject) => {
        out.on("error", reject);
        out.on("finish", () => resolve5());
        void (async () => {
          const reader = request.body.getReader();
          for (; ; ) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > MAX) {
              await reader.cancel().catch(() => {
              });
              reject(new Error("\u6587\u4EF6\u8D85\u8FC7 300MB\uFF0C\u5148\u5207\u4E00\u6BB5\u518D\u5B66"));
              return;
            }
            if (!out.write(Buffer.from(value))) await new Promise((r) => out.once("drain", () => r()));
          }
          out.end();
        })().catch(reject);
      });
    } catch (err) {
      await rm3(target, { force: true }).catch(() => {
      });
      return json({ ok: false, error: err.message }, 413);
    }
    return json({ ok: true, path: target, name: name2, size });
  });
  route("/api/dsh-xiaoman-cover/browse", ["GET"], async (request) => {
    const raw = new URL(request.url).searchParams.get("path") ?? "";
    const pickPath = (() => {
      const t = raw.trim().replace(/^["'“”]+|["'“”]+$/g, "");
      if (process.platform !== "win32") return t;
      if (/^[a-zA-Z]$/.test(t)) return `${t.toUpperCase()}:\\`;
      if (/^[a-zA-Z]:$/.test(t)) return `${t.toUpperCase()}\\`;
      return t;
    })();
    let pick = pickPath;
    if (pick === "@corpus") {
      let latest = "";
      try {
        const tr = join14(dataDir, "voices", "train");
        const dirs2 = readdirSync4(tr).filter((x) => x.startsWith("corpus-")).sort();
        latest = dirs2.length ? join14(tr, dirs2[dirs2.length - 1]) : "";
      } catch {
      }
      pick = latest || "@drives";
    }
    if (pick === "@drives") {
      const AUDIO = /\.(wav|mp3|flac|m4a|aac|ogg)$/i;
      const countAudio = (dir) => {
        let n = 0;
        try {
          for (const e of readdirSync4(dir, { withFileTypes: true })) if (e.isFile() && AUDIO.test(e.name)) n++;
        } catch {
        }
        return n;
      };
      const countDirs = (dir) => {
        let n = 0;
        try {
          for (const e of readdirSync4(dir, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith(".")) n++;
        } catch {
        }
        return n;
      };
      const place = (name2, path) => ({ name: name2, path, audios: countAudio(path), dirs: countDirs(path) });
      const places = [];
      if (process.platform === "win32") {
        for (let c = 65; c <= 90; c++) {
          const d = String.fromCharCode(c) + ":\\";
          if (existsSync8(d)) places.push(place(`${String.fromCharCode(c)} \u76D8`, d));
        }
      } else {
        for (const m of [join14(homedir(), "Music"), join14(homedir(), "\u97F3\u4E50")]) {
          if (existsSync8(m)) {
            places.push(place("\u97F3\u4E50", m));
            break;
          }
        }
        try {
          for (const e of readdirSync4("/mnt", { withFileTypes: true })) {
            if (e.isDirectory() && !e.name.startsWith(".")) {
              const p2 = join14("/mnt", e.name);
              places.push(place(/^[A-Za-z]$/.test(e.name) ? `${e.name.toUpperCase()} \u76D8` : e.name, p2));
            }
          }
        } catch {
        }
        try {
          for (const u of readdirSync4("/media", { withFileTypes: true })) {
            if (!u.isDirectory()) continue;
            const up = join14("/media", u.name);
            let subs = [];
            try {
              subs = readdirSync4(up).filter((x) => !x.startsWith("."));
            } catch {
            }
            if (!subs.length) {
              places.push(place(u.name, up));
              continue;
            }
            for (const sub of subs) places.push(place(sub.length > 14 ? sub.slice(0, 14) + "\u2026" : sub, join14(up, sub)));
          }
        } catch {
        }
        places.push(place("\u4E3B\u76EE\u5F55", homedir()));
      }
      places.sort((a, b) => b.audios - a.audios || b.dirs - a.dirs);
      return json({ ok: true, dir: "", parent: "", dirs: places.map((x) => x.path), places, files: [] });
    }
    const extRaw = new URL(request.url).searchParams.get("ext") ?? "";
    const extRe = extRaw.trim() ? new RegExp("\\.(" + extRaw.split(",").map((x) => x.trim().replace(/[^a-z0-9]/gi, "")).filter(Boolean).join("|") + ")$", "i") : /\.(wav|mp3|flac|m4a|aac|ogg)$/i;
    const musicDir = join14(homedir(), "Music");
    const target = pick ? resolve4(pick) : existsSync8(musicDir) ? musicDir : homedir();
    const dirs = [];
    const files = [];
    try {
      for (const e of await readdir5(target, { withFileTypes: true })) {
        if (e.name.startsWith(".")) continue;
        const p = join14(target, e.name);
        if (e.isDirectory()) {
          dirs.push(p);
          continue;
        }
        if (extRe.test(e.name)) {
          const st = await stat6(p).catch(() => null);
          if (st) files.push({ name: e.name, path: p, size: st.size });
        }
      }
    } catch (err) {
      return json({ ok: false, error: `\u8BFB\u4E0D\u4E86\u8FD9\u4E2A\u76EE\u5F55\uFF1A${err.message}` }, 400);
    }
    const atRoot = process.platform === "win32" ? /^[A-Za-z]:\\?$/.test(target) : target === "/";
    return json({ ok: true, dir: target, parent: atRoot ? "@drives" : dirname2(target), dirs: dirs.sort().slice(0, 300), files: files.slice(0, 500) });
  });
  route("/api/dsh-xiaoman-cover/song", ["GET"], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const song = await library.detail(id);
    if (!song) return json({ ok: false, error: "\u6B4C\u5E93\u91CC\u6CA1\u6709\u8FD9\u9996" }, 404);
    return new Response(JSON.stringify({ ok: true, song }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  });
  let updateCache = null;
  const fetchChangelogNotes = async (version) => {
    for (const url of [
      "https://www.modelscope.cn/models/xiaomanla2026/xiaoman-sing-app/resolve/master/CHANGELOG.json",
      "https://www.modelscope.ai/models/xiaomanla2026/xiaoman-sing-app/resolve/master/CHANGELOG.json",
      "https://huggingface.co/datasets/mmsljy/xiaoman-sing-app/resolve/main/CHANGELOG.json",
      "https://raw.githubusercontent.com/xiaomanla2026/xiaoman-sing-app/refs/heads/main/CHANGELOG.json"
    ]) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(5e3) });
        if (!r.ok) continue;
        const j = await r.json();
        const entry = j && j[version];
        if (Array.isArray(entry)) return entry.map(String);
        if (entry && typeof entry === "object") {
          const n = entry.notes;
          if (Array.isArray(n)) return n.map(String);
        }
        return [];
      } catch {
      }
    }
    return [];
  };
  route("/api/dsh-xiaoman-cover/update", ["GET"], async (request) => {
    const force = new URL(request.url).searchParams.get("force") === "1";
    const pkgVersion = (() => {
      try {
        return String(JSON.parse(readFileSync6(join14(assetsDir, "..", "package.json"), "utf-8")).version || "");
      } catch {
        return "";
      }
    })();
    if (!force && updateCache && Date.now() - updateCache.at < 6 * 36e5 && updateCache.local === pkgVersion) {
      return json({ ok: true, ...updateCache, update: !!updateCache.latest && updateCache.local !== updateCache.latest });
    }
    let latest = null;
    for (const url of ["https://registry.npmmirror.com/dsh-xiaoman-cover/latest", "https://registry.npmjs.org/dsh-xiaoman-cover/latest"]) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(5e3) });
        if (r.ok) {
          const j = await r.json();
          latest = String(j.version || "");
          if (latest) break;
        }
      } catch {
      }
    }
    const notes = latest && latest !== pkgVersion ? await fetchChangelogNotes(latest) : [];
    updateCache = { at: Date.now(), local: pkgVersion, latest, notes };
    return json({ ok: true, ...updateCache, update: !!latest && pkgVersion !== latest });
  });
  route("/api/dsh-xiaoman-cover/audio", ["GET"], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const file2 = await library.audioPath(id);
    const type = file2 && /\\.flac$/i.test(file2) ? "audio/flac" : file2 && /\\.wav$/i.test(file2) ? "audio/wav" : "audio/mpeg";
    return file2 ? serveFile(request, file2, type, "no-cache") : json({ ok: false, error: "\u6CA1\u6709\u97F3\u9891" }, 404);
  });
  const editable = async (id) => {
    if (!validId(id)) throw new Error("bad id");
    const dir = await library.dirOf(id);
    if (!dir) throw new Error("\u6B4C\u5E93\u91CC\u6CA1\u6709\u8FD9\u9996");
    const root = songsDirOf(settings);
    if (!(dir === root || dir.startsWith(root + sep2))) throw new Error("\u8FD9\u9996\u5728\u53EA\u8BFB\u7684\u6B4C\u5E93\u76EE\u5F55\u91CC\uFF0C\u4FEE\u4E0D\u4E86");
    if (!await hasEdit(dir)) throw Object.assign(new Error("\u8FD9\u9996\u662F\u4EE5\u524D\u5B66\u7684\uFF0C\u6CA1\u7559\u4E0B\u4FEE\u97F3\u8981\u7528\u7684\u5206\u8F68\uFF1A\u91CD\u5B66\u4E00\u904D\u5C31\u80FD\u4FEE"), { relearn: true });
    return { dir, edit: editDir(dir), rt: await studio.editRuntime(dir) };
  };
  const f0In = (s) => typeof s === "string" && s.length < 4e6 ? s : null;
  const STEMS = [
    ["orig", "orig.mp3", "audio/mpeg"],
    ["inst", "inst.mp3", "audio/mpeg"],
    ["vocals", "vocals.mp3", "audio/mpeg"],
    ["lead", "lead.mp3", "audio/mpeg"],
    ["back", "back.mp3", "audio/mpeg"],
    ["dry", "dry.flac", "audio/flac"]
  ];
  const stemsIn = async (edit) => (await Promise.all(STEMS.map(async ([k, f]) => await stat6(join14(edit, f)).then(() => true, () => false) ? k : null))).filter((k) => !!k);
  runtime.pitch = {
    async open(id) {
      const { dir, edit } = await editable(id);
      const [raw, plan, state, song] = await Promise.all([readNpy(join14(edit, "raw.npy")), readNpy(join14(edit, "plan.npy")), readEditState(dir), library.detail(id)]);
      if (!raw || !song) throw new Error("\u8FD9\u9996\u7684\u97F3\u9AD8\u8BFB\u4E0D\u5230");
      return { song, raw, plan, state };
    },
    async save(id, ops, key) {
      const { dir, edit, rt } = await editable(id);
      const [raw, plan, state] = await Promise.all([readNpy(join14(edit, "raw.npy")), readNpy(join14(edit, "plan.npy")), readEditState(dir)]);
      if (!raw) throw new Error("\u8FD9\u9996\u7684\u97F3\u9AD8\u8BFB\u4E0D\u5230");
      const k = Math.max(-24, Math.min(24, Math.round(key)));
      await writeEditState(dir, { ...state, key: k, ops: ops.slice(0, 2e3) });
      const out = await worker.call(rt, { cmd: "save", dir: edit, cfg: rt.cfg, f0: b64(compose(raw, plan, ops)), key: k });
      pushCommand({ type: "edited", songId: id });
      return { sec: out.sec };
    }
  };
  const measuringPitch = /* @__PURE__ */ new Set();
  route("/api/dsh-xiaoman-cover/edit", ["GET"], async (request) => {
    const id = idOf(request);
    try {
      const { dir, edit, rt } = await editable(id);
      const [raw, plan, state, song] = await Promise.all([readNpy(join14(edit, "raw.npy")), readNpy(join14(edit, "plan.npy")), readEditState(dir), library.detail(id)]);
      if (!raw) {
        if (id && !measuringPitch.has(id)) {
          measuringPitch.add(id);
          void worker.call(rt, { cmd: "info", dir: edit, cfg: rt.cfg }).catch(() => {
          }).finally(() => measuringPitch.delete(id));
        }
        return json({ ok: false, measuring: true, error: "\u6B63\u5728\u6D4B\u8FD9\u9996\u6B4C\u7684\u97F3\u9AD8\uFF0C\u7B2C\u4E00\u6B21\u8981\u4E00\u4E24\u5206\u949F" }, 202);
      }
      void worker.call(rt, { cmd: "warm", dir: edit, cfg: rt.cfg, key: state.key }).catch(() => {
      });
      return json({
        ok: true,
        id,
        title: song?.title ?? id,
        artist: song?.artist ?? "",
        durationSec: Math.round(raw.length / 100 * 10) / 10,
        frames: raw.length,
        raw: b64(raw),
        plan: plan ? b64(plan) : null,
        state,
        lyrics: song?.lyrics ?? [],
        layers: await stemsIn(edit)
      });
    } catch (err) {
      return json({ ok: false, error: err.message, relearn: !!err.relearn }, 409);
    }
  });
  route("/api/dsh-xiaoman-cover/edit-spec", ["GET"], async (request) => {
    const layer = new URL(request.url).searchParams.get("layer") ?? "vocals";
    if (!STEMS.some(([k]) => k === layer)) return json({ ok: false, error: "bad layer" }, 400);
    const { edit, rt } = await editable(idOf(request));
    const out = await worker.call(rt, { cmd: "spec", dir: edit, layer });
    return new Response(await readFile8(out.file), { headers: { "content-type": "image/png", "cache-control": "private, max-age=600" } });
  });
  route("/api/dsh-xiaoman-cover/edit-audio", ["GET"], async (request) => {
    const q = new URL(request.url).searchParams;
    const { edit, rt } = await editable(idOf(request));
    const name2 = q.get("name");
    const stem = STEMS.find(([k]) => k === name2);
    if (stem) return serveFile(request, join14(edit, stem[1]), stem[2]);
    if (name2 === "phrase") return serveFile(request, join14(edit, "phrase.wav"), "audio/wav", "no-store");
    if (name2 === "accomp") {
      const out = await worker.call(rt, { cmd: "accomp", dir: edit, key: Number(q.get("key")) || 0 });
      return serveFile(request, out.file, "audio/mpeg");
    }
    return json({ ok: false, error: "bad name" }, 400);
  });
  route("/api/dsh-xiaoman-cover/edit-phrase", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const { edit, rt } = await editable(body.id ?? null);
    const f0 = f0In(body.f0);
    if (!f0 || !(Number(body.end) > Number(body.start))) return json({ ok: false, error: "\u8981\u6E32\u67D3\u54EA\u4E00\u6BB5\uFF1F" }, 400);
    const out = await worker.call(rt, { cmd: "phrase", dir: edit, cfg: rt.cfg, start: Number(body.start), end: Math.min(Number(body.end), Number(body.start) + 60), f0, key: Number(body.key) || 0 });
    return json({ ok: true, start: out.start, end: out.end, renderSec: out.renderSec });
  });
  route("/api/dsh-xiaoman-cover/edit-save", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const { dir, edit, rt } = await editable(body.id ?? null);
    const f0 = f0In(body.f0);
    if (!f0) return json({ ok: false, error: "\u6CA1\u6709\u97F3\u9AD8" }, 400);
    const key = Math.max(-24, Math.min(24, Math.round(Number(body.key) || 0)));
    const state = await readEditState(dir);
    await writeEditState(dir, { ...state, key, ops: Array.isArray(body.ops) ? body.ops.slice(0, 2e3) : state.ops });
    const out = await worker.call(rt, { cmd: "save", dir: edit, cfg: rt.cfg, f0, key });
    return json({ ok: true, sec: out.sec, editedAt: out.editedAt });
  });
  route("/api/dsh-xiaoman-cover/cover", ["GET"], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const song = await library.detail(id);
    const bvid = song?.bvid ?? /^(BV[0-9A-Za-z]{10})-p\d+$/.exec(id)?.[1] ?? null;
    const bytes = bvid ? await covers.get(bvid) : null;
    if (bytes) return new Response(bytes, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" } });
    const jpg = (b, maxAge = 60) => new Response(b, { headers: { "content-type": "image/jpeg", "cache-control": `private, max-age=${maxAge}` } });
    const coverDir = join14(songsDirOf(settings), id);
    const onlineCache = join14(coverDir, "cover.online.jpg");
    const cachedOnline = await readFile8(onlineCache).catch(() => null);
    if (cachedOnline) return jpg(cachedOnline);
    if (song && existsSync8(coverDir)) {
      const guess = /^\s*([^-–—_]{1,24}?)\s*[-–—_]\s*(.{1,80}?)\s*$/.exec(song.title ?? "");
      const artistIn = (song.artist ?? "").trim();
      const cArtist = artistIn || (guess ? guess[1].trim() : "");
      const cTitle = guess && cArtist && guess[1].trim() === cArtist ? guess[2].trim() : song.title;
      const dur = song.durationSec;
      const online = cArtist ? await covers.search(cTitle, cArtist, dur).catch(() => null) : await covers.search(cTitle, "", dur).catch(() => null);
      if (online) {
        await writeFile7(onlineCache, online).catch(() => {
        });
        return jpg(online);
      }
      const genFile = join14(coverDir, "cover.gen.jpg");
      const cachedGen = await readFile8(genFile).catch(() => null);
      if (cachedGen) return jpg(cachedGen);
      const py = join14(dataDir, "engine", "venv", process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python");
      if (existsSync8(py)) {
        await new Promise((resolve5) => {
          const child = spawn7(py, [join14(assetsDir, "sing", "cover_gen.py"), "--title", song.title, "--artist", song.artist ?? "", "--out", genFile], {
            cwd: assetsDir,
            stdio: "ignore",
            windowsHide: true
          });
          const timer = setTimeout(() => {
            child.kill();
            resolve5();
          }, 3e4);
          child.on("close", () => {
            clearTimeout(timer);
            resolve5();
          });
          child.on("error", () => {
            clearTimeout(timer);
            resolve5();
          });
        });
        const made = await readFile8(genFile).catch(() => null);
        if (made) return jpg(made);
      }
    }
    const fallback = await readFile8(join14(assetsDir, "default-cover.jpg")).catch(() => null);
    if (fallback) return new Response(fallback, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=60" } });
    return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  });
  route("/api/dsh-xiaoman-cover/asset", ["GET"], async (request) => {
    const name2 = new URL(request.url).searchParams.get("name");
    if (!name2 || !/^[\w.-]{1,80}$/.test(name2) || name2.startsWith(".")) return json({ ok: false, error: "bad name" }, 400);
    const file2 = join14(assetsDir, name2);
    if (!await stat6(file2).then((s) => s.isFile(), () => false)) return json({ ok: false, error: "\u6CA1\u6709\u8FD9\u4E2A\u6587\u4EF6" }, 404);
    const type = ASSET_TYPES[name2.slice(name2.lastIndexOf(".")).toLowerCase()] ?? "application/octet-stream";
    return new Response(await readFile8(file2), { headers: { "content-type": type, "cache-control": "private, max-age=600" } });
  });
  route("/api/dsh-xiaoman-cover/tour", ["POST"], async () => {
    if (!settings.tourSeen) {
      settings = { ...settings, tourSeen: true };
      await save();
    }
    return json({ ok: true });
  });
  route("/api/dsh-xiaoman-cover/telemetry", ["GET", "POST"], async (request) => {
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const prev = await readTelemetry(dataDir);
      await writeTelemetry(dataDir, {
        asked: body.asked === void 0 ? prev.asked : body.asked === true,
        enabled: body.enabled === true,
        sentAt: prev.sentAt
      });
      const reported = (await reportInstallOnce(dataDir)).sent;
      return json({ ok: true, telemetry: await readTelemetry(dataDir), reported });
    }
    return json({ ok: true, telemetry: await readTelemetry(dataDir) });
  });
  void reportInstallOnce(dataDir).catch(() => {
  });
  route("/api/dsh-xiaoman-cover/settings", ["GET", "POST"], async (request) => {
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      settings = normalize({ ...settings, ...body, paths: { ...settings.paths, ...body.paths ?? {} } });
      await save();
      library.setDirs(libraryDirs(settings));
    }
    return json({ ok: true, settings, dataDir, missing: await studio.check() });
  });
  route("/api/dsh-xiaoman-cover/img", ["GET"], async (request) => {
    const u = new URL(request.url).searchParams.get("u") ?? "";
    if (!/^https:\/\/i\d\.hdslb\.com\/bfs\/[\w/.-]+\.(?:jpe?g|png|webp)$/i.test(u)) return json({ ok: false, error: "bad url" }, 400);
    const res = await fetch(`${u}@480w_300h_1c.jpg`, { headers: { Referer: "https://www.bilibili.com/" }, signal: AbortSignal.timeout(1e4) }).catch(() => null);
    if (!res?.ok) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(await res.arrayBuffer()), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" } });
  });
  route("/api/dsh-xiaoman-cover/search", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const q = String(body.q ?? "").trim().slice(0, 80);
    if (!q) return json({ ok: false, error: "\u8981\u641C\u4EC0\u4E48\uFF1F" }, 400);
    if (body.source === "youtube") {
      try {
        const hits2 = await searchYoutube(studio.setup.python, q, 6);
        return json({ ok: true, hits: hits2.map((h) => ({ ytId: h.id, title: h.title, up: "YouTube", durationSec: h.duration ?? 0, views: 0, cover: h.thumbs?.[0] ?? "", guess: guessTitle(h.title, q) })) });
      } catch (e) {
        const raw = String(e.message || e);
        const hint = /yt-dlp|not found|not recognized|ENOENT/i.test(raw) ? "\uFF08\u8FD9\u53F0\u673A\u5668\u6CA1\u88C5 yt-dlp\uFF0C\u88C5\u4E86\u624D\u80FD\u641C YouTube\uFF09" : "\uFF08\u7F51\u7EDC\u6216 yt-dlp \u7684\u95EE\u9898\uFF09";
        return json({ ok: false, error: "YouTube \u641C\u4E0D\u5230" + hint + "\uFF1A" + raw.slice(-160) }, 502);
      }
    }
    const ref = parseVideoRef(q);
    if (ref) {
      const info = await bili.info(ref.bvid);
      if (!info) return json({ ok: false, error: "\u627E\u4E0D\u5230\u8FD9\u4E2A\u89C6\u9891" }, 404);
      const part = info.parts.find((p) => p.page === ref.page) ?? info.parts[0];
      return json({ ok: true, hits: [{ bvid: info.bvid, page: part?.page ?? 1, title: info.title, up: info.up, durationSec: part?.durationSec ?? info.durationSec, views: 0, cover: info.cover, guess: guessTitle(info.title) }] });
    }
    const hits = await bili.search(q);
    if (!hits) return json({ ok: false, error: "B \u7AD9\u641C\u7D22\u6682\u65F6\u7528\u4E0D\u4E86\uFF0C\u8FC7\u4E00\u4F1A\u513F\u518D\u8BD5" }, 502);
    return json({ ok: true, hits: hits.map((h) => ({ ...h, page: 1, guess: guessTitle(h.title, q) })) });
  });
  route("/api/dsh-xiaoman-cover/learn", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const local = String(body.file ?? "").trim();
    const ytId = String(body.ytId ?? "").trim();
    const ref = local || ytId ? null : parseVideoRef(String(body.bvid ?? ""));
    if (!local && !ytId && !ref || !learner) return json({ ok: false, error: local ? "\u627E\u4E0D\u5230\u8FD9\u4E2A\u6587\u4EF6" : ytId ? "\u6CA1\u6709\u89C6\u9891 id" : "\u6CA1\u6709 BV \u53F7" }, 400);
    const lack = await studio.check();
    if (lack) return json({ ok: false, error: lack, needs: await studio.needs() }, 409);
    const job = learner.learn({ bvid: ref?.bvid ?? "", ...local ? { file: local } : {}, ...ytId ? { ytId } : {}, page: body.page ?? ref?.page ?? 1, title: String(body.title ?? ""), artist: body.artist, autoplay: body.autoplay !== false, relearn: body.relearn === true });
    return json({ ok: true, job });
  });
  route("/api/dsh-xiaoman-cover/player", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const action = String(body.action ?? "").trim();
    const allowed = ["play", "pause", "resume", "stop", "next", "prev", "seek", "volume"];
    if (!allowed.includes(action)) return json({ ok: false, error: "\u4E0D\u8BA4\u8BC6\u8FD9\u4E2A\u52A8\u4F5C" }, 400);
    pushCommand({ type: action, ...body.song ? { songId: String(body.song) } : {}, ...typeof body.value === "number" ? { value: body.value } : {} });
    return json({ ok: true });
  });
  route("/api/dsh-xiaoman-cover/jobs", ["GET"], async (request) => {
    const after = Number(new URL(request.url).searchParams.get("after") ?? 0);
    return json({ ok: true, jobs: learner?.jobs ?? [], missing: await studio.check(), commands: runtime.commands.filter((c) => c.id > after) });
  });
  route("/api/dsh-xiaoman-cover/studio", ["GET"], async () => json({ ok: true, ...await studio.status() }));
  route("/api/dsh-xiaoman-cover/voice-sync", ["POST"], async () => json({ ok: await studio.syncBridgeVoice() }));
  route("/api/dsh-xiaoman-cover/svc-model", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const ckpt = (body.path ?? "").trim();
    if (!ckpt) return json({ ok: false, error: "\u8981\u586B\u4E00\u4E2A .pt \u6587\u4EF6\u7684\u7EDD\u5BF9\u8DEF\u5F84" }, 400);
    let matched = settings.voice ?? null;
    try {
      const size = statSync4(ckpt).size;
      const ino = statSync4(ckpt).ino;
      const hit = (await studio.voices.list()).find((v) => {
        try {
          const st = statSync4(v.model);
          return st.ino === ino && st.size === size;
        } catch {
          return false;
        }
      });
      if (hit) matched = hit.id;
      else {
        const vid = await studio.voices.importPath(ckpt, basename4(ckpt));
        matched = vid || matched;
      }
    } catch {
    }
    let safeCkpt = ckpt;
    try {
      safeCkpt = await toBridgeExp(ckpt, basename4(ckpt).replace(/\.(pt|pth)$/i, ""));
    } catch {
    }
    settings = normalize({ ...settings, voice: matched, paths: { ...settings.paths, svcCkpt: safeCkpt } });
    await save();
    const base = studio.svcBase();
    try {
      const r = await fetch(base + "/reload", {
        method: "POST",
        headers: { "content-type": "application/json", ...studio.bridgeToken() ? { "x-svc-token": studio.bridgeToken() } : {} },
        body: JSON.stringify({ ckpt: safeCkpt }),
        signal: AbortSignal.timeout(2e4)
      });
      const j = await r.json().catch(() => ({}));
      return json({ ok: r.ok, ...j });
    } catch (err) {
      const why = err?.cause?.code ?? err?.cause?.message ?? err.message;
      return json({ ok: false, error: "\u6865\u6CA1\u8FDE\u4E0A\uFF08" + base + " \u2192 " + why + "\uFF09\u3002\u5148\u628A\u6865\u8D77\u6765\uFF08\u89C1 INSTALL \u7B2C 3 \u8282\uFF09\uFF0C\u518D\u70B9\u4E00\u6B21\u300C\u6362\u4E0A\u300D" });
    }
  });
  route("/api/dsh-xiaoman-cover/prepare", ["POST"], async () => {
    void studio.prepare();
    return json({ ok: true, started: true });
  });
  route("/api/dsh-xiaoman-cover/pretrain", ["GET"], async () => json({ ok: true, packs: studio.setup.pretrainState(), current: settings.pretrainModel }));
  route("/api/dsh-xiaoman-cover/pretrain-download", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id ?? "").trim();
    if (!id) return json({ ok: false, error: "\u7F3A id" }, 400);
    void studio.setup.installPretrain(id).catch(() => {
    });
    return json({ ok: true, started: true });
  });
  route("/api/dsh-xiaoman-cover/reveal", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const want = String(body.path ?? "").trim();
    const root = resolve4(dataDir);
    const target = want ? resolve4(want) : root;
    if (target.toLowerCase() !== root.toLowerCase() && !target.toLowerCase().startsWith(root.toLowerCase() + sep2.toLowerCase())) {
      return json({ ok: false, error: "\u53EA\u80FD\u6253\u5F00\u63D2\u4EF6\u81EA\u5DF1\u7684\u6570\u636E\u76EE\u5F55" }, 403);
    }
    await mkdir6(target, { recursive: true }).catch(() => {
    });
    if (process.platform === "win32") {
      spawn7("explorer.exe", [target], { detached: true, stdio: "ignore", windowsHide: false }).unref();
    } else {
      spawn7(process.platform === "darwin" ? "open" : "xdg-open", [target], { detached: true, stdio: "ignore" }).unref();
    }
    return json({ ok: true, path: target });
  });
  route("/api/dsh-xiaoman-cover/dataset", ["GET"], async () => {
    const snap = datasetPrep?.snapshot() ?? { job: null };
    if (snap.job) return json({ ok: true, ...snap });
    const base = join14(dataDir, "voices", "train");
    const entries = await readdir5(base, { withFileTypes: true }).catch(() => []);
    let best = null;
    for (const e of entries) {
      if (!e.isDirectory() || !e.name.startsWith("corpus-")) continue;
      const dir = join14(base, e.name);
      const st = await stat6(dir).catch(() => null);
      if (!st) continue;
      if (!best || st.mtimeMs > best.mtime) best = { dir, mtime: st.mtimeMs };
    }
    if (!best) return json({ ok: true, job: null });
    const segs = (await readdir5(best.dir).catch(() => [])).filter((n) => /^seg-\d+\.wav$/i.test(n)).length;
    return json({ ok: true, job: { id: "disk", state: segs ? "done" : "failed", mode: "song", step: segs ? "\u5B8C\u6210" : "\u4E0A\u6B21\u62C6\u5E72\u58F0\u88AB\u6253\u65AD\u4E86\uFF0C\u91CD\u65B0\u70B9\u4E00\u6B21\u5C31\u884C", segs, out: best.dir, startedAt: best.mtime, tail: [] } });
  });
  route("/api/dsh-xiaoman-cover/dataset-start", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    if (!datasetPrep) return json({ ok: false, error: "\u63D2\u4EF6\u8FD8\u5728\u51C6\u5907\uFF0C\u7B49\u4E00\u4E0B\u518D\u8BD5" }, 503);
    const mode = body.mode === "clean" || body.mode === "slice" ? body.mode : "song";
    try {
      return json({ ok: true, job: await datasetPrep.start({ mode, src: body.src ?? "", out: body.out, minSec: body.minSec, maxSec: body.maxSec, dereverb: body.dereverb }) });
    } catch (err) {
      return json({ ok: false, error: err.message }, 400);
    }
  });
  route("/api/dsh-xiaoman-cover/dataset-stop", ["POST"], async () => {
    datasetPrep?.stop();
    return json({ ok: true });
  });
  route("/api/dsh-xiaoman-cover/train", ["GET"], async () => json({ ok: true, ...studio.trainer.snapshot() }));
  route("/api/dsh-xiaoman-cover/train-stop", ["POST"], async () => json({ ok: studio.trainer.stop() }));
  route("/api/dsh-xiaoman-cover/train-start", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    if (!String(body.datasetDir ?? "").trim()) {
      try {
        const tr = join14(dataDir, "voices", "train");
        const dirs = readdirSync4(tr).filter((x) => x.startsWith("corpus-")).sort();
        if (!dirs.length) return json({ ok: false, error: "\u8FD8\u6CA1\u6709\u5E72\u58F0\u8BED\u6599\uFF1A\u5148\u5728\u4E0A\u9762\u9009\u6B4C\u62C6\uFF0C\u6216\u9009\u4E00\u4E2A\u5E72\u58F0\u76EE\u5F55\u518D\u5F00\u59CB\u8BAD\u7EC3" }, 400);
        body.datasetDir = join14(tr, dirs[dirs.length - 1]);
      } catch {
        return json({ ok: false, error: "\u8FD8\u6CA1\u6709\u5E72\u58F0\u8BED\u6599\uFF1A\u5148\u9009\u4E00\u4E2A\u5E72\u58F0\u76EE\u5F55" }, 400);
      }
    }
    try {
      const job = studio.trainer.start({ datasetDir: String(body.datasetDir ?? ""), name: body.name, epochs: body.epochs, outDir: body.outDir, f0Min: body.f0Min, f0Max: body.f0Max });
      return json({ ok: true, job });
    } catch (err) {
      return json({ ok: false, error: err.message }, 400);
    }
  });
  route("/api/dsh-xiaoman-cover/recipe", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    if (typeof body.id !== "string") return json({ ok: false, error: "\u8981\u54EA\u4E2A\u914D\u65B9\uFF1F" }, 400);
    settings = normalize({ ...settings, recipe: body });
    await save();
    return json({ ok: true, recipe: studio.recipe(), needs: await studio.needs() });
  });
  route("/api/dsh-xiaoman-cover/model", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    if (!body.id || !studio.shelf.model(body.id)) return json({ ok: false, error: "\u8D27\u67B6\u4E0A\u6CA1\u6709\u8FD9\u4E2A\u6A21\u578B" }, 404);
    void studio.shelf.download(body.id, studio.mirror).catch(() => {
    });
    return json({ ok: true, started: true });
  });
  route("/api/dsh-xiaoman-cover/import", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const dirs = (body.dirs ?? []).filter((d) => typeof d === "string" && d.trim());
    if (!dirs.length) return json({ ok: false, error: "\u8981\u4ECE\u54EA\u4E2A\u6587\u4EF6\u5939\u5BFC\u5165\uFF1F" }, 400);
    return json({ ok: true, imported: await studio.shelf.importFrom(dirs) });
  });
  route("/api/dsh-xiaoman-cover/voice", ["POST"], async (request) => {
    const q = new URL(request.url).searchParams;
    const kind = q.get("kind") === "index" ? "index" : "model";
    const name2 = (q.get("name") ?? "voice").slice(0, 80);
    const len = Number(request.headers.get("content-length") ?? 0);
    if (len > 2e9) return json({ ok: false, error: "\u6587\u4EF6\u592A\u5927\u4E86\uFF08\u97F3\u8272\u6A21\u578B\u4E00\u822C\u4E0D\u5230 1 GB\uFF09" }, 413);
    const body = request.body;
    if (!body) return json({ ok: false, error: "\u6CA1\u6536\u5230\u6587\u4EF6" }, 400);
    let id;
    try {
      id = await studio.voices.putStream(q.get("id"), name2, kind, body);
    } catch (e) {
      return json({ ok: false, error: e instanceof Error ? e.message : "\u97F3\u8272\u5199\u5165\u5931\u8D25" }, 400);
    }
    if (kind === "model" && !settings.voice) {
      settings = normalize({ ...settings, voice: id });
      await save();
    }
    return json({ ok: true, id });
  });
  function inspectCkpt(file2) {
    const py = join14(dataDir, "engine", "venv", process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python");
    const script = join14(assetsDir, "inspect_ckpt.py");
    if (!existsSync8(py) || !existsSync8(script)) return Promise.resolve("unknown");
    return new Promise((resolve5) => {
      let out = "";
      const child = spawn7(py, ["-u", script, file2], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
      const done = (v) => {
        try {
          child.kill();
        } catch {
        }
        resolve5(v);
      };
      child.stdout?.on("data", (d) => {
        out += d.toString();
      });
      child.on("close", () => {
        const line = out.trim().split("\n").pop() ?? "{}";
        try {
          resolve5(String(JSON.parse(line).kind ?? "unknown"));
        } catch {
          resolve5("unknown");
        }
      });
      child.on("error", () => resolve5("unknown"));
      setTimeout(() => done("unknown"), 9e4);
    });
  }
  route("/api/dsh-xiaoman-cover/voice-check", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    if (!body.path) return json({ ok: false, error: "\u6A21\u578B\u6587\u4EF6\u5728\u54EA\uFF1F" }, 400);
    return json({ ok: true, kind: await inspectCkpt(String(body.path)) });
  });
  route("/api/dsh-xiaoman-cover/voice-import", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    if (!body.path) return json({ ok: false, error: "\u6A21\u578B\u6587\u4EF6\u5728\u54EA\uFF1F" }, 400);
    const id = await studio.voices.importPath(body.path, body.name);
    settings = normalize({ ...settings, voice: id });
    await save();
    const kind = await inspectCkpt(String(body.path));
    return json({ ok: true, id, kind });
  });
  route("/api/dsh-xiaoman-cover/voice-use", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    let ckpt = settings.paths?.svcCkpt ?? "";
    if (body.id) {
      const v = (await studio.voices.list()).find((x) => x.id === body.id);
      if (v?.model) {
        ckpt = await toBridgeExp(v.model, body.id);
      }
    }
    settings = normalize({ ...settings, voice: body.id ?? null, paths: { ...settings.paths, svcCkpt: ckpt } });
    await save();
    if (ckpt) studio.syncSvcModel(settings.paths);
    return json({ ok: true, ckpt });
  });
  route("/api/dsh-xiaoman-cover/voice-remove", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    if (body.id) await studio.voices.remove(body.id);
    if (settings.voice === body.id) {
      settings = normalize({ ...settings, voice: null });
      await save();
    }
    return json({ ok: true });
  });
  route("/api/dsh-xiaoman-cover/voice-rename", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    if (body.id && body.name) await studio.voices.rename(body.id, body.name);
    return json({ ok: true });
  });
  route("/api/dsh-xiaoman-cover/cancel", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    return json({ ok: !!learner?.cancel(String(body.id ?? "")) });
  });
  route("/api/dsh-xiaoman-cover/job-remove", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    return json({ ok: !!learner?.remove(String(body.id ?? "")) });
  });
  route("/api/dsh-xiaoman-cover/open-song-dir", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id ?? "").trim();
    if (!id || /[\\\\/]/.test(id) || id === "." || id === "..") return json({ ok: false, error: "\u6B4C\u66F2 id \u4E0D\u5BF9" }, 400);
    const dir = join14(songsDirOf(settings), id);
    if (!existsSync8(dir)) return json({ ok: false, error: "\u8FD9\u9996\u6B4C\u7684\u76EE\u5F55\u4E0D\u5B58\u5728" }, 404);
    spawn7(process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open", [dir], { detached: true, stdio: "ignore" }).unref();
    return json({ ok: true, dir });
  });
}
export {
  apply,
  hostDenied,
  inject,
  name
};
//# sourceMappingURL=index.js.map
