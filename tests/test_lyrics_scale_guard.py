# -*- coding: utf-8 -*-
"""lyrics.pick 的 span_scale 保护测试（2026-12-31）：
《请让爱情相信你》重学后后台补词：人声尾段静音让 span_scale 把官方时间轴压成 0.9356，
fit 命中从 0.857 掉到 0.429，触发 whisper 词级对齐把整首歌词时间轴改坏（18 秒空档/词挤在一起）。
规则：缩放后命中率没有明显变好，就保持官方时间轴不缩放。
"""
import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "assets" / "sing"))

import lyrics  # noqa: E402

LRC = "\n".join([
    "[ti:测试歌]",
    "[00:10.00]爱你爱你爱你爱你",
    "[00:20.00]想你念你每个夜晚",
    "[00:30.00]手牵手一起看星星",
    "[00:40.00]好不好我们一起走",
])
HEARD = "爱你爱你爱你爱你 想你念你每个夜晚 手牵手一起看星星 好不好我们一起走"


def cand(cid="test1", name="测试歌", artists=None):
    return {"id": cid, "name": name, "artists": artists or [{"name": "张靓颖"}], "source": "qq"}


def feat(rises, voiced_runs):
    # 10ms 一帧，总长 50 秒
    voiced = np.zeros(5000, bool)
    for a, b in voiced_runs:
        voiced[int(a * 100):int(b * 100)] = True
    return {"voiced": voiced, "rises": np.asarray([round(r * 100) for r in rises], dtype=int), "peaks": np.array([], float)}


class TestLyricsScaleGuard(unittest.TestCase):
    def test_scale_not_applied_when_it_makes_fit_worse(self):
        # 人声只到 37.9s（尾段静音）→ span_scale = (37.9-10)/(40-10) = 0.93；但官方行首 10/20/30/40s 就是准的
        f = feat([10.0, 20.0, 30.0, 40.0], [(10.0, 10.5), (20.0, 20.5), (30.0, 30.5), (37.5, 37.9)])
        lines, rep = lyrics.pick("测试歌", f, HEARD, search=lambda q: [cand()], lyric=lambda cid: LRC, artist="张靓颖")
        self.assertTrue(rep["found"])
        self.assertNotIn("scale", rep)          # 缩放没明显提升 → 不采用
        self.assertGreaterEqual(rep["hit"], 0.9)
        self.assertEqual([round(x["start"], 2) for x in lines], [10.0, 20.0, 30.0, 40.0])

    def test_scale_applied_when_it_actually_helps(self):
        # 官方时间轴整体被拉长（行首应在 10/19.3/28.6/37.9s）→ 缩放后 fit 命中明显变好 → 采用缩放
        f = feat([10.0, 19.3, 28.6, 37.9], [(10.0, 10.5), (19.3, 19.8), (28.6, 29.1), (37.5, 37.9)])
        lines, rep = lyrics.pick("测试歌", f, HEARD, search=lambda q: [cand()], lyric=lambda cid: LRC, artist="张靓颖")
        self.assertTrue(rep["found"])
        self.assertIn("scale", rep)
        self.assertGreaterEqual(rep["hit"], 0.9)
        self.assertLess(abs(rep["scale"] - 0.93), 0.02)

    def test_header_line_dropped_when_title_has_no_space_suffix(self):
        # 歌名「测试歌《某剧》主题曲」（没空格）：LRC 头行「测试歌 (《某剧》主题曲) - 张靓颖 (Jane Zhang)」不能被当成第 0 句
        lrc = "[ti:测试歌]\n[00:01.00]测试歌 (《某剧》主题曲) - 张靓颖 (Jane Zhang)\n" + LRC
        f = feat([10.0, 20.0, 30.0, 40.0], [(10.0, 10.5), (20.0, 20.5), (30.0, 30.5), (39.5, 39.9)])
        lines, rep = lyrics.pick("测试歌《某剧》主题曲", f, HEARD, search=lambda q: [cand(name="测试歌")], lyric=lambda cid: lrc, artist="张靓颖")
        self.assertTrue(rep["found"])
        self.assertEqual(len(lines), 4)
        self.assertTrue(all(" - 张靓颖" not in x["text"] for x in lines))


if __name__ == "__main__":
    unittest.main()
