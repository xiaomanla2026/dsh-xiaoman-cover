import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, appendFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PORT = Number(process.env.PORT || 9881);
const HOME = process.env.SVC_HOME || path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(HOME, 'work');
const LOG = path.join(HOME, 'svc-bridge.log');
const ENGINE_LOG = path.join(HOME, 'engine.log');

const DSVC_HOME = process.env.DSVC_HOME || '';
const DSVC_PY = process.env.DSVC_PY || 'python';
const DSVC_SERVER = (() => {
  if (process.env.DSVC_SERVER) return process.env.DSVC_SERVER;
  if (!DSVC_HOME) return '';
  // 新装的引擎是官方 6.3 的 ddsp_server.py；老装的是 dsvc_server.py
  const ddsp = path.join(DSVC_HOME, 'ddsp_server.py');
  return existsSync(ddsp) ? ddsp : path.join(DSVC_HOME, 'dsvc_server.py');
})();
const ENGINE = process.env.ENGINE || 'http://127.0.0.1:6844';
const IDLE_MS = Number(process.env.SVC_IDLE_MS || 10 * 60 * 1000);   // 空闲这么久就把引擎退掉、把显存还回去（下次换声再花十几秒加载）
const LOAD_WAIT_MS = Number(process.env.SVC_LOAD_WAIT_MS || 240000);

// 没配 DSVC_HOME 也能起：这时桥只当转发器（把 /convert 转给 ENGINE 上已有的服务），
// 不自己拉引擎。学歌时如果这个地址上也没人，会报「没配换声引擎」而不是整个桥挂掉。
const CAN_SPAWN = !!DSVC_HOME;
if (!CAN_SPAWN) {
  console.warn('[bridge] 没设 DSVC_HOME：不自己拉引擎，只转发到 ' + ENGINE);
}

mkdirSync(WORK, { recursive: true });

const LOG_CAP = 5 * 1024 * 1024; // 单份日志超过 5MB 就从空开始，别越滚越大
function appendLog(file, text) {
  try {
    if (statSync(file).size > LOG_CAP) writeFileSync(file, '');
  } catch { /* 还没有这个文件 */ }
  appendFileSync(file, text);
}

const MAX_BODY = 512 * 1024 * 1024; // 十分钟的 44.1k wav 也远不到这个数
async function readBody(req) {
  const len = Number(req.headers['content-length'] || 0);
  if (len > MAX_BODY) throw new Error('请求体太大（' + Math.round(len / 1048576) + 'MB）');
  const chunks = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > MAX_BODY) throw new Error('请求体太大');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function log(...args) {
  const line = new Date().toISOString() + ' ' + args.map(String).join(' ');
  appendLog(LOG, line + '\n');
  console.log(line);
}

let chain = Promise.resolve();
function enqueue(fn) {
  const next = chain.then(fn, fn);
  chain = next.then(() => undefined, () => undefined);
  return next;
}

let engine = null;
let enginePid = 0;
let engineReady = false;
/** 换声模型：插件 POST /reload 时填进来，下次起引擎用它（桥进程重启后要再送一次） */
let ckptOverride = '';
let warming = null;
let lastUsed = 0;
let lastError = null;

