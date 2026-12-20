#!/usr/bin/env python3
"""Two-track cover: the user brings a vocal track and an accompaniment; we only convert the voice and mix.

No separation, no harmony split, no de-reverb — the point is that a machine without a usable GPU can still
make a cover (separation is what needs the GPU; voice conversion runs on CPU, just slower).

The voice conversion goes through the same bridge as a normal learn step, so the active timbre model is used.

    python cover_two.py --vocals a.wav --inst b.wav --title "晴天" --outdir <song dir> [--key -2]

The plugin spawns this in the background and polls <outdir>/status.json:
    {"state": "running"|"done"|"failed", "label": "…", "error"?: "…"}
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SING = Path(__file__).resolve().parent

ap = argparse.ArgumentParser()
ap.add_argument("--vocals", required=True)
ap.add_argument("--inst", required=True)
ap.add_argument("--title", required=True)
ap.add_argument("--outdir", required=True)
ap.add_argument("--key", type=int, default=0)
a = ap.parse_args()

out = Path(a.outdir)
out.mkdir(parents=True, exist_ok=True)
status_file = out / "status.json"


def status(state: str, label: str, error: str | None = None) -> None:
    data = {"state": state, "label": label, "updatedAt": int(time.time() * 1000)}
    if error:
        data["error"] = error[-800:]
    status_file.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def run(cmd: list, cwd: str | None = None) -> str:
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if p.returncode != 0:
        raise RuntimeError((p.stderr or p.stdout or "命令失败")[-800:])
    return p.stdout


tmp = None
try:
    status("running", "统一音频格式")
    tmp = Path(tempfile.mkdtemp(prefix="two-track-"))
    vocal = tmp / "vocal.wav"
    inst = tmp / "inst.wav"
    run(["ffmpeg", "-v", "error", "-y", "-i", a.vocals, "-ac", "2", "-ar", "44100", str(vocal)])
    # 伴奏和人声一起移调（原来只给 svc_convert --key，伴奏没动，人声伴奏差 key 个半音）
    inst_af = []
    if a.key:
        ratio = 2 ** (a.key / 12.0)
        inst_af = ["-af", f"asetrate=44100*{ratio:.8f},aresample=44100,atempo={1/ratio:.8f}"]
    run(["ffmpeg", "-v", "error", "-y", "-i", a.inst, *inst_af, "-ac", "2", "-ar", "44100", str(inst)])

    status("running", "换成她的声音")
    cover = tmp / "cover.wav"
    out_conv = run([sys.executable, str(SING / "svc_convert.py"), "--input", str(vocal), "--output", str(cover), "--key", str(a.key)])
    conv = {}
    for line in reversed(out_conv.splitlines()):
        if line.strip().startswith("{"):
            try: conv = json.loads(line); break
            except Exception: pass
    engine = conv.get("engine") or "unknown"
    if engine != "dsvc":
        raise RuntimeError("换声桥不可用，没换成她的声音" + ("（输出是原唱）" if engine == "passthrough" else "（" + engine + "）"))

    status("running", "混音")
    mp3 = out / "mix.mp3"
    graph = (
        "[0:a]aresample=44100,loudnorm=I=-16:TP=-2:LRA=11,aformat=channel_layouts=stereo[v];"
        "[1:a]volume=0.6[b];"
        "[v][b]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.891:level=0[m]"
    )
    run(["ffmpeg", "-v", "error", "-y", "-i", str(cover), "-i", str(inst), "-filter_complex", graph, "-map", "[m]", "-c:a", "libmp3lame", "-q:a", "2", str(mp3)])

    status("running", "写好歌单")
    song = {
        "title": a.title,
        "artist": "",
        "who": "本地（两轨）",
        "kind": "cover",
        "source": "two-track",
        "durationSec": 0,
        "keyShift": a.key,
        "voiceEngine": engine,
        "steps": ["convert", "mix"],
        "learnedAt": int(time.time() * 1000),
    }
    (out / "song.json").write_text(json.dumps(song, ensure_ascii=False, indent=2), encoding="utf-8")
    status("done", "换好了")
    print(json.dumps({"ok": True, "out": str(out)}))
except Exception as err:  # noqa: BLE001 — the plugin only needs the reason, the page shows it as is
    status("failed", "没换成", str(err))
    sys.stderr.write(str(err) + "\n")
    sys.exit(1)
finally:
    if tmp is not None:
        shutil.rmtree(tmp, ignore_errors=True)
