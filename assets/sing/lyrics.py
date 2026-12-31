"""Lyrics: search QQ Music, NetEase and Kugou by title (in that order), first verify the words are from the song she sang, then pick the version whose line starts best match this dry vocal, align it to our audio, and compute the start time of every character.

Rules (all use only this song's dry vocal):
- Candidates: search by title with bracketed notes removed, take the first 12, drop ones whose title does not match, drop ones without per-line times; drop title lines like "title - artist".
- Verify words: ASR listens to the first two and a half minutes of the dry vocal; if the heard words (adjacent CJK characters, adjacent English words) cover less than MIN_TEXT of this lyric, it is a different song with the same title; drop it.
- Timing: shift the whole lyric (+-20 s, step 0.05 s) and count how many line starts fall within +-0.15 s of a vocal onset; the best shift's ratio is the score.
- Selection: among versions whose words match, take the one with the best timing score; below MIN_HIT treat it as not found: better no subtitles than misplaced or wrong-song subtitles.
- Per line: snap the start to the nearest syllable onset within +-0.6 s; the end is the last voiced place before the next line.
- Per character: spread voiced time in the line into an axis, place characters evenly, then snap each to the nearest syllable onset within +-0.12 s. One char per CJK character, one per English word.
On any error return empty; learning still completes.
"""

import base64
import json
import os
import re
import shutil
import subprocess

# CREATE_NO_WINDOW：后台补歌词时别让 ASR/ffmpeg 子进程在桌面上闪黑窗
_NO_WIN = 0x08000000 if os.name == "nt" else 0
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

API = "https://music.163.com/api"
QQ_API = "https://c.y.qq.com"
SR = 16000
HOP = 160                  # one frame per 10 ms
CANDIDATES = 12
MIN_HIT = 0.5              # require at least half the line starts to hit onsets
# what fraction of heard words must be in this lyric: measured on the library, correct songs 8%-83% (CJK) and 24%-84% (English), same-name other songs <=1% (CJK) and <=6% (English)
MIN_TEXT = {"cjk": 0.05, "latin": 0.15}


