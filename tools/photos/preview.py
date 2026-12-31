#!/usr/bin/env python3
"""
Try the photo Worker with the site, on this computer only.

  python3 tools/photos/preview.py          # only photos the Worker has
  python3 tools/photos/preview.py --all    # every photo, the rest from Cloudinary

Then open http://localhost:8000/gallery.html. Ctrl-C stops both servers.

The site's files aren't changed. This server points assets/photos.js at the local
Worker as it hands the file out. Needs workers/photos/public, which is a copy of
the "web" folder made by resize.py, and Node for wrangler.
"""

import json, os, re, signal, subprocess, sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKER = ROOT / "workers" / "photos"
SITE_PORT, PHOTO_PORT = 8000, 8788
HOST = re.compile(r"const HOST = '[^']*';")


class Site(SimpleHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/assets/photos.js":
            js = (ROOT / "assets/photos.js").read_text(encoding="utf-8")
            return self.reply(HOST.sub(f"const HOST = 'http://localhost:{PHOTO_PORT}';", js), "text/javascript")
        if path == "/data/photos-web.json" and "--all" not in sys.argv:
            have = json.loads((WORKER / "public/index.json").read_text(encoding="utf-8"))
            photos = json.loads((ROOT / "data/photos-web.json").read_text(encoding="utf-8"))
            return self.reply(json.dumps([p for p in photos if p["id"].split("/")[-1] in have]), "application/json")
        super().do_GET()

    def reply(self, text, kind):
        body = text.encode()
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 64        # the default of 5 drops requests on a busy page


def main():
    if not (WORKER / "public/index.json").exists():
        sys.exit("No photos yet. Copy the web folder made by resize.py to workers/photos/public.")
    if not HOST.search((ROOT / "assets/photos.js").read_text(encoding="utf-8")):
        sys.exit("Couldn't find the HOST line in assets/photos.js.")
    site = Server(("127.0.0.1", SITE_PORT), partial(Site, directory=str(ROOT)))
    worker = subprocess.Popen(["npx", "wrangler", "dev", "--ip", "127.0.0.1", "--port", str(PHOTO_PORT)],
                              cwd=WORKER, stdin=subprocess.DEVNULL, start_new_session=True)
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: sys.exit())
    print(f"\nGallery: http://localhost:{SITE_PORT}/gallery.html\n", flush=True)
    try:
        site.serve_forever()
    finally:
        os.killpg(worker.pid, signal.SIGTERM)   # npx starts wrangler as a child
        worker.wait()


if __name__ == "__main__":
    main()
