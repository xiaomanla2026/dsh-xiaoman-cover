"""2026-12-18 pitchlab：自己的全自动修音引擎（F0 域）。

思路：修的是给 DDSP-SVC 换声用的 F0 计划（不是事后修波形）：
  1. 分段估调性（自动处理转调：如《爱就爱》4 分钟附近 D# 大调段）
  2. 鲁棒音符分割（迟滞持续跳变、最短音符、短掉音续接）
  3. 每个音中心吸到当地音阶最近音（保留音内颤音/滑音；容差内不动；超范围保留）
  4. 修正量做一阶 retune 平滑 + 临界阻尼 transition 滑入，避免瞬间硬修
输出 target F0（10ms 一帧，Hz，0=无音高），交给 svc_convert.py -> 换声桥 /convert 的 f0 字段。
纯 numpy，无 IO/模型依赖。
"""
from __future__ import annotations

import math
import numpy as np
import auto_tune

FPS = 100.0


def note_segments(f0: np.ndarray, *, split_semitones: float = 0.8, min_frames: int = 8,
                  min_jump_frames: int = 2, max_gap_frames: int = 4) -> list[tuple[int, int, float]]:
    """Robust auto note segmentation: returns [(start_frame, end_frame, median_midi), ...]."""
    f0 = np.asarray(f0, dtype=np.float64)
    midi = auto_tune.f0_to_midi(f0)
    voiced = f0 > 0
    raw: list[tuple[int, int, float]] = []
    i = 0
    n = len(f0)
    while i < n:
        if not voiced[i]:
            i += 1
            continue
        run_start = i
        while i < n and voiced[i]:
            i += 1
        run_end = i
        a = run_start
        while a < run_end:
            ref = midi[a]
            if run_end - a >= 3:
                ref = float(np.median(midi[a:a + 3]))
            b = a + 1
            while b < run_end:
                if abs(midi[b] - ref) > split_semitones:
                    ok = b + min_jump_frames <= run_end
                    if ok:
                        for k in range(b, b + min_jump_frames):
                            if abs(midi[k] - ref) <= split_semitones:
                                ok = False
                                break
                    if ok:
                        break
                b += 1
            seg = midi[a:b]
            raw.append((a, b, float(np.median(seg))))
            a = b
    # absorb short notes into a neighbour
    merged = [list(x) for x in raw]
    idx = 0
    while idx < len(merged):
        a, b, _ = merged[idx]
        if b - a >= min_frames or len(merged) == 1:
            idx += 1
            continue
        if idx > 0:
            merged[idx - 1][1] = b
            merged[idx - 1][2] = float(np.median(midi[merged[idx - 1][0]:merged[idx - 1][1]]))
            merged.pop(idx)
            if idx > 1:
                idx -= 1
        else:
            merged[1][0] = a
            merged[1][2] = float(np.median(midi[merged[1][0]:merged[1][1]]))
            merged.pop(0)
    # merge short unvoiced gaps on same pitch + adjacent same-pitch notes
    out: list[list] = []
    for seg in merged:
        if out:
            gap = seg[0] - out[-1][1]
            if 0 <= gap <= max_gap_frames and abs(seg[2] - out[-1][2]) < split_semitones:
                out[-1][1] = seg[1]
                out[-1][2] = float(np.median(midi[out[-1][0]:out[-1][1]]))
                continue
        out.append(seg)
    return [(int(a), int(b), float(c)) for a, b, c in out]


def _sig(root: int, scale: str) -> frozenset:
    return frozenset(auto_tune.scale_pitch_classes(root, scale))


