# -*- coding: utf-8 -*-
"""回归（2026-12-20）：重跑时降噪/去齿音/增强不能重复处理同一个 cover.wav；和声轨移调不能累积。"""
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
if str(SING) not in sys.path:
    sys.path.insert(0, str(SING))

import pipeline
from stages import postfx
from stages.mix import sync_back_key


class FakePrep:
    def __init__(self):
        self.calls = []

    def _ff_filter(self, src, dst, af, codec=None):
        # 模拟真实现：原地改写源文件（dst.replace(src)）
        self.calls.append(af)
        p = Path(src)
        p.write_bytes(p.read_bytes() + b"|" + af.encode("utf-8"))


class TestPostfxNoRepeat(unittest.TestCase):
    def _ctx(self, work, force=()):
        (work / "cover.wav").write_bytes(b"orig-cover")
        return pipeline.StageContext(cfg={"steps": []}, args=None, out=work, work=work, force=set(force))

    def test_denoise_deess_enhance_run_once_then_cached_until_cover_changes_or_forced(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            ctx = self._ctx(work)
            fake = FakePrep()
            with patch.object(postfx, "lazy_prepare", lambda: fake):
                for name, fn, tag in (("denoise", postfx.run_denoise, "afftdn"), ("deess", postfx.run_deess, "deesser"), ("enhance", postfx.run_enhance, "equalizer")):
                    fake.calls.clear()
                    r1 = fn(ctx)
                    self.assertFalse(r1.get("cached", False), name)
                    self.assertEqual(len(fake.calls), 1, name)
                    self.assertIn(tag, fake.calls[0])
                    before = (work / "cover.wav").read_bytes()
                    # 第二次（同一个 cover，比如重跑 mix）→ 必须跳过，不能再滤一遍
                    r2 = fn(ctx)
                    self.assertTrue(r2.get("cached"), f"{name} 第二次应命中缓存")
                    self.assertEqual(len(fake.calls), 1, f"{name} 不应重复处理")
                    self.assertEqual((work / "cover.wav").read_bytes(), before)
                    # convert 重跑写出新的 cover → 必须重新处理
                    time.sleep(0.01)
                    (work / "cover.wav").write_bytes(b"new-cover-" + name.encode())
                    r3 = fn(ctx)
                    self.assertFalse(r3.get("cached", False), f"{name} 新 cover 应重做")
                    self.assertEqual(len(fake.calls), 2)
                    # --from denoise/deess/enhance 强制 → 即使 cover 没变也重做一次
                    ctx.force = {name}
                    r4 = fn(ctx)
                    self.assertFalse(r4.get("cached", False), f"{name} forced 应重做")
                    self.assertEqual(len(fake.calls), 3)
                    ctx.force = set()


class TestBackShiftNoCumulative(unittest.TestCase):
    def test_back_shift_applied_once_and_restorable(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            back = work / "back.wav"
            back.write_bytes(b"orig")
            shifts = []

            def shift(p: Path):
                shifts.append(p.name)
                p.write_bytes(p.read_bytes() + b"+1")

            sync_back_key(work, back, shift)
            self.assertEqual(back.read_bytes(), b"orig+1")
            # 再重跑一次混音：还是只移一次（从原始副本恢复后移），不能变成 +2
            sync_back_key(work, back, shift)
            self.assertEqual(back.read_bytes(), b"orig+1")
            self.assertEqual(len(shifts), 2)
            self.assertEqual((work / "back_orig.wav").read_bytes(), b"orig")
            # key 归 0（不移调）：还原成原始和声
            sync_back_key(work, back, lambda p: None)
            self.assertEqual(back.read_bytes(), b"orig")
            # 没有 back.wav（没有和声轨）时不报错
            sync_back_key(work, work / "nope.wav", shift)


if __name__ == "__main__":
    unittest.main()