def get(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://music.163.com/"})
    return json.loads(urllib.request.urlopen(req, timeout=10).read())


def bare(title: str) -> str:
    """Strip bracketed notes and leading/trailing symbols from the title, for searching and matching"""
    t = re.sub(r"[（(【\[《「『].*?[）)】\]》」』]", "", title)
    return re.sub(r"\s+", " ", t).strip(" -_~·").lower()


def same_name(want: str, got: str) -> bool:
    a, b = bare(want), bare(got)
    return bool(a and b) and (a in b or b in a)


def _artist_names(artist: str) -> list[str]:
    """Split multi-singer strings into single names: 「陈奕迅 王菲」「陈奕迅/王菲」「周杰伦、费玉清」「A feat. B」."""
    t = re.sub(r"\s*(?:feat\.?|ft\.?|with)\s*", " ", artist or "", flags=re.I)
    # 2026-12-30: 「张靓颖-韩庚」这种连字符并列的中文歌手名也要拆开（否则整串去比「张靓颖/韩庚」永远不匹配 →
    # 后台补词拿不到 QQ 歌词，退到 ASR 只剩 0 行）。英文名自带的连字符（A-Lin）不拆：只在连字符一侧是汉字时拆。
    t = re.sub(r"(?<=[\u3400-\u9fff])\s*[-－—–]\s*|\s*[-－—–]\s*(?=[\u3400-\u9fff])", " ", t)
    return [b for b in (bare(x) for x in re.split(r"[\s/、,，;；&+]+", t)) if b]


def _artist_matches(artist: str, cand_artists: list[dict] | None) -> bool:
    """2026-12-30: 对唱/合唱歌手名匹配。库里对唱的 artist 是「陈奕迅 王菲」，候选歌手的 name 是「陈奕迅/王菲」，
    旧的整串包含判断永远不成立 → pick 不敢用歌词（《因为爱情》因此无歌词）。现在按单个歌手名匹配，任意一位对上即可。"""
    names = _artist_names(artist)
    if not names:
        return False
    for a in (cand_artists or []):
        got = bare(str(a.get("name") or ""))
        if got and any(n in got for n in names):
            return True
    return False


def _qq_get(url: str) -> dict:
    """QQ Music needs a y.qq.com Referer, otherwise it returns empty.
    2026-12-30: the endpoint returns HTTP 500 intermittently (same query fails then succeeds), retry with backoff."""
    import time
    last = None
    for k in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://y.qq.com/"})
            return json.loads(urllib.request.urlopen(req, timeout=10).read())
        except Exception as err:
            last = err
            if k < 2:
                time.sleep(0.4 * (k + 1))
    raise last


def qq_search(q: str) -> list[dict]:
    """Search songs on QQ Music: return candidates shaped like NetEase's (id / name / artists / source)

    NetEase often has only covers or live versions, or no original at all; QQ Music has far more rights and the original is usually the first hit.
    2026-12-30: client_search_cp now answers HTTP 500 most of the time (1/5 tries); search_for_qq_cp returns the same fields and
    stayed 5/5, so use it first and keep client_search_cp as fallback."""
    w = urllib.parse.quote(q)
    urls = [
        f"{QQ_API}/soso/fcgi-bin/search_for_qq_cp?w={w}&format=json&p=1&n={CANDIDATES}",
        f"{QQ_API}/soso/fcgi-bin/client_search_cp?w={w}&format=json&n={CANDIDATES}&cr=1&t=0",
    ]
    songs, last = None, None
    for u in urls:
        try:
            lst = ((_qq_get(u).get("data") or {}).get("song", {}).get("list")) or []
            if lst:
                songs = lst
                break
        except Exception as err:
            last = err
    if songs is None:
        raise last or RuntimeError("QQ 音乐搜索没有结果")
    return [{"id": s.get("songmid"), "name": s.get("songname") or "",
             "artists": [{"name": a.get("name", "")} for a in (s.get("singer") or [])],
             "source": "qq"}
            for s in songs if s.get("songmid")]


def qq_lyric(mid: str) -> str:
    """QQ Music lyrics, return LRC with newlines; some endpoints split lines with <br>, normalize that to newlines first"""
    if not mid:
        return ""
    url = (f"{QQ_API}/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid={urllib.parse.quote(str(mid))}"
           f"&format=json&nobase64=1&g_tk=5381")
    raw = _qq_get(url).get("lyric") or ""
    return raw.replace("<br>", "\n").replace("\\n", "\n")


def net_search(q: str) -> list[dict]:
    """Search songs on NetEase; add source to candidates so lyrics can be fetched by source later"""
    songs = get(f"{API}/search/get?s={urllib.parse.quote(q)}&type=1&limit={CANDIDATES}").get("result", {}).get("songs", [])
    return [dict(s, source="net") for s in songs]


def net_lyric(sid: str) -> str:
    return get(f"{API}/song/lyric?id={sid}&lv=1&tv=-1").get("lrc", {}).get("lyric", "")


_KG_HDR = "https://www.kugou.com/"


def _kg_get(url: str) -> dict:
    """Kugou JSON GET with a kugou Referer; retries once (intermittent errors)."""
    import time
    last = None
    for k in range(2):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": _KG_HDR})
            return json.loads(urllib.request.urlopen(req, timeout=10).read())
        except Exception as err:
            last = err
            if k < 1:
                time.sleep(0.4)
    raise last


def kugou_search(q: str) -> list[dict]:
    """Search songs on Kugou; the lyric API needs both hash and duration, so pack them into id as 'hash|duration_ms'.
    The search CDN certificate is wrong on some networks (this PC's SSL hostname mismatch), try https then http."""
    path = (f"/api/v3/search/song?format=json&keyword={urllib.parse.quote(q)}"
            f"&page=1&pagesize={CANDIDATES}&showtype=1")
    data, last = None, None
    for base in ("https://mobilecdn.kugou.com", "http://mobilecdn.kugou.com"):
        try:
            data = _kg_get(base + path)
            break
        except Exception as err:
            last = err
    if data is None:
        raise last
    info = (data.get("data") or {}).get("info") or []
    out = []
    for s in info:
        h = str(s.get("hash") or "")
        if not h:
            continue
        name = re.sub(r"</?em>", "", str(s.get("songname") or ""))
        sings = re.sub(r"</?em>", "", str(s.get("singername") or ""))
        out.append({"id": f"{h}|{int(float(s.get('duration') or 0) * 1000)}", "name": name,
                    "artists": [{"name": x.strip()} for x in re.split(r"[、,/&;]", sings) if x.strip()],
                    "source": "kugou"})
    return out


def kugou_lyric(cid: str) -> str:
    """Kugou lyric: hash|duration -> candidate (krcs) -> download fmt=lrc (base64 plain text)."""
    h, _, dur = str(cid).partition("|")
    if not h:
        return ""
    res = _kg_get(f"https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&hash={urllib.parse.quote(h)}"
                  f"&duration={urllib.parse.quote(dur or '0')}&lrctxt=1")
    for c in (res.get("candidates") or [])[:3]:
        try:
            j = _kg_get(f"https://lyrics.kugou.com/download?ver=1&client=pc&id={urllib.parse.quote(str(c.get('id') or ''))}"
                        f"&accesskey={urllib.parse.quote(str(c.get('accesskey') or ''))}&fmt=lrc&charset=utf8")
            txt = base64.b64decode(j.get("content") or "").decode("utf-8", "replace")
            if txt.strip():
                return txt
        except Exception:
            continue
    return ""


def lyric_of(report: dict) -> str:
    """Fetch the lyric version indicated by the source in the pick() report; prepare.py's second word-level pass needs it, so do not append QQ ids to NetEase URLs"""
    sid = report.get("id")
    src = report.get("source")
    if src == "qq":
        return qq_lyric(sid)
    if src == "kugou":
        return kugou_lyric(sid)
    return net_lyric(sid)


def text_lines(report: dict) -> list[str]:
    """Body lines of the selected lyric: drop title lines like "Manman Xihuan Ni - Karen Mok (Karen Mok)"

    QQ Music LRC's first line is often "title - artist"; it is not sung. The second word-level pass would take it as the first line,
    producing a -3 s lyric line before the dry vocal starts. pick() drops it once; fetching body lines must drop it again.
    """
    name = bare(report.get("name") or "")
    return [w for _, w in parse_lrc(lyric_of(report))
            if not (" - " in w and name and name in bare(w))]


_CREDIT_PREFIX = r"(?:人声|鼓|器乐|弦乐|管乐|木管|铜管|民乐|打击乐|吉他|贝斯|键盘|钢琴|合成器|和声|伴唱|合唱|主唱|领唱|配唱|录音|混音|母带|后期|音频|声音|音乐|制作|企划|宣传|发行|出品|视觉|封面|摄影|美术|设计|乐队|现场|弦乐组|管乐组|后期制作|音乐制作|制作公司)\s*"
_CREDIT_CN = r"作词|作曲|编曲|制作人|制作|监制|出品人|出品|发行|混音|录混|录音|录音师|录音工程师|录音室|录音棚|混音师|混音助理|母带|母带工程师|母带制作|和声|和声编写|和音|和音编写|伴唱|合唱|重唱|领唱|童声|配唱|配唱制作人|人声|人声编辑|声音编辑|音频编辑|吉他|吉他手|贝斯|贝斯手|鼓|鼓手|键盘|钢琴|合成器|弦乐|弦乐编写|管弦乐|小提琴|中提琴|大提琴|小提琴独奏|大提琴独奏|笛|琵琶|古筝|二胡|唢呐|箫|演唱|原唱|翻唱|说唱|音乐总监|艺术总监|制作统筹|企划|宣传|总策划|总监制|词|曲|OP|SP|Rap|Vocoder|录音制作|录音助理|录音统筹|混音制作|母带处理|声音设计|音频工程师|声音工程师|后期制作|音乐编辑|母带棚|混音棚|联合发行|统筹"
_CREDIT_SUFFIX = r"(?:工程师|助理|师|制作人|编写|监制|总监|编辑|统筹)?"
_CREDIT_EN = r"Lyricist|Lyricists|Composer|Composers|Composed(?:\s+by)?|Arranger|Arrangers|Arranged\s+by|Songwriter|Songwriters|Producer|Producers|Produced\s+by|Co[- ]?Produced\s+by|Executive\s+Producer|Mixed\s+by|Mix(?:ing)?\s+Engineer|Mastered\s+by|Mastering(?:\s+Engineer)?|Mastering\s+by|Mixing|Written\s+by|Words\s+by|Music\s+by|Lyrics?\s+by|Recorded\s+by|Recording(?:\s+Engineer)?|Engineered\s+by|Studio|Vocals|Backing\s+Vocals|Chorus|Guitar|Bass|Drums|Keys|Strings|Program|Programming|Engineer|Performer|Performed\s+by|Art\s+Director|Design|Designer|Photography|Photographer|Artwork|Production|Soundtrack|Original\s+Music|Vocal\s+Producer|Vocal\s+Director|Mixed\s+at|Recorded\s+at|Mastered\s+at"
# 2026-12-22：中文职务前可带可选前缀（人声/鼓/录音/混音/音乐/制作…），覆盖「人声录音师：」「人声录音棚：」「鼓录音师：」「人声音频编辑：」这类职员表；并补 音频编辑/声音编辑/设计 等角色
_CREDIT_RE = re.compile(r"^\s*(?:(?:" + _CREDIT_PREFIX + r")?(?:" + _CREDIT_CN + r")" + _CREDIT_SUFFIX + r"|" + _CREDIT_EN + r")\s*[:：]", re.I)
_CREDIT_ROLE_ONLY_RE = re.compile(r"^(?:(?:" + _CREDIT_PREFIX + r")?(?:" + _CREDIT_CN + r")" + _CREDIT_SUFFIX + r")$", re.I)
_MULTI_SPLIT_RE = re.compile(r"[/／、,，&]")
# 2026-12-22：版权/翻唱声明行（没有冒号，也不是歌词正文；QQ 歌词常带「未经允许，不得翻唱」）
_NOTICE_RE = re.compile(r"^\s*(?:未经允许|未经许可|版权所有|违者必究|禁止翻唱|不得翻唱|翻唱请联系|版权归)")
# 2026-12-23 Batch 51b：「Produced by Max Martin」「Composed by A/B」这类无冒号的英文制作声明也要挡掉（猫伟草反馈《Immortals》《Animals》把 Composed by 当歌词）。
_CREDIT_BY_RE = re.compile(r"^\s*(?:Composed|Produced|Arranged|Recorded|Mixed|Mastered|Performed|Engineered)\s+by\s+\S", re.I)
# 2026-12-30：酷狗对唱 LRC 单独用一行标「男：」「女：」「合：」（没有歌词字），不是歌词正文，过滤掉免得行数/起唱对不上
_ROLE_ONLY_RE = re.compile(r"^(?:男|女|合|合唱|对唱|伴唱|男声|女声|合声|独唱|群唱|男女|男/女)\s*[:：]?$")


def is_credit(words: str) -> bool:
    """制作信息行：冒号前是职务/乐器/演唱信息（可带前缀，如「人声录音师：」「鼓录音棚：」「人声音频编辑：」），
    或冒号前用 / 、 & 拼的每一段都是已知制作职务。不能把「你说：我爱你」这类正常歌词当制作信息丢掉。"""
    w = words or ""
    if _NOTICE_RE.match(w):
        return True
    if _CREDIT_BY_RE.match(w):
        return True
    if _CREDIT_RE.match(w):
        return True
    m = re.match(r"^\s*([^:：]{1,80}?)\s*[:：]", w)
    if not m:
        return False
    parts = [p.strip() for p in _MULTI_SPLIT_RE.split(m.group(1)) if p.strip()]
    return bool(parts) and all(_CREDIT_ROLE_ONLY_RE.match(p) for p in parts)


def parse_lrc(text: str) -> list[list]:
    """[[seconds, line text]], dropping credit lines (lyricist, arranger, ...), role-only lines and blank lines"""
    lines = []
    for raw in text.lstrip("\ufeff").splitlines():
        stamps = re.findall(r"\[(\d+):(\d+(?:\.\d+)?)\]", raw)
        words = re.sub(r"\[[^\]]*\]", "", raw).strip()
        if not stamps or not words or is_credit(words) or _ROLE_ONLY_RE.match(words):
            continue
        for m, s in stamps:                       # multiple timestamps in front of one line means a repeated section
            lines.append([int(m) * 60 + float(s), words])
    return sorted(lines)


def tokens(text: str) -> list[str]:
    """One unit per CJK character; one unit per English word or number (including trailing space, easy to rejoin for layout)"""
    # units: runs of Latin letters (including accented ones) and digits; one unit per CJK char or punctuation mark
    return re.findall(r"(?:[^\W_぀-ヿ㐀-鿿]|['’])+\s*|[^\s]\s*", text)


def features(dry: np.ndarray, sr: int) -> dict:
    y = librosa.resample(dry, orig_sr=sr, target_sr=SR) if sr != SR else dry
    rms = librosa.feature.rms(y=y, frame_length=640, hop_length=HOP)[0]
    voiced = rms > .1 * (np.percentile(rms, 95) or 1)
    env = librosa.onset.onset_strength(y=y, sr=SR, hop_length=HOP)
    peaks = librosa.onset.onset_detect(onset_envelope=env, sr=SR, hop_length=HOP, units="time", backtrack=True)
    return {"voiced": voiced, "rises": np.flatnonzero(voiced[1:] & ~voiced[:-1]) + 1, "peaks": np.asarray(peaks, float)}


def fit(lines: list[list], f: dict, span: float = 20) -> tuple[float, float]:
    """Best global shift, and what share of line starts fall within +-0.15 s of an onset at that shift. Shift scoring is soft by distance to onset; ties go to the most accurate one"""
    starts = np.array([s for s, _ in lines]) * 100; rises = f["rises"]
    if not len(rises):
        return 0.0, 0.0
    def dist(idx):
        j = np.clip(np.searchsorted(rises, idx), 1, len(rises) - 1)
        return np.minimum(np.abs(rises[j] - idx), np.abs(rises[j - 1] - idx))
    best, score = 0.0, -1.0
    for off in np.arange(-span, span, .05):
        d = dist(starts + off * 100)
        sc = float(np.clip(1 - d / 15, 0, 1).mean())
        if sc > score:
            best, score = float(off), sc
    return round(best, 2), round(float((dist(starts + best * 100) <= 15).mean()), 3)


def span_scale(lines: list[list], f: dict) -> float:
    """官方歌词时长和这版音频对不上（不同版本前奏/尾奏长短不同）：按人声跨度折算一个线性比例，别让后半越拖越远"""
    idx = np.flatnonzero(f["voiced"])
    if len(idx) < 2 or len(lines) < 2:
        return 1.0
    # 2026-12-14: 起点取第一段像样的人声（>=0.2 秒），不用 5% 分位——长歌里 5% 分位会落到开头二十秒之后，
    # 把整首比例压小（木兰星被压到 0.922，后半段歌词早了 7~9 秒）；终点取人声末但不超音频总长
    audio_len = len(f["voiced"]) / 100
    runs = np.split(idx, np.flatnonzero(np.diff(idx) > 1) + 1)
    runs = [r for r in runs if len(r) >= 20]
    if not runs:
        return 1.0
    v0 = float(runs[0][0]) / 100
    v1 = min(float(runs[-1][-1]) / 100, audio_len)
    l0, l1 = lines[0][0], lines[-1][0]
    if l1 - l0 < 20:
        return 1.0
    return float(max(0.9, min(1.0, (v1 - v0) / (l1 - l0))))


def timed(lines: list[list], off: float, f: dict, scale: float = 1.0) -> list[dict]:
    voiced, peaks = f["voiced"], f["peaks"]
    fr = lambda t: max(0, int(round(t * 100)))
    base = lines[0][0] if lines else 0.0
    dur = len(voiced) / 100.0
    # 截短歌（--max-sec）后越过音频时长的歌词行丢掉，别产出越界行
    lines = [(s, t) for s, t in lines if base + (s - base) * scale + off < dur - 0.05]
    out = []
    for i, (s, text) in enumerate(lines):
        s = base + (s - base) * scale + off
        nxt = (base + (lines[i + 1][0] - base) * scale + off) if i + 1 < len(lines) else dur
        prev_end = out[-1]["end"] if out else 0.0
        # 行首吸附只能落在本行时间范围内（不越过下一行/上一行尾），避免 s >= nxt 的负时长行
        ceiling = max(prev_end, nxt - 0.05)
        near = peaks[(np.abs(peaks - s) < 1.8) & (peaks < ceiling)]   # 2026-12-13: 吸附窗口 0.6→1.8 秒
        if len(near):
            s = max(float(near[np.argmin(np.abs(near - s))]), prev_end)
        if s > ceiling:
            s = ceiling
        if nxt < s + 0.05:
            nxt = s + 0.05
        v = np.where(voiced[fr(s):fr(nxt - .05)])[0]
        e = s + (v[-1] + 1) / 100 if len(v) else min(nxt, s + 2)
        if e - s < .6 * (nxt - s):            # 这一行在干声里安静的部分太多（气声/和声/换气）：行尾衰到下一行开头，高亮不提前跳
            e, v = max(s + 0.05, nxt - .1), np.array([], int)
        axis = s + v / 100 if len(v) else np.linspace(s, e, 10)
        toks, at = tokens(text), []
        for k in range(len(toks)):
            t = float(axis[min(len(axis) - 1, int(k / len(toks) * len(axis)))])
            snap = peaks[(np.abs(peaks - t) < .12) & (peaks >= s - .01) & (peaks < e)]
            at.append(float(snap[np.argmin(np.abs(snap - t))]) if len(snap) else t)
        at = np.maximum.accumulate(at) if at else at
        out.append({"start": round(float(s), 3), "end": round(float(e), 3), "text": text, "tokens": toks, "at": [round(float(x), 3) for x in at]})
    return out


def units(text: str) -> tuple[set, set]:
    """Adjacent two CJK characters / adjacent two English words: strip punctuation, lowercase. Common words collide for everyone, so English is scored by words"""
    t = text.lower()
    words = re.findall(r"[^\W_぀-ヿ㐀-鿿]+", t)      # Latin, Cyrillic, Korean, ... counted by word
    cjk = re.sub(r"[^぀-ヿ㐀-鿿]", "", t)
    return {cjk[i:i + 2] for i in range(len(cjk) - 1)}, {" ".join(words[i:i + 2]) for i in range(len(words) - 1)}


def text_score(heard: str, lyric: str) -> tuple[float, str]:
    """Share of heard words that appear in this lyric; computed separately for CJK and English"""
    hc, hl = units(heard)
    lc, ll = units(lyric)
    if len(hc) >= len(hl):
        return round(len(hc & lc) / max(1, len(hc)), 3), "cjk"
    return round(len(hl & ll) / max(1, len(hl)), 3), "latin"


# -- dictation backends ---------------------------------------------------------
# With DSH_SING_WHISPER_CLI (whisper-cli.exe) and DSH_SING_WHISPER_GGML (ggml-large-v3.bin) set, use whisper.cpp;
# the Vulkan build can use AMD GPUs (CTranslate2 under faster-whisper only sees NVIDIA; AMD falls back to CPU, ten times slower).
# If unset or the files are missing, keep using faster-whisper with identical behavior.

def _lang(explicit: str | None = None) -> str:
    """Language to tell whisper: caller's value > env DSH_SING_WHISPER_LANG > zh (nearly all learned songs are Chinese)"""
    return explicit or os.environ.get("DSH_SING_WHISPER_LANG", "").strip() or "zh"


def _cli() -> tuple[str, str] | None:
    cli = os.environ.get("DSH_SING_WHISPER_CLI", "").strip()
    ggml = os.environ.get("DSH_SING_WHISPER_GGML", "").strip()
    if cli and ggml and os.path.isfile(cli) and os.path.isfile(ggml):
        return cli, ggml
    return None


def _cli_run(y16k: np.ndarray, cli: str, ggml: str, extra: list[str]) -> str:
    """Write 16k mono as wav and hand it to whisper-cli, return stdout; raise on failure, caller treats it as no subtitles."""
    with tempfile.TemporaryDirectory() as td:
        wav = Path(td) / "in.wav"
        sf.write(str(wav), np.asarray(y16k, dtype=np.float32), SR, subtype="PCM_16")
        cmd = [cli, "-m", ggml, "-f", str(wav), "-np", "-nt", *extra]
        try:
            r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240, creationflags=_NO_WIN)
        except subprocess.TimeoutExpired:
            # 2026-12-03: whisper on AMD Vulkan can take 5+ minutes for one song; lyrics must not hold a finished song hostage
            raise RuntimeError("whisper-cli 补歌词超过 4 分钟，先跳过歌词")
        if r.returncode != 0:
            tail = (r.stderr or r.stdout or "").strip().splitlines()
            raise RuntimeError("whisper-cli 失败：" + (tail[-1] if tail else f"退出码 {r.returncode}"))
        return r.stdout


