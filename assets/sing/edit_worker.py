#!/usr/bin/env python3
"""Resident process for the pitch page: DDSP-SVC 6.3 behind the svc bridge (127.0.0.1:9881), same timbre as learning, not upstream Applio/RVC.
When warm, a whole song takes tens of ms; the plugin host starts it on demand and closes it when idle.

One JSON per line in, one JSON per line out:
    -> {"id": 1, "cmd": "spec", "dir": "<song>/edit", "layer": "vocals"}
    <- {"id": 1, "ok": true, "file": "<song>/edit/spec-vocals.png"}

Commands (dir is a song's edit dir, cfg is the recipe.json / sing.json of the learning run):
    info    {dir}                          frame count and duration; measure pitch now if raw.npy is missing
    warm    {dir, cfg, key}                load the voice model and transpose the accompaniment in the background when the pitch page opens; first preview needs no wait
    spec    {dir, layer}                   spectrogram PNG: orig original / inst accompaniment / vocals / lead / back harmony / dry. Y axis in semitones (MIDI 36-96, 3 px per semitone)
    accomp  {dir, key}                     accompaniment + harmony transposed to this key (only the sub-octave part, as in learning), mp3
    phrase  {dir, cfg, start, end, f0, key}   render only this phrase (0.6 s context on each side) her voice + accompaniment, wav
    save    {dir, cfg, f0, key}            re-convert the whole song, remix, replace mix.mp3, record the new key in song.json

f0: pitch per 10 ms frame (Hz, 0 = unvoiced) before transposition; key is semitones the whole song is raised (the bridge transposes again). Sent as base64 float32.
"""

import base64
import io
import json
import os
import shutil
import sys
import tempfile
import time
import traceback
import urllib.request
import uuid
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import prepare as P  # noqa: E402  SR, backing_shift, shift_backing, mix_song, mouth_of
import song_store  # noqa: E402


# 2026-12-22 Batch 14：ffmpeg 绝对路径兜底——某些启动路径下 worker 进程的 PATH 没带 <home>/engine/bin，
# save 在换声完成后的混音一步调用 ffmpeg 子进程会抛 FileNotFoundError: [WinError 2] 系统找不到指定的文件（成品没写盘）。
def _ffmpeg_exe() -> str:
    home = os.environ.get("XIAOMAN_SING_HOME") or ""
    cand = os.path.join(home, "engine", "bin", "ffmpeg.exe") if home else ""
    if cand and os.path.isfile(cand):
        try:
            os.environ["PATH"] = os.path.dirname(cand) + os.pathsep + os.environ.get("PATH", "")
        except Exception:
            pass
        return cand
    return shutil.which("ffmpeg") or "ffmpeg"


FFMPEG = _ffmpeg_exe()

SR16 = 16000
HOP = 160            # 10 ms
PAD = 0.6            # extra seconds before/after a phrase render: the bridge needs context or edges sound weak
VOICE_RMS_DB = -17.0  # her volume for preview (RMS of voiced parts); full saves go through loudnorm like learning

# Bridge address: localhost 9881 by default; a configured "voice bridge address" overrides via DSH_SING_SVC
SVC = (os.environ.get("DSH_SING_SVC") or "http://127.0.0.1:9881").rstrip("/")   # Learning and conversion share one bridge (DDSP-SVC 6.3, no more Applio/RVC)
SVC_TOKEN = os.environ.get("DSH_SING_SVC_TOKEN") or ""
F0_RATE = 44100.0 / 512.0       # DSVC's internal pitch frame rate (44.1k, block 512): 86.1328125 fps
_cache: dict = {}


def log(*a) -> None:
    print(*a, file=sys.stderr, flush=True)


def f0_of(b64: str) -> np.ndarray:
    """2026-12-22 Batch 25：兼容两种传法——裸 float32 数组的 base64（前端 encode(Float32Array)，正常路径），
    或整个 .npy 文件（\np.save）的 base64（以前会把 128 字节头当成 32 个垃圾帧 → 音高整体错位 0.32 s）。"""
    raw = base64.b64decode(b64)
    if raw[:6] == b"\x93NUMPY":
        import io as _io
        arr = np.load(_io.BytesIO(raw), allow_pickle=False)
        if getattr(arr, "ndim", 1) != 1:
            raise ValueError("f0 计划必须是一维数组")
        return arr.astype(np.float64)
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def checked_f0(d: Path, b64: str) -> np.ndarray:
    """解码 f0 并校验帧数 == edit/raw.npy 的帧数（帧不对 → 拒绝，不让人声音高错位后还继续重唱）。"""
    f0 = f0_of(b64)
    rp = d / "raw.npy"
    if rp.exists():
        try:
            n_exp = int(np.load(rp, mmap_mode="r").size)
        except Exception:
            n_exp = 0
        if n_exp > 0 and int(f0.size) != n_exp:
            raise ValueError(f"f0 帧数不对：应为 {n_exp} 帧，收到 {int(f0.size)} 帧（人声音高会错位，已拒绝）")
    return f0


