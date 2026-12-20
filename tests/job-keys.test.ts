import { describe, expect, it } from 'vitest';
import { jobDoneKey } from '../src/core/jobKeys';
import { jobShortSec } from '../src/ui2/jobNodes';

describe('jobDoneKey：重跑/重学沿用歌曲 id 时，用 id+endedAt 区分完成事件', () => {
  it('同 id 不同 endedAt 是两个完成事件；同 id 同 endedAt 才视为同一个', () => {
    expect(jobDoneKey({ id: 's', endedAt: 100 })).not.toBe(jobDoneKey({ id: 's', endedAt: 200 }));
    expect(jobDoneKey({ id: 's', endedAt: 100 })).toBe(jobDoneKey({ id: 's', endedAt: 100 }));
    expect(jobDoneKey({ id: 's' })).toBe('s|0');
  });
});

describe('jobShortSec 进位：不能出现 60s / 1分60秒', () => {
  it('59.6 → 1分00秒；59.4 → 59s；119.6 → 2分00秒；60.5 → 1分01秒；102 → 1分42秒', () => {
    expect(jobShortSec(59.6)).toBe('1分00秒');
    expect(jobShortSec(59.4)).toBe('59s');
    expect(jobShortSec(119.6)).toBe('2分00秒');
    expect(jobShortSec(60.5)).toBe('1分01秒');
    expect(jobShortSec(102)).toBe('1分42秒');
  });
});
