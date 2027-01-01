// The page's side of the feed: keeps a line open, builds frames out of what comes
// in, and fetches the past in reels. No dependencies, works in a browser and in
// Node (which is how test.mjs uses it). The page can import this file as it is.
//
//   const world = watch('https://terrarium.joshg.us', what => { ... });
//   world.live          the newest frame, or null. On top of a frame's own parts it has: from (the first tick
//                       one can go back to), at (when it was sent, in ms), log (how many lines the log has),
//                       lines (the last 20 of them) and docs (which documents there are)
//   world.lost          true while there's no line. It tries again by itself, less and less often
//   await world.at(t, by)      the frame at tick t, or null. For a moment ago it can be the one before. by: how many ticks at a time it is being played. With by a
//                       multiple of 5 and t too, one request covers 300 ticks instead of 60
//   await world.doc('ground')  also 'facts', 'tree', 'days', 'diary/<name>', 'after/<name>'. null if there isn't any
//   await world.log()          everything the dungeon master did, as far as it's public
//   await world.life(name)     everything that happened to somebody, [[tick, text], ...]
//   world.close()
//
// what: 'live' a new tick, 'lost' the line dropped or came back, 'reels' there's more or less of the past.

export const unpack = async bytes => JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());

// What's in a message: one or more pieces, each with its length in four bytes before it
export const read = async b => { const out = []; for (let at = 0; at < b.byteLength;) { const n = new DataView(b).getUint32(at); out.push(await unpack(b.slice(at + 4, at + 4 + n))); at += 4 + n; } return out; };

// A frame from an older one and the difference. terrarium/feed.mjs explains the format and has the same function.
export function patch(a, d) {
  const out = { ...a };
  for (const k in d) {
    const c = d[k]; if (c === 0) { delete out[k]; continue; } if (Array.isArray(c)) { out[k] = c[0]; continue; } if (c.o) { out[k] = patch(a[k], c.o); continue; } if (c.a) { out[k] = Object.assign(a[k].slice(), patch(a[k], c.a)); continue; }
    const now = [], took = []; let i = 0; for (const n of c.l) if (Array.isArray(n)) now.push(...n); else if (n < 0) i -= n; else for (let e = i + n; i < e; i++) { took.push(now.length); now.push(a[k][i]); }
    for (const slot in c.c) { const [x, key] = slot.split('.'), s = c.c[slot]; for (let n = 0; n < s.length; n++) { const by = s.charCodeAt(n) - 80; if (!by) continue; const t = now[took[n]] = now[took[n]].slice(); if (key) t[x] = { ...t[x], [key]: t[x][key] + by }; else t[x] += by; } }
    for (const n in c.p) { const was = now[took[n]]; now[took[n]] = patch({ x: was }, { x: c.p[n] }).x; } out[k] = now;
  } return out;
}

const SPAN = 60, KEEP = 130;               // ticks in a reel; frames that came in live and are kept
const PING_MS = 60000, DEAD_MS = 150000;   // a line that has been silent for this long is gone
const WAIT_MS = 2000, MOST_MS = 300000;    // before trying again: twice as long every time, up to this

