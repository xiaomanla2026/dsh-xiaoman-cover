"""Pitchy's network: 16 kHz audio -> pitch salience on the CREPE grid (360 bins of 20 cents) + a voicing probability,
one 10 ms frame per hop, frame i centred at i * 10 ms (T = N // 160 + 1).

Everything is ONNX-exportable at opset 17 and cheap on one CPU thread: the STFT is one conv1d with fixed DFT kernels
(torch.stft's complex output does not export), the log-frequency filterbank and the harmonic stacking are a fixed
matrix and static slices, the body is depthwise-separable 1-D convolution with one bidirectional GRU, and nothing
depends on the clip length except the frame count.

    front end   |STFT| (n_fft 1024, hop 160, centred, zero-padded) -> triangular log-frequency filters
                (48 per octave, 31.25 Hz - 8 kHz) -> log -> optional harmonic stack (the spectrum shifted down by
                log2(h) octaves for h in `harmonics`, so each frequency also sees its multiples)
    stem        2-D convolutions over (frequency, time), frequency strided 1, 2, 2, 2
    body        ConvNeXt-1D blocks (depthwise kernel 7, dilations 1 2 4 8), then a residual bidirectional GRU
    heads       salience logits [T, 360] and a voicing logit [T]

`causal=True` (wave 13, Pitchy-Live) makes every layer after the STFT see only the past: the stem's and the blocks'
time convolutions padded on the left only, and the GRU one-way. The output is then held back by `lookahead` frames
(frame t is computed once frame t + lookahead is in, from audio up to (t + lookahead) x 10 ms + 32 ms, the STFT's
half window), so a stream can report each frame that late. The same contract as the offline model: T = N // 160 + 1.
"""
import math

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

HOP, SR = 160, 16000


