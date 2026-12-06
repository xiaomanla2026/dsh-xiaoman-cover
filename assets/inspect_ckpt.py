"""Quick look at a voice checkpoint: ddsp / rvc / sovits / unknown / unreadable.

Best effort only: it loads the tensors on CPU and guesses the framework from structure.
It never raises for a bad file, so the host can always fall back to 'unknown'.
"""
import json
import sys

import torch


def main() -> None:
    path = sys.argv[1]
    try:
        ckpt = torch.load(path, map_location="cpu", weights_only=False)
    except Exception as exc:  # noqa: BLE001 - a broken file is a normal answer
        print(json.dumps({"kind": "unreadable", "detail": str(exc)[:200]}))
        return
    top = list(ckpt.keys()) if isinstance(ckpt, dict) else []
    inner = list(ckpt["model"].keys()) if isinstance(ckpt, dict) and isinstance(ckpt.get("model"), dict) else []
    probe = " ".join(inner or top).lower()
    kind = "unknown"
    if any(k in probe for k in ("encoder", "decoder", "flow", "n_layers", "enc_q")):
        kind = "ddsp"
    elif "generator" in probe or "discriminator" in probe:
        kind = "sovits"
    elif any(k in probe for k in ("weight", "emb_g", "segment_size", "sr", "f0")):
        kind = "rvc"
    elif isinstance(ckpt, dict) and "model" in ckpt:
        kind = "ddsp"
    print(json.dumps({"kind": kind, "keys": top[:8]}))


if __name__ == "__main__":
    main()
