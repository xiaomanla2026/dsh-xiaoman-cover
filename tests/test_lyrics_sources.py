# -*- coding: utf-8 -*-
"""歌词来源顺序（QQ 音乐 → 网易云 → 酷狗）、多歌手机匹配与酷狗 LRC 清洗测试。

运行：python -m unittest tests/test_lyrics_sources.py -v
"""
import base64
import sys
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SING = ROOT / "assets" / "sing"
sys.path.insert(0, str(SING))

import lyrics


LRC = "\n".join([
    "[ti:因为爱情]",
    "[00:00.50]爱你爱你爱你爱你",
    "[00:02.00]想你念你每个夜晚",
    "[00:03.50]手牵手一起看星星",
    "[00:05.00]好不好我们一起走",
    "[00:06.50]就这样一直到永远",
    "[00:08.00]我们两个不会分开",
])
HEARD = "爱你爱你爱你爱你 想你念你每个夜晚 手牵手一起看星星 好不好我们一起走 就这样一直到永远 我们两个不会分开"
ARTISTS = [{"name": "陈奕迅/王菲"}]


def fake_features():
    n = 2000
    onsets = np.array([0.5, 2.0, 3.5, 5.0, 6.5, 8.0], dtype=float)
    return {"voiced": np.ones(n, bool), "rises": np.round(onsets * 100).astype(int), "peaks": onsets}


def cand(cid, source, name="因为爱情", artists=None):
    return {"id": cid, "name": name, "artists": artists if artists is not None else ARTISTS, "source": source}


