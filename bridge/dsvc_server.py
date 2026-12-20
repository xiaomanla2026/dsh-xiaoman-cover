"""常驻的 Diffusion-SVC HTTP 服务（给 bridge/server.mjs 用）。

和仓库自带的 flask_api.py 一样，只是把模型路径 / f0 提取器 / 端口改成从环境变量读，
并加一个 /health 让外部知道模型加载完没有。

环境变量：
  DSVC_HOME   Diffusion-SVC 根目录（不设就按脚本所在目录往上找 tools/infer_tools.py）
  DSVC_CKPT   模型路径（默认 exp/diffusion-xiaoman-ft/model_10000.pt，请改成你自己的）
  DSVC_PITCH  f0 提取器（默认 fcpe）
  DSVC_PORT   端口（默认 6844）
"""
import base64
import io
import logging
import os
import sys
import threading
from pathlib import Path

import numpy as np

os.environ.setdefault("MIOPEN_FIND_MODE", "FAST")
os.environ.setdefault("MIOPEN_DEBUG_DISABLE_FIND_DB", "1")

def _root() -> Path:
    here = Path(__file__).resolve().parent
    for c in (Path(os.environ.get("DSVC_HOME") or "."), here, here.parent):
        if (c / "tools" / "infer_tools.py").is_file():
            return c
    raise SystemExit("找不到 Diffusion-SVC 根目录（要有 tools/infer_tools.py）：设 DSVC_HOME 环境变量")


ROOT = _root()
os.chdir(ROOT)
sys.path.insert(0, str(ROOT))

import librosa
import soundfile as sf
import torch
from flask import Flask, request, send_file

logging.getLogger("numba").setLevel(logging.WARNING)

from tools.infer_tools import DiffusionSVC

CKPT = os.environ.get("DSVC_CKPT", "exp/diffusion-xiaoman-ft/model_10000.pt")
PITCH = os.environ.get("DSVC_PITCH", "fcpe")
F0MIN = float(os.environ.get("DSVC_F0MIN", "50"))
F0MAX = float(os.environ.get("DSVC_F0MAX", "1100"))
PORT = int(os.environ.get("DSVC_PORT", "6844"))

app = Flask(__name__)
ENGINE_TOKEN = os.environ.get("SVC_ENGINE_TOKEN", "")


@app.before_request
def svc_token_guard():
    if ENGINE_TOKEN and request.headers.get("x-svc-token") != ENGINE_TOKEN:
        return {"error": "unauthorized"}, 401

print(f"[dsvc-server] loading {CKPT} f0={PITCH} ...", flush=True)
model = DiffusionSVC(device="cuda")
model.load_model(model_path=CKPT, f0_model=PITCH, f0_min=F0MIN, f0_max=F0MAX)
spk_emb = None
print("[dsvc-server] ready", flush=True)


@app.route("/health")
def health():
    return {"ok": True, "ckpt": CKPT, "pitch": PITCH, "port": PORT, "pid": os.getpid()}


@app.route("/shutdown", methods=["POST"])
def shutdown():
    """桥空闲时叫它退场：先把响应发回去再退进程，显存就还给系统；下次换声桥会自己再起一个"""
    threading.Timer(0.3, lambda: os._exit(0)).start()
    return {"ok": True, "pid": os.getpid()}


@app.route("/voiceChangeModel", methods=["POST"])
def convert():
    wave_file = request.files.get("sample")
    if wave_file is None:
        return {"error": "missing sample"}, 400
    form = request.form
    raw_sr = int(float(form.get("sampleRate", 0) or 0))
    key = float(form.get("fPitchChange", 0) or 0)
    speed_up = int(float(form.get("sample_interval", 10) or 10))
    method = form.get("sample_method", "None")
    method = "pndm" if method in (None, "", "None") else "dpm-solver"
    skip = int(float(form.get("skip_steps", 0) or 0))
    kstep = 1000 - skip
    if kstep < speed_up:
        kstep = 300
    k_max = model.args.model.k_step_max
    if k_max is not None and kstep > int(k_max):
        kstep = int(k_max)
    spk = int(float(form.get("sSpeakId", 0) or 0))

    # 修音页把它改好的音高传进来（base64 float32，Hz，0=不唱），有就用它
    f0_b64 = form.get("f0", "") or ""
    f0_override = None
    if f0_b64:
        f0_override = np.frombuffer(base64.b64decode(f0_b64), dtype=np.float32).copy()

    audio, sr = librosa.load(io.BytesIO(wave_file.read()), sr=None, mono=True)
    if audio.ndim > 1:
        audio = librosa.to_mono(audio)
    if raw_sr <= 0:
        raw_sr = sr
    inlen = len(audio)
    dur = inlen / float(sr)
    # 模型固定 44.1k：16k 干声直接喂进来时 gt_spec 的 mel 时长会算成 1/2.76，和 units 长度对不上
    _need = int(model.args.data.sampling_rate)
    if int(sr) != _need:
        audio = librosa.resample(audio, orig_sr=int(sr), target_sr=_need).astype(np.float32)
        sr = _need

    out, out_sr = model.infer_from_audio_for_realtime(
        audio,
        sr,
        key,
        spk_id=spk,
        spk_mix_dict=None,
        aug_shift=0,
        infer_speedup=speed_up,
        method=method,
        k_step=kstep,
        use_tqdm=False,
        spk_emb=spk_emb,
        silence_front=0,
        diff_jump_silence_front=False,
        threhold=-60,
        f0_override=f0_override,
    )
    out = out.cpu().numpy()
    if int(raw_sr) != int(out_sr):
        out = librosa.resample(out, orig_sr=int(out_sr), target_sr=int(raw_sr))
    # 按时长截断：输入 16k、输出 44.1k 时按样本数截会把尾巴砍掉一大半
    out = out[: int(round(dur * int(raw_sr)))]

    buf = io.BytesIO()
    sf.write(buf, out, int(raw_sr), format="wav")
    buf.seek(0)
    return send_file(buf, download_name="out.wav", as_attachment=True, mimetype="audio/wav")


@app.route("/f0", methods=["POST"])
def f0_of():
    """用同一个 f0 提取器测一条音频的音高（修音页缺 raw.npy 时兜底）。返回 44.1k/512 帧率的 Hz 数组。"""
    wave_file = request.files.get("sample")
    if wave_file is None:
        return {"error": "missing sample"}, 400
    audio, sr = librosa.load(io.BytesIO(wave_file.read()), sr=None, mono=True)
    if audio.ndim > 1:
        audio = librosa.to_mono(audio)
    f0 = model.f0_extractor.extract(audio, uv_interp=True, device=model.device, sr=sr)
    arr = np.asarray(f0, dtype=np.float32)
    return {"rate": 44100.0 / 512.0, "f0": base64.b64encode(arr.tobytes()).decode()}


if __name__ == "__main__":
    app.run(port=PORT, host="127.0.0.1", debug=False, threaded=False)
