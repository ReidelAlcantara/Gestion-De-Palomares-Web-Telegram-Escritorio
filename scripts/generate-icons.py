#!/usr/bin/env python3
"""
Genera TODOS los recursos de icono desde assets/icon-v5.png (base limpia):
- Android: ic_launcher legacy (rounded+circle), adaptive foreground, color bg, splash port/land
- PWA: icon-192/512, maskable, apple-touch, favicons, favicon.ico
"""
from PIL import Image, ImageDraw, ImageFilter
import collections
import os

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

SRC = os.path.join(root, 'resources', 'icon.png')
RES = os.path.join(root, 'android', 'app', 'src', 'main', 'res')
PUB = os.path.join(root, 'public', 'icons')
PUBROOT = os.path.join(root, 'public')

img = Image.open(SRC).convert('RGBA')
W, H = img.size
print(f"Base: {W}x{H}")

# Color de fondo: muestrear bordes
edge_pixels = []
for x in range(0, W, 8):
    edge_pixels.append(img.getpixel((x, 3))[:3])
    edge_pixels.append(img.getpixel((x, H - 4))[:3])
for y in range(0, H, 8):
    edge_pixels.append(img.getpixel((3, y))[:3])
    edge_pixels.append(img.getpixel((W - 4, y))[:3])
bg_rgb = collections.Counter(edge_pixels).most_common(1)[0][0]
uniformity = collections.Counter(edge_pixels).most_common(1)[0][1] / len(edge_pixels)
BG = bg_rgb
print(f"Color de fondo: {BG} (uniformidad {uniformity*100:.0f}%)")

DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

def rounded(im, radius_pct=0.20):
    s = im.size[0]
    mask = Image.new('L', (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s, s], radius=int(s * radius_pct), fill=255)
    out = im.copy()
    out.putalpha(mask)
    return out

def circle_mask(im):
    s = im.size[0]
    mask = Image.new('L', (s, s), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, s, s], fill=255)
    out = im.copy()
    out.putalpha(mask)
    return out

count = 0

# ---------- Android legacy launcher ----------
for name, fn in [('ic_launcher', rounded), ('ic_launcher_round', circle_mask)]:
    for dpi, mult in DENSITIES.items():
        size = int(48 * mult)
        fn(img).resize((size, size), Image.LANCZOS).save(f'{RES}/mipmap-{dpi}/{name}.png')
        count += 1

# ---------- Android adaptive foreground (canvas 108dp, contenido 82%) ----------
for dpi, mult in DENSITIES.items():
    canvas_size = int(108 * mult)
    canvas = Image.new('RGBA', (canvas_size, canvas_size), BG + (255,))
    csize = int(canvas_size * 0.82)
    content = img.resize((csize, csize), Image.LANCZOS)
    off = (canvas_size - csize) // 2
    canvas.paste(content, (off, off))
    canvas.save(f'{RES}/mipmap-{dpi}/ic_launcher_foreground.png')
    count += 1

# ---------- color de fondo adaptive ----------
with open(f'{RES}/values/ic_launcher_background.xml', 'w') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n')
    f.write(f'    <color name="ic_launcher_background">#{BG[0]:02X}{BG[1]:02X}{BG[2]:02X}</color>\n')
    f.write('</resources>\n')

# ---------- Splash: sujeto extraído con máscara difuminada ----------
rgb = img.convert('RGB')
mask = Image.new('L', (W, H), 0)
mp, ip = mask.load(), rgb.load()
for y in range(H):
    for x in range(W):
        px = ip[x, y]
        dist = sum(abs(px[i] - BG[i]) for i in range(3)) / 3
        mp[x, y] = int(min(255, max(0, (dist - 8) * 255 / 37)))
mask = mask.filter(ImageFilter.GaussianBlur(6))
subject = rgb.convert('RGBA')
subject.putalpha(mask)
bbox = mask.getbbox()
if bbox:
    margin = 24
    bbox = (max(0, bbox[0] - margin), max(0, bbox[1] - margin),
            min(W, bbox[2] + margin), min(H, bbox[3] + margin))
    subject = subject.crop(bbox)
print(f"Sujeto splash: {subject.size}")

PORT = {'mdpi': (320, 480), 'hdpi': (480, 800), 'xhdpi': (720, 1280),
        'xxhdpi': (960, 1600), 'xxxhdpi': (1280, 1920)}
LAND = {'mdpi': (480, 320), 'hdpi': (800, 480), 'xhdpi': (1280, 720),
        'xxhdpi': (1600, 960), 'xxxhdpi': (1920, 1280)}

def make_splash(size):
    w, h = size
    canvas = Image.new('RGBA', (w, h), BG + (255,))
    target = int(min(w, h) * 0.46)
    content = subject.resize((target, target), Image.LANCZOS)
    canvas.paste(content, ((w - target) // 2, (h - target) // 2), content)
    return canvas

for dpi in DENSITIES:
    make_splash(PORT[dpi]).save(f'{RES}/drawable-port-{dpi}/splash.png')
    make_splash(LAND[dpi]).save(f'{RES}/drawable-land-{dpi}/splash.png')
    count += 2
make_splash((480, 320)).save(f'{RES}/drawable/splash.png')
count += 1

# ---------- PWA ----------
img_rgb = rgb
img_rgb.resize((192, 192), Image.LANCZOS).save(f'{PUB}/icon-192.png')
img_rgb.resize((512, 512), Image.LANCZOS).save(f'{PUB}/icon-512.png')
img_rgb.resize((180, 180), Image.LANCZOS).save(f'{PUB}/apple-touch-icon.png')
count += 3

canvas = Image.new('RGB', (512, 512), BG)
csize = int(512 * 0.78)
content = img_rgb.resize((csize, csize), Image.LANCZOS)
off = (512 - csize) // 2
canvas.paste(content, (off, off))
canvas.save(f'{PUB}/maskable-512.png')
count += 1

img_rgb.resize((16, 16), Image.LANCZOS).save(f'{PUB}/favicon-16.png')
img_rgb.resize((32, 32), Image.LANCZOS).save(f'{PUB}/favicon-32.png')
img_rgb.resize((48, 48), Image.LANCZOS).save(
    f'{PUBROOT}/favicon.ico', format='ICO', sizes=[(16, 16), (32, 32), (48, 48)])
count += 3

print(f"OK: {count} recursos generados desde icon-v5. BG=#{BG[0]:02X}{BG[1]:02X}{BG[2]:02X}")
