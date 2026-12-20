# -*- coding: utf-8 -*-
"""阶段 2B Task 2：separate / karaoke / dereverb adapter 测试（mock 模型，不依赖 GPU）。"""
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
sys.path.insert(0, str(SING))


def _wav(path: Path, sec: float = 1.0, amp: float = 0.1, sr: int = 16000):
    path.parent.mkdir(parents=True, exist_ok=True)
    t = np.arange(int(sr * sec)) / sr
    sf.write(path, (amp * np.sin(2 * np.pi * 440.0 * t)).astype(np.float32), sr, subtype="PCM_16")
    return path


class TestFrontStages(unittest.TestCase):
    def setUp(self):
        import pipeline
        self.tmp = tempfile.TemporaryDirectory()
        self.td = Path(self.tmp.name)
        self.work = self.td / "work"
        self.work.mkdir()
        self.events = []
        self.ctx = pipeline.StageContext(cfg={}, args=SimpleNamespace(), out=self.td / "out", work=self.work,
                                         emit=lambda **kw: self.events.append(kw))
        self.prep = sys.modules.get("prepare")
        if self.prep is None:
            import prepare
            self.prep = prepare

    def tearDown(self):
        self.tmp.cleanup()

    def test_separate_msst_writes_vocals_and_caches(self):
        from stages import separate
        mix = _wav(self.work / "mix.wav")
        self.ctx.state["mix_path"] = mix
        done = self.work / "mock_sep"
        _wav(done / "vocals.wav")
        self.ctx.cfg["separator"] = {"type": "mel_band_roformer"}
        calls = []
        def fake_msst(cfg, model, source, out, extract_instrumental=False):
            calls.append(1)
            return done
        with patch.object(self.prep, "msst", side_effect=fake_msst), \
             patch.object(self.prep, "analyze_singing", return_value={"score": 0.9}):
            r1 = separate.run(self.ctx)
            self.assertFalse(r1["cached"])
            self.assertTrue((self.work / "vocals.wav").exists())
            self.assertEqual(self.ctx.state["lead_path"], self.work / "vocals.wav")
            self.assertTrue(any(e.get("step") == "gate" for e in self.events))
            r2 = separate.run(self.ctx)
            self.assertTrue(r2["cached"])
            self.assertEqual(len(calls), 1)

    def test_karaoke_enabled_writes_lead_back_and_caches(self):
        from stages import karaoke
        voc = _wav(self.work / "vocals.wav")
        self.ctx.state["voc_path"] = voc
        self.ctx.cfg["karaoke"] = {"type": "mel_band_roformer"}
        done = self.work / "mock_kar"
        _wav(done / "vocals.wav")
        _wav(done / "instrumental.wav", amp=0.001)
        calls = []
        def fake_msst(cfg, model, source, out, extract_instrumental=False):
            calls.append(1)
            return done
        with patch.object(self.prep, "msst", side_effect=fake_msst):
            r1 = karaoke.run(self.ctx)
            self.assertFalse(r1["cached"])
            self.assertTrue((self.work / "lead.wav").exists())
            self.assertTrue((self.work / "back.wav").exists())
            self.assertEqual(self.ctx.state["lead_path"], self.work / "lead.wav")
            r2 = karaoke.run(self.ctx)
            self.assertTrue(r2["cached"])
            self.assertEqual(len(calls), 1)

    def test_karaoke_disabled_copies_vocals_to_lead(self):
        from stages import karaoke
        voc = _wav(self.work / "vocals.wav")
        self.ctx.state["voc_path"] = voc
        r = karaoke.run(self.ctx)
        self.assertTrue((self.work / "lead.wav").exists())
        self.assertEqual(self.ctx.state["lead_path"], self.work / "lead.wav")
        self.assertIsNone(r["back_path"])

    def test_dereverb_enabled_writes_dry_and_caches(self):
        from stages import dereverb
        lead = _wav(self.work / "lead.wav")
        self.ctx.state["lead_path"] = lead
        self.ctx.cfg["dereverb"] = {"type": "mel_band_roformer"}
        done = self.work / "mock_drv"
        _wav(done / "noreverb.wav")
        calls = []
        def fake_msst(cfg, model, source, out, extract_instrumental=False):
            calls.append(1)
            return done
        with patch.object(self.prep, "msst", side_effect=fake_msst):
            r1 = dereverb.run(self.ctx)
            self.assertFalse(r1["cached"])
            self.assertTrue((self.work / "dry.wav").exists())
            self.assertEqual(self.ctx.state["dry_path"], self.work / "dry.wav")
            r2 = dereverb.run(self.ctx)
            self.assertTrue(r2["cached"])
            self.assertEqual(len(calls), 1)

    def test_dereverb_disabled_copies_lead_to_dry(self):
        from stages import dereverb
        lead = _wav(self.work / "lead.wav")
        self.ctx.state["lead_path"] = lead
        dereverb.run(self.ctx)
        self.assertTrue((self.work / "dry.wav").exists())
        self.assertEqual(self.ctx.state["dry_path"], self.work / "dry.wav")

    def test_ensure_dry_fallback_when_no_dereverb(self):
        from stages.common import ensure_dry
        lead = _wav(self.work / "lead.wav")
        self.ctx.state["lead_path"] = lead
        dry = ensure_dry(self.ctx)
        self.assertEqual(dry, self.work / "dry.wav")
        self.assertTrue(dry.exists())


if __name__ == "__main__":
    unittest.main()
