// Runs the Worker on this computer, with a stand-in for the PC and a few visitors.
//
//   npm test                                 with a made up world
//   npm test -- <world.db> [<terrarium>]     with the real frames of a copy of a world, read with the store.mjs in
//                                            <terrarium>. Never give it the file of a world that's running
//
// Nothing here talks to Cloudflare. It needs port 8797 (or PORT).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as raw } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { open as feeder } from '../../terrarium/feed.mjs';
import { patch, read, unpack, watch } from './client.js';
import * as sender from '../../terrarium/feed.mjs';

const PORT = +process.env.PORT || 8797, BASE = `http://127.0.0.1:${PORT}`, SITE = 'http://localhost:8000', SECRET = 'test-' + 'b'.repeat(40), WISH = 'quietly save Ash from the wolf';
const here = new URL('.', import.meta.url).pathname, disk = mkdtempSync(join(tmpdir(), 'terrarium-')), wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (ok, what, ms = 15000) => { for (const end = Date.now() + ms; !await ok();) { assert.ok(Date.now() < end, 'took too long: ' + what); await wait(10); } };
const test = async (name, fn) => { const t = Date.now(), note = await fn(); console.log('ok  ', name, `(${note ? note + ', ' : ''}${((Date.now() - t) / 1000).toFixed(1)}s)`); };

// ---- where frames come from
let home;
if (process.argv[2]) {
  const dir = pathToFileURL((process.argv[3] || join(here, '../../terrarium')) + '/').href, W = await import(dir + 'world.mjs'), { open } = await import(dir + 'store.mjs'), L = await import(dir + 'log.mjs'), Tree = await import(dir + 'tree.mjs');
  const s = open(process.argv[2], true), w = s.world(), happened = s.told(), log = []; for (const t of s.turns()) log.push(...L.lines(w, t, happened.get(t.tick + 1) || []));
  home = { from: 340, last: s.span()[1], frame: t => { const f = s.frame(t); return f && { ...f, recent: s.happened(t), talk: s.spoken(t) }; }, lines: () => log, docs: { ground: () => w.ground, tree: () => Tree.tree(w, s.objects()), days: () => s.days() }, each: { life: n => s.life(n) } };
} else {
  let x = 9; const roll = n => { x = x * 1103515245 + 12345 & 0x7fffffff; return (x >> 8) % n; }, film = [{ tick: 0, weather: 'clear', things: Array.from({ length: 900 }, (_, i) => ['tree', i % 30, i / 30 | 0, 0]), beasts: Array.from({ length: 400 }, (_, i) => ['wolf', roll(99), roll(99), i, { hp: 9, f: 80, w: 70 }]), people: ['Ash', 'Wren'].map(name => ({ name, hp: 90.5, think: '', x: 4, y: 4 })), notes: {}, recent: [], talk: [] }];
  const turn = f => { const n = structuredClone(f); n.tick++; for (const b of n.beasts) { if (!roll(3)) b[1 + roll(2)] += roll(3) - 1; if (!roll(8)) b[4].f--; if (!roll(50)) b[4].z = 1; } if (!roll(4)) n.beasts.splice(roll(300), 1); if (!roll(4)) n.things.push(['fire', 100 + n.tick, 1, 0]); n.people[roll(2)].think = 'thought ' + n.tick; n.people[0].hp -= .125; n.notes[roll(9) + ',2'] = { left: roll(5) }; n.recent = [...n.recent, [n.tick, ['Ash', 'Wren'][roll(2)] + ' eats.']].slice(-60); return n; };
  const frame = t => { while (film.length <= t) film.push(turn(film.at(-1))); return JSON.parse(JSON.stringify(film[t])); };
  home = { from: 340, last: 1e6, frame, lines: () => Array.from({ length: 1100 }, (_, i) => ({ tick: i >> 2, kind: 'world', text: 'Turned the weather, time ' + i })), docs: { ground: () => ['grass', 'water'], tree: () => ({ made: 3 }), days: () => [] }, each: { life: n => Array.from({ length: 300 }, (_, t) => [t, n + ' eats.']) } };
}
// What Josh does in private, mixed into everything the feed is given
const wishes = [{ tick: 300, kind: 'asked', text: `You asked: "${WISH}"` }, { tick: 300, kind: 'world', text: `Tried to ${WISH}, but nothing came of it.`, why: WISH }, { tick: 300, kind: 'world', text: 'Healed somebody.', why: WISH }];
const lines = () => [...home.lines(), ...wishes], asked = f => f && { ...f, reply: { tick: 1, asked: WISH, did: WISH }, steer: WISH, paused: false }, times = new Map();
const frame = t => asked(home.frame(t)), truth = t => { if (!times.has(t)) times.set(t, JSON.parse(JSON.stringify(home.frame(t)))); if (times.size > 700) times.delete(times.keys().next().value); return times.get(t); };
const fixed = Object.fromEntries(Object.entries(home.docs).map(([k, f]) => [k, JSON.parse(JSON.stringify(f()))])), once = { ...home.docs, ground: (g => () => g)(home.docs.ground()), facts: (g => () => g)({ things: { tree: 'tall' } }) };
let note = null; const pc = (more = {}) => feeder({ url: BASE, secret: SECRET, world: { seed: 7, born: 1 }, frame, lines, docs: once, each: home.each, note: v => v === undefined ? note : note = JSON.parse(JSON.stringify(v)), every: 30, most: 400, log: t => process.env.LOUD && console.log('  pc:', t), ...more });

