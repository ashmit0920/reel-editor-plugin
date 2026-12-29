#!/usr/bin/env python3
"""Make the web version's photos: plain 4:5 crops, plus the landing shot before and after grading.
Usage, from life-subtitled/: python3 web/build_photos.py stories/until-four"""
import json, sys
from pathlib import Path
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import render as r
root, out = Path(sys.argv[1]), Path(__file__).parent / 'photos'
frames = json.loads((root / 'story.json').read_text())['frames']
for n, f in enumerate(frames, 1):
    p = Image.open(root / 'photos' / f"{f['photo']}.jpg").convert('RGB')
    x, cw = r.crop(p, f['cx'], r.CARO_H)
    p.resize((r.W, r.CARO_H), Image.LANCZOS, box=(x, 0, x + cw, p.height)).save(out / f'{n}.jpg', quality=82, progressive=True)
hero = Image.open(root / 'photos' / f"{frames[3]['photo']}.jpg").convert('RGB')
tall = hero.crop((int(.375 * 2400 - 500), 0, int(.375 * 2400 + 500), 1600)).resize((900, 1440), Image.LANCZOS)
wide = hero.resize((1800, 1200), Image.LANCZOS)
for name, im in (('tall', tall), ('wide', wide)):
    im.save(out / f'hero-{name}-before.jpg', quality=74, progressive=True)
    r.grade(im).save(out / f'hero-{name}.jpg', quality=76, progressive=True)
