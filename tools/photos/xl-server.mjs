// Serves the extra-large photos from the PC. Read-only, and only to this machine:
// it listens on 127.0.0.1, and the tunnel next to it is the only way in. The Worker
// in workers/photos-xl is the only thing that uses the tunnel.
//
//   node xl-server.mjs path/to/photo-hosting/xl [port]
//
// It answers GET and HEAD for two things, and nothing else exists:
//   /index.json   the ids that have an extra-large copy
//   /<id>.jpg     one photo
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import path from 'node:path';

const dir = path.resolve(process.argv[2] || 'xl');
const port = Number(process.argv[3] || 8791);
// No dots, slashes or backslashes in an id, so a request can't leave the folder.
const PHOTO = /^\/([A-Za-z0-9_-]{1,120})\.jpg$/;

const server = http.createServer(async (req, res) => {
  const end = (status, type, body = '') => {
    res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  let file;
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'text/plain');
    if (req.url === '/index.json') {
      const ids = (await readdir(dir)).filter(f => PHOTO.test('/' + f)).map(f => f.slice(0, -4));
      return end(200, 'application/json', JSON.stringify(ids.sort()));
    }
    const id = PHOTO.exec(req.url)?.[1];
    if (!id) return end(404, 'text/plain');
    file = await open(path.join(dir, id + '.jpg'), 'r');
    const info = await file.stat();
    if (!info.isFile()) { await file.close(); return end(404, 'text/plain'); }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': info.size });
    if (req.method === 'HEAD') { await file.close(); return res.end(); }
    const body = createReadStream(null, { fd: file });
    body.on('error', () => res.destroy());
    res.on('close', () => body.destroy());
    body.pipe(res);
  } catch (e) {
    if (res.headersSent) return res.destroy();
    end(e.code === 'ENOENT' ? 404 : 500, 'text/plain');
  }
});
server.requestTimeout = 10000;
server.maxConnections = 50;
server.listen(port, '127.0.0.1', () => console.log(`serving ${dir} on 127.0.0.1:${port}`));
