# -*- coding: utf-8 -*-
"""防八度误判（pitch_engine.repair_octave_halves）测试。

运行：python -m unittest tests/test_pitch_octave_half.py -v
"""
import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
sys.path.insert(0, str(SING))

import pitch_engine as pe

SR = 16000
FPS = 100.0


def _hz(m):
    return 440.0 * 2 ** ((m - 69) / 12.0)


def _dry_with_tone(n_frames, a, b, hz, base=440.0, amp=0.25):
    """合成干声：整段是 base 正弦，第 [a,b) 帧换成 hz 正弦。"""
    total = int(round(n_frames / FPS * SR))
    t = np.arange(total) / SR
    y = amp * np.sin(2 * np.pi * base * t)
    s = int(round(a / FPS * SR))
    e = int(round(b / FPS * SR))
    tt = np.arange(e - s) / SR
    y[s:e] = amp * np.sin(2 * np.pi * hz * tt)
    return y.astype(np.float32)


class TestOctaveHalf(unittest.TestCase):
    def test_false_low_octave_fixed(self):
        """提取器在 150–170 帧掉到 220Hz（半频），干声 pyin 听到 440Hz → 抬回高八度。"""
        n = 400
        f0 = np.full(n, _hz(69.0))
        f0[150:170] = _hz(57.0)
        dry = _dry_with_tone(n, 0, n, 440.0)
        out, fixes, skipped = pe.repair_octave_halves(f0, dry=dry, sr=SR)
        self.assertEqual(len(fixes), 1, skipped)
        self.assertEqual((fixes[0]["a"], fixes[0]["b"]), (150, 170))
        self.assertAlmostEqual(fixes[0]["ratio"], 2.0, delta=0.15)
        np.testing.assert_allclose(out[150:170], _hz(69.0), rtol=0.02)
        np.testing.assert_allclose(out[:150], f0[:150])
        np.testing.assert_allclose(out[170:], f0[170:])

    def test_real_low_note_kept(self):
        """上下文规则会把它当候选（低 12 半音），但干声 pyin 也说 220Hz → 真低音，不动。"""
        n = 400
        f0 = np.full(n, _hz(69.0))
        f0[150:170] = _hz(57.0)
        dry = _dry_with_tone(n, 150, 170, 220.0)
        out, fixes, skipped = pe.repair_octave_halves(f0, dry=dry, sr=SR)
        self.assertEqual(fixes, [])
        self.assertTrue(any(x["a"] == 150 for x in skipped))
        np.testing.assert_allclose(out, f0)

    def test_no_dry_never_touches_f0(self):
        n = 400
        f0 = np.full(n, _hz(69.0))
        f0[150:170] = _hz(57.0)
        out, fixes, skipped = pe.repair_octave_halves(f0, dry=None)
        self.assertEqual(fixes, [])
        self.assertTrue(skipped)
        np.testing.assert_allclose(out, f0)

    def test_long_low_note_not_touched(self):
        """> 1.1 秒的低音段不当作掉八度误判。"""
        n = 600
        f0 = np.full(n, _hz(69.0))
        f0[100:250] = _hz(57.0)
        dry = _dry_with_tone(n, 0, n, 440.0)
        out, fixes, skipped = pe.repair_octave_halves(f0, dry=dry, sr=SR)
        self.assertEqual(fixes, [])
        np.testing.assert_allclose(out, f0)


if __name__ == "__main__":
    unittest.main()
