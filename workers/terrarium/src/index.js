// The terrarium for visitors. Josh's PC sends the world here after every tick,
// and this hands it out. Nothing goes the other way: there is no address, method,
// header or message with which a visitor can change anything, and the PC only
// reads the number of an answer.
//
// It never looks inside what the PC sends. Everything is stored and handed out as
// it came, gzipped, and the PC has already left out what isn't public (see
// terrarium/feed.mjs, which also explains what's in there).
//
// INVARIANT: this Worker must never read, log or store a visitor's IP address.
// The only headers it reads are Origin and Upgrade, and Authorization on a POST.
// No CF-Connecting-IP, no request.cf, no console.log. A visitor's request never
// reaches the Durable Object either: what goes there is written from scratch.

import { DurableObject } from 'cloudflare:workers';

const MAX_PUSH = 16e6;                     // bytes in one push
const MAX_ROW = 7.5e6;                     // bytes in one piece. A row can hold 8 MB
const MAX_STORED = 850e6;                  // of the 1 GB an object gets on the free plan
const MAX_WATCHERS = 1000;
const QUIET_MS = 5 * 60 * 1000;            // a page pings every minute. One that stopped is gone
const BURST = 40, PACE_MS = 2000;          // pushes: this many at once, then one every two seconds

const ID = '[0-9a-f]{12}';
const REEL = new RegExp(`^/(${ID})/reel/(1|5)/(0|[1-9][0-9]{0,7})$`);
const DOC = new RegExp(`^/(${ID})/doc/(${ID})$`);
const NOW = new RegExp(`^/(${ID})/now$`);
const HAVE = new RegExp(`^\\?have=(${ID})$`);

const FOREVER = 'public, max-age=31536000, immutable', SOON = 'public, max-age=5';
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-site',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
  'Vary': 'Origin',
};

// The site, and a copy of it on somebody's own computer.
const welcome = origin => origin === 'https://joshg.us' || /^http:\/\/localhost(:[0-9]{1,5})?$/.test(origin || '');

const answer = (origin, status, body = null, more = {}) => new Response(body, {
  status,
  headers: { ...HEADERS, 'Cache-Control': 'no-store', ...(welcome(origin) && { 'Access-Control-Allow-Origin': origin }), ...more },
});

// Compares hashes, so that neither the time it takes nor the length gives anything away.
async function knows(request, secret) {
  const hash = s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  const [a, b] = await Promise.all([hash(request.headers.get('Authorization') || ''), hash('Bearer ' + secret)]);
  return crypto.subtle.timingSafeEqual(a, b) && typeof secret === 'string' && secret.length >= 32;
}

