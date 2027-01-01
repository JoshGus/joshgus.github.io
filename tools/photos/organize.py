#!/usr/bin/env python3
"""
Get the photo list ready for the gallery. Run it after patch_exif.py, or after
labels change. It rewrites data/photos-web.json and can be run again safely.

  season   worked out from the date taken. Photos without a date get none.
  ratio    the photo's real shape, so the gallery never crops it.
  stack    photos from one burst share a stack id, which is the id of the photo
           shown on top (the sharpest one).
  subject, species, scientific_name, confidence, tags, title
           from data/labels.json, which the model writes (see label.py), with
           data/label-fixes.json on top. Fixes are Josh's and always win.

Needs data/photos.json for the image fingerprints, and the web copies in
workers/photos/public. Both are local.

Install: pip install Pillow numpy
Usage: python tools/photos/organize.py
"""

import json
from datetime import datetime
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
WEB, FULL = ROOT / "data/photos-web.json", ROOT / "data/photos.json"
LABELS, FIXES = ROOT / "data/labels.json", ROOT / "data/label-fixes.json"
COPIES = ROOT / "workers/photos/public"
# (seconds since the last photo, how alike they must look). Shots a moment apart can
# differ as the subject moves. Shots a minute apart must be nearly the same picture.
ALIKE = [(5, .87), (30, .90), (120, .93)]
FIRST = .85              # and never drift this far from the first photo of the stack
LABEL_FIELDS = ("subject", "species", "scientific_name", "confidence", "tags", "title", "favorite")
# From the old model, and dropped so none of its guesses show through
OLD_FIELDS = ("category", "animal", "location", "aspect", "stack", "tag_scores", "age_sex", "behavior", "field_marks",
              "bird_confidence", "species_confidence", "subject", "species", "scientific_name", "confidence", "tags", "favorite")


def read(path, empty):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else empty


def season(date):
    return ("winter", "spring", "summer", "fall")[int(date[5:7]) % 12 // 3] if date else ""


def copy(photo, size):
    return Image.open(COPIES / size / (photo["id"].split("/")[-1] + ".jpg"))


def quality(photo):
    """How good a cover the photo would make: a big, sharp animal beats a small or soft one.
    Without an animal, the sharpest part of the photo counts."""
    im = copy(photo, "large").convert("L")
    box = photo.get("box")
    size = 1
    if box:
        size = ((box[2] - box[0]) * (box[3] - box[1])) ** .5
        im = im.crop((int(box[0] * im.width), int(box[1] * im.height), int(box[2] * im.width) + 1, int(box[3] * im.height) + 1))
    im.thumbnail((700, 700))
    if min(im.size) < 24:
        return 0
    grey = np.asarray(im.filter(ImageFilter.GaussianBlur(1)), dtype=np.float32)
    edges = np.abs(4 * grey[1:-1, 1:-1] - grey[:-2, 1:-1] - grey[2:, 1:-1] - grey[1:-1, :-2] - grey[1:-1, 2:])
    # Divided by contrast, so a bright photo doesn't win just for being bright
    return float(np.percentile(edges, 95) / (grey.std() + 8)) * min(size, .6)


def stacks(photos):
    look = {p["id"]: np.array(p["clip_embedding"], np.float32) for p in read(FULL, []) if p.get("clip_embedding")}
    look = {k: v / np.linalg.norm(v) for k, v in look.items()}
    dated = sorted((p for p in photos if p.get("date_taken") and p["id"] in look), key=lambda p: (p["date_taken"], p["id"]))
    groups = []
    for p in dated:
        at = datetime.fromisoformat(p["date_taken"]).timestamp()
        if groups:
            last, first, then = groups[-1][-1], groups[-1][0], groups[-1][0]["_end"]
            need = next((s for gap, s in ALIKE if at - then <= gap), None)
            if need and look[p["id"]] @ look[last["id"]] >= need and look[p["id"]] @ look[first["id"]] >= FIRST:
                groups[-1].append(p)
                first["_end"] = at
                continue
        p["_end"] = at
        groups.append([p])
    for g in groups:
        g[0].pop("_end")
        if len(g) > 1:
            top = max(g, key=quality)["id"]
            for p in g:
                p["stack"] = top
    return groups


def main():
    photos = read(WEB, [])
    labels, fixes = read(LABELS, {}), read(FIXES, {})
    for p in photos:
        for f in OLD_FIELDS if labels else ("stack",):
            p.pop(f, None)
        p["season"] = season(p.get("date_taken"))
        w, h = copy(p, "thumb").size
        p["ratio"] = round(w / h, 3)
        name = p["id"].split("/")[-1]
        for source in (labels, fixes):
            p.update({k: v for k, v in source.get(name, {}).items() if k in LABEL_FIELDS})
        p["box"] = labels.get(name, {}).get("box")
    groups = stacks(photos)
    for p in photos:
        p.pop("box")
    WEB.write_text("[\n" + ",\n".join(json.dumps(p, ensure_ascii=False, separators=(",", ":")) for p in photos) + "\n]\n", encoding="utf-8")
    many = [g for g in groups if len(g) > 1]
    print(f"{len(photos)} photos, {len(photos) - sum(len(g) - 1 for g in many)} tiles, {len(many)} stacks, largest {max(map(len, many))}")
    print(f"labels from the model {len(labels)}, fixes {len(fixes)}")


if __name__ == "__main__":
    main()
