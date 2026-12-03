/**
 * 新框架入口（ui2）：歌库 ⇄ 播放页两页，共用一个背景场景图（库页模糊、播放页清晰）。
 * 不依赖旧 ui/ 的 App、样式或组件；只复用 engine（播放状态）和 api（后端接口）。
 */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from '../core/api';
import { getEngine } from '../core/engine';
import { CSS } from './style';
import { useTheme, type Theme } from './theme';
import { Library } from './Library';
import { NowPlaying } from './NowPlaying';
import { MiniBar } from './MiniBar';
import { LearnSheet, type LearnTab } from './Learn';
import { StudioSheet } from './Studio';
import { EditSheet } from './Edit';

function Toast() {
  const engine = getEngine();
  const s = useSyncExternalStore(engine.subscribe, engine.getState);
  if (!s.toast) return null;
  return <div className="xm-toast">{s.toast.text}</div>;
}

export function App2() {
  const engine = getEngine();
  const s = useSyncExternalStore(engine.subscribe, engine.getState);
  const [theme, pref, cycle] = useTheme();
  const [view, setView] = useState<'library' | 'now'>(() => (s.current ? 'now' : 'library'));
  const [learnOpen, setLearnOpen] = useState<LearnTab | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [bg, setBg] = useState<string | null>(null);

  useEffect(() => { void engine.refresh(); engine.startJobs(); }, [engine]);

  useEffect(() => {
    setBg(api.assetUrl(theme === 'night' ? 'bg-night.webp' : 'bg-day.webp') + '&v=20261203d');
  }, [theme]);

  useEffect(() => {
    if (s.current && s.playing) setView('now');
  }, [s.current?.id, s.playing]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.code === 'Space') { e.preventDefault(); engine.toggle(); }
      else if (e.code === 'ArrowRight' && view === 'now') engine.seek(engine.time + 5);
      else if (e.code === 'ArrowLeft' && view === 'now') engine.seek(engine.time - 5);
      else if (e.code === 'Escape' && view === 'now') setView('library');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, view]);

  return (
    <div className={`xm-root xm-view-${view} xm-${theme === 'night' ? 'night' : 'day'}`}>
      <style data-ui="dsh-xiaoman-cover/ui2">{CSS}</style>
      <div className="xm-bg" aria-hidden style={bg ? { backgroundImage: `url(${bg})` } : undefined} />
      <div className="xm-views">
        <div className="xm-pane xm-pane-lib" aria-hidden={view !== 'library'}>
          <Library heroImage={bg} onOpenNow={() => setView('now')} onOpenLearn={(t) => setLearnOpen(t)} onOpenStudio={() => setStudioOpen(true)} />
        </div>
        <div className="xm-pane xm-pane-now" aria-hidden={view !== 'now'}>
          <NowPlaying onBack={() => setView('library')} theme={theme} pref={pref} onTheme={cycle} onEdit={(id) => setEditId(id)} />
        </div>
      </div>
      {view === 'library' ? <MiniBar onOpen={() => setView('now')} /> : null}
      {learnOpen ? <LearnSheet initialTab={learnOpen} onClose={() => setLearnOpen(null)} /> : null}
      {studioOpen ? <StudioSheet onClose={() => setStudioOpen(false)} /> : null}
      {editId ? <EditSheet id={editId} onClose={() => setEditId(null)} /> : null}
      <Toast />
    </div>
  );
}
