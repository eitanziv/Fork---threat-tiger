#!/usr/bin/env python3
"""Make the app icon in every size from the tiger logo (dev only; needs Pillow: pip install pillow).

    python3 scripts/make-icons.py

Writes:
  icons/icon-1024.png     the source: the tiger's head on the logo's navy, square and opaque
  apple-touch-icon.png    180 px home screen icon, opaque (iOS rounds the corners itself)
  favicon.ico             16, 32 and 48 px, rounded corners (16 and 32 px tuned to stay legible)
  icons/favicon.svg       SVG favicon (a 256 px PNG of the head, a little larger, inside a rounded clip)

The head is the left half of the face in "Threat_tiger _small_trans.png" mirrored onto the right,
because the body overlaps the right side of the head in the logo.
"""
import base64
import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageOps

ROOT = Path(__file__).resolve().parent.parent
LOGO = ROOT / 'Threat_tiger _small_trans.png'
NAVY = (28, 55, 84, 255)   # the logo's lettering
CENTRE_X = 171             # the middle of the face (between the eyes, through the nose) in the logo
TOP, BOTTOM = 10, 310      # rows of the logo that hold the head
PAD = 0.07                 # margin around the head, as a share of the icon's side


def head():
    logo = Image.open(LOGO).convert('RGBA')
    left = logo.crop((0, TOP, CENTRE_X, BOTTOM))
    face = Image.new('RGBA', (2 * CENTRE_X, BOTTOM - TOP), (0, 0, 0, 0))
    face.alpha_composite(left, (0, 0))
    face.alpha_composite(ImageOps.mirror(left), (CENTRE_X, 0))
    return face.crop(face.getbbox())


def source(size=1024, pad=PAD):
    art = head()
    scale = size * (1 - 2 * pad) / max(art.size)
    art = art.resize((round(art.width * scale), round(art.height * scale)), Image.LANCZOS)
    tile = Image.new('RGBA', (size, size), NAVY)
    tile.alpha_composite(art, ((size - art.width) // 2, (size - art.height) // 2))
    return tile


def rounded(img, radius=0.18):
    mask = Image.new('L', (img.width * 4, img.height * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, mask.width - 1, mask.height - 1), round(mask.width * radius), fill=255)
    out = img.copy()
    out.putalpha(mask.resize(img.size, Image.LANCZOS))
    return out


# Favicon sizes: (margin, colour boost, sharpening, corner radius). The small ones get a bigger head and a
# little more colour and edge so the face still reads at 16 px.
FAVICON = {16: (0.02, 1.3, 1.5, 0.12), 32: (0.04, 1.15, 1.2, 0.16), 48: (PAD, 1.0, 1.0, 0.18)}


def favicon_frame(size):
    pad, colour, sharp, radius = FAVICON[size]
    img = source(1024, pad).resize((size, size), Image.LANCZOS)
    img = ImageEnhance.Sharpness(ImageEnhance.Color(img).enhance(colour)).enhance(sharp)
    return rounded(img, radius)


def main():
    src = source()
    (ROOT / 'icons').mkdir(exist_ok=True)
    src.convert('RGB').save(ROOT / 'icons/icon-1024.png', optimize=True)
    src.convert('RGB').resize((180, 180), Image.LANCZOS).save(ROOT / 'apple-touch-icon.png', optimize=True)
    sizes = [16, 32, 48]
    frames = [favicon_frame(s) for s in sizes]
    frames[-1].save(ROOT / 'favicon.ico', format='ICO', sizes=[(s, s) for s in sizes], append_images=frames[:-1])
    buf = io.BytesIO()
    # Browsers that take the SVG use it for the 16 px tab icon too: the bigger, slightly brighter head of the
    # small favicons, which still looks right large.
    svg_art = ImageEnhance.Color(source(1024, 0.03).convert('RGB')).enhance(1.15)
    svg_art.resize((256, 256), Image.LANCZOS).quantize(128).save(buf, 'PNG', optimize=True)
    data = base64.b64encode(buf.getvalue()).decode('ascii')
    (ROOT / 'icons/favicon.svg').write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="256" height="256" viewBox="0 0 256 256">'
        '<title>Threat Tiger</title><clipPath id="r"><rect width="256" height="256" rx="46"/></clipPath>'
        f'<image width="256" height="256" clip-path="url(#r)" xlink:href="data:image/png;base64,{data}"/></svg>\n',
        encoding='ascii')


if __name__ == '__main__':
    main()
