#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给没有专辑封面的歌生成一张默认封面（深蓝渐变 + 星光 + 居中歌名）。

本地文件学的歌：音频里带内嵌封面就直接用；没有就调这个生成一张，缓存成
<songDir>/cover.jpg，前端照常走 /cover?id=<songId> 拿。

  python cover_gen.py --title "一生一次心一动" --artist "张靓颖" --out cover.jpg

只依赖 Pillow；字体用系统自带的微软雅黑，找不到就退回默认字体。
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W = H = 600
FONT_BOLD = Path("C:/Windows/Fonts/msyhbd.ttc")
FONT_TEXT = Path("C:/Windows/Fonts/msyh.ttc")


def load_font(path: Path, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for p in (path, FONT_TEXT):
        try:
            if p.exists():
                return ImageFont.truetype(str(p), size)
        except OSError:
            pass
    return ImageFont.load_default()


def wrap(draw: ImageDraw.ImageDraw, text: str, font, max_w: int) -> list[str]:
    lines: list[str] = []
    cur = ""
    for ch in text:
        trial = cur + ch
        if draw.textlength(trial, font=font) <= max_w or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = ch
    if cur:
        lines.append(cur)
    return lines[:3]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--title", required=True)
    ap.add_argument("--artist", default="")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    title = (a.title or "").strip()[:40] or "未命名"
    artist = (a.artist or "").strip()[:24]

    img = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / (H - 1)
        d.line(
            [(0, y), (W, y)],
            fill=(int(11 + 15 * t), int(18 + 24 * t), int(32 + 42 * t)),
        )

    # 一点点星光，别太抢戏
    import random

    rnd = random.Random(7)
    for _ in range(90):
        x, y = rnd.randint(0, W), rnd.randint(0, H)
        c = rnd.randint(70, 150)
        d.ellipse([x, y, x + 1, y + 1], fill=(c, c, min(255, c + 25)))

    # 底部一条淡淡的亮边
    d.rectangle([0, H - 3, W, H], fill=(70, 120, 200))

    font = load_font(FONT_BOLD, 44)
    lines = wrap(d, title, font, W - 96)
    if len(lines) > 2:
        font = load_font(FONT_BOLD, 34)
        lines = wrap(d, title, font, W - 96)
    line_h = int(font.size * 1.35) if hasattr(font, "size") else 52
    total = line_h * len(lines)
    y = (H - total) // 2 - (18 if artist else 0)
    for line in lines:
        w = d.textlength(line, font=font)
        d.text(((W - w) / 2, y), line, font=font, fill=(232, 238, 250))
        y += line_h

    if artist:
        f2 = load_font(FONT_TEXT, 22)
        w = d.textlength(artist, font=f2)
        d.text(((W - w) / 2, y + 16), artist, font=f2, fill=(150, 170, 205))

    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, "JPEG", quality=88)
    print(f"cover: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
