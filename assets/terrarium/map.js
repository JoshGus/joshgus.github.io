// The map: where you are looking, everything that moves, light and weather, and what people say above their heads.
import * as A from './art.js?v=078f07fa';
import * as L from './land.js?v=078f07fa';
import { S, $, el, svg, on, tell, color, person, caught, follow, pickTile, pickTown, pickHunt, town, parties, party, goal, middle, counted, cap, list, NAMES, VERB, DAY } from './state.js?v=078f07fa';
import { see, symbol, needsOf, alone, dangers, trades } from './layers.js?v=078f07fa';
const T = A.T, calm = matchMedia('(prefers-reduced-motion: reduce)');
let cv, g, W = 0, H = 0, dpr = 1, all = 5, N = 0;                                            // size on screen, and how big a tile is with the whole island in view
export const cam = { x: 0, y: 0, k: 0, loose: false, who: null };
const NEAR = 8, MOST = 72, near = () => cam.k >= NEAR, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------- pieces of ground, kept while they're useful
let want = [], have = new Map(), far = null, farText = [], sheet = null, across = 0;
function refresh(season) {
  if (L.setYear(season)) { have.clear(); farText = []; sheet = null; }
  if (!sheet) { sheet = new OffscreenCanvas(N * 8, N * 8); const x = sheet.getContext('2d'); x.imageSmoothingEnabled = true; x.drawImage(L.rough(), 0, 0, N * 8, N * 8); }
  want = L.pieces(S.w);
}
function piece(i) { const h = have.get(i); if (h && h.text === want[i]) { have.delete(i); have.set(i, h); return h; } return null; }
function bake(i) {
  const cx = i % across, cy = Math.floor(i / across), c = L.paint(cx, cy, want[i]); have.delete(i); have.set(i, { text: want[i], c });
  const x = sheet.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'medium'; x.drawImage(c, cx * L.SMALL, cy * L.SMALL, L.SMALL, L.SMALL); farText[i] = want[i]; return have.get(i);
}
// Paint a few more pieces if there's time, the closest to the middle first. Says whether there's more to do
function work(list, ms) { const end = performance.now() + ms; let left = list.length; for (const i of list) { if (performance.now() > end) break; bake(i); left--; } return left > 0; }

// ------------------------------------------------------------- walking. Everybody goes from where they were to where they are, around what's in the way
const tracks = new Map(), PACE = { walk: 2.3, run: 4.4, sneak: 1.1 };
let solid = null, shown = null;
function way(x, y, X, Y) {
  const far = Math.max(Math.abs(X - x), Math.abs(Y - y)); if (far <= 1) return [[X, Y]]; const key = (a, b) => b * N + a, from = new Map([[key(x, y), null]]), line = [[x, y]], ok = (a, b) => a >= 0 && b >= 0 && a < N && b < N && !solid.has(key(a, b)) && S.ground[key(a, b)] !== 'wall';
  for (let n = 0; n < line.length && n < 600; n++) { const [a, b] = line[n]; if (a === X && b === Y) { const out = []; let k = key(a, b); while (k != null && k !== key(x, y)) { out.unshift([k % N, Math.floor(k / N)]); k = from.get(k); } return out; } for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const u = a + i, v = b + j; if (Math.max(Math.abs(u - x), Math.abs(v - y)) > far + 2 || from.has(key(u, v)) || (!ok(u, v) && !(u === X && v === Y))) continue; from.set(key(u, v), key(a, b)); line.push([u, v]); } }
  return [[X, Y]];
}
export function where(t, now) {
  if (!t.path) return t; const on = now - t.at; if (on <= 0) return { x: t.path[0][0], y: t.path[0][1], dir: t.dir, still: 1 }; let d = on / 1000 * t.speed;
  for (let i = 1; i < t.path.length; i++) { const [a, b] = t.path[i - 1], [c, e] = t.path[i], l = Math.hypot(c - a, e - b); if (d < l) { const u = d / l; t.dir = Math.abs(c - a) >= Math.abs(e - b) ? (c > a ? 'east' : 'west') : e > b ? 'south' : 'north'; if (c !== a) t.side = c > a ? 1 : -1; return { x: a + (c - a) * u, y: b + (e - b) * u, dir: t.dir, step: on / 1000 * t.speed }; } d -= l; }
  t.path = null; return t;
}
function walk(now) {
  const w = S.w, ahead = shown ? w.tick - shown.tick : 0, next = (ahead === 1 || S.playing && ahead > 1 && ahead < 6) && !document.hidden && !calm.matches, live = new Set();
  solid = new Set(); for (const [k, x, y] of w.things) if (S.facts?.things[k]?.solid || /wall$|^door$/.test(k)) solid.add(y * N + x);
  const one = (id, x, y, speed, late, face) => {
    live.add(id); const t = tracks.get(id); if (!t || !next || Math.hypot(t.x - x, t.y - y) > (S.playing ? 24 : 9)) { tracks.set(id, { x, y, dir: face || t?.dir || 'south', side: face === 'west' ? -1 : face === 'east' ? 1 : t?.side || (A.hash(id.length, x, y) > .5 ? 1 : -1) }); return; }
    if (t.x === x && t.y === y) { if (face && !t.path) t.dir = face; return; }
    const at = where(t, now), path = [[at.x, at.y], ...(near() && (seen(t.x, t.y) || seen(x, y)) ? way(t.x, t.y, x, y) : [[x, y]])]; let long = 0; for (let i = 1; i < path.length; i++) long += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    tracks.set(id, { ...t, x, y, path, at: S.playing ? now : now + late, speed: S.playing ? long / (S.every * .00094) : Math.max(speed, long / 4.5) });
  };
  for (const p of w.people) if (p.alive) { const t = tracks.get(p.name); one(p.name, p.x, p.y, PACE[p.pace] || 2.3, A.hash(p.x, p.y, w.tick) * 600, t && (t.x !== p.x || t.y !== p.y) ? null : p.face); }
  for (const b of w.beasts) one('#' + b[3], b[1], b[2], b[4]?.angry ? 4.6 : 2.6, A.hash(b[3], w.tick) * 2600);
  for (const k of tracks.keys()) if (!live.has(k)) tracks.delete(k); shown = { tick: w.tick };
}
const seen = (x, y) => Math.abs(x - cam.x) < W / cam.k / 2 + 3 && Math.abs(y - cam.y) < H / cam.k / 2 + 3;