def transcribe(y16k: np.ndarray, model_path: str, seconds: float = 60, language: str | None = None) -> str:
    """What was sung in the first 60 seconds (only to verify the song, not for timing)

    With whisper-cli the language is mandatory: auto detection on pure vocals/singing often says English,
    turning Chinese songs into pinyin ("Shuli zong ai xie dao ..."), which matches no Chinese character in the lyrics.
    """
    hit = _cli()
    # On GPU listen to the whole song (only a few seconds anyway) so a long intro does not confuse recognition; on CPU still only the first seconds
    y = y16k.astype(np.float32) if hit else y16k[:int(seconds * SR)].astype(np.float32)
    if hit:
        return " ".join(_cli_run(y, hit[0], hit[1], ["-l", _lang(language), "-bs", "1"]).split())
    # 2026-12-01: when whisper is not downloaded (it is only a fallback for Qwen dictation), let Qwen3-ASR verify the words directly instead of loading a missing model
    if not (os.path.isfile(model_path) or os.path.isdir(model_path)):
        return asr_text(y)
    from faster_whisper import WhisperModel
    model = WhisperModel(model_path, device="auto", compute_type="auto")  # use GPU when CUDA is available, otherwise (AMD / CPU-only) fall back to CPU
    # VAD treats singing as non-speech and cuts it off; keep it off for vocals-only audio
    segs, _ = model.transcribe(y, vad_filter=False, beam_size=1,
                               language=language or (os.environ.get("DSH_SING_WHISPER_LANG", "").strip() or None))
    return " ".join(s.text for s in segs)


