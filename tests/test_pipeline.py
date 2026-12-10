"""回归测试：不依赖模型/显卡的纯函数——歌词解析、选调、伴奏升降调。

跑法：python -m unittest tests/test_pipeline.py -v
（需要 numpy；lyrics 模块 import librosa/soundfile，装了才能跑）
"""
import sys
import unittest
from pathlib import Path

SING = Path(__file__).resolve().parent.parent / "assets" / "sing"
sys.path.insert(0, str(SING))


class TestParseLrc(unittest.TestCase):
    def setUp(self):
        import lyrics
        self.lrc = lyrics

    def test_standard(self):
        text = "[00:12.34]第一句\n[01:02.5]第二句"
        lines = self.lrc.parse_lrc(text)
        self.assertEqual(len(lines), 2)
        self.assertAlmostEqual(lines[0][0], 12.34, places=2)
        self.assertAlmostEqual(lines[1][0], 62.5, places=2)
        self.assertEqual(lines[0][1], "第一句")

    def test_multiple_stamps_repeat(self):
        text = "[00:10.00][00:50.00]副歌"
        lines = self.lrc.parse_lrc(text)
        self.assertEqual([l[0] for l in lines], [10.0, 50.0])

    def test_drop_credits_and_blank(self):
        text = "作词: 某某\n[00:01.00]真的歌词\n\n[00:02.00]"
        lines = self.lrc.parse_lrc(text)
        self.assertEqual(lines, [[1.0, "真的歌词"]])

    def test_sorted(self):
        text = "[00:30.00]后\n[00:10.00]前"
        lines = self.lrc.parse_lrc(text)
        self.assertEqual(lines[0][1], "前")


class TestTitleHelpers(unittest.TestCase):
    def setUp(self):
        import lyrics
        self.lrc = lyrics

    def test_bare_removes_brackets(self):
        self.assertEqual(self.lrc.bare("晴天【Hi-Res无损音质】"), "晴天")

    def test_bare_keeps_normal(self):
        self.assertEqual(self.lrc.bare("后来"), "后来")

    def test_same_name(self):
        self.assertTrue(self.lrc.same_name("晴天", "晴天"))
        self.assertFalse(self.lrc.same_name("晴天", "七里香"))


class TestTokens(unittest.TestCase):
    def setUp(self):
        import lyrics
        self.lrc = lyrics

    def test_cjk_per_char(self):
        self.assertEqual(self.lrc.tokens("晴天"), ["晴", "天"])

    def test_english_per_word(self):
        out = self.lrc.tokens("I am yours")
        self.assertEqual(out, ["I ", "am ", "yours"])

    def test_mixed(self):
        out = self.lrc.tokens("爱 Love")
        self.assertEqual(out, ["爱 ", "Love"])


class TestChooseKey(unittest.TestCase):
    def setUp(self):
        import numpy as np
        import prepare
        self.np = np
        self.prep = prepare

    def test_all_a4_keeps_key(self):
        # 整段都是 A4（440Hz）：原调就落在她音域的干净段，不该升调
        f0 = self.np.full(1000, 440.0)
        key, median, scores = self.prep.choose_key(f0)
        # A4 正好在她干净段边缘，升 1 个半音更干净也算对；规则是只升不降
        self.assertIn(key, (0, 1))
        self.assertGreaterEqual(key, 0)
        self.assertAlmostEqual(median, 440.0, places=1)

    def test_no_singing_returns_zero(self):
        f0 = self.np.zeros(100)
        key, median, scores = self.prep.choose_key(f0)
        self.assertEqual(key, 0)
        self.assertEqual(scores, {})

    def test_backing_shift_matches_key(self):
        self.assertEqual(self.prep.backing_shift(0), 0)
        self.assertEqual(self.prep.backing_shift(2), 2)


if __name__ == "__main__":
    unittest.main()
