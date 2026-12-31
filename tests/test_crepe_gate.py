# -*- coding: utf-8 -*-
"""2026-12-31：CREPE 兜底的两条门槛回归（不依赖 GPU/真实脚本）：
- 修音参数没开 extremeGlide（默认关）时，不该白跑 CREPE；
- 真正跑 CREPE 时，子进程环境要带 MIOPEN_FIND_MODE=FAST（跳过 MIOpen 卷积调优）。
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
if str(SING) not in sys.path:
    sys.path.insert(0, str(SING))


class TestCrepeGate(unittest.TestCase):
    def _run_stage(self, repair_overrides):
        import prepare as P
        calls = []

        def fake_run(cmd, cwd=None, env=None):
            cmd = [str(c) for c in cmd]
            calls.append((cmd, env or {}))
            if any("crepe_refine.py" in c for c in cmd):
                out = Path(cmd[cmd.index("--out") + 1])
                np.save(out, np.zeros(100, dtype=np.float32))
                return json.dumps({"spans": 1, "frames": 100, "device": "cuda"}) + "\n"
            # pitch_engine auto：写 plan + report，返回 ok JSON
            plan = Path(cmd[cmd.index("--out-plan") + 1])
            report = Path(cmd[cmd.index("--out-report") + 1])
            np.save(plan, np.full(100, 440.0, dtype=np.float32))
            report.write_text(json.dumps({"engine": "pitch_engine", "summary": {}}), encoding="utf-8")
            return json.dumps({"ok": True, "engine": "pitch_engine", "frames": 100}) + "\n"

        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            work = td / "work"
            work.mkdir()
            dry = td / "dry.wav"
            dry.write_bytes(b"RIFF")
            raw_in = td / "raw_in.npy"
            np.save(raw_in, np.full(100, 220.0, dtype=np.float32))
            params_path = None
            if repair_overrides is not None:
                params_path = td / "params.json"
                params_path.write_text(json.dumps({"repairs": repair_overrides}), encoding="utf-8")
            cfg = {"python": sys.executable}
            with patch.object(P, "run", side_effect=fake_run), \
                 patch.object(P, "release_engine", lambda stop_f0=False: None), \
                 patch.object(P.time, "sleep", lambda s: None), \
                 patch("auto_pitch.find_extreme_glides", return_value=[{"a": 10, "b": 50}]):
                P.run_pitch_engine_stage(cfg, dry, work, raw_f0=raw_in, params_path=params_path)
        crepe_calls = [(cmd, env) for cmd, env in calls if any("crepe_refine.py" in c for c in cmd)]
        return crepe_calls

    def test_default_params_does_not_run_crepe(self):
        """默认 params（extremeGlide=False）：不跑 CREPE。"""
        self.assertEqual(self._run_stage(None), [])

    def test_extreme_glide_off_does_not_run_crepe(self):
        self.assertEqual(self._run_stage({"extremeGlide": False}), [])

    def test_extreme_glide_on_runs_crepe_with_miopen_fast(self):
        calls = self._run_stage({"extremeGlide": True})
        self.assertEqual(len(calls), 1)
        cmd, env = calls[0]
        self.assertTrue(any("crepe_refine.py" in c for c in cmd))
        self.assertEqual(env.get("MIOPEN_FIND_MODE"), "FAST")


if __name__ == "__main__":
    unittest.main()
