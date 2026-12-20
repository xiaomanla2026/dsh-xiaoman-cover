"""回归测试：不依赖模型/显卡的纯函数——歌词解析、选调、伴奏升降调。

跑法：python -m unittest tests/test_pipeline.py -v
（需要 numpy；lyrics 模块 import librosa/soundfile，装了才能跑）
"""
import sys
import unittest
from pathlib import Path

SING = Path(__file__).resolve().parent.parent / "assets" / "sing"
sys.path.insert(0, str(SING))


class TestParseLrc(unittest.TestCase):
    def setUp(self):
        import lyrics
        self.lrc = lyrics

    def test_standard(self):
        text = "[00:12.34]第一句\n[01:02.5]第二句"
        lines = self.lrc.parse_lrc(text)
        self.assertEqual(len(lines), 2)
        self.assertAlmostEqual(lines[0][0], 12.34, places=2)
        self.assertAlmostEqual(lines[1][0], 62.5, places=2)
        self.assertEqual(lines[0][1], "第一句")

    def test_multiple_stamps_repeat(self):
        text = "[00:10.00][00:50.00]副歌"
        lines = self.lrc.parse_lrc(text)
        self.assertEqual([l[0] for l in lines], [10.0, 50.0])

    def test_drop_credits_and_blank(self):
        text = "作词: 某某\n[00:01.00]真的歌词\n\n[00:02.00]"
        lines = self.lrc.parse_lrc(text)
        self.assertEqual(lines, [[1.0, "真的歌词"]])

    def test_sorted(self):
        text = "[00:30.00]后\n[00:10.00]前"
        lines = self.lrc.parse_lrc(text)
        self.assertEqual(lines[0][1], "前")


class TestTitleHelpers(unittest.TestCase):
    def setUp(self):
        import lyrics
        self.lrc = lyrics

    def test_bare_removes_brackets(self):
        self.assertEqual(self.lrc.bare("晴天【Hi-Res无损音质】"), "晴天")

    def test_bare_keeps_normal(self):
        self.assertEqual(self.lrc.bare("后来"), "后来")

    def test_same_name(self):
        self.assertTrue(self.lrc.same_name("晴天", "晴天"))
        self.assertFalse(self.lrc.same_name("晴天", "七里香"))


class TestTokens(unittest.TestCase):
    def setUp(self):
        import lyrics
        self.lrc = lyrics

    def test_cjk_per_char(self):
        self.assertEqual(self.lrc.tokens("晴天"), ["晴", "天"])

    def test_english_per_word(self):
        out = self.lrc.tokens("I am yours")
        self.assertEqual(out, ["I ", "am ", "yours"])

    def test_mixed(self):
        out = self.lrc.tokens("爱 Love")
        self.assertEqual(out, ["爱 ", "Love"])


class TestChooseKey(unittest.TestCase):
    def setUp(self):
        import numpy as np
        import prepare
        self.np = np
        self.prep = prepare

    def test_all_a4_keeps_key(self):
        # 2026-12-19: 自动定调默认永远选原调 0，不再自动升调/移伴奏
        f0 = self.np.full(1000, 440.0)
        key, median, scores = self.prep.choose_key(f0)
        self.assertEqual(key, 0)
        self.assertEqual(list(scores), ["0"])
        self.assertAlmostEqual(median, 440.0, places=1)

    def test_auto_key_never_raises_even_for_low_notes(self):
        # 低音本来会被优先升调，现在默认策略必须保持原调
        f0 = self.np.full(1000, 130.81)  # C3
        key, median, scores = self.prep.choose_key(f0)
        self.assertEqual(key, 0)
        self.assertEqual(scores, {"0": scores["0"]})
        self.assertAlmostEqual(median, 130.81, places=1)

    def test_no_singing_returns_zero(self):
        f0 = self.np.zeros(100)
        key, median, scores = self.prep.choose_key(f0)
        self.assertEqual(key, 0)
        self.assertEqual(scores, {})

    def test_backing_shift_matches_key(self):
        self.assertEqual(self.prep.backing_shift(0), 0)
        self.assertEqual(self.prep.backing_shift(2), 2)


