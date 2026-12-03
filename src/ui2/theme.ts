/**
 * 新框架主题：auto 按钟点走（19:00 后雨夜，07:00 后白天），也能手动锁白天 / 雨夜。
 */
import { useEffect, useState } from 'react';

export type Theme = 'day' | 'night';
export type ThemePref = 'auto' | Theme;

const KEY = 'dsh-xiaoman-cover.theme.v2';
const LEGACY_KEY = 'dsh-xiaoman-cover.theme';

function readPref(): ThemePref {
  try {
    // 2026-12-03 起默认走自动：旧的手动值不再沿用，顺手清掉。
    localStorage.removeItem(LEGACY_KEY);
    const v = localStorage.getItem(KEY);
    return v === 'day' || v === 'night' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export function useTheme(): [Theme, ThemePref, () => void] {
  const [pref, setPref] = useState<ThemePref>(readPref);
  const [clock, setClock] = useState<Theme>(byClock);
  useEffect(() => {
    const tick = () => setClock(byClock());
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);
  const apply = (next: ThemePref) => {
    setPref(next);
    try { localStorage.setItem(KEY, next); } catch { /* ignore */ }
  };
  /** auto → 切到跟当前显示相反的固定档；白天 → 雨夜；雨夜 → 回到自动。每一下都看得见变化。 */
  const cycle = () => {
    const shown: Theme = pref === 'auto' ? clock : pref;
    if (pref === 'auto') apply(shown === 'night' ? 'day' : 'night');
    else if (pref === 'day') apply('night');
    else apply('auto');
  };
  return [pref === 'auto' ? clock : pref, pref, cycle];
}

/** 夜里从 19:00 起，早上 07:00 起算白天。 */
export const NIGHT_FROM_HOUR = 19;
export const DAY_FROM_HOUR = 7;

export function byClock(now: Date = new Date()): Theme {
  const h = now.getHours() + now.getMinutes() / 60;
  return h >= NIGHT_FROM_HOUR || h < DAY_FROM_HOUR ? 'night' : 'day';
}

export const fmtTime = (v: number): string => {
  if (!Number.isFinite(v) || v < 0) v = 0;
  return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
};
