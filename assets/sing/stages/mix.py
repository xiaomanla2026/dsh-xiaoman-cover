# -*- coding: utf-8 -*-
"""Stage: mix — 生成伴奏、保存编辑素材、按 key 移调、混音。"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

import shutil

from .common import lazy_prepare, step_params


def sync_back_key(work: Path, back_path: Path, shift_fn) -> None:
    """2026-12-20 修复：原声和声轨 back.wav 的移调不能累积。

    旧实现每次跑 mix 都对 back.wav 原地 shift_backing(key) → 重跑混音（或任何 forced 含 mix 的重跑）会一遍遍移调叠加。
    现在保留一份未移调的 work/back_orig.wav：每次先把 back.wav 还原成原声，再交给 shift_fn（key=0 时传入空操作即还原）。
    """
    if not back_path.exists():
        return
    base = work / "back_orig.wav"
    if base.exists():
        shutil.copyfile(base, back_path)
    else:
        shutil.copyfile(back_path, base)
    shift_fn(back_path)


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    cfg = ctx.cfg
    a = ctx.args
    work = ctx.work
    out = ctx.out
    mix_path = Path(ctx.state.get("mix_path") or (work / "mix.wav"))
    voc_path = Path(ctx.state.get("voc_path") or (work / "vocals.wav"))
    sep_inst_path = Path(ctx.state.get("sep_inst_path") or (work / "sep_inst.wav"))
    back_path = Path(ctx.state.get("back_path") or (work / "back.wav"))
    cv_path = Path(ctx.state.get("cv_path") or (work / "cover.wav"))
    key = int(ctx.state.get("key") or 0)
    scores = ctx.state.get("scores") or {}
    mix, _ = sf.read(str(mix_path), dtype="float32")
    voc, _ = sf.read(str(voc_path), dtype="float32")
    n = min(len(mix), len(voc))
    inst_path = work / "inst.wav"
    stems = p.collect_inst_stems(work / "sep")
    if sep_inst_path.exists():
        y, _ = sf.read(str(sep_inst_path), dtype="float32")
        if y.ndim == 1:
            y = np.stack([y, y], axis=1)
        if len(y) < n:
            y = np.pad(y, ((0, n - len(y)), (0, 0)))
        sf.write(str(inst_path), y[:n], p.SR, subtype="PCM_16")
    elif stems:
        # 2026-12-23 Batch 48：只要有直出的非人声轨（哪怕只有 1 条 Instrumental/other）就优先用它作伴奏；
        # 之前要求 >=2（只有六轨那种多伴奏轨才用），双轨直出模型的单条伴奏被丢掉、退回 mix−vocals 相减。
        acc = None
        for path in stems:
            y, _ = sf.read(str(path), dtype="float32")
            if y.ndim == 1:
                y = np.stack([y, y], axis=1)
            if len(y) < n:
                y = np.pad(y, ((0, n - len(y)), (0, 0)))
            y = y[:n]
            acc = y if acc is None else acc + y
        sf.write(str(inst_path), acc, p.SR, subtype="PCM_16")
    else:
        sf.write(str(inst_path), mix[:n] - voc[:n], p.SR, subtype="PCM_16")
    ctx.state["inst_path"] = inst_path
    if cfg.get("keepEdit", True):
        _second = None
        if ctx.state.get("duet_cover2_path"):
            _second = {
                "dir": str(work / "duet2"),
                "key": int(ctx.state.get("duet_second_key") or 0),
                "transposed": bool(ctx.state.get("duet_second_transposed")),
            }
        p.keep_edit(work, out, key, scores, f0_transposed=bool(ctx.state.get("f0_transposed")), second=_second)
    if p.backing_shift(key):
        p.shift_backing(inst_path, p.backing_shift(key))
    if back_path.exists():
        # 和声轨（原声、不换声）也跟着移调；但每次先从原始副本还原再移，避免重跑混音时一遍遍叠加
        k = p.backing_shift(key)
        sync_back_key(work, back_path, (lambda bp: p.shift_backing(bp, k)) if k else (lambda bp: None))
    # 2026-12-20 工作流：mix 节点自己的参数优先，其次旧 cfg 扁平键，最后原默认值
    mp = step_params(ctx, "mix")
    if ctx.state.get("duet_on"):
        # 对唱模式：另一路（原唱或第二轨换声）满量混入
        harmony = 1.0 if back_path.exists() else 0.0
        # 2027-01-01 ④：对唱也参与自动压伴奏——两路都算「人声」，按实际在唱的片段量；关掉自动时按手动伴奏比例
        duet = True
        accomp = float(mp["accompanimentMix"]) if "accompanimentMix" in mp else float(cfg.get("accompanimentMix", 0.8))
    else:
        harmony = float(mp["harmonyMix"]) if "harmonyMix" in mp else float(cfg.get("harmonyMix", 0.4 if back_path.exists() else 0.0))
        accomp = float(mp["accompanimentMix"]) if "accompanimentMix" in mp else float(cfg.get("accompanimentMix", 0.8))
        duet = False
    # 2026-12-31 自动压伴奏：按唱段实测人声/伴奏响度自动定伴奏增益（不再盲乘固定 0.8）；2027-01-01 对唱同用
    auto_accomp = bool(mp["autoAccomp"]) if "autoAccomp" in mp else bool(cfg.get("autoAccomp", True))
    accomp_under = float(mp["accompUnderDb"]) if "accompUnderDb" in mp else float(cfg.get("accompUnderDb", 3.5))
    out_format = "flac" if getattr(a, "out_format", "mp3") == "flac" else "mp3"
    mix_name = f"mix.{out_format}"
    p.mix_song(cv_path, inst_path, back_path, out / mix_name, harmony, out_format, accomp,
               auto_accomp=auto_accomp, accomp_under_db=accomp_under, duet=duet)
    ctx.state["out_format"] = out_format
    ctx.state["mix_name"] = mix_name
    return {"mix_name": mix_name, "out_format": out_format}
