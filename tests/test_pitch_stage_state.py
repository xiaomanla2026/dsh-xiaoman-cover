# -*- coding: utf-8 -*-
"""回归（2026-12-20）修音阶段状态：
- 缓存命中（重跑上游用缓存）时，要把「调(key)」「质量报告(quality)」从 work/pitch_engine_report.json 和缓存 plan 恢复进 state，
  否则下游（混音/song.json）拿不到这些状态；
- 修音引擎失败时，旧的 pitch.npy / raw.npy / auto_target.npy / 报告必须清掉，否则后面的质量检查和换声会误用上一版的计划。
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
if str(SING) not in sys.path:
    sys.path.insert(0, str(SING))

import pipeline
from stages import pitch as pitch_stage


class TestPitchStageState(unittest.TestCase):
    def test_cache_hit_restores_key_and_quality(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            np.save(work / "pitch.npy", np.full(3000, 261.6, dtype=np.float32))  # 合法 npy 且 >1000 字节 → 有效缓存
            (work / "pitch_engine_report.json").write_text(json.dumps({"autoKeyShift": 2, "summary": {}}), encoding="utf-8")
            ctx = pipeline.StageContext(cfg={"steps": []}, args=None, out=work, work=work)
            with patch("quality.measure", return_value={"score": 0.77}):
                res = pitch_stage.run(ctx)
            self.assertEqual(res, {"cached": True})
            self.assertEqual(ctx.state.get("key"), 2, "缓存命中应恢复旧歌的调（autoKeyShift）")
            self.assertEqual(ctx.state.get("quality"), {"score": 0.77}, "缓存命中应恢复质量报告")

    def test_engine_failure_clears_stale_plan_files(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            np.save(work / "pitch.npy", np.full(3000, 261.6, dtype=np.float32))
            np.save(work / "raw.npy", np.full(3000, 250.0, dtype=np.float32))
            np.save(work / "auto_target.npy", np.full(3000, 261.6, dtype=np.float32))
            (work / "pitch_engine_report.json").write_text('{"autoKeyShift": 0, "summary": {"notesTotal": 1}}', encoding="utf-8")
            sf.write(work / "mix.wav", np.zeros(4410, dtype=np.float32), 44100)
            ctx = pipeline.StageContext(cfg={"steps": []}, args=None, out=work, work=work, force={"pitch"})

            class FakePrep:
                def run_pitch_engine_stage(self, *a, **k):
                    raise RuntimeError("CUDA out of memory")

            with patch.object(pitch_stage, "lazy_prepare", lambda: FakePrep()), \
                 patch.object(pitch_stage, "ensure_dry", lambda c: work / "dry.wav"), \
                 patch("quality.measure", return_value={"score": 0.0}), \
                 patch("quality.verdict", return_value=None):
                res = pitch_stage.run(ctx)
            self.assertIsNone(res.get("auto_target"))
            for f in ("pitch.npy", "raw.npy", "auto_target.npy", "pitch_engine_report.json"):
                self.assertFalse((work / f).exists(), f"{f} 是上一版残留，引擎失败后必须清掉")
            self.assertEqual(ctx.state.get("auto_tune_report", {}).get("engine"), "fallback_bridge_f0")


class TestWholeTransposeNotDoubled(unittest.TestCase):
    """2026-12-20 #3（代码核对桥会把 fPitchChange 再乘到 F0 上）：整首移调时计划本身已经移了 k，换声不能再传 key=k。"""

    def test_convert_passes_zero_key_when_plan_already_transposed(self):
        from stages import convert as convert_stage
        calls = []

        class FakePrep:
            def convert(self, cfg, dry, cv, key, f0):
                calls.append(key)
                Path(cv).write_bytes(b"x" * 4096)  # >1000 字节 → 下次走缓存
                return {"engine": "dsvc"}

            def release_engine(self):
                pass

        for transposed, key, expect in ((True, 2, 0), (False, 2, 2), (False, 0, 0)):
            with tempfile.TemporaryDirectory() as td:
                work = Path(td)
                ctx = pipeline.StageContext(cfg={"steps": []}, args=None, out=work, work=work)
                ctx.state["key"] = key
                ctx.state["f0_transposed"] = transposed
                with patch.object(convert_stage, "lazy_prepare", lambda: FakePrep()), patch.object(convert_stage, "ensure_dry", lambda c: work / "dry.wav"):
                    r = convert_stage.run(ctx)
                self.assertEqual(calls[-1], expect, f"transposed={transposed} key={key} → 换声桥应收到的 key 应为 {expect}")
                self.assertEqual(r["cv_path"], str(work / "cover.wav"))

    def test_pitch_cache_hit_restores_transposed_flag(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            np.save(work / "pitch.npy", np.full(3000, 261.6, dtype=np.float32))
            (work / "pitch_engine_report.json").write_text(json.dumps({"autoKeyShift": 2, "rangeFix": {"mode": "whole_transpose", "shiftSemitones": 2}, "summary": {}}), encoding="utf-8")
            ctx = pipeline.StageContext(cfg={"steps": []}, args=None, out=work, work=work)
            with patch("quality.measure", return_value={"score": 0.8}):
                res = pitch_stage.run(ctx)
            self.assertEqual(res, {"cached": True})
            self.assertTrue(ctx.state.get("f0_transposed"), "缓存命中应恢复「计划已整首移调」标记，换声才知道不要再移一次")
            self.assertEqual(ctx.state.get("key"), 2)


if __name__ == "__main__":
    unittest.main()