def key_timeline(f0: np.ndarray, *, window_sec: float = 16.0, hop_sec: float = 4.0,
                 min_run_sec: float = 6.0, min_voiced_frames: int = 30,
                 detect_modulation: bool = False) -> list[dict]:
    """Detect key changes per window (coarse → clean segments). Falls back to global key/chromatic."""
    f0 = np.asarray(f0, dtype=np.float64)
    n = len(f0)
    global_res = auto_tune.estimate_key_from_f0(f0)
    # 默认先保守：全曲有一个明确调性就用它；全局都不确定（如《爱就爱》有转调）就用 Chromatic，
    # 不贸然按单窗口切碎去改音。分段转调检测留作显式开启的实验项。
    if not detect_modulation or global_res.get('fallback'):
        return [{'a': 0, 'b': n, 'root': int(global_res['root']), 'scale': str(global_res['scale']),
                 'source': 'global', 'fallback': bool(global_res.get('fallback', False))}]
    W = max(100, int(window_sec * FPS))
    H = max(50, int(hop_sec * FPS))
    votes: list[tuple[int, int, str, float, frozenset, float]] = []
    if n <= W:
        starts = [0]
    else:
        starts = list(range(0, n - W + 1, H))
        if starts[-1] != n - W:
            starts.append(n - W)
    for s in starts:
        seg = f0[s:s + W]
        r = auto_tune.estimate_key_from_f0(seg, min_voiced_frames=min_voiced_frames)
        if r.get('fallback'):
            continue
        center = s + len(seg) // 2
        votes.append((center, int(r['root']), str(r['scale']), float(r.get('score') or 0), _sig(int(r['root']), str(r['scale'])), float(r.get('share') or 0)))
    if not votes:
        return [{'a': 0, 'b': n, 'root': int(global_res['root']), 'scale': str(global_res['scale']),
                 'source': 'global', 'fallback': bool(global_res.get('fallback'))}]
    # collapse consecutive same-signature votes; pick highest-score window as representative
    groups: list[list] = []
    for v in votes:
        if groups and groups[-1][0][4] == v[4]:
            groups[-1].append(v)
        else:
            groups.append([v])
    reps: list[dict] = []
    for g in groups:
        best = max(g, key=lambda x: x[3])
        reps.append({'center': int(sum(x[0] for x in g) / len(g)), 'from': g[0][0], 'to': g[-1][0],
                     'root': best[1], 'scale': best[2], 'score': best[3], 'sig': best[4], 'share': best[5]})
    # boundaries at vote midpoints
    segs: list[dict] = []
    for i, rep in enumerate(reps):
        a = 0 if i == 0 else (reps[i - 1]['center'] + rep['center']) // 2
        b = n if i == len(reps) - 1 else (rep['center'] + reps[i + 1]['center']) // 2
        segs.append({'a': int(a), 'b': int(b), 'root': rep['root'], 'scale': rep['scale'], 'source': 'window', 'score': round(rep['score'], 4)})
    # absorb very short segments into the longer neighbour
    min_run = int(min_run_sec * FPS)
    changed = True
    while changed and len(segs) > 1:
        changed = False
        for i, seg in enumerate(segs):
            if seg['b'] - seg['a'] < min_run:
                # merge into the longer neighbour
                if i == 0:
                    segs[1]['a'] = seg['a']
                    segs.pop(0)
                elif i == len(segs) - 1:
                    segs[i - 1]['b'] = seg['b']
                    segs.pop(i)
                else:
                    if (segs[i - 1]['b'] - segs[i - 1]['a']) >= (segs[i + 1]['b'] - segs[i + 1]['a']):
                        segs[i - 1]['b'] = seg['b']
                    else:
                        segs[i + 1]['a'] = seg['a']
                    segs.pop(i)
                changed = True
                break
    # merge adjacent same key
    merged: list[dict] = []
    for seg in segs:
        if merged and merged[-1]['root'] == seg['root'] and merged[-1]['scale'] == seg['scale']:
            merged[-1]['b'] = seg['b']
        else:
            merged.append(seg)
    return merged


def _key_at(timeline: list[dict], frame: int) -> tuple[int, str]:
    for s in timeline:
        if s['a'] <= frame < s['b']:
            return int(s['root']), str(s['scale'])
    if timeline:
        return int(timeline[-1]['root']), str(timeline[-1]['scale'])
    return 0, 'chromatic'


