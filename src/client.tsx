/**
 * dsh-xiaoman-cover 网页端：
 *   - 侧栏「唱歌」入口 → 播放器（ui/App.tsx）
 *   - 对话里 music_* 工具的卡片：一行说她在干什么，加一个「去唱歌」按钮（切到播放器，不换会话）
 *   - 播放器引擎一进 DSH 就开始听：对话里说「放晴天」、学会一首歌，不打开唱歌页面也能放出来
 * 用到的是 DSH 网页端的公开服务：slots（main、sidebar.panellist、tool.call.toolview）、layout（selectPanel）。
 */

import React, { useState } from 'react';
import { App2 } from './ui2/App';
import { TOOLCARD_CSS } from './ui2/style';
import { getEngine } from './core/engine';

export const PANEL_ID = 'dsh-xiaoman-cover';

export const inject = ['slots', 'layout'];

interface ClientContext {
  slots: { inject(name: string, callback: () => unknown): unknown; register(spec: any, component: any): () => void };
  layout: { selectPanel(id: string | null): void };
  effect(effect: () => () => void, label?: string): unknown;
}

function DiscIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M16.5 7.5a6.4 6.4 0 0 1 1.9 3.2" />
    </svg>
  );
}

/**
 * 屏幕右下角的迷你播放条：不管停在哪个页面，都能暂停、换下一首、拖进度、收起。
 * 下午那版是直接往 lib/client.js 里塞脚本做的，一次 build 就被覆盖没了；这次写进源码。
 */
