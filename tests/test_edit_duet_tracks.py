# -*- coding: utf-8 -*-
"""回归测试（2026-01-01）：对唱「两边都换」时两轨分开修音重唱。
- keep_edit 把第二声部（男声）修音素材留在 edit/duet2/（dry.flac / raw.npy / plan.npy / edit.json）；
- edit_worker.save 用第二轨传来的 f0 重新换声（先切到男声音色）、混音时伴奏只移调一次、新第二轨写回 work/duet2/cover.wav；
- edit_worker.phrase(track="second") 用 edit/duet2 的干声与音高，切男声音色。
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "assets" / "sing"))
import edit_worker as E  # noqa: E402
import prepare as P  # noqa: E402


def _tons(n, v):
    return np.ones(n, dtype=np.float32) * v


class KeepEditSecondTest(unittest.TestCase):
    def test_keep_edit_saves_second_track_materials(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            out = root / "out"
            work = out / "work"
            (work / "duet2").mkdir(parents=True)
            (out / "edit").mkdir(parents=True)
            # 主轨最小素材（keep_edit 会转换/复制它们）
            sf.write(work / "dry.wav", np.zeros(1600, dtype=np.float32), 44100)
            sf.write(work / "duet2" / "dry.wav", np.zeros(1600, dtype=np.float32), 44100)
            np.save(work / "raw.npy", np.array([100.0, 200.0], dtype=np.float32))
            np.save(work / "pitch.npy", np.array([110.0, 220.0], dtype=np.float32))
            np.save(work / "duet2" / "raw.npy", np.array([50.0, 60.0], dtype=np.float32))
            # 第二轨学歌移调过 +1 半音：基准 plan 要除回 2^(1/12)
            np.save(work / "duet2" / "pitch.npy", np.array([120.0, 0.0], dtype=np.float32))

            def fake_run(args, *a, **k):
                # 只要 dry.flac 目标存在即可（内容不参与断言）
                dst = Path(args[-1])
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(b"flac")

            with mock.patch.object(P, "run", side_effect=fake_run):
                P.keep_edit(work, out, 0, {}, f0_transposed=False,
                            second={"dir": str(work / "duet2"), "key": 1, "transposed": True})
            sdir = out / "edit" / "duet2"
            self.assertTrue((sdir / "dry.flac").is_file())
            self.assertTrue((sdir / "raw.npy").is_file())
            plan2 = np.load(sdir / "plan.npy")
            self.assertAlmostEqual(float(plan2[0]), 120.0 * 2 ** (-1 / 12), places=3)
            self.assertEqual(float(plan2[1]), 0.0)
            st2 = json.loads((sdir / "edit.json").read_text(encoding="utf-8"))
            self.assertEqual(st2["key"], 0)
            self.assertEqual(st2["ops"], [])

    def test_keep_edit_removes_stale_second_dir_when_not_duet_both(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            out = root / "out"
            work = out / "work"
            (out / "edit" / "duet2").mkdir(parents=True)
            work.mkdir(parents=True)
            sf.write(work / "dry.wav", np.zeros(800, dtype=np.float32), 44100)
            with mock.patch.object(P, "run", side_effect=lambda args, *a, **k: Path(args[-1]).write_bytes(b"flac")):
                P.keep_edit(work, out, 0, {})
            self.assertFalse((out / "edit" / "duet2").exists())


class DuetSecondSaveTest(unittest.TestCase):
    def _mk(self, root: Path):
        song = root / "song"
        edit = song / "edit"
        work = song / "work"
        (edit / "duet2").mkdir(parents=True)
        (work / "duet2").mkdir(parents=True)
        cfg = {"duet": {"mode": "auto", "target": "both", "ckptMale": "M/male.pth", "ckptFemale": "F/fem.pth"},
               "harmonyMix": 0.4, "accompanimentMix": 0.8, "steps": []}
        recipe = song / "recipe.json"
        recipe.write_text(json.dumps(cfg), encoding="utf-8")
        (work / "duet_detect.json").write_text(json.dumps({"enabled": True, "target": "both"}), encoding="utf-8")
        (work / "duet2" / "cover.wav").write_bytes(b"old" * 500)
        (work / "duet2" / "cover.wav").parent.mkdir(parents=True, exist_ok=True)
        sf.write(edit / "dry.flac", np.zeros(4410, dtype=np.float32), 16000)
        sf.write(edit / "duet2" / "dry.flac", np.zeros(4410, dtype=np.float32), 16000)
        np.save(edit / "duet2" / "raw.npy", np.zeros(100, dtype=np.float32))
        np.save(edit / "duet2" / "plan.npy", np.zeros(100, dtype=np.float32))
        (edit / "duet2" / "edit.json").write_text(json.dumps({"format": 1, "autoKey": 0, "key": 0, "ops": []}), encoding="utf-8")
        (song / "song.json").write_text(json.dumps({"title": "测试", "artist": "测试", "audio": "mix.flac"}), encoding="utf-8")
        return song, edit, work, cfg, recipe

    def test_save_rerenders_second_with_male_ckpt_and_updates_cover(self):
        with tempfile.TemporaryDirectory() as td:
            song, edit, work, cfg, recipe = self._mk(Path(td))
            cfg_path = str(recipe)
            calls = []
            voices = []

            def fake_render(cfg_, y16, plan, key, timeout=300.0):
                calls.append({"f0": np.asarray(plan).copy(), "key": key, "len": len(y16)})
                # 第一轨小声、第二轨大声（便于区分混音结果）
                return _tons(len(y16), 0.1 if len(calls) == 1 else 0.4), 16000

            def fake_postfx(cover, cfg_, w):
                pass

            def fake_run(args, *a, **k):
                dst = Path(args[-1])
                if dst.name == "cover_norm.wav":
                    # 自动压伴奏会先按成品同一 loudnorm 生成规范化主轨（这里写合法 wav 让自动压伴奏照常走）
                    sf.write(dst, np.ones((4410, 2), dtype=np.float32) * 0.1, 44100, subtype="PCM_16")
                else:
                    dst.write_bytes(b"mix")

            seen = {}
            def fake_voice(cfg_, ckpt):
                voices.append(ckpt)

            with mock.patch.object(E, "render", side_effect=fake_render), \
                 mock.patch.object(E, "_postfx", side_effect=fake_postfx), \
                 mock.patch.object(E, "_ensure_voice", side_effect=fake_voice), \
                 mock.patch.object(P, "run", side_effect=fake_run), \
                 mock.patch.object(E, "load44", side_effect=lambda p: np.ones((4410, 2), dtype=np.float32) * 0.5):
                res = E.save(edit, cfg_path, np.zeros(4410 // 160, dtype=np.float32), 0,
                             second={"dir": edit / "duet2", "f0": np.zeros(4410 // 160, dtype=np.float32)})
            self.assertEqual(len(calls), 2)
            # 两轨都用同一 key 重新换声；第一轨在前，第二轨在后
            self.assertEqual(calls[0]["key"], 0)
            self.assertEqual(calls[1]["key"], 0)
            self.assertIn("M/male.pth", voices)
            # 新第二轨写回 work/duet2/cover.wav（不再是旧 3 字节 x500 的 "old"）
            self.assertNotEqual((work / "duet2" / "cover.wav").read_bytes()[:3], b"old")
            self.assertTrue((song / "mix.flac").is_file())
            self.assertIn("editedAt", res)

    def test_phrase_second_uses_duet2_dry_and_male_voice(self):
        with tempfile.TemporaryDirectory() as td:
            song, edit, work, cfg, recipe = self._mk(Path(td))
            cfg_path = str(recipe)
            called = {}
            voices = []

            def fake_render(cfg_, y16, plan, key, timeout=300.0):
                called["len"] = len(y16)
                return _tons(1600, 0.2), 16000

            def fake_voice(cfg_, ckpt):
                voices.append(ckpt)

            with mock.patch.object(E, "render", side_effect=fake_render), \
                 mock.patch.object(E, "_postfx", side_effect=lambda *a, **k: None), \
                 mock.patch.object(E, "_ensure_voice", side_effect=fake_voice), \
                 mock.patch.object(E, "load44", side_effect=lambda p: np.ones((20000, 2), dtype=np.float32) * 0.5):
                out = E.phrase(edit, cfg_path, 0.0, 0.1, np.zeros(100, dtype=np.float64), 0, track="second")
            self.assertEqual(voices, ["M/male.pth"])
            self.assertGreater(called["len"], 0)
            self.assertTrue((edit / "phrase.wav").is_file())
            self.assertEqual(out["start"], 0.0)


if __name__ == "__main__":
    unittest.main()