export function watch(url, tell = () => { }) {
  const base = url.replace(/\/+$/, ''), me = { live: null, lost: false, world: null, reels: {} };
  const seen = new Map(), reels = new Map(), docs = new Map();
  let ws = null, key = null, heard = 0, pinged = 0, tries = 0, closed = false, again = null, line = Promise.resolve(), log = [];
  const get = async path => { const r = await fetch(`${base}/${path}`).catch(() => null); return r?.ok ? r : null; };
  const lose = lost => { if (me.lost !== lost) { me.lost = lost; tell('lost'); } };

  // ---- the line
  function dial() {
    clearTimeout(again); if (closed) return; const mine = ws = new WebSocket(`${base.replace(/^http/, 'ws')}/live${key ? '?have=' + key.id : ''}`);
    mine.binaryType = 'arraybuffer'; heard = pinged = Date.now();
    mine.onmessage = e => { if (mine !== ws) return; heard = Date.now(); if (e.data !== 'pong') line = line.then(() => mine === ws && take(e.data)).catch(() => { if (mine === ws) { key = null; redial(); } }); };
    mine.onclose = () => { if (mine === ws) redial(); };
  }
  function redial() {
    const old = ws; ws = null; try { old?.close(); } catch { } if (closed) return; lose(true);
    if (tries++ > 1) still(); clearTimeout(again); again = setTimeout(dial, Math.min(MOST_MS, WAIT_MS * 2 ** (tries - 1)) * (.5 + Math.random() / 2));
  }
  // No line at all, because a network doesn't allow it or because it's full: at least a picture, every now and then
  async function still() { try { const r = await get('hello'); if (!r || ws?.readyState === 1) return; await take(await r.text()); await recent(); } catch { } }
  const beat = setInterval(() => {
    if (ws && Date.now() - heard > DEAD_MS) redial(); else if (ws?.readyState === 1 && Date.now() - pinged >= PING_MS) { pinged = Date.now(); ws.send('ping'); }
  }, 20000);
  const back = () => { if (document.visibilityState === 'visible' && (!ws || Date.now() - heard > PING_MS + 20000)) { tries = 0; redial(); dial(); } };      // a phone that wakes up
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', back);

  async function take(data) {
    if (typeof data === 'string') {
      const m = JSON.parse(data); if (m.v !== 1) throw new Error('a newer feed');
      if (m.world !== me.world) { me.world = m.world; key = newest = me.live = null; log = []; for (const c of [seen, reels, docs]) c.clear(); }
      me.reels = m.reels; tell('reels'); return;
    }
    for (const m of await read(data)) { const f = build(key, m); key = f.key; keep(m, f.frame); } show();
  }
  // What the last message makes of what's there. Everything builds on a key, and some messages say that they are the next one
  const build = (k, m) => {
    if (m.frame) return { frame: m.frame, key: { id: m.key, tick: m.tick, frame: m.frame } }; if (k?.id !== m.key) throw new Error('another key');
    const frame = patch(k.frame, m.change); return { frame, key: m.next ? { id: m.next, tick: m.tick, frame } : k };
  };
  let newest = null; const keep = (m, f) => { f = { ...f, ...m.more, at: m.at, from: me.reels[1]?.[0] ?? key.tick }; if (!seen.has(m.tick)) seen.set(m.tick, f); if (seen.size > KEEP) seen.delete(seen.keys().next().value); newest = f; };
  const show = () => { if (ws) { tries = 0; lose(false); } if (newest) { me.live = newest; tell('live'); } };

  // ---- the past
  // The ticks since the last key aren't in a reel yet. They come all together, and aren't asked for twice in a few seconds
  let asking = null; const recent = () => asking ||= (async () => {
    const r = me.world && await get(me.world + '/now'), all = r && await read(await r.arrayBuffer()); setTimeout(() => asking = null, 10000); if (!all) return;
    let k = null; for (const m of all) { const f = build(k, m); k = f.key; if (!key || (k.id !== key.id && m.tick > me.live?.tick)) key = k; if (!seen.has(m.tick)) keep(m, f.frame); } if (newest?.tick > (me.live?.tick ?? -1)) show();
  })().catch(() => { asking = null; });
  const reel = (step, n) => {
    const id = `${step}/${n}`; let r = reels.get(id); if (r) { reels.delete(id); reels.set(id, r); return r; }
    r = get(`${me.world}/reel/${id}`).then(async r => r && { ...await unpack(await r.arrayBuffer()), frames: [] }).catch(() => null); reels.set(id, r);
    r.then(x => { if (!x && reels.get(id) === r) reels.delete(id); }); if (reels.size > 4) reels.delete(reels.keys().next().value); return r;
  };
  me.at = async (t, by = 1) => {
    if (!me.live || t >= me.live.tick) return me.live; if (seen.has(t)) return seen.get(t);
    for (const step of [5, 1]) {
      const [a, b] = me.reels[step] || []; if (by % step || t % step || !(t >= a && t <= b)) continue;
      const r = await reel(step, Math.floor(t / (SPAN * step))); if (!r) continue; const i = (t - r.first) / step;
      while (r.frames.length <= i) { const c = r.changes[r.frames.length - 1], was = r.frames.at(-1); r.frames.push(!was ? r.frame : c ? patch(was, c) : was); } return r.frames[i];
    }
    // The PC skips ticks when it can't keep up. Until their reel is there, the one before has to do
    if (key && t >= key.tick) await recent(); for (let i = t; i >= key?.tick; i--) if (seen.has(i)) return seen.get(i); return null;
  };

  // ---- everything else
  me.doc = name => {
    const id = me.live?.docs[name]; if (!id) return Promise.resolve(null); let d = docs.get(id); if (d) return d;
    d = get(`${me.world}/doc/${id}`).then(async r => r && unpack(await r.arrayBuffer())).catch(() => null); docs.set(id, d); d.then(x => { if (!x) docs.delete(id); }); if (docs.size > 80) docs.delete(docs.keys().next().value); return d;
  };
  // After the first time there's nothing to fetch, as long as no more than 20 lines are new
  me.log = async () => {
    const live = me.live; if (!live) return []; const start = live.log - live.lines.length;
    if (log.length < start || log.length > live.log) { const pages = []; for (let p = 0; live.docs['log/' + p]; p++) pages.push(me.doc('log/' + p)); const got = await Promise.all(pages); if (got.some(p => !p)) return log; log = got.flat(); }
    if (log.length >= start && log.length < live.log) log = [...log, ...live.lines.slice(log.length - start)]; return log;
  };
  me.life = async name => {
    const was = await me.doc('life/' + name) || [], last = was.at(-1)?.[0] ?? -1, is = new RegExp(`(^|[^\\p{L}])${name.replace(/[.?]/g, '\\$&')}([^\\p{L}]|$)`, 'u');
    return [...was, ...(me.live?.recent || []).filter(([t, text]) => t > last && is.test(text))];
  };
  me.close = () => { closed = true; clearTimeout(again); clearInterval(beat); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', back); const old = ws; ws = null; try { old?.close(); } catch { } };
  dial(); return me;
}
