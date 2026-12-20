"""Pitchy on a whole clip, with numpy and onnxruntime only.

    from pitchy import Pitchy
    m = Pitchy()                              # this repository's root model; "sing", "mix", "live" for the others
    f0, voiced, confidence = m(audio_16k)     # frame i centred at i * 10 ms; f0 is 0 where unvoiced
"""
import json
import os

import numpy as np
import onnxruntime as ort

# CREPE's grid: 360 bins of 20 cents from 1997.38 cents re 10 Hz (32.70 Hz)
CENTS = 1997.3794084376191 + 20.0 * np.arange(360)
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))     # the repository this package came with
FILES = ("config.json", "pitchy.onnx", "pitchy_stream.onnx", "pitchy.safetensors")


def resolve(model=None):
    """A model's folder: None for this repository's root (Pitchy), a folder holding config.json (from the working
    directory, else from this repository: "sing", "mix", "live"), or a Hugging Face id ("Scicom-intl/pitchy",
    "Scicom-intl/pitchy/mix"), downloaded with huggingface_hub."""
    if model is None:
        return REPO
    for base in ("", REPO):
        path = os.path.join(base, model)
        if os.path.isfile(os.path.join(path, "config.json")):
            return os.path.abspath(path)
    parts = model.strip("/").split("/")
    if len(parts) < 2:
        raise FileNotFoundError(f"{model!r}: no config.json there, and not a Hugging Face id")
    from huggingface_hub import snapshot_download
    repo, sub = "/".join(parts[:2]), "/".join(parts[2:])
    root = snapshot_download(repo, allow_patterns=[f"{sub}/{f}" if sub else f for f in FILES])
    return os.path.join(root, sub)


def session(path, threads=1):
    o = ort.SessionOptions()
    o.intra_op_num_threads = threads
    o.inter_op_num_threads = 1
    return ort.InferenceSession(path, o, providers=["CPUExecutionProvider"])


def decode(salience, threshold):
    """[T, 360] salience -> f0 (Hz, 0 where unvoiced), voiced, confidence: the weighted mean of the 9 bins around the
    peak, voiced where the peak exceeds the threshold."""
    sal = np.asarray(salience, np.float64)
    idx = np.clip(sal.argmax(1)[:, None] + np.arange(-4, 5)[None, :], 0, sal.shape[1] - 1)
    w = np.maximum(np.take_along_axis(sal, idx, 1), 0)
    f0 = 10.0 * 2 ** ((w * CENTS[idx]).sum(1) / np.maximum(w.sum(1), 1e-12) / 1200.0)
    conf = sal.max(1)
    voiced = conf > threshold
    return np.where(voiced, f0, 0.0), voiced, conf


class Pitchy:
    """`model`: a folder or Hugging Face id (resolve()), or a path to a pitchy.onnx. The threshold comes from the
    config.json beside the graph: the one chosen on PTDB-TUG's development speakers."""

    def __init__(self, model=None, threshold=None, threads=1):
        path = model if str(model).endswith(".onnx") else os.path.join(resolve(model), "pitchy.onnx")
        self.config = json.load(open(os.path.join(os.path.dirname(os.path.abspath(path)), "config.json")))
        self.threshold = threshold if threshold is not None else self.config["threshold"]
        self.sess = session(path, threads)

    def salience(self, audio):
        """[T, 360] salience whose peak is the voicing probability; T = len(audio) // 160 + 1."""
        return self.sess.run(None, {"audio": np.ascontiguousarray(audio, np.float32)[None]})[0][0]

    def __call__(self, audio):
        """16 kHz mono float32 -> f0 (Hz, 0 where unvoiced), voiced, confidence, one per 10 ms frame."""
        return decode(self.salience(audio), self.threshold)
