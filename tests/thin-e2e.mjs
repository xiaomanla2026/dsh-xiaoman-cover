/**
 * 2026-12-23 Batch 32：薄 DSH 插件离线端到端自测（模拟 DSH 宿主加载 lib/index.js + lib/agent.js）。
 *
 * 运行前设置：
 *   DSH_HOME=F:/Xiaoman/xiaoman-regression-home   （回归 home，不动真实歌库）
 *   不要设 XIAOMAN_SING_APP_DIR / XIAOMAN_RUST_EXE / XIAOMAN_HOME / XIAOMAN_SING_HOME / DSH_SING_HOME
 * 说明：像 DSH 的 connection.fetch.register 那样注册路由；像 DSH 的 tools 服务那样注册工具。
 * 会真的拉起插件包里的 runtime/xiaoman-rust-shell.exe --headless（17890），测完 /api/quit。
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(here, '..');
const BASE = 'http://127.0.0.1:17890';
const API = BASE + '/api/dsh-xiaoman-cover';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra ? '— ' + String(extra).slice(0, 300) : ''); }
};
async function alive() {
  try { const r = await fetch(BASE + '/api/alive', { signal: AbortSignal.timeout(1200) }); return r.ok; } catch { return false; }
}
async function quitExisting() {
  if (!(await alive())) return;
  await fetch(BASE + '/api/quit', { method: 'POST' }).catch(() => {});
  for (let i = 0; i < 40; i++) { if (!(await alive())) return; await sleep(200); }
}

console.log('DSH_HOME =', process.env.DSH_HOME, '| plugin =', pluginRoot);
await quitExisting();
check('17890 初始空闲', !(await alive()));

const libIndex = await import(pathToFileURL(join(pluginRoot, 'lib/index.js')).href);
const libAgent = await import(pathToFileURL(join(pluginRoot, 'lib/agent.js')).href);

const tools = new Map(), routes = new Map(), provided = new Map(), followups = [];
const ctx = {
  effect(fn, _label) { const d = fn(); return d; },
  get(name) {
    if (name === 'connection') return { fetch: { register(opts) { routes.set(opts.path, opts); return () => routes.delete(opts.path); } } };
    if (name === 'agents') return { get(id) { return { followup(msg) { followups.push({ id, msg }); } }; } };
    if (name === 'skills') return { register() { return () => {}; } };
    return undefined;
  },
  provide(name, v) { provided.set(name, v); return v; },
  tools: { register(t) { tools.set(t.name, t); return () => tools.delete(t.name); } },
};
libIndex.apply(ctx);
libAgent.apply(ctx);

check('注册 12 个工具', tools.size === 12, [...tools.keys()].join(','));
check('注册路由 >= 63 条', routes.size >= 63, String(routes.size));
check('capsule 两个名字都在', provided.has('dsh-xiaoman-cover') && provided.has('dsh-xiaoman-sing'));
if (tools.size) { const sample = tools.get('music_status'); console.log('  tool object keys:', Object.keys(sample).join(',')); }

const cap = provided.get('dsh-xiaoman-cover');
let readyErr = '';
try { await cap.ready; } catch (e) { readyErr = e.message; }
if (readyErr) console.log('  ready error:', readyErr);
check('Rust 核心自动拉起（插件包 runtime/exe，无桌面端）', await alive());

const routeFetch = (path, init) => {
  const reg = routes.get(path.split('?')[0]) || routes.get(path);
  if (!reg) throw new Error('没有注册路由 ' + path);
  return reg.fetch(new Request('http://127.0.0.1:3932' + path, init));
};

// ── 路由代理（GET/POST/二进制） ──
let r = await routeFetch('/api/dsh-xiaoman-cover/status');
let j = await r.json();
check('代理 GET status', r.status === 200 && j.ok === true, JSON.stringify(j));
check('dataDir 是回归 home', String(j.dataDir || '').toLowerCase().includes('xiaoman-regression-home'), j.dataDir);
r = await routeFetch('/api/dsh-xiaoman-cover/studio');
j = await r.json();
check('代理 GET studio ready', j.ok === true && j.ready === true && Array.isArray(j.voices), `ready=${j.ready} needs=${JSON.stringify(j.needs)?.slice(0,120)}`);
r = await routeFetch('/api/dsh-xiaoman-cover/library');
j = await r.json();
const songs = j.songs || [];
check('代理 GET library', songs.length >= 30, String(songs.length));
r = await routeFetch('/api/dsh-xiaoman-cover/asset?name=catalog.json');
const assetText = await r.text();
check('代理 GET asset（二进制/文本）', r.status === 200 && assetText.length > 1000, String(assetText.length));
r = await routeFetch('/api/dsh-xiaoman-cover/audio?id=' + encodeURIComponent(songs[0]?.id || ''), { headers: { range: 'bytes=0-99' } });
const audioBuf = new Uint8Array(await r.arrayBuffer());
check('代理 audio Range 透传', (r.status === 206 || r.status === 200) && audioBuf.length > 0 && audioBuf.length <= 100, `status=${r.status} len=${audioBuf.length}`);
r = await routeFetch('/api/dsh-xiaoman-cover/tour', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
j = await r.json();
check('代理 POST tour', r.status === 200 && j.ok === true, JSON.stringify(j).slice(0, 120));

// ── 工具走 HTTP ──
const run = async (name, args = {}, exec = {}) => {
  const t = tools.get(name);
  if (!t) throw new Error('没有工具 ' + name);
  return await t.execute(args, exec);
};
let out = await run('music_status');
check('music_status 文本', out.includes('学歌：准备好了') && out.includes(`歌库：${songs.length} 首`) && out.includes('显卡：'), out.slice(0, 260));
out = await run('music_prepare');
check('music_prepare 已就绪文案', out.includes('已经准备好了'), out);
out = await run('music_train_status');
check('music_train_status 可用', typeof out === 'string' && out.length > 0, out.slice(0, 100));
out = await run('music_search', { query: '晴天' });
check('music_search 走 Rust /search', out.includes('B 站上找到') && out.includes('猜的歌名'), out.slice(0, 200));

const target = songs.find((s) => s.kind === 'cover') || songs[0];
out = await run('music_play', { song: target.title });
check('music_play 文案', out.includes(`在放《${target.title}》`), out);
let jb = await (await fetch(API + '/jobs?after=0')).json();
check('play 命令进 Rust 队列', (jb.commands || []).some((c) => c.type === 'play' && c.songId === target.id), JSON.stringify(jb.commands).slice(0, 200));
out = await run('music_control', { action: 'pause' });
check('music_control 文案', out === '好的。', out);
jb = await (await fetch(API + '/jobs?after=0')).json();
check('pause 命令进 Rust 队列', (jb.commands || []).some((c) => c.type === 'pause'), JSON.stringify(jb.commands).slice(0, 200));

// ── capsule（下游插件接口）──
const cs = await cap.songs();
check('capsule.songs', cs.length === songs.length, `${cs.length}/${songs.length}`);
const cp = await cap.params();
check('capsule.params', !!cp.voice && !!cp.recipe && cp.outputFormat === 'flac', JSON.stringify(cp).slice(0, 180));
const cj = await cap.jobs();
check('capsule.jobs', Array.isArray(cj.jobs), Object.keys(cj).join(','));
const sf = await cap.songFile(target.id);
check('capsule.songFile', typeof sf === 'string' && existsSync(sf), String(sf));
const searchHits = await cap.search('晴天');
check('capsule.search', Array.isArray(searchHits) && searchHits.length > 0, String(searchHits?.length));

// ── 音高工具（GET /edit + pitchdesk + /song）──
let editable = null, ed = null;
for (const s of songs.slice(0, 12)) {
  try {
    const rr = await fetch(`${API}/edit?id=${encodeURIComponent(s.id)}`);
    const jj = await rr.json();
    if (rr.status === 200 && jj.ok && jj.frames > 0) { editable = s; ed = jj; break; }
  } catch { /* next */ }
}
check('回归库找到可修音的歌', !!editable, 'none in first 12');
if (editable) {
  console.log('  editable:', editable.id, 'frames=', ed.frames);
  out = await run('music_pitch', { song: editable.id });
  check('music_pitch 有内容且不是报错', typeof out === 'string' && out.length > 20 && !out.includes('歌库里没有') && !out.includes('读不到') && !out.includes('还没测好'), out.slice(0, 200));
  console.log('  music_pitch sample:', out.split('\n').slice(0, 2).join(' | ').slice(0, 260));
}