// ---- the Worker
let wrangler = null; const noise = [];
async function start(more = []) {
  wrangler = spawn('nice', ['-n', '15', 'npx', '--yes', 'wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', PORT, '--inspector-port', PORT + 1, '--persist-to', disk, '--show-interactive-dev-session=false', '--var', 'SECRET:' + SECRET, '--var', 'PACE:0', ...more].map(String), { cwd: here, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  for (const s of [wrangler.stdout, wrangler.stderr]) s.on('data', d => noise.push(String(d))); const me = wrangler; await until(async () => { assert.equal(me.exitCode, null, noise.join('').slice(-2000)); return (await fetch(BASE + '/hello').catch(() => null))?.ok; }, 'wrangler', 50000);
}
async function stop() { const w = wrangler; wrangler = null; if (!w) return; const gone = new Promise(r => w.on('exit', r)); try { process.kill(-w.pid, 'SIGTERM'); } catch { } await Promise.race([gone, wait(6000)]); try { process.kill(-w.pid, 'SIGKILL'); } catch { } }

// ---- visitors. Every line they have is kept, so that it can be cut, and so is everything that arrives
const plugs = [], arrived = []; const Native = WebSocket;
globalThis.WebSocket = class extends Native { constructor(u) { super(u, { headers: { Origin: SITE } }); plugs.push(this); this.addEventListener('message', e => arrived.push(e.data)); } };
const visitor = () => { const v = watch(BASE, what => { if (what === 'live') { v.saw.push(v.live.tick); v.frames.push(v.live); } }); v.saw = []; v.frames = []; v.plug = plugs.at(-1); return v; };
const bare = f => { const { at, from, log, lines, docs, ...rest } = f; return rest; }, right = f => assert.deepStrictEqual(bare(f), truth(f.tick), 'tick ' + f.tick);
const call = (path, o = {}) => new Promise((done, fail) => { const q = raw(BASE + path, { method: o.method || 'GET', headers: o.headers || {}, agent: false }, r => { const b = []; r.on('data', d => b.push(d)).on('end', () => done({ status: r.statusCode, headers: r.headers, raw: r.rawHeaders, body: Buffer.concat(b) })); }); q.on('upgrade', (r, s) => { s.destroy(); done({ status: 101, headers: r.headers, body: Buffer.alloc(0) }); }); q.on('error', fail); q.end(o.body); });
const snapshot = async () => { await wait(5200); const hello = (await call('/hello')).body.toString(), { world } = JSON.parse(hello); return hello + (await call(`/${world}/now`)).body.toString('base64'); };    // after what's kept at the edge has run out

let feed = null, a = null; const bytes = { live: [], key: [], reel: [] };
try {
  await start(['--var', 'MOST:60000000']);
  await test('before the PC has sent anything there is nothing to see, and nothing breaks', async () => { const v = visitor(); await until(() => v.reels && v.plug.readyState === 1, 'a line'); await wait(200); assert.equal(v.live, null); assert.equal(v.world, null); assert.equal(await v.at(5), null); assert.deepEqual(await v.log(), []); a = v; });
  let T = home.from; feed = pc(); const go = async (n = 1) => { for (let i = 0; i < n; i++) { T++; feed.tick(T); const t = T; await until(() => feed.stats.tick === t, 'tick ' + t); } };
  await test('every tick reaches somebody who watches, and is the same as at home', async () => {
    feed.tick(T); await until(() => a.live?.tick === T, 'the first tick'); await go(85); await until(() => a.live.tick === T, 'the newest tick');
    assert.deepEqual(a.saw, Array.from({ length: 86 }, (_, i) => home.from + i)); a.frames.forEach(right); return `${a.frames.length} ticks, over two keys`;
  });
  await test('somebody who comes late sees the same', async () => { const v = visitor(); await until(() => v.live?.tick === T, 'late'); right(v.live); assert.deepStrictEqual(v.live.docs, a.live.docs); await go(3); await until(() => v.live.tick === T, 'later'); v.frames.forEach(right); v.close(); });
  await test('somebody who drops out and comes back sees the same, without the whole frame again', async () => {
    const before = arrived.length; a.plug.close(); await until(() => a.lost, 'the line to drop'); await go(4); await until(() => !a.lost && a.live.tick === T, 'coming back'); right(a.live); a.plug = plugs.at(-1); const big = arrived.slice(before).filter(d => d instanceof ArrayBuffer); for (const b of big) for (const m of await read(b)) assert.ok(!m.frame, 'no whole frame');
    a.plug.close(); await until(() => a.lost, 'the line to drop'); await go(64); await until(() => !a.lost && a.live.tick === T, 'coming back after a new key'); right(a.live); a.plug = plugs.at(-1); await go(2); await until(() => a.live.tick === T, 'on'); a.frames.forEach(right);
  });
  await test('the Worker goes away and comes back, and everybody carries on', async () => {
    await stop(); T += 7; feed.tick(T); await wait(900); assert.ok(feed.stats.tick < T); assert.ok(a.lost); await start(['--var', 'MOST:60000000']); await until(() => feed.stats.tick === T, 'the PC', 20000); await until(() => !a.lost && a.live.tick === T, 'the visitor', 40000); right(a.live); a.plug = plugs.at(-1);
  });
  await test('the PC starts again in the middle of things, and everybody carries on', async () => { feed.close(); feed = pc(); feed.tick(T); await until(() => feed.stats.tick === T, 'the PC'); await go(2); await until(() => a.live.tick === T, 'the visitor'); a.frames.forEach(right); });
  await test('going back gives exactly the frames that were kept at home', async () => {
    const top = s => Math.floor((T + s) / (60 * s)) * 60 * s - s; await until(() => a.reels[1]?.[1] === top(1) && a.reels[1][0] === 0 && a.reels[5]?.[1] === top(5), 'all reels');
    const fresh = visitor(); await until(() => fresh.live, 'a visitor'); assert.equal(fresh.live.from, 0); const real = globalThis.fetch, asked = []; globalThis.fetch = (u, o) => { asked.push(new URL(u).pathname); return real(u, o); };
    let skipped = 0; for (let t = 0; t <= T; t++) { const f = await fresh.at(t); right(f); if (f.tick !== t) { skipped++; assert.ok(t > top(1) && f.tick < t); } } assert.ok(skipped <= 6); const one = asked.length; for (let t = 0; t <= top(5); t += 5) right(await fresh.at(t, 5)); for (let t = 0; t <= top(5); t += 15) right(await fresh.at(t, 15)); const two = asked.length - one; globalThis.fetch = real; assert.equal(one, (top(1) + 1) / 60 + 1); assert.ok(two <= 2 * (top(5) + 5) / 300);
    for (const p of asked) { const r = await call(p), d = p.includes('/reel/') ? await unpack(r.body) : null; if (d) { bytes.reel.push(r.body.length / d.step); assert.match(r.headers['cache-control'], /immutable/); } } fresh.close(); return `${T + 1} frames in ${one} requests, every fifth in ${two}`;
  });
  await test('everything else the page needs is there and the same as at home', async () => {
    await go(2); await until(() => a.live.tick === T && a.live.docs['life/' + truth(T).people[0].name], 'lives'); for (const k in fixed) assert.deepStrictEqual(await a.doc(k), fixed[k], k); assert.deepEqual(await a.doc('facts'), { things: { tree: 'tall' } }); assert.equal(await a.doc('nothing'), null);
    const name = truth(T).people[0].name, life = await a.life(name), all = home.each.life(name).slice(-2000); assert.deepStrictEqual(life.slice(0, all.length), JSON.parse(JSON.stringify(all))); const log = await a.log(); assert.deepStrictEqual(log, JSON.parse(JSON.stringify(sender.told(lines())))); assert.equal(log.at(-1).text, 'Healed somebody.'); return `${Object.keys(a.live.docs).length} documents, ${log.length} lines of log`;
  });
  await test('what Josh asks for is in nothing anybody can get', async () => {
    let n = 0; const clean = x => { n++; const t = typeof x === 'string' ? x : JSON.stringify(x); for (const no of [WISH, '"asked"', '"steer"', '"reply"', '"paused"', SECRET]) assert.ok(!t.includes(no), no); };
    for (const d of arrived) if (typeof d === 'string') clean(d); else for (const m of await read(d)) { clean(m); if (!m.frame) bytes.live.push(d.byteLength); } for (const d in a.live.docs) clean(await a.doc(d)); for (const s of [1, 5]) for (let i = 0; i <= a.reels[s][1] / 60 / s; i++) { const r = await call(`/${a.world}/reel/${s}/${i}`); if (r.status === 200) clean(await unpack(r.body)); }
    const b = (await call(`/${a.world}/now`)).body; bytes.key.push(b.readUInt32BE(0)); for (const m of await read(new Uint8Array(b).buffer)) clean(m); return `${n} answers and messages`;
  });

  // ---- visitors who want more than to watch
  const paths = ['/', '/push', '/push/', '/push?x=1', '/live', '/hello', '/steer', '/pause', '/health', '/at/5', '/tree', '/log', '/admin', `/${a.world}/now`, `/${a.world}/reel/1/0`, `/${a.world}/doc/${a.live.docs.ground}`, '/cdn', '/%2e%2e/push', '//push', '/PUSH'];
  await test('no method, address or header changes anything', async () => {
    const before = await snapshot(), seen = arrived.length, body = Buffer.from(JSON.stringify({ steer: 'MARK-7', paused: true })); let n = 0;
    for (const path of paths) for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'PROPFIND', 'OPTIONS', 'HEAD', 'GET']) for (const extra of [{}, { authorization: 'Bearer MARK-7' }, { authorization: SECRET, 'x-http-method-override': 'POST' }, { origin: 'https://joshg.us', 'content-type': 'application/json', cookie: 'MARK-7=1', 'x-forwarded-for': 'MARK-7', 'x-original-url': '/push' }]) {
      const sends = !['GET', 'HEAD', 'OPTIONS'].includes(method), r = await call(path, { method, headers: { ...extra, ...(sends && { 'content-length': body.length }) }, body: sends ? body : undefined }); n++;
      if (sends) assert.equal(r.status, 404, `${method} ${path}`); else assert.ok([200, 204, 404].includes(r.status), `${method} ${path} ${r.status}`); const text = JSON.stringify(r.raw) + (r.headers['content-type'] === 'application/json' || r.status !== 200 ? r.body : ''); assert.ok(!text.includes('MARK-7'), 'says back what was sent'); assert.equal(r.headers['set-cookie'], undefined);
      { assert.equal(r.headers['x-content-type-options'], 'nosniff', `${method} ${path}`); assert.match(r.headers['content-security-policy'], /default-src 'none'/); } if (r.status === 404) assert.equal(r.body.length, 0);
    } assert.equal(await snapshot(), before); assert.equal(arrived.length, seen, 'and nobody heard of it'); return `${n} requests`;
  });
  await test('a wrong secret looks like a wrong address', async () => {
    const look = async (path, headers) => { const r = await call(path, { method: 'POST', headers: { ...headers, 'content-length': 3 }, body: 'abc' }); return JSON.stringify([r.status, r.raw.filter((_, i, l) => l[i - i % 2].toLowerCase() !== 'date'), r.body.toString()]); }, wrong = await look('/nowhere', {});
    for (const [path, h] of [['/push', {}], ['/push', { authorization: 'Bearer wrong' }], ['/push', { authorization: 'Bearer ' + SECRET.slice(0, -1) }], ['/push', { authorization: 'Bearer ' + SECRET + 'b' }], ['/push', { authorization: 'Bearer undefined' }], ['/push', { authorization: 'Bearer ' }], ['/hello', { authorization: 'Bearer ' + SECRET }], ['/push?a', { authorization: 'Bearer ' + SECRET }]]) assert.equal(await look(path, h), wrong);
  });
  await test('even with the secret, nonsense changes nothing', async () => {
    const before = await snapshot(), auth = { authorization: 'Bearer ' + SECRET }, pack = (h, ...b) => { const t = Buffer.from(typeof h === 'string' ? h : JSON.stringify(h)), s = Buffer.alloc(4); s.writeUInt32BE(t.length); return Buffer.concat([s, t, ...b]); }, id = 'a'.repeat(12), x = Buffer.from('x');
    for (const [want, body] of [[400, Buffer.from('')], [400, Buffer.from('abc')], [400, Buffer.alloc(40, 255)], [400, pack('{')], [400, pack({ world: a.world })], [400, pack({ world: a.world, parts: [] })], [400, pack({ world: a.world, parts: [['reel', 5, 1, 1]] }, x)], [400, pack({ world: a.world, parts: [['reel', 1, 3, 1]] }, x)], [400, pack({ world: a.world, parts: [['reel', 1, 1, -1]] }, x)], [400, pack({ world: "x' OR 1", start: true, key: id, first: 0, tick: 0, parts: [['full', 1]] }, x)], [410, pack({ world: id, key: id, first: 0, tick: 0, parts: [['full', 1]] }, x)], [409, pack({ world: a.world, key: id, first: 0, tick: 1, parts: [['live', 1]] }, x)]]) assert.equal((await call('/push', { method: 'POST', headers: { ...auth, 'content-length': body.length }, body })).status, want);
    assert.equal((await call('/push', { method: 'POST', headers: { ...auth, 'content-length': 17e6 }, body: Buffer.alloc(17e6) })).status, 413); assert.equal(await snapshot(), before);
  });
  await test('whoever says anything on the line is shown out, and nobody else notices', async () => {
    const before = await snapshot(), seen = a.saw.length;
    for (const say of ['hello', 'PING', 'ping ', '', JSON.stringify({ steer: 'MARK-7' }), new Uint8Array([1, 2, 3]), new Uint8Array(0), 'x'.repeat(2e6)]) { const w = new Native(`${BASE.replace('http', 'ws')}/live`, { headers: { Origin: SITE } }), got = []; w.binaryType = 'arraybuffer'; w.onmessage = e => got.push(e.data); await new Promise((r, no) => { w.onopen = r; w.onerror = no; }); await until(() => got.length >= 2, 'a picture'); const n = got.length, over = new Promise(r => w.onclose = r); w.send(say); assert.equal((await over).code, 1008); assert.ok(got.length <= 3 && !JSON.stringify(got.slice(n)).includes('MARK-7')); }
    const w = new Native(`${BASE.replace('http', 'ws')}/live`, { headers: { Origin: SITE } }); let pong = 0; w.onmessage = e => { if (e.data === 'pong') pong++; }; await new Promise(r => w.onopen = r); w.send('ping'); await until(() => pong === 1, 'pong'); assert.equal(w.readyState, 1); w.close(); assert.equal(await snapshot(), before); assert.equal(a.saw.length, seen); assert.equal(a.plug.readyState, 1); await go(); await until(() => a.live.tick === T, 'on'); right(a.live);
  });
  await test('only the site and a copy of it on localhost get in', async () => {
    const up = o => call('/live', { headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==', ...(o && { origin: o }) } });
    for (const o of ['https://joshg.us', 'http://localhost:8000', 'http://localhost']) { assert.equal((await up(o)).status, 101, o); assert.equal((await call('/hello', { headers: { origin: o } })).headers['access-control-allow-origin'], o); }
    for (const o of ['https://evil.example', 'https://joshg.us.evil.example', 'https://evil-joshg.us', 'http://joshg.us', 'http://localhost.evil.example', 'http://localhost:80@evil.example', 'null', '*', '']) { assert.equal((await up(o)).status, 404, o); assert.equal((await call('/hello', { headers: { origin: o } })).headers['access-control-allow-origin'], undefined, o); } assert.match((await call('/hello')).headers.vary, /Origin/);
    const r = await call('/hello', { method: 'OPTIONS', headers: { origin: 'https://joshg.us', 'access-control-request-method': 'POST' } }); assert.equal(r.status, 204); assert.equal(r.headers['access-control-allow-methods'], 'GET, HEAD'); assert.equal((await call('/live?have=' + 'a'.repeat(13), { headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==', origin: SITE } })).status, 404);
  });
  await test('the code never looks at who is asking', () => { const code = readFileSync(here + 'src/index.js', 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, ''), conf = readFileSync(here + 'wrangler.jsonc', 'utf8'); assert.ok(!/connecting|request\.cf\b|\.cf\b|real-ip|forwarded|console|user-agent|cookie/i.test(code)); assert.deepEqual([...code.matchAll(/headers\.get\('([^']+)'\)/g)].map(m => m[1]).filter((x, i, l) => l.indexOf(x) === i).sort(), ['Authorization', 'Content-Length', 'Origin', 'Upgrade']); assert.match(conf, /"observability": \{\s*"enabled": false/); assert.equal(String(patch), String(sender.patch), 'the page and the PC build frames the same way'); });

  await test('another world takes the place of the old one, and the old one can come back', async () => {
    const was = a.world, kept = note; feed.close(); note = null; const b = pc({ world: { seed: 7, born: 2 } }); b.tick(T - 50); await until(() => a.world !== was && a.live?.tick === T - 50, 'the other world'); right(a.live); assert.equal((await call(`/${was}/doc/${'a'.repeat(12)}`)).status, 404); b.close(); note = kept; feed = pc(); feed.tick(T); await until(() => a.world === was && a.live?.tick === T, 'the old world'); right(a.live); await until(() => a.reels[1]?.[0] === 0, 'all its reels', 30000); right(await a.at(3));
  });
  await test('when it is full the oldest reels make room, and the PC stops sending those', async () => {
    feed.close(); await stop(); const size = bytes.reel.length ? Math.max(...bytes.reel) : 0, most = Math.round(6 * size + 130000); rmSync(disk, { recursive: true, force: true }); await start(['--var', 'MOST:' + most]); note = null; T = 1500; feed = pc(); feed.tick(T); await until(() => a.live?.tick === T && a.reels[1]?.[1] === 1499, 'a full Worker', 40000); let was = -1; await until(async () => { const now = feed.stats.sent; await wait(2500); const same = now === was; was = now; return same; }, 'the PC to be done', 50000);
    const [from, to] = a.reels[1]; assert.ok(from > 0 && to === 1499, `${from} to ${to}`); right(await a.at(from)); right(await a.at(to)); assert.equal(await a.at(from - 1), null); const n = feed.stats.sent; T = 1560; feed.tick(T); await until(() => a.reels[1][1] === 1559, 'a new reel', 20000); assert.ok(a.reels[1][0] >= from); right(await a.at(1559)); assert.ok(feed.stats.sent - n < 8); assert.equal(feed.stats.failed, 0); return `room for ticks ${from} to ${to} in ${(most / 1e6).toFixed(1)} MB`;
  });
  const avg = l => (l.reduce((a, b) => a + b, 0) / l.length / 1000).toFixed(1); console.log(`     sizes: key ${avg(bytes.key)} KB, live message ${avg(bytes.live)} KB`);
  const errors = noise.join('').split('\n').filter(l => /error|uncaught|exception/i.test(l)); assert.deepEqual(errors, [], 'the Worker complained');
} catch (e) { console.error(e); if (process.env.LOUD) console.error(noise.join('').slice(-3000)); process.exitCode = 1; } finally { a?.close(); feed?.close(); await stop(); rmSync(disk, { recursive: true, force: true }); process.exit(); }
