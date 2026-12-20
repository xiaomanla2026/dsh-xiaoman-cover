# -*- coding: utf-8 -*-
"""Stage adapter 共享辅助：缓存判断与 prepare 懒加载（避免循环 import）。"""
from __future__ import annotations

from pathlib import Path
from typing import Callable


def lazy_prepare():
    import prepare
    return prepare


def is_cached(target: Path) -> bool:
    return target.exists() and target.stat().st_size > 1000


def step_params(ctx, step_id: str) -> dict:
    """该步骤自己的工作流参数（已校验/clamp）；旧调用没有 ctx.params 时从 ctx.cfg.steps 收集。"""
    params = getattr(ctx, "params", None)
    if not params:
        import pipeline
        params = pipeline.collect_step_params(getattr(ctx, "cfg", None) or {})
        try:
            ctx.params = params
        except Exception:
            pass
    return params.get(step_id) or {}


def step_cached(ctx, name: str, target: Path, fn: Callable[[], None]) -> dict:
    # 2026-12-20 M4-2：重跑时（ctx.force 含本步）即使缓存文件在也强制重算；其它步骤照旧命中缓存
    if name not in getattr(ctx, "force", ()) and is_cached(target):
        return {"cached": True}
    fn()
    return {"cached": False}


def ensure_dry(ctx) -> Path:
    """若流水线没有 dereverb stage，按旧行为把 lead/vocals 复制成 dry.wav。"""
    import shutil
    p = lazy_prepare()
    work = ctx.work
    dry = Path(ctx.state.get("dry_path") or (work / "dry.wav"))
    if not is_cached(dry):
        src = ctx.state.get("lead_path") or ctx.state.get("voc_path") or (work / "vocals.wav")
        src = Path(src)
        if not src.exists():
            raise RuntimeError("ensure_dry: 找不到 lead/vocals")
        dry.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(src, dry)
    ctx.state["dry_path"] = dry
    if "dry" not in ctx.state:
        import librosa
        ctx.state["dry"] = librosa.load(str(dry), sr=p.SR, mono=True)[0]
    return dry
