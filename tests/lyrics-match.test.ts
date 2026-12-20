import { describe, expect, it } from 'vitest';
import { acceptLyricCandidate, isCreditLine, lyrBare, parseArtistTitle, parseLrcLines, stripDescriptor } from '../src/lyricsMatch';

describe('歌词匹配纯函数（2026-12-20 审查修复）', () => {
  it('制作名单：中英文职务/后缀都过滤，正常歌词（含冒号）保留', () => {
    for (const w of ['录混：马涛', '小提琴：李朋', '合唱：林灵', '录音工程师 : 郭子翊', '混音助理：张三', '人声编辑：王五', '配唱制作人：赵六', '和音编写：周八', '说唱：李四', 'Rap: Bob', 'Produced by: Tom', 'Mixed by: Tom', 'Music by: Tom', '作词：张三', '混音师：王五', '编曲/制作人：某某']) {
      expect(isCreditLine(w), w).toBe(true);
    }
    for (const w of ['你说：我爱你', '曲终人散：别离', '一颗红豆遗落天涯', '愿风迁就于它']) {
      expect(isCreditLine(w), w).toBe(false);
    }
  });

  it('先剥影视后缀，不把歌名当歌手；玲珑标题 → 玲珑；剥完为空时回退原文', () => {
    expect(stripDescriptor('玲珑 - 《醉玲珑》电视剧主题曲')).toBe('玲珑');
    expect(parseArtistTitle('玲珑 - 《醉玲珑》电视剧主题曲')).toEqual({ artist: '', title: '玲珑' });
    expect(parseArtistTitle('张靓颖-玲珑-《醉玲珑》电视剧主题曲')).toEqual({ artist: '张靓颖', title: '玲珑' });
    expect(parseArtistTitle('玲珑-《醉玲珑》电视剧主题曲')).toEqual({ artist: '', title: '玲珑' });
    expect(stripDescriptor('(Everything I Do)')).toBe('(Everything I Do)');
  });

  it('歌手-歌名：带空格优先，A-Lin 的词内连字符不断开', () => {
    expect(parseArtistTitle('A-Lin - 给我一个理由忘记')).toEqual({ artist: 'A-Lin', title: '给我一个理由忘记' });
    expect(parseArtistTitle('A-Lin-给我一个理由忘记')).toEqual({ artist: 'A-Lin', title: '给我一个理由忘记' });
    expect(parseArtistTitle('张靓颖 - 玲珑')).toEqual({ artist: '张靓颖', title: '玲珑' });
    expect(lyrBare('《玲珑》')).toBe('玲珑');
  });

  it('LRC 解析：丢制作名单与标题行、多时间戳展开、排序正确', () => {
    const lrc = [
      '[ar:张靓颖]',
      '[00:00.50]玲珑 - 张靓颖 (Jane Zhang)',
      '[00:20.00]录混：马涛',
      '[00:26.00]小提琴：李朋',
      '[00:28.50]一颗红豆遗落天涯',
      '[00:34.45][01:02.10]愿风迁就于它',
      '[00:40.00]合唱：林灵',
      '[00:46.41]寒气竟折花',
    ].join('\n');
    const out = parseLrcLines(lrc, lyrBare('玲珑'));
    expect(out.map((l) => l.text)).toEqual(['一颗红豆遗落天涯', '愿风迁就于它', '寒气竟折花', '愿风迁就于它']);
    expect(out[0].start).toBe(28.5);
    expect(out[1].start).toBe(34.45);
    expect(out[2].start).toBe(46.41);
    expect(out[3].start).toBe(62.1);
  });

  it('候选校验：歌手必须匹配（含多位歌手之一），空歌手只认同名；跳过伴奏/翻唱', () => {
    expect(acceptLyricCandidate('玲珑', ['张靓颖'], '玲珑', '张靓颖')).toBe(true);
    expect(acceptLyricCandidate('玲珑 (电视剧《醉玲珑》主题曲)', ['张靓颖'], '玲珑', '张靓颖')).toBe(true);
    expect(acceptLyricCandidate('玲珑', ['Andy Yue', 'WendyNONO'], '玲珑', '张靓颖')).toBe(false);
    expect(acceptLyricCandidate('玲珑', ['Andy Yue / WendyNONO'], '玲珑', '张靓颖')).toBe(false);
    expect(acceptLyricCandidate('玲珑', [], '玲珑', '张靓颖')).toBe(false);
    expect(acceptLyricCandidate('玲珑', ['Andy Yue'], '玲珑', '')).toBe(true); // 不知道原唱是谁时只认归一化后完全同名
    expect(acceptLyricCandidate('玲珑 (某翻唱版)', ['某人'], '玲珑', '')).toBe(false);
    expect(acceptLyricCandidate('玲珑 (48秒片段)', ['张靓颖'], '玲珑', '张靓颖')).toBe(false);
    expect(acceptLyricCandidate('玲珑（伴奏）', ['张靓颖'], '玲珑', '张靓颖')).toBe(false);
    expect(acceptLyricCandidate('玲珑', ['张靓颖', '陈奕迅'], '玲珑', '陈奕迅')).toBe(true);
  });
});
