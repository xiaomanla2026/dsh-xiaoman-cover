# -*- coding: utf-8 -*-
"""第 6 步（2026-12-20）：歌词听词线路 lyricsEngine = auto / qwen / whisper 的 run_lyrics 行为测试（mock lyrics 模块）。"""
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
if str(SING) not in sys.path:
    sys.path.insert(0, str(SING))

import prepare
import lyrics as lyric_finder


class TestLyricsEngine(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.whisper = Path(self.tmp.name) / "ggml-large-v3.bin"
        self.whisper.write_bytes(b"x")
        self.resample = patch.object(prepare.librosa, "resample", side_effect=lambda y, *a, **kw: np.asarray(y, dtype=np.float32)).start()
        self.asr = patch.object(lyric_finder, "asr_text", return_value="Qwen heard words").start()
        self.transcribe = patch.object(lyric_finder, "transcribe", return_value="Whisper heard words").start()
        self.features = patch.object(lyric_finder, "features", return_value={}).start()
        self.official = ([{"start": 0.0, "end": 1.0, "text": "官方"}], {"found": True, "hit": 0.95, "id": "123", "method": "lrc-offset"})
        self.pick = patch.object(lyric_finder, "pick", return_value=self.official).start()
        self.split = patch.object(lyric_finder, "split_lines", return_value=["Whisper heard", "words"]).start()
        self.aligner = patch.object(lyric_finder, "aligner_units", return_value=[("词", 0.0, 1.0)]).start()
        self.heard = patch.object(lyric_finder, "heard_units", return_value=[("词", 0.0, 1.0)]).start()
        self.align = patch.object(lyric_finder, "align", return_value=([{"text": "a"}], {"found": True, "linesMatched": 2})).start()
        self.text_lines = patch.object(lyric_finder, "text_lines", return_value=["t1", "t2", "t3", "t4"]).start()
        self.guess = patch.object(lyric_finder, "guess_language", return_value="zh").start()
        # 注意 patch.object(...).start() 返回的是 MagicMock，stop 要交给 patch.stopall()（m.stop 是子 mock，不会恢复）
        self.addCleanup(patch.stopall)
        self.a = SimpleNamespace(title="晴天", artist="周杰伦")
        self.dry = np.zeros(16000, dtype=np.float32)

    def _run(self, cfg):
        return prepare.run_lyrics(cfg, self.a, self.dry, 16000)

    def test_auto_prefers_qwen_and_does_not_call_whisper(self):
        lines, found = self._run({"whisperModel": str(self.whisper)})
        self.assertEqual(found, self.official[1])
        self.assertEqual(lines, self.official[0])
        self.asr.assert_called_once()
        self.pick.assert_called_once()
        self.assertEqual(self.pick.call_args.args[2], "Qwen heard words")
        self.transcribe.assert_not_called()

    def test_auto_falls_back_to_whisper_when_qwen_empty(self):
        self.asr.return_value = ""
        lines, found = self._run({"whisperModel": str(self.whisper)})
        self.assertEqual(found, self.official[1])
        self.transcribe.assert_called_once()
        self.assertEqual(self.pick.call_args.args[2], "Whisper heard words")

    def test_qwen_mode_never_falls_back_to_whisper(self):
        self.asr.return_value = ""
        lines, found = self._run({"lyricsEngine": "qwen", "whisperModel": str(self.whisper)})
        self.assertEqual(lines, [])
        self.assertFalse(found["found"])
        self.assertIn("听不出", found["reason"])
        self.transcribe.assert_not_called()
        self.pick.assert_not_called()

    def test_whisper_mode_skips_qwen_for_heard_text(self):
        lines, found = self._run({"lyricsEngine": "whisper", "whisperModel": str(self.whisper)})
        self.assertEqual(found, self.official[1])
        self.asr.assert_not_called()
        self.transcribe.assert_called_once()
        self.assertEqual(self.pick.call_args.args[2], "Whisper heard words")

    def test_whisper_mode_without_model_is_clear_error(self):
        lines, found = self._run({"lyricsEngine": "whisper"})
        self.assertEqual(lines, [])
        self.assertFalse(found["found"])
        self.assertIn("Whisper", found["reason"])
        self.assertIn("whisper-large-v3", found["reason"])
        self.asr.assert_not_called()
        self.transcribe.assert_not_called()

    def test_whisper_mode_missing_whisper_file_is_clear_error(self):
        lines, found = self._run({"lyricsEngine": "whisper", "whisperModel": str(Path(self.tmp.name) / "nope.bin")})
        self.assertEqual(lines, [])
        self.assertFalse(found["found"])
        self.assertIn("Whisper", found["reason"])
        self.transcribe.assert_not_called()

    def test_unknown_mode_falls_back_to_auto(self):
        lines, found = self._run({"lyricsEngine": "whatever", "whisperModel": str(self.whisper)})
        self.assertTrue(found["found"])
        self.assertEqual(self.pick.call_args.args[2], "Qwen heard words")

    def test_whisper_mode_no_official_lyrics_uses_whisper_units_not_aligner(self):
        self.pick.return_value = ([], {"found": False, "id": None, "reason": None})
        lines, found = self._run({"lyricsEngine": "whisper", "whisperModel": str(self.whisper)})
        self.assertEqual(found["source"], "whisper")
        self.assertTrue(found["found"])
        self.asr.assert_not_called()
        self.assertEqual(self.split.call_args.args[0], "Whisper heard words")
        self.aligner.assert_not_called()
        self.heard.assert_called_once()
        self.align.assert_called_once()

    def test_qwen_mode_no_official_lyrics_uses_aligner_not_whisper(self):
        self.pick.return_value = ([], {"found": False, "id": None, "reason": None})
        lines, found = self._run({"lyricsEngine": "qwen", "whisperModel": str(self.whisper)})
        self.assertEqual(found["source"], "qwen3-asr")
        self.assertTrue(found["found"])
        self.assertEqual(self.split.call_args.args[0], "Qwen heard words")
        self.aligner.assert_called_once()
        self.heard.assert_not_called()
        self.transcribe.assert_not_called()


if __name__ == "__main__":
    unittest.main()
