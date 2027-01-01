#!/usr/bin/env python3
"""Turn a song into a song package: separate, split lead, dereverb, pitch-fix, key detection, voice conversion, beat analysis, mix.

Process one song at a time; after each step write one JSON line to stdout so the body or a human can follow progress:
    {"step": "separate", "state": "done", "sec": 22.1}

    python prepare.py --config sing.json --audio song.wav --out songs/<id> --title <title>

Intermediate files stay in <out>/work; a step with an existing result is skipped. On success delete work and keep only
song.json, mix.mp3, and <out>/edit for the pitch page (dry vocal, original vocals, harmonies, accompaniment,
measured and fixed pitch; keepEdit: false keeps nothing). See sing.example.json for config. Skip karaoke/dereverb when not configured.
"""

import argparse
import json
import math
import os
import shutil
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf
import pipeline as pipeline_manifest
import song_store

SR = 44100
TARGET_HZ = 351.0          # Median pitch of her speaking voice
MOUTH_HZ = 25              # Samples per second in the mouth-open curve
MIN_BARS = 4               # Minimum section length, in bars
KEYS = (0,)                # 2026-12-19: default original key; never auto-transpose the accompaniment. Manual --key still overrides.
# How hoarse she (plain200) is on each note: share of hoarse frames (Praat HNR < 10 dB), one bin per semitone from F#2 (MIDI 42).
# Measured on 11-18: five songs (Don't Cry, Sleeping Pill, 24/7, I Want to Occupy You, ...) shifted by 4-7 keys each; the same note is about equally hoarse in any song and key.
# A#3-E5 is clean; lower gets hoarser; F5 and above breaks down. Below the table use the first bin, above it the last. Re-measure when the voice model changes.
HOARSE_FROM = 42
HOARSE = (.68, .73, .68, .74, .57, .56, .39, .34, .24, .19, .24, .14, .16, .14, .14, .17, .10, .08, .07, .08, .05, .05,
          .05, .05, .04, .04, .04, .05, .03, .03, .04, .03, .04, .07, .06, .28, .56, .83, .97, .98, 1.0, .99, 1.0, 1.0)
EDGE = 5                   # Only look at the main body: drop the top and bottom 5% of notes. A few extreme notes should not drag the whole song into the hoarse range.
NEAR = 0.01               # Keys within 1 percentage point of the best score count as equally good; pick the one closest to the original key.


def emit(**event) -> None:
    print(json.dumps(event, ensure_ascii=False), flush=True)


def _write_text_atomic(path: Path, text: str) -> None:
    """写 JSON 等小文件：先写临时文件再 os.replace，避免两个进程并发写时读到半截/写坏。"""
    tmp = path.with_name(path.name + f".tmp-{os.getpid()}")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def run(cmd: list, cwd: str | None = None, env: dict | None = None) -> str:
    # CREATE_NO_WINDOW：后台补歌词时别让 ffmpeg/子进程在桌面上闪黑窗
    flags = 0x08000000 if sys.platform == "win32" else 0
    done = subprocess.run(cmd, cwd=cwd, env={**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "KMP_DUPLICATE_LIB_OK": "TRUE", **(env or {})},
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", creationflags=flags)
    if done.returncode != 0:
        raise RuntimeError(done.stdout[-800:])
    return done.stdout


def msst(cfg: dict, model: dict, source: Path, out: Path, extract_instrumental: bool = False) -> Path:
    """Run one MSST separation model: the input dir holds only source; return the output dir.
    extract_instrumental: 模型只声明了主唱（如 frazer karaoke）时，让 MSST 用「mix - 主唱」补出伴唱轨；
    拆主唱那一步必须开，否则拿不到 back.wav（学歌会报「里没有 instrumental」）。"""
    inbox = out.with_name(out.name + "_in")
    shutil.rmtree(inbox, ignore_errors=True); shutil.rmtree(out, ignore_errors=True)
    inbox.mkdir(parents=True); out.mkdir(parents=True)
    shutil.copy(source, inbox / "a.wav")
    # 2026-11-28: allow an external MSST entry point. The ROCm build of torch has a broken torch.distributed, so run_msst.py shims it.
    entry = cfg.get("msstEntry") or "inference.py"
    extra = ["--extract_instrumental"] if extract_instrumental else []
    run([cfg["msstPython"], "-u", entry, "--model_type", model["type"], "--config_path", model["config"], "--start_check_point", model["checkpoint"],
         *extra, "--input_folder", str(inbox), "--store_dir", str(out)], cwd=cfg["msstDir"],
        env={"MIOPEN_FIND_MODE": "FAST", "MIOPEN_DEBUG_DISABLE_FIND_DB": "1"})
    return out


_UVR6_METHOD_CACHE: dict[tuple[str, str], dict[str, str]] = {}


def _uvr6_ensure_overrides(model: dict) -> None:
    """Install the small configs/metadata that let UVR6 run our own Mel-Band models.
    Model weights come from the shelf (or the user's existing models); these tiny files ship with the plugin."""
    md = Path(str(model.get("modelsDir") or ""))
    if not md.is_dir():
        return
    root = Path(__file__).resolve().parent.parent / "uvr6_overrides"
    if not root.is_dir():
        return
    cfg_dir = md / "MDX_Net_Models" / "model_data" / "mdx_c_configs"
    meta_dir = md / "MDX_Net_Models" / "model_data"
    for src in (root / "configs").glob("*.yaml"):
        dst = cfg_dir / src.name
        if not dst.exists():
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dst)
    for src in (root / "metadata").glob("*.json"):
        dst = meta_dir / src.name
        if not dst.exists():
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, dst)


def _uvr6_command(cfg: dict, model: dict) -> tuple[list[str], str, dict | None]:
    cli_s = str(model.get("cli") or "").strip()
    env = None
    if cli_s:
        cli = Path(cli_s)
        if not cli.exists():
            raise RuntimeError(f"找不到 UVR_CLI.exe：{cli}；清空设置里的 UVR6 CLI 路径就用插件内置推理代码")
        cmd = [str(cli)]
        cwd = str(cli.parent)
    else:
        # slim install: ship only uvr6's Python source (~21 MB) and run it with our engine venv's torch/ROCm
        root = Path(__file__).resolve().parent.parent / "uvr6"
        if not (root / "uvr6").is_dir():
            raise RuntimeError("没有配置 UVR_CLI.exe，插件里也没有内置 UVR6 推理代码")
        cmd = [str(cfg.get("python") or sys.executable), "-m", "uvr6.cli"]
        cwd = str(root)
        old_pp = os.environ.get("PYTHONPATH")
        env = {"PYTHONPATH": str(root) + ((os.pathsep + old_pp) if old_pp else "")}
    return cmd, cwd, env


def _uvr6_model_methods(cfg: dict, model: dict) -> dict[str, str]:
    """Ask uvr6.cli list-models once per models dir: model display name (lower) -> mdx|vr|demucs."""
    cmd, cwd, env = _uvr6_command(cfg, model)
    models_dir = str(model.get("modelsDir") or "").strip()
    key = (" ".join(cmd), models_dir)
    if key in _UVR6_METHOD_CACHE:
        return _UVR6_METHOD_CACHE[key]
    probe = [*cmd, *(["--models-dir", models_dir] if models_dir else []), "list-models"]
    out = run(probe, cwd=cwd, env=env)
    mapping: dict[str, str] = {}
    section = ""
    for line in out.splitlines():
        raw = line.rstrip()
        s = raw.strip()
        m = re.match(r"^(VR Arc|MDX-Net|Demucs|Apollo)\s*\(\d+\):", s)
        if m:
            section = {"VR Arc": "vr", "MDX-Net": "mdx", "Demucs": "demucs", "Apollo": "mdx"}[m.group(1)]
            continue
        if section and raw.startswith(" ") and s:
            name = re.sub(r"\s*\[(known|needs setup)\]\s*$", "", s)
            mapping[name.lower()] = section
    _UVR6_METHOD_CACHE[key] = mapping
    return mapping


def _uvr6_method_for(cfg: dict, model: dict, mapping: dict[str, str]) -> str:
    """Architecture is a property of the model, not something the user should pick: infer it.
    Falls back to file locations when a display name isn't in list-models."""
    name = str(model.get("model") or "").strip().lower()
    if name in mapping:
        return mapping[name]
    md = Path(str(model.get("modelsDir") or ""))
    for folder, method in (("VR_Models", "vr"), ("MDX_Net_Models", "mdx"), ("Demucs_Models", "demucs")):
        p = md / folder
        if not p.is_dir():
            continue
        for f in p.iterdir():
            if not f.is_file():
                continue
            if f.name.lower() == name or f.stem.lower() == name or f.stem.lower() == os.path.splitext(name)[0]:
                return method
    return ""