class TestStemPicking(unittest.TestCase):
    def setUp(self):
        import tempfile
        import prepare
        self.prep = prepare
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_deux_prefers_model_instrumental_over_subtracted(self):
        # MSST 的 instrumental.wav 是 mix−vocals；deux 真正的直出伴奏是 Instrumental_from_model.wav
        (self.dir / 'Vocals.wav').write_bytes(b'x')
        (self.dir / 'instrumental.wav').write_bytes(b'x')
        (self.dir / 'Instrumental_from_model.wav').write_bytes(b'x')
        self.assertEqual(self.prep.pick_msst_instrumental(self.dir).name, 'Instrumental_from_model.wav')

    def test_uvr6_karaoke_prefers_explicit_lead_back_labels(self):
        # 伴唱比主唱响也不能互换：按 Lead/Back 标签选，不按响度
        (self.dir / '1_song_(Back Instrum).wav').write_bytes(b'x')
        (self.dir / '1_song_(Lead).wav').write_bytes(b'x')
        lead, back = self.prep.uvr6_karaoke_pick(self.dir)
        self.assertEqual(lead.name, '1_song_(Lead).wav')
        self.assertEqual(back.name, '1_song_(Back Instrum).wav')

    def test_collect_inst_stems_handles_msst_nested_and_skips_ensemble_intermediate(self):
        msst = self.dir / 'msst_out' / 'a'
        msst.mkdir(parents=True)
        for n in ('vocals.wav', 'drums.wav', 'bass.wav', 'other.wav', 'piano.wav', 'guitar.wav'):
            (msst / n).write_bytes(b'x')
        uvr = self.dir / 'uvr_out'
        uvr.mkdir()
        (uvr / '1_mix_(Vocals).wav').write_bytes(b'x')
        (uvr / '1_mix_(Instrumental).wav').write_bytes(b'x')
        ens = uvr / 'Ensembled_Outputs_1'
        ens.mkdir()
        (ens / '1_mix_ModelA_(Instrumental).wav').write_bytes(b'x')
        (ens / '1_mix_ModelB_(Instrumental).wav').write_bytes(b'x')
        self.assertEqual({p.name for p in self.prep.collect_inst_stems(self.dir / 'msst_out')},
                         {'drums.wav', 'bass.wav', 'other.wav', 'piano.wav', 'guitar.wav'})
        self.assertEqual({p.name for p in self.prep.collect_inst_stems(uvr)}, {'1_mix_(Instrumental).wav'})

    def test_uvr6_karaoke_vocals_instrumental_uses_labels_not_loudness(self):
        # (Vocals)=主唱、(Instrumental)=伴唱；实测 5 个模型都如此，不再靠响度
        (self.dir / '1_song_(Instrumental).wav').write_bytes(b'x')
        (self.dir / '1_song_(Vocals).wav').write_bytes(b'x')
        lead, back = self.prep.uvr6_karaoke_pick(self.dir)
        self.assertEqual(lead.name, '1_song_(Vocals).wav')
        self.assertEqual(back.name, '1_song_(Instrumental).wav')

    def test_uvr6_pick_prefers_top_level_merged(self):
        (self.dir / '1_mix_(Vocals).wav').write_bytes(b'x')
        nested = self.dir / 'Ensembled_Outputs_1'
        nested.mkdir()
        (nested / '1_mix_ModelA_(Vocals).wav').write_bytes(b'x')
        self.assertEqual(self.prep.pick_uvr6(self.dir, 'vocals').name, '1_mix_(Vocals).wav')


class TestLyricsReviewFixes(unittest.TestCase):
    def test_dialogue_with_colon_is_not_credit_but_credit_is_dropped(self):
        import lyrics
        raw = "[00:00.00]作词 : 某某\n[00:02.00]你说：我爱你\n[00:05.00]我说：再见\n[00:08.00]编曲：某某\n"
        got = lyrics.parse_lrc(raw)
        self.assertEqual([x[1] for x in got], ["你说：我爱你", "我说：再见"])
        self.assertFalse(lyrics.is_credit("你说：我爱你"))
        self.assertTrue(lyrics.is_credit("作词 : 某某"))

    def test_bom_lrc_first_line_kept(self):
        import lyrics
        got = lyrics.parse_lrc("\ufeff[00:01.00]第一句\n[00:03.00]第二句\n")
        self.assertEqual([x[1] for x in got], ["第一句", "第二句"])

    def test_align_without_heard_returns_not_found(self):
        import lyrics
        lines, rep = lyrics.align(["你好世界", "第二句歌词"], [])
        self.assertEqual(lines, [])
        self.assertFalse(rep["found"])