async function probe() {
  try {
    const r = await fetch(ENGINE + '/health', { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

async function pidOf() {
  try {
    const r = await fetch(ENGINE + '/health', { signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    return Number(j.pid || 0);
  } catch { return 0; }
}

/** 停引擎：自己起的杀子进程；已经在外面跑的（复用的）叫它 /shutdown 自己退。两种下次换声都会自动重起 */
async function stopEngine(why) {
  log(why + '，stopping engine' + (enginePid ? ' pid=' + enginePid : ''));
  if (engine) {
    try { engine.kill(); } catch { /* 已经没了 */ }
  } else if (enginePid) {
    try { await fetch(ENGINE + '/shutdown', { method: 'POST', signal: AbortSignal.timeout(3000) }); } catch { /* 引擎已经不在 */ }
  }
  engine = null;
  enginePid = 0;
  engineReady = false;
  lastUsed = 0;
}

async function startEngine() {
  if (await probe()) {
    engineReady = true;
    enginePid = await pidOf();
    log('engine already listening, reuse' + (enginePid ? ' pid=' + enginePid : ''));
    return;
  }
  if (!CAN_SPAWN) {
    throw new Error('没配换声引擎：设 DSVC_HOME 指向 Diffusion-SVC 项目，或把 ENGINE 指向你自己的换声服务');
  }
  log('engine starting (loading model)');
  engine = spawn(DSVC_PY, ['-u', DSVC_SERVER], {
    cwd: DSVC_HOME,
    env: { ...process.env, ...(ckptOverride ? { DSVC_CKPT: ckptOverride } : {}), MIOPEN_FIND_MODE: 'FAST', MIOPEN_DEBUG_DISABLE_FIND_DB: '1' },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  enginePid = engine.pid || 0;
  engine.stdout.on('data', (d) => appendLog(ENGINE_LOG, d.toString()));
  engine.stderr.on('data', (d) => appendLog(ENGINE_LOG, d.toString()));
  engine.on('error', (e) => {
    log('engine spawn error: ' + e.message);
    engine = null;
    enginePid = 0;
    engineReady = false;
  });
  engine.on('exit', (c) => {
    log('engine exit code=' + c);
    engine = null;
    enginePid = 0;
    engineReady = false;
  });
  const t0 = Date.now();
  while (Date.now() - t0 < LOAD_WAIT_MS) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await probe()) {
      engineReady = true;
      log('engine ready in ' + (Date.now() - t0) + 'ms');
      return;
    }
    if (!engine) throw new Error('engine died during load, see engine.log');
  }
  throw new Error('engine load timeout');
}

function ensureEngine() {
  if (engineReady) return Promise.resolve();
  if (!warming) warming = startEngine().finally(() => { warming = null; });
  return warming;
}

async function convert(buf, key, f0) {
  await ensureEngine();
  lastUsed = Date.now();
  const fd = new FormData();
  fd.append('sampleRate', '44100');
  if (f0) fd.append('f0', String(f0));
  fd.append('sample_method', 'None');
  fd.append('sample_interval', '10');
  fd.append('skip_steps', '0');
  fd.append('fPitchChange', String(key || 0));
  fd.append('sSpeakId', '0');
  fd.append('sample', new Blob([buf], { type: 'audio/wav' }), 'in.wav');
  const r = await fetch(ENGINE + '/voiceChangeModel', {
    method: 'POST',
    body: fd,
    signal: AbortSignal.timeout(300000),
  });
  if (!r.ok) throw new Error('engine ' + r.status + ' ' + (await r.text()).slice(0, 300));
  return Buffer.from(await r.arrayBuffer());
}

setInterval(() => {
  // 复用的外部引擎也要算：engine 是 null 但 enginePid 有值，一样退掉，不然它一直占着显存
  if (!engineReady) return;
  // 刚起还没用过：从现在开始算闲置。否则 lastUsed=0 会被算成闲置了一辈子，模型刚加载完就被停掉
  if (!lastUsed) { lastUsed = Date.now(); return; }
  const idle = Date.now() - lastUsed;
  if (idle < IDLE_MS) return;
  void stopEngine('idle ' + Math.round(idle / 1000) + 's');
}, 30000);

function parseMultipart(buf, boundary) {
  const out = [];
  const sep = Buffer.from('--' + boundary);
  let idx = buf.indexOf(sep);
  while (idx !== -1) {
    const next = buf.indexOf(sep, idx + sep.length);
    if (next === -1) break;
    const chunk = buf.subarray(idx + sep.length, next);
    const he = chunk.indexOf('\r\n\r\n');
    if (he > 0) {
      const headers = chunk.subarray(0, he).toString('utf8');
      let data = chunk.subarray(he + 4);
      if (data.subarray(data.length - 2).toString() === '\r\n') data = data.subarray(0, data.length - 2);
      const name = /name="([^"]*)"/.exec(headers);
      out.push({ name: name ? name[1] : '', headers, data });
    }
    idx = next;
  }
  return out;
}

const server = createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  const json = (code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
  };

  if (req.method === 'GET' && url === '/health') {
    return json(200, {
      ready: true,
      engine: 'dsvc',
      home: DSVC_HOME,
      engineWarm: engineReady,
      ckpt: ckptOverride || null,
      idleMs: lastUsed ? Date.now() - lastUsed : null,
      pid: enginePid,
      lastError,
    });
  }

  if (req.method === 'GET' && url === '/stop-engine') {
    await stopEngine('stopped by request');
    return json(200, { ok: true });
  }

  // 换一个音色模型：插件把训练出来的 .pt 发过来，这里杀掉旧引擎、用新模型后台预热
  if (req.method === 'POST' && url === '/reload') {
    let raw = '';
    for await (const c of req) raw += c;
    let ckpt = '';
    try { ckpt = String(JSON.parse(raw || '{}').ckpt || '').trim(); } catch { /* 当成空 */ }
    if (!ckpt) return json(400, { error: '缺 ckpt：要一个 .pt 的绝对路径' });
    if (!existsSync(ckpt)) return json(400, { error: '这个路径上没有文件：' + ckpt });
    ckptOverride = ckpt;
    if (engine) { try { engine.kill(); } catch {} }
    engine = null;
    engineReady = false;
    log('ckpt -> ' + ckpt + '，后台重新加载');
    void ensureEngine().catch((e) => log('reload failed ' + String((e && e.message) || e)));
    return json(200, { ok: true, ckpt, warm: 'background' });
  }

  if (req.method === 'POST' && url === '/f0') {
    try {
      const buf = await readBody(req);
      const bm = /boundary=(.+)$/.exec(String(req.headers['content-type'] || ''));
      if (!bm) return json(400, { error: '不是 multipart 请求' });
      const file = parseMultipart(buf, bm[1].trim()).find((p) => p.name === 'file');
      if (!file || !file.data.length) return json(400, { error: '没收到 file 字段' });
      await ensureEngine();
      const fd = new FormData();
      fd.append('sample', new Blob([file.data], { type: 'audio/wav' }), 'in.wav');
      const r = await fetch(ENGINE + '/f0', { method: 'POST', body: fd, signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error('engine ' + r.status + ' ' + (await r.text()).slice(0, 200));
      const body = await r.text();
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(body);
      log('f0 ok bytes=' + file.data.length);
    } catch (e) {
      lastError = String((e && e.message) || e).slice(0, 300);
      log('f0 fail ' + lastError);
      return json(500, { error: lastError });
    }
    return;
  }

  if (req.method === 'POST' && url === '/convert') {
    const started = Date.now();
    try {
      const buf = await readBody(req);
      const ct = String(req.headers['content-type'] || '');
      const bm = /boundary=(.+)$/.exec(ct);
      if (!bm) return json(400, { error: '不是 multipart 请求' });
      const parts = parseMultipart(buf, bm[1].trim());
      const file = parts.find((p) => p.name === 'file');
      if (!file || !file.data.length) return json(400, { error: '没收到 file 字段' });
      const pitch = Number((parts.find((p) => p.name === 'pitch') || {}).data?.toString() || 0) || 0;
      const f0 = (parts.find((p) => p.name === 'f0') || {}).data?.toString() || '';
      log('convert in bytes=' + file.data.length + ' pitch=' + pitch + ' f0=' + (f0 ? f0.length : 0) + ' warm=' + engineReady);
      const audio = await enqueue(() => convert(file.data, pitch, f0));
      lastError = null;
      log('convert ok bytes=' + audio.length + ' ms=' + (Date.now() - started));
      res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': audio.length });
      res.end(audio);
    } catch (e) {
      lastError = String((e && e.message) || e).slice(0, 300);
      log('convert fail ' + lastError);
      return json(500, { error: lastError });
    }
    return;
  }

  json(404, { error: 'not found' });
});

server.listen(PORT, '127.0.0.1', () => log('listening on 127.0.0.1:' + PORT));
