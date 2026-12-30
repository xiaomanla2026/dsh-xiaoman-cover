# -*- coding: utf-8 -*-
"""常驻 DDSP-SVC 6.3 HTTP 服务（FastAPI），接口照抄 dsvc_server.py，给 svc-bridge 用。
环境变量：DSVC_CKPT（默认 exp/xiaoman63/model_3000.pt）、DSVC_PORT（默认 6844）"""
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
sys.path.insert(0, str(ROOT))

import librosa
import soundfile as sf
import torch
from fastapi import FastAPI, File, Form, UploadFile, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response

try:
    from ddspsvc_6_3.ddsp.vocoder import F0_Extractor, Volume_Extractor, Units_Encoder
    from ddspsvc_6_3.ddsp.core import upsample
    from ddspsvc_6_3.reflow.vocoder import load_model_vocoder
except ModuleNotFoundError:
    # 干净安装的引擎目录是官方 DDSP-SVC 6.3 源码布局（ddsp/ + reflow/）
    from ddsp.vocoder import F0_Extractor, Volume_Extractor, Units_Encoder
    from ddsp.core import upsample
    from reflow.vocoder import load_model_vocoder

CKPT = os.environ.get("DSVC_CKPT", "exp/xiaoman63/model_3000.pt")
PORT = int(os.environ.get("DSVC_PORT", "6844"))
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

app = FastAPI()
ENGINE_TOKEN = os.environ.get("SVC_ENGINE_TOKEN", "")


@app.middleware("http")
async def svc_token_guard(request: Request, call_next):
    if ENGINE_TOKEN and request.headers.get("x-svc-token") != ENGINE_TOKEN:
        return JSONResponse({"error": "unauthorized"}, status_code=401)
    return await call_next(request)

print("[ddsp63-server] loading " + CKPT + " device=" + DEVICE, flush=True)
model, vocoder, args = load_model_vocoder(CKPT, device=DEVICE)
SR = int(args.data.sampling_rate)
HOP = int(args.data.block_size) * SR / float(args.data.sampling_rate)
GATE = args.data.cnhubertsoft_gate if "cnhubertsoft_gate" in args.data else 10
enc = Units_Encoder(args.data.encoder, args.data.encoder_ckpt, args.data.encoder_sample_rate,
                    args.data.encoder_hop_size, cnhubertsoft_gate=GATE, device=DEVICE)
# 2026-12-15: honor the plugin's pitchEngine setting (DSVC_PITCH).  rmvpe is the default;
# fcpe / swiftf0 / pesto / pitchy-sing are selectable experimental backends from the shelf.
_ALIAS = {"swift-f0": "swiftf0", "swift_f0": "swiftf0", "pitchy": "pitchy-sing", "pitchy_sing": "pitchy-sing"}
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
RAW_PITCH = str(_SETTINGS_PITCH or os.environ.get("DSVC_PITCH") or args.data.f0_extractor).strip().lower()
PITCH = _ALIAS.get(RAW_PITCH, RAW_PITCH)
if PITCH not in ("fcpe", "rmvpe", "crepe", "harvest", "pm", "swiftf0", "pesto", "pitchy-sing", "judge"):
    PITCH = str(args.data.f0_extractor)