def _nearest_scale_target(center_midi: float, pcs: set[int]) -> tuple[float, int]:
    best_delta = None
    best_pc = 0
    for pc in sorted(pcs):
        d = ((center_midi - pc + 6.0) % 12.0) - 6.0  # center - target
        if best_delta is None or abs(d) < abs(best_delta):
            best_delta = d
            best_pc = pc
    return center_midi - float(best_delta or 0.0), best_pc


def _smooth_correction_cents(voiced: np.ndarray, delta: np.ndarray, retune_ms: float, transition_ms: float) -> np.ndarray:
    """Smooth per-frame correction delta (cents) with one-pole retune + critically damped S-curve."""
    n = len(delta)
    out = np.zeros(n, dtype=np.float64)
    dt = 1.0 / FPS
    alpha = 1 - math.exp(-dt / max(0.001, retune_ms / 3.0 / 1000.0)) if retune_ms > 0 else 1.0
    omega = 4.5 / max(0.001, transition_ms / 1000.0) if transition_ms > 0 else 0.0
    active = False
    op_state = 0.0
    x = v = 0.0
    for i in range(n):
        if not voiced[i]:
            out[i] = 0.0
            active = False
            op_state = x = v = 0.0
            continue
        desired = float(delta[i])
        if not active:
            active = True
            op_state = x = v = 0.0
        if retune_ms > 0:
            op_state += alpha * (desired - op_state)
        else:
            op_state = desired
        if transition_ms > 0:
            steps = 4
            h = dt / steps
            for _ in range(steps):
                acc = omega * omega * (op_state - x) - 2.0 * omega * v
                v += acc * h
                x += v * h
            out[i] = x
        else:
            out[i] = op_state
    return out


def repair_octave_dips(f0: np.ndarray, *, max_dip_frames: int = 30, min_dip_frames: int = 5,
                       min_drop_semitones: float = 6.0, max_neighbor_diff: float = 2.5) -> tuple[np.ndarray, list[dict]]:
    """2026-12-18:《有时候》15.18-15.33s“有”字是气声/无音高，RMVPE/FCPE 等都误判成低八度 (~102Hz)。
    在短促（<=300ms）、比前后相邻音低 6–12 个半音、且前后音高本身接近的段落，按前后 F0 插值补平。
    只动这种孤立的八度掉落，不碰真实低音/长低音。返回 (修复后的 f0, 修复记录)。"""
    raw = np.asarray(f0, dtype=np.float64)
    out = raw.copy()
    notes = note_segments(raw, min_frames=1)
    fixes: list[dict] = []
    midi_all = auto_tune.f0_to_midi(raw)
    # group adjacent notes; inspect an isolated short note between two notes with similar pitch
    for i in range(1, len(notes) - 1):
        a, b, midi = notes[i]
        if b - a < min_dip_frames or b - a > max_dip_frames:
            continue
        # use wider context, ignoring low transition stubs (2-frame stubs can hide the real neighbours)
        win = 24
        lvals = midi_all[max(0, a - win):a]
        rvals = midi_all[b:b + win]
        lvals = lvals[(raw[max(0, a - win):a] > 0) & (lvals > midi + 3.0)]
        rvals = rvals[(raw[b:b + win] > 0) & (rvals > midi + 3.0)]
        if not len(lvals) or not len(rvals):
            continue
        pm = float(np.median(lvals))
        nm = float(np.median(rvals))
        # neighbours must be close in pitch to each other, and this note must be clearly lower
        if abs(pm - nm) > max_neighbor_diff:
            continue
        drop = min(pm, nm) - midi
        if drop < min_drop_semitones:
            continue
        # endpoints use a short context median (a 30-frame window can cross into the next rising note)
        ctx = 8
        lraw = raw[max(0, a - ctx):a]
        rraw = raw[b:b + ctx]
        lmid = auto_tune.f0_to_midi(lraw) if len(lraw) else np.asarray([])
        rmid = auto_tune.f0_to_midi(rraw) if len(rraw) else np.asarray([])
        lkeep = (lraw > 0) & (lmid > midi + 3.0)
        rkeep = (rraw > 0) & (rmid > midi + 3.0)
        left_midi = float(np.median(lmid[lkeep])) if np.any(lkeep) else pm
        right_midi = float(np.median(rmid[rkeep])) if np.any(rkeep) else nm
        if not np.isfinite(left_midi) or not np.isfinite(right_midi):
            continue
        floor = min(float(left_midi), float(right_midi)) - 0.8
        # include asymmetric transition frames just outside the detected dip (e.g. 46/48 MIDI frames at the edges)
        expand = 0
        while a > 0 and expand < 4 and raw[a - 1] > 0 and midi_all[a - 1] < floor:
            a -= 1; expand += 1
        expand = 0
        while b < len(raw) and expand < 4 and raw[b] > 0 and midi_all[b] < floor:
            b += 1; expand += 1
        left_hz = 440.0 * 2 ** ((float(left_midi) - 69) / 12.0)
        right_hz = 440.0 * 2 ** ((float(right_midi) - 69) / 12.0)
        out[a:b] = np.linspace(left_hz, right_hz, b - a)
        fixes.append({'a': int(a), 'b': int(b), 'fromMidi': round(float(midi), 2),
                      'toMidi': round(float((left_midi + right_midi) / 2), 2),
                      'dropSemitones': round(float(drop), 2)})
    return out, fixes


