#!/usr/bin/env python3
"""
Work out what each photo is of. The first two steps want a graphics card. The last
takes a second, so change the limits below and run it again as often as you like.

  find    boxes the animals in every photo (Grounding DINO).
  name    turns the whole photo and each boxed animal into numbers that can be
          compared with names. Run it once with bio2 (BioCLIP 2, for species)
          and once with scene (SigLIP 2, for bird, landscape, city and so on).
  decide  compares those with species.txt and writes data/labels.json. When it isn't
          sure of the species it says "Heron", and when it isn't sure of that, "Bird".

data/trips.json (not in the repo) lists the dates spent in the gulf, so a photo is
only compared with species that live where it was taken.

Usage, with PHOTOS = workers/photos/public/large and data/looks for the results:
  python tools/photos/label.py find   PHOTOS data/looks
  python tools/photos/label.py name   PHOTOS data/looks bio2
  python tools/photos/label.py name   PHOTOS data/looks scene
  python tools/photos/label.py decide data/looks
  python tools/photos/organize.py
"""

import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LABELS, TRIPS = ROOT / "data/labels.json", ROOT / "data/trips.json"
MODEL = "bio2"                           # bio25 is the larger one. It needs about 4 GB of graphics memory
SPECIES_SURE, KIND_SURE = .7, .7
HIDDEN_SURE = .7
ANIMALS = ["Birds", "Mammals", "Insects and spiders", "Water life"]
ONE = {"Birds": "Bird", "Mammals": "Mammal", "Insects and spiders": "Insect"}
FIND = "an animal."      # one plain phrase. Listing kinds of animal made it box the wrong things
SCENES = {
    "Birds": ["a photo of a bird", "a photo of birds", "a bird in a tree", "a bird on the water", "a bird in flight"],
    "Mammals": ["a photo of a wild animal", "a photo of a squirrel", "a photo of a deer", "a cat or a dog", "a dolphin in the sea"],
    "Insects and spiders": ["a close-up of an insect", "a photo of a spider", "a bee on a flower", "a fly on a leaf", "a dragonfly"],
    "Water life": ["a fish in an aquarium", "a coral reef tank", "a snail", "a crayfish"],
    "Plants": ["a photo of a flower", "a photo of leaves and plants", "a cactus", "moss on a rock", "a tree with nothing else in it"],
    "Landscapes": ["a landscape", "a lake or the sea", "a sunset", "a night sky", "a desert", "clouds in the sky", "a forest path", "cliffs by the water", "the moon"],
    "City": ["a building", "a city skyline", "a street", "boats in a harbour", "a tower", "a mosque", "a construction crane", "power lines"],
    "Other": ["an object indoors", "a car", "people", "airplanes in formation", "a clock", "shoes", "a statue", "sand and gravel on the ground"],
}


def species():
    rows = [l.split("|") for l in (HERE / "species.txt").read_text(encoding="utf-8").splitlines() if l and l[0] != "#"]
    return [dict(zip(("subject", "kind", "name", "scientific", "where"), r)) for r in rows]


def graphics():
    import torch
    return "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"


def find(folder, work, only=None):
    """Find the animals in each photo. Saves their boxes, as fractions of the photo."""
    import torch
    from PIL import Image
    from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor

    out = Path(work) / "boxes.json"
    boxes = json.loads(out.read_text()) if out.exists() else {}
    todo = [f for f in pick(folder, only) if f.stem not in boxes]
    name, gpu = "IDEA-Research/grounding-dino-base", graphics()
    prep, model = AutoProcessor.from_pretrained(name), AutoModelForZeroShotObjectDetection.from_pretrained(name).to(gpu).eval()
    for n, f in enumerate(todo, 1):
        im = Image.open(f).convert("RGB")
        with torch.inference_mode():
            x = prep(images=im, text=FIND, return_tensors="pt").to(gpu)
            r = prep.post_process_grounded_object_detection(model(**x), x["input_ids"], threshold=.15, text_threshold=.15, target_sizes=[im.size[::-1]])[0]
        w, h = im.size
        found = sorted(zip(r["scores"].tolist(), r["boxes"].tolist(), map(str, r.get("text_labels", r["labels"]))), reverse=True)[:6]
        boxes[f.stem] = [[round(s, 3), [round(v, 4) for v in (b[0] / w, b[1] / h, b[2] / w, b[3] / h)], word] for s, b, word in found]
        if n % 20 == 0 or n == len(todo):
            out.write_text(json.dumps(boxes))
            print("found", n, "of", len(todo), flush=True)


