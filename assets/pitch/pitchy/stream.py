"""Pitchy-Live as a stream: pitch (f0) every 10 ms from 16 kHz mono audio as it arrives, with numpy and onnxruntime
only.

    from pitchy import PitchyStream
    s = PitchyStream("live")                            # live/pitchy_stream.onnx; threshold and lookahead from its config
    for chunk in chunks:                                # float32 at 16 kHz, any length
        for f0, voiced, confidence in s.push(chunk):    # each frame once it is final, in order from frame 0
            ...                                         # frame i is centred at i * 10 ms; f0 is 0 where unvoiced
    last = s.flush()                                    # the stream's last frames; then it starts again

Frame i comes out once audio up to (i + lookahead) * 10 ms + 32 ms has been pushed; over a whole stream the frames are
those of the same model on the whole clip, N // 160 + 1 of them.
"""
import json
import os

import numpy as np

from .infer import decode, resolve, session

HOP = 160


class PitchyStream:
    """`model`: a folder or Hugging Face id holding pitchy_stream.onnx (resolve()), or a path to the graph."""

    def __init__(self, model="live", threshold=None, threads=1):
        path = model if model.endswith(".onnx") else os.path.join(resolve(model), "pitchy_stream.onnx")
        cfg = json.load(open(os.path.join(os.path.dirname(os.path.abspath(path)), "config.json")))
        self.threshold = threshold if threshold is not None else cfg["threshold"]
        self.lookahead = cfg["model"]["lookahead"]
        self.sess = session(path, threads)
        self.inputs = self.sess.get_inputs()
        self.n_buf = self.inputs[1].shape[1]                # the STFT's tail: n_fft - hop samples
        self.half = (self.n_buf + HOP) // 2                 # its half window, the zeros before the audio
        self.reset()

    def reset(self):
        self.state = [np.zeros(i.shape, np.float32) for i in self.inputs[1:]]
        self.head = np.zeros(0, np.float32)
        self.started, self.skip, self.n_in, self.n_out = False, self.lookahead, 0, 0
        self.pending = np.zeros(0, np.float32)

    def push(self, audio):
        """Audio in; the frames it completes out, as (f0 Hz, voiced, confidence)."""
        a = np.asarray(audio, np.float32).ravel()
        self.n_in += len(a)
        if not self.started:                                # the first buffer: zeros, then the first samples
            self.head = np.concatenate([self.head, a])
            need = self.n_buf - self.half
            if len(self.head) < need:
                return []
            self.state[0] = np.concatenate([np.zeros(self.half, np.float32), self.head[:need]])[None]
            a, self.started = self.head[need:], True
        self.pending = np.concatenate([self.pending, a])
        n = len(self.pending) // HOP * HOP
        if not n:
            return []
        x, self.pending = self.pending[:n], self.pending[n:]
        out = self.sess.run(None, dict(zip([i.name for i in self.inputs], [x[None], *self.state])))
        self.state = list(out[2:])
        sal = out[0][0]
        k = min(self.skip, len(sal))                        # the graph's first frames are before the stream began
        sal, self.skip = sal[k:], self.skip - k
        frames = list(zip(*decode(sal, self.threshold))) if len(sal) else []
        self.n_out += len(frames)
        return frames

    def flush(self):
        """The frames still held back when the stream ends (as the whole-clip model pads its end), then reset."""
        total, before = self.n_in // HOP + 1, self.n_out
        frames = self.push(np.zeros(self.lookahead * HOP + self.half + HOP, np.float32))[: max(0, total - before)]
        self.reset()
        return frames
