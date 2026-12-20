# -*- coding: utf-8 -*-
"""prepare.py 调独立 pitch_engine 的集成测试（不依赖换声桥/显卡）。"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
sys.path.insert(0, str(SING))


class TestPreparePitchEngineStage(unittest.TestCase):
    def test_stage_uses_engine_cli_and_writes_raw_plan_report(self):
        import prepare as P
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            work = td / "work"
            work.mkdir()
            sr = 16000
            t = np.arange(sr * 2) / sr
            y = (0.1 * np.sin(2 * np.pi * 440.0 * t)).astype(np.float32)
            dry = td / "dry.wav"
            sf.write(dry, y, sr, subtype="PCM_16")
            raw = np.full(200, 988.0, dtype=np.float32)  # B5-ish: must NOT be folded down by old pitch_fix
            raw_in = td / "raw_in.npy"
            np.save(raw_in, raw)
            cfg = {"python": sys.executable}
            report = P.run_pitch_engine_stage(cfg, dry, work, raw_f0=raw_in)
            self.assertTrue((work / "raw.npy").exists())
            self.assertTrue((work / "pitch.npy").exists())
            self.assertTrue((work / "auto_target.npy").exists())
            rp = work / "pitch_engine_report.json"
            self.assertTrue(rp.exists())
            rep = json.loads(rp.read_text(encoding="utf-8"))
            self.assertEqual(rep["engine"], "pitch_engine")
            self.assertEqual(report["engine"], "pitch_engine")
            self.assertEqual(len(np.load(work / "raw.npy")), 200)
            self.assertEqual(len(np.load(work / "pitch.npy")), 200)
            plan = np.load(work / "pitch.npy")
            voiced = plan[plan > 0]
            midi = 69 + 12 * np.log2(voiced / 440.0)
            self.assertGreater(float(np.median(midi)), 80.0)


if __name__ == "__main__":
    unittest.main()
