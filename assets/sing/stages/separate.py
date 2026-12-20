# -*- coding: utf-8 -*-
"""Stage: separate — 分离人声/伴奏（MSST / UVR6 内部后端）。"""
from __future__ import annotations

import shutil
from pathlib import Path

import librosa

from .common import lazy_prepare, step_cached


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    cfg = ctx.cfg
    work = ctx.work
    mix_path = Path(ctx.state.get("mix_path") or (work / "mix.wav"))
    if not mix_path.exists():
        raise RuntimeError("separate: 找不到 mix_path")
    voc_path = work / "vocals.wav"
    sep_inst_path = work / "sep_inst.wav"
    ctx.state["mix_path"] = mix_path
    ctx.state["voc_path"] = voc_path
    ctx.state["sep_inst_path"] = sep_inst_path

    def _separate() -> None:
        sep_model = cfg["separator"]
        if sep_model.get("engine") == "uvr6":
            done = p.uvr6(cfg, sep_model, mix_path, work / "sep")
            shutil.copy(p.pick_uvr6(done, "vocals"), voc_path)
            stems = [f for f in done.rglob("*.wav")
                     if not any(part.startswith("Ensembled_Outputs") for part in f.relative_to(done).parts)
                     and "(vocals)" not in f.stem.lower() and f.stem.lower() not in ("vocals", "vocal", "mixture")]
            if len(stems) == 1:
                shutil.copy(stems[0], sep_inst_path)
        else:
            done = p.msst(cfg, sep_model, mix_path, work / "sep", extract_instrumental=False)
            shutil.copy(p.pick(done, "vocals"), voc_path)
            if cfg.get("separateInstrumental"):
                shutil.copy(p.pick_msst_instrumental(done), sep_inst_path)

    res = step_cached(ctx, "separate", voc_path, _separate)
    # 缓存命中时补建 sep_inst.wav（旧 prepare.main 同语义）
    if not sep_inst_path.exists() and (work / "sep").exists():
        sep_model = cfg["separator"]
        if sep_model.get("engine") == "uvr6":
            stems = p.collect_inst_stems(work / "sep")
            if len(stems) == 1:
                shutil.copy(stems[0], sep_inst_path)
        elif cfg.get("separateInstrumental"):
            try:
                shutil.copy(p.pick_msst_instrumental(work / "sep"), sep_inst_path)
            except Exception:
                pass
    vocal = librosa.load(str(voc_path), sr=p.SR, mono=True)[0]
    gate = p.analyze_singing(vocal)
    ctx.state["vocal"] = vocal
    ctx.state["gate"] = gate
    # 未启用 karaoke 时的 lead 兜底；karaoke adapter 若存在会覆盖为 lead.wav
    ctx.state.setdefault("lead_path", voc_path)
    ctx.emit(step="gate", state="done", **gate)
    res["voc_path"] = str(voc_path)
    return res