class _PitchTracker:
    """Common `.extract(audio, uv_interp=True, device=...)` for the DDSP built-ins and the extra pitch models."""

    def __init__(self, name):
        self.name = name
        self.fmin = float(args.data.f0_min)
        self.fmax = float(args.data.f0_max)
        if name in ("fcpe", "rmvpe", "crepe", "harvest", "pm"):
            self.ddsp = F0_Extractor(name, SR, HOP, self.fmin, self.fmax)
        elif name == "swiftf0":
            from swift_f0 import SwiftF0
            self.model = SwiftF0(spin=False)
        elif name == "judge":
            # experimental: SwiftF0 + Pitchy-Sing are only referees; the output F0 always comes from FCPE or RMVPE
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
                print("[ddsp63-server] pitchy-sing referee unavailable: " + str(_e), flush=True)
            try:
                import pesto
                self.pesto = pesto
            except Exception as _e:
                print("[ddsp63-server] pesto referee unavailable: " + str(_e), flush=True)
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
            # 0.5 was chosen after A/B on 《爱就爱》; it is experimental for other songs.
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

    def extract(self, audio, uv_interp=True, device=None):
        if self.name in ("fcpe", "rmvpe", "crepe", "harvest", "pm"):
            return self.ddsp.extract(audio, uv_interp=uv_interp, device=DEVICE)
        n_frames = int(len(audio) // HOP) + 1
        if self.name == "judge":
            # Default to RMVPE. Only where FCPE and RMVPE disagree by >300 cents does SwiftF0 decide
            # which of those two original tracks to keep; SwiftF0's own pitch value is never used.
            r = np.asarray(self.rm.extract(audio, uv_interp=True, device=DEVICE), dtype=np.float64)
            c = np.asarray(self.fc.extract(audio, uv_interp=True, device=DEVICE), dtype=np.float64)
            res = self.model.detect(audio, SR, fmin=self.fmin, fmax=self.fmax)
            voiced = (res.confidence >= 0.5) & (res.pitch_hz > 0)
            s = np.asarray(self._grid(res.timestamps, res.pitch_hz, voiced, n_frames), dtype=np.float64)
            m = min(n_frames, len(r), len(c), len(s))
            r = np.maximum(r[:m], 1.0); c = np.maximum(c[:m], 1.0); s = np.maximum(s[:m], 1.0)
            diff = np.abs(np.log2(r / c)) * 1200.0
            active = diff > 300.0
            # Three referees vote: SwiftF0, Pitchy-Sing, PESTO. Strict majority wins; a tie keeps RMVPE.
            votes = (np.abs(np.log2(s / c)) < np.abs(np.log2(s / r))).astype(np.int8)
            n_voters = 1
            if getattr(self, "pitchy", None) is not None:
                x16 = librosa.resample(audio, orig_sr=SR, target_sr=16000).astype(np.float32)
                py_raw, py_voiced, _py_conf = self.pitchy(x16)
                py_ts = np.arange(len(py_raw)) * 0.01
                p = np.asarray(self._grid(py_ts, py_raw, py_voiced, n_frames), dtype=np.float64)
                p = np.maximum(p[:m], 1.0)
                votes += (np.abs(np.log2(p / c)) < np.abs(np.log2(p / r))).astype(np.int8)
                n_voters += 1
            if getattr(self, "pesto", None) is not None:
                try:
                    ts_p, preds_p, conf_p, _ = self.pesto.predict(torch.from_numpy(np.ascontiguousarray(audio, dtype=np.float32)), SR, step_size=10.0)
                    ts_p = np.asarray(ts_p.cpu()); preds_p = np.asarray(preds_p.cpu()); conf_p = np.asarray(conf_p.cpu())
                    if ts_p.size and float(np.max(ts_p)) > len(audio) / float(SR) * 2:
                        ts_p = ts_p / 1000.0
                    pv = np.asarray(self._grid(ts_p, preds_p, conf_p >= 0.5, n_frames), dtype=np.float64)
                    pv = np.maximum(pv[:m], 1.0)
                    votes += (np.abs(np.log2(pv / c)) < np.abs(np.log2(pv / r))).astype(np.int8)
                    n_voters += 1
                except Exception as _e:
                    print("[ddsp63-server] pesto referee skipped: " + str(_e), flush=True)
            choose_c = active & (votes.astype(np.int32) * 2 > n_voters)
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
                ts = ts / 1000.0  # PESTO returns milliseconds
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
    print("[ddsp63-server] pitch backend " + PITCH + " unavailable: " + str(_e) + " -> fallback to rmvpe", flush=True)
    PITCH = "rmvpe"
    f0ex = _PitchTracker(PITCH)
print("[ddsp63-server] f0_extractor=" + PITCH, flush=True)
ve = Volume_Extractor(int(HOP))
print("[ddsp63-server] ready " + CKPT, flush=True)


def _audio(data):
    a, sr = librosa.load(io.BytesIO(data), sr=None, mono=True)
    if a.ndim > 1:
        a = librosa.to_mono(a)
    return a.astype(np.float32), int(sr)


def _convert(raw, raw_sr, key, speed_up, f0_b64, infer_step: int = 0, method: str = "", t_start: str = ""):
    audio, sr = _audio(raw)
    if raw_sr <= 0:
        raw_sr = sr
    dur = len(audio) / float(sr)
    if int(sr) != SR:
        audio = librosa.resample(audio, orig_sr=int(sr), target_sr=SR).astype(np.float32)
    audio_t = torch.from_numpy(audio).float().unsqueeze(0).to(DEVICE)
    n_frames = int(len(audio) // HOP) + 1
    if f0_b64:
        src = np.frombuffer(base64.b64decode(f0_b64), dtype=np.float32).copy()
        if src.size < 2:
            raise ValueError("bad f0")
        f0 = np.interp(np.linspace(0.0, 1.0, n_frames), np.linspace(0.0, 1.0, src.size), src).astype(np.float32)
    else:
        f0 = f0ex.extract(audio, uv_interp=True, device=DEVICE).astype(np.float32)
    f0_t = torch.from_numpy(f0).float().to(DEVICE).unsqueeze(-1).unsqueeze(0) * (2 ** (key / 12))
    vol = ve.extract(audio)
    mask = (vol > 10 ** (-45 / 20)).astype("float")
    mask = np.pad(mask, (4, 4), constant_values=(mask[0], mask[-1]))
    mask = np.array([np.max(mask[n:n + 9]) for n in range(len(mask) - 8)])
    mask_t = upsample(torch.from_numpy(mask).float().to(DEVICE).unsqueeze(-1).unsqueeze(0),
                      int(args.data.block_size)).squeeze(-1)
    volume = torch.from_numpy(vol).float().to(DEVICE).unsqueeze(-1).unsqueeze(0)
    units = enc.encode(audio_t, SR, HOP)
    step = int(args.infer.infer_step) or max(1, int(round(1000.0 / max(1, speed_up))))
    if infer_step and int(infer_step) > 0:
        step = int(infer_step)
    # 2026-12-30: optional inference sampler override from the bridge (method euler/rk4, t_start 0-1); auto/empty → config defaults
    _m = str(method or "").strip().lower()
    sampler = _m if _m in ("euler", "rk4") else args.infer.method
    _ts_s = str(t_start or "").strip().lower()
    if _ts_s in ("", "auto"):
        _ts = float(args.model.t_start) if getattr(args.model, "t_start", None) is not None else 0.0
    else:
        try:
            _ts = float(_ts_s)
        except (TypeError, ValueError):
            _ts = float(args.model.t_start) if getattr(args.model, "t_start", None) is not None else 0.0
        _ts = min(1.0, max(0.0, _ts))
    with torch.no_grad():
        aug = torch.from_numpy(np.array([[0.0]])).float().to(DEVICE)
        out = model(units, f0_t, volume, spk_id=torch.LongTensor(np.array([[1]])).to(DEVICE),
                    aug_shift=aug, vocoder=vocoder, infer=True, return_wav=True, use_tqdm=False,
                    infer_step=step, method=sampler, t_start=_ts)
        out = out * mask_t
    wav = out.squeeze().cpu().numpy().astype(np.float32)
    if int(raw_sr) != int(SR):
        wav = librosa.resample(wav, orig_sr=SR, target_sr=int(raw_sr))
    wav = wav[: int(round(dur * int(raw_sr)))]
    buf = io.BytesIO()
    sf.write(buf, wav, int(raw_sr), format="wav")
    return buf.getvalue()


@app.get("/memory")
def memory():
    if DEVICE != "cuda":
        return {"ok": False, "device": DEVICE}
    return {"ok": True, "allocatedMB": round(torch.cuda.memory_allocated() / 1048576), "reservedMB": round(torch.cuda.memory_reserved() / 1048576),
            "maxAllocatedMB": round(torch.cuda.max_memory_allocated() / 1048576), "maxReservedMB": round(torch.cuda.max_memory_reserved() / 1048576)}


@app.get("/health")
def health():
    return {"ok": True, "ckpt": CKPT, "pitch": str(PITCH), "port": PORT, "pid": os.getpid()}


@app.post("/shutdown")
def shutdown():
    threading_timer()
    return {"ok": True, "pid": os.getpid()}


def threading_timer():
    import threading
    threading.Timer(0.3, lambda: os._exit(0)).start()


@app.post("/voiceChangeModel")
async def convert(sample: UploadFile = File(...), sampleRate: str = Form("0"),
                  fPitchChange: str = Form("0"), sample_interval: str = Form("10"),
                  f0: str = Form(""), sample_method: str = Form("None"),
                  skip_steps: str = Form("0"), sSpeakId: str = Form("0"),
                  inferStep: str = Form("0"), method: str = Form(""), tStart: str = Form("")):
    raw = await sample.read()
    try:
        wav = await run_in_threadpool(_convert, raw, int(float(sampleRate or 0)),
                                      float(fPitchChange or 0), int(float(sample_interval or 10)), f0 or "",
                                      int(float(inferStep or 0)), method, tStart)
    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    return Response(content=wav, media_type="audio/wav",
                    headers={"Content-Disposition": 'attachment; filename="out.wav"'})


@app.post("/f0")
async def f0_of(sample: UploadFile = File(...)):
    raw = await sample.read()
    audio, sr = _audio(raw)
    if int(sr) != SR:
        audio = librosa.resample(audio, orig_sr=int(sr), target_sr=SR).astype(np.float32)
    arr = np.asarray(await run_in_threadpool(lambda: f0ex.extract(audio, uv_interp=True, device=DEVICE)), dtype=np.float32)
    return {"rate": 44100.0 / 512.0, "f0": base64.b64encode(arr.tobytes()).decode()}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="info")
