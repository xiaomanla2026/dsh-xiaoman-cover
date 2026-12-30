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
    lyr_audio = dry
    try:
        # 2026-12-30 对唱歌词：用完整人声（男女都在）听词/对齐，别只用一声部干声
        voc = ctx.work / "vocals.wav"
        if voc.exists() and (p.is_duet_cfg(ctx.cfg) or ((ctx.work / "female.wav").exists() and (ctx.work / "male.wav").exists())):
            import librosa
            if "lyrics_vocals16" not in ctx.state:
                ctx.state["lyrics_vocals16"] = librosa.load(str(voc), sr=p.SR, mono=True)[0]
            lyr_audio = ctx.state["lyrics_vocals16"]
    except Exception:
        lyr_audio = dry
    if getattr(a, "no_lyrics", False):
        lines, found = [], {"found": False, "reason": "歌词留到学完再补（不挡播放）"}
    else:
        lines, found = p.run_lyrics(ctx.cfg, a, lyr_audio, p.SR)
    ctx.state["lines"] = lines
    ctx.state["found"] = found
    return {"lines": len(lines), "found": found}
