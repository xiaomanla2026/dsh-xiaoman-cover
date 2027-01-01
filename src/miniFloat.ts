import { getEngine } from './core/engine';
import { api } from './core/api';

const svg = (body: string) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON = {
  prev: svg('<path d="M6 5v14"/><path d="M18 6.5 9.5 12l8.5 5.5z" fill="currentColor" stroke="none"/>'),
  next: svg('<path d="M18 5v14"/><path d="M6 6.5 14.5 12 6 17.5z" fill="currentColor" stroke="none"/>'),
  play: svg('<path d="M8 5.2 19 12 8 18.8z" fill="currentColor" stroke="none"/>'),
  pause: svg('<rect x="7" y="5" width="3.4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.6" y="5" width="3.4" height="14" rx="1.2" fill="currentColor" stroke="none"/>'),
  volume: svg('<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z" fill="currentColor" stroke="none"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6"/><path d="M18.5 6.5a8 8 0 0 1 0 11"/>'),
  mute: svg('<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z" fill="currentColor" stroke="none"/><path d="m16 9 5 6m0-6-5 6"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none"/>'),
  close: svg('<path d="m7 7 10 10M17 7 7 17"/>'),
  chevron: svg('<path d="m6 14 6-6 6 6"/>'),
  popout: svg('<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M9 15h6M12 15v-4m0 0-2 2m2-2 2 2"/>'),
};

const KEY_POS = 'dsh-xiaoman-cover.mini.pos';
const KEY_SIZE = 'dsh-xiaoman-cover.mini.size';
const KEY_LYRICS = 'dsh-xiaoman-cover.mini.lyrics';
const KEY_DISMISSED = 'dsh-xiaoman-cover.mini.dismissed';
const MIN_W = 250, MAX_W = 520, MIN_H = 156;

