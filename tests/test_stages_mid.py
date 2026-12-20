# -*- coding: utf-8 -*-
"""阶段 2B Task 3：pitch / convert / postfx adapter 测试（mock GPU 与桥）。"""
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


class TestMidStages(unittest.TestCase):
    def setUp(self):
        import pipeline, prepare
        self.p = prepare
        self.tmp = tempfile.TemporaryDirectory()
        self.td = Path(self.tmp.name)
        self.work = self.td / "work"
        self.work.mkdir()
        self.events = []
        self.ctx = pipeline.StageContext(cfg={}, args=SimpleNamespace(key=None, out_format="mp3"),
                                         out=self.td / "out", work=self.work,
                                         emit=lambda **kw: self.events.append(kw))
        self.lead = _wav(self.work / "lead.wav")
        self.ctx.state["lead_path"] = self.lead
        _wav(self.work / "mix.wav")

    def tearDown(self):
        self.tmp.cleanup()

    def test_convert_stage_runs_pitch_engine_then_convert_and_releases(self):
        from stages import convert as convert_stage
        self.ctx.state["key"] = 0
        auto_target = self.work / "auto_target.npy"
        np.save(auto_target, np.zeros(10, dtype=np.float32))
        self.ctx.state["auto_target_path"] = auto_target
        calls = []
        def fake_convert(cfg, dry, cv, key, f0):
            calls.append((str(cv), key, str(f0), Path(f0).exists()))
            _wav(cv, sec=0.5)
            return {"engine": "dsvc"}
        with patch.object(self.p, "convert", side_effect=fake_convert), \
             patch.object(self.p, "release_engine") as rel:
            r1 = convert_stage.run(self.ctx)
            self.assertFalse(r1["cached"])
            self.assertEqual(len(calls), 1)
            self.assertEqual(calls[0][1], 0)
            self.assertTrue(calls[0][3])
            self.assertEqual(self.ctx.state["conv_info"]["engine"], "dsvc")
            self.assertEqual(rel.call_count, 1)
            r2 = convert_stage.run(self.ctx)
            self.assertTrue(r2["cached"])
            self.assertEqual(len(calls), 1)
            self.assertEqual(rel.call_count, 1)  # 缓存命中时 step_cached 不调用 _convert_and_release

    def test_pitch_stage_runs_standalone_engine(self):
        from stages import pitch as pitch_stage
        def fake_pitch(cfg, dry, work):
            np.save(work / "auto_target.npy", np.zeros(10, dtype=np.float32))
            return {"summary": {"notesTotal": 1}, "params": {}, "keyTimeline": []}
        with patch.object(self.p, "run_pitch_engine_stage", side_effect=fake_pitch), \
             patch("quality.measure", return_value={"score": 1.0}), \
             patch("quality.verdict", return_value=None):
            r = pitch_stage.run(self.ctx)
        self.assertEqual(r["report"]["summary"]["notesTotal"], 1)
        self.assertEqual(self.ctx.state["key"], 0)
        self.assertTrue((self.work / "auto_target.npy").exists())
        self.assertTrue(any(e.get("step") == "quality" and e.get("state") == "done" for e in self.events))

    def test_postfx_functions_exist(self):
        from stages import postfx
        for fn in (postfx.run_denoise, postfx.run_deess, postfx.run_enhance, postfx.run_loudnorm):
            self.assertTrue(callable(fn))


if __name__ == "__main__":
    unittest.main()