def pick(folder, only):
    files = sorted(Path(folder).glob("*.jpg"))
    if only:
        names = set(json.loads(Path(only).read_text()))
        files = [f for f in files if f.stem in names]
    return files


def views(im, boxes):
    """The whole photo, then a square around each of the three surest animals."""
    out, (w, h) = [im], im.size
    for _, b, _ in boxes[:3]:
        side = max((b[2] - b[0]) * w, (b[3] - b[1]) * h, 100) * 1.25
        cx, cy = (b[0] + b[2]) / 2 * w, (b[1] + b[3]) / 2 * h
        out.append(im.crop(tuple(int(v) for v in (max(0, cx - side / 2), max(0, cy - side / 2), min(w, cx + side / 2), min(h, cy + side / 2)))))
    return out


def name(folder, work, which, only=None):
    """Turn every view of every photo into numbers, and every name into numbers too."""
    import torch
    from PIL import Image

    gpu = graphics()
    boxes = json.loads((Path(work) / "boxes.json").read_text())
    unit = lambda t: t / t.norm(dim=-1, keepdim=True)
    extra = {}
    with torch.inference_mode():
        if which == "inat":
            import timm
            model = timm.create_model("hf-hub:timm/eva02_large_patch14_clip_336.merged2b_ft_inat21", pretrained=True)
            prep = timm.data.create_transform(**timm.data.resolve_model_data_config(model), is_training=False)
            extra["classes"] = np.array(model.pretrained_cfg["label_names"])
            model = model.to(gpu).eval()
            run = model
        else:
            import open_clip
            path = {"bio2": "hf-hub:imageomics/bioclip-2", "bio25": "hf-hub:imageomics/bioclip-2.5-vith14", "scene": "hf-hub:timm/ViT-B-16-SigLIP2-384"}[which]
            model, prep = open_clip.create_model_from_pretrained(path)
            words, model = open_clip.get_tokenizer(path), model.to(gpu).eval()
            say = lambda ts: unit(model.encode_text(words(ts).to(gpu)))
            if which == "scene":
                extra["text"] = torch.cat([say([t]) for ts in SCENES.values() for t in ts]).cpu().numpy()
            else:
                extra["text"] = torch.stack([unit(say([f"a photo of {s['scientific']} with common name {s['name']}.", f"a photo of {s['name']}.",
                                                       f"a photo of {s['scientific']}."]).mean(0)) for s in species()]).cpu().numpy()
            extra["scale"] = np.array(float(model.logit_scale.exp()))
            run = lambda x: unit(model.encode_image(x))
        files = [f for f in pick(folder, only) if f.stem in boxes]
        ids, rows = [], []
        batch, size = [], 8
        for n, f in enumerate(files, 1):
            im = Image.open(f).convert("RGB")
            vs = [im] if which == "scene" else views(im, boxes[f.stem])
            batch += [prep(v) for v in vs]
            ids += [f"{f.stem}|{i}" for i in range(len(vs))]
            while len(batch) >= size or (batch and n == len(files)):
                rows.append(run(torch.stack(batch[:size]).to(gpu)).float().cpu().numpy())
                batch = batch[size:]
            if n % 50 == 0:
                print(which, n, "of", len(files), flush=True)
    np.savez(Path(work) / f"{which}.npz", ids=np.array(ids), rows=np.concatenate(rows).astype(np.float16), **extra)
    print("FINISHED", which, len(files))


def soft(x):
    x = np.exp(x - x.max(-1, keepdims=True))
    return x / x.sum(-1, keepdims=True)


def where(date):
    """Which trips.json trip a photo is from, so it is only compared with species found there."""
    trips = json.loads(TRIPS.read_text()) if TRIPS.exists() else []
    return "any" if not date else "gulf" if any(a <= date[:10] <= b for a, b in trips) else "home"


