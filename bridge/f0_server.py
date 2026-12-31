# -*- coding: utf-8 -*-
"""轻量 F0-only HTTP 服务（给 bridge/server.mjs 的 /f0 用）。

只加载音高提取器（RMVPE / FCPE / CREPE / SwiftF0 等），**不加载 DDSP-SVC 换声模型**。
支持 DSVC_CKPT 旁边 config.yaml 里的采样率/帧长/f0 范围；没有配置时用 DDSP 6.3 默认值。
"""
from __future__ import annotations

import base64
import io
import json
import os
import sys
from pathlib import Path

import numpy as np

os.environ.setdefault("MIOPEN_FIND_MODE", "FAST")
os.environ.setdefault("MIOPEN_DEBUG_DISABLE_FIND_DB", "1")
os.environ.setdefault("TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD", "1")

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import librosa  # noqa: E402
import torch  # noqa: E402
from fastapi import FastAPI, File, Request, UploadFile  # noqa: E402
from fastapi.concurrency import run_in_threadpool  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402

try:
    from ddspsvc_6_3.ddsp.vocoder import F0_Extractor
except ModuleNotFoundError:
    from ddsp.vocoder import F0_Extractor
from f0_judge import decide, combine_orig, WEIGHTS  # noqa: E402

CKPT = os.environ.get("DSVC_CKPT", "exp/xiaoman63/model_3000.pt")
PORT = int(os.environ.get("F0_PORT", "6845"))
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

# 只读模型旁边的 config.yaml，不加载 model.pth
_cfg = {}
try:
    _ck = Path(CKPT).expanduser()
    if not _ck.is_absolute():
        _ck = ROOT / _ck
    _cfg_path = _ck.with_name("config.yaml")
    if _cfg_path.exists():
        import yaml
        _cfg = (yaml.safe_load(_cfg_path.read_text(encoding="utf-8")) or {}).get("data", {}) or {}
except Exception:
    _cfg = {}

SR = int(_cfg.get("sampling_rate") or 44100)
HOP = float(_cfg.get("block_size") or 512) * SR / float(_cfg.get("sampling_rate") or SR)
FMIN = float(_cfg.get("f0_min") or 65.0)
FMAX = float(_cfg.get("f0_max") or 1400.0)
DEFAULT_PITCH = str(_cfg.get("f0_extractor") or "rmvpe").strip().lower()

_SETTINGS_PITCH = None
_SETTINGS_MODELS_DIR = ""
try:
    _settings = json.loads((ROOT.parent / "settings.json").read_text(encoding="utf-8-sig"))
    if isinstance(_settings, dict) and isinstance(_settings.get("pitchEngine"), str):
        _SETTINGS_PITCH = _settings["pitchEngine"].strip().lower()
    if isinstance(_settings, dict) and isinstance(_settings.get("paths"), dict):
        _SETTINGS_MODELS_DIR = str(_settings["paths"].get("modelsDir") or "").strip()
except Exception:
    _SETTINGS_PITCH = None

_ALIAS = {"swift-f0": "swiftf0", "swift_f0": "swiftf0", "pitchy": "pitchy-sing", "pitchy_sing": "pitchy-sing"}
RAW_PITCH = str(_SETTINGS_PITCH or os.environ.get("DSVC_PITCH") or DEFAULT_PITCH).strip().lower()
PITCH = _ALIAS.get(RAW_PITCH, RAW_PITCH)
if PITCH not in ("fcpe", "rmvpe", "crepe", "harvest", "pm", "swiftf0", "pesto", "pitchy-sing", "judge"):
    PITCH = DEFAULT_PITCH if DEFAULT_PITCH in ("fcpe", "rmvpe", "crepe", "harvest", "pm", "swiftf0", "pesto", "pitchy-sing", "judge") else "rmvpe"


