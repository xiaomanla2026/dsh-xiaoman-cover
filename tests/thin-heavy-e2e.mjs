/**
 * 2026-12-23 Batch 32 重链路自测（薄 DSH 插件 → Rust 核心 → Python/GPU）：
 *   1) music_pitch_edit：对回归库《Rust自测30秒》做一次 snap 修改 → /edit-save 异步重唱 → 等 resing job done → 再读音高；
 *   2) music_pitch_undo：撤销 1 步 → 再重唱 → 确认 ops 回到原数；
 *   3) music_learn（本地 30 秒短歌文件，新歌名「薄插件自测短歌」）：完整学歌（分离/换声/混音/歌词…）→ 轮询 /jobs → followup 通知会话。
 * 仅用回归 home（DSH_HOME=F:/Xiaoman/xiaoman-regression-home），绝不碰真实歌库；可能占 GPU 1–3 分钟。
 */
import { copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(here, '..');
const BASE = 'http://127.0.0.1:17890';
const API = BASE + '/api/dsh-xiaoman-cover';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra ? '— ' + String(extra).slice(0, 400) : ''); } };
async function alive() { try { const r = await fetch(BASE + '/api/alive', { signal: AbortSignal.timeout(1200) }); return r.ok; } catch { return false; } }
async function quitExisting() { if (!(await alive())) return; await fetch(BASE + '/api/quit', { method: 'POST' }).catch(() => {}); for (let i = 0; i < 40; i++) { if (!(await alive())) return; await sleep(200); } }

console.log('DSH_HOME =', process.env.DSH_HOME, '| plugin =', pluginRoot);
await quitExisting();
const libIndex = await import(pathToFileURL(join(pluginRoot, 'lib/index.js')).href);
const libAgent = await import(pathToFileURL(join(pluginRoot, 'lib/agent.js')).href);
const tools = new Map(), provided = new Map(), followups = [];
const ctx = {
  effect(fn) { return fn(); },
  get(name) {
    if (name === 'connection') return { fetch: { register() { return () => {}; } } };
    if (name === 'agents') return { get(id) { return { followup(msg) { followups.push({ id, msg }); } }; } };
    if (name === 'skills') return { register() { return () => {}; } };
    return undefined;
  },
  provide(n, v) { provided.set(n, v); return v; },
  tools: { register(t) { tools.set(t.name, t); return () => tools.delete(t.name); } },
};
libIndex.apply(ctx);
libAgent.apply(ctx);
const cap = provided.get('dsh-xiaoman-cover');
await cap.ready;
check('Rust 核心已由薄插件自动拉起', await alive());
const run = async (name, args = {}, exec = {}) => await tools.get(name).execute(args, exec);
const J = async (p) => (await fetch(API + p)).json();

let jb = await J('/jobs');
const knownIds = new Set((jb.jobs || []).map((j) => j.id));
const lib = await J('/library');
// 保留完整分轨的只有最新学的一首（旧歌按存储策略瘦身掉了 raw/plan）→ 动态挑当前可修音的那首
let target = null; let ed0 = null;
for (const s of (lib.songs || [])) {
  try {
    const rr = await fetch(API + '/edit?id=' + encodeURIComponent(s.id));
    const jj = await rr.json();
    if (rr.status === 200 && jj.ok === true && jj.frames > 0) { target = s; ed0 = jj; break; }
  } catch { /* next */ }
}
check('回归库有可修音的保留分轨歌曲', !!target && !!ed0, 'not found');

