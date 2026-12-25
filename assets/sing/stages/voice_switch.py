# -*- coding: utf-8 -*-
"""换声音色切换助手（2026-12-25 对唱双音色）。

女声轨 / 男声轨可以各用一个音色（DDSP-SVC ckpt）：Rust 在 recipe 的 duet.ckptFemale / duet.ckptMale 里写好两条轨各自该用的 ckpt。
对应轨换声前调 ensure_voice()：桥 /health 的 ckpt 已经是目标就不动；不是就 POST /reload {ckpt}（桥会在下一次 /convert 时用新模型加载）。
ckpt 空 → 不动桥（跟随当前换声音色）。切失败直接抛错，不静默用错音色。
"""
from __future__ import annotations

import json
import os
import urllib.request


def _base() -> str:
    return (os.environ.get("DSH_SING_SVC") or "http://127.0.0.1:9881").rstrip("/")


def _norm(p) -> str:
    return os.path.normcase(os.path.normpath(str(p or "")))


def _health(base: str) -> dict:
    try:
        with urllib.request.urlopen(base + "/health", timeout=5) as r:
            return json.loads(r.read().decode("utf-8", "replace") or "{}")
    except Exception:
        return {}


def ensure_voice(cfg, ckpt) -> dict:
    if not ckpt:
        return {"switched": False, "reason": "no-ckpt"}
    ckpt = str(ckpt)
    base = _base()
    h = _health(base)
    cur = h.get("ckpt") or ""
    if cur and _norm(cur) == _norm(ckpt):
        return {"switched": False, "ckpt": ckpt}
    token = os.environ.get("DSH_SING_SVC_TOKEN") or ""
    req = urllib.request.Request(
        base + "/reload",
        data=json.dumps({"ckpt": ckpt}).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-svc-token": token},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            body = json.loads(r.read().decode("utf-8", "replace") or "{}")
    except Exception as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8", "replace")[:200]
        except Exception:
            pass
        raise RuntimeError("切换对唱音色失败（%s）：%s %s" % (os.path.basename(ckpt), exc, detail))
    h2 = _health(base)
    cur2 = h2.get("ckpt") or ""
    if not cur2 or _norm(cur2) != _norm(ckpt):
        raise RuntimeError("切换对唱音色后桥里还不是目标模型：" + str(cur2 or "（空）"))
    return {"switched": True, "ckpt": ckpt, "reload": body if isinstance(body, dict) else {}}
