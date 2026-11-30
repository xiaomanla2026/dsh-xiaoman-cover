"""歌词：按歌名在 QQ 音乐、网易云搜几版，先核对词是不是她唱的这首，再挑「行首最对得上这份干声起唱」的那一版，对齐到我们的音频，算出每个字的起唱时间。

规则（都只看这首歌自己的干声）：
- 候选：歌名去掉括号里的说明去搜，取前 12 个，歌名对不上的不要，取不到逐行时间的不要；「歌名 - 歌手」这种标题行去掉。
- 核对词：语音识别听干声前两分半，听出来的词（中日文相邻两字、英文相邻两词）在这版歌词里占不到 MIN_TEXT 的，是同名的别的歌，不要。
- 对时间：整体平移歌词（±20 秒，步长 0.05 秒），看有多少行的行首落在人声起音 ±0.15 秒内；取最好的平移，这个比例就是分数。
- 选用：词对上的版本里时间分数最高的那版；分数不到 MIN_HIT 就当没找到，宁可不出字幕也不出错位、错歌的字幕。
- 每行：行首吸到 ±0.6 秒内最近的音节起音；行尾是下一行之前最后有人声的地方。
- 每个字：行内有人声的时间排成一条轴，字均匀落在上面，再吸到 ±0.12 秒内最近的音节起音。中日文一字一个，英文一词一个。
出任何错都返回空，学歌照常完成。
"""

import json
import os
import re
import shutil
import subprocess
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
HOP = 160                  # 10 毫秒一帧
CANDIDATES = 12
MIN_HIT = 0.5              # 至少一半的行首对得上起音才用
# 听出来的词至少有几成在这份歌词里：曲库实测，对的歌中日文 8%–83%、英文 24%–84%，同名别的歌中日文 ≤1%、英文 ≤6%
MIN_TEXT = {"cjk": 0.05, "latin": 0.15}