_DESC_TAIL = re.compile(
    r"\s*[-－—–]\s*(?:《[^》]*》.*|[^-－—–]{0,40}(?:主题曲|插曲|片尾曲|片头曲|片尾|片头|推广曲|宣传曲|概念曲|人物曲|情感曲|定情曲|电视剧|电影|OST|原声).*)$",
    re.I,
)


def strip_title_suffix(title: str) -> str:
    """2026-12-20：剥掉影视/主题曲后缀与末尾括号注释（「玲珑 - 《醉玲珑》电视剧主题曲」→「玲珑」）；剥空则回退原文。"""
    raw = (title or "").strip()
    if not raw:
        return ""
    t = _DESC_TAIL.sub("", raw).strip()
    t = re.sub(r"\s*[（(【\[][^）)】\]]*[）)】\]]\s*$", "", t).strip()
    return t or raw


def split_artist_title(title: str) -> tuple[str, str]:
    """拆「歌手 - 歌名」：调用前 title 已剥影视后缀；优先两侧带空格的横杠，无空格时跳过 ASCII 词内连字符（A-Lin 不断开）。"""
    m = re.match(r"^(.{1,48}?)\s+[-－—–]\s+(.{1,80})$", title)
    if m:
        return m.group(1).strip(), m.group(2).strip()
    for i in range(1, len(title) - 1):
        ch = title[i]
        if ch not in "-－—–":
            continue
        if ch == "-" and title[i - 1].isascii() and title[i - 1].isalnum() and title[i + 1].isascii() and title[i + 1].isalnum():
            continue
        a, b = title[:i].strip(), title[i + 1:].strip()
        if a and b:
            return a, b
    return "", title


