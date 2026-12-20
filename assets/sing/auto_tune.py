"""2026-12-18 pitchlab 全自动修音实验：
1) 从 F0/音频 chroma 自动估调性，给出置信度和低置信度降级（chromatic），避免整首按错调硬修；
2) OpenTune 前后 F0 质量对比（音准误差/颤音保留/八度跳变/时长/有效音高帧），更差就自动回退未修音版本。

纯 numpy，无 IO/模型依赖，可直接单测。F0 均为 10ms 一帧（Hz，0=无音高）。
"""
from __future__ import annotations

import math
import numpy as np

# Krumhansl–Kessler profiles (same values as the existing prepare.song_key)
PROFILE_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
PROFILE_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
SCALE_DEGREES = {
    'major': (0, 2, 4, 5, 7, 9, 11),
    'minor': (0, 2, 3, 5, 7, 8, 10),
    'chromatic': tuple(range(12)),
}
KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def scale_pitch_classes(root: int, scale: str) -> set[int]:
    root = int(root) % 12
    degs = SCALE_DEGREES.get(scale, SCALE_DEGREES['chromatic'])
    return {(root + d) % 12 for d in degs}


def f0_to_midi(f0: np.ndarray) -> np.ndarray:
    f0 = np.asarray(f0, dtype=np.float64)
    out = np.zeros_like(f0)
    m = f0 > 0
    out[m] = 69.0 + 12.0 * np.log2(f0[m] / 440.0)
    return out


def pitch_class_profile_from_f0(f0: np.ndarray, *, min_voiced_frames: int = 1, min_note_frames: int = 4) -> tuple[np.ndarray, int]:
    """Time-on-pitch histogram: each frame contributes cos(pi * distance-from-semitone-centre),
    and short transient runs (< min_note_frames) are ignored so slides/glitches don't vote.
    Returns (12-bin histogram, number of voiced frames used)."""
    f0 = np.asarray(f0, dtype=np.float64)
    midi = f0_to_midi(f0)
    voiced = f0 > 0
    if int(voiced.sum()) < min_voiced_frames:
        return np.zeros(12, dtype=np.float64), 0
    hist = np.zeros(12, dtype=np.float64)
    used = 0
    # work per contiguous voiced run, grouping runs of the same nearest semitone
    i = 0
    n = len(f0)
    while i < n:
        if not voiced[i]:
            i += 1
            continue
        s = i
        while i < n and voiced[i]:
            i += 1
        e = i
        # weight frames near semitone centre
        dist = np.abs(midi[s:e] - np.rint(midi[s:e]))  # 0..0.5
        w = np.clip(np.cos(np.pi * dist), 0.0, None)
        nearest = np.rint(midi[s:e]).astype(int)
        # group consecutive frames with the same nearest note; short runs don't vote
        j = 0
        while j < e - s:
            k = j + 1
            while k < e - s and nearest[k] == nearest[j]:
                k += 1
            if k - j >= min_note_frames:
                total_w = float(w[j:k].sum())
                if total_w > 0:
                    hist[nearest[j] % 12] += total_w
                    used += k - j
            j = k
    return hist, used


def _corr(a: np.ndarray, b: np.ndarray) -> float:
    a = np.asarray(a, dtype=np.float64)
    b = np.asarray(b, dtype=np.float64)
    if a.std() <= 1e-12 or b.std() <= 1e-12:
        return 0.0
    return float(np.corrcoef(a, b)[0, 1])