class TestAutoTuneGuard(unittest.TestCase):
    """2026-12-18 pitchlab：全自动调性置信度 + OpenTune 前后对比回退。"""
    def setUp(self):
        import numpy as np
        import auto_tune
        self.np = np
        self.at = auto_tune

    @staticmethod
    def hz(m):
        return 440.0 * 2 ** ((m - 69) / 12)

    def melody(self, seq, frames=30):
        out = []
        for m in seq:
            out += [self.hz(m)] * frames
        return self.np.asarray(out, dtype=float)

    def test_c_major_detected_with_confidence(self):
        r = self.at.estimate_key_from_f0(self.melody([60, 62, 64, 65, 67, 69, 71, 72, 67, 64, 60, 67]))
        self.assertEqual((r["root"], r["scale"]), (0, "major"))
        self.assertFalse(r["fallback"])
        self.assertGreaterEqual(r["confidence"], 0.8)

    def test_a_minor_detected(self):
        r = self.at.estimate_key_from_f0(self.melody([69, 72, 76, 72, 69, 71, 72, 69, 64, 69, 72, 69]))
        self.assertEqual((r["root"], r["scale"]), (9, "minor"))
        self.assertFalse(r["fallback"])

    def test_chromatic_sequence_falls_back_to_chromatic(self):
        seq = list(range(60, 72)) * 2
        r = self.at.estimate_key_from_f0(self.melody(seq))
        self.assertTrue(r["fallback"])
        self.assertEqual(r["scale"], "chromatic")
        self.assertIn("Chromatic", r["reason"])

    def test_too_short_falls_back(self):
        r = self.at.estimate_key_from_f0(self.melody([69], frames=10))
        self.assertTrue(r["fallback"])
        self.assertEqual(r["scale"], "chromatic")

    def test_guard_accepts_real_improvement(self):
        rng = self.np.random.default_rng(2)
        n = 400
        truth = self.np.resize(self.melody([60, 64, 67, 72, 67, 64]), n)
        off = truth * 2 ** (rng.normal(0, 0.25, n) / 12)
        after = truth * 2 ** (rng.normal(0, 0.04, n) / 12)
        r = self.at.compare_tuning(off, after, root=0, scale="major")
        self.assertTrue(r["ok"], r["reason"])
        self.assertLess(r["metrics"]["errorAfterCents"], r["metrics"]["errorBeforeCents"])

    def test_guard_rejects_worse_pitch(self):
        rng = self.np.random.default_rng(3)
        n = 400
        truth = self.np.resize(self.melody([60, 64, 67, 72]), n)
        off = truth * 2 ** (rng.normal(0, 0.15, n) / 12)
        worse = truth * 2 ** (rng.normal(0, 0.55, n) / 12)
        r = self.at.compare_tuning(off, worse, root=0, scale="major")
        self.assertFalse(r["ok"])
        self.assertIn("反而变差", r["reason"])

    def test_guard_rejects_flattened_vibrato(self):
        n = 300
        t = self.np.arange(n)
        vib = self.hz(69 + 0.3 * self.np.sin(2 * self.np.pi * 7.0 * t / 100.0))
        flat = self.hz(self.np.full(n, 69.0))
        r = self.at.compare_tuning(vib, flat, root=9, scale="chromatic")
        self.assertFalse(r["ok"])
        self.assertIn("颤音", r["reason"])
        self.assertGreater(r["metrics"]["vibratoBeforeCents"], 20.0)

    def test_guard_rejects_duration_mismatch(self):
        steady = self.melody([69], frames=200)
        r = self.at.compare_tuning(steady, steady[:150], root=9, scale="chromatic")
        self.assertFalse(r["ok"])
        self.assertIn("时长", r["reason"])

    def test_guard_rejects_introduced_octave_jumps(self):
        base = self.melody([69], frames=120)
        bad = base.copy()
        bad[30] = self.hz(81)
        bad[80] = self.hz(57)
        r = self.at.compare_tuning(base, bad, root=9, scale="chromatic", max_error_increase_cents=999)
        self.assertFalse(r["ok"])
        self.assertIn("八度", r["reason"])


