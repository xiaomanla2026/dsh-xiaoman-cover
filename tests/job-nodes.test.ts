import { describe, expect, it } from 'vitest';
import { jobNodeName, jobNodeStateLabel, jobShortReason, jobShortSec } from '../src/ui2/jobNodes';

describe('jobNodes 展示辅助（M4-1）', () => {
  it('节点中文名与 steps.json 对齐（抽查）', () => {
    expect(jobNodeName('load')).toBe('取音频');
    expect(jobNodeName('dereverb')).toBe('去混响');
    expect(jobNodeName('mix')).toBe('混音');
    expect(jobNodeName('未知')).toBe('未知');
  });
  it('耗时与状态文案', () => {
    expect(jobShortSec(0.8)).toBe('800ms');
    expect(jobShortSec(4.52)).toBe('4.5s');
    expect(jobShortSec(12.4)).toBe('12s');
    expect(jobShortSec(65)).toBe('1分05秒');
    expect(jobShortSec(undefined)).toBe('');
    expect(jobNodeStateLabel('waiting')).toBe('等待');
    expect(jobNodeStateLabel('running')).toBe('进行中');
    expect(jobNodeStateLabel('done', 4.5)).toBe('完成 4.5s');
    expect(jobNodeStateLabel('done')).toBe('完成');
    expect(jobNodeStateLabel('cached')).toBe('用缓存');
    expect(jobNodeStateLabel('skipped')).toBe('跳过');
    expect(jobNodeStateLabel('failed')).toBe('失败');
    expect(jobShortReason('  a\n b  ', 3)).toBe('a b');
    expect(jobShortReason('abcdef', 3)).toBe('abc…');
  });
});
