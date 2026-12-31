# -*- coding: utf-8 -*-
"""f0_judge 投票单元测试（2026-12-31）：
- 原来的干声裁判等权多数票是主裁判（与旧版一致）：2:1 / 1:0 直接生效，不被置信度权重推翻
- 平票（两位裁判 1:1、或没有干声裁判）才用 置信度加权分 + 原曲自洽参考 来破；打平仍保守选 RMVPE
- 原曲参考必须自洽才有效；干声加权分差大时原曲不能参与；原曲不能翻干声多数票
- （实测整段换加权多数会在《因为爱情》改 2279 帧且有把对音改错的情况 → 只作 tie-break）
"""
import os
import sys
import unittest

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "bridge"))

import f0_judge  # noqa: E402


class F0WeightVoteTest(unittest.TestCase):
    def setUp(self):
        self.r = np.array([220.0])
        self.c = np.array([440.0])
        self.active = np.array([True])

    def test_majority_dry_votes_stay_primary(self):
        # 三位干声裁判 2:1 支持 r（就算支持 c 的那位置信度更高）→ 多数票不变，不按权重翻盘
        votes = [
            ("pitchy-sing", np.array([440.0]), np.array([0.9])),
            ("pesto", np.array([220.0]), np.array([0.3])),
            ("swiftf0", np.array([220.0]), np.array([0.8])),
        ]
        choose_c, info = f0_judge.decide(self.r, self.c, self.active, votes)
        self.assertFalse(bool(choose_c[0]))
        self.assertEqual(int(info["n_voters"][0]), 3)
        self.assertEqual(int(info["votes_c"][0]), 1)
        self.assertFalse(bool(info["tie"][0]))

    def test_unanimous_dry_votes_win(self):
        # 三位都支持 c（即使置信度低）→ 多数票直接选 c（旧行为一致）
        votes = [
            ("pitchy-sing", np.array([440.0]), np.array([0.1])),
            ("pesto", np.array([440.0]), np.array([0.1])),
            ("swiftf0", np.array([440.0]), np.array([0.1])),
        ]
        choose_c, info = f0_judge.decide(self.r, self.c, self.active, votes)
        self.assertTrue(bool(choose_c[0]))
        self.assertFalse(bool(info["tie"][0]))

    def test_tie_broken_by_confidence(self):
        # 只有两位裁判（PESTO 不可用）且 1:1 平票 → 置信度加权破平：PESTO 支持 r 时，高置信 Pitchy(0.4 先验) 压不过低置信 PESTO
        votes = [
            ("pitchy-sing", np.array([440.0]), np.array([0.9])),
            ("pesto", np.array([220.0]), np.array([0.2])),
        ]
        choose_c, info = f0_judge.decide(self.r, self.c, self.active, votes)
        # 0.4*0.9=0.36 < 1.0*0.2=0.2? 不，0.36>0.2 → 此处仍选 c
        self.assertTrue(bool(info["tie"][0]))
        self.assertTrue(bool(choose_c[0]))
        # Pitchy-Sing 高置信 vs SwiftF0 中等置信 → SwiftF0 更可信（1.0×0.5 > 0.4×0.9），保持 RMVPE
        votes_p = [
            ("pitchy-sing", np.array([440.0]), np.array([0.9])),
            ("swiftf0", np.array([220.0]), np.array([0.5])),
        ]
        choose_p, info_p = f0_judge.decide(self.r, self.c, self.active, votes_p)
        self.assertTrue(bool(info_p["tie"][0]))
        self.assertFalse(bool(choose_p[0]))
        self.assertTrue(bool(info["tie"][0]))
        # 反过来 → 选 r
        votes2 = [
            ("pitchy-sing", np.array([440.0]), np.array([0.2])),
            ("pesto", np.array([220.0]), np.array([0.9])),
        ]
        choose_c2, _ = f0_judge.decide(self.r, self.c, self.active, votes2)
        self.assertFalse(bool(choose_c2[0]))

    def test_default_weights_trust_swift_and_pesto_over_pitchy(self):
        # 哥哥 2026-12-31：Pitchy-Sing 可信度一直偏低；SwiftF0/PESTO 是判断 FCPE/RMVPE 差异的主力裁判
        w = f0_judge.WEIGHTS
        self.assertGreater(w["swiftf0"], w["pitchy-sing"])
        self.assertGreater(w["pesto"], w["pitchy-sing"])
        self.assertLess(w["orig"], w["swiftf0"])

    def test_tie_with_equal_confidence_keeps_rmvpe(self):
        votes = [
            ("a", np.array([440.0]), np.array([0.5])),
            ("b", np.array([220.0]), np.array([0.5])),
        ]
        choose_c, info = f0_judge.decide(self.r, self.c, self.active, votes, weights={"a": 1.0, "b": 1.0})
        self.assertTrue(bool(info["tie"][0]))
        self.assertFalse(bool(choose_c[0]))

    def test_combine_orig_requires_agreement(self):
        f0, conf = f0_judge.combine_orig(np.array([440.0]), np.array([0.9]), np.array([445.0]), np.array([0.8]))
        self.assertAlmostEqual(float(f0[0]), np.sqrt(440.0 * 445.0), places=3)
        self.assertAlmostEqual(float(conf[0]), 0.8)
        # 一个 440、一个 261（八度/伴奏）→ 原曲不可靠，弃权
        f0b, confb = f0_judge.combine_orig(np.array([440.0]), np.array([0.9]), np.array([261.0]), np.array([0.8]))
        self.assertEqual(float(confb[0]), 0.0)

    def test_orig_cannot_override_dry_majority(self):
        # 干声多数（2 票支持 r）→ 原曲支持 c 也不能翻盘
        votes = [
            ("pitchy-sing", np.array([220.0]), np.array([0.9])),
            ("pesto", np.array([220.0]), np.array([0.9])),
            ("swiftf0", np.array([440.0]), np.array([0.9])),
        ]
        orig = (np.array([440.0]), np.array([1.0]))
        choose_c, info = f0_judge.decide(self.r, self.c, self.active, votes, orig_vote=orig)
        self.assertFalse(bool(info["tie"][0]))
        self.assertFalse(bool(choose_c[0]))

    def test_orig_breaks_tie_only_when_dry_close(self):
        # 两位裁判 1:1 平票且加权分相等（0.9*0.5 vs 0.9*0.5 → 0）→ 原曲支持 c 破平
        votes = [
            ("pitchy-sing", np.array([440.0]), np.array([0.5])),
            ("pesto", np.array([220.0]), np.array([0.5])),
        ]
        choose_c, info = f0_judge.decide(
            self.r, self.c, self.active, votes,
            orig_vote=(np.array([440.0]), np.array([1.0])),
            weights={"pitchy-sing": 0.9, "pesto": 0.9, "orig": 0.9},
        )
        self.assertTrue(bool(info["tie"][0]))
        self.assertLessEqual(abs(float(info["dry_score"][0])), 0.6)
        self.assertTrue(bool(choose_c[0]))
        # 干声加权分差 >0.6 时，原曲不参与
        votes2 = [
            ("swiftf0", np.array([440.0]), np.array([0.9])),
            ("pesto", np.array([220.0]), np.array([0.05])),
        ]
        choose_c2, info2 = f0_judge.decide(
            self.r, self.c, self.active, votes2,
            orig_vote=(np.array([220.0]), np.array([1.0])),
        )
        self.assertTrue(bool(info2["tie"][0]))
        self.assertGreater(abs(float(info2["dry_score"][0])), 0.6)
        self.assertTrue(bool(choose_c2[0]))

    def test_no_dry_voter_uses_weighted_orig_as_tiebreak(self):
        # 没有干声裁判（全部缺省/失败）→ 算平票，原曲自洽支持 c 时可作 tie-break；无原曲则选 r
        choose0, info0 = f0_judge.decide(self.r, self.c, self.active, [])
        self.assertTrue(bool(info0["tie"][0]))
        self.assertFalse(bool(choose0[0]))
        choose1, _ = f0_judge.decide(
            self.r, self.c, self.active, [],
            orig_vote=(np.array([440.0]), np.array([1.0])),
        )
        self.assertTrue(bool(choose1[0]))


if __name__ == "__main__":
    unittest.main()
