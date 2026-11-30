/**
 * dsh-xiaoman-sing 网页端：
 *   - 侧栏「唱歌」入口 → 播放器（ui/App.tsx）
 *   - 对话里 music_* 工具的卡片：一行说她在干什么，加一个「去唱歌」按钮（切到播放器，不换会话）
 *   - 播放器引擎一进 DSH 就开始听：对话里说「放晴天」、学会一首歌，不打开唱歌页面也能放出来
 * 用到的是 DSH 网页端的公开服务：slots（main、sidebar.panellist、tool.call.toolview）、layout（selectPanel）。
 */

import React, { useState } from 'react';
import { App } from './ui/App';
import { getEngine } from './ui/engine';
import { CSS } from './ui/style';

export const PANEL_ID = 'dsh-xiaoman-sing';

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
      cursor: 'pointer', border: '0', background: 'rgba(110,150,255,.16)', color: '#dbe6ff',
      borderRadius: '9px', width: '26px', height: '26px', fontSize: '12px', lineHeight: '1', padding: '0', flex: 'none',
    });
    b.addEventListener('click', onClick);
    return b;
  };
  const prev = mk('⏮', '上一首', () => engine.step(-1));
  const play = mk('⏸', '播放 / 暂停', () => engine.toggle());
  const next = mk('⏭', '下一首', () => engine.step(1));
  const stop = mk('■', '停止（回到开头）', () => engine.stop());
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
  btns.append(prev, play, next, stop, close);
  row.append(title, clock);
  host.append(row, btns, bar);
  document.body.append(host);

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
    host.style.display = hidden ? 'none' : 'flex';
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
  return () => { window.clearInterval(timer); off(); host.remove(); };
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
      <div className={`sl-toolcard${props.block.isError ? ' is-error' : ''}`}>
        <span className="sl-toolcard-icon"><DiscIcon size={16} /></span>
        <div className="sl-toolcard-body">
          <div className="sl-toolcard-title">{headline(props.toolName, args, done)}{done ? null : <span className="sl-toolcard-dots" />}</div>
          {shown ? <div className="sl-toolcard-text">{shown}</div> : null}
          {lines.length > 1 ? <button className="sl-toolcard-more" onClick={() => setMore(!more)}>{more ? '收起' : '详细'}</button> : null}
        </div>
        {pitchSong
          ? <button className="sl-toolcard-go" onClick={() => openEditor(pitchSong)}>打开修音页</button>
          : PITCH_TOOLS.has(props.toolName) ? null : <button className="sl-toolcard-go" onClick={open}>去唱歌</button>}
      </div>
    );
  };
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    const tag = document.createElement('style');
    tag.dataset.plugin = 'dsh-xiaoman-sing';
    tag.textContent = CSS;
    document.head.append(tag);
    return () => tag.remove();
  }, 'dsh-xiaoman-sing styles');
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, App));
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 3, label: () => '小满的歌' }, DiscIcon));

  const Card = makeToolCard(
    () => ctx.layout.selectPanel(PANEL_ID),
    (id) => { ctx.layout.selectPanel(PANEL_ID); getEngine().openEditor(id); },
  );
  for (const tool of TOOLS) ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({ name: 'tool.call.toolview', key: tool }, Card));

  // 播放器引擎常驻：在对话里让她放歌、学会了自动放，都不用先打开唱歌页面
  ctx.effect(() => { getEngine().startJobs(); return mountMiniBar(); }, 'dsh-xiaoman-sing player');
}
