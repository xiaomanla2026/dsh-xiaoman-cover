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
import subprocess
import sys
import time
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

SR = 44100
TARGET_HZ = 351.0          # Median pitch of her speaking voice
MOUTH_HZ = 25              # Samples per second in the mouth-open curve
MIN_BARS = 4               # Minimum section length, in bars
KEYS = range(-12, 20)      # Candidate keys; try both up and down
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


def run(cmd: list, cwd: str | None = None, env: dict | None = None) -> str:
    done = subprocess.run(cmd, cwd=cwd, env={**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "KMP_DUPLICATE_LIB_OK": "TRUE", **(env or {})},
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
    if done.returncode != 0:
        raise RuntimeError(done.stdout[-800:])
    return done.stdout


def msst(cfg: dict, model: dict, source: Path, out: Path) -> Path:
    """Run one MSST separation model: the input dir holds only source; return the output dir."""
    inbox = out.with_name(out.name + "_in")
    shutil.rmtree(inbox, ignore_errors=True); shutil.rmtree(out, ignore_errors=True)
    inbox.mkdir(parents=True); out.mkdir(parents=True)
    shutil.copy(source, inbox / "a.wav")
    # 2026-11-28: allow an external MSST entry point. The ROCm build of torch has a broken torch.distributed, so run_msst.py shims it.
    entry = cfg.get("msstEntry") or "inference.py"
    run([cfg["msstPython"], "-u", entry, "--model_type", model["type"], "--config_path", model["config"], "--start_check_point", model["checkpoint"],
         "--input_folder", str(inbox), "--store_dir", str(out)], cwd=cfg["msstDir"],
        env={"MIOPEN_FIND_MODE": "FAST", "MIOPEN_DEBUG_DISABLE_FIND_DB": "1"})
    return out


def pick(folder: Path, *names: str) -> Path:
    for path in folder.rglob("*.wav"):
        if path.stem.lower() in names:
            return path
    raise RuntimeError(f"{folder} 里没有 {names}: {[p.name for p in folder.rglob('*.wav')]}")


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
    """When it is not an octave, transpose the accompaniment too: Rubber Band sounds a bit thinner than the original, so it comes after the octave option"""
    from pedalboard import Pedalboard, PitchShift
    y, sr = sf.read(path, dtype="float32", always_2d=True)
    sf.write(path, Pedalboard([PitchShift(semitones=key)])(y.T, sr).T, sr, subtype="PCM_16")


def enginePython(cfg: dict) -> str:
    """Interpreter for the SVC/pitch-fix scripts. Old config calls it rvcPython, new config calls it python (both accepted)"""
    py = cfg.get("python") or cfg.get("rvcPython")
    if not py:
        raise SystemExit("配方里没有 python（学歌用的解释器），重新学一遍这首歌生成新的 recipe.json")
    return py


def convert(cfg: dict, source: Path, out: Path, key: int) -> dict:
    """Voice conversion. Returns svc_convert.py's JSON (engine=dsvc means converted; passthrough means the bridge timed out or was down, so the original singer is used)"""
    text = run([enginePython(cfg), str(Path(__file__).with_name("svc_convert.py")),
                "--input", str(source), "--output", str(out), "--key", str(key)])
    report = [line for line in text.splitlines() if line.strip().startswith("{")]
    return json.loads(report[-1]) if report else {}


def pitch_fix(cfg: dict, dry: Path, vocals: Path, back: Path, out: Path) -> dict:
    """Raise the dry-vocal pitch back up where harmonies pulled it down an octave (pitch_fix.py); returns how much each layer changed. Raw measurements are saved as raw.npy next to out"""
    text = run([enginePython(cfg), str(Path(__file__).with_name("pitch_fix.py")),
                "--dry", str(dry), "--vocals", str(vocals), "--back", str(back), "--out", str(out), "--raw-out", str(out.with_name("raw.npy"))])
    return json.loads([line for line in text.splitlines() if line.startswith("{")][-1])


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


def mix_song(cover: Path, inst: Path, back: Path | None, out: Path) -> None:
    """Her voice + accompaniment + harmonies -> mix.mp3 (accompaniment and harmonies must already be transposed)"""
    inputs = ["-i", str(cover), "-i", str(inst)]
    graph = "[0:a]aresample=44100,loudnorm=I=-16:TP=-2:LRA=11,aformat=channel_layouts=stereo[v];[1:a]volume=0.6[b];"
    if back and back.exists():
        inputs += ["-i", str(back)]
        graph += "[2:a]volume=0.4[h];[v][b][h]amix=inputs=3:duration=longest:normalize=0,alimiter=limit=0.95[m]"
    else:
        graph += "[v][b]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95[m]"
    run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", graph, "-map", "[m]", "-c:a", "libmp3lame", "-q:a", "2", str(out)])


def keep_edit(work: Path, out: Path, key: int, scores: dict) -> None:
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
            shutil.copy(work / name, edit / ("plan.npy" if name == "pitch.npy" else name))
    (edit / "edit.json").write_text(json.dumps({"format": 1, "autoKey": key, "key": key, "keyScores": scores, "ops": []}, ensure_ascii=False), encoding="utf-8")


def mouth_of(vocal: np.ndarray) -> list[float]:
    hop = SR // MOUTH_HZ
    rms = librosa.feature.rms(y=vocal, frame_length=hop * 2, hop_length=hop)[0]
    top = float(np.percentile(rms, 95)) or 1.0
    return [round(float(v), 2) for v in np.clip(rms / top, 0, 1)]


STEP_IDS = {"load", "separate", "karaoke", "dereverb", "lyrics", "pitch", "key", "convert", "analyze", "mix"}


def default_chain(cfg: dict) -> list:
    """Default pipeline when steps are not given (recommended): same order as the old hard-coded one, with steps enabled by config switches.
    2026-11-30 21:30: move lyric alignment to the end; the mix is already complete, the lyrics are only a text PV in the plugin page and must not block voice conversion."""
    ch = ["load", "separate"]
    if cfg.get("karaoke"):
        ch.append("karaoke")
    if cfg.get("dereverb"):
        ch.append("dereverb")
    if cfg.get("pitchFix", True):
        ch.append("pitch")
    ch += ["key", "convert", "analyze", "mix", "lyrics"]
    return ch


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True); ap.add_argument("--audio", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--title", default=""); ap.add_argument("--artist", default=""); ap.add_argument("--source", default=""); ap.add_argument("--who", default="")
    ap.add_argument("--max-sec", type=float, default=360); ap.add_argument("--key", type=int)
    ap.add_argument("--meta", help="JSON 文件：title、artist、source、who（远程学歌用，避开命令行转义）")
    a = ap.parse_args()
    if a.meta:
        for k, v in json.loads(Path(a.meta).read_text(encoding="utf-8")).items():
            setattr(a, k, v)
    cfg = json.loads(Path(a.config).read_text(encoding="utf-8"))
    out = Path(a.out); work = out / "work"; work.mkdir(parents=True, exist_ok=True)
    times: dict[str, float] = {}
    # Pipeline: if the config gives steps, follow them (only steps registered in steps.json); otherwise use the default recommendation
    chain = [s["id"] for s in cfg["steps"]] if cfg.get("steps") else default_chain(cfg)
    unknown = [x for x in chain if x not in STEP_IDS]
    if unknown:
        raise SystemExit(f"链路里有不认识的步骤：{', '.join(unknown)}；已登记的步骤见 assets/steps.json")
    for need, req in (("load", True), ("separate", True), ("key", True), ("convert", True), ("mix", True)):
        if req and need not in chain:
            raise SystemExit(f"链路缺少必选步骤「{need}」——后面的步骤要用它的结果")
    # When an optional step is missing, substitute the previous step's output (e.g. use the separated lead as dry vocal when skipping dereverb)
    def on(sid: str) -> bool:
        return sid in chain
    for s in cfg.get("steps") or []:
        for k, v in (s.get("params") or {}).items():
            if k in ("separator", "karaoke", "dereverb", "whisperModel"):
                cfg[k] = v
    emit(step="chain", state="start", steps=chain)

    def step(name: str, target: Path, fn) -> Path:
        # Only accept "real" outputs: empty or half-written wav files are not cached; redo them
        if target.exists() and target.stat().st_size > 1000:
            emit(step=name, state="cached"); return target
        emit(step=name, state="start")
        t = time.time(); fn()
        times[name] = round(time.time() - t, 1)
        emit(step=name, state="done", sec=times[name]); return target

    mix_path = work / "mix.wav"
    step("load", mix_path, lambda: run(["ffmpeg", "-v", "error", "-y", "-i", a.audio, "-t", str(a.max_sec), "-ac", "2", "-ar", str(SR), str(mix_path)]))

    voc_path = work / "vocals.wav"
    step("separate", voc_path, lambda: shutil.copy(pick(msst(cfg, cfg["separator"], mix_path, work / "sep"), "vocals"), voc_path))
    vocal = librosa.load(voc_path, sr=SR, mono=True)[0]
    gate = analyze_singing(vocal)
    emit(step="gate", state="done", **gate)

    lead_path, back_path = work / "lead.wav", work / "back.wav"
    if on("karaoke") and cfg.get("karaoke"):
        def karaoke() -> None:
            done = msst(cfg, cfg["karaoke"], voc_path, work / "kar")
            shutil.copy(pick(done, "instrumental", "other"), back_path)
            shutil.copy(pick(done, "vocals"), lead_path)
        step("karaoke", lead_path, karaoke)
    else:
        shutil.copy(voc_path, lead_path)

    dry_path = work / "dry.wav"
    if on("dereverb") and cfg.get("dereverb"):
        step("dereverb", dry_path, lambda: shutil.copy(pick(msst(cfg, cfg["dereverb"], lead_path, work / "drv"), "noreverb"), dry_path))
    else:
        shutil.copy(lead_path, dry_path)

    dry = librosa.load(dry_path, sr=SR, mono=True)[0]
    # Pitch fix needs the harmony track to detect a second voice; skip it when lead/harmony were not separated
    plan_path, fixed = work / "pitch.npy", {}
    if on("pitch") and not back_path.exists():
        emit(step="pitch", state="skipped", reason="没拆主唱/和声，没有第二个声部可对照，这步跳过")
    if on("pitch") and back_path.exists() and cfg.get("pitchFix", True):
        try:
            step("pitch", plan_path, lambda: fixed.update(pitch_fix(cfg, dry_path, voc_path, back_path, plan_path)))
        except Exception as err:  # If pitch fix fails (environment missing, no RMVPE weights, ...), sing the measured pitch instead; the whole song must not fail
            plan_path.unlink(missing_ok=True)
            fixed = {"error": str(err)[-300:]}
            emit(step="pitch", state="skipped", reason=fixed["error"])
        if fixed and "error" not in fixed:
            emit(step="pitch", state="report", **fixed)
    # Key detection comes after pitch fix: use the fixed pitches to compute what she sings in each key; if unavailable, measure them
    if a.key is not None:
        key, median, scores = a.key, 0.0, {}
    elif plan_path.exists():
        key, median, scores = choose_key(np.load(plan_path))
    else:
        key, median, scores = choose_key(sung_f0(dry))
    emit(step="key", state="done", key=key, medianHz=round(median), score=scores.get(str(key)))
    # Once learning fails, stop: report a reason (the plugin passes it through), exit non-zero, do not write song.json
    import quality
    checked = quality.measure(work, np.load(plan_path) if plan_path.exists() else None)
    broken = quality.verdict(checked, sf.info(str(mix_path)).duration)
    if broken:
        emit(step="quality", state="failed", reason=broken, **checked)
        sys.exit(1)
    emit(step="quality", state="done", **checked)
    cv_path = work / "cover.wav"
    conv_info: dict = {}
    step("convert", cv_path, lambda: conv_info.update(convert(cfg, dry_path, cv_path, key)))
    if conv_info.get("engine") == "passthrough":
        emit(step="convert", state="warning", reason="换声桥超时或没起，这首没换成她的音色（出的是原唱）")
    else:
        emit(step="convert", state="report", engine=conv_info.get("engine"))

    mix, _ = sf.read(mix_path, dtype="float32"); voc, _ = sf.read(voc_path, dtype="float32")
    n = min(len(mix), len(voc))
    inst_path = work / "inst.wav"
    sf.write(inst_path, mix[:n] - voc[:n], SR, subtype="PCM_16")
    # Before transposing, save what the pitch page needs (accompaniment and harmonies stay in the original key)
    if cfg.get("keepEdit", True):
        keep_edit(work, out, key, scores)
    if backing_shift(key):
        shift_backing(inst_path, backing_shift(key))
        if back_path.exists():
            shift_backing(back_path, backing_shift(key))
    t = time.time()
    if on("analyze"):
        mono = mix[:n].mean(1)
        rhythm = beats_of((mix[:n] - voc[:n]).mean(1))
        sections = sections_of(mono, rhythm["downbeats"])
        mouth = mouth_of(librosa.load(cv_path, sr=SR, mono=True)[0])
        times["analyze"] = round(time.time() - t, 1); emit(step="analyze", state="done", sec=times["analyze"], bpm=rhythm["bpm"])
    else:
        # No analysis step in this pipeline: give the stage empty beats/sections/lip-sync data; playback is unaffected
        rhythm, sections, mouth = {"bpm": 0, "beats": [], "downbeats": []}, [], []

    t = time.time()
    mix_song(cv_path, inst_path, back_path, out / "mix.mp3")
    times["mix"] = round(time.time() - t, 1); emit(step="mix", state="done", sec=times["mix"])

    # Lyrics: search QQ Music (NetEase often has only covers) by title, verify by ASR that it is the right song, align to the dry vocal, for the stage text PV. Missing/mismatched lyrics just mean no subtitles; learning continues
    if on("lyrics"):
        t = time.time()
        try:
            import lyrics as lyric_finder
            if not cfg.get("whisperModel"):
                raise RuntimeError("sing.json 没配 whisperModel，核对不了是不是这首歌的词")
            y16 = librosa.resample(dry, orig_sr=SR, target_sr=lyric_finder.SR)
            lines, found = lyric_finder.pick(a.title, lyric_finder.features(y16, lyric_finder.SR), lyric_finder.transcribe(y16, cfg["whisperModel"]), artist=getattr(a, "artist", None) or None)
            # 2026-11-30: when official lyrics are unavailable (English or obscure songs, cover-only), listen directly with local Qwen3-ASR, then let whisper do word-level alignment
            if not found.get("found"):
                texts = lyric_finder.split_lines(lyric_finder.asr_text(y16))
                if len(texts) >= 2:
                    try:
                        heard = (lyric_finder.aligner_units(" ".join(texts), y16, lyric_finder.guess_language(texts))
                             or lyric_finder.heard_units(y16, cfg["whisperModel"], lyric_finder.guess_language(texts)))
                    except Exception:
                        heard = []
                    lines, rep = lyric_finder.align(texts, heard)
                    found = {**rep, "found": True, "source": "qwen3-asr", "method": "asr", "reason": None}
            # Words match but line starts are soft (a cover changed the rhythm, so global-shift hits are low): listen to the whole song and align lyrics word by word to the dry vocal.
            # Segments of a split version often differ from the original; a global shift moves all lyrics forward/back, word-level alignment is more reliable
            if found.get("id") and (not lines or found.get("hit", 0) < 0.7):
                texts = lyric_finder.text_lines(found)     # Pick the chosen version by source; drop the title line here too
                if len(texts) >= 4:
                    heard = (lyric_finder.aligner_units(" ".join(texts), y16, lyric_finder.guess_language(texts))
                             or lyric_finder.heard_units(y16, cfg["whisperModel"], lyric_finder.guess_language(texts)))
                    aligned, rep = lyric_finder.align(texts, heard)
                    if rep["linesMatched"] >= len(texts) * 0.5:
                        lines, found = aligned, {**found, **rep, "found": True, "reason": None}
        except Exception as err:
            lines, found = [], {"found": False, "reason": f"{type(err).__name__}: {err}"[:200]}
        times["lyrics"] = round(time.time() - t, 1)
    else:
        lines, found = [], {"found": False, "reason": "链路里没有对歌词这一步"}
    # found also has lines (the aligned line count); expanding it directly collides with lines= here into a TypeError, so drop it first
    _found = {k: v for k, v in found.items() if k not in ("step", "state", "lines")}
    emit(step="lyrics", state="done", lines=len(lines), **_found)

    song = {"format": 1, "title": a.title, "artist": a.artist, "source": a.source, "who": a.who, "durationSec": round(n / SR, 2), "keyShift": key, "keyScores": scores, "quality": checked, "pitchFix": fixed, "model": Path(cfg.get("model") or cfg.get("rvcModel") or "").stem, "voiceEngine": conv_info.get("engine"),
            **rhythm, "sections": sections, "lyrics": lines, "lyricsFrom": found, "mouthHz": MOUTH_HZ, "mouth": mouth, "singingScore": gate["score"], "timings": times}
    (out / "song.json").write_text(json.dumps(song, ensure_ascii=False), encoding="utf-8")
    if not cfg.get("keepWork"):
        shutil.rmtree(work, ignore_errors=True)
    emit(step="done", state="done", total=round(sum(times.values()), 1), out=str(out))


if __name__ == "__main__":
    main()
