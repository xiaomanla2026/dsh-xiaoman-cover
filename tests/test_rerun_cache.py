# -*- coding: utf-8 -*-
"""M4-2（2026-12-20）：分步缓存 + 单节点重跑（--from / ctx.force）的 Python 侧单测。"""
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
if str(SING) not in sys.path:
    sys.path.insert(0, str(SING))

import pipeline
from stages import common as stage_common
from stages import pitch as pitch_stage


class TestStepCachedForce(unittest.TestCase):
    def test_cached_when_not_forced(self):
        with tempfile.TemporaryDirectory() as d:
            target = Path(d) / "vocals.wav"
            target.write_bytes(b"x" * 2048)
            ctx = pipeline.StageContext(cfg={"steps": []}, args=None, out=Path(d), work=Path(d))
            calls = []
            res = stage_common.step_cached(ctx, "separate", target, lambda: calls.append(1))
            self.assertTrue(res["cached"])
            self.assertEqual(calls, [])

    def test_forced_recomputes_even_if_cache_exists(self):
        with tempfile.TemporaryDirectory() as d:
            target = Path(d) / "vocals.wav"
            target.write_bytes(b"x" * 2048)
            ctx = pipeline.StageContext(cfg={"steps": []}, args=None, out=Path(d), work=Path(d), force={"separate"})
            calls = []

            def fn():
                calls.append(1)
                target.write_bytes(b"y" * 4096)

            res = stage_common.step_cached(ctx, "separate", target, fn)
            self.assertFalse(res["cached"])
            self.assertEqual(calls, [1])
            self.assertEqual(target.read_bytes()[:1], b"y")

    def test_ctx_force_defaults_to_empty_set(self):
        ctx = pipeline.StageContext(cfg={}, args=None, out=Path("."), work=Path("."))
        self.assertEqual(ctx.force, set())


class TestRerunFromStep(unittest.TestCase):
    def test_from_middle_step_upstream_cached_downstream_recomputed(self):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            (work / "load.wav").write_bytes(b"x" * 2048)
            (work / "sep.wav").write_bytes(b"x" * 2048)
            ctx = pipeline.StageContext(cfg={"steps": []}, args=None, out=work, work=work)
            events = []
            ctx.emit = lambda **kw: events.append(kw)
            calls = []

            def mk(name, target):
                def fn(c, s):
                    def do():
                        calls.append(name)
                        (work / target).write_bytes(b"z" * 2048)
                    return stage_common.step_cached(c, name, work / target, do)
                return fn

            adapters = {
                "load": mk("load", "load.wav"), "separate": mk("separate", "sep.wav"),
                "pitch": mk("pitch", "pitch.out"), "convert": mk("convert", "cover.wav"), "mix": mk("mix", "mix.wav"),
            }
            chain = ["load", "separate", "pitch", "convert", "mix"]
            # 模拟 prepare 的 --from pitch：pitch 及其下游强制重算，上游 load/separate 走缓存
            ctx.force = set(chain[chain.index("pitch"):])
            pipeline.run_pipeline(ctx, chain, adapters)
            self.assertEqual(calls, ["pitch", "convert", "mix"])
            states = {e["step"]: e["state"] for e in events if e.get("state") in ("done", "cached")}
            self.assertEqual(states["load"], "cached")
            self.assertEqual(states["separate"], "cached")
            self.assertEqual(states["pitch"], "done")
            self.assertEqual(states["convert"], "done")
            self.assertEqual(states["mix"], "done")


class TestPitchCache(unittest.TestCase):
    def test_pitch_cached_when_plan_exists_and_not_forced(self):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            (work / "pitch.npy").write_bytes(b"x" * 2048)
            ctx = pipeline.StageContext(cfg={"steps": []}, args=None, out=work, work=work)
            res = pitch_stage.run(ctx)
            self.assertEqual(res, {"cached": True})

    def test_pitch_forced_runs_engine(self):
        with tempfile.TemporaryDirectory() as d:
            work = Path(d)
            (work / "pitch.npy").write_bytes(b"x" * 2048)
            ctx = pipeline.StageContext(cfg={"steps": []}, args=None, out=work, work=work, force={"pitch"})
            old = pitch_stage.run_engine
            called = []
            pitch_stage.run_engine = lambda c: (called.append(1) or {})
            try:
                try:
                    pitch_stage.run(ctx)
                except Exception:
                    pass  # 没有真的音频/mix.wav，run() 后段可能报错；这里只关心引擎有没有被重新调用
            finally:
                pitch_stage.run_engine = old
            self.assertEqual(called, [1])


if __name__ == "__main__":
    unittest.main()
