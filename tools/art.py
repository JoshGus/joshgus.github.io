#!/usr/bin/env python3
"""
Get artwork ready for art.html.

Put photos or scans in art-original/ (not in the repo), then run:

  .venv/bin/python tools/art.py

Each file becomes three JPEGs in assets/art/, for the homepage, the wall and the
opened view, with location and camera data removed. New pieces are added to the
end of data/art.json with a title taken from the file name. Fill in the rest there
by hand: title, kind (Drawing, Painting, Code), medium, year, note. The order in
that file is the order on the page. Running this again never changes that text.
"""

import json, re, subprocess, sys, tempfile
from pathlib import Path

from PIL import Image, ImageOps

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent / "photos"))
from resize import check, make, to_srgb

ROOT = Path(__file__).resolve().parents[1]
SRC, OUT, DATA = ROOT / "art-original", ROOT / "assets/art", ROOT / "data/art.json"
SIZES = [("-xs", 400, 78), ("-sm", 1000, 80), ("", 2200, 82)]     # suffix, long side, quality
TYPES = {".jpg", ".jpeg", ".png", ".heic", ".tif", ".tiff", ".webp"}


def load(path):
    if path.suffix.lower() == ".heic":          # iPhone photos: macOS converts them
        with tempfile.TemporaryDirectory() as d:
            jpg = Path(d) / "a.jpg"
            subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "100",
                            str(path), "--out", str(jpg)], check=True, capture_output=True)
            return load(jpg)
    im = Image.open(path)
    icc, exif = im.info.get("icc_profile"), im.getexif()
    im = ImageOps.exif_transpose(im)
    if im.mode in ("RGBA", "LA", "P"):          # put transparent work on white paper
        im = im.convert("RGBA")
        paper = Image.new("RGB", im.size, "white")
        paper.paste(im, mask=im.getchannel("A"))
        im = paper
    return to_srgb(im.convert("RGB") if im.mode not in ("RGB", "L", "CMYK") else im, icc, exif)


def main():
    pieces = json.loads(DATA.read_text(encoding="utf-8")) if DATA.exists() else []
    by_id = {p["id"]: p for p in pieces}
    OUT.mkdir(parents=True, exist_ok=True)
    seen = {}
    for f in sorted(SRC.glob("*")):
        if f.suffix.lower() not in TYPES:
            continue
        pid = re.sub(r"[^a-z0-9]+", "-", f.stem.lower()).strip("-")
        if pid in seen:
            sys.exit(f"{f.name} and {seen[pid]} would share the name {pid}. Rename one.")
        seen[pid] = f.name
        im = load(f)
        for suffix, side, quality in SIZES:
            data = make(im, side, quality)
            size = check(data, side)
            (OUT / f"{pid}{suffix}.jpg").write_bytes(data)
        piece = by_id.get(pid)
        if piece is None:
            piece = {"id": pid, "title": f.stem.replace("-", " ").replace("_", " ").strip().capitalize(), "kind": "Drawing"}
            pieces.append(piece)
            print(f"added {pid}, fill in its details in data/art.json")
        piece["w"], piece["h"] = size
        piece["color"] = "#%02x%02x%02x" % im.resize((1, 1), Image.Resampling.BOX).getpixel((0, 0))
    DATA.write_text("[\n" + ",\n".join("  " + json.dumps(p, ensure_ascii=False) for p in pieces) + "\n]\n", encoding="utf-8")

    listed = {p["id"] for p in pieces}
    for p in pieces:
        if not (OUT / f"{p['id']}.jpg").exists():
            print(f"[problem] {p['id']} is in data/art.json but has no picture")
    for f in OUT.glob("*.jpg"):
        if re.sub(r"-(xs|sm)$", "", f.stem) not in listed:
            print(f"[problem] {f.name} isn't in data/art.json")
    stand_ins = [p["id"] for p in pieces if p.get("standIn")]
    if stand_ins:
        print("stand-ins to remove before publishing:", ", ".join(stand_ins))
    print(f"{len(pieces)} pieces, {sum(f.stat().st_size for f in OUT.glob('*.jpg')) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
