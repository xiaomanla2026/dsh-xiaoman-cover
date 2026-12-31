# -*- coding: utf-8 -*-
"""mock 端到端：prepare.main 通过 run_pipeline 跑完 fast 链（无 GPU/桥）。"""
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
sys.path.insert(0, str(SING))


def _wav(path: Path, sec: float = 1.0, sr: int = 16000, amp: float = 0.1, channels: int = 1):
    path.parent.mkdir(parents=True, exist_ok=True)
    t = np.arange(int(sr * sec)) / sr
    x = (amp * np.sin(2 * np.pi * 440.0 * t)).astype(np.float32)
    if channels == 2:
        x = np.stack([x, x], axis=1)
    sf.write(path, x, sr, subtype="PCM_16")
    return path


class TestPrepareMainPipeline(unittest.TestCase):
    def test_fast_chain_runs_through_manifest_adapter(self):
        import prepare as p
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            audio = _wav(td / "input.wav", sec=1.0)
            out = td / "out"
            cfg = {
                "separator": {"type": "mock"},
                "python": sys.executable,
                "keepEdit": False,
                "keepWork": True,
                "steps": [{"id": "load"}, {"id": "separate"}, {"id": "pitch"}, {"id": "convert"}, {"id": "mix"}],
            }
            cfp = td / "cfg.json"
            cfp.write_text(json.dumps(cfg), encoding="utf-8")

            def fake_msst(c, model, source, outdir, extract_instrumental=False):
                done = Path(outdir)
                _wav(done / "vocals.wav", sec=1.0, channels=2)
                return done

            def fake_run_pitch(c, dry, work):
                np.save(work / "auto_target.npy", np.zeros(10, dtype=np.float32))
                return {"summary": {"notesTotal": 1}, "params": {}, "keyTimeline": []}

            def fake_convert(c, dry, cv, key, f0):
                _wav(cv, sec=1.0)
                return {"engine": "dsvc"}

            def fake_mix_song(cover, inst, back, dst, harmony=0.0, fmt="flac", accomp=0.9, **kwargs):
                _wav(dst, sec=1.0, sr=44100)

            argv = ["prepare.py", "--config", str(cfp), "--audio", str(audio), "--out", str(out),
                    "--out-format", "flac", "--title", "mock", "--artist", "test"]
            with patch.object(sys, "argv", argv), \
                 patch.object(p, "msst", side_effect=fake_msst), \
                 patch.object(p, "run_pitch_engine_stage", side_effect=fake_run_pitch), \
                 patch.object(p, "convert", side_effect=fake_convert), \
                 patch.object(p, "release_engine"), \
                 patch.object(p, "mix_song", side_effect=fake_mix_song), \
                 patch("quality.measure", return_value={"score": 1.0}), \
                 patch("quality.verdict", return_value=None):
                p.main()
            song = json.loads((out / "song.json").read_text(encoding="utf-8"))
            self.assertEqual(song["title"], "mock")
            self.assertEqual(song["keyShift"], 0)
            self.assertEqual(song["voiceEngine"], "dsvc")
            self.assertTrue((out / "mix.flac").exists())
            self.assertEqual(song["autoTune"]["engine"], "pitch_engine")
            for step_id in ("load", "separate", "pitch", "convert", "mix"):
                self.assertIn(step_id, song["timings"])