def _score_key_profile(hist: np.ndarray, *, min_score: float, min_margin: float, min_share: float, source: str, voiced_frames: int) -> dict:
    hist = np.asarray(hist, dtype=np.float64)
    if hist.sum() <= 0:
        return {'root': 0, 'scale': 'chromatic', 'confidence': 0.0, 'margin': 0.0, 'score': 0.0, 'share': 0.0,
                'fallback': True, 'reason': '没有可用的音高/音频分布', 'candidates': [], 'source': source, 'voicedFrames': int(voiced_frames)}
    total = float(hist.sum())
    candidates = []
    for root in range(12):
        for scale, tmpl in (('major', PROFILE_MAJOR), ('minor', PROFILE_MINOR)):
            pcs = scale_pitch_classes(root, scale)
            corr = _corr(np.roll(tmpl, root), hist)
            share = float(sum(hist[p] for p in pcs) / total)
            # share of singing actually landing on the scale is the robust part;
            # Krumhansl profile correlation breaks ties between overlapping scales.
            combo = 0.70 * share + 0.30 * corr
            candidates.append({'root': root, 'scale': scale, 'score': combo, 'share': share, 'corr': corr, 'signature': frozenset(pcs)})
    candidates.sort(key=lambda c: c['score'], reverse=True)
    best = candidates[0]
    # relative major/minor has the same pitch-class set and therefore the same notes to tune to:
    # do not treat it as disagreement; compare against best key with a *different* note set.
    other = next((c for c in candidates[1:] if c['signature'] != best['signature']), None)
    margin = float(best['score'] - (other['score'] if other else 0.0))
    abs_conf = float(np.clip((best['score'] - 0.55) / 0.35, 0.0, 1.0))
    margin_conf = float(np.clip(margin / 0.10, 0.0, 1.0))
    confidence = round(min(abs_conf, margin_conf), 3)
    fallback = bool(best['share'] < min_share or best['score'] < min_score or margin < min_margin)
    out = {
        'root': int(best['root']),
        'scale': 'chromatic' if fallback else best['scale'],
        'confidence': confidence,
        'margin': round(margin, 4),
        'score': round(float(best['score']), 4),
        'share': round(float(best['share']), 4),
        'corr': round(float(best['corr']), 4),
        'fallback': fallback,
        'reason': '' if not fallback else f'调性置信度不足（share={best["share"]:.2f}, score={best["score"]:.2f}, margin={margin:.3f}），改用 Chromatic 只修半音',
        'candidates': [{'root': c['root'], 'scale': c['scale'], 'score': round(c['score'], 4), 'share': round(c['share'], 4)} for c in candidates[:3]],
        'source': source,
        'voicedFrames': int(voiced_frames),
    }
    return out


def estimate_key_from_f0(f0: np.ndarray, *, min_score: float = 0.60, min_margin: float = 0.01, min_share: float = 0.68,
                         min_voiced_frames: int = 50, min_note_frames: int = 4) -> dict:
    hist, used = pitch_class_profile_from_f0(f0, min_voiced_frames=min_voiced_frames, min_note_frames=min_note_frames)
    if used == 0 or int((np.asarray(f0) > 0).sum()) < min_voiced_frames:
        return {'root': 0, 'scale': 'chromatic', 'confidence': 0.0, 'margin': 0.0, 'score': 0.0, 'share': 0.0,
                'fallback': True, 'reason': '有效演唱太短，无法可靠判断调性，改用 Chromatic', 'candidates': [], 'source': 'f0', 'voicedFrames': int((np.asarray(f0) > 0).sum())}
    return _score_key_profile(hist, min_score=min_score, min_margin=min_margin, min_share=min_share, source='f0', voiced_frames=used)


def estimate_key_from_chroma(chroma: np.ndarray, *, min_score: float = 0.60, min_margin: float = 0.01, min_share: float = 0.68) -> dict:
    hist = np.clip(np.asarray(chroma, dtype=np.float64).reshape(-1), 0.0, None)
    if len(hist) != 12 or hist.sum() <= 0:
        return {'root': 0, 'scale': 'chromatic', 'confidence': 0.0, 'margin': 0.0, 'score': 0.0, 'share': 0.0,
                'fallback': True, 'reason': '没有可用的音频调性分布，改用 Chromatic', 'candidates': [], 'source': 'chroma', 'voicedFrames': 0}
    return _score_key_profile(hist, min_score=min_score, min_margin=min_margin, min_share=min_share, source='chroma', voiced_frames=0)


