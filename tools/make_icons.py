#!/usr/bin/env python3
"""Рисует иконки приложения «Шпора» (без внешних ассетов)."""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
BASE = 1024
S = 2  # суперсэмплинг


def rounded_mask(size: tuple[int, int], radius: int) -> Image.Image:
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return mask


def make_background() -> Image.Image:
    w = BASE * S
    y, x = np.mgrid[0:w, 0:w].astype(np.float32)
    t = (x + y) / (2 * w)
    top = np.array([27, 82, 67], dtype=np.float32)
    bottom = np.array([11, 39, 32], dtype=np.float32)
    img = top[None, None, :] * (1 - t[..., None]) + bottom[None, None, :] * t[..., None]

    # Мягкое световое пятно в правом верхнем углу
    cx, cy = 0.80 * w, 0.12 * w
    glow = np.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / (2 * (0.38 * w) ** 2)))
    img += glow[..., None] * np.array([28, 70, 54], dtype=np.float32)

    # Лёгкое затемнение по краям
    cx2, cy2 = 0.5 * w, 0.5 * w
    dist = np.sqrt(((x - cx2) ** 2 + (y - cy2) ** 2) / (0.72 * w) ** 2)
    vignette = np.clip(dist - 0.55, 0, 1) * 0.22
    img *= (1 - vignette[..., None])

    base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB").convert("RGBA")

    # Тонкие декоративные окружности
    deco = Image.new("RGBA", (w, w), (0, 0, 0, 0))
    d = ImageDraw.Draw(deco)
    for radius, alpha, width in ((0.43, 26, 3), (0.33, 16, 2)):
        r = int(radius * w)
        cx0, cy0 = w // 2, int(0.52 * w)
        d.ellipse((cx0 - r, cy0 - r, cx0 + r, cy0 + r), outline=(247, 241, 228, alpha), width=int(width * S))
    base = Image.alpha_composite(base, deco)
    return base


def make_card(w: int, h: int, radius: int, fill: tuple[int, int, int], paint_body) -> Image.Image:
    """Карточка в 2x-масштабе с тенью; возвращает RGBA с полями для поворота."""
    cw, ch = w * S, h * S
    margin = 110 * S
    layer = Image.new("RGBA", (cw + 2 * margin, ch + 2 * margin), (0, 0, 0, 0))
    card = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.rounded_rectangle((0, 0, cw - 1, ch - 1), radius=radius * S, fill=fill + (255,))

    body = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    paint_body(ImageDraw.Draw(body))
    card = Image.alpha_composite(card, body)
    card.putalpha(rounded_mask((cw, ch), radius * S))

    # Тень из альфа-канала
    alpha = card.getchannel("A")
    shadow = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    shadow_alpha = Image.new("L", layer.size, 0)
    shadow_alpha.paste(alpha, (margin + 10 * S, margin + 28 * S))
    shadow_alpha = shadow_alpha.filter(ImageFilter.GaussianBlur(32 * S))
    shadow.putalpha(shadow_alpha.point(lambda v: int(v * 0.42)))
    layer = Image.alpha_composite(layer, shadow)

    card_layer = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    card_layer.paste(card, (margin, margin))
    layer = Image.alpha_composite(layer, card_layer)
    return layer


def paste_rotated(base: Image.Image, layer: Image.Image, angle: float, center: tuple[float, float]) -> None:
    rotated = layer.rotate(angle, resample=Image.BICUBIC, expand=True)
    cx, cy = int(center[0] * S), int(center[1] * S)
    x = cx - rotated.width // 2
    y = cy - rotated.height // 2
    base.alpha_composite(rotated, (x, y))


def draw_back_card(d: ImageDraw.ImageDraw) -> None:
    # Едва заметные строки на задней карточке
    for i, yy in enumerate((90, 128, 166)):
        d.rounded_rectangle((50 * S, yy * S, (50 + (220 - i * 30)) * S, (yy + 18) * S), radius=9 * S, fill=(23, 62, 50, 40))


def draw_front_card(d: ImageDraw.ImageDraw) -> None:
    green_dark = (23, 62, 50, 255)
    green_mid = (44, 124, 102, 255)
    terracotta = (214, 106, 61, 255)
    cream = (247, 241, 228, 255)

    # Акцентная плашка сверху
    d.rounded_rectangle((52 * S, 64 * S, 166 * S, 88 * S), radius=12 * S, fill=terracotta)
    # Заголовок и подзаголовок
    d.rounded_rectangle((52 * S, 112 * S, 356 * S, 148 * S), radius=14 * S, fill=green_dark)
    d.rounded_rectangle((52 * S, 164 * S, 268 * S, 190 * S), radius=11 * S, fill=green_mid)
    # Разделитель
    d.rounded_rectangle((52 * S, 220 * S, 398 * S, 224 * S), radius=2 * S, fill=(210, 198, 176, 255))
    # Строки «текста»
    for yy, xx2 in ((250, 390), (290, 342), (330, 378), (370, 286)):
        d.rounded_rectangle((52 * S, yy * S, xx2 * S, (yy + 20) * S), radius=10 * S, fill=(34, 72, 59, 225))
    # Нижняя строка и «печать» с галочкой
    d.rounded_rectangle((52 * S, 456 * S, 226 * S, 480 * S), radius=12 * S, fill=(34, 72, 59, 190))
    cx, cy, r = 360 * S, 478 * S, 44 * S
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=terracotta)
    pts = [(340 * S, 479 * S), (355 * S, 494 * S), (383 * S, 462 * S)]
    d.line(pts, fill=cream, width=int(9.5 * S), joint="curve")
    for px, py in pts:
        rr = int(4.75 * S)
        d.ellipse((px - rr, py - rr, px + rr, py + rr), fill=cream)


def build_icon() -> Image.Image:
    base = make_background()

    back = make_card(450, 570, 58, (227, 214, 190), draw_back_card)
    paste_rotated(base, back, 7.5, (532, 500))

    front = make_card(450, 570, 58, (247, 241, 228), draw_front_card)
    paste_rotated(base, front, -5.5, (492, 518))

    icon = base.convert("RGB").resize((BASE, BASE), Image.Resampling.LANCZOS)
    return icon


def main() -> None:
    ICONS.mkdir(exist_ok=True)
    icon = build_icon()
    icon.save(ICONS / "icon-1024.png", optimize=True)
    for size, name in (
        (512, "icon-512.png"),
        (192, "icon-192.png"),
        (180, "apple-touch-icon.png"),
        (32, "favicon-32.png"),
    ):
        icon.resize((size, size), Image.Resampling.LANCZOS).save(ICONS / name, optimize=True)

    # Maskable-версия: фон на весь квадрат, мотив уже находится в безопасной зоне
    icon.resize((512, 512), Image.Resampling.LANCZOS).save(ICONS / "icon-maskable-512.png", optimize=True)
    print("Иконки готовы:", ", ".join(sorted(p.name for p in ICONS.glob("*.png"))))


if __name__ == "__main__":
    main()