class TestWorkflowRunAndRerun(unittest.TestCase):
    """M4-1/M4-2：prepare.main 写 workflow-run.json；--from mix 单节点重跑（上游缓存、mix 重算、旧歌信息保留）。"""

    @staticmethod
    def _run_main_patched(p, argv, calls, td):
        """返回 mock 好各阶段的上下文（真跑 prepare.main，无 GPU/桥）。"""
        from contextlib import ExitStack

        def fake_msst(c, model, source, outdir, extract_instrumental=False):
            calls["msst"] = calls.get("msst", 0) + 1
            done = Path(outdir)
            _wav(done / "vocals.wav", sec=1.0, channels=2)
            return done

        def fake_run_pitch(c, dry, work):
            calls["pitch"] = calls.get("pitch", 0) + 1
            np.save(work / "auto_target.npy", np.zeros(10, dtype=np.float32))
            np.save(work / "pitch.npy", np.zeros(3000, dtype=np.float32))  # >1000 字节，模拟真实修音计划落盘
            return {"summary": {"notesTotal": 1}, "params": {}, "keyTimeline": []}

        def fake_convert(c, dry, cv, key, f0):
            calls["convert"] = calls.get("convert", 0) + 1
            _wav(cv, sec=1.0)
            return {"engine": "dsvc"}

        def fake_mix_song(cover, inst, back, dst, harmony=0.0, fmt="flac", accomp=0.9, **kwargs):
            calls["mix"] = calls.get("mix", 0) + 1
            _wav(dst, sec=1.0, sr=44100)

        st = ExitStack()
        st.enter_context(patch.object(sys, "argv", argv))
        st.enter_context(patch.object(p, "msst", side_effect=fake_msst))
        st.enter_context(patch.object(p, "run_pitch_engine_stage", side_effect=fake_run_pitch))
        st.enter_context(patch.object(p, "convert", side_effect=fake_convert))
        st.enter_context(patch.object(p, "release_engine"))
        st.enter_context(patch.object(p, "mix_song", side_effect=fake_mix_song))
        st.enter_context(patch("quality.measure", return_value={"score": 1.0}))
        st.enter_context(patch("quality.verdict", return_value=None))
        return st

    def _run_main(self, p, argv, calls, td):
        with self._run_main_patched(p, argv, calls, td):
            p.main()

    def test_run_file_and_rerun_from_mix_uses_cache_and_keeps_old_info(self):
        import prepare as p
        with tempfile.TemporaryDirectory() as tds:
            td = Path(tds)
            audio = _wav(td / "input.wav", sec=1.0)
            out = td / "out"
            cfg = {
                "separator": {"type": "mock"}, "python": sys.executable, "keepEdit": False, "keepWork": True,
                "steps": [{"id": "load"}, {"id": "separate"}, {"id": "pitch"}, {"id": "convert"}, {"id": "mix"}],
            }
            cfp = td / "cfg.json"
            cfp.write_text(json.dumps(cfg), encoding="utf-8")
            calls: dict = {}
            base_argv = ["prepare.py", "--config", str(cfp), "--audio", str(audio), "--out", str(out), "--out-format", "flac", "--title", "mock", "--artist", "test"]
            self._run_main(p, base_argv, calls, td)
            self.assertEqual({k: calls[k] for k in ("msst", "pitch", "convert", "mix")}, {"msst": 1, "pitch": 1, "convert": 1, "mix": 1})
            run = json.loads((out / "workflow-run.json").read_text(encoding="utf-8"))
            self.assertTrue(run["ok"])
            self.assertEqual(run["chain"], ["load", "separate", "pitch", "convert", "mix"])
            for sid in ("load", "separate", "pitch", "convert", "mix"):
                self.assertEqual(run["nodes"][sid]["state"], "done", sid)
                self.assertIn("sec", run["nodes"][sid], sid)
            self.assertIsInstance(run["total"], (int, float))
            self.assertEqual(run["fromStep"], "")
            # 第一次学歌后 work 里留着分步缓存（keepWork）；记下旧歌里一些“只在特定阶段算出来”的信息
            self.assertTrue((out / "work" / "pitch.npy").exists())
            song = json.loads((out / "song.json").read_text(encoding="utf-8"))
            song.update({"keyShift": 3, "voiceEngine": "old-engine", "singingScore": 0.5, "bpm": 111, "lyrics": [{"text": "旧歌词", "start": 0.0, "end": 1.0}]})
            (out / "song.json").write_text(json.dumps(song, ensure_ascii=False), encoding="utf-8")
            # 单节点重跑：从 mix 起（pitch/convert 等上游应该命中缓存，不重新跑）
            self._run_main(p, base_argv + ["--from", "mix", "--key", "3", "--no-lyrics"], calls, td)
            self.assertEqual({k: calls[k] for k in ("msst", "pitch", "convert", "mix")}, {"msst": 1, "pitch": 1, "convert": 1, "mix": 2})
            run2 = json.loads((out / "workflow-run.json").read_text(encoding="utf-8"))
            self.assertTrue(run2["ok"])
            self.assertEqual(run2["fromStep"], "mix")
            for sid in ("load", "separate", "pitch", "convert"):
                self.assertEqual(run2["nodes"][sid]["state"], "cached", sid)
            self.assertEqual(run2["nodes"]["mix"]["state"], "done")
            song2 = json.loads((out / "song.json").read_text(encoding="utf-8"))
            # 上游缓存 → 旧歌里这些信息要保留，而不是被空 state 冲掉
            self.assertEqual(song2["keyShift"], 3)
            self.assertEqual(song2["voiceEngine"], "old-engine")
            self.assertEqual(song2["singingScore"], 0.5)
            self.assertEqual(song2["bpm"], 111)
            self.assertEqual(song2["lyrics"], [{"text": "旧歌词", "start": 0.0, "end": 1.0}])
            # 耗时表合并：旧步骤耗时还在，本次重算的 mix 覆写了它自己的
            for sid in ("load", "separate", "pitch", "convert", "mix"):
                self.assertIn(sid, song2["timings"])
            # cached 的上游保留旧耗时，不被这次 0 点几秒的“用缓存”覆盖
            self.assertEqual(song2["timings"]["load"], song["timings"]["load"])
            self.assertEqual(song2["timings"]["separate"], song["timings"]["separate"])
            self.assertTrue((out / "mix.flac").exists())