def estimate_key(*, f0: np.ndarray | None = None, chroma: np.ndarray | None = None,
                 min_score: float = 0.60, min_margin: float = 0.01, min_share: float = 0.68, min_voiced_frames: int = 50) -> dict:
    """Prefer F0 (dry vocal pitch plan), fall back to chroma if the F0 track is too sparse."""
    if f0 is not None:
        res = estimate_key_from_f0(f0, min_score=min_score, min_margin=min_margin, min_share=min_share, min_voiced_frames=min_voiced_frames)
        if not res['fallback'] or chroma is None:
            return res
    if chroma is not None:
        return estimate_key_from_chroma(chroma, min_score=min_score, min_margin=min_margin, min_share=min_share)
    return estimate_key_from_f0(np.zeros(1))


def _cents_to_pitch_classes(midi: np.ndarray, pcs: set[int]) -> np.ndarray:
    midi = np.asarray(midi, dtype=np.float64)
    if not len(midi):
        return np.zeros(0, dtype=np.float64)
    best = np.full(len(midi), np.inf, dtype=np.float64)
    for pc in pcs:
        d = ((midi - pc + 6.0) % 12.0) - 6.0
        best = np.minimum(best, np.abs(d))
    return best * 100.0


def _vibrato_cents(midi: np.ndarray, voiced: np.ndarray) -> float:
    """Detect regular vibrato (3.5–9 Hz) inside same-note runs via a small Fourier projection.
    A steady off-pitch note or random frame jitter reads low; a real ~30 cent vibrato reads ~30 cents."""
    if not voiced.any():
        return 0.0
    vals = []
    weights = []
    i = 0
    n = len(midi)
    while i < n:
        if not voiced[i]:
            i += 1
            continue
        s = i
        while i < n and voiced[i]:
            i += 1
        seg = midi[s:i]
        near = np.rint(seg)
        j = 0
        while j < len(seg):
            k = j + 1
            while k < len(seg) and near[k] == near[j]:
                k += 1
            if k - j >= 20:
                res = (seg[j:k] - near[j:k]) * 100.0
                res = res - res.mean()
                t = np.arange(len(res)) / 100.0
                best_amp = 0.0
                for f in np.linspace(3.5, 9.0, 12):
                    # least-squares sinusoid amplitude at frequency f (cos + sin projection)
                    c = np.cos(2 * np.pi * f * t)
                    s = np.sin(2 * np.pi * f * t)
                    a = float(np.dot(res, c) * 2.0 / len(res))
                    b = float(np.dot(res, s) * 2.0 / len(res))
                    best_amp = max(best_amp, math.hypot(a, b))
                vals.append(best_amp)
                weights.append(k - j)
            j = k
    if not vals:
        return 0.0
    return float(np.average(vals, weights=weights))