def repair_quiet_low_spans(f0: np.ndarray, energy_db: np.ndarray | None, *,
                           quiet_threshold_db: float = -45.0, max_dur_sec: float = 4.5,
                           min_dur_sec: float = 0.2) -> tuple[np.ndarray, list[dict]]:
    """Silence/breath gaps have no real pitch; RMVPE uv_interp can glide down to ~40 MIDI there.
    If a low-pitch span is mostly quiet, fill it by interpolating the surrounding sung pitches
    so the next word onset doesn't jump up an octave (e.g. 《有时候》 96-99s before “不”)."""
    raw = np.asarray(f0, dtype=np.float64)
    if energy_db is None or len(energy_db) < 2:
        return raw, []
    n = len(raw)
    e = np.interp(np.arange(n) / 100.0, np.arange(len(energy_db)) / 100.0, np.asarray(energy_db, dtype=np.float64))
    voiced = raw > 0
    if not voiced.any():
        return raw, []
    midi = np.where(voiced, auto_tune.f0_to_midi(np.maximum(raw, 1.0)), np.nan)
    med = float(np.nanmedian(midi))
    thr = min(46.0, med - 10.0)
    low = voiced & (midi < thr)
    active = e[e > -80]
    quiet_thr = quiet_threshold_db
    if active.size:
        quiet_thr = min(quiet_threshold_db, float(np.percentile(active, 70)) - 15.0)
    out = raw.copy()
    fixes: list[dict] = []
    i = 0
    while i < n:
        if not low[i]:
            i += 1
            continue
        a = i
        while i < n and low[i]:
            i += 1
        b = i
        # include the descending lead-in / rising recovery (up to 4.5s total)
        aa, bb = a, b
        while aa > 0 and voiced[aa - 1] and midi[aa - 1] > midi[aa] + 0.005 and (bb - aa) < int(max_dur_sec * 100):
            aa -= 1
        while bb < n and voiced[bb] and midi[bb] > midi[bb - 1] + 0.005 and (bb - aa) < int(max_dur_sec * 100):
            bb += 1
        dur = (bb - aa) / 100.0
        if dur < min_dur_sec:
            continue
        # only touch spans that are mostly quiet (genuine low notes have normal energy)
        quiet_frac = float((e[aa:bb] < quiet_thr).mean())
        if quiet_frac < 0.6:
            continue
        ctx = 15
        lseg = raw[max(0, aa - ctx):aa]
        rseg = raw[bb:bb + ctx]
        if not np.any(lseg > 0) or not np.any(rseg > 0):
            continue
        left_m = float(np.median(auto_tune.f0_to_midi(lseg[lseg > 0])))
        right_m = float(np.median(auto_tune.f0_to_midi(rseg[rseg > 0])))
        left_hz = 440.0 * 2 ** ((left_m - 69) / 12.0)
        right_hz = 440.0 * 2 ** ((right_m - 69) / 12.0)
        out[aa:bb] = np.linspace(left_hz, right_hz, bb - aa)
        fixes.append({'a': int(aa), 'b': int(bb), 'fromMinMidi': round(float(np.nanmin(midi[a:b])), 2),
                      'leftMidi': round(left_m, 2), 'rightMidi': round(right_m, 2),
                      'quietFraction': round(quiet_frac, 2), 'quietThresholdDb': round(quiet_thr, 1)})
    return out, fixes


