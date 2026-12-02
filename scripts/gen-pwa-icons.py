#!/usr/bin/env python3
"""Membuat ikon PWA dari maskot (scripts/assets/maskot-src.png) di atas gradien.
Hasil: public/icons/*.png (statis, wajib PNG oleh Android/iOS) + icon-animated.svg (gradien beranimasi, untuk favicon tab).
Jalankan: python3 scripts/gen-pwa-icons.py   (butuh Pillow)"""
import base64, io, os
from PIL import Image, ImageDraw, ImageFilter, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'icons')
STOPS = [(0.0, (30, 58, 138)), (0.5, (14, 165, 233)), (1.0, (45, 212, 191))]  # biru tua -> cyan -> toska

def cutout():
    im = Image.open(os.path.join(ROOT, 'scripts/assets/maskot-src.png')).convert('RGB')
    w, h = im.size; m = 6
    im = im.crop((m, m, w - m, h - m))                       # buang bingkai kartu tangkapan layar
    bg = Image.new('L', im.size, 0)
    px = im.load(); flood = im.copy()
    edge = [(x, 0) for x in range(im.width)] + [(x, im.height - 1) for x in range(im.width)] + [(0, y) for y in range(im.height)] + [(im.width - 1, y) for y in range(im.height)]
    for seed in edge:                                         # semua piksel tepi yang terang = latar (termasuk celah di antara kaki)
        if flood.getpixel(seed) != (255, 0, 255) and min(flood.getpixel(seed)) > 215:
            ImageDraw.floodfill(flood, seed, (255, 0, 255), thresh=34)
    fp = flood.load(); a = Image.new('L', im.size, 255); ap = a.load()
    for y in range(im.height):
        for x in range(im.width):
            if fp[x, y] == (255, 0, 255): ap[x, y] = 0
    a = a.filter(ImageFilter.MedianFilter(3))
    a = ImageChops.multiply(a, a.filter(ImageFilter.MinFilter(3)))   # kikis halo terang di tepi
    a = a.filter(ImageFilter.GaussianBlur(0.7))
    out = im.convert('RGBA'); out.putalpha(a)
    return out.crop(out.getbbox())

def gradient(size, phase=0.0):
    g = Image.new('RGB', (size, size)); p = g.load()
    for y in range(size):
        for x in range(size):
            t = ((x + y) / (2 * (size - 1)) + phase) % 1.0
            for (t0, c0), (t1, c1) in zip(STOPS, STOPS[1:]):
                if t0 <= t <= t1:
                    k = (t - t0) / (t1 - t0); p[x, y] = tuple(int(c0[i] + (c1[i] - c0[i]) * k) for i in range(3)); break
    return g

def compose(size, mascot, height_ratio, rounded):
    S = size * 2                                              # supersampling
    base = gradient(S).convert('RGBA')
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(glow)
    d.ellipse((S * .12, S * .12, S * .88, S * .88), fill=(255, 255, 255, 70)); base.alpha_composite(glow.filter(ImageFilter.GaussianBlur(S * .08)))
    mh = int(S * height_ratio); mw = int(mascot.width * mh / mascot.height)
    mm = mascot.resize((mw, mh), Image.LANCZOS)
    sh = Image.new('RGBA', (S, S), (0, 0, 0, 0)); sh.paste((8, 25, 70, 120), ((S - mw) // 2 + int(S * .01), (S - mh) // 2 + int(S * .02)), mm.split()[3])
    base.alpha_composite(sh.filter(ImageFilter.GaussianBlur(S * .012)))
    base.alpha_composite(mm, ((S - mw) // 2, (S - mh) // 2))
    if rounded:
        mask = Image.new('L', (S, S), 0); ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * .22), fill=255); base.putalpha(mask)
    return base.resize((size, size), Image.LANCZOS)

def badge(size, mascot):                                      # ikon notifikasi: siluet putih di atas transparan
    m = mascot.resize((int(mascot.width * size * .9 / mascot.height), int(size * .9)), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0)); sil = Image.new('RGBA', m.size, (255, 255, 255, 255)); sil.putalpha(m.split()[3])
    out.alpha_composite(sil, ((size - m.width) // 2, (size - m.height) // 2)); return out

def animated_svg(mascot):
    buf = io.BytesIO(); m = mascot.copy(); m.thumbnail((220, 220), Image.LANCZOS); m.save(buf, 'PNG', optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode(); mw, mh = m.size; h = 352; w = mw * h / mh
    stops = ''.join(f'<stop offset="{o}" stop-color="rgb{c}"/>' for o, c in STOPS) + f'<stop offset="1" stop-color="rgb{STOPS[0][1]}"/>'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 512 512" width="512" height="512">
<defs><linearGradient id="g" x1="0" y1="0" x2="2" y2="0" gradientUnits="objectBoundingBox" spreadMethod="repeat">{stops.replace('offset="0.5"','offset="0.33"').replace('offset="1.0"','offset="0.66"')}
<animateTransform attributeName="gradientTransform" type="translate" from="0 0" to="-1 0" dur="6s" repeatCount="indefinite"/></linearGradient>
<clipPath id="r"><rect width="512" height="512" rx="112"/></clipPath>
<radialGradient id="o" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
<g clip-path="url(#r)"><rect width="512" height="512" fill="url(#g)"/><circle cx="256" cy="256" r="210" fill="url(#o)"/>
<image href="data:image/png;base64,{b64}" xlink:href="data:image/png;base64,{b64}" x="{(512 - w) / 2:.1f}" y="{(512 - h) / 2:.1f}" width="{w:.1f}" height="{h}"/></g></svg>'''

if __name__ == '__main__':
    mc = cutout()
    for n, s in (('icon-192', 192), ('icon-512', 512)): compose(s, mc, .72, True).save(f'{OUT}/{n}.png', optimize=True)
    for n, s in (('icon-maskable-192', 192), ('icon-maskable-512', 512)): compose(s, mc, .58, False).save(f'{OUT}/{n}.png', optimize=True)  # aman dalam lingkaran 80%
    compose(180, mc, .62, False).save(f'{OUT}/apple-touch-icon.png', optimize=True)
    compose(32, mc, .86, True).save(f'{OUT}/favicon-32.png', optimize=True)
    badge(72, mc).save(f'{OUT}/badge-72.png', optimize=True)
    open(f'{OUT}/icon-animated.svg', 'w').write(animated_svg(mc))
    print('ok')
