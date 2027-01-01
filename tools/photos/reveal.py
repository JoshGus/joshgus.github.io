#!/usr/bin/env python3
"""
Check whether a picture was copied from the site's extra-large version.
Compares it with the original, which has no watermark, and looks for the mark.

Works on copies that were cropped, shrunk, re-saved or screenshotted. It won't
find the mark in a copy that was rotated, mirrored or heavily edited.

Install: pip install Pillow numpy
Usage: python reveal.py copy.jpg original.jpg [revealed.png]

A score above 0.1 means the mark is there. Unmarked pictures score about 0.
"""

import sys

import numpy as np
from PIL import Image, ImageFilter, ImageOps

from resize import VERSIONS, to_srgb, watermark

SIDE = dict((f, s) for f, s, _ in VERSIONS)["xl"]


def load(path):
    im = Image.open(path)
    icc, exif = im.info.get("icc_profile"), im.getexif()
    return to_srgb(ImageOps.exif_transpose(im), icc, exif)


def grey(im):
    return np.asarray(im.convert("L"), dtype=np.float32)


def scaled(im, k):
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.Resampling.LANCZOS)


def find(part, whole):
    """Best position of part inside whole, and how well it matches (1 is perfect)."""
    h, w = part.shape
    H, W = whole.shape
    if h > H or w > W:
        return -1, 0, 0
    p = part - part.mean()
    fft = np.fft.rfft2(whole - whole.mean())
    hit = np.fft.irfft2(fft * np.conj(np.fft.rfft2(p, whole.shape)), whole.shape)[:H - h + 1, :W - w + 1]
    def window(a):       # sum of every part-sized window
        c = np.pad(a.astype(np.float64), ((1, 0), (1, 0))).cumsum(0).cumsum(1)
        return c[h:, w:] - c[:-h, w:] - c[h:, :-w] + c[:-h, :-w]
    z = whole - whole.mean()
    var = window(z * z) - window(z) ** 2 / (h * w)
    score = hit / np.sqrt(np.maximum(var, 1e-3 * h * w) * max((p * p).sum(), 1e-3))
    y, x = np.unravel_index(score.argmax(), score.shape)
    return float(score[y, x]), int(y), int(x)


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    copy, clean = load(sys.argv[1]), load(sys.argv[2])
    clean = scaled(clean, min(1, SIDE / max(clean.size)))

    # How big is the copy next to the extra-large version? Try sizes on small versions.
    small = 700 / max(clean.size)
    whole = grey(scaled(clean, small))
    top = min(clean.width / copy.width, clean.height / copy.height)      # copy is the whole photo
    def score(k):
        part = scaled(copy, k * small)
        return find(grey(part), whole)[0] if min(part.size) >= 24 else -1
    sizes = [top * r for r in np.geomspace(1, .08, 70)] + [1.0]
    best = max((k for k in sizes if k <= top * 1.0001), key=score)
    for spread in (.03, .01, .003):
        best = max((min(top, best * r) for r in np.linspace(1 - spread, 1 + spread, 9)), key=score)

    # Then line it up exactly at full size
    tries = []
    for k in {min(top, best * r) for r in np.linspace(.997, 1.003, 7)} | ({1.0} if abs(best - 1) < .02 else set()):
        part = scaled(copy, k)
        part = part.crop((0, 0, min(part.width, clean.width), min(part.height, clean.height)))
        tries.append((*find(grey(part), grey(clean)), part))
    match, y, x, part = max(tries, key=lambda t: t[0])
    print(f"same photo: {'yes' if match > .9 else 'not sure'} (match {match:.3f})")

    box = (x, y, x + part.width, y + part.height)
    plain = clean.crop(box)
    def fine(a):         # drop broad brightness changes, keep detail the size of the letters
        im = Image.fromarray(np.clip(a * 8 + 128, 0, 255).astype(np.uint8))
        return grey(im.filter(ImageFilter.GaussianBlur(3))) - grey(im.filter(ImageFilter.GaussianBlur(60)))
    found = fine(grey(part) - grey(plain))
    mark = fine(grey(watermark(clean).crop(box)) - grey(plain))
    got = float((found * mark).sum() / np.sqrt((found ** 2).sum() * (mark ** 2).sum() + 1e-6))
    print(f"watermark: {'FOUND' if got > .1 else 'not found'} (score {got:.2f})")
    if len(sys.argv) > 3:
        Image.fromarray(np.clip(found * 3 + 128, 0, 255).astype(np.uint8)).save(sys.argv[3])


if __name__ == "__main__":
    main()
