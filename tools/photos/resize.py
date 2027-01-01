#!/usr/bin/env python3
"""
Make the web copies of each photo, with location and camera data removed.
Reads originals, writes JPEGs. Uploads nothing and never changes an original.

  web/thumb/<id>.jpg   400px, small tiles               (served by the Worker)
  web/medium/<id>.jpg  1200px, sharp screens and phones (served by the Worker)
  web/large/<id>.jpg   2560px, expanded view            (served by the Worker)
  xl/<id>.jpg          4096px, extra-large, watermarked (served by the PC)

The web folder also gets index.json, which tells the site which photos are there
and how wide each version is, and _headers, which Cloudflare reads for caching
and cross-site access. That folder is everything the Worker serves.

Sizes are the long side. A photo is never enlarged, and one that is no bigger
than 2560px gets no xl copy because it would only repeat the large one.

Install: pip install Pillow
Usage:
  python resize.py --base path/to/photo-hosting --src originals/website
  python resize.py --base ... --src ... --check     # only re-check finished files

website-photos.csv in the base folder links an original to its gallery id. A
photo that isn't listed there is named from its file name plus a short hash.
Finished photos are recorded in manifest.json and skipped the next time.
"""

import argparse, csv, hashlib, io, json, os, re, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageChops, ImageCms, ImageDraw, ImageFilter, ImageFont, ImageOps

VERSIONS = [                       # folder, long side, JPEG quality
    ("web/thumb", 400, 78),
    ("web/medium", 1200, 78),
    ("web/large", 2560, 80),
    ("xl", 4096, 85),
]
LARGE = 2560
MARK = {"text": "joshg.us", "flat": 5, "busy": 24}   # watermark strength in smooth and busy areas, out of 255
SETTINGS = json.dumps([VERSIONS, MARK])    # a change here remakes everything
WEB = [f for f, _, _ in VERSIONS if f.startswith("web/")]
# Any site may read the pixels, which the homepage painter needs. Files can be
# remade under the same name, so they are cached for a week and not forever.
HEADERS = """/*
  Access-Control-Allow-Origin: *
  X-Content-Type-Options: nosniff

/*.jpg
  Cache-Control: public, max-age=604800
"""
READABLE = {".jpg", ".jpeg"}
IGNORED = {".cr3", ".cr2", ".heic", ".heif", ".tif", ".tiff", ".png"}


def segments(data):
    """List the JPEG header segments, so metadata can't hide from the check."""
    if data[:2] != b"\xff\xd8":
        raise ValueError("not a JPEG")
    out, i = [], 2
    while i < len(data):
        if data[i] != 0xFF:
            raise ValueError("damaged JPEG header")
        marker = data[i + 1]
        if marker == 0xFF:         # padding
            i += 1
            continue
        if marker == 0xDA:         # start of the picture itself
            return out
        size = int.from_bytes(data[i + 2:i + 4], "big")
        out.append((marker, data[i + 4:i + 2 + size]))
        i += 2 + size
    raise ValueError("no image data")


def check(data, limit):
    """Raise unless this is a complete JPEG, within size, with no metadata."""
    for marker, body in segments(data):
        # APP0/JFIF is only the file header. Every other APPn block (EXIF, XMP,
        # IPTC...) and comments can carry personal data.
        if marker == 0xFE or (0xE1 <= marker <= 0xEF) or (marker == 0xE0 and body[:5] != b"JFIF\0"):
            raise ValueError(f"metadata left in file (marker {marker:02X})")
    if not data.endswith(b"\xff\xd9"):
        raise ValueError("file has extra or missing data at the end")
    im = Image.open(io.BytesIO(data))
    im.load()
    if im.format != "JPEG" or im.mode != "RGB" or max(im.size) > limit:
        raise ValueError(f"unexpected image: {im.format} {im.mode} {im.size}")
    return im.size


def to_srgb(im, icc, exif):
    """Convert to the colour space browsers assume, since the profile is dropped."""
    if icc:
        return ImageCms.profileToProfile(
            im, ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile("sRGB"), outputMode="RGB")
    try:
        interop = exif.get_ifd(0xA005)
    except KeyError:               # no such block, which is normal
        interop = {}
    if str(interop.get(1, "")).startswith("R03"):
        raise ValueError("Adobe RGB without a profile, colours would come out dull. Export it as sRGB")
    return im.convert("RGB")