function mountMiniBar(): () => void {
  if (document.getElementById('sl-mini')) return () => {};
  const engine = getEngine();
  const host = document.createElement('div');
  host.id = 'sl-mini';
  Object.assign(host.style, {
    position: 'fixed', right: '18px', bottom: '96px', zIndex: '99999',
    display: 'none', flexDirection: 'column', gap: '3px',
    padding: '8px 10px 6px', borderRadius: '14px',
    background: 'rgba(16,22,42,.94)', color: '#dbe6ff',
    font: '13px/1.3 system-ui,-apple-system,sans-serif',
    boxShadow: '0 10px 30px rgba(0,0,0,.45)', border: '1px solid rgba(120,160,255,.25)',
    userSelect: 'none',
  });
  const row = document.createElement('div');
  Object.assign(row.style, { display: 'flex', alignItems: 'center', gap: '6px' });
  const title = document.createElement('span');
  Object.assign(title.style, { maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' });
  const clock = document.createElement('span');
  Object.assign(clock.style, { marginLeft: 'auto', fontSize: '11px', color: 'rgba(219,230,255,.72)', fontVariantNumeric: 'tabular-nums', flex: 'none' });
  const fmt = (v: number) => {
    if (!Number.isFinite(v) || v < 0) v = 0;
    return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
  };

  let hidden = false;
  const mk = (text: string, tip: string, onClick: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.title = tip;
    Object.assign(b.style, {
      cursor: 'pointer', border: '0', background: 'rgba(58,76,140,.55)', color: '#dbe6ff',
      borderRadius: '9px', width: '26px', height: '26px', fontSize: '12px', lineHeight: '1', padding: '0', flex: 'none',
    });
    b.addEventListener('click', onClick);
    return b;
  };
  const prev = mk('⏮', '上一首', () => engine.step(-1));
  const play = mk('⏸', '播放 / 暂停', () => engine.toggle());
  const next = mk('⏭', '下一首', () => engine.step(1));
  const stop = mk('■', '停止（回到开头）', () => engine.stop());
  const volPop = document.createElement('div');
  Object.assign(volPop.style, {
    position: 'absolute', right: '44px', bottom: '50px', width: '38px', height: '118px',
    borderRadius: '14px', background: 'rgba(12,20,40,.94)',
    boxShadow: '0 14px 34px -14px rgba(0,0,0,.75), inset 0 0 0 1px rgba(140,170,255,.2)',
    display: 'none', alignItems: 'center', justifyContent: 'center', zIndex: '2',
  });
  const volRange = document.createElement('input');
  volRange.type = 'range';
  volRange.min = '0';
  volRange.max = '1';
  volRange.step = '0.01';
  volRange.value = String(engine.getState().volume);
  Object.assign(volRange.style, { width: '94px', transform: 'rotate(-90deg)', accentColor: '#6a7fe0', cursor: 'pointer' });
  volRange.addEventListener('input', () => {
    engine.setVolume(Number(volRange.value));
    vol.textContent = engine.getState().volume > 0 ? '🔊' : '🔇';
  });
  volPop.setAttribute('data-nodrag', '1');
  volPop.append(volRange);
  host.append(volPop);
  const vol = mk('🔊', '音量', () => {
    const open = volPop.style.display !== 'none';
    if (open) { volPop.style.display = 'none'; return; }
    const r = host.getBoundingClientRect();
    const above = r.top > 158;
    volPop.style.bottom = above ? '50px' : 'auto';
    volPop.style.top = above ? 'auto' : '50px';
    volPop.style.display = 'flex';
    volRange.value = String(engine.getState().volume);
  });

  const close = mk('×', '停止并收起这条', () => { engine.stop(); hidden = true; paint(); });

  // 进度：自己画一条，拖动的指针事件挂在 window 上（不吃容器捕获），旁边显示时间
  const bar = document.createElement('div');
  Object.assign(bar.style, { position: 'relative', height: '18px', display: 'flex', alignItems: 'center', cursor: 'pointer', touchAction: 'none' });
  const rail = document.createElement('div');
  Object.assign(rail.style, { position: 'relative', width: '100%', height: '5px', borderRadius: '99px', background: 'rgba(255,255,255,.18)', overflow: 'hidden' });
  const fill = document.createElement('div');
  Object.assign(fill.style, { position: 'absolute', inset: '0', transformOrigin: '0 50%', transform: 'scaleX(0)', background: 'linear-gradient(90deg,#5aa7ff,#8fd3ff)', borderRadius: '99px' });
  rail.append(fill);
  bar.append(rail);

  const btns = document.createElement('div');
  Object.assign(btns.style, { display: 'flex', alignItems: 'center', gap: '6px' });
  btns.append(prev, play, next, vol, stop, close);
  row.append(title, clock);
  host.append(row, btns, bar);
  document.body.append(host);
  // 可拖动：按住条身任意空白处拖动，位置记在 localStorage
  (() => {
    const KEY = 'dsh-xiaoman-cover.mini.pos';
    host.style.touchAction = 'none';
    host.style.setProperty('-webkit-app-region', 'no-drag');
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && typeof saved.x === 'number') {
        host.style.left = saved.x + 'px';
        host.style.top = saved.y + 'px';
        host.style.right = 'auto';
        host.style.bottom = 'auto';
      }
    } catch {}
    let moving = false, ox = 0, oy = 0, sx = 0, sy = 0;
    host.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('button, input, [data-nodrag]') || (bar && bar.contains(t))) return;
      const r = host.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; moving = true;
      host.setPointerCapture(e.pointerId);
      host.style.cursor = 'grabbing';
    });
    host.addEventListener('pointermove', (e) => {
      if (!moving) return;
      const nx = Math.max(6, Math.min(window.innerWidth - host.offsetWidth - 6, ox + e.clientX - sx));
      const ny = Math.max(56, Math.min(window.innerHeight - host.offsetHeight - 6, oy + e.clientY - sy));
      host.style.left = nx + 'px';
      host.style.top = ny + 'px';
      host.style.right = 'auto';
      host.style.bottom = 'auto';
    });
    const end = (e: PointerEvent) => {
      if (!moving) return;
      moving = false;
      host.style.cursor = 'grab';
      try { host.releasePointerCapture(e.pointerId); } catch {}
      try { localStorage.setItem(KEY, JSON.stringify({ x: parseFloat(host.style.left), y: parseFloat(host.style.top) })); } catch {}
    };
    host.addEventListener('pointerup', end);
    host.addEventListener('pointercancel', end);
    host.style.cursor = 'grab';
  })();

    // 跟随主题：.xm-night 挂在 .xm-root 上，这里读 DOM 再套自己的两套色
    const fillEl = (bar?.firstElementChild?.firstElementChild ?? null) as HTMLElement | null;
    const applyTheme = () => {
      const night = !!document.querySelector('.xm-night');
      host.classList.toggle('is-night', night);
      host.querySelectorAll('button').forEach((b) => {
        const el = b as HTMLElement;
        el.style.background = night ? 'rgba(96,118,208,.34)' : 'rgba(58,76,140,.55)';
        el.style.color = night ? '#dbe6ff' : '#eaf0ff';
      });
      if (fillEl) {
        fillEl.style.background = night
          ? 'linear-gradient(90deg, #8b9bf0, #4356b4)'
          : 'linear-gradient(90deg, #6a7fe0, #46609f)';
      }
      host.style.borderColor = night ? 'rgba(150,180,255,.22)' : 'rgba(60,80,140,.35)';
    };
    applyTheme();
    const mo = new MutationObserver(applyTheme);
    mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });



  let dragging = false;
  const at = (clientX: number) => {
    const r = bar.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
  };
  let lastP = 0;
  // 拖的时候只动界面；松手才真跳，免得一次拖动触发几十次跳转
  const apply = (p: number, commit = true) => {
    lastP = p;
    const d = engine.getState().duration || 0;
    if (commit && d > 0) engine.seek(p * d);
    fill.style.transform = `scaleX(${p})`;
    clock.textContent = `${fmt(p * d)} / ${fmt(d)}`;
  };
  const onMove = (e: PointerEvent) => { if (dragging) apply(at(e.clientX), false); };
  const onUp = () => {
    if (!dragging) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    apply(lastP, true);
    dragging = false;
  };
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    apply(at(e.clientX), false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  function paint(): void {
    const s = engine.getState();
    if (!s.current) { host.style.display = 'none'; return; }
    if (s.playing) hidden = false;
    // 插件面板里有自己的播放条（.xm-mini），这里躲开，别两条一起出现
    host.style.display = hidden || document.querySelector('.xm-root') ? 'none' : 'flex';
    title.textContent = s.current.title || '正在播放';
    play.textContent = s.playing ? '⏸' : '▶';
    if (!dragging) {
      const d = s.duration || 0;
      const t = engine.time || 0;
      fill.style.transform = `scaleX(${d > 0 ? Math.min(1, t / d) : 0})`;
      clock.textContent = `${fmt(t)} / ${fmt(d)}`;
    }
  }
  const off = engine.subscribe(paint);
  const timer = window.setInterval(paint, 200);
  paint();
  return () => { window.clearInterval(timer); off(); mo.disconnect(); host.remove(); };
}

