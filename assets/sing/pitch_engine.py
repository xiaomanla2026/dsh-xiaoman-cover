# -*- coding: utf-8 -*-
"""独立修音引擎（pitch_engine）CLI。

子命令：
  params-schema  输出默认参数与结构
  analyze        从 raw F0 (.npy) 或干声音频 (.flac/.wav) 得到 10ms raw F0
  auto           raw F0 (+ 可选能量/CREPE hints) + 参数 -> 目标 F0 + JSON 报告
  apply-ops      raw F0 + auto plan + 手动修音 ops -> 最终 F0

设计约定：F0 为 10ms/帧（100fps），0 表示无声；核心算法不依赖换声桥；
只有 analyze --audio 的测量 adapter 当前复用桥的 /f0（可用 --f0 完全离线）。
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import os
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import auto_pitch
import auto_tune

FPS = 100.0

# 2026-12-22：她的沙哑率表（Praat HNR<10 dB 的帧占比；与前端 src/pitch.ts 的 HOARSE 表逐项相同）。索引 0 = MIDI 42 (F#2)，每半音一格。
# 干净音域 A#3–E5（MIDI 58–76，≤0.10）；F5 起明显沙（0.28），G5 以上会破（0.83+）。
_HOARSE_FROM = 42
_HOARSE = [.68, .73, .68, .74, .57, .56, .39, .34, .24, .19, .24, .14, .16, .14, .14, .17, .10, .08, .07, .08, .05, .05,
           .05, .05, .04, .04, .04, .05, .03, .03, .04, .03, .04, .07, .06, .28, .56, .83, .97, .98, 1.0, .99, 1.0, 1.0]
_HOARSE_ARR = np.asarray(_HOARSE, dtype=np.float64)


def _hoarse_arr(midi: np.ndarray) -> np.ndarray:
    """按半音四舍五入（同 JS Math.round：.5 向上）查沙哑率表；超出表范围夹到两端。"""
    idx = np.clip(np.floor(midi + 0.5).astype(np.int64) - _HOARSE_FROM, 0, len(_HOARSE) - 1)
    return _HOARSE_ARR[idx]


def repair_deep_dips(f0: np.ndarray, *, min_drop: float = 5.0, min_frames: int = 6, max_frames: int = 45,
                     max_side_diff: float = 4.0, side_win: int = 30, gap: int = 6,
                     dry: np.ndarray | None = None, sr: int = 16000, max_weak_rms: float = 0.08,
                     gap_near: int = 12, near_margin: float = 0.25) -> tuple[np.ndarray, list[dict]]:
    """2026-12-22 Batch 25：短促深滑坑修复。只处理孤立、短促（0.06–0.45 s）、比两侧紧邻音高低 ≥5 半音、随后回到原音高附近
    （两侧中位差 ≤4 半音）的 U 型坑：用两侧音高的线性坡填平。不碰长低音/收尾下滑/真实转调（两侧差大）。
    例：《爱就爱》281.15–281.38 s（「部」尾→「我」起）从 midi 65 掉到 56.9 再回 68.5，old rules 都没抓到。"""
    raw = np.asarray(f0, dtype=np.float64)
    out = raw.copy()
    n = len(raw)
    dry_rms = None
    if dry is not None:
        hop = max(1, int(round(sr / 100.0)))
        y = np.asarray(dry, dtype=np.float32)
        rr = np.zeros(n, dtype=np.float64)
        for k in range(n):
            c = k * hop
            seg = y[max(0, c - hop):min(len(y), c + hop)]
            if seg.size:
                rr[k] = float(np.sqrt(np.mean(seg.astype(np.float64) ** 2)))
        dry_rms = rr
    valid = raw > 0
    midi = np.where(valid, 69.0 + 12.0 * np.log2(np.where(valid, raw, 1.0) / 440.0), np.nan)
    low = np.zeros(n, dtype=bool)
    near = np.zeros(n, dtype=bool)
    done = np.zeros(n, dtype=bool)
    for i in range(n):
        if not valid[i]:
            continue
        # 2026-12-30：「我」字尾这类 U 型深坑（392→236→392 Hz，坑长 0.3 s）用 ±0.3 s 的中位会被坑本身污染
        # （左窗一半落在坑里 → 左中位跟着变低 → 判不出 low）。逐帧判定改用 ±0.6 s 宽窗的 65 分位（代表窗内非坑的基线音高），
        # 只要求比左右基线都低 >= min_drop；「两侧音高一致（不是真转调/收尾下滑）」仍由段级的 ±0.3 s 中位且差 <=4 半音把关。
        lw = midi[max(0, i - side_win * 2):i]
        rw = midi[i + 1:i + 1 + side_win * 2]
        lw = lw[np.isfinite(lw)]; rw = rw[np.isfinite(rw)]
        if len(lw) < 12 or len(rw) < 12:
            continue
        lm = float(np.percentile(lw, 65)); rm = float(np.percentile(rw, 65))
        d = min(lm, rm) - midi[i]
        if d > min_drop:
            low[i] = True
        # 2026-12-31：《因为爱情》3:25「我」长坑里，中间十几帧只比阈值高 0.2 半音，
        # 被切成两段（各不够 min_frames 或侧窗被坑污染）→ 整段漏修。记下「贴阈值」帧，
        # 只用来把相邻两截 low 中间的窄缝接上（不降低 min_drop，不碰真滑音）。
        if d > min_drop - near_margin:
            near[i] = True
    fixes = []
    i = 0
    while i < n:
        if not low[i]:
            i += 1
            continue
        a = i
        b = i
        j = i + 1
        while j < n:
            if low[j]:
                b = j
                j += 1
                continue
            # 2026-12-30：两截 low 中间隔了几帧「回升中间值」时合并成一段（gap 帧内），一次性填平；
            # 否则 206.56–206.62 与 206.69–206.80 会被拆成两截分别修，中间留下 348 Hz 的小凹。
            k = j
            while k < n and not low[k] and (k - j) < gap:
                k += 1
            if k < n and low[k] and (k - a + 1) <= max_frames:
                b = k
                j = k + 1
                continue
            # 窄缝（全是贴阈值帧、宽度 < gap_near）桥接：把被中间「刚过线」帧切开的 low 连成一段
            k = j
            while k < n and not low[k] and (k - j) < gap_near and near[k]:
                k += 1
            if k < n and low[k] and (k - j) < gap_near and (k - a + 1) <= max_frames:
                b = k
                j = k + 1
                continue
            break
        i = b + 1
        if not (min_frames <= (b - a + 1) <= max_frames):
            continue
        lw = midi[max(0, a - side_win):a]; lw = lw[np.isfinite(lw)]
        rw = midi[b + 1:b + 1 + side_win]; rw = rw[np.isfinite(rw)]
        if len(lw) < 6 or len(rw) < 6:
            continue
        lm = float(np.median(lw)); rm = float(np.median(rw))
        if abs(lm - rm) > max_side_diff:
            continue
        # 2026-12-22 Batch 26：把区间向两侧扩展到「回到基线（min(lm,rm)−1 半音）」为止——下掉段与回升段都要包进来，
        # 否则回升段（如《爱就爱》281.34–281.38 s raw 60–63）留在外面，修音后 plan 仍是 W 形（降-升-再降-再升）。
        floor_m = min(lm, rm) - 1.0
        while a > 0 and valid[a - 1] and not done[a - 1] and midi[a - 1] < floor_m and (b - a + 2) <= max_frames:
            a -= 1
        while b + 1 < n and valid[b + 1] and not done[b + 1] and midi[b + 1] < floor_m and (b - a + 2) <= max_frames:
            b += 1
        lw = midi[max(0, a - side_win):a]; lw = lw[np.isfinite(lw)]
        rw = midi[b + 1:b + 1 + side_win]; rw = rw[np.isfinite(rw)]
        if len(lw) < 6 or len(rw) < 6:
            continue
        lm = float(np.median(lw)); rm = float(np.median(rw))
        lowm = float(np.nanmin(midi[a:b + 1])); drop = min(lm, rm) - lowm
        if abs(lm - rm) > max_side_diff or drop < min_drop:
            continue
        if dry_rms is not None:
            # 2026-12-30：只修「弱音/气声里的假坑」。干声能量充足的真低音（如 126.88–127.19 s 处 294 Hz 的短低音）
            # 是真唱，不能填平 → 段内干声中位 RMS 超过阈值就跳过。
            ev = dry_rms[a:b + 1]
            if ev.size and float(np.median(ev)) > max_weak_rms:
                continue
        lh = 440.0 * 2.0 ** ((lm - 69.0) / 12.0); rh = 440.0 * 2.0 ** ((rm - 69.0) / 12.0)
        seg = np.linspace(lh, rh, b - a + 1)
        out[a:b + 1] = seg
        low[a:b + 1] = False  # 2026-12-30：同一段不要被后续帧的 low 判定二次修补（之前 206.55–206.80 被修了两遍）
        done[a:b + 1] = True
        for k in range(min(3, (b - a) // 4)):
            w = (k + 1) / 4.0
            if raw[a + k] > 0: out[a + k] = raw[a + k] * (1 - w) + seg[k] * w
            if raw[b - k] > 0: out[b - k] = raw[b - k] * (1 - w) + seg[-1 - k] * w
        fixes.append({"a": int(a), "b": int(b), "lowMidi": round(lowm, 2), "leftMidi": round(lm, 2), "rightMidi": round(rm, 2),
                      "dropSemitones": round(float(drop), 2), "sec": round(a / 100.0, 2)})
    return out, fixes


def _pyin_probe(y, sr, a, b, pad_frames: int = 35, fmin: float = 65.0, fmax: float = 900.0):
    """2026-12-30：对 raw 帧区间 [a, b) 在干声上用另一种提取器（pyin）独立复测，
    返回 (有声帧中位 Hz, 有声帧数, 期望帧数)；没有干声或区间太短返回 (None, 0, 0)。"""
    import librosa
    hop = int(round(sr / 100.0))
    s = max(0, int(round((a - pad_frames) / 100.0 * sr)))
    e = min(len(y), int(round((b + pad_frames) / 100.0 * sr)))
    seg = np.asarray(y[s:e], dtype=np.float32)
    if len(seg) < 2048 + hop:
        return None, 0, 0
    f0, _vf, _vp = librosa.pyin(seg, fmin=fmin, fmax=fmax, sr=sr, frame_length=2048, hop_length=hop)
    ka = max(0, int(round((a / 100.0 * sr - s) / hop)))
    kb = min(len(f0), int(round((b / 100.0 * sr - s) / hop)))
    if kb <= ka:
        return None, 0, 0
    v = f0[ka:kb]
    v = v[np.isfinite(v)]
    return (float(np.median(v)) if len(v) else None), int(len(v)), int(kb - ka)


def repair_octave_halves(f0: np.ndarray, *, dry: np.ndarray | None = None, sr: int = 16000,
                         side_win: int = 30, gap: int = 8, pct: float = 75.0,
                         min_drop: float = 7.5, max_drop: float = 15.5, neighbor_diff: float = 6.0,
                         margin: float = 4.5, min_frames: int = 3, max_frames: int = 110,
                         ratio_lo: float = 1.7, ratio_hi: float = 2.4,
                         min_voiced_frac: float = 0.5, min_voiced: int = 3):
    """2026-12-30 防八度误判：对唱/合唱时女声干声里混进男声低八度，F0 提取会把高音（如《因为爱情》
    2:16 的「爱」A4≈440Hz）误判成半频（A3≈220Hz）。只用上下文规则会把真低音也误抬（实测 205.56–205.80s
    女声真低音 260Hz、pyin 也 226Hz），所以每段都用另一种提取器 pyin 在干声上独立复测：
      1) 候选：连续 voiced 段（3–110 帧 ≈0.03–1.1s），两侧各 30 帧、避开近邻 8 帧，取 75 分位音高（抗低段污染），
         左右相差 ≤6 半音，且该段中位比两侧低 7.5–15.5 半音、抬一个八度后落在上下文 ±4.5 半音内；
      2) 复核：pyin 在该段 ≥一半帧有声且中位 / 段中位 ∈ [1.7, 2.4]（明确高一倍）→ 判为掉八度，段内 F0 ×2；
         其余（pyin 说没高、气声/无声、帧数不够）一律不动，记进 skipped 交给 deepDip 等原有修复。
    返回 (修复后 f0, 修复记录 fixes, 未通过复核的记录 skipped)。"""
    raw = np.asarray(f0, dtype=np.float64)
    out = raw.copy()
    n = len(raw)
    fixes: list[dict] = []
    skipped: list[dict] = []
    if n == 0:
        return out, fixes, skipped
    valid = raw > 0
    midi = np.where(valid, 69.0 + 12.0 * np.log2(np.where(valid, np.maximum(raw, 1e-9), 1.0) / 440.0), np.nan)
    h = np.full(n, np.nan)
    for i in range(n):
        if not valid[i]:
            continue
        lw = midi[max(0, i - side_win):max(0, i - gap)]
        rw = midi[i + gap:min(n, i + gap + side_win)]
        lw = lw[np.isfinite(lw)]
        rw = rw[np.isfinite(rw)]
        if len(lw) < 6 or len(rw) < 6:
            continue
        lp = float(np.percentile(lw, pct))
        rp = float(np.percentile(rw, pct))
        if abs(lp - rp) > neighbor_diff:
            continue
        h[i] = 0.5 * (lp + rp)
    low = valid & np.isfinite(h) & (h - midi >= min_drop) & (h - midi <= max_drop)
    i = 0
    while i < n:
        if not low[i]:
            i += 1
            continue
        a = i
        while i < n and low[i]:
            i += 1
        b = i
        if b - a < min_frames or b - a > max_frames:
            continue
        seg = raw[a:b]
        m = float(np.median(midi[a:b]))
        mhz = float(np.median(seg))
        hh = float(np.nanmedian(h[a:b]))
        if abs((m + 12.0) - hh) > margin:
            continue
        info = {"a": int(a), "b": int(b), "fromMidi": round(m, 2), "ctxMidi": round(hh, 2),
                "fromHz": round(mhz, 1), "dropSemitones": round(hh - m, 2)}
        if dry is None or len(dry) == 0:
            skipped.append({**info, "why": "没有干声可复测"})
            continue
        try:
            pv, nv, ne = _pyin_probe(dry, sr, a, b)
        except Exception as err:
            skipped.append({**info, "why": "pyin 复测失败:" + str(err)[:60]})
            continue
        need = max(min_voiced, int(math.ceil(min_voiced_frac * ne)))
        if pv is None or ne <= 0 or nv < need:
            skipped.append({**info, "why": f"pyin 有声帧太少 {nv}/{ne}"})
            continue
        ratio = pv / max(mhz, 1e-9)
        info["pyinHz"] = round(pv, 1)
        info["pyinVoiced"] = nv
        info["ratio"] = round(ratio, 2)
        if not (ratio_lo <= ratio <= ratio_hi):
            skipped.append({**info, "why": f"pyin 不支持升八度（比 {ratio:.2f}）"})
            continue
        out[a:b] = seg * 2.0
        fixes.append({**info, "toMidi": round(m + 12.0, 2)})
    return out, fixes, skipped



def repair_short_octave_dips(f0: np.ndarray, *, dry: np.ndarray | None = None, sr: int = 16000,
                             side_win: int = 30, gap: int = 8, pct: float = 75.0,
                             min_drop: float = 4.0, max_drop: float = 15.5,
                             min_frames: int = 1, max_frames: int = 10) -> tuple[np.ndarray, list[dict]]:
    """2026-12-31：短/过渡型的半频碎裂段（1–10 帧）抢救。

    repair_octave_halves 只认「整段正好半频」且 >=3 帧的连续段；《因为爱情》2:16「爱着」
    的 raw 在正确高音里夹了 1–3 帧半频/过渡值（只比周围低 4–8 半音，不够 7.5 半音门槛），
    修完长段后上下文干净了，再用干声 pyin 复测：只在 pyin 明确落在高音上下文（+-3.5 半音）
    且明显高于 raw（>=1.25x）时，才把这几帧填成 pyin 值。3:25「我」pyin 也测到低音（比 0.87），
    不会被动；真正的下滑/转音 pyin 跟着 raw 走，也不会被动。
    """
    raw = np.asarray(f0, dtype=np.float64)
    out = raw.copy()
    n = len(raw)
    valid = raw > 0
    md = np.where(valid, 69.0 + 12.0 * np.log2(np.where(valid, np.maximum(raw, 1e-9), 1.0) / 440.0), np.nan)
    h = np.full(n, np.nan)
    for i in range(n):
        if not valid[i]:
            continue
        lw = md[max(0, i - side_win):max(0, i - gap)]
        rw = md[i + gap:min(n, i + gap + side_win)]
        lw = lw[np.isfinite(lw)]
        rw = rw[np.isfinite(rw)]
        if len(lw) < 6 or len(rw) < 6:
            continue
        lp = float(np.percentile(lw, pct))
        rp = float(np.percentile(rw, pct))
        if abs(lp - rp) > 6.0:
            continue
        h[i] = 0.5 * (lp + rp)
    low = valid & np.isfinite(h) & (h - md >= min_drop) & (h - md <= max_drop)
    fixes: list[dict] = []
    if dry is None or len(dry) == 0:
        return out, fixes
    i = 0
    while i < n:
        if not low[i]:
            i += 1
            continue
        a = i
        while i < n and low[i]:
            i += 1
        b = i
        if b - a < min_frames or b - a > max_frames:
            continue
        hh = float(np.nanmedian(h[a:b]))
        mhz = float(np.median(raw[a:b]))
        if not (hh > 0):
            continue
        try:
            pv, nv, ne = _pyin_probe(dry, sr, a, b)
        except Exception:
            continue
        need = max(1, min(3, int(math.ceil(0.5 * ne))))
        if pv is None or ne <= 0 or nv < need:
            continue
        pvm = 69.0 + 12.0 * math.log2(max(pv, 1e-9) / 440.0)
        if abs(pvm - hh) > 3.5:
            continue
        if pv < mhz * 1.25:
            continue
        out[a:b] = pv
        fixes.append({"a": int(a), "b": int(b), "fromHz": round(mhz, 1), "pyinHz": round(pv, 1),
                      "ctxMidi": round(hh, 2), "toMidi": round(pvm, 2)})
    return out, fixes


def repair_short_down_spikes(f0: np.ndarray, *, max_frames: int = 3, down: float = 3.0,
                             endpoint_tol: float = 1.8) -> tuple[np.ndarray, list[dict]]:
    """2026-12-31：极短（1–3 帧）的深下陷尖刺，只看紧挨着的两端，不用局部中位基线。

    《因为爱情》3:25「我」起音处 205.41–205.43 raw 掉到 319/223/285 Hz、两侧 430/450 Hz；
    原来的 repair_f0_glitches 用 +-0.25 s 中位基线，而这句在往上滑（340→445 Hz），
    高音平台本身也离中位 >1.2 半音 → 被并成一大段超过 3 帧而拒修。这里要求：两端有声且相差
    <=1.8 半音、中间每一帧都比两端都低 >=3 半音、总长 <=3 帧 → 按两端线性桥接（midi 域）。
    """
    raw = np.asarray(f0, dtype=np.float64)
    out = raw.copy()
    n = len(raw)
    fixes: list[dict] = []
    if n < 5:
        return out, fixes
    m = np.where(raw > 0, 69.0 + 12.0 * np.log2(np.maximum(raw, 1e-9) / 440.0), np.nan)
    i = 1
    while i < n - 1:
        if not (raw[i] > 0 and raw[i - 1] > 0):
            i += 1
            continue
        fixed = False
        for L in range(1, max_frames + 1):
            j = i + L
            if j >= n or not (raw[j] > 0):
                break
            left = m[i - 1]
            right = m[j]
            if not (np.isfinite(left) and np.isfinite(right)):
                break
            if abs(left - right) > endpoint_tol:
                continue
            seg = m[i:j]
            if not (np.all(np.isfinite(seg)) and np.all(seg < min(left, right) - down)):
                continue
            new = np.linspace(left, right, L + 2)[1:-1]
            out[i:j] = 440.0 * 2.0 ** ((new - 69.0) / 12.0)
            m[i:j] = new
            fixes.append({"a": int(i), "b": int(j), "frames": int(L),
                          "fromMidiMin": round(float(np.nanmin(seg)), 2),
                          "fromMidiMax": round(float(np.nanmax(seg)), 2),
                          "toMidi": round(float(np.median(new)), 2)})
            i = j
            fixed = True
            break
        if not fixed:
            i += 1
    return out, fixes

def _voice_range_profile() -> dict | None:
    """2026-12-22 Batch 20：按当前声音模型读舒适音域档案（settings.voice → voices/<voice>/voice.json 的 range）。
    不再写死成小满的音域/沙哑表；没有档案的声音模型（用户自己训练/导入的）不自动移调（保持原调）。"""
    try:
        import json as _json, os as _os
        home = _os.environ.get("XIAOMAN_SING_HOME") or _os.environ.get("DSH_SING_HOME") or _os.path.expanduser("~/.dsh/dsh-xiaoman-cover")
        st = _json.load(open(_os.path.join(home, "settings.json"), encoding="utf-8"))
        vid = str(st.get("voice") or "").strip()
        if not vid:
            return None
        vj = _json.load(open(_os.path.join(home, "voices", vid, "voice.json"), encoding="utf-8"))
        rg = vj.get("range")
        if isinstance(rg, dict) and rg.get("lowMidi") is not None and rg.get("highMidi") is not None:
            rg = dict(rg)
            rg["_voice"] = vid
            return rg
    except Exception:
        return None
    return None


_DEFAULT_PARAMS = {
    "version": 1,
    "tuning": {
        # 2026-12-23 Batch 52：默认改「轻修」——按哥哥听感：强度 0.6→0.2、最大修正 100→30 音分、容差保持 10、保留颤音开；
        # 不默认自动移调（range.autoShift maxUp/maxDown=0）；音色优先，修音页里仍可手动调强/调参数。
        "toleranceCents": 10.0,
        "maxCorrectionCents": 30.0,
        "strength": 0.2,
        "retuneMs": 40.0,
        "transitionMs": 60.0,
        "preserveVibrato": True,
    },
    "repairs": {
        "glitchRepair": True,
        # 2026-12-22 Batch 20：这两条启发式修复在《伴你月落星沉》把正确的低音段改错（37–39 s 极端下滑被插值成坡、123.8 s 低音被抬 9.85 半音）
        # → 默认关；需要时可由 params.repairs 显式打开。
        "octaveDip": False,
        # 2026-12-30 防八度误判：短段掉到半频（比上下文低约一个八度）且干声 pyin 复测确认高一倍 → 段内 F0 ×2。
        # 与 octaveDip 区别：不靠插值猜，用独立提取器复核（真低音/气声不会被误抬），默认开。
        "octaveHalf": True,
        "quietLow": True,
        "extremeGlide": False,
        "fastRebound": True,
        "crepeFallback": True,
        "keepRawHighNotes": True,
        # 2026-12-22 Batch 25：短促深滑坑修复（《爱就爱》281.15–281.38 s 掉 8 个半音再回位）
        "deepDip": True,
    },
    "key": {
        "mode": "auto",
        "root": None,
        "scale": None,
        "timeline": None,
    },
    # 2026-12-19: 自动音域处理（默认 65Hz–C6(1046.5Hz) 硬边界；保留已验证的 B5 高音不折叠；超范围个别音符局部八度折叠，整段超范围才整首移）
    "range": {
        "enabled": True,
        "minHz": 65.0,
        "maxHz": 1046.5,
        "maxLocalNotes": 6,
        "maxLocalShare": 0.15,
        # 2026-12-22 Batch 21（哥哥）：原调好听、+3 偏尖；自动定调「尽量不要移调，除非实在唱不了才移」；别的/用户声音模型不自动移调。
        # 只有带实测沙哑率表的声音档案（小满）参与：原调平均沙哑率 ≤ okHoarsePct(15%) → 能唱，保持原调；
        # 超过才在 [−maxDown, +maxUp] 里找移调量，且改善 ≥ minGainPct（8 个百分点）才移。
        # 2026-12-23 Batch 52：默认不自动移调（maxUp/maxDown 0）——原调好听，音色/自然度优先；需要时修音页手动调大上限。
        "autoShift": {"enabled": True, "maxUp": 0, "maxDown": 0, "minGainPct": 8.0, "okHoarsePct": 15.0, "okOutOfRangePct": 15.0},
    },
    # 2026-12-19: 风险自检——改动过多/平均修正过大说明可能估错调，自动降级为只做八度/滑音等修复、不做调性拉音
    "safety": {
        "maxCorrectedShare": 0.85,
        "maxMeanAbsCorrectionCents": 35.0,
    },
    # 2026-12-19: 保形轻度平滑——保留真实滑音走向与幅度，只去掉逐帧抖动/放缓最陡斜率，帮助换声模型自然发音
    "contour": {
        "enabled": True,
        "strength": 0.8,
        "sigmaFrames": 2.5,
    },
}


def default_params() -> dict:
    return copy.deepcopy(_DEFAULT_PARAMS)


def _num(v, name: str, *, minimum: float | None = None, maximum: float | None = None) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ValueError(f"{name} 必须是数字")
    x = float(v)
    if not math.isfinite(x):
        raise ValueError(f"{name} 必须是有限数字")
    if minimum is not None and x < minimum:
        raise ValueError(f"{name} 不能小于 {minimum}")
    if maximum is not None and x > maximum:
        raise ValueError(f"{name} 不能大于 {maximum}")
    return x


def _bool(v, name: str) -> bool:
    if not isinstance(v, bool):
        raise ValueError(f"{name} 必须是 true/false")
    return v


def merge_params(overrides: dict | None) -> dict:
    """深合并调用方参数到默认值并校验；不修改全局默认。"""
    out = default_params()
    if overrides is None:
        return out
    if not isinstance(overrides, dict):
        raise ValueError("params 必须是 JSON 对象")
    if "version" in overrides and overrides["version"] != 1:
        raise ValueError("params.version 目前只支持 1")
    t = overrides.get("tuning")
    if t is not None:
        if not isinstance(t, dict):
            raise ValueError("params.tuning 必须是对象")
        for k in ("toleranceCents", "maxCorrectionCents", "strength", "retuneMs", "transitionMs"):
            if k in t:
                if k == "strength":
                    out["tuning"][k] = _num(t[k], "tuning." + k, minimum=0.0, maximum=1.0)
                else:
                    out["tuning"][k] = _num(t[k], "tuning." + k, minimum=0.0)
        if "preserveVibrato" in t:
            out["tuning"]["preserveVibrato"] = _bool(t["preserveVibrato"], "tuning.preserveVibrato")
        if "outOfRange" in t:
            if t["outOfRange"] not in ("keep", "snap"):
                raise ValueError("tuning.outOfRange 只能是 keep/snap")
            out["tuning"]["outOfRange"] = t["outOfRange"]
    r = overrides.get("repairs")
    if r is not None:
        if not isinstance(r, dict):
            raise ValueError("params.repairs 必须是对象")
        for k in list(out["repairs"]):
            if k in r:
                out["repairs"][k] = _bool(r[k], "repairs." + k)
    k = overrides.get("key")
    if k is not None:
        if not isinstance(k, dict):
            raise ValueError("params.key 必须是对象")
        if "mode" in k:
            if k["mode"] not in ("auto", "manual"):
                raise ValueError("key.mode 只能是 auto/manual")
            out["key"]["mode"] = k["mode"]
        if k.get("root") is not None:
            root = int(_num(k["root"], "key.root", minimum=0, maximum=11))
            out["key"]["root"] = root
        if k.get("scale") is not None:
            if k["scale"] not in auto_tune.SCALE_DEGREES:
                raise ValueError("key.scale 只能是 " + "/".join(auto_tune.SCALE_DEGREES))
            out["key"]["scale"] = k["scale"]
        if k.get("timeline") is not None:
            if not isinstance(k["timeline"], list):
                raise ValueError("key.timeline 必须是数组")
            out["key"]["timeline"] = k["timeline"]
    rg = overrides.get("range")
    if rg is not None:
        if not isinstance(rg, dict):
            raise ValueError("params.range 必须是对象")
        if "enabled" in rg:
            out["range"]["enabled"] = _bool(rg["enabled"], "range.enabled")
        for kk in ("minHz", "maxHz"):
            if kk in rg:
                out["range"][kk] = _num(rg[kk], "range." + kk, minimum=1.0)
        if out["range"]["minHz"] >= out["range"]["maxHz"]:
            raise ValueError("range.minHz 必须小于 range.maxHz")
        if "maxLocalNotes" in rg:
            out["range"]["maxLocalNotes"] = int(_num(rg["maxLocalNotes"], "range.maxLocalNotes", minimum=0, maximum=1000))
        if "maxLocalShare" in rg:
            out["range"]["maxLocalShare"] = _num(rg["maxLocalShare"], "range.maxLocalShare", minimum=0.0, maximum=1.0)
        auto = rg.get("autoShift")
        if auto is not None:
            if not isinstance(auto, dict):
                raise ValueError("params.range.autoShift 必须是对象")
            if "enabled" in auto:
                out["range"]["autoShift"]["enabled"] = _bool(auto["enabled"], "range.autoShift.enabled")
            for ak in ("maxUp", "maxDown"):
                if ak in auto:
                    out["range"]["autoShift"][ak] = int(_num(auto[ak], "range.autoShift." + ak, minimum=0, maximum=6))
            if "minGainPct" in auto:
                out["range"]["autoShift"]["minGainPct"] = _num(auto["minGainPct"], "range.autoShift.minGainPct", minimum=0.0, maximum=100.0)
            if "okHoarsePct" in auto:
                out["range"]["autoShift"]["okHoarsePct"] = _num(auto["okHoarsePct"], "range.autoShift.okHoarsePct", minimum=0.0, maximum=100.0)
            if "okOutOfRangePct" in auto:
                out["range"]["autoShift"]["okOutOfRangePct"] = _num(auto["okOutOfRangePct"], "range.autoShift.okOutOfRangePct", minimum=0.0, maximum=100.0)
    sf = overrides.get("safety")
    if sf is not None:
        if not isinstance(sf, dict):
            raise ValueError("params.safety 必须是对象")
        if "maxCorrectedShare" in sf:
            out["safety"]["maxCorrectedShare"] = _num(sf["maxCorrectedShare"], "safety.maxCorrectedShare", minimum=0.0, maximum=1.0)
        if "maxMeanAbsCorrectionCents" in sf:
            out["safety"]["maxMeanAbsCorrectionCents"] = _num(sf["maxMeanAbsCorrectionCents"], "safety.maxMeanAbsCorrectionCents", minimum=0.0)
    ct = overrides.get("contour")
    if ct is not None:
        if not isinstance(ct, dict):
            raise ValueError("params.contour 必须是对象")
        if "enabled" in ct:
            out["contour"]["enabled"] = _bool(ct["enabled"], "contour.enabled")
        if "strength" in ct:
            out["contour"]["strength"] = _num(ct["strength"], "contour.strength", minimum=0.0, maximum=1.0)
        if "sigmaFrames" in ct:
            out["contour"]["sigmaFrames"] = _num(ct["sigmaFrames"], "contour.sigmaFrames", minimum=0.1, maximum=10.0)
    return out


def _default(obj):
    if isinstance(obj, np.generic):
        return obj.item()
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    return str(obj)


def _atomic_write_bytes(path: Path, data: bytes) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + f".tmp-{os.getpid()}")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    finally:
        try:
            if tmp.exists():
                tmp.unlink()
        except OSError:
            pass


def _atomic_save_npy(path: Path, arr: np.ndarray) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + f".tmp-{os.getpid()}.npy")
    try:
        np.save(tmp, arr)
        os.replace(tmp, path)
    finally:
        try:
            if tmp.exists():
                tmp.unlink()
        except OSError:
            pass


def _atomic_write_json(path: Path, obj) -> None:
    _atomic_write_bytes(Path(path), (json.dumps(obj, ensure_ascii=False, indent=2, default=_default) + "\n").encode("utf-8"))


def _load_f0(path: str | Path) -> np.ndarray:
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(f"找不到 F0 文件：{p}")
    a = np.load(p).astype(np.float64).reshape(-1)
    if a.size == 0:
        raise ValueError("F0 数组为空")
    a = np.where(np.isfinite(a) & (a > 0), a, 0.0)
    return a


def _load_energy(path: str | Path, n: int) -> np.ndarray:
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(f"找不到能量文件：{p}")
    e = np.load(p).astype(np.float64).reshape(-1)
    if e.size < n:
        e = np.pad(e, (0, n - e.size), constant_values=-120.0)
    return e[:n]


def _energy_from_dry(dry: str | Path, n: int) -> np.ndarray:
    import librosa
    y, _ = librosa.load(str(dry), sr=16000, mono=True)
    rms = librosa.feature.rms(y=y.astype(np.float32), frame_length=160, hop_length=160)[0]
    db = 20.0 * np.log10(rms + 1e-9)
    if db.size < n:
        db = np.pad(db, (0, n - db.size), constant_values=-120.0)
    return db[:n]


def _crepe_hints(path: str | Path | None, n: int) -> np.ndarray | None:
    if not path:
        return None
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(f"找不到 CREPE hints 文件：{p}")
    c = np.load(p).astype(np.float64).reshape(-1)
    if c.size < n:
        c = np.pad(c, (0, n - c.size), constant_values=0.0)
    return c[:n]


def _timeline_from_params(raw: np.ndarray, params: dict) -> list[dict] | None:
    key = params.get("key") or {}
    if key.get("timeline"):
        return key["timeline"]
    if key.get("mode") == "manual":
        if key.get("root") is None:
            raise ValueError("key.mode=manual 时必须给 key.root")
        scale = key.get("scale") or "chromatic"
        return [{"a": 0, "b": int(len(raw)), "root": int(key["root"]), "scale": scale}]
    return None


def cmd_analyze(args) -> dict:
    if args.f0:
        raw = _load_f0(args.f0)
    elif args.audio:
        p = Path(args.audio)
        if not p.exists():
            raise FileNotFoundError(f"找不到干声音频：{p}")
        import librosa
        import f0_extract
        y, _ = librosa.load(str(p), sr=16000, mono=True)
        orig_y = None
        if getattr(args, "orig", None):
            op = Path(args.orig)
            if op.exists():
                try:
                    oy, _ = librosa.load(str(op), sr=16000, mono=True)
                    if oy.size != y.size:
                        n = min(oy.size, y.size)
                        o2 = np.zeros(y.size, dtype=np.float32)
                        if n > 0:
                            o2[:n] = oy[:n]
                        oy = o2
                    orig_y = oy.astype(np.float32)
                except Exception as err:
                    print("orig referee audio load failed: " + str(err)[-160:], file=sys.stderr, flush=True)
        raw = np.asarray(f0_extract.bridge_f0(y.astype(np.float32), orig=orig_y), dtype=np.float64).reshape(-1)
        raw = np.where(np.isfinite(raw) & (raw > 0), raw, 0.0)
    else:
        raise ValueError("analyze 需要 --f0 或 --audio")
    if raw.size == 0:
        raise ValueError("测得的 F0 为空")
    if args.out:
        _atomic_save_npy(args.out, raw.astype(np.float32))
    voiced = int((raw > 0).sum())
    return {"ok": True, "frames": int(raw.size), "voiced": voiced,
            "durationSec": round(raw.size / FPS, 3), "rawPath": str(args.out) if args.out else None}


def keep_bubble_fry(raw: np.ndarray, target: np.ndarray) -> tuple[np.ndarray, int]:
    """2026-12-20 V12 气泡音保护：原始 F0 < 160Hz（气泡音/下滑转音）且修音要把它拉到 > 200Hz 的帧，保留原始低 F0。

    DDSP-SVC 换声模型对气泡音不擅长：干声谐波还是气泡音、F0 却被拉到正常音高，合成出来是嗡/滴的电子声；
    保留原始低 F0 后换声按气泡音本来的音高处理（哥哥听 V12 评价「这版完美」）。返回 (处理后的 target, 保留帧数)。
    """
    r = raw.astype(np.float64).reshape(-1)
    g = target.astype(np.float64).reshape(-1)
    if r.size != g.size:
        return target, 0
    m = (r > 0) & (r < 160.0) & (g > 200.0)
    kept = int(m.sum())
    if kept:
        g = g.copy()
        g[m] = r[m]
        return g.astype(np.float32), kept
    return target, 0


def cmd_auto(args) -> dict:
    raw = _load_f0(args.raw)
    n = raw.size
    overrides = json.loads(Path(args.params).read_text(encoding="utf-8")) if args.params else None
    params = merge_params(overrides)
    octave_fixes: list[dict] = []
    octave_skipped: list[dict] = []
    short_octave_fixes: list[dict] = []
    short_spike_fixes: list[dict] = []
    dry16 = None
    if getattr(args, "dry", None) and Path(str(args.dry)).exists():
        try:
            import librosa as _librosa
            dry16, _dsr = _librosa.load(str(args.dry), sr=16000, mono=True)
        except Exception:
            dry16 = None
    if params["repairs"].get("octaveHalf", True):
        # 2026-12-31：迭代到没有新修复（最多 3 遍）。修掉前一段长半频后，上下文分位恢复，
        # 紧跟着的短半频段（之前被前一段把左窗 75 分位拉低而判不出）第二遍才能抓到。
        for _pass in range(3):
            raw_f, fixes_p, skipped_p = repair_octave_halves(raw, dry=dry16, sr=16000)
            octave_skipped.extend(skipped_p)
            if not len(fixes_p):
                break
            octave_fixes.extend(fixes_p)
            raw = raw_f.astype(np.float64)
        raw_f, short_octave_fixes = repair_short_octave_dips(raw, dry=dry16, sr=16000)
        if len(short_octave_fixes):
            raw = raw_f.astype(np.float64)
    # 2026-12-31：短深刺先于 deepDip 修（原来 shortSpike 在 deepDip 之后）：deepDip 的 ±0.3s 侧窗中位数会被
    # 205.41–43 这种 3 帧深刺拉低 ~0.7 半音 → 205.55–87 填坡偏低（《因为爱情》3:25「我」仍不自然）。先按两端桥接尖刺，
    # 侧窗中位数恢复成前后真实音高，填坡回到 415→394Hz，与旧好版一致。
    deep_fixes: list[dict] = []
    if params["repairs"].get("glitchRepair", True):
        raw_f, short_spike_fixes = repair_short_down_spikes(raw)
        if len(short_spike_fixes):
            raw = raw_f.astype(np.float64)
    if params["repairs"].get("deepDip", True):
        raw_f, deep_fixes = repair_deep_dips(raw, dry=dry16, sr=16000)
        if len(deep_fixes):
            raw = raw_f.astype(np.float64)
    energy = None
    if args.energy:
        energy = _load_energy(args.energy, n)
    elif args.dry:
        energy = _energy_from_dry(args.dry, n)
    crepe = _crepe_hints(args.crepe_hints, n) if params["repairs"].get("crepeFallback") else None
    timeline = _timeline_from_params(raw, params)
    tuning = params["tuning"]
    target, rep = auto_pitch.build_auto_target(
        raw, timeline=timeline,
        tolerance_cents=tuning["toleranceCents"],
        max_correction_cents=tuning["maxCorrectionCents"],
        strength=tuning["strength"],
        retune_ms=tuning["retuneMs"],
        transition_ms=tuning["transitionMs"],
        preserve_vibrato=tuning["preserveVibrato"],
        crepe_f0=crepe,
        energy_db=energy,
        repairs=params["repairs"],
    )
    if not params["repairs"].get("keepRawHighNotes", True):
        t = target.astype(np.float64)
        t = np.where(t > 880.0, t / 2.0, t)
        target = t.astype(np.float32)
        rep["highNoteFold"] = {"enabled": True, "aboveHz": 880.0}
    # 风险自检：改动占比 / 平均修正过大 → 保守降级（只保留八度/低音/滑音/回弹修复，不做调性拉音）
    safety = params["safety"]
    summary = rep["summary"]
    total = max(1, int(summary.get("notesTotal") or 0))
    corrected_share = float(summary.get("notesCorrected") or 0) / total
    mean_abs = float(summary.get("meanAbsCorrectionCents") or 0.0)
    risk = {"triggered": False, "correctedShare": round(corrected_share, 3),
            "meanAbsCorrectionCents": round(mean_abs, 2)}
    if corrected_share > safety["maxCorrectedShare"] or mean_abs > safety["maxMeanAbsCorrectionCents"]:
        risk.update({"triggered": True, "fallback": "repairs_only",
                     "reasons": sorted(
                         ([f"correctedShare>{safety['maxCorrectedShare']}"] if corrected_share > safety["maxCorrectedShare"] else [])
                         + ([f"meanAbs>{safety['maxMeanAbsCorrectionCents']}"] if mean_abs > safety["maxMeanAbsCorrectionCents"] else [])
                     )})
        try:
            target2, rep2 = auto_pitch.build_auto_target(
                raw, timeline=timeline,
                tolerance_cents=1e9, max_correction_cents=0.0, strength=0.0,
                retune_ms=tuning["retuneMs"], transition_ms=tuning["transitionMs"],
                preserve_vibrato=tuning["preserveVibrato"],
                crepe_f0=crepe, energy_db=energy, repairs=params["repairs"],
            )
            target, rep = target2, rep2
        except Exception as err:  # 降级失败就继续用原结果，但报告里记下
            risk["fallback"] = "failed:" + str(err)[-120:]
    # 自动音域处理：少量超范围音符局部八度折叠（伴奏不动）；大量超范围才整首八度/整首移调（移调量交给换声与混音）
    target, range_info, auto_key_shift = _range_fix(target, params)
    # 保形轻度平滑：保留滑音走向与幅度，只缓和逐帧抖动（不拉平）
    target, contour_info = _smooth_contour(target, params)
    # 2026-12-20 V12（哥哥确认「这版完美」）：气泡音保护。
    # 原唱的气泡音/下滑转音（raw F0 掉到 160Hz 以下）会被修音硬拉到 200Hz 以上；干声的谐波仍是气泡音，
    # 换声模型（DDSP-SVC）对不上，合成出嗡/滴的电子声。这些帧保留原始低 F0，让换声按气泡音本来的音高处理。
    target, bubble_kept = keep_bubble_fry(raw, target)
    if bubble_kept:
        rep.setdefault("summary", {})["bubbleFryKeptFrames"] = bubble_kept
    # 2026-12-22 Batch 20：base plan 保护（修音页「一键自动修音」带 --base-plan = 学歌的基准 plan）：
    # 自动重算结果与底 plan 差 >50 cents 的帧回退到底 plan（对齐 auto_key_shift 的移调），只保留小幅音准微调 —— 不再把 37–39 s / 123.8 s 这类段改成别的音。
    base_info = None
    if getattr(args, "base_plan", None) and Path(args.base_plan).exists():
        b = _load_f0(args.base_plan).astype(np.float64)
        tv = target.astype(np.float64)
        if b.size == tv.size:
            g = 2.0 ** (int(auto_key_shift) / 12.0)
            ba = np.where(b > 0, b * g, b)
            m = (tv > 0) & (ba > 0)
            c = np.zeros_like(tv)
            c[m] = 1200.0 * np.log2(tv[m] / ba[m])
            bad = m & (np.abs(c) > 50.0)
            nprot = int(bad.sum())
            if nprot:
                tv[bad] = ba[bad]
                target = tv.astype(np.float32)
            base_info = {"tolCents": 50.0, "protectedFrames": nprot}
            rep.setdefault("summary", {})["baseProtectedFrames"] = nprot
    if args.out_plan:
        _atomic_save_npy(args.out_plan, target.astype(np.float32))
    report = {
        "version": 1,
        "engine": "pitch_engine",
        "summary": rep["summary"],
        "params": params,
        "keyTimeline": rep.get("keyTimeline", []),
        "fixes": {
            "deepDip": deep_fixes,
            "octaveHalf": octave_fixes,
            "octaveHalfSkipped": octave_skipped,
            "shortOctave": short_octave_fixes,
            "shortSpike": short_spike_fixes,
            "glitch": rep.get("glitchFixes", []),
            "octaveDip": rep.get("octaveDipFixes", []),
            "quietLow": rep.get("quietLowFixes", []),
            "extremeGlide": rep.get("extremeGlideFixes", []),
            "fastRebound": rep.get("fastReboundFixes", []),
        },
        "decisions": rep.get("decisions", []),
        "engineParams": rep.get("params", {}),
        "risk": risk,
        "rangeFix": range_info,
        "contourSmooth": contour_info,
        "autoKeyShift": int(auto_key_shift),
        "basePlan": base_info,
    }
    if "highNoteFold" in rep:
        report["highNoteFold"] = rep["highNoteFold"]
    if args.out_report:
        _atomic_write_json(args.out_report, report)
    return {"ok": True, "engine": "pitch_engine", "frames": int(n),
            "outPlan": str(args.out_plan) if args.out_plan else None,
            "outReport": str(args.out_report) if args.out_report else None,
            "summary": rep["summary"], "fixes": {k: len(v) for k, v in report["fixes"].items()}}


def _range_fix(target: np.ndarray, params: dict) -> tuple[np.ndarray, dict, int]:
    """音域自动处理：返回 (target, info, autoKeyShift)。局部八度折叠不改伴奏；整首移调才需要伴奏同步。"""
    rng = params.get("range") or {}
    info: dict = {"enabled": bool(rng.get("enabled", True)), "mode": "none", "notesTotal": 0,
                  "outNotes": 0, "fixes": [], "shiftSemitones": 0}
    if not info["enabled"]:
        return target, info, 0
    lo_midi = _midi_of(float(rng.get("minHz", 65.0)))
    hi_midi = _midi_of(float(rng.get("maxHz", 1046.5)))
    f = np.asarray(target, dtype=np.float64).copy()
    # 2026-12-22: 舒适音域自动整首移调（见 _DEFAULT_PARAMS["range"]["autoShift"]）
    auto = rng.get("autoShift") or {}
    auto_on = bool(auto.get("enabled", True))
    max_up = max(0, int(auto.get("maxUp", 3)))
    max_down = max(0, int(auto.get("maxDown", 3)))
    min_gain = float(auto.get("minGainPct", 0.5)) / 100.0

    def _comfort_eval(f_in: np.ndarray):
        """2026-12-22 Batch 25：保守自动定调 + 偏高/偏低也能判（实在唱不了才移）。
        能唱（保持原调）= 有沙哑表且平均沙哑率 ≤ okHoarsePct(15%) 且 超出舒适音域 [lowMidi,highMidi] 的帧 ≤ okOutOfRangePct(15%)。
        不满足时：若偏高/偏低（超上限/下限帧 > okOutOfRangePct）→ 只在需要方向找 k 使该侧超域帧最少，改善 ≥ minGainPct(8 个百分点) 才移；
        否则（域内但沙哑率高）→ 用沙哑率表找 k（同原逻辑）。没有沙哑表/无档案 → 不自动移调。"""
        if not auto_on:
            return f_in, 0, {}
        prof = _voice_range_profile()
        if not prof:
            return f_in, 0, {}
        lo_m = float(prof.get("lowMidi")); hi_m = float(prof.get("highMidi"))
        if not (hi_m > lo_m):
            return f_in, 0, {}
        hoarse = prof.get("hoarse")
        if not (isinstance(hoarse, list) and len(hoarse) >= 12):
            return f_in, 0, {}
        voiced = f_in[f_in > 0]
        if voiced.size == 0:
            return f_in, 0, {}
        mids = 69.0 + 12.0 * np.log2(voiced / 440.0)
        hfrom = int(prof.get("hoarseFrom", 42))
        harr = np.asarray(hoarse, dtype=np.float64)
        def _cost(shift: float) -> float:
            idx = np.clip(np.floor(mids + shift + 0.5).astype(np.int64) - hfrom, 0, len(harr) - 1)
            return float(np.mean(harr[idx]))
        def _hi(shift: float) -> float:
            return float(np.mean((mids + shift) > hi_m + 0.5))
        def _lo(shift: float) -> float:
            return float(np.mean((mids + shift) < lo_m - 0.5))
        base = _cost(0.0)
        out_hi = _hi(0.0); out_lo = _lo(0.0)
        ok_pct = float(auto.get("okHoarsePct", 15.0))
        ok_r_pct = float(auto.get("okOutOfRangePct", 15.0))
        detail = {"maxUp": max_up, "maxDown": max_down, "fromMeanPct": round(base * 100.0, 2), "toMeanPct": round(base * 100.0, 2),
                  "rangeLow": round(lo_m, 2), "rangeHigh": round(hi_m, 2), "metric": "hoarse", "voice": prof.get("_voice") or "",
                  "okHoarsePct": ok_pct, "okOutOfRangePct": ok_r_pct,
                  "outHighPct": round(out_hi * 100.0, 2), "outLowPct": round(out_lo * 100.0, 2)}
        eps = 1e-12
        if base <= ok_pct / 100.0 + eps and out_hi <= ok_r_pct / 100.0 + eps and out_lo <= ok_r_pct / 100.0 + eps:
            detail["skipped"] = "comfortable"
            return f_in, 0, detail
        if out_hi > ok_r_pct / 100.0 + eps or out_lo > ok_r_pct / 100.0 + eps:
            high_side = out_hi > ok_r_pct / 100.0 + eps
            fn = _hi if high_side else _lo
            base_s = fn(0.0); best_k, best_s = 0, base_s
            ks = [k for k in range(-max_down, max_up + 1) if k != 0 and ((k < 0) if high_side else (k > 0))]
            for k in sorted(ks, key=lambda x: (abs(x), x)):
                v = fn(float(k))
                if v < best_s - 1e-12:
                    best_k, best_s = k, v
            detail["side"] = "high" if high_side else "low"
            detail["fromOutPct"] = round(base_s * 100.0, 2); detail["toOutPct"] = round(best_s * 100.0, 2)
            detail["toMeanPct"] = round(_cost(float(best_k)) * 100.0, 2)
            if best_k != 0 and (base_s - best_s) >= min_gain - eps:
                g = 2.0 ** (best_k / 12.0)
                return np.where(f_in > 0, f_in * g, f_in), best_k, detail
            detail["skipped"] = "notEnoughGain"
            return f_in, 0, detail
        best_k, best_b = 0, base
        for k in sorted((k for k in range(-max_down, max_up + 1) if k != 0), key=lambda x: (abs(x), x)):
            b = _cost(float(k))
            if b < best_b - 1e-12:
                best_k, best_b = k, b
        detail["toMeanPct"] = round(best_b * 100.0, 2)
        if best_k != 0 and (base - best_b) >= min_gain - eps:
            g = 2.0 ** (best_k / 12.0)
            return np.where(f_in > 0, f_in * g, f_in), best_k, detail
        detail["skipped"] = "notEnoughGain"
        return f_in, 0, detail

    if not (f > 0).any():
        return target, info, 0
    notes = _auto_notes(f)
    info["notesTotal"] = len(notes)
    if not notes:
        return target, info, 0

    def out_of_range(m: float) -> bool:
        return m > hi_midi + 0.5 or m < lo_midi - 0.5

    out_notes = [n for n in notes if out_of_range(float(n["midi"]))]
    info["outNotes"] = len(out_notes)
    # 2026-12-22 Batch 31（哥哥）：**不要「局部整音八度折叠」（local_octave）**，也**不再因为超出 C2–C6 的个别音符自动做整首八度/移调**
    # （旧的 autoShift comfort 之外的 range 安全阀分支全部停用：那会绕过“能唱就不移调”，把高音整音折低八度/整首移调，听着掉音高/不自然）。
    # 超范围音符保留原始音高（不折、不移）；只保留按声音档案的保守 comfort 评估（能唱=保持原调；实在唱不了才在 ±≤3 半音内移、改善≥8 个百分点才移；无沙哑表/无档案不移）。
    f2, k, detail = _comfort_eval(f)
    if detail:
        info["comfort"] = detail
    if k != 0:
        info["mode"] = "whole_transpose"
        info["shiftSemitones"] = int(k)
        info["reason"] = "comfort"
        info["outNotesAfter"] = sum(1 for n in notes if out_of_range(float(n["midi"]) + k))
        return f2.astype(np.float32), info, int(k)
    return f.astype(np.float32), info, 0


def _smooth_contour(target: np.ndarray, params: dict) -> tuple[np.ndarray, dict]:
    """高斯低通保形平滑（默认 sigma 2.5 帧=25ms，strength 0.8）与原始曲线混合。

    零漂移：卷积平滑不会改变长音的平均音高；保留滑音峰谷走向与大部分幅度，
    只去掉逐帧抖动/过度尖角（2026-12-19：斜率积分限速会累积漂移导致升调，已弃用）。
    """
    ct = params.get("contour") or {}
    info = {"enabled": bool(ct.get("enabled", True)), "strength": float(ct.get("strength", 0.8)),
            "sigmaFrames": float(ct.get("sigmaFrames", 2.5)), "runs": 0}
    if not info["enabled"] or info["strength"] <= 0:
        return target, info
    sigma = max(0.1, info["sigmaFrames"])
    r = max(1, int(round(4.0 * sigma)))
    kx = np.arange(-r, r + 1, dtype=np.float64)
    kern = np.exp(-0.5 * (kx / sigma) ** 2)
    kern /= kern.sum()
    f = np.asarray(target, dtype=np.float64).copy()
    out = f.copy()
    n = len(f)
    i = 0
    while i < n:
        if not (f[i] > 0):
            i += 1
            continue
        a = i
        while i < n and f[i] > 0:
            i += 1
        b = i
        m = 69.0 + 12.0 * np.log2(f[a:b] / 440.0)
        if len(m) >= 3:
            pad = np.pad(m, (r, r), mode="edge")
            sm = np.convolve(pad, kern, mode="valid")
            new_m = m + info["strength"] * (sm - m)
        else:
            new_m = m
        out[a:b] = 440.0 * 2.0 ** ((new_m - 69.0) / 12.0)
        info["runs"] += 1
    return out.astype(np.float32), info


# ---------- apply-ops: Python equivalent of src/pitch.ts compose ----------

def _midi_of(hz: float) -> float:
    return 69.0 + 12.0 * math.log2(hz / 440.0)


def _hz_of(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def _median_midi(f: np.ndarray, a: int, b: int) -> float:
    ms = sorted(_midi_of(float(f[i])) for i in range(max(0, a), min(len(f), b)) if f[i] > 0)
    return ms[len(ms) >> 1] if ms else 0.0


def _marks_of(ops: list[dict]) -> list[dict]:
    out = []
    for o in ops:
        k = o.get("kind")
        if k == "cut":
            out.append({"kind": "cut", "a": int(o.get("a", 0))})
        elif k == "join":
            out.append({"kind": "join", "a": int(o.get("a", 0)), "b": int(o.get("b", 0))})
    return out


def _auto_notes(f: np.ndarray, *, split_semitones: float = 0.8, min_frames: int = 8,
                min_jump_frames: int = 2, max_gap_frames: int = 4) -> list[dict]:
    split = max(0.05, split_semitones)
    min_frames = max(1, min_frames)
    min_jump = max(1, min_jump_frames)
    max_gap = max(0, max_gap_frames)
    raw_notes: list[dict] = []
    i = 0
    n = len(f)
    while i < n:
        if not (f[i] > 0):
            i += 1
            continue
        run_start = i
        while i < n and f[i] > 0:
            i += 1
        run_end = i
        a = run_start
        while a < run_end:
            ref = _midi_of(float(f[a]))
            if run_end - a >= 3:
                s = sorted(_midi_of(float(f[a + k])) for k in range(3))
                ref = s[1]
            b = a + 1
            while b < run_end:
                m = _midi_of(float(f[b]))
                if abs(m - ref) > split:
                    sustained = b + min_jump <= run_end
                    if sustained:
                        for k in range(b, b + min_jump):
                            if abs(_midi_of(float(f[k])) - ref) <= split:
                                sustained = False
                                break
                    if sustained:
                        break
                b += 1
            raw_notes.append({"a": a, "b": b, "midi": _median_midi(f, a, b)})
            a = b
    merged = [dict(x) for x in raw_notes]
    idx = 0
    while idx < len(merged):
        note = merged[idx]
        if note["b"] - note["a"] >= min_frames or len(merged) == 1:
            idx += 1
            continue
        if idx > 0:
            prev = merged[idx - 1]
            prev["b"] = note["b"]
            prev["midi"] = _median_midi(f, prev["a"], prev["b"])
            merged.pop(idx)
            if idx > 1:
                idx -= 1
        else:
            q = merged[1]
            q["a"] = note["a"]
            q["midi"] = _median_midi(f, q["a"], q["b"])
            merged.pop(0)
    out: list[dict] = []
    for note in merged:
        if out:
            prev = out[-1]
            gap = note["a"] - prev["b"]
            if 0 <= gap <= max_gap and abs(note["midi"] - prev["midi"]) < split:
                prev["b"] = note["b"]
                prev["midi"] = _median_midi(f, prev["a"], prev["b"])
                continue
        out.append(dict(note))
    return out


def _notes_of(f: np.ndarray, marks: list[dict] | None = None, offset: int = 0) -> list[dict]:
    out = _auto_notes(f)
    for m in marks or []:
        if m["kind"] == "cut":
            c = int(m["a"]) - offset
            nxt = []
            for note in out:
                if c - note["a"] >= 2 and note["b"] - c >= 2:
                    nxt.append({"a": note["a"], "b": c, "midi": _median_midi(f, note["a"], c)})
                    nxt.append({"a": c, "b": note["b"], "midi": _median_midi(f, c, note["b"])})
                else:
                    nxt.append(note)
            out = nxt
        else:
            a = int(m["a"]) - offset
            b = int(m["b"]) - offset
            hit = [note for note in out if note["a"] < b and note["b"] > a]
            if len(hit) < 2:
                continue
            lo = min(x["a"] for x in hit)
            hi = max(x["b"] for x in hit)
            rest = [x for x in out if x not in hit]
            rest.append({"a": lo, "b": hi, "midi": _median_midi(f, lo, hi)})
            out = sorted(rest, key=lambda x: x["a"])
    return out


def _smooth_correction(base: np.ndarray, target: np.ndarray, retune_ms: float, transition_ms: float) -> np.ndarray:
    out = target.copy()
    dt = 1.0 / FPS
    use_one_pole = retune_ms > 0
    alpha = (1.0 - math.exp(-dt / max(0.001, retune_ms / 3.0 / 1000.0))) if use_one_pole else 1.0
    use_spring = transition_ms > 0
    omega = (4.5 / max(0.001, transition_ms / 1000.0)) if use_spring else 0.0
    active = False
    op_state = 0.0
    x = 0.0
    v = 0.0
    for i in range(len(target)):
        b = float(base[i])
        t = float(target[i])
        if not (b > 0) or not (t > 0):
            out[i] = t
            active = False
            op_state = x = v = 0.0
            continue
        desired = 1200.0 * math.log2(t / b)
        if not active:
            active = True
            op_state = x = v = 0.0
        if use_one_pole:
            op_state += alpha * (desired - op_state)
        else:
            op_state = desired
        if use_spring:
            steps = 4
            h = dt / steps
            for _ in range(steps):
                acc = omega * omega * (op_state - x) - 2.0 * omega * v
                v += acc * h
                x += v * h
            cents = x
        else:
            cents = op_state
        out[i] = b * (2.0 ** (cents / 1200.0))
    return out


def compose_detailed(raw, plan, ops, options: dict | None = None) -> tuple[np.ndarray, dict]:
    raw = np.asarray(raw, dtype=np.float64).reshape(-1)
    base = raw if plan is None else np.asarray(plan, dtype=np.float64).reshape(-1)
    if base.shape != raw.shape:
        raise ValueError("raw 与 plan 长度不一致")
    opt = {"retuneMs": 0.0, "transitionMs": 0.0, "toleranceCents": 0.0,
           "maxCorrectionCents": 250.0, "outOfRange": "keep"}
    if options:
        for k in ("retuneMs", "transitionMs", "toleranceCents", "maxCorrectionCents"):
            if k in options and options[k] is not None:
                opt[k] = max(0.0, float(options[k]))
        if options.get("outOfRange") in ("keep", "snap"):
            opt["outOfRange"] = options["outOfRange"]
    retune_ms, transition_ms = opt["retuneMs"], opt["transitionMs"]
    tolerance, max_corr, out_of_range = opt["toleranceCents"], opt["maxCorrectionCents"], opt["outOfRange"]
    f = base.copy()
    decisions: list[dict] = []
    if not isinstance(ops, list):
        raise ValueError("ops 必须是数组")
    for k, op in enumerate(ops):
        if not isinstance(op, dict):
            raise ValueError("每个 op 必须是对象")
        kind = op.get("kind")
        if kind in ("cut", "join", "key"):
            continue
        if kind not in ("shift", "source", "draw", "snap", "tune"):
            raise ValueError(f"未知 op.kind: {kind}")
        a = max(0, int(op.get("a", 0)))
        b = min(len(f), int(op.get("b", len(f))))
        if a > b:
            a, b = b, a
        if kind in ("snap", "tune"):
            center = 1.0 if kind == "snap" else float(op.get("center", 0.0))
            flatten = 0.0 if kind == "snap" else float(op.get("flatten", 0.0))
            seg = f[a:b]
            marks = _marks_of(ops[:k])
            for note in _notes_of(seg, marks, a):
                center_shift = (_js_round(note["midi"]) - note["midi"]) * center
                cents = abs(center_shift) * 100.0
                applied = center_shift
                status = "corrected"
                if cents <= tolerance:
                    status = "within_tolerance"
                    applied = 0.0
                elif cents > max_corr and out_of_range == "keep":
                    status = "out_of_range"
                    applied = 0.0
                target_midi = note["midi"] + applied
                for i in range(a + note["a"], a + note["b"]):
                    if f[i] > 0:
                        if status == "out_of_range":
                            continue
                        f[i] = _hz_of(target_midi + (_midi_of(float(f[i])) - note["midi"]) * (1.0 - flatten))
                decisions.append({
                    "opIndex": k, "kind": kind, "a": a + note["a"], "b": a + note["b"],
                    "sungMidi": note["midi"],
                    "targetMidi": None if status == "out_of_range" else target_midi,
                    "correctionCents": applied * 100.0, "status": status,
                })
            continue
        for i in range(a, b):
            if kind == "source":
                src = op.get("source", "plan")
                f[i] = raw[i] if src == "raw" else base[i]
            elif kind == "draw":
                hz_arr = op.get("hz") or []
                idx = i - int(op.get("a", 0))
                hz = float(hz_arr[idx]) if 0 <= idx < len(hz_arr) else 0.0
                if f[i] > 0 and hz > 0:
                    f[i] = hz
            elif f[i] > 0:
                f[i] *= 2.0 ** (float(op.get("semitones", 0.0)) / 12.0)
    f0 = _smooth_correction(base, f, retune_ms, transition_ms) if (retune_ms > 0 or transition_ms > 0) else f
    corrected = [d for d in decisions if d["status"] == "corrected"]
    abs_cents = [abs(d["correctionCents"]) for d in corrected if abs(d["correctionCents"]) > 0]
    report = {
        "decisions": decisions,
        "summary": {
            "notesTotal": len(decisions),
            "notesCorrected": len(corrected),
            "notesWithinTolerance": sum(1 for d in decisions if d["status"] == "within_tolerance"),
            "notesOutOfRange": sum(1 for d in decisions if d["status"] == "out_of_range"),
            "meanAbsCorrectionCents": round(sum(abs_cents) / len(abs_cents), 2) if abs_cents else 0.0,
            "maxAbsCorrectionCents": round(max(abs_cents), 2) if abs_cents else 0.0,
        },
    }
    return f0.astype(np.float32), report


def _js_round(x: float) -> float:
    # JS Math.round: half toward +infinity (Python round is banker's rounding)
    return math.floor(x + 0.5)


def cmd_apply_ops(args) -> dict:
    raw = _load_f0(args.raw)
    plan = _load_f0(args.plan) if args.plan else None
    if plan is not None and plan.shape != raw.shape:
        raise ValueError("raw 与 plan 长度不一致")
    p = Path(args.ops)
    if not p.exists():
        raise FileNotFoundError(f"找不到 ops 文件：{p}")
    ops_obj = json.loads(p.read_text(encoding="utf-8"))
    ops = ops_obj.get("ops") if isinstance(ops_obj, dict) else ops_obj
    if not isinstance(ops, list):
        raise ValueError("ops 文件必须是数组或含 ops 数组的对象")
    options = None
    if args.params:
        params = merge_params(json.loads(Path(args.params).read_text(encoding="utf-8")))
        t = params["tuning"]
        options = {
            "retuneMs": t["retuneMs"], "transitionMs": t["transitionMs"],
            "toleranceCents": t["toleranceCents"], "maxCorrectionCents": t["maxCorrectionCents"],
            "outOfRange": t.get("outOfRange", "keep"),
        }
    f0, report = compose_detailed(raw, plan, ops, options)
    if args.out:
        _atomic_save_npy(args.out, f0.astype(np.float32))
    return {"ok": True, "frames": int(f0.size), "outPath": str(args.out) if args.out else None,
            "summary": report["summary"]}


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="pitch_engine.py", description="小满独立修音引擎")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("params-schema")
    p.add_argument("--out", default=None)
    p = sub.add_parser("analyze")
    p.add_argument("--f0", default=None)
    p.add_argument("--audio", default=None)
    p.add_argument("--orig", default=None, help="未分离原曲音频（可选，作为 f0 裁判的原曲参考）")
    p.add_argument("--out", default=None)
    p = sub.add_parser("auto")
    p.add_argument("--raw", required=True)
    p.add_argument("--dry", default=None)
    p.add_argument("--energy", default=None)
    p.add_argument("--crepe-hints", default=None)
    p.add_argument("--params", default=None)
    p.add_argument("--base-plan", default=None, help="以这份 plan 为底做保护：新算出的目标与它差超过 50 cents 的帧一律回退到底 plan（只保留小幅音准微调）")
    p.add_argument("--out-plan", default=None)
    p.add_argument("--out-report", default=None)
    p = sub.add_parser("apply-ops")
    p.add_argument("--raw", required=True)
    p.add_argument("--plan", default=None)
    p.add_argument("--ops", required=True)
    p.add_argument("--params", default=None)
    p.add_argument("--out", default=None)
    return ap


def main(argv: list[str] | None = None) -> int:
    ap = build_parser()
    args = ap.parse_args(argv)
    try:
        if args.cmd == "params-schema":
            out = default_params()
            if args.out:
                _atomic_write_json(args.out, out)
            print(json.dumps(out, ensure_ascii=False, default=_default))
        elif args.cmd == "analyze":
            print(json.dumps(cmd_analyze(args), ensure_ascii=False, default=_default))
        elif args.cmd == "auto":
            print(json.dumps(cmd_auto(args), ensure_ascii=False, default=_default))
        elif args.cmd == "apply-ops":
            print(json.dumps(cmd_apply_ops(args), ensure_ascii=False, default=_default))
        else:
            raise ValueError("未知命令")
        return 0
    except Exception as err:
        print(json.dumps({"ok": False, "error": str(err)}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    sys.exit(main())