export default {
  async fetch(request, env, ctx) {
    const { origin: here, pathname, search } = new URL(request.url), { method } = request;
    const origin = request.headers.get('Origin'), none = () => answer(origin, 404);
    const world = env.WORLD.getByName('world');

    // The PC. The secret is checked for every POST, so a wrong one looks just like a wrong address.
    if (method === 'POST') {
      if (!await knows(request, env.SECRET) || pathname !== '/push' || search) return none();
      if (Number(request.headers.get('Content-Length')) > MAX_PUSH) return answer(origin, 413);
      const body = await request.arrayBuffer();
      if (body.byteLength > MAX_PUSH) return answer(origin, 413);
      try { return answer(origin, await world.push(body)); } catch { return answer(origin, 503); }
    }

    if (method === 'OPTIONS') return welcome(origin) ? answer(origin, 204, null, { 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Max-Age': '86400' }) : none();
    if (method !== 'GET' && method !== 'HEAD') return none();

    if (pathname === '/live') {
      const have = HAVE.exec(search);
      if (method !== 'GET' || request.headers.get('Upgrade') !== 'websocket' || !welcome(origin) || (search && !have)) return none();
      try {
        const line = await world.fetch(new Request('https://world/' + (have ? have[1] : ''), { headers: { Upgrade: 'websocket' } }));
        return line.status === 101 ? line : answer(origin, 503);
      } catch { return answer(origin, 503); }
    }

    if (search) return none();
    let m, get, age = FOREVER, type = 'application/gzip';
    if ((m = REEL.exec(pathname))) get = () => world.reel(m[1], +m[2], +m[3]);
    else if ((m = DOC.exec(pathname))) get = () => world.doc(m[1], m[2]);
    else if ((m = NOW.exec(pathname))) { get = () => world.now(m[1]); age = SOON; type = 'application/octet-stream'; }
    else if (pathname === '/hello') { get = () => world.hello(); age = SOON; type = 'application/json'; }
    else return none();

    // Kept at the edge as well, without anything about who asked.
    const key = new Request(here + pathname);
    try {
      let body = (await caches.default.match(key))?.body;
      if (!body) {
        body = await get();
        if (!body) return none();
        ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': age } })).catch(() => {}));
      }
      return answer(origin, 200, method === 'HEAD' ? null : body, { 'Content-Type': type, 'Cache-Control': age + ', no-transform' });
    } catch {
      return answer(origin, 503, null, { 'Retry-After': '300' });     // most likely a daily limit
    }
  },
};

// ── the one object that holds the world ────────────────────────────────────
// one   the newest key: a whole frame, which everything live builds on
// now   what each tick since then sent, one row for each, written over by the next key's
// reels 60 frames in one piece, never changed. id = step * 1e8 + number
// docs  ground, facts, tree, days, log pages and lives, by a hash of what's in them

// Several pieces in one message, each with its length in four bytes before it
function join(all) {
  const out = new Uint8Array(all.reduce((n, d) => n + 4 + d.byteLength, 0)); let at = 0;
  for (const d of all) { new DataView(out.buffer).setUint32(at, d.byteLength); out.set(new Uint8Array(d), at + 4); at += 4 + d.byteLength; }
  return out.buffer;
}

export class World extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.most = Number(env.MOST) || MAX_STORED;
    this.pace = env.PACE === undefined ? PACE_MS : Number(env.PACE);          // tests are in a hurry
    this.tokens = BURST; this.at = Date.now();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.tables();
    const one = this.first('SELECT world, key FROM one');
    this.world = one?.world || null; this.key = one?.key || null;
  }

  tables() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS one (id INTEGER PRIMARY KEY CHECK (id = 1), world TEXT NOT NULL, key TEXT NOT NULL, data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS now (slot INTEGER PRIMARY KEY, key TEXT NOT NULL, data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS reels (id INTEGER PRIMARY KEY, data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS docs (hash TEXT PRIMARY KEY, name TEXT NOT NULL, data BLOB NOT NULL) WITHOUT ROWID;`);
  }

  first(sql, ...args) { return this.sql.exec(sql, ...args).toArray()[0]; }

  // ── from the PC ──────────────────────────────────────────────────────────
  // Four bytes with the length of a header, the header, then the pieces it lists:
  // { world, start?, was?, key, first, tick, parts: [[what, length, ...], ...] }
  // Answers with a number only. 204 done, 409 it builds on another key, 410 this
  // is another world, 507 too old to still fit.
  push(body) {
    const at = Date.now(); this.tokens = Math.min(BURST, this.tokens + (this.pace ? (at - this.at) / this.pace : BURST)); this.at = at;
    if (this.tokens < 1) return 429; this.tokens--;

    let head; const parts = {}, docs = [];
    try {
      const size = new DataView(body).getUint32(0); head = JSON.parse(new TextDecoder().decode(body.slice(4, 4 + size)));
      let from = 4 + size;
      for (const [what, length, ...more] of head.parts) {
        if (!Number.isInteger(length) || length < 1 || length > MAX_ROW) return 400;
        const data = body.slice(from, from += length);
        if (what === 'doc') docs.push([...more, data]); else parts[what] = [data, ...more];
      }
      if (from !== body.byteLength) return 400;
    } catch { return 400; }
    const { full, next, live, reel } = parts, id = x => typeof x === 'string' && new RegExp(`^${ID}$`).test(x), slot = head.tick - head.first;
    if (!id(head.world) || (full || live ? !id(head.key) || !Number.isInteger(slot) || slot < 0 || slot > 999 : !reel)) return 400;
    if (docs.some(([hash, name]) => !id(hash) || typeof name !== 'string' || name.length > 80)) return 400;
    if (reel && !((reel[1] === 1 || reel[1] === 5) && Number.isInteger(reel[2]) && reel[2] >= 0 && reel[2] < 1e8)) return 400;

    const fresh = head.world !== this.world;
    if (fresh && !(head.start && full)) return 410;
    if (live && !full && head.key !== this.key) return 409;

    const before = JSON.stringify(this.reels ||= this.spans()); let late = false;
    this.ctx.storage.transactionSync(() => {
      if (fresh) { for (const t of ['one', 'now', 'reels', 'docs']) this.sql.exec(`DROP TABLE ${t}`); this.tables(); }
      if (full) this.sql.exec('INSERT OR REPLACE INTO one VALUES (1, ?, ?, ?)', head.world, head.key, full[0]);
      if (live) this.sql.exec('INSERT OR REPLACE INTO now VALUES (?, ?, ?)', slot, head.key, live[0]);
      if (docs.length) this.sql.exec('DELETE FROM docs WHERE name IN (SELECT value FROM json_each(?))', JSON.stringify(docs.map(d => d[1])));
      for (const [hash, name, data] of docs) this.sql.exec('INSERT OR REPLACE INTO docs VALUES (?, ?, ?)', hash, name, data);
      if (reel) late = !this.keep(reel[1], reel[2], reel[0]);
    });
    if (late) return 507;
    if (fresh || reel) this.reels = this.spans();

    const old = this.key; this.world = head.world; if (full) this.key = head.key;
    const say = [], news = []; if (fresh || JSON.stringify(this.reels) !== before) say.push(this.hello());
    if (full && old !== head.key) news.push(next && old === head.was ? next[0] : full[0]);     // whoever has the last key only needs the difference
    if (live) news.push(live[0]);
    if (news.length) say.push(join(news));
    for (const ws of this.watchers(at)) for (const m of say) try { ws.send(m); } catch { }
    return 204;
  }

  // When it's full, the oldest reels make room. False if this one is older than all of them.
  keep(step, n, data) {
    const end = (s, i) => (i + 1) * 60 * s;
    while (this.sql.databaseSize + data.byteLength > this.most) {
      const old = [1, 5].map(s => [s, this.first('SELECT id FROM reels WHERE id >= ? AND id < ? ORDER BY id LIMIT 1', s * 1e8, (s + 1) * 1e8)?.id - s * 1e8]).filter(r => r[1] >= 0).sort((a, b) => end(...a) - end(...b))[0];
      if (!old || end(...old) >= end(step, n)) return false;
      this.sql.exec('DELETE FROM reels WHERE id = ?', old[0] * 1e8 + old[1]);
    }
    this.sql.exec('INSERT OR REPLACE INTO reels VALUES (?, ?)', step * 1e8 + n, data);
    return true;
  }

  // The first and last tick there are reels for, by step
  spans() {
    const out = {};
    for (const s of [1, 5]) {
      const [a, b] = ['ASC', 'DESC'].map(way => this.first(`SELECT id FROM reels WHERE id >= ? AND id < ? ORDER BY id ${way} LIMIT 1`, s * 1e8, (s + 1) * 1e8)?.id - s * 1e8);
      if (a >= 0) out[s] = [a * 60 * s, (b + 1) * 60 * s - s];
    }
    return out;
  }

  // ── to visitors ──────────────────────────────────────────────────────────
  hello() { return JSON.stringify({ v: 1, world: this.world, reels: this.reels ||= this.spans() }); }
  reel(world, step, n) { return world === this.world ? this.first('SELECT data FROM reels WHERE id = ?', step * 1e8 + n)?.data : null; }
  doc(world, hash) { return world === this.world ? this.first('SELECT data FROM docs WHERE hash = ?', hash)?.data : null; }

  // The key and every tick since
  now(world) {
    if (world !== this.world || !this.key) return null;
    return join([this.first('SELECT data FROM one'), ...this.sql.exec('SELECT data FROM now WHERE key = ? ORDER BY slot', this.key)].map(r => r.data));
  }

  watchers(at) {
    return this.ctx.getWebSockets().filter(ws => {
      if (at - Math.max(ws.deserializeAttachment() || 0, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || 0) < QUIET_MS) return true;
      try { ws.close(4000); } catch { } return false;
    });
  }

  fetch(request) {
    if (this.ctx.getWebSockets().length >= MAX_WATCHERS) return new Response(null, { status: 503 });
    const have = new URL(request.url).pathname.slice(1), [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server); server.serializeAttachment(Date.now());
    server.send(this.hello());
    if (this.key) {
      const key = have === this.key ? null : this.first('SELECT data FROM one'), last = this.first('SELECT data FROM now WHERE key = ? ORDER BY slot DESC LIMIT 1', this.key);
      if (key || last) server.send(join([key, last].filter(Boolean).map(r => r.data)));
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  // "ping" is answered before it gets here. Nothing else has any business coming in.
  webSocketMessage(ws) { ws.close(1008); }
  webSocketClose(ws) { try { ws.close(); } catch { } }     // without this, whoever leaves is left waiting
}