def find_extreme_glides(f0: np.ndarray, *, min_drop: float = 15.0, min_rise: float = 8.0,
                        low_floor: float = 45.0, min_down_sec: float = 0.45,
                        max_rise_sec: float = 0.7, max_total_sec: float = 2.5) -> list[dict]:
    """Detect long V-shaped downward slides that end far below the vocal's normal range.
    RMVPE can slide down an octave on breathy/fry passages (e.g. 《有时候》 87.3-88.9s)."""
    notes = note_segments(np.asarray(f0, dtype=np.float64), min_frames=1)
    out: list[dict] = []
    i = 0
    while i < len(notes) - 2:
        j = i
        while j + 1 < len(notes) and notes[j + 1][2] < notes[j][2] - 0.15:
            j += 1
        if j > i and (notes[j][1] - notes[i][0]) / FPS >= min_down_sec:
            start_c, low_c = notes[i][2], notes[j][2]
            if start_c - low_c >= min_drop and low_c <= low_floor:
                k = j
                while k + 1 < len(notes) and notes[k + 1][2] > notes[k][2] + 0.15:
                    k += 1
                if k > j and (notes[k][1] - notes[j][0]) / FPS <= max_rise_sec:
                    rise = notes[k][2] - low_c
                    a, b = notes[i][0], notes[k][1]
                    if rise >= min_rise and (b - a) / FPS <= max_total_sec:
                        out.append({'a': int(a), 'b': int(b), 'startMidi': round(float(start_c), 2),
                                    'lowMidi': round(float(low_c), 2), 'endMidi': round(float(notes[k][2]), 2)})
                        i = k + 1
                        continue
        i += 1
    return out