class TestAutoPitchEngine(unittest.TestCase):
    """2026-12-18 pitchlab：自己的全自动 F0 域修音引擎。"""
    def setUp(self):
        import numpy as np
        import auto_pitch
        self.np = np
        self.ap = auto_pitch

    @staticmethod
    def hz(m):
        return 440.0 * 2 ** ((m - 69) / 12)

    def test_segments_ignore_spike_and_short_dropout(self):
        f0 = np = self.np
        seq = [self.hz(69)] * 12 + [self.hz(81)] + [self.hz(69)] * 12
        segs = self.ap.note_segments(self.np.asarray(seq))
        self.assertEqual(len(segs), 1)
        self.assertAlmostEqual(segs[0][2], 69.0, places=3)
        seq2 = [self.hz(69)] * 10 + [0] * 3 + [self.hz(69)] * 10
        segs2 = self.ap.note_segments(self.np.asarray(seq2))
        self.assertEqual(len(segs2), 1)

    def test_target_moves_note_center_with_strength_and_preserves_vibrato(self):
        n = 200
        t = self.np.arange(n)
        raw = self.hz(64.3 + 0.2 * self.np.sin(2 * self.np.pi * 7.0 * t / 100.0))  # E4 +30c with vibrato
        tgt, rep = self.ap.build_auto_target(
            raw, timeline=[{"a": 0, "b": n, "root": 0, "scale": "major"}],
            retune_ms=0, transition_ms=0, tolerance_cents=10, strength=0.85)
        # note center 64.3 -> nearest C major note E4=64; correction = -0.3*0.85 = -0.255 semitone
        center_raw = float(self.np.median(69 + 12 * self.np.log2(raw / 440)))
        center_tgt = float(self.np.median(69 + 12 * self.np.log2(tgt / 440)))
        self.assertAlmostEqual(center_tgt, center_raw - 0.255, places=2)
        dev_raw = 69 + 12 * self.np.log2(raw / 440) - center_raw
        dev_tgt = 69 + 12 * self.np.log2(tgt / 440) - center_tgt
        self.assertGreater(float(self.np.corrcoef(dev_raw, dev_tgt)[0, 1]), 0.999)
        self.assertAlmostEqual(float(dev_tgt.std()), float(dev_raw.std()), places=2)
        self.assertEqual(rep["summary"]["notesCorrected"], 1)

    def test_tolerance_keeps_note_and_unvoiced_zero(self):
        raw = self.np.asarray([self.hz(64.08)] * 30 + [0] * 5 + [self.hz(64.3)] * 30)
        tgt, rep = self.ap.build_auto_target(
            raw, timeline=[{"a": 0, "b": len(raw), "root": 0, "scale": "major"}],
            retune_ms=0, transition_ms=0, tolerance_cents=10, strength=0.85)
        self.assertTrue(self.np.allclose(tgt[:30], raw[:30], rtol=0, atol=0.01))
        self.assertEqual(rep["summary"]["notesWithinTolerance"], 1)
        self.assertEqual(rep["summary"]["notesCorrected"], 1)
        self.assertTrue(self.np.all(tgt[30:35] == 0))

    def test_natural_smoothing_starts_near_raw_and_lands_close(self):
        raw = self.np.asarray([self.hz(64.3)] * 80)
        tgt, rep = self.ap.build_auto_target(
            raw, timeline=[{"a": 0, "b": 80, "root": 0, "scale": "major"}],
            retune_ms=40, transition_ms=60, tolerance_cents=10, strength=0.85)
        raw_m = float(69 + 12 * self.np.log2(raw[0] / 440))
        tgt0 = float(69 + 12 * self.np.log2(tgt[0] / 440))
        tgt_end = float(69 + 12 * self.np.log2(tgt[-1] / 440))
        self.assertLess(abs(tgt0 - raw_m), 0.05)       # S 曲线起步：第一帧几乎不动
        self.assertAlmostEqual(tgt_end, 64 + 0.3 * 0.15, places=2)  # 末尾接近 15% 保留的表达误差

    def test_explicit_key_timeline_per_section(self):
        # 前 2 秒 A# 大调音阶内的 A(69)，后 2 秒 D# 大调音阶内的 G#(68)
        raw = self.np.asarray([self.hz(69.2)] * 200 + [self.hz(68.2)] * 200)
        tl = [{"a": 0, "b": 200, "root": 10, "scale": "major"},
              {"a": 200, "b": 400, "root": 3, "scale": "major"}]
        tgt, rep = self.ap.build_auto_target(raw, timeline=tl, retune_ms=0, transition_ms=0, strength=1.0)
        dec = rep["decisions"]
        self.assertEqual([d["root"] for d in dec], [10, 3])
        self.assertEqual([d["scale"] for d in dec], ["major", "major"])
        # A# 大调的 A 音、D# 大调的 G# 音都在各自音阶内，只会被吸到最近的半音中心
        self.assertAlmostEqual(float(69 + 12 * self.np.log2(tgt[99] / 440)), 69.0, places=2)
        self.assertAlmostEqual(float(69 + 12 * self.np.log2(tgt[299] / 440)), 68.0, places=2)

    def test_key_timeline_ambiguous_defaults_chromatic(self):
        seq = [self.hz(m) for m in list(range(60, 72)) * 2 for _ in range(30)]
        f0 = self.np.asarray(seq)
        tl = self.ap.key_timeline(f0)
        self.assertEqual(len(tl), 1)
        self.assertEqual(tl[0]["scale"], "chromatic")

    def test_repair_octave_dip_between_same_notes(self):
        # 模拟《有时候》15.2s“有”字：短促掉到低八度，被前后同音高夹住
        f0 = self.np.asarray([self.hz(55.0)] * 30 + [self.hz(43.7)] * 17 + [self.hz(56.0)] * 30)
        fixed, fixes = self.ap.repair_octave_dips(f0)
        self.assertEqual(len(fixes), 1)
        self.assertEqual((fixes[0]["a"], fixes[0]["b"]), (30, 47))
        mid = 69 + 12 * self.np.log2(fixed[38:40] / 440)
        self.assertGreater(float(mid.mean()), 54.5)  # pulled back near neighbours
        # long low note must not be touched
        long_low = self.np.asarray([self.hz(55.0)] * 40 + [self.hz(43.7)] * 60 + [self.hz(56.0)] * 40)
        fixed2, fixes2 = self.ap.repair_octave_dips(long_low)
        self.assertEqual(len(fixes2), 0)
        self.assertTrue(self.np.allclose(fixed2, long_low))

    def test_extreme_glide_detected_and_repaired(self):
        # 模拟《有时候》88s“逃”：长时间逐半音下滑到极端低音(43)，再快速回到 55 附近
        down = list(range(60, 42, -1))
        frames = []
        for m in down:
            frames += [m] * 10
        for m in [44, 47, 50, 53, 56]:
            frames += [m] * 3
        f0 = self.np.asarray([self.hz(float(m)) for m in frames])
        spans = self.ap.find_extreme_glides(f0)
        self.assertEqual(len(spans), 1)
        fixed, fixes = self.ap.repair_extreme_glides(f0)
        self.assertEqual(len(fixes), 1)
        self.assertEqual(fixes[0]["source"], "interp")
        mid = int((fixes[0]["a"] + fixes[0]["b"]) / 2)
        self.assertGreater(float(self.ap.auto_tune.f0_to_midi(fixed[mid])), 48.0)

    def test_quiet_low_span_repaired_only_when_quiet(self):
        # 模拟《有时候》99s“不”字前：静音里 RMVPE 滑到低八度，起音才跳回正常
        f0 = self.np.asarray([self.hz(55.0)] * 60 + [self.hz(42.0)] * 40 + [self.hz(55.0)] * 60)
        quiet = self.np.asarray([-25.0] * 60 + [-100.0] * 40 + [-25.0] * 60)
        fixed, fixes = self.ap.repair_quiet_low_spans(f0, quiet)
        self.assertEqual(len(fixes), 1)
        mid = 80
        self.assertGreater(float(self.ap.auto_tune.f0_to_midi(fixed[mid])), 52.0)
        # a genuine loud low note must not be touched
        loud = self.np.asarray([-25.0] * 160)
        fixed2, fixes2 = self.ap.repair_quiet_low_spans(f0, loud)
        self.assertEqual(len(fixes2), 0)
        self.assertTrue(self.np.allclose(fixed2, f0))

    def test_fast_rebound_low_dip_repaired(self):
        # 模拟《有时候》231.6-232.0s“候”：持续下滑到 48，再在约 50ms 内弹回 61
        hi = [self.hz(57.0)] * 60
        glide = [self.hz(float(m)) for m in self.np.linspace(56.0, 48.0, 30)]
        low = [self.hz(48.0)] * 10
        jump = [self.hz(54.0)] * 2 + [self.hz(61.0)] * 2
        tail = [self.hz(62.0)] * 60
        f0 = self.np.asarray(hi + glide + low + jump + tail)
        fixed, fixes = self.ap.repair_fast_rebounds(f0)
        self.assertGreaterEqual(len(fixes), 1)
        mid = int((fixes[0]["a"] + fixes[0]["b"]) / 2)
        self.assertGreater(float(self.ap.auto_tune.f0_to_midi(fixed[mid])), 52.0)


if __name__ == "__main__":
    unittest.main()
