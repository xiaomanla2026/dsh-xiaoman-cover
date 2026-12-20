# -*- coding: utf-8 -*-
"""Stages: denoise / deess / enhance / loudnorm 后处理 adapter。"""
from __future__ import annotations

from pathlib import Path

from .common import lazy_prepare, step_params


def _cv(ctx) -> Path:
    return Path(ctx.state.get("cv_path") or (ctx.work / "cover.wav"))


def _done_marker(ctx, name: str) -> Path:
    return ctx.work / f".postfx_{name}.done"


def _cv_sig(path: Path) -> str:
    try:
        st = path.stat()
        return f"{int(st.st_mtime_ns)}:{st.st_size}"
    except OSError:
        return ""


def _already_done(ctx, name: str, cover: Path) -> bool:
    """2026-12-20 修复：降噪/去齿音/增强是原地改写 cover.wav 的；重跑（如 --from mix）时 forced 不含它们但阶段仍在链里，
    以前会再滤一遍（重跑越多越闷）。现在按 cover 的 mtime+大小记一个完成标记：cover 没变就直接跳过（cached），
    convert 重跑写出新 cover（或 --from 强制本步）才重新处理。"""
    if name in getattr(ctx, "force", ()):
        return False
    sig = _cv_sig(cover)
    marker = _done_marker(ctx, name)
    if not sig or not marker.exists():
        return False
    try:
        return marker.read_text(encoding="utf-8").strip() == sig
    except OSError:
        return False


def _mark_done(ctx, name: str, cover: Path) -> None:
    sig = _cv_sig(cover)
    if not sig:
        return
    try:
        _done_marker(ctx, name).write_text(sig, encoding="utf-8")
    except OSError:
        pass


def run_denoise(ctx, spec=None) -> dict:
    cover = _cv(ctx)
    if _already_done(ctx, "denoise", cover):
        return {"cached": True, "filter": "denoise"}
    p = lazy_prepare()
    # 2026-12-20 工作流：denoise.nf 噪声底（dB）；默认 -25 与原硬编码一致
    nf = float(step_params(ctx, "denoise").get("nf", ctx.cfg.get("denoiseNf", -25)))
    # 注意：_ff_filter 会把处理结果原地替换回源文件（cover.wav / cv_tuned.wav），输出文件只是中间产物；不要改 cv_path
    p._ff_filter(cover, ctx.work / "cv.dn.wav", f"afftdn=nf={nf:g}")
    _mark_done(ctx, "denoise", cover)
    return {"filter": "denoise"}


def run_deess(ctx, spec=None) -> dict:
    cover = _cv(ctx)
    if _already_done(ctx, "deess", cover):
        return {"cached": True, "filter": "deess"}
    p = lazy_prepare()
    # 2026-12-20 工作流：deess.intensity 去齿强度；默认 0.5 与原硬编码一致
    intensity = float(step_params(ctx, "deess").get("intensity", ctx.cfg.get("deessIntensity", 0.5)))
    p._ff_filter(cover, ctx.work / "cv.ds.wav", f"deesser=i={intensity:g}")
    _mark_done(ctx, "deess", cover)
    return {"filter": "deess"}


def run_enhance(ctx, spec=None) -> dict:
    cover = _cv(ctx)
    if _already_done(ctx, "enhance", cover):
        return {"cached": True, "filter": "enhance"}
    p = lazy_prepare()
    # 2026-12-20 工作流：enhance.highpassHz / presenceGainDb / compressorRatio；默认值与原硬编码一致
    ep = dict(ctx.cfg.get("enhanceParams") or {})
    ep.update(step_params(ctx, "enhance"))
    hp = float(ep.get("highpassHz", 70))
    pg = float(ep.get("presenceGainDb", 2.5))
    cr = float(ep.get("compressorRatio", 2.5))
    p._ff_filter(cover, ctx.work / "cv.eq.wav",
                 f"highpass=f={hp:g},equalizer=f=2500:t=q:w=1.2:g={pg:g},acompressor=threshold=-20dB:ratio={cr:g}:attack=15:release=120:makeup=2")
    _mark_done(ctx, "enhance", cover)
    return {"filter": "enhance"}


def run_loudnorm(ctx, spec=None) -> dict:
    p = lazy_prepare()
    a = ctx.args
    out_format = ctx.state.get("out_format") or ("flac" if getattr(a, "out_format", "mp3") == "flac" else "mp3")
    mix_name = ctx.state.get("mix_name") or f"mix.{out_format}"
    ln_codec = ["-c:a", "flac", "-ar", "44100", "-sample_fmt", "s16"] if out_format == "flac" else ["-b:a", "320k"]
    # 2026-12-20 工作流：loudnorm.I / TP / LRA；默认值与原硬编码一致
    lp = dict(ctx.cfg.get("loudnormParams") or {})
    lp.update(step_params(ctx, "loudnorm"))
    loud_i = float(lp.get("I", -14))
    loud_tp = float(lp.get("TP", -1.5))
    loud_lra = float(lp.get("LRA", 11))

    def _loudnorm_then_peak() -> None:
        p._ff_filter(ctx.out / mix_name, ctx.out / f"_mix.ln.{out_format}",
                     f"loudnorm=I={loud_i:g}:TP={loud_tp:g}:LRA={loud_lra:g}", ln_codec)
        peak = p._peak_db(ctx.out / mix_name)
        if peak is not None and peak > -0.3:
            p._ff_filter(ctx.out / mix_name, ctx.out / f"_mix.pk.{out_format}", "volume=-1dB", ln_codec)

    _loudnorm_then_peak()
    return {"mix": str(ctx.out / mix_name)}


def run(ctx, spec=None) -> dict:
    return {}
