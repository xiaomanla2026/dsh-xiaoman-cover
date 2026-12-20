# -*- coding: utf-8 -*-
"""阶段 2A：stage manifest / 编排器 / prepare 集成测试。"""
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
sys.path.insert(0, str(SING))


class TestPipelineManifest(unittest.TestCase):
    def test_stage_ids_cover_steps_json(self):
        import pipeline
        steps = json.loads((ROOT / "assets" / "steps.json").read_text(encoding="utf-8"))["steps"]
        self.assertEqual(set(pipeline.STAGE_IDS), {s["id"] for s in steps})
        self.assertEqual(len(pipeline.STAGES), 14)

    def test_manifest_matches_steps_json_ids_and_optional(self):
        import pipeline
        steps = json.loads((ROOT / "assets" / "steps.json").read_text(encoding="utf-8"))["steps"]
        by_id = {s.id: s for s in pipeline.STAGES}
        self.assertEqual(set(by_id), {s["id"] for s in steps})
        for s in steps:
            spec = by_id[s["id"]]
            self.assertEqual(bool(s.get("optional")), spec.optional, s["id"] + ".optional")
            self.assertEqual(tuple(s.get("needs") or ()), spec.needs, s["id"] + ".needs")
            self.assertEqual(tuple(s.get("inputs") or ()), spec.inputs, s["id"] + ".inputs")
            self.assertEqual(tuple(s.get("outputs") or ()), spec.outputs, s["id"] + ".outputs")
            self.assertEqual(tuple(s.get("backends") or ()), spec.backends, s["id"] + ".backends")

    def test_pipeline_manifest_json_synced(self):
        import pipeline
        fp = ROOT / "assets" / "pipeline-manifest.json"
        self.assertTrue(fp.exists())
        self.assertEqual(json.loads(fp.read_text(encoding="utf-8")), pipeline.dump_manifest())

    def test_recipe_known_steps_synced(self):
        import re
        import pipeline
        txt = (ROOT / "src" / "recipe.ts").read_text(encoding="utf-8")
        m = re.search(r"const KNOWN_STEPS = new Set\(\[([^\]]+)\]\)", txt)
        self.assertIsNotNone(m)
        ids = set(re.findall(r"'([^']+)'", m.group(1)))
        self.assertEqual(ids, set(pipeline.STAGE_IDS))

    def test_manifest_dump_is_json_serializable(self):
        import pipeline
        d = pipeline.dump_manifest()
        self.assertEqual(d["version"], 1)
        self.assertEqual(len(d["stages"]), 14)
        json.dumps(d, ensure_ascii=False)

    def test_validate_chain_ok_and_fast_recipe(self):
        import pipeline
        base = ["load", "separate", "pitch", "convert", "mix"]
        self.assertEqual(pipeline.validate_chain(base), base)
        # fast recipe: no karaoke/dereverb still valid
        self.assertEqual(pipeline.validate_chain(["load", "separate", "pitch", "convert", "mix"]), base)
        self.assertIn("pitch", pipeline.validate_chain(base))

    def test_validate_chain_rejects_unknown_and_required_missing(self):
        import pipeline
        with self.assertRaises(ValueError) as cm:
            pipeline.validate_chain(["load", "separate", "madeup", "pitch", "convert", "mix"])
        self.assertIn("madeup", str(cm.exception))
        with self.assertRaises(ValueError) as cm2:
            pipeline.validate_chain(["load", "separate", "pitch", "convert"])
        self.assertIn("mix", str(cm2.exception))

    def test_run_pipeline_order_results_times(self):
        import pipeline
        events = []
        class Ctx:
            pass
        ctx = pipeline.StageContext(cfg={}, args=None, out=Path("."), work=Path("."),
                                    artifacts={}, results={}, times={},
                                    emit=lambda **kw: events.append(kw))
        order = []
        def load(ctx, spec):
            order.append("load"); return {"path": "mix.wav"}
        def separate(ctx, spec):
            order.append("separate"); return {"vocals": "voc.wav"}
        noop = lambda c, s: {}
        chain = ["load", "separate", "pitch", "convert", "mix"]
        res = pipeline.run_pipeline(ctx, chain, {"load": load, "separate": separate,
                                                 "pitch": noop, "convert": noop, "mix": noop})
        self.assertEqual(order, ["load", "separate"])
        self.assertEqual(res["load"]["path"], "mix.wav")
        self.assertIn("load", ctx.times); self.assertIn("separate", ctx.times)
        self.assertTrue(any(e.get("step") == "load" and e.get("state") == "done" for e in events))

    def test_run_pipeline_error_has_stage_id(self):
        import pipeline
        ctx = pipeline.StageContext(cfg={}, args=None, out=Path("."), work=Path("."),
                                    artifacts={}, results={}, times={}, emit=lambda **kw: None)
        ran = []
        def bad(ctx, spec):
            raise RuntimeError("boom")
        def after(ctx, spec):
            ran.append("after")
        noop = lambda c, s: {}
        with self.assertRaises(RuntimeError) as cm:
            pipeline.run_pipeline(ctx, ["load", "separate", "pitch", "convert", "mix"],
                                  {"load": bad, "separate": after, "pitch": noop, "convert": noop, "mix": noop})
        self.assertIn("load", str(cm.exception))
        self.assertIn("boom", str(cm.exception))
        self.assertEqual(ran, [])

    def test_run_pipeline_missing_adapter(self):
        import pipeline
        ctx = pipeline.StageContext(cfg={}, args=None, out=Path("."), work=Path("."),
                                    artifacts={}, results={}, times={}, emit=lambda **kw: None)
        noop = lambda c, s: {}
        with self.assertRaises(RuntimeError) as cm:
            pipeline.run_pipeline(ctx, ["load", "karaoke", "separate", "pitch", "convert", "mix"],
                                  {"load": noop, "separate": noop, "pitch": noop, "convert": noop, "mix": noop})
        self.assertIn("karaoke", str(cm.exception))

    def test_default_chain_matches_switches(self):
        import pipeline
        self.assertEqual(pipeline.default_chain({"pitch": True}),
                         ["load", "separate", "pitch", "convert", "analyze", "mix", "lyrics"])
        self.assertEqual(pipeline.default_chain({"karaoke": True, "dereverb": True, "opentune": True, "pitch": True}),
                         ["load", "separate", "karaoke", "dereverb", "opentune", "pitch", "convert", "analyze", "mix", "lyrics"])
        self.assertLess(pipeline.order_chain(["load", "separate", "pitch", "convert", "mix"]).index("pitch"),
                        pipeline.order_chain(["load", "separate", "pitch", "convert", "mix"]).index("convert"))

    def test_run_pipeline_emits_cached(self):
        import pipeline
        events = []
        ctx = pipeline.StageContext(cfg={}, args=None, out=Path("."), work=Path("."),
                                    emit=lambda **kw: events.append(kw))
        noop = lambda c, s: {}
        res = pipeline.run_pipeline(ctx, ["load", "separate", "pitch", "convert", "mix"],
                                    {"load": lambda c, s: {"cached": True},
                                     "separate": noop, "pitch": noop, "convert": noop, "mix": noop})
        self.assertTrue(res["load"]["cached"])
        self.assertTrue(any(e.get("step") == "load" and e.get("state") == "cached" for e in events))
        self.assertFalse(any(e.get("step") == "load" and e.get("state") == "done" for e in events))

    def test_load_adapter_generates_mix_and_caches(self):
        import numpy as np
        import soundfile as sf
        import pipeline
        from stages import load as load_stage
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            sr = 16000
            y = (0.1 * np.sin(2 * np.pi * 440.0 * np.arange(sr) / sr)).astype(np.float32)
            audio = td / "input.wav"
            sf.write(audio, y, sr, subtype="PCM_16")
            ctx = pipeline.StageContext(cfg={}, args=SimpleNamespace(audio=str(audio), max_sec=1),
                                        out=td / "out", work=td / "work", emit=lambda **kw: None)
            (td / "work").mkdir()
            r1 = load_stage.run(ctx)
            mix = td / "work" / "mix.wav"
            self.assertTrue(mix.exists() and mix.stat().st_size > 1000)
            self.assertFalse(r1["cached"])
            self.assertEqual(ctx.state["mix_path"], mix)
            r2 = load_stage.run(ctx)
            self.assertTrue(r2["cached"])

    def test_prepare_uses_pipeline_manifest(self):
        import pipeline, prepare
        self.assertEqual(prepare.STEP_IDS, set(pipeline.STAGE_IDS))
        for cfg in ({"pitch": True}, {"karaoke": True, "dereverb": True, "opentune": True, "pitch": True}):
            self.assertEqual(prepare.default_chain(cfg), pipeline.default_chain(cfg))
        with self.assertRaises(SystemExit) as cm:
            prepare.validated_chain({"steps": [{"id": "bogus"}]})
        self.assertIn("bogus", str(cm.exception))


if __name__ == "__main__":
    unittest.main()
