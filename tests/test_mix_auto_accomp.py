# -*- coding: utf-8 -*-
"""自动压伴奏单元测试（2026-12-31）：唱段实测人声/伴奏响度 → 伴奏增益，让人声高出 accompUnderDb dB。"""
import json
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
import prepare  # noqa: E402
import pipeline  # noqa: E402


class MixAutoAccompTest(unittest.TestCase):
    def test_gain_targets_voice_above_accomp_on_active_frames(self):
        sr = prepare.SR
        t = np.arange(sr * 4) / sr
        voice = np.zeros_like(t)
        a, b = int(sr * 1.0), int(sr * 2.5)
        voice[a:b] = 0.5 * np.sin(2 * np.pi * 440 * t[a:b])
        inst = 0.8 * np.sin(2 * np.pi * 997 * t)
        g, info = prepare.auto_accomp_gain(voice, inst, under_db=3.5, trim=0.8)
        self.assertTrue(info["used"])
        self.assertGreater(info["activeSec"], 1.0)
        # 唱段内：人声 RMS=0.5/√2，伴奏 RMS=0.8/√2；人声先比伴奏低约 4.08 dB，要让人声高 3.5 dB → 伴奏再降约 7.58 dB
        vr = 0.5 / np.sqrt(2.0); ar = 0.8 / np.sqrt(2.0)
        expect = 10 ** ((20 * np.log10(vr) - 3.5 - 20 * np.log10(ar)) / 20.0)
        self.assertAlmostEqual(g, expect, delta=expect * 0.02)
        self.assertLess(g, 0.5)  # 伴奏被自动压低
        # trim 0.4 = 相对默认(0.8)再降 6 dB → 增益减半
        g2, _ = prepare.auto_accomp_gain(voice, inst, under_db=3.5, trim=0.4)
        self.assertAlmostEqual(g2, g * 0.5, delta=g * 0.02)
        # 更大的人声余量 → 伴奏更低
        g3, _ = prepare.auto_accomp_gain(voice, inst, under_db=5.0, trim=0.8)
        self.assertLess(g3, g)

    def test_no_voice_falls_back_to_manual_trim(self):
        sr = prepare.SR
        inst = 0.8 * np.sin(2 * np.pi * 997 * np.arange(sr * 2) / sr)
        g, info = prepare.auto_accomp_gain(np.zeros(sr * 2), inst, under_db=3.5, trim=0.8)
        self.assertFalse(info["used"])
        self.assertAlmostEqual(g, 0.8)

    def test_duet_other_voice_counts_as_vocal(self):
        """2027-01-01 ④：对唱另一路也算「人声」——只在另一路唱的那段也要算进唱段，两路合起来按目标压伴奏。"""
        sr = prepare.SR
        t = np.arange(sr * 4) / sr
        voice = np.zeros_like(t)
        other = np.zeros_like(t)
        a1, b1 = int(sr * 0.5), int(sr * 2.0)
        a2, b2 = int(sr * 2.0), int(sr * 3.5)
        voice[a1:b1] = 0.20 * np.sin(2 * np.pi * 440 * t[a1:b1])
        other[a2:b2] = 0.90 * np.sin(2 * np.pi * 550 * t[a2:b2])
        inst = 0.6 * np.sin(2 * np.pi * 997 * t)
        g1, info1 = prepare.auto_accomp_gain(voice, inst, 3.5, 0.8)
        g2, info2 = prepare.auto_accomp_gain(voice, inst, 3.5, 0.8, other=other, other_gain=1.0)
        self.assertFalse(info1["otherUsed"])
        self.assertTrue(info2["otherUsed"])
        self.assertTrue(info2["used"])
        # 唱段从主轨单独唱的 ~1.5s 变成两路合起来 ~3.0s
        self.assertGreater(info2["activeSec"], info1["activeSec"] + 1.0)
        # 另一路更响 → 合起来的人声能量更大 → 伴奏可以相对更高（增益更大），不会把伴奏误压太低
        self.assertGreater(g2, g1)
        # other_gain=0 与不传 other 完全一致（关掉另一路就不参与）
        g0, _ = prepare.auto_accomp_gain(voice, inst, 3.5, 0.8, other=other, other_gain=0.0)
        self.assertAlmostEqual(g0, g1, delta=g1 * 0.02)

    def test_steps_schema_and_cfg_mapping(self):
        by_step = pipeline.step_schema()
        defs = {p["key"]: p for p in by_step["mix"]}
        self.assertIn("autoAccomp", defs)
        self.assertEqual(defs["autoAccomp"]["type"], "switch")
        self.assertTrue(defs["autoAccomp"]["default"])
        self.assertIn("accompUnderDb", defs)
        self.assertEqual(defs["accompUnderDb"]["type"], "number")
        self.assertAlmostEqual(float(defs["accompUnderDb"]["default"]), 3.5)
        cfg = {"steps": [{"id": "mix", "params": {"autoAccomp": False, "accompUnderDb": 2.0}}]}
        params = pipeline.collect_step_params(cfg)
        pipeline.apply_step_params_to_cfg(cfg, params)
        self.assertIs(cfg["autoAccomp"], False)
        self.assertAlmostEqual(float(cfg["accompUnderDb"]), 2.0)

    @unittest.skipUnless(shutil.which("ffmpeg"), "需要 ffmpeg")
    def test_mix_song_auto_balance_flac(self):
        sr = prepare.SR
        t = np.arange(sr * 4) / sr
        voice = np.zeros_like(t)
        a, b = int(sr * 0.8), int(sr * 3.2)
        voice[a:b] = 0.25 * np.sin(2 * np.pi * 440 * t[a:b])
        inst = 0.5 * np.sin(2 * np.pi * 1000 * t)
        tmp = Path(tempfile.mkdtemp(prefix="xm-mix-test-"))
        try:
            vp = tmp / "cover.wav"; ip = tmp / "inst.wav"; out = tmp / "mix.flac"
            sf.write(vp, voice.astype(np.float32), sr, subtype="PCM_16")
            sf.write(ip, np.stack([inst, inst], axis=1).astype(np.float32), sr, subtype="PCM_16")  # 实测 inst.wav 为立体声（单声道送到 amix 会差 3dB）
            prepare.mix_song(vp, ip, None, out, 0.0, "flac", 0.8, auto_accomp=True, accomp_under_db=3.5)
            y, sr2 = sf.read(str(out), dtype="float32")
            if y.ndim > 1:
                y = y.mean(axis=1)
            seg = y[int(1.2 * sr2):int(2.8 * sr2)]
            n = len(seg)
            win = np.hanning(n)
            spec = np.abs(np.fft.rfft(seg * win))
            freqs = np.fft.rfftfreq(n, 1.0 / sr2)
            def band(f):
                k = int(round(f / (freqs[1] - freqs[0])))
                return float(np.sqrt(np.sum(spec[max(0, k - 3):k + 4] ** 2)))
            v_db = 20 * np.log10(max(band(440.0), 1e-9))
            i_db = 20 * np.log10(max(band(1000.0), 1e-9))
            diff = v_db - i_db
            self.assertGreater(diff, 2.3)
            self.assertLess(diff, 4.7)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    @unittest.skipUnless(shutil.which("ffmpeg"), "需要 ffmpeg")
    def test_mix_song_duet_auto_balances_combined_voices(self):
        """对唱 duet=True：成品里「两路合起来的人声」在唱段比伴奏高约 accompUnderDb dB。"""
        sr = prepare.SR
        t = np.arange(sr * 4) / sr
        voice = np.zeros_like(t)
        other = np.zeros_like(t)
        a, b = int(sr * 0.8), int(sr * 3.2)
        voice[a:b] = 0.20 * np.sin(2 * np.pi * 440 * t[a:b])
        other[a:b] = 0.28 * np.sin(2 * np.pi * 660 * t[a:b])
        inst = 0.5 * np.sin(2 * np.pi * 1000 * t)
        tmp = Path(tempfile.mkdtemp(prefix="xm-mix-duet-test-"))
        try:
            vp = tmp / "cover.wav"
            ip = tmp / "inst.wav"
            bp = tmp / "back.wav"
            out = tmp / "mix.flac"
            sf.write(vp, voice.astype(np.float32), sr, subtype="PCM_16")
            sf.write(ip, np.stack([inst, inst], axis=1).astype(np.float32), sr, subtype="PCM_16")
            sf.write(bp, other.astype(np.float32), sr, subtype="PCM_16")
            prepare.mix_song(vp, ip, bp, out, harmony=1.0, out_format="flac", accomp=0.8,
                             auto_accomp=True, accomp_under_db=3.5, duet=True)
            y, sr2 = sf.read(str(out), dtype="float32")
            if y.ndim > 1:
                y = y.mean(axis=1)
            seg = y[int(1.2 * sr2):int(2.8 * sr2)]
            n = len(seg)
            spec = np.abs(np.fft.rfft(seg * np.hanning(n)))
            freqs = np.fft.rfftfreq(n, 1.0 / sr2)
            def band(f):
                k = int(round(f / (freqs[1] - freqs[0])))
                return float(np.sqrt(np.sum(spec[max(0, k - 3):k + 4] ** 2)))
            v_db = 20 * np.log10(max(np.hypot(band(440.0), band(660.0)), 1e-9))
            i_db = 20 * np.log10(max(band(1000.0), 1e-9))
            diff = v_db - i_db
            self.assertGreater(diff, 2.1)
            self.assertLess(diff, 4.9)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
