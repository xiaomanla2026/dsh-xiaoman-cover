# -*- coding: utf-8 -*-
"""Stage: lyrics — 对歌词（或 no_lyrics 空结果）。"""
from __future__ import annotations

from .common import ensure_dry, lazy_prepare


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    a = ctx.args
    dry_path = ensure_dry(ctx)
    dry = ctx.state.get("dry")
    if dry is None:
        import librosa
        dry = librosa.load(str(dry_path), sr=p.SR, mono=True)[0]
        ctx.state["dry"] = dry
    if getattr(a, "no_lyrics", False):
        lines, found = [], {"found": False, "reason": "歌词留到学完再补（不挡播放）"}
    else:
        lines, found = p.run_lyrics(ctx.cfg, a, dry, p.SR)
    ctx.state["lines"] = lines
    ctx.state["found"] = found
    return {"lines": len(lines), "found": found}