// ------------------------------------------------------------- the view
function settle() {
  cam.k = clamp(cam.k || all, all, MOST); const a = W / cam.k / 2, b = H / cam.k / 2;
  cam.x = N <= a * 2 ? N / 2 : clamp(cam.x, a, N - a); cam.y = N <= b * 2 ? N / 2 : clamp(cam.y, b, N - b);
}
function size() {
  const r = cv.getBoundingClientRect(), whole = cam.k <= all * 1.001; W = r.width; H = r.height; dpr = Math.min(devicePixelRatio || 1, 3); if (!W) return; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); g.imageSmoothingEnabled = false;
  if (N) { all = Math.min(W, H) / N; if (whole) cam.k = all; settle(); } words.at = null; poke();
}
let flight = null;
export function fly(to, ms = 420) { const k = clamp(to.k ?? cam.k, all, MOST); if (calm.matches || !ms) { Object.assign(cam, to, { k }); flight = null; } else flight = { from: { ...cam }, to: { x: to.x ?? cam.x, y: to.y ?? cam.y, k }, at: performance.now(), ms, hold: to.hold }; poke(); }
// The next step in or out, at a size where every pixel of the pictures is equally big
export function step(way) { const now = flight?.to.k || cam.k, full = [.25, .375, .5, .75, 1, 1.5, 2, 3, 4, 6, 8].map(n => n * T / dpr).filter(k => k > all * 1.15 && k <= MOST), list = [all, ...full], k = way > 0 ? list.find(k => k > now * 1.05) : list.findLast(k => k < now * .95); if (k) fly({ k, hold: 1 }, 260); }
export const whole = () => { cam.loose = false; if (S.follow) follow(null); if (S.hunt) pickHunt(null); cam.who = null; fly({ x: N / 2, y: N / 2, k: all }); };
// So that a whole settlement fits on the screen
export const fit = (x, y, r) => { cam.loose = true; cam.who = null; fly({ x: x + .5, y: y + .5, k: clamp(Math.min(W, H) / (2 * r + 7), all, 40) }); };
export const look = (x, y, k = 32) => { cam.loose = true; fly({ x: x + .5, y: y + .5, k: Math.max(cam.k, k) }); };
function zoom(f, px, py) { const was = cam.k, k = clamp(was * f, all, MOST); flight = null; cam.x += (px - W / 2) * (1 / was - 1 / k); cam.y += (py - H / 2) * (1 / was - 1 / k); cam.k = k; if (S.follow || S.hunt) cam.loose = true; poke(); }
// Whoever is being followed: one person, or a group that's out hunting
const gang = (h, now) => h ? middle(h.folk.map(n => tracks.get(n)).filter(Boolean).map(t => where(t, now))) : null;
export const again = () => { cam.who = ''; cam.loose = false; poke(); };
function camera(now) {
  const one = S.follow || (S.hunt ? '/' + S.hunt : null); if (cam.who !== one) {
    cam.who = one; cam.loose = false; if (S.follow) { const p = person(S.follow); if (p && p.x != null) fly({ x: p.x + .5, y: p.y + .5, k: Math.max(cam.k, W < 600 ? 24 : 32) }, 600); }
    else if (one) { const h = party(S.hunt), c = gang(h, now); if (c) { const l = h.folk.map(n => tracks.get(n)).filter(Boolean), r = Math.max(5, ...l.map(t => Math.max(Math.abs(t.x - c.x), Math.abs(t.y - c.y))).filter(d => d < 18)); fly({ x: c.x + .5, y: c.y + .5, k: clamp(Math.min(W, H) / (2 * r + 6), all, 40) }, 600); } }
  }
  const t = !cam.loose && (S.follow ? tracks.get(S.follow) : null), to = t ? where(t, now) : !cam.loose && !S.follow && S.hunt ? gang(party(S.hunt), now) : null;
  if (flight) { const f = flight, u = Math.min(1, (now - f.at) / f.ms), e = u < .5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2; cam.k = Math.exp(Math.log(f.from.k) + (Math.log(f.to.k) - Math.log(f.from.k)) * e); cam.x = f.from.x + ((to ? to.x + .5 : f.to.x) - f.from.x) * e; cam.y = f.from.y + ((to ? to.y + .5 : f.to.y) - f.from.y) * e; if (u === 1) flight = null; }
  else if (to) { cam.x += (to.x + .5 - cam.x) * .16; cam.y += (to.y + .5 - cam.y) * .16; }
  settle(); return !!flight || !!to && Math.hypot(to.x + .5 - cam.x, to.y + .5 - cam.y) > .02 && N * cam.k > W;
}

// ------------------------------------------------------------- drawing
let z = 1, left = 0, top = 0;                                                                // real pixels per tile, and where the view starts
const roofsOf = () => { const w = S.w, tops = [...(w.homes || []).filter(h => !/pen|field/.test(h[4])).map(([x, y, a, b]) => [x, y, a, b]), ...(w.houses || []).filter(h => h[2] >= 4).map(([x, y]) => [x - 3, y - 3, 7, 7])], tiles = [...(w.roofs || []), ...(w.houses || []).filter(h => h[2] >= 4).flatMap(([x, y]) => Array.from({ length: 25 }, (_, i) => [x - 2 + i % 5, y - 2 + Math.floor(i / 5)]))]; return tiles.map(([x, y]) => { const h = tops.find(h => x >= h[0] && y >= h[1] && x < h[0] + h[2] && y < h[1] + h[3]); return [x, y, h && w.people.some(p => p.alive && p.x >= h[0] && p.y >= h[1] && p.x < h[0] + h[2] && p.y < h[1] + h[3])]; }); };
let roofs = [], fires = [], tall = new Map(), spots = new Map();
function still() { const w = S.w; roofs = roofsOf(); fires = w.things.filter(t => t[0] === 'fire' || t[0] === 'glowcaps' || t[0] === 'elamp' || t[0] === 'beacon').concat((w.falls || []).map(f => ['glow', f[0], f[1]]).slice(0, 6)).concat((w.hung || []).filter(h => h[2] === 'fireplacelit').map(h => ['hearth', h[0], h[1] + .6])); tall = new Map(); for (const t of w.things) if (A.TALL.has(t[0])) tall.set(t[2] * N + t[1], t); spots = new Map(); const n = {}; for (const p of w.people) if (p.alive) { const k = p.x + ',' + p.y; n[k] = (n[k] ?? -1) + 1; spots.set(p.name, [[0, 0], [5, 2], [-5, 2], [0, 4], [5, -3], [-5, -3]][n[k] % 6]); } }