def names_of(work, which, dates):
    """How likely each species is for each photo: for the whole photo, then for the surest animal in it."""
    z, sp = np.load(Path(work) / f"{which}.npz"), species()
    allowed = {w: np.array([w == "any" or s["where"] in ("both", w) for s in sp]) for w in ("home", "gulf", "any")}
    out = {}
    for key, row in zip(z["ids"], z["rows"].astype(np.float32) @ z["text"].T * float(z["scale"])):
        photo, view = str(key).rsplit("|", 1)
        if int(view) < 2:
            out.setdefault(photo, []).append(soft(np.where(allowed[where(dates.get(photo))], row, -1e4)))
    return out


def subjects_of(work):
    """How likely each subject is for each photo."""
    z = np.load(Path(work) / "scene.npz")
    group = np.array([g for g, ts in enumerate(SCENES.values()) for _ in ts])
    q = soft(z["rows"].astype(np.float32) @ z["text"].T * float(z["scale"]))
    best = np.stack([q[:, group == g].max(1) for g in range(len(SCENES))], 1)
    return {str(k).rsplit("|", 1)[0]: b / b.sum() for k, b in zip(z["ids"], best)}


def decide(work):
    photos = json.loads((ROOT / "data/photos.json").read_text(encoding="utf-8"))
    dates = {p["id"].split("/")[-1]: p.get("date_taken") or "" for p in photos}
    old = {p["id"].split("/")[-1]: p.get("title") or "" for p in photos}
    boxes, sp, all_subjects = json.loads((Path(work) / "boxes.json").read_text()), species(), list(SCENES)
    likely, subject = names_of(work, MODEL, dates), subjects_of(work)
    out, count = {}, {}
    for photo, views in likely.items():
        box = (boxes.get(photo) or [[0, None]])[0]
        what = label_one(np.mean(views, 0), views[-1], subject[photo], box[0], sp, all_subjects)
        what["title"] = what["title"] or old.get(photo, "")
        if what["subject"] in ANIMALS and box[0] >= .3:
            what["box"] = box[1]
        out[photo] = what
        level = "species" if what.get("species") else "kind" if what.get("confidence") else "subject only"
        count[what["subject"], level] = count.get((what["subject"], level), 0) + 1
    LABELS.write_text(json.dumps(out, indent=0, ensure_ascii=False), encoding="utf-8")
    for k in sorted(count):
        print(f"{count[k]:5}  {k[0]}: {k[1]}")


def label_one(p, close, subject, found, sp, all_subjects):
    """One photo's label. Says only as much as it is sure of."""
    what = all_subjects[int(np.argmax(subject))]
    animal = subject[:len(ANIMALS)].sum()
    if what not in ANIMALS and found >= .5 and animal >= .25:      # the scene model missed a small animal the finder saw
        what = all_subjects[int(np.argmax(subject[:len(ANIMALS)]))]
    alive = np.array([s["subject"] in ANIMALS for s in sp])
    if what in ("Plants", "Landscapes") and found >= .4 and close[alive].max() >= HIDDEN_SURE:      # a hidden one, such as a toad in dead leaves
        what = sp[int(np.argmax(np.where(alive, close, 0)))]["subject"]
    if what not in ANIMALS + ["Plants"]:
        return {"subject": what, "title": ""}
    mine = np.array([s["subject"] in (ANIMALS if what in ANIMALS else ["Plants"]) for s in sp])
    p = np.where(mine, p, 0)
    p = p / max(p.sum(), 1e-9)
    best = sp[int(np.argmax(p))]
    sure = lambda x: int(min(99, np.floor(x * 100)))
    if p.max() >= SPECIES_SURE:
        return {"subject": best["subject"], "title": best["name"], "species": best["name"], "scientific_name": best["scientific"],
                "confidence": sure(p.max()), "tags": [best["kind"]] if best["kind"].lower() not in best["name"].lower() else []}
    kinds = {}
    for s, x in zip(sp, p):
        kinds[s["subject"], s["kind"]] = kinds.get((s["subject"], s["kind"]), 0) + x
    (group, kind), x = max(kinds.items(), key=lambda k: k[1])
    if x >= KIND_SURE:
        return {"subject": group, "title": kind, "confidence": sure(x)}
    return {"subject": what, "title": ONE.get(what, "")}


if __name__ == "__main__":
    step = {"find": find, "name": name, "decide": decide}.get((sys.argv[1:2] or [""])[0])
    if not step:
        sys.exit(__doc__)
    step(*sys.argv[2:])
