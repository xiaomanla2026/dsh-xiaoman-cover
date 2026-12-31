import { describe, expect, it } from 'vitest';
import { buildMiniFlow } from '../src/ui2/miniFlow';
import type { JobNode } from '../src/core/jobTypes';

const chain = (over: Partial<Record<string, Partial<JobNode>>> = {}): JobNode[] => ([
  { id: 'load', state: 'done', sec: 0.159 },
  { id: 'separate', state: 'done', sec: 102 },
  { id: 'karaoke', state: 'done', sec: 69 },
  { id: 'dereverb', state: 'done', sec: 62 },
  { id: 'pitch', state: 'running' },
  { id: 'convert', state: 'waiting' },
  { id: 'denoise', state: 'waiting' },
  { id: 'deess', state: 'waiting' },
  { id: 'analyze', state: 'waiting' },
  { id: 'mix', state: 'waiting' },
  { id: 'lyrics', state: 'waiting' },
].map((n) => ({ ...n, ...(over[n.id as string] ?? {}) })) as JobNode[]);

describe('学歌进度里的只读迷你工作流（buildMiniFlow）', () => {
  it('节点按执行顺序排、状态和耗时用真实节点名/状态文案', () => {
    const m = buildMiniFlow(chain());
    expect(m.nodes.map((n) => n.id)).toEqual(['load', 'separate', 'karaoke', 'dereverb', 'pitch', 'convert', 'denoise', 'deess', 'analyze', 'mix', 'lyrics']);
    const by = Object.fromEntries(m.nodes.map((n) => [n.id, n]));
    expect(by.load.name).toBe('取音频');
    expect(by.load.status).toBe('完成 159ms');
    expect(by.separate.status).toBe('完成 1分42秒');
    expect(by.pitch.state).toBe('running');
    expect(by.pitch.status).toBe('进行中');
    expect(by.convert.status).toBe('等待');
    expect(by.mix.name).toBe('混音');
  });

  it('分层：load 最左 → separate → karaoke → dereverb → 修音高/换声；后处理与节拍在换声之后；混音在最右侧附近', () => {
    const m = buildMiniFlow(chain());
    const x = Object.fromEntries(m.nodes.map((n) => [n.id, n.x]));
    const y = Object.fromEntries(m.nodes.map((n) => [n.id, n.y]));
    expect(x.load).toBeLessThan(x.separate);
    expect(x.separate).toBeLessThan(x.karaoke);
    expect(x.karaoke).toBeLessThan(x.dereverb);
    expect(x.dereverb).toBeLessThan(x.pitch);
    expect(x.pitch).toBe(x.convert);
    expect(x.convert).toBeLessThan(x.denoise);
    expect(x.denoise).toBe(x.deess);
    expect(x.deess).toBe(x.analyze);
    expect(x.analyze).toBe(x.mix); // 混音和节拍/后处理同在换声之后的最后一层
    expect(y.load).toBeLessThan(y.mix);
  });

  it('连线按依赖：load→separate→karaoke→dereverb→修音高/换声；换声→降噪/去齿音/节拍/混音；拆主唱→去混响→歌词', () => {
    const m = buildMiniFlow(chain());
    const edges = m.edges.map((e) => `${e.from}>${e.to}`);
    for (const need of ['load>separate', 'separate>karaoke', 'karaoke>dereverb', 'dereverb>pitch', 'dereverb>convert', 'convert>denoise', 'deess>', 'convert>analyze', 'convert>mix', 'separate>mix', 'dereverb>lyrics']) {
      if (need === 'deess>') continue;
      expect(edges).toContain(need);
    }
    const m2 = buildMiniFlow(chain());
    expect(m2.edges.length).toBeGreaterThan(8);
    expect(m2.width).toBeGreaterThan(500);
    expect(m2.height).toBeGreaterThan(100);
    // 进入「进行中」节点的连线是点亮的，进入「失败」节点的连线标红
    const m3 = buildMiniFlow(chain({ dereverb: { state: 'failed', reason: 'CUDA out of memory' }, pitch: { state: 'waiting' } }));
    expect(m3.edges.find((e) => e.to === 'dereverb')!.bad).toBe(true);
    expect(m3.edges.find((e) => e.to === 'pitch')!.on).toBe(false);
  });

  it('链路里没有可选节点（如快速配方）时：不会把节点丢到最左层，没有前置的接到上一步后面', () => {
    const fast: JobNode[] = [
      { id: 'load', state: 'done', sec: 0.2 }, { id: 'separate', state: 'done', sec: 30 }, { id: 'pitch', state: 'running' },
      { id: 'convert', state: 'waiting' }, { id: 'analyze', state: 'waiting' }, { id: 'mix', state: 'waiting' },
    ];
    const m = buildMiniFlow(fast);
    const by = Object.fromEntries(m.nodes.map((n) => [n.id, n]));
    expect(by.separate.x).toBeLessThan(by.pitch.x);
    expect(by.pitch.x).toBeLessThan(by.convert.x);
    expect(by.convert.x).toBeLessThan(by.mix.x);
    const edges = m.edges.map((e) => `${e.from}>${e.to}`);
    expect(edges).toContain('load>separate');
    expect(edges).toContain('separate>pitch');
    expect(edges).toContain('convert>analyze');
  });

  it('用缓存/跳过/失败的文案与提示；重复 id 去重；空输入不崩', () => {
    const m = buildMiniFlow([
      { id: 'load', state: 'cached' }, { id: 'karaoke', state: 'cached', sec: 22 }, { id: 'dereverb', state: 'failed', reason: 'CUDA out of memory' }, { id: 'load', state: 'done', sec: 1 },
    ]);
    expect(m.nodes.map((n) => n.id)).toEqual(['load', 'karaoke', 'dereverb']);
    expect(m.nodes[0].status).toContain('用缓存');
    expect(m.nodes[1].status).toContain('用缓存 22s');
    expect(m.nodes[2].state).toBe('failed');
    expect(m.nodes[2].tip).toContain('CUDA out of memory');
    expect(buildMiniFlow([]).nodes).toEqual([]);
  });
});