def watermark(im):
    """Repeat a faint mark over the whole photo. It is part of the pixels, so it
    stays in a screenshot, a crop or a re-saved copy. reveal.py brings it out."""
    size = max(im.size) // 34
    font = ImageFont.load_default(size)
    left, top, right, bottom = font.getbbox(MARK["text"])
    w, h = right - left, bottom - top
    step_x, step_y = round(w * 1.7), round(h * 3.4)
    span = round((im.width ** 2 + im.height ** 2) ** .5) + step_x * 2
    sheet = Image.new("L", (span, span))
    draw = ImageDraw.Draw(sheet)
    for row, y in enumerate(range(0, span, step_y)):
        for x in range(-(row % 2) * step_x // 2, span, step_x):
            draw.text((x - left, y - top), MARK["text"], fill=255, font=font)
    sheet = sheet.rotate(24, Image.Resampling.BICUBIC)
    x, y = (span - im.width) // 2, (span - im.height) // 2
    sheet = sheet.crop((x, y, x + im.width, y + im.height)).filter(ImageFilter.GaussianBlur(size / 60))

    # Busy areas hide it, so it can be stronger there
    grey = im.convert("L")
    detail = ImageChops.difference(grey, grey.filter(ImageFilter.GaussianBlur(6))).filter(ImageFilter.GaussianBlur(size / 4))
    flat, busy = MARK["flat"], MARK["busy"]
    strength = detail.point([round(min(busy, flat + v * (busy - flat) / 12)) for v in range(256)])
    # Lighter than a dark background, darker than a light one
    shade = grey.filter(ImageFilter.GaussianBlur(size / 2)).point([255 if v < 128 else 0 for v in range(256)])
    shade = shade.filter(ImageFilter.GaussianBlur(size / 4))
    return Image.composite(Image.merge("RGB", [shade] * 3), im, ImageChops.multiply(sheet, strength))


def make(im, side, quality, mark=False):
    k = min(1, side / max(im.size))
    small = im if k == 1 else im.resize(
        (max(1, round(im.width * k)), max(1, round(im.height * k))), Image.Resampling.LANCZOS)
    # A fresh image, so nothing attached to the original can be carried across.
    clean = Image.new("RGB", small.size)
    clean.paste(small)
    if mark:
        clean = watermark(clean)
    out = io.BytesIO()
    clean.save(out, "JPEG", quality=quality, optimize=True, progressive=True)
    return out.getvalue()


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def gallery_ids(base):
    ids, f = {}, base / "website-photos.csv"
    if f.exists():
        with f.open(encoding="utf-8-sig", newline="") as fh:
            for r in csv.DictReader(fh):
                if r.get("copied_to"):
                    ids[os.path.normcase(os.path.abspath(r["copied_to"]))] = r["website_id"].split("/")[-1]
    return ids


def process(path, pid, data, digest, base):
    im = Image.open(io.BytesIO(data))
    if im.format not in ("JPEG", "MPO"):
        raise ValueError(f"not a JPEG inside ({im.format})")
    icc, exif = im.info.get("icc_profile"), im.getexif()
    im = to_srgb(ImageOps.exif_transpose(im), icc, exif)
    files = {}
    for folder, side, quality in VERSIONS:
        if folder == "xl" and max(im.size) <= LARGE:
            (base / folder / f"{pid}.jpg").unlink(missing_ok=True)
            continue
        out = make(im, side, quality, mark=folder == "xl")
        w, h = check(out, side)
        write(base / folder / f"{pid}.jpg", out)
        files[folder] = {"w": w, "h": h, "bytes": len(out)}
    return {"source": path.name, "sha256": digest, "settings": SETTINGS, "files": files}


def web_files(manifest):
    """The two extra files in web. Holds ids and widths only, never file names."""
    index = {pid: [rec["files"][f]["w"] for f in WEB] for pid, rec in sorted(manifest.items())
             if all(f in rec["files"] for f in WEB)}
    return {"index.json": json.dumps(index, separators=(",", ":")).encode(), "_headers": HEADERS.encode()}


def recheck(base, manifest):
    """Re-read every finished file from disk, plus anything not in the manifest."""
    bad, count, known = [], 0, set()
    sides = {f: s for f, s, _ in VERSIONS}
    for pid, rec in manifest.items():
        for folder, info in rec["files"].items():
            p = base / folder / f"{pid}.jpg"
            known.add(p)
            try:
                data = p.read_bytes()
                if check(data, sides[folder]) != (info["w"], info["h"]) or len(data) != info["bytes"]:
                    raise ValueError("doesn't match the manifest")
                count += 1
            except (OSError, ValueError) as e:
                bad.append(f"{folder}/{pid}.jpg: {e}")
    for name, data in web_files(manifest).items():
        p = base / "web" / name
        known.add(p)
        if not p.exists() or p.read_bytes() != data:
            bad.append(f"web/{name}: missing or out of date")
    for folder in ("web", "xl"):
        for p in (base / folder).rglob("*"):
            if p.is_file() and p not in known:
                bad.append(f"{p.relative_to(base).as_posix()}: not made by this script")
    return count, bad


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True, type=Path, help="the photo-hosting folder")
    ap.add_argument("--src", default="originals", help="folder of originals, inside the base folder")
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--check", action="store_true", help="only re-check finished files")
    a = ap.parse_args()
    base = a.base.resolve()
    src = (base / a.src).resolve()
    for folder, _, _ in VERSIONS:
        if src == base or src in (base / folder).parents or (base / folder) in (src, *src.parents):
            sys.exit("The originals and the finished copies must be in separate folders.")
    if not src.is_dir():
        sys.exit(f"No such folder: {src}")

    mpath = base / "manifest.json"
    manifest = json.loads(mpath.read_text(encoding="utf-8")) if mpath.exists() else {}
    failed = []

    if not a.check:
        ids, todo, skipped, dupes, seen = gallery_ids(base), [], 0, 0, {}
        for p in sorted(x for x in src.rglob("*") if x.is_file()):
            if p.suffix.lower() not in READABLE:
                if p.suffix.lower() in IGNORED:
                    print(f"[ignored] {p.name}: only JPEGs are used")
                continue
            digest = hashlib.sha256(p.read_bytes()).hexdigest()
            slug = re.sub(r"[^A-Za-z0-9]+", "-", p.stem).strip("-") or "photo"
            pid = ids.get(os.path.normcase(str(p))) or f"{slug}-{digest[:8]}"
            if not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9._-]*", pid):
                failed.append(f"{p.name}: unsafe id {pid!r}")
            elif digest in seen:
                print(f"[dupe] {p.name} is the same as {seen[digest]}")
                dupes += 1
            else:
                seen[digest] = p.name
                rec = manifest.get(pid)
                if rec and rec["sha256"] == digest and rec["settings"] == SETTINGS and all(
                        (base / f / f"{pid}.jpg").exists() for f in rec["files"]):
                    skipped += 1
                else:
                    todo.append((p, pid, digest))
        clash = {pid for _, pid, _ in todo if sum(q == pid for _, q, _ in todo) > 1}
        failed += [f"{p.name}: another photo has the same id {pid}" for p, pid, _ in todo if pid in clash]
        todo = [t for t in todo if t[1] not in clash]

        def run(t):
            p, pid, digest = t
            try:
                return pid, process(p, pid, p.read_bytes(), digest, base), None
            except Exception as e:
                return pid, None, f"{p.name}: {e}"
        made = 0
        with ThreadPoolExecutor(a.jobs) as ex:
            for pid, rec, err in ex.map(run, todo):
                if err:
                    failed.append(err)
                    continue
                manifest[pid] = rec
                made += 1
                write(mpath, json.dumps(manifest, indent=1).encode())
        for name, data in web_files(manifest).items():
            write(base / "web" / name, data)
        print(f"made {made}, already done {skipped}, duplicates {dupes}, failed {len(failed)}")

    count, bad = recheck(base, manifest)
    for folder, _, _ in VERSIONS:
        b = [r["files"][folder]["bytes"] for r in manifest.values() if folder in r["files"]]
        if b:
            print(f"{folder:11} {len(b):4} files, {sum(b)/1e6:7.1f} MB, average {sum(b)/len(b)/1e3:.0f} KB, largest {max(b)/1e3:.0f} KB")
    print(f"checked {count} finished files: {'no metadata found' if not bad else str(len(bad)) + ' problems'}")
    for m in failed + bad:
        print("[problem]", m)
    sys.exit(1 if failed or bad else 0)


if __name__ == "__main__":
    main()
