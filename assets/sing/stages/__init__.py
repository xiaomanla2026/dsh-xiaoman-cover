# -*- coding: utf-8 -*-
"""阶段 2B 的 stage adapter 注册表（按任务逐步补齐）。"""
from . import load, separate, duet, duet2, karaoke, dereverb, pitch, convert, postfx, opentune, analyze, mix, lyrics

ADAPTERS = {
    "load": load.run,
    "separate": separate.run,
    "karaoke": karaoke.run,
    "duet": duet.run,
    "duet2": duet2.run,
    "dereverb": dereverb.run,
    "pitch": pitch.run,
    "convert": convert.run,
    "denoise": postfx.run_denoise,
    "deess": postfx.run_deess,
    "enhance": postfx.run_enhance,
    "loudnorm": postfx.run_loudnorm,
    "opentune": opentune.run,
    "analyze": analyze.run,
    "mix": mix.run,
    "lyrics": lyrics.run,
}
