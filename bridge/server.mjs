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
  // Newer engine installs use the official DDSP-SVC 6.3 ddsp_server.py; older ones use dsvc_server.py
  const ddsp = path.join(DSVC_HOME, 'ddsp_server.py');
  return existsSync(ddsp) ? ddsp : path.join(DSVC_HOME, 'dsvc_server.py');
})();
const ENGINE = process.env.ENGINE || 'http://127.0.0.1:6844';
const IDLE_MS = Number(process.env.SVC_IDLE_MS || 10 * 60 * 1000);   // shut the engine down after this much idle time to free VRAM (next conversion pays ~10 s to load again)
const LOAD_WAIT_MS = Number(process.env.SVC_LOAD_WAIT_MS || 240000);

// Works without DSVC_HOME: then the bridge is only a forwarder (relays /convert to an existing service on ENGINE),
// and does not start an engine itself. If nobody listens there during learning, it reports "no conversion engine configured" instead of the bridge dying.
const CAN_SPAWN = !!DSVC_HOME;
if (!CAN_SPAWN) {
  console.warn('[bridge] 没设 DSVC_HOME：不自己拉引擎，只转发到 ' + ENGINE);
}

mkdirSync(WORK, { recursive: true });

const LOG_CAP = 5 * 1024 * 1024; // start fresh once a log exceeds 5 MB so it never grows forever
function appendLog(file, text) {
  try {
    if (statSync(file).size > LOG_CAP) writeFileSync(file, '');
  } catch { /* file does not exist yet */ }
  appendFileSync(file, text);
}

const MAX_BODY = 512 * 1024 * 1024; // a ten-minute 44.1k wav is far below this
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
/** Voice model: set by the plugin on POST /reload and used the next time the engine starts (must be sent again after a bridge restart) */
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

/** Stop the engine: kill the child process we started; for one running elsewhere (reused), call its /shutdown. Both restart automatically on the next conversion */
async function stopEngine(why) {
  log(why + '，stopping engine' + (enginePid ? ' pid=' + enginePid : ''));
  if (engine) {
    try { engine.kill(); } catch { /* already gone */ }
  } else if (enginePid) {
    try { await fetch(ENGINE + '/shutdown', { method: 'POST', signal: AbortSignal.timeout(3000) }); } catch { /* engine already gone */ }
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
  // Reused external engines count too: engine is null but enginePid is set; shut it down too or it keeps VRAM
  if (!engineReady) return;
  // Just started and never used: count idle time from now. Otherwise lastUsed=0 looks like idle forever and the model is stopped right after loading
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

  // Switch voice model: the plugin sends the trained .pt; kill the old engine and warm up the new model in the background
  if (req.method === 'POST' && url === '/reload') {
    let raw = '';
    for await (const c of req) raw += c;
    let ckpt = '';
    try { ckpt = String(JSON.parse(raw || '{}').ckpt || '').trim(); } catch { /* treat as empty */ }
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
