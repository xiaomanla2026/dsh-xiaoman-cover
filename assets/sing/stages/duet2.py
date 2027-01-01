# -*- coding: utf-8 -*-
"""Stage: duet2 — 对唱「两边都换」时，对第二轨（男声）再跑一遍 去混响→修音→换声。
用独立子工作目录 work/duet2，不覆盖第一轨的 dry/pitch/cover；结果设为 back_path，混音阶段满量混入。"""
from __future__ import annotations

import shutil
from pathlib import Path

from . import convert as _convert
from . import dereverb as _dereverb
from . import pitch as _pitch


def run(ctx, spec=None) -> dict:
    if not (ctx.state.get("duet_on") and ctx.state.get("duet_target") == "both"):
        return {"skipped": True}
    second = Path(str(ctx.state.get("duet_second_path") or ""))
    if not second.exists():
        raise RuntimeError("duet2: 找不到第二轨输入（" + str(second) + "）")
    work = ctx.work
    sub_work = work / "duet2"
    sub_work.mkdir(parents=True, exist_ok=True)
    # pitch 阶段的质量门禁会读 work/mix.wav 的时长 → 子工作目录也放一份
    for _nm in ("mix.wav", "vocals.wav"):
        if (work / _nm).exists() and not (sub_work / _nm).exists():
            shutil.copyfile(work / _nm, sub_work / _nm)
    from pipeline import StageContext
    # 2026-12-25 对唱双音色：第二轨（both 时是男声轨）换声前切到 duet.ckptMale 指定的音色
    second_ckpt = str((ctx.cfg.get("duet") or {}).get("ckptMale") or "") if isinstance(ctx.cfg.get("duet"), dict) else ""
    sub_state = {"lead_path": str(second), "mix_path": str(sub_work / "mix.wav")}
    if second_ckpt:
        sub_state["voice_ckpt"] = second_ckpt
    sub = StageContext(cfg=ctx.cfg, args=ctx.args, out=ctx.out, work=sub_work,
                       state=sub_state,
                       params=dict(getattr(ctx, "params", None) or {}), emit=lambda **kw: None)
    sub.force = set()
    _dereverb.run(sub, None)
    _pitch.run(sub, None)
    _convert.run(sub, None)
    cv2 = sub_work / "cover.wav"
    if not (cv2.exists() and cv2.stat().st_size > 1000):
        raise RuntimeError("duet2: 第二轨换声没有产出 cover.wav")
    ctx.state["duet_cover2_path"] = str(cv2)
    ctx.state["duet_second_key"] = int(sub.state.get("key") or 0)
    # 2026-01-01：第二轨修音页的基准 plan 需要知道它当时是否已被整首移调（keep_edit 里除回 2^(-k/12)）
    ctx.state["duet_second_transposed"] = bool(sub.state.get("f0_transposed"))
    ctx.state["duet_second_conv"] = sub.state.get("conv_info") or {}
    ctx.state["back_path"] = cv2
    return {"duet_cover2": str(cv2)}
