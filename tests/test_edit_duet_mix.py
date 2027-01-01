# -*- coding: utf-8 -*-
"""回归测试（2026-12-31）：对唱只换女声时，修音页重唱/试听必须把男声原唱满量混回（之前 edit-save 只混伴奏×0.8，男声整轨消失）。"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "assets" / "sing"))
import edit_worker as E  # noqa: E402


class DuetMixTest(unittest.TestCase):
    def _mk(self, root: Path, target: str, enabled: bool = True, extra: bytes | None = None):
        song = root / "song"
        edit = song / "edit"
        work = song / "work"
        edit.mkdir(parents=True)
        work.mkdir(parents=True)
        (song / "recipe.json").write_text(json.dumps({
            "duet": {"mode": "auto", "target": target},
            "harmonyMix": 0.4, "accompanimentMix": 0.8,
        }), encoding="utf-8")
        (work / "duet_detect.json").write_text(json.dumps({"enabled": enabled, "target": target}), encoding="utf-8")
        if extra is not None:
            (work / extra).parent.mkdir(parents=True, exist_ok=True)
            (work / extra).write_bytes(b"x" * 4096)
        (edit / "inst.mp3").write_bytes(b"i" * 4096)
        return edit

    def test_female_target_uses_original_male(self):
        with tempfile.TemporaryDirectory() as td:
            edit = self._mk(Path(td), "female", extra="male.wav")
            p = E._duet_back_path(edit)
            self.assertIsNotNone(p)
            self.assertEqual(p.name, "male.wav")

    def test_male_target_uses_original_female(self):
        with tempfile.TemporaryDirectory() as td:
            edit = self._mk(Path(td), "male", extra="female.wav")
            p = E._duet_back_path(edit)
            self.assertIsNotNone(p)
            self.assertEqual(p.name, "female.wav")

    def test_both_uses_duet2_cover(self):
        with tempfile.TemporaryDirectory() as td:
            edit = self._mk(Path(td), "both", extra="duet2/cover.wav")
            p = E._duet_back_path(edit)
            self.assertIsNotNone(p)
            self.assertEqual(p.name, "cover.wav")

    def test_disabled_duet_returns_none(self):
        with tempfile.TemporaryDirectory() as td:
            edit = self._mk(Path(td), "female", enabled=False, extra="male.wav")
            self.assertIsNone(E._duet_back_path(edit))

    def test_get_acc_mixes_male_full_and_inst_recipe_08(self):
        with tempfile.TemporaryDirectory() as td:
            edit = self._mk(Path(td), "female", extra="male.wav")
            n = 2000
            def fake_load(path):
                if Path(path).name == "male.wav":
                    return np.ones((n, 2), dtype=np.float32) * 0.5
                return np.ones((n, 2), dtype=np.float32) * 1.0
            E._cache.clear()
            with mock.patch.object(E, "load44", side_effect=fake_load):
                acc = E._get_acc(edit, 0, 0)
            # 2027-01-01 审查修复：关自动压伴奏时对唱伴奏跟 recipe.accompanimentMix（默认 0.8，和学歌 mix.py 同一口径）
            # inst×0.8 + male×1.0×0.5 = 0.8 + 0.5 = 1.3
            self.assertAlmostEqual(float(np.mean(acc)), 1.3, places=5)
            E._cache.clear()

    def test_duet_auto_gain_not_overridden(self):
        """2027-01-01 ④：对唱自动压伴奏算出的 inst_gain 要被 _get_acc 采用（旧代码对唱强行按 0.9，自动压伴奏没生效）。"""
        with tempfile.TemporaryDirectory() as td:
            edit = self._mk(Path(td), "female", extra="male.wav")
            n = 2000
            def fake_load(path):
                if Path(path).name == "male.wav":
                    return np.ones((n, 2), dtype=np.float32) * 0.5
                return np.ones((n, 2), dtype=np.float32) * 1.0
            E._cache.clear()
            with mock.patch.object(E, "load44", side_effect=fake_load):
                acc = E._get_acc(edit, 0, 0, inst_gain=0.3)
            # inst×0.3 + male×1.0 = 0.3 + 0.5 = 0.8；另一路仍满量 1.0
            self.assertAlmostEqual(float(np.mean(acc)), 0.8, places=5)
            E._cache.clear()


if __name__ == "__main__":
    unittest.main()