class _PitchTracker:
    """Common `.extract(audio, uv_interp=True, device=...)` for the DDSP built-ins and the extra pitch models."""

    def __init__(self, name):
        self.name = name
        self.fmin = FMIN
        self.fmax = FMAX
        if name in ("fcpe", "rmvpe", "crepe", "harvest", "pm"):
            self.ddsp = F0_Extractor(name, SR, HOP, self.fmin, self.fmax)
        elif name == "swiftf0":
            from swift_f0 import SwiftF0
            self.model = SwiftF0(spin=False)
        elif name == "judge":
            from swift_f0 import SwiftF0
            self.model = SwiftF0(spin=False)
            self.rm = F0_Extractor("rmvpe", SR, HOP, self.fmin, self.fmax)
            self.fc = F0_Extractor("fcpe", SR, HOP, self.fmin, self.fmax)
            self.pitchy = None
            self.pesto = None
            try:
                assets = os.environ.get("DSVC_PITCH_ASSETS") or str(ROOT / "pitch")
                if assets not in sys.path:
                    sys.path.insert(0, assets)
                from pitchy import Pitchy
                models_dir = Path(_SETTINGS_MODELS_DIR) if _SETTINGS_MODELS_DIR else ROOT.parent / "models"
                model_dir = models_dir / "pitchy-sing"
                if (model_dir / "pitchy.onnx").exists():
                    self.pitchy = Pitchy(str(model_dir), threshold=0.5)
            except Exception as _e:
                print("[f0-server] pitchy-sing referee unavailable: " + str(_e), flush=True)
            try:
                import pesto
                self.pesto = pesto
            except Exception as _e:
                print("[f0-server] pesto referee unavailable: " + str(_e), flush=True)
        elif name == "pesto":
            import pesto
            self.pesto = pesto
        elif name == "pitchy-sing":
            assets = os.environ.get("DSVC_PITCH_ASSETS") or str(ROOT / "pitch")
            if not os.path.isdir(os.path.join(assets, "pitchy")):
                raise RuntimeError("Pitchy-Sing assets missing: " + assets)
            if assets not in sys.path:
                sys.path.insert(0, assets)
            from pitchy import Pitchy
            models_dir = Path(_SETTINGS_MODELS_DIR) if _SETTINGS_MODELS_DIR else ROOT.parent / "models"
            model_dir = models_dir / "pitchy-sing"
            if not (model_dir / "pitchy.onnx").exists():
                raise RuntimeError("Pitchy-Sing model not downloaded: " + str(model_dir))
            self.model = Pitchy(str(model_dir), threshold=0.5)
        else:
            raise ValueError("unknown pitch backend: " + name)

    def _grid(self, ts, pitch, voiced, n_frames):
        ph = np.asarray(pitch, dtype=np.float64).copy()
        vo = np.asarray(voiced, dtype=bool) & (ph > 0)
        ph[~vo] = 0.0
        if vo.any():
            ph[~vo] = np.interp(np.where(~vo)[0], np.where(vo)[0], ph[vo])
        else:
            ph[:] = self.fmin
        target = (HOP / SR) * np.arange(n_frames)
        f0 = np.interp(target, np.asarray(ts, dtype=np.float64), ph).astype(np.float32)
        f0[f0 < self.fmin] = self.fmin
        return f0

    @staticmethod
    def _judge_segments(active, gap=129, min_len=258):
        """2026-12-30：把 RMVPE/FCPE 分歧（active）的帧合并成段（间隔 <= gap 帧的并一起、短段补到 min_len），
        三位裁判只在段上跑，不再每次整首全跑（SwiftF0/Pitchy/PESTO 全曲 ~14s/轨，其实只给分歧帧投票）。
        段要给足上下文（~1.5s 间隔合并、短段 >=3s），否则 1s 左右的裁剪会让 Pitchy 在段内掉八度（2:16.7 实测）。"""
        idx = np.flatnonzero(active)
        if idx.size == 0:
            return []
        raw = []
        a = b = int(idx[0])
        for i in idx[1:]:
            i = int(i)
            if i - b <= gap:
                b = i
            else:
                raw.append((a, b + 1)); a = b = i
        raw.append((a, b + 1))
        total = len(active)
        segs = []
        for (a, b) in raw:
            if b - a < min_len:
                mid = (a + b) // 2
                a = max(0, mid - min_len // 2); b = a + min_len
                if b > total:
                    b = total; a = max(0, b - min_len)
            if segs and a <= segs[-1][1]:
                segs[-1] = (segs[-1][0], max(segs[-1][1], b))
            else:
                segs.append((a, b))
        return segs

    def _referee_seg_f0(self, audio, segs, m, run):
        """在分歧段上跑一位裁判。run(seg) -> (ts_seconds, pitch_hz, voiced, conf)，
        返回 (f0, conf) 两条 10ms/原帧网格；未覆盖/没听出的帧 conf=0（弃权）。"""
        out = np.full(m, float(self.fmin), dtype=np.float64)
        outcf = np.zeros(m, dtype=np.float64)
        n = len(audio)
        pad_s = 0.25
        for (a, b) in segs:
            t0 = max(0.0, a * HOP / SR - pad_s)
            t1 = min(n / float(SR), b * HOP / SR + pad_s)
            s0 = int(round(t0 * SR)); s1 = int(round(t1 * SR))
            seg = audio[s0:s1]
            if len(seg) < 2048:
                continue
            ts, pitch, voiced, conf = run(seg)
            ts = np.asarray(ts, dtype=np.float64) + (s0 / float(SR))
            ph = np.asarray(pitch, dtype=np.float64).copy()
            cfa = np.asarray(conf, dtype=np.float64).reshape(-1)
            if cfa.size == 0:
                cfa = np.zeros(ph.size, dtype=np.float64)
            elif cfa.size < ph.size:
                cfa = np.pad(cfa, (0, ph.size - cfa.size), mode="edge")
            cfa = cfa[:ph.size]
            vo = np.asarray(voiced, dtype=bool) & (ph > 0) & (cfa > 0)
            ph[~vo] = 0.0
            if vo.any():
                ph[~vo] = np.interp(np.where(~vo)[0], np.where(vo)[0], ph[vo])
            else:
                ph[:] = self.fmin
            cfa = np.where(vo, np.clip(cfa, 0.0, 1.0), 0.0)
            tgt = (HOP / SR) * np.arange(a, b)
            out[a:b] = np.interp(tgt, ts, ph)
            outcf[a:b] = np.interp(tgt, ts, cfa)
        out[out < self.fmin] = self.fmin
        return out, outcf

    def extract(self, audio, uv_interp=True, device=None, orig_audio=None):
        if self.name in ("fcpe", "rmvpe", "crepe", "harvest", "pm"):
            return self.ddsp.extract(audio, uv_interp=uv_interp, device=DEVICE)
        n_frames = int(len(audio) // HOP) + 1
        if self.name == "judge":
            import time as _time
            _t0 = _time.perf_counter()
            r = np.asarray(self.rm.extract(audio, uv_interp=True, device=DEVICE), dtype=np.float64)
            _t1 = _time.perf_counter()
            c = np.asarray(self.fc.extract(audio, uv_interp=True, device=DEVICE), dtype=np.float64)
            _t2 = _time.perf_counter()
            m = min(n_frames, len(r), len(c))
            r = np.maximum(r[:m], 1.0); c = np.maximum(c[:m], 1.0)
            diff = np.abs(np.log2(r / c)) * 1200.0
            active = diff > 300.0
            segs = self._judge_segments(active)
            _t3 = _time.perf_counter()
            ref_votes = []
            if segs:
                def _swift(seg):
                    res = self.model.detect(seg, SR, fmin=self.fmin, fmax=self.fmax)
                    cf = np.asarray(res.confidence, dtype=np.float64)
                    p = np.asarray(res.pitch_hz, dtype=np.float64)
                    return np.asarray(res.timestamps), p, (cf >= 0.5) & (p > 0), cf
                s, sc = self._referee_seg_f0(audio, segs, m, _swift)
                ref_votes.append(("swiftf0", s, sc))
                if getattr(self, "pitchy", None) is not None:
                    def _py(seg):
                        x16 = librosa.resample(seg, orig_sr=SR, target_sr=16000).astype(np.float32)
                        py_raw, py_voiced, py_conf = self.pitchy(x16)
                        cf = np.asarray(py_conf, dtype=np.float64).reshape(-1)
                        p = np.asarray(py_raw, dtype=np.float64)
                        return np.arange(len(p)) * 0.01, p, np.asarray(py_voiced, dtype=bool), cf
                    p, pc = self._referee_seg_f0(audio, segs, m, _py)
                    ref_votes.append(("pitchy-sing", p, pc))
                if getattr(self, "pesto", None) is not None:
                    try:
                        def _pesto(seg):
                            ts_p, preds_p, conf_p, _ = self.pesto.predict(torch.from_numpy(np.ascontiguousarray(seg, dtype=np.float32)), SR, step_size=10.0)
                            ts_p = np.asarray(ts_p.cpu()); preds_p = np.asarray(preds_p.cpu()); conf_p = np.asarray(conf_p.cpu(), dtype=np.float64)
                            if ts_p.size and float(np.max(ts_p)) > len(seg) / float(SR) * 2:
                                ts_p = ts_p / 1000.0
                            return ts_p, np.asarray(preds_p, dtype=np.float64), (conf_p >= 0.5), conf_p
                        pv, pvc = self._referee_seg_f0(audio, segs, m, _pesto)
                        ref_votes.append(("pesto", pv, pvc))
                    except Exception as _e:
                        print("[f0-server] pesto referee skipped: " + str(_e), flush=True)
            _t4 = _time.perf_counter()
            orig_vote = None
            orig_info = ""
            # 2026-12-31：原曲参考只在「干声多数票平票」时才有用；先看平票帧数，没有平票就完全不跑原曲
            # （否则每次 f0 白多花 ~30–40s；《因为爱情》3 位干声裁判齐全时平票 0 帧）。
            _choose0, _info0 = decide(r, c, active, ref_votes, orig_vote=None)
            _tie_mask = _info0["tie"]
            _tie_n = int(np.sum(_tie_mask))
            if _tie_n > 0 and orig_audio is not None:
                _to = _time.perf_counter()
                try:
                    ys = np.asarray(orig_audio, dtype=np.float32).reshape(-1)
                    if len(ys) != len(audio):
                        n0 = min(len(ys), len(audio))
                        y2 = np.zeros(len(audio), dtype=np.float32); y2[:n0] = ys[:n0]; ys = y2
                    import scipy.signal as _ss
                    sos = _ss.butter(4, [250.0, 3500.0], btype="bandpass", fs=float(SR), output="sos")
                    ybp = _ss.sosfiltfilt(sos, ys).astype(np.float32)
                    orig_segs = self._judge_segments(_tie_mask)
                    def _pyin_orig(seg):
                        x16 = librosa.resample(seg, orig_sr=SR, target_sr=16000).astype(np.float32)
                        f0p, vf, vp = librosa.pyin(x16, fmin=self.fmin, fmax=self.fmax, sr=16000,
                                                   frame_length=2048, hop_length=160)
                        ts = np.arange(len(f0p), dtype=np.float64) * 0.01
                        vp = np.asarray(vp, dtype=np.float64).reshape(-1)
                        f0p = np.asarray(f0p, dtype=np.float64)
                        return ts, f0p, (np.isfinite(f0p) & (f0p > 0) & (vp >= 0.5)), vp
                    o1, oc1 = self._referee_seg_f0(ybp, orig_segs, m, _pyin_orig)
                    if getattr(self, "pesto", None) is not None:
                        def _pesto_orig(seg):
                            ts_p, preds_p, conf_p, _ = self.pesto.predict(torch.from_numpy(np.ascontiguousarray(seg, dtype=np.float32)), SR, step_size=10.0)
                            ts_p = np.asarray(ts_p.cpu()); preds_p = np.asarray(preds_p.cpu()); conf_p = np.asarray(conf_p.cpu(), dtype=np.float64)
                            if ts_p.size and float(np.max(ts_p)) > len(seg) / float(SR) * 2:
                                ts_p = ts_p / 1000.0
                            return ts_p, np.asarray(preds_p, dtype=np.float64), (conf_p >= 0.5), conf_p
                        o2, oc2 = self._referee_seg_f0(ybp, orig_segs, m, _pesto_orig)
                    else:
                        def _swift_orig(seg):
                            res = self.model.detect(seg, SR, fmin=self.fmin, fmax=self.fmax)
                            cf = np.asarray(res.confidence, dtype=np.float64)
                            p = np.asarray(res.pitch_hz, dtype=np.float64)
                            return np.asarray(res.timestamps), p, (cf >= 0.5) & (p > 0), cf
                        o2, oc2 = self._referee_seg_f0(ybp, orig_segs, m, _swift_orig)
                    of0, ocf = combine_orig(o1, oc1, o2, oc2)
                    orig_vote = (of0, ocf)
                    orig_info = " orig=" + format(_time.perf_counter() - _to, ".2f") + "s"
                except Exception as _e:
                    print("[f0-server] orig referee skipped: " + str(_e), flush=True)
            _t5 = _time.perf_counter()
            choose_c, jinfo = decide(r, c, active, ref_votes, orig_vote=orig_vote)
            per_s = ",".join(f"{k}:{v:.1f}" for k, v in jinfo["per"].items())
            print("[f0-judge] rm=" + format(_t1 - _t0, ".2f") + "s fc=" + format(_t2 - _t1, ".2f") + "s prep=" + format(_t3 - _t2, ".2f") + "s referees=" + format(_t4 - _t3, ".2f") + "s" + orig_info + " active=" + str(int(active.sum())) + "/" + str(m) + " segs=" + str(len(segs)) + " tie=" + str(_tie_n) + " weighted=" + per_s, flush=True)
            out = np.where(choose_c, c, r).astype(np.float32)
            if len(out) < n_frames:
                out = np.pad(out, (0, n_frames - len(out)), mode="edge")
            return out[:n_frames]
        if self.name == "swiftf0":
            res = self.model.detect(audio, SR, fmin=self.fmin, fmax=self.fmax)
            voiced = (res.confidence >= 0.5) & (res.pitch_hz > 0)
            return self._grid(res.timestamps, res.pitch_hz, voiced, n_frames)
        if self.name == "pesto":
            ts, preds, conf, _ = self.pesto.predict(torch.from_numpy(np.ascontiguousarray(audio, dtype=np.float32)), SR, step_size=10.0)
            ts = np.asarray(ts.cpu()); preds = np.asarray(preds.cpu()); conf = np.asarray(conf.cpu())
            if ts.size and float(np.max(ts)) > len(audio) / float(SR) * 2:
                ts = ts / 1000.0
            return self._grid(ts, preds, np.asarray(conf) >= 0.5, n_frames)
        if self.name == "pitchy-sing":
            x16 = librosa.resample(audio, orig_sr=SR, target_sr=16000).astype(np.float32)
            f0_raw, voiced, _conf = self.model(x16)
            ts = np.arange(len(f0_raw)) * 0.01
            return self._grid(ts, f0_raw, voiced, n_frames)
        raise ValueError("unknown pitch backend: " + self.name)


try:
    f0ex = _PitchTracker(PITCH)
except Exception as _e:
    print("[f0-server] pitch backend " + PITCH + " unavailable: " + str(_e) + " -> fallback to rmvpe", flush=True)
    PITCH = "rmvpe"
    f0ex = _PitchTracker(PITCH)
print("[f0-server] ready pitch=" + PITCH + " SR=" + str(SR) + " HOP=" + str(HOP) + " f0=" + str(FMIN) + "-" + str(FMAX), flush=True)

app = FastAPI()
ENGINE_TOKEN = os.environ.get("SVC_ENGINE_TOKEN", "")


@app.middleware("http")
async def svc_token_guard(request: Request, call_next):
    if ENGINE_TOKEN and request.headers.get("x-svc-token") != ENGINE_TOKEN:
        return JSONResponse({"error": "unauthorized"}, status_code=401)
    return await call_next(request)


def _audio(data):
    a, sr = librosa.load(io.BytesIO(data), sr=None, mono=True)
    if a.ndim > 1:
        a = librosa.to_mono(a)
    return a.astype(np.float32), int(sr)


@app.get("/health")
def health():
    return {"ok": True, "service": "f0", "pitch": str(PITCH), "port": PORT, "pid": os.getpid()}


@app.post("/shutdown")
def shutdown():
    import threading
    threading.Timer(0.3, lambda: os._exit(0)).start()
    return {"ok": True, "pid": os.getpid()}


@app.post("/f0")
async def f0_of(sample: UploadFile = File(...), orig: UploadFile | None = File(None)):
    raw = await sample.read()
    audio, sr = _audio(raw)
    if int(sr) != SR:
        audio = librosa.resample(audio, orig_sr=int(sr), target_sr=SR).astype(np.float32)
    orig_audio = None
    if orig is not None:
        ob = await orig.read()
        if ob:
            oa, osr = _audio(ob)
            if int(osr) != SR:
                oa = librosa.resample(oa, orig_sr=int(osr), target_sr=SR).astype(np.float32)
            if len(oa) != len(audio):
                n0 = min(len(oa), len(audio))
                o2 = np.zeros(len(audio), dtype=np.float32); o2[:n0] = oa[:n0]; oa = o2
            orig_audio = oa
    arr = np.asarray(await run_in_threadpool(lambda: f0ex.extract(audio, uv_interp=True, device=DEVICE, orig_audio=orig_audio)), dtype=np.float32)
    return {"rate": float(SR) / float(HOP), "f0": base64.b64encode(arr.tobytes()).decode()}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="info")
