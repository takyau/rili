#!/usr/bin/env python3
"""生成网站图标（浏览器标签、iOS 主屏幕、安卓 / PWA）：酒红底 + 香槟金「历」

字体：Noto Sans SC Bold（SIL OFL 开源授权，可嵌入图片分发），与 UBAI 主站同一款。
用法：python3 tools/make-icons.py <NotoSansSC-Bold.otf 路径>
输出：img/icons/ 下的 PNG，以及 favicon.ico（16/32/48）
"""
import os
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/Downloads/theubaicn/fonts-src/NotoSansSC-Bold.otf')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'img', 'icons')
os.makedirs(OUT, exist_ok=True)
S = 1024  # 先画大图，再缩小，边缘更干净

WINE_A, WINE_B = (150, 36, 58), (74, 13, 26)     # 酒红渐变：左上 → 右下
GOLD_A, GOLD_B = (248, 226, 178), (201, 149, 74)  # 香槟金渐变：上 → 下


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def wine_bg(size):
    """对角线渐变 + 左上角一点柔光"""
    g = Image.new('RGB', (size, size))
    px = g.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = lerp(WINE_A, WINE_B, t)
    glow = Image.new('L', (size, size), 0)
    ImageDraw.Draw(glow).ellipse((-size * .25, -size * .35, size * .75, size * .55), fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(size * .12))
    return Image.composite(Image.new('RGB', (size, size), (214, 96, 120)), g, glow)


def gold_glyph(size, scale, dy=0.0):
    """金色「历」：用文字形状做蒙版，填充竖向金色渐变"""
    font = ImageFont.truetype(FONT, int(size * scale))
    mask = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(mask)
    l, t, r, b = d.textbbox((0, 0), '历', font=font)
    d.text(((size - (r - l)) / 2 - l, (size - (b - t)) / 2 - t + size * dy), '历', font=font, fill=255)
    grad = Image.new('RGB', (size, size))
    gp = grad.load()
    for y in range(size):
        c = lerp(GOLD_A, GOLD_B, y / (size - 1))
        for x in range(size):
            gp[x, y] = c
    return grad, mask


def icon(radius_ratio, glyph_scale, transparent_corners=True):
    bg = wine_bg(S)
    grad, mask = gold_glyph(S, glyph_scale)
    # 字下一层很淡的深色投影，让金字更立体
    shadow = mask.filter(ImageFilter.GaussianBlur(S * .012))
    bg = Image.composite(Image.new('RGB', (S, S), (40, 6, 14)), bg, shadow.point(lambda v: v * .45))
    img = Image.composite(grad, bg, mask).convert('RGBA')
    if transparent_corners:
        m = Image.new('L', (S, S), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * radius_ratio), fill=255)
        img.putalpha(m)
    return img


def save(img, name, size):
    img.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)


tab = icon(0.22, 0.74)           # 浏览器标签：圆角，字放大以便 16 px 也认得出
save(tab, 'favicon-16.png', 16)
save(tab, 'favicon-32.png', 32)
save(tab, 'favicon-48.png', 48)
tab.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, 'favicon.ico'), sizes=[(16, 16), (32, 32), (48, 48)])
square = icon(0, 0.62, transparent_corners=False)  # iOS / 安卓：满版方形，系统自己切圆角
save(square, 'apple-touch-icon.png', 180)
save(square, 'icon-192.png', 192)
save(square, 'icon-512.png', 512)
maskable = icon(0, 0.5, transparent_corners=False)  # 安卓自适应图标：字留在安全区内
save(maskable, 'icon-maskable-512.png', 512)
print('已生成：', ', '.join(sorted(os.listdir(OUT))))