class TestRerunKeepsLyrics(unittest.TestCase):
    """回归（2026-12-20）：默认链含 lyrics 时，重跑（--from X + --no-lyrics）不能把旧歌词清空。"""

    def test_rerun_with_no_lyrics_keeps_old_lyrics(self):
        import prepare as p
        with tempfile.TemporaryDirectory() as tds:
            td = Path(tds)
            audio = _wav(td / "input.wav", sec=1.0)
            out = td / "out"
            cfg = {
                "separator": {"type": "mock"}, "python": sys.executable, "keepEdit": False, "keepWork": True,
                "steps": [{"id": "load"}, {"id": "separate"}, {"id": "pitch"}, {"id": "convert"}, {"id": "mix"}, {"id": "lyrics"}],
            }
            cfp = td / "cfg.json"; cfp.write_text(json.dumps(cfg), encoding="utf-8")
            calls = {}
            argv = ["prepare.py", "--config", str(cfp), "--audio", str(audio), "--out", str(out), "--out-format", "flac", "--title", "mock", "--artist", "test", "--no-lyrics"]
            with TestWorkflowRunAndRerun._run_main_patched(p, argv, calls, td):
                p.main()
            self.assertTrue((out / "song.json").exists() and (out / "workflow-run.json").exists())
            song = json.loads((out / "song.json").read_text(encoding="utf-8"))
            old_lyrics = [{"text": "保持的旧歌词", "start": 0.0, "end": 1.0}]
            old_from = {"found": True, "source": "qq", "hit": 0.9}
            song.update({"lyrics": old_lyrics, "lyricsFrom": old_from})
            # 旧歌里后台补歌词的耗时（14.6s 之类）不能被这次 --no-lyrics 重跑的 0s 覆盖；mix 的耗时则会被这次重算刷新
            song.setdefault("timings", {})["lyrics"] = 14.6
            song["timings"]["mix"] = 77.0
            (out / "song.json").write_text(json.dumps(song, ensure_ascii=False), encoding="utf-8")
            # 重跑混音（默认链里 lyrics 在链尾 → forced 包含 lyrics；但 --no-lyrics 下这次并不产出歌词）
            argv2 = argv[:1] + ["--from", "mix"] + argv[1:]
            with TestWorkflowRunAndRerun._run_main_patched(p, argv2, calls, td):
                p.main()
            song2 = json.loads((out / "song.json").read_text(encoding="utf-8"))
            self.assertEqual(song2.get("lyrics"), old_lyrics, "重跑后旧歌词应保留")
            self.assertEqual(song2.get("lyricsFrom"), old_from, "重跑后 lyricsFrom 应保留")
            # #13：timings 按「真执行的阶段」更新——--no-lyrics 时歌词没重算 → 保留旧的后台补词耗时；mix 真重算了 → 刷新
            self.assertEqual(song2["timings"].get("lyrics"), 14.6, "--no-lyrics 重跑不应把后台补歌词的耗时冲成 0")
            self.assertNotEqual(song2["timings"].get("mix"), 77.0, "真重算的 mix 耗时应该刷新")


if __name__ == "__main__":
    unittest.main()