def pick(title: str, f: dict, heard: str, search=None, lyric=None, artist: str | None = None) -> tuple[list[dict], dict]:
    """Search, verify, pick, align; return (lyrics, report). heard is the words heard in this song.

    Source order: QQ Music first, then NetEase, then Kugou. The first source that has a version whose singer matches
    and whose words match this song (hit >= 0.3) is used; only when it has nothing usable is the next source tried.
    search / lyric can be replaced with fakes for tests; when given, only that source is used.
    artist is the original singer: when several versions share a title (studio, live, cover) their line counts often differ,
    and the wrong timeline misplaces the whole lyric, so prefer the plain-title version of the original's."""
    if search or lyric:
        providers = [("net", search or net_search, lyric or net_lyric)]
    else:
        providers = [("qq", qq_search, qq_lyric), ("net", net_search, net_lyric), ("kugou", kugou_search, kugou_lyric)]
    title = (title or "").strip()
    artist = (artist or "").strip() or None
    # 2026-12-20：先剥影视后缀再拆歌手（旧顺序把「玲珑 - 《醉玲珑》电视剧主题曲」在 artist 为空时拆成歌手=玲珑、歌名=主题曲）
    title = strip_title_suffix(title)
    if not artist:
        _a, _t = split_artist_title(title)
        if _t != title and _a:
            artist, title = _a, strip_title_suffix(_t)
    q = bare(title)
    # 2026-12-31：歌名是「歌名《影视名》主题曲」这种没空格的写法时，bare(title) 会把括号内容直接删掉变成
    # 「歌名主题曲」；而 LRC 头行的标题是「歌名 (《影视名》主题曲) - 歌手」，bare() 后括号残缺，q 不是子串 →
    # 头行过滤不掉，会作为第 0 句歌词在 1~15 秒显示。多算一个把括号换成空格的版本用来认头行。
    q_loose = bare(re.sub(r"[（(【\[《「『].*?[）)】\]》」』]", " ", title))
    # 2026-12-13: 专辑版源不要 Live/现场版歌词——同名不同版，行数/断句/时长都不一样，对齐只能整体错位
    _LIVE_WORDS = ("live", "现场", "演唱会", "巡演", "concert")
    _want_live = any(w in bare(title) for w in _LIVE_WORDS)
    _SUFFIX_RE = re.compile(r"[（(\[【《「『]|\s[-－—–]\s")
    if not q:
        return [], {"found": False, "reason": "没有歌名"}
    if not sum(map(len, units(heard))):
        return [], {"found": False, "reason": "人声里听不出词，没法核对是哪一版歌词"}
    named, tried, best, best_own = [], 0, None, None
    weak = None  # 同名歌曲、歌手也对，但 ASR 听写的词覆盖率不够：它的官方行时间可以兜底
    chosen = None  # 来源优先：第一个有「歌手对得上 + 词对得上 + 起唱命中率够用」版本的源直接采用
    for src, find, words_of in providers:
        # 2026-12-13: QQ 音乐用「歌名 + 歌手」搜（版权曲库更全，命中专辑版的概率高）；网易云/酷狗用歌名
        # 2026-12-30: QQ 搜索偶发 500 或空结果（带歌手查不到），带歌手失败/空就退回纯歌名再查一次
        queries = [q + ' ' + artist, q] if (src == 'qq' and artist) else [q]
        cands = None
        for _q in queries:
            try:
                cands = (find(_q) or [])[:CANDIDATES]
            except Exception:                    # one source/query failing does not affect the other
                cands = None
            if cands:
                break
        if not cands:
            continue
        src_own = None    # 本来源：歌手匹配、词达标、hit 最高
        src_plain = None  # 本来源：歌手匹配、歌名无后缀注释（原版/专辑版）、hit ≥0.4
        src_best = None   # 本来源：不看歌手、词达标、hit 最高
        for c in cands:
            if not same_name(title, c.get("name", "")):
                continue
            _raw_name = str(c.get("name") or "")
            _cname = _raw_name.lower()
            if not _want_live and any(w in _cname for w in _LIVE_WORDS):
                continue
            try:
                lrc = words_of(c["id"]) or ""
            except Exception:
                continue
            lines = [l for l in parse_lrc(lrc)
                     if not (" - " in l[1] and (q in bare(l[1]) or (q_loose and q_loose in bare(l[1]))))]
            if len(lines) < 4:
                continue
            words, kind = text_score(heard, " ".join(w for _, w in lines))
            named.append(words)
            tried += 1
            off, hit = fit(lines, f, span=3)   # 2026-12-13: 偏移搜索限制 ±3 秒（之前 ±20 会选出 -4 秒这种整体提前，用户听着「慢/偏」）
            if words < MIN_TEXT[kind]:
                if hit >= 0.3 and (not weak or hit > weak[0]):
                    weak = (hit, off, lines, dict(c, source=src), words)
                continue
            cand = (hit, off, lines, dict(c, source=src), words)
            own = bool(artist) and _artist_matches(artist, c.get("artists"))
            plain = own and bare(_raw_name) == q and not _SUFFIX_RE.search(_raw_name)
            if own and hit >= MIN_HIT:
                if not best_own or hit > best_own[0]:
                    best_own = cand
            if own:
                if not src_own or hit > src_own[0]:
                    src_own = cand
                if plain and hit >= 0.4 and (not src_plain or hit > src_plain[0]):
                    src_plain = cand
            if not src_best or hit > src_best[0]:
                src_best = cand
            if not best or hit > best[0]:
                best = cand
        # 2026-12-30 来源优先（哥哥定：默认 QQ 音乐 → 网易云 → 酷狗）：
        # 按顺序取第一个「歌手对得上 + 词对得上 + 起唱命中率 ≥0.3」的源；该源内优先无后缀注释的原版（别选
        # 「3D环绕版」这类），其次 hit 最高。该源没有可用的（比如 QQ 歌手不对/歌词被拒）才继续试后面的源。
        if artist:
            here = src_plain or (src_own if (src_own and src_own[0] >= 0.3) else None)
        else:
            here = src_best if (src_best and src_best[0] >= 0.3) else None
        if here is not None:
            chosen = here
            break
    if not tried:
        return [], {"found": False, "reason": "QQ 音乐、网易云和酷狗都没有对得上歌名、带时间的歌词"}
    if chosen is None:
        if not best and weak:
            best = weak
        if not best:
            return [], {"found": False, "reason": f"几个平台的同名歌词都和她唱的词对不上（最多重合 {round(max(named) * 100)}%）"}
        if best_own:
            best = best_own
        elif artist and best is not None:
            owns = _artist_matches(artist, best[3].get("artists"))
            if not owns:
                other = "/".join(a.get("name", "") for a in best[3].get("artists", []))
                return [], {"found": False, "reason": f"同名歌词里只有别的歌手的版本（{other}），没敢贴；要找 {artist} 的"}
        chosen = best
    hit, off, lines, c, words = chosen
    report = {"found": hit >= MIN_HIT, "id": c["id"], "name": c.get("name"),
              "artist": "/".join(a.get("name", "") for a in c.get("artists", [])),
              "source": c.get("source"), "offsetSec": off, "hit": hit, "words": words}
    sc = span_scale(lines, f)
    if abs(sc - 1.0) > 0.02:
        # 2026-12-14: 之前的 fit 偏移是对未缩放的行算的，缩放后要按缩放后的行重新拟合偏移
        base = lines[0][0]
        scaled = [[base + (s - base) * sc, t] for s, t in lines]
        off2, hit2 = fit(scaled, f, span=3)
        # 2026-12-31：缩放必须是「有用才用」——实测《请让爱情相信你》不缩放 hit=0.857（官方时间轴本来就对），
        # 仅因人声尾段静音把 span_scale 压成 0.9356 后 fit 掉到 0.429，反而触发 whisper 词级对齐把整首
        # 时间轴改坏（行间 18 秒空档、token 全挤在一起）。缩放后命中率没有明显变好就保持原时间轴。
        if hit2 > hit + 0.05:
            report["scale"] = round(sc, 4)
            off, hit = off2, hit2
            report["offsetSec"], report["hit"] = off, hit
            report["found"] = hit >= MIN_HIT   # 缩放后的命中率才是最终判定依据
        else:
            sc = 1.0
    if hit < MIN_HIT:
        report["reason"] = f"词对上了，但这一版只有 {round(hit * 100)}% 的行对得上起唱，用它的时间轴偏移校准后再对"
        return timed(lines, off, f, sc), report
    return timed(lines, off, f, sc), report


