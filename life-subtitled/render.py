#!/usr/bin/env python3
"""Render a story as an Instagram carousel (4:5) and a silent Reel (9:16).

Usage: python3 render.py stories/until-four [carousel|reel]   (default: both)
Needs: Pillow, NumPy, ffmpeg, and the Inter Display font (set FONT to override its path).
"""
import json, os, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = os.environ.get('FONT', '/usr/share/fonts/opentype/inter/InterDisplay-Medium.otf')
YELLOW, WHITE, BLACK = (250, 218, 94), (232, 228, 218), (12, 11, 10)
W, FPS, SIZE, LEAD = 1080, 24, 53, 70
CARO_H = 1350                      # 4:5 slide
REEL_H, PIC_H, PIC_Y = 1920, 1500, 180   # Reel: tall picture between black bars, clear of Instagram's buttons
ZOOM = 0.05                        # slow push-in over each shot
SECOND_LINE = 1.0                  # a reply appears this long after the first line
FADE, FIN = 0.9, 2.2

def crop(photo, cx, h):
    w0, h0 = photo.size
    cw = h0 * W / h
    x = min(max(cx * w0 - cw / 2, 0), w0 - cw)
    return x, cw

def grade(im):
    w, h = im.size
    a = np.asarray(im).astype(np.float32) / 255
    l = (a @ np.array([.299, .587, .114], np.float32))[..., None]
    a = l + (a - l) * .80                                                   # calmer colour
    a += (1 - l) ** 2 * np.array([-.012, .010, .018], np.float32)           # cool shadows
    a += l ** 2 * np.array([.030, .008, -.045], np.float32)                 # warm highlights
    a = np.clip(a, 0, 1)
    a += .10 * (a * a * (3 - 2 * a) - a)                                    # gentle contrast
    a = .045 + a * .90                                                      # faded blacks, soft whites
    y, x = np.mgrid[-1:1:h * 1j, -1:1:w * 1j].astype(np.float32)
    a *= (1 - .16 * np.clip((x * x + y * y) / 2, 0, 1) ** 1.3)[..., None]   # vignette
    a *= (1 - .32 * np.clip((y - .35) / .5, 0, 1))[..., None]               # darken behind subtitles
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))

def grain_plate(h, seed):
    g = np.random.default_rng(seed).normal(0, 1, (h, W)).astype(np.float32)
    g += .45 * (np.roll(g, 1, 0) + np.roll(g, 1, 1))                        # slightly clumped, like film
    return (g / g.std() * .024 * 255).round().astype(np.int16)[..., None]

def add_grain(im, plate):
    return Image.fromarray(np.clip(np.asarray(im).astype(np.int16) + plate, 0, 255).astype(np.uint8))

def text_layer(size, lines, bottom, show):
    """Subtitle block as an RGBA layer; positions never move as lines appear."""
    font = ImageFont.truetype(FONT, SIZE)
    y0 = bottom - LEAD * (len(lines) - 1)
    lines = list(enumerate(lines))[:show]
    sh = Image.new('L', size, 0)
    d = ImageDraw.Draw(sh)
    for k, s in lines:
        if font.getlength(s) > W - 100: raise SystemExit(f'Line too long for the frame: {s}')
        d.text((W / 2, y0 + k * LEAD + 2), s, font=font, fill=255, anchor='mm', stroke_width=3)
    sh = sh.filter(ImageFilter.GaussianBlur(5)).point(lambda v: int(v * .85))
    out = Image.merge('RGBA', [Image.new('L', size, 0)] * 3 + [sh])
    ink = Image.new('RGBA', size, YELLOW + (0,))
    d = ImageDraw.Draw(ink)
    for k, s in lines: d.text((W / 2, y0 + k * LEAD), s, font=font, fill=YELLOW + (255,), anchor='mm')
    return Image.alpha_composite(out, ink)

def fin_card(h, title):
    im = Image.new('RGB', (W, h), BLACK)
    d = ImageDraw.Draw(im)
    d.text((W / 2, h / 2 - 30), 'fin.', font=ImageFont.truetype(FONT, 92), fill=YELLOW, anchor='mm')
    d.text((W / 2, h / 2 + 62), title, font=ImageFont.truetype(FONT, 38), fill=WHITE, anchor='mm')
    return im