// ── 学完通知：对已学会的歌再点一次「学」（不重学）→ 很快 done → 轮询 /jobs → followup 通知发起会话 ──
const known = songs.find((s) => s.bvid) || songs.find((s) => /BV[0-9A-Za-z]+/.test(String(s.source || ''))) || null;
if (known) {
  const bv = known.bvid || (/BV[0-9A-Za-z]+/.exec(String(known.source)) || [])[0];
  const before = followups.length;
  const learnOut = await run('music_learn', { bvid: bv, title: known.title }, { agent: { id: 'test-session-thin' } });
  let got = null;
  for (let i = 0; i < 30; i++) { if (followups.length > before) { got = followups[followups.length - 1]; break; } await sleep(500); }
  check('music_learn 走 Rust /learn', typeof learnOut === 'string' && (learnOut.includes('开始学') || learnOut.includes('排上了') || learnOut.includes('以前学过')), learnOut);
  check('学完轮询 /jobs → followup 通知会话', !!got && got.id === 'test-session-thin' && JSON.stringify(got.msg).includes('[唱歌插件]'), JSON.stringify(got).slice(0, 240));
} else {
  console.log('SKIP 学完通知（回归库摘要里没有带 BV 的歌）');
}

// ── 宿主形态 2：webServer.register（0.2.3+/0.3.x 的真实 DSH 可能走这条）──
const http = await import('node:http');
const wsHandlers = new Map();
const ctx2 = {
  effect(fn) { return fn(); },
  get(name) {
    if (name === 'webServer') return { register(o) { wsHandlers.set(o.path, o.handler); return () => wsHandlers.delete(o.path); } };
    return undefined;
  },
  provide() {},
};
libIndex.apply(ctx2);
const mockServer = http.createServer(async (req, res) => {
  const h = wsHandlers.get(String(req.url || '').split('?')[0]);
  if (!h) { res.writeHead(404); res.end('no route'); return; }
  await h(req, res, { principal: { kind: 'owner' } });
});
await new Promise((r) => mockServer.listen(0, '127.0.0.1', r));
const mport = mockServer.address().port;
const wr = await fetch(`http://127.0.0.1:${mport}/api/dsh-xiaoman-cover/studio`);
const wj = await wr.json();
check('webServer.register 宿主路径代理 GET studio', wr.status === 200 && wj.ok === true && wj.ready === true, `status=${wr.status}`);
const wp = await fetch(`http://127.0.0.1:${mport}/api/dsh-xiaoman-cover/tour`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
const wpj = await wp.json().catch(() => ({}));
check('webServer.register 宿主路径代理 POST tour', wp.status === 200 && wpj.ok === true, `status=${wp.status}`);
const guestStatus = await new Promise((resolve) => {
  const s = http.createServer(async (req, res) => { const h = wsHandlers.get('/api/dsh-xiaoman-cover/studio'); await h(req, res, { principal: { kind: 'guest' } }); });
  s.listen(0, '127.0.0.1', async () => {
    try { const rr = await fetch(`http://127.0.0.1:${s.address().port}/api/dsh-xiaoman-cover/studio`); resolve(rr.status); } catch { resolve(-1); }
    s.close();
  });
});
check('非 owner 被拒(403)', guestStatus === 403, String(guestStatus));
await new Promise((r) => mockServer.close(r));

// ── 复用：再起一个 --headless 应立刻退出（17890 已有服务）──
const rtDir = join(pluginRoot, 'runtime');
const exe = join(rtDir, process.platform === 'win32' ? 'xiaoman-rust-shell.exe' : 'xiaoman-rust-shell');
const r2 = spawnSync(exe, ['--headless'], {
  env: { ...process.env, XIAOMAN_SING_APP_DIR: rtDir, XIAOMAN_HOME: process.env.DSH_HOME, XIAOMAN_SING_HOME: '', DSH_SING_HOME: '' },
  timeout: 8000,
});
check('第二个 --headless 探测到已有服务后退出(0)', r2.status === 0, `status=${r2.status} signal=${r2.signal}`);
check('原服务仍存活', await alive());

// ── 清理：/api/quit ──
const qr = await fetch(BASE + '/api/quit', { method: 'POST' });
const qj = await qr.json().catch(() => ({}));
check('/api/quit 返回 ok', qr.status === 200 && qj.ok === true, JSON.stringify(qj));
let gone = false;
for (let i = 0; i < 30; i++) { if (!(await alive())) { gone = true; break; } await sleep(200); }
check('服务退出，17890 关闭', gone);

console.log(`\n==== thin-e2e: ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
