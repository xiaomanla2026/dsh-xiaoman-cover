# -*- coding: utf-8 -*-
"""Stage: duet — 对唱歌曲的男女声拆分（aufr33 BS-Roformer）。
cfg["duet"] = {"mode": "auto"|"on"|"off", "target": "female"|"male"|"both", "type": ..., "config": ..., "checkpoint": ...}
- auto：先拆，再看两轨的有效演唱占比；不是对唱就回退原「拆主唱」链路；
- on：拆完直接启用；off 不进链路（老链路照旧）。
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import numpy as np
import soundfile as sf

from .common import lazy_prepare

DETECT_NAME = "duet_detect.json"


def _load_mono(path):
    y, sr = sf.read(str(path), dtype="float32", always_2d=True)
    return y.mean(axis=1), sr


def _spans(mask, min_frames=10):
    """连续 True 段的 [起, 止) 帧索引（≥ min_frames 帧才算一段）。"""
    out = []
    run = 0
    st = 0
    for i, x in enumerate(mask):
        if x:
            if run == 0:
                st = i
            run += 1
        else:
            if run >= min_frames:
                out.append((st, i))
            run = 0
    if run >= min_frames:
        out.append((st, len(mask)))
    return out


def _segs(mask, min_frames=10):
    return len(_spans(mask, min_frames))


def _median_f0(path, seconds: float = 30.0) -> float:
    """人声轨有声帧的中位基频（Hz）；只取前 seconds 秒，给「女声轨是不是真的女声」做保护。"""
    try:
        import librosa
        y, sr = librosa.load(str(path), sr=16000, mono=True, duration=seconds)
        f0, _, _ = librosa.pyin(y, fmin=60.0, fmax=800.0, sr=sr, frame_length=2048, hop_length=160)
        ok = np.isfinite(f0) & (f0 > 0)
        return float(np.median(f0[ok])) if ok.any() else 0.0
    except Exception:
        return 0.0


def _median_f0_spans(path, spans, frame_s: float, max_seconds: float = 45.0) -> float:
    """只在指定时间段（女声主导段 / 男声主导段）里取中位基频。
    整轨前 30 秒可能全是男声主歌（如《因为爱情》前 30 秒是陈奕迅独唱，女声轨里也带着男声），
    按整轨前 30 秒算中位会被拉低到 175Hz，把真对唱误判成独唱。所以按「女声响、男声不响」的
    独唱段拼起来再算中位（最多取 max_seconds 秒）。"""
    try:
        import librosa
        y, sr = librosa.load(str(path), sr=16000, mono=True)
        chunks = []
        got = 0
        for a, b in spans:
            i = int(a * frame_s * sr)
            j = int(b * frame_s * sr)
            if j <= i:
                continue
            chunks.append(y[i:j])
            got += j - i
            if got >= max_seconds * sr:
                break
        if not chunks:
            return 0.0
        z = np.concatenate(chunks)[: int(max_seconds * sr)]
        f0, _, _ = librosa.pyin(z, fmin=60.0, fmax=800.0, sr=sr, frame_length=2048, hop_length=160)
        ok = np.isfinite(f0) & (f0 > 0)
        return float(np.median(f0[ok])) if ok.any() else 0.0
    except Exception:
        return 0.0


def detect_duet(voc_path, male_path, female_path) -> dict:
    """按 50ms 帧能量判断是否男女对唱/双声部：
    有歌声的帧里 male / female 各 >= 15%，且各至少 2 段 >= 0.5s 的连续演唱 → 对唱；否则单人/非对唱。"""
    v, sr = _load_mono(voc_path)
    m, _ = _load_mono(male_path)
    f, _ = _load_mono(female_path)
    n = min(len(v), len(m), len(f))
    hop = max(1, int(sr * 0.05))
    nf = n // hop
    if nf < 10:
        return {"isDuet": False, "reason": "too-short"}
    lim = nf * hop

    def _rms(x):
        return np.sqrt(np.mean(x[:lim].reshape(nf, hop).astype(np.float64) ** 2, axis=1))

    rv, rm, rf = _rms(v), _rms(m), _rms(f)
    top = float(np.percentile(rv, 95)) or 1e-9
    sing = rv > top * 10 ** (-30.0 / 20.0)
    if not sing.any():
        return {"isDuet": False, "reason": "no-vocal"}
    thr = top * 10 ** (-20.0 / 20.0)
    sm = (rm > thr) & sing
    sf_ = (rf > thr) & sing
    ns = int(sing.sum())
    share_m = float(sm.sum()) / ns
    share_f = float(sf_.sum()) / ns
    both = float((sm & sf_).sum()) / ns
    seg_m, seg_f = _segs(sm), _segs(sf_)
    # 多人/齐唱保护：两轨同时发声占「有歌声帧」一半以上 → 更像多人合唱/齐唱，不启用对唱（回退原拆主唱链路）
    choir_like = bool(both >= 0.5)
    is_duet = bool(share_m >= 0.15 and share_f >= 0.15 and seg_m >= 2 and seg_f >= 2 and not choir_like)
    # 2026-12-31：男声独唱（如《晴天》周杰伦）会被 aufr33 拆成 male/female 两份（假女声轨并不是真的女声）
    # → 按占比会误判成对唱，结果把原唱男声满量混回、只换了一个「假女声轨」。加音高保护：
    # ① 只看女声主导段（女声响、男声不响）的基频中位，整轨前 30 秒可能是男声主歌，不能代表女声；
    # ② 真对唱的女声轨要明显高于男声轨（实测《因为爱情》女 403 vs 男 218；《晴天》误拆轨女 201 vs 男 249，
    #    假女声轨甚至比男声轨还低）→ 女声低于 180Hz、或不到男声中位的 1.25 倍 → 判不是对唱。
    fm = 0.0
    mm = 0.0
    reason = ""
    if is_duet:
        frame_s = hop / float(sr)
        fsp = _spans(sf_ & ~sm)
        msp = _spans(sm & ~sf_)
        fm = _median_f0_spans(female_path, fsp, frame_s) if fsp else _median_f0(female_path)
        mm = _median_f0_spans(male_path, msp, frame_s) if msp else 0.0
        if fm and fm < 180.0:
            is_duet = False
            reason = "female-range-too-low"
        elif fm and mm and fm < mm * 1.25:
            is_duet = False
            reason = "female-not-higher"
    return {"isDuet": is_duet, "shareMale": round(share_m, 3), "shareFemale": round(share_f, 3),
            "bothShare": round(both, 3), "segMale": seg_m, "segFemale": seg_f, "frames": nf,
            "choirLike": choir_like, "femaleMedHz": round(fm, 1) if fm else None,
            "maleMedHz": round(mm, 1) if mm else None,
            **({"reason": reason} if reason else {})}


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    cfg = ctx.cfg
    work = ctx.work
    d = cfg.get("duet") or {}
    mode = str(d.get("mode") or "off").lower()
    target = str(d.get("target") or "female").lower()
    if target not in ("female", "male", "both"):
        target = "female"
    voc_path = Path(ctx.state.get("voc_path") or (work / "vocals.wav"))
    if not voc_path.exists():
        raise RuntimeError("duet: 找不到 vocals")
    male_path = work / "male.wav"
    female_path = work / "female.wav"
    split_cached = male_path.exists() and female_path.exists() and "duet" not in getattr(ctx, "force", ())
    if not split_cached:
        def _split() -> None:
            done = p.msst(cfg, d, voc_path, work / "duet")
            shutil.copy(p.pick(done, "male"), male_path)
            shutil.copy(p.pick(done, "female"), female_path)
        _split()
    try:
        (work / "back_orig.wav").unlink(missing_ok=True)
    except Exception:
        pass
    det = {}
    if mode == "auto":
        det = detect_duet(voc_path, male_path, female_path)
        enabled = bool(det.get("isDuet"))
    elif mode == "on":
        enabled = True
    else:
        enabled = False
    info = {**det, "mode": mode, "target": target, "enabled": enabled}
    try:
        (work / DETECT_NAME).write_text(json.dumps(info, ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass
    ctx.emit(step="duet", state="report", mode=mode, enabled=enabled, target=target,
             **{k: v for k, v in det.items() if k != "isDuet"})
    if not enabled:
        ctx.state["duet_on"] = False
        if cfg.get("karaoke"):
            from . import karaoke as _karaoke
            _karaoke.run(ctx, None)
            return {"duet_on": False, "detect": det, "fallback": "karaoke", "split": {"cached": split_cached}}
        ctx.state.setdefault("lead_path", voc_path)
        return {"duet_on": False, "detect": det, "fallback": "vocals", "split": {"cached": split_cached}}
    ctx.state["duet_on"] = True
    ctx.state["duet_target"] = target
    ctx.state["duet_male_path"] = str(male_path)
    ctx.state["duet_female_path"] = str(female_path)
    lead = female_path if target in ("female", "both") else male_path
    other = male_path if target in ("female", "both") else female_path
    ctx.state["lead_path"] = lead
    ctx.state["back_path"] = other
    # 2026-12-25 对唱双音色：这条主轨该用哪个音色（女声轨→ckptFemale / 男声轨→ckptMale；没写就不动桥、跟随当前换声音色）
    lead_ckpt = str(d.get("ckptFemale" if target in ("female", "both") else "ckptMale") or "")
    if lead_ckpt:
        ctx.state["voice_ckpt"] = lead_ckpt
    if target == "both":
        ctx.state["duet_second_path"] = str(other)
    return {"duet_on": True, "duet_target": target, "detect": det, "split": {"cached": split_cached},
            "lead": str(lead), "other": str(other)}