def slide(job):
    root, n, f = job
    p = Image.open(root / 'photos' / f"{f['photo']}.jpg").convert('RGB')
    x, cw = crop(p, f['cx'], CARO_H)
    im = grade(p.resize((W, CARO_H), Image.LANCZOS, box=(x, 0, x + cw, p.height)))
    im = add_grain(im, grain_plate(CARO_H, n))
    t = text_layer(im.size, f['lines'], 1215, len(f['lines']))
    im = Image.alpha_composite(im.convert('RGBA'), t).convert('RGB')
    im.save(root / 'carousel' / f'{n:02d}.jpg', quality=94, subsampling=0)

ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-maxrate', '6M', '-bufsize', '9M', '-threads', '2',
       '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
       '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']

def shot(job):
    root, tmp, n, f, title = job
    out = tmp / f'{n:02d}.mp4'
    ff = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{REEL_H}',
                           '-r', str(FPS), '-i', '-', *ENC, str(out)], stdin=subprocess.PIPE)
    if f is None:                                                           # end card, fading in
        card = np.asarray(fin_card(REEL_H, title)).astype(np.float32)
        base = np.array(BLACK, np.float32)
        for i in range(round(FIN * FPS)):
            k = min(1, i / (.5 * FPS))
            ff.stdin.write((base + (card - base) * k).astype(np.uint8).tobytes())
    else:
        p = Image.open(root / 'photos' / f"{f['photo']}.jpg").convert('RGB')
        x, cw = crop(p, f['cx'], PIC_H)
        big = grade(p.resize((round(W * 1.06), round(PIC_H * 1.06)), Image.LANCZOS, box=(x, 0, x + cw, p.height)))
        # new grain every second frame: still alive, but survives Instagram's compression better
        plates = [grain_plate(PIC_H, 100 * n + i) for i in range(12)]
        texts = [text_layer((W, PIC_H), f['lines'], 1330, k + 1) for k in range(len(f['lines']))]
        total = round(f['seconds'] * FPS)
        fade = round(FADE * FPS) if f.get('last') else 0
        spoken = f['lines'][0].startswith('–')                              # only dialogue is staggered
        for i in range(total):
            z = 1 + ZOOM * i / total
            bw, bh = big.width / z, big.height / z
            bx, by = (big.width - bw) / 2, (big.height - bh) / 2
            im = add_grain(big.resize((W, PIC_H), Image.BICUBIC, box=(bx, by, bx + bw, by + bh)), plates[i // 2 * 5 % 12])
            k = len(texts) - 1 if not spoken or i >= SECOND_LINE * FPS else 0
            im = Image.alpha_composite(im.convert('RGBA'), texts[k]).convert('RGB')
            fr = Image.new('RGB', (W, REEL_H), BLACK)
            fr.paste(im, (0, PIC_Y))
            if fade and i >= total - fade:
                fr = Image.blend(fr, Image.new('RGB', fr.size, BLACK), (i - total + fade + 1) / fade)
            ff.stdin.write(fr.tobytes())
    ff.stdin.close()
    if ff.wait(): raise SystemExit(f'ffmpeg failed on shot {n}')
    return out

def main():
    root = Path(sys.argv[1])
    what = sys.argv[2] if len(sys.argv) > 2 else 'both'
    story = json.loads((root / 'story.json').read_text())
    frames = story['frames']
    with ProcessPoolExecutor(4) as pool:
        if what in ('both', 'carousel'):
            (root / 'carousel').mkdir(exist_ok=True)
            list(pool.map(slide, [(root, n, f) for n, f in enumerate(frames, 1)]))
            fin_card(CARO_H, story['title']).save(root / 'carousel' / f'{len(frames) + 1:02d}.jpg', quality=94, subsampling=0)
        if what in ('both', 'reel'):
            frames[-1]['last'] = True
            with tempfile.TemporaryDirectory() as t:
                t = Path(t)
                clips = list(pool.map(shot, [(root, t, n, f, story['title']) for n, f in enumerate(frames + [None], 1)]))
                (t / 'list.txt').write_text(''.join(f"file '{c}'\n" for c in clips))
                # a silent audio track is included because some upload tools reject video without one
                subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', t / 'list.txt',
                                '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
                                '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart', root / 'reel.mp4'], check=True)

if __name__ == '__main__':
    main()
