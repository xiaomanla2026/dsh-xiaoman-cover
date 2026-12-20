import { describe, expect, it } from 'vitest';
import { applyJobEvent } from '../src/learner';
import type { JobNode } from '../src/learner';
import { jobNodeName, jobNodeStateLabel, jobShortReason, jobShortSec } from '../src/ui2/jobNodes';

const CHAIN = ['load', 'separate', 'karate-missing-placeholder'].slice(0, 2).concat(['mix']);

describe('applyJobEvent：学歌任务的节点运行态（M4-1）', () => {
  it('chain start 初始化等待；start → 进行中；done 记耗时；cached / skipped', () => {
    let nodes: JobNode[] | undefined = applyJobEvent(undefined, { step: 'chain', state: 'start', steps: CHAIN });
    expect(nodes).toEqual([{ id: 'load', state: 'waiting' }, { id: 'separate', state: 'waiting' }, { id: 'mix', state: 'waiting' }]);
    nodes = applyJobEvent(nodes, { step: 'load', state: 'start' });
    expect(nodes![0]).toEqual({ id: 'load', state: 'running' });
    nodes = applyJobEvent(nodes, { step: 'load', state: 'done', sec: 1.2 });
    expect(nodes![0]).toEqual({ id: 'load', state: 'done', sec: 1.2 });
    nodes = applyJobEvent(nodes, { step: 'separate', state: 'start' });
    nodes = applyJobEvent(nodes, { step: 'separate', state: 'cached', sec: 0 });
    expect(nodes![1]).toEqual({ id: 'separate', state: 'cached', sec: 0 });
    nodes = applyJobEvent(nodes, { step: 'separate', state: 'skipped' });
    expect(nodes![1].state).toBe('skipped');
  });

  it('不是链上节点的行（log/report/quality/未知 step）原样返回同一个数组', () => {
    const nodes = applyJobEvent(undefined, { step: 'chain', state: 'start', steps: ['load', 'separate'] });
    const before = nodes;
    expect(applyJobEvent(nodes, { step: 'load', state: 'log', message: 'x' })).toBe(before);
    expect(applyJobEvent(nodes, { step: 'quality', state: 'done', score: 0.9 })).toBe(before);
    expect(applyJobEvent(nodes, { step: 'error', state: 'failed', reason: '没有 stage 信息' })).toBe(before);
    expect(applyJobEvent(undefined, { step: 'load', state: 'start' })).toBeUndefined();
  });

  it('节点 failed → failed + reason；error 按文本里的 stage 名归因', () => {
    let nodes = applyJobEvent(undefined, { step: 'chain', state: 'start', steps: ['load', 'separate', 'mix'] });
    nodes = applyJobEvent(nodes, { step: 'load', state: 'done', sec: 0.1 });
    nodes = applyJobEvent(nodes, { step: 'separate', state: 'failed', reason: 'boom' });
    expect(nodes![1]).toEqual({ id: 'separate', state: 'failed', reason: 'boom' });
    nodes = applyJobEvent(undefined, { step: 'chain', state: 'start', steps: ['load', 'separate', 'mix'] });
    nodes = applyJobEvent(nodes, { step: 'load', state: 'done', sec: 0.1 });
    nodes = applyJobEvent(nodes, { step: 'separate', state: 'start' });
    nodes = applyJobEvent(nodes, { step: 'error', state: 'failed', reason: 'stage separate 失败: CUDA out of memory' });
    expect(nodes![1].state).toBe('failed');
    expect(nodes![1].reason).toContain('CUDA out of memory');
    expect(nodes![2].state).toBe('waiting');
    expect(nodes![0].state).toBe('done');
  });

  it('error 没带 stage 名时归到当前 running 的节点', () => {
    let nodes = applyJobEvent(undefined, { step: 'chain', state: 'start', steps: ['load', 'separate'] });
    nodes = applyJobEvent(nodes, { step: 'load', state: 'done', sec: 0.2 });
    nodes = applyJobEvent(nodes, { step: 'separate', state: 'start' });
    nodes = applyJobEvent(nodes, { step: 'error', state: 'failed', reason: '进程被结束' });
    expect(nodes![1].state).toBe('failed');
    expect(nodes![1].reason).toBe('进程被结束');
    expect(nodes![0].state).toBe('done');
  });
});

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