const TOOLS = ['music_status', 'music_prepare', 'music_import_voice', 'music_search', 'music_learn', 'music_play',
  'music_pitch', 'music_pitch_edit', 'music_pitch_undo'] as const;
const PITCH_TOOLS = new Set(['music_pitch', 'music_pitch_edit', 'music_pitch_undo']);

/** 卡片标题：她在干什么（用参数说，不用工具名） */
function headline(tool: string, args: Record<string, unknown>, done: boolean): string {
  const s = (k: string) => String(args[k] ?? '').trim();
  switch (tool) {
    case 'music_search': return `${done ? '找了' : '在找'}「${s('query')}」`;
    case 'music_learn': return `${done ? '学' : '准备学'}《${s('title')}》`;
    case 'music_play': return `放《${s('song')}》`;
    case 'music_pitch': return typeof args.start === 'number' ? `看了《${s('song')}》${clock(Number(args.start))}–${clock(Number(args.end))} 的音高` : `${done ? '看了' : '在看'}《${s('song')}》的音高`;
    case 'music_pitch_edit': return done ? `改了《${s('song')}》的音高` : `在改《${s('song')}》的音高，改完重新唱整首…`;
    case 'music_pitch_undo': return done ? `撤销了《${s('song')}》的修音` : '在撤销…';
    case 'music_prepare': return done ? '一键准备学歌' : '在准备学歌…';
    case 'music_import_voice': return done ? '导入她的声音' : '在导入她的声音…';
    default: return done ? '看了唱歌插件的状态' : '在看唱歌插件…';
  }
}

interface ToolViewProps {
  phase: 'preparing' | 'start' | 'result';
  toolName: string;
  block: { argsRaw?: string; call?: { argsRaw: string } | null; content?: readonly { type: string; text?: string }[]; isError?: boolean };
}

function parseArgs(raw: string | undefined): Record<string, unknown> {
  try { return raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { return {}; }
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** 结果文字最后一行写着歌库 id（修音工具都带） */
const songIdIn = (text: string) => /歌库 id：([^\s，。、]+)/.exec(text)?.[1] ?? null;

function makeToolCard(open: () => void, openEditor: (id: string) => void) {
  return function SingingToolCard(props: ToolViewProps) {
    const [more, setMore] = useState(false);
    const done = props.phase === 'result';
    const args = parseArgs(props.block.argsRaw ?? props.block.call?.argsRaw);
    const text = done ? (props.block.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n').trim() : '';
    const lines = text.split('\n');
    // 放歌的结果本身就是一句话；其余的先给第一行，点开看全部
    const shown = more ? text : lines[0] ?? '';
    const pitchSong = PITCH_TOOLS.has(props.toolName) ? songIdIn(text) : null;
    return (
      <div className={`xm-toolcard${props.block.isError ? ' is-error' : ''}`}>
        <span className="xm-toolcard-icon"><DiscIcon size={16} /></span>
        <div className="xm-toolcard-body">
          <div className="xm-toolcard-title">{headline(props.toolName, args, done)}{done ? null : <span className="xm-toolcard-dots" />}</div>
          {shown ? <div className="xm-toolcard-text">{shown}</div> : null}
          {lines.length > 1 ? <button className="xm-toolcard-more" onClick={() => setMore(!more)}>{more ? '收起' : '详细'}</button> : null}
        </div>
        {pitchSong
          ? <button className="xm-toolcard-go" onClick={() => openEditor(pitchSong)}>打开修音页</button>
          : PITCH_TOOLS.has(props.toolName) ? null : <button className="xm-toolcard-go" onClick={open}>去唱歌</button>}
      </div>
    );
  };
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    const tag = document.createElement('style');
    tag.dataset.plugin = 'dsh-xiaoman-cover';
    tag.textContent = TOOLCARD_CSS;
    document.head.append(tag);
    return () => tag.remove();
  }, 'dsh-xiaoman-cover styles');
  const Root: any = App2;
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, Root));
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 3, label: () => '小满的歌' }, DiscIcon));

  const Card = makeToolCard(
    () => ctx.layout.selectPanel(PANEL_ID),
    (id) => { ctx.layout.selectPanel(PANEL_ID); getEngine().openEditor(id); },
  );
  for (const tool of TOOLS) ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({ name: 'tool.call.toolview', key: tool }, Card));

  // 播放器引擎常驻：在对话里让她放歌、学会了自动放，都不用先打开唱歌页面
  ctx.effect(() => { getEngine().startJobs(); return mountMiniBar(); }, 'dsh-xiaoman-cover player');
}
