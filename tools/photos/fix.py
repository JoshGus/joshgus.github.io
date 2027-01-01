#!/usr/bin/env python3
"""
Correct the photo labels by hand, in the browser. Least sure photos come first.

Type a name and press Enter. It applies to every photo in the stack and is saved to
data/label-fixes.json, which always wins over the model. The star makes a photo a
favorite. When you're done, press Ctrl+C here and the gallery data is rebuilt.

Only this computer can open the page.

Usage: .venv/bin/python tools/photos/fix.py     then open http://localhost:8002
"""

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

import label
import organize

PORT = 8002
PAGE = """<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Fix labels</title>
<style>body{font:15px/1.4 system-ui;background:#f7ece1;color:#1d1712;margin:20px}
#all{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:18px}
img{width:100%;height:200px;object-fit:contain;background:#111;display:block}
input,select{font:inherit;padding:6px;width:100%;box-sizing:border-box;margin-top:5px}
.row{display:flex;gap:8px;align-items:center;margin-top:5px}.row span{flex:1;color:#6b5d50}
button{font:inherit;cursor:pointer}.done input{border:2px solid #5b7f12}</style>
<h1>Fix labels</h1><p>Least sure first. Type a name, press Enter. <input id=q placeholder="Search" style="max-width:260px"></p>
<datalist id=names></datalist><div id=all></div><script>
const SUBJECTS=%s, NAMES=%s;
names.append(...NAMES.map(n=>new Option(n)));
const save=(body)=>fetch('/fix',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}).then(r=>{if(!r.ok)alert('Not saved')});
fetch('/photos').then(r=>r.json()).then(list=>{for(const p of list){
  const d=document.createElement('div');d.dataset.w=(p.title+' '+p.subject).toLowerCase();
  const img=new Image();img.loading='lazy';img.src='/medium/'+encodeURIComponent(p.ids[0])+'.jpg';
  const name=document.createElement('input');name.setAttribute('list','names');name.value=p.title;name.setAttribute('aria-label','Name');
  const sub=document.createElement('select');SUBJECTS.forEach(s=>sub.add(new Option(s,s,false,s===p.subject)));
  const row=document.createElement('div');row.className='row';const say=document.createElement('span');
  say.textContent=(p.fixed?'yours':p.confidence?p.confidence+'%% sure':'no species')+(p.ids.length>1?', '+p.ids.length+' photos':'');
  const star=document.createElement('button');const draw=()=>star.textContent=p.favorite?'\\u2605 Favorite':'\\u2606 Favorite';draw();
  star.onclick=()=>{p.favorite=!p.favorite;draw();save({ids:[p.ids[0]],favorite:p.favorite})};
  name.onchange=()=>{const s=NAMES.indexOf(name.value)>=0?undefined:sub.value;save({ids:p.ids,name:name.value,subject:s});d.className='done';say.textContent='yours'};
  sub.onchange=()=>{save({ids:p.ids,subject:sub.value});d.className='done'};
  row.append(say,star);d.append(img,name,sub,row);all.append(d)}});
q.oninput=()=>{for(const d of all.children)d.hidden=!d.dataset.w.includes(q.value.toLowerCase())};
</script>"""


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, kind="application/json", status=200):
        self.send_response(status)
        self.send_header("content-type", kind)
        self.end_headers()
        self.wfile.write(body if isinstance(body, bytes) else body.encode())

    def local(self):
        """Only pages from this server may use it, not other sites open in the browser."""
        return self.headers.get("host") in (f"localhost:{PORT}", f"127.0.0.1:{PORT}") and \
            self.headers.get("origin", f"http://{self.headers.get('host')}") == f"http://{self.headers.get('host')}"

    def do_GET(self):
        if not self.local():
            return self.reply("no", status=403)
        if self.path == "/":
            names = sorted({s["name"] for s in label.species()} | {s["kind"] for s in label.species()})
            return self.reply(PAGE % (json.dumps(list(label.SCENES)), json.dumps(names)), "text/html; charset=utf-8")
        if self.path == "/photos":
            return self.reply(json.dumps(stacks()))
        name = unquote(self.path.removeprefix("/medium/").removesuffix(".jpg"))
        if name not in known():
            return self.reply("no", status=404)
        self.reply((organize.COPIES / "medium" / f"{name}.jpg").read_bytes(), "image/jpeg")

    def do_POST(self):
        if not self.local() or self.path != "/fix" or "json" not in self.headers.get("content-type", ""):
            return self.reply("no", status=403)
        got = json.loads(self.rfile.read(int(self.headers["content-length"])))
        fixes = organize.read(organize.FIXES, {})
        new = {}
        if got.get("name"):
            s = next((s for s in label.species() if got["name"].lower() in (s["name"].lower(), s["kind"].lower())), None)
            exact = s and s["name"].lower() == got["name"].lower()
            new = {"title": s["name"] if exact else s["kind"] if s else got["name"], "species": s["name"] if exact else "", "scientific_name": s["scientific"] if exact else "", "confidence": 0}
            if s:
                new["subject"] = s["subject"]
        if got.get("subject"):
            new["subject"] = got["subject"]
        if "favorite" in got:
            new["favorite"] = bool(got["favorite"])
        for i in got["ids"]:
            if i in known():
                fixes[i] = {**fixes.get(i, {}), **new}
        organize.FIXES.write_text(json.dumps(fixes, indent=1, ensure_ascii=False), encoding="utf-8")
        self.reply("{}")

    def log_message(self, *_):
        pass


def known():
    return {p["id"].split("/")[-1] for p in organize.read(organize.WEB, [])}


def stacks():
    fixes, groups = organize.read(organize.FIXES, {}), {}
    for p in organize.read(organize.WEB, []):
        groups.setdefault(p.get("stack", p["id"]), []).append(p)
    out = []
    for top, ps in groups.items():
        p = next(p for p in ps if p["id"] == top)
        ids = [top.split("/")[-1]] + [q["id"].split("/")[-1] for q in ps if q is not p]
        p = {**p, **fixes.get(ids[0], {})}
        out.append({"ids": ids, "title": p.get("title", ""), "subject": p.get("subject", "Other"), "confidence": p.get("confidence", 0),
                    "favorite": p.get("favorite", False), "fixed": "title" in fixes.get(ids[0], {})})
    return sorted(out, key=lambda p: (p["fixed"], p["confidence"] or 101))


if __name__ == "__main__":
    print(f"Open http://localhost:{PORT}   (Ctrl+C when you're done)")
    try:
        ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        print()
        organize.main()
