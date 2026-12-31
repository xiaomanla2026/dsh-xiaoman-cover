# -*- coding: utf-8 -*-
"""对唱自动检测的女声音高保护（2026-12-31）：男声独唱被拆成 male/female 两份时，假女声轨不比男声轨高 → 不判对唱。"""
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "assets" / "sing"))

from stages.duet import detect_duet  # noqa: E402


def _tone(freq, seconds=16.0, sr=44100):
    t = np.arange(int(sr * seconds)) / sr
    return (0.3 * np.sin(2 * np.pi * freq * t)).astype(np.float32)


class DuetDetectF0GuardTest(unittest.TestCase):
    def _make(self, female_freq):
        d = Path(tempfile.mkdtemp(prefix="xm-duet-"))
        self.addCleanup(lambda: shutil.rmtree(d, ignore_errors=True))
        sr = 44100
        n = int(sr * 16.0)
        t = np.arange(n) / sr
        # 0-4s male, 4-8s female, 8-12s male, 12-16s female（交替 4 段，各 ≥0.5s）
        male = np.zeros(n, np.float32); female = np.zeros(n, np.float32)
        def seg(y, a, b, f):
            i, j = int(a * sr), int(b * sr)
            y[i:j] = 0.3 * np.sin(2 * np.pi * f * t[i:j])
        seg(male, 0, 4, 120.0); seg(male, 8, 12, 120.0)
        seg(female, 4, 8, female_freq); seg(female, 12, 16, female_freq)
        voc = male + female
        for name, arr in (("vocals.wav", voc), ("male.wav", male), ("female.wav", female)):
            sf.write(str(d / name), arr, sr, subtype="PCM_16")
        return d

    def test_real_female_range_is_duet(self):
        d = self._make(300.0)
        det = detect_duet(d / "vocals.wav", d / "male.wav", d / "female.wav")
        self.assertTrue(det["isDuet"], det)
        self.assertGreater(det["femaleMedHz"], 200.0)

    def test_low_female_track_is_not_duet(self):
        # 类似《晴天》被误拆：女声轨实际是男声（147Hz）→ 不判对唱（回退原拆主唱链路）
        d = self._make(147.0)
        det = detect_duet(d / "vocals.wav", d / "male.wav", d / "female.wav")
        self.assertFalse(det["isDuet"], det)
        self.assertEqual(det.get("reason"), "female-range-too-low")

    def test_fake_female_track_lower_than_male_is_not_duet(self):
        # 类似《晴天》实测（假女声主导段 201Hz、男声主导段 249Hz）：女声轨抬高到 180 以上，但还不如男声轨高
        sr = 44100
        n = int(sr * 16.0)
        t = np.arange(n) / sr
        male = np.zeros(n, np.float32); female = np.zeros(n, np.float32)
        def seg(y, a, b, f):
            i, j = int(a * sr), int(b * sr)
            y[i:j] = 0.3 * np.sin(2 * np.pi * f * t[i:j])
        seg(male, 0, 4, 250.0); seg(male, 8, 12, 250.0)
        seg(female, 4, 8, 201.0); seg(female, 12, 16, 201.0)
        d = Path(tempfile.mkdtemp(prefix="xm-duet-"))
        self.addCleanup(lambda: shutil.rmtree(d, ignore_errors=True))
        for name, arr in (("vocals.wav", male + female), ("male.wav", male), ("female.wav", female)):
            sf.write(str(d / name), arr, sr, subtype="PCM_16")
        det = detect_duet(d / "vocals.wav", d / "male.wav", d / "female.wav")
        self.assertFalse(det["isDuet"], det)
        self.assertEqual(det.get("reason"), "female-not-higher")

    def test_duet_with_male_intro_in_female_track_is_duet(self):
        # 类似《因为爱情》：女声轨前段也带着男声主歌（150Hz 占大半），后面才有女声主导段（300Hz）
        # → 不能拿整轨中位判（会把真对唱误判成独唱），要按女声主导段算；旧逻辑这里中位 150 → 误判。
        sr = 44100
        n = int(sr * 22.0)
        t = np.arange(n) / sr
        male = np.zeros(n, np.float32); female = np.zeros(n, np.float32)
        def seg(y, a, b, f):
            i, j = int(a * sr), int(b * sr)
            y[i:j] = 0.3 * np.sin(2 * np.pi * f * t[i:j])
        seg(male, 0, 10, 120.0); seg(male, 13, 14, 120.0); seg(male, 17, 22, 120.0)
        seg(female, 0, 10, 150.0)   # 前段两轨都响（男声主歌混进女声轨）
        seg(female, 10, 13, 300.0); seg(female, 14, 17, 300.0)
        d = Path(tempfile.mkdtemp(prefix="xm-duet-"))
        self.addCleanup(lambda: shutil.rmtree(d, ignore_errors=True))
        for name, arr in (("vocals.wav", male + female), ("male.wav", male), ("female.wav", female)):
            sf.write(str(d / name), arr, sr, subtype="PCM_16")
        det = detect_duet(d / "vocals.wav", d / "male.wav", d / "female.wav")
        self.assertTrue(det["isDuet"], det)
        self.assertGreater(det["femaleMedHz"], 250.0)


if __name__ == "__main__":
    unittest.main()
