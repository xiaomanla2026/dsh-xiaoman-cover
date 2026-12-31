# -*- coding: utf-8 -*-
"""F0 裁判的投票（纯 numpy，供 f0_server.py 与单元测试共用）。

设计（2026-12-31，哥哥定：FCPE / RMVPE 是两个主候选，RMVPE 默认；其他裁判只是判断这俩谁更准，**只作 tie-break，不动原来的干声主裁判**）：
- 主裁判 = 原来的干声裁判等权多数票（与旧版行为一致：每位裁判 1 票，谁离候选近投谁）。
- 平票（两位裁判 1:1、或没有干声裁判）才用置信度加权分 + 原曲参考来破：
  权重 = 模型基础权重 × 该帧置信度。基础权重为先验值：**SwiftF0 / PESTO 为主力裁判（1.0），
  Pitchy-Sing 一直偏低（0.4）；原曲参考（带伴奏）0.45**。
  说明（哥哥 2026-12-31）：以前试过几个音高提取器，FCPE 和 RMVPE 各会有一两处小问题但不同处，
  SwiftF0 还行但小声/背景杂音会被带出来，所以默认仍是 RMVPE，加裁判来判断 FCPE/RMVPE 的差异；
  裁判本身从不作为第三个音高来源。
- 原曲参考（带伴奏）必须自洽（两种原曲估计互相吻合）才计票；且只在平票帧参与，干声加权分差 >0.6 时也不能参与。
- 平票且加权分也打平 → 保守选 RMVPE（r），维持原行为。
- 2026-12-31 实测（《因为爱情》，带原曲 55s / 不带 12s）：整段换成置信度加权多数会改 2279 帧（2260 帧 >100c），
  对照干声 pyin 并不稳定（抽样有把 200→437Hz、530→288Hz 改错的）→ 不采用；只在平票时生效，默认结果与旧版一致。
"""
from __future__ import annotations

import numpy as np

# 基础权重（先验；SwiftF0 / PESTO 为主力裁判，Pitchy-Sing 历史上可信度偏低；原曲参考低于干声裁判）
WEIGHTS = {
    "swiftf0": 1.0,
    "pesto": 1.0,
    "pitchy-sing": 0.4,
    "orig": 0.45,
}

# 裁判给出的音高离某个候选超过这么多音分 → 弃权（不硬算进任何一边）
NEAR_CENTS = 120.0
# 原曲两种独立估计互相差超过这么多音分 → 认为原曲不可靠，不给票
ORIG_AGREE_CENTS = 100.0


def _cents(a, b):
    return np.abs(np.log2(np.maximum(a, 1e-9) / np.maximum(b, 1e-9))) * 1200.0


def voter_weights(r, c, pitch, conf, base_w, near_cents=NEAR_CENTS):
    """单个裁判的支持权重：(toward_c, toward_r)。pitch/conf/r/c 均为等长数组。"""
    p = np.asarray(pitch, dtype=np.float64)
    cf = np.clip(np.asarray(conf, dtype=np.float64), 0.0, 1.0)
    voiced = (cf > 0.0) & (p > 1.0)
    dr = _cents(p, r)
    dc = _cents(p, c)
    closer_c = dc < dr
    nearest = np.minimum(dc, dr)
    trusted = voiced & (nearest <= near_cents)
    w = np.where(trusted, base_w * cf, 0.0)
    return np.where(trusted & closer_c, w, 0.0), np.where(trusted & ~closer_c, w, 0.0)


def combine_orig(f0_a, conf_a, f0_b, conf_b, agree_cents=ORIG_AGREE_CENTS):
    """原曲两种独立估计（如带通 pyin + PESTO）合并：
    只有两路都有声、且互相差 ≤ agree_cents 才认为原曲自洽；否则该帧原曲弃权（conf=0）。"""
    a = np.asarray(f0_a, dtype=np.float64)
    b = np.asarray(f0_b, dtype=np.float64)
    ca = np.clip(np.asarray(conf_a, dtype=np.float64), 0.0, 1.0)
    cb = np.clip(np.asarray(conf_b, dtype=np.float64), 0.0, 1.0)
    ok = (ca > 0.0) & (cb > 0.0) & (a > 1.0) & (b > 1.0) & (_cents(a, b) <= agree_cents)
    f0 = np.where(ok, np.sqrt(np.maximum(a, 1.0) * np.maximum(b, 1.0)), 0.0)
    conf = np.where(ok, np.minimum(ca, cb), 0.0)
    return f0, conf


def decide(r, c, active, ref_votes, orig_vote=None, near_cents=NEAR_CENTS, weights=None,
           orig_gate=0.6):
    """加权裁决。

    r, c: RMVPE / FCPE 两个候选（数组）
    active: bool 数组，只有两候选相差 >300 音分的帧才需要裁决
    ref_votes: [(model_name, pitch, conf), ...] 干声裁判
    orig_vote: 可选 (pitch, conf)，原曲参考（已自洽合并；不自洽的帧 conf=0）
    orig_gate: 平票帧上干声加权分差超过它时原曲不能参与
    返回 (choose_c, info)：choose_c 为 True 的 active 帧选 FCPE(c)，否则保持 RMVPE(r)。
    """
    wmap = dict(WEIGHTS if weights is None else weights)
    r = np.asarray(r, dtype=np.float64)
    c = np.asarray(c, dtype=np.float64)
    active = np.asarray(active, dtype=bool)
    votes_c = np.zeros(len(r), dtype=np.int32)
    score = np.zeros(len(r), dtype=np.float64)
    dry_score = np.zeros(len(r), dtype=np.float64)
    total_w = np.zeros(len(r), dtype=np.float64)
    per = {}
    # 主裁判：与旧版完全一致的等权多数票（每位裁判 1 票，谁近投谁；不看置信度/不弃权）
    for _name, pitch, _conf in ref_votes:
        p = np.asarray(pitch, dtype=np.float64)
        votes_c += (_cents(p, c) < _cents(p, r)).astype(np.int32)
    n_voters = np.full(len(r), len(ref_votes), dtype=np.int32)
    for name, pitch, conf in ref_votes:
        base = float(wmap.get(name, 0.7))
        wc, wr = voter_weights(r, c, pitch, conf, base, near_cents)
        delta = wc - wr
        dry_score += delta
        total_w += wc + wr
        per[name] = float(np.sum(np.abs(delta[active]))) if active.any() else 0.0
    primary_c = active & (votes_c * 2 > n_voters)
    primary_r = active & (votes_c * 2 < n_voters)
    tie = active & ~primary_c & ~primary_r
    orig_score = np.zeros(len(r), dtype=np.float64)
    if orig_vote is not None:
        op, oc = orig_vote
        base = float(wmap.get("orig", 0.45))
        wc, wr = voter_weights(r, c, op, oc, base, near_cents)
        orig_score = wc - wr
        per["orig"] = float(np.sum(np.abs(orig_score[active]))) if active.any() else 0.0
        # 只在平票帧参与；干声加权分差大（>orig_gate）时原曲不能参与
        use_orig = tie & (np.abs(dry_score) <= float(orig_gate))
        score = dry_score + np.where(use_orig, orig_score, 0.0)
    else:
        score = dry_score
    choose_c = primary_c | (tie & (score > 0.0))
    info = {
        "score": score,
        "dry_score": dry_score,
        "orig_score": orig_score,
        "total_w": total_w,
        "votes_c": votes_c,
        "n_voters": n_voters,
        "primary_c": primary_c,
        "tie": tie,
        "per": per,
        "changed": int(np.sum(choose_c)),
    }
    return choose_c, info