def compare_tuning(before_f0: np.ndarray, after_f0: np.ndarray, *, root: int = 0, scale: str = 'chromatic',
                   min_measure_frames: int = 20, max_error_increase_cents: float = 0.5,
                   min_vibrato_ratio: float = 0.35, max_duration_delta_frames: int = 15,
                   max_octave_jump_increase: int = 2) -> dict:
    """Compare F0 of the converted vocal before vs after OpenTune.
    Returns {"ok": bool, "reason": str, "metrics": {...}}; ok=False means auto-fallback to the un-tuned audio."""
    b = np.asarray(before_f0, dtype=np.float64)
    a = np.asarray(after_f0, dtype=np.float64)
    n = min(len(b), len(a))
    b, a = b[:n], a[:n]
    vb, va = b > 0, a > 0
    mb, ma = f0_to_midi(b), f0_to_midi(a)
    both = vb & va
    pcs = scale_pitch_classes(root, scale)
    metrics = {
        'frames': int(n),
        'durationDeltaMs': round(abs(len(before_f0) - len(after_f0)) * 10.0, 1),
        'voicedBefore': int(vb.sum()),
        'voicedAfter': int(va.sum()),
        'bothFrames': int(both.sum()),
        'errorBeforeCents': None,
        'errorAfterCents': None,
        'errorImprovementCents': None,
        'meanAbsShiftCents': None,
        'changedRatio': None,
        'vibratoBeforeCents': None,
        'vibratoAfterCents': None,
        'vibratoRatio': None,
        'octaveJumpsBefore': 0,
        'octaveJumpsAfter': 0,
    }
    # adjacent-frame octave slips independent of alignment
    for midi, voiced in ((mb, vb), (ma, va)):
        jumps = 0
        for i in range(1, n):
            if voiced[i] and voiced[i - 1] and abs(midi[i] - midi[i - 1]) > 10.0:
                jumps += 1
        if midi is mb:
            metrics['octaveJumpsBefore'] = jumps
        else:
            metrics['octaveJumpsAfter'] = jumps

    if n < min_measure_frames or int(both.sum()) < min_measure_frames // 2:
        return {'ok': False, 'reason': '有效演唱帧太少，无法确认修音结果，回退未修音版本', 'metrics': metrics}
    eb = float(np.mean(_cents_to_pitch_classes(mb[both], pcs)))
    ea = float(np.mean(_cents_to_pitch_classes(ma[both], pcs)))
    shift = np.abs(ma[both] - mb[both]) * 100.0
    changed = float(np.mean(shift > 5.0))
    vb_c = _vibrato_cents(mb, both)
    va_c = _vibrato_cents(ma, both)
    metrics.update({
        'errorBeforeCents': round(eb, 2),
        'errorAfterCents': round(ea, 2),
        'errorImprovementCents': round(eb - ea, 2),
        'meanAbsShiftCents': round(float(np.mean(shift)), 2),
        'changedRatio': round(changed, 3),
        'vibratoBeforeCents': round(vb_c, 2),
        'vibratoAfterCents': round(va_c, 2),
        'vibratoRatio': round(va_c / vb_c, 3) if vb_c > 1e-6 else None,
    })
    if metrics['durationDeltaMs'] > max_duration_delta_frames * 10:
        return {'ok': False, 'reason': f'修音后时长变化 {metrics["durationDeltaMs"]:.0f}ms，回退未修音版本', 'metrics': metrics}
    if metrics['voicedBefore'] >= min_measure_frames and metrics['voicedAfter'] < metrics['voicedBefore'] * 0.6:
        return {'ok': False, 'reason': f'修音后有效音高帧明显减少（{metrics["voicedBefore"]}→{metrics["voicedAfter"]}），回退未修音版本', 'metrics': metrics}
    if ea > eb + max_error_increase_cents:
        return {'ok': False, 'reason': f'修音后音准反而变差（{eb:.1f}→{ea:.1f} cents），回退未修音版本', 'metrics': metrics}
    if ea >= eb - 0.2 and changed > 0.2:
        return {'ok': False, 'reason': f'修音没有带来可测的音准改善（{eb:.1f}→{ea:.1f} cents），回退未修音版本', 'metrics': metrics}
    if vb_c > 12.0 and metrics['vibratoRatio'] is not None and metrics['vibratoRatio'] < min_vibrato_ratio:
        return {'ok': False, 'reason': f'修音后颤音被明显抹平（{vb_c:.1f}→{va_c:.1f} cents），回退未修音版本', 'metrics': metrics}
    if metrics['octaveJumpsAfter'] > metrics['octaveJumpsBefore'] + max_octave_jump_increase:
        return {'ok': False, 'reason': f'修音后新增八度跳变（{metrics["octaveJumpsBefore"]}→{metrics["octaveJumpsAfter"]}），回退未修音版本', 'metrics': metrics}
    return {'ok': True, 'reason': '', 'metrics': metrics}


def key_name(root: int) -> str:
    return KEY_NAMES[int(root) % 12]