if (target && ed0) {
  check('编辑前 /edit 正常', ed0.ok === true && ed0.frames > 0, JSON.stringify(ed0).slice(0, 150));
  const ops0 = (ed0.state?.ops || []).length;
  console.log(`  编辑前 ops=${ops0} frames=${ed0.frames} key=${ed0.state?.key}`);

  // 1) music_pitch_edit：snap 一小段 → 异步重唱 → 等 resing done
  const t0 = Date.now();
  let editOut = '';
  try {
    editOut = await run('music_pitch_edit', { song: target.id, changes: [{ start: 1.0, end: 3.0, action: 'snap' }] });
  } catch (e) { editOut = 'EXCEPTION ' + e.message; }
  console.log(`  music_pitch_edit 用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log('  →', editOut.split('\n').slice(0, 2).join(' | ').slice(0, 240));
  check('music_pitch_edit 返回「改好了，整首重新唱完」', editOut.includes('改好了，整首重新唱完') && editOut.includes('歌库 id：' + target.id), editOut.slice(0, 300));
  const ed1 = await J('/edit?id=' + encodeURIComponent(target.id));
  const ops1 = (ed1.state?.ops || []).length;
  check('编辑后 edit.json ops 增加', ops1 > ops0, `before=${ops0} after=${ops1}`);
  jb = await J('/jobs');
  const rj = (jb.jobs || []).find((j) => j.kind === 'resing' && j.songId === target.id);
  check('jobs 里有 resing 任务且 done', !!rj && rj.state === 'done', JSON.stringify(rj || {}).slice(0, 160));

  // 2) music_pitch_undo → 再重唱
  const t1 = Date.now();
  let undoOut = '';
  try {
    undoOut = await run('music_pitch_undo', { song: target.id, steps: 1 });
  } catch (e) { undoOut = 'EXCEPTION ' + e.message; }
  console.log(`  music_pitch_undo 用时 ${((Date.now() - t1) / 1000).toFixed(1)}s`);
  console.log('  →', undoOut.slice(0, 200));
  check('music_pitch_undo 返回「撤销了 1 步」', undoOut.includes('撤销了 1 步') && undoOut.includes('重新唱完'), undoOut.slice(0, 300));
  const ed2 = await J('/edit?id=' + encodeURIComponent(target.id));
  check('撤销后 ops 回到编辑前', (ed2.state?.ops || []).length === ops0, `before=${ops0} after_undo=${(ed2.state?.ops || []).length}`);
}

// 3) 完整学一首新歌（本地短歌文件）→ followup 通知（HEAVY_SKIP_LEARN=1 时只测修音/撤销）
if (!process.env.HEAVY_SKIP_LEARN) {
const stamp = Date.now().toString(36);
const localFile = `F:/Xiaoman/tmp/rust-install/rust-selftest-30s-${stamp}.flac`; // 每次新路径/新 id → 真学一首新歌
const newTitle = `薄插件自测短歌${stamp}`;
copyFileSync('F:/Xiaoman/tmp/rust-install/rust-selftest-30s.flac', localFile);
const t2 = Date.now();
const learnOut = await run('music_learn', { file: localFile, title: newTitle }, { agent: { id: 'heavy-session-1' } });
console.log('  music_learn →', learnOut.slice(0, 160));
check('music_learn 入队/开跑文案', learnOut.includes('开始学') || learnOut.includes('排上了'), learnOut);
let got = null;
const deadline = Date.now() + 9 * 60_000;
let lastLabel = '';
while (Date.now() < deadline) {
  if (followups.length) { got = followups[followups.length - 1]; break; }
  try {
    const jj = await J('/jobs');
    const j = (jj.jobs || []).find((x) => x.title === newTitle && x.kind !== 'resing');
    if (j && j.label && j.label !== lastLabel) {
      lastLabel = j.label;
      console.log(`  [${((Date.now() - t2) / 1000).toFixed(0)}s] job=${j.state} ${j.label} ${Math.round((j.progress || 0) * 100)}%`);
    }
  } catch { /* ignore */ }
  await sleep(1500);
}
console.log(`  学歌等待 ${((Date.now() - t2) / 1000).toFixed(1)}s`);
check('学完收到 followup 通知会话', !!got && got.id === 'heavy-session-1' && JSON.stringify(got.msg).includes('学会了') && JSON.stringify(got.msg).includes(newTitle), JSON.stringify(got || {}).slice(0, 300));
const lib2 = await J('/library');
const learned = (lib2.songs || []).find((s) => s.title === newTitle || s.title.includes(newTitle));
check('新歌进回归库', !!learned, 'not in library');
if (learned) console.log('  learned song:', learned.id, learned.title, 'duration=', learned.durationSec, 'hasLyrics=', learned.hasLyrics);

} // end HEAVY_SKIP_LEARN

// cleanup
const qr = await fetch(BASE + '/api/quit', { method: 'POST' });
const qj = await qr.json().catch(() => ({}));
check('/api/quit ok', qr.status === 200 && qj.ok === true, JSON.stringify(qj));
let gone = false;
for (let i = 0; i < 40; i++) { if (!(await alive())) { gone = true; break; } await sleep(250); }
check('服务退出，17890 关闭', gone);
console.log(`\n==== thin-heavy-e2e: ${pass} passed, ${fail} failed ====`);
process.exit(fail ? 1 : 0);