def uvr6(cfg: dict, model: dict, source: Path, out: Path) -> Path:
    """Run UVR6's headless CLI on one source file; return the output dir.
    The model dict comes from recipe.json: {engine:'uvr6', cli, modelsDir, model, method}."""
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    _uvr6_ensure_overrides(model)
    cmd, cwd, env = _uvr6_command(cfg, model)
    # 2026-12-17: UVR6 合奏（Ensemble）：把 2 个以上主分离模型各自的结果按算法合并成一对 Vocals/Instrumental
    ensemble = [str(x).strip() for x in (model.get("ensembleModels") or []) if str(x).strip()]
    if len(ensemble) >= 2:
        if model.get("modelsDir"):
            cmd += ["--models-dir", str(model["modelsDir"])]
        cmd += ["separate", "--method", "ensemble", "--stem-pair", "Vocals/Instrumental"]
        for tag in ensemble:
            cmd += ["--model", tag]
        cmd += ["--algorithm", str(model.get("ensembleAlgorithm") or "").strip() or "Max Spec/Min Spec"]
        cmd += ["--defaults", "--format", "WAV", "--set", "wav_type_set=32-bit Float", "--output", str(out), str(source)]
        run(cmd, cwd=cwd, env=env)
        # 合奏会在 out 下留一个 Ensembled_Outputs_<ts>/ 中间目录（各模型自己的分轨）；
        # 只留根目录合并后的最终轨，免得后面把它当成多轨模型的分轨再相加一遍
        for sub in out.iterdir():
            if sub.is_dir() and sub.name.startswith("Ensembled_Outputs"):
                shutil.rmtree(sub, ignore_errors=True)
        return out
    method = ""
    try:
        method = _uvr6_method_for(cfg, model, _uvr6_model_methods(cfg, model))
    except Exception:
        method = ""
    if not method:
        saved = str(model.get("method") or "").strip()
        method = saved if saved in ("mdx", "vr", "demucs") else "mdx"
    if model.get("modelsDir"):
        cmd += ["--models-dir", str(model["modelsDir"])]
    cmd += ["separate", "--method", method, "--model", str(model["model"]),
            "--defaults", "--format", "WAV", "--set", "wav_type_set=32-bit Float", "--output", str(out), str(source)]
    run(cmd, cwd=cwd, env=env)
    return out


def pick_uvr6(folder: Path, *names: str) -> Path:
    hits = [path for path in folder.rglob("*.wav") if any(f"({n})" in path.stem.lower() for n in names)]
    # 顶层合并结果优先（合奏/多轨中间目录里的同名分轨排在后面）
    hits.sort(key=lambda path: (len(path.relative_to(folder).parts), str(path).lower()))
    if hits:
        return hits[0]
    raise RuntimeError(f"{folder} 里没有 {names}: {[p.name for p in folder.rglob('*.wav')]}")


def uvr6_karaoke_pick(folder: Path) -> tuple[Path, Path]:
    """Two-stem karaoke models disagree on which output is the lead (Vocals or Instrumental).
    Prefer explicit Lead/Back labels when present (e.g. BS-PF-SV_V2 的 Lead / Back Instrum); otherwise fall back to the louder one."""
    stems = [p for p in folder.rglob("*.wav")]
    top = [p for p in stems if p.parent == folder]
    if top:
        stems = top
    if len(stems) < 2:
        raise RuntimeError(f"UVR6 拆主唱只出了 {len(stems)} 轨，需要主唱 + 伴唱两轨：{[p.name for p in stems]}")
    low = lambda p: p.stem.lower()
    if len(stems) == 2:
        # 1) 明确写 Lead / Back(ing) / Harmony 的
        leads = [p for p in stems if "(lead)" in low(p) or "(lead vocal)" in low(p) or "(main vocal)" in low(p)]
        backs = [p for p in stems if "(back" in low(p) or "(harmony)" in low(p)]
        if len(leads) == 1 and len(backs) == 1 and leads[0] != backs[0]:
            return leads[0], backs[0]
        # 2) (Vocals)/(Instrumental) 这对：UVR6 karaoke 模型实测 5 个（becruily / anvuew / aufr33-viperx /
        #    UVR-MDX-NET Karaoke 1、2）都是 Vocals=主唱、Instrumental=伴唱（相关系数 0.99 vs 0.06~0.11），
        #    不再靠响度猜（伴唱比主唱响时会互换）
        vocs = [p for p in stems if "(vocals)" in low(p) or "(vocal)" in low(p)]
        insts = [p for p in stems if "(instrumental)" in low(p)]
        if len(vocs) == 1 and len(insts) == 1:
            return vocs[0], insts[0]
    def loudness(path: Path) -> float:
        y, _ = sf.read(str(path), dtype="float32")
        if y.ndim > 1:
            y = y.mean(axis=1)
        return float(np.sqrt(np.mean(np.square(y)))) if len(y) else 0.0
    stems.sort(key=loudness, reverse=True)
    return stems[0], stems[1]


def pick(folder: Path, *names: str) -> Path:
    for path in folder.rglob("*.wav"):
        if path.stem.lower() in names:
            return path
    raise RuntimeError(f"{folder} 里没有 {names}: {[p.name for p in folder.rglob('*.wav')]}")


def collect_inst_stems(sep_dir: Path) -> list[Path]:
    """分离结果里的非人声伴奏轨：MSST 在 sep/<输入名>/*.wav，UVR6 在 sep/*.wav；
    排除合奏的 Ensembled_Outputs_* 中间目录，以及人声轨 Vocals/(Vocals)。"""
    if not sep_dir.exists():
        return []
    out: list[Path] = []
    for p in sep_dir.rglob("*.wav"):
        if not p.is_file():
            continue
        if any(part.startswith("Ensembled_Outputs") for part in p.relative_to(sep_dir).parts):
            continue
        low = p.stem.lower()
        if low in ("vocals", "vocal", "mixture") or "(vocals)" in low:
            continue
        out.append(p)
    return out


def pick_msst_instrumental(folder: Path) -> Path:
    """人声/伴奏直出模型（deux）的伴奏轨：优先模型自己的 Instrumental_from_model，
    其次才是 MSST 的 instrumental（相减轨）或其他模型里的 other 轨。"""
    for cand in ("instrumental_from_model", "instrumental", "other"):
        try:
            return pick(folder, cand)
        except Exception:
            continue
    raise RuntimeError(f"{folder} 里没有伴奏轨（instrumental_from_model / instrumental / other）: {[p.name for p in folder.rglob('*.wav')]}")


def analyze_singing(vocal: np.ndarray) -> dict:
    """How steady the singing is: share of stable notes among voiced notes. Recorded only: fast songs and EDM vocals also score low; the model decides from the title whether it is a song."""
    y = librosa.resample(vocal, orig_sr=SR, target_sr=16000)
    hop = 320
    f0 = librosa.yin(y, fmin=90, fmax=1000, sr=16000, frame_length=1024, hop_length=hop)
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=hop)[0][: len(f0)]
    voiced = rms > max(float(np.percentile(rms, 95)) * 0.1, 1e-4)
    midi = 69 + 12 * np.log2(np.maximum(f0, 1) / 440)
    stable = np.abs(np.diff(midi, prepend=midi[0])) < 0.5
    run_len = 0
    held = np.zeros(len(f0), dtype=bool)
    for i in range(len(f0)):                              # A note counts as "held" only when it lasts over 200 ms
        run_len = run_len + 1 if voiced[i] and stable[i] else 0
        if run_len >= 10:
            held[i - run_len + 1: i + 1] = True
    score = float(held.sum() / max(1, voiced.sum()))
    return {"score": round(score, 3), "vocalRatio": round(float(voiced.mean()), 3)}


def sung_f0(vocal: np.ndarray) -> np.ndarray:
    """Measure pitch ourselves when there is no fixed pitch (harmonies not split, pitch fix failed): pyin, one frame per 20 ms"""
    y = librosa.resample(vocal, orig_sr=SR, target_sr=16000)
    f0, voiced, _ = librosa.pyin(y, fmin=70, fmax=1100, sr=16000, frame_length=1024, hop_length=320, fill_na=0.0)
    # No confidence filter: low, rough bass notes generally have low confidence (after moving up an octave: 0.12 below 200 Hz); filtering would leave only the highs
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=320)[0][: len(f0)]
    return f0[voiced & (rms > max(float(np.percentile(rms, 95)) * 0.1, 1e-4))]


def song_key(y: np.ndarray, sr: int, f0: np.ndarray | None = None) -> dict:
    """自动估调性（2026-12-18 pitchlab）：优先用 F0 音符驻留直方图，否则退回音频 chroma。
    返回 root/scale/confidence/margin/score/fallback/reason；置信度低时 scale='chromatic'（只修半音），
    避免整首被错误的大调/小调硬修。"""
    try:
        import auto_tune
        if f0 is not None and int((np.asarray(f0) > 0).sum()) >= 50:
            return auto_tune.estimate_key(f0=np.asarray(f0, dtype=np.float64))
        chroma = librosa.feature.chroma_cqt(y=y, sr=sr).mean(axis=1)
        return auto_tune.estimate_key(chroma=chroma)
    except Exception as err:
        return {"root": 0, "scale": "chromatic", "confidence": 0.0, "margin": 0.0, "score": 0.0,
                "fallback": True, "reason": f"估调出错，改用 Chromatic：{err}"[-200:]}


