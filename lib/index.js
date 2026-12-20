import {
  Bili,
  guessTitle,
  parseVideoRef,
  pushCommand,
  runtime,
  setStarted
} from "./chunks/chunk-5IRFVGLF.js";

// src/index.ts
import { createReadStream as createReadStream4, existsSync as existsSync15, readFileSync as readFileSync11, readdirSync as readdirSync4, statSync as statSync7 } from "node:fs";

// src/version.ts
function cmpVer(a, b) {
  const parse = (v) => {
    const clean = String(v || "").trim().replace(/^v/i, "").split("+")[0];
    const [core, pre = ""] = clean.split("-");
    const nums = core.split(".").filter((x) => x !== "").map((x) => {
      const n2 = Number.parseInt(x, 10);
      return Number.isFinite(n2) ? n2 : 0;
    });
    const preIds = pre ? pre.split(".") : [];
    return { nums, preIds };
  };
  const A = parse(a), B = parse(b);
  const n = Math.max(A.nums.length, B.nums.length, 3);
  for (let i = 0; i < n; i++) {
    const d = (A.nums[i] || 0) - (B.nums[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  if (!A.preIds.length && !B.preIds.length) return 0;
  if (!A.preIds.length) return 1;
  if (!B.preIds.length) return -1;
  const m = Math.max(A.preIds.length, B.preIds.length);
  for (let i = 0; i < m; i++) {
    if (i >= A.preIds.length) return -1;
    if (i >= B.preIds.length) return 1;
    const x = A.preIds[i], y = B.preIds[i];
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) {
      const d = Number(x) - Number(y);
      if (d) return d > 0 ? 1 : -1;
    } else if (xn !== yn) {
      return xn ? -1 : 1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

// src/index.ts
import { spawn as spawn10 } from "node:child_process";
import { createHash as createHash6 } from "node:crypto";
import { copyFile as copyFile8, link as link7, mkdir as mkdir9, readdir as readdir8, readFile as readFile10, rename as rename8, rm as rm8, stat as stat8, writeFile as writeFile9 } from "node:fs/promises";
import { homedir } from "node:os";
import { basename as basename4, dirname as dirname4, join as join23, resolve as resolve5, sep as sep2 } from "node:path";
import { Readable as Readable3 } from "node:stream";
import { fileURLToPath as fileURLToPath3 } from "node:url";

// src/lyricsMatch.ts
var CREDIT_RE = /^\s*(?:(?:作词|作曲|编曲|制作人|制作|监制|出品人|出品|发行|混音|录混|录音|录音师|录音工程师|录音室|录音棚|混音师|混音助理|母带|母带工程师|母带制作|和声|和声编写|和音|和音编写|伴唱|合唱|重唱|领唱|童声|配唱|配唱制作人|人声|人声编辑|吉他|吉他手|贝斯|贝斯手|鼓|鼓手|键盘|钢琴|合成器|弦乐|弦乐编写|管弦乐|小提琴|中提琴|大提琴|小提琴独奏|大提琴独奏|笛|琵琶|古筝|二胡|唢呐|箫|演唱|原唱|翻唱|说唱|音乐总监|艺术总监|制作统筹|企划|宣传|总策划|总监制|词|曲|OP|SP|Rap|Vocoder)(?:工程师|助理|师|制作人|编写|监制|总监|编辑|统筹)?|Lyricist|Composer|Arranger|Producer|Produced\s+by|Mixed\s+by|Mastered\s+by|Mastering|Mixing|Written\s+by|Music\s+by|Lyrics?\s+by|Recorded\s+by|Recording|Studio|Vocals|Backing\s+Vocals|Chorus|Guitar|Bass|Drums|Keys|Strings|Program)\s*[:：]/i;
var ROLE_ONLY_RE = /^(?:作词|作曲|编曲|制作人|制作|监制|出品人|出品|发行|混音|录混|录音|录音师|录音室|录音棚|混音师|母带|母带工程师|母带制作|和声|和声编写|和音|和音编写|伴唱|合唱|重唱|领唱|童声|配唱|配唱制作人|人声|人声编辑|吉他|吉他手|贝斯|贝斯手|鼓|鼓手|键盘|钢琴|合成器|弦乐|弦乐编写|管弦乐|小提琴|中提琴|大提琴|笛|琵琶|古筝|二胡|唢呐|箫|演唱|原唱|翻唱|说唱|音乐总监|艺术总监|制作统筹|企划|宣传|总策划|总监制|词|曲|OP|SP|Rap|Vocoder|Producer|Arranger|Composer|Lyricist|Mixer|Mastering)(?:工程师|助理|师|制作人|编写|监制|总监|编辑|统筹)?$/i;
function isCreditLine(words) {
  const w = words || "";
  if (CREDIT_RE.test(w)) return true;
  const m = /^\s*([^:：]{1,80}?)\s*[:：]/.exec(w);
  if (!m) return false;
  const parts = m[1].split(/[\/／、,，&]/).map((x) => x.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((p) => ROLE_ONLY_RE.test(p));
}
var DESCRIPTOR_TAIL = /\s*[-－—–]\s*(?:《[^》]*》.*|[^-－—–]{0,40}(?:主题曲|插曲|片尾曲|片头曲|片尾|片头|推广曲|宣传曲|概念曲|人物曲|情感曲|定情曲|电视剧|电影|OST|原声).*)$/i;
function stripDescriptor(title) {
  const raw2 = (title || "").trim();
  if (!raw2) return "";
  let s = raw2.replace(DESCRIPTOR_TAIL, "").trim();
  s = s.replace(/\s*[（(【\[][^）)】\]]*[）)】\]]\s*$/, "").trim();
  return s || raw2;
}
function lyrBare(v) {
  const unwrapped = String(v || "").trim().replace(/^[《「『【\[（(]+(.+?)[》」』】\]）)]+$/, "$1");
  const s = stripDescriptor(unwrapped.replace(/[（(【\[《「『].*?[）)】\]》」』]/g, "")).replace(/\s+/g, " ").trim().replace(/^[-_~·\s]+|[-_~·\s]+$/g, "").toLowerCase();
  return s;
}
function parseArtistTitle(raw2) {
  let s = (raw2 || "").trim();
  if (!s) return { title: "", artist: "" };
  const stripped = s.replace(DESCRIPTOR_TAIL, "").trim();
  if (stripped) s = stripped;
  let m = /^(.{1,48}?)\s+[-－—–]\s+(.+)$/.exec(s);
  let artist = "";
  let title = s;
  if (m) {
    artist = m[1].trim();
    title = m[2].trim();
  } else {
    for (let i = 1; i < s.length - 1; i++) {
      const ch = s[i];
      if (ch !== "-" && ch !== "\uFF0D" && ch !== "\u2014" && ch !== "\u2013") continue;
      const a = s[i - 1], b = s[i + 1];
      if (ch === "-" && /[A-Za-z0-9]/.test(a) && /[A-Za-z0-9]/.test(b)) continue;
      const left = s.slice(0, i).trim(), right = s.slice(i + 1).trim();
      if (left && right) {
        artist = left;
        title = right;
        break;
      }
    }
  }
  title = stripDescriptor(title);
  return { artist: artist.trim(), title: title.trim() };
}
function parseLrcLines(text, want = "") {
  const out = [];
  for (const raw2 of String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const stamps = [...raw2.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const words = raw2.replace(/\[[^\]]*\]/g, "").trim();
    if (!stamps.length || !words) continue;
    if (isCreditLine(words)) continue;
    if (want && words.includes(" - ") && lyrBare(words).includes(want)) continue;
    for (const m of stamps) {
      out.push({ start: Math.round((parseInt(m[1], 10) * 60 + parseFloat(m[2])) * 1e3) / 1e3, text: words });
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}
function acceptLyricCandidate(candTitle, candArtists, want, artist) {
  if (!want) return false;
  const rawTitle = String(candTitle || "");
  if (/伴奏|纯音乐|instrumental|karaoke|off\s*vocal|翻唱|cover\s*版|钢琴版|吉他版|片段|试听|铃声/i.test(rawTitle)) return false;
  const nm = lyrBare(rawTitle);
  if (!nm) return false;
  const titleOk = artist ? nm === want || nm.includes(want) && want.length >= 2 || want.includes(nm) && nm.length >= 2 : nm === want;
  if (!titleOk) return false;
  if (!artist) return true;
  const a = artist.toLowerCase().trim();
  const names = (candArtists || []).map((x) => String(x || "").toLowerCase().trim()).filter(Boolean);
  if (!names.length) return false;
  return names.some((s) => s.includes(a) || a.includes(s));
}

// src/youtube.ts
import { spawn } from "node:child_process";
import { join } from "node:path";
function run(exe, args, opts = {}) {
  return new Promise((resolve6) => {
    const p = spawn(exe, args, { cwd: opts.cwd, windowsHide: true });
    let out = "";
    let err = "";
    p.stdout?.setEncoding("utf8");
    p.stderr?.setEncoding("utf8");
    p.stdout?.on("data", (d) => {
      out += d;
    });
    p.stderr?.on("data", (d) => {
      err += d;
    });
    p.on("close", (code) => resolve6({ code: code ?? -1, out, err }));
    p.on("error", (e) => resolve6({ code: -1, out: "", err: String(e.message) }));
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
  let j;
  try {
    j = JSON.parse(r.out);
  } catch {
    throw new Error("YouTube \u641C\u7D22\u7ED3\u679C\u89E3\u6790\u5931\u8D25\uFF08\u8FD4\u56DE\u4E0D\u662F JSON\uFF09");
  }
  return (j.entries ?? []).map((e) => ({
    id: String(e.id ?? ""),
    title: String(e.title ?? ""),
    duration: typeof e.duration === "number" ? e.duration : void 0,
    url: "https://www.youtube.com/watch?v=" + String(e.id ?? ""),
    thumbs: Array.isArray(e.thumbnails) ? e.thumbnails.map((t) => String(t.url ?? "")).filter(Boolean) : []
  })).filter((h) => h.id);
}
async function downloadYoutube(python, id, outDir, name2 = "source") {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) throw new Error("YouTube \u89C6\u9891 id \u4E0D\u5BF9");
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
    if (this.running >= 3) await new Promise((resolve6) => this.waiting.push(resolve6));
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
      const mid = s.albummid || s.albumMid || s.album?.mid;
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
    const minSec = Number(input.minSec ?? 2), maxSec = Number(input.maxSec ?? 12);
    if (!Number.isFinite(minSec) || !Number.isFinite(maxSec) || minSec < 0.2 || maxSec <= minSec || maxSec > 600) throw new Error("\u5207\u6BB5\u79D2\u6570\u4E0D\u5BF9\uFF08\u6700\u5C0F\u81F3\u5C11 0.2 \u79D2\uFF0C\u6700\u5927\u8981\u5927\u4E8E\u6700\u5C0F\u3001\u4E0D\u8D85\u8FC7 600 \u79D2\uFF09");
    const out = resolve(String(input.out ?? "").trim() || this.opts.defaultOut());
    if (out === resolve("/") || out === resolve(this.opts.defaultOut(), "..")) throw new Error("\u8F93\u51FA\u76EE\u5F55\u4E0D\u5408\u6CD5");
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
      String(minSec),
      "--max-sec",
      String(maxSec),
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
      if (job.state === "running") {
        job.state = "failed";
        job.error = err.message;
        job.endedAt = Date.now();
      }
      if (this.child === child) this.child = null;
      this.save();
    });
    child.on("close", (codeNo) => {
      if (buf.trim()) onLine(buf);
      if (job.state === "running") {
        job.state = codeNo === 0 ? "done" : "failed";
        job.error = codeNo === 0 ? void 0 : job.tail.slice(-1)[0] ?? "\u9000\u51FA\u7801 " + codeNo;
        job.endedAt = Date.now();
        job.step = codeNo === 0 ? "\u5B8C\u6210" : "\u5931\u8D25";
      }
      if (this.child === child) this.child = null;
      this.save();
    });
    return job;
  }
  stop() {
    const child = this.child;
    this.child = null;
    if (child) {
      try {
        if (process.platform === "win32" && child.pid) spawn2("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
        else child.kill();
      } catch {
        try {
          child.kill();
        } catch {
        }
      }
    }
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
var CALL_TIMEOUT_MS = 15 * 6e4;
var EditWorker = class {
  constructor(script) {
    this.script = script;
  }
  script;
  child = null;
  python = "";
  runtimeKey = "";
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
    const runtimeKey = JSON.stringify([rt.python, rt.env.DSH_SING_SVC ?? "", rt.env.DSH_SING_SVC_TOKEN ?? "", rt.env.XIAOMAN_SING_HOME ?? ""]);
    if (this.child && this.python === rt.python && this.runtimeKey === runtimeKey) return this.child;
    this.close();
    const child = spawn3(rt.python, [this.script], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: { ...rt.env, PYTHONUNBUFFERED: "1" } });
    this.child = child;
    this.python = rt.python;
    this.runtimeKey = runtimeKey;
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
    const failChild = (reason) => {
      if (this.child !== child) return;
      this.child = null;
      const tail = this.stderr.trim().split("\n").slice(-3).join(" ");
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`${reason}${tail ? `\uFF1A${tail.slice(-300)}` : ""}`));
        this.pending.delete(id);
      }
    };
    child.on("exit", (code) => failChild(`\u4FEE\u97F3\u8FDB\u7A0B\u9000\u51FA\u4E86\uFF08${code}\uFF09`));
    child.on("error", (err) => failChild(`\u4FEE\u97F3\u8FDB\u7A0B\u8D77\u4E0D\u6765\uFF1A${err.message}`));
    return child;
  }
  send(rt, msg) {
    const child = this.start(rt);
    if (this.idle) clearTimeout(this.idle);
    const id = this.nextId++;
    return new Promise((resolve6, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("\u4FEE\u97F3\u8FDB\u7A0B\u592A\u4E45\u6CA1\u56DE\u8BDD"));
        this.close();
      }, CALL_TIMEOUT_MS);
      this.pending.set(id, {
        resolve: (v) => {
          this.armIdle();
          resolve6(v);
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
  const raw2 = JSON.parse((await readFile2(join4(editDir(songDir), "edit.json"), "utf8")).replace(/^﻿/, ""));
  return { format: 1, autoKey: Number(raw2.autoKey) || 0, key: Number(raw2.key ?? raw2.autoKey) || 0, keyScores: raw2.keyScores, ops: Array.isArray(raw2.ops) ? raw2.ops : [] };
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
function cleanTitle(raw2) {
  const t = raw2.trim();
  const m = /^(\d{1,3})(?:[.\-_、:：]\s*|\s+)(\S.*)$/.exec(t);
  return m ? m[2].trim() : t;
}

// src/learner.ts
import { spawn as spawn4 } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, createWriteStream, existsSync as existsSync2, mkdirSync as mkdirSync2, mkdtempSync, openSync, readdirSync, readFileSync as readFileSync2, renameSync, rmSync, statSync, writeFileSync as writeFileSync2 } from "node:fs";
import { constants, setPriority, tmpdir, totalmem } from "node:os";
import { dirname, join as join6, resolve as resolve2 } from "node:path";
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
var WORK_CACHE_KEEP = 3;
var WORK_CACHE_MAX_BYTES = 5 * 1024 ** 3;
function dirBytes(dir) {
  let total = 0;
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join6(dir, e.name);
      if (e.isDirectory()) total += dirBytes(p);
      else {
        try {
          total += statSync(p).size;
        } catch {
        }
      }
    }
  } catch {
  }
  return total;
}
function workCacheStats(songsDir) {
  const songs = [];
  let names = [];
  try {
    names = readdirSync(songsDir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name);
  } catch {
  }
  for (const id of names) {
    const work = join6(songsDir, id, "work");
    if (!existsSync2(work)) continue;
    songs.push({ id, bytes: dirBytes(work) });
  }
  songs.sort((a, b) => b.bytes - a.bytes);
  return { bytes: songs.reduce((n, s) => n + s.bytes, 0), count: songs.length, limitBytes: WORK_CACHE_MAX_BYTES, keep: WORK_CACHE_KEEP, songs };
}
function clearWorkCache(songsDir, protect = []) {
  const guarded = new Set(protect);
  const removed = [];
  let freedBytes = 0;
  let names = [];
  try {
    names = readdirSync(songsDir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name);
  } catch {
    return { freedBytes, removed };
  }
  for (const id of names) {
    if (guarded.has(id)) continue;
    const work = join6(songsDir, id, "work");
    if (!existsSync2(work)) continue;
    const bytes = dirBytes(work);
    try {
      rmSync(work, { recursive: true, force: true });
      removed.push(id);
      freedBytes += bytes;
    } catch {
    }
  }
  return { freedBytes, removed };
}
function pruneWorkCache(songsDir, keep = WORK_CACHE_KEEP, protect = [], maxBytes = WORK_CACHE_MAX_BYTES) {
  const removed = [];
  let names = [];
  try {
    names = readdirSync(songsDir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name);
  } catch {
    return removed;
  }
  const withWork = [];
  for (const id of names) {
    const work = join6(songsDir, id, "work");
    if (!existsSync2(work)) continue;
    let mtime = 0;
    try {
      mtime = statSync(join6(songsDir, id, "song.json")).mtimeMs;
    } catch {
      try {
        mtime = statSync(work).mtimeMs;
      } catch {
        mtime = 0;
      }
    }
    withWork.push({ id, mtime, bytes: dirBytes(work) });
  }
  withWork.sort((a, b) => b.mtime - a.mtime);
  const guarded = new Set(protect);
  let keptCount = 0;
  let keptBytes = 0;
  for (const item of withWork) {
    if (guarded.has(item.id)) {
      keptCount++;
      keptBytes += item.bytes;
      continue;
    }
    const fits = keptCount < keep && (keptCount === 0 || keptBytes + item.bytes <= maxBytes);
    if (fits) {
      keptCount++;
      keptBytes += item.bytes;
      continue;
    }
    try {
      rmSync(join6(songsDir, item.id, "work"), { recursive: true, force: true });
      removed.push(item.id);
    } catch {
    }
  }
  return removed;
}
function applyJobEvent(nodes, line) {
  const step = line.step;
  const state = line.state;
  if (step === "chain" && state === "start" && Array.isArray(line.steps)) {
    const ids = line.steps.filter((x) => typeof x === "string" && x.length > 0);
    if (ids.length) return ids.map((id) => ({ id, state: "waiting" }));
  }
  if (!nodes || !step || !state) return nodes;
  if ((state === "start" || state === "done" || state === "cached" || state === "skipped" || state === "failed") && nodes.some((n) => n.id === step)) {
    return nodes.map((n) => {
      if (n.id !== step) return n;
      if (state === "start") {
        const c = { ...n };
        delete c.sec;
        delete c.reason;
        return { ...c, state: "running" };
      }
      if (state === "failed") return { ...n, state: "failed", reason: String(line.reason ?? "").slice(0, 300) };
      return { ...n, state, ...typeof line.sec === "number" ? { sec: line.sec } : {} };
    });
  }
  if (step === "error" && state === "failed") {
    const reason = String(line.reason ?? "").slice(0, 300);
    const m = /stage\s+(\w+)\s+失败/.exec(reason);
    const target = m && nodes.some((n) => n.id === m[1]) ? m[1] : nodes.find((n) => n.state === "running")?.id;
    if (!target) return nodes;
    return nodes.map((n) => n.id === target ? { ...n, state: "failed", reason: n.reason || reason } : n);
  }
  return nodes;
}
function run2(command, args) {
  return new Promise((resolve6, reject) => {
    const child = spawn4(command, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let tail = "";
    child.stderr.setEncoding("utf8").on("data", (c) => {
      tail = (tail + c).slice(-300);
    });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve6() : reject(new Error(`${command} \u5931\u8D25\uFF08${code}\uFF09\uFF1A${tail.trim().slice(-200)}`)));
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
    let id = file2 ? `local-${slug}` : `${req.bvid ?? ""}-p${page}`;
    if (file2) {
      const abs = resolve2(file2);
      let existingSrc = "";
      try {
        existingSrc = String(JSON.parse(readFileSync2(join6(this.options.songsDir, id, "song.json"), "utf8")).source ?? "");
      } catch {
      }
      const clash = this.jobs.some((j) => j.id === id && j.file && resolve2(j.file) !== abs) || !!existingSrc && resolve2(existingSrc) !== abs;
      if (clash) id = `local-${slug}-${createHash("sha1").update(abs.toLowerCase()).digest("hex").slice(0, 8)}`;
    }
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
  /**
   * M4-2：单节点重跑——对刚学完、保留了分步缓存的歌，从指定节点起重新算（该节点 + 下游，上游用缓存）。
   * 生成一个普通学歌任务（id 用歌曲 id，替换掉它旧的已完成记录），进入同一条队列；
   * 重跑沿用这首歌当时保存的 recipe.json，不改它的配方。
   */
  rerun(songId, step) {
    const id = String(songId ?? "").trim();
    const sid = String(step ?? "").trim();
    if (!id || /[\\/]|\.\./.test(id)) throw new Error("\u6B4C\u66F2 id \u4E0D\u5408\u6CD5");
    if (!sid) throw new Error("\u8981\u6307\u5B9A\u91CD\u8DD1\u54EA\u4E2A\u8282\u70B9");
    const dir = join6(this.options.songsDir, id);
    const songFile = join6(dir, "song.json");
    if (!existsSync2(songFile)) throw new Error("\u8FD9\u9996\u6B4C\u4E0D\u5B58\u5728\u6216\u8FD8\u6CA1\u5B66\u5B8C\uFF0C\u4E0D\u80FD\u91CD\u8DD1\u8282\u70B9");
    if (!existsSync2(join6(dir, "work"))) throw new Error("\u8FD9\u9996\u6B4C\u6CA1\u6709\u4FDD\u7559\u5206\u6B65\u7F13\u5B58\uFF08\u4EE5\u524D\u5B66\u7684\u6B4C\u3001\u6216\u7F13\u5B58\u5DF2\u6E05\u7406\uFF09\uFF0C\u4E0D\u80FD\u5355\u72EC\u91CD\u8DD1\u8282\u70B9\uFF1B\u6574\u9996\u91CD\u5B66\u4E00\u6B21\u5C31\u4F1A\u4FDD\u7559\u7F13\u5B58");
    if (!existsSync2(join6(dir, "recipe.json"))) throw new Error("\u8FD9\u9996\u6B4C\u7F3A\u5C11\u5F53\u65F6\u7684\u914D\u65B9\u6587\u4EF6\uFF0C\u4E0D\u80FD\u91CD\u8DD1\u8282\u70B9");
    if (!existsSync2(join6(dir, "edit", "orig.mp3")) && !existsSync2(join6(dir, "work", "mix.wav"))) throw new Error("\u8FD9\u9996\u6B4C\u7F3A\u5C11\u53EF\u7528\u7684\u539F\u59CB\u97F3\u9891\uFF0C\u4E0D\u80FD\u91CD\u8DD1\u8282\u70B9");
    const busy = this.jobs.find((j) => j.id === id && (j.state === "queued" || j.state === "running"));
    if (busy) throw new Error("\u8FD9\u9996\u6B4C\u5DF2\u7ECF\u5728\u5B66\u6B4C/\u91CD\u8DD1\u961F\u5217\u91CC\u4E86\uFF0C\u7B49\u5B83\u8DD1\u5B8C\u518D\u8BD5");
    let song = {};
    try {
      song = JSON.parse(readFileSync2(songFile, "utf8"));
    } catch {
    }
    const prev = this.jobs.find((j) => j.id === id);
    this.jobs = this.jobs.filter((j) => j.id !== id);
    const job = {
      id,
      bvid: prev?.bvid ?? String(song.bvid ?? ""),
      page: prev?.page ?? 1,
      ...prev?.ytId ? { ytId: prev.ytId } : {},
      ...prev?.file ? { file: prev.file } : {},
      title: String(song.title ?? id),
      artist: String(song.artist ?? ""),
      who: "",
      cover: "",
      state: "queued",
      label: `\u6392\u961F\u91CD\u8DD1\u300C${sid}\u300D`,
      progress: 0,
      autoplay: false,
      queuedAt: Date.now(),
      rerun: { songId: id, step: sid }
    };
    this.jobs.push(job);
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
    this.patch(job, { state: "running", startedAt: Date.now(), label: job.rerun ? `\u91CD\u8DD1\u300C${job.rerun.step}\u300D\u2026` : STEPS[0].label, progress: 0, reason: void 0 });
    try {
      await this.work(job);
      let warn = "";
      try {
        const sj = JSON.parse(readFileSync2(join6(this.options.songsDir, job.id, "song.json"), "utf8"));
        if (sj.voiceEngine === "passthrough") warn = "\uFF08\u6CE8\u610F\uFF1A\u6362\u58F0\u5931\u8D25\uFF0C\u6210\u54C1\u662F\u539F\u5531\uFF09";
      } catch {
      }
      const settled = job.nodes ? job.nodes.map((n) => n.state === "running" ? { ...n, state: "done" } : n.state === "waiting" ? { ...n, state: "skipped" } : n) : void 0;
      this.patch(job, { state: "done", progress: 1, label: (job.rerun ? "\u91CD\u8DD1\u5B8C\u6210" : "\u5B66\u4F1A\u4E86") + warn, endedAt: Date.now(), ...settled ? { nodes: settled } : {} });
    } catch (err) {
      const e = err;
      if (e.skipped) {
        this.patch(job, { state: "done", progress: 1, label: e.message, reason: void 0, endedAt: Date.now() });
      } else {
        const msg = job.reason === "\u53D6\u6D88\u4E86" ? "\u53D6\u6D88\u4E86" : e.message;
        const settled = job.nodes ? job.nodes.map((n) => n.state === "running" ? { ...n, state: "failed", reason: (n.reason || msg || "").slice(0, 300) } : n) : void 0;
        this.patch(job, { state: "failed", reason: msg, endedAt: Date.now(), ...settled ? { nodes: settled } : {} });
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
      const more = this.jobs.some((j) => j.state === "queued");
      void this.next();
      if (!more) {
        try {
          this.options.onIdle?.();
        } catch {
        }
      }
    }
  }
  /** 队列里正在/等着重跑的歌 id（pruneWorkCache 要保护它们的 work 缓存，2026-12-20） */
  rerunProtected() {
    return this.jobs.filter((j) => j.rerun && (j.state === "queued" || j.state === "running")).map((j) => j.rerun.songId);
  }
  /** M4-2：单节点重跑的实际执行——prepare.py --from <step>，上游命中缓存（cached 事件），目标节点及下游重算 */
  async rerunWork(job) {
    const rr = job.rerun;
    const dir = join6(this.options.songsDir, rr.songId);
    const songFile = join6(dir, "song.json");
    const recipePath = join6(dir, "recipe.json");
    if (!existsSync2(songFile) || !existsSync2(join6(dir, "work")) || !existsSync2(recipePath)) throw new Error("\u8FD9\u9996\u6B4C\u7684\u5206\u6B65\u7F13\u5B58\u4E0D\u5728\u4E86\uFF08\u53EF\u80FD\u88AB\u6E05\u7406\u6216\u4EE5\u524D\u5B66\u7684\u6B4C\u6CA1\u4FDD\u7559\uFF09\uFF0C\u4E0D\u80FD\u5355\u8282\u70B9\u91CD\u8DD1");
    const lack = await this.options.check();
    if (lack) throw new Error(lack);
    let song = {};
    try {
      song = JSON.parse(readFileSync2(songFile, "utf8"));
    } catch {
    }
    const audioEdit = join6(dir, "edit", "orig.mp3");
    const audioIn = existsSync2(audioEdit) ? audioEdit : join6(dir, "work", "mix.wav");
    if (!existsSync2(audioIn)) throw new Error("\u8FD9\u9996\u6B4C\u7F3A\u5C11\u53EF\u7528\u7684\u539F\u59CB\u97F3\u9891\uFF0C\u4E0D\u80FD\u5355\u8282\u70B9\u91CD\u8DD1");
    const rt = this.options.rerunRuntime ? await this.options.rerunRuntime(dir) : await this.options.plan(dir);
    if (rt.remote) throw new Error("\u8FDC\u7A0B\u5B66\u6B4C\u7684\u6B4C\u6682\u4E0D\u652F\u6301\u5355\u8282\u70B9\u91CD\u8DD1\uFF08\u5148\u5728\u672C\u673A\u6574\u9996\u91CD\u5B66\u4E00\u6B21\uFF09");
    const outFormat = /\.flac$/i.test(String(song.audio ?? "")) ? "flac" : "mp3";
    const args = [
      this.options.script,
      "--config",
      recipePath,
      "--audio",
      audioIn,
      "--out",
      dir,
      "--title",
      String(song.title ?? job.title),
      "--artist",
      String(song.artist ?? ""),
      "--source",
      String(song.source ?? ""),
      "--who",
      String(song.who ?? ""),
      "--max-sec",
      "99999",
      ...rr.step === "lyrics" ? [] : ["--no-lyrics"],
      "--out-format",
      outFormat,
      "--key",
      String(Number(song.keyShift ?? 0) || 0),
      "--from",
      rr.step
    ];
    await this.runPrepare(job, rt.python, args, rt.env);
    if (!existsSync2(songFile) || !existsSync2(join6(dir, "mix.mp3")) && !existsSync2(join6(dir, "mix.flac"))) throw new Error("\u91CD\u8DD1\u5B8C\u4E86\u5374\u6CA1\u6709\u751F\u6210\u6B4C\u66F2\u6587\u4EF6");
    try {
      pruneWorkCache(this.options.songsDir, 3, this.rerunProtected());
    } catch {
    }
  }
  async work(job) {
    if (job.rerun) return this.rerunWork(job);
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
    if (!learned) rmSync(join6(out, "work"), { recursive: true, force: true });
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
      copyFileSync(job.file, audio);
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
    try {
      pruneWorkCache(this.options.songsDir, 3, this.rerunProtected());
    } catch {
    }
  }
  /** 打开一首歌发现没有歌词：后台补一次（独立步骤，不算学歌完成；已经在补就不重复） */
  async fillLyrics(dir, title, artist, onExit) {
    const cfg = join6(dir, "recipe.json");
    if (!existsSync2(cfg)) return false;
    const dry = join6(dir, "edit", "dry.flac");
    const audio = existsSync2(dry) ? dry : join6(dir, "orig.mp3");
    const planDir = mkdtempSync(join6(tmpdir(), "xm-lyrics-"));
    let plan;
    try {
      plan = await this.options.plan(planDir, { lyricsOnly: true });
    } catch (e) {
      rmSync(planDir, { recursive: true, force: true });
      throw e;
    }
    const pyw = plan.python.replace(/python\.exe$/i, "pythonw.exe");
    const exe = existsSync2(pyw) ? pyw : plan.python;
    try {
      const ch = spawn4(exe, [
        this.options.script,
        "--lyrics-only",
        "--config",
        plan.config,
        "--audio",
        audio,
        "--out",
        dir,
        "--title",
        title,
        "--artist",
        artist
      ], { stdio: "ignore", windowsHide: true, detached: true, env: plan.env });
      const done = () => {
        try {
          rmSync(planDir, { recursive: true, force: true });
        } catch {
        }
        try {
          onExit?.();
        } catch {
        }
      };
      ch.once("exit", done);
      ch.once("error", done);
      ch.unref();
      return true;
    } catch (e) {
      rmSync(planDir, { recursive: true, force: true });
      throw e;
    }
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
    return new Promise((resolve6, reject) => {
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
        for (const raw2 of lines) {
          try {
            const line = JSON.parse(raw2);
            if (line.state === "failed") reason = line.reason ?? "";
            const nextNodes = applyJobEvent(job.nodes, line);
            if (nextNodes !== job.nodes) this.patch(job, { nodes: nextNodes });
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
        if (code === 0) return resolve6();
        if (timedOut) return reject(new Error("\u5B66\u5F97\u592A\u4E45\uFF0C\u505C\u4E86\uFF08\u8D85\u8FC7 25 \u5206\u949F\uFF09"));
        const tailText = tail.trim();
        reject(new Error(reason || (code === null ? "\u5B66\u6B4C\u8FDB\u7A0B\u610F\u5916\u7ED3\u675F" : tailText ? `\u5B66\u6B4C\u7A0B\u5E8F\u51FA\u9519\uFF08${code}\uFF09\uFF1A${tailText.slice(-200)}` : `\u5B66\u6B4C\u7A0B\u5E8F\u51FA\u9519\uFF08${code}\uFF09\uFF0C\u4F46\u6CA1\u6709\u9519\u8BEF\u8F93\u51FA\u2014\u2014\u591A\u534A\u662F\u663E\u5361\u663E\u5B58\u4E0D\u591F\u3001\u8FDB\u7A0B\u88AB\u7CFB\u7EDF\u7ED3\u675F\u4E86\u3002\u5173\u6389\u522B\u7684\u5360\u663E\u5B58\u7684\u7A0B\u5E8F\uFF08\u6216\u6362\u300C\u63A8\u8350\u300D\u914D\u65B9\uFF09\u518D\u8BD5`)));
      });
    });
  }
};

// src/recipe.ts
import { existsSync as existsSync3 } from "node:fs";
import { join as join7 } from "node:path";

// src/stepSchema.ts
import { readFileSync as readFileSync3 } from "node:fs";
import { fileURLToPath } from "node:url";
var raw = JSON.parse(
  readFileSync3(fileURLToPath(new URL("../assets/steps.json", import.meta.url)), "utf8")
);
var STEP_SCHEMAS = raw.steps.map((s) => ({
  ...s,
  needs: s.needs ?? [],
  inputs: s.inputs ?? [],
  outputs: s.outputs ?? [],
  backends: s.backends ?? [],
  group: s.group ?? "output",
  params: (s.params ?? []).map((p) => ({ ...p }))
}));
var STEP_SCHEMA_BY_ID = Object.fromEntries(
  STEP_SCHEMAS.map((s) => [s.id, s])
);

// src/recipe.ts
function resolveRecipe(catalog, choice) {
  if (choice.id === "custom" && choice.custom) return { id: "custom", name: "\u81EA\u5B9A\u4E49", use: choice.custom };
  const r = catalog.recipes.find((x) => x.id === choice.id) ?? catalog.recipes[0];
  return { id: r.id, name: r.name, use: r.use };
}
function modelsFor(use) {
  return [use.lyrics].filter((x) => !!x);
}
var KNOWN_STEPS = /* @__PURE__ */ new Set(["load", "separate", "karaoke", "dereverb", "opentune", "lyrics", "pitch", "convert", "analyze", "mix", "denoise", "deess", "enhance", "loudnorm"]);
var STEP_PARAM_MAP = {
  load: { maxSec: "maxSec" },
  pitch: {
    toleranceCents: "pitchParams.tuning.toleranceCents",
    strength: "pitchParams.tuning.strength",
    maxCorrectionCents: "pitchParams.tuning.maxCorrectionCents",
    preserveVibrato: "pitchParams.tuning.preserveVibrato"
  },
  convert: { step: "svc.step", chunkSec: "svc.chunkSec" },
  mix: { harmonyMix: "harmonyMix", accompanimentMix: "accompanimentMix" },
  denoise: { nf: "denoiseNf" },
  deess: { intensity: "deessIntensity" },
  enhance: { highpassHz: "enhanceParams.highpassHz", presenceGainDb: "enhanceParams.presenceGainDb", compressorRatio: "enhanceParams.compressorRatio" },
  loudnorm: { I: "loudnormParams.I", TP: "loudnormParams.TP", LRA: "loudnormParams.LRA" }
};
var LEGACY_LIFT_KEYS = /* @__PURE__ */ new Set(["separator", "karaoke", "dereverb", "whisperModel"]);
function coerceParam(schema, def, value) {
  const where = `\u6B65\u9AA4\u300C${schema.name}\u300D\u7684\u53C2\u6570\u300C${def.label}\u300D\uFF08${def.key}\uFF09`;
  if (def.type === "number") {
    if (typeof value === "boolean") throw new Error(`${where}\u8981\u662F\u6570\u5B57`);
    let v;
    if (typeof value === "number") v = value;
    else if (typeof value === "string" && value.trim() !== "") v = Number(value);
    else throw new Error(`${where}\u8981\u662F\u6570\u5B57`);
    if (!Number.isFinite(v)) throw new Error(`${where}\u8981\u662F\u6709\u9650\u6570\u5B57`);
    if (def.min !== void 0) v = Math.max(def.min, v);
    if (def.max !== void 0) v = Math.min(def.max, v);
    return v;
  }
  if (def.type === "switch") {
    if (typeof value !== "boolean") throw new Error(`${where}\u8981\u662F true/false`);
    return value;
  }
  if (def.type === "select") {
    const opts = (def.options ?? []).map((o) => o.value);
    if (!opts.includes(String(value))) throw new Error(`${where}\u53EA\u80FD\u662F\uFF1A${opts.join("\u3001")}`);
    return String(value);
  }
  return String(value);
}
function validateStepParams(stepId, raw2) {
  const schema = STEP_SCHEMA_BY_ID[stepId];
  if (!schema) throw new Error(`\u94FE\u8DEF\u91CC\u6709\u4E0D\u8BA4\u8BC6\u7684\u6B65\u9AA4\uFF1A${stepId}`);
  if (raw2 === void 0 || raw2 === null) return {};
  if (typeof raw2 !== "object" || Array.isArray(raw2)) throw new Error(`\u6B65\u9AA4\u300C${schema.name}\u300D\u7684\u53C2\u6570\u8981\u662F\u5BF9\u8C61`);
  const defs = new Map(schema.params.map((p) => [p.key, p]));
  const out = {};
  for (const [key, value] of Object.entries(raw2)) {
    if (LEGACY_LIFT_KEYS.has(key)) continue;
    if (value === void 0) continue;
    const def = defs.get(key);
    if (!def) throw new Error(`\u6B65\u9AA4\u300C${schema.name}\u300D\u6CA1\u6709\u53C2\u6570\u300C${key}\u300D`);
    out[key] = coerceParam(schema, def, value);
  }
  return out;
}
function normalizeUse(use) {
  if (!use.steps?.length) return { ...use };
  return { ...use, steps: chainOf(use) };
}
function setPath(obj, path, value) {
  const keys = path.split(".");
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (!cur[k] || typeof cur[k] !== "object" || Array.isArray(cur[k])) cur[k] = {};
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
}
function applyStepParamsToConfig(config, steps) {
  for (const step of steps) {
    if (!step.params) continue;
    const map = STEP_PARAM_MAP[step.id] ?? {};
    for (const [key, value] of Object.entries(step.params)) {
      const path = map[key];
      if (path) setPath(config, path, value);
    }
  }
}
function msstComplete(home) {
  if (!home.trim() || !existsSync3(home)) return false;
  const need = [
    "inference.py",
    "utils/audio_utils.py",
    "models",
    "configs/dereverb_mel_band_roformer_anvuew.yaml",
    "pretrain/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt"
  ];
  return need.every((f) => existsSync3(join7(home, f)));
}
function chainOf(use) {
  if (use.steps?.length) {
    const bad = use.steps.filter((s) => !KNOWN_STEPS.has(s.id)).map((s) => s.id);
    if (bad.length) throw new Error(`\u94FE\u8DEF\u91CC\u6709\u4E0D\u8BA4\u8BC6\u7684\u6B65\u9AA4\uFF1A${bad.join("\u3001")}\uFF08\u53EF\u7528\u7684\u89C1 assets/steps.json\uFF09`);
    for (const need of ["load", "separate", "pitch", "convert", "mix"]) {
      if (!use.steps.some((s) => s.id === need)) throw new Error(`\u94FE\u8DEF\u7F3A\u5C11\u5FC5\u9009\u6B65\u9AA4\u300C${need}\u300D\u2014\u2014\u540E\u9762\u7684\u6B65\u9AA4\u8981\u7528\u5B83\u7684\u7ED3\u679C`);
    }
    if (use.steps.some((s) => s.id === "karaoke") && !use.karaoke) throw new Error("\u94FE\u8DEF\u91CC\u6709\u300C\u62C6\u4E3B\u5531\u300D\uFF0C\u4F46\u914D\u65B9\u6CA1\u9009\u62C6\u4E3B\u5531\u6A21\u578B");
    if (use.steps.some((s) => s.id === "dereverb") && !use.dereverb) throw new Error("\u94FE\u8DEF\u91CC\u6709\u300C\u53BB\u6DF7\u54CD\u300D\uFF0C\u4F46\u914D\u65B9\u6CA1\u9009\u53BB\u6DF7\u54CD\u6A21\u578B");
    return use.steps.map((s) => {
      const params = validateStepParams(s.id, s.params);
      const out2 = { id: s.id };
      if (Object.keys(params).length) out2.params = params;
      if (s.backend !== void 0) {
        const schema = STEP_SCHEMA_BY_ID[s.id];
        if (schema && !schema.backends.includes(s.backend)) throw new Error(`\u6B65\u9AA4\u300C${schema.name}\u300D\u4E0D\u652F\u6301\u540E\u7AEF\u300C${s.backend}\u300D`);
        out2.backend = s.backend;
      }
      return out2;
    });
  }
  const out = [{ id: "load" }, { id: "separate" }];
  if (use.karaoke) out.push({ id: "karaoke" });
  if (use.dereverb) out.push({ id: "dereverb" });
  if (use.opentune) out.push({ id: "opentune" });
  out.push({ id: "pitch" });
  out.push({ id: "convert" });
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
var UVR6_ARCHES = /* @__PURE__ */ new Set(["VR Arc", "MDX-Net", "Demucs", "Apollo"]);
var UVR6_ALGS = /* @__PURE__ */ new Set(["Max Spec", "Min Spec", "Median Spec", "Average Spec", "Max Wave", "Min Wave", "Median Wave", "Average"]);
function normalizeUvr6Ensemble(models, algorithm) {
  const clean = [...new Set((models ?? []).map((x) => String(x).trim()).filter(Boolean))];
  if (clean.length < 2) return { models: [], algorithm: "" };
  for (const tag of clean) {
    const m = /^([^:]+): (.+)$/.exec(tag);
    if (!m || !UVR6_ARCHES.has(m[1]) || !m[2].trim()) throw new Error(`UVR6 \u5408\u594F\u6A21\u578B\u683C\u5F0F\u4E0D\u5BF9\uFF1A${tag}\uFF08\u5E94\u50CF "MDX-Net: MB-Roformer-Kim"\uFF09`);
  }
  const alg = String(algorithm ?? "").trim() || "Max Spec/Min Spec";
  const parts = alg.split("/").map((x) => x.trim());
  if (parts.length !== 2 || !parts.every((x) => UVR6_ALGS.has(x))) throw new Error(`UVR6 \u5408\u594F\u7B97\u6CD5\u4E0D\u8BA4\u8BC6\uFF1A${alg}\uFF08\u5E94\u50CF "Max Spec/Min Spec"\uFF09`);
  return { models: clean, algorithm: parts.join("/") };
}
async function buildConfig(catalog, use, shelf, setup, voice, paths = {}, dataDir2 = "", lyricCovered = false, uvr6 = null) {
  if (uvr6) {
    if (uvr6.cli.trim() && !existsSync3(uvr6.cli.trim())) throw new Error("UVR_CLI.exe \u4E0D\u5B58\u5728\uFF1A" + uvr6.cli + "\uFF08\u7559\u7A7A\u5219\u7528\u63D2\u4EF6\u5185\u7F6E UVR6 \u63A8\u7406\u4EE3\u7801\uFF09");
    if (uvr6.modelsDir.trim() && !existsSync3(uvr6.modelsDir.trim())) throw new Error("UVR6 \u6A21\u578B\u76EE\u5F55\u4E0D\u5B58\u5728\uFF1A" + uvr6.modelsDir);
    if (!uvr6.model.trim()) throw new Error("UVR6 \u5206\u79BB\u6A21\u578B\u540D\u4E3A\u7A7A");
    if (use.karaoke && !uvr6.karaokeModel.trim()) throw new Error("UVR6 \u62C6\u4E3B\u5531\u6A21\u578B\u540D\u4E3A\u7A7A");
    if (use.dereverb && !uvr6.dereverbModel.trim()) throw new Error("UVR6 \u53BB\u6DF7\u54CD\u6A21\u578B\u540D\u4E3A\u7A7A");
  }
  for (const id of modelsFor(use)) {
    if (uvr6 && (id === use.separate || id === use.karaoke || id === use.dereverb)) continue;
    if (id === "whisper-large-v3") continue;
    if (!await shelf.installed(id)) throw new Error(`\u8FD8\u7F3A\u6A21\u578B\u300C${shelf.model(id)?.name ?? id}\u300D\uFF0C\u5148\u5728\u5B66\u6B4C\u8BBE\u7F6E\u91CC\u4E0B\u8F7D`);
  }
  const DD = dataDir2 || process.cwd();
  const MSST = paths.msstHome && msstComplete(paths.msstHome) ? paths.msstHome : paths.installDir && msstComplete(join7(paths.installDir, "msst")) ? join7(paths.installDir, "msst") : join7(DD, "msst");
  const pick = (v, d) => v && v.trim() ? v.trim() : d;
  const GPU = {
    py: pick(paths.msstPython, setup.python),
    home: MSST,
    // the ROCm build of torch.distributed is incomplete; MSST must go through the plugin's run_msst.py shim (it finds inference.py itself via config_path)
    entry: pick(paths.msstEntry, existsSync3(join7(setup.engineSrc, "..", "assets", "sing", "run_msst.py")) ? join7(setup.engineSrc, "..", "assets", "sing", "run_msst.py") : ""),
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
      { cfg: join7(MSST, "pretrain", m.msst.config), ckpt: join7(MSST, "pretrain", m.msst.checkpoint) },
      { cfg: join7(shelf.dir, id, m.msst.config), ckpt: join7(shelf.dir, id, m.msst.checkpoint) }
    ];
    for (const { cfg, ckpt } of cands) {
      if (existsSync3(cfg) && existsSync3(ckpt)) return { type: m.msst.type, config: cfg, checkpoint: ckpt };
    }
    return null;
  };
  const needModel = (id, name2) => {
    const e = fromShelf(id);
    if (!e) throw new Error(`\u8FD9\u4E2A\u914D\u65B9\u8981\u7528\u5C0F\u6A21\u578B\u300C${name2}\u300D\uFF0C\u4F46\u8FD8\u6CA1\u4E0B\u8F7D\u3002\u53BB\u300C\u5B66\u6B4C\u8BBE\u7F6E \u2192 \u6A21\u578B\u8D27\u67B6\u300D\u4E0B\u8F7D\u5B83\uFF0C\u6216\u8005\u6362\u56DE\u63A8\u8350\u914D\u65B9`);
    return e;
  };
  const uvrBase = uvr6 ? { engine: "uvr6", cli: uvr6.cli.trim(), modelsDir: uvr6.modelsDir.trim() } : null;
  const uvrEnsemble = uvr6 ? normalizeUvr6Ensemble(uvr6.ensembleModels, uvr6.ensembleAlgorithm) : { models: [], algorithm: "" };
  if (uvrEnsemble.models.length >= 2) {
  }
  const sep3 = uvr6 && uvrBase ? {
    ...uvrBase,
    model: uvr6.model.trim(),
    method: uvr6.method || "mdx",
    msst: false,
    ...uvrEnsemble.models.length >= 2 ? { ensembleModels: uvrEnsemble.models, ensembleAlgorithm: uvrEnsemble.algorithm } : {}
  } : use.separate === "logic-roformer" ? { type: "bs_roformer", config: GPU.logicCfg, checkpoint: GPU.logicCkpt, msst: true } : use.separate === "sep-deux" ? { type: "mel_band_roformer", config: MSST + "/configs/config_deux_becruily.yaml", checkpoint: MSST + "/pretrain/becruily_deux.ckpt", msst: true } : { ...needModel(use.separate, "PolarFormer \u5206\u79BB"), msst: false };
  const kara = use.karaoke ? uvr6 && uvrBase ? { ...uvrBase, model: uvr6.karaokeModel.trim(), method: uvr6.karaokeMethod || "mdx", leadStem: "vocals", backStem: "instrumental" } : use.karaoke === "kara-becruily" ? { type: "mel_band_roformer", config: GPU.karaCfg, checkpoint: GPU.karaCkpt } : use.karaoke === "kara-frazer" ? { type: "bs_roformer", config: MSST + "/configs/config_karaoke_frazer_becruily.yaml", checkpoint: MSST + "/pretrain/bs_roformer_karaoke_frazer_becruily.ckpt" } : needModel(use.karaoke, "\u62C6\u4E3B\u5531") : null;
  const derev = use.dereverb ? uvr6 && uvrBase ? { ...uvrBase, model: uvr6.dereverbModel.trim(), method: uvr6.dereverbMethod || "vr", dryStem: "no reverb" } : use.dereverb === "derev-anvuew" ? { type: "mel_band_roformer", config: GPU.dereverbCfg, checkpoint: GPU.dereverbCkpt } : needModel(use.dereverb, "\u53BB\u6DF7\u54CD") : null;
  if (!uvr6 && !existsSync3(GPU.py)) throw new Error("\u8FD8\u6CA1\u88C5\u5206\u79BB\u6A21\u578B\uFF1A\u627E\u4E0D\u5230 " + GPU.py + "\u3002\u53BB\u5B66\u6B4C\u9875\u70B9\u4E00\u6B21\u300C\u4E00\u952E\u51C6\u5907\u300D");
  if (!uvr6 && !existsSync3(GPU.home)) throw new Error("\u8FD8\u6CA1\u88C5\u5206\u79BB\u6A21\u578B\uFF1A" + GPU.home + " \u4E0D\u5B58\u5728\u3002\u53BB\u5B66\u6B4C\u9875\u70B9\u4E00\u6B21\u300C\u4E00\u952E\u51C6\u5907\u300D\uFF0C\u5B83\u4F1A\u81EA\u52A8\u88C5\uFF08\u7EA6 1.8GB\uFF09");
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
    if (!existsSync3(v)) throw new Error(`\u8FD8\u7F3A\u300C${label}\u300D\uFF1A${v} \u4E0D\u5B58\u5728\u3002\u7559\u7A7A\u7528\u63D2\u4EF6\u88C5\u7684\u90A3\u5957\uFF0C\u6216\u53BB\u300C\u5B66\u6B4C\u8BBE\u7F6E \u2192 \u8DEF\u5F84\u300D\u586B\u5BF9`);
  }
  const steps = chainOf(use);
  const config = {
    msstPython: GPU.py,
    msstDir: GPU.home,
    msstEntry: GPU.entry,
    separator: uvr6 ? {
      engine: "uvr6",
      cli: sep3.cli,
      modelsDir: sep3.modelsDir,
      model: sep3.model,
      method: sep3.method,
      ...sep3.ensembleModels ? { ensembleModels: sep3.ensembleModels, ensembleAlgorithm: sep3.ensembleAlgorithm } : {}
    } : { type: sep3.type, config: sep3.config, checkpoint: sep3.checkpoint },
    separateInstrumental: !uvr6 && use.separate === "sep-deux",
    ...kara ? { karaoke: kara } : {},
    ...derev ? { dereverb: derev } : {},
    python: setup.python,
    home: dataDir2,
    opentune: use.opentune === true,
    model: voice?.model ?? "",
    ...use.lyrics ? { whisperModel: shelf.path(use.lyrics) } : {},
    pitch: use.pitch,
    svc: svcFor(use, setup),
    steps
  };
  applyStepParamsToConfig(config, steps);
  const key = 0;
  return { config, key };
}

// src/shelf.ts
import { createHash as createHash2 } from "node:crypto";
import { spawn as spawn5 } from "node:child_process";
import { createReadStream, createWriteStream as createWriteStream2, existsSync as existsSync4 } from "node:fs";
import { copyFile, link, mkdir as mkdir2, readdir as readdir2, readFile as readFile4, rename, rm, stat as stat3, unlink } from "node:fs/promises";
import { dirname as dirname2, join as join8 } from "node:path";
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
      return file2 ? join8(base, file2) : base;
    }
    if (m.uvrDir) return join8(this.dir, "uvr6", m.uvrDir, file2 ?? "");
    return this.path(m.id, file2);
  }
  /**
   * Shared models carry both `msst` and `uvrDir`: MSST reads them from msst/pretrain (or an old models/<id> copy),
   * UVR6 reads them from models/uvr6/<uvrDir>. Keep one hard-linked copy in both places (fall back to a copy on
   * filesystems that cannot hard-link) so downloading once makes both engines see it.
   */
  async ensureShared(m) {
    if (!m.msst || !m.uvrDir) return true;
    const preDir = this.pretrain();
    const weights = m.files.filter((f) => !/\.ya?ml$/i.test(f.name));
    if (!weights.length) return true;
    let all = true;
    for (const f of weights) {
      const pre = preDir ? join8(preDir, f.name) : "";
      const old = join8(this.dir, m.id, f.name);
      const uv = join8(this.dir, "uvr6", m.uvrDir, f.name);
      const ok = async (p) => {
        if (!p) return false;
        const st = await stat3(p).catch(() => null);
        return !!st && st.size === f.size;
      };
      const linkOrCopy2 = async (src, dst) => {
        try {
          await mkdir2(dirname2(dst), { recursive: true });
          await link(src, dst);
        } catch {
          await copyFile(src, dst);
        }
      };
      let preOk = await ok(pre);
      const oldOk = await ok(old);
      let uvOk = await ok(uv);
      if (!preOk && oldOk) {
        try {
          await linkOrCopy2(old, pre);
          preOk = await ok(pre);
        } catch {
        }
      }
      if (!preOk && uvOk) {
        try {
          await linkOrCopy2(uv, pre);
          preOk = await ok(pre);
        } catch {
        }
      }
      if (preOk && !uvOk) {
        try {
          await linkOrCopy2(pre, uv);
          uvOk = await ok(uv);
        } catch {
        }
      }
      if (!preOk || !uvOk) all = false;
    }
    return all;
  }
  model(id) {
    return this.catalog.models.find((m) => m.id === id);
  }
  path(id, file2) {
    return file2 ? join8(this.dir, id, file2) : join8(this.dir, id);
  }
  bytes(id) {
    return this.model(id)?.files.reduce((s, f) => s + f.size, 0) ?? 0;
  }
  async installed(id) {
    const m = this.model(id);
    if (!m) return false;
    if (m.msst && m.uvrDir) return this.ensureShared(m);
    for (const f of m.files) {
      if (m.msst && /\.ya?ml$/i.test(f.name)) continue;
      const cands = m.msst && this.pretrain() ? [join8(this.pretrain(), f.name), join8(this.dir, id, f.name)] : m.uvrDir ? [join8(this.dir, "uvr6", m.uvrDir, f.name)] : [join8(this.dir, id, f.name)];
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
      await mkdir2(m.msst && this.pretrain() ? this.pretrain() : m.uvrDir ? join8(this.dir, "uvr6", m.uvrDir) : this.path(id), { recursive: true });
      for (const f of m.files) {
        const target = this.target(m, f.name);
        const st = await stat3(target).catch(() => null);
        if (st?.size === f.size) {
          base += f.size;
          continue;
        }
        if (m.msst && m.uvrDir && /\.ya?ml$/i.test(f.name) && existsSync4(join8(dirname2(this.pretrain()), "configs", f.name))) {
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
      if (m.msst && m.uvrDir) await this.ensureShared(m);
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
    let have = (await stat3(part).catch(() => null))?.size ?? 0;
    if (have > f.size) {
      await unlink(part).catch(() => {
      });
      have = 0;
    }
    if (f.size >= 64 * 1024 * 1024) {
      const done2 = await this.fetchFileParallel(url, target, part, f, have, progress);
      if (done2) return;
    }
    if (have < f.size && await this.curlToPart(url, part, have, progress)) {
      const got = await stat3(part).catch(() => null);
      if (got && got.size === f.size) {
        if (f.sha256 && await sha256(part) !== f.sha256) {
          await unlink(part).catch(() => {
          });
          throw new Error("\u6821\u9A8C\u4E0D\u5BF9\uFF08\u6587\u4EF6\u5185\u5BB9\u548C\u9884\u671F\u7684\u4E0D\u4E00\u6837\uFF09");
        }
        progress(f.size);
        await rename(part, target);
        return;
      }
    }
    have = (await stat3(part).catch(() => null))?.size ?? 0;
    if (have > f.size) {
      await unlink(part).catch(() => {
      });
      have = 0;
    }
    const hash = createHash2("sha256");
    if (have > 0) {
      await new Promise((resolve6, reject) => createReadStream(part).on("data", (c) => hash.update(c)).on("end", resolve6).on("error", reject));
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
  /** Multi-range curl download for big model files; supports continuing an existing .part (as byte 0..have-1). Returns false when curl is unavailable/fails so caller falls back to the single-stream fetch. */
  async fetchFileParallel(url, target, part, f, have, progress) {
    const remaining = f.size - have;
    if (remaining <= 0) return false;
    const n = Math.min(6, Math.max(2, Math.ceil(f.size / (128 * 1024 * 1024))));
    const size = Math.ceil(remaining / n);
    const chunks = [];
    for (let i = 0; i < n; i++) {
      const a = have + i * size;
      const b = Math.min(f.size - 1, (i + 1) * size - 1);
      if (a > b) break;
      const file2 = `${part}.chunk.${i}`;
      await rm(file2, { force: true }).catch(() => {
      });
      chunks.push({ file: file2, a, b });
    }
    if (!chunks.length) return false;
    const cleanup = async () => {
      await Promise.all(chunks.map((c) => rm(c.file, { force: true }).catch(() => "")));
      await rm(`${part}.join`, { force: true }).catch(() => {
      });
    };
    try {
      const jobs = chunks.map((c) => new Promise((resolve6) => {
        const ch = spawn5("curl", [
          // 2026-12-19: 分片 curl 原来没低速超时，镜像对 Range 请求挂住会永远等；60 秒没速度就失败并回退单线程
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
          "-s",
          "-r",
          `${c.a}-${c.b}`,
          "-o",
          c.file,
          url
        ], { windowsHide: true, stdio: "ignore" });
        ch.on("error", () => resolve6(false));
        ch.on("close", (code) => resolve6(code === 0));
      }));
      let last = 0;
      const timer = setInterval(() => {
        if (Date.now() - last < 350) return;
        last = Date.now();
        void (async () => {
          let done = have;
          for (const c of chunks) {
            const st2 = await stat3(c.file).catch(() => null);
            if (st2) done += Math.min(st2.size, c.b - c.a + 1);
          }
          progress(Math.min(f.size, done));
        })();
      }, 350);
      let oks;
      try {
        oks = await Promise.all(jobs);
      } finally {
        clearInterval(timer);
      }
      if (!oks.every(Boolean)) {
        await cleanup();
        return false;
      }
      const joinFile = `${part}.join`;
      const out = createWriteStream2(joinFile);
      const append = (file2) => new Promise((resolve6, reject) => {
        const rs = createReadStream(file2);
        rs.on("error", reject);
        rs.on("end", resolve6);
        rs.pipe(out, { end: false });
      });
      try {
        if (have > 0) await append(part);
        for (const c of chunks) await append(c.file);
      } finally {
        await new Promise((r) => out.end(r));
      }
      const st = await stat3(joinFile).catch(() => null);
      if (!st || st.size !== f.size) {
        await cleanup();
        return false;
      }
      if (f.sha256) {
        const sha = await sha256(joinFile);
        if (sha !== f.sha256) {
          await cleanup();
          throw new Error("\u6821\u9A8C\u4E0D\u5BF9\uFF08\u6587\u4EF6\u5185\u5BB9\u548C\u9884\u671F\u7684\u4E0D\u4E00\u6837\uFF09");
        }
      }
      progress(f.size);
      await rename(joinFile, part);
      await rename(part, target);
      await Promise.all(chunks.map((c) => rm(c.file, { force: true }).catch(() => "")));
      return true;
    } catch (err) {
      await cleanup();
      if (err.message?.startsWith("\u6821\u9A8C\u4E0D\u5BF9")) throw err;
      return false;
    }
  }
  /** Single-stream curl download into .part (resume when have > 0). Returns false when curl is unavailable or fails. */
  async curlToPart(url, part, have, progress) {
    const args = [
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
      ...have > 0 ? ["-C", "-"] : [],
      "-s",
      "-o",
      part,
      url
    ];
    const ok = await new Promise((resolve6) => {
      const ch = spawn5("curl", args, { windowsHide: true, stdio: "ignore" });
      let last = 0;
      const timer = setInterval(() => {
        if (Date.now() - last < 350) return;
        last = Date.now();
        void stat3(part).then((st2) => {
          if (st2) progress(st2.size);
        }).catch(() => {
        });
      }, 350);
      ch.on("error", () => {
        clearInterval(timer);
        resolve6(false);
      });
      ch.on("close", (code) => {
        clearInterval(timer);
        resolve6(code === 0);
      });
    });
    const st = await stat3(part).catch(() => null);
    return ok && !!st && st.size > 0;
  }
  /** import from files already on the computer: look in these directories (three levels deep) by filename and size; link/copy over when sha256 matches. Returns which models were imported */
  async importFrom(dirs) {
    const found = /* @__PURE__ */ new Map();
    const walk = async (dir, depth) => {
      const entries = await readdir2(dir, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        const p = join8(dir, e.name);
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
      await mkdir2(m.msst && this.pretrain() ? this.pretrain() : m.uvrDir ? join8(this.dir, "uvr6", m.uvrDir) : this.path(m.id), { recursive: true });
      for (let i = 0; i < m.files.length; i++) await linkOrCopy(hits[i], this.target(m, m.files[i].name));
      if (m.msst && m.uvrDir) await this.ensureShared(m).catch(() => false);
      done.push(m.id);
    }
    this.onChange();
    return done;
  }
};
function sha256(file2) {
  return new Promise((resolve6, reject) => {
    const h = createHash2("sha256");
    createReadStream(file2).on("data", (c) => h.update(c)).on("end", () => resolve6(h.digest("hex"))).on("error", reject);
  });
}
async function linkOrCopy(from, to) {
  if (existsSync4(to)) await unlink(to).catch(() => {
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
import { existsSync as existsSync14, readdirSync as readdirSync3, statSync as statSync6 } from "node:fs";
import { mkdir as mkdir8, readFile as readFile8, stat as stat6, writeFile as writeFile7 } from "node:fs/promises";
import { basename as basename3, join as join20 } from "node:path";

// src/setup.ts
import { existsSync as existsSync9, readFileSync as readFileSync7 } from "node:fs";
import { chmod as chmod2, copyFile as copyFile5, cp as cp4, mkdir as mkdir6, readFile as readFile6, rm as rm5, writeFile as writeFile5 } from "node:fs/promises";
import { join as join13 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// src/setup/constants.ts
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
var ASR_CLI_NAME = process.platform === "win32" ? "audiocpp_cli.exe" : "audiocpp_cli";
var AUDIOCPP_VERSION = "v0.9.6";
var AUDIOCPP_ASSET = process.platform === "win32" ? "windows-x64-vulkan.zip" : "ubuntu-x64-vulkan-portable.tar.gz";
var AUDIOCPP_MIRROR = "https://modelscope.cn/api/v1/models/xiaomanla2026/xiaoman-sing-app/repo?Revision=master&FilePath=";
var AUDIOCPP_MIRROR_INTL = "https://modelscope.ai/api/v1/models/xiaomanla2026/xiaoman-sing-app/repo?Revision=master&FilePath=";
var AUDIOCPP_PATH = `third-party/audio.cpp/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`;
var AUDIOCPP_URLS = [
  AUDIOCPP_MIRROR + encodeURIComponent(AUDIOCPP_PATH),
  AUDIOCPP_MIRROR_INTL + encodeURIComponent(AUDIOCPP_PATH),
  `https://ghfast.top/https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
  `https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`,
  `https://gh-proxy.com/https://github.com/0xShug0/audio.cpp/releases/download/${AUDIOCPP_VERSION}/audio-${AUDIOCPP_VERSION}-bin-${AUDIOCPP_ASSET}`
];
var AUDIOCPP_SHA256 = process.platform === "win32" ? "94c6e1df6d98176eb5f0e3ad6c16e419f548bce3c65ccd8da97abf4c3966a7aa" : "9effac5d30a24b86a5de9a9ec37a5b2db77695590cb96ae5e6a580f5588be361";
var AUDIOCPP_SIZE = process.platform === "win32" ? 87148788 : 93520711;
var ASR_MODELS = [
  {
    name: "qwen3-asr-1.7b-q8_0.gguf",
    size: 2473017600,
    sha256: "3bc2462eca3a3a8f56abcd860d0943ffdc0546547dde55a9d08589607d6f3936",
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
    sha256: "d37d7be5f34ee71a495fe7f391267f1cab88e91b7b7b257df07061eecdea936e",
    urls: [
      "https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf",
      "https://modelscope.ai/models/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf",
      "https://hf-mirror.com/audio-cpp/audio.cpp-gguf/resolve/main/Qwen3-ForcedAligner-0.6B-GGUF/qwen3-forced-aligner-0.6b-q8_0.gguf"
    ]
  }
];
var DDSP_SRC_URLS = [
  "https://gh-proxy.com/https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip",
  "https://ghfast.top/https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip",
  "https://github.com/yxlllc/DDSP-SVC/archive/refs/heads/6.3.zip"
];
var CONTENTVEC_URLS = [
  "https://hf-mirror.com/lengyue233/content-vec-best/resolve/main/pytorch_model.bin",
  "https://huggingface.co/lengyue233/content-vec-best/resolve/main/pytorch_model.bin"
];
var NSF_URLS = [
  "https://gh-proxy.com/https://github.com/openvpi/vocoders/releases/download/pc-nsf-hifigan-44.1k-hop512-128bin-2025.02/pc_nsf_hifigan_44.1k_hop512_128bin_2025.02.zip",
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
var CONTENTVEC_SIZE = 378342945;
var CONTENTVEC_SHA256 = "d8dd400e054ddf4e6be75dab5a2549db748cc99e756a097c496c099f65a4854e";
var DDSP_VOCODER_SIZE = 19228;
var DDSP_VOCODER_SHA256 = "d213291f1a97c9f3f9cbe1fb7a6b30426f1f78b06653257c6f9930784d526c72";
var NSF_MODEL_SIZE = 56663267;
var NSF_MODEL_SHA256 = "d6dd28909d2a1a2dcf74b3e3aa0b82b48695b87979fdf41561940aeecd85c67f";
var VOICE_MODEL_SIZE = 1037295771;
var VOICE_MODEL_SHA256 = "98dc105b0f25c259546b0db2bf68f7b6d490109414da843860eaf83a4586f046";
var VOICE_CONFIG_SIZE = 1178;
var VOICE_CONFIG_SHA256 = "1ee17c37223ddc54d339a53f3604f0f35bb023093e1f2930660d90982868c697";
var RMVPE_MIRROR = "https://modelscope.cn/api/v1/models/xiaomanla2026/xiaoman-sing-app/repo?Revision=master&FilePath=";
var RMVPE_URLS = [
  RMVPE_MIRROR + encodeURIComponent("third-party/rmvpe/rmvpe-230917.pt")
];
var RMVPE_ZIP_URLS = [
  "https://github.com/yxlllc/RMVPE/releases/download/230917/rmvpe.zip",
  "https://ghfast.top/https://github.com/yxlllc/RMVPE/releases/download/230917/rmvpe.zip",
  "https://gh-proxy.com/https://github.com/yxlllc/RMVPE/releases/download/230917/rmvpe.zip"
];
var RMVPE_SIZE = 368492925;
var RMVPE_SHA256 = "19dc1809cf4cdb0a18db93441816bc327e14e5644b72eeaae5220560c6736fe2";
var SEP_MODELS = [
  {
    // 2026-12-17: 推荐配方改回 Logic 六轨，六轨权重必须由一键准备下载（之前 SEP_MODELS 漏了它，干净目录会一直缺 logic_roformer.pt）
    name: "logic_roformer.pt",
    size: 699446752,
    sha256: "57c4a987b7e99b4d313018eabf7a8b7b585bfbb64e809657a7e94faede62333a",
    urls: [
      "https://hf-mirror.com/ChenTechnology/logic_bsroformer/resolve/main/logic_roformer.pt",
      "https://huggingface.co/ChenTechnology/logic_bsroformer/resolve/main/logic_roformer.pt"
    ]
  },
  {
    name: "dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt",
    size: 913107578,
    sha256: "9262877b87e9ebb0fb808a456b0a411fa677f5df31c8383c1254af531c078970",
    urls: [
      "https://hf-mirror.com/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt",
      "https://huggingface.co/anvuew/dereverb_mel_band_roformer/resolve/main/dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt"
    ]
  },
  {
    name: "MelBandRoformer.ckpt",
    size: 913106900,
    sha256: "87201f4d31afb5bc79993230fc49446918425574db48c01c405e44f365c7559e",
    urls: [
      "https://hf-mirror.com/KimberleyJSN/melbandroformer/resolve/main/MelBandRoformer.ckpt",
      "https://huggingface.co/KimberleyJSN/melbandroformer/resolve/main/MelBandRoformer.ckpt"
    ]
  },
  {
    name: "config_vocals_mel_band_roformer_kj.yaml",
    size: 1721,
    sha256: "f63f38eb1e6e40a7db0dade714a5ae257555dd8748f4e774eae8679275a81926",
    urls: [
      "https://gh-proxy.com/https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml",
      "https://ghfast.top/https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml",
      "https://raw.githubusercontent.com/ZFTurbo/Music-Source-Separation-Training/main/configs/KimberleyJensen/config_vocals_mel_band_roformer_kj.yaml"
    ]
  },
  {
    name: "mel_band_roformer_karaoke_becruily.ckpt",
    size: 1719139254,
    sha256: "d3aa262ac01df870b9fc033e9c7b6cad33fe04fc9c148b6c40841326a515a0e0",
    urls: [
      "https://hf-mirror.com/becruily/mel-band-roformer-karaoke/resolve/main/mel_band_roformer_karaoke_becruily.ckpt",
      "https://huggingface.co/becruily/mel-band-roformer-karaoke/resolve/main/mel_band_roformer_karaoke_becruily.ckpt"
    ]
  },
  {
    name: "config_karaoke_becruily.yaml",
    size: 1724,
    sha256: "cd37b0dcc285fc22d88090415722ac7127ee1d9ea2f3346c3b8d8fcc61e0c74b",
    urls: [
      "https://hf-mirror.com/becruily/mel-band-roformer-karaoke/resolve/main/config_karaoke_becruily.yaml",
      "https://huggingface.co/becruily/mel-band-roformer-karaoke/resolve/main/config_karaoke_becruily.yaml"
    ]
  }
];

// src/setup/runtime.ts
import { spawn as spawn6 } from "node:child_process";
import { createReadStream as createReadStream2, createWriteStream as createWriteStream3, existsSync as existsSync5, openSync as openSync2, readSync, closeSync as closeSync2, readFileSync as readFileSync4, statSync as statSync2 } from "node:fs";
import { readFile as readFile5, readdir as readdir3, rename as rename2, rm as rm2, unlink as unlink2 } from "node:fs/promises";
import { join as join9 } from "node:path";
import { inflateRawSync } from "node:zlib";
import { createHash as createHash3 } from "node:crypto";
function verifyFile(p, size, sha2562) {
  if (!existsSync5(p) || statSync2(p).size !== size) return false;
  if (!sha2562) return true;
  const h = createHash3("sha256");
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
  return new Promise((resolve6, reject) => {
    const child = spawn6(cmd, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.setEncoding("utf8").on("data", (c) => {
      out = (out + c).slice(-2e4);
    });
    child.stderr.setEncoding("utf8").on("data", (c) => {
      err = (err + c).slice(-4e3);
    });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve6(out) : reject(new Error(`${cmd.split(/[\\/]/).pop()} \u5931\u8D25\uFF08${code}\uFF09\uFF1A${(err || out).trim().split("\n").slice(-6).join(" / ")}`)));
  });
}
async function downloadAny(urls, dest) {
  if (urls.length > 1) {
    try {
      if (await chunkedDownload(urls, dest)) return;
    } catch {
    }
  }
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
async function downloadVerified(urls, dest, expect) {
  const label = expect.name || dest.split(/[\\/]/).pop() || dest;
  const check = () => {
    let st;
    try {
      st = statSync2(dest);
    } catch {
      return "\u6587\u4EF6\u6CA1\u5199\u51FA\u6765";
    }
    if (expect.size !== void 0 && st.size !== expect.size) return `\u5927\u5C0F\u4E0D\u5BF9\uFF08\u4E0B\u5230 ${st.size} \u5B57\u8282\uFF0C\u5E94\u4E3A ${expect.size} \u5B57\u8282\uFF09`;
    if (expect.sha256) {
      let got = "";
      try {
        got = createHash3("sha256").update(readFileSync4(dest)).digest("hex");
      } catch (e) {
        return "\u8BFB\u4E0D\u51FA\u6587\u4EF6\uFF1A" + String(e?.message || e).slice(0, 60);
      }
      if (got !== expect.sha256) return `SHA-256 \u6821\u9A8C\u4E0D\u5BF9\uFF08\u4E0B\u5230 ${got.slice(0, 12)}\u2026\uFF0C\u5E94\u4E3A ${expect.sha256.slice(0, 12)}\u2026\uFF09`;
    }
    return null;
  };
  let lastErr = "";
  for (const u of urls) {
    try {
      await rm2(dest, { force: true }).catch(() => "");
      await downloadAny([u], dest);
      const bad = check();
      if (!bad) return;
      lastErr = bad;
      await rm2(dest, { force: true }).catch(() => "");
    } catch (e) {
      lastErr = String(e?.message || e).slice(0, 200);
      await rm2(dest, { force: true }).catch(() => "");
    }
  }
  throw new Error(`${label} \u4E0B\u8F7D/\u6821\u9A8C\u5931\u8D25\uFF1A${lastErr || "\u6240\u6709\u4E0B\u8F7D\u6E90\u90FD\u5931\u8D25\u4E86"}`);
}
async function chunkedDownload(urlOrUrls, dest) {
  const urls = (Array.isArray(urlOrUrls) ? urlOrUrls : [urlOrUrls]).filter(Boolean);
  const part = dest + ".part";
  let total = 0;
  let primary = "";
  for (const u of urls) {
    try {
      const out = await run3("curl", ["-sIL", "--connect-timeout", "8", "--max-time", "12", u], process.env);
      const m = out.match(/content-length:\s*(\d+)/i);
      if (m && Number(m[1]) > 0) {
        total = Number(m[1]);
        primary = u;
        break;
      }
    } catch {
    }
  }
  if (!(total >= 64 * 1024 * 1024)) return false;
  const MB = 1024 * 1024;
  const n = Math.min(6, Math.max(4, Math.ceil(total / (64 * MB))));
  const size = Math.ceil(total / n);
  const ordered = primary ? [primary, ...urls.filter((u) => u !== primary)] : urls;
  const chunks = [];
  const jobs = [];
  for (let i = 0; i < n; i++) {
    const a = i * size;
    const b = Math.min(total - 1, (i + 1) * size - 1);
    const f = part + "." + i;
    chunks.push(f);
    jobs.push(new Promise((resolve6) => {
      const others = urls.filter((u) => u !== primary);
      const finalUrls = [];
      if (primary) finalUrls.push(primary);
      for (let k = 0; k < others.length; k++) finalUrls.push(others[(i + k) % others.length]);
      if (!finalUrls.length) for (let k = 0; k < urls.length; k++) finalUrls.push(urls[(i + k) % urls.length]);
      let idx = 0;
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        resolve6(ok);
      };
      const next = () => {
        if (idx >= finalUrls.length) {
          finish(false);
          return;
        }
        const u = finalUrls[idx++];
        let ch;
        try {
          ch = spawn6("curl", [
            "-L",
            "--fail",
            "--connect-timeout",
            "12",
            "--speed-limit",
            "262144",
            "--speed-time",
            "10",
            // 低于 256KB/s 持续 10 秒就放弃这个镜像
            "-s",
            "-r",
            a + "-" + b,
            "-o",
            f,
            u
          ], { windowsHide: true, stdio: "ignore" });
        } catch {
          next();
          return;
        }
        ch.on("error", () => next());
        ch.on("close", (code) => {
          if (code === 0) finish(true);
          else next();
        });
      };
      next();
    }));
  }
  const oks = await Promise.all(jobs);
  if (!oks.every(Boolean)) {
    await Promise.all(chunks.map((f) => rm2(f, { force: true }).catch(() => "")));
    return false;
  }
  const stitched = await new Promise((resolve6) => {
    const out = createWriteStream3(part);
    let i = 0;
    const next = () => {
      if (i >= chunks.length) {
        out.end(() => resolve6(true));
        return;
      }
      const rs = createReadStream2(chunks[i++]);
      rs.on("error", () => resolve6(false));
      rs.pipe(out, { end: false });
      rs.on("end", next);
    };
    out.on("error", () => resolve6(false));
    next();
  });
  await Promise.all(chunks.map((f) => rm2(f, { force: true }).catch(() => "")));
  if (!stitched || !existsSync5(part) || statSync2(part).size !== total) {
    await rm2(part, { force: true }).catch(() => "");
    return false;
  }
  await rename2(part, dest);
  return true;
}
async function downloadTo(url, dest) {
  if (await chunkedDownload(url, dest)) return;
  const part = dest + ".part";
  const ok = await new Promise((resolve6) => {
    let p;
    try {
      p = spawn6(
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
      resolve6(false);
      return;
    }
    p.on("error", () => resolve6(false));
    p.on("close", (code) => resolve6(code === 0));
  });
  if (ok && existsSync5(part) && statSync2(part).size > 0) {
    await rename2(part, dest);
    return;
  }
  await rm2(part, { force: true }).catch(() => "");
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

// src/setup/bridge.ts
import { openSync as openSync3, closeSync as closeSync3, existsSync as existsSync6, readFileSync as readFileSync5 } from "node:fs";
import { spawn as spawn7, spawnSync as spawnSync2 } from "node:child_process";
import { copyFile as copyFile3, cp as cp2, link as link3, mkdir as mkdir4, readdir as readdir4, rename as rename3, rm as rm3, stat as stat4, unlink as unlink3 } from "node:fs/promises";
import { createHash as createHash4 } from "node:crypto";
import { dirname as dirname3, join as join10 } from "node:path";
async function installBridgeCtx(ctx, start = true) {
  const { home, python, resolvedSvcUrl, pitchEngine, bridgeSrcDir, ddsp63ServerPath, preprocessOnePath, ddspServerPath, pitchAssetsDir } = ctx;
  const health = async () => {
    try {
      const base = resolvedSvcUrl();
      const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2e3) });
      return await r.json();
    } catch {
      return null;
    }
  };
  const dst = join10(home, "bridge");
  const svcDir = join10(home, "svc");
  if (existsSync6(svcDir)) {
    const srv63 = ddsp63ServerPath;
    if (existsSync6(srv63)) await copyFile3(srv63, join10(svcDir, "ddsp63_server.py")).catch(() => "");
    const f0Srv = join10(dirname3(srv63), "f0_server.py");
    if (existsSync6(f0Srv)) await copyFile3(f0Srv, join10(svcDir, "f0_server.py")).catch(() => "");
    const pitchAssets = pitchAssetsDir;
    if (existsSync6(pitchAssets)) await cp2(pitchAssets, join10(svcDir, "pitch"), { recursive: true, force: true }).catch(() => "");
  }
  const mine = existsSync6(join10(dst, "server.mjs"));
  const alive = await health();
  const rightHome = !!alive?.home && alive.home === dst;
  const src = bridgeSrcDir;
  if (!existsSync6(join10(src, "server.mjs"))) {
    return { detail: "\u63D2\u4EF6\u5305\u91CC\u6CA1\u6709 bridge/\uFF0C\u8DF3\u8FC7\uFF08\u4E0D\u5F71\u54CD\u5B66\u6B4C\uFF0C\u4F1A\u7528\u539F\u58F0\uFF09", state: "skipped" };
  }
  await mkdir4(dst, { recursive: true });
  let changed = false;
  for (const f of ["server.mjs", "ddsp63_server.py", "f0_server.py", "dsvc_server.py", "README.md"]) {
    if (!existsSync6(join10(src, f))) continue;
    const want = readFileSync5(join10(src, f));
    let old = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        old = existsSync6(join10(dst, f)) ? readFileSync5(join10(dst, f)) : null;
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 80));
      }
    }
    if (old && old.equals(want)) continue;
    changed = true;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        await copyFile3(join10(src, f), join10(dst, f));
        break;
      } catch (e) {
        if (attempt === 7) throw e;
        await new Promise((r) => setTimeout(r, 80));
      }
    }
  }
  if (alive && mine && rightHome && changed && alive.bridgePid) {
    try {
      const tokenPath = join10(dst, "token");
      const tok = existsSync6(tokenPath) ? readFileSync5(tokenPath, "utf8").trim() : "";
      await fetch(`${resolvedSvcUrl()}/stop-engine`, { headers: tok ? { "x-svc-token": tok } : {}, signal: AbortSignal.timeout(4e3) }).catch(() => void 0);
      process.kill(alive.bridgePid);
    } catch {
    }
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const h = await health();
      if (!h || h.home !== dst) break;
    }
  }
  if (alive && mine && rightHome && !!alive.bridgePid && alive.bridgeVersion === 4 && !changed) {
    const pids = Array.isArray(alive.parentPids) && alive.parentPids.length ? alive.parentPids : [alive.parentPid || 0];
    if (start && !pids.includes(process.pid)) {
      try {
        const tokPath = join10(dst, "token");
        const tok = existsSync6(tokPath) ? readFileSync5(tokPath, "utf8").trim() : "";
        await fetch(`${resolvedSvcUrl()}/adopt`, { method: "POST", headers: { "content-type": "application/json", ...tok ? { "x-svc-token": tok } : {} }, body: JSON.stringify({ pid: process.pid }), signal: AbortSignal.timeout(2500) });
      } catch {
      }
    }
    return alive.ready ? `\u6865\u5DF2\u7ECF\u5728\u8DD1\uFF08\u6362\u58F0\u5F15\u64CE ${alive.engine || "\u5C31\u7EEA"}\uFF09` : start ? "\u6865\u5DF2\u7ECF\u5728\u8DD1\uFF08\u5F15\u64CE\u7A7A\u95F2\uFF0C\u6362\u58F0\u65F6\u81EA\u5DF1\u8D77\uFF09" : "\u6362\u58F0\u6865\u6587\u4EF6\u5C31\u4F4D\uFF08\u5B66\u6B4C/\u4FEE\u97F3\u91CD\u5531\u65F6\u624D\u542F\u52A8\uFF09";
  }
  if (!start) {
    if (alive && mine && rightHome && alive.bridgeVersion !== 4 && alive.bridgePid) {
      try {
        process.kill(alive.bridgePid);
      } catch {
      }
    }
    return "\u6362\u58F0\u6865\u6587\u4EF6\u5C31\u4F4D\uFF08\u5B66\u6B4C/\u4FEE\u97F3\u91CD\u5531\u65F6\u624D\u542F\u52A8\uFF09";
  }
  const bin = ["node", "node.exe"].find((c) => spawnSync2(c, ["-v"], { windowsHide: true }).status === 0);
  if (!bin) return { detail: "\u6CA1\u627E\u5230 Node.js\uFF0C\u6865\u6CA1\u8D77\uFF08\u53EF\u4EE5\u5728\u8BBE\u7F6E\u91CC\u586B\u4F60\u81EA\u5DF1\u7684\u6362\u58F0\u670D\u52A1\u5730\u5740\uFF09", state: "skipped" };
  const log = openSync3(join10(home, "bridge.log"), "a");
  let closeLog = true;
  try {
    const port = (() => {
      try {
        return new URL(resolvedSvcUrl()).port || "9881";
      } catch {
        return "9881";
      }
    })();
    const ownEngine = existsSync6(join10(home, "svc", "ddsp63_server.py"));
    spawn7(bin, [join10(dst, "server.mjs")], {
      detached: true,
      stdio: ["ignore", log, log],
      windowsHide: true,
      env: {
        ...process.env,
        SVC_HOME: dst,
        ...ownEngine ? { DSVC_HOME: join10(home, "svc"), DSVC_PY: python } : {},
        DSVC_PITCH: pitchEngine?.() ?? "rmvpe",
        // bundled pitch extractors (Pitchy-Sing ONNX model + its Python code) live next to the plugin
        DSVC_PITCH_ASSETS: pitchAssetsDir,
        DSH_BRIDGE_PARENT_PID: String(process.pid),
        PORT: port
      }
    }).unref();
    closeSync3(log);
    closeLog = false;
  } catch (e) {
    return { detail: `\u6865\u8D77\u4E0D\u6765\uFF1A${e.message}`, state: "skipped" };
  } finally {
    if (closeLog) {
      try {
        closeSync3(log);
      } catch {
      }
    }
  }
  let up = null;
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const h = await health();
    if (h && h.home === dst) {
      up = h;
      break;
    }
  }
  if (!up) return { detail: "\u6865\u6CA1\u8D77\u6765\uFF08\u770B\u6570\u636E\u76EE\u5F55\u91CC\u7684 bridge.log\uFF09", state: "skipped" };
  const upPids = Array.isArray(up.parentPids) ? up.parentPids : [up.parentPid || 0];
  if (!upPids.includes(process.pid)) {
    try {
      const tokPath = join10(dst, "token");
      const tok = existsSync6(tokPath) ? readFileSync5(tokPath, "utf8").trim() : "";
      await fetch(`${resolvedSvcUrl()}/adopt`, { method: "POST", headers: { "content-type": "application/json", ...tok ? { "x-svc-token": tok } : {} }, body: JSON.stringify({ pid: process.pid }), signal: AbortSignal.timeout(2500) });
    } catch {
    }
  }
  return up.ready ? `\u6865\u8D77\u597D\u4E86\uFF08\u6362\u58F0\u5F15\u64CE ${up.engine || "\u5C31\u7EEA"}\uFF09` : "\u6865\u8D77\u597D\u4E86\uFF0C\u4F46\u6362\u58F0\u5F15\u64CE\u6CA1\u914D\uFF08\u60F3\u6362\u6210\u4F60\u5531\u7684\u97F3\u8272\u5F97\u6709\u81EA\u5DF1\u7684 Diffusion-SVC \u73AF\u5883\uFF0C\u89C1\u6587\u6863\uFF09";
}
async function installSvcCtx(ctx) {
  const { home, python, uv, bridgeDir, ddsp63ServerPath, preprocessOnePath, ddspServerPath, pitchAssetsDir } = ctx;
  const dir = join10(home, "svc");
  const unzip = async (zip, to) => {
    await mkdir4(to, { recursive: true });
    if (process.platform === "win32") {
      await run3("powershell", ["-NoProfile", "-Command", "Expand-Archive -LiteralPath $env:XM_ZIP -DestinationPath $env:XM_DST -Force"], { ...process.env, XM_ZIP: zip, XM_DST: to });
    } else {
      await run3("unzip", ["-o", "-q", zip, "-d", to], process.env);
    }
  };
  const findFile = async (root, name2) => {
    for (const e of await readdir4(root, { withFileTypes: true })) {
      const p = join10(root, e.name);
      if (e.isDirectory()) {
        const hit = await findFile(p, name2);
        if (hit) return hit;
      } else if (e.name === name2) return p;
    }
    return "";
  };
  const ensureRmvpe = async () => {
    const rp = join10(dir, "pretrain", "rmvpe", "model.pt");
    const good = async () => {
      try {
        const st = await stat4(rp);
        if (st.size !== RMVPE_SIZE) return false;
        return createHash4("sha256").update(readFileSync5(rp)).digest("hex") === RMVPE_SHA256;
      } catch {
        return false;
      }
    };
    if (await good()) return;
    await rm3(rp, { force: true }).catch(() => "");
    await mkdir4(join10(dir, "pretrain", "rmvpe"), { recursive: true });
    let lastErr = null;
    for (const u of RMVPE_URLS) {
      try {
        await rm3(rp, { force: true }).catch(() => "");
        await downloadAny([u], rp);
        if (await good()) return;
        lastErr = new Error("RMVPE \u4E0B\u8F7D\u5B8C\u6210\u4F46\u5927\u5C0F/sha256 \u4E0D\u5BF9");
      } catch (e) {
        lastErr = e;
      }
    }
    for (const zu of RMVPE_ZIP_URLS) {
      const z = join10(home, "rmvpe-230917.zip");
      const ntmp = join10(home, "_rmvpe_unzip");
      try {
        await rm3(z, { force: true }).catch(() => "");
        await rm3(ntmp, { recursive: true, force: true }).catch(() => "");
        await downloadTo(zu, z);
        await unzip(z, ntmp);
        const hit = await findFile(ntmp, "model.pt");
        if (hit) {
          await rm3(rp, { force: true }).catch(() => "");
          await copyFile3(hit, rp);
        }
        await rm3(ntmp, { recursive: true, force: true }).catch(() => "");
        await rm3(z, { force: true }).catch(() => "");
        if (await good()) return;
        lastErr = new Error("\u5B98\u65B9 rmvpe.zip \u89E3\u51FA\u7684 model.pt \u5927\u5C0F/sha256 \u4E0D\u5BF9");
      } catch (e) {
        lastErr = e;
      }
    }
    await rm3(rp, { force: true }).catch(() => "");
    throw new Error("RMVPE \u97F3\u9AD8\u6A21\u578B\u4E0B\u8F7D/\u6821\u9A8C\u4E0D\u901A\u8FC7\uFF1A" + String(lastErr?.message || lastErr || "\u672A\u77E5\u9519\u8BEF").slice(0, 160));
  };
  const depsOk = await run3(
    python,
    ["-c", "import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml"],
    { ...process.env, cwd: dir }
  ).then(() => true, () => false);
  if (existsSync6(join10(dir, "ddsp", "vocoder.py")) && depsOk) {
    const one = preprocessOnePath;
    if (existsSync6(one) && !existsSync6(join10(dir, "preprocess_one.py"))) await copyFile3(one, join10(dir, "preprocess_one.py")).catch(() => "");
    const srv63 = ddsp63ServerPath;
    if (existsSync6(srv63)) await copyFile3(srv63, join10(dir, "ddsp63_server.py")).catch(() => "");
    const f0Srv = join10(dirname3(srv63), "f0_server.py");
    if (existsSync6(f0Srv)) await copyFile3(f0Srv, join10(dir, "f0_server.py")).catch(() => "");
    await ensureRmvpe();
    return `\u6362\u58F0\u5F15\u64CE\u6E90\u7801\u5DF2\u7ECF\u5728\uFF08${dir}\uFF09\uFF0C\u6A21\u578B\u8981\u4F60\u81EA\u5DF1\u8BAD`;
  }
  try {
    await mkdir4(dir, { recursive: true });
    const srcZip = join10(home, "ddsp-svc-63.zip");
    const tmp = join10(home, "_svc_unzip");
    await rm3(tmp, { recursive: true, force: true });
    await downloadAny(DDSP_SRC_URLS, srcZip);
    await unzip(srcZip, tmp);
    const inner = (await readdir4(tmp)).find((n) => existsSync6(join10(tmp, n, "ddsp", "vocoder.py")));
    if (!inner) throw new Error("\u6E90\u7801\u5305\u91CC\u6CA1\u627E\u5230 ddsp/vocoder.py");
    await cp2(join10(tmp, inner), dir, { recursive: true });
    await rm3(tmp, { recursive: true, force: true });
    if (!verifyFile(join10(dir, "ddsp", "vocoder.py"), DDSP_VOCODER_SIZE, DDSP_VOCODER_SHA256)) {
      await unlink3(srcZip).catch(() => "");
      throw new Error("DDSP-SVC \u6E90\u7801\u6821\u9A8C\u5931\u8D25\uFF08ddsp/vocoder.py \u5927\u5C0F\u6216 SHA-256 \u4E0D\u5BF9\uFF09");
    }
    const srv63 = ddsp63ServerPath;
    if (existsSync6(srv63)) await copyFile3(srv63, join10(dir, "ddsp63_server.py")).catch(() => "");
    const f0Srv = join10(dirname3(srv63), "f0_server.py");
    if (existsSync6(f0Srv)) await copyFile3(f0Srv, join10(dir, "f0_server.py")).catch(() => "");
    await unlink3(srcZip).catch(() => "");
    const pre = join10(dir, "pretrain");
    await mkdir4(join10(pre, "contentvec"), { recursive: true });
    const cv = join10(pre, "contentvec", "pytorch_model.bin");
    if (!verifyFile(cv, CONTENTVEC_SIZE, CONTENTVEC_SHA256)) {
      await downloadVerified(CONTENTVEC_URLS, cv, { name: "ContentVec \u8BED\u97F3\u7F16\u7801\u5668", size: CONTENTVEC_SIZE, sha256: CONTENTVEC_SHA256 });
    }
    const cvAlias = join10(pre, "contentvec", "checkpoint_best_legacy_500.pt");
    if (existsSync6(cv) && !existsSync6(cvAlias)) {
      try {
        await link3(cv, cvAlias);
      } catch {
        await copyFile3(cv, cvAlias).catch(() => "");
      }
    }
    await ensureRmvpe();
    {
      const nsfModel = join10(pre, "nsf_hifigan", "model");
      if (!verifyFile(nsfModel, NSF_MODEL_SIZE, NSF_MODEL_SHA256)) {
        await rm3(join10(pre, "nsf_hifigan"), { recursive: true, force: true }).catch(() => "");
        const z = join10(home, "nsf_hifigan.zip");
        await downloadAny(NSF_URLS, z);
        const ntmp = join10(home, "_nsf_unzip");
        await rm3(ntmp, { recursive: true, force: true });
        await unzip(z, ntmp);
        const ndir = (await readdir4(ntmp)).find((n) => existsSync6(join10(ntmp, n, "model.ckpt")));
        if (ndir) {
          await mkdir4(join10(pre, "nsf_hifigan"), { recursive: true });
          await cp2(join10(ntmp, ndir), join10(pre, "nsf_hifigan"), { recursive: true });
          await rename3(join10(pre, "nsf_hifigan", "model.ckpt"), join10(pre, "nsf_hifigan", "model"));
        }
        await rm3(ntmp, { recursive: true, force: true });
        await unlink3(z).catch(() => "");
        if (!verifyFile(nsfModel, NSF_MODEL_SIZE, NSF_MODEL_SHA256)) throw new Error("NSF-HiFiGAN \u89E3\u7801\u5668\u6821\u9A8C\u5931\u8D25\uFF08\u5927\u5C0F\u6216 SHA-256 \u4E0D\u5BF9\uFF09");
      }
    }
    const srv = ddspServerPath;
    if (existsSync6(srv)) await copyFile3(srv, join10(dir, "ddsp_server.py"));
    const one = preprocessOnePath;
    if (existsSync6(one)) await copyFile3(one, join10(dir, "preprocess_one.py"));
    const env = process.env;
    const probe = await run3(python, ["-c", "import fastapi, uvicorn, multipart, torchcrepe, torchfcpe, pyworld, parselmouth, soundfile, resampy, sklearn, transformers, yaml, yt_dlp, natsort"], env).then(() => true, () => false);
    if (!probe) {
      await run3(uv, ["pip", "install", "--python", python, "fastapi", "uvicorn", "python-multipart", "torchcrepe", "torchfcpe", "pyworld", "praat-parselmouth", "soundfile", "resampy", "scikit-learn", "transformers", "PyYAML", "yt-dlp", "natsort", "--index-url", TSINGHUA], env);
    }
    await run3(python, ["-c", "import ddsp.vocoder, reflow.vocoder"], { ...env, cwd: dir, PYTHONPATH: dir });
    return `DDSP-SVC 6.3 \u5F15\u64CE\uFF08${dir}\uFF09\uFF1A\u6E90\u7801 + \u5B98\u65B9\u9884\u8BAD\u7EC3 + \u6211\u4EEC\u7684 ddsp_server.py\uFF1B\u97F3\u8272\u6A21\u578B\u8981\u4F60\u81EA\u5DF1\u8BAD`;
  } catch (err) {
    return { state: "skipped", detail: `\u6CA1\u88C5\u6210\uFF1A${err.message.slice(-220)}\uFF08\u4E0D\u5F71\u54CD\u5B66\u6B4C\uFF0C\u53EA\u662F\u6CA1\u6362\u6210\u4F60\u5531\u7684\u97F3\u8272\uFF09` };
  }
}

// src/setup/uvr6.ts
import { existsSync as existsSync7 } from "node:fs";
import { join as join11 } from "node:path";
async function ensurePitchBackendCtx(ctx, name2) {
  const needs = {
    swiftf0: [{ mod: "swift_f0", pkg: "swift-f0" }],
    pesto: [{ mod: "pesto", pkg: "pesto-pitch" }],
    "pitchy-sing": [{ mod: "onnxruntime", pkg: "onnxruntime" }],
    // 三裁判 F0：SwiftF0 + Pitchy-Sing + PESTO；模型文件由货架的 pitchy-sing 条目下载
    judge: [{ mod: "swift_f0", pkg: "swift-f0" }, { mod: "pesto", pkg: "pesto-pitch" }, { mod: "onnxruntime", pkg: "onnxruntime" }]
  };
  const list = needs[name2] ?? [];
  if (!list.length) return;
  const env = { ...process.env, cwd: join11(ctx.home, "svc") };
  const missing = [];
  for (const it of list) {
    const has = await run3(ctx.python, ["-c", `import ${it.mod}`], env).then(() => true, () => false);
    if (!has) missing.push(it.pkg);
  }
  if (!missing.length) return;
  if (!existsSync7(ctx.uv) || !existsSync7(ctx.python)) throw new Error("\u6362\u58F0\u5F15\u64CE\u8FD8\u6CA1\u88C5\u597D\uFF1A\u5148\u5728\u8BBE\u7F6E\u9875\u70B9\u300C\u4E00\u952E\u51C6\u5907\u300D");
  await run3(ctx.uv, ["pip", "install", "--python", ctx.python, ...missing, "--index-url", TSINGHUA], env);
}
async function ensureUvr6RuntimeCtx(ctx) {
  const env = { ...process.env, cwd: join11(ctx.home, "svc") };
  if (!existsSync7(ctx.uv) || !existsSync7(ctx.python)) throw new Error("\u5B66\u6B4C\u73AF\u5883\u8FD8\u6CA1\u88C5\u597D\uFF1A\u5148\u5728\u8BBE\u7F6E\u9875\u70B9\u300C\u4E00\u952E\u51C6\u5907\u300D");
  const probe = await run3(ctx.python, ["-c", "import importlib.util as u, json; print(json.dumps([m for m in ['natsort','samplerate','onnx','onnx2pytorch','torchvision'] if u.find_spec(m) is None]))"], env);
  let missing = [];
  try {
    missing = JSON.parse(probe.trim().split(/\r?\n/).pop() || "[]");
  } catch {
    missing = await Promise.all(["natsort", "samplerate", "onnx", "onnx2pytorch", "torchvision"].map(async (m) => await run3(ctx.python, ["-c", `import ${m}`], env).then(() => true, () => false) ? "" : m)).then((x) => x.filter(Boolean));
  }
  const small = missing.filter((m) => m !== "torchvision");
  if (small.length) await run3(ctx.uv, ["pip", "install", "--python", ctx.python, ...small, "--index-url", TSINGHUA], env);
  if (!missing.includes("torchvision")) return;
  const gpu = await ctx.ensureGpu();
  if (gpu?.vendor === "amd") {
    const tv = `torchvision==0.25.0+${AMD_FLAVOR}`;
    const base = ["pip", "install", "--python", ctx.python, tv, `torch==${TORCH_AMD}+${AMD_FLAVOR}`, `torchaudio==${TORCH_AMD}+${AMD_FLAVOR}`];
    const chan = amdChannel(gpu.name);
    try {
      await run3(ctx.uv, [...base, "--index-url", `${AMD_MIRROR}/${chan}/`, "--extra-index-url", TSINGHUA, "--index-strategy", "unsafe-best-match"], env);
    } catch {
      await run3(ctx.uv, [...base, "--index-url", AMD_INDEX, "--extra-index-url", TSINGHUA, "--index-strategy", "unsafe-best-match"], env);
    }
  } else {
    const flavor = gpu?.vendor === "nvidia" ? Number(gpu.driver.split(".")[0]) >= 570 ? "cu128" : "cu126" : "cpu";
    await run3(ctx.uv, ["pip", "install", "--python", ctx.python, "torchvision", `torch==${TORCH}+${flavor}`, `torchaudio==${TORCH}+${flavor}`, "--index-url", `https://download.pytorch.org/whl/${flavor}`], env);
  }
}
function parseUvr6ModelList(out) {
  const list = [];
  const sections = { "VR Arc": "vr", "MDX-Net": "mdx", "Demucs": "demucs", "Apollo": "mdx" };
  let method = "";
  for (const line of out.split(/\r?\n/)) {
    const m = /^(VR Arc|MDX-Net|Demucs|Apollo)\s*\(\d+\):/.exec(line.trim());
    if (m) {
      method = sections[m[1]] || "";
      continue;
    }
    if (!method || !/^\s+\S/.test(line)) continue;
    const name2 = line.trim().replace(/\s+\[(known|needs setup)\]$/, "");
    if (name2) {
      const low = name2.toLowerCase();
      const use = /dereverb|de-?echo|reverb/.test(low) ? "dereverb" : /karaoke|kara/.test(low) ? "karaoke" : /denoise|de-noise/.test(low) ? "other" : "separate";
      list.push({ name: name2, method, use });
    }
  }
  return list;
}
async function probeUvr6RuntimeCtx(ctx) {
  if (!existsSync7(ctx.python)) return false;
  const env = { ...process.env, cwd: join11(ctx.home, "svc") };
  try {
    const probe = await run3(ctx.python, ["-c", "import importlib.util as u, json; print(json.dumps([m for m in ['natsort','samplerate','onnx','onnx2pytorch','torchvision'] if u.find_spec(m) is None]))"], env);
    const missing = JSON.parse(probe.trim().split(/\r?\n/).pop() || "[]");
    return Array.isArray(missing) && missing.length === 0;
  } catch {
    return false;
  }
}
async function listUvr6ModelsCtx(ctx, modelsDir) {
  if (!existsSync7(join11(ctx.root, "uvr6", "cli.py")) || !existsSync7(ctx.python)) return [];
  const env = { ...process.env, cwd: join11(ctx.home, "svc"), PYTHONPATH: ctx.root };
  const out = await run3(ctx.python, ["-m", "uvr6.cli", ...modelsDir ? ["--models-dir", modelsDir] : [], "list-models"], env);
  return parseUvr6ModelList(out);
}

// src/setup/installers.ts
import { chmodSync as chmodSync2, existsSync as existsSync8, readFileSync as readFileSync6, statSync as statSync3 } from "node:fs";
import { createHash as createHash5 } from "node:crypto";
import { copyFile as copyFile4, cp as cp3, link as link4, mkdir as mkdir5, readdir as readdir5, rename as rename4, rm as rm4, unlink as unlink4, writeFile as writeFile4 } from "node:fs/promises";
import { join as join12 } from "node:path";
async function installDefaultVoice(home) {
  const expDir = join12(home, "svc", "exp", "xiaoman-dsvc");
  const voiceDir = join12(home, "voices", "xiaoman-dsvc");
  const model = join12(expDir, "model.pth");
  const voiceModel = join12(voiceDir, "model.pth");
  if (existsSync8(voiceModel) && existsSync8(join12(voiceDir, "voice.json"))) return "\u9ED8\u8BA4\u97F3\u8272\u5DF2\u7ECF\u5728\uFF08\u5C0F\u6EE1\uFF09";
  try {
    await mkdir5(expDir, { recursive: true });
    await mkdir5(voiceDir, { recursive: true });
    const base = "https://modelscope.cn/api/v1/models/xiaomanla2026/xiaoman-voice/repo?Revision=master&FilePath=";
    const baseIntl = "https://modelscope.ai/api/v1/models/xiaomanla2026/xiaoman-voice/repo?Revision=master&FilePath=";
    if (!verifyFile(model, VOICE_MODEL_SIZE, VOICE_MODEL_SHA256)) {
      await downloadVerified([base + "model_3000.pt", baseIntl + "model_3000.pt"], model, { name: "\u9ED8\u8BA4\u97F3\u8272\u6A21\u578B model_3000.pt", size: VOICE_MODEL_SIZE, sha256: VOICE_MODEL_SHA256 });
    }
    const voiceCfg = join12(expDir, "config.yaml");
    if (!verifyFile(voiceCfg, VOICE_CONFIG_SIZE, VOICE_CONFIG_SHA256)) {
      await downloadVerified([base + "config.yaml", baseIntl + "config.yaml"], voiceCfg, { name: "\u9ED8\u8BA4\u97F3\u8272\u914D\u7F6E config.yaml", size: VOICE_CONFIG_SIZE, sha256: VOICE_CONFIG_SHA256 });
    }
    if (!existsSync8(voiceModel)) {
      try {
        await link4(model, voiceModel);
      } catch {
        await copyFile4(model, voiceModel);
      }
    }
    if (!existsSync8(join12(voiceDir, "voice.json"))) await writeFile4(join12(voiceDir, "voice.json"), JSON.stringify({ name: "\u5C0F\u6EE1\uFF08DDSP-SVC 6.3 \xB7 3000 \u6B65\uFF09", addedAt: Date.now() }, null, 2));
    return "\u9ED8\u8BA4\u97F3\u8272\u88C5\u597D\u4E86\uFF08\u5C0F\u6EE1\uFF09";
  } catch (e) {
    return { detail: "\u9ED8\u8BA4\u97F3\u8272\u6CA1\u4E0B\u4E0B\u6765\uFF08" + e.message + "\uFF09\uFF0C\u53EF\u4EE5\u4E4B\u540E\u5728\u300C\u5979\u7684\u58F0\u97F3\u300D\u91CC\u81EA\u5DF1\u5BFC\u5165", state: "skipped" };
  }
}
async function installOpenTune(home) {
  if (process.platform !== "win32") return { detail: "OpenTune \u53EA\u63D0\u4F9B Windows \u7248\u672C\uFF0C\u8FD9\u53F0\u673A\u5668\u8DF3\u8FC7", state: "skipped" };
  const dir = join12(home, "opentune");
  const exe = join12(dir, "OpenTune.exe");
  if (verifyFile(exe, OPENTUNE_FILES[0].size, OPENTUNE_FILES[0].sha256)) return "\u5DF2\u7ECF\u88C5\u597D\u4E86";
  await mkdir5(dir, { recursive: true });
  let done = 0;
  for (const f of OPENTUNE_FILES) {
    const dest = join12(dir, f.name);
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
var pretrainSizeOk = (path, size) => {
  try {
    return Math.abs(statSync3(path).size - size) <= 64 * 1024;
  } catch {
    return false;
  }
};
function pretrainStateFor(home) {
  const dir = join12(home, "svc", "pretrain");
  return PRETRAIN_PACKS.map((p) => ({ id: p.id, size: p.size, ready: pretrainSizeOk(join12(dir, `${p.id}.pt`), p.size) }));
}
var pretrainInflight = /* @__PURE__ */ new Map();
function installPretrain(home, id = "ddsp6.3_6x512_10x2048") {
  const key = home + "|" + id;
  const old = pretrainInflight.get(key);
  if (old) return old;
  const p = installPretrainOnce(home, id).finally(() => pretrainInflight.delete(key));
  pretrainInflight.set(key, p);
  return p;
}
async function installPretrainOnce(home, id) {
  const pack = PRETRAIN_PACKS.find((p) => p.id === id);
  if (!pack) return { detail: `\u4E0D\u8BA4\u8BC6\u7684\u5E95\u6A21\uFF1A${id}`, state: "skipped" };
  const svc = join12(home, "svc");
  if (!existsSync8(join12(svc, "ddsp", "vocoder.py"))) return { detail: "\u6362\u58F0\u5F15\u64CE\u6CA1\u88C5\uFF0C\u5E95\u6A21\u5148\u8DF3\u8FC7\uFF08\u5B66\u6B4C\u4E0D\u53D7\u5F71\u54CD\uFF09", state: "skipped" };
  const dir = join12(svc, "pretrain");
  const dest = join12(dir, `${pack.id}.pt`);
  if (pretrainSizeOk(dest, pack.size)) return `${pack.id} \u5DF2\u7ECF\u5728\u4E86`;
  const py = process.platform === "win32" ? join12(home, "engine", "venv", "Scripts", "python.exe") : join12(home, "engine", "venv", "bin", "python");
  if (!existsSync8(py)) return { detail: "\u5E95\u6A21\u8981\u5148\u88C5\u597D\u5B66\u6B4C\u73AF\u5883\uFF08PyTorch\uFF09\u518D\u88C5\uFF1B\u53EF\u4EE5\u518D\u70B9\u4E00\u6B21\u4E00\u952E\u51C6\u5907", state: "failed" };
  await rm4(dest, { force: true }).catch(() => "");
  await mkdir5(dir, { recursive: true });
  const tag = `${process.pid}-${Date.now()}`;
  const zip = join12(home, `${pack.id}.${tag}.sf_dlc`);
  const staged = dest + `.part-${tag}`;
  try {
    await downloadAny(pretrainUrls(pack.id), zip);
    const zsz = statSync3(zip).size;
    if (Math.abs(zsz - pack.size) > 64 * 1024) throw new Error(`\u5E95\u6A21\u5305\u5927\u5C0F\u4E0D\u5BF9\uFF08${zsz} / ${pack.size}\uFF09\uFF0C\u53EF\u80FD\u4E0B\u8F7D\u4E0D\u5B8C\u6574`);
    const code = 'import sys, torch; d = torch.load(sys.argv[1], map_location="cpu", weights_only=False); torch.save(d["files"]["model_0.pt"], sys.argv[2])';
    await run3(py, ["-c", code, zip, staged], process.env);
    const sz = statSync3(staged).size;
    if (Math.abs(sz - pack.size) > 64 * 1024) throw new Error(`\u5E95\u6A21\u89E3\u5305\u5927\u5C0F\u4E0D\u5BF9\uFF08${sz} / ${pack.size}\uFF09\uFF0C\u53EF\u80FD\u4E0B\u8F7D\u4E0D\u5B8C\u6574`);
    await rm4(dest, { force: true }).catch(() => "");
    await rename4(staged, dest);
    return "\u5E95\u6A21\u5C31\u4F4D\uFF08DDSP 6.3 2048\xD710\uFF0C\u7EA6 1 GB\uFF09\uFF1A\u4EE5\u540E\u8BAD\u7EC3\u4ECE\u5B83\u8D77\uFF0C\u4E0D\u4ECE\u96F6\u8BAD";
  } catch (e) {
    return { detail: `\u5E95\u6A21\u6CA1\u4E0B\u6210\u6216\u6821\u9A8C\u5931\u8D25\uFF1A${String(e.message || e).slice(-240)}`, state: "failed" };
  } finally {
    await rm4(staged, { force: true }).catch(() => "");
    await unlink4(zip).catch(() => "");
  }
}
async function installAsr(home, opts, asrPaths) {
  const dir = opts.dir?.trim() ? join12(opts.dir.trim(), "asr") : join12(home, "asr");
  const set = asrPaths?.();
  if (set && existsSync8(set.cli) && existsSync8(set.model) && existsSync8(set.aligner)) {
    return "\u8BBE\u7F6E\u91CC\u5DF2\u7ECF\u914D\u597D\u542C\u8BCD\u8DEF\u5F84\uFF0C\u4E0D\u7528\u518D\u4E0B";
  }
  const exe = join12(dir, ASR_CLI_NAME);
  const models = ASR_MODELS.map((m) => ({ ...m, to: join12(dir, m.name) }));
  const ok = existsSync8(exe) && models.every((m) => verifyFile(m.to, m.size, m.sha256));
  if (ok) return "\u542C\u8BCD\u7EC4\u4EF6\u5DF2\u7ECF\u88C5\u597D\uFF08Qwen3-ASR\uFF09";
  try {
    await mkdir5(dir, { recursive: true });
    if (!existsSync8(exe)) {
      const archive = join12(home, process.platform === "win32" ? "audiocpp.zip" : "audiocpp.tar.gz");
      await downloadAny(AUDIOCPP_URLS, archive);
      const gotSize = existsSync8(archive) ? statSync3(archive).size : 0;
      const gotSha = gotSize ? createHash5("sha256").update(readFileSync6(archive)).digest("hex") : "";
      if (gotSize !== AUDIOCPP_SIZE || gotSha !== AUDIOCPP_SHA256) {
        await rm4(archive, { force: true }).catch(() => "");
        throw new Error(`AudioCPP \u8FD0\u884C\u5305\u6821\u9A8C\u4E0D\u901A\u8FC7\uFF08\u5927\u5C0F ${gotSize} / \u671F\u671B ${AUDIOCPP_SIZE}\uFF09`);
      }
      if (process.platform === "win32") {
        await run3("powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${archive}' -DestinationPath '${dir}' -Force`], process.env);
      } else {
        await run3("tar", ["xzf", archive, "-C", dir], process.env);
        chmodSync2(exe, 493);
      }
      await unlink4(archive).catch(() => "");
      if (!existsSync8(exe)) throw new Error(`\u538B\u7F29\u5305\u91CC\u6CA1\u627E\u5230 ${ASR_CLI_NAME}`);
    }
    for (const m of models) {
      if (verifyFile(m.to, m.size, m.sha256)) continue;
      await downloadVerified(m.urls, m.to, { name: m.name, size: m.size, sha256: m.sha256 });
    }
    return "Qwen3-ASR 1.7B + ForcedAligner 0.6B + audio.cpp\uFF08\u542C\u8BCD/\u5BF9\u65F6\u95F4\u8D70 GPU\uFF09";
  } catch (err) {
    return { state: "skipped", detail: `\u6CA1\u88C5\u6210\uFF1A${err.message.slice(-200)}\uFF08\u4E0D\u5F71\u54CD\u5B66\u6B4C\uFF0C\u4F1A\u56DE\u843D whisper\uFF09` };
  }
}
async function installSep(home, engineSrc, opts = {}, sepTarget) {
  const wantWeights = opts.weights !== false;
  const picked = opts.dir?.trim();
  const userDir = sepTarget?.()?.trim() ?? "";
  const dir = picked ? join12(picked, "msst") : join12(home, "msst");
  const useUserDir = !picked && !!userDir && userDir !== dir;
  const pretrain = join12(dir, "pretrain");
  if (useUserDir && existsSync8(join12(userDir, "inference.py")) && existsSync8(join12(userDir, "pretrain"))) {
    return `\u7528\u4F60\u81EA\u5DF1\u7684 MSST \u76EE\u5F55\uFF08${userDir}\uFF09\uFF0C\u4E0D\u91CD\u590D\u88C5`;
  }
  const src = join12(engineSrc, "..", "assets", "msst");
  if (existsSync8(src)) {
    const cfgSrc = join12(src, "configs");
    const cfgDst = join12(dir, "configs");
    if (existsSync8(cfgSrc)) {
      await mkdir5(cfgDst, { recursive: true });
      for (const f of await readdir5(cfgSrc)) {
        const to = join12(cfgDst, f);
        if (!existsSync8(to)) await copyFile4(join12(cfgSrc, f), to).catch(() => "");
      }
    }
  }
  const codeOk = existsSync8(join12(dir, "inference.py")) && existsSync8(join12(dir, "utils")) && existsSync8(join12(dir, "models"));
  const modelsOk = SEP_MODELS.every(
    (m) => verifyFile(join12(pretrain, m.name), m.size, m.sha256)
  );
  if (codeOk && (!wantWeights || modelsOk)) return wantWeights ? "\u5206\u79BB\u6A21\u578B\u5DF2\u7ECF\u88C5\u597D\uFF08\u5206\u79BB + \u62C6\u4E3B\u5531 + \u53BB\u6DF7\u54CD\uFF09" : "\u5206\u79BB\u4EE3\u7801\u5DF2\u7ECF\u653E\u597D\uFF08\u6743\u91CD\u7528\u914D\u65B9\u81EA\u5E26\u7684\u5C0F\u6A21\u578B\uFF09";
  if (!existsSync8(src)) return { state: "skipped", detail: "\u63D2\u4EF6\u5305\u91CC\u6CA1\u5E26 assets/msst\uFF0C\u8FD9\u4E2A\u7248\u672C\u88C5\u4E0D\u4E86\u5206\u79BB\u6A21\u578B" };
  try {
    await mkdir5(pretrain, { recursive: true });
    if (!codeOk) await cp3(src, dir, { recursive: true, force: true });
    if (!wantWeights) return "\u5206\u79BB\u4EE3\u7801\u653E\u597D\uFF08\u5FEB\u901F/\u8F7B\u91CF\u914D\u65B9\u53EA\u4E0B\u8F7D\u5C0F\u6A21\u578B\uFF0C\u4E0D\u88C5\u516D\u8F68\u90A3 1.8 GB\uFF09";
    for (const m of SEP_MODELS) {
      const to = join12(pretrain, m.name);
      if (verifyFile(to, m.size, m.sha256)) continue;
      await downloadVerified(m.urls, to, { name: m.name, size: m.size, sha256: m.sha256 });
    }
    return "\u5206\u79BB\uFF08\u542B\u516D\u8F68\uFF09+ \u62C6\u4E3B\u5531 + \u53BB\u6DF7\u54CD\uFF08\u7EA6 4.2 GB\uFF0C\u88C5\u5728\u6570\u636E\u76EE\u5F55\uFF09";
  } catch (err) {
    return { state: "failed", detail: `\u5206\u79BB\u6A21\u578B\u6CA1\u88C5\u6210\uFF1A${err.message.slice(-200)}\uFF08\u53EF\u4EE5\u91CD\u8BD5\u4E00\u952E\u51C6\u5907\uFF09` };
  }
}

// src/setup.ts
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
    { id: "sep", name: "\u88C5\u5206\u79BB\u6A21\u578B\uFF08\u63A8\u8350\u914D\u65B9\u7EA6 4.2 GB\uFF09", state: "pending" },
    { id: "asr", name: "\u88C5\u542C\u8BCD\u7EC4\u4EF6\uFF08\u63A8\u8350\u914D\u65B9\u88C5\uFF0C\u7EA6 3.6 GB\uFF09", state: "pending" },
    { id: "svc", name: "\u88C5\u6362\u58F0\u5F15\u64CE\uFF08\u7EA6 770 MB\uFF09", state: "pending" },
    { id: "bridge", name: "\u67B6\u597D\u6362\u58F0\u6865", state: "pending" },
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
    return join13(this.root, "..");
  }
  get python() {
    return process.platform === "win32" ? join13(this.root, "venv", "Scripts", "python.exe") : join13(this.root, "venv", "bin", "python");
  }
  get codeDir() {
    return join13(this.root, "code");
  }
  /** Extra pitch extractors are fetched only when chosen: their small pip dependency is not installed during "一键准备". */
  async ensurePitchBackend(name2) {
    await ensurePitchBackendCtx({ python: this.python, uv: this.uv, home: this.home }, name2);
  }
  uvr6Ready = false;
  uvr6Probe = null;
  /** Slim UVR6 (bundled 21MB source) reuses the engine venv's Python/torch/ROCm. Its additional runtime deps are small. */
  async ensureUvr6Runtime() {
    if (this.uvr6Ready) return;
    await ensureUvr6RuntimeCtx({ python: this.python, uv: this.uv, home: this.home, ensureGpu: () => this.ensureGpu() });
    this.uvr6Ready = true;
    this.uvr6Probe = { at: Date.now(), ok: true };
    this.uvrModelsCache = null;
  }
  /** Read-only status check for UVR6's extra Python deps (cached 10s; installs nothing). */
  async uvr6RuntimeReady() {
    if (this.uvr6Ready) return true;
    if (this.uvr6Probe && Date.now() - this.uvr6Probe.at < 1e4) return this.uvr6Probe.ok;
    let ok = false;
    try {
      ok = await probeUvr6RuntimeCtx({ python: this.python, home: this.home });
    } catch {
      ok = false;
    }
    this.uvr6Probe = { at: Date.now(), ok };
    return ok;
  }
  uvrModelsCache = null;
  /** Models currently readable by UVR6's list-models (bundled source + engine venv). Cached briefly. */
  async listUvr6Models(modelsDir) {
    const key = (modelsDir || "").trim();
    if (this.uvrModelsCache && this.uvrModelsCache.key === key && Date.now() - this.uvrModelsCache.at < 1e4) return this.uvrModelsCache.list;
    const root = fileURLToPath2(new URL("../assets/uvr6", import.meta.url));
    try {
      const list = await listUvr6ModelsCtx({ python: this.python, home: this.home, root }, key);
      this.uvrModelsCache = { key, at: Date.now(), list };
      return list;
    } catch {
      return [];
    }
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
    return join13(this.root, process.platform === "win32" ? "uv.exe" : "uv");
  }
  get readyFile() {
    return join13(this.root, "ready.json");
  }
  /** whether it's installed (self-check passed once, and Python is still there) */
  async ready() {
    try {
      const info = JSON.parse(await readFile6(this.readyFile, "utf8"));
      return { ok: existsSync9(this.python) && existsSync9(join13(this.codeDir, "msst")), info };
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
      await mkdir6(this.root, { recursive: true });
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
        if (existsSync9(this.python)) return "\u5DF2\u7ECF\u6709\u4E86";
        await run3(this.uv, ["venv", join13(this.root, "venv"), "--python", "3.11"], env);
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
        if (!depsOk) await run3(this.uv, ["pip", "install", "--python", this.python, "-r", join13(this.engineSrc, "requirements.txt"), "--index-url", TSINGHUA], env);
        const ff = (await run3(this.python, ["-c", "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"], env)).trim().split(/\r?\n/).pop().trim();
        await mkdir6(join13(this.root, "bin"), { recursive: true });
        const ffTo = join13(this.root, "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
        await copyFile5(ff, ffTo);
        if (process.platform !== "win32") await chmod2(ffTo, 493);
        if (!depsOk) await run3(this.uv, ["cache", "clean"], env).catch(() => "");
        return "";
      });
      await this.step("code", async () => {
        await rm5(this.codeDir, { recursive: true, force: true });
        await cp4(this.engineSrc, this.codeDir, { recursive: true });
        return "";
      });
      await this.step("sep", () => this.installSep({ weights: opts.sep, dir: opts.dir }));
      if (opts.asr === false) this.mark("asr", "skipped", "\u5F53\u524D\u914D\u65B9\u4E0D\u7528\u542C\u8BCD\u7EC4\u4EF6");
      else await this.step("asr", () => this.installAsr({ dir: opts.dir }));
      await this.step("svc", () => this.installSvc());
      await this.step("bridge", () => this.installBridge(false));
      if (opts.pretrain === false) this.mark("pretrain", "skipped", "\u5F53\u524D\u914D\u65B9\u4E0D\u88C5\u5E95\u6A21\uFF08\u8BAD\u7EC3\u65F6\u5728\u8BAD\u7EC3\u9875\u81EA\u5DF1\u9009\u3001\u81EA\u5DF1\u4E0B\uFF09");
      else await this.step("pretrain", () => this.installPretrain());
      if (opts.opentune === false) this.mark("opentune", "skipped", "\u5F53\u524D\u914D\u65B9\u4E0D\u88C5\u4FEE\u97F3\u8F6F\u4EF6");
      else await this.step("opentune", () => this.installOpenTune());
      if (opts.defaultVoice === false) this.mark("voice", "skipped", "\u5F53\u524D\u914D\u65B9\u4E0D\u88C5\u9ED8\u8BA4\u97F3\u8272");
      else await this.step("voice", () => this.installDefaultVoice());
      await this.step("check", async () => {
        const out = await run3(this.python, ["-c", CHECK], env);
        const info = JSON.parse(out.trim().split("\n").pop());
        await writeFile5(this.readyFile, JSON.stringify({ ...info, at: Date.now() }, null, 2));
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
      UV_PYTHON_INSTALL_DIR: join13(this.root, "python"),
      UV_CACHE_DIR: join13(this.root, "uv-cache"),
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
    if (!existsSync9(join13(this.home, "bridge", "server.mjs"))) return "\u8FD8\u6CA1\u88C5\u8FC7\u6865\uFF0C\u8DF3\u8FC7";
    const r = await this.installBridge();
    return typeof r === "string" ? r : r.detail;
  }
  /** 桥的地址：设置里填了就用填的；没填就看桥自己写的 port（它可能从 9881 往后让过端口）；都没有才回到 9881 */
  resolvedSvcUrl() {
    const explicit = (this.svcUrl?.() ?? "").trim();
    if (explicit) return explicit.replace(/\/+$/, "");
    try {
      const port = readFileSync7(join13(this.home, "bridge", "port"), "utf8").trim();
      if (port) return `http://127.0.0.1:${port}`;
    } catch {
    }
    return "http://127.0.0.1:9881";
  }
  async installBridge(start = true) {
    const bridgeDir = fileURLToPath2(new URL("../bridge", import.meta.url));
    const bridgeSrcDir = fileURLToPath2(new URL("../bridge", import.meta.url));
    return installBridgeCtx({
      home: this.home,
      python: this.python,
      resolvedSvcUrl: () => this.resolvedSvcUrl(),
      pitchEngine: this.pitchEngine ? () => this.pitchEngine() : void 0,
      bridgeSrcDir,
      bridgeDir,
      ddsp63ServerPath: fileURLToPath2(new URL("../bridge/ddsp63_server.py", import.meta.url)),
      preprocessOnePath: fileURLToPath2(new URL("../bridge/preprocess_one.py", import.meta.url)),
      ddspServerPath: fileURLToPath2(new URL("../bridge/ddsp_server.py", import.meta.url)),
      pitchAssetsDir: fileURLToPath2(new URL("../assets/pitch", import.meta.url))
    }, start);
  }
  /** Voice-conversion engine: official DDSP-SVC 6.3 source + official pretrained + our ddsp_server.py.
   *  Other people's timbre models must be trained with the official flow (preprocess.py → train_reflow.py), then set DSVC_CKPT. */
  async installSvc() {
    return installSvcCtx({
      home: this.home,
      python: this.python,
      uv: this.uv,
      bridgeDir: fileURLToPath2(new URL("../bridge", import.meta.url)),
      ddsp63ServerPath: fileURLToPath2(new URL("../bridge/ddsp63_server.py", import.meta.url)),
      preprocessOnePath: fileURLToPath2(new URL("../bridge/preprocess_one.py", import.meta.url)),
      ddspServerPath: fileURLToPath2(new URL("../bridge/ddsp_server.py", import.meta.url)),
      pitchAssetsDir: fileURLToPath2(new URL("../assets/pitch", import.meta.url))
    });
  }
  /** DDSP-SVC 6.3 base model: so training fine-tunes from a model that already sings, instead of from scratch
   *  (scratch + a few minutes of audio = the noisy-tail / timbre-drift models from 2026-12-04).
   *  .sf_dlc is a zip; Windows tar (bsdtar) unpacks it. Result: <data>/svc/pretrain/ddsp63_2048x10.pt,
   *  and the trainer copies it into the experiment as model_0.pt. */
  /** installed / missing pretrain packages (the training page's picker reads this) */
  pretrainState() {
    return pretrainStateFor(this.home);
  }
  /** OpenTune 带控制接口的构建：从 ModelScope 公开仓逐文件下载到 <home>/opentune（不跑安装器） */
  /** 默认音色（小满，我们自己的模型）：从 ModelScope 下到 voices/xiaoman-dsvc，新用户不训练也能直接学歌 */
  async installDefaultVoice() {
    return installDefaultVoice(this.home);
  }
  async installOpenTune() {
    return installOpenTune(this.home);
  }
  async installPretrain(id = "ddsp6.3_6x512_10x2048") {
    return installPretrain(this.home, id);
  }
  /** Lyrics component: audio.cpp's Windows Vulkan package (works on NVIDIA/AMD/Intel, falls back to cpu with CPU only) + two Qwen ggufs.
   *  Failure doesn't affect learning (it falls back to whisper automatically), so mark it skipped and don't abort "one-click prepare". */
  async installAsr(opts = {}) {
    return installAsr(this.home, opts, this.asrPaths);
  }
  /**
   * Install separation models: copy MSST's inference code (bundled assets/msst, about 1 MB) to <data dir>/msst/,
   * and download the three weights (six-stem separation / vocal extraction / dereverb, about 1.8 GB) to <data dir>/msst/pretrain/.
   */
  async installSep(opts = {}) {
    return installSep(this.home, this.engineSrc, opts, this.sepTarget);
  }
  /** the uv installer package (wheel) is just a zip containing the uv executable */
  async installUv() {
    if (existsSync9(this.uv)) return "\u5DF2\u7ECF\u6709\u4E86";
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
    await writeFile5(this.uv, bin, { mode: 493 });
    return `uv ${last[3]}`;
  }
};

// src/voices.ts
import { copyFile as copyFile6, mkdir as mkdir7, readdir as readdir7, readFile as readFile7, rename as rename6, rm as rm6, stat as stat5, writeFile as writeFile6 } from "node:fs/promises";
import { existsSync as existsSync10 } from "node:fs";
import { createWriteStream as createWriteStream5 } from "node:fs";
import { Readable as Readable2 } from "node:stream";
import { pipeline as pipeline2 } from "node:stream/promises";
import { basename, join as join14, resolve as resolve3, sep } from "node:path";
var ID2 = /^[\w.-]{1,60}$/;
var RESERVED = /* @__PURE__ */ new Set(["train"]);
function voicePath(root, id) {
  if (!ID2.test(id) || id === "." || id === ".." || RESERVED.has(id.toLowerCase())) return null;
  const p = resolve3(root, id);
  const r = resolve3(root);
  return p.startsWith(r + sep) ? p : null;
}
function isVoiceDir(dir) {
  return existsSync10(join14(dir, "voice.json")) && existsSync10(join14(dir, "model.pth"));
}
var Voices = class {
  constructor(dir) {
    this.dir = dir;
  }
  dir;
  async list() {
    const names = await readdir7(this.dir).catch(() => []);
    const out = [];
    for (const id of names) {
      try {
        const meta = JSON.parse(await readFile7(join14(this.dir, id, "voice.json"), "utf8"));
        const model = join14(this.dir, id, "model.pth");
        const index = join14(this.dir, id, "model.index");
        if (!await stat5(model).catch(() => null)) continue;
        out.push({ id, name: meta.name ?? id, model, ...await stat5(index).catch(() => null) ? { index } : {}, indexRate: meta.indexRate, addedAt: meta.addedAt ?? 0 });
      } catch {
      }
    }
    return out.sort((a, b) => b.addedAt - a.addedAt);
  }
  async get(id) {
    if (!id) return null;
    const all = await this.list();
    return all.find((v) => v.id === id) ?? null;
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
    if (id && !isVoiceDir(dir)) throw new Error("\u53EA\u80FD\u7ED9\u5DF2\u6709\u97F3\u8272\u8865\u4F20\u6587\u4EF6");
    await mkdir7(dir, { recursive: true });
    const dest = join14(dir, kind === "model" ? "model.pth" : "model.index");
    const tmp = dest + `.part-${process.pid}-${Date.now()}`;
    await writeFile6(tmp, bytes);
    await rename6(tmp, dest);
    const metaFile = join14(dir, "voice.json");
    const meta = await readFile7(metaFile, "utf8").then(JSON.parse).catch(() => ({ name: name2.replace(/\.(pth|index)$/i, ""), addedAt: Date.now() }));
    await writeFile6(metaFile, JSON.stringify(meta, null, 2));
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
    if (id && !isVoiceDir(dir)) throw new Error("\u53EA\u80FD\u7ED9\u5DF2\u6709\u97F3\u8272\u8865\u4F20\u6587\u4EF6");
    await mkdir7(dir, { recursive: true });
    const dest = join14(dir, kind === "model" ? "model.pth" : "model.index");
    const tmp = dest + `.part-${process.pid}-${Date.now()}`;
    let n = 0;
    try {
      const stream = Readable2.fromWeb(body);
      await pipeline2(stream, async function* (src) {
        for await (const chunk of src) {
          n += chunk.length;
          if (n > 2e9) throw new Error("\u6587\u4EF6\u592A\u5927\u4E86\uFF08\u97F3\u8272\u6A21\u578B\u4E00\u822C\u4E0D\u5230 1 GB\uFF09");
          yield chunk;
        }
      }, createWriteStream5(tmp));
      if (n < 1e3) throw new Error("\u6587\u4EF6\u662F\u7A7A\u7684");
      await rename6(tmp, dest);
    } catch (e) {
      await rm6(tmp, { force: true }).catch(() => void 0);
      throw e;
    }
    const metaFile = join14(dir, "voice.json");
    const meta = await readFile7(metaFile, "utf8").then(JSON.parse).catch(() => ({ name: name2.replace(/\.(pth|index)$/i, ""), addedAt: Date.now() }));
    await writeFile6(metaFile, JSON.stringify(meta, null, 2));
    return vid;
  }
  /** import from a path on the computer (.pth or .pt; bring along the same-named or only .index next to the .pth) */
  async importPath(pth, name2) {
    if (!/\.pth?$/i.test(pth)) throw new Error("\u58F0\u97F3\u6A21\u578B\u662F .pt \u6216 .pth \u6587\u4EF6");
    const vid = this.newId(name2 || basename(pth));
    const dir = join14(this.dir, vid);
    await mkdir7(dir, { recursive: true });
    const tmpModel = join14(dir, `model.pth.part-${process.pid}-${Date.now()}`);
    await copyFile6(pth, tmpModel);
    await rename6(tmpModel, join14(dir, "model.pth"));
    const folder = join14(pth, "..");
    const stem = basename(pth).replace(/\.pth?$/i, "");
    const idx = (await readdir7(folder).catch(() => [])).filter((f) => /\.index$/i.test(f));
    if (idx.length) {
      const exact = idx.find((f) => f.toLowerCase() === `${stem}.index`.toLowerCase());
      const match = exact ?? (idx.length === 1 ? idx[0] : idx.find((f) => f.toLowerCase().includes(stem.toLowerCase())));
      if (!match) throw new Error("\u8FD9\u4E2A\u76EE\u5F55\u91CC\u6709\u591A\u4E2A .index\uFF0C\u627E\u4E0D\u5230\u4E0E\u6A21\u578B\u540C\u540D\u7684\u90A3\u4E2A");
      const tmpIdx = join14(dir, `model.index.part-${process.pid}-${Date.now()}`);
      await copyFile6(join14(folder, match), tmpIdx);
      await rename6(tmpIdx, join14(dir, "model.index"));
    }
    await writeFile6(join14(dir, "voice.json"), JSON.stringify({ name: name2 || stem, addedAt: Date.now() }, null, 2));
    return vid;
  }
  async remove(id) {
    const p = voicePath(this.dir, id);
    if (!p) throw new Error("\u58F0\u97F3 id \u4E0D\u5408\u6CD5");
    if (!isVoiceDir(p)) throw new Error("\u8FD9\u4E2A\u76EE\u5F55\u4E0D\u662F\u97F3\u8272");
    await rm6(p, { recursive: true, force: true });
  }
  async rename(id, name2) {
    const p = voicePath(this.dir, id);
    if (!p) throw new Error("\u58F0\u97F3 id \u4E0D\u5408\u6CD5");
    const metaFile = join14(p, "voice.json");
    const meta = JSON.parse(await readFile7(metaFile, "utf8"));
    await writeFile6(metaFile, JSON.stringify({ ...meta, name: name2.slice(0, 40) }, null, 2));
  }
};

// src/train.ts
import { spawn as spawn8 } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { sep as pathSep } from "node:path";
import { createWriteStream as createWriteStream6, existsSync as existsSync11, mkdirSync as mkdirSync3, readdirSync as readdirSync2, readFileSync as readFileSync8, rmSync as rmSync2, statSync as statSync5, writeFileSync as writeFileSync3 } from "node:fs";
import { copyFile as copyFile7, link as link6 } from "node:fs/promises";
import { basename as basename2, join as join15, resolve as resolve4 } from "node:path";
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function collectWav(dir, out = [], depth = 0) {
  if (depth > 2 || !existsSync11(dir)) return out;
  for (const n of readdirSync2(dir)) {
    const p = join15(dir, n);
    let st;
    try {
      st = statSync5(p);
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
      const raw2 = JSON.parse(readFileSync8(join15(opts.svcDir, "train-jobs.json"), "utf8"));
      if (Array.isArray(raw2)) {
        this.jobs = raw2.map(
          (j) => j.state === "queued" || j.state === "preparing" || j.state === "training" ? { ...j, state: "failed", label: "\u4E0A\u6B21\u8BAD\u7EC3\u88AB\u6253\u65AD\u4E86" } : j
        );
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
  activeJob = null;
  cancelled = /* @__PURE__ */ new Set();
  get active() {
    return this.jobs.find((j) => j.state === "preparing" || j.state === "training");
  }
  /** start a training task. The name is used for the exp directory and also as the model name. */
  start(input) {
    const dataset = String(input.datasetDir ?? "").trim();
    if (!dataset) throw new Error("\u6CA1\u7ED9\u5E72\u58F0\u76EE\u5F55");
    if (!existsSync11(dataset)) throw new Error(`\u76EE\u5F55\u4E0D\u5B58\u5728\uFF1A${dataset}`);
    const root = String(input.outDir ?? "").trim();
    let name2 = String(input.name ?? "").trim();
    if (!name2) {
      const where = root ? resolve4(root) : join15(this.opts.svcDir, "exp");
      let n = 1;
      for (; ; ) {
        const dir = join15(where, `voice-${n}`);
        if (!existsSync11(dir)) break;
        if (!this.ckptNames(dir).length) break;
        n += 1;
      }
      name2 = `voice-${n}`;
    }
    name2 = name2.replace(/[^\w\u4e00-\u9fa5.-]+/g, "-").replace(/^\.+|\.+$/g, "");
    if (!name2 || name2 === "." || name2 === ".." || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name2)) throw new Error("\u6A21\u578B\u540D\u4E0D\u5408\u6CD5\uFF08\u4E0D\u80FD\u662F . / .. \u6216\u7CFB\u7EDF\u4FDD\u7559\u540D\uFF09");
    const baseRoot = root ? resolve4(root) : resolve4(this.opts.svcDir, "exp");
    const jobDir = resolve4(baseRoot, name2);
    if (!jobDir.startsWith(baseRoot + pathSep)) throw new Error("\u6A21\u578B\u4FDD\u5B58\u4F4D\u7F6E\u4E0D\u5408\u6CD5");
    const job = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: name2,
      dataset,
      state: "queued",
      label: "\u6392\u961F\u4E2D",
      tail: [],
      dir: jobDir,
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
      const orphanCandidate = j.label === "\u4E0A\u6B21\u8BAD\u7EC3\u88AB\u6253\u65AD\u4E86" || j.label === "\u63D2\u4EF6\u91CD\u542F\u8FC7\uFF0C\u4F46\u8BAD\u7EC3\u8FDB\u7A0B\u8FD8\u5728\u8DD1";
      if (!orphanCandidate) continue;
      let newest = 0;
      let newestPath = "";
      for (const name2 of ["train.log", "preprocess.log"]) {
        const p = join15(j.dir, name2);
        try {
          const m = statSync5(p).mtimeMs;
          if (m > newest) {
            newest = m;
            newestPath = p;
          }
        } catch {
        }
      }
      if (newest && Date.now() - newest <= 18e4) {
        j.state = newestPath.endsWith("train.log") ? "training" : "preparing";
        j.label = "\u63D2\u4EF6\u91CD\u542F\u8FC7\uFF0C\u4F46\u8BAD\u7EC3\u8FDB\u7A0B\u8FD8\u5728\u8DD1";
        try {
          j.tail = readFileSync8(newestPath, "utf8").split(/\r?\n/).filter(Boolean).slice(-12);
        } catch {
        }
      } else if (j.state === "training" || j.state === "preparing") {
        j.state = "failed";
        j.label = "\u4E0A\u6B21\u8BAD\u7EC3\u88AB\u6253\u65AD\u4E86";
        j.reason = "\u63D2\u4EF6\u91CD\u542F\u8FC7\uFF0C\u8BAD\u7EC3\u8FDB\u7A0B\u5DF2\u4E0D\u5728\u6216\u5DF2\u7ED3\u675F\uFF1B\u8981\u7EED\u8BAD\u8BF7\u91CD\u65B0\u5F00\u59CB";
      }
    }
    return { jobs: this.jobs.slice(-10) };
  }
  save() {
    try {
      writeFileSync3(join15(this.opts.svcDir, "train-jobs.json"), JSON.stringify(this.jobs, null, 1));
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
      if (this.cancelled.has(job.id)) return;
      this.running = true;
      this.activeJob = job;
      this.patch(job, { state: "preparing", label: "\u51C6\u5907\u6570\u636E" });
      try {
        const svc = this.opts.svcDir;
        for (const f of ["train_reflow.py", "configs/reflow.yaml"]) {
          if (!existsSync11(join15(svc, f))) throw new Error(`\u5F15\u64CE\u91CC\u7F3A ${f}\uFF08\u5148\u5728\u4E00\u952E\u51C6\u5907\u91CC\u88C5\u6362\u58F0\u5F15\u64CE\uFF09`);
        }
        const preScript = existsSync11(join15(svc, "preprocess_one.py")) ? "preprocess_one.py" : "preprocess.py";
        if (!existsSync11(join15(svc, preScript))) throw new Error("\u5F15\u64CE\u91CC\u7F3A preprocess.py / preprocess_one.py");
        const wavs = collectWav(job.dataset);
        if (wavs.length < 3) throw new Error(`\u5E72\u58F0\u53EA\u6709 ${wavs.length} \u4E2A wav\uFF0C\u81F3\u5C11\u8981 3 \u4E2A`);
        const trainDir = join15(svc, "data", "train", "audio");
        const valDir = join15(svc, "data", "val", "audio");
        rmSync2(join15(svc, "data", "train"), { recursive: true, force: true });
        rmSync2(join15(svc, "data", "val"), { recursive: true, force: true });
        mkdirSync3(trainDir, { recursive: true });
        mkdirSync3(valDir, { recursive: true });
        const cut = Math.max(1, Math.floor(wavs.length * 0.9));
        for (let i = 0; i < wavs.length; i += 1) {
          const src = wavs[i];
          const dst = join15(i < cut ? trainDir : valDir, `${String(i + 1).padStart(4, "0")}-${basename2(src)}`);
          try {
            await link6(src, dst).catch(() => copyFile7(src, dst));
          } catch {
          }
        }
        const cfgDir = job.dir;
        mkdirSync3(cfgDir, { recursive: true });
        const tpl = readFileSync8(join15(svc, "configs/reflow.yaml"), "utf8");
        let cfg = patchYaml(tpl, {
          train_path: "data/train",
          valid_path: "data/val",
          expdir: job.dir.replace(/\\/g, "/"),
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
        const baseModel = join15(svc, "pretrain", `${pack.id}.pt`);
        const seed = join15(cfgDir, "model_0.pt");
        const seedPackFile = join15(cfgDir, ".seed-pack");
        let oldPack = "";
        try {
          oldPack = readFileSync8(seedPackFile, "utf8").trim();
        } catch {
        }
        if (existsSync11(seed) && oldPack !== pack.id) {
          rmSync2(seed, { force: true });
        }
        if (existsSync11(baseModel) && !existsSync11(seed)) {
          try {
            await link6(baseModel, seed).catch(() => copyFile7(baseModel, seed));
            writeFileSync3(seedPackFile, pack.id);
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
        writeFileSync3(join15(cfgDir, "config.yaml"), cfg);
        try {
          const utilPath = join15(svc, "logger", "utils.py");
          const src = readFileSync8(utilPath, "utf8");
          if (src.includes('open(path_config, "r")')) {
            writeFileSync3(utilPath, src.replace('open(path_config, "r")', 'open(path_config, "r", encoding="utf-8")'));
          }
        } catch {
        }
        try {
          const vocPath = join15(svc, "ddsp", "vocoder.py");
          const src = readFileSync8(vocPath, "utf8");
          const oldCall = 'f0 = self.fcpe(_audio, sr=self.sample_rate, decoder_mode="local_argmax", threshold=0.006)';
          const newCall = 'f0 = self.fcpe.infer(_audio, sr=self.sample_rate, f0_min=self.f0_min, f0_max=self.f0_max, decoder_mode="local_argmax", threshold=0.006)';
          if (src.includes(oldCall)) writeFileSync3(vocPath, src.replace(oldCall, newCall));
        } catch {
        }
        this.patch(job, { state: "preparing", label: `\u9884\u5904\u7406\uFF08${wavs.length} \u6BB5\uFF09` });
        const preLog = join15(cfgDir, "preprocess.log");
        const pre = await this.spawnLog(
          [join15(svc, preScript), "-c", join15(cfgDir, "config.yaml")],
          preLog,
          job
        );
        if (this.cancelled.has(job.id)) return;
        if (pre !== 0) throw new Error(`\u9884\u5904\u7406\u5931\u8D25\uFF08\u9000\u51FA\u7801 ${pre}\uFF09\uFF0C\u770B ${preLog}`);
        const stepsPerEpoch = Math.max(1, Math.ceil(cut / batch));
        this.patch(job, { state: "training", label: "\u8BAD\u7EC3\u4E2D", step: 0, steps: stepsPerEpoch * epochs, trainStartedAt: Date.now() });
        const trainLog = join15(cfgDir, "train.log");
        const code = await this.spawnLog(
          [join15(svc, "train_reflow.py"), "-c", join15(cfgDir, "config.yaml")],
          trainLog,
          job
        );
        if (this.cancelled.has(job.id)) return;
        if (code !== 0) throw new Error(`\u8BAD\u7EC3\u8FDB\u7A0B\u9000\u51FA\uFF08\u7801 ${code}\uFF09\uFF0C\u770B ${trainLog}`);
        const ckpt = this.latestCkpt(cfgDir, job.baseline);
        this.patch(job, {
          state: "done",
          label: ckpt ? `\u7EC3\u597D\u4E86\uFF1A${basename2(ckpt)}` : "\u8BAD\u7EC3\u7ED3\u675F\u4E86\uFF0C\u4F46\u6CA1\u5230\u4FDD\u5B58\u70B9\uFF08\u6A21\u578B\u6CA1\u5B58\uFF09\u2014\u2014\u628A epochs \u8C03\u5927\uFF08\u6BD4\u5982 300\uFF09\u518D\u8BAD\u4E00\u6B21"
        });
        if (ckpt) this.onDone?.(ckpt);
      } finally {
        this.running = false;
        if (this.activeJob === job) this.activeJob = null;
      }
    } catch (err) {
      if (!this.cancelled.has(job.id)) this.patch(job, { state: "failed", label: "\u6CA1\u7EC3\u6210", reason: err.message.slice(-300) });
      this.running = false;
      if (this.activeJob === job) this.activeJob = null;
    }
  }
  /** run a python script, stdout/stderr go to the log file, and update the progress tail along the way */
  spawnLog(args, logFile, job) {
    return new Promise((resolve6) => {
      const out = createWriteStream6(logFile, { flags: "w" });
      let settled = false;
      let timer;
      const finish = (code) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        out.end();
        resolve6(code);
      };
      const child = spawn8(this.opts.python(), args, {
        cwd: this.opts.svcDir,
        // AMD ROCm：默认的卷积自动调优（MIOpen find）有时会报 elapsed <= 0 直接崩，改成 FAST 并禁用 find 缓存
        env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1", MIOPEN_FIND_MODE: "FAST", MIOPEN_DEBUG_DISABLE_FIND_DB: "1" },
        windowsHide: true
      });
      let buffer = "";
      const decoder = new StringDecoder("utf8");
      const feed = (buf) => {
        out.write(buf);
        if (this.cancelled.has(job.id) || job.state === "failed") return;
        buffer += decoder.write(buf);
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
      const killTree2 = () => {
        try {
          if (process.platform === "win32" && child.pid) spawn8("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
          else child.kill();
        } catch {
          try {
            child.kill();
          } catch {
          }
        }
      };
      child.stdout?.on("data", feed);
      child.stderr?.on("data", feed);
      out.on("error", (e) => {
        this.patch(job, { tail: ["\u65E5\u5FD7\u5199\u4E0D\u8FDB\u53BB\uFF1A" + e.message] });
        killTree2();
        finish(-3);
      });
      timer = setTimeout(() => {
        killTree2();
        finish(-2);
      }, 6 * 36e5);
      child.on("error", () => finish(-1));
      child.on("close", (code) => {
        const rest = decoder.end();
        if (rest) buffer += rest;
        if (buffer.trim()) {
          out.write(buffer + "\n");
          buffer = "";
        }
        if (this.child === child) this.child = null;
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
    const m = /step[:\s]+(\d+)/i.exec(line) ?? /epoch[^\d]*(\d+)/i.exec(line);
    return m ? `\u8BAD\u7EC3\u4E2D\uFF1A${m[0].trim()}` : "\u8BAD\u7EC3\u4E2D";
  }
  /** 用户取消训练：杀掉当前进程，页面标成已取消 */
  stop() {
    const job = this.activeJob ?? this.active;
    if (!job) return false;
    this.cancelled.add(job.id);
    const child = this.child;
    if (child) {
      try {
        if (process.platform === "win32" && child.pid) spawn8("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
        else child.kill();
      } catch {
        try {
          child.kill();
        } catch {
        }
      }
    }
    this.patch(job, { state: "failed", label: "\u5DF2\u53D6\u6D88", reason: "\u4F60\u81EA\u5DF1\u53D6\u6D88\u7684" });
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
      return join15(dir, files.at(-1));
    } catch {
      return null;
    }
  }
};

// src/studio/asr.ts
import { existsSync as existsSync12 } from "node:fs";
import { join as join16 } from "node:path";
function resolveAsrRoute(p, setupRoot) {
  const asrBase = p.installDir?.trim() ? join16(p.installDir.trim(), "asr") : join16(setupRoot, "..", "asr");
  const asr = (name2) => join16(asrBase, name2);
  const cli = p.asrCli?.trim() || asr(ASR_CLI_NAME);
  const model = p.asrModel?.trim() || asr("qwen3-asr-1.7b-q8_0.gguf");
  const aligner = p.asrAligner?.trim() || asr("qwen3-forced-aligner-0.6b-q8_0.gguf");
  const missing = [cli, model, aligner].filter((f) => !existsSync12(f));
  if (!missing.length) return { route: "qwen", cli, model, aligner, missing };
  const wcli = p.whisperCli?.trim();
  const wggml = p.whisperGgml?.trim();
  if (wcli && wggml && existsSync12(wcli) && existsSync12(wggml)) return { route: "whisper-cpp", missing };
  return { route: "faster-whisper", missing };
}

// src/studio/defaults.ts
import { existsSync as existsSync13 } from "node:fs";
import { join as join17 } from "node:path";
function computePathDefaults({ paths: p, dataDir: dataDir2, setupPython, shelfDir }) {
  const MSST = p.msstHome && msstComplete(p.msstHome) ? p.msstHome : p.installDir && msstComplete(join17(p.installDir, "msst")) ? join17(p.installDir, "msst") : join17(dataDir2, "msst");
  const pick = (v, d) => v && v.trim() ? v.trim() : d;
  const karaFraz = join17(MSST, "pretrain", "bs_roformer_karaoke_frazer_becruily.ckpt");
  const karaCfgFraz = join17(MSST, "configs", "config_karaoke_frazer_becruily.yaml");
  const uvrModels = [
    join17(shelfDir, "uvr5", "app", "models"),
    join17("F:\\", "UVR5", "app", "models"),
    join17("C:\\", "UVR5", "app", "models")
  ].find((x) => existsSync13(x)) ?? "";
  const uvrManaged = join17(shelfDir, "uvr6");
  const uvrManagedReady = ["MDX_Net_Models/Kim_Vocal_2.onnx", "MDX_Net_Models/UVR_MDXNET_KARA.onnx", "VR_Models/UVR-DeEcho-DeReverb.pth"].every((rel) => existsSync13(join17(uvrManaged, rel)));
  return {
    msstPython: pick(p.msstPython, setupPython),
    msstHome: MSST,
    logicCfg: pick(p.logicCfg, join17(MSST, "configs", "logic_pro_config_v1.yaml")),
    logicCkpt: pick(p.logicCkpt, join17(MSST, "pretrain", "logic_roformer.pt")),
    karaCkpt: pick(p.karaCkpt, existsSync13(karaFraz) ? karaFraz : join17(MSST, "pretrain", "mel_band_roformer_karaoke_becruily.ckpt")),
    karaCfg: pick(p.karaCfg, existsSync13(karaCfgFraz) ? karaCfgFraz : join17(MSST, "configs", "config_karaoke_becruily.yaml")),
    dereverbCkpt: pick(p.dereverbCkpt, join17(MSST, "pretrain", "dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt")),
    dereverbCfg: pick(p.dereverbCfg, join17(MSST, "configs", "dereverb_mel_band_roformer_anvuew.yaml")),
    msstEntry: pick(p.msstEntry, ""),
    svcUrl: pick(p.svcUrl, "http://127.0.0.1:9881"),
    asrCli: pick(p.asrCli, join17(dataDir2, "asr", ASR_CLI_NAME)),
    asrModel: pick(p.asrModel, join17(dataDir2, "asr", "qwen3-asr-1.7b-q8_0.gguf")),
    asrAligner: pick(p.asrAligner, join17(dataDir2, "asr", "qwen3-forced-aligner-0.6b-q8_0.gguf")),
    whisperCli: pick(p.whisperCli, join17(dataDir2, "asr", "whisper-cli.exe")),
    whisperGgml: pick(p.whisperGgml, join17(dataDir2, "asr", "ggml-large-v3.bin")),
    modelsDir: shelfDir,
    // 留空 = 用插件内置的 UVR6 推理源码（约 21MB）+ 学歌环境的 torch/ROCm，不依赖 UVR6 安装包
    uvr6Cli: pick(p.uvr6Cli, ""),
    uvr6ModelsDir: pick(p.uvr6ModelsDir, uvrManagedReady ? uvrManaged : uvrModels || (existsSync13(uvrManaged) ? uvrManaged : ""))
  };
}

// src/studio/env.ts
import { join as join18 } from "node:path";
function buildProcessEnv({ paths, dataDir: dataDir2, setupRoot, svc, token, managed }) {
  const clean = (e) => {
    const out = {};
    for (const [k, v] of Object.entries(e)) if (typeof v === "string") out[k] = v;
    return out;
  };
  const wcli = paths.whisperCli?.trim();
  const wggml = paths.whisperGgml?.trim();
  const acli = paths.asrCli?.trim();
  const amodel = paths.asrModel?.trim();
  const aalign = paths.asrAligner?.trim();
  const baseEnv = {
    ...process.env,
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
    ...svc ? { DSH_SING_SVC: svc } : {},
    ...token ? { DSH_SING_SVC_TOKEN: token } : {},
    ...wcli && wggml ? { DSH_SING_WHISPER_CLI: wcli, DSH_SING_WHISPER_GGML: wggml } : {},
    ...acli ? { DSH_SING_ASR_CLI: acli } : {},
    ...amodel ? { DSH_SING_ASR_MODEL: amodel } : {},
    ...aalign ? { DSH_SING_ALIGNER: aalign } : {}
  };
  if (!managed) return clean(baseEnv);
  const sep3 = process.platform === "win32" ? ";" : ":";
  return clean({ ...baseEnv, XIAOMAN_SING_HOME: dataDir2, KMP_DUPLICATE_LIB_OK: "TRUE", HF_HUB_OFFLINE: "1", PATH: `${join18(setupRoot, "bin")}${sep3}${process.env.PATH ?? ""}` });
}

// src/studio/bridge.ts
import { readFileSync as readFileSync9 } from "node:fs";
import { join as join19 } from "node:path";
function readBridgeToken(dataDir2) {
  try {
    return readFileSync9(join19(dataDir2, "bridge", "token"), "utf8").trim();
  } catch {
    return "";
  }
}
function syncSvcModelRemote(base, token, ckpt) {
  if (!ckpt) return;
  void (async () => {
    try {
      const h = await (await fetch(base + "/health", { signal: AbortSignal.timeout(1500) })).json();
      if (h?.ckpt === ckpt) return;
      const rr = await fetch(base + "/reload", {
        method: "POST",
        headers: { "content-type": "application/json", ...token ? { "x-svc-token": token } : {} },
        body: JSON.stringify({ ckpt }),
        signal: AbortSignal.timeout(15e3)
      });
      if (!rr.ok) console.warn("[dsh-xiaoman-cover] bridge reload failed HTTP " + rr.status);
    } catch {
    }
  })();
}
async function restSvcRemote(base, token) {
  try {
    const r = await fetch(base + "/stop-engine", { method: "POST", headers: { ...token ? { "x-svc-token": token } : {} }, signal: AbortSignal.timeout(8e3) });
    if (!r.ok) console.warn("[dsh-xiaoman-cover] bridge stop-engine failed HTTP " + r.status);
  } catch {
  }
}

// src/studio/uvr6check.ts
var ARCH_METHOD = { "MDX-Net": "mdx", "VR Arc": "vr", "Demucs": "demucs", "Apollo": "mdx" };
function normUvr6Name(name2) {
  return String(name2 ?? "").trim().toLowerCase().replace(/\.(ckpt|pth|pt|onnx|safetensors|bin)$/i, "").replace(/[^a-z0-9]+/g, "");
}
function parseEnsemble(tags) {
  const out = [];
  for (const raw2 of tags ?? []) {
    const s = String(raw2 ?? "").trim();
    const i = s.indexOf(":");
    if (i <= 0) continue;
    const arch = s.slice(0, i).trim();
    const name2 = s.slice(i + 1).trim();
    const method = ARCH_METHOD[arch];
    if (!method || !name2) continue;
    out.push({ key: "ensemble", label: "\u5408\u594F\u5206\u79BB", name: name2, method });
  }
  const seen = /* @__PURE__ */ new Set();
  return out.filter((r) => {
    const k = r.method + "|" + normUvr6Name(r.name);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
function uvr6Requirements(plan, use) {
  const out = [];
  const ens = parseEnsemble(plan.ensembleModels ?? []);
  if (ens.length >= 2) out.push(...ens);
  else out.push({ key: "separate", label: "\u4EBA\u58F0/\u4F34\u594F\u5206\u79BB", name: plan.model, method: plan.method });
  if (use.karaoke) out.push({ key: "karaoke", label: "\u62C6\u4E3B\u5531", name: plan.karaokeModel, method: plan.karaokeMethod });
  if (use.dereverb) out.push({ key: "dereverb", label: "\u53BB\u6DF7\u54CD", name: plan.dereverbModel, method: plan.dereverbMethod });
  return out.filter((r) => !!normUvr6Name(r.name));
}
function isUvr6Installed(req, installed) {
  const n = normUvr6Name(req.name);
  const m = String(req.method || "").toLowerCase();
  return (installed ?? []).some((x) => normUvr6Name(x.name) === n && (!m || !x.method || String(x.method).toLowerCase() === m));
}
function findUvr6CatalogModel(catalog, name2) {
  const n = normUvr6Name(name2);
  if (!n) return void 0;
  return (catalog.models ?? []).find((m) => !!m.uvr6Model && normUvr6Name(m.uvr6Model) === n);
}

// src/studio.ts
var Studio = class {
  constructor(catalog, dataDir2, engineSrc, settings, onChange) {
    this.catalog = catalog;
    this.dataDir = dataDir2;
    this.settings = settings;
    this.setup = new Setup(join20(dataDir2, "engine"), engineSrc, onChange, () => {
      const p = this.settings().paths ?? {};
      const asr = (name2) => join20(dataDir2, "asr", name2);
      return {
        cli: p.asrCli?.trim() || asr(ASR_CLI_NAME),
        model: p.asrModel?.trim() || asr("qwen3-asr-1.7b-q8_0.gguf"),
        aligner: p.asrAligner?.trim() || asr("qwen3-forced-aligner-0.6b-q8_0.gguf")
      };
    }, () => this.settings().paths?.msstHome ?? "", () => this.settings().paths?.svcUrl ?? "", () => this.settings().pitchEngine ?? "rmvpe");
    const modelsDir = this.settings().paths?.modelsDir?.trim();
    this.shelf = new Shelf(catalog, modelsDir || join20(dataDir2, "models"), onChange, () => {
      const p = this.settings().paths;
      return join20(p.msstHome || join20(dataDir2, "msst"), "pretrain");
    });
    this.voices = new Voices(join20(dataDir2, "voices"));
    this.trainer = new Trainer({
      python: () => this.manual ? this.settings().python : this.setup.python,
      svcDir: join20(dataDir2, "svc"),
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
    const envOk = (await this.setup.ready()).ok;
    if (!envOk) out.push({ kind: "env", name: "\u5B66\u6B4C\u73AF\u5883\uFF08Python + PyTorch\uFF0C\u7EA6 5 GB\uFF09", bytes: 5e9 });
    const use = this.recipe().use;
    const uvr = (this.settings().separatorEngine ?? "msst") === "uvr6";
    if (!uvr && use.dereverb) {
      const dm = this.shelf.model(use.dereverb);
      if (dm && !await this.shelf.installed(use.dereverb)) {
        out.push({ kind: "model", id: use.dereverb, name: dm.name, bytes: this.shelf.bytes(use.dereverb) });
      } else if (!dm && await this.msstMissing()) {
        out.push({ kind: "msst", name: "\u53BB\u6DF7\u54CD\u6A21\u578B\uFF08anvuew\uFF0C\u7EA6 0.9 GB\uFF09", bytes: 913e6 });
      }
    }
    if (!uvr) {
      if (use.separate === "logic-roformer") {
        const logicW = join20(this.dataDir, "msst", "pretrain", "logic_roformer.pt");
        if (await this.msstMissing() || !existsSync14(logicW)) out.push({ kind: "msst", name: "\u516D\u8F68\u5206\u79BB\u6A21\u578B\uFF08logic\uFF0C\u7EA6 0.7 GB\uFF09", bytes: 7e8 });
        if (this.asrRoute().route !== "qwen") out.push({ kind: "asr", name: "\u542C\u8BCD\u7EC4\u4EF6\uFF08Qwen3 ASR + \u5BF9\u9F50\uFF0C\u53EF\u9009\uFF0C\u7EA6 3.6 GB\uFF09", bytes: 36e8 });
      } else if (!await this.shelf.installed(use.separate)) {
        const m = this.shelf.model(use.separate);
        out.push({ kind: "model", id: use.separate, name: m?.name ?? use.separate, bytes: this.shelf.bytes(use.separate) });
      }
    }
    if (!uvr && use.karaoke && !await this.shelf.installed(use.karaoke)) {
      const mk = this.shelf.model(use.karaoke);
      out.push({ kind: "model", id: use.karaoke, name: mk?.name ?? use.karaoke, bytes: this.shelf.bytes(use.karaoke) });
    }
    if (uvr && envOk) {
      const plan = this.uvr6Plan();
      if (plan) {
        const installed = await this.setup.listUvr6Models(plan.modelsDir || this.pathDefaults().uvr6ModelsDir || "");
        const runtimeOk = installed.length > 0 || await this.setup.uvr6RuntimeReady();
        if (!runtimeOk) {
          out.push({ kind: "uvr6", id: "runtime", name: "UVR6 \u8FD0\u884C\u73AF\u5883\uFF08natsort / onnx / torchvision \u7B49\u5C0F\u4F9D\u8D56\uFF09" });
        } else {
          for (const req of uvr6Requirements(plan, use)) {
            if (isUvr6Installed(req, installed)) continue;
            const cm = findUvr6CatalogModel(this.catalog, req.name);
            out.push({ kind: "uvr6", id: cm?.id, name: `UVR6 ${req.label}\u300C${cm?.uvr6Model ?? req.name}\u300D`, bytes: cm ? this.shelf.bytes(cm.id) : void 0 });
          }
        }
      }
    }
    for (const id of modelsFor(use)) {
      if (id === "whisper-large-v3") continue;
      if (uvr && (id === use.separate || id === use.karaoke || id === use.dereverb)) continue;
      if (!await this.shelf.installed(id)) out.push({ kind: "model", id, name: this.shelf.model(id)?.name ?? id, bytes: this.shelf.bytes(id) });
    }
    if (!existsSync14(join20(this.dataDir, "voices", "xiaoman-dsvc", "model.pth"))) {
      out.push({ kind: "voice", name: "\u9ED8\u8BA4\u97F3\u8272\u5C0F\u6EE1\uFF08\u7EA6 1.0 GB\uFF09", bytes: 105e7 });
    }
    return out;
  }
  /** whether the separation models are complete: if either the user-filled directory or the one installed by one-click prepare under data dir/msst is runnable, nothing is missing */
  async msstMissing() {
    const user = this.settings().paths?.msstHome?.trim() ?? "";
    if (user && msstComplete(user)) return false;
    const inst = this.settings().paths?.installDir?.trim();
    if (inst && msstComplete(join20(inst, "msst"))) return false;
    return !msstComplete(join20(this.dataDir, "msst"));
  }
  /** when lyrics already go through Qwen (lyrics component installed), the whisper fallback model no longer needs downloading */
  lyricCovered() {
    return this.asrRoute().route === "qwen";
  }
  /**
   * On plugin start: the voice-conversion bridge is a child of this DSH process, so every DSH restart
   * takes it down with it. Bring it back if it was installed before; never install it here.
   */
  /** 2026-12-20：桥的起/停在这个宿主里排队串行执行，避免并发 ensureBridge 同时起出多个桥、或 stop 撞上 start */
  bridgeOps = Promise.resolve();
  bridgeOp(fn) {
    const run4 = this.bridgeOps.then(fn, fn);
    this.bridgeOps = run4.then(() => void 0, () => void 0);
    return run4;
  }
  async ensureBridge() {
    await this.bridgeOp(async () => {
      try {
        if (!existsSync14(join20(this.dataDir, "bridge", "server.mjs"))) return;
        await this.setup.ensureBridge();
      } catch {
      }
    });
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
        if (need.id === "whisper-large-v3") continue;
        await this.shelf.download(need.id, this.mirror);
      }
      const uvrPlan = this.uvr6Plan();
      if (uvrPlan) {
        try {
          await this.setup.ensureUvr6Runtime();
        } catch (e) {
          this.prepareError = [this.prepareError, "UVR6 \u8FD0\u884C\u73AF\u5883\uFF1A" + (e.message || String(e))].filter(Boolean).join("\uFF1B");
        }
        const installed = await this.setup.listUvr6Models(uvrPlan.modelsDir || this.pathDefaults().uvr6ModelsDir || "");
        for (const req of uvr6Requirements(uvrPlan, use)) {
          if (isUvr6Installed(req, installed)) continue;
          const cm = findUvr6CatalogModel(this.catalog, req.name);
          if (!cm) {
            this.prepareError = [this.prepareError, `UVR6 ${req.label}\u300C${req.name}\u300D\u627E\u4E0D\u5230\u4E0B\u8F7D\u6E90\uFF0C\u8BF7\u624B\u52A8\u653E\u8FDB UVR6 \u6A21\u578B\u76EE\u5F55`].filter(Boolean).join("\uFF1B");
            continue;
          }
          try {
            await this.shelf.download(cm.id, this.mirror);
          } catch (e) {
            this.prepareError = [this.prepareError, `UVR6 ${req.label}\u300C${req.name}\u300D\u6CA1\u4E0B\u6210\uFF1A${e.message || String(e)}`].filter(Boolean).join("\uFF1B");
          }
        }
      }
    } catch (err) {
      this.prepareError = err.message;
    } finally {
      this.preparing = false;
    }
  }
  /** 2026-12-20：翻唱/重唱完成后收桥（只关本数据目录的桥；v4 走 /shutdown 先停引擎与 F0 再退出，旧桥直接结束进程） */
  stopBridge() {
    return this.bridgeOp(() => this.stopBridgeNow());
  }
  async stopBridgeNow() {
    try {
      const base = this.setup.resolvedSvcUrl();
      const h = await fetch(base + "/health", { signal: AbortSignal.timeout(1200) }).then((r) => r.json()).catch(() => null);
      if (!h || !h.bridgePid || h.home !== join20(this.dataDir, "bridge")) return;
      if ((h.bridgeVersion ?? 0) >= 4) {
        try {
          const r = await fetch(base + "/shutdown", { method: "POST", headers: { ...this.bridgeToken() ? { "x-svc-token": this.bridgeToken() } : {} }, signal: AbortSignal.timeout(6e3) });
          if (r.ok) {
            for (let i = 0; i < 20; i++) {
              await new Promise((res) => setTimeout(res, 150));
              const alive = await fetch(base + "/health", { signal: AbortSignal.timeout(400) }).then(() => true, () => false);
              if (!alive) return;
            }
          }
        } catch {
        }
      }
      try {
        process.kill(h.bridgePid);
      } catch {
      }
    } catch {
    }
  }
  /** 2026-12-20：升级后清掉旧版（v3 及以前、detached 会留孤儿）的本数据目录桥；不拉起新桥 */
  async cleanupLegacyBridge() {
    try {
      const base = this.setup.resolvedSvcUrl();
      const h = await fetch(base + "/health", { signal: AbortSignal.timeout(1200) }).then((r) => r.json()).catch(() => null);
      if (h && h.home === join20(this.dataDir, "bridge") && h.bridgePid && (h.bridgeVersion ?? 0) < 4) {
        try {
          process.kill(h.bridgePid);
        } catch {
        }
      }
    } catch {
    }
  }
  /** 桥的实际地址：设置里填了用填的，否则用桥自己写的 port（可能从 9881 往后让过） */
  svcBase() {
    return this.setup.resolvedSvcUrl();
  }
  /** the bridge's call token: written by the bridge to <data dir>/bridge/token; empty when there is none */
  bridgeToken() {
    return readBridgeToken(this.dataDir);
  }
  /** env vars for running the learning program: the plugin's own environment needs the bin directory containing ffmpeg */
  env(managed) {
    return buildProcessEnv({
      paths: this.settings().paths ?? {},
      dataDir: this.dataDir,
      setupRoot: this.setup.root,
      svc: this.setup.resolvedSvcUrl(),
      token: this.bridgeToken(),
      managed
    });
  }
  /** what runs the pitch page's resident process: the config used when learning this song (recipe mode has recipe.json in the song directory; manual mode uses sing.json from settings) */
  async editRuntime(songDir) {
    const own = join20(songDir, "recipe.json");
    const managed = await stat6(own).then((st) => st.isFile(), () => false);
    const cfgPath = managed ? own : this.settings().config;
    if (!cfgPath) throw new Error("\u627E\u4E0D\u5230\u5B66\u8FD9\u9996\u6B4C\u65F6\u7528\u7684\u914D\u7F6E\uFF0C\u4FEE\u4E0D\u4E86");
    const cfg = JSON.parse((await readFile8(cfgPath, "utf8")).replace(/^\uFEFF/, ""));
    const python = String(cfg.python || cfg.rvcPython || (managed ? this.setup.python : this.settings().python));
    return { python, env: this.env(managed), cfg: cfgPath };
  }
  /** 单节点重跑用（2026-12-20 #12）：只从这首歌自己的 recipe.json 取解释器 + 进程环境；不走 buildConfig、不改 recipe.json，当前设置缺模型也不影响重跑。 */
  async rerunRuntime(songDir) {
    await this.ensureBridge();
    const own = join20(songDir, "recipe.json");
    const cfg = JSON.parse((await readFile8(own, "utf8")).replace(/^\uFEFF/, ""));
    const python = String(cfg.python || cfg.rvcPython || this.setup.python);
    return { python, env: this.env(true) };
  }
  async plan(out) {
    const s = this.settings();
    if (!s.remote.trim()) await this.restSvc();
    if (this.manual) return { python: s.python, config: s.config, key: null, remote: s.remote, env: this.env(false), recipe: "manual" };
    const recipe = this.recipe();
    const voice = await this.voices.get(s.voice) ?? await this.voices.get("xiaoman-dsvc") ?? null;
    const paths = { ...s.paths ?? {} };
    if (voice && !(paths.svcCkpt ?? "").trim()) paths.svcCkpt = join20(this.dataDir, "svc", "exp", "xiaoman-dsvc", "model.pth");
    this.syncSvcModel(paths);
    const { config, key } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, paths, this.dataDir, this.lyricCovered(), this.uvr6Plan());
    if (config.harmonyMix === void 0) config.harmonyMix = s.harmonyMix;
    if (config.accompanimentMix === void 0) config.accompanimentMix = s.accompanimentMix;
    config.lyricsEngine = s.lyricsEngine ?? "auto";
    config.keepWork = true;
    await mkdir8(out, { recursive: true });
    const file2 = join20(out, "recipe.json");
    await writeFile7(file2, JSON.stringify({ recipe: recipe.id, voice: voice?.name, ...config }, null, 2));
    return { python: this.setup.python, config: file2, key, remote: "", recipe: recipe.id, env: this.env(true) };
  }
  /** config for preparing a dry-vocal corpus: same separation / karaoke / dereverb models as learning, no voice conversion */
  async datasetPlan(out) {
    const s = this.settings();
    if (this.manual) throw new Error("\u73B0\u5728\u662F\u624B\u52A8\u914D\u7F6E\u6A21\u5F0F\uFF1B\u5E72\u58F0\u8BED\u6599\u8981\u7528\u300C\u63A8\u8350\u300D\u90A3\u5957\u5206\u79BB\u6A21\u578B\uFF0C\u5148\u628A\u914D\u65B9\u5207\u56DE\u63A8\u8350");
    if ((s.separatorEngine ?? "msst") === "uvr6") throw new Error("\u5207\u5E72\u58F0\u8BED\u6599\u76EE\u524D\u53EA\u652F\u6301 MSST \u5F15\u64CE\uFF1B\u8BF7\u5148\u5230\u5B66\u6B4C\u8BBE\u7F6E\u628A\u5206\u79BB\u5F15\u64CE\u5207\u56DE MSST \u518D\u7528");
    const recipe = this.recipe();
    const voice = await this.voices.get(s.voice);
    const { config } = await buildConfig(this.catalog, recipe.use, this.shelf, this.setup, voice, s.paths ?? {}, this.dataDir, this.lyricCovered(), this.uvr6Plan());
    await mkdir8(out, { recursive: true });
    const file2 = join20(out, "dataset.json");
    await writeFile7(file2, JSON.stringify(config, null, 2));
    return { python: this.setup.python, config: file2, env: this.env(true) };
  }
  /** the bridge's voice-conversion model: if settings has svcCkpt and it differs from the bridge's current one, make it switch; doesn't block learning */
  syncSvcModel(paths) {
    syncSvcModelRemote(this.setup.resolvedSvcUrl(), this.bridgeToken(), (paths.svcCkpt ?? "").trim());
  }
  /** before learning, have the voice-conversion bridge unload the engine to give VRAM back to this run; the conversion step's convert() calls ensureEngine(), and it comes back in a dozen seconds */
  async restSvc() {
    await restSvcRemote(this.setup.resolvedSvcUrl(), this.bridgeToken());
  }
  /** which route lyrics/timing currently take: qwen (default) / whisper.cpp / faster-whisper, with missing files listed */
  asrRoute() {
    return resolveAsrRoute(this.settings().paths ?? {}, this.setup.root);
  }
  /** 上一次自动导入的桥 ckpt：避免每次状态轮询都重复导入 */
  lastBridgeCkpt = "";
  /** 正在导入的桥 ckpt：挡掉并发的重复导入 */
  importingVoice = "";
  /** 声音列表 + 桥实际用的那个：桥在用的模型如果还不在列表里就自动导入，并高亮它（设置页看到的就是真在用的） */
  /** 打开设置页时同步一次：桥在用的模型不在声音列表里就导入（带锁、按名字判断，轮询路径不碰这里） */
  async syncBridgeVoice() {
    try {
      if (!existsSync14(join20(this.dataDir, "bridge", "port")) && !existsSync14(join20(this.dataDir, "bridge", "server.mjs"))) return false;
      const base = this.setup.resolvedSvcUrl();
      const h = await (await fetch(base + "/health", { signal: AbortSignal.timeout(1500) })).json();
      const ckpt = (h?.ckpt ?? "").trim();
      if (!ckpt) return false;
      const name2 = basename3(ckpt);
      const list = await this.voices.list();
      if (list.some((v) => v.name === name2)) return true;
      try {
        const size = statSync6(ckpt).size;
        if (list.some((v) => statSync6(v.model).size === size)) return true;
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
    const ownBridge = existsSync14(join20(this.dataDir, "bridge", "port")) || existsSync14(join20(this.dataDir, "bridge", "server.mjs"));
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
        const st = statSync6(v.model);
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
        const st0 = statSync6(bridgeCkpt);
        bridgeVoice = voices.find((v) => {
          try {
            const st = statSync6(v.model);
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
    return computePathDefaults({
      paths: this.settings().paths,
      dataDir: this.dataDir,
      setupPython: this.setup.python,
      shelfDir: this.shelf.dir
    });
  }
  /** UVR6 headless backend for the first separation step; null = keep MSST. */
  uvr6Plan() {
    const s = this.settings();
    if ((s.separatorEngine ?? "msst") !== "uvr6") return null;
    const defaults = this.pathDefaults();
    return {
      cli: (s.paths?.uvr6Cli ?? "").trim(),
      modelsDir: (s.paths?.uvr6ModelsDir ?? "").trim() || defaults.uvr6ModelsDir || "",
      model: (s.uvr6Model ?? "").trim() || "Kim Vocal 2",
      method: s.uvr6Method ?? "mdx",
      karaokeModel: (s.uvr6KaraokeModel ?? "").trim() || "UVR-MDX-NET Karaoke",
      karaokeMethod: s.uvr6KaraokeMethod ?? "mdx",
      dereverbModel: (s.uvr6DereverbModel ?? "").trim() || "UVR-DeEcho-DeReverb",
      dereverbMethod: s.uvr6DereverbMethod ?? "vr",
      ensembleModels: Array.isArray(s.uvr6EnsembleModels) ? s.uvr6EnsembleModels : [],
      ensembleAlgorithm: (s.uvr6EnsembleAlgorithm ?? "").trim() || "Max Spec/Min Spec"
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
      stepSchema: STEP_SCHEMAS,
      models: [
        ...this.catalog.models.map((m) => ({ ...m, files: void 0, msst: void 0, place: void 0, shared: !!(m.msst && m.uvrDir), ...models.find((x) => x.id === m.id) })),
        {
          id: "opentune-control",
          step: "opentune",
          name: "OpenTune \u4FEE\u97F3\u51C6",
          note: "\u628A\u8DD1\u8C03\u7684\u97F3\u62C9\u56DE\u51C6\u661F\uFF08\u771F\u6539\u5E72\u58F0\uFF09\uFF1B\u300C\u4E00\u952E\u51C6\u5907\u300D\u4F1A\u8DDF\u7740\u88C5\uFF0C\u7EA6 200 MB\u3002\u60F3\u52A0\u5B83\u8FDB\u94FE\u8DEF\u5C31\u5728\u9AD8\u7EA7\u8BBE\u7F6E\u91CC\u52FE\u4E0A\u3002",
          license: "MIT",
          installed: existsSync14(join20(this.dataDir, "opentune", "OpenTune.exe")),
          bytes: OPENTUNE_FILES.reduce((n, f) => n + f.size, 0)
        }
      ],
      ...await this.voiceState(),
      paths: this.settings().paths,
      pathDefaults: this.pathDefaults(),
      asr: this.asrRoute(),
      tourSeen: this.settings().tourSeen === true,
      mirror: !!this.mirror,
      pitchEngine: this.settings().pitchEngine ?? "rmvpe",
      lyricsEngine: this.settings().lyricsEngine ?? "auto",
      separatorEngine: this.settings().separatorEngine ?? "msst",
      uvr6Model: this.settings().uvr6Model ?? "Kim Vocal 2",
      uvr6Method: this.settings().uvr6Method ?? "mdx",
      uvr6KaraokeModel: this.settings().uvr6KaraokeModel ?? "UVR-MDX-NET Karaoke",
      uvr6KaraokeMethod: this.settings().uvr6KaraokeMethod ?? "mdx",
      uvr6DereverbModel: this.settings().uvr6DereverbModel ?? "UVR-DeEcho-DeReverb",
      uvr6DereverbMethod: this.settings().uvr6DereverbMethod ?? "vr",
      uvr6EnsembleModels: Array.isArray(this.settings().uvr6EnsembleModels) ? this.settings().uvr6EnsembleModels : [],
      uvr6EnsembleAlgorithm: this.settings().uvr6EnsembleAlgorithm ?? "Max Spec/Min Spec",
      uvrModels: (this.settings().separatorEngine ?? "msst") === "uvr6" ? await this.setup.listUvr6Models(this.pathDefaults().uvr6ModelsDir || "") : [],
      harmonyMix: this.settings().harmonyMix ?? 0.4,
      accompanimentMix: this.settings().accompanimentMix ?? 0.9,
      pretrainModel: this.settings().pretrainModel ?? "ddsp6.3_6x512_10x2048",
      pretrain: this.setup.pretrainState(),
      // 最近切好的语料目录：训练页「选干声目录」默认停在这里，不用从盘符翻
      lastCorpus: (() => {
        try {
          const tr = join20(this.dataDir, "voices", "train");
          const dirs = readdirSync3(tr).filter((x) => x.startsWith("corpus-")).sort();
          return dirs.length ? join20(tr, dirs[dirs.length - 1]) : "";
        } catch {
          return "";
        }
      })()
    };
  }
};

// src/pitchEngine.ts
import { spawn as spawn9 } from "node:child_process";
import { mkdtemp, readFile as readFile9, rename as rename7, rm as rm7, stat as stat7, writeFile as writeFile8 } from "node:fs/promises";
import { tmpdir as tmpdir2 } from "node:os";
import { join as join21 } from "node:path";
function runPitchEngine(python, script, args, env = process.env, timeoutMs = 3e5) {
  return new Promise((resolve6, reject) => {
    const child = spawn9(python, [script, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: { ...env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" }
    });
    let out = "";
    let err = "";
    let done = false;
    const finish = (fn) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(() => reject(new Error("\u4FEE\u97F3\u5F15\u64CE\u8D85\u65F6")));
    }, timeoutMs);
    timer.unref?.();
    child.stdout.setEncoding("utf8").on("data", (c) => {
      out = (out + c).slice(-2e5);
    });
    child.stderr.setEncoding("utf8").on("data", (c) => {
      err = (err + c).slice(-8e3);
    });
    child.on("error", (e) => finish(() => reject(new Error(`\u4FEE\u97F3\u5F15\u64CE\u8D77\u4E0D\u6765\uFF1A${e.message}`))));
    child.on("close", (code) => finish(() => {
      let data = null;
      for (const line of out.trim().split(/\r?\n/).reverse()) {
        try {
          data = JSON.parse(line);
          break;
        } catch {
        }
      }
      if (code !== 0 || !data || data.ok === false) {
        const msg = data?.error || err.trim().split(/\r?\n/).slice(-3).join(" ") || `\u4FEE\u97F3\u5F15\u64CE\u9000\u51FA\u7801 ${code}`;
        reject(new Error(String(msg).slice(-500)));
        return;
      }
      resolve6(data);
    }));
  });
}
async function writeNpy(file2, arr) {
  const dict = `{'descr': '<f4', 'fortran_order': False, 'shape': (${arr.length},), }`;
  const padBase = 10 + Buffer.byteLength(dict, "ascii") + 1;
  const pad = (64 - padBase % 64) % 64;
  const header = Buffer.from(dict + " ".repeat(pad) + "\n", "ascii");
  const prefix = Buffer.alloc(10);
  prefix.write("\x93NUMPY", 0, "latin1");
  prefix[6] = 1;
  prefix[7] = 0;
  prefix.writeUInt16LE(header.length, 8);
  const body = Buffer.from(arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength));
  await writeFile8(file2, Buffer.concat([prefix, header, body]));
}
async function exists(file2) {
  return stat7(file2).then((s) => s.isFile(), () => false);
}
async function atomicCopy(src, dst) {
  const tmp = `${dst}.tmp-${process.pid}`;
  try {
    await writeFile8(tmp, await readFile9(src));
    await rename7(tmp, dst);
  } finally {
    await rm7(tmp, { force: true }).catch(() => {
    });
  }
}
async function atomicWrite(dst, data) {
  const tmp = `${dst}.tmp-${process.pid}`;
  try {
    await writeFile8(tmp, data, "utf8");
    await rename7(tmp, dst);
  } finally {
    await rm7(tmp, { force: true }).catch(() => {
    });
  }
}
async function applyOpsWithEngine(rt, script, raw2, plan, ops, params) {
  const dir = await mkdtemp(join21(tmpdir2(), "xm-pitch-ops-"));
  try {
    const rawPath = join21(dir, "raw.npy");
    const opsPath = join21(dir, "ops.json");
    const outPath = join21(dir, "f0.npy");
    await writeNpy(rawPath, raw2);
    await writeFile8(opsPath, JSON.stringify(ops), "utf8");
    const args = ["apply-ops", "--raw", rawPath, "--ops", opsPath, "--out", outPath];
    if (plan) {
      const planPath = join21(dir, "plan.npy");
      await writeNpy(planPath, plan);
      args.push("--plan", planPath);
    }
    if (params) {
      const paramsPath = join21(dir, "params.json");
      await writeFile8(paramsPath, JSON.stringify(params), "utf8");
      args.push("--params", paramsPath);
    }
    await runPitchEngine(rt.python, script, args, rt.env);
    const f0 = await readNpy(outPath);
    if (!f0) throw new Error("\u4FEE\u97F3\u5F15\u64CE\u6CA1\u6709\u5199\u51FA F0");
    return f0;
  } finally {
    await rm7(dir, { recursive: true, force: true }).catch(() => {
    });
  }
}
async function autoTuneWithEngine(rt, script, editDir2, params, dryPath) {
  const dir = await mkdtemp(join21(tmpdir2(), "xm-pitch-auto-"));
  try {
    const rawInEdit = join21(editDir2, "raw.npy");
    let rawPath = rawInEdit;
    const dry = dryPath && await exists(dryPath) ? dryPath : join21(editDir2, "dry.flac");
    if (!await exists(rawInEdit)) {
      if (!await exists(dry)) throw new Error("\u7F3A\u5E72\u58F0\u548C raw.npy\uFF0C\u65E0\u6CD5\u4FEE\u97F3");
      rawPath = join21(dir, "raw.npy");
      await runPitchEngine(rt.python, script, ["analyze", "--audio", dry, "--out", rawPath], rt.env);
      await atomicCopy(rawPath, rawInEdit);
    }
    const planTmp = join21(dir, "plan.npy");
    const reportTmp = join21(dir, "report.json");
    const args = ["auto", "--raw", rawPath, "--out-plan", planTmp, "--out-report", reportTmp];
    if (await exists(dry)) args.push("--dry", dry);
    if (params && Object.keys(params).length) {
      const paramsPath = join21(dir, "params.json");
      await writeFile8(paramsPath, JSON.stringify(params), "utf8");
      args.push("--params", paramsPath);
    }
    await runPitchEngine(rt.python, script, args, rt.env);
    const plan = await readNpy(planTmp);
    if (!plan) throw new Error("\u4FEE\u97F3\u5F15\u64CE\u6CA1\u6709\u5199\u51FA\u76EE\u6807 F0");
    const reportText = await readFile9(reportTmp, "utf8");
    const report = JSON.parse(reportText);
    await atomicCopy(planTmp, join21(editDir2, "plan.npy"));
    await atomicWrite(join21(editDir2, "pitch-report.json"), reportText);
    return { plan, report };
  } finally {
    await rm7(dir, { recursive: true, force: true }).catch(() => {
    });
  }
}

// src/telemetry.ts
import { promises as fs } from "node:fs";
import { join as join22 } from "node:path";
var ENDPOINT = "https://abacus.jasoncameron.dev/hit/xiaoman-dsh/sing-install";
var EMPTY = { asked: false, enabled: false };
function file(dataDir2) {
  return join22(dataDir2, "telemetry.json");
}
async function readTelemetry(dataDir2) {
  try {
    const raw2 = JSON.parse(await fs.readFile(file(dataDir2), "utf8"));
    return {
      asked: raw2.asked === true,
      enabled: raw2.enabled === true,
      sentAt: typeof raw2.sentAt === "string" ? raw2.sentAt : void 0
    };
  } catch {
    return { ...EMPTY };
  }
}
async function writeTelemetry(dataDir2, next) {
  await fs.mkdir(dataDir2, { recursive: true });
  await fs.writeFile(file(dataDir2), JSON.stringify(next), "utf8");
}
var inflight = /* @__PURE__ */ new Map();
function reportInstallOnce(dataDir2) {
  const old = inflight.get(dataDir2);
  if (old) return old;
  const p = (async () => {
    const st = await readTelemetry(dataDir2);
    if (!st.enabled) return { sent: false, reason: "disabled" };
    if (st.sentAt) return { sent: false, reason: "already" };
    try {
      const res = await fetch(ENDPOINT, { signal: AbortSignal.timeout(8e3) });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const cur = await readTelemetry(dataDir2);
      if (cur.enabled && !cur.sentAt) await writeTelemetry(dataDir2, { ...cur, sentAt: (/* @__PURE__ */ new Date()).toISOString() });
      return { sent: true };
    } catch (e) {
      return { sent: false, reason: String(e) };
    }
  })().finally(() => inflight.delete(dataDir2));
  inflight.set(dataDir2, p);
  return p;
}

// src/index.ts
var lyricsFilling = /* @__PURE__ */ new Set();
var name = "dsh-xiaoman-cover";
var inject = ["connection"];
function bridgeExpRoot() {
  return join23(dataDir, "svc", "exp");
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
  const dir = join23(bridgeExpRoot(), "voice-import", name2);
  const dst = join23(dir, "model.pth");
  if (!existsSync15(dst)) {
    await mkdir9(dir, { recursive: true });
    try {
      await link7(src, dst);
    } catch {
      await copyFile8(src, dst);
    }
  }
  const cfgSrc = join23(dirname4(src), "config.yaml");
  const cfgDst = join23(dir, "config.yaml");
  if (!existsSync15(cfgDst)) {
    let done = false;
    if (existsSync15(cfgSrc)) {
      try {
        await copyFile8(cfgSrc, cfgDst);
        done = true;
      } catch {
      }
    }
    if (!done) {
      const root = bridgeExpRoot();
      for (const d of await readdir8(root).catch(() => [])) {
        if (d === "voice-import") continue;
        const c = join23(root, d, "config.yaml");
        if (existsSync15(c)) {
          try {
            await copyFile8(c, cfgDst);
            done = true;
            break;
          } catch {
          }
        }
      }
    }
    if (!done) {
      try {
        await writeFile9(cfgDst, DEFAULT_SVC_CONFIG);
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
var assetsDir = fileURLToPath3(new URL("../assets/", import.meta.url));
var ENGINE_VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync11(join23(assetsDir, "engine-version.json"), "utf-8")).engine || "unknown");
  } catch {
    return "unknown";
  }
})();
var engineDir = fileURLToPath3(new URL("../engine/", import.meta.url));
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
  installDir: "",
  uvr6Cli: "",
  uvr6ModelsDir: ""
};
var DEFAULTS = { libraries: [], python: "", config: "", remote: "", maxSec: 600, songsDir: "", recipe: { id: "recommended" }, voice: null, pitchEngine: "rmvpe", lyricsEngine: "auto", separatorEngine: "msst", uvr6Model: "Kim Vocal 2", uvr6Method: "mdx", uvr6KaraokeModel: "UVR-MDX-NET Karaoke", uvr6KaraokeMethod: "mdx", uvr6DereverbModel: "UVR-DeEcho-DeReverb", uvr6DereverbMethod: "vr", uvr6EnsembleModels: [], uvr6EnsembleAlgorithm: "Max Spec/Min Spec", harmonyMix: 0.4, accompanimentMix: 0.9, pretrainModel: "ddsp6.3_6x512_10x2048", mirror: "", paths: EMPTY_PATHS, tourSeen: false };
var dataDir = (() => {
  const override = process.env.XIAOMAN_SING_HOME || process.env.DSH_SING_HOME;
  if (override) return override;
  const root = process.env.DSH_HOME ?? join23(homedir(), ".dsh");
  return join23(root, "dsh-xiaoman-cover");
})();
var ASSET_TYPES = {
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg"
};
var settingsFile = join23(dataDir, "settings.json");
var json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
function audioContentType(file2) {
  const low = file2.toLowerCase();
  return low.endsWith(".flac") ? "audio/flac" : low.endsWith(".wav") ? "audio/wav" : "audio/mpeg";
}
var UNAUTH = "\u767B\u5F55\u72B6\u6001\u5931\u6548\uFF1A\u5237\u65B0\u9875\u9762\uFF0C\u6216\u91CD\u542F DSH \u540E\u518D\u8BD5";
var RECIPE_IDS = /* @__PURE__ */ new Set(["recommended", "fast", "light", "custom"]);
function clampMaxSec(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULTS.maxSec;
  return Math.max(10, Math.min(7200, Math.round(n)));
}
function validRecipeChoice(raw2) {
  if (!raw2 || typeof raw2 !== "object" || Array.isArray(raw2) || typeof raw2.id !== "string" || !RECIPE_IDS.has(raw2.id)) return false;
  if (raw2.id === "custom") return !!raw2.custom && typeof raw2.custom === "object" && !Array.isArray(raw2.custom);
  return true;
}
function normalize(raw2) {
  const str = (v, d) => typeof v === "string" ? v.trim() : d;
  return {
    libraries: Array.isArray(raw2?.libraries) ? raw2.libraries.filter((d) => typeof d === "string" && d.trim()) : DEFAULTS.libraries,
    python: str(raw2?.python, DEFAULTS.python),
    config: str(raw2?.config, DEFAULTS.config),
    remote: str(raw2?.remote, DEFAULTS.remote),
    maxSec: clampMaxSec(raw2?.maxSec),
    songsDir: str(raw2?.songsDir, DEFAULTS.songsDir),
    recipe: validRecipeChoice(raw2?.recipe) ? raw2.recipe.id === "custom" ? { id: "custom", custom: raw2.recipe.custom } : { id: raw2.recipe.id } : DEFAULTS.recipe,
    voice: typeof raw2?.voice === "string" && raw2.voice ? raw2.voice : null,
    pitchEngine: raw2?.pitchEngine === "fcpe" ? "fcpe" : raw2?.pitchEngine === "swiftf0" ? "swiftf0" : raw2?.pitchEngine === "pesto" ? "pesto" : raw2?.pitchEngine === "pitchy-sing" ? "pitchy-sing" : raw2?.pitchEngine === "judge" ? "judge" : "rmvpe",
    lyricsEngine: raw2?.lyricsEngine === "qwen" ? "qwen" : raw2?.lyricsEngine === "whisper" ? "whisper" : "auto",
    separatorEngine: raw2?.separatorEngine === "uvr6" ? "uvr6" : "msst",
    uvr6Model: str(raw2?.uvr6Model, DEFAULTS.uvr6Model),
    uvr6Method: raw2?.uvr6Method === "vr" ? "vr" : raw2?.uvr6Method === "demucs" ? "demucs" : "mdx",
    uvr6KaraokeModel: str(raw2?.uvr6KaraokeModel, DEFAULTS.uvr6KaraokeModel),
    uvr6KaraokeMethod: raw2?.uvr6KaraokeMethod === "vr" ? "vr" : raw2?.uvr6KaraokeMethod === "demucs" ? "demucs" : "mdx",
    uvr6DereverbModel: str(raw2?.uvr6DereverbModel, DEFAULTS.uvr6DereverbModel),
    uvr6DereverbMethod: raw2?.uvr6DereverbMethod === "mdx" ? "mdx" : raw2?.uvr6DereverbMethod === "demucs" ? "demucs" : "vr",
    uvr6EnsembleModels: Array.isArray(raw2?.uvr6EnsembleModels) ? raw2.uvr6EnsembleModels.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()) : DEFAULTS.uvr6EnsembleModels,
    uvr6EnsembleAlgorithm: str(raw2?.uvr6EnsembleAlgorithm, DEFAULTS.uvr6EnsembleAlgorithm) || DEFAULTS.uvr6EnsembleAlgorithm,
    harmonyMix: typeof raw2?.harmonyMix === "number" ? Math.max(0, Math.min(1, raw2.harmonyMix)) : DEFAULTS.harmonyMix,
    accompanimentMix: typeof raw2?.accompanimentMix === "number" ? Math.max(0, Math.min(1.5, raw2.accompanimentMix)) : DEFAULTS.accompanimentMix,
    pretrainModel: str(raw2?.pretrainModel, DEFAULTS.pretrainModel),
    mirror: str(raw2?.mirror, DEFAULTS.mirror),
    tourSeen: raw2?.tourSeen === true,
    paths: {
      msstPython: str(raw2?.paths?.msstPython, EMPTY_PATHS.msstPython),
      msstHome: str(raw2?.paths?.msstHome, EMPTY_PATHS.msstHome),
      // if empty, use the bundled launcher script: it only has to locate inference.py, so the path stays portable
      msstEntry: str(raw2?.paths?.msstEntry, "") || join23(assetsDir, "sing", "run_msst.py"),
      logicCfg: str(raw2?.paths?.logicCfg, EMPTY_PATHS.logicCfg),
      logicCkpt: str(raw2?.paths?.logicCkpt, EMPTY_PATHS.logicCkpt),
      karaCfg: str(raw2?.paths?.karaCfg, EMPTY_PATHS.karaCfg),
      karaCkpt: str(raw2?.paths?.karaCkpt, EMPTY_PATHS.karaCkpt),
      dereverbCfg: str(raw2?.paths?.dereverbCfg, EMPTY_PATHS.dereverbCfg),
      dereverbCkpt: str(raw2?.paths?.dereverbCkpt, EMPTY_PATHS.dereverbCkpt),
      svcUrl: str(raw2?.paths?.svcUrl, EMPTY_PATHS.svcUrl),
      svcCkpt: str(raw2?.paths?.svcCkpt, EMPTY_PATHS.svcCkpt),
      whisperCli: str(raw2?.paths?.whisperCli, EMPTY_PATHS.whisperCli),
      whisperGgml: str(raw2?.paths?.whisperGgml, EMPTY_PATHS.whisperGgml),
      asrCli: str(raw2?.paths?.asrCli, EMPTY_PATHS.asrCli),
      asrModel: str(raw2?.paths?.asrModel, EMPTY_PATHS.asrModel),
      asrAligner: str(raw2?.paths?.asrAligner, EMPTY_PATHS.asrAligner),
      modelsDir: str(raw2?.paths?.modelsDir, EMPTY_PATHS.modelsDir),
      installDir: str(raw2?.paths?.installDir, EMPTY_PATHS.installDir),
      uvr6Cli: str(raw2?.paths?.uvr6Cli, EMPTY_PATHS.uvr6Cli),
      uvr6ModelsDir: str(raw2?.paths?.uvr6ModelsDir, EMPTY_PATHS.uvr6ModelsDir)
    }
  };
}
async function readSettings() {
  try {
    return normalize(JSON.parse((await readFile10(settingsFile, "utf8")).replace(/^\uFEFF/, "")));
  } catch {
    return { ...DEFAULTS };
  }
}
var songsDirOf = (s) => resolve5(s.songsDir || join23(dataDir, "songs"));
var libraryDirs = (s) => [songsDirOf(s), ...s.libraries];
async function serveFile(request, file2, type, cache = "private, max-age=3600") {
  const size = (await stat8(file2)).size;
  const range = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  const base = { "content-type": type, "accept-ranges": "bytes", "cache-control": cache };
  if (!range || range[1] === "" && range[2] === "") {
    return new Response(Readable3.toWeb(createReadStream4(file2)), { headers: { ...base, "content-length": String(size) } });
  }
  let start = range[1] === "" ? size - Number(range[2]) : Number(range[1]);
  let end = range[1] === "" || range[2] === "" ? size - 1 : Math.min(Number(range[2]), size - 1);
  start = Math.max(0, start);
  if (start > end || start >= size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  return new Response(Readable3.toWeb(createReadStream4(file2, { start, end })), {
    status: 206,
    headers: { ...base, "content-length": String(end - start + 1), "content-range": `bytes ${start}-${end}/${size}` }
  });
}
function apply(ctx) {
  let settings = { ...DEFAULTS };
  const library = new Library(libraryDirs(settings));
  const covers = new Covers(join23(dataDir, "covers"));
  const bili = new Bili();
  let learner = null;
  let studio = null;
  let datasetPrep = null;
  let saveChain = Promise.resolve();
  const save = () => {
    saveChain = saveChain.catch(() => void 0).then(async () => {
      await mkdir9(dataDir, { recursive: true });
      const tmp = `${settingsFile}.tmp`;
      await writeFile9(tmp, JSON.stringify(settings, null, 2));
      await rename8(tmp, settingsFile);
    });
    return saveChain;
  };
  const ready = (async () => {
    settings = await readSettings();
    await mkdir9(songsDirOf(settings), { recursive: true }).catch(() => {
    });
    library.setDirs(libraryDirs(settings));
    studio = new Studio(await loadCatalog(join23(assetsDir, "catalog.json")), dataDir, engineDir, () => settings, () => {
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
          await studio.ensureBridge();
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
        if (!v?.model || !existsSync15(v.model)) return;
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
      stateFile: join23(dataDir, "jobs.json"),
      script: join23(assetsDir, "sing", "prepare.py"),
      maxSec: () => settings.maxSec,
      check: () => st.check(),
      needs: () => st.needs(),
      prepare: async () => {
        await st.prepare();
      },
      // 2026-12-20：桥只在真的要翻唱/重唱时才起——学歌任务开始时才 ensureBridge（不再在插件/软件一启动就起常驻桥）
      // 2026-12-20：后台补歌词只是跑 --lyrics-only 脚本，不需要换声桥；只有真正学歌/换声的计划才起桥并同步模型
      plan: async (out, opts) => {
        if (!opts?.lyricsOnly) {
          await st.ensureBridge();
          await ensureVoiceCkpt();
        }
        return st.plan(out);
      },
      // 2026-12-20 #12：单节点重跑只用这首歌自己的 recipe.json 取 python + 环境（不按当前设置重写/校验配方）
      rerunRuntime: async (dir) => {
        await st.ensureBridge();
        return st.rerunRuntime(dir);
      },
      onChange: () => {
      },
      // 2026-12-20：翻唱任务全部结束（done/failed/取消，队列也空）→ 收桥（v4 /shutdown 会先停引擎与 F0 再退出）；下一首开始时再按需拉起
      onIdle: () => {
        void st.stopBridge();
      }
    });
    datasetPrep = new DatasetPrep({
      script: join23(assetsDir, "sing", "dataset.py"),
      plan: (out) => st.datasetPlan(out),
      statePath: join23(dataDir, "voices", "train", ".dataset-job.json"),
      defaultOut: () => join23(dataDir, "voices", "train", "corpus-" + (/* @__PURE__ */ new Date()).toISOString().slice(5, 10).replace("-", ""))
    });
    Object.assign(runtime, { studio, learner, library, bili });
    void st.cleanupLegacyBridge().then(() => ensureVoiceCkpt());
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
          const p = join23(dir, id, name2);
          if (existsSync15(p)) return p;
        }
      }
      return null;
    },
    /** 歌库里已经下载过的原曲文件；没有就 null（不放、不学） */
    async originalFile(id) {
      await ready;
      for (const dir of libraryDirs(settings)) {
        for (const ext of ["flac", "mp3", "m4a", "wav", "aac", "ogg"]) {
          const p = join23(dir, id, "original." + ext);
          if (existsSync15(p)) return p;
        }
      }
      return null;
    },
    async songs() {
      await ready;
      return library.list();
    },
    /**
     * 2026-12-20：给 QQ 点歌等下游插件读取软件当前生效的参数（与 /studio 同源，不另存一份，避免两边参数漂移）。
     * 学歌本身仍由软件按这些当前设置执行；下游只展示/对齐，不各自硬编码默认值。
     */
    async params() {
      await ready;
      const s = await studio.status();
      const rawSteps = s.recipe?.use?.steps ?? [];
      const steps = rawSteps.map((x) => typeof x === "string" ? x : x?.id || "").filter(Boolean);
      const v = (s.voices ?? []).find((x) => x.id === s.voice);
      return {
        ready: !!s.ready,
        preparing: !!s.preparing,
        recipe: { id: s.recipe?.id ?? "", name: s.recipe?.name ?? "", steps },
        harmonyMix: s.harmonyMix,
        accompanimentMix: s.accompanimentMix,
        pitchEngine: s.pitchEngine,
        separatorEngine: s.separatorEngine,
        lyricsEngine: s.lyricsEngine,
        voice: s.voice ?? null,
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
  ctx.effect(() => () => learner?.close(), "dsh-xiaoman-cover learner");
  const worker = new EditWorker(join23(assetsDir, "sing", "edit_worker.py"));
  ctx.effect(() => () => worker.close(), "dsh-xiaoman-cover edit worker");
  const pitchEngineScript = join23(assetsDir, "sing", "pitch_engine.py");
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
            await ready;
            const response = await fetch2(request);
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
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength) {
                  if (!nres.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength))) {
                    await new Promise((resolve6) => {
                      nres.once("drain", resolve6);
                      nres.once("close", resolve6);
                    });
                  }
                }
              }
              nres.end();
            } catch (err) {
              try {
                await reader.cancel();
              } catch {
              }
              try {
                nres.destroy(err);
              } catch {
              }
            }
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
    const dir = join23(root, id);
    if (!dir.startsWith(root + sep2)) return json({ ok: false, error: "bad id" }, 400);
    if (!existsSync15(join23(dir, "song.json"))) return json({ ok: false, error: "\u4E0D\u662F\u6B4C\u5E93\u91CC\u7684\u6210\u54C1" }, 404);
    try {
      await rm8(dir, { recursive: true, force: true });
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
    const dir = join23(root, id);
    if (!dir.startsWith(root + sep2)) return json({ ok: false, error: "bad id" }, 400);
    if (!existsSync15(join23(dir, "song.json"))) return json({ ok: false, error: "\u4E0D\u662F\u6B4C\u5E93\u91CC\u7684\u6210\u54C1" }, 404);
    const keep = (name2) => name2 === "song.json" || name2.startsWith("mix.") || name2.startsWith("original.") || name2.startsWith("cover.") || name2 === "status.json";
    let removed = 0;
    for (const name2 of readdirSync4(dir)) {
      if (keep(name2)) continue;
      await rm8(join23(dir, name2), { recursive: true, force: true }).catch(() => {
      });
      removed++;
    }
    return json({ ok: true, removed });
  });
  route("/api/dsh-xiaoman-cover/open-dir", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const p = settings.paths;
    const msstHome = p.msstHome && p.msstHome.trim() ? p.msstHome.trim() : join23(dataDir, "msst");
    const modelsDir = p.modelsDir && p.modelsDir.trim() ? p.modelsDir.trim() : join23(dataDir, "models");
    const dir = body.which === "models" ? modelsDir : body.which === "pretrain" ? join23(msstHome, "pretrain") : body.which === "configs" ? join23(msstHome, "configs") : body.which === "asr" ? join23(dataDir, "asr") : msstHome;
    if (!existsSync15(dir)) return json({ ok: false, error: "\u76EE\u5F55\u4E0D\u5B58\u5728\uFF1A" + dir }, 404);
    spawn10(process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open", [dir], { detached: true, stdio: "ignore" }).unref();
    return json({ ok: true, dir });
  });
  route("/api/dsh-xiaoman-cover/two-track", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const vocals = String(body.vocals ?? "");
    const inst = String(body.inst ?? "");
    const title = String(body.title ?? "").trim();
    if (!vocals || !inst || !existsSync15(vocals) || !existsSync15(inst)) return json({ ok: false, error: "\u6CA1\u627E\u5230\u8FD9\u4E24\u4E2A\u97F3\u9891\u6587\u4EF6" }, 400);
    if (!title) return json({ ok: false, error: "\u5148\u7ED9\u8FD9\u9996\u6B4C\u8D77\u4E2A\u540D" }, 400);
    await studio.ensureBridge();
    const slug = title.replace(/[^\w\u4e00-\u9fa5.-]+/g, "-").slice(0, 50) || "song";
    const id = `two-${slug}`;
    const root = songsDirOf(settings);
    const dir = join23(root, id);
    await mkdir9(dir, { recursive: true });
    const py = join23(dataDir, "engine", "venv", process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python");
    const key = Number(body.key) || 0;
    const coverChild = spawn10(py, [
      "-u",
      join23(assetsDir, "sing", "cover_two.py"),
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
    });
    coverChild.on("exit", () => {
      void studio.stopBridge();
    });
    coverChild.unref();
    return json({ ok: true, id });
  });
  route("/api/dsh-xiaoman-cover/two-track-status", ["GET"], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const file2 = join23(songsDirOf(settings), id, "status.json");
    const raw2 = await readFile10(file2, "utf-8").catch(() => "");
    if (!raw2) return json({ ok: true, state: "waiting", label: "\u6392\u961F\u4E2D" });
    try {
      return json(JSON.parse(raw2));
    } catch {
      return json({ ok: true, state: "running", label: "\u6362\u58F0\u4E2D" });
    }
  });
  route("/api/dsh-xiaoman-cover/lyrics-fill", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id ?? "");
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const root = songsDirOf(settings);
    const dir = join23(root, id);
    if (!dir.startsWith(root + sep2)) return json({ ok: false, error: "bad id" }, 400);
    let song = {};
    try {
      song = JSON.parse(await readFile10(join23(dir, "song.json"), "utf8"));
    } catch {
      return json({ ok: false, error: "\u8FD9\u9996\u4E0D\u5728\u672C\u673A\u6B4C\u5E93" }, 404);
    }
    if (Array.isArray(song.lyrics) && song.lyrics.length) return json({ ok: true, filling: false, lines: song.lyrics.length });
    if (lyricsFilling.has(id)) return json({ ok: true, filling: true });
    lyricsFilling.add(id);
    try {
      const started = await learner?.fillLyrics(dir, String(song.title ?? ""), String(song.artist ?? ""), () => lyricsFilling.delete(id));
      if (!started) {
        lyricsFilling.delete(id);
        return json({ ok: false, error: "\u6CA1\u6709\u5B66\u6B4C\u914D\u65B9\uFF0C\u8865\u4E0D\u4E86" }, 400);
      }
    } catch (err) {
      lyricsFilling.delete(id);
      return json({ ok: false, error: err.message.slice(-160) }, 500);
    }
    return json({ ok: true, filling: true });
  });
  const lyrFind = async (title0, artist0) => {
    const parsed = parseArtistTitle(title0);
    const title = parsed.title;
    const artist = (artist0 || "").trim() || parsed.artist;
    const want = lyrBare(title);
    let out = [];
    let source = "";
    let matched = "";
    if (want) {
      const deadline = Date.now() + 12e3;
      try {
        const h1 = { "user-agent": "Mozilla/5.0", referer: "https://y.qq.com/" };
        const q = encodeURIComponent(want + (artist ? " " + artist : ""));
        const jr = await (await fetch(`https://c.y.qq.com/soso/fcgi-bin/client_search_cp?w=${q}&format=json&n=8&cr=1&t=0`, { headers: h1, signal: AbortSignal.timeout(6e3) })).json();
        for (const c of (jr?.data?.song?.list ?? []).slice(0, 5)) {
          if (Date.now() > deadline) break;
          const name2 = String(c.songname ?? "");
          const names = (c.singer ?? []).map((x) => String(x.name ?? "")).filter(Boolean);
          if (!acceptLyricCandidate(name2, names, want, artist)) continue;
          const mid = String(c.songmid ?? "");
          if (!mid) continue;
          const lr = await (await fetch(`https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(mid)}&format=json&nobase64=1&g_tk=5381`, { headers: h1, signal: AbortSignal.timeout(6e3) })).json();
          const ls = parseLrcLines(String(lr?.lyric ?? "").replace(/<br>/g, "\n"), want);
          if (ls.length >= 6) {
            out = ls;
            source = "qq";
            matched = `${name2} - ${names.join("/")}`;
            break;
          }
        }
      } catch {
      }
      if (!out.length && artist && Date.now() < deadline) {
        try {
          const h2 = { "user-agent": "Mozilla/5.0", referer: "https://music.163.com/" };
          const nr = await (await fetch(`https://music.163.com/api/search/get?s=${encodeURIComponent(want + " " + artist)}&type=1&limit=6`, { headers: h2, signal: AbortSignal.timeout(6e3) })).json();
          for (const c of (nr?.result?.songs ?? []).slice(0, 5)) {
            if (Date.now() > deadline) break;
            const name2 = String(c.name ?? "");
            const names = (c.artists ?? []).map((x) => String(x.name ?? "")).filter(Boolean);
            if (!acceptLyricCandidate(name2, names, want, artist)) continue;
            const lr = await (await fetch(`https://music.163.com/api/song/lyric?id=${encodeURIComponent(String(c.id))}&lv=1&tv=-1`, { headers: h2, signal: AbortSignal.timeout(6e3) })).json();
            const ls = parseLrcLines(String(lr?.lrc?.lyric ?? ""), want);
            if (ls.length >= 6) {
              out = ls;
              source = "net";
              matched = `${name2} - ${names.join("/")}`;
              break;
            }
          }
        } catch {
        }
      }
    }
    return { lyrics: out, source, matched };
  };
  route("/api/dsh-xiaoman-cover/local-scan", ["POST"], async (request) => {
    try {
      const body = await request.json().catch(() => ({}));
      const fs2 = await import("node:fs");
      const pth = await import("node:path");
      const raw2 = String(body.path ?? "").trim();
      if (!raw2 || !pth.isAbsolute(raw2) || !fs2.existsSync(raw2)) return json({ ok: false, error: "\u627E\u4E0D\u5230\u8FD9\u4E2A\u6587\u4EF6\u6216\u6587\u4EF6\u5939" }, 400);
      const exts = /\.(mp3|flac|wav|m4a|aac|ogg)$/i;
      const MAX = 300;
      const out = [];
      const pushFile = (f) => {
        if (out.length >= MAX) return;
        const base = pth.basename(f, pth.extname(f));
        const pa = parseArtistTitle(base);
        out.push({ path: f, title: pa.title || base, artist: pa.artist });
      };
      const walk = (d, depth) => {
        if (out.length >= MAX) return;
        let es;
        try {
          es = fs2.readdirSync(d, { withFileTypes: true });
        } catch {
          return;
        }
        es.sort((a, b) => a.name.localeCompare(b.name));
        for (const e of es) {
          if (out.length >= MAX) return;
          const fp = pth.join(d, e.name);
          if (e.isFile() && exts.test(e.name)) pushFile(fp);
          else if (e.isDirectory() && depth > 0 && !e.name.startsWith(".") && e.name !== "node_modules") walk(fp, depth - 1);
        }
      };
      const st = fs2.statSync(raw2);
      if (st.isFile()) {
        if (!exts.test(raw2)) return json({ ok: false, error: "\u4E0D\u662F\u652F\u6301\u7684\u97F3\u9891\u6587\u4EF6" }, 400);
        pushFile(raw2);
      } else if (st.isDirectory()) walk(raw2, 2);
      else return json({ ok: false, error: "\u627E\u4E0D\u5230\u8FD9\u4E2A\u6587\u4EF6\u6216\u6587\u4EF6\u5939" }, 400);
      return json({ ok: true, files: out, truncated: out.length >= MAX });
    } catch (e) {
      return json({ ok: false, error: String(e.message || e).slice(-160) }, 500);
    }
  });
  route("/api/dsh-xiaoman-cover/local-audio", ["GET"], async (request) => {
    try {
      const raw2 = (new URL(request.url).searchParams.get("path") ?? "").trim();
      const fs2 = await import("node:fs");
      const pth = await import("node:path");
      const { Readable: Readable4 } = await import("node:stream");
      if (!raw2 || !pth.isAbsolute(raw2) || !fs2.existsSync(raw2) || !fs2.statSync(raw2).isFile()) return json({ ok: false, error: "\u627E\u4E0D\u5230\u97F3\u9891\u6587\u4EF6" }, 404);
      const ext = pth.extname(raw2).toLowerCase();
      const mime = { ".mp3": "audio/mpeg", ".flac": "audio/flac", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg" };
      if (!mime[ext]) return json({ ok: false, error: "\u4E0D\u652F\u6301\u7684\u97F3\u9891\u683C\u5F0F" }, 400);
      const size = fs2.statSync(raw2).size;
      const badRange = () => new Response(null, { status: 416, headers: { "content-range": `bytes */${size}`, "accept-ranges": "bytes" } });
      if (size <= 0) return badRange();
      const mk = (start, end, status) => {
        const headers = { "content-type": mime[ext], "content-length": String(end - start + 1), "accept-ranges": "bytes", "cache-control": "no-store" };
        if (status === 206) headers["content-range"] = `bytes ${start}-${end}/${size}`;
        return new Response(Readable4.toWeb(fs2.createReadStream(raw2, { start, end })), { status, headers });
      };
      const range = request.headers.get("range");
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
        if (!m || !m[1] && !m[2]) return badRange();
        let start;
        let end;
        if (!m[1]) {
          const n = parseInt(m[2], 10);
          if (!Number.isFinite(n) || n <= 0) return badRange();
          start = Math.max(0, size - n);
          end = size - 1;
        } else {
          start = parseInt(m[1], 10);
          end = m[2] ? Math.min(size - 1, parseInt(m[2], 10)) : size - 1;
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return badRange();
        }
        return mk(start, end, 206);
      }
      return mk(0, size - 1, 200);
    } catch (e) {
      return json({ ok: false, error: String(e.message || e).slice(-160) }, 500);
    }
  });
  route("/api/dsh-xiaoman-cover/local-lyrics", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const r = await lyrFind(String(body.title ?? ""), String(body.artist ?? ""));
    return json({ ok: true, found: r.lyrics.length > 0, ...r });
  });
  route("/api/dsh-xiaoman-cover/lyrics-match", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id ?? "");
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const root = songsDirOf(settings);
    const dir = join23(root, id);
    if (!dir.startsWith(root + sep2)) return json({ ok: false, error: "bad id" }, 400);
    let song = {};
    try {
      song = JSON.parse(await readFile10(join23(dir, "song.json"), "utf8"));
    } catch {
      return json({ ok: false, error: "\u8FD9\u9996\u4E0D\u5728\u672C\u673A\u6B4C\u5E93" }, 404);
    }
    if (Array.isArray(song.lyrics) && song.lyrics.length) return json({ ok: true, found: true, cached: true, lyrics: song.lyrics });
    const parsed = parseArtistTitle(String(song.title ?? ""));
    const artist = String(song.artist ?? "").trim() || parsed.artist;
    const r = await lyrFind(parsed.title || String(song.title ?? ""), artist);
    if (!r.lyrics.length) return json({ ok: true, found: false, lyrics: [] });
    song.lyrics = r.lyrics;
    if (!String(song.artist ?? "").trim() && parsed.artist) song.artist = parsed.artist;
    song.lyricsFrom = { found: true, source: r.source, method: "lrc-title", matched: r.matched, reason: null };
    try {
      await writeFile9(join23(dir, "song.json"), JSON.stringify(song, null, 2), "utf-8");
    } catch {
      return json({ ok: false, error: "\u6B4C\u8BCD\u5B58\u4E0D\u8FDB\u53BB" }, 500);
    }
    return json({ ok: true, found: true, source: r.source, matched: r.matched, lyrics: r.lyrics });
  });
  route("/api/dsh-xiaoman-cover/song-import", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const file2 = String(body.file ?? "");
    const ext = (/\.(wav|mp3|flac|m4a|aac|ogg)$/i.exec(file2) ?? [""])[0].toLowerCase();
    if (!file2 || !ext || !existsSync15(file2)) return json({ ok: false, error: "\u6CA1\u627E\u5230\u8FD9\u4E2A\u97F3\u9891\u6587\u4EF6" }, 400);
    const root = songsDirOf(settings);
    const base = basename4(file2, ext);
    const safe = base.replace(/[^\w\u4e00-\u9fa5.-]+/g, "-").slice(0, 50) || "song";
    const normPath = (v) => process.platform === "win32" ? resolve5(v).toLowerCase() : resolve5(v);
    let id = `orig-${safe}`;
    const firstTarget = join23(root, id, `original${ext}`);
    const sameFile = existsSync15(firstTarget) && normPath(file2) === normPath(firstTarget);
    if (existsSync15(join23(root, id, "song.json")) && !sameFile) {
      const st = statSync7(file2);
      id = `orig-${safe}-${createHash6("sha1").update(`${resolve5(file2).toLowerCase()}|${st.size}|${st.mtimeMs}`).digest("hex").slice(0, 8)}`;
    }
    const dir = join23(root, id);
    const target = join23(dir, `original${ext}`);
    await mkdir9(dir, { recursive: true });
    if (normPath(file2) !== normPath(target)) await copyFile8(file2, target);
    const parsed = parseArtistTitle(String(body.title ?? "").trim() || base);
    const title = cleanTitle(parsed.title || base);
    const artist = parsed.artist;
    let prev = {};
    try {
      prev = JSON.parse(await readFile10(join23(dir, "song.json"), "utf-8"));
    } catch {
    }
    const merged = { ...prev };
    for (const k of ["lyrics", "lyricsFrom", "bpm", "beats", "downbeats", "sections", "durationSec", "keyShift"]) if (prev[k] !== void 0) merged[k] = prev[k];
    merged.title = title;
    merged.artist = artist || String(prev.artist ?? "");
    merged.who = "\u672C\u5730";
    merged.kind = "original";
    merged.source = prev.source ?? "local";
    merged.durationSec = Number(prev.durationSec) || 0;
    merged.learnedAt = Number(prev.learnedAt) || Date.now();
    await writeFile9(join23(dir, "song.json"), JSON.stringify(merged, null, 2), "utf-8");
    return json({ ok: true, id, title, artist: merged.artist });
  });
  route("/api/dsh-xiaoman-cover/browse", ["GET"], async (request) => {
    const raw2 = new URL(request.url).searchParams.get("path") ?? "";
    const pickPath = (() => {
      const t = raw2.trim().replace(/^["'“”]+|["'“”]+$/g, "");
      if (process.platform !== "win32") return t;
      if (/^[a-zA-Z]$/.test(t)) return `${t.toUpperCase()}:\\`;
      if (/^[a-zA-Z]:$/.test(t)) return `${t.toUpperCase()}\\`;
      return t;
    })();
    let pick = pickPath;
    if (pick === "@corpus") {
      let latest = "";
      try {
        const tr = join23(dataDir, "voices", "train");
        const dirs2 = readdirSync4(tr).filter((x) => x.startsWith("corpus-")).sort();
        latest = dirs2.length ? join23(tr, dirs2[dirs2.length - 1]) : "";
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
          if (existsSync15(d)) places.push(place(`${String.fromCharCode(c)} \u76D8`, d));
        }
      } else {
        for (const m of [join23(homedir(), "Music"), join23(homedir(), "\u97F3\u4E50")]) {
          if (existsSync15(m)) {
            places.push(place("\u97F3\u4E50", m));
            break;
          }
        }
        try {
          for (const e of readdirSync4("/mnt", { withFileTypes: true })) {
            if (e.isDirectory() && !e.name.startsWith(".")) {
              const p2 = join23("/mnt", e.name);
              places.push(place(/^[A-Za-z]$/.test(e.name) ? `${e.name.toUpperCase()} \u76D8` : e.name, p2));
            }
          }
        } catch {
        }
        try {
          for (const u of readdirSync4("/media", { withFileTypes: true })) {
            if (!u.isDirectory()) continue;
            const up = join23("/media", u.name);
            let subs = [];
            try {
              subs = readdirSync4(up).filter((x) => !x.startsWith("."));
            } catch {
            }
            if (!subs.length) {
              places.push(place(u.name, up));
              continue;
            }
            for (const sub of subs) places.push(place(sub.length > 14 ? sub.slice(0, 14) + "\u2026" : sub, join23(up, sub)));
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
    const musicDir = join23(homedir(), "Music");
    const target = pick ? resolve5(pick) : existsSync15(musicDir) ? musicDir : homedir();
    const dirs = [];
    const files = [];
    try {
      for (const e of await readdir8(target, { withFileTypes: true })) {
        if (e.name.startsWith(".")) continue;
        const p = join23(target, e.name);
        if (e.isDirectory()) {
          dirs.push(p);
          continue;
        }
        if (extRe.test(e.name)) {
          const st = await stat8(p).catch(() => null);
          if (st) files.push({ name: e.name, path: p, size: st.size });
        }
      }
    } catch (err) {
      return json({ ok: false, error: `\u8BFB\u4E0D\u4E86\u8FD9\u4E2A\u76EE\u5F55\uFF1A${err.message}` }, 400);
    }
    const atRoot = process.platform === "win32" ? /^[A-Za-z]:\\?$/.test(target) : target === "/";
    return json({ ok: true, dir: target, parent: atRoot ? "@drives" : dirname4(target), dirs: dirs.sort().slice(0, 300), files: files.slice(0, 500) });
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
        return String(JSON.parse(readFileSync11(join23(assetsDir, "..", "package.json"), "utf-8")).version || "");
      } catch {
        return "";
      }
    })();
    if (!force && updateCache && Date.now() - updateCache.at < 6 * 36e5 && updateCache.local === pkgVersion) {
      return json({ ok: true, ...updateCache, update: !!updateCache.latest && cmpVer(updateCache.latest, updateCache.local) > 0 });
    }
    let latest = null;
    for (const url of ["https://registry.npmmirror.com/dsh-xiaoman-cover/latest", "https://registry.npmjs.org/dsh-xiaoman-cover/latest"]) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(5e3) });
        if (r.ok) {
          const j = await r.json();
          const v = String(j.version || "");
          if (v && (!latest || cmpVer(v, latest) > 0)) latest = v;
        }
      } catch {
      }
    }
    const isNewer = !!latest && cmpVer(latest, pkgVersion) > 0;
    const notes = isNewer ? await fetchChangelogNotes(latest) : [];
    updateCache = { at: Date.now(), local: pkgVersion, latest, notes };
    return json({ ok: true, ...updateCache, update: isNewer });
  });
  route("/api/dsh-xiaoman-cover/audio", ["GET"], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const file2 = await library.audioPath(id);
    const type = file2 ? audioContentType(file2) : "audio/mpeg";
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
  const stemsIn = async (edit) => (await Promise.all(STEMS.map(async ([k, f]) => await stat8(join23(edit, f)).then(() => true, () => false) ? k : null))).filter((k) => !!k);
  runtime.pitch = {
    async open(id) {
      const { dir, edit } = await editable(id);
      const [raw2, plan, state, song] = await Promise.all([readNpy(join23(edit, "raw.npy")), readNpy(join23(edit, "plan.npy")), readEditState(dir), library.detail(id)]);
      if (!raw2 || !song) throw new Error("\u8FD9\u9996\u7684\u97F3\u9AD8\u8BFB\u4E0D\u5230");
      return { song, raw: raw2, plan, state };
    },
    async save(id, ops, key) {
      await studio.ensureBridge();
      const { dir, edit, rt } = await editable(id);
      const [raw2, plan, state] = await Promise.all([readNpy(join23(edit, "raw.npy")), readNpy(join23(edit, "plan.npy")), readEditState(dir)]);
      if (!raw2) throw new Error("\u8FD9\u9996\u7684\u97F3\u9AD8\u8BFB\u4E0D\u5230");
      const k = Math.max(-24, Math.min(24, Math.round(key)));
      await writeEditState(dir, { ...state, key: k, ops: ops.slice(0, 2e3) });
      const f0 = await applyOpsWithEngine(rt, pitchEngineScript, raw2, plan, ops.slice(0, 2e3));
      const out = await worker.call(rt, { cmd: "save", dir: edit, cfg: rt.cfg, f0: b64(f0), key: k });
      void studio.stopBridge();
      pushCommand({ type: "edited", songId: id });
      return { sec: out.sec };
    }
  };
  const measuringPitch = /* @__PURE__ */ new Set();
  route("/api/dsh-xiaoman-cover/edit", ["GET"], async (request) => {
    const id = idOf(request);
    try {
      const { dir, edit, rt } = await editable(id);
      const [raw2, plan, state, song] = await Promise.all([readNpy(join23(edit, "raw.npy")), readNpy(join23(edit, "plan.npy")), readEditState(dir), library.detail(id)]);
      if (!raw2) {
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
        durationSec: Math.round(raw2.length / 100 * 10) / 10,
        frames: raw2.length,
        raw: b64(raw2),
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
    return new Response(await readFile10(out.file), { headers: { "content-type": "image/png", "cache-control": "private, max-age=600" } });
  });
  route("/api/dsh-xiaoman-cover/edit-audio", ["GET"], async (request) => {
    const q = new URL(request.url).searchParams;
    const { edit, rt } = await editable(idOf(request));
    const name2 = q.get("name");
    const stem = STEMS.find(([k]) => k === name2);
    if (stem) return serveFile(request, join23(edit, stem[1]), stem[2]);
    if (name2 === "phrase") return serveFile(request, join23(edit, "phrase.wav"), "audio/wav", "no-store");
    if (name2 === "accomp") {
      const out = await worker.call(rt, { cmd: "accomp", dir: edit, key: Number(q.get("key")) || 0 });
      return serveFile(request, out.file, "audio/mpeg");
    }
    return json({ ok: false, error: "bad name" }, 400);
  });
  route("/api/dsh-xiaoman-cover/edit-phrase", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    await studio.ensureBridge();
    const { edit, rt } = await editable(body.id ?? null);
    let f0 = f0In(body.f0);
    if (Array.isArray(body.ops)) {
      const [raw2, plan] = await Promise.all([readNpy(join23(edit, "raw.npy")), readNpy(join23(edit, "plan.npy"))]);
      if (!raw2) return json({ ok: false, error: "\u8FD9\u9996\u7684\u97F3\u9AD8\u8BFB\u4E0D\u5230" }, 400);
      f0 = b64(await applyOpsWithEngine(rt, pitchEngineScript, raw2, plan, body.ops.slice(0, 2e3)));
    }
    if (!f0 || !(Number(body.end) > Number(body.start))) return json({ ok: false, error: "\u8981\u6E32\u67D3\u54EA\u4E00\u6BB5\uFF1F" }, 400);
    const out = await worker.call(rt, { cmd: "phrase", dir: edit, cfg: rt.cfg, start: Number(body.start), end: Math.min(Number(body.end), Number(body.start) + 60), f0, key: Number(body.key) || 0 });
    return json({ ok: true, start: out.start, end: out.end, renderSec: out.renderSec });
  });
  route("/api/dsh-xiaoman-cover/edit-save", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    await studio.ensureBridge();
    const { dir, edit, rt } = await editable(body.id ?? null);
    let f0 = f0In(body.f0);
    if (Array.isArray(body.ops)) {
      const [raw2, plan] = await Promise.all([readNpy(join23(edit, "raw.npy")), readNpy(join23(edit, "plan.npy"))]);
      if (!raw2) return json({ ok: false, error: "\u8FD9\u9996\u7684\u97F3\u9AD8\u8BFB\u4E0D\u5230" }, 400);
      f0 = b64(await applyOpsWithEngine(rt, pitchEngineScript, raw2, plan, body.ops.slice(0, 2e3)));
    }
    if (!f0) return json({ ok: false, error: "\u6CA1\u6709\u97F3\u9AD8" }, 400);
    const key = Math.max(-24, Math.min(24, Math.round(Number(body.key) || 0)));
    const state = await readEditState(dir);
    await writeEditState(dir, { ...state, key, ops: Array.isArray(body.ops) ? body.ops.slice(0, 2e3) : state.ops });
    const out = await worker.call(rt, { cmd: "save", dir: edit, cfg: rt.cfg, f0, key });
    void studio.stopBridge();
    return json({ ok: true, sec: out.sec, editedAt: out.editedAt });
  });
  route("/api/dsh-xiaoman-cover/edit-auto", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    try {
      const { edit, rt } = await editable(body.id ?? null);
      const params = body.params && typeof body.params === "object" ? body.params : void 0;
      const out = await autoTuneWithEngine(rt, pitchEngineScript, edit, params);
      return json({ ok: true, plan: b64(out.plan), report: out.report });
    } catch (err) {
      return json({ ok: false, error: err.message }, 500);
    }
  });
  route("/api/dsh-xiaoman-cover/cover", ["GET"], async (request) => {
    const id = idOf(request);
    if (!validId(id)) return json({ ok: false, error: "bad id" }, 400);
    const song = await library.detail(id);
    const bvid = song?.bvid ?? /^(BV[0-9A-Za-z]{10})-p\d+$/.exec(id)?.[1] ?? null;
    const bytes = bvid ? await covers.get(bvid) : null;
    if (bytes) return new Response(bytes, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" } });
    const jpg = (b, maxAge = 60) => new Response(b, { headers: { "content-type": "image/jpeg", "cache-control": `private, max-age=${maxAge}` } });
    const ownCoverDir = join23(songsDirOf(settings), id);
    const readOnlyLib = !!song && !existsSync15(ownCoverDir);
    const coverDir = readOnlyLib ? join23(dataDir, "cover-cache", id) : ownCoverDir;
    const onlineCache = join23(coverDir, "cover.online.jpg");
    const cachedOnline = await readFile10(onlineCache).catch(() => null);
    if (cachedOnline) return jpg(cachedOnline);
    if (song && (existsSync15(coverDir) || readOnlyLib)) {
      const parsedCov = parseArtistTitle(song.title ?? "");
      const artistIn = (song.artist ?? "").trim();
      const cArtist = artistIn || parsedCov.artist;
      const cleanForSearch = (v) => {
        const out = v.replace(/[（(【\[]/g, " ").replace(/[）)】\]]/g, " ").replace(/\s*[-–—_]\s*《[^》]*》.*$/, "").replace(/\s*[-–—_]\s*[^-–—_]{0,40}(主题曲|插曲|片尾曲|片头曲|推广曲|宣传曲|概念曲|人物曲|情感曲|定情曲|电视剧|电影|OST|原声).*$/i, "").replace(/《[^》]*》.*$/, "").replace(/\s+/g, " ").trim();
        return out || v.trim();
      };
      const cTitle = cleanForSearch(parsedCov.title || (song.title ?? ""));
      const dur = song.durationSec;
      const online = cArtist ? await covers.search(cTitle, cArtist, dur).catch(() => null) : await covers.search(cTitle, "", dur).catch(() => null);
      if (online) {
        await mkdir9(coverDir, { recursive: true }).catch(() => {
        });
        await writeFile9(onlineCache, online).catch(() => {
        });
        return jpg(online);
      }
      await mkdir9(coverDir, { recursive: true }).catch(() => {
      });
      const genFile = join23(coverDir, "cover.gen.jpg");
      const cachedGen = await readFile10(genFile).catch(() => null);
      if (cachedGen) return jpg(cachedGen);
      const py = join23(dataDir, "engine", "venv", process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python");
      if (existsSync15(py)) {
        await new Promise((resolve6) => {
          const child = spawn10(py, [join23(assetsDir, "sing", "cover_gen.py"), "--title", song.title, "--artist", song.artist ?? "", "--out", genFile], {
            cwd: assetsDir,
            stdio: "ignore",
            windowsHide: true
          });
          const timer = setTimeout(() => {
            child.kill();
            resolve6();
          }, 3e4);
          child.on("close", () => {
            clearTimeout(timer);
            resolve6();
          });
          child.on("error", () => {
            clearTimeout(timer);
            resolve6();
          });
        });
        const made = await readFile10(genFile).catch(() => null);
        if (made) return jpg(made);
      }
    }
    const fallback = await readFile10(join23(assetsDir, "default-cover.jpg")).catch(() => null);
    if (fallback) return new Response(fallback, { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=60" } });
    return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  });
  route("/api/dsh-xiaoman-cover/asset", ["GET"], async (request) => {
    const name2 = new URL(request.url).searchParams.get("name");
    if (!name2 || !/^[\w.-]{1,80}$/.test(name2) || name2.startsWith(".")) return json({ ok: false, error: "bad name" }, 400);
    const file2 = join23(assetsDir, name2);
    if (!await stat8(file2).then((s) => s.isFile(), () => false)) return json({ ok: false, error: "\u6CA1\u6709\u8FD9\u4E2A\u6587\u4EF6" }, 404);
    const type = ASSET_TYPES[name2.slice(name2.lastIndexOf(".")).toLowerCase()] ?? "application/octet-stream";
    return new Response(await readFile10(file2), { headers: { "content-type": type, "cache-control": "private, max-age=600" } });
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
      if (body.recipe !== void 0 && !validRecipeChoice(body.recipe)) return json({ ok: false, error: "\u914D\u65B9\u4E0D\u5BF9\uFF08id \u6216\u81EA\u5B9A\u4E49\u7ED3\u6784\u4E0D\u5408\u6CD5\uFF09" }, 400);
      if (body.recipe?.id === "custom" && body.recipe.custom) {
        try {
          body.recipe = { id: "custom", custom: normalizeUse(body.recipe.custom) };
        } catch (err) {
          return json({ ok: false, error: err.message || "\u81EA\u5B9A\u4E49\u914D\u65B9\u53C2\u6570\u4E0D\u5BF9" }, 400);
        }
      }
      const bodyPaths = body.paths && typeof body.paths === "object" && !Array.isArray(body.paths) ? body.paths : {};
      const merge = () => normalize({ ...settings, ...body, paths: { ...settings.paths, ...bodyPaths } });
      const prevPitch = settings.pitchEngine;
      const preview = merge();
      if (body.pitchEngine !== void 0 && preview.pitchEngine !== prevPitch) {
        try {
          if (preview.pitchEngine === "pitchy-sing" || preview.pitchEngine === "judge") await studio.shelf.download("pitchy-sing", studio.mirror);
          await studio.setup.ensurePitchBackend(preview.pitchEngine);
        } catch (e) {
          return json({ ok: false, error: "\u8FD9\u4E2A\u97F3\u9AD8\u63D0\u53D6\u5668\u6CA1\u51C6\u5907\u6210\uFF1A" + (e.message || String(e)).slice(-240) }, 500);
        }
      }
      if (body.separatorEngine !== void 0 && preview.separatorEngine === "uvr6") {
        try {
          await studio.setup.ensureUvr6Runtime();
        } catch (e) {
          return json({ ok: false, error: "UVR6 \u63A8\u7406\u73AF\u5883\u6CA1\u51C6\u5907\u6210\uFF1A" + (e.message || String(e)).slice(-240) }, 500);
        }
      }
      const next = merge();
      if (body.uvr6Model !== void 0 && body.uvr6EnsembleModels === void 0) next.uvr6EnsembleModels = [];
      settings = next;
      await save();
      library.setDirs(libraryDirs(settings));
      if (settings.pitchEngine !== prevPitch) {
        try {
          const base = studio.svcBase();
          await fetch(base + "/stop-engine", { method: "POST", headers: { ...studio.bridgeToken() ? { "x-svc-token": studio.bridgeToken() } : {} }, signal: AbortSignal.timeout(5e3) });
        } catch {
        }
      }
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
        const raw2 = String(e.message || e);
        const hint = /yt-dlp|not found|not recognized|ENOENT/i.test(raw2) ? "\uFF08\u8FD9\u53F0\u673A\u5668\u6CA1\u88C5 yt-dlp\uFF0C\u88C5\u4E86\u624D\u80FD\u641C YouTube\uFF09" : "\uFF08\u7F51\u7EDC\u6216 yt-dlp \u7684\u95EE\u9898\uFF09";
        return json({ ok: false, error: "YouTube \u641C\u4E0D\u5230" + hint + "\uFF1A" + raw2.slice(-160) }, 502);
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
  route("/api/dsh-xiaoman-cover/rerun", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id ?? "").trim();
    const step = String(body.step ?? "").trim();
    if (!id || !step || !learner) return json({ ok: false, error: "\u8981\u6307\u5B9A\u6B4C\u66F2\u548C\u8282\u70B9" }, 400);
    try {
      return json({ ok: true, job: learner.rerun(id, step) });
    } catch (err) {
      return json({ ok: false, error: String(err?.message ?? err) }, 400);
    }
  });
  route("/api/dsh-xiaoman-cover/player", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    const action = String(body.action ?? "").trim();
    const allowed = ["play", "pause", "resume", "stop", "next", "prev", "seek", "volume"];
    if (!allowed.includes(action)) return json({ ok: false, error: "\u4E0D\u8BA4\u8BC6\u8FD9\u4E2A\u52A8\u4F5C" }, 400);
    pushCommand({ type: action, ...body.song ? { songId: String(body.song) } : {}, ...typeof body.value === "number" ? { value: body.value } : {} });
    return json({ ok: true });
  });
  route("/api/dsh-xiaoman-cover/cache", ["GET"], async () => json({ ok: true, ...workCacheStats(songsDirOf(settings)) }));
  route("/api/dsh-xiaoman-cover/cache-clear", ["POST"], async () => {
    const protect = (learner?.jobs ?? []).filter((j) => j.state === "running" || j.state === "queued").map((j) => j.id);
    const res = clearWorkCache(songsDirOf(settings), protect);
    return json({ ok: true, ...res, ...workCacheStats(songsDirOf(settings)) });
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
      const size = statSync7(ckpt).size;
      const ino = statSync7(ckpt).ino;
      const hit = (await studio.voices.list()).find((v) => {
        try {
          const st = statSync7(v.model);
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
    await studio.ensureBridge();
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
    const root = resolve5(dataDir);
    const target = want ? resolve5(want) : root;
    if (target.toLowerCase() !== root.toLowerCase() && !target.toLowerCase().startsWith(root.toLowerCase() + sep2.toLowerCase())) {
      return json({ ok: false, error: "\u53EA\u80FD\u6253\u5F00\u63D2\u4EF6\u81EA\u5DF1\u7684\u6570\u636E\u76EE\u5F55" }, 403);
    }
    await mkdir9(target, { recursive: true }).catch(() => {
    });
    if (process.platform === "win32") {
      spawn10("explorer.exe", [target], { detached: true, stdio: "ignore", windowsHide: false }).unref();
    } else {
      spawn10(process.platform === "darwin" ? "open" : "xdg-open", [target], { detached: true, stdio: "ignore" }).unref();
    }
    return json({ ok: true, path: target });
  });
  route("/api/dsh-xiaoman-cover/dataset", ["GET"], async () => {
    const snap = datasetPrep?.snapshot() ?? { job: null };
    if (snap.job) return json({ ok: true, ...snap });
    const base = join23(dataDir, "voices", "train");
    const entries = await readdir8(base, { withFileTypes: true }).catch(() => []);
    let best = null;
    for (const e of entries) {
      if (!e.isDirectory() || !e.name.startsWith("corpus-")) continue;
      const dir = join23(base, e.name);
      const st = await stat8(dir).catch(() => null);
      if (!st) continue;
      if (!best || st.mtimeMs > best.mtime) best = { dir, mtime: st.mtimeMs };
    }
    if (!best) return json({ ok: true, job: null });
    const segs = (await readdir8(best.dir).catch(() => [])).filter((n) => /^seg-\d+\.wav$/i.test(n)).length;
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
        const tr = join23(dataDir, "voices", "train");
        const dirs = readdirSync4(tr).filter((x) => x.startsWith("corpus-")).sort();
        if (!dirs.length) return json({ ok: false, error: "\u8FD8\u6CA1\u6709\u5E72\u58F0\u8BED\u6599\uFF1A\u5148\u5728\u4E0A\u9762\u9009\u6B4C\u62C6\uFF0C\u6216\u9009\u4E00\u4E2A\u5E72\u58F0\u76EE\u5F55\u518D\u5F00\u59CB\u8BAD\u7EC3" }, 400);
        body.datasetDir = join23(tr, dirs[dirs.length - 1]);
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
    if (!validRecipeChoice(body)) return json({ ok: false, error: body.id === "custom" ? "\u81EA\u5B9A\u4E49\u914D\u65B9\u7ED3\u6784\u4E0D\u5BF9" : "\u6CA1\u6709\u8FD9\u4E2A\u914D\u65B9" }, 400);
    if (body.id !== "custom" && !studio.catalog.recipes.some((r) => r.id === body.id)) return json({ ok: false, error: "\u6CA1\u6709\u8FD9\u4E2A\u914D\u65B9" }, 400);
    if (body.id === "custom" && body.custom) {
      try {
        body.custom = normalizeUse(body.custom);
      } catch (err) {
        return json({ ok: false, error: err.message || "\u81EA\u5B9A\u4E49\u914D\u65B9\u53C2\u6570\u4E0D\u5BF9" }, 400);
      }
    }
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
    const dirs = (Array.isArray(body.dirs) ? body.dirs : []).filter((d) => typeof d === "string" && !!d.trim());
    if (!dirs.length) return json({ ok: false, error: "\u8981\u4ECE\u54EA\u4E2A\u6587\u4EF6\u5939\u5BFC\u5165\uFF1F" }, 400);
    return json({ ok: true, imported: await studio.shelf.importFrom(dirs) });
  });
  function inspectCkpt(file2) {
    const py = join23(dataDir, "engine", "venv", process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python");
    const script = join23(assetsDir, "inspect_ckpt.py");
    if (!existsSync15(py) || !existsSync15(script)) return Promise.resolve("unknown");
    return new Promise((resolve6) => {
      let out = "";
      const child = spawn10(py, ["-u", script, file2], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
      const done = (v) => {
        try {
          child.kill();
        } catch {
        }
        resolve6(v);
      };
      child.stdout?.on("data", (d) => {
        out += d.toString();
      });
      child.on("close", () => {
        const line = out.trim().split("\n").pop() ?? "{}";
        try {
          resolve6(String(JSON.parse(line).kind ?? "unknown"));
        } catch {
          resolve6("unknown");
        }
      });
      child.on("error", () => resolve6("unknown"));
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
    const v = (await studio.voices.list()).find((x) => x.id === id);
    let ckpt = settings.paths?.svcCkpt ?? "";
    if (v?.model) {
      try {
        ckpt = await toBridgeExp(v.model, id);
      } catch {
      }
    }
    settings = normalize({ ...settings, voice: id, paths: { ...settings.paths, svcCkpt: ckpt } });
    await save();
    if (ckpt) studio.syncSvcModel(settings.paths);
    const kind = await inspectCkpt(String(body.path));
    return json({ ok: true, id, kind });
  });
  route("/api/dsh-xiaoman-cover/voice-use", ["POST"], async (request) => {
    const body = await request.json().catch(() => ({}));
    let ckpt = body.id ? settings.paths?.svcCkpt ?? "" : "";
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
    try {
      if (body.id) await studio.voices.remove(body.id);
    } catch (e) {
      return json({ ok: false, error: e.message }, 400);
    }
    if (settings.voice === body.id) {
      settings = normalize({ ...settings, voice: null, paths: { ...settings.paths, svcCkpt: "" } });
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
    const dir = join23(songsDirOf(settings), id);
    if (!existsSync15(dir)) return json({ ok: false, error: "\u8FD9\u9996\u6B4C\u7684\u76EE\u5F55\u4E0D\u5B58\u5728" }, 404);
    spawn10(process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open", [dir], { detached: true, stdio: "ignore" }).unref();
    return json({ ok: true, dir });
  });
}
export {
  apply,
  audioContentType,
  clampMaxSec,
  hostDenied,
  inject,
  name,
  validRecipeChoice
};
//# sourceMappingURL=index.js.map
