# -*- coding: utf-8 -*-
"""M0/M1：工作流步骤参数 schema、白名单校验/clamp、cfg 映射测试。"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
sys.path.insert(0, str(SING))

TYPES = {"number", "switch", "select", "text"}
GROUPS = {"input", "split", "voice", "postfx", "output", "lyrics"}


class TestStepsSchema(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((ROOT / "assets" / "steps.json").read_text(encoding="utf-8"))
        self.steps = self.data["steps"]
        self.by_id = {s["id"]: s for s in self.steps}

    def test_every_step_has_group_and_params(self):
        import pipeline
        self.assertEqual(set(self.by_id), set(pipeline.STAGE_IDS))
        for s in self.steps:
            self.assertIn(s.get("group"), GROUPS, s["id"] + ".group")
            self.assertIsInstance(s.get("params"), list, s["id"] + ".params")
            keys = [p["key"] for p in s["params"]]
            self.assertEqual(len(keys), len(set(keys)), s["id"] + " 参数键重复")
            for p in s["params"]:
                where = s["id"] + "." + str(p.get("key"))
                for field in ("key", "label", "type", "default"):
                    self.assertIn(field, p, where)
                self.assertIn(p["type"], TYPES, where + ".type")
                if p["type"] == "number":
                    self.assertIsInstance(p["default"], (int, float), where + ".default")
                    self.assertNotIsInstance(p["default"], bool)
                    self.assertLessEqual(p["min"], p["default"], where + " default < min")
                    self.assertGreaterEqual(p["max"], p["default"], where + " default > max")
                    self.assertLessEqual(p["min"], p["max"], where + " min > max")
                    if "step" in p:
                        self.assertGreater(p["step"], 0, where + ".step")
                elif p["type"] == "switch":
                    self.assertIsInstance(p["default"], bool, where + ".default")

    def test_expected_params_exist_for_real_cfg_keys(self):
        # 每个有可调参数的步骤，键名必须和 stages/prepare 读取的一致
        expect = {
            "load": {"maxSec"},
            "pitch": {"toleranceCents", "strength", "maxCorrectionCents", "preserveVibrato"},
            "convert": {"step", "chunkSec", "method", "tStart"},
            "mix": {"harmonyMix", "accompanimentMix", "autoAccomp", "accompUnderDb"},
            "denoise": {"nf"},
            "deess": {"intensity"},
            "enhance": {"highpassHz", "presenceGainDb", "compressorRatio"},
            "loudnorm": {"I", "TP", "LRA"},
        }
        for sid, keys in expect.items():
            got = {p["key"] for p in self.by_id[sid]["params"]}
            self.assertEqual(got, keys, sid)

    def test_schema_defaults_match_engine_defaults(self):
        def d(sid, key):
            return next(p["default"] for p in self.by_id[sid]["params"] if p["key"] == key)
        self.assertEqual(d("pitch", "toleranceCents"), 10)
        self.assertEqual(d("pitch", "strength"), 0.2)
        self.assertEqual(d("pitch", "maxCorrectionCents"), 30)
        self.assertEqual(d("mix", "harmonyMix"), 0.4)
        self.assertEqual(d("mix", "accompanimentMix"), 0.8)
        self.assertIs(d("mix", "autoAccomp"), True)
        self.assertEqual(d("mix", "accompUnderDb"), 3.5)
        self.assertEqual(d("denoise", "nf"), -25)
        self.assertEqual(d("deess", "intensity"), 0.5)
        self.assertEqual(d("loudnorm", "I"), -14)
        self.assertEqual(d("loudnorm", "TP"), -1.5)
        self.assertEqual(d("loudnorm", "LRA"), 11)
        self.assertEqual(d("load", "maxSec"), 600)
        self.assertEqual(d("convert", "method"), "auto")
        self.assertEqual(d("convert", "tStart"), "auto")


class TestStepParamsValidation(unittest.TestCase):
    def test_clamp_number_and_keep_types(self):
        import pipeline
        got = pipeline.normalize_step_params("pitch", {"toleranceCents": 80, "strength": "0.5", "preserveVibrato": False})
        self.assertEqual(got["toleranceCents"], 50)
        self.assertEqual(got["strength"], 0.5)
        self.assertIs(got["preserveVibrato"], False)

    def test_unknown_key_and_bad_type_raise_readable_chinese(self):
        import pipeline
        with self.assertRaises(ValueError) as cm:
            pipeline.normalize_step_params("pitch", {"madeUp": 1})
        self.assertIn("madeUp", str(cm.exception))
        with self.assertRaises(ValueError) as cm2:
            pipeline.normalize_step_params("pitch", {"strength": "很准"})
        self.assertIn("strength", str(cm2.exception))
        with self.assertRaises(ValueError) as cm3:
            pipeline.normalize_step_params("pitch", {"strength": True})
        self.assertIn("strength", str(cm3.exception))
        with self.assertRaises(ValueError):
            pipeline.normalize_step_params("madeup", {"x": 1})

    def test_empty_and_missing_params(self):
        import pipeline
        self.assertEqual(pipeline.normalize_step_params("pitch", None), {})
        self.assertEqual(pipeline.normalize_step_params("pitch", {}), {})
        self.assertEqual(pipeline.collect_step_params({}), {})

    def test_collect_reads_extra_params_and_ignores_legacy_lift_keys(self):
        import pipeline
        cfg = {"steps": [
            {"id": "pitch", "params": {"toleranceCents": 18}},
            {"id": "load", "params": {"maxSec": 5}},
            {"id": "convert", "params": {"separator": "x"}},
        ]}
        got = pipeline.collect_step_params(cfg)
        self.assertEqual(got["pitch"], {"toleranceCents": 18})
        self.assertEqual(got["load"], {"maxSec": 30})
        self.assertNotIn("separator", got.get("convert", {}))

    def test_apply_to_cfg_writes_legacy_and_new_keys(self):
        import pipeline
        cfg = {"steps": [
            {"id": "load", "params": {"maxSec": 300}},
            {"id": "pitch", "params": {"toleranceCents": 20, "strength": 0.5, "maxCorrectionCents": 80, "preserveVibrato": False}},
            {"id": "convert", "params": {"step": 30, "chunkSec": 0, "method": "rk4", "tStart": "0.4"}},
            {"id": "mix", "params": {"harmonyMix": 0.3, "accompanimentMix": 0.7}},
            {"id": "denoise", "params": {"nf": -35}},
            {"id": "deess", "params": {"intensity": 0.8}},
            {"id": "enhance", "params": {"highpassHz": 90, "presenceGainDb": 4, "compressorRatio": 3}},
            {"id": "loudnorm", "params": {"I": -16, "TP": -2, "LRA": 8}},
        ]}
        params = pipeline.collect_step_params(cfg)
        pipeline.apply_step_params_to_cfg(cfg, params)
        self.assertEqual(cfg["maxSec"], 300)
        self.assertEqual(cfg["pitchParams"]["tuning"], {
            "toleranceCents": 20, "strength": 0.5, "maxCorrectionCents": 80, "preserveVibrato": False,
        })
        self.assertEqual(cfg["svc"]["step"], 30)
        self.assertEqual(cfg["svc"]["chunkSec"], 0)
        self.assertEqual(cfg["svc"]["method"], "rk4")
        self.assertEqual(cfg["svc"]["tStart"], "0.4")
        self.assertEqual(cfg["harmonyMix"], 0.3)
        self.assertEqual(cfg["accompanimentMix"], 0.7)
        self.assertEqual(cfg["denoiseNf"], -35)
        self.assertEqual(cfg["deessIntensity"], 0.8)
        self.assertEqual(cfg["enhanceParams"], {"highpassHz": 90, "presenceGainDb": 4, "compressorRatio": 3})
        self.assertEqual(cfg["loudnormParams"], {"I": -16, "TP": -2, "LRA": 8})

    def test_partial_params_do_not_wipe_legacy_values(self):
        import pipeline
        cfg = {"svc": {"step": 50, "chunkSec": 60}, "harmonyMix": 0.6,
               "steps": [{"id": "mix", "params": {"accompanimentMix": 0.5}}]}
        params = pipeline.collect_step_params(cfg)
        pipeline.apply_step_params_to_cfg(cfg, params)
        self.assertEqual(cfg["svc"], {"step": 50, "chunkSec": 60})
        self.assertEqual(cfg["harmonyMix"], 0.6)
        self.assertEqual(cfg["accompanimentMix"], 0.5)

    def test_old_steps_without_params_untouched(self):
        import pipeline
        cfg = {"harmonyMix": 0.6, "accompanimentMix": 0.9, "svc": {"step": 50, "chunkSec": 60},
               "steps": [{"id": "load"}, {"id": "separate"}, {"id": "pitch"}, {"id": "convert"}, {"id": "mix"}]}
        before = json.dumps(cfg, sort_keys=True, ensure_ascii=False)
        params = pipeline.collect_step_params(cfg)
        pipeline.apply_step_params_to_cfg(cfg, params)
        self.assertEqual(json.dumps(cfg, sort_keys=True, ensure_ascii=False), before)


class TestStagesReadParams(unittest.TestCase):
    """M1：各 stage 优先读自己的 params，未设时回退旧 cfg 键/原默认值。"""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.td = Path(self.tmp.name)
        self.work = self.td / "work"
        self.work.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def _ctx(self, cfg=None, params=None, args=None, out=None):
        import pipeline
        return pipeline.StageContext(cfg=cfg or {}, args=args or SimpleNamespace(out_format="mp3"),
                                     out=out or (self.td / "out"), work=self.work, params=params or {})

    def test_load_stage_uses_maxsec_param_over_args(self):
        import prepare
        from stages import load as load_stage
        calls = []
        ctx = self._ctx(cfg={"steps": [{"id": "load", "params": {"maxSec": 45}}]},
                        args=SimpleNamespace(audio="in.wav", max_sec=600))
        with patch.object(prepare, "run", side_effect=lambda cmd, **kw: calls.append(cmd) or ""):
            load_stage.run(ctx)
        self.assertEqual(calls[0][calls[0].index("-t") + 1], "45")
        # 没有 params / 旧 cfg 键时沿用 args.max_sec
        calls.clear()
        ctx2 = self._ctx(cfg={}, args=SimpleNamespace(audio="in.wav", max_sec=123))
        with patch.object(prepare, "run", side_effect=lambda cmd, **kw: calls.append(cmd) or ""):
            load_stage.run(ctx2)
        self.assertEqual(calls[0][calls[0].index("-t") + 1], "123")

    def test_pitch_stage_passes_params_overrides_to_engine(self):
        import numpy as np
        import soundfile as sf
        import prepare
        from stages import pitch as pitch_stage
        dry = self.work / "dry.wav"
        sf.write(str(dry), np.zeros(16000, dtype=np.float32), 16000)
        seen = {}
        def fake_engine(cfg, dry_path, work, **kw):
            seen.update(kw)
            seen["cfg"] = cfg
            return {}
        ctx = self._ctx(cfg={"steps": [{"id": "pitch", "params": {"toleranceCents": 20, "strength": 0.5,
                                                                   "maxCorrectionCents": 80, "preserveVibrato": False}}]},
                         params={"pitch": {"toleranceCents": 20, "strength": 0.5,
                                           "maxCorrectionCents": 80, "preserveVibrato": False}})
        ctx.state["dry_path"] = dry
        with patch.object(prepare, "run_pitch_engine_stage", side_effect=fake_engine):
            pitch_stage.run_engine(ctx)
        self.assertEqual(seen["overrides"], {"toleranceCents": 20, "strength": 0.5,
                                             "maxCorrectionCents": 80, "preserveVibrato": False})
        # 旧式 cfg.pitchParams.tuning 兼容
        seen.clear()
        ctx2 = self._ctx(cfg={"pitchParams": {"tuning": {"toleranceCents": 15}}})
        ctx2.state["dry_path"] = dry
        with patch.object(prepare, "run_pitch_engine_stage", side_effect=fake_engine):
            pitch_stage.run_engine(ctx2)
        self.assertEqual(seen["overrides"], {"toleranceCents": 15})

    def test_pitch_stage_writes_params_file_for_engine(self):
        import numpy as np
        import prepare
        raw_f0 = self.work / "raw_in.npy"
        np.save(raw_f0, np.full(200, 440.0, dtype=np.float32))
        seen = {}

        def fake_run(cmd, **kw):
            seen["cmd"] = cmd
            out_plan = cmd[cmd.index("--out-plan") + 1]
            out_report = cmd[cmd.index("--out-report") + 1]
            np.save(out_plan, np.zeros(200, dtype=np.float32))
            Path(out_report).write_text(json.dumps({"ok": True, "summary": {}}), encoding="utf-8")
            return json.dumps({"ok": True})

        with patch.object(prepare, "run", side_effect=fake_run), \
             patch("auto_pitch.find_extreme_glides", return_value=False):
            prepare.run_pitch_engine_stage({"python": "py", "steps": []}, self.work / "dry.wav", self.work,
                                           raw_f0=raw_f0, overrides={"toleranceCents": 17, "strength": 0.5})
        cmd = seen["cmd"]
        self.assertIn("--params", cmd)
        pfile = Path(cmd[cmd.index("--params") + 1])
        self.assertEqual(json.loads(pfile.read_text(encoding="utf-8")),
                         {"tuning": {"toleranceCents": 17, "strength": 0.5}})
        # 旧 cfg 扁平键 pitchParams.tuning 也能传进引擎
        seen.clear()
        with patch.object(prepare, "run", side_effect=fake_run), \
             patch("auto_pitch.find_extreme_glides", return_value=False):
            prepare.run_pitch_engine_stage({"python": "py", "steps": [], "pitchParams": {"tuning": {"maxCorrectionCents": 70}}},
                                           self.work / "dry.wav", self.work, raw_f0=raw_f0)
        pfile = Path(seen["cmd"][seen["cmd"].index("--params") + 1])
        self.assertEqual(json.loads(pfile.read_text(encoding="utf-8")), {"tuning": {"maxCorrectionCents": 70}})
        # 没有参数时不传 --params（保持旧行为）
        seen.clear()
        with patch.object(prepare, "run", side_effect=fake_run), \
             patch("auto_pitch.find_extreme_glides", return_value=False):
            prepare.run_pitch_engine_stage({"python": "py", "steps": []}, self.work / "dry.wav", self.work, raw_f0=raw_f0)
        self.assertNotIn("--params", seen["cmd"])

    def _wav(self, path: Path, sec: float = 0.5, ch: int = 2):
        import numpy as np
        import soundfile as sf
        sr = 16000
        y = (0.05 * np.sin(2 * np.pi * 440.0 * np.arange(int(sr * sec)) / sr)).astype(np.float32)
        if ch == 2:
            y = np.stack([y, y], axis=1)
        path.parent.mkdir(parents=True, exist_ok=True)
        sf.write(str(path), y, sr, subtype="PCM_16")
        return path

    def test_mix_stage_params_override_cfg(self):
        import prepare
        from stages import mix as mix_stage
        self._wav(self.work / "mix.wav")
        self._wav(self.work / "vocals.wav")
        ctx = self._ctx(cfg={"harmonyMix": 0.6, "accompanimentMix": 0.9, "keepEdit": False},
                        params={"mix": {"harmonyMix": 0.3, "accompanimentMix": 0.7}})
        ctx.state.update({"mix_path": self.work / "mix.wav", "voc_path": self.work / "vocals.wav"})
        seen = {}
        def fake_mix(cv, inst, back, out, harmony, out_format, accomp, **kwargs):
            seen.update(harmony=harmony, accomp=accomp, out_format=out_format, **kwargs)
        with patch.object(prepare, "mix_song", side_effect=fake_mix):
            mix_stage.run(ctx)
        self.assertEqual((seen["harmony"], seen["accomp"]), (0.3, 0.7))
        # 无 params 时回退旧 cfg 键
        seen.clear()
        ctx2 = self._ctx(cfg={"harmonyMix": 0.6, "accompanimentMix": 0.9, "keepEdit": False})
        ctx2.state.update({"mix_path": self.work / "mix.wav", "voc_path": self.work / "vocals.wav"})
        with patch.object(prepare, "mix_song", side_effect=fake_mix):
            mix_stage.run(ctx2)
        self.assertEqual((seen["harmony"], seen["accomp"]), (0.6, 0.9))

    def test_duet_mix_stage_auto_accomp(self):
        """2027-01-01 ④：对唱混音也参与自动压伴奏（另一路满量 1.0；自动参数走 mix 步骤/旧 cfg；关掉时按手动比例）。"""
        import prepare
        from stages import mix as mix_stage
        for name in ("mix.wav", "vocals.wav", "back.wav"):
            self._wav(self.work / name)
        seen = {}
        def fake_mix(cv, inst, back, out, harmony, out_format, accomp, **kwargs):
            seen.update(harmony=harmony, accomp=accomp, **kwargs)
        cfg = {"accompanimentMix": 0.8, "autoAccomp": True, "accompUnderDb": 3.5, "keepEdit": False,
               "steps": [{"id": "mix", "params": {"autoAccomp": True, "accompUnderDb": 2.5, "accompanimentMix": 0.6}}]}
        ctx = self._ctx(cfg=cfg)
        ctx.state.update({"mix_path": self.work / "mix.wav", "voc_path": self.work / "vocals.wav",
                          "back_path": self.work / "back.wav", "duet_on": True})
        with patch.object(prepare, "mix_song", side_effect=fake_mix):
            mix_stage.run(ctx)
        self.assertEqual(seen["harmony"], 1.0)
        self.assertEqual(seen["accomp"], 0.6)
        self.assertIs(seen["auto_accomp"], True)
        self.assertAlmostEqual(seen["accomp_under_db"], 2.5)
        self.assertIs(seen["duet"], True)
        # 关掉自动压伴奏：对唱用用户手动伴奏比例（不再写死 0.9）
        seen.clear()
        cfg2 = {"accompanimentMix": 0.7, "autoAccomp": False, "keepEdit": False}
        ctx2 = self._ctx(cfg=cfg2)
        ctx2.state.update({"mix_path": self.work / "mix.wav", "voc_path": self.work / "vocals.wav",
                           "back_path": self.work / "back.wav", "duet_on": True})
        with patch.object(prepare, "mix_song", side_effect=fake_mix):
            mix_stage.run(ctx2)
        self.assertEqual(seen["harmony"], 1.0)
        self.assertEqual(seen["accomp"], 0.7)
        self.assertIs(seen["auto_accomp"], False)
        self.assertIs(seen["duet"], True)

    def test_postfx_stages_use_params(self):
        import prepare
        from stages import postfx
        seen = []
        with patch.object(prepare, "_ff_filter", side_effect=lambda src, dst, af, codec=None: seen.append(af)):
            postfx.run_denoise(self._ctx(params={"denoise": {"nf": -35}}))
            postfx.run_deess(self._ctx(params={"deess": {"intensity": 0.8}}))
            postfx.run_enhance(self._ctx(params={"enhance": {"highpassHz": 90, "presenceGainDb": 4, "compressorRatio": 3}}))
        self.assertEqual(seen[0], "afftdn=nf=-35")
        self.assertEqual(seen[1], "deesser=i=0.8")
        self.assertEqual(seen[2], "highpass=f=90,equalizer=f=2500:t=q:w=1.2:g=4,acompressor=threshold=-20dB:ratio=3:attack=15:release=120:makeup=2")
        # 默认值与原硬编码一致（不回归）
        seen.clear()
        with patch.object(prepare, "_ff_filter", side_effect=lambda src, dst, af, codec=None: seen.append(af)):
            postfx.run_denoise(self._ctx())
            postfx.run_deess(self._ctx())
            postfx.run_enhance(self._ctx())
        self.assertEqual(seen, ["afftdn=nf=-25", "deesser=i=0.5",
                                "highpass=f=70,equalizer=f=2500:t=q:w=1.2:g=2.5,acompressor=threshold=-20dB:ratio=2.5:attack=15:release=120:makeup=2"])

    def test_loudnorm_uses_params_and_defaults(self):
        import prepare
        from stages import postfx
        seen = []
        with patch.object(prepare, "_ff_filter", side_effect=lambda src, dst, af, codec=None: seen.append(af)), \
             patch.object(prepare, "_peak_db", return_value=-5.0):
            postfx.run_loudnorm(self._ctx(params={"loudnorm": {"I": -16, "TP": -2, "LRA": 8}}))
            postfx.run_loudnorm(self._ctx())
        self.assertEqual(seen, ["loudnorm=I=-16:TP=-2:LRA=8", "loudnorm=I=-14:TP=-1.5:LRA=11"])

    def test_prepare_main_rejects_unknown_param_before_running(self):
        import prepare
        cfg = {"python": "py", "steps": [
            {"id": "load"}, {"id": "separate"}, {"id": "pitch", "params": {"madeUp": 1}}, {"id": "convert"}, {"id": "mix"},
        ]}
        cfg_file = self.td / "recipe.json"
        cfg_file.write_text(json.dumps(cfg), encoding="utf-8")
        argv = ["prepare.py", "--config", str(cfg_file), "--audio", str(self.td / "a.wav"), "--out", str(self.td / "out")]
        with patch.object(sys, "argv", argv):
            with self.assertRaises(SystemExit) as cm:
                prepare.main()
        self.assertIn("madeUp", str(cm.exception))


if __name__ == "__main__":
    unittest.main()
