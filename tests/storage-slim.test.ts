import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pruneWorkCache, slimOldSongs, WORK_CACHE_KEEP } from '../src/learner';

function fullSong(root: string, id: string, mixSec: number) {
  const dir = join(root, id);
  mkdirSync(join(dir, 'work'), { recursive: true });
  mkdirSync(join(dir, 'edit'), { recursive: true });
  writeFileSync(join(dir, 'song.json'), '{"title":"x"}');
  writeFileSync(join(dir, 'recipe.json'), '{}');
  writeFileSync(join(dir, 'workflow-run.json'), '{}');
  writeFileSync(join(dir, 'cover.online.jpg'), 'c');
  writeFileSync(join(dir, 'mix.flac'), 'm');
  writeFileSync(join(dir, 'work', 'mix.wav'), 'w');
  for (const f of ['inst.mp3', 'dry.flac', 'orig.mp3', 'vocals.mp3', 'plan.npy', 'edit.json', 'spec-v3-vocals.png']) writeFileSync(join(dir, 'edit', f), f);
  utimesSync(join(dir, 'mix.flac'), mixSec, mixSec);
  // 补歌词会让 song.json 的 mtime 变新：排序必须按成品 mix.* 的学成时间，不能因此把旧歌当最新
  utimesSync(join(dir, 'song.json'), mixSec + 100000, mixSec + 100000);
  return dir;
}

describe('2026-12-22 学完只保留最新 1 首的完整中间产物', () => {
  it('WORK_CACHE_KEEP = 1', () => {
    expect(WORK_CACHE_KEEP).toBe(1);
  });

  it('slimOldSongs：最新保留完整 edit/work；旧歌 edit 只留 inst.mp3+dry.flac，work 删掉；成品/歌词/封面/recipe 不动', () => {
    const root = mkdtempSync(join(tmpdir(), 'xm-slim-'));
    try {
      fullSong(root, 'oldest', 1000);
      fullSong(root, 'mid', 2000);
      fullSong(root, 'newest', 3000);
      expect(pruneWorkCache(root, WORK_CACHE_KEEP).sort()).toEqual(['mid', 'oldest']);
      const res = slimOldSongs(root, WORK_CACHE_KEEP);
      expect(res.slimmed.map((s) => s.id).sort()).toEqual(['mid', 'oldest']);
      expect(res.freedBytes).toBeGreaterThan(0);
      for (const id of ['mid', 'oldest']) {
        expect(existsSync(join(root, id, 'work'))).toBe(false);
        expect(existsSync(join(root, id, 'edit', 'inst.mp3'))).toBe(true);
        expect(existsSync(join(root, id, 'edit', 'dry.flac'))).toBe(true);
        for (const f of ['orig.mp3', 'vocals.mp3', 'plan.npy', 'edit.json', 'spec-v3-vocals.png']) expect(existsSync(join(root, id, 'edit', f))).toBe(false);
        for (const f of ['mix.flac', 'song.json', 'recipe.json', 'workflow-run.json', 'cover.online.jpg']) expect(existsSync(join(root, id, f))).toBe(true);
      }
      expect(existsSync(join(root, 'newest', 'work', 'mix.wav'))).toBe(true);
      expect(existsSync(join(root, 'newest', 'edit', 'orig.mp3'))).toBe(true);
      expect(existsSync(join(root, 'newest', 'edit', 'edit.json'))).toBe(true);
      // 第二次整理无事可做
      const again = slimOldSongs(root, WORK_CACHE_KEEP);
      expect(again.slimmed).toEqual([]);
      expect(again.freedBytes).toBe(0);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('protect 里的歌（正在重跑）不动；半成品目录不动', () => {
    const root = mkdtempSync(join(tmpdir(), 'xm-slim-'));
    try {
      fullSong(root, 'a', 1000);
      fullSong(root, 'b', 2000);
      fullSong(root, 'c', 3000);
      mkdirSync(join(root, '.relearn-x', 'work'), { recursive: true });
      mkdirSync(join(root, 'half', 'work'), { recursive: true });
      writeFileSync(join(root, 'half', 'work', 'x.wav'), 'x');
      const res = slimOldSongs(root, 1, ['a']);
      expect(res.slimmed.map((s) => s.id)).toEqual(['b']);
      expect(existsSync(join(root, 'a', 'work'))).toBe(true);
      expect(existsSync(join(root, 'a', 'edit', 'orig.mp3'))).toBe(true);
      expect(existsSync(join(root, '.relearn-x', 'work'))).toBe(true);
      expect(existsSync(join(root, 'half', 'work', 'x.wav'))).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe('2026-12-22 pruneWorkCache 半成品目录不占保留名额', () => {
  it('取消/失败留下的半成品 work 直接清掉，最新成品歌的完整 work 保留', () => {
    const root = mkdtempSync(join(tmpdir(), 'xm-slim-'));
    try {
      fullSong(root, 'newest', 3000);
      mkdirSync(join(root, 'half-cancel', 'work'), { recursive: true });
      writeFileSync(join(root, 'half-cancel', 'work', 'a.wav'), 'a');
      utimesSync(join(root, 'half-cancel', 'work'), 9000, 9000);
      expect(pruneWorkCache(root, 1)).toEqual(['half-cancel']);
      expect(existsSync(join(root, 'newest', 'work', 'mix.wav'))).toBe(true);
      expect(existsSync(join(root, 'half-cancel', 'work'))).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