class ConvSTFTMag(nn.Module):
    """|STFT| as one conv1d with fixed DFT kernels (re and im stacked), periodic Hann window, bins [0, n_bins)."""

    def __init__(self, n_fft=1024, hop=HOP, n_bins=None):
        super().__init__()
        n_bins = n_bins or n_fft // 2 + 1
        win = torch.hann_window(n_fft, dtype=torch.float64)
        k = torch.arange(n_fft, dtype=torch.float64)
        f = torch.arange(n_bins, dtype=torch.float64)
        ang = 2 * math.pi * f[:, None] * k[None, :] / n_fft
        w = torch.cat([torch.cos(ang) * win, -torch.sin(ang) * win])[:, None, :].float()
        self.register_buffer("w", w)
        self.n_fft, self.hop, self.n_bins = n_fft, hop, n_bins

    def forward(self, audio):                                        # [B, N] -> [B, n_bins, N // hop + 1]
        x = F.pad(audio[:, None, :], (self.n_fft // 2, self.n_fft // 2))
        z = F.conv1d(x, self.w, stride=self.hop)
        re, im = z[:, : self.n_bins], z[:, self.n_bins:]
        return torch.sqrt(re * re + im * im + 1e-12)


def logfreq_fbank(n_fft=1024, sr=SR, fmin=31.25, fmax=8000.0, bpo=48):
    """Triangular filters centred on a log-frequency grid (bpo per octave). Each filter is as wide as its log spacing
    or one STFT bin, whichever is wider, so the narrow low filters interpolate between bins instead of missing them."""
    nb = n_fft // 2 + 1
    fj = np.arange(nb) * sr / n_fft
    k = int(np.floor(bpo * np.log2(fmax / fmin))) + 1
    c = fmin * 2.0 ** (np.arange(k) / bpo)
    bw = np.maximum(sr / n_fft, c * (2 ** (1 / bpo) - 1))
    w = np.maximum(0.0, 1.0 - np.abs(fj[None, :] - c[:, None]) / bw[:, None])
    w /= np.maximum(w.sum(1, keepdims=True), 1e-12)
    used = int(np.nonzero(w.any(0))[0].max()) + 1
    return w[:, :used].astype(np.float32), c


def mel_fbank(n_fft=1024, sr=SR, n_mels=128):
    # the 128-band HTK mel filterbank (librosa, 30 Hz - 8 kHz) is stored with the weights as front.fb; shaped here only
    return np.zeros((n_mels, 513), np.float32), None


class FrontEnd(nn.Module):
    def __init__(self, kind="log", bpo=48, fmax=8000.0, harmonics=(0.5, 1, 2, 3, 4, 5), n_mels=128):
        super().__init__()
        if kind == "log":
            w, _ = logfreq_fbank(fmax=fmax, bpo=bpo)
        else:
            w, _ = mel_fbank(n_mels=n_mels)
            harmonics = ()
        self.stft = ConvSTFTMag(n_bins=w.shape[1])
        self.register_buffer("fb", torch.from_numpy(w))
        self.n_freq = w.shape[0]
        # harmonic h of frequency bin k sits log2(h) * bpo bins above it
        self.shifts = [int(round(bpo * math.log2(h))) for h in harmonics]
        self.channels = max(1, len(self.shifts))

    def forward(self, audio):                                        # [B, N] -> [B, C, F, T]
        x = torch.log(torch.clamp(torch.matmul(self.fb, self.stft(audio)), min=1e-5))
        if not self.shifts:
            return x[:, None]
        lo = -min(0, min(self.shifts))
        hi = max(0, max(self.shifts))
        xp = F.pad(x, (0, 0, lo, hi), value=math.log(1e-5))
        f = x.shape[1]
        return torch.stack([xp[:, lo + s: lo + s + f] for s in self.shifts], 1)


class CausalConv2d(nn.Conv2d):
    """A 3 x 3 convolution over (frequency, time) that pads time on the left only: frame t sees frames t-2..t."""

    def __init__(self, c, co, stride):
        super().__init__(c, co, 3, stride=stride, padding=(1, 0))

    def forward(self, x):
        return super().forward(F.pad(x, (2, 0)))


class ConvNeXt1d(nn.Module):
    def __init__(self, d, k=7, dilation=1, mult=3, drop=0.0, causal=False):
        super().__init__()
        self.left = dilation * (k - 1) if causal else 0
        self.dw = nn.Conv1d(d, d, k, padding=0 if causal else dilation * (k // 2), dilation=dilation, groups=d)
        self.norm = nn.LayerNorm(d)
        self.pw1 = nn.Linear(d, mult * d)
        self.pw2 = nn.Linear(mult * d, d)
        self.gamma = nn.Parameter(torch.full((d,), 1e-2))
        self.drop = drop

    def forward(self, x):                                            # [B, T, d]
        y = x.transpose(1, 2)
        y = self.dw(F.pad(y, (self.left, 0)) if self.left else y).transpose(1, 2)
        y = self.pw2(F.gelu(self.pw1(self.norm(y))))
        if self.training and self.drop > 0:
            keep = (torch.rand(x.shape[0], 1, 1, device=x.device) > self.drop).to(x.dtype) / (1 - self.drop)
            y = y * keep
        return x + self.gamma * y


class PitchNet(nn.Module):
    def __init__(self, front="log", harmonics=(0.5, 1, 2, 3, 4, 5), bpo=48, fmax=8000.0, stem=(16, 16, 32, 32),
                 d=256, blocks=8, kernel=7, dilations=(1, 2, 4, 8), mult=3, gru=128, drop=0.0, n_bins=360,
                 causal=False, lookahead=0):
        super().__init__()
        self.cfg = dict(front=front, harmonics=list(harmonics), bpo=bpo, fmax=fmax, stem=list(stem), d=d,
                        blocks=blocks, kernel=kernel, dilations=list(dilations), mult=mult, gru=gru, drop=drop,
                        n_bins=n_bins)
        if causal:                                                   # offline models keep the config they shipped with
            self.cfg.update(causal=True, lookahead=lookahead)
        self.lookahead = lookahead if causal else 0
        self.front = FrontEnd(front, bpo, fmax, harmonics)
        self.in_norm = nn.BatchNorm2d(self.front.channels)
        layers, c, f = [], self.front.channels, self.front.n_freq
        for i, co in enumerate(stem):
            s = 1 if i == 0 else 2
            conv = CausalConv2d(c, co, (s, 1)) if causal else nn.Conv2d(c, co, 3, stride=(s, 1), padding=1)
            layers += [conv, nn.BatchNorm2d(co), nn.GELU()]
            c, f = co, (f + 2 - 3) // s + 1
        self.stem = nn.Sequential(*layers)
        self.proj = nn.Linear(c * f, d)
        self.body = nn.ModuleList([ConvNeXt1d(d, kernel, dilations[i % len(dilations)], mult, drop, causal)
                                   for i in range(blocks)])
        self.gru = nn.GRU(d, gru, batch_first=True, bidirectional=not causal) if gru else None
        self.gru_out = nn.Linear(gru if causal else 2 * gru, d) if gru else None
        self.norm = nn.LayerNorm(d)
        self.sal = nn.Linear(d, n_bins)
        self.voi = nn.Linear(d, 1)

    def forward(self, audio):                                        # [B, N] -> logits [B, T, 360], [B, T]
        if self.lookahead:                                           # frames past the end, then drop the first ones
            audio = F.pad(audio, (0, self.lookahead * HOP))
        x = self.in_norm(self.front(audio))
        x = self.stem(x)                                             # [B, C, F', T]
        b, c, f, t = x.shape
        x = self.proj(x.permute(0, 3, 1, 2).reshape(b, t, c * f))
        for blk in self.body:
            x = blk(x)
        if self.gru is not None:
            x = x + self.gru_out(self.gru(x)[0])
        x = self.norm(x)
        if self.lookahead:
            x = x[:, self.lookahead:]
        return self.sal(x), self.voi(x)[..., 0]


class Exported(nn.Module):
    """What the ONNX graph computes: audio [1, N] -> salience [1, T, 360] whose peak is the voicing probability (so
    the gateway's peak-threshold decoder works unchanged; the local average is unaffected by the scaling), and the
    voicing probability [1, T] on its own."""

    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, audio):
        s, v = self.net(audio)
        s = torch.sigmoid(s)
        v = torch.sigmoid(v)
        s = s / torch.clamp(s.max(-1, keepdim=True)[0], min=1e-6) * v[..., None]
        return s, v


def build(cfg):
    return PitchNet(**cfg)


def n_params(m):
    return sum(p.numel() for p in m.parameters())


def load(folder=".", device="cpu"):
    """Pitchy in PyTorch from config.json and pitchy.safetensors in `folder`: the module the ONNX graph was exported
    from. audio [B, N] float32 at 16 kHz -> (salience [B, T, 360] whose peak is the voicing probability, voicing
    [B, T]); T = N // 160 + 1, frame i centred at i * 10 ms."""
    import json
    import os
    from safetensors.torch import load_file
    net = build(json.load(open(os.path.join(folder, "config.json")))["model"])
    net.load_state_dict(load_file(os.path.join(folder, "pitchy.safetensors"), device=str(device)))
    return Exported(net).to(device).eval()
