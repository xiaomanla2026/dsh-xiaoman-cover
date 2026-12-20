# -*- coding: utf-8 -*-
"""回归（2026-12-20）：「保留颤音」开关必须真的参与自动修音（以前只写进报告，是 placebo）。
- 开（默认）：修正只整体平移这个音，原唱的颤音幅度保留；
- 关：被修正的音直接压到准星（目标半音）上，颤音被拉平；
- 没被修正（容差内）的音不受开关影响。
"""
import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
if str(SING) not in sys.path:
    sys.path.insert(0, str(SING))

from auto_pitch import build_auto_target

REPAIRS_OFF = {"quietLow": False, "octaveDip": False, "extremeGlide": False, "fastRebound": False, "glitchRepair": False}


def _vibrato_note(center_midi: float, amp_semitone: float = 0.30, frames: int = 100) -> np.ndarray:
    raw = np.zeros(300, dtype=np.float64)
    t = np.arange(frames)
    vibr = center_midi + amp_semitone * np.sin(2 * np.pi * 5.0 * t / 100.0)  # 5Hz 颤音
    raw[100:100 + frames] = 440.0 * 2.0 ** ((vibr - 69.0) / 12.0)
    return raw


def _midi(f: np.ndarray) -> np.ndarray:
    f = np.asarray(f, dtype=np.float64)
    out = np.full(len(f), np.nan)
    m = f > 0
    out[m] = 69.0 + 12.0 * np.log2(f[m] / 440.0)
    return out


def _run(raw: np.ndarray, preserve: bool):
    timeline = [{"a": 0, "b": len(raw), "root": 0, "scale": "chromatic"}]
    return build_auto_target(
        raw, timeline=timeline, tolerance_cents=10.0, max_correction_cents=50.0, strength=0.85,
        retune_ms=40.0, transition_ms=60.0, preserve_vibrato=preserve, repairs=dict(REPAIRS_OFF),
    )


class TestPreserveVibrato(unittest.TestCase):
    def test_off_flattens_vibrato_on_corrected_note_on_keeps_it(self):
        # 中心 A3+35 音分（在容差外，要修正到 A3=57.0），颤音 ±30 音分
        raw = _vibrato_note(57.35)
        target_on, rep_on = _run(raw, True)
        target_off, rep_off = _run(raw, False)
        interior = slice(130, 190)  # 跳过音头音尾的过渡
        mr = _midi(raw)[interior]
        mo = _midi(target_on)[interior]
        mf = _midi(target_off)[interior]
        self.assertGreater(float(np.nanstd(mr)), 0.15)  # 合成输入确实有颤音（±30 音分 → std≈0.21）
        # 开：保留颤音（幅度与输入一致），只是整体往上修了 0.85×35 音分
        self.assertGreater(float(np.nanstd(mo)), 0.15)
        self.assertAlmostEqual(float(np.nanmean(mo)), 57.35 - 0.35 * 0.85, delta=0.02)
        # 关：颤音被拉平，稳定落在准星 A3（57.0）上
        self.assertLess(float(np.nanstd(mf)), 0.01)
        self.assertAlmostEqual(float(np.nanmean(mf)), 57.0, delta=0.01)
        # 报告如实反映开关
        self.assertTrue(rep_on["params"]["preserveVibrato"])
        self.assertFalse(rep_off["params"]["preserveVibrato"])

    def test_within_tolerance_note_not_touched_by_flattening(self):
        # 中心 A3+4 音分：在 10 音分容差内 → 不该被修；关掉保留颤音也不该动它
        raw = _vibrato_note(57.04)
        target_off, rep_off = _run(raw, False)
        m = [d for d in rep_off["decisions"] if d["status"] == "within_tolerance"]
        self.assertEqual(len(m), 1)
        interior = slice(130, 190)
        self.assertGreater(float(np.nanstd(_midi(target_off)[interior])), 0.15)
        np.testing.assert_allclose(target_off[100:200], raw[100:200].astype(np.float32), rtol=0, atol=1e-3)


if __name__ == "__main__":
    unittest.main()
