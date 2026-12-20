# -*- coding: utf-8 -*-
"""M4-1（2026-12-20）：节点运行态记录 RunRecorder 与 run_pipeline 的失败事件测试。"""
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
if str(SING) not in sys.path:
    sys.path.insert(0, str(SING))

import pipeline


class TestRunRecorder(unittest.TestCase):
    def test_full_sequence_records_states_secs_and_total(self):
        rec = pipeline.RunRecorder({"recipe": "recommended", "engine": "msst"})
        for ev in [
            {"step": "chain", "state": "start", "steps": ["load", "separate", "mix"]},
            {"step": "load", "state": "start"},
            {"step": "load", "state": "done", "sec": 1.2},
            {"step": "separate", "state": "start"},
            {"step": "quality", "state": "done", "score": 0.9},  # 阶段内部事件，不是链上的节点
            {"step": "separate", "state": "done", "sec": 4.5, "score": 0.81},
            {"step": "mix", "state": "start"},
            {"step": "mix", "state": "done", "sec": 0.8},
            {"step": "done", "state": "done", "total": 6.5},
        ]:
            rec.on_event(ev)
        r = rec.finish()
        self.assertTrue(r["ok"])
        self.assertEqual(r["total"], 6.5)
        self.assertEqual(r["chain"], ["load", "separate", "mix"])
        self.assertEqual(list(r["nodes"].keys()), ["load", "separate", "mix"])
        self.assertEqual([r["nodes"][k]["state"] for k in ("load", "separate", "mix")], ["done", "done", "done"])
        self.assertEqual([r["nodes"][k]["sec"] for k in ("load", "separate", "mix")], [1.2, 4.5, 0.8])
        self.assertIsNotNone(r["endedAt"])
        self.assertEqual(r["recipe"], "recommended")
        self.assertEqual(r["engine"], "msst")

    def test_chain_initialized_as_waiting_before_start(self):
        rec = pipeline.RunRecorder()
        rec.on_event({"step": "chain", "state": "start", "steps": ["load", "separate"]})
        self.assertEqual(rec.run["nodes"], {"load": {"state": "waiting"}, "separate": {"state": "waiting"}})
        self.assertFalse(rec.run["ok"])
        self.assertIsNone(rec.run["endedAt"])
        r = rec.finish()
        self.assertIsNotNone(r["endedAt"])
        self.assertFalse(r["ok"])

    def test_cached_and_skipped_states(self):
        rec = pipeline.RunRecorder()
        rec.on_event({"step": "chain", "state": "start", "steps": ["load", "separate", "opentune", "mix"]})
        rec.on_event({"step": "load", "state": "cached"})
        rec.on_event({"step": "separate", "state": "done", "sec": 2.0})
        rec.on_event({"step": "opentune", "state": "skipped", "reason": "no tune"})
        rec.on_event({"step": "mix", "state": "cached", "sec": 0})
        nodes = rec.run["nodes"]
        self.assertEqual(nodes["load"]["state"], "cached")
        self.assertEqual(nodes["separate"]["state"], "done")
        self.assertEqual(nodes["opentune"]["state"], "skipped")
        self.assertEqual(nodes["mix"]["state"], "cached")
        self.assertEqual(nodes["mix"]["sec"], 0)

    def test_stage_failure_event_marks_the_node(self):
        rec = pipeline.RunRecorder()
        rec.on_event({"step": "chain", "state": "start", "steps": ["load", "separate", "mix"]})
        rec.on_event({"step": "load", "state": "done", "sec": 0.1})
        rec.on_event({"step": "separate", "state": "start"})
        rec.on_event({"step": "separate", "state": "failed", "reason": "CUDA out of memory"})
        rec.on_event({"step": "error", "state": "failed", "reason": "stage separate 失败: CUDA out of memory"})
        r = rec.finish()
        self.assertFalse(r["ok"])
        self.assertEqual(r["nodes"]["load"]["state"], "done")
        self.assertEqual(r["nodes"]["separate"]["state"], "failed")
        self.assertIn("CUDA out of memory", r["nodes"]["separate"]["reason"])
        self.assertEqual(r["nodes"]["mix"]["state"], "waiting")

    def test_error_event_without_stage_failed_marks_running_node(self):
        rec = pipeline.RunRecorder()
        rec.on_event({"step": "chain", "state": "start", "steps": ["load", "separate"]})
        rec.on_event({"step": "load", "state": "done", "sec": 0.2})
        rec.on_event({"step": "separate", "state": "start"})
        rec.on_event({"step": "error", "state": "failed", "reason": "进程被结束"})
        r = rec.finish()
        self.assertEqual(r["nodes"]["separate"]["state"], "failed")
        self.assertEqual(r["nodes"]["separate"]["reason"], "进程被结束")
        self.assertEqual(r["nodes"]["load"]["state"], "done")


class TestRunPipelineEvents(unittest.TestCase):
    def _ctx(self, tmp: Path, events: list):
        return pipeline.StageContext(cfg={"steps": []}, args=None, out=tmp, work=tmp, emit=lambda **kw: events.append(kw))

    def test_done_event_carries_sec_and_cached_event(self):
        events: list = []
        with tempfile.TemporaryDirectory() as d:
            ctx = self._ctx(Path(d), events)
            adapters = {
                "load": lambda c, s: {"cached": False},
                "separate": lambda c, s: {"cached": True},
                "pitch": lambda c, s: {"cached": False},
                "convert": lambda c, s: {"cached": False},
                "mix": lambda c, s: {"cached": False},
            }
            pipeline.run_pipeline(ctx, ["load", "separate", "pitch", "convert", "mix"], adapters)
        seq = [(e.get("step"), e.get("state")) for e in events]
        self.assertEqual(seq[0], ("load", "start"))
        self.assertEqual(seq[1], ("load", "done"))
        self.assertIn("sec", events[1])
        self.assertIn(("separate", "cached"), seq)
        self.assertIn(("pitch", "done"), seq)
        self.assertEqual(len(ctx.times), 5)

    def test_failed_stage_emits_failed_line_before_raising(self):
        events: list = []
        with tempfile.TemporaryDirectory() as d:
            ctx = self._ctx(Path(d), events)
            def boom(c, s):
                raise ValueError("boom")
            ok = lambda c, s: {}
            adapters = {"load": ok, "separate": boom, "pitch": ok, "convert": ok, "mix": ok}
            with self.assertRaises(RuntimeError) as cm:
                pipeline.run_pipeline(ctx, ["load", "separate", "pitch", "convert", "mix"], adapters)
            self.assertIn("stage separate 失败: boom", str(cm.exception))
        failed = [e for e in events if e.get("state") == "failed"]
        self.assertEqual(len(failed), 1)
        self.assertEqual(failed[0]["step"], "separate")
        self.assertEqual(failed[0]["reason"], "boom")


if __name__ == "__main__":
    unittest.main()