def wav_bytes(y: np.ndarray, sr: int) -> bytes:
    buf = io.BytesIO()
    sf.write(buf, np.clip(y, -1, 1), sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def post_svc(path: str, wav: bytes, fields: dict, timeout: float = 300.0) -> bytes:
    """POST one wav to the svc bridge (multipart), return the response body."""
    boundary = "----xmn" + uuid.uuid4().hex
    out = io.BytesIO()
    for k, v in fields.items():
        out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + k + "\"\r\n\r\n"
                   + str(v) + "\r\n").encode())
    out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"in.wav\"\r\n"
               "Content-Type: audio/wav\r\n\r\n").encode())
    out.write(wav)
    out.write(("\r\n--" + boundary + "--\r\n").encode())
    req = urllib.request.Request(SVC + path, data=out.getvalue(),
                                 headers={"x-svc-token": SVC_TOKEN,
                                          "Content-Type": "multipart/form-data; boundary=" + boundary})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def resample_f0(plan: np.ndarray) -> np.ndarray:
    """10 ms pitch -> DSVC's 86.13 fps. Keep 0 (unvoiced) stretches at 0 so interpolation does not invent pitch."""
    plan = np.asarray(plan, dtype=np.float64)
    if plan.size == 0:
        return np.zeros(0, dtype=np.float32)
    n = max(1, int(round(plan.size / 100.0 * F0_RATE)))
    src = np.arange(plan.size) / 100.0
    dst = np.arange(n) / F0_RATE
    v = np.interp(dst, src, plan)
    voiced = np.interp(dst, src, (plan > 0).astype(np.float64))
    return np.where(voiced >= 0.5, v, 0.0).astype(np.float32)


def render(cfg: dict, y16: np.ndarray, plan: np.ndarray, key: int, timeout: float = 300.0) -> tuple[np.ndarray, int]:
    """Convert one dry chunk (16 kHz) to her voice at the given pitch through the same Diffusion-SVC bridge as learning, identical timbre"""
    s = np.abs(y16).max() / 0.95
    x = (y16 / s if s > 1 else y16).astype(np.float32)
    fields = {
        "pitch": str(int(key)),
        "f0": base64.b64encode(resample_f0(plan).tobytes()).decode(),
    }
    if int((cfg.get("svc") or {}).get("step") or 0) > 0:
        fields["inferStep"] = str(int(cfg["svc"]["step"]))
    # 2026-12-30: 采样器 / t_start 与学歌同一套（重唱也走）；auto/未设时不发，用引擎默认
    _svc = cfg.get("svc") or {}
    _m = str(_svc.get("method") or "").strip().lower()
    if _m in ("euler", "rk4"):
        fields["method"] = _m
    _ts_raw = str(_svc.get("tStart") if _svc.get("tStart") is not None else "").strip().lower()
    if _ts_raw not in ("", "auto"):
        try:
            if 0.0 <= float(_ts_raw) <= 1.0:
                fields["tStart"] = _ts_raw
        except (TypeError, ValueError):
            pass
    data = post_svc("/convert", wav_bytes(x, SR16), fields, timeout=timeout)
    out, sr = sf.read(io.BytesIO(data), dtype="float32", always_2d=False)
    if getattr(out, "ndim", 1) > 1:
        out = out.mean(axis=1)
    return np.asarray(out, dtype=np.float32), int(sr)


def dry16(d: Path) -> np.ndarray:
    k = ("dry16", str(d))
    if k not in _cache:
        _cache[k] = librosa.load(d / "dry.flac", sr=SR16, mono=True)[0].astype(np.float32)
    return _cache[k]


def info(d: Path, cfg_path: str | None = None) -> dict:
    y = dry16(d)
    raw = d / "raw.npy"
    if not raw.exists():
        # Recipes without harmony split have no pitch_fix step: measure once via the bridge (same fcpe extractor), convert back to 10 ms frames
        s = np.quantile(np.abs(y), 0.999)
        resp = post_svc("/f0", wav_bytes((y / s if s > 0 else y).astype(np.float32), SR16), {})
        j = json.loads(resp.decode("utf-8"))
        arr = np.frombuffer(base64.b64decode(j["f0"]), dtype=np.float32).astype(np.float64)
        rate = float(j["rate"])
        n = max(1, int(round(arr.size / rate * 100.0)))
        f = np.interp(np.arange(n) / 100.0, np.arange(arr.size) / rate, arr)
        # same voiced mask as resample_f0: don't invent pitch in silence/unvoiced gaps
        voiced = np.interp(np.arange(n) / 100.0, np.arange(arr.size) / rate, (arr > 0).astype(np.float64))
        f = np.where(voiced >= 0.5, f, 0.0)
        tmp = raw.with_name(f"raw.tmp-{os.getpid()}.npy")
        np.save(tmp, f); os.replace(tmp, raw)
    return {"frames": int(len(np.load(raw))), "durationSec": round(len(y) / SR16, 3)}