# -- align given lyric text to her dry vocal (works even if a cover changed the rhythm) --
# NetEase line-start times do not match (a cover changed rhythm or arrangement), or the user pasted lyrics: take this path:
# ASR times every character (every letter for Latin) in the dry vocal; align lyrics character by character in order (longest common subsequence);
# characters matched within a line define its start and end; unmatched characters or lines are interpolated from neighbours.

def _units(text: str) -> list[str]:
    """Comparison unit: one CJK character, one Latin letter (strip macrons, lowercase); a few misheard letters still match most of it"""
    import unicodedata
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    return re.findall(r"[぀-ヿ㐀-鿿]|[a-z0-9]", t)


def heard_units(y16k: np.ndarray, model_path: str, language: str | None = None) -> list[tuple[str, float, float]]:
    """Listen to the whole song with a time per word; characters in a word share its time evenly"""
    hit = _cli()
    if hit:
        with tempfile.TemporaryDirectory() as td:
            pre = Path(td) / "out"
            # -ojf: every token carries millisecond start/end; omit the language to use auto
            extra = ["-ojf", "-of", str(pre), "-bs", "5", "-l", language or "auto"]
            _cli_run(np.asarray(y16k, dtype=np.float32), hit[0], hit[1], extra)
            data = json.loads(Path(str(pre) + ".json").read_text(encoding="utf-8"))
            out = []
            for seg in data.get("transcription", []):
                for tk in seg.get("tokens", []):
                    us = _units(tk.get("text", ""))
                    a = float(tk["offsets"]["from"]) / 1000.0
                    b = float(tk["offsets"]["to"]) / 1000.0
                    d = (b - a) / max(1, len(us))
                    out += [(u, a + k * d, a + (k + 1) * d) for k, u in enumerate(us)]
            return out
    from faster_whisper import WhisperModel
    model = WhisperModel(model_path, device="auto", compute_type="auto")  # use GPU when CUDA is available, otherwise (AMD / CPU-only) fall back to CPU
    # disable VAD: it treats singing as non-speech and cuts off a large part
    segs, _ = model.transcribe(y16k.astype(np.float32), vad_filter=False, beam_size=5, word_timestamps=True,
                               language=language, condition_on_previous_text=False, no_speech_threshold=0.9)
    out = []
    for s in segs:
        for w in s.words or []:
            us = _units(w.word)
            d = (w.end - w.start) / max(1, len(us))
            out += [(u, w.start + k * d, w.start + (k + 1) * d) for k, u in enumerate(us)]
    return out


def guess_language(texts: list[str]) -> str | None:
    t = "".join(texts)
    if re.search(r"[぀-ヿ]", t):
        return "ja"
    if re.search(r"[㐀-鿿]", t):
        return "zh"
    if re.search(r"[āēīōūȳ]", t.lower()) or re.search(r"(?:quoniam|sapientiam|dominus|deus)", t.lower()):
        return "la"  # Latin (macrons, common words): tell it, or it hears Italian or English
    return None  # English etc.: let it detect by itself