def get(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://music.163.com/"})
    return json.loads(urllib.request.urlopen(req, timeout=10).read())


def bare(title: str) -> str:
    """歌名去掉括号里的说明、首尾符号，用来搜和比"""
    t = re.sub(r"[（(【\[《「『].*?[）)】\]》」』]", "", title)
    return re.sub(r"\s+", " ", t).strip(" -_~·").lower()


def same_name(want: str, got: str) -> bool:
    a, b = bare(want), bare(got)
    return bool(a and b) and (a in b or b in a)


def _qq_get(url: str) -> dict:
    """QQ 音乐要 y.qq.com 的 Referer，缺了会拿空"""
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://y.qq.com/"})
    return json.loads(urllib.request.urlopen(req, timeout=10).read())


def qq_search(q: str) -> list[dict]:
    """QQ 音乐搜歌：返回和网易云一个形状的候选（id / name / artists / source）

    网易云没版权时只有翻唱、Live 版，甚至搜不到原唱；QQ 音乐版权全得多，原唱通常就是第一条。
    """
    url = (f"{QQ_API}/soso/fcgi-bin/client_search_cp?w={urllib.parse.quote(q)}"
           f"&format=json&n={CANDIDATES}&cr=1&t=0")
    songs = _qq_get(url).get("data", {}).get("song", {}).get("list") or []
    return [{"id": s.get("songmid"), "name": s.get("songname") or "",
             "artists": [{"name": a.get("name", "")} for a in (s.get("singer") or [])],
             "source": "qq"}
            for s in songs if s.get("songmid")]


def qq_lyric(mid: str) -> str:
    """QQ 音乐的歌词，返回带换行的 LRC；有的接口用 <br> 分行，先统一成换行"""
    if not mid:
        return ""
    url = (f"{QQ_API}/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid={urllib.parse.quote(str(mid))}"
           f"&format=json&nobase64=1&g_tk=5381")
    raw = _qq_get(url).get("lyric") or ""
    return raw.replace("<br>", "\n").replace("\\n", "\n")


def net_search(q: str) -> list[dict]:
    """网易云搜歌，候选补上 source 方便之后按来源取歌词"""
    songs = get(f"{API}/search/get?s={urllib.parse.quote(q)}&type=1&limit={CANDIDATES}").get("result", {}).get("songs", [])
    return [dict(s, source="net") for s in songs]


def net_lyric(sid: str) -> str:
    return get(f"{API}/song/lyric?id={sid}&lv=1&tv=-1").get("lrc", {}).get("lyric", "")


def lyric_of(report: dict) -> str:
    """按 pick() 报告里的来源取那一版歌词；prepare.py 的第二遍逐字对齐要用，别把 QQ 的 id 拼进网易云的 URL"""
    sid = report.get("id")
    return qq_lyric(sid) if report.get("source") == "qq" else net_lyric(sid)


def text_lines(report: dict) -> list[str]:
    """选中那版的歌词正文行：去掉「慢慢喜欢你 - 莫文蔚 (Karen Mok)」这种标题行

    QQ 音乐的 LRC 第一行常是「歌名 - 歌手」，它不是唱出来的词；第二遍逐字对齐拿它当第一句，
    就会在干声开始前对出一行 -3 秒的歌词。pick() 里剔过一次，这里取正文要再剔一次。
    """
    name = bare(report.get("name") or "")
    return [w for _, w in parse_lrc(lyric_of(report))
            if not (" - " in w and name and name in bare(w))]


def parse_lrc(text: str) -> list[list]:
    """[[秒, 这一行]]，去掉作词、编曲这类署名行和空行"""
    lines = []
    for raw in text.splitlines():
        stamps = re.findall(r"\[(\d+):(\d+(?:\.\d+)?)\]", raw)
        words = re.sub(r"\[[^\]]*\]", "", raw).strip()
        if not stamps or not words or re.match(r"^[^:：]{1,10}\s*[:：]", words):
            continue
        for m, s in stamps:                       # 一行前面挂好几个时间的是重复段落
            lines.append([int(m) * 60 + float(s), words])
    return sorted(lines)


def tokens(text: str) -> list[str]:
    """中日文一个字一个单位，英文、数字一个词一个单位（带着后面的空格，排版时好拼回去）"""
    # 词：连着的字母（含带长音符号的拉丁字母）、数字；中日文和标点一个字一个
    return re.findall(r"(?:[^\W_぀-ヿ㐀-鿿]|['’])+\s*|[^\s]\s*", text)


def features(dry: np.ndarray, sr: int) -> dict:
    y = librosa.resample(dry, orig_sr=sr, target_sr=SR) if sr != SR else dry
    rms = librosa.feature.rms(y=y, frame_length=640, hop_length=HOP)[0]
    voiced = rms > .1 * (np.percentile(rms, 95) or 1)
    env = librosa.onset.onset_strength(y=y, sr=SR, hop_length=HOP)
    peaks = librosa.onset.onset_detect(onset_envelope=env, sr=SR, hop_length=HOP, units="time", backtrack=True)
    return {"voiced": voiced, "rises": np.flatnonzero(voiced[1:] & ~voiced[:-1]) + 1, "peaks": np.asarray(peaks, float)}


def fit(lines: list[list], f: dict, span: float = 20) -> tuple[float, float]:
    """最好的整体平移，和这时有几成行首落在起音 ±0.15 秒内。挑平移按离起音多近打软分，对得一样多时取最准的那个"""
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


def timed(lines: list[list], off: float, f: dict) -> list[dict]:
    voiced, peaks = f["voiced"], f["peaks"]
    fr = lambda t: max(0, int(round(t * 100)))
    out = []
    for i, (s, text) in enumerate(lines):
        s += off
        nxt = lines[i + 1][0] + off if i + 1 < len(lines) else len(voiced) / 100
        near = peaks[np.abs(peaks - s) < .6]
        if len(near):
            s = max(float(near[np.argmin(np.abs(near - s))]), out[-1]["end"] if out else 0.0)
        v = np.where(voiced[fr(s):fr(nxt - .05)])[0]
        e = s + (v[-1] + 1) / 100 if len(v) else min(nxt, s + 2)
        if e - s < .4 * (nxt - s):            # 干声里这句太轻（哼唱、和声），按歌词表的行长算
            e, v = nxt - .1, np.array([], int)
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
    """（中日文相邻两个字，英文相邻两个词）：去标点、统一小写。常见单词谁都会撞上，所以英文看词对"""
    t = text.lower()
    words = re.findall(r"[^\W_぀-ヿ㐀-鿿]+", t)      # 拉丁、俄文、韩文……按词
    cjk = re.sub(r"[^぀-ヿ㐀-鿿]", "", t)
    return {cjk[i:i + 2] for i in range(len(cjk) - 1)}, {" ".join(words[i:i + 2]) for i in range(len(words) - 1)}


def text_score(heard: str, lyric: str) -> tuple[float, str]:
    """听到的词里有几成出现在这份歌词里；按听到的是中日文还是英文分开算"""
    hc, hl = units(heard)
    lc, ll = units(lyric)
    if len(hc) >= len(hl):
        return round(len(hc & lc) / max(1, len(hc)), 3), "cjk"
    return round(len(hl & ll) / max(1, len(hl)), 3), "latin"


# ── 听写后端 ────────────────────────────────────────────────────────────────
# 设了 DSH_SING_WHISPER_CLI（whisper-cli.exe）和 DSH_SING_WHISPER_GGML（ggml-large-v3.bin）就走 whisper.cpp，
# Vulkan 版能吃 AMD 显卡（faster-whisper 底下的 CTranslate2 只认 NVIDIA，A 卡只能退回 CPU，慢十几倍）。
# 没设、或文件不在，就用原来的 faster-whisper，行为完全不变。

def _lang(explicit: str | None = None) -> str:
    """告诉 whisper 听的是哪种语言：调用方给的 > 环境变量 DSH_SING_WHISPER_LANG > zh（学歌绝大多数是中文歌）"""
    return explicit or os.environ.get("DSH_SING_WHISPER_LANG", "").strip() or "zh"


def _cli() -> tuple[str, str] | None:
    cli = os.environ.get("DSH_SING_WHISPER_CLI", "").strip()
    ggml = os.environ.get("DSH_SING_WHISPER_GGML", "").strip()
    if cli and ggml and os.path.isfile(cli) and os.path.isfile(ggml):
        return cli, ggml
    return None


def _cli_run(y16k: np.ndarray, cli: str, ggml: str, extra: list[str]) -> str:
    """把 16k 单声道写成 wav 交给 whisper-cli，返回 stdout；失败抛异常，上层当「没字幕」处理"""
    with tempfile.TemporaryDirectory() as td:
        wav = Path(td) / "in.wav"
        sf.write(str(wav), np.asarray(y16k, dtype=np.float32), SR, subtype="PCM_16")
        cmd = [cli, "-m", ggml, "-f", str(wav), "-np", "-nt", *extra]
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode != 0:
            tail = (r.stderr or r.stdout or "").strip().splitlines()
            raise RuntimeError("whisper-cli 失败：" + (tail[-1] if tail else f"退出码 {r.returncode}"))
        return r.stdout


def transcribe(y16k: np.ndarray, model_path: str, seconds: float = 60, language: str | None = None) -> str:
    """听前 60 秒唱了什么（只用来核对是不是这首歌，不用它的时间）

    走 whisper-cli 时必须给语言：auto 检测碰上纯人声/唱歌常判成英文，
    中文歌会被转成拼音（"Shuli zong ai xie dao ..."），跟汉字歌词一个字都对不上。
    """
    hit = _cli()
    # 走显卡时整首听完（整首也只要十几秒），免得前奏太长认不出词；CPU 上仍只听前 seconds 秒
    y = y16k.astype(np.float32) if hit else y16k[:int(seconds * SR)].astype(np.float32)
    if hit:
        return " ".join(_cli_run(y, hit[0], hit[1], ["-l", _lang(language), "-bs", "1"]).split())
    # 2026-12-01：没下 whisper（听词走 Qwen 时它只是兜底）就直接让 Qwen3-ASR 听词核对，别去加载不存在的模型
    if not os.path.isfile(model_path):
        return asr_text(y)
    from faster_whisper import WhisperModel
    model = WhisperModel(model_path, device="auto", compute_type="auto")  # 有 CUDA 用卡，没有（AMD/纯 CPU）自动退回 CPU
    segs, _ = model.transcribe(y, vad_filter=True, beam_size=1,
                               language=language or (os.environ.get("DSH_SING_WHISPER_LANG", "").strip() or None))
    return " ".join(s.text for s in segs)


def pick(title: str, f: dict, heard: str, search=None, lyric=None, artist: str | None = None) -> tuple[list[dict], dict]:
    """搜、核对、挑、对齐；返回 (lyrics, 报告)。heard 是这首歌里听出来的词。

    先 QQ 音乐、再网易云：同一首常是网易云没版权、只剩翻唱版或干脆搜不到原唱，QQ 音乐那边原唱通常就是第一条。
    search / lyric 可替换成假的，测试用；给了就只用这一个源。
    artist 给原唱名：同名有好几版时（录音室版、Live 版、翻唱版），行数常不一样，
    用错版的时间轴会让整首歌词错位，所以原唱那版只要过了 MIN_HIT 就优先用它。"""
    if search or lyric:
        providers = [("net", search or net_search, lyric or net_lyric)]
    else:
        providers = [("qq", qq_search, qq_lyric), ("net", net_search, net_lyric)]
    q = bare(title)
    if not q:
        return [], {"found": False, "reason": "没有歌名"}
    if not sum(map(len, units(heard))):
        return [], {"found": False, "reason": "人声里听不出词，没法核对是哪一版歌词"}
    named, tried, best, best_own = [], 0, None, None
    for src, find, words_of in providers:
        try:
            cands = (find(q) or [])[:CANDIDATES]
        except Exception:                        # 一个源挂了不影响另一个源
            continue
        for c in cands:
            if not same_name(title, c.get("name", "")):
                continue
            try:
                lrc = words_of(c["id"]) or ""
            except Exception:
                continue
            lines = [l for l in parse_lrc(lrc) if not (" - " in l[1] and q in bare(l[1]))]
            if len(lines) < 4:
                continue
            words, kind = text_score(heard, " ".join(w for _, w in lines))
            named.append(words)
            tried += 1
            if words < MIN_TEXT[kind]:
                continue
            off, hit = fit(lines, f)
            cand = (hit, off, lines, dict(c, source=src), words)
            if artist and hit >= MIN_HIT and any(bare(artist) and bare(artist) in bare(a.get("name", "")) for a in c.get("artists", [])):
                if not best_own or hit > best_own[0]:
                    best_own = cand
            if not best or hit > best[0]:
                best = cand
    if not tried:
        return [], {"found": False, "reason": "QQ 音乐和网易云都没有对得上歌名、带时间的歌词"}
    if not best:
        return [], {"found": False, "reason": f"两边的同名歌词都和她唱的词对不上（最多重合 {round(max(named) * 100)}%）"}
    if best_own:
        best = best_own
    hit, off, lines, c, words = best
    report = {"found": hit >= MIN_HIT, "id": c["id"], "name": c.get("name"),
              "artist": "/".join(a.get("name", "") for a in c.get("artists", [])),
              "source": c.get("source"), "offsetSec": off, "hit": hit, "words": words}
    if hit < MIN_HIT:
        report["reason"] = f"词对上了，但这一版只有 {round(hit * 100)}% 的行对得上起唱，不用"
        return [], report
    return timed(lines, off, f), report


# ── 给定歌词文本，对到她唱的干声上（翻唱改了节奏也能对） ──────────────────────────────
# 网易云那版的行首时间对不上（翻唱改了节奏、换了编曲）、或者用户自己贴的歌词，走这条：
# 语音识别把干声里每个字（拉丁文每个字母）的时间听出来，歌词按顺序逐字对上去（最长公共子序列），
# 一句里对上的字定出这句的起止，对不上的字、整句没对上的句子按前后对上的时间插值。

def _units(text: str) -> list[str]:
    """比对单位：中日文一个字，拉丁字母一个字母（去掉长音符号、统一小写）；听错一两个字母也还能对上大半"""
    import unicodedata
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    return re.findall(r"[぀-ヿ㐀-鿿]|[a-z0-9]", t)


def heard_units(y16k: np.ndarray, model_path: str, language: str | None = None) -> list[tuple[str, float, float]]:
    """整首听一遍，带每个词的时间；一个词里的字平均分它的时间"""
    hit = _cli()
    if hit:
        with tempfile.TemporaryDirectory() as td:
            pre = Path(td) / "out"
            # -ojf：每个 token 自带毫秒级起止；不传语言就 auto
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
    model = WhisperModel(model_path, device="auto", compute_type="auto")  # 有 CUDA 用卡，没有（AMD/纯 CPU）自动退回 CPU
    # 不开 VAD：它把唱歌当成不是在说话，会切掉一大半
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
        return "la"  # 拉丁文（长音符号、常见的词）：告诉它，不然会当成意大利语、英语去听
    return None  # 英文等：让它自己听


def align(texts: list[str], heard: list[tuple[str, float, float]]) -> tuple[list[dict], dict]:
    """歌词（一行一句）逐字对到听出来的时间上，返回和 pick() 一样格式的歌词，和对上了多少"""
    from difflib import SequenceMatcher
    h0 = min((h[1] for h in heard), default=0.0)   # 听出来的第一声、最后一声：整首都对不上时按这个范围铺开，别挤在开头
    h1 = max((h[2] for h in heard), default=3.0)
    lyr = []   # (单位, 第几行, 这行第几个 token)
    toks_per_line = [tokens(t) for t in texts]
    for li, toks in enumerate(toks_per_line):
        for ti, tok in enumerate(toks):
            lyr += [(u, li, ti) for u in _units(tok)]
    a, b = [u for u, _, _ in lyr], [u for u, _, _ in heard]
    when: dict[int, tuple[float, float]] = {}
    for m in SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(m.size):
            when[m.a + k] = (heard[m.b + k][1], heard[m.b + k][2])
    # 每个 token 的时间 = 它第一个对上的单位的时间；每行起止 = 对上的单位里最早、最晚
    tok_t: dict[tuple[int, int], float] = {}
    line_se: dict[int, list[float]] = {}
    for idx, (_, li, ti) in enumerate(lyr):
        if idx in when:
            tok_t.setdefault((li, ti), when[idx][0])
            se = line_se.setdefault(li, [when[idx][0], when[idx][1]])
            se[0], se[1] = min(se[0], when[idx][0]), max(se[1], when[idx][1])
    units_per_line = [len([1 for _, li2, _ in lyr if li2 == li]) for li in range(len(texts))]
    matched_per_line = [len([i for i, (_, li2, _) in enumerate(lyr) if li2 == li and i in when]) for li in range(len(texts))]
    # 对上不到三成的行不信它的时间（多半是零星撞上的字），按前后插值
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
    # 行与行按时间排好、不倒退
    for i in range(1, len(out)):
        if out[i]["start"] < out[i - 1]["start"]:
            out[i]["start"] = out[i - 1]["end"]
            out[i]["end"] = max(out[i]["end"], out[i]["start"] + 0.3)
            out[i]["at"] = [max(x, out[i]["start"]) for x in out[i]["at"]]
    report = {"found": True, "method": "whisper-align", "lines": len(texts), "linesMatched": len(good),
              "unitsMatched": round(len(when) / max(1, len(lyr)), 3), "heardUnits": len(heard)}
    return out, report


# ── 官方词都拿不到时，用本地 ASR 直接听词（2026-11-30）──────────────────────────────
# 上游只认 QQ 音乐/网易云的官方词，英文歌、冷门歌、翻唱常常一句都没有。Qwen3-ASR 1.7B 听得出人话，
# 时间再交给 whisper 的逐字对齐；对不齐就按前后插值。反正是舞台字 PV，不影响成品，也不挡交付。
# 听词 / 对时间走 audio.cpp（Qwen3-ASR + ForcedAligner）。路径优先级：环境变量 > <数据目录>/asr/ 约定；
# 三个文件缺任何一个就自动回落 whisper（whisper.cpp 或 faster-whisper），不影响别人用。
HOME = Path(os.environ.get("DSH_SING_HOME") or (Path.home() / ".dsh" / "dsh-singinglab"))
ASR_CLI = os.environ.get("DSH_SING_ASR_CLI") or str(HOME / "asr" / "audiocpp_cli.exe")
ASR_MODEL = os.environ.get("DSH_SING_ASR_MODEL") or str(HOME / "asr" / "qwen3-asr-1.7b-q8_0.gguf")
ASR_ALIGNER = os.environ.get("DSH_SING_ALIGNER") or str(HOME / "asr" / "qwen3-forced-aligner-0.6b-q8_0.gguf")


ALIGN_MAX_SEC = 30.0   # Qwen3 音频编码器的上限：单次喂进去的音频再长就超 max_source_positions


def _align_one(text: str, y16k: np.ndarray, offset: float = 0.0, language: str | None = None) -> list[tuple[str, float, float]]:
    """对齐一段音频；offset 是这段在整首歌里的起始秒（结果时间加上它）"""
    tmp = Path(tempfile.mkdtemp(prefix="align-"))
    wav = tmp / "sing.wav"
    try:
        sf.write(str(wav), np.asarray(y16k, dtype=np.float32), SR)
        r = subprocess.run([ASR_CLI, "--task", "align", "--family", "qwen3_forced_aligner", "--model", ASR_ALIGNER,
                            "--backend", "best", "--audio", str(wav), "--text", text, "--language", _lang(language)],
                           capture_output=True, encoding="utf-8", errors="replace", timeout=600)
        m = re.search(r"word_timestamps=(\[.*?\])\s*$", r.stdout or "", re.S | re.M)
        if not m:
            return []
        out = []
        for w in json.loads(m.group(1)):
            us = _units(w.get("word", ""))           # 和 whisper 的 heard_units 一样按字母拆开，align() 才对得上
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
    """按静音把人声切成不超过 limit 秒的段（样本区间）；切不出来就整段"""
    try:
        import librosa
        raw = librosa.effects.split(np.asarray(y16k, dtype=np.float32), top_db=35)
    except Exception:
        return [(0, len(y16k))]
    spans: list[tuple[int, int]] = []
    for a, b in raw:
        if (b - a) / SR > limit:                     # 一段都超长：硬切
            n = int(np.ceil((b - a) / SR / limit))
            step = (b - a) // n
            for i in range(n):
                spans.append((a + i * step, b if i == n - 1 else a + (i + 1) * step))
        elif spans and (spans[-1][1] - spans[-1][0] + b - a) / SR <= limit:
            spans[-1] = (spans[-1][0], b)            # 和上一段挨得近就并进去
        else:
            spans.append((a, b))
    return spans or [(0, len(y16k))]


def _locate(text: str, pos: int, heard: str) -> tuple[str, int] | None:
    """在一首歌的文本里，从 pos 之后找出这段 ASR 听见的词对应哪一段；对不上返回 None"""
    from difflib import SequenceMatcher
    m = SequenceMatcher(None, text[pos:], heard, autojunk=False).find_longest_match(0, len(text) - pos, 0, len(heard))
    if m.size < max(4, int(len(heard) * 0.4)):
        return None
    return text[pos + m.a: pos + m.a + m.size], pos + m.a + m.size


def aligner_units(text: str, y16k: np.ndarray, language: str | None = None) -> list[tuple[str, float, float]]:
    """Qwen3-ForcedAligner：把已知文本强对齐到干声上，返回 [(词, 起, 止)]，和 whisper 的 heard_units 同形。
    比 whisper 适合这个活：不用先「识别」，只要文本对得上音频；跑不了返回 []，上层回落 whisper。
    整首超过 30 秒时按静音切段、每段先用 ASR 定位该段对应哪几句，再逐段对齐（一次喂整首会超编码器上限）。"""
    if not (text.strip() and os.path.isfile(ASR_CLI) and os.path.isfile(ASR_ALIGNER)):
        return []
    if len(y16k) / SR <= ALIGN_MAX_SEC:
        return _align_one(text, y16k, 0.0, language)
    out: list[tuple[str, float, float]] = []
    spans = _voice_spans(y16k)
    total_voice = sum(b - a for a, b in spans) or 1
    raw = " ".join(text.split())         # 保留词间空格（英文别把词切碎），按长度比例分给每一段
    pos = 0
    for i, (a, b) in enumerate(spans):
        frac = (b - a) / total_voice
        n = len(raw) - pos if i == len(spans) - 1 else min(len(raw) - pos, max(1, round(len(raw) * frac)))
        part = raw[pos:pos + n].strip()
        pos += n
        if not part:
            continue
        out += _align_one(part, y16k[a:b], a / SR, language)
    return out


def asr_text(y16k: np.ndarray) -> str:
    """用 Qwen3-ASR 听一遍干声，返回识别出的词；没装或跑挂了返回空串（没有字幕就算了，不耽误学歌）"""
    if not (os.path.isfile(ASR_CLI) and os.path.isfile(ASR_MODEL)):
        return ""
    tmp = Path(tempfile.mkdtemp(prefix="asr-"))
    wav = tmp / "sing.wav"
    try:
        sf.write(str(wav), np.asarray(y16k, dtype=np.float32), SR)
        r = subprocess.run([ASR_CLI, "--task", "asr", "--family", "qwen3_asr", "--model", ASR_MODEL,
                            "--backend", "best", "--audio", str(wav)],
                           capture_output=True, encoding="utf-8", errors="replace", timeout=600)
        for ln in (r.stdout or "").splitlines():
            if ln.startswith("text_output="):
                return ln[len("text_output="):].strip()
    except Exception:
        return ""
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)
    return ""


def split_lines(text: str, max_len: int = 26) -> list[str]:
    """ASR 的流水文切成一行一句：先按句末标点，再按逗号顿号，还太长就硬切"""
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
        # 英文按词、中文按字硬切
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
