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
import { mountMiniPlayer } from './miniFloat';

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
  ctx.effect(() => { getEngine().startJobs(); return mountMiniPlayer(); }, 'dsh-xiaoman-cover player');
}