def align(texts: list[str], heard: list[tuple[str, float, float]]) -> tuple[list[dict], dict]:
    """Align a line-per-line lyric character by character to the heard timings; return lyrics shaped like pick()'s result, and how much matched"""
    from difflib import SequenceMatcher
    if not heard or not any(_units(h[0]) for h in heard):
        return [], {"found": False, "method": "whisper-align", "lines": len(texts), "linesMatched": 0, "unitsMatched": 0.0, "heardUnits": len(heard), "reason": "没有听到可对齐的词"}
    h0 = min((h[1] for h in heard), default=0.0)   # first and last heard sounds: spread over that range when the whole song fails to align, do not squeeze into the beginning
    h1 = max((h[2] for h in heard), default=3.0)
    lyr = []   # (unit, line index, token index within the line)
    toks_per_line = [tokens(t) for t in texts]
    for li, toks in enumerate(toks_per_line):
        for ti, tok in enumerate(toks):
            lyr += [(u, li, ti) for u in _units(tok)]
    a, b = [u for u, _, _ in lyr], [u for u, _, _ in heard]
    when: dict[int, tuple[float, float]] = {}
    for m in SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(m.size):
            when[m.a + k] = (heard[m.b + k][1], heard[m.b + k][2])
    # each token's time = time of its first matched unit; each line's start/end = earliest/latest matched unit
    tok_t: dict[tuple[int, int], float] = {}
    line_se: dict[int, list[float]] = {}
    for idx, (_, li, ti) in enumerate(lyr):
        if idx in when:
            tok_t.setdefault((li, ti), when[idx][0])
            se = line_se.setdefault(li, [when[idx][0], when[idx][1]])
            se[0], se[1] = min(se[0], when[idx][0]), max(se[1], when[idx][1])
    units_per_line = [len([1 for _, li2, _ in lyr if li2 == li]) for li in range(len(texts))]
    matched_per_line = [len([i for i, (_, li2, _) in enumerate(lyr) if li2 == li and i in when]) for li in range(len(texts))]
    # rows matching less than 30% are not trusted for timing (mostly accidental hits); interpolate from neighbours
    good = [li for li in range(len(texts)) if units_per_line[li] and matched_per_line[li] / units_per_line[li] >= 0.3 and li in line_se]
    starts = {li: line_se[li][0] for li in good}
    ends = {li: line_se[li][1] for li in good}
    out = []
    for li, text in enumerate(texts):
        if li not in starts:
            prev = max((g for g in good if g < li), default=None)
            nxt = min((g for g in good if g > li), default=None)
            s = ends[prev] + 0.2 if prev is not None else (starts[nxt] - 3 if nxt is not None else h0)
            e = starts[nxt] - 0.2 if nxt is not None else (s + 3 if prev is not None else h1)
            n_between = (nxt if nxt is not None else len(texts)) - (prev if prev is not None else -1) - 1
            k = li - (prev if prev is not None else -1) - 1
            span = max(0.5, e - s) / max(1, n_between)
            s, e = s + k * span, s + (k + 1) * span
        else:
            s, e = starts[li], ends[li]
        toks = toks_per_line[li]
        at = [tok_t.get((li, ti)) for ti in range(len(toks))]
        known = [(ti, t) for ti, t in enumerate(at) if t is not None and s - 0.05 <= t <= e + 0.05]
        filled = []
        for ti in range(len(toks)):
            left = max(((k2, t) for k2, t in known if k2 <= ti), default=None)
            right = min(((k2, t) for k2, t in known if k2 >= ti), default=None)
            if left and right and right[0] != left[0]:
                t = left[1] + (right[1] - left[1]) * (ti - left[0]) / (right[0] - left[0])
            elif left:
                t = left[1] if left[0] == ti else left[1] + (e - left[1]) * (ti - left[0]) / max(1, len(toks) - left[0])
            elif right:
                t = s + (right[1] - s) * ti / max(1, right[0])
            else:
                t = s + (e - s) * ti / max(1, len(toks))
            filled.append(t)
        filled = list(np.maximum.accumulate(filled)) if filled else []
        out.append({"start": round(float(s), 3), "end": round(float(max(e, s + 0.3)), 3), "text": text, "tokens": toks, "at": [round(float(x), 3) for x in filled]})
    # Repeated choruses make SequenceMatcher map several lines onto the same audio: when a line's
    # span is far too short for its text (or it starts before the previous line ends), look for that
    # line again in the heard units AFTER the previous line, never going backwards.
    if len(out) > 1:
        for li in range(1, len(out)):
            text = texts[li]
            chars = max(1, len(text.replace(' ', '')))
            span = out[li]['end'] - out[li]['start']
            crowded = span < max(0.45, chars * 0.12) or out[li]['start'] < out[li - 1]['end'] - 0.2
            if not crowded:
                continue
            units = [u for tok in toks_per_line[li] for u in _units(tok)]
            if not units:
                continue
            lo = out[li - 1]['end']
            start_k = next((k for k, h in enumerate(heard) if h[1] >= lo), len(heard))
            best = None
            win = max(4, int(chars * 1.6))
            for k in range(start_k, min(len(heard), start_k + 140)):
                seg = [h[0] for h in heard[k:k + win]]
                if not seg:
                    break
                ratio = SequenceMatcher(None, units, seg, autojunk=False).ratio()
                if best is None or ratio > best[0]:
                    best = (ratio, k, k + len(seg))
            if best and best[0] >= 0.55 and best[1] < len(heard):
                k0, k1 = best[1], min(best[2], len(heard))
                s2, e2 = heard[k0][1], heard[k1 - 1][2]
                if e2 - s2 >= 0.8:
                    out[li]['start'] = round(float(s2), 3)
                    out[li]['end'] = round(float(max(e2, s2 + 0.3)), 3)
                    toks = toks_per_line[li]
                    out[li]['at'] = [round(float(s2 + (e2 - s2) * ti / max(1, len(toks))), 3) for ti in range(len(toks))]
    # sort lines by time, never go backwards
    for i in range(1, len(out)):
        if out[i]["start"] < out[i - 1]["start"]:
            out[i]["start"] = out[i - 1]["end"]
            out[i]["end"] = max(out[i]["end"], out[i]["start"] + 0.3)
            out[i]["at"] = [max(x, out[i]["start"]) for x in out[i]["at"]]
    ratio = len(good) / max(1, len(texts))
    units_ratio = len(when) / max(1, len(lyr))
    matched = len(good) >= 2 and ratio >= 0.5 and units_ratio >= 0.15
    report = {"found": matched, "method": "whisper-align", "lines": len(texts), "linesMatched": len(good),
              "unitsMatched": round(units_ratio, 3), "heardUnits": len(heard)}
    if not matched:
        report["reason"] = f"对齐上的行太少（{len(good)}/{len(texts)}），不敢用这份时间轴"
        return [], report
    return out, report


# -- when official lyrics are unavailable, listen directly with local ASR (2026-11-30) --
# upstream only knows official lyrics from QQ Music/NetEase; English, obscure and cover songs often have none. Qwen3-ASR 1.7B can hear words,
# then whisper does word-level timing; if alignment fails, interpolate from neighbours. It is only a stage text PV, does not affect the product or delivery.
# dictation / timing goes through audio.cpp (Qwen3-ASR + ForcedAligner). Path priority: env vars > <data dir>/asr/ convention;
# if any of the three files is missing, fall back to whisper (whisper.cpp or faster-whisper) so nobody else is affected.
HOME = Path(os.environ.get("XIAOMAN_SING_HOME") or os.environ.get("DSH_SING_HOME") or (Path.home() / ".dsh" / "dsh-xiaoman-cover"))
ASR_CLI = os.environ.get("DSH_SING_ASR_CLI") or str(HOME / "asr" / ("audiocpp_cli.exe" if os.name == "nt" else "audiocpp_cli"))
ASR_MODEL = os.environ.get("DSH_SING_ASR_MODEL") or str(HOME / "asr" / "qwen3-asr-1.7b-q8_0.gguf")
ASR_ALIGNER = os.environ.get("DSH_SING_ALIGNER") or str(HOME / "asr" / "qwen3-forced-aligner-0.6b-q8_0.gguf")


ALIGN_MAX_SEC = 30.0   # Qwen3 audio encoder limit: any longer audio exceeds max_source_positions


