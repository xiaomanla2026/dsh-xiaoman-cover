# -*- coding: utf-8 -*-
"""Stage: opentune — 换声后可选 OpenTune 修音准（带调性置信度与修坏回退）。"""
from __future__ import annotations

import os
import time
from pathlib import Path

import librosa
import numpy as np

from .common import ensure_dry, lazy_prepare


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    cfg = ctx.cfg
    work = ctx.work
    dry_path = ensure_dry(ctx)
    dry = ctx.state.get("dry")
    if dry is None:
        dry = librosa.load(str(dry_path), sr=p.SR, mono=True)[0]
        ctx.state["dry"] = dry
    cv_path = Path(ctx.state.get("cv_path") or (work / "cover.wav"))
    key = int(ctx.state.get("key") or 0)
    plan_path = Path(ctx.state.get("plan_path") or (work / "pitch.npy"))
    report = ctx.state.setdefault("auto_tune_report", {})
    tuned_path = work / "cv_tuned.wav"
    import auto_tune

    def measure_guard_f0(path: Path) -> np.ndarray:
        import f0_extract
        y16 = librosa.load(str(path), sr=16000, mono=True)[0].astype(np.float32)
        return np.asarray(f0_extract.bridge_f0(y16), dtype=np.float64)

    def opentune_step() -> None:
        import opentune_client
        home = Path(cfg.get("home") or os.environ.get("XIAOMAN_SING_HOME") or os.environ.get("DSH_SING_HOME") or "~/.dsh/dsh-xiaoman-cover").expanduser()
        exe = Path(cfg.get("opentuneExe") or (home / "opentune" / "OpenTune.exe"))
        plan_f0 = None
        try:
            if plan_path.exists():
                plan_f0 = np.load(plan_path)
        except Exception:
            plan_f0 = None
        y, _ = librosa.load(str(dry_path), sr=p.SR, mono=True)
        kdet = p.song_key(y, p.SR, f0=plan_f0)
        k = {"root": (int(kdet["root"]) + int(key)) % 12, "scale": kdet.get("scale") or "chromatic"}
        report["key"] = {
            "root": k["root"], "scale": k["scale"],
            "originalRoot": int(kdet["root"]), "confidence": kdet.get("confidence"),
            "margin": kdet.get("margin"), "score": kdet.get("score"),
            "fallback": bool(kdet.get("fallback")), "source": kdet.get("source"),
            "reason": kdet.get("reason") or "",
        }
        scale_cn = {"major": "大调", "minor": "小调", "chromatic": "Chromatic"}.get(k["scale"], k["scale"])
        ctx.emit(step="opentune", state="log", message=f"调性：{k['root']} {scale_cn}（置信度 {float(kdet.get('confidence') or 0):.2f}，{kdet.get('source', 'chroma')}）")
        if kdet.get("reason"):
            ctx.emit(step="opentune", state="log", message=kdet["reason"])
        opentune_client.run_opentune(exe, cv_path, tuned_path, work, key=k, log=lambda m: ctx.emit(step="opentune", state="log", message=m))

    before_guard_f0 = None
    guard_probe_err = ""
    try:
        before_guard_f0 = measure_guard_f0(cv_path)
    except Exception as err:
        guard_probe_err = str(err)[-160:]
    try:
        ctx.emit(step="opentune", state="start")
        t0 = time.time()
        if "opentune" in getattr(ctx, "force", ()) or not (tuned_path.exists() and tuned_path.stat().st_size > 1000):
            opentune_step()
        else:
            try:
                plan_f0 = np.load(plan_path) if plan_path.exists() else None
                y, _ = librosa.load(str(dry_path), sr=p.SR, mono=True)
                kdet = p.song_key(y, p.SR, f0=plan_f0)
                k = {"root": (int(kdet["root"]) + int(key)) % 12, "scale": kdet.get("scale") or "chromatic"}
                report["key"] = {"root": k["root"], "scale": k["scale"], "originalRoot": int(kdet["root"]),
                                 "confidence": kdet.get("confidence"), "margin": kdet.get("margin"), "score": kdet.get("score"),
                                 "fallback": bool(kdet.get("fallback")), "source": kdet.get("source"), "reason": kdet.get("reason") or ""}
            except Exception:
                k = {"root": int(key) % 12, "scale": "chromatic"}
        guard_ok = True
        if before_guard_f0 is not None:
            try:
                after_guard_f0 = measure_guard_f0(tuned_path)
                guard = auto_tune.compare_tuning(before_guard_f0, after_guard_f0, root=int(k["root"]), scale=k["scale"])
                report["guard"] = guard
                if not guard["ok"]:
                    guard_ok = False
                    raise RuntimeError(guard["reason"])
                ctx.emit(step="opentune", state="report", **guard["metrics"])
            except RuntimeError:
                raise
            except Exception as err:
                guard_probe_err = str(err)[-160:]
                ctx.emit(step="opentune", state="log", message="修音前后对比测量失败，跳过质检直接使用修音结果：" + guard_probe_err)
        elif guard_probe_err:
            ctx.emit(step="opentune", state="log", message="修音前后对比测量失败，跳过质检直接使用修音结果：" + guard_probe_err)
        ctx.state["cv_path"] = tuned_path
        return {"cached": bool(tuned_path.exists()), "cv_path": str(tuned_path)}
    except Exception as err:
        tuned_path.unlink(missing_ok=True)
        report["guard"] = report.get("guard") or {"ok": False, "reason": str(err)[-300:]}
        ctx.emit(step="opentune", state="skipped", reason=("自动修音回退：" if report.get("guard", {}).get("reason") else "") + str(err)[-300:])
        return {"cached": False, "skipped": True}
