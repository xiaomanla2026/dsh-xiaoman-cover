# -*- coding: utf-8 -*-
"""2026-12-31：修音短坑/碎裂段补强（《因为爱情》2:16「爱着」、3:25「我」复发）。

- repair_short_octave_dips：长半频段修完后，1–10 帧的短半频/过渡值用干声 pyin 复测后填平
- repair_short_down_spikes：1–3 帧深下陷尖刺只看紧挨两端（不被上滑句的局部中位基线拖累）
- repair_deep_dips：低坑被「贴阈值」帧切成两截时把窄缝桥接起来（不降低 min_drop）

运行：python -m unittest tests/test_pitch_short_fixes.py -v
"""
import sys
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "assets" / "sing"))

import pitch_engine as pe


def _hz(m):
    return 440.0 * 2 ** ((m - 69) / 12.0)


class ShortOctaveDips(unittest.TestCase):
    def test_short_octave_frames_replaced_when_pyin_agrees_high(self):
        n = 300
        f0 = np.full(n, _hz(72.0))  # ~523 Hz 高音
        f0[150:152] = _hz(60.0)    # 2 帧半频
        f0[155] = _hz(63.0)        # 1 帧过渡（低 9 半音）
        dry = np.zeros(16000, dtype=np.float32)
        with mock.patch.object(pe, "_pyin_probe", return_value=(523.0, 1, 1)):
            out, fixes = pe.repair_short_octave_dips(f0, dry=dry, sr=16000)
        self.assertEqual(len(fixes), 2, fixes)
        self.assertTrue(np.allclose(out[150:152], 523.0, rtol=1e-3))
        self.assertAlmostEqual(float(out[155]), 523.0, delta=1.0)
        self.assertTrue(np.allclose(out[:150], f0[:150]))

    def test_real_low_pyin_not_touched(self):
        n = 300
        f0 = np.full(n, _hz(72.0))
        f0[150:152] = _hz(60.0)
        dry = np.zeros(16000, dtype=np.float32)
        with mock.patch.object(pe, "_pyin_probe", return_value=(261.0, 2, 2)):
            out, fixes = pe.repair_short_octave_dips(f0, dry=dry, sr=16000)
        self.assertEqual(fixes, [])
        self.assertTrue(np.allclose(out, f0))

    def test_no_dry_never_touches(self):
        n = 100
        f0 = np.full(n, _hz(72.0))
        f0[50] = _hz(60.0)
        out, fixes = pe.repair_short_octave_dips(f0, dry=None)
        self.assertEqual(fixes, [])
        self.assertTrue(np.allclose(out, f0))


class ShortDownSpikes(unittest.TestCase):
    def test_three_frame_deep_spike_bridged_between_rising_endpoints(self):
        # 仿 205.41–205.43：两端 430→450 Hz（差 <1.8 半音），中间 3 帧掉到 319/223/285
        f0 = np.array([430.1, 319.0, 223.2, 284.6, 449.6])
        out, fixes = pe.repair_short_down_spikes(f0)
        self.assertEqual(len(fixes), 1)
        self.assertEqual((fixes[0]["a"], fixes[0]["b"]), (1, 4))
        self.assertTrue(np.all(out[1:4] > 400.0))
        self.assertTrue(out[1] < out[2] < out[3])

    def test_shallow_or_long_dip_not_touched(self):
        # 只低 1 个半音（正常滑音）不碰
        shallow = np.array([430.0, 385.0, 386.0, 450.0])
        out, fixes = pe.repair_short_down_spikes(shallow)
        self.assertEqual(fixes, [])
        self.assertTrue(np.allclose(out, shallow))
        # 4 帧（超过 max_frames=3）不碰
        long4 = np.array([430.0, 250.0, 220.0, 220.0, 250.0, 450.0])
        out2, fixes2 = pe.repair_short_down_spikes(long4)
        self.assertEqual(fixes2, [])
        self.assertTrue(np.allclose(out2, long4))


class DeepDipGapBridge(unittest.TestCase):
    def test_weak_dip_split_by_near_threshold_frames_is_merged(self):
        n = 140
        base = _hz(69.0)       # 440 Hz
        low = _hz(59.0)        # 比基线低 10 半音
        near = _hz(63.8)       # 比阈值(min_drop=5)只高 0.2 半音（贴阈值、不算 low）
        f0 = np.concatenate([np.full(60, base), np.full(8, low), np.full(10, near),
                             np.full(8, low), np.full(54, base)])
        hop = 160
        t = np.arange(len(f0) * hop) / 16000.0
        dry = (0.03 * np.sqrt(2.0) * np.sin(2 * np.pi * 440.0 * t)).astype(np.float32)
        out, fixes = pe.repair_deep_dips(f0, dry=dry, sr=16000)
        self.assertEqual(len(fixes), 1, fixes)
        self.assertEqual(fixes[0]["a"], 60)
        self.assertGreaterEqual(fixes[0]["b"], 84)
        # 原本贴在阈值上方的中间 10 帧也被填平到基线附近
        self.assertTrue(np.all(out[62:85] > _hz(64.0)))


if __name__ == "__main__":
    unittest.main()
