"""2026-12-30：deepDip 只修弱音/气声里的假深坑（《因为爱情》最后一句「我」字尾 2:05.55–2:05.87：392→236→392 Hz），
干声能量充足的真低音短音（126.88–127.19s 处的 294 Hz）不修。"""
import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "assets" / "sing"))

import pitch_engine as pe


def _tone_like(n, rms, sr=16000, freq=392.0):
    """合成一段干声：振幅使 RMS 约等于 rms（10 ms hop 的帧与引擎对齐）。"""
    hop = sr // 100
    t = np.arange(n * hop) / sr
    amp = rms * np.sqrt(2.0)
    return (amp * np.sin(2 * np.pi * freq * t)).astype(np.float32)


class DeepDipWeakGate(unittest.TestCase):
    def _dip(self, dip_len=32):
        return np.concatenate([np.full(70, 392.0), np.full(dip_len, 260.0), np.full(70, 392.0)])

    def test_weak_u_dip_is_repaired(self):
        f0 = self._dip()
        dry = _tone_like(len(f0), 0.03)
        out, fixes = pe.repair_deep_dips(f0, dry=dry, sr=16000)
        self.assertEqual(len(fixes), 1)
        self.assertEqual(fixes[0]["a"], 70)
        self.assertEqual(fixes[0]["b"], 101)
        # 坑里被填成两侧基线之间（G4 附近），不再是 260 Hz；最边缘 3 帧是原值与填平值的渐变
        self.assertTrue(np.all(out[73:99] > 380.0))
        self.assertAlmostEqual(float(out[85]), 392.0, delta=5.0)
        self.assertTrue(out[70] > 260.0 and out[101] > 260.0)

    def test_strong_true_low_note_is_kept(self):
        f0 = self._dip(31)
        dry = _tone_like(len(f0), 0.18)  # 干声真的在唱（RMS ~0.18），不是气口
        out, fixes = pe.repair_deep_dips(f0, dry=dry, sr=16000)
        self.assertEqual(fixes, [])
        self.assertTrue(np.allclose(out, f0))

    def test_no_dry_falls_back_to_old_behaviour(self):
        # 不给干声：仍按旧规则修短坑（单测/旧调用方兼容）
        f0 = self._dip(10)
        out, fixes = pe.repair_deep_dips(f0)
        self.assertEqual(len(fixes), 1)

    def test_double_repair_not_repeated(self):
        # 一段 low 最多只修一次（之前 206.55–206.80 被修两遍）
        f0 = self._dip()
        dry = _tone_like(len(f0), 0.03)
        _, fixes = pe.repair_deep_dips(f0, dry=dry, sr=16000)
        a, b = fixes[0]["a"], fixes[0]["b"]
        for f in fixes[1:]:
            self.assertTrue(f["b"] < a or f["a"] > b, f"overlap {fixes}")


if __name__ == "__main__":
    unittest.main()
