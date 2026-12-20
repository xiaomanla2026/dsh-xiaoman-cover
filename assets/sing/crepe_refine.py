#!/usr/bin/env python3
"""2026-12-18 pitchlab: local CREPE fallback for extreme RMVPE low-octave glides.

Only runs CREPE on the suspicious spans found by auto_pitch.find_extreme_glides()
(with 1s padding), so normal songs skip the model entirely and no full-song CREPE pass is needed.
Output: a sparse .npy on the same 10ms grid as the input F0 plan (0 outside suspicious spans).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import auto_pitch  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", required=True)
    ap.add_argument("--f0", required=True, help="input RMVPE F0 plan (.npy, 10ms frames)")
    ap.add_argument("--out", required=True, help="output sparse CREPE hint F0 (.npy, same length)")
    ap.add_argument("--home", default="", help="data home containing svc/ (defaults to env or ~/.dsh/dsh-xiaoman-cover)")
    args = ap.parse_args()

    f0 = np.load(args.f0).astype(np.float64)
    spans = auto_pitch.find_extreme_glides(f0)
    out = np.zeros(len(f0), dtype=np.float32)
    if not spans:
        np.save(args.out, out)
        print(json.dumps({"spans": 0, "frames": 0}, ensure_ascii=False), flush=True)
        return

    home = Path(args.home or os.environ.get("XIAOMAN_SING_HOME") or os.environ.get("DSH_SING_HOME") or "~/.dsh/dsh-xiaoman-cover").expanduser()
    svc = home / "svc"
    os.chdir(svc)
    if str(svc) not in sys.path:
        sys.path.insert(0, str(svc))
    import librosa
    import torch
    from ddsp.vocoder import F0_Extractor

    SR_v = 44100
    HOP = 512
    FPS = SR_v / HOP
    device = "cuda" if torch.cuda.is_available() else "cpu"
    ex = F0_Extractor("crepe", SR_v, HOP, 40.0, 1100.0)
    y_full, _ = librosa.load(args.dry, sr=SR_v, mono=True)
    pad_frames = 100  # 1s padding each side for CREPE context
    filled = 0
    for sp in spans:
        a, b = int(sp["a"]), int(sp["b"])
        sa, sb = max(0, a - pad_frames), min(len(f0), b + pad_frames)
        seg = y_full[int(round(sa / 100.0 * SR_v)):int(round(sb / 100.0 * SR_v))].astype(np.float32)
        if seg.size < HOP * 2:
            continue
        fc = np.asarray(ex.extract(seg, uv_interp=True, device=device), dtype=np.float64)
        if fc.size < 2:
            continue
        ts = np.arange(fc.size) / FPS
        n10 = sb - sa
        vals = np.interp(np.arange(n10) / 100.0, ts, fc)
        out[sa:sb] = vals.astype(np.float32)
        filled += n10
    np.save(args.out, out)
    print(json.dumps({"spans": len(spans), "frames": int(filled), "device": device}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