const MINI_CSS = `
#sl-mini.xm-mf {
  --mf-text: #e8efff; --mf-muted: rgba(232, 239, 255, .62); --mf-line: rgba(200, 220, 255, .16);
  --mf-btn: rgba(255, 255, 255, .07); --mf-btn-h: rgba(255, 255, 255, .14); --mf-rail: rgba(210, 225, 255, .18);
  position: fixed; right: 18px; bottom: 96px; z-index: 99999;
  display: none; flex-direction: column; gap: 10px; width: 300px; max-width: calc(100vw - 24px); min-width: ${MIN_W}px; min-height: ${MIN_H}px;
  padding: 14px 14px 12px; border-radius: 22px; overflow: hidden;
  background: rgba(15, 22, 42, .86); color: var(--mf-text);
  border: 1px solid var(--mf-line);
  box-shadow: 0 24px 60px -24px rgba(0, 0, 0, .75), 0 2px 10px rgba(0, 0, 0, .25), inset 0 1px 0 rgba(255, 255, 255, .06);
  backdrop-filter: blur(24px) saturate(150%); -webkit-backdrop-filter: blur(24px) saturate(150%);
  font: 13px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
  user-select: none; cursor: grab; touch-action: none; -webkit-app-region: no-drag;
}
#sl-mini.xm-mf.is-day {
  --mf-text: #1e2b4d; --mf-muted: rgba(30, 43, 77, .62); --mf-line: rgba(40, 70, 130, .14);
  --mf-btn: rgba(40, 70, 130, .07); --mf-btn-h: rgba(40, 70, 130, .13); --mf-rail: rgba(40, 70, 130, .13);
  background: rgba(250, 252, 255, .86);
  box-shadow: 0 22px 54px -24px rgba(40, 60, 110, .38), inset 0 1px 0 rgba(255, 255, 255, .8);
}
.xm-mf-head { display: flex; align-items: center; gap: 10px; min-width: 0; flex: none; }
.xm-mf-cover { width: 42px; height: 42px; border-radius: 12px; flex: none; background: linear-gradient(135deg, #4867c8, #93a8ff) center / cover no-repeat; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .14), 0 6px 16px -8px rgba(0, 0, 0, .5); }
.xm-mf-info { flex: 1; min-width: 0; }
.xm-mf-title { font-size: 13.5px; font-weight: 700; letter-spacing: .01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.xm-mf-sub { margin-top: 2px; font-size: 11px; color: var(--mf-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.xm-mf-headtools { display: flex; align-items: center; gap: 4px; flex: none; align-self: flex-start; }
.xm-mf-btn {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 34px; height: 34px; padding: 0; border: 0; border-radius: 12px; cursor: pointer;
  background: var(--mf-btn); color: inherit; opacity: .86;
  transition: background-color .16s ease, opacity .16s ease, transform .12s ease;
}
.xm-mf-btn:hover { background: var(--mf-btn-h); opacity: 1; }
.xm-mf-btn:active { transform: scale(.95); }
.xm-mf-btn:focus-visible { outline: 2px solid #8fa8ff; outline-offset: 2px; }
.xm-mf-btn svg { display: block; pointer-events: none; transition: transform .2s cubic-bezier(.22, 1, .36, 1); }
.xm-mf-headtools .xm-mf-btn { width: 28px; height: 28px; border-radius: 9px; }
.xm-mf-toggle.is-open svg { transform: rotate(180deg); }
.xm-mf-lyrics { display: flex; flex-direction: column; justify-content: center; gap: 3px; min-height: 48px; flex: 1 1 auto; overflow: hidden; margin-top: -2px; mask-image: linear-gradient(180deg, transparent, #000 16%, #000 84%, transparent); -webkit-mask-image: linear-gradient(180deg, transparent, #000 16%, #000 84%, transparent); }
.xm-mf.is-lyrics-closed .xm-mf-lyrics { display: none; }
.xm-mf-lyric { font-size: 11.5px; line-height: 1.45; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--mf-muted); opacity: .55; transition: opacity .25s ease, color .25s ease; }
.xm-mf-lyric.is-cur { font-size: 13px; font-weight: 700; color: var(--mf-text); opacity: 1; }
.xm-mf-lyric.is-empty { opacity: .5; }
.xm-mf-bar { position: relative; height: 18px; display: flex; align-items: center; cursor: pointer; touch-action: none; flex: none; }
.xm-mf-rail { position: relative; width: 100%; height: 4px; border-radius: 999px; background: var(--mf-rail); overflow: hidden; transition: height .18s ease, background-color .18s ease; }
.xm-mf-bar:hover .xm-mf-rail, .xm-mf-bar.is-dragging .xm-mf-rail { height: 5px; }
.xm-mf-fill { position: absolute; inset: 0 auto 0 0; width: 0; border-radius: 999px; background: linear-gradient(90deg, #7f9cff, #b28dff); transition: width .25s linear; }
#sl-mini.xm-mf.is-day .xm-mf-fill { background: linear-gradient(90deg, #5d7dea, #8c6ee9); }
.xm-mf-bar.is-dragging .xm-mf-fill { transition: none; }
.xm-mf-fill::after { content: ''; position: absolute; right: 0; top: 0; bottom: 0; width: 8px; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, .5)); }
.xm-mf-ctl { display: flex; align-items: center; justify-content: space-between; gap: 5px; flex: none; }
.xm-mf-play { width: 40px; height: 40px; border-radius: 14px; opacity: 1; color: #fff; background: linear-gradient(135deg, #6f8cff, #9b7bff); box-shadow: 0 8px 20px -10px rgba(111, 140, 255, .85); }
.xm-mf-play:hover { background: linear-gradient(135deg, #7d98ff, #a586ff); }
#sl-mini.xm-mf.is-day .xm-mf-play { color: #fff; background: linear-gradient(135deg, #5d7dea, #8c6ee9); }
.xm-mf-close { opacity: .58; }
.xm-mf-close:hover { background: rgba(255, 120, 130, .18); opacity: 1; }
.xm-mf-resize { position: absolute; right: 3px; bottom: 3px; width: 18px; height: 18px; cursor: nwse-resize; touch-action: none; opacity: .35; color: var(--mf-muted); background: linear-gradient(135deg, transparent 0 42%, currentColor 42% 48%, transparent 48% 60%, currentColor 60% 66%, transparent 66%); border-radius: 6px; transition: opacity .16s ease; }
.xm-mf:hover .xm-mf-resize { opacity: .7; }
.xm-mf-volpop {
  position: absolute; right: 52px; bottom: 54px; width: 42px; height: 112px; z-index: 2;
  display: none; align-items: center; justify-content: center; border-radius: 16px;
  background: rgba(12, 20, 40, .92); box-shadow: 0 14px 34px -14px rgba(0, 0, 0, .7), inset 0 0 0 1px rgba(140, 170, 255, .18);
  backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
}
#sl-mini.xm-mf.is-day .xm-mf-volpop { background: rgba(250, 252, 255, .94); box-shadow: 0 14px 34px -16px rgba(40, 60, 110, .35), inset 0 0 0 1px rgba(40, 70, 130, .12); }
.xm-mf-volpop input { width: 92px; transform: rotate(-90deg); accent-color: #7f9cff; cursor: pointer; }
#sl-mini.xm-mf.is-pip { position: fixed; inset: 0; width: 100% !important; height: 100% !important; max-width: none; max-height: none; min-width: 0; min-height: 0; border-radius: 0; border: 0; cursor: default; padding: 12px 14px; }
#sl-mini.xm-mf.is-pip .xm-mf-resize { display: none; }
#sl-mini.xm-mf.is-pip .xm-mf-lyrics { flex: 1 1 auto; max-height: none; min-height: 0; }
@media (prefers-reduced-motion: reduce) {
  .xm-mf-fill, .xm-mf-btn, .xm-mf-rail, .xm-mf-btn svg, .xm-mf-lyric { transition: none !important; }
}
`;

