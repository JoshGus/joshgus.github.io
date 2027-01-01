// Extra-large photos, which live on Josh's PC. This Worker reaches one port on it
// through a private tunnel (the PC binding), so the PC has no public address.
//
// The request sent to the PC is written from scratch. Nothing from the visitor is
// passed on, and that includes their address.
const PHOTO = /^\/[A-Za-z0-9_-]{1,120}\.jpg$/;
// Raise this when the photos are remade under the same names, so cached copies of the
// old ones are left behind. Raise XL_VERSION in assets/photos.js with it, for browsers.
const VERSION = 2;
const HEADERS = { 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };
const fail = status => new Response(null, { status, headers: { ...HEADERS, 'Cache-Control': 'no-store' } });

export default {
  async fetch(req, env, ctx) {
    if (req.method !== 'GET') return fail(405);
    const { origin, pathname } = new URL(req.url);
    const isList = pathname === '/index.json';
    if (!isList && !PHOTO.test(pathname)) return fail(404);

    const key = new Request(origin + pathname + '?v=' + VERSION);   // the visitor's own ?query is ignored
    const hit = await caches.default.match(key);
    if (hit) return hit;

    let res;
    try {
      res = await env.PC.fetch('http://pc' + pathname, { signal: AbortSignal.timeout(isList ? 4000 : 20000) });
    } catch {
      return fail(503);                           // the PC is off or unreachable
    }
    const type = isList ? 'application/json' : 'image/jpeg';
    if (res.status !== 200 || res.headers.get('Content-Type') !== type) {
      await res.body?.cancel();
      return fail(res.status === 404 ? 404 : 503);
    }
    // The list doubles as the "is the PC on?" check, so it is only kept briefly.
    const headers = { ...HEADERS, 'Content-Type': type, 'Cache-Control': 'public, max-age=' + (isList ? 60 : 604800) };
    const size = res.headers.get('Content-Length');
    if (size) headers['Content-Length'] = size;
    const out = new Response(res.body, { headers });
    ctx.waitUntil(caches.default.put(key, out.clone()).catch(() => {}));
    return out;
  },
};
