# -*- coding: utf-8 -*-
"""F0 测量适配器：把音频送给换声桥 /f0（与修音页同一提取器），换算成 10ms/帧。

修音引擎核心不依赖这个模块；只有 analyze --audio 和定调回退需要测量干声时使用。
"""
from __future__ import annotations

import base64
import io
import json
import os
import urllib.request
import uuid

import numpy as np


def bridge_f0(x: np.ndarray, url: str = "") -> np.ndarray:
    """POST /f0 to the voice-conversion bridge, convert to 10 ms frames.
    提取器由 f0_server.py 决定：settings.pitchEngine（默认 rmvpe）→ DSVC_PITCH → 模型 config 的 f0_extractor → rmvpe。"""
    import soundfile as sf

    base = (url or os.environ.get("DSH_SING_SVC") or "http://127.0.0.1:9881").rstrip("/")
    token = os.environ.get("DSH_SING_SVC_TOKEN") or ""
    s = np.quantile(np.abs(x), 0.999)
    y = (x / s if s > 0 else x).astype(np.float32)
    buf = io.BytesIO()
    sf.write(buf, np.clip(y, -1, 1), 16000, format="WAV", subtype="PCM_16")
    boundary = "----xmn" + uuid.uuid4().hex
    body = (("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"in.wav\"\r\n"
             "Content-Type: audio/wav\r\n\r\n").encode() + buf.getvalue()
            + ("\r\n--" + boundary + "--\r\n").encode())
    req = urllib.request.Request(base + "/f0", data=body,
                                 headers={"x-svc-token": token,
                                          "Content-Type": "multipart/form-data; boundary=" + boundary})
    with urllib.request.urlopen(req, timeout=600.0) as r:
        j = json.loads(r.read().decode("utf-8"))
    arr = np.frombuffer(base64.b64decode(j["f0"]), dtype=np.float32).astype(np.float64)
    rate = float(j["rate"])
    n = max(1, int(round(arr.size / rate * 100.0)))
    src, dst = np.arange(arr.size) / rate, np.arange(n) / 100.0
    v = np.interp(dst, src, arr)
    voiced = np.interp(dst, src, (arr > 0).astype(np.float64))
    return np.where(voiced >= 0.5, v, 0.0)
