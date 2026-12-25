# -*- coding: utf-8 -*-
"""独立修音引擎 CLI/算法契约测试。运行：python -m unittest tests/test_pitch_engine.py -v"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
PY = sys.executable
ENGINE = SING / "pitch_engine.py"
sys.path.insert(0, str(SING))


def _midi(hz):
    return 69 + 12 * np.log2(hz / 440)


def _hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def _run(args, cwd=None):
    env = dict(os.environ)
    env["PYTHONIOENCODING"] = "utf-8"
    return subprocess.run([PY, str(ENGINE), *args], cwd=cwd or tempfile.gettempdir(),
                          capture_output=True, text=True, encoding="utf-8", env=env)


def _last_json(text):
    for line in reversed(text.strip().splitlines()):
        try:
            return json.loads(line)
        except Exception:
            continue
    raise AssertionError("no JSON line in output: " + text[-500:])


class TestPitchEngineContract(unittest.TestCase):
    def test_params_schema_defaults(self):
        import pitch_engine as pe
        d = pe.default_params()
        self.assertEqual(d["tuning"]["maxCorrectionCents"], 30.0)
        self.assertEqual(d["tuning"]["toleranceCents"], 10.0)
        self.assertEqual(d["tuning"]["strength"], 0.2)
        self.assertTrue(d["repairs"]["keepRawHighNotes"])
        self.assertFalse(d["repairs"]["octaveDip"])

    def test_params_merge_and_validation(self):
        import pitch_engine as pe
        p = pe.merge_params({"tuning": {"toleranceCents": 5}, "repairs": {"octaveDip": False}})
        self.assertEqual(p["tuning"]["toleranceCents"], 5.0)
        self.assertFalse(p["repairs"]["octaveDip"])
        self.assertEqual(p["tuning"]["maxCorrectionCents"], 30.0)
        with self.assertRaises(ValueError):
            pe.merge_params({"tuning": {"toleranceCents": -1}})
        with self.assertRaises(ValueError):
            pe.merge_params({"tuning": {"maxCorrectionCents": "abc"}})

    def test_cli_analyze_from_f0(self):
        with tempfile.TemporaryDirectory() as td:
            raw = np.full(400, _hz(69), dtype=np.float32)
            raw[:20] = 0
            inp = Path(td) / "raw.npy"
            out = Path(td) / "out.npy"
            np.save(inp, raw)
            r = _run(["analyze", "--f0", str(inp), "--out", str(out)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            j = _last_json(r.stdout)
            self.assertTrue(j["ok"])
            self.assertEqual(j["frames"], 400)
            self.assertEqual(j["voiced"], 380)
            np.testing.assert_allclose(np.load(out), raw, rtol=0, atol=1e-5)

    def test_cli_auto_writes_plan_and_report(self):
        with tempfile.TemporaryDirectory() as td:
            raw = np.full(400, _hz(69.2), dtype=np.float32)  # 20 cents sharp, within max correction
            p = Path(td) / "raw.npy"; np.save(p, raw)
            plan = Path(td) / "plan.npy"; report = Path(td) / "report.json"
            r = _run(["auto", "--raw", str(p), "--out-plan", str(plan), "--out-report", str(report)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertTrue(plan.exists() and report.exists())
            out = np.load(plan)
            self.assertEqual(out.shape, raw.shape)
            self.assertTrue(np.isfinite(out).all())
            rep = json.loads(report.read_text(encoding="utf-8"))
            self.assertEqual(rep["engine"], "pitch_engine")
            self.assertIn("summary", rep)
            self.assertIn("fixes", rep)
            self.assertIn("keyTimeline", rep)

    def test_auto_keeps_high_notes_not_folded(self):
        with tempfile.TemporaryDirectory() as td:
            # B5-ish ~ 988 Hz: old pitch_fix folded this down an octave; new engine must keep raw high pitch
            raw = np.full(400, _hz(83.0), dtype=np.float32)
            p = Path(td) / "raw.npy"; np.save(p, raw)
            plan = Path(td) / "plan.npy"; report = Path(td) / "report.json"
            r = _run(["auto", "--raw", str(p), "--out-plan", str(plan), "--out-report", str(report)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            out_midi = _midi(np.load(plan)[np.load(plan) > 0])
            self.assertGreater(float(np.median(out_midi)), 80.0)

    def test_cli_auto_keeps_octave_dip_unfolded(self):
        with tempfile.TemporaryDirectory() as td:
            # a short octave dip surrounded by the same note
            raw = np.full(500, _hz(69.0), dtype=np.float32)
            raw[220:232] = _hz(57.0)
            p = Path(td) / "raw.npy"; np.save(p, raw)
            plan_off = Path(td) / "off.npy"; rep_off = Path(td) / "off.json"
            params = {"repairs": {"octaveDip": False, "quietLow": False, "extremeGlide": False,
                                  "fastRebound": False, "crepeFallback": False}}
            pp = Path(td) / "p.json"; pp.write_text(json.dumps(params), encoding="utf-8")
            r = _run(["auto", "--raw", str(p), "--out-plan", str(plan_off), "--out-report", str(rep_off),
                      "--params", str(pp)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            rep = json.loads(rep_off.read_text(encoding="utf-8"))
            self.assertEqual(rep["fixes"]["octaveDip"], [])
            # 2026-12-22 Batch31：pitch_engine 不再折八度（八度修复归 auto_pitch.py 老引擎；pitch_engine 默认 octaveDip=False，开不开都保持原音高）
            plan_on = Path(td) / "on.npy"; rep_on = Path(td) / "on.json"
            r = _run(["auto", "--raw", str(p), "--out-plan", str(plan_on), "--out-report", str(rep_on)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            rep2 = json.loads(rep_on.read_text(encoding="utf-8"))
            self.assertEqual(len(rep2["fixes"]["octaveDip"]), 0)
            self.assertAlmostEqual(float(np.median(_midi(np.load(plan_on)[220:232]))), 69.0, delta=0.8)

    def test_cli_invalid_missing_file(self):
        with tempfile.TemporaryDirectory() as td:
            r = _run(["auto", "--raw", str(Path(td) / "nope.npy"), "--out-plan", str(Path(td) / "p.npy"),
                      "--out-report", str(Path(td) / "r.json")], cwd=td)
            self.assertNotEqual(r.returncode, 0)
            j = _last_json(r.stdout + "\n" + r.stderr)
            self.assertFalse(j["ok"])
            self.assertIn("error", j)

    def test_apply_ops_shift_and_source(self):
        with tempfile.TemporaryDirectory() as td:
            raw = np.full(100, _hz(69.0), dtype=np.float32)
            plan = np.full(100, _hz(71.0), dtype=np.float32)
            ops = [{"a": 10, "b": 20, "kind": "shift", "semitones": 2},
                   {"a": 30, "b": 40, "kind": "source", "source": "raw"}]
            rp = Path(td) / "raw.npy"; pp = Path(td) / "plan.npy"; op = Path(td) / "ops.json"; out = Path(td) / "f0.npy"
            np.save(rp, raw); np.save(pp, plan); op.write_text(json.dumps(ops), encoding="utf-8")
            r = _run(["apply-ops", "--raw", str(rp), "--plan", str(pp), "--ops", str(op), "--out", str(out)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            f0 = np.load(out)
            self.assertEqual(f0.shape, raw.shape)
            self.assertAlmostEqual(float(_midi(f0[15])), 73.0, places=3)   # 71 + 2
            self.assertAlmostEqual(float(_midi(f0[35])), 69.0, places=3)   # restored raw
            self.assertAlmostEqual(float(_midi(f0[60])), 71.0, places=3)   # unchanged plan

    def test_apply_ops_draw_only_voiced_and_bounds(self):
        with tempfile.TemporaryDirectory() as td:
            raw = np.full(50, _hz(69.0), dtype=np.float32)
            raw[20:30] = 0
            plan = raw.copy()
            hz = [440.0] * 20
            ops = [{"a": 10, "b": 30, "kind": "draw", "hz": hz}]
            rp = Path(td) / "raw.npy"; pp = Path(td) / "plan.npy"; op = Path(td) / "ops.json"; out = Path(td) / "f0.npy"
            np.save(rp, raw); np.save(pp, plan); op.write_text(json.dumps(ops), encoding="utf-8")
            r = _run(["apply-ops", "--raw", str(rp), "--plan", str(pp), "--ops", str(op), "--out", str(out)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            f0 = np.load(out)
            self.assertGreater(f0[12], 0)
            self.assertEqual(f0[25], 0.0)

    def test_auto_range_keeps_outlier_high_note_no_octave_fold(self):
        with tempfile.TemporaryDirectory() as td:
            # 20 个正常音（69/71 交替）+ 1 个超范围高音（MIDI 88 ≈ 1319Hz）；2026-12-22 Batch31 起不再局部折八度：高音原样保留
            parts = []
            for i in range(20):
                parts.append(np.full(20, _hz(69.0 + (i % 2) * 2.0), dtype=np.float32))
            parts.insert(10, np.full(40, _hz(88.0), dtype=np.float32))
            raw = np.concatenate(parts)
            p = Path(td) / "raw.npy"; np.save(p, raw)
            plan = Path(td) / "plan.npy"; report = Path(td) / "report.json"
            r = _run(["auto", "--raw", str(p), "--out-plan", str(plan), "--out-report", str(report)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            rep = json.loads(report.read_text(encoding="utf-8"))
            rf = rep["rangeFix"]
            self.assertEqual(rf["mode"], "none")
            self.assertEqual(len(rf["fixes"]), 0)
            self.assertEqual(rf["outNotes"], 1)
            out = np.load(plan)
            hi = _midi(out[200:240][out[200:240] > 0])
            lo = _midi(out[:200][out[:200] > 0])
            self.assertAlmostEqual(float(np.median(hi)), 88.0, delta=1.0)  # 2026-12-22 Batch31 起高音原样保留，不折到 76
            self.assertGreater(float(np.median(hi)), 70.0)
            self.assertLess(float(np.max(lo)), 80.0)
            self.assertEqual(int(rep["autoKeyShift"]), 0)

    def test_keep_bubble_fry_guard(self):
        # 2026-12-20 V12：气泡音帧（raw<160Hz 且修音要拉到 >200Hz）保留原始低 F0；其它帧不动
        import pitch_engine as pe
        raw = np.array([0.0, 120.0, 140.0, 180.0, 250.0, 100.0], dtype=np.float32)
        target = np.array([0.0, 260.0, 270.0, 262.0, 255.0, 150.0], dtype=np.float32)
        out, kept = pe.keep_bubble_fry(raw, target)
        np.testing.assert_allclose(out, np.array([0.0, 120.0, 140.0, 262.0, 255.0, 150.0], dtype=np.float32))
        self.assertEqual(kept, 2)

    def test_auto_safety_risk_falls_back_to_repairs_only(self):
        with tempfile.TemporaryDirectory() as td:
            raw = np.full(400, _hz(69.2), dtype=np.float32)  # 一个 20 cent 的走音音
            p = Path(td) / "raw.npy"; np.save(p, raw)
            plan = Path(td) / "plan.npy"; report = Path(td) / "report.json"
            # 默认参数已调温和（20 音分 / 0.6）；这里显式用老的高强度参数来触发安全风险降级
            params = {"tuning": {"toleranceCents": 10.0, "strength": 0.85}, "safety": {"maxCorrectedShare": 0.1}}
            pp = Path(td) / "p.json"; pp.write_text(json.dumps(params), encoding="utf-8")
            r = _run(["auto", "--raw", str(p), "--out-plan", str(plan), "--out-report", str(report),
                      "--params", str(pp)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            rep = json.loads(report.read_text(encoding="utf-8"))
            self.assertTrue(rep["risk"]["triggered"])
            self.assertEqual(rep["risk"]["fallback"], "repairs_only")
            out = np.load(plan)
            np.testing.assert_allclose(out, raw, rtol=0, atol=1e-2)  # 降级后不做调性拉音

    def test_auto_glitch_repair_removes_short_pitch_spikes(self):
        with tempfile.TemporaryDirectory() as td:
            # 长音中间有 20ms 的 2.5 半音硬跳刺（F0 提取偶发错误）应桥接回稳定音高
            raw = np.full(400, _hz(69.1), dtype=np.float32)
            raw[200:202] = _hz(66.6)
            p = Path(td) / "raw.npy"; np.save(p, raw)
            plan = Path(td) / "plan.npy"; report = Path(td) / "report.json"
            r = _run(["auto", "--raw", str(p), "--out-plan", str(plan), "--out-report", str(report)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            rep = json.loads(report.read_text(encoding="utf-8"))
            self.assertGreaterEqual(len(rep["fixes"]["glitch"]), 1)
            out_midi = _midi(np.load(plan)[200:202])
            self.assertTrue(np.all(np.abs(out_midi - 69.0) < 0.3))

    def test_auto_keeps_real_melodic_slide(self):
        with tempfile.TemporaryDirectory() as td:
            # 120ms 的真实旋律下探（69→66.6→69）不能被当成毛刺拉平
            raw = np.full(400, _hz(69.1), dtype=np.float32)
            raw[200:212] = _hz(66.6)
            p = Path(td) / "raw.npy"; np.save(p, raw)
            plan = Path(td) / "plan.npy"; report = Path(td) / "report.json"
            r = _run(["auto", "--raw", str(p), "--out-plan", str(plan), "--out-report", str(report)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            out_midi = _midi(np.load(plan)[200:212])
            self.assertLess(float(np.median(out_midi)), 67.5)

    def test_auto_contour_smooth_keeps_slide_and_no_pitch_drift(self):
        with tempfile.TemporaryDirectory() as td:
            raw = np.full(400, _hz(69.1), dtype=np.float32)
            raw[200:212] = _hz(66.6)
            raw[250] = _hz(72.5)  # 单帧硬跳（斜率超大）
            p = Path(td) / "raw.npy"; np.save(p, raw)
            plan = Path(td) / "plan.npy"; report = Path(td) / "report.json"
            r = _run(["auto", "--raw", str(p), "--out-plan", str(plan), "--out-report", str(report)], cwd=td)
            self.assertEqual(r.returncode, 0, r.stderr)
            rep = json.loads(report.read_text(encoding="utf-8"))
            self.assertTrue(rep["contourSmooth"]["enabled"])
            out = np.load(plan)
            self.assertTrue(np.isfinite(out).all())
            out_midi = _midi(out[out > 0])
            # 真实下探保留（没被拉平），长音平均音高不漂移
            self.assertLess(float(np.min(out_midi[180:230])), 68.0)
            self.assertLess(abs(float(np.median(out_midi)) - 69.1), 0.15)


if __name__ == "__main__":
    unittest.main()