def _align_one(text: str, y16k: np.ndarray, offset: float = 0.0, language: str | None = None) -> list[tuple[str, float, float]]:
    """Align one audio chunk; offset is the chunk's start second within the whole song (added to result times)"""
    tmp = Path(tempfile.mkdtemp(prefix="align-"))
    wav = tmp / "sing.wav"
    try:
        sf.write(str(wav), np.asarray(y16k, dtype=np.float32), SR)
        r = subprocess.run([ASR_CLI, "--task", "align", "--family", "qwen3_forced_aligner", "--model", ASR_ALIGNER,
                            "--backend", "best", "--audio", str(wav), "--text", text, "--language", _lang(language)],
                           capture_output=True, encoding="utf-8", errors="replace", timeout=600, creationflags=_NO_WIN)
        m = re.search(r"word_timestamps=(\[.*?\])\s*$", r.stdout or "", re.S | re.M)
        if not m:
            return []
        out = []
        for w in json.loads(m.group(1)):
            us = _units(w.get("word", ""))           # split into letters like whisper's heard_units so align() matches
            if not us:
                continue
            a, b = offset + w["start_sample"] / SR, offset + w["end_sample"] / SR
            d = (b - a) / len(us)
            out += [(u, a + k * d, a + (k + 1) * d) for k, u in enumerate(us)]
        return out
    except Exception:
        return []
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)


def _voice_spans(y16k: np.ndarray, limit: float = 28.0) -> list[tuple[int, int]]:
    """Split the vocal at silence into chunks no longer than limit seconds (sample ranges); if impossible, use the whole thing"""
    try:
        import librosa
        raw = librosa.effects.split(np.asarray(y16k, dtype=np.float32), top_db=35)
    except Exception:
        return [(0, len(y16k))]
    spans: list[tuple[int, int]] = []
    for a, b in raw:
        if (b - a) / SR > limit:                     # a segment still too long: hard cut
            n = int(np.ceil((b - a) / SR / limit))
            step = (b - a) // n
            for i in range(n):
                spans.append((a + i * step, b if i == n - 1 else a + (i + 1) * step))
        elif spans and (b - spans[-1][0]) / SR <= limit:   # 跨度含中间的静音间隙，不只是两段长度相加
            spans[-1] = (spans[-1][0], b)            # merge into the previous segment when close
        else:
            spans.append((a, b))
    return spans or [(0, len(y16k))]


def _locate(text: str, pos: int, heard: str) -> tuple[str, int] | None:
    """In a song's text, starting after pos, find which stretch corresponds to the words ASR heard in this chunk; return None if no match"""
    from difflib import SequenceMatcher
    m = SequenceMatcher(None, text[pos:], heard, autojunk=False).find_longest_match(0, len(text) - pos, 0, len(heard))
    if m.size < max(4, int(len(heard) * 0.4)):
        return None
    return text[pos + m.a: pos + m.a + m.size], pos + m.a + m.size


def aligner_units(text: str, y16k: np.ndarray, language: str | None = None) -> list[tuple[str, float, float]]:
    """Qwen3-ForcedAligner: force-align known text to the dry vocal, return [(word, start, end)] shaped like whisper's heard_units.
    Better than whisper here: no recognition first, only text-to-audio matching; return [] on failure so caller falls back to whisper.
    Songs over 30 s are split at silence, each chunk is located with ASR to find which lyric lines it covers, then aligned chunk by chunk (feeding the whole song exceeds the encoder limit)."""
    if not (text.strip() and os.path.isfile(ASR_CLI) and os.path.isfile(ASR_ALIGNER)):
        return []
    if len(y16k) / SR <= ALIGN_MAX_SEC:
        return _align_one(text, y16k, 0.0, language)
    out: list[tuple[str, float, float]] = []
    spans = _voice_spans(y16k)
    raw = " ".join(text.split())         # keep spaces between words (do not break English words)
    pos = 0
    for i, (a, b) in enumerate(spans):
        part = ""
        # 逐段用 ASR 听出这一块唱的是哪句，再在歌词文本里定位；匹配上就用真实对应的文本段，不按字数硬切整首
        try:
            heard_chunk = asr_text(y16k[a:b])
        except Exception:
            heard_chunk = ""
        loc = _locate(raw, pos, heard_chunk) if heard_chunk else None
        if loc:
            part, pos = loc
        else:
            # fallback: proportionally by this span's share of the remaining voice (only when ASR locate unavailable/low match)
            remain_voice = sum(bb - aa for aa, bb in spans[i:]) or 1
            n = len(raw) - pos if i == len(spans) - 1 else min(len(raw) - pos, max(1, round(len(raw) * (b - a) / remain_voice)))
            part = raw[pos:pos + n].strip()
            pos += n
        if not part:
            continue
        out += _align_one(part, y16k[a:b], a / SR, language)
    return out


def asr_text(y16k: np.ndarray) -> str:
    """Listen to the dry vocal once with Qwen3-ASR, return recognized words; return an empty string if missing or broken (no subtitles is fine, learning proceeds)"""
    if not (os.path.isfile(ASR_CLI) and os.path.isfile(ASR_MODEL)):
        return ""
    tmp = Path(tempfile.mkdtemp(prefix="asr-"))
    wav = tmp / "sing.wav"
    try:
        sf.write(str(wav), np.asarray(y16k, dtype=np.float32), SR)
        r = subprocess.run([ASR_CLI, "--task", "asr", "--family", "qwen3_asr", "--model", ASR_MODEL,
                            "--backend", "best", "--audio", str(wav)],
                           capture_output=True, encoding="utf-8", errors="replace", timeout=600, creationflags=_NO_WIN)
        for ln in (r.stdout or "").splitlines():
            if ln.startswith("text_output="):
                return ln[len("text_output="):].strip()
    except Exception:
        return ""
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)
    return ""


def split_lines(text: str, max_len: int = 26) -> list[str]:
    """Split ASR running text into one line per sentence: first at sentence punctuation, then at commas, hard-cut if still too long"""
    text = " ".join((text or "").split())
    if not text:
        return []
    out: list[str] = []
    for piece in re.split(r"(?<=[。！？!?.;；])", text):
        piece = piece.strip()
        if not piece:
            continue
        if len(piece) <= max_len:
            out.append(piece)
            continue
        pieces = [x.strip() for x in re.split(r"(?<=[，,、])", piece) if x.strip()]
        if len(pieces) > 1 and all(len(x) <= max_len for x in pieces):
            out.extend(pieces)
            continue
        # hard-cut English by word, Chinese by character
        if " " in piece and not re.search(r"[\u4e00-\u9fff]", piece):
            cur = ""
            for w in piece.split():
                if cur and len(cur) + 1 + len(w) > max_len:
                    out.append(cur)
                    cur = w
                else:
                    cur = (cur + " " + w).strip()
            if cur:
                out.append(cur)
        else:
            out.extend(piece[i:i + max_len] for i in range(0, len(piece), max_len))
    return out
