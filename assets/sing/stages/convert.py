# -*- coding: utf-8 -*-
"""Stage: convert — 先跑独立修音引擎，再把最终 F0 交给换声桥并释放 GPU。"""
from __future__ import annotations

from pathlib import Path

from .common import ensure_dry, lazy_prepare, step_cached, step_params


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    cfg = ctx.cfg
    work = ctx.work
    dry = ensure_dry(ctx)
    key = int(ctx.state.get("key") or 0)
    # 2026-12-20 #3：整首移调时 auto_target/pitch.npy 已包含移调量，换声桥的 fPitchChange 必须给 0（否则人声被移两次；伴奏仍按 key 由 mix 移调）
    conv_key = 0 if ctx.state.get("f0_transposed") else key
    auto_target = ctx.state.get("auto_target_path") or (work / "auto_target.npy")
    cv_path = work / "cover.wav"
    ctx.state["cv_path"] = cv_path

    def _convert_and_release() -> None:
        try:
            # 2026-12-20 工作流：convert.step / chunkSec 参数优先于旧 cfg.svc
            cvp = step_params(ctx, "convert")
            conv_cfg = {**cfg, "svc": {**(cfg.get("svc") or {}), **cvp}} if cvp else cfg
            ctx.state["conv_info"] = p.convert(
                conv_cfg, dry, cv_path, conv_key,
                auto_target if Path(auto_target).exists() else None,
            )
        finally:
            p.release_engine()

    res = step_cached(ctx, "convert", cv_path, _convert_and_release)
    info = ctx.state.setdefault("conv_info", {})
    if info.get("engine") == "passthrough":
        ctx.emit(step="convert", state="warning", reason="换声桥超时或没起，这首没换成她的音色（出的是原唱）")
    else:
        ctx.emit(step="convert", state="report", engine=info.get("engine"))
    res["cv_path"] = str(cv_path)
    return res
