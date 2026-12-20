"""Pitchy: pitch (f0) every 10 ms from 16 kHz mono audio, on one CPU thread.

    from pitchy import Pitchy
    m = Pitchy()                              # Pitchy, at this repository's root; or "sing", "mix", "live"
    f0, voiced, confidence = m(audio_16k)     # numpy and onnxruntime only; f0 is 0 where unvoiced

    from pitchy import PitchyStream           # Pitchy-Live, on audio as it arrives
    s = PitchyStream("live")
    for chunk in chunks:
        for f0, voiced, confidence in s.push(chunk):
            ...
    last = s.flush()

    from pitchy import load_torch             # the PyTorch module each graph was exported from
    net = load_torch("mix")
    salience, voicing = net(torch.from_numpy(audio_16k)[None])

A model is one of this repository's folders (None for the root, "sing", "mix", "live"), a path to one, or a Hugging
Face id such as "Scicom-intl/pitchy/mix". Frame i is centred at i * 10 ms; T = len(audio) // 160 + 1.
"""
from .infer import CENTS, Pitchy, decode, resolve
from .stream import PitchyStream

__all__ = ["CENTS", "Pitchy", "PitchyStream", "decode", "load_torch", "resolve"]


def load_torch(model=None, device="cpu"):
    """The PyTorch module (torch, numpy and safetensors): audio [B, N] float32 at 16 kHz -> (salience [B, T, 360]
    whose peak is the voicing probability, voicing [B, T])."""
    from .model import load
    return load(resolve(model), device)
