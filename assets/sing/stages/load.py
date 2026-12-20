# -*- coding: utf-8 -*-
"""Stage: load — 取音频/裁切为统一 44.1k 双声道 wav。"""
from __future__ import annotations

from .common import lazy_prepare, step_cached, step_params


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    ctx.work.mkdir(parents=True, exist_ok=True)
    mix_path = ctx.work / "mix.wav"
    ctx.state["mix_path"] = mix_path
    a = ctx.args
    # 2026-12-20 工作流：load.maxSec 参数优先，其次旧 cfg.maxSec，最后沿用命令行 --max-sec
    mp = step_params(ctx, "load")
    max_sec = mp.get("maxSec", ctx.cfg.get("maxSec", getattr(a, "max_sec", 360)))

    def _load() -> None:
        p.run(["ffmpeg", "-v", "error", "-y", "-i", str(a.audio), "-t", str(max_sec),
               "-ac", "2", "-ar", str(p.SR), str(mix_path)])

    res = step_cached(ctx, "load", mix_path, _load)
    res["mix_path"] = str(mix_path)
    return res
