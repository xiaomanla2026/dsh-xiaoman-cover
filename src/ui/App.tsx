/** Player page: library ⇄ now playing. Both pages share one scene illustration: the playing page shows it crisp, the library page shows the same image blurred. */

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { api } from './api';
import { getEngine } from './engine';
import { LearnPill, Toast } from './Learning';
import { Library } from './Library';
import { StudioPanel } from './Studio';
import { Editor } from './Editor';
import { NowPlaying } from './NowPlaying';
import type { SceneSpec, Theme } from './scene';

const sceneCache = new Map<Theme, SceneSpec>();

function useScene(theme: Theme): SceneSpec | null {
  const [spec, setSpec] = useState<SceneSpec | null>(sceneCache.get(theme) ?? null);
  useEffect(() => {
    const hit = sceneCache.get(theme);
    if (hit) { setSpec(hit); return; }
    let alive = true;
    api.scene(theme).then((s) => {
      sceneCache.set(theme, s);
      if (alive) setSpec(s);
    }).catch(() => {});
    return () => { alive = false; };
  }, [theme]);
  return spec;
}

export type ThemePref = 'auto' | Theme;

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem('dsh-xiaoman-sing.theme');
    return v === 'day' || v === 'night' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

/** Theme: follows the system dark / light setting by default, or can be forced to day or rainy night manually. */
function useTheme(): [Theme, ThemePref, () => void] {
  const [pref, setPref] = useState<ThemePref>(readPref);
  const query = useMemo(() => (typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined), []);
  const [dark, setDark] = useState(!!query?.matches);
  useEffect(() => {
    if (!query) return;
    const on = () => setDark(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, [query]);
  const cycle = () => {
    const order: ThemePref[] = ['auto', 'day', 'night'];
    const next = order[(order.indexOf(pref) + 1) % order.length];
    setPref(next);
    try { localStorage.setItem('dsh-xiaoman-sing.theme', next); } catch { /* ignore it if it cannot be saved */ }
  };
  return [pref === 'auto' ? (dark ? 'night' : 'day') : pref, pref, cycle];
}

export function App() {
  const engine = getEngine();
  const [view, setView] = useState<'library' | 'now'>(() => (engine.state.current ? 'now' : 'library'));
  const [theme, pref, cycleTheme] = useTheme();
  const [studioOpen, setStudioOpen] = useState(false);
  const studioAsk = useSyncExternalStore(engine.subscribe, () => engine.state.studioAsk);
  const editing = useSyncExternalStore(engine.subscribe, () => engine.state.editing);
  useEffect(() => {
    if (!studioAsk) return;
    setStudioOpen(true);
    engine.consumeStudioAsk();   // treated as handled once opened, so it will not pop up again when the panel reopens
  }, [studioAsk, engine]);
  const spec = useScene(theme);

  useEffect(() => { void engine.refresh(); engine.startJobs(); }, [engine]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (!document.querySelector('.sl-root') || document.querySelector('.sl-editor')) return;
      if (e.code === 'Space') { e.preventDefault(); engine.toggle(); }
      else if (e.code === 'ArrowRight' && view === 'now') engine.seek(engine.time + 5);
      else if (e.code === 'ArrowLeft' && view === 'now') engine.seek(engine.time - 5);
      else if (e.code === 'Escape' && view === 'now') setView('library');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, view]);

  const bg = spec ? api.assetUrl(spec.blurred ?? spec.image) : null;

  return (
    <div className={`sl-root sl-view-${view} sl-theme-${theme}`}>
      <div className="sl-libbg" aria-hidden style={bg ? { backgroundImage: `url(${bg})` } : undefined} />
      <div className="sl-views">
        <div className="sl-pane sl-pane-lib" aria-hidden={view !== 'library'}>
          <Library onOpenNow={() => setView('now')} heroImage={spec ? api.assetUrl(spec.image) : null} />
        </div>
        <div className="sl-pane sl-pane-now" aria-hidden={view !== 'now'}>
          <NowPlaying spec={spec} onBack={() => setView('library')} theme={pref} onTheme={cycleTheme} />
        </div>
      </div>
      <div className="sl-overlay">
        <LearnPill />
      </div>
      <Toast />
      <StudioPanel open={studioOpen} onClose={() => setStudioOpen(false)} />
      {editing ? <Editor key={editing} id={editing} onClose={() => engine.openEditor(null)} /> : null}
    </div>
  );
}