# Stems of each learning step: original -> accompaniment / vocals (with harmony) -> lead / harmony -> dry (dereverbed)
LAYERS = {"orig": "orig.mp3", "inst": "inst.mp3", "vocals": "vocals.mp3", "lead": "lead.mp3", "back": "back.mp3", "dry": "dry.flac"}


def spec(d: Path, layer: str) -> dict:
    out = d / f"spec-v3-{layer}.png"
    if not out.exists():
        src = d / LAYERS[layer]
        if not src.exists():
            raise RuntimeError(f"这首没有「{layer}」这一轨")
        y = librosa.load(src, sr=SR16, mono=True)[0]
        C = np.abs(librosa.cqt(y, sr=SR16, hop_length=HOP, fmin=librosa.midi_to_hz(36), n_bins=180, bins_per_octave=36))
        # 更柔和的时间/频率平滑 + 阈值透明：去掉底噪雾点，只留下清晰的谐波云
        k5 = np.ones(5, dtype=np.float32) / 5.0
        k3 = np.ones(3, dtype=np.float32) / 3.0
        C = np.apply_along_axis(lambda r: np.convolve(np.convolve(r, k5, mode="same"), k5, mode="same"), 1, C)
        C = np.apply_along_axis(lambda c: np.convolve(c, k3, mode="same"), 0, C)
        db = librosa.amplitude_to_db(C, ref=np.max)
        v = np.clip((db + 58) / 58, 0, 1)[::-1]  # higher pitch on top
        alpha = (np.power(np.clip((db + 52) / 36, 0, 1), 1.15) * 0.92)[::-1]
        # 和软件主题一致的冷色频谱：靛蓝 → 天蓝 → 青 → 暖白
        stops = [(0.0, (37, 48, 110)), (0.35, (61, 139, 255)), (0.68, (86, 207, 225)), (0.88, (255, 236, 179)), (1.0, (255, 250, 235))]
        t = v.astype(np.float32)
        rgb = np.zeros((180, t.shape[1], 3), dtype=np.float32)
        for (a0, c0), (a1, c1) in zip(stops, stops[1:]):
            m = (t >= a0) & (t <= a1)
            if not m.any():
                continue
            k = ((t[m] - a0) / max(1e-6, a1 - a0))[:, None]
            rgb[m] = np.array(c0, dtype=np.float32) * (1 - k) + np.array(c1, dtype=np.float32) * k
        from PIL import Image  # noqa: E402
        rgba = np.zeros((180, t.shape[1], 4), dtype=np.uint8)
        rgba[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
        rgba[..., 3] = (np.clip(alpha, 0, 1) * 255).astype(np.uint8)
        tmp = out.with_suffix(".tmp.png")
        Image.fromarray(rgba, "RGBA").save(tmp, optimize=True)
        tmp.replace(out)
    return {"file": str(out), "bins": 180, "midiLow": 36, "binsPerSemitone": 3, "version": 3}


def load44(path: Path) -> np.ndarray:
    y, sr = sf.read(path, dtype="float32", always_2d=True)
    if sr != P.SR:
        y = librosa.resample(y.T, orig_sr=sr, target_sr=P.SR).T
    if y.shape[1] == 1:
        y = np.repeat(y, 2, axis=1)
    return y


def _acc_sig(d: Path, hm: float, am: float, extra: Path | None = None) -> str:
    # 2026-12-23 Batch 46：缓存签名包含比例 + inst.mp3/back.mp3 的 mtime/size（重混/重学/删除和声后素材变了要重算，之前 accomp*.mp3 一直用旧的）。
    # 2026-12-31：对唱另一路（男声原唱/女声原唱/duet2 第二轨换声）也算进签名，素材变动要重算。
    parts = []
    files = [("inst.mp3", d / "inst.mp3"), ("back.mp3", d / "back.mp3")]
    if extra is not None:
        files.append((extra.name, extra))
    for n, p in files:
        try:
            st = p.stat()
            parts.append(f"{n}:{st.st_size}:{st.st_mtime_ns}")
        except OSError:
            parts.append(f"{n}:missing")
    raw = f"{hm:.3f}|{am:.3f}|" + "|".join(parts)
    import hashlib
    return hashlib.md5(raw.encode("utf-8")).hexdigest()[:10]


def _duet_back_path(d: Path) -> Path | None:
    """对唱时重唱/试听要满量混回的另一路（2026-12-31）：
    - 只换女声（target=female）→ 男声原唱 work/male.wav（不换声，保留原唱）
    - 只换男声（target=male）→ 女声原唱 work/female.wav
    - 两个声部一起换（target=both）→ 第二轨换声 work/duet2/cover.wav
    自动检测没判成对唱（enabled=false）时返回 None（按普通和声轨处理）。"""
    try:
        rc = json.loads((d.parent / "recipe.json").read_text(encoding="utf-8"))
    except Exception:
        return None
    dj = rc.get("duet") if isinstance(rc.get("duet"), dict) else {}
    mode = str(dj.get("mode") or "off").lower()
    if mode == "off":
        return None
    det = {}
    try:
        det = json.loads((d.parent / "work" / "duet_detect.json").read_text(encoding="utf-8"))
    except Exception:
        pass
    if det:
        if not det.get("enabled"):
            return None
    elif mode != "on":
        return None
    tgt = str(dj.get("target") or det.get("target") or "female").lower()
    if tgt == "both":
        p = d.parent / "work" / "duet2" / "cover.wav"
    elif tgt == "female":
        p = d.parent / "work" / "male.wav"
    elif tgt == "male":
        p = d.parent / "work" / "female.wav"
    else:
        return None
    try:
        if p.exists() and p.stat().st_size > 1000:
            return p
    except OSError:
        pass
    return None


def _mix_auto_cfg(d: Path) -> tuple[bool, float]:
    """读 recipe 的自动压伴奏设置（2026-12-31）：autoAccomp 默认开、accompUnderDb 默认 3.5。"""
    auto, under = True, 3.5
    try:
        rc = json.loads((d.parent / "recipe.json").read_text(encoding="utf-8"))
        if "autoAccomp" in rc:
            auto = bool(rc.get("autoAccomp"))
        if "accompUnderDb" in rc:
            under = float(rc.get("accompUnderDb"))
        for st in rc.get("steps") or []:
            if isinstance(st, dict) and st.get("id") == "mix":
                pr = st.get("params") or {}
                if "autoAccomp" in pr:
                    auto = bool(pr["autoAccomp"])
                if "accompUnderDb" in pr:
                    under = float(pr["accompUnderDb"])
    except Exception:
        pass
    return auto, under


def _mix_trim_am(d: Path) -> float:
    try:
        rc = json.loads((d.parent / "recipe.json").read_text(encoding="utf-8"))
        return float(rc.get("accompanimentMix", 0.8))
    except Exception:
        return 0.8


def _get_acc(d: Path, bs: int, key: int, inst_gain: float | None = None, use_default_other: bool = True, other_path: Path | None = None) -> np.ndarray:
    # same mix levels as prepare.mix_song (recipe.json harmonyMix/accompanimentMix; 2026-12-23 默认与学歌一致 0.4 / 0.8)
    hm, am = 0.4, 0.8
    try:
        rc = json.loads((d.parent / "recipe.json").read_text(encoding="utf-8"))
        hm, am = float(rc.get("harmonyMix", 0.4)), float(rc.get("accompanimentMix", 0.8))
    except Exception:
        pass
    other = _duet_back_path(d) if use_default_other else other_path
    if other is not None:
        # 对唱：另一声部满量 1.0；伴奏在关掉自动压伴奏时跟 recipe.accompanimentMix（默认 0.8，和学歌 mix.py 同一口径），给 inst_gain 时按自动算出的增益
        hm = 1.0
    ig = am if inst_gain is None else float(inst_gain)
    k = ("acc", str(d), bs, round(hm, 3), round(am, 3), round(ig, 4), _acc_sig(d, hm, am, other))
    if k not in _cache:
        inst = load44(d / "inst.mp3") * ig
        back_src = other if other is not None else ((d / "back.mp3") if (d / "back.mp3").exists() and hm > 0.02 else None)
        if back_src is not None:
            back = load44(back_src) * hm
            n = max(len(inst), len(back))
            inst = np.pad(inst, ((0, n - len(inst)), (0, 0))) + np.pad(back, ((0, n - len(back)), (0, 0)))
        if bs:
            from pedalboard import Pedalboard, PitchShift  # noqa: E402
            inst = Pedalboard([PitchShift(semitones=bs)])(inst.T, P.SR).T
        for old in [x for x in _cache if x[0] == "acc" and x[1] == str(d)]:
            del _cache[old]  # keep only one key's accompaniment in memory per song
        _cache[k] = inst.astype(np.float32)
    return _cache[k]


def _duet_second_voice(cfg: dict) -> str:
    """对唱「两边都换」时第二轨（男声）用的音色 ckpt（recipe.duet.ckptMale；空 = 跟随当前音色）。"""
    dj = cfg.get("duet") if isinstance(cfg.get("duet"), dict) else {}
    return str(dj.get("ckptMale") or "")


def _ensure_voice(cfg: dict, ckpt: str) -> None:
    if not ckpt:
        return
    from stages import voice_switch
    voice_switch.ensure_voice(cfg, ckpt)


def _inst_layer(d: Path, bs: int, am: float) -> np.ndarray:
    """只含伴奏 inst.mp3 的一层（按 am 缩放并按 bs 移调）；对唱重唱时第二轨单独重新渲染后混入，不再和伴奏一起被 DSP 移调。"""
    inst = load44(d / "inst.mp3") * am
    if bs:
        from pedalboard import Pedalboard, PitchShift  # noqa: E402
        inst = Pedalboard([PitchShift(semitones=bs)])(inst.T, P.SR).T
    return inst.astype(np.float32)


def accomp(d: Path, key: int) -> dict:
    bs = P.backing_shift(int(key))
    try:
        rc = json.loads((d.parent / "recipe.json").read_text(encoding="utf-8"))
        hm, am = float(rc.get("harmonyMix", 0.4)), float(rc.get("accompanimentMix", 0.8))
    except Exception:
        hm, am = 0.4, 0.8
    other = _duet_back_path(d)
    if other is not None:
        hm = 1.0  # 对唱另一声部满量 1.0；伴奏仍按 recipe.accompanimentMix（默认 0.8）
    sig = _acc_sig(d, hm, am, other)
    out = d / f"accomp{bs:+d}-{sig}.mp3"
    if not out.exists():
        y = _get_acc(d, bs, key)
        tmp = d / f"accomp{bs:+d}-{sig}.tmp.wav"
        sf.write(tmp, np.clip(y, -1, 1), P.SR, subtype="PCM_16")
        P.run([FFMPEG, "-v", "error", "-y", "-i", str(tmp), "-c:a", "libmp3lame", "-q:a", "3", str(out)])
        tmp.unlink(missing_ok=True)
        for old in d.glob(f"accomp{bs:+d}*.mp3"):
            if old != out:
                try:
                    old.unlink()
                except OSError:
                    pass
    return {"file": str(out), "shift": bs}


def to44(y: np.ndarray, sr: int) -> np.ndarray:
    return librosa.resample(y, orig_sr=sr, target_sr=P.SR) if sr != P.SR else y


def phrase(d: Path, cfg_path: str, start: float, end: float, f0: np.ndarray, key: int, track: str = "main") -> dict:
    cfg = json.loads(Path(cfg_path).read_text(encoding="utf-8"))
    td = d / "duet2" if track == "second" else d
    if not (td / "dry.flac").exists():
        raise RuntimeError("这首没有第二声部的修音素材")
    y = dry16(td)
    dur = len(y) / SR16
    a, b = max(0.0, start - PAD), min(dur, end + PAD)
    t = time.time()
    if track == "second":
        _ensure_voice(cfg, _duet_second_voice(cfg))
    voc, sr = render(cfg, y[int(a * SR16):int(b * SR16)], f0[int(a * 100):int(b * 100)], key)
    voc = to44(voc, sr)
    # 2026-12-22 Batch 25：试听片段也走学歌/保存重唱同一套 postfx（afftdn 降噪 / deesser 去齿音 / 可选 enhance），音色一致
    try:
        _pw = Path(tempfile.mkdtemp(prefix="singinglab-phrase-"))
        try:
            _pc = _pw / "cover.wav"
            sf.write(_pc, voc, P.SR, subtype="PCM_16")
            _postfx(_pc, cfg, _pw)
            voc, _ = sf.read(_pc, dtype="float32", always_2d=False)
        finally:
            shutil.rmtree(_pw, ignore_errors=True)
    except Exception as _err:  # noqa: BLE001
        log("[phrase] postfx 跳过：" + str(_err)[:160])
    took = time.time() - t
    active = voc[np.abs(voc) > 0.01]
    if len(active):
        voc = voc * (10 ** (VOICE_RMS_DB / 20) / max(float(np.sqrt(np.mean(active ** 2))), 1e-4))
    _bs = P.backing_shift(int(key))
    _ig = None
    if track == "second":
        # 试听第二轨：伴奏 + 学歌时的第一轨换声（若有）；第一轨的旧版本只作试听参照，保存时两轨都重新生成
        _first = d.parent / "work" / "cover.wav"
        _other = _first if (_first.exists() and _first.stat().st_size > 1000) else None
    else:
        _other = _duet_back_path(d)
    # 2027-01-01 ④：对唱也参与自动压伴奏——试听段把两路都算「人声」一起量（第二轨试听=当前第二轨+旧第一轨）
    _auto_on, _under = _mix_auto_cfg(d)
    if _auto_on:
        try:
            _inst_seg = load44(d / "inst.mp3")[int(a * P.SR):int(b * P.SR)]
            _other_seg = load44(_other)[int(a * P.SR):int(b * P.SR)] if _other is not None else None
            _ig, _minfo = P.auto_accomp_gain(voc, _inst_seg, _under, _mix_trim_am(d), other=_other_seg, other_gain=1.0)
        except Exception:
            _ig = None
    if track == "second":
        acc = _get_acc(d, _bs, key, inst_gain=_ig, use_default_other=False, other_path=_other)[int(a * P.SR):int(b * P.SR)]
    else:
        acc = _get_acc(d, _bs, key, inst_gain=_ig)[int(a * P.SR):int(b * P.SR)]
    n = min(len(acc), len(voc))
    mix = acc[:n] + voc[:n, None]
    peak = float(np.abs(mix).max())
    if peak > 0.95:
        mix *= 0.95 / peak
    fade = int(0.02 * P.SR)
    ramp = np.linspace(0, 1, fade)[:, None]
    mix[:fade] *= ramp; mix[-fade:] *= ramp[::-1]
    out = d / "phrase.wav"
    sf.write(out, mix, P.SR, subtype="PCM_16")
    return {"file": str(out), "start": round(a, 3), "end": round(a + n / P.SR, 3), "renderSec": round(took, 2)}


def warm(d: Path, cfg_path: str, key: int) -> dict:
    """Warm up: prepare accompaniment and dry vocal, and make the SVC bridge start the engine (first request takes tens of seconds)"""
    _get_acc(d, P.backing_shift(int(key)), key)
    dry16(d)
    try:
        t = np.arange(int(SR16 * 0.5)) / SR16
        probe = (0.1 * np.sin(2 * np.pi * 220.0 * t)).astype(np.float32)
        post_svc("/convert", wav_bytes(probe, SR16), {"pitch": str(int(key))}, timeout=180.0)
    except Exception as err:  # noqa: BLE001
        log(f"[warm] 桥预热失败：{err}")
    return {}


def _postfx(cover: Path, cfg: dict, work: Path) -> None:
    """2026-12-22 Batch 17：与学歌 stages/postfx 相同的换声后处理（按 recipe.steps 里启用的 denoise / deess / enhance 顺序过 ffmpeg 滤镜，原地改写）。
    学歌成品是换声直出 → afftdn 降噪(nf=-25) → deesser 去齿音(i=0.5) → 再混音；修音页 save 之前没有这一步，直出齿音毛、听着飘/像跑调。参数默认值与 stages/postfx.py 一致。"""
    steps = [x for x in (cfg.get("steps") or []) if isinstance(x, dict)]
    for st in steps:
        sid = st.get("id")
        sp = st.get("params") or {}
        if sid == "denoise":
            nf = float(sp.get("nf", cfg.get("denoiseNf", -25)))
            af, name = f"afftdn=nf={nf:g}", "cv.dn.wav"
        elif sid == "deess":
            it = float(sp.get("intensity", cfg.get("deessIntensity", 0.5)))
            af, name = f"deesser=i={it:g}", "cv.ds.wav"
        elif sid == "enhance":
            hp = float(sp.get("highpassHz", 70)); pg = float(sp.get("presenceGainDb", 2.5)); cr = float(sp.get("compressorRatio", 2.5))
            af, name = f"highpass=f={hp:g},equalizer=f=2500:t=q:w=1.2:g={pg:g},acompressor=threshold=-20dB:ratio={cr:g}:attack=15:release=120:makeup=2", "cv.eq.wav"
        else:
            continue
        tmp = work / name
        P.run([FFMPEG, "-v", "error", "-y", "-i", str(cover), "-af", af, str(tmp)])
        tmp.replace(cover)


def save(d: Path, cfg_path: str, f0: np.ndarray, key: int, second: dict | None = None) -> dict:
    """Re-convert the whole song and mix it with the same accompaniment used for previews (already transposed, harmony mixed at learning volume).
    Intermediate files go to the local temp dir: song libraries often live on Windows drives (slow inside WSL)"""
    cfg = json.loads(Path(cfg_path).read_text(encoding="utf-8"))
    song_dir = d.parent
    t = time.time()
    # whole-song conversion can take well over the 300s phrase timeout; bridge allows 900s
    has_second = bool(second and (Path(second.get("dir") or "") / "dry.flac").exists())
    voc, sr = render(cfg, dry16(d), f0, key, timeout=900.0)
    work = Path(tempfile.mkdtemp(prefix="singinglab-save-"))
    try:
        cover = work / "cover.wav"
        sf.write(cover, voc, sr, subtype="PCM_16")
        _postfx(cover, cfg, work)  # Batch 17：降噪/去齿音/增强（同学歌成品），再混音
        cover2 = work / "cover2.wav"
        if has_second:
            # 2026-01-01 对唱「两边都换」：第二轨（男声）也重新跑一遍换声（修音后的 f0 由修音页传来），不再沿用学歌时旧文件
            sd = Path(second["dir"])
            _ensure_voice(cfg, _duet_second_voice(cfg))
            voc2, sr2 = render(cfg, dry16(sd), second["f0"], key, timeout=900.0)
            sf.write(cover2, voc2, sr2, subtype="PCM_16")
            _postfx(cover2, cfg, work)
        acc = work / "acc.wav"
        _bs = P.backing_shift(int(key))
        # 2026-12-31：`_get_acc` 已按对唱模式混入另一路（只换女声→男声原唱 1.0；只换男声→女声原唱 1.0；两边都换→duet2/cover.wav 1.0；伴奏按 recipe.accompanimentMix，默认 0.8）
        _auto_on, _under = _mix_auto_cfg(d)
        _cover_mix = cover
        _duet_other = _duet_back_path(d)
        if _auto_on:
            # 2027-01-01 ④：自动压伴奏对独唱/对唱都开——先按成品同一 loudnorm 规范主轨，再把另一路（原唱或新重唱的第二轨）算进「人声」一起量
            _cover_mix = work / "cover_norm.wav"
            P.run([FFMPEG, "-v", "error", "-y", "-i", str(cover), "-af",
                   "aresample=44100,loudnorm=I=-16:TP=-2:LRA=11,aformat=channel_layouts=stereo",
                   "-ar", "44100", "-c:a", "pcm_s24le", str(_cover_mix)])
            _vv, _ = sf.read(str(_cover_mix), dtype="float32")
            _inst_raw = load44(d / "inst.mp3")
            _other_arr = None
            _other_src = cover2 if has_second else _duet_other
            if _other_src is not None and Path(_other_src).exists():
                _other_arr = load44(Path(_other_src))
            _g, _ginfo = P.auto_accomp_gain(_vv, _inst_raw, _under, _mix_trim_am(d), other=_other_arr, other_gain=1.0)
            if has_second:
                # 伴奏按 _g 缩放并移调（只移伴奏）；新第二轨已按 key 换声、以 1.0 原样混入（不再跟着移调）
                _acc2 = _inst_layer(d, _bs, _g)
                _n2 = max(len(_acc2), len(_other_arr)) if _other_arr is not None else len(_acc2)
                _acc_arr = np.pad(_acc2, ((0, _n2 - len(_acc2)), (0, 0)))
                if _other_arr is not None:
                    _acc_arr = _acc_arr + np.pad(_other_arr, ((0, _n2 - len(_other_arr)), (0, 0)))
            else:
                _acc_arr = _get_acc(d, _bs, key, inst_gain=_g)
            sf.write(acc, np.clip(_acc_arr, -1, 1), P.SR, subtype="PCM_16")
            if has_second:
                try:
                    # 新第二轨写回 work/duet2/cover.wav，后续试听/再保存混回的是这次重新修音换声的版本
                    _dst2 = d.parent / "work" / "duet2" / "cover.wav"
                    _dst2.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(cover2, _dst2)
                except Exception as _err:  # noqa: BLE001
                    log("[save] 第二轨写回缓存失败：" + str(_err)[:160])
            graph = ("[0:a]anull[v];"
                     "[v][1:a]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.891:level=0[m]")
        else:
            if has_second:
                # 伴奏×recipe.accompanimentMix（默认 0.8，移调）+ 重新换声的第二轨×1.0（已按 key 渲染）；第一轨由下方 loudnorm 混入
                _acc2 = _inst_layer(d, _bs, _mix_trim_am(d))
                _y2, _sr2 = sf.read(cover2, dtype="float32", always_2d=True)
                if _sr2 != P.SR:
                    _y2 = librosa.resample(_y2.T, orig_sr=_sr2, target_sr=P.SR).T
                if _y2.shape[1] == 1:
                    _y2 = np.repeat(_y2, 2, axis=1)
                _n2 = max(len(_acc2), len(_y2))
                _mix2 = np.pad(_acc2, ((0, _n2 - len(_acc2)), (0, 0))) + np.pad(_y2, ((0, _n2 - len(_y2)), (0, 0)))
                sf.write(acc, np.clip(_mix2, -1, 1), P.SR, subtype="PCM_16")
                try:
                    # 新第二轨写回 work/duet2/cover.wav，后续试听/再保存混回的是这次重新修音换声的版本
                    _dst2 = d.parent / "work" / "duet2" / "cover.wav"
                    _dst2.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(cover2, _dst2)
                except Exception as _err:  # noqa: BLE001
                    log("[save] 第二轨写回缓存失败：" + str(_err)[:160])
            else:
                sf.write(acc, np.clip(_get_acc(d, _bs, key), -1, 1), P.SR, subtype="PCM_16")
            graph = ("[0:a]aresample=44100,loudnorm=I=-16:TP=-2:LRA=11,aformat=channel_layouts=stereo[v];"
                     "[v][1:a]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.891:level=0[m]")  # same loudness/limiter as prepare.mix_song; accomp track already has recipe levels
        song_p = song_dir / "song.json"
        song_meta = json.loads(song_p.read_text(encoding="utf-8")) if song_p.exists() else {}
        mix_name = str(song_meta.get("audio") or "mix.mp3")
        fmt = "flac" if mix_name.lower().endswith(".flac") else "mp3"
        tmp = work / f"mix.{fmt}"
        codec = (["-c:a", "flac", "-ar", "44100", "-sample_fmt", "s16"] if fmt == "flac" else ["-c:a", "libmp3lame", "-q:a", "2"])
        # 2026-12-22 Batch 25：与学歌 mix_song 一样裁尾（原曲结尾常带几秒留白/淡出；只保留真实结尾 + 0.35 s）
        try:
            _tail = float(P._last_sound_sec([_cover_mix, acc])) + 0.35
        except Exception:
            _tail = 0.0
        _tail_args = ["-t", f"{_tail:.3f}"] if _tail > 1.0 else []
        P.run([FFMPEG, "-v", "error", "-y", "-i", str(_cover_mix), "-i", str(acc), "-filter_complex", graph, "-map", "[m]", *_tail_args, *codec, str(tmp)])
        target = song_dir / mix_name
        staged = song_dir / (mix_name + ".new")
        shutil.copy(tmp, staged)
        try:
            staged.replace(target)
        except PermissionError:
            # While the player holds the file open Windows blocks renames (opened with READ sharing, no DELETE): overwrite in place, that handle allows writing
            data = staged.read_bytes()
            with open(target, "r+b") as f:
                f.seek(0)
                f.write(data)
                f.truncate()
            staged.unlink()
    finally:
        shutil.rmtree(work, ignore_errors=True)
    song_file = song_dir / "song.json"
    # 2026-12-23 Batch 46：加锁重读最新 song.json、只改自己负责的 keyShift/mouth/editedAt，原子写回（以前直接 write_text 非原子、与补歌词/主流程互相覆盖）。
    _mouth = P.mouth_of(to44(voc, sr))
    _now_ms = int(time.time() * 1000)
    def _apply_save(sg):
        sg["keyShift"] = int(key)
        sg["mouth"] = _mouth
        sg["editedAt"] = _now_ms
    song_store.update_song(song_file, _apply_save)
    return {"sec": round(time.time() - t, 1), "editedAt": _now_ms}


def handle(msg: dict) -> dict:
    cmd, d = msg["cmd"], Path(msg.get("dir", "."))
    if cmd == "hello":
        import torch  # noqa: E402
        return {"device": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu"}
    if cmd == "info":
        return info(d, msg.get("cfg"))
    if cmd == "spec":
        return spec(d, msg["layer"])
    if cmd == "warm":
        return warm(d, msg["cfg"], int(msg.get("key", 0)))
    if cmd == "accomp":
        return accomp(d, int(msg.get("key", 0)))
    if cmd == "phrase":
        _tr = str(msg.get("track") or "main")
        _td = d / "duet2" if _tr == "second" else d
        return phrase(d, msg["cfg"], float(msg["start"]), float(msg["end"]), checked_f0(_td, msg["f0"]), int(msg.get("key", 0)), track=_tr)
    if cmd == "save":
        _sec = msg.get("second")
        _sec_arg = None
        if isinstance(_sec, dict) and _sec.get("dir") and _sec.get("f0"):
            _sd = Path(_sec["dir"])
            _sec_arg = {"dir": _sd, "f0": checked_f0(_sd, _sec["f0"])}
        return save(d, msg["cfg"], checked_f0(d, msg["f0"]), int(msg.get("key", 0)), second=_sec_arg)
    raise RuntimeError(f"不认识的命令 {cmd}")


def main() -> None:
    out = sys.stdout
    sys.stdout = sys.stderr  # Applio and librosa print to stderr; stdout carries replies only
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        msg = json.loads(line)
        try:
            reply = {"id": msg.get("id"), "ok": True, **handle(msg)}
        except Exception as err:  # noqa: BLE001
            log(traceback.format_exc())
            reply = {"id": msg.get("id"), "ok": False, "error": f"{type(err).__name__}: {err}"[:400]}
        out.write(json.dumps(reply, ensure_ascii=False) + "\n")
        out.flush()


if __name__ == "__main__":
    main()
