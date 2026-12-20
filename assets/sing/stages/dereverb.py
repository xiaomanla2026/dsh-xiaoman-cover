# -*- coding: utf-8 -*-
"""Stage: dereverb — 去混响得到干声；未启用时沿用 lead/vocals。"""
from __future__ import annotations

import shutil
from pathlib import Path

import librosa

from .common import lazy_prepare, step_cached


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    cfg = ctx.cfg
    work = ctx.work
    lead_path = Path(ctx.state.get("lead_path") or ctx.state.get("voc_path") or (work / "vocals.wav"))
    if not lead_path.exists():
        raise RuntimeError("dereverb: 找不到 lead_path")
    dry_path = work / "dry.wav"
    ctx.state["dry_path"] = dry_path

    if cfg.get("dereverb"):
        def _dereverb() -> None:
            dmodel = cfg["dereverb"]
            if dmodel.get("engine") == "uvr6":
                done = p.uvr6(cfg, dmodel, lead_path, work / "drv")
                shutil.copy(p.pick_uvr6(done, str(dmodel.get("dryStem") or "no reverb")), dry_path)
            else:
                shutil.copy(p.pick(p.msst(cfg, dmodel, lead_path, work / "drv"), "noreverb"), dry_path)
        res = step_cached(ctx, "dereverb", dry_path, _dereverb)
    else:
        shutil.copy(lead_path, dry_path)
        res = {"cached": False}
    dry = librosa.load(str(dry_path), sr=p.SR, mono=True)[0]
    ctx.state["dry"] = dry
    res["dry_path"] = str(dry_path)
    return res
