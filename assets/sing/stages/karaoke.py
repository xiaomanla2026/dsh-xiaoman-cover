# -*- coding: utf-8 -*-
"""Stage: karaoke — 拆主唱/和声，含质检回退整轨人声。"""
from __future__ import annotations

import shutil
from pathlib import Path

import librosa
import numpy as np

import json

from .common import lazy_prepare, step_cached


def _multi_singer_warning(frac) -> dict:
    """2026-12-23 Batch 52：拆主唱质检失败（主唱被划进伴唱/伴奏轨）时的多人/双人合唱警告。"""
    if frac is None:
        msg = "检测到这首歌可能是多人/双人合唱或副歌叠唱较多（拆主唱没有分干净，回退成了整轨人声），换声后可能发糊、发乱。建议换一首独唱歌曲；或去「模型」页下载其他的拆主唱模型自己试。"
    else:
        msg = ("检测到这首歌可能是多人/双人合唱或副歌叠唱较多：拆主唱有 %.1f%% 的时段没分干净（主唱被分到了伴唱/伴奏轨），"
               "已回退成整轨人声，换声后可能发糊、发乱。建议换一首独唱歌曲；或去「模型」页下载其他的拆主唱模型自己试。") % (frac * 100.0)
    return {"detected": True, "kind": "multi-singer", "badFrac": (round(float(frac) * 100.0, 2) if frac is not None else None), "message": msg,
            "advice": ["换一首独唱歌曲", "去「模型」页下载其他的拆主唱模型自己试"]}


def run(ctx, spec=None) -> dict:
    p = lazy_prepare()
    cfg = ctx.cfg
    work = ctx.work
    voc_path = Path(ctx.state.get("voc_path") or (work / "vocals.wav"))
    if not voc_path.exists():
        raise RuntimeError("karaoke: 找不到 vocals")
    lead_path = work / "lead.wav"
    back_path = work / "back.wav"
    warn_path = work / "karaoke_warning.json"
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
                # 2026-12-22 Batch 23：2-stem karaoke 模型（如 mel_band_roformer_karaoke_becruily：Vocals + Instrumental=伴唱/和声）
                # 不能传 --extract_instrumental：MSST inference.py 会执行 waveforms_orig['instrumental'] = mix − vocals，
                # 把模型自己的 Instrumental（和声）轨覆盖成相减残差（极轻，伴唱几乎听不见）。只有单轨模型（只声明主唱，如 frazer karaoke）
                # 才让 MSST 用相减补出 instrumental。这里读模型 config 的 instruments 数判断。
                n_stems = 1
                try:
                    import yaml
                    _cfgobj = yaml.unsafe_load(open(str(kmodel.get("config") or ""), encoding="utf-8")) or {}
                    # 2026-12-23 Batch 46（P1-10）：对齐 MSST 的 prefer_target_instrument —— 只要 config 指定了 target_instrument，
                    # 推理实际只写那一轨（哪怕 instruments 列了 2 个）。之前只看 instruments 数量，导致 kara-aufr33-viperx / sep-kar-gabox / kara-kim-mel 等
                    # mel_band_roformer + target_instrument=Vocals 的模型不传 --extract_instrumental → 只有 Vocals.wav → 报缺 instrumental。
                    _inf = _cfgobj.get("inference") or {}
                    _trn = _cfgobj.get("training") or {}
                    _target = _inf.get("target_instrument") or _trn.get("target_instrument")
                    _ins = (_inf.get("instruments") or _trn.get("instruments") or [])
                    if isinstance(_target, str) and _target.strip():
                        n_stems = 1
                    elif _ins:
                        n_stems = len(_ins)
                except Exception as _e:
                    print("[karaoke] 读模型 config 失败（按旧行为补 instrumental）：" + str(_e)[:120], flush=True)
                # 2026-12-23 Batch 42：frazer 拆主唱是 bs_roformer 模型，虽然 config 里 instruments 写了 [Vocals, Instrumental]（2 个），
                # 但 MSST 的 bs_roformer 推理默认只写 Vocals.wav；不开 --extract_instrumental 就没有伴唱轨 →
                # karaoke 失败「kar 里没有 ('instrumental','other'): ['Vocals.wav']」（哥哥试 kara-frazer 时踩到）。
                # 2026-12-23 Batch 46：只有「有效输出轨 < 2」时才让 MSST 相减补 instrumental（不再按 bs_roformer 一刀切：
                # 自定义 bs_roformer 双轨直出模型不该被覆盖成交互残差）。frazer target_instrument=Vocals → n_stems=1 → 开启；becruily target null → 2 → 关闭。
                _extract = (n_stems < 2)
                done = p.msst(cfg, kmodel, voc_path, work / "kar", extract_instrumental=_extract)
                shutil.copy(p.pick(done, "instrumental", "other", "instrumental_from_model", "accompaniment", "inst", "backing", "back"), back_path)
                shutil.copy(p.pick(done, "vocals", "vocal", "lead", "vocals_from_model", "voice"), lead_path)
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
                    # 2026-12-29：lead 完全静音（<= -80dB）的帧是「纯和声/二胡段，本来没有主唱」，不算坏帧——
                    # 否则《木兰星》170–185.5s 的伴唱和声段（拆主唱正确地把 lead 分空）会被当成主唱丢失而误回退整轨。
                    # 只有 lead 还有残留（-80~-35dB）、且 back 比 lead 大 18dB 以上的帧才计坏帧。
                    bad = (db_b[:nfr] > -35.0) & (db_b[:nfr] > db_l[:nfr] + 18.0) & (db_l[:nfr] < -35.0) & (db_l[:nfr] > -80.0)
                    frac = float(bad.mean())
                    if frac > 0.03:
                        shutil.copy(voc_path, lead_path)
                        back_path.unlink(missing_ok=True)
                        (work / "back_orig.wav").unlink(missing_ok=True)
                        warn = _multi_singer_warning(frac)
                        warn_path.write_text(json.dumps(warn, ensure_ascii=False), encoding="utf-8")
                        ctx.state["karaoke_warning"] = warn
                        ctx.emit(step="karaoke", state="warning", reason=warn["message"])
                    else:
                        warn_path.unlink(missing_ok=True)
                        ctx.state.pop("karaoke_warning", None)
            except Exception as err:
                ctx.emit(step="karaoke", state="log", message="拆主唱质检失败，继续按原结果：" + str(err)[-160:])
    else:
        shutil.copy(voc_path, lead_path)
        res = {"cached": False}
    # 2026-12-23 Batch 52：缓存重跑（--from convert 等）或旧歌 work 里没有 back.wav、lead=vocals 拷贝时，补回/推断多人合唱警告。
    if "karaoke_warning" not in ctx.state and cfg.get("karaoke"):
        if warn_path.exists():
            try:
                _w = json.loads(warn_path.read_text(encoding="utf-8"))
                if isinstance(_w, dict) and _w.get("detected"):
                    ctx.state["karaoke_warning"] = _w
                    ctx.emit(step="karaoke", state="warning", reason=_w.get("message") or "")
            except Exception:
                pass
        elif not back_path.exists() and lead_path.exists() and voc_path.exists() and lead_path.stat().st_size == voc_path.stat().st_size:
            _w = _multi_singer_warning(None)
            try:
                warn_path.write_text(json.dumps(_w, ensure_ascii=False), encoding="utf-8")
            except Exception:
                pass
            ctx.state["karaoke_warning"] = _w
            ctx.emit(step="karaoke", state="warning", reason=_w["message"])
    res["lead_path"] = str(lead_path)
    res["back_path"] = str(back_path) if back_path.exists() else None
    return res