def choose_key(f0: np.ndarray) -> tuple[int, float, dict]:
    """For each candidate key: look up every main-body note (top and bottom EDGE% dropped) in the HOARSE table; score = mean hoarseness, lower is better.
    Keys within NEAR count as equally good; pick the one closest to the original key. Returns key, original median pitch, and per-key scores."""
    sung = f0[f0 > 0]
    if not len(sung):
        return 0, TARGET_HZ, {}
    notes = 12 * np.log2(sung / 440) + 69
    lo, hi = np.percentile(notes, [EDGE, 100 - EDGE])
    notes = np.round(notes[(notes >= lo) & (notes <= hi)]).astype(int)
    table = np.array(HOARSE)
    scores = {k: float(table[np.clip(notes + k - HOARSE_FROM, 0, len(table) - 1)].mean()) for k in KEYS}
    best = min(scores.values())
    key = min((k for k in KEYS if scores[k] <= best + NEAR), key=abs)
    return key, float(np.median(sung)), {str(k): round(v, 3) for k, v in scores.items()}


def backing_shift(key: int) -> int:
    """Only transpose the accompaniment by less than an octave, choosing the smaller shift (+17 -> +5, +19 -> -5, -3 -> -3): she stays in key across a full octave anyway"""
    return (key + 6) % 12 - 6


def shift_backing(path: Path, key: int) -> None:
    """When it is not an octave, transpose the accompaniment too.
    2026-12-18 pitchlab: use ffmpeg Rubber Band quality mode + formant preserved (Pedalboard's default speed mode sounded floaty)."""
    if not key:
        return
    tmp = path.with_name(path.stem + ".__shift_tmp" + path.suffix)
    ratio = 2.0 ** (key / 12.0)
    run(["ffmpeg", "-v", "error", "-y", "-i", str(path), "-af",
         f"rubberband=pitch={ratio:.12f}:tempo=1:pitchq=quality:formant=preserved",
         "-ar", "44100", str(tmp)])
    tmp.replace(path)


def enginePython(cfg: dict) -> str:
    """Interpreter for the SVC/pitch-fix scripts. Old config calls it rvcPython, new config calls it python (both accepted)"""
    py = cfg.get("python") or cfg.get("rvcPython")
    if not py:
        raise SystemExit("配方里没有 python（学歌用的解释器），重新学一遍这首歌生成新的 recipe.json")
    return py


def convert(cfg: dict, source: Path, out: Path, key: int, f0_path: Path | None = None) -> dict:
    """Voice conversion. Returns svc_convert.py's JSON (engine=dsvc means converted; passthrough means the bridge timed out or was down, so the original singer is used)"""
    svc = cfg.get("svc") or {}
    step = int(svc.get("step") or 0)
    chunk = float(svc.get("chunkSec") or 0)
    base = [enginePython(cfg), str(Path(__file__).with_name("svc_convert.py")), "--key", str(key)]
    if step > 0:
        base += ["--step", str(step)]
    # 2026-12-30: 推理采样器 method（euler/rk4）与起点 t_start（0–1）——没设/auto 时用引擎配置默认（euler / 0.0）
    _m = str(svc.get("method") or "").strip().lower()
    if _m in ("euler", "rk4"):
        base += ["--method", _m]
    _ts_raw = str(svc.get("tStart") if svc.get("tStart") is not None else "").strip().lower()
    if _ts_raw not in ("", "auto"):
        try:
            _ts = float(_ts_raw)
            if 0.0 <= _ts <= 1.0:
                base += ["--t-start", ("%.4f" % _ts).rstrip("0").rstrip(".") or "0"]
        except (TypeError, ValueError):
            pass
    f0_args = ["--f0", str(f0_path)] if (f0_path and Path(f0_path).exists()) else []

    def fit_rate(dst: Path, want: int) -> None:
        """The engine renders at its own rate; bring the file back so chunks and the final mix stay in sync."""
        info = sf.info(str(dst))
        if not info.frames or info.samplerate == want:
            return
        x, _ = sf.read(str(dst), dtype="float32", always_2d=False)
        if getattr(x, "ndim", 1) > 1:
            x = x[:, 0]
        n_new = int(round(len(x) * want / info.samplerate))
        y = np.interp(np.linspace(0, len(x) - 1, n_new), np.arange(len(x)), x).astype(np.float32)
        sf.write(str(dst), y, want)

    def once(src: Path, dst: Path, extra: list | None = None) -> dict:
        text = run(base + (extra or []) + ["--input", str(src), "--output", str(dst)])
        rows = [line for line in text.splitlines() if line.strip().startswith("{")]
        fit_rate(dst, sf.info(str(src)).samplerate)
        return json.loads(rows[-1]) if rows else {}

    # 2026-12-06: 整首一次推理听感最自然（分段每段独立起音，段边界会掉音量、音色变亮）。
    # 默认整首；真跑不动（显存不足/引擎崩）再退到 60 秒分段，并打印原因。
    if chunk <= 0:
        try:
            return once(source, out, f0_args)
        except Exception as err:
            emit(step="convert", state="log", message="整首换声失败，改成分段重试：" + str(err)[-160:])
            chunk = 60.0

    if chunk > 0:
        data, sr = sf.read(str(source), dtype="float32")
        if getattr(data, "ndim", 1) > 1:
            data = data[:, 0]
        total = len(data) / float(sr)
        full_plan = np.load(f0_path).astype(np.float32) if (f0_path and Path(f0_path).exists()) else None

        def chunked(seg_len: float) -> dict:
            # Long song: convert one chunk at a time so peak VRAM follows the chunk, not the song.
            fade, parts = 0.3, source.parent / "svc_parts"
            # 2026-12-06: 切点找换气/句间停顿（10ms 能量包络里最安静的位置），不切在音中间——
            # 段边界落在静音里，拼接处听不出来。
            hop10 = int(0.01 * sr)
            nfr = len(data) // hop10
            env = np.sqrt((data[:nfr * hop10].astype(np.float64).reshape(nfr, hop10) ** 2).mean(axis=1)) if nfr else np.array([])

            def cut_at(sec: float) -> float:
                if len(env) < 10:
                    return sec
                c, half = int(sec * 100), 400  # ±4 秒里找
                lo, hi = max(1, c - half), min(len(env) - 1, c + half)
                if hi <= lo:
                    return sec
                sm = np.convolve(env, np.ones(6) / 6, mode="same")
                return (lo + int(np.argmin(sm[lo:hi]))) / 100.0
            shutil.rmtree(parts, ignore_errors=True)
            parts.mkdir(parents=True, exist_ok=True)
            acc = np.zeros(len(data), dtype=np.float32)
            wsum = np.zeros(len(data), dtype=np.float32)
            fade_n = int(fade * sr)
            start, idx, last = 0.0, 0, {}
            while start < total - 0.05:
                a = int(round(start * sr))
                end = min(total, start + seg_len)
                if end < total - 0.5:
                    end = max(end - 6.0, cut_at(end))  # 别切到上一段里去
                b = min(len(data), int(round(min(total, end + fade) * sr)))
                # 带 2 秒前文：让模型知道「前面在唱什么」，起音更像连续唱下去；出来再把前文裁掉
                pre = int(2.0 * sr)
                a_ctx = max(0, a - pre)
                seg_in, seg_out = parts / ("in%02d.wav" % idx), parts / ("out%02d.wav" % idx)
                sf.write(str(seg_in), data[a_ctx:b], sr)
                # 2026-12-19 pitchlab: 分段换声也要带上这一段对应的自动 F0 计划，否则 60s 分段路径会退回桥自提 F0
                extra = None
                if full_plan is not None:
                    fa = int(round(a_ctx / sr * 100.0))
                    nfr = int(round((b - a_ctx) / sr * 100.0))
                    sl = full_plan[fa:fa + nfr]
                    if len(sl) >= 2:
                        fsl = parts / ("f0_%02d.npy" % idx)
                        np.save(fsl, sl)
                        extra = ["--f0", str(fsl)]
                last = once(seg_in, seg_out, extra)
                seg, _ = sf.read(str(seg_out), dtype="float32")
                if getattr(seg, "ndim", 1) > 1:
                    seg = seg[:, 0]
                lead = a - a_ctx
                if lead > 0:
                    seg = seg[lead:]
                n = min(len(seg), len(data) - a)
                w = np.ones(n, dtype=np.float32)
                if a > 0:
                    m = min(fade_n, n)
                    w[:m] = np.linspace(0.0, 1.0, m, dtype=np.float32)
                # 非最后一段的尾部多渲染到 end+fade，正好和下一段开头重叠：这里淡出，下一段淡入，wsum 保持 1 无台阶
                if end < total - 0.5:
                    m = min(fade_n, n)
                    w[-m:] = np.linspace(1.0, 0.0, m, dtype=np.float32)
                acc[a:a + n] += seg[:n] * w
                wsum[a:a + n] += w
                idx += 1
                start = end
            sf.write(str(out), acc / np.maximum(wsum, 1e-6), sr)
            res = dict(last)
            res["segments"] = idx
            res["chunkSec"] = seg_len
            return res

        if total > chunk * 1.3:
            try:
                return chunked(chunk)
            except Exception:
                # Likely out of VRAM: halve the chunk and try once more before falling back.
                if chunk > 20:
                    try:
                        return chunked(max(20.0, chunk / 2))
                    except Exception:
                        pass
    # 2026-12-20 #7：分段重试都失败后的整首兜底也要带上修音后的 F0 参数（以前漏传 → 静默退回桥自提 F0，修音白做）
    return once(source, out, f0_args)