class TestLyricsSources(unittest.TestCase):
    def test_artist_names_and_matches(self):
        self.assertTrue(lyrics._artist_matches("陈奕迅 王菲", ARTISTS))
        self.assertTrue(lyrics._artist_matches("陈奕迅/王菲", ARTISTS))
        self.assertTrue(lyrics._artist_matches("周杰伦 费玉清", [{"name": "费玉清"}]))
        self.assertTrue(lyrics._artist_matches("Taylor Swift feat. Ed Sheeran", [{"name": "Taylor Swift"}]))
        # 2026-12-30: 歌手串用连字符/横线并列（歌曲元数据常见「张靓颖-韩庚」）
        self.assertTrue(lyrics._artist_matches("张靓颖-韩庚", [{"name": "张靓颖"}, {"name": "韩庚"}]))
        self.assertTrue(lyrics._artist_matches("张靓颖-韩庚", [{"name": "张靓颖/韩庚"}]))
        self.assertTrue(lyrics._artist_matches("张靓颖—韩庚", [{"name": "韩庚"}]))
        self.assertEqual(lyrics._artist_names("A-Lin"), ["a-lin"])
        self.assertEqual(lyrics._artist_names("张靓颖-A-Lin"), ["张靓颖", "a-lin"])
        self.assertFalse(lyrics._artist_matches("周杰伦", ARTISTS))
        self.assertFalse(lyrics._artist_matches("", ARTISTS))

    def test_role_only_lines_dropped(self):
        lrc = "\n".join([
            "[00:10.63]男：",
            "[00:12.08]给你一张过去的CD",
            "[00:16.48]女：",
            "[00:17.00]男儿当自强",
            "[00:20.00]合：",
            "[00:21.00]听听那时我们的爱情",
        ])
        lines = lyrics.parse_lrc(lrc)
        self.assertEqual([w for _, w in lines], ["给你一张过去的CD", "男儿当自强", "听听那时我们的爱情"])
        self.assertEqual([t for t, _ in lines], [12.08, 17.0, 21.0])

    def test_kugou_search_packs_hash_and_duration(self):
        payload = {"data": {"info": [
            {"hash": "H1", "duration": 216, "songname": "因为爱情", "singername": "陈奕迅、王菲"},
            {"hash": "H2", "duration": 187, "songname": "<em>因为爱情</em> (独唱版)", "singername": "覆予"},
        ]}}
        with mock.patch.object(lyrics, "_kg_get", return_value=payload):
            got = lyrics.kugou_search("因为爱情")
        self.assertEqual(got[0]["id"], "H1|216000")
        self.assertEqual(got[0]["name"], "因为爱情")
        self.assertEqual([a["name"] for a in got[0]["artists"]], ["陈奕迅", "王菲"])
        self.assertEqual(got[1]["name"], "因为爱情 (独唱版)")

    def test_kugou_lyric_decodes_base64(self):
        content = base64.b64encode(LRC.encode("utf-8")).decode("ascii")
        calls = []

        def fake_get(url):
            calls.append(url)
            if "krcs.kugou.com" in url:
                return {"candidates": [{"id": "123", "accesskey": "KEY"}]}
            return {"content": content}

        with mock.patch.object(lyrics, "_kg_get", side_effect=fake_get):
            got = lyrics.kugou_lyric("H1|216000")
        self.assertIn("[00:00.50]爱你爱你爱你爱你", got)
        self.assertIn("hash=H1", calls[0])
        self.assertIn("duration=216000", calls[0])
        self.assertIn("id=123", calls[1])

    def test_pick_falls_back_to_kugou_when_qq_net_fail(self):
        with mock.patch.object(lyrics, "qq_search", side_effect=RuntimeError("500")), \
             mock.patch.object(lyrics, "net_search", return_value=[]), \
             mock.patch.object(lyrics, "kugou_search", return_value=[cand("H1|216000", "kugou")]), \
             mock.patch.object(lyrics, "kugou_lyric", return_value=LRC):
            lines, report = lyrics.pick("因为爱情", fake_features(), HEARD, artist="陈奕迅 王菲")
        self.assertEqual(report["source"], "kugou")
        self.assertTrue(report["found"])
        self.assertEqual(len(lines), 6)

    def test_pick_prefers_qq_before_net_and_kugou(self):
        qq = [cand("Q1", "qq")]
        net = [cand("N1", "net")]
        kg = [cand("H1|216000", "kugou")]
        with mock.patch.object(lyrics, "qq_search", return_value=qq), \
             mock.patch.object(lyrics, "qq_lyric", return_value=LRC), \
             mock.patch.object(lyrics, "net_search", return_value=net), \
             mock.patch.object(lyrics, "net_lyric", return_value=LRC), \
             mock.patch.object(lyrics, "kugou_search", return_value=kg), \
             mock.patch.object(lyrics, "kugou_lyric", return_value=LRC):
            lines, report = lyrics.pick("因为爱情", fake_features(), HEARD, artist="陈奕迅 王菲")
        self.assertEqual(report["source"], "qq")

    def test_pick_uses_net_when_qq_has_no_lyric(self):
        net = [cand("N1", "net")]
        with mock.patch.object(lyrics, "qq_search", return_value=[]), \
             mock.patch.object(lyrics, "net_search", return_value=net), \
             mock.patch.object(lyrics, "net_lyric", return_value=LRC), \
             mock.patch.object(lyrics, "kugou_search", return_value=[]):
            lines, report = lyrics.pick("因为爱情", fake_features(), HEARD, artist="陈奕迅 王菲")
        self.assertEqual(report["source"], "net")

    def test_pick_qq_retries_with_plain_title_when_artist_query_fails(self):
        seen = []

        def qq_search(q):
            seen.append(q)
            if q != "因为爱情":
                raise RuntimeError("500")
            return [cand("Q1", "qq")]

        with mock.patch.object(lyrics, "qq_search", side_effect=qq_search), \
             mock.patch.object(lyrics, "qq_lyric", return_value=LRC):
            lines, report = lyrics.pick("因为爱情", fake_features(), HEARD, artist="陈奕迅 王菲")
        self.assertEqual(seen, ["因为爱情 陈奕迅 王菲", "因为爱情"])
        self.assertEqual(report["source"], "qq")

    def test_pick_rejects_wrong_artist_for_all_sources(self):
        wrong = [cand("Q1", "qq", artists=[{"name": "别人"}])]
        with mock.patch.object(lyrics, "qq_search", return_value=wrong), \
             mock.patch.object(lyrics, "qq_lyric", return_value=LRC), \
             mock.patch.object(lyrics, "net_search", return_value=[]), \
             mock.patch.object(lyrics, "kugou_search", return_value=[]):
            lines, report = lyrics.pick("因为爱情", fake_features(), HEARD, artist="陈奕迅 王菲")
        self.assertFalse(report["found"])
        self.assertIn("别的歌手", report["reason"])


if __name__ == "__main__":
    unittest.main()
