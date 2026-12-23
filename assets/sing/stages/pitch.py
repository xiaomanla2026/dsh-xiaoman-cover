# -*- coding: utf-8 -*-
"""Stage: pitch — 独立修音引擎（F0 域自动修音）。"""
from __future__ import annotations

import numpy as np

from .common import ensure_dry, lazy_prepare, step_params


def run(ctx, spec=None) -> dict:
    # 2026-12-20 M4-2：单节点重跑时上游用缓存——pitch.npy 已在且本步没被强制重算就直接用（gpu 省下来）；key 由 prepare 从旧 song.json 预设
    _plan = ctx.work / "pitch.npy"
    if "pitch" not in getattr(ctx, "force", ()) and _plan.exists() and _plan.stat().st_size > 1000:
        # 2026-12-20 #6：缓存命中时把「调(key)」「质量报告(quality)」恢复进 state（以前直接返回，重跑下游时混音/song.json 拿不到这些状态）
        try:
            import json as _json
            _rp = ctx.work / "pitch_engine_report.json"
            if _rp.exists():
                _r = _json.loads(_rp.read_text(encoding="utf-8"))
                # 2026-12-23 Batch 46（P1-8）：pitch 命中缓存时，key 只有在没有显式指定（--key / 旧歌 keyShift）时才恢复 autoKeyShift。
                # 之前无条件覆盖 → 手动改过 key 的歌重跑任一节点伴奏/换声会被拉回自动定调，song.json 元数据与实际文件错位。
                if "key" not in ctx.state:
                    ctx.state["key"] = int(_r.get("autoKeyShift") or 0)
                # 2026-12-20 #3：整首移调时 pitch.npy 已经移了 k，记下来让换声不要再传一遍 key
                ctx.state["f0_transposed"] = (((_r.get("rangeFix") or {}).get("mode")) == "whole_transpose")
        except Exception:
            pass
        try:
            import quality as _quality
            ctx.state["quality"] = _quality.measure(ctx.work, np.load(_plan))
        except Exception:
            pass
        return {"cached": True}
    rep = run_engine(ctx)
    # 2026-12-19: 定调 stage 并入修音高：默认原调（keyShift=0）；只有引擎自动判定整首音域不够时才给 autoKeyShift
    key_shift = int((rep or {}).get("autoKeyShift") or 0)
    ctx.state["key"] = key_shift
    ctx.state.setdefault("scores", {})
    rng = (rep or {}).get("rangeFix") or {}
    # 2026-12-20 #3：整首移调（whole_transpose）已经改了 plan 的音高，换声桥只应按「原调」接收（key 给 0），否则人声会被移 2k、伴奏只移 k
    ctx.state["f0_transposed"] = (rng.get("mode") == "whole_transpose")
    if rng.get("mode") not in (None, "none"):
        ctx.emit(step="pitch", state="log", message=(
            f"自动音域处理：{rng.get('mode')}（超范围 {rng.get('outNotes', 0)} 个音"
            + (f"，移 {rng.get('shiftSemitones', 0)} 半音" if rng.get("shiftSemitones") else "")
            + "）"))
    risk = (rep or {}).get("risk") or {}
    if risk.get("triggered"):
        ctx.emit(step="pitch", state="warning", reason="修音风险自检触发，已降级为保守修复：" + str(risk.get("reasons") or risk.get("fallback") or ""))
    plan_path = ctx.work / "pitch.npy"
    import quality
    checked = quality.measure(ctx.work, np.load(plan_path) if plan_path.exists() else None)
    import soundfile as sf
    mix_path = ctx.work / "mix.wav"
    broken = quality.verdict(checked, sf.info(str(mix_path)).duration)
    ctx.state["quality"] = checked
    if broken:
        ctx.emit(step="quality", state="failed", reason=broken, **checked)
        raise SystemExit(1)
    ctx.emit(step="quality", state="done", **checked)
    auto_target = ctx.state.get("auto_target_path")
    return {"auto_target": str(auto_target) if auto_target else None, "report": rep}


def run_engine(ctx) -> dict:
    """运行独立修音引擎，写 auto_target/raw/pitch 报告并设置 state。"""
    p = lazy_prepare()
    cfg = ctx.cfg
    work = ctx.work
    dry = ensure_dry(ctx)
    report = ctx.state.setdefault("auto_tune_report", {})
    auto_target_path = work / "auto_target.npy"
    ctx.state["auto_target_path"] = auto_target_path
    try:
        import auto_tune as _auto_tune
        # 2026-12-20 工作流：pitch 节点参数（容差/强度/最大修正/保留颤音）传给独立修音引擎；
        # 没有节点参数时兼容旧 cfg.pitchParams.tuning
        overrides = dict(step_params(ctx, "pitch"))
        if not overrides:
            legacy = cfg.get("pitchParams")
            if isinstance(legacy, dict) and isinstance(legacy.get("tuning"), dict):
                overrides = dict(legacy["tuning"])
        # 没有节点参数时不传新关键字参数，保持旧调用/旧 mock 兼容
        rep = p.run_pitch_engine_stage(cfg, dry, work, overrides=overrides) if overrides else p.run_pitch_engine_stage(cfg, dry, work)
        tl = rep.get("keyTimeline") or []
        report["engine"] = "pitch_engine"
        report["f0"] = {
            "summary": rep["summary"], "params": rep.get("params", {}),
            "keyTimeline": [{**seg, "name": _auto_tune.key_name(seg["root"]) + " " + seg["scale"]} for seg in tl],
            **({"rangeFix": rep["rangeFix"]} if rep.get("rangeFix") else {}),
            **({"risk": rep["risk"]} if rep.get("risk") else {}),
            **({"contourSmooth": rep["contourSmooth"]} if rep.get("contourSmooth") else {}),
        }
        report["autoKeyShift"] = int(rep.get("autoKeyShift") or 0)
        ctx.emit(step="pitch", state="report", engine="pitch_engine", **rep["summary"])
        ctx.emit(step="pitch", state="log", message="自动修音（F0 域）：" + "；".join(
            f"{seg['a']/100:.0f}-{seg['b']/100:.0f}s {_auto_tune.key_name(seg['root'])} {seg['scale']}" for seg in tl[:6]))
        return rep
    except Exception as err:
        # 2026-12-20 #6：引擎失败时把上一版修音产物全部清掉（以前只删 auto_target，旧 pitch.npy/raw.npy/报告会被后面的质量检查和换声误用）
        for _f in ("pitch.npy", "raw.npy", "auto_target.npy", "pitch_engine_report.json"):
            try:
                (work / _f).unlink(missing_ok=True)
            except Exception:
                pass
        ctx.state.pop("auto_target_path", None)
        report["engine"] = "fallback_bridge_f0"
        report["error"] = str(err)[-300:]
        ctx.emit(step="pitch", state="warning", reason="自动 F0 修音计划生成失败，本次换声桥自提 F0：" + str(err)[-200:])
        return {}