def release_engine(stop_f0: bool = False) -> None:
    """Voice for this song is done: ask the bridge to drop the model so the VRAM goes back.
    Best effort - no bridge, an old bridge, or a timeout must never fail the song.
    2026-12-30: 默认只停换声 engine；f0 服务保留给下一轨修音复用（对唱两轨），只有本地 CREPE 兜底前需要腾显存才停 f0（stop_f0=True → /stop-engine?f0=1）。"""
    base = (os.environ.get("DSH_SING_SVC") or "").rstrip("/")
    if not base:
        return
    root = base[:-len("/convert")] if base.endswith("/convert") else base
    try:
        req = urllib.request.Request(
            root + ("/stop-engine?f0=1" if stop_f0 else "/stop-engine"), method="GET",
            headers={"x-svc-token": os.environ.get("DSH_SING_SVC_TOKEN") or ""},
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            resp.read()
    except Exception:
        pass


def run_pitch_engine_stage(cfg: dict, dry_path: Path, work: Path, raw_f0: Path | None = None,
                           params_path: Path | None = None, overrides: dict | None = None) -> dict:
    """独立修音引擎入口：analyze（或已有 raw_f0）→ auto → 写 raw.npy / pitch.npy / 报告。

    CREPE 兜底由这里按需触发并把 hints 交给引擎。
    """
    work.mkdir(parents=True, exist_ok=True)
    # 2026-12-20 工作流：pitch 节点参数 → 临时 --params JSON（只带显式覆盖项，引擎自己补默认）
    if params_path is None:
        tuning = overrides
        if tuning is None and isinstance(cfg.get("pitchParams"), dict):
            tuning = (cfg.get("pitchParams") or {}).get("tuning")
        if isinstance(tuning, dict) and tuning:
            params_path = work / "pitch_params.json"
            params_path.write_text(json.dumps({"tuning": tuning}, ensure_ascii=False), encoding="utf-8")
    py = enginePython(cfg)
    script = str(Path(__file__).with_name("pitch_engine.py"))
    raw_path = work / "raw.npy"
    plan_path = work / "pitch.npy"
    report_path = work / "pitch_engine_report.json"
    if raw_f0 is None:
        ana_args = [py, script, "analyze", "--audio", str(dry_path), "--out", str(raw_path)]
        # 2026-12-31：原曲（未分离）作为 f0 裁判的原曲参考（可选；没有就照旧只靠干声）
        orig_candidates = [work / "mix.wav", work.parent / "edit" / "orig.mp3", work.parent / "orig.mp3"]
        orig_path = next((p for p in orig_candidates if p.exists()), None)
        if orig_path is not None:
            ana_args += ["--orig", str(orig_path)]
        out = run(ana_args)
        try:
            aj = json.loads([line for line in out.splitlines() if line.strip().startswith("{")][-1])
        except Exception as err:
            raise RuntimeError("修音引擎 analyze 没有返回 JSON：" + out[-300:]) from err
        if not aj.get("ok"):
            raise RuntimeError("修音引擎 analyze 失败：" + str(aj.get("error", "")))
    else:
        raw = np.load(raw_f0).astype(np.float32).reshape(-1)
        np.save(raw_path, raw)
    raw = np.load(raw_path).astype(np.float64)
    if raw.size == 0 or int((raw > 0).sum()) < 50:
        raise RuntimeError("干声有效音高太少，跳过自动修音")
    args = [py, script, "auto", "--raw", str(raw_path), "--dry", str(dry_path),
            "--out-plan", str(plan_path), "--out-report", str(report_path)]
    if params_path:
        args += ["--params", str(params_path)]
    try:
        import auto_pitch
        # 2026-12-31：只有修音参数真开了 extremeGlide 时 CREPE hints 才会被用（默认关，12-22 起）。
        # 此前只看 raw 有没有极端滑落就无条件跑 CREPE —— 学《请让爱情相信你》白等 ~97s
        # （实测带去/不带去 hints 的 pitch plan 逐帧一致）。参数文件读不出来时保守照旧跑。
        glide_on = True
        try:
            import pitch_engine
            over = json.loads(Path(params_path).read_text(encoding="utf-8")) if params_path and Path(params_path).exists() else None
            glide_on = bool(pitch_engine.merge_params(over)["repairs"].get("extremeGlide", True))
        except Exception:
            glide_on = True
        if glide_on and auto_pitch.find_extreme_glides(raw):
            dry_f0_path = work / "dry_f0_for_crepe.npy"
            crepe_path = work / "crepe_hints.npy"
            np.save(dry_f0_path, raw.astype(np.float32))
            # bridge /f0 leaves the DDSP engine process resident; on ROCm it slows local CREPE (239s -> 52s measured)
            # 2026-12-30: CREPE 兜底前连 f0 服务一起停（腾显存），否则只停 engine、f0 留给下一轨复用
            try:
                release_engine(stop_f0=True)
                time.sleep(1.0)
            except Exception:
                pass
            crepe_home = Path(cfg.get("home") or os.environ.get("XIAOMAN_SING_HOME") or os.environ.get("DSH_SING_HOME") or "~/.dsh/dsh-xiaoman-cover").expanduser()
            # 2026-12-31：MIOpen 卷积调优库按输入形状逐条存，CREPE 段长每首不同 → 新歌常要现场调优
            # ~70–270s（GPU 满载）。FAST 跳过调优直接走启发式：实测 23.6s（对比空库 268s）、
            # 轨迹与调优版差均值 1.17Hz / 最大 4.44Hz，最终修音 plan 差 mean 0.0135 音分、最大 7.7 音分（无可听差）。
            run([py, str(Path(__file__).with_name("crepe_refine.py")), "--dry", str(dry_path),
                 "--f0", str(dry_f0_path), "--out", str(crepe_path), "--home", str(crepe_home)],
                env={"MIOPEN_FIND_MODE": "FAST"})
            if crepe_path.exists():
                args += ["--crepe-hints", str(crepe_path)]
                emit(step="pitch", state="log", message="自动修音：发现极端八度滑落段，已用局部 CREPE 轨迹兜底")
    except Exception as err:
        emit(step="pitch", state="log", message="CREPE 兜底没跑成，改用上下文补平：" + str(err)[-160:])
    out = run(args)
    try:
        res = json.loads([line for line in out.splitlines() if line.strip().startswith("{")][-1])
    except Exception as err:
        raise RuntimeError("修音引擎 auto 没有返回 JSON：" + out[-300:]) from err
    if not res.get("ok"):
        raise RuntimeError("修音引擎 auto 失败：" + str(res.get("error", "")))
    report = json.loads(report_path.read_text(encoding="utf-8"))
    np.save(work / "auto_target.npy", np.load(plan_path).astype(np.float32))
    return report


def beats_of(inst: np.ndarray) -> dict:
    y = librosa.resample(inst, orig_sr=SR, target_sr=22050)
    tempo, frames = librosa.beat.beat_track(y=y, sr=22050, units="time")
    beats = [round(float(t), 3) for t in frames]
    return {"bpm": round(float(np.atleast_1d(tempo)[0]), 1), "beats": beats, "downbeats": beats[::4]}


def sections_of(mix: np.ndarray, downbeats: list[float]) -> list[dict]:
    """Bucket loudness in bars into three levels: smooth loudness over 4 bars first, merge segments shorter than MIN_BARS into the previous one so the stage does not flash."""
    if len(downbeats) < 2:
        return []
    edges = [0.0, *downbeats, len(mix) / SR]
    energy = np.array([math.sqrt(float(np.mean(mix[int(a * SR):max(int(a * SR) + 1, int(b * SR))] ** 2))) for a, b in zip(edges, edges[1:])])
    energy = np.convolve(np.pad(energy, 2, mode="edge"), np.ones(5) / 5, "valid")
    low, high = np.percentile(energy, 25), np.percentile(energy, 70)
    kinds = ["chorus" if e >= high else "quiet" if e <= low else "verse" for e in energy]
    runs: list[dict] = []
    for i, kind in enumerate(kinds):
        if runs and runs[-1]["kind"] == kind:
            runs[-1]["bars"] += 1
        else:
            runs.append({"kind": kind, "start": i, "bars": 1})
    merged: list[dict] = []
    for run_ in runs:
        if merged and (run_["bars"] < MIN_BARS or merged[-1]["kind"] == run_["kind"]):
            merged[-1]["bars"] += run_["bars"]
        else:
            merged.append(run_)
    return [{"startSec": round(edges[m["start"]], 3), "endSec": round(edges[m["start"] + m["bars"]], 3), "kind": m["kind"]} for m in merged]


def _last_sound_sec(paths: list, floor_db: float = -60.0, win: float = 0.05) -> float:
    """Where the song's real audio ends (most sources carry a few seconds of silent padding)."""
    amp = 10 ** (floor_db / 20.0)
    last = 0.0
    for p in paths:
        if p is None or not Path(p).exists():
            continue
        y, sr = sf.read(str(p), dtype="float32", always_2d=False)
        if getattr(y, "ndim", 1) > 1:
            y = y.mean(axis=1)
        n = max(1, int(sr * win))
        k = (len(y) // n) * n
        if k <= 0:
            continue
        rms = np.sqrt((y[:k].reshape(-1, n) ** 2).mean(axis=1))
        idx = np.where(rms > amp)[0]
        if len(idx):
            last = max(last, (int(idx[-1]) + 1) * win)
    return last


def auto_accomp_gain(voice, inst, under_db: float = 3.5, trim: float = 0.8, other=None, other_gain: float = 1.0) -> tuple[float, dict]:
    """人声-伴奏自动响度匹配（2026-12-31）：返回伴奏应乘的增益，让人声在唱段比伴奏高 under_db dB。

    voice / inst：44.1k 音频数组（单声道或立体声皆可；内部转单声道）；只需时间对齐。
    只在「人声真正在唱」的 50ms 帧上分别量 RMS（避免长前奏/间奏把伴奏量得偏轻），按相对电平算增益；
    trim = 手动微调倍率（0.8 为默认中性：调小 → 伴奏更轻、人声更靠前）。没有足够唱段时退回 trim（旧手动行为）。
    other / other_gain：对唱另一声部（2027-01-01 ④）——按 other_gain 加进「人声」一起量，
    目标变成「两路合起来」在唱段比伴奏高 under_db dB（对唱也参与自动压伴奏）。"""
    v = np.asarray(voice, dtype=np.float32)
    a = np.asarray(inst, dtype=np.float32)
    if v.ndim > 1:
        v = v.mean(axis=1)
    if a.ndim > 1:
        a = a.mean(axis=1)
    o = None
    if other is not None:
        o = np.asarray(other, dtype=np.float32)
        if o.ndim > 1:
            o = o.mean(axis=1)
    n = min(len(v), len(a), len(o) if o is not None else len(v))
    info = {"enabled": True, "underDb": float(under_db), "trim": float(trim), "gain": float(trim), "used": False, "activeSec": 0.0, "otherUsed": o is not None}
    hop = int(0.05 * SR)
    if n < hop * 4:
        return float(trim), info
    if o is not None:
        v = v[:n] + float(other_gain) * o[:n]
    nf = n // hop
    vf = v[: nf * hop].reshape(nf, hop)
    af = a[: nf * hop].reshape(nf, hop)
    vr = np.sqrt(np.mean(vf * vf, axis=1))
    ar = np.sqrt(np.mean(af * af, axis=1))
    p95 = float(np.percentile(vr, 95))
    active = vr > max(0.08 * p95, 1e-4)
    if int(active.sum()) < 4:
        return float(trim), info
    vdb = 20.0 * math.log10(max(float(np.sqrt(np.mean(vr[active] ** 2))), 1e-6))
    adb = 20.0 * math.log10(max(float(np.sqrt(np.mean(ar[active] ** 2))), 1e-6))
    raw = 10.0 ** ((vdb - float(under_db) - adb) / 20.0) * (float(trim) / 0.8)
    gain = float(min(1.5, max(0.05, raw)))
    info.update({"gain": gain, "rawGain": float(raw), "used": True, "activeSec": round(float(active.sum()) * 0.05, 2),
                 "voiceActiveDb": round(vdb, 2), "instActiveDb": round(adb, 2)})
    return gain, info


def mix_song(cover: Path, inst: Path, back: Path | None, out: Path, harmony: float = 0.0, out_format: str = "mp3", accomp: float = 0.8,
             auto_accomp: bool = False, accomp_under_db: float = 3.5, duet: bool = False) -> None:
    """Her voice + accompaniment + harmonies -> mix.mp3 / mix.flac (accompaniment and harmonies must already be transposed).

    harmony: backing-vocal mix level (0 = leave the original singer's harmonies out, which is the default:
    harmonies are the same person's voice and are not converted, so mixing them in makes the chorus sound like two singers)"""
    # 2026-12-31：自动压伴奏（默认在链路步骤 mix 里开）：先按与成品相同的 loudnorm 把女声规范化，再在「唱段」上量
    # 人声与伴奏的 RMS；自动算伴奏增益，让人声在唱段比伴奏高 accomp_under_db（默认 3.5）dB。修音页试听/重唱也走同一算法。
    tmp_dir: Path | None = None
    voice_in = cover
    inst_gain = float(accomp)
    use_auto = bool(auto_accomp)
    with_harmony = bool(back and back.exists() and harmony > 0.02)
    try:
        if use_auto:
            try:
                tmp_dir = Path(tempfile.mkdtemp(prefix="xm-mix-"))
                vnorm = tmp_dir / "vnorm.wav"
                run(["ffmpeg", "-v", "error", "-y", "-i", str(cover), "-af",
                     "aresample=44100,loudnorm=I=-16:TP=-2:LRA=11,aformat=channel_layouts=stereo",
                     "-ar", "44100", "-c:a", "pcm_s24le", str(vnorm)])
                vv, _ = sf.read(str(vnorm), dtype="float32")
                ia, _ = sf.read(str(inst), dtype="float32")
                meas_other = None
                if duet and with_harmony:
                    # 2027-01-01 ④：对唱的另一路也是「人声」——按实际混入的比例（harmony，通常 1.0）一起量，
                    # 不然只量主轨会以为人声很轻、反把伴奏抬高。
                    meas_other, _ = sf.read(str(back), dtype="float32")
                g, _info = auto_accomp_gain(vv, ia, accomp_under_db, accomp, other=meas_other, other_gain=harmony)
                inst_gain = float(g)
                voice_in = vnorm
            except Exception:
                use_auto = False
                inst_gain = float(accomp)
                voice_in = cover
        inputs = ["-i", str(voice_in), "-i", str(inst)]
        # 2026-12-23 默认比例：人声 1 : 伴奏 0.8（哥哥听感：0.9 时伴奏略压人声）；伴唱 harmonyMix 默认 0.4；不额外做软削波（tanh 会失真）。
        # 合轨后必须限幅到 -1dBFS：amix 直接相加会让峰值超过 0dBFS（整首削顶，"在人"这种叠合处最先听破）
        if use_auto:
            graph = f"[0:a]anull[v];[1:a]volume={inst_gain:.4f}[b];"
        else:
            graph = f"[0:a]aresample=44100,loudnorm=I=-16:TP=-2:LRA=11,aformat=channel_layouts=stereo[v];[1:a]volume={inst_gain:.3f}[b];"
        if with_harmony:
            inputs += ["-i", str(back)]
            if duet:
                # 2027-01-01 ④：换声出来的另一路是单声道，amix 自动上混会把它压 3dB；直接并到左右声道，保证「另一路满量 1.0」
                try:
                    _bmono = sf.info(str(back)).channels == 1
                except Exception:
                    _bmono = False
                if _bmono:
                    graph += f"[2:a]pan=stereo|c0=c0|c1=c0,volume={harmony:.3f}[h];"
                else:
                    graph += f"[2:a]volume={harmony:.3f}[h];"
            else:
                graph += f"[2:a]volume={harmony:.3f}[h];"
            graph += "[v][b][h]amix=inputs=3:duration=longest:normalize=0,alimiter=limit=0.891:level=0[m]"
        else:
            graph += "[v][b]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.891:level=0[m]"
        # 原曲结尾常带几秒淡出和留白，整首保留会让播放器空转：只保留 0.35 秒收尾
        tail = _last_sound_sec([voice_in, inst, back if with_harmony else None]) + 0.35
        args = ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", graph, "-map", "[m]"]
        if tail > 1.0:
            args += ["-t", f"{tail:.3f}"]
        if out_format == "flac":
            # 2026-12-13: loudnorm 会把输出抬到 32bit/192kHz（比原曲还大 3 倍）；成品固定回 CD 规格 44.1k/16bit
            run([*args, "-ar", "44100", "-sample_fmt", "s16", "-c:a", "flac", str(out)])
        else:
            run([*args, "-ar", "44100", "-c:a", "libmp3lame", "-q:a", "2", str(out)])
    finally:
        if tmp_dir is not None:
            shutil.rmtree(tmp_dir, ignore_errors=True)


def keep_edit(work: Path, out: Path, key: int, scores: dict, f0_transposed: bool = False, second: dict | None = None) -> None:
    """What the pitch page needs: the stems of every learning step (original, accompaniment, vocals, lead, harmony, dry vocal, for spectrograms and A/B listening), the untransposed accompaniment, measured and fixed pitch. Dry vocal is lossless (used to re-convert her voice)"""
    edit = out / "edit"; edit.mkdir(parents=True, exist_ok=True)
    mp3 = lambda src, dst: run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-c:a", "libmp3lame", "-q:a", "2", str(dst)])
    run(["ffmpeg", "-v", "error", "-y", "-i", str(work / "dry.wav"), "-ac", "1", "-c:a", "flac", str(edit / "dry.flac")])
    mp3(work / "mix.wav", edit / "orig.mp3")        # Original track (from Bilibili, cut to the longest duration)
    mp3(work / "vocals.wav", edit / "vocals.mp3")    # Remove accompaniment: vocals (with harmonies)
    mp3(work / "inst.wav", edit / "inst.mp3")        # Accompaniment
    if (work / "lead.wav").exists():
        mp3(work / "lead.wav", edit / "lead.mp3")    # Remove harmonies: lead vocal (reverb still there)
    if (work / "back.wav").exists():
        mp3(work / "back.wav", edit / "back.mp3")
    for name in ("raw.npy", "pitch.npy"):
        if (work / name).exists():
            if name == "pitch.npy" and f0_transposed:
                # 2026-12-22 Batch 15：修音页的 edit/plan.npy 一律存「未移调基准」（移调由 edit.json 的 key 在保存/试听时施加：
                # 桥/引擎 f0_t = f0 × 2^(key/12)）。学歌的 work/pitch.npy 保持引擎输出的移调版（换声 conv_key=0 用）。
                _pl = np.load(work / name).astype(np.float32)
                _g = np.float32(2.0 ** (-int(key or 0) / 12.0))
                _pl = np.where(_pl > 0, _pl * _g, _pl).astype(np.float32)
                np.save(edit / "plan.npy", _pl)
            else:
                shutil.copy(work / name, edit / ("plan.npy" if name == "pitch.npy" else name))
    # 2026-12-23 Batch 46（P1-8）：重跑/重混时保留用户已保存的手动修音 ops 与键位（之前无条件写 ops=[]、key=autoKeyShift → 重跑任一节点手修全丢）。
    ej = edit / "edit.json"
    prev = {}
    try:
        if ej.exists():
            _pv = json.loads(ej.read_text(encoding="utf-8"))
            if isinstance(_pv, dict):
                prev = _pv
    except Exception:
        prev = {}
    keep_ops = prev.get("ops") if isinstance(prev.get("ops"), list) else []
    keep_key = prev.get("key") if isinstance(prev.get("key"), (int, float)) else key
    _write_text_atomic(ej, json.dumps({"format": 1, "autoKey": key, "key": int(keep_key), "keyScores": scores, "ops": keep_ops}, ensure_ascii=False))
    # 2026-01-01：对唱「两边都换」时把第二轨（男声）的修音素材也留在 edit/duet2/，修音页可切轨编辑、重唱两轨一起重新修音换声。
    _sec_work = work / "duet2"
    _sec_edit = edit / "duet2"
    if second and (Path(second.get("dir") or "") == _sec_work) and (_sec_work / "dry.wav").exists():
        _sec_edit.mkdir(parents=True, exist_ok=True)
        run(["ffmpeg", "-v", "error", "-y", "-i", str(_sec_work / "dry.wav"), "-ac", "1", "-c:a", "flac", str(_sec_edit / "dry.flac")])
        for name in ("raw.npy", "pitch.npy"):
            if (_sec_work / name).exists():
                if name == "pitch.npy" and second.get("transposed"):
                    _pl2 = np.load(_sec_work / name).astype(np.float32)
                    _k2 = int(second.get("key") or 0)
                    _g2 = np.float32(2.0 ** (-_k2 / 12.0))
                    _pl2 = np.where(_pl2 > 0, _pl2 * _g2, _pl2).astype(np.float32)
                    np.save(_sec_edit / "plan.npy", _pl2)
                else:
                    shutil.copy(_sec_work / name, _sec_edit / ("plan.npy" if name == "pitch.npy" else name))
        try:
            _prev2 = json.loads((_sec_edit / "edit.json").read_text(encoding="utf-8")) if (_sec_edit / "edit.json").exists() else {}
        except Exception:
            _prev2 = {}
        _ops2 = _prev2.get("ops") if isinstance(_prev2.get("ops"), list) else []
        _key2 = _prev2.get("key") if isinstance(_prev2.get("key"), (int, float)) else key
        _write_text_atomic(_sec_edit / "edit.json", json.dumps({"format": 1, "autoKey": key, "key": int(_key2), "ops": _ops2}, ensure_ascii=False))
    elif _sec_edit.exists():
        shutil.rmtree(_sec_edit, ignore_errors=True)
    # 2026-12-23 Batch 46：back.wav 不在（无伴唱 / karaoke 质检回退删掉了）时清掉旧 edit/back.mp3，修音页就不会再把旧和声混回来。
    if not (work / "back.wav").exists():
        try:
            (edit / "back.mp3").unlink()
        except FileNotFoundError:
            pass


def mouth_of(vocal: np.ndarray) -> list[float]:
    hop = SR // MOUTH_HZ
    rms = librosa.feature.rms(y=vocal, frame_length=hop * 2, hop_length=hop)[0]
    top = float(np.percentile(rms, 95)) or 1.0
    return [round(float(v), 2) for v in np.clip(rms / top, 0, 1)]


STEP_IDS = set(pipeline_manifest.STAGE_IDS)


def default_chain(cfg: dict) -> list:
    """Default pipeline when steps are not given (recommended): same order as the old hard-coded one, with steps enabled by config switches.
    2026-11-30 21:30: move lyric alignment to the end; the mix is already complete, the lyrics are only a text PV in the plugin page and must not block voice conversion."""
    return pipeline_manifest.default_chain(cfg)


def validated_chain(cfg: dict) -> list[str]:
    """Build the chain from cfg and validate it through the stage manifest."""
    chain = [s["id"] for s in cfg["steps"]] if cfg.get("steps") else default_chain(cfg)
    try:
        return pipeline_manifest.validate_chain(chain)
    except ValueError as err:
        raise SystemExit(str(err))


def is_duet_cfg(cfg: dict) -> bool:
    """2026-12-30：这首歌是不是对唱/拆男女声（歌词对齐要用完整人声，不能只用一声部干声）。"""
    d = cfg.get("duet") or {}
    if not isinstance(d, dict):
        return False
    mode = str(d.get("mode") or "off").lower()
    if mode == "off":
        return False
    return bool(d.get("checkpoint") or d.get("ckptMale") or d.get("ckptFemale") or d.get("target") or d.get("enabled"))


def run_lyrics(cfg: dict, a, dry, orig_sr: int) -> tuple[list, dict]:
    """对齐歌词：找官方 LRC → 核对版本 → 拟合偏移；听不出就退回 ASR 逐行对齐。

    2026-12-20 第 6 步：cfg["lyricsEngine"] = auto（默认：Qwen3-ASR 优先、Whisper 兜底）/
    qwen（只用 Qwen3-ASR + 对齐器）/ whisper（只用 Whisper 转写 + 词级对齐）。
    """
    try:
        import lyrics as lyric_finder
        engine = str(cfg.get("lyricsEngine") or "auto").strip().lower()
        if engine not in ("auto", "qwen", "whisper"):
            engine = "auto"
        use_qwen = engine in ("auto", "qwen")
        use_whisper = engine in ("auto", "whisper")
        whisper_model = cfg.get("whisperModel")
        if engine == "whisper" and not whisper_model:
            raise RuntimeError("这首的学歌配置里没有 Whisper 模型（whisper-large-v3 还没下载）：去学歌设置 → 模型货架下载它，或把歌词听词改回「自动 / Qwen3-ASR」")
        if engine == "whisper" and whisper_model and not Path(str(whisper_model)).exists():
            raise RuntimeError("找不到 Whisper 模型文件：" + str(whisper_model) + "（去学歌设置 → 模型货架下载 whisper-large-v3）")
        y16 = librosa.resample(dry, orig_sr=orig_sr, target_sr=lyric_finder.SR)

        def heard_units_for(text: str, language=None):
            """词级时间：auto/qwen 用 Qwen 对齐器优先；whisper 只用 Whisper；auto 时对齐器没结果再兜底 Whisper。"""
            if use_qwen:
                got = lyric_finder.aligner_units(text, y16, language)
                if got:
                    return got
            # 2026-12-23 Batch 46：auto 模式下 whisper 模型路径不存在时不能当可用（之前会拿不存在的路径建 WhisperModel 抛错被吞 → 听词空）
            if use_whisper and whisper_model and Path(str(whisper_model)).exists():
                return lyric_finder.heard_units(y16, whisper_model, language)
            return []

        heard_text = ""
        if use_qwen:
            try:
                heard_text = lyric_finder.asr_text(y16) or ""
            except Exception:
                heard_text = ""
        if not heard_text and engine != "qwen":
            if not whisper_model or not Path(str(whisper_model)).exists():
                raise RuntimeError("听不出人声里的词，没法核对歌词（Qwen3-ASR 没结果，也没有可用的 Whisper 模型）")
            heard_text = lyric_finder.transcribe(y16, whisper_model) or ""
        if not heard_text:
            raise RuntimeError("听不出人声里的词，没法核对歌词" + ("（当前只用 Qwen3-ASR 听词）" if engine == "qwen" else ""))
        lines, found = lyric_finder.pick(a.title, lyric_finder.features(y16, lyric_finder.SR), heard_text, artist=getattr(a, "artist", None))
        # 2026-12-23 Batch 46（P2-2）：低置信度官方歌词（hit<MIN_HIT=0.5）不再强行 found:true 并跳过词级对齐；
        # 先尝试用听词单位对官方歌词做词级对齐，对齐成功才当歌词用；否则保持 found:false 走下面的 ASR 听词对齐。
        if not found.get("found") and found.get("id") and len(lines or []) >= 4:
            try:
                _ltexts = lyric_finder.text_lines(found)
                if len(_ltexts) >= 4:
                    _lheard = heard_units_for(" ".join(_ltexts), lyric_finder.guess_language(_ltexts))
                    _aligned, _rep = lyric_finder.align(_ltexts, _lheard)
                    if _rep.get("found") and _rep.get("linesMatched", 0) >= len(_ltexts) * 0.5:
                        lines, found = _aligned, {**found, **_rep, "found": True, "method": "lrc-aligned", "reason": None}
            except Exception:
                pass
        if not found.get("found"):
            texts = lyric_finder.split_lines(heard_text)
            if len(texts) >= 2:
                try:
                    heard = heard_units_for(" ".join(texts), lyric_finder.guess_language(texts))
                except Exception:
                    heard = []
                lines, rep = lyric_finder.align(texts, heard)
                found = {**rep, "source": "whisper" if engine == "whisper" else "qwen3-asr", "method": "asr", "reason": rep.get("reason") or None}
        # words match but line starts are soft -> word-level align to the dry vocal
        if found.get("id") and found.get("method") != "lrc-offset" and (not lines or found.get("hit", 0) < 0.7):
            texts = lyric_finder.text_lines(found)
            if len(texts) >= 4:
                try:
                    heard = heard_units_for(" ".join(texts), lyric_finder.guess_language(texts))
                    aligned, rep = lyric_finder.align(texts, heard)
                except Exception:
                    aligned, rep = [], {"found": False, "linesMatched": 0}
                if rep.get("found") and rep["linesMatched"] >= len(texts) * 0.5:
                    # 官方时间轴兜底：词级对齐整体偏离官方时间轴太多（重复副歌被挂到别的遍数）时，宁可用官方时间轴缩放后的版本
                    take = True
                    if lines and len(lines) == len(aligned):
                        d = [abs(x2["start"] - y2["start"]) for x2, y2 in zip(aligned, lines)]
                        take = float(np.median(d)) <= 3.0
                    if take:
                        lines, found = aligned, {**found, **rep, "found": True, "reason": None}
                    else:
                        found = {**found, "method": "lrc-scaled", "reason": "词级对齐和官方时间轴差太多，按官方时间轴缩放"}
    except Exception as err:
        lines, found = [], {"found": False, "reason": f"{type(err).__name__}: {err}"[:200]}
    return lines, found

def _ff_filter(src: Path, dst: Path, af: str, codec: list | None = None) -> None:
    """过一遍 ffmpeg 音频滤镜，输出自己再替换回去（噪声/齿音/响度这类后处理）"""
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(src), "-af", af]
    if codec:
        cmd += codec
    cmd += [str(dst)]
    run(cmd)
    dst.replace(src)


def _peak_db(path: Path) -> float | None:
    """用 volumedetect 读峰值（dBFS）；失败返回 None"""
    try:
        out = subprocess.run(["ffmpeg", "-v", "info", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
                             capture_output=True, text=True, encoding="utf-8", errors="replace")
        m = re.search(r"max_volume:\s*(-?\d+(?:\.\d+)?) dB", out.stderr or "")
        return float(m.group(1)) if m else None
    except Exception:
        return None


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True); ap.add_argument("--audio", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--title", default=""); ap.add_argument("--artist", default=""); ap.add_argument("--source", default=""); ap.add_argument("--who", default="")
    ap.add_argument("--max-sec", type=float, default=360); ap.add_argument("--key", type=int)
    ap.add_argument("--meta", help="JSON 文件：title、artist、source、who（远程学歌用，避开命令行转义）")
    ap.add_argument("--no-lyrics", action="store_true", help="先不测歌词：换声混音完就算学完，歌词留到 --lyrics-only 补")
    ap.add_argument("--lyrics-only", action="store_true", help="只补歌词：读 out/song.json 和 edit/dry.flac，更新歌词后退出")
    ap.add_argument("--from", dest="from_step", default="", help="M4-2 单节点重跑：从这一步起强制重算（含下游），上游用 work 里的缓存；配合已保留分步缓存的歌曲目录")
    ap.add_argument("--out-format", choices=["mp3", "flac"], default="mp3", help="成品格式：本地无损源用 flac，其余 mp3（默认）")
    a = ap.parse_args()
    if a.meta:
        for k, v in json.loads(Path(a.meta).read_text(encoding="utf-8")).items():
            setattr(a, k, v)
    cfg = json.loads(Path(a.config).read_text(encoding="utf-8"))
    out = Path(a.out)
    if a.lyrics_only:
        # 补歌词：歌已经能播，这里只更新 song.json 里的歌词
        song_p = out / "song.json"
        if not song_p.exists():
            emit(step="lyrics", state="failed", reason="没有 song.json"); raise SystemExit(1)
        song = json.loads(song_p.read_text(encoding="utf-8"))
        # 收听/对齐必须用干声或原曲，绝不能把含伴奏的成品 mix 当干声（瘦身后 dry.flac 不在时用 --audio 传的 orig.mp3）
        candidates = [Path(a.audio), out / "edit" / "dry.flac", out / "orig.mp3"]
        src = next((p for p in candidates if p.exists() and not p.name.lower().startswith("mix.")), None)
        if src is None:
            emit(step="lyrics", state="failed", reason="找不到干声或原曲，没法补歌词"); raise SystemExit(1)
        # 2026-12-30 对唱歌词：词是整首歌的（男女声都唱），要用含两人的完整人声 vocals.wav 听词/对齐；
        # 只用 lead 干声（女声）只有一半歌词，行首命中率低、还会把歌词行对到错的时间（《因为爱情》）。
        voc = out / "work" / "vocals.wav"
        if voc.exists() and (is_duet_cfg(cfg) or ((out / "work" / "female.wav").exists() and (out / "work" / "male.wav").exists())):
            src = voc
        dry, orig_sr = sf.read(str(src), dtype="float32", always_2d=False)
        if getattr(dry, "ndim", 1) > 1:
            dry = dry.mean(axis=1)
        t = time.time()
        lines, found = run_lyrics(cfg, a, dry, orig_sr)
        _lyr_sec = round(time.time() - t, 1)
        # 2026-12-23 Batch 46：加锁重读最新 song.json 再只改歌词/耗时（避免覆盖同时发生的修音保存 keyShift/editedAt）。
        def _apply_lyrics(sg):
            sg["lyrics"] = lines; sg["lyricsFrom"] = found
            sg.setdefault("timings", {})["lyrics"] = _lyr_sec
        song = song_store.update_song(song_p, _apply_lyrics)
        emit(step="lyrics", state="done", lines=len(lines), **{k: v for k, v in found.items() if k not in ("step", "state", "lines")})
        emit(step="done", state="done", total=song["timings"].get("lyrics", 0), out=str(out))
        return
    work = out / "work"; work.mkdir(parents=True, exist_ok=True)
    times: dict[str, float] = {}
    chain = pipeline_manifest.order_chain(validated_chain(cfg))
    # 2026-12-20 M4-2：单节点重跑（--from）——该节点及链路里它后面的步骤强制重算，上游照旧走缓存
    from_step = str(getattr(a, "from_step", "") or "").strip()
    forced: set = set()
    old_song: dict = {}
    if from_step:
        if from_step not in chain:
            emit(step="error", state="failed", reason=f"这次链路里没有「{from_step}」这一步，不能从这里重跑")
            raise SystemExit(1)
        forced = set(chain[chain.index(from_step):])
        try:
            if (out / "song.json").exists():
                old_song = json.loads((out / "song.json").read_text(encoding="utf-8"))
        except Exception:
            old_song = {}
        if from_step == "lyrics":
            # 2026-12-23 Batch 46（P1-8）：只重算歌词——不跑 mix、不重写 edit/* 与手动修音 ops/键位（之前 --from lyrics 会整套重跑混音并清空 edit.json）。
            song_p = out / "song.json"
            if not song_p.exists():
                emit(step="lyrics", state="failed", reason="没有 song.json"); raise SystemExit(1)
            _cands = [out / "edit" / "dry.flac", Path(a.audio), out / "orig.mp3"]
            _src = next((p for p in _cands if p.exists() and not p.name.lower().startswith("mix.")), None)
            if _src is None:
                emit(step="lyrics", state="failed", reason="找不到干声或原曲，没法补歌词"); raise SystemExit(1)
            _dry, _osr = sf.read(str(_src), dtype="float32", always_2d=False)
            if getattr(_dry, "ndim", 1) > 1:
                _dry = _dry.mean(axis=1)
            _t0 = time.time()
            _lines, _found = run_lyrics(cfg, a, _dry, _osr)
            _sec = round(time.time() - _t0, 1)
            def _apply_from_lyrics(sg):
                sg["lyrics"] = _lines; sg["lyricsFrom"] = _found
                sg.setdefault("timings", {})["lyrics"] = _sec
            song_store.update_song(song_p, _apply_from_lyrics)
            emit(step="lyrics", state="done", lines=len(_lines), **{k: v for k, v in _found.items() if k not in ("step", "state", "lines")})
            emit(step="done", state="done", total=_sec, out=str(out))
            return
    # 2026-12-20 工作流：校验/clamp 每个步骤的 params，落到 StageContext.params 与 cfg 兼容键
    try:
        params_by_step = pipeline_manifest.collect_step_params(cfg)
    except ValueError as err:
        emit(step="error", state="failed", reason=str(err)[-400:])
        raise SystemExit(str(err))
    pipeline_manifest.apply_step_params_to_cfg(cfg, params_by_step)
    for s in cfg.get("steps") or []:
        for k, v in (s.get("params") or {}).items():
            if k in ("separator", "karaoke", "dereverb", "whisperModel"):
                cfg[k] = v
    # 2026-12-20 M4-1：节点运行态记录（等待/进行中/完成+耗时/用缓存/跳过/失败+报错）；成功或失败都写 out/workflow-run.json
    rec = pipeline_manifest.RunRecorder({"recipe": str(cfg.get("recipe") or ""), "title": getattr(a, "title", ""), "artist": getattr(a, "artist", ""), "engine": str(cfg.get("separatorEngine") or "msst"), "fromStep": from_step})

    # 2026-12-20 #13：记录这次真正跑完（done 且带耗时）的阶段，供 timings 更新（postfx/analyze/mix 等每次都会真跑）
    ran_steps: set = set()

    def run_emit(**ev) -> None:
        emit(**ev)
        try:
            rec.on_event(ev)
            if ev.get("state") == "done" and ev.get("step") and ev.get("sec") is not None:
                ran_steps.add(str(ev.get("step")))
            if ev.get("state") in ("done", "cached", "skipped", "failed") or ev.get("step") in ("chain", "error", "done"):
                _write_text_atomic(out / "workflow-run.json", json.dumps(rec.run, ensure_ascii=False))
        except Exception:
            pass

    try:
        run_emit(step="chain", state="start", steps=chain)
        from stages import ADAPTERS as STAGE_ADAPTERS
        ctx = pipeline_manifest.StageContext(cfg=cfg, args=a, out=out, work=work, times=times, emit=run_emit, params=params_by_step)
        ctx.force = forced
        if from_step and old_song:
            # pitch 用缓存时不重算 keyShift：沿用旧歌的移调，让 mix 等下游用对调
            try:
                ctx.state["key"] = int(old_song.get("keyShift") or 0)
            except Exception:
                ctx.state["key"] = 0
        # 2026-12-20 #6：重跑时消费命令行的 --key（learner 重跑传旧歌的 keyShift，保持调不变；pitch 真重算时仍以引擎算出的 autoKeyShift 为准）
        if from_step and getattr(a, "key", None) is not None:
            try:
                ctx.state["key"] = int(getattr(a, "key"))
            except Exception:
                pass
        try:
            pipeline_manifest.run_pipeline(ctx, chain, STAGE_ADAPTERS)
        except SystemExit:
            raise
        except Exception as err:
            run_emit(step="error", state="failed", reason=str(err)[-400:])
            raise SystemExit(str(err))
        # Optional-stage defaults when a step is absent from this chain
        if "analyze" not in chain:
            ctx.state["rhythm"] = {"bpm": 0, "beats": [], "downbeats": []}
            ctx.state["sections"] = []
            ctx.state["mouth"] = []
        if "loudnorm" not in chain:
            pass
        if "lyrics" not in chain or getattr(a, "no_lyrics", False):
            ctx.state["lines"] = []
            ctx.state["found"] = {"found": False, "reason": "歌词留到学完再补（不挡播放）"}
        elif "lyrics" in chain:
            found = ctx.state.get("found") or {}
            _found = {k: v for k, v in found.items() if k not in ("step", "state", "lines")}
            run_emit(step="lyrics", state="report", lines=len(ctx.state.get("lines") or []), **_found)
        key = ctx.state.get("key", 0)
        scores = ctx.state.get("scores", {})
        gate = ctx.state.get("gate") or {"score": 0.0}
        checked = ctx.state.get("quality", {})
        conv_info = ctx.state.get("conv_info", {})
        auto_tune_report = ctx.state.get("auto_tune_report", {})
        rhythm = ctx.state.get("rhythm", {"bpm": 0, "beats": [], "downbeats": []})
        sections = ctx.state.get("sections", [])
        mouth = ctx.state.get("mouth", [])
        lines = ctx.state.get("lines", [])
        found = ctx.state.get("found", {"found": False, "reason": "歌词留到学完再补（不挡播放）"})
        out_format = ctx.state.get("out_format", "flac" if a.out_format == "flac" else "mp3")
        mix_name = ctx.state.get("mix_name", f"mix.{out_format}")
        song = {"format": 1, "audio": mix_name, "title": a.title, "artist": a.artist, "source": a.source, "who": a.who, "durationSec": round(sf.info(str(out / mix_name)).duration, 2), "keyShift": key, "keyScores": scores, "quality": checked, "model": Path(cfg.get("model") or "").stem, "voiceEngine": conv_info.get("engine"),
                **rhythm, "sections": sections, "lyrics": lines, "lyricsFrom": found, "mouthHz": MOUTH_HZ, "mouth": mouth, "singingScore": gate["score"], "timings": times}
        if auto_tune_report:
            song["autoTune"] = auto_tune_report
        _kar_warn = ctx.state.get("karaoke_warning")
        if isinstance(_kar_warn, dict) and _kar_warn.get("detected"):
            song["multiSingerWarning"] = _kar_warn
        if from_step and old_song:
            # M4-2：重跑只更新被强制重算的阶段对应的信息；没重算的上游信息沿用旧 song.json
            if not (forced & {"pitch"}):
                for _k in ("keyShift", "keyScores", "quality", "autoTune"):
                    if _k in old_song:
                        song[_k] = old_song[_k]
            if not (forced & {"karaoke"}) and "multiSingerWarning" in old_song and not ctx.state.get("karaoke_warning"):
                song["multiSingerWarning"] = old_song["multiSingerWarning"]
            if not (forced & {"pitch", "separate", "karaoke", "dereverb"}):
                if "singingScore" in old_song:
                    song["singingScore"] = old_song["singingScore"]
            if not (forced & {"analyze"}):
                for _k in ("bpm", "beats", "downbeats", "sections", "mouth", "mouthHz"):
                    if _k in old_song:
                        song[_k] = old_song[_k]
            # 2026-12-20 修复：重跑固定带 --no-lyrics（歌词本来学完由后台另补），而 forced 从某步起必含链尾 lyrics；
            # 这时本次并没有产出歌词（lines=[]），必须保留旧歌词，否则任何节点重跑都会把歌词清空。
            if getattr(a, "no_lyrics", False) or not (forced & {"lyrics"}):
                for _k in ("lyrics", "lyricsFrom"):
                    if _k in old_song:
                        song[_k] = old_song[_k]
            if not (forced & {"convert"}):
                if "voiceEngine" in old_song:
                    song["voiceEngine"] = old_song["voiceEngine"]
            if not (forced & {"convert", "pitch"}):
                if "model" in old_song:
                    song["model"] = old_song["model"]
            _old_t = old_song.get("timings") if isinstance(old_song.get("timings"), dict) else {}
            # 2026-12-20 #13：按「真执行的阶段」更新耗时——forced 或这次真跑完（ran_steps，如 postfx/analyze/mix 每次都会跑）；
            # --no-lyrics 时歌词没重算，保留旧歌里后台补词的耗时（比如 14.6s），不要被 0 秒覆盖。
            _no_lyr = bool(getattr(a, "no_lyrics", False))
            _fresh = {_k: _v for _k, _v in times.items() if (_k in forced or _k in ran_steps) and not (_k == "lyrics" and _no_lyr)}
            song["timings"] = {**_old_t, **_fresh}
        with song_store.song_lock(out / "song.json"):
            song_store.write_song_atomic(out / "song.json", song)
        if not cfg.get("keepWork"):
            shutil.rmtree(work, ignore_errors=True)
        run_emit(step="done", state="done", total=round(sum(times.values()), 1), out=str(out))
    finally:
        run = rec.finish(None)
        try:
            _write_text_atomic(out / "workflow-run.json", json.dumps(run, ensure_ascii=False))
        except Exception:
            pass


if __name__ == "__main__":
    main()
