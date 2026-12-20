# -*- coding: utf-8 -*-
"""Stage: analyze — 节拍/段落/口型分析。"""
from __future__ import annotations

from pathlib import Path

import librosa
import soundfile as sf

from .common import lazy_prepare


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    work = ctx.work
    mix_path = Path(ctx.state.get("mix_path") or (work / "mix.wav"))
    voc_path = Path(ctx.state.get("voc_path") or (work / "vocals.wav"))
    cv_path = Path(ctx.state.get("cv_path") or (work / "cover.wav"))
    mix, _ = sf.read(str(mix_path), dtype="float32")
    voc, _ = sf.read(str(voc_path), dtype="float32")
    n = min(len(mix), len(voc))
    mono = mix[:n].mean(1)
    rhythm = p.beats_of((mix[:n] - voc[:n]).mean(1))
    sections = p.sections_of(mono, rhythm["downbeats"])
    mouth = p.mouth_of(librosa.load(str(cv_path), sr=p.SR, mono=True)[0])
    ctx.state["rhythm"] = rhythm
    ctx.state["sections"] = sections
    ctx.state["mouth"] = mouth
    return {"bpm": rhythm.get("bpm", 0), "rhythm": rhythm, "sections": sections, "mouth": mouth}