type LyricLine = { start: number; text: string };

/** 屏幕右下角的全局迷你播放条（不在插件面板里时使用）。 */
export function mountMiniPlayer(): () => void {
  if (document.getElementById('sl-mini')) return () => {};
  const engine = getEngine();
  const style = document.createElement('style');
  style.dataset.plugin = 'dsh-xiaoman-cover-mini';
  style.textContent = MINI_CSS;
  document.head.append(style);
  const host = document.createElement('div');
  host.id = 'sl-mini';
  host.className = 'xm-mf';

  const head = document.createElement('div'); head.className = 'xm-mf-head';
  const cover = document.createElement('div'); cover.className = 'xm-mf-cover';
  const info = document.createElement('div'); info.className = 'xm-mf-info';
  const title = document.createElement('div'); title.className = 'xm-mf-title';
  const sub = document.createElement('div'); sub.className = 'xm-mf-sub';
  info.append(title, sub);

  const lyricsBox = document.createElement('div'); lyricsBox.className = 'xm-mf-lyrics';
  const lyricPrev = document.createElement('div'); lyricPrev.className = 'xm-mf-lyric is-side';
  const lyricCur = document.createElement('div'); lyricCur.className = 'xm-mf-lyric is-cur';
  const lyricNext = document.createElement('div'); lyricNext.className = 'xm-mf-lyric is-side';
  lyricsBox.append(lyricPrev, lyricCur, lyricNext);

  const bar = document.createElement('div'); bar.className = 'xm-mf-bar';
  const rail = document.createElement('div'); rail.className = 'xm-mf-rail';
  const fill = document.createElement('div'); fill.className = 'xm-mf-fill';
  rail.append(fill); bar.append(rail);

  const fmt = (v: number) => {
    if (!Number.isFinite(v) || v < 0) v = 0;
    return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
  };

  // 2026-12-20：修「停止/收起后一会儿又跳出来」——
  // 原来 hidden 默认 false，paint() 只要 current 还在（engine.stop() 只暂停并回到 0:00，不清 current）在聊天页就会显示；
  // 而插件特效被 DSH 重新挂载（effect 重跑/面板切换）时 hidden 又被重置成 false → 暂停中的旧歌又弹一次迷你条。
  // 现在：挂载时只有真的在播放才自动显示；「停止并收起」(×) 把歌 id 记进 sessionStorage，重挂载也保持收起；
  // 只有重新开始播放（playing false→true）或播放另一首时才重新显示。
  let hidden = !engine.getState().playing;
  let lastPlaying = !!engine.getState().playing;
  let dismissedId = '';
  try { dismissedId = sessionStorage.getItem(KEY_DISMISSED) || ''; } catch { /* ignore */ }
  let pipWin: Window | null = null;
  let inPip = false;
  const mk = (icon: string, tip: string, onClick: () => void, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'xm-mf-btn' + (cls ? ' ' + cls : '');
    b.title = tip;
    b.setAttribute('aria-label', tip);
    b.innerHTML = icon;
    b.addEventListener('click', onClick);
    return b;
  };

  let lyricsOpen = true;
  try { if (localStorage.getItem(KEY_LYRICS) === '0') lyricsOpen = false; } catch { /* ignore */ }
  const toggle = mk(ICON.chevron, '收起歌词', () => {
    lyricsOpen = !lyricsOpen;
    try { localStorage.setItem(KEY_LYRICS, lyricsOpen ? '1' : '0'); } catch { /* ignore */ }
    syncLyricsOpen();
  }, 'xm-mf-toggle');
  const dp = (window as unknown as { documentPictureInPicture?: { requestWindow?: (o: { width: number; height: number }) => Promise<Window> } }).documentPictureInPicture;
  const pop = dp?.requestWindow ? mk(ICON.popout, '弹出到桌面', () => void togglePopOut(), 'xm-mf-pop') : null;
  const headTools = document.createElement('div'); headTools.className = 'xm-mf-headtools';
  if (pop) headTools.append(pop);
  headTools.append(toggle);
  head.append(cover, info, headTools);

  let currentArtist = '本地';
  const prev = mk(ICON.prev, '上一首', () => engine.step(-1));
  const play = mk(ICON.play, '播放', () => engine.toggle(), 'xm-mf-play');
  const next = mk(ICON.next, '下一首', () => engine.step(1));
  const vol = mk(ICON.volume, '音量', () => {
    const open = volPop.style.display !== 'none';
    if (open) { volPop.style.display = 'none'; return; }
    const r = host.getBoundingClientRect();
    const above = r.top > 158;
    volPop.style.bottom = above ? '54px' : 'auto';
    volPop.style.top = above ? 'auto' : '54px';
    volPop.style.display = 'flex';
    volRange.value = String(engine.getState().volume);
  });
  const stop = mk(ICON.stop, '停止（回到开头）', () => engine.stop());
  const close = mk(ICON.close, '停止并收起这条', () => {
    const cur = engine.getState().current?.id || '';
    hidden = true;
    dismissedId = cur;
    try { if (cur) sessionStorage.setItem(KEY_DISMISSED, cur); } catch { /* ignore */ }
    engine.stop();
    // stop() 先 pause/归零、playing 状态可能晚一拍才更新：把 lastPlaying 对齐当前值，避免被误判成「重新开始播放」又弹出来
    lastPlaying = !!engine.getState().playing;
    if (pipWin && !pipWin.closed) { try { pipWin.close(); } catch { /* ignore */ } }
    paint();
  }, 'xm-mf-close');

  const volPop = document.createElement('div');
  volPop.className = 'xm-mf-volpop';
  volPop.setAttribute('data-nodrag', '1');
  const volRange = document.createElement('input');
  volRange.type = 'range'; volRange.min = '0'; volRange.max = '1'; volRange.step = '0.01';
  volRange.setAttribute('aria-label', '音量');
  volRange.value = String(engine.getState().volume);
  volRange.addEventListener('input', () => {
    engine.setVolume(Number(volRange.value));
    vol.innerHTML = engine.getState().volume > 0 ? ICON.volume : ICON.mute;
  });
  volPop.append(volRange);

  const ctl = document.createElement('div'); ctl.className = 'xm-mf-ctl';
  ctl.append(prev, play, next, vol, stop, close);

  const resizeEl = document.createElement('div');
  resizeEl.className = 'xm-mf-resize';
  resizeEl.setAttribute('data-nodrag', '1');
  resizeEl.title = '拖动调整大小；双击恢复默认';
  resizeEl.setAttribute('role', 'separator');
  resizeEl.setAttribute('aria-label', '调整迷你播放条大小');

  host.append(head, lyricsBox, bar, ctl, volPop, resizeEl);
  document.body.append(host);

  function syncLyricsOpen(): void {
    host.classList.toggle('is-lyrics-closed', !lyricsOpen);
    toggle.classList.toggle('is-open', lyricsOpen);
    const tip = lyricsOpen ? '收起歌词' : '展开歌词';
    toggle.title = tip;
    toggle.setAttribute('aria-label', tip);
    toggle.setAttribute('aria-expanded', String(lyricsOpen));
  }
  syncLyricsOpen();

  // 恢复位置与尺寸
  const restorePos = (): void => {
    host.style.left = ''; host.style.top = ''; host.style.right = ''; host.style.bottom = '';
    try {
      const saved = JSON.parse(localStorage.getItem(KEY_POS) || 'null');
      if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
        // 2027-01-02：旧坐标可能来自别的窗口尺寸/屏幕——若落在当前视口外（会「已显示但看不见」），丢弃回默认右下角
        const w = Math.max(MIN_W, Math.min(MAX_W, Number(saved.w) || 300));
        const h = Math.max(MIN_H, Number(saved.h) || 190);
        if (saved.x + w > 40 && saved.y + h > 40 && saved.x < window.innerWidth - 40 && saved.y < window.innerHeight - 40) {
          host.style.left = saved.x + 'px'; host.style.top = saved.y + 'px';
          host.style.right = 'auto'; host.style.bottom = 'auto';
        } else {
          localStorage.removeItem(KEY_POS);
        }
      }
    } catch { /* ignore */ }
  };
  const restoreSize = (): void => {
    host.style.width = ''; host.style.height = '';
    try {
      const saved = JSON.parse(localStorage.getItem(KEY_SIZE) || 'null');
      if (saved && typeof saved.w === 'number' && saved.w >= MIN_W && saved.w <= MAX_W) host.style.width = saved.w + 'px';
      if (saved && typeof saved.h === 'number' && saved.h >= MIN_H && saved.h <= window.innerHeight - 20) host.style.height = saved.h + 'px';
    } catch { /* ignore */ }
  };
  // 显示时再校验一次：真的在视口里、有尺寸；不在就复位（防止历史位置/窗口缩小后跑出屏幕）
  const keepInView = (): void => {
    if (host.style.display === 'none' || host.classList.contains('is-pip')) return;
    try {
      const r = host.getBoundingClientRect();
      if (r.width < 10 || r.height < 10 || r.right <= 0 || r.bottom <= 0 || r.left >= window.innerWidth - 20 || r.top >= window.innerHeight - 20
        || r.left < -r.width + 20 || r.top < -r.height + 20) {
        host.style.left = ''; host.style.top = ''; host.style.right = ''; host.style.bottom = '';
        host.style.width = ''; host.style.height = '';
        try { localStorage.removeItem(KEY_POS); } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
  };
  restorePos();
  restoreSize();
  const savePos = (): void => {
    try { if (host.style.left) localStorage.setItem(KEY_POS, JSON.stringify({ x: parseFloat(host.style.left), y: parseFloat(host.style.top) })); } catch { /* ignore */ }
  };
  const saveSize = (): void => {
    try { localStorage.setItem(KEY_SIZE, JSON.stringify({ w: host.offsetWidth, h: host.offsetHeight })); } catch { /* ignore */ }
  };

  // 拖动位置
  let moving = false, ox = 0, oy = 0, sx = 0, sy = 0;
  host.addEventListener('pointerdown', (e) => {
    if (host.classList.contains('is-pip')) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, input, [data-nodrag]') || bar.contains(t)) return;
    const r = host.getBoundingClientRect();
    sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; moving = true;
    host.setPointerCapture(e.pointerId);
    host.style.cursor = 'grabbing';
  });
  host.addEventListener('pointermove', (e) => {
    if (!moving) return;
    const nx = Math.max(6, Math.min(window.innerWidth - host.offsetWidth - 6, ox + e.clientX - sx));
    const ny = Math.max(56, Math.min(window.innerHeight - host.offsetHeight - 6, oy + e.clientY - sy));
    host.style.left = nx + 'px'; host.style.top = ny + 'px'; host.style.right = 'auto'; host.style.bottom = 'auto';
  });
  const endMove = (e: PointerEvent) => {
    if (!moving) return;
    moving = false;
    host.style.cursor = 'grab';
    try { host.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    savePos();
  };
  host.addEventListener('pointerup', endMove);
  host.addEventListener('pointercancel', endMove);

  // 调整大小（右下角把手；双击恢复默认尺寸）
  resizeEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const r = host.getBoundingClientRect();
    const sw = r.width, sh = r.height, sx0 = e.clientX, sy0 = e.clientY;
    const onMove = (ev: PointerEvent) => {
      const w = Math.max(MIN_W, Math.min(MAX_W, sw + ev.clientX - sx0));
      const h = Math.max(MIN_H, Math.min(Math.max(MIN_H, window.innerHeight - 72), sh + ev.clientY - sy0));
      host.style.width = w + 'px';
      host.style.height = h + 'px';
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      saveSize();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
  resizeEl.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    try { localStorage.removeItem(KEY_SIZE); } catch { /* ignore */ }
    restoreSize();
  });

  // 弹出到桌面（Document Picture-in-Picture）：主窗口最小化到托盘时，这个小窗仍留在桌面
  async function togglePopOut(): Promise<void> {
    if (!dp?.requestWindow) return;
    if (pipWin && !pipWin.closed) { try { pipWin.close(); } catch { /* ignore */ } return; }
    try {
      const w = await dp.requestWindow({ width: Math.max(MIN_W, host.offsetWidth || 300), height: Math.max(180, host.offsetHeight || 210) });
      pipWin = w; inPip = true;
      w.document.documentElement.style.height = '100%';
      w.document.body.style.cssText = 'margin:0;height:100%;overflow:hidden;background:#0b1226;';
      w.document.head.append(style.cloneNode(true));
      host.classList.add('is-pip');
      host.style.left = ''; host.style.top = ''; host.style.right = ''; host.style.bottom = '';
      host.style.width = ''; host.style.height = '';
      w.document.body.append(host);
      w.addEventListener('pagehide', () => {
        pipWin = null; inPip = false;
        host.classList.remove('is-pip');
        document.body.append(host);
        restorePos();
        restoreSize();
        if (pop) { pop.title = '弹出到桌面'; pop.setAttribute('aria-label', '弹出到桌面'); }
        paint();
      });
      if (pop) { pop.title = '收回迷你窗'; pop.setAttribute('aria-label', '收回迷你窗'); }
      paint();
    } catch { /* 浏览器不支持或被拒绝时留在页面里 */ }
  }

  // 跟随主题
  const applyTheme = () => {
    const night = !!document.querySelector('.xm-night');
    host.classList.toggle('is-night', night);
    host.classList.toggle('is-day', !night);
  };
  applyTheme();
  const mo = new MutationObserver(applyTheme);
  mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });

  // 歌词：跟随 engine.current.lyrics；没有就先 refreshSong / lyricsFill
  let lyricLines: LyricLine[] = [];
  let lyricSong = '';
  let lyricTries = 0;
  let lyricTimer = 0;
  async function loadLyrics(id: string): Promise<void> {
    try { await engine.refreshSong(id); } catch { /* ignore */ }
    if (engine.getState().current?.id !== id) return;
    let lines = (engine.getState().current?.lyrics ?? []) as LyricLine[];
    if (lines.length) { lyricLines = lines; return; }
    try { await api.lyricsFill(id); } catch { /* ignore */ }
    const retry = async (): Promise<void> => {
      if (engine.getState().current?.id !== id) return;
      lines = (engine.getState().current?.lyrics ?? []) as LyricLine[];
      if (lines.length) { lyricLines = lines; return; }
      if (lyricTries++ >= 3) return;
      lyricTimer = window.setTimeout(async () => {
        try { await engine.refreshSong(id); } catch { /* ignore */ }
        await retry();
      }, 5000);
    };
    await retry();
  }
  function lineIndex(lines: LyricLine[], t: number): number {
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].start <= t) idx = i; else break;
    }
    return idx;
  }
  const setText = (el: HTMLElement, s: string): void => { if (el.textContent !== s) el.textContent = s; };

  // 进度拖动
  let dragging = false;
  const at = (clientX: number) => {
    const r = bar.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
  };
  let lastP = 0;
  const setClock = (t: number, d: number): void => {
    sub.textContent = `${currentArtist} · ${fmt(t)} / ${fmt(d)}`;
  };
  const apply = (p: number, commit = true) => {
    lastP = p;
    const d = engine.getState().duration || 0;
    if (commit && d > 0) engine.seek(p * d);
    fill.style.width = `${p * 100}%`;
    setClock(p * d, d);
  };
  const onMove = (e: PointerEvent) => { if (dragging) apply(at(e.clientX), false); };
  const onUp = () => {
    if (!dragging) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    apply(lastP, true);
    dragging = false;
    bar.classList.remove('is-dragging');
  };
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    bar.classList.add('is-dragging');
    apply(at(e.clientX), false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  // 2026-12-31：原来只判断 .xm-root 是否存在就藏起全局悬浮条。DSH 切到别的会话/面板时插件面板可能仍留在 DOM 里（被隐藏），
  // 于是全局小浮动条永远不出来。改成「面板真的可见」时才躲（面板自己有播放条），面板被隐藏/移除就显示全局浮动条。
  function panelUiVisible(): boolean {
    const roots = Array.from(document.querySelectorAll<HTMLElement>('.xm-root'));
    for (const el of roots) {
      try {
        // 2027-01-02：DSH 0.4.0-rc.2 里 checkVisibility() / 单纯看 rect 都不可靠（切走的插件容器可能仍留在 DOM 里、
        // 有尺寸、在视口内，只是被别的面板盖住/祖先被隐藏）→ 浮条误以为「面板可见」一直不显示。
        // 改成：祖先链不能有隐藏；有尺寸且在视口内；再用 elementFromPoint 确认面板真的盖在最上面（采样点命中面板才算可见）。
        let shown = true;
        for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || Number(cs.opacity) < 0.05) { shown = false; break; }
        }
        if (!shown) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.height < 40) continue;
        if (r.right <= 0 || r.bottom <= 0 || r.left >= window.innerWidth || r.top >= window.innerHeight) continue;
        const pts: Array<[number, number]> = [[0.5, 0.12], [0.5, 0.5], [0.5, 0.88], [0.15, 0.5], [0.85, 0.5]];
        let hits = 0;
        for (const [fx, fy] of pts) {
          const x = Math.max(0, Math.min(window.innerWidth - 1, r.left + r.width * fx));
          const y = Math.max(8, Math.min(window.innerHeight - 1, r.top + r.height * fy));
          const top = document.elementFromPoint(x, y);
          if (top && (top === el || el.contains(top))) hits++;
        }
        if (hits >= 2) return true;
      } catch { /* ignore */ }
    }
    return false;
  }

  let lastCover = '';
  function paint(): void {
    const s = engine.getState();
    if (!s.current) { host.style.display = 'none'; lastPlaying = !!s.playing; return; }
    const curId = s.current.id || '';
    if (s.playing && !lastPlaying) {
      // 真的开始/恢复播放了：清掉「停止并收起」的记录，重新允许显示
      hidden = false;
      if (dismissedId) { dismissedId = ''; try { sessionStorage.removeItem(KEY_DISMISSED); } catch { /* ignore */ } }
    }
    lastPlaying = !!s.playing;
    if (dismissedId && curId === dismissedId && !s.playing) hidden = true;
    // 插件面板里有自己的播放条（.xm-mini），这里躲开；PiP 桌面小窗始终显示
    host.style.display = hidden && !inPip ? 'none' : (inPip || !panelUiVisible()) ? 'flex' : 'none';
    if (host.style.display === 'flex') { try { window.requestAnimationFrame(keepInView); } catch { /* ignore */ } }
    title.textContent = s.current.title || '正在播放';
    currentArtist = s.current.artist || '本地';
    play.innerHTML = s.playing ? ICON.pause : ICON.play;
    const playTip = s.playing ? '暂停' : '播放';
    play.title = playTip; play.setAttribute('aria-label', playTip);
    vol.innerHTML = s.volume > 0 ? ICON.volume : ICON.mute;
    const cid = s.current.id || '';
    if (cid !== lastCover) {
      lastCover = cid;
      cover.style.backgroundImage = cid ? `url("${api.coverUrl(cid)}")` : '';
    }
    if (cid !== lyricSong) {
      lyricSong = cid;
      lyricLines = (s.current.lyrics ?? []) as LyricLine[];
      lyricTries = 0;
      window.clearTimeout(lyricTimer);
      if (!lyricLines.length) void loadLyrics(cid);
    }
    const lines = (s.current.lyrics ?? []) as LyricLine[];
    if (lines.length) lyricLines = lines;
    const tNow = engine.time || 0;
    const dNow = s.duration || 0;
    if (!dragging) {
      fill.style.width = `${dNow > 0 ? Math.min(1, tNow / dNow) * 100 : 0}%`;
      setClock(tNow, dNow);
    }
    const idx = lineIndex(lyricLines, tNow);
    if (!lyricLines.length) {
      lyricPrev.textContent = ''; lyricNext.textContent = '';
      lyricCur.textContent = '暂无歌词';
      lyricCur.classList.add('is-empty');
    } else {
      lyricCur.classList.remove('is-empty');
      setText(lyricPrev, idx > 0 ? lyricLines[idx - 1].text : '');
      setText(lyricCur, idx >= 0 ? lyricLines[idx].text : lyricLines[0]?.text ?? '');
      setText(lyricNext, idx >= 0 && idx + 1 < lyricLines.length ? lyricLines[idx + 1].text : '');
    }
  }
  const off = engine.subscribe(paint);
  const timer = window.setInterval(paint, 400);
  paint();
  return () => {
    window.clearInterval(timer);
    window.clearTimeout(lyricTimer);
    off();
    mo.disconnect();
    host.remove();
    style.remove();
  };
}
