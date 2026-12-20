# -*- coding: utf-8 -*-
"""Stage: karaoke — 拆主唱/和声，含质检回退整轨人声。"""
from __future__ import annotations

import shutil
from pathlib import Path

import librosa
import numpy as np

from .common import lazy_prepare, step_cached


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    cfg = ctx.cfg
    work = ctx.work
    voc_path = Path(ctx.state.get("voc_path") or (work / "vocals.wav"))
    if not voc_path.exists():
        raise RuntimeError("karaoke: 找不到 vocals")
    lead_path = work / "lead.wav"
    back_path = work / "back.wav"
    ctx.state["lead_path"] = lead_path
    ctx.state["back_path"] = back_path

    if cfg.get("karaoke"):
        def _karaoke() -> None:
            kmodel = cfg["karaoke"]
            if kmodel.get("engine") == "uvr6":
                done = p.uvr6(cfg, kmodel, voc_path, work / "kar")
                lead, back = p.uvr6_karaoke_pick(done)
                shutil.copy(lead, lead_path)
                shutil.copy(back, back_path)
            else:
                done = p.msst(cfg, kmodel, voc_path, work / "kar", extract_instrumental=True)
                shutil.copy(p.pick(done, "instrumental", "other"), back_path)
                shutil.copy(p.pick(done, "vocals"), lead_path)
        def _karaoke_fresh() -> None:
            _karaoke()
            # 2026-12-20：重新拆主唱会产出新的 back.wav（原声和声），旧的未移调副本作废（mix 里 sync_back_key 用它还原）
            (work / "back_orig.wav").unlink(missing_ok=True)

        res = step_cached(ctx, "karaoke", lead_path, _karaoke_fresh)
        if back_path.exists() and voc_path.exists() and lead_path.exists():
            try:
                def _frame_db(path: Path) -> np.ndarray:
                    x = librosa.load(str(path), sr=16000, mono=True)[0]
                    w = 8000
                    n = len(x) // w
                    if n < 1:
                        return np.zeros(0)
                    r = np.sqrt((x[:n * w].reshape(n, w) ** 2).mean(axis=1))
                    return 20.0 * np.log10(r + 1e-9)
                db_l, db_b = _frame_db(lead_path), _frame_db(back_path)
                nfr = min(len(db_l), len(db_b))
                if nfr:
                    # 2026-12-20 修复：原条件「back 比 lead 大 6dB 且 >-35dB 的帧 >3%」会把「和声/伴唱比主唱响」的时段误判成把主唱分到了 back，
                    # 于是整轨人声（含伴唱）顶替了干声（张靓颖《You Are My Sunshine》bad 4.4%>3% 被回退，哥哥听到干声里都是伴唱）。
                    # 现在只在「主唱明显缺席（lead < -35dB）且 back 正常响、比 lead 大 18dB 以上」的帧才算 bad，仍需 >3% 才回退。
                    bad = (db_b[:nfr] > -35.0) & (db_b[:nfr] > db_l[:nfr] + 18.0) & (db_l[:nfr] < -35.0)
                    frac = float(bad.mean())
                    if frac > 0.03:
                        shutil.copy(voc_path, lead_path)
                        back_path.unlink(missing_ok=True)
                        (work / "back_orig.wav").unlink(missing_ok=True)
                        ctx.emit(step="karaoke", state="log",
                                 message="拆主唱把原唱主唱/延迟叠唱分到了 back（%.1f%% 时段），改用整轨人声做干声并丢弃 back" % (frac * 100))
            except Exception as err:
                ctx.emit(step="karaoke", state="log", message="拆主唱质检失败，继续按原结果：" + str(err)[-160:])
    else:
        shutil.copy(voc_path, lead_path)
        res = {"cached": False}
    res["lead_path"] = str(lead_path)
    res["back_path"] = str(back_path) if back_path.exists() else None
    return res
