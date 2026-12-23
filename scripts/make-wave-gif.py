"""Membuat public/assets/amc-wave.gif: tangan melambai putih & sky blue untuk email AMC.

Jalankan: python3 scripts/make-wave-gif.py
Frame pertama harus tetap bagus sebagai gambar diam, karena Outlook desktop tidak memutar GIF.
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

W, H, SS = 720, 270, 2  # Tampil 480x180 di email, digambar 2x lalu diperkecil agar tepinya halus.
SKY, SKY_SOFT, INK, WHITE, SHADE = "#38BDF8", "#7DD3FC", "#0369A1", "#FFFFFF", "#E0F2FE"
WRIST = (360, 236)
OUT = 5


def capsule(d, a, b, r, fill):
    a, b, r = [v * SS for v in a], [v * SS for v in b], r * SS
    d.line([*a, *b], fill=fill, width=round(r * 2))
    for x, y in (a, b):
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def rounded(d, box, r, fill):
    d.rounded_rectangle([v * SS for v in box], r * SS, fill=fill)


def hand():
    layer = Image.new("RGBA", (W * SS, (H + 130) * SS), (0, 0, 0, 0))  # Lebih tinggi agar lengan tidak terpotong saat miring.
    d = ImageDraw.Draw(layer)
    fingers = [  # pangkal, ujung, radius
        ((330, 132), (314, 70), 12.5),
        ((351, 124), (345, 50), 13),
        ((373, 124), (377, 52), 13),
        ((394, 132), (408, 74), 12),
    ]
    thumb = ((326, 178), (286, 134), 13.5)
    palm = (317, 118, 407, 208)
    for a, b, r in [*fingers, thumb]:
        capsule(d, a, b, r + OUT, INK)
    rounded(d, [palm[0] - OUT, palm[1] - OUT, palm[2] + OUT, palm[3] + OUT], 36, INK)
    for a, b, r in [*fingers, thumb]:
        capsule(d, a, b, r, WHITE)
    rounded(d, palm, 32, WHITE)
    d.arc([v * SS for v in (322, 140, 372, 204)], 285, 20, fill="#7DD3FC", width=4 * SS)
    # Manset di pergelangan.
    rounded(d, (322 - OUT, 200 - OUT, 402 + OUT, 390), 14, INK)
    rounded(d, (322, 200, 402, 390), 10, SHADE)
    rounded(d, (322, 214, 402, 390), 4, "#0EA5E9")
    return layer


def background():
    img = Image.new("RGB", (W * SS, H * SS), SKY)
    d = ImageDraw.Draw(img)
    d.ellipse([v * SS for v in (225, 5, 495, 275)], fill=SKY_SOFT)
    for x, y, r in ((70, 262, 62), (140, 280, 58), (12, 282, 54), (650, 262, 62), (580, 282, 56), (712, 280, 54)):
        d.ellipse([v * SS for v in (x - r, y - r, x + r, y + r)], fill=WHITE)
    for x, y, s in ((150, 74, 15), (572, 62, 17), (604, 142, 9), (108, 152, 9)):
        k = 0.24
        d.polygon([(( x + (s if i % 2 == 0 else s * k) * math.sin(i * math.pi / 4)) * SS,
                    (y - (s if i % 2 == 0 else s * k) * math.cos(i * math.pi / 4)) * SS) for i in range(8)], fill=WHITE)
    return img


def frame(bg, layer, angle, speed):
    img = bg.copy()
    turned = layer.rotate(angle, Image.BICUBIC, center=[v * SS for v in WRIST])
    if speed > 0.35:  # Garis gerak hanya saat tangan sedang cepat.
        d = ImageDraw.Draw(img)
        for r in (196, 214):
            box = [v * SS for v in (WRIST[0] - r, WRIST[1] - r, WRIST[0] + r, WRIST[1] + r)]
            for mid in (229, 311):
                d.arc(box, mid - 7, mid + 7, fill=WHITE, width=5 * SS)
    img.paste(turned, (0, 0), turned)
    return img.resize((W, H), Image.LANCZOS)


def main():
    bg, layer = background(), hand()
    waves, steps = 3, 36
    frames, durations = [], []
    for i in range(steps):
        t = i / steps
        envelope = math.sin(math.pi * t) ** 0.6
        phase = 2 * math.pi * waves * t
        frames.append(frame(bg, layer, 20 * envelope * math.sin(phase), envelope * abs(math.cos(phase))))
        durations.append(50)
    durations[0] = 900  # Jeda sebelum melambai lagi.
    palette = frames[4].quantize(64, method=Image.MEDIANCUT, dither=Image.NONE)
    frames = [f.quantize(palette=palette, dither=Image.NONE) for f in frames]
    out = Path(__file__).resolve().parent.parent / "public/assets/amc-wave.gif"
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True, disposal=1)
    print(out, out.stat().st_size // 1024, "KB")


main()
