import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pruneWorkCache, workCacheStats, clearWorkCache, WORK_CACHE_MAX_BYTES } from '../src/learner';

function song(root: string, id: string, mtimeSec: number, withWork = true) {
  const dir = join(root, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'song.json'), '{}');
  if (withWork) {
    mkdirSync(join(dir, 'work'), { recursive: true });
    writeFileSync(join(dir, 'work', 'mix.wav'), 'x');
  }
  utimesSync(join(dir, 'song.json'), mtimeSec, mtimeSec);
}

describe('pruneWorkCache：学完保留分步缓存，只留最近 N 首（M4-2）', () => {
  it('多于 keep 首时删最旧的 work，最近的原样保留；没有 work 的歌不动', () => {
    const root = mkdtempSync(join(tmpdir(), 'xm-prune-'));
    try {
      song(root, 'old', 1000);
      song(root, 'mid', 2000);
      song(root, 'new', 3000);
      song(root, 'newer', 4000);
      song(root, 'nowork', 5000, false);
      mkdirSync(join(root, '.relearn-x', 'work'), { recursive: true });
      const removed = pruneWorkCache(root, 3);
      expect(removed).toEqual(['old']);
      expect(existsSync(join(root, 'old', 'work'))).toBe(false);
      for (const id of ['mid', 'new', 'newer']) expect(existsSync(join(root, id, 'work'))).toBe(true);
      expect(existsSync(join(root, 'old', 'song.json'))).toBe(true);
      expect(existsSync(join(root, 'nowork', 'work'))).toBe(false);
      expect(existsSync(join(root, '.relearn-x', 'work'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('排队/正在重跑的歌即使最旧也不清它的 work（2026-12-20：prune 保护重跑队列）', () => {
    const root = mkdtempSync(join(tmpdir(), 'xm-prune-'));
    try {
      song(root, 'oldest-rerun', 1000);
      song(root, 'b', 2000);
      song(root, 'c', 3000);
      song(root, 'd', 4000);
      // 只留 2 首：正常情况下删 b 和 oldest-rerun；oldest-rerun 在排队重跑 → 只删 b
      const removed = pruneWorkCache(root, 2, ['oldest-rerun']);
      expect(removed).toEqual(['b']);
      expect(existsSync(join(root, 'oldest-rerun', 'work'))).toBe(true);
      expect(existsSync(join(root, 'b', 'work'))).toBe(false);
      expect(existsSync(join(root, 'c', 'work'))).toBe(true);
      expect(existsSync(join(root, 'd', 'work'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('不超过 keep 首时一首都不删；目录不存在也不报错', () => {
    const root = mkdtempSync(join(tmpdir(), 'xm-prune-'));
    try {
      song(root, 'a', 1000);
      song(root, 'b', 2000);
      expect(pruneWorkCache(root, 3)).toEqual([]);
      expect(existsSync(join(root, 'a', 'work'))).toBe(true);
      expect(pruneWorkCache(join(root, 'no-such-dir'), 3)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it('总容量上限（默认 5GB）：超出上限时把更旧的 work 也清掉，不只看数量（2026-12-20）', () => {
    const root = mkdtempSync(join(tmpdir(), 'xm-prune-'));
    try {
      song(root, 'big-old', 1000); song(root, 'mid', 2000); song(root, 'new', 3000);
      // 让每首 work 里的文件大一点（各 1KB），再用很小的上限验证「数量没超但容量超」也会清旧的
      for (const id of ['big-old', 'mid', 'new']) writeFileSync(join(root, id, 'work', 'big.bin'), Buffer.alloc(1000));
      expect(WORK_CACHE_MAX_BYTES).toBe(5 * 1024 ** 3);
      const st = workCacheStats(root);
      expect(st.count).toBe(3);
      expect(st.limitBytes).toBe(WORK_CACHE_MAX_BYTES);
      expect(st.bytes).toBeGreaterThan(3000);
      // 上限设成只够放 2 首的大小
      const removed = pruneWorkCache(root, 3, [], 2500);
      expect(removed).toEqual(['big-old']);
      expect(existsSync(join(root, 'big-old', 'work'))).toBe(false);
      expect(existsSync(join(root, 'new', 'work'))).toBe(true);
      expect(existsSync(join(root, 'mid', 'work'))).toBe(true);
      const st2 = workCacheStats(root);
      expect(st2.count).toBe(2);
      expect(st2.bytes).toBeLessThanOrEqual(2500);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('一键清理：删掉全部 work 并回报释放的空间；保护正在学/重跑的歌；不碰歌曲文件', () => {
    const root = mkdtempSync(join(tmpdir(), 'xm-prune-'));
    try {
      song(root, 'a', 1000); song(root, 'busy', 2000); song(root, 'nowork', 3000, false);
      const before = workCacheStats(root);
      expect(before.count).toBe(2);
      const r = clearWorkCache(root, ['busy']);
      expect(r.removed).toEqual(['a']);
      expect(r.freedBytes).toBeGreaterThan(0);
      expect(existsSync(join(root, 'a', 'work'))).toBe(false);
      expect(existsSync(join(root, 'busy', 'work'))).toBe(true);
      expect(existsSync(join(root, 'a', 'song.json'))).toBe(true);
      expect(workCacheStats(root).count).toBe(1);
      const r2 = clearWorkCache(root, []);
      expect(r2.removed).toEqual(['busy']);
      expect(workCacheStats(root).count).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