def repair_extreme_glides(f0: np.ndarray, crepe_f0: np.ndarray | None = None, **kwargs) -> tuple[np.ndarray, list[dict]]:
    """Replace extreme V glides with a local reference (CREPE if sane, else context interpolation)."""
    raw = np.asarray(f0, dtype=np.float64)
    out = raw.copy()
    ref = np.asarray(crepe_f0, dtype=np.float64) if crepe_f0 is not None and len(crepe_f0) == len(raw) else None
    fixes: list[dict] = []
    for sp in find_extreme_glides(raw, **kwargs):
        a, b = sp['a'], sp['b']
        ctx = 30
        lseg = raw[max(0, a - ctx):a]
        rseg = raw[b:b + ctx]
        left = float(np.median(auto_tune.f0_to_midi(lseg[lseg > 0]))) if np.any(lseg > 0) else sp['startMidi']
        right = float(np.median(auto_tune.f0_to_midi(rseg[rseg > 0]))) if np.any(rseg > 0) else sp['endMidi']
        ctx_mid = (left + right) / 2.0
        source = 'interp'
        seg = None
        if ref is not None:
            cseg = ref[a:b].copy()
            cv = cseg > 0
            if cv.sum() >= max(3, (b - a) // 2):
                cm = auto_tune.f0_to_midi(cseg[cv])
                med = float(np.median(cm))
                # reject CREPE outliers (too far from surrounding context)
                if abs(med - ctx_mid) <= 12.0 and float(cm.min()) >= ctx_mid - 16.0 and float(cm.max()) <= ctx_mid + 14.0:
                    # fill any unvoiced gaps inside the span with interpolation
                    if not cv.all() and cv.any():
                        cseg = np.interp(np.arange(len(cseg)), np.where(cv)[0], cseg[cv])
                    seg = cseg
                    source = 'crepe'
        if seg is None:
            left_hz = 440.0 * 2 ** ((left - 69) / 12.0)
            right_hz = 440.0 * 2 ** ((right - 69) / 12.0)
            seg = np.linspace(left_hz, right_hz, b - a)
        out[a:b] = seg
        # tiny crossfade at the edges
        for k in range(min(3, (b - a) // 4)):
            w = (k + 1) / 4.0
            out[a + k] = raw[a + k] * (1 - w) + seg[k] * w if raw[a + k] > 0 else seg[k]
            out[b - 1 - k] = raw[b - 1 - k] * (1 - w) + seg[-1 - k] * w if raw[b - 1 - k] > 0 else seg[-1 - k]
        fixes.append({**sp, 'source': source, 'contextMidi': round(ctx_mid, 2)})
    return out, fixes


def repair_fast_rebounds(f0: np.ndarray, *, jump: float = 7.0, jump_span: int = 6,
                         low_max: float = 49.0, ctx: int = 100, max_len: int = 80) -> tuple[np.ndarray, list[dict]]:
    """Catch short extreme-low dips that immediately rebound by >=7 semitones within ~60ms.
    RMVPE (and sometimes CREPE) can drop an octave on a sustained vowel tail then jump back
    (e.g. 《有时候》 231.6-232.0s “候”). Replace with a smooth bridge between the high contexts."""
    raw = np.asarray(f0, dtype=np.float64)
    n = len(raw)
    out = raw.copy()
    if n == 0:
        return out, []
    midi = np.where(raw > 0, auto_tune.f0_to_midi(np.maximum(raw, 1.0)), np.nan)
    fixes: list[dict] = []
    i = 5
    while i < n - 3:
        if np.isfinite(midi[i]) and midi[i] <= low_max:
            post = np.nanmax(midi[i:min(n, i + jump_span)])
            if np.isfinite(post) and post - midi[i] >= jump:
                lwin = midi[max(0, i - ctx):i]
                rwin = midi[i + jump_span:min(n, i + jump_span + ctx)]
                lv = lwin[np.isfinite(lwin) & (lwin > midi[i] + 3.0)]
                rv = rwin[np.isfinite(rwin)]
                if len(lv) >= 3 and len(rv) >= 3:
                    lc = float(np.median(lv))
                    rc = float(np.median(rv))
                    if abs(lc - rc) <= 6.0 and midi[i] <= min(lc, rc) - jump:
                        floor = min(lc, rc) - 1.5
                        a = i
                        while a > 0 and np.isfinite(midi[a - 1]) and midi[a - 1] < floor and i - a < max_len:
                            a -= 1
                        b = min(n, i + jump_span)
                        left_hz = 440.0 * 2 ** ((lc - 69) / 12.0)
                        right_hz = 440.0 * 2 ** ((rc - 69) / 12.0)
                        out[a:b] = np.linspace(left_hz, right_hz, b - a)
                        fixes.append({'a': int(a), 'b': int(b), 'lowMidi': round(float(midi[i]), 2),
                                      'leftMidi': round(lc, 2), 'rightMidi': round(rc, 2)})
                        i = b + 2
                        continue
        i += 1
    return out, fixes


def repair_f0_glitches(f0: np.ndarray, *, max_glitch_frames: int = 3, min_excursion: float = 1.2,
                       endpoint_tol: float = 1.8) -> tuple[np.ndarray, list[dict]]:
    """只去掉 1~3 帧（10~30ms）的硬性音高跳刺（F0 提取偶发错误），不碰任何真实滑音/转音/下探。

    2026-12-19 修正：之前把 50~300ms 的旋律滑音也拉平了，听感不自然；真实起伏必须保留，
    只有 1~3 帧、前后立刻回到原音高的硬跳刺才桥接。
    """
    raw = np.asarray(f0, dtype=np.float64)
    out = raw.copy()
    fixes: list[dict] = []
    n = len(raw)
    voiced = raw > 0
    if n < 5:
        return out, fixes
    to_midi = lambda hz: 69.0 + 12.0 * np.log2(np.maximum(hz, 1e-9) / 440.0)
    i = 0
    while i < n:
        if not voiced[i]:
            i += 1
            continue
        a = i
        while i < n and voiced[i]:
            i += 1
        b = i
        m = to_midi(raw[a:b])
        L = len(m)
        if L < 7:
            continue
        win = min(51, L if L % 2 == 1 else L - 1)
        if win < 5:
            continue
        pad = win // 2
        padded = np.pad(m, (pad, pad), mode="edge")
        base = np.array([np.median(padded[j:j + win]) for j in range(L)])
        out_mask = np.abs(m - base) > min_excursion
        j = 0
        new_m = m.copy()
        while j < L:
            if not out_mask[j]:
                j += 1
                continue
            s = j
            while j < L and out_mask[j]:
                j += 1
            e = j
            if e - s > max_glitch_frames:
                continue
            has_l, has_r = s > 0, e < L
            if has_l and has_r:
                lv, rv = m[s - 1], m[e]
                if abs(lv - rv) > endpoint_tol:
                    continue
                new_m[s:e] = np.linspace(lv, rv, e - s + 2)[1:-1]
            elif (has_l or has_r) and (e - s) <= 4 and (e - s) < L // 3:
                ref = m[s - 1] if has_l else m[e]
                new_m[s:e] = ref
            else:
                continue
            fixes.append({"a": int(a + s), "b": int(a + e), "frames": int(e - s),
                          "fromMidiMin": round(float(m[s:e].min()), 2),
                          "fromMidiMax": round(float(m[s:e].max()), 2),
                          "toMidi": round(float(np.median(new_m[s:e])), 2)})
        if fixes and not np.array_equal(new_m, m):
            out[a:b] = 440.0 * 2.0 ** ((new_m - 69.0) / 12.0)
    return out, fixes


def build_auto_target(f0: np.ndarray, *, timeline: list[dict] | None = None, global_root: int = 0,
                      global_scale: str = 'chromatic', tolerance_cents: float = 10.0,
                      max_correction_cents: float = 50.0, strength: float = 0.85,
                      retune_ms: float = 40.0, transition_ms: float = 60.0,
                      min_note_frames: int = 8, preserve_vibrato: bool = True,
                      crepe_f0: np.ndarray | None = None,
                      energy_db: np.ndarray | None = None,
                      repairs: dict | None = None) -> tuple[np.ndarray, dict]:
    """Build the target F0 curve for DDSP-SVC conversion. Returns (target_f0, report)."""
    raw = np.asarray(f0, dtype=np.float64)
    n = len(raw)
    voiced = raw > 0
    flags = {'glitchRepair': True, 'quietLow': True, 'octaveDip': True, 'extremeGlide': True, 'fastRebound': True}
    if repairs:
        flags.update({k: bool(v) for k, v in repairs.items() if k in flags})
    raw, quiet_fixes = repair_quiet_low_spans(raw, energy_db) if flags['quietLow'] else (raw, [])
    voiced = raw > 0
    raw, octave_fixes = repair_octave_dips(raw) if flags['octaveDip'] else (raw, [])
    raw, glide_fixes = repair_extreme_glides(raw, crepe_f0=crepe_f0) if flags['extremeGlide'] else (raw, [])
    raw, rebound_fixes = repair_fast_rebounds(raw) if flags['fastRebound'] else (raw, [])
    raw, glitch_fixes = repair_f0_glitches(raw) if flags['glitchRepair'] else (raw, [])
    voiced = raw > 0
    target_f0 = raw.copy()
    if timeline is None:
        timeline = key_timeline(raw)
    notes = note_segments(raw, min_frames=min_note_frames)
    decisions: list[dict] = []
    delta_cents = np.zeros(n, dtype=np.float64)
    for a, b, center in notes:
        root, scale = _key_at(timeline, (a + b) // 2)
        pcs = auto_tune.scale_pitch_classes(root, scale)
        target_center, _pc = _nearest_scale_target(center, pcs)
        corr = target_center - center
        if abs(corr) * 100.0 <= tolerance_cents:
            status = 'within_tolerance'
            applied = 0.0
        elif abs(corr) * 100.0 > max_correction_cents:
            status = 'out_of_range'
            applied = 0.0
        else:
            status = 'corrected'
            applied = corr * max(0.0, min(1.0, strength))
        decisions.append({
            'a': int(a), 'b': int(b), 'root': int(root), 'scale': scale,
            'sungMidi': round(float(center), 3), 'targetMidi': round(float(target_center), 3),
            'correctionCents': round(applied * 100.0, 2), 'status': status,
        })
        if status == 'corrected' and abs(applied) > 1e-9:
            delta_cents[a:b] = applied * 100.0
    if retune_ms > 0 or transition_ms > 0:
        smooth = _smooth_correction_cents(voiced, delta_cents, retune_ms, transition_ms)
    else:
        smooth = delta_cents
    for i in range(n):
        if voiced[i]:
            target_f0[i] = raw[i] * (2.0 ** (smooth[i] / 1200.0))
        else:
            target_f0[i] = 0.0
    # 2026-12-20：「保留颤音」开关真正生效（之前只写进报告，是 placebo）。
    #   开（默认）→ 上面已经做的是「把整个音按修正量平移」，原唱音高颤动（颤音/滑音）保留；
    #   关 → 被修正的音直接压到准星（目标半音）上：音中间用目标频率（颤音被拉平），音头/音尾 3 帧（30ms）线性过渡避免台阶。
    #   容差内没被修正的音（within_tolerance）两种模式都不动。
    if not preserve_vibrato:
        for d in decisions:
            if d['status'] != 'corrected' or abs(d.get('correctionCents') or 0.0) <= 1e-9:
                continue
            a, b = max(0, int(d['a'])), min(n, int(d['b']))
            if b <= a:
                continue
            keep = raw[a:b] > 0
            if not keep.any():
                continue
            flat_hz = 440.0 * 2.0 ** ((float(d['targetMidi']) - 69.0) / 12.0)
            frames = np.arange(a, b)[keep]
            cur = target_f0[frames]
            w = np.ones(len(frames), dtype=np.float64)
            m = min(3, len(frames) // 2)
            if m > 0:
                ramp = (np.arange(m) + 0.5) / m
                w[:m] = ramp
                w[-m:] = ramp[::-1]
            target_f0[frames] = cur * (1.0 - w) + flat_hz * w
    abs_corr = [abs(d['correctionCents']) for d in decisions if d['status'] == 'corrected' and abs(d['correctionCents']) > 0]
    report = {
        'decisions': decisions,
        'summary': {
            'notesTotal': len(decisions),
            'notesCorrected': sum(1 for d in decisions if d['status'] == 'corrected'),
            'notesWithinTolerance': sum(1 for d in decisions if d['status'] == 'within_tolerance'),
            'notesOutOfRange': sum(1 for d in decisions if d['status'] == 'out_of_range'),
            'meanAbsCorrectionCents': round(float(np.mean(abs_corr)), 2) if abs_corr else 0.0,
            'maxAbsCorrectionCents': round(float(np.max(abs_corr)), 2) if abs_corr else 0.0,
        },
        'keyTimeline': [{k: s[k] for k in ('a', 'b', 'root', 'scale') if k in s} for s in timeline],
        'octaveDipFixes': octave_fixes,
        'quietLowFixes': quiet_fixes,
        'extremeGlideFixes': glide_fixes,
        'fastReboundFixes': rebound_fixes,
        'glitchFixes': glitch_fixes,
        'params': {'toleranceCents': tolerance_cents, 'maxCorrectionCents': max_correction_cents,
                   'strength': strength, 'retuneMs': retune_ms, 'transitionMs': transition_ms,
                   'preserveVibrato': bool(preserve_vibrato)},
        'repairs': flags,
    }
    return target_f0.astype(np.float32), report