function draw(now) {
  const moving = camera(now), w = S.w, wide = cam.k <= all * 1.01 && !S.follow && !S.hunt; if ($('all').hidden !== wide) $('all').hidden = wide;  z = near() ? Math.max(8, Math.round(cam.k * dpr)) : cam.k * dpr; left = Math.round(cam.x * z - cv.width / 2); top = Math.round(cam.y * z - cv.height / 2);
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = L.sea; g.fillRect(0, 0, cv.width, cv.height); let more = false, walks = false;
  const x0 = Math.max(0, Math.floor(left / z / L.C)), y0 = Math.max(0, Math.floor(top / z / L.C)), x1 = Math.min(across - 1, Math.floor((left + cv.width) / z / L.C)), y1 = Math.min(across - 1, Math.floor((top + cv.height) / z / L.C));
  if (near()) {
    const view = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) view.push(y * across + x);
    const cx = cam.x / L.C - .5, cy = cam.y / L.C - .5, miss = view.filter(i => !piece(i)).sort((a, b) => Math.hypot(a % across - cx, Math.floor(a / across) - cy) - Math.hypot(b % across - cx, Math.floor(b / across) - cy));
    if (miss.length) more = work(miss, flight || held.size ? 9 : 26); const s = L.C * z;
    for (const i of view) { const x = i % across, y = Math.floor(i / across), h = have.get(i); g.imageSmoothingEnabled = !h || z < T; if (h) g.drawImage(h.c, x * s - left, y * s - top, s, s); else g.drawImage(sheet, x * L.SMALL, y * L.SMALL, L.SMALL, L.SMALL, x * s - left, y * s - top, s, s); }
    const room = Math.max(40, view.length * 1.6); while (have.size > room) have.delete(have.keys().next().value);
    walks = close(now, w);
  } else {
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'medium'; g.drawImage(sheet, -left, -top, N * z, N * z);
    const old = []; for (let i = 0; i < want.length; i++) if (farText[i] !== want[i]) old.push(i); if (old.length) { const c = across / 2; if (farText.length < 20) old.sort((a, b) => Math.hypot(a % across - c, Math.floor(a / across) - c) - Math.hypot(b % across - c, Math.floor(b / across) - c)); more = work(old, flight || held.size ? 5 : 14); while (have.size > 40) have.delete(have.keys().next().value); }
    walks = distant(now, w);
  }
  light(w, now); if (S.follow) sight(w); weather(w, now); walks = skies(w, now) || walks; place(w, now); over1(w, now); marks(w, now); g.setTransform(1, 0, 0, 1, 0, 0); words(now);
  return moving || more || walks || held.size ? 'fast' : near() ? 'slow' : '';
}
// Close by: every animal and person as they are
function close(now, w) {
  const q = z / T, list = []; let walks = false; g.setTransform(q, 0, 0, q, -left, -top); g.imageSmoothingEnabled = z < T; const X0 = left / z - 2, Y0 = top / z - 2, X1 = (left + cv.width) / z + 2, Y1 = (top + cv.height) / z + 3, inside = (x, y) => x > X0 && y > Y0 && x < X1 && y < Y1, step = Math.floor(now / 190);
  for (const [x, y, k] of w.floors || []) if (inside(x, y)) g.drawImage(A.floor(k), x * T, y * T);
  // The round the guards of a place walk, and where the last alarm was
  for (const t of w.towns || []) { const r = t[7]; if (!r) continue; if (see.rounds && r.roles.guard?.length && r.round.length > 2) { g.setLineDash([2, 5]); g.lineWidth = 1; g.strokeStyle = 'rgba(248,208,90,.8)'; g.beginPath(); r.round.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * T + 8, y * T + 8)); g.closePath(); g.stroke(); g.setLineDash([]); } if (r.alert) { g.strokeStyle = '#b3261e'; g.lineWidth = 2; g.beginPath(); g.arc(r.alert[0] * T + 8, r.alert[1] * T + 8, 14 + Math.sin(now / 200) * 3, 0, 7); g.stroke(); } }
  for (const [x, y] of w.blood || []) if (inside(x, y)) { g.fillStyle = 'rgba(160,30,24,.8)'; g.fillRect(x * T + 4, y * T + 9, 4, 2); g.fillRect(x * T + 9, y * T + 12, 3, 2); g.fillRect(x * T + 7, y * T + 6, 2, 1); }
  for (const [x, y] of w.rafts || []) if (inside(x, y)) g.drawImage(A.thing('raft'), x * T - 2, y * T);
  for (const h of w.homes || []) if (!h[6] && inside(h[0] + 2, h[1] + 2)) { g.setLineDash([4, 3]); g.lineWidth = 1; g.strokeStyle = 'rgba(253,245,234,.85)'; g.strokeRect(h[0] * T + .5, h[1] * T + .5, h[2] * T - 1, h[3] * T - 1); g.setLineDash([]); }
  for (const [x, y] of w.loose || []) if (inside(x, y)) { g.fillStyle = '#8b847b'; for (const [a, b] of [[3, 5], [9, 3], [11, 10], [5, 11]]) g.fillRect(x * T + a, y * T + b, 2, 2); }
  // A tree in front of somebody is drawn again over them, but only where they stand. People stay visible through it
  const behind = (ax, ay, x, y, wide, high, thin = 1) => { const a = Math.floor(ax), b = Math.ceil(ay + .3), l = []; for (let j = b; j <= b + 2; j++) for (let i = a - 1; i <= a + 2; i++) { const t = tall.get(j * N + i); if (t) l.push(t); } if (!l.length) return; g.save(); g.beginPath(); g.rect(x - wide / 2 - 1, y - high - 1, wide + 2, high + 3); g.clip(); for (const t of l) L.put(g, t[0], t[1], t[2], t[3], thin); g.restore(); };
  // What lies on a chest or a cellar is inside it
  const packed = new Set((w.boxes || []).filter(b => b[2] !== 'pit').map(b => b[0] + ',' + b[1]));
  for (const [x, y] of w.piles || []) if (inside(x, y) && !packed.has(x + ',' + y)) list.push([y * T + 9, () => { const s = A.thing('pile'); g.drawImage(s, x * T + 1, y * T + 5); behind(x, y, x * T + 8, y * T + 16, 14, 11); }]);
  for (const t of fires) if (t[0] === 'fire' && inside(t[1], t[2])) list.push([t[2] * T + 14, () => { const s = A.fire(step + t[1]); g.drawImage(s, t[1] * T + 8 - s.width / 2, t[2] * T + 15 - s.height); }]);
  for (const b of w.beasts) {
    const t = tracks.get('#' + b[3]); if (!t) continue; const at = where(t, now); if (t.path) walks ||= inside(at.x, at.y); if (!inside(at.x, at.y)) continue; const [k, , , , m = {}] = b;
    list.push([at.y * T + 12, () => { const s = A.beast(k, at.step ? Math.floor(at.step * 3) % 2 : 0), big = m.title ? 1.6 : m.young ? .66 : 1, x = at.x * T + 8, y = at.y * T + 15, wet = k === 'fish', bw = s.width * big, bh = s.height * big; if (m.title) { g.fillStyle = 'rgba(246,201,69,.4)'; g.beginPath(); g.ellipse(x, y - 2, bw * .62, bw * .26, 0, 0, 7); g.fill(); } else if (!wet) L.shadow(g, x, y - 1, bw * .36);
      g.save(); g.translate(x, y); if (t.side < 0) g.scale(-1, 1); g.globalAlpha = wet ? .62 : 1; g.drawImage(s, -bw / 2, -bh, bw, bh); g.restore(); if (m.tame) { g.fillStyle = color(m.tame); g.fillRect(x - 4, y, 8, 2); } if (m.stuck) g.drawImage(A.thing('snare'), x - 8, y - 14); if (m.z) doze(x + bw * .3, y - bh, now + b[3] * 300); behind(at.x, at.y, x, y, bw, bh); if (m.angry && !m.z) bang(x, y - bh - 7); }]);
  }
  for (const p of w.people) {
    if (!p.alive) continue; const t = tracks.get(p.name); if (!t) continue; const at = where(t, now), [ox, oy] = at.step ? [0, 0] : spots.get(p.name) || [0, 0]; if (t.path) walks ||= inside(at.x, at.y); if (!inside(at.x, at.y)) continue;
    list.push([at.y * T + 14 + oy, () => {
      const held = w.people.some(o => o.alive && o.carries === p.name), x = (p.up ? p.up[0] : at.x) * T + 8 + (held ? 5 : p.up ? 0 : ox), y = (p.up ? p.up[1] : at.y) * T + 15 + (held ? -7 : p.up ? -14 : oy), lost = p.injuries.filter(i => i.what === 'lost').map(i => i.part), n = p.size ?? 1, k = n < 1 ? .42 + n * .5 : 1, s = A.person({ shirt: color(p.name), name: p.name, dir: at.dir, f: at.step ? Math.floor(at.step * 3.2) % 4 : 0, woman: p.sex === 'woman', old: p.stage === 'old', marks: A.marksOf(p.injuries), lost, hat: p.wearing?.some(h => /hat|cap/.test(h)) }), sw = s.width * k, sh = s.height * k;
      if (p.name === S.follow) { g.strokeStyle = '#fdf5ea'; g.lineWidth = 1.6; g.beginPath(); g.ellipse(x, y - 1, 9, 4, 0, 0, 7); g.stroke(); } L.shadow(g, x, y - 1, 6 * k);
      if (p.asleep || p.down != null) { g.save(); g.translate(x, y - 6); g.rotate(-Math.PI / 2); g.drawImage(A.person({ shirt: color(p.name), name: p.name, dir: 'south', f: 0, woman: p.sex === 'woman', old: p.stage === 'old', marks: A.marksOf(p.injuries), lost }), -sw / 2, -sh / 2, sw, sh); g.restore(); if (p.down != null) bang(x, y - 20); else doze(x + 8, y - 13, now + p.x * 400); return; }
      if (p.rides) { const h = A.beast('horse', at.step ? Math.floor(at.step * 3) % 2 : 0); g.save(); g.translate(x, y); if (at.dir === 'west') g.scale(-1, 1); g.drawImage(h, -h.width / 2, -h.height); g.restore(); g.drawImage(s, 0, 0, s.width, s.height - 5, x - sw / 2, y - sh - 9, sw, sh - 5 * k); } else g.drawImage(s, x - sw / 2, y - sh, sw, sh);
      behind(at.x, at.y, x, y, sw + 4, sh + 2, .4); if (p.working != null && step % 4 < 2) { g.fillStyle = '#f6c945'; g.fillRect(x + 6, y - 10, 1, 3); g.fillRect(x + 5, y - 9, 3, 1); }
      // Somebody who broke, or who rose above it
      const r = p.mood?.resolve; if (r) { const c = r[1] ? '#f6c945' : '#b3261e', a = Math.round(x), b = Math.round(y - sh - 5); g.fillStyle = '#1d1712'; for (const [i, j, n] of [[-3, 0, 7], [-2, -1, 5], [-2, 1, 5], [-1, -2, 3], [-1, 2, 3], [0, -3, 1], [0, 3, 1]]) g.fillRect(a + i, b + j, n, 1); g.fillStyle = c; for (const [i, j, n] of [[-2, 0, 5], [-1, -1, 3], [-1, 1, 3], [0, -2, 1], [0, 2, 1]]) g.fillRect(a + i, b + j, n, 1); }
    }]);
  }
  list.sort((a, b) => a[0] - b[0]); for (const l of list) l[1]();
  for (const [x, y, busy] of roofs) if (inside(x, y)) { g.globalAlpha = busy ? .2 : .95; g.drawImage(A.thing('roof'), x * T, y * T - 5); } g.globalAlpha = 1; for (const [x, y, k] of w.hung || []) if (inside(x, y)) g.drawImage(A.hung(k), x * T, y * T - 2); return walks;
}
const bang = (x, y) => { g.fillStyle = '#1d1712'; g.fillRect(x - 2, y - 1, 4, 9); g.fillStyle = '#e03a2c'; g.fillRect(x - 1, y, 2, 4); g.fillRect(x - 1, y + 5, 2, 2); };
const doze = (x, y, now) => { const u = now / 1600 % 1; g.globalAlpha = Math.sin(u * Math.PI); g.fillStyle = '#fdf5ea'; const a = Math.round(x + u * 3), b = Math.round(y - u * 5); g.fillRect(a, b, 4, 1); g.fillRect(a + 2, b + 1, 1, 1); g.fillRect(a + 1, b + 2, 1, 1); g.fillRect(a, b + 3, 4, 1); g.globalAlpha = 1; };
// From far off: people are dots with their names, and only the animals with a name of their own are marked
function distant(now, w) {
  let walks = false; const d = dpr, at = (x, y) => [x * z - left, y * z - top], HIDE = { fish: 1, bat: 1, snake: 1, squirrel: 1, bird: 1, rabbit: 1, crow: 1, duck: 1 };
  if (cam.k > 4) { g.fillStyle = 'rgba(52,38,26,.55)'; for (const b of w.beasts) if (!HIDE[b[0]]) { const [x, y] = at(b[1] + .5, b[2] + .5); g.fillRect(x - .8 * d, y - .6 * d, 1.7 * d, 1.3 * d); } }
  g.fillStyle = '#b3804a'; for (const h of w.homes || []) if (h[6]) { const [x, y] = at(h[0], h[1]); g.fillRect(x, y, h[2] * z, h[3] * z); }
  for (const t of fires) if (t[0] === 'fire') { const [x, y] = at(t[1] + .5, t[2] + .5); g.fillStyle = '#f08a26'; g.beginPath(); g.arc(x, y, 2.2 * d, 0, 7); g.fill(); }
  for (const b of w.beasts) if (b[4]?.title) { const [x, y] = at(b[1] + .5, b[2] + .5); g.fillStyle = '#f6c945'; g.strokeStyle = '#1d1712'; g.lineWidth = d; g.beginPath(); g.moveTo(x, y - 5 * d); g.lineTo(x + 5 * d, y); g.lineTo(x, y + 5 * d); g.lineTo(x - 5 * d, y); g.closePath(); g.fill(); g.stroke(); }
  for (const p of w.people) if (p.alive) { const t = tracks.get(p.name), a = t ? where(t, now) : p, [x, y] = at(a.x + .5, a.y + .5), me = p.name === S.follow; walks ||= !!t?.path; g.beginPath(); g.arc(x, y, 5 * d, 0, 7); g.fillStyle = color(p.name); g.fill(); g.lineWidth = (me ? 2.5 : 1.3) * d; g.strokeStyle = me ? '#fdf5ea' : '#1d1712'; g.stroke(); }
  return walks;
}
function place(w, now) {
  const t = S.town && town(S.town); if (!t) return; const [, , x, y, , folk, r] = t, d = dpr, close = near(); g.setTransform(1, 0, 0, 1, 0, 0); g.strokeStyle = 'rgba(248,208,90,.85)'; g.lineWidth = 1.6 * d; g.setLineDash([7 * d, 6 * d]); g.beginPath(); g.arc((x + .5) * z - left, (y + .5) * z - top, (r + 1.5) * z, 0, 7); g.stroke(); g.setLineDash([]);
  for (const h of w.homes || []) if (h[6] && folk.some(n => h[5] === n || h[11]?.live.includes(n))) g.strokeRect(h[0] * z - left, h[1] * z - top, h[2] * z, h[3] * z);
  g.lineWidth = 2 * d; for (const n of folk) { const p = person(n); if (!p?.alive) continue; const k = tracks.get(n), a = k ? where(k, now) : p, [ox, oy] = spots.get(n) || [0, 0], u = (a.x + .5) * z - left + (close ? ox * z / T : 0), v = (a.y + (close ? .92 : .5)) * z - top + (close ? oy * z / T : 0); g.beginPath(); if (close) g.ellipse(u, v, z * .42, z * .17, 0, 0, 7); else g.arc(u, v, 8 * d, 0, 7); g.stroke(); }
}
// Names, as long as they don't run into each other, and the tile that's picked
let labels = [], over = null; const same = (a, b) => !!a && !!b && a[0] === b[0] && String(a[1]) === String(b[1]);
const labelAt = (px, py, slack) => labels.find(([x, y, a, b, to]) => to && px * dpr >= x - slack * dpr && px * dpr <= x + a + slack * dpr && py * dpr >= y - slack * dpr && py * dpr <= y + b + slack * dpr)?.[4] || null;
function marks(w, now) {
  labels = [];
  g.setTransform(1, 0, 0, 1, 0, 0); const d = dpr, close = near(), names = []; if (S.tile) { const [x, y] = S.tile, r = Math.max(0, (14 * d - z) / 2), a = x * z - left - r, b = y * z - top - r, s = z + 2 * r; g.lineWidth = 1.5 * d; g.strokeStyle = '#1d1712'; g.strokeRect(a, b, s, s); g.strokeStyle = '#fdf5ea'; g.strokeRect(a - 1.5 * d, b - 1.5 * d, s + 3 * d, s + 3 * d); }
  for (const l of w.said || []) if (l.who === S.follow && close) { g.beginPath(); g.arc((l.x + .5) * z - left, (l.y + .5) * z - top, (l.reach + .5) * z, 0, 7); g.globalAlpha = .6; g.lineWidth = d; g.strokeStyle = '#fdf5ea'; g.setLineDash([5 * d, 5 * d]); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
  g.font = `600 ${(close ? 11.5 : 11) * d}px "Hanken Grotesk",sans-serif`; g.textAlign = 'center'; g.lineJoin = 'round'; const font = g.font, large = font.replace(/^600 [\d.]+px/, `700 ${13 * d}px`), mine = S.town && town(S.town);
  // A name goes up when nothing is in its way. With a symbol in front of it, that takes up room too
  const put = (text, x, y, c, to, pic) => {
    const wide = g.measureText(text).width, s = pic ? mark(1) : 0, r = [x - wide / 2 - 2 * d - s, y - 11 * d, wide + 4 * d + s, 14 * d, to]; if (names.some(n => r[0] < n[0] + n[2] && r[0] + r[2] > n[0] && r[1] < n[1] + n[3] && r[1] + r[3] > n[1])) return false; names.push(r); g.lineWidth = 3.2 * d; g.strokeStyle = 'rgba(29,23,18,.72)'; g.strokeText(text, x, y); g.fillStyle = c; g.fillText(text, x, y);
    if (pic) { g.imageSmoothingEnabled = false; g.drawImage(symbol(pic), Math.round(x - wide / 2 - s - 2 * d), Math.round(y - 4 * d - s / 2), s, s); } if (same(to, over)) g.fillRect(x - wide / 2, y + 2.5 * d, wide, 1.3 * d); return true;
  };
  // The names of settlements come first, so that nobody's own name covers them, and then whoever is out hunting
  g.font = large; for (const t of w.towns || []) { const [n, , x, y, , folk] = t; if (see.towns || n === S.town) put(`${n}, ${folk.length}`, (x + .5) * z - left, (y - 1) * z - top - 16 * d, n === S.town ? '#fff3c4' : '#f8d05a', ['town', n]); }
  if (see.hunts || S.hunt) for (const h of parties(w)) { const c = gang(h, now); if (!c || (!see.hunts && S.hunt !== h.town)) continue; const ys = h.folk.map(n => tracks.get(n)).filter(t => t && Math.abs(t.x - c.x) < 5 && Math.abs(t.y - c.y) < 4).map(t => where(t, now).y), x = (c.x + .5) * z - left, y = (Math.min(c.y, ...ys) + .5) * z - top, text = `${goal(h)}, ${h.folk.length}`; for (const up of close ? [1.2 * z + 8 * d, 1.2 * z + 26 * d, -2 * z - 20 * d] : [20 * d, 36 * d, -22 * d]) if (put(text, x, y - up, '#ffb27a', ['hunt', h.town], 'hunt')) break; }
  g.font = font; if (!close || cam.k >= 18) {
    const folk = w.people.filter(p => p.alive).sort((a, b) => (b.name === S.follow) - (a.name === S.follow)), low = y => close ? y + z * .5 + 12 * d : y - 8 * d;
    if (see.names || S.follow) for (const p of folk) { if (!see.names && p.name !== S.follow) break; const [x, y] = spot(p, now); put(p.name, x, low(y), mine?.[5].includes(p.name) ? '#f8d05a' : '#fdf5ea', ['person', p.name]); }
    for (const b of w.beasts) if (b[4]?.title) { const t = tracks.get('#' + b[3]), a = t ? where(t, now) : { x: b[1], y: b[2] }; put(b[4].title, (a.x + .5) * z - left, (a.y + .5) * z - top + (close ? z * .5 + 12 * d : -9 * d), '#f6d777', ['tile', [b[1], b[2]]]); }
    if (see.builds && close) { for (const s of w.stocks || []) put(`${s[2]} store, ${s[3]} of ${s[4]}`, (s[0] + .5) * z - left, s[1] * z - top - 2 * d, '#fdf5ea', ['tile', [s[0], s[1]]]); for (const h of w.homes || []) if (!h[6]) put(`${h[5]}'s ${h[4]}, going up`, (h[0] + h[2] / 2) * z - left, h[1] * z - top - 4 * d, '#fdf5ea', ['tile', [h[0] + (h[2] >> 1), h[1] + (h[3] >> 1)]]); }
    if (see.jobs) for (const p of folk) { const [x, y] = spot(p, now), t = p.asleep ? 'asleep' : p.task?.[0]; if (t && (close || cam.k > 4)) put(t.length > 38 ? t.slice(0, 36) + '\u2026' : t, x, close ? low(y) + (see.names || p.name === S.follow ? 13 * d : 0) : y + 16 * d, '#e9dccb', ['person', p.name]); }
  }
  if (see.homes && (close || cam.k > 4)) for (const h of w.homes || []) if (h[6] && h[11]) { const l = h[11].live; put(l.length ? l.length > 3 ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} more` : list(l) : 'Empty', (h[0] + h[2] / 2) * z - left, (h[1] + h[3] / 2) * z - top + 4 * d, l.length ? '#ffe9b8' : '#d8ccbd', ['tile', [h[0] + (h[2] >> 1), h[1] + (h[3] >> 1)]]); }
  if (see.tame) for (const b of w.beasts) if (b[4]?.tame) { const t = tracks.get('#' + b[3]), a = t ? where(t, now) : { x: b[1], y: b[2] }; put(`${b[4].tame}'s ${(NAMES[b[0]] || b[0]).replace(/^wild /, '')}`, (a.x + .5) * z - left, (a.y + .5) * z - top + (close ? z * .5 + 12 * d : -9 * d), '#c8e89a', ['tile', [b[1], b[2]]], 'tame'); }
  if (see.danger) for (const k of dangers(w)) put(cap(counted(k.kind, k.l.length)), (k.x + .5) * z - left, (k.y - .2) * z - top - 9 * d, '#ff9c86', ['tile', [k.l[0][1], k.l[0][2]]], 'danger');
  if (see.graves) for (const p of w.people) if (!p.alive && p.x != null) put(p.name, (p.x + .5) * z - left, (p.y + .5) * z - top + 4 * d, '#d9d2c6', ['person', p.name], 'grave');
  if (see.trade) for (const t of trades(w)) { const at = i => (t.a[i] + t.b[i]) / 2; put(`Traded ${t.n > 1 ? t.n + ' times' : 'once'}`, (at(2) + .5) * z - left, (at(3) + .5) * z - top, '#bfe0f5', null); }
  labels = names;
}
// Where somebody is on the screen, and how big a symbol is: every one of its pixels covers the same number of real ones
const spot = (p, now) => { const t = tracks.get(p.name), a = t ? where(t, now) : p, [ox, oy] = near() ? spots.get(p.name) || [0, 0] : [0, 0]; return [(a.x + .5) * z - left + ox * z / T, (a.y + .5) * z - top + oy * z / T]; };
const mark = (small = near() && cam.k >= 18 ? 0 : 1) => 11 * Math.max(1, Math.round(dpr * (small ? 1.2 : 1.6)));
// What can be switched on and off: edges, lines, rings and the symbols over people's heads
function over1(w, now) {
  const d = dpr, close = near(), at = (x, y) => [(x + .5) * z - left, (y + .5) * z - top], in1 = (x, y) => x > -40 * d && y > -40 * d && x < cv.width + 40 * d && y < cv.height + 40 * d; g.setTransform(1, 0, 0, 1, 0, 0);
  if (see.borders) { g.lineWidth = 1.4 * d; g.strokeStyle = 'rgba(253,245,234,.6)'; g.fillStyle = 'rgba(253,245,234,.07)'; for (const t of w.towns || []) if (t[0] !== S.town) { const [x, y] = at(t[2], t[3]); g.beginPath(); g.arc(x, y, (t[6] + 1.5) * z, 0, 7); g.fill(); g.stroke(); } }
  if (see.trade) { g.strokeStyle = 'rgba(150,205,240,.85)'; g.setLineDash([2 * d, 6 * d]); g.lineCap = 'round'; for (const t of trades(w)) { g.lineWidth = Math.min(6, 1.5 + t.n * .7) * d; g.beginPath(); g.moveTo(...at(t.a[2], t.a[3])); g.lineTo(...at(t.b[2], t.b[3])); g.stroke(); } g.setLineDash([]); g.lineCap = 'butt'; }
  if (see.danger) { g.lineWidth = 1.6 * d; g.strokeStyle = 'rgba(224,67,47,.9)'; for (const k of dangers(w)) for (const b of k.l) { const t = tracks.get('#' + b[3]), a = t ? where(t, now) : { x: b[1], y: b[2] }, [x, y] = at(a.x, a.y); if (!in1(x, y)) continue; g.beginPath(); if (close) g.ellipse(x, y + z * .42, z * .5, z * .2, 0, 0, 7); else g.arc(x, y, 4 * d, 0, 7); g.stroke(); } }
  for (const h of parties(w)) {
    if (!see.hunts && S.hunt !== h.town) continue; const c = gang(h, now); if (!c) continue; const to = h.at && (['go', 'fight'].includes(h.phase) ? h.at : h.meet), [x, y] = at(c.x, c.y); g.strokeStyle = '#ff8a3c';
    // A line to where the animals were last seen, or to where they gather first
    if (to) { const [u, v] = at(...to), l = Math.hypot(u - x, v - y), go = ['go', 'fight'].includes(h.phase), r = Math.max(9 * d, z * 1.6); if (l > r + 16 * d) { const a = Math.atan2(v - y, u - x), e = l - r, px = x + Math.cos(a) * e, py = y + Math.sin(a) * e; g.lineWidth = 2 * d; g.setLineDash([7 * d, 5 * d]); g.lineDashOffset = calm.matches ? 0 : -(now / 60 % 12) * d; g.beginPath(); g.moveTo(x, y); g.lineTo(px, py); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0; g.fillStyle = '#ff8a3c'; g.beginPath(); g.moveTo(px + Math.cos(a) * 5 * d, py + Math.sin(a) * 5 * d); g.lineTo(px + Math.cos(a + 2.5) * 6 * d, py + Math.sin(a + 2.5) * 6 * d); g.lineTo(px + Math.cos(a - 2.5) * 6 * d, py + Math.sin(a - 2.5) * 6 * d); g.fill(); } g.lineWidth = 2 * d; g.strokeStyle = go ? '#e0432f' : '#ff8a3c'; g.beginPath(); g.arc(u, v, r, 0, 7); g.stroke(); g.strokeStyle = '#ff8a3c'; }
    g.lineWidth = 2.2 * d; for (const n of h.folk) { const p = person(n); if (!p?.alive) continue; const [u, v] = spot(p, now); g.beginPath(); if (close) g.ellipse(u, v + z * .42, z * .44, z * .18, 0, 0, 7); else g.arc(u, v, 8 * d, 0, 7); g.stroke(); }
  }
  // Symbols: over the head up close, next to the dot from far off
  const s = mark(), out = see.hunts ? new Set(parties(w).flatMap(h => h.folk)) : null; g.imageSmoothingEnabled = false;
  if (see.roles || see.needs || see.hunts) for (const p of w.people) { if (!p.alive) continue; const l = [see.hunts && !out.has(p.name) && alone(p) && 'hunt', see.roles && p.role?.[0], ...(see.needs ? needsOf(p).slice(0, 3) : [])].filter(Boolean); if (!l.length) continue; const [x, y] = spot(p, now); if (!in1(x, y)) continue; l.forEach((k, i) => { const c = symbol(k); g.drawImage(c, Math.round(close ? x - l.length * s / 2 + i * s : x + 7 * d + i * s), Math.round(close ? y - z * 1.15 - s : y - s / 2), s, s); }); }
  // What the mouse is on
  if (S.over?.[0] === 'home') { const h = (w.homes || []).find(h => h[0] + ',' + h[1] === S.over[1]); if (h) { g.lineWidth = 2 * d; g.strokeStyle = '#fff3c4'; g.strokeRect(h[0] * z - left, h[1] * z - top, h[2] * z, h[3] * z); } }
}
// Night falls slowly. Fires and glowing mushrooms push it back
let dim = null; const ramp = (t, a, b) => { const u = clamp((t - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
export const dark = tick => { const t = tick % DAY; return Math.max(0, ramp(t, 148, 166) - ramp(t, 228, 240)); };
function light(w, now) {
  const d = w.spell === 'eclipse' ? Math.max(.85, dark(w.tick)) : w.size > 64 ? dark(w.tick) : +w.night, dusk = Math.sin(d * Math.PI); g.setTransform(1, 0, 0, 1, 0, 0); if (d <= 0) return;
  const s = 4, a = Math.ceil(cv.width / dpr / s), b = Math.ceil(cv.height / dpr / s), k = z / dpr / s; if (!dim || dim.width !== a || dim.height !== b) dim = new OffscreenCanvas(a, b); const x = dim.getContext('2d'); x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, a, b); x.fillStyle = `rgba(18,22,58,${.56 * d})`; x.fillRect(0, 0, a, b); const glow = [];
  for (const [kind, tx, ty] of fires) { const u = (tx + .5) * k - left / dpr / s, v = (ty + .4) * k - top / dpr / s, hot = kind !== 'glowcaps', r = Math.max(hot ? 2.5 : 0, k * (kind === 'hearth' ? 3.2 : hot ? 6 + Math.sin(now / 130 + tx) * .18 : 1.8)); if (r < 1 || u < -r || v < -r || u > a + r || v > b + r) continue; x.globalCompositeOperation = 'destination-out'; const o = x.createRadialGradient(u, v, 0, u, v, r); o.addColorStop(0, hot ? 'rgba(0,0,0,.95)' : 'rgba(0,0,0,.5)'); o.addColorStop(.45, hot ? 'rgba(0,0,0,.6)' : 'rgba(0,0,0,.2)'); o.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = o; x.fillRect(u - r, v - r, 2 * r, 2 * r); glow.push([u * s * dpr, v * s * dpr, r * s * dpr, hot]); }
  g.imageSmoothingEnabled = true; g.drawImage(dim, 0, 0, a * s * dpr, b * s * dpr); if (dusk > .05) { g.fillStyle = `rgba(226,120,50,${.13 * dusk})`; g.fillRect(0, 0, cv.width, cv.height); }
  g.globalCompositeOperation = 'lighter'; for (const [u, v, r, hot] of glow) { const o = g.createRadialGradient(u, v, 0, u, v, r * .8); o.addColorStop(0, hot ? `rgba(255,150,60,${.3 * d})` : `rgba(90,220,200,${.22 * d})`); o.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = o; g.fillRect(u - r, v - r, 2 * r, 2 * r); } g.globalCompositeOperation = 'source-over';
}
// A blessing (skyfall.mjs): a shaft of light stands on the ground, then something comes down in it in fire, and the hole smokes for a while
const fell = new Map();
function skies(w, now) {
  if (!w.falls?.length) { fell.clear(); return false; } let busy = false; const d = dpr; g.setTransform(1, 0, 0, 1, 0, 0);
  for (const [x, y, from, at] of w.falls) {
    const u = (x + .5) * z - left, v = (y + .72) * z - top, r = Math.max(z * .95, 5 * d), k = x + ',' + y + ',' + at; if (u < -8 * r || u > cv.width + 8 * r || v < -r) continue;
    const beam = (a, wide) => { g.globalCompositeOperation = 'lighter'; for (const [s, o] of [[1.5, .2], [1, .3], [.45, .5]]) { const q = r * s * wide, l = g.createLinearGradient(u - q, 0, u + q, 0); l.addColorStop(0, 'rgba(255,238,170,0)'); l.addColorStop(.5, `rgba(255,238,170,${o * a})`); l.addColorStop(1, 'rgba(255,238,170,0)'); g.fillStyle = l; g.beginPath(); g.moveTo(u - q * .7, 0); g.lineTo(u + q * .7, 0); g.lineTo(u + q, v); g.ellipse(u, v, q, q * .42, 0, 0, Math.PI); g.lineTo(u - q * .7, 0); g.fill(); } const o = g.createRadialGradient(u, v, 0, u, v, r * 2.6); o.addColorStop(0, `rgba(255,244,200,${.55 * a})`); o.addColorStop(1, 'rgba(255,244,200,0)'); g.fillStyle = o; g.save(); g.translate(u, v); g.scale(1, .45); g.translate(-u, -v); g.fillRect(u - r * 2.6, v - r * 2.6, r * 5.2, r * 5.2); g.restore(); g.globalCompositeOperation = 'source-over'; };
    if (from != null && w.tick < at) {
      const t = calm.matches ? 0 : now; beam(.85 + Math.sin(t / 420) * .12, 1); if (!calm.matches) { busy = true; g.fillStyle = 'rgba(255,250,222,.9)'; for (let i = 0; i < 14; i++) { const h = (A.hash(i, x) + t * (.00006 + A.hash(i, 7) * .00006)) % 1, s = Math.max(1, Math.round(z / T)) * (1 + (i % 3 === 0)); g.globalAlpha = Math.sin(h * Math.PI) * .9; g.fillRect(Math.round(u + (A.hash(i, 3) - .5) * r * 1.3), Math.round(v - h * Math.min(v, r * 9)), s, s); } g.globalAlpha = 1; } continue;
    }
    // The crash plays once, when its moment is on the screen
    if (w.tick === at && !fell.has(k)) fell.set(k, now); const since = w.tick === at && !calm.matches ? now - fell.get(k) : 1e9, s = Math.max(1, z / T);
    if (since < 620) { busy = true; const p = (since / 620) ** 2, a = u + (1 - p) * r * 5, b = v - (1 - p) * Math.max(v, r * 8), ang = Math.atan2(Math.max(v, r * 8), -r * 5); beam(1, 1.15); g.save(); g.translate(a, b); g.rotate(ang); g.globalCompositeOperation = 'lighter'; const o = g.createLinearGradient(-r * 7, 0, 0, 0); o.addColorStop(0, 'rgba(255,120,40,0)'); o.addColorStop(1, 'rgba(255,190,90,.95)'); g.fillStyle = o; g.beginPath(); g.moveTo(-r * 7, 0); g.lineTo(0, -r * .5); g.lineTo(0, r * .5); g.fill(); g.globalCompositeOperation = 'source-over'; g.fillStyle = '#f08a26'; g.beginPath(); g.arc(0, 0, r * .56, 0, 7); g.fill(); g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(r * .1, 0, r * .33, 0, 7); g.fill(); g.restore(); continue; }
    const e = since - 620; if (e < 1500) {
      busy = true; const p = e / 1500; if (p < .2) { g.fillStyle = `rgba(255,246,214,${.4 * (1 - p / .2)})`; g.fillRect(0, 0, cv.width, cv.height); } g.strokeStyle = `rgba(255,226,150,${1 - p})`; g.lineWidth = Math.max(1, r * .28 * (1 - p)); g.beginPath(); g.ellipse(u, v, r * (1 + p * 5), r * (1 + p * 5) * .45, 0, 0, 7); g.stroke();
      for (let i = 0; i < 26; i++) { const c = A.hash(i, 11) * Math.PI * 2, far = r * (1.2 + A.hash(i, 12) * 3.6) * Math.min(1, p * 1.6), up = Math.sin(Math.min(1, p * 1.3) * Math.PI) * r * (1 + A.hash(i, 13) * 2.6), q = Math.round(s * (1 + i % 3)); g.globalAlpha = Math.max(0, 1 - p); g.fillStyle = ['#f6d245', '#f08a26', '#6b5a48', '#3a2f27'][i % 4]; g.fillRect(Math.round(u + Math.cos(c) * far), Math.round(v + Math.sin(c) * far * .45 - up), q, q); } g.globalAlpha = 1;
    }
    // Smoke, less and less of it
    const left1 = 1 - Math.min(1, (w.tick - at) / 60), t = calm.matches ? 4000 : now; if (near()) for (let i = 0; i < 7 * left1; i++) { const h = (t / 3600 + i / 7) % 1, q = r * (.16 + h * .42); g.globalAlpha = Math.sin(h * Math.PI) * .42; g.fillStyle = '#5b534c'; g.beginPath(); g.arc(u + Math.sin(h * 5 + i * 2) * r * .3 + h * r * .7, v - h * r * 3.4, q, 0, 7); g.fill(); } g.globalAlpha = 1;
  }
  return busy;
}
// What the person you follow can't see is darker
let veil = null, veilOf = '';
function sight(w) {
  const p = person(S.follow); if (!p?.alive || !p.field) return; const n = Math.sqrt(p.field.length), m = (n - 1) / 2, key = p.field; if (key !== veilOf) { veilOf = key; veil = new OffscreenCanvas(n + 2, n + 2); const x = veil.getContext('2d'); x.fillStyle = 'rgba(20,16,12,.27)'; x.fillRect(0, 0, n + 2, n + 2); for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) if (p.field[b * n + a] === '1') x.clearRect(a + 1, b + 1, 1, 1); }
  const x = (p.x - m - 1) * z - left, y = (p.y - m - 1) * z - top, s = (n + 2) * z; g.imageSmoothingEnabled = true; g.drawImage(veil, x, y, s, s); g.fillStyle = 'rgba(20,16,12,.27)'; g.fillRect(0, 0, cv.width, Math.max(0, y)); g.fillRect(0, y + s, cv.width, Math.max(0, cv.height - y - s)); const a = Math.max(0, y), b = Math.min(cv.height, y + s) - a; g.fillRect(0, a, Math.max(0, x), b); g.fillRect(x + s, a, Math.max(0, cv.width - x - s), b);
}
function weather(w, now) {
  const sp = { heat: 'rgba(240,150,40,.16)', ash: 'rgba(90,84,80,.34)', frost: 'rgba(190,220,250,.16)' }[w.spell]; if (sp) { g.fillStyle = sp; g.fillRect(0, 0, cv.width, cv.height); if (w.spell === 'ash' && near() && !calm.matches) { g.fillStyle = 'rgba(70,66,62,.75)'; for (let i = 0; i < W * H / 4200; i++) { const x = (A.hash(i, 4) * W + Math.sin(now / 1900 + i) * 18 + W) % W * dpr, y = (A.hash(i, 5) * H + now * (.01 + A.hash(i, 6) * .01)) % H * dpr; g.fillRect(x, y, 2.5 * dpr, 2.5 * dpr); } } }
  const k = w.weather; if (k === 'clear') return; g.fillStyle = { rain: 'rgba(60,84,120,.2)', cold: 'rgba(225,240,255,.2)', fog: 'rgba(235,235,230,.4)' }[k] || 'rgba(0,0,0,0)'; g.fillRect(0, 0, cv.width, cv.height); if (k === 'fog' || !near() || calm.matches) return;
  const n = Math.round(W * H / 5200), d = dpr; if (k === 'rain') { g.strokeStyle = 'rgba(214,230,245,.42)'; g.lineWidth = d; g.beginPath(); for (let i = 0; i < n; i++) { const x = (A.hash(i, 1) * W + now * .03) % W * d, y = (A.hash(i, 2) * H + now * (.5 + A.hash(i, 3) * .2)) % H * d; g.moveTo(x, y); g.lineTo(x + d, y + 8 * d); } g.stroke(); }
  else { g.fillStyle = 'rgba(255,255,255,.8)'; for (let i = 0; i < n * .6; i++) { const x = (A.hash(i, 1) * W + Math.sin(now / 1500 + i) * 12 + W) % W * d, y = (A.hash(i, 2) * H + now * (.018 + A.hash(i, 3) * .014)) % H * d; g.fillRect(x, y, 2 * d, 2 * d); } }
}

// ------------------------------------------------------------- what they say. Each goes in the closest free spot, above the speaker if it can, and never over a person or another line
let box, settled = 0;
function words(now) {
  const at = words.at, ready = at && at.w === S.w && at.f === S.follow; if (ready) { box.style.transform = at.k === cam.k && at.x === cam.x && at.y === cam.y ? '' : `translate(${W / 2}px,${H / 2}px) scale(${cam.k / at.k}) translate(${(at.x - cam.x) * at.k - W / 2}px,${(at.y - cam.y) * at.k - H / 2}px)`; if (at.k === cam.k && Math.hypot(at.x - cam.x, at.y - cam.y) * cam.k < 2) return; if (flight || held.size || now - settled < 160) { clearTimeout(words.due); words.due = setTimeout(() => { settled = 0; poke(); }, 200); if (flight || held.size) settled = now; else if (!settled) settled = now; return; } }
  else if (flight) { box.replaceChildren(); return; }
  words.at = { w: S.w, f: S.follow, k: cam.k, x: cam.x, y: cam.y }; settled = now; box.style.transform = ''; lay();
}
function lay() {
  const k = cam.k, w = S.w, lines = svg('svg', { id: 'stems' }), ox = cam.x - W / k / 2, oy = cam.y - H / k / 2; box.replaceChildren(lines); if (k < 12 || !see.says) return;
  const folk = w.people.filter(p => p.alive).map(p => [(p.x - ox) * k - 2, (p.y - oy - .4) * k - 2, k + 4, k * 1.4 + (k >= 18 ? 16 : 4)]), all = (w.said || []).slice().sort((a, b) => a.y - b.y || a.x - b.x).flatMap(l => {
    const text = caught(l), p = w.people.find(p => p.name === l.who && p.alive) || l, x = (p.x - ox + .5) * k, y = (p.y - oy + .3) * k; if (text === null || x < 0 || y < 0 || x > W || y > H) return [];
    const d = el('div', 'say ' + l.volume, el('span', '', text || '(only a voice)')); d.style.setProperty('--c', color(l.who)); d.title = l.who + ' ' + VERB[l.volume]; box.append(d); return [{ l, d, x, y }]; });
  // The names of settlements stay free, because they can be clicked
  const titles = !see.towns ? [] : (w.towns || []).map(([n, , x, y, , l]) => { const wide = `${n}, ${l.length}`.length * 7.6 + 8; return [(x - ox + .5) * k - wide / 2, (y - 1 - oy) * k - 29, wide, 20]; });
  const full = Math.min(1.05, Math.max(.62, k * .026)), sizes = all.map(b => [b.d.offsetWidth, b.d.offsetHeight]), hits = (r, q, t, bw, bh, g) => q < r[0] + r[2] + g && q + bw + g > r[0] && t < r[1] + r[3] + g && t + bh + g > r[1]; let sc = full;
  const fit = (size, roomy) => {
    sc = full * size; const placed = folk.concat(titles), gap = Math.max(1, k * (roomy ? .35 : .08)), by = Math.max(3, k * .25), R = 10 * k; let missed = 0;
    all.forEach((b, i) => {
      const bw = sizes[i][0] * sc, bh = sizes[i][1] * sc, mine = folk.findIndex(r => b.x > r[0] && b.x < r[0] + r[2] && b.y > r[1] && b.y < r[1] + r[3]); let best = Infinity; b.at = null;
      for (let t = Math.max(1, b.y - R); t <= Math.min(H - bh - 1, b.y + R); t += by) for (let q = Math.max(1, b.x - R); q <= Math.min(W - bw - 1, b.x + R); q += by) {
        const ex = clamp(b.x, q, q + bw), ey = clamp(b.y, t, t + bh), away = Math.hypot(ex - b.x, ey - b.y) + Math.abs(q + bw / 2 - b.x) * .2 + (t + bh > b.y - k / 2 ? k * .8 : 0); if (away >= best || placed.some(r => hits(r, q, t, bw, bh, gap))) continue;
        let cross = 0; for (let n = 1; n < 8; n++) { const u = b.x + (ex - b.x) * n / 8, v = b.y + (ey - b.y) * n / 8; if (placed.some((r, m) => m !== mine && hits(r, u, v, 0, 0, 0))) cross++; } if (away + cross * k * 2 < best) { best = away + cross * k * 2; b.at = [q, t, bw, bh, ex, ey]; }
      }
      if (!b.at) { missed++; return; } placed.push(b.at); const [, , , , ex, ey] = b.at; for (let n = 1; n < 8; n++) placed.push([b.x + (ex - b.x) * n / 8, b.y + (ey - b.y) * n / 8, 0, 0]);
    }); return !missed;
  }; [[1, 1], [.85, 1], [.85, 0], [.7, 0], [.55, 0]].some(a => fit(...a));
  for (const { l, d, x, y, at } of all) { if (!at) { d.remove(); continue; } const [a, b, , , ex, ey] = at, u = Math.hypot(ex - x, ey - y) || 1, off = Math.min(u, k * .55); d.style.left = a + 'px'; d.style.top = b + 'px'; d.style.transform = `scale(${sc})`; lines.append(svg('line', { x1: x + (ex - x) / u * off, y1: y + (ey - y) / u * off, x2: ex, y2: ey, stroke: color(l.who), 'stroke-width': Math.max(1, 2 * sc) })); }
}

// ------------------------------------------------------------- when to draw: 30 times a second while something moves, 6 when only the fire does, and not at all when nobody looks or the tech tree is over it
let raf = 0, slow = 0, at = 0, hurry = true;
export function poke(now = true) { if (now) hurry = true; if (!raf && !document.hidden && !S.covered) raf = requestAnimationFrame(loop); }
function loop(now) {
  raf = 0; if (!ready() || !W || S.covered) return; if (!hurry && now - at < 31) { poke(false); return; } hurry = false; at = now; clearTimeout(slow); const next = draw(performance.now());
  if (next === 'fast') poke(!!flight || held.size > 0); else if (next === 'slow') slow = setTimeout(() => poke(), calm.matches ? 1000 : 165);
}
const ready = () => S.w && S.ground && N; let first = true, landed = '[]';
// What people changed about the land comes with every moment. The land as it was in the beginning is only sent once
function reland() { const l = S.w.land || [], t = JSON.stringify(l); if (t === landed) return; landed = t; S.base ||= S.ground; S.ground = S.base.slice(); for (const [x, y, k] of l) S.ground[y * S.w.size + x] = k; L.setGround(); }
function fresh(moved) {
  if (!S.w || !S.ground) return; if (N !== S.w.size) { N = S.w.size; across = Math.ceil(N / L.C); L.setGround(); all = Math.min(W, H) / N || 5; } reland(); refresh(S.w.season || 'spring'); still(); walk(performance.now()); words.at = null; if (first) { first = false; cam.x = cam.y = N / 2; cam.k = all; } poke();
}

// ------------------------------------------------------------- hands: drag, pinch, wheel, and a tap on whoever is closest
const held = new Map();
function pick(px, py, slack) {
  const x = cam.x + (px - W / 2) / cam.k, y = cam.y + (py - H / 2) / cam.k, R = slack / cam.k, lean = Math.max(1, R * .8), w = S.w; let best = [Math.floor(x), Math.floor(y)], close = Infinity;
  for (const [list, off] of [[w.people.filter(p => p.alive).map(p => { const t = tracks.get(p.name), a = t ? where(t, performance.now()) : p; return [p.x, p.y, a.x, a.y - (near() ? .3 : 0)]; }), 0], ...(slack ? [[w.beasts.map(b => [b[1], b[2], b[1], b[2]]), .35], [w.piles.map(b => [b[0], b[1], b[0], b[1]]), .35], [w.things.map(t => [t[1], t[2], t[1], t[2]]), .7]] : [])]) for (const [a, b, u, v] of list) { const d = Math.hypot(u + .5 - x, v + .5 - y); if (d <= Math.max(.7, R) && d + off * lean < close) { close = d + off * lean; best = [a, b]; } }
  if (best[0] < 0 || best[1] < 0 || best[0] >= N || best[1] >= N) return; pickTile(S.tile && S.tile[0] === best[0] && S.tile[1] === best[1] ? null : best);
}
// A settlement opens its page, a person theirs, and everything else shows what's on that spot
function open([what, n]) { if (what === 'town') { const t = town(n); pickTown(n); if (t && (cam.k < 9 || cam.k > 34)) fit(t[2], t[3], t[6]); } else if (what === 'hunt') pickHunt(n); else if (what === 'person') { follow(n); tell('open'); } else pickTile(n); }
// What the mouse is on: a name, somebody, an animal, a store, a home, or something with more to it than it shows
function under(px, py) {
  const to = labelAt(px, py, 2); if (to) return to[0] === 'tile' ? thingAt(...to[1]) || to : to; const w = S.w, now = performance.now(), x = cam.x + (px - W / 2) / cam.k, y = cam.y + (py - H / 2) / cam.k, a = Math.floor(x), b = Math.floor(y), R = Math.max(.6, 7 / cam.k); let best = null, d = R;
  for (const p of w.people) if (p.alive) { const t = tracks.get(p.name), c = t ? where(t, now) : p, e = Math.hypot(c.x + .5 - x, c.y + (near() ? .2 : .5) - y); if (e < d) { d = e; best = ['person', p.name]; } } if (best) return best;
  if (near()) for (const q of w.beasts) { const t = tracks.get('#' + q[3]), c = t ? where(t, now) : { x: q[1], y: q[2] }, e = Math.hypot(c.x + .5 - x, c.y + .5 - y); if (e < d) { d = e; best = ['beast', q[3]]; } } return best || thingAt(a, b);
}
function thingAt(a, b) { const w = S.w, h = (w.homes || []).find(h => a >= h[0] && b >= h[1] && a < h[0] + h[2] && b < h[1] + h[3]); if ((w.stocks || []).some(s => s[0] === a && s[1] === b)) return ['store', a + ',' + b]; if (h) return ['home', h[0] + ',' + h[1]]; const n = near() && w.notes?.[a + ',' + b]; return n && (n.says || n.of || n.by || n.bag || n.crop || n.lock || n.out || n.deep != null) ? ['thing', a + ',' + b] : null; }
function hover(to, px, py) { if (!same(to, S.over)) { const was = over; S.over = to; over = to; cv.style.cursor = to ? 'pointer' : ''; tell('over'); if (was || to) poke(); } const h = $('hover'); if (!h || h.hidden || !to) return; const a = h.offsetWidth, b = h.offsetHeight; h.style.transform = `translate(${Math.round(Math.max(6, px + 16 + a > W - 6 ? px - 12 - a : px + 16))}px,${Math.round(Math.max(6, py + 18 + b > H - 6 ? py - 10 - b : py + 18))}px)`; }
export function start() {
  cv = $('map'); g = cv.getContext('2d', { alpha: false }); box = $('bubbles'); new ResizeObserver(size).observe(cv); size(); document.addEventListener('visibilitychange', () => { if (!document.hidden) poke(); }); document.fonts?.ready.then(() => { words.at = null; poke(); });
  on(what => { if (what === 'tick' || what === 'ground') fresh(); else if (what === 'who') { words.at = null; poke(); } else if (what === 'tile' || what === 'covered' || what === 'town' || what === 'hunt') poke(); else if (what === 'layers') { words.at = null; poke(); } });
  const here = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let tap = null;
  cv.addEventListener('wheel', e => { if (!ready()) return; e.preventDefault(); hover(null); zoom(Math.exp(-clamp(e.deltaY, -60, 60) * (e.ctrlKey ? .012 : .0045)), ...here(e)); }, { passive: false });
  cv.ondblclick = e => { const [x, y] = here(e), k = Math.min(MOST, cam.k * 2); cam.loose = true; fly({ x: cam.x + (x - W / 2) * (1 / cam.k - 1 / k), y: cam.y + (y - H / 2) * (1 / cam.k - 1 / k), k }, 260); };
  cv.onpointerdown = e => { hover(null); flight = null; tap = held.size ? null : { x: e.clientX, y: e.clientY, at: performance.now() }; held.set(e.pointerId, here(e)); try { cv.setPointerCapture(e.pointerId); } catch { } };
  const up = e => { held.delete(e.pointerId); poke(); }; cv.onpointercancel = e => { up(e); tap = null; };
  cv.onpointerup = e => { up(e); if (tap && ready() && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 8 && performance.now() - tap.at < 600) { const mouse = e.pointerType === 'mouse', to = labelAt(...here(e), mouse ? 2 : 9); if (to) open(to); else pick(...here(e), mouse ? near() ? 0 : 7 : 15); } tap = null; };
  // A name that can be clicked says so
  cv.addEventListener('pointerleave', () => hover(null));
  cv.onpointermove = e => {
    const a = held.get(e.pointerId); if (!a && ready() && e.pointerType === 'mouse') { hover(under(...here(e)), ...here(e)); return; } if (!a || !ready()) return; const b = here(e), other = [...held].find(([id]) => id !== e.pointerId)?.[1]; held.set(e.pointerId, b); if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 5) return; cam.loose = true;
    if (other) { const d = q => Math.hypot(q[0] - other[0], q[1] - other[1]); cam.x -= (b[0] - a[0]) / 2 / cam.k; cam.y -= (b[1] - a[1]) / 2 / cam.k; zoom(Math.max(20, d(b)) / Math.max(20, d(a)), (b[0] + other[0]) / 2, (b[1] + other[1]) / 2); } else { cam.x -= (b[0] - a[0]) / cam.k; cam.y -= (b[1] - a[1]) / cam.k; poke(); }
  };
}
