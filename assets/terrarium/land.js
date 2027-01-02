// The ground, painted 16 by 16 tiles at a time. Where two kinds of ground meet, the edge wanders a little, so that
// nothing looks like squares. What grows and stands there is painted on top and only redone where it changed.
import { T, mix, hash, thing } from './art.js?v=078f07fa';
import { S } from './state.js?v=078f07fa';
export const C = 16, PX = C * T, SMALL = 128;                                                // tiles and pixels to a piece, and its size on the far view
const KINDS = ['sea', 'deep', 'water', 'ford', 'sand', 'grass', 'forest', 'rock', 'snow', 'swamp', 'dry', 'cave', 'wall'], WET = 4;
// The usual color, a darker patch, a lighter patch, and the color of its little marks
const SOIL = { sea: ['#2c5775', '#28506d', '#315f7f', '#3f7292'], deep: ['#3f7fa6', '#3a779d', '#4686ae', '#5b9bc0'], water: ['#4d96bf', '#468db6', '#569fc7', '#7cb9d8'], ford: ['#8dbfcd', '#81b4c3', '#9acbd7', '#7c9aa0'], sand: ['#e2cd97', '#dac48b', '#e9d6a5', '#c9b077'], grass: ['#8cb254', '#82a94c', '#96ba5e', '#6f9640'], forest: ['#6f9646', '#668d3f', '#799f4e', '#547a33'], rock: ['#a39c93', '#98918a', '#aea79e', '#847d75'], snow: ['#eef2f5', '#e3eaef', '#f8fafb', '#cfdbe4'], swamp: ['#6c7a4b', '#616f42', '#778556', '#4b5a38'], dry: ['#d3ad72', '#c9a167', '#dcb87f', '#b18a53'], cave: ['#4a4039', '#433a33', '#524840', '#352d27'], wall: ['#625b55', '#59534d', '#6b645d', '#48423d'] };
const YEAR = { winter: ['#f2f5f8', { grass: .62, forest: .5, swamp: .45, rock: .4, dry: .2, sand: .3 }], autumn: ['#c98a35', { grass: .3, forest: .34, swamp: .18 }], summer: ['#c9b64a', { grass: .14 }] };
const int = h => (255 << 24 | parseInt(h.slice(5, 7), 16) << 16 | parseInt(h.slice(3, 5), 16) << 8 | parseInt(h.slice(1, 3), 16)) >>> 0;
// Soft noise that repeats every piece, worked out once
const field = (cell, seed) => { const n = PX / cell, out = new Float32Array(PX * PX), at = (x, y) => hash(x % n, y % n, seed), s = t => t * t * (3 - 2 * t); for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const i = Math.floor(x / cell), j = Math.floor(y / cell), u = s(x / cell - i), v = s(y / cell - j); out[y * PX + x] = (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v; } return out; };
let wob = null, N = 0, kinds = null, year = null, shade = null;
export const sea = SOIL.sea[0];
// Under a bridge the water goes on, and a channel looks like shallow water
const LOOKS = { bridge: 'deep', ditch: 'ford' };
export function setGround() { N = S.w.size; kinds = Uint8Array.from(S.ground, k => Math.max(0, KINDS.indexOf(LOOKS[k] || k))); wob ||= [field(8, 1), field(8, 2), field(32, 3)]; }
export function setYear(season) { if (season === year) return false; year = season; const [tone, much] = YEAR[season] || ['', {}]; shade = KINDS.map(k => SOIL[k].map(c => int(much[k] ? mix(c, tone, much[k]) : c))); shade.foam = int('#a9d3e2'); shade.bank = int('#3a6d86'); return true; }
// A rough picture of the whole island, one pixel to a tile, to show while the rest is being painted
export function rough() { const c = new OffscreenCanvas(N, N), g = c.getContext('2d'), d = g.createImageData(N, N), p = new Uint32Array(d.data.buffer); for (let i = 0; i < p.length; i++) p[i] = shade[kinds[i]][0]; g.putImageData(d, 0, 0); return c; }

const EASE = Array.from({ length: 64 }, (_, i) => { const t = i / 64; return t * t * (3 - 2 * t); });
function soil(g, cx, cy) {
  // Broad patches that never repeat, mixed with the small ones that do
  const big = Array.from({ length: 25 }, (_, i) => hash(cx * 4 + i % 5, cy * 4 + Math.floor(i / 5), 11)), broad = (x, y) => { const i = x >> 6, j = y >> 6, u = EASE[x & 63], v = EASE[y & 63], a = big[j * 5 + i], b = big[j * 5 + i + 1], c = big[j * 5 + i + 5], e = big[j * 5 + i + 6]; return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + e * u) * v; };
  const d = g.createImageData(PX, PX), p = new Uint32Array(d.data.buffer), W = PX + 4, k = new Uint8Array(W * W), [ax, ay, tone] = wob, bx = cx * PX - 2, by = cy * PX - 2;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const q = ((by + y) & 255) * PX + ((bx + x) & 255), u = Math.max(0, Math.min(N - 1, (bx + x + (ax[q] - .5) * 15) >> 4)), v = Math.max(0, Math.min(N - 1, (by + y + (ay[q] - .5) * 15) >> 4)); k[y * W + x] = kinds[v * N + u]; }
  for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) {
    const i = (y + 2) * W + x + 2, a = k[i], t = tone[y * PX + x] * .5 + broad(Math.max(0, Math.min(255, x + (ax[y * PX + x] - .5) * 40 | 0)), Math.max(0, Math.min(255, y + (ay[y * PX + x] - .5) * 40 | 0))) * .5 + (hash(bx + x >> 1, by + y >> 1, 7) - .5) * .12, c = shade[a]; let v = !a ? c[0] : t < .36 ? c[1] : t > .66 ? c[2] : c[0];
    if (a < WET) { if (k[i - W] >= WET || k[i - 2 * W] >= WET) v = a === 3 ? c[3] : shade.bank; else if (k[i + W] >= WET || k[i - 1] >= WET || k[i + 1] >= WET) v = shade.foam; } else if (k[i + W] < WET) v = c[3]; else if (a === 11 && k[i - W] === 12 || a === 11 && k[i - 2 * W] === 12) v = c[3];
    p[y * PX + x] = v;
  }
  // Little marks: tufts, ripples, pebbles
  const dot = (x, y, a, n) => { if (x >= 0 && y >= 0 && x < PX && y < PX && k[(y + 2) * W + x + 2] === a) p[y * PX + x] = shade[a][n]; };
  for (let ty = 0; ty < C; ty++) for (let tx = 0; tx < C; tx++) for (let n = 0; n < 2; n++) {
    const gx = cx * C + tx, gy = cy * C + ty, r = hash(gx, gy, 20 + n), x = tx * T + Math.floor(hash(gx, gy, 30 + n) * 14), y = ty * T + Math.floor(hash(gx, gy, 40 + n) * 13) + 1, a = k[(y + 2) * W + x + 2];
    if (a <= 2) { if (r < (a ? .5 : .3)) { const l = 3 + Math.floor(r * 9); for (let i = 0; i < l; i++) dot(x + i, y + (i > 1 && i < l - 1 ? -1 : 0), a, 3); } }
    else if (a === 5 || a === 6 || a === 9) { if (r < .55) { dot(x, y, a, 3); dot(x + 1, y + 1, a, 3); dot(x + 2, y - 1, a, 3); dot(x + 2, y, a, 3); if (r < .2) { dot(x + 4, y, a, 3); dot(x + 4, y + 1, a, 3); } } }
    else if (a === 10 || a === 12 || a === 7) { if (r < .5) { for (let i = 0; i < 4; i++) dot(x + i, y + (i >> 1), a, 3); if (r < .2) dot(x + 2, y + 2, a, 3); } }
    else if (r < .6) { dot(x, y, a, 3); if (r < .3) dot(x + 1, y, a, a === 8 ? 2 : 3); }
  }
  g.putImageData(d, 0, 0);
}

// ------------------------------------------------------------- what stands on it
// Everything fixed on the map, sorted into the pieces it can be seen in. Two lists that read the same look the same
export function pieces(w) {
  const n = Math.ceil(w.size / C), out = Array.from({ length: n * n }, () => []), put = (x, y, wide, text) => { for (let j = Math.max(0, y - 1 >> 4); j <= Math.min(n - 1, y >> 4); j++) for (let i = Math.max(0, x - wide >> 4); i <= Math.min(n - 1, x + wide >> 4); i++) out[j * n + i].push(text); };
  const dug = new Set(); for (const [x, y, r] of w.soil || []) { dug.add(x + ',' + y); put(x, y, 0, `1 ${y} ${x} ${r > 60 ? 2 : r > 35 ? 1 : 0}`); }
  for (const [x, y, k] of w.land || []) for (const j of [-1, 1]) put(x, y + j, 1, `-1 ${y} ${x} ${k}`);
  for (const [x, y] of w.trod || []) if (!dug.has(x + ',' + y)) put(x, y, 1, `0 ${y} ${x} `);
  for (const [k, x, y, bare] of w.things) { if (k === 'fire') continue; const c = k === 'crop' && w.notes?.[x + ',' + y]; put(x, y, 1, `2 ${y} ${x} ${c ? c.grown >= 100 ? 'ripe' + c.kind : c.grown > 45 ? 'stalks' : 'sprout' : k}${bare === 2 ? ' old' : bare ? ' bare' : ''}`); }
  return out.map(l => l.sort((a, b) => { const p = a.split(' '), q = b.split(' '); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; }).join('|'));
}
export const standing = (k, x, y) => thing(k, { season: year || 'spring', ground: KIND(x, y), h: hash(x, y, 5) });
export const KIND = (x, y) => KINDS[kinds[y * N + x]];
const DUG = ['#a5835a', '#8a6540', '#6b4a2e'];
export function shadow(g, x, y, r) { g.fillStyle = 'rgba(24,18,10,.17)'; g.beginPath(); g.ellipse(x, y, r, r * .36, 0, 0, 7); g.fill(); }
export function put(g, k, x, y, bare, again) { const s = standing(k, x, y); if (!again && s.height > 17 && s.width !== 16) shadow(g, x * T + 8, y * T + 14.5, s.width * .4); g.globalAlpha = (bare === 'bare' || bare === 1 ? .42 : 1) * (again || 1); g.drawImage(s, Math.round(x * T + 8 - s.width / 2), y * T + 16 - s.height); if (bare === 'old' || bare === 2) cracks(g, x, y); g.globalAlpha = 1; }
// What is getting old has holes in it and moss on it
function cracks(g, x, y) { const r = n => hash(x * 7 + n, y * 13 + n * 3); for (let i = 0; i < 5; i++) { const a = x * T + 1 + Math.floor(r(i) * 12), b = y * T + 2 + Math.floor(r(i + 9) * 11); g.fillStyle = 'rgba(24,17,12,.78)'; g.fillRect(a, b, 2, 1); g.fillRect(a + 1, b + 1, 1, 2); } for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#6f8f4a' : '#587a3a'; g.fillRect(x * T + Math.floor(r(i + 20) * 14), y * T + 12 + Math.floor(r(i + 30) * 3), 2, 1); } }
export function paint(cx, cy, text) {
  const c = new OffscreenCanvas(PX, PX), g = c.getContext('2d'); soil(g, cx, cy); g.translate(-cx * PX, -cy * PX);
  for (const line of text ? text.split('|') : []) {
    const [sort, ys, xs, k, bare] = line.split(' '), x = +xs, y = +ys;
    if (sort === '-1') continue; if (sort === '0') { g.fillStyle = 'rgba(122,92,58,.3)'; g.beginPath(); g.ellipse(x * T + 8, y * T + 8, 9.5, 8, 0, 0, 7); g.fill(); }
    else if (sort === '1') { g.fillStyle = DUG[k]; g.globalAlpha = .88; g.beginPath(); g.roundRect(x * T + .5, y * T + .5, T - 1, T - 1, 4); g.fill(); for (let j = 3; j < T - 1; j += 4) { g.fillStyle = 'rgba(40,24,12,.3)'; g.fillRect(x * T + 2, y * T + j, T - 4, 1); g.fillStyle = 'rgba(255,235,200,.14)'; g.fillRect(x * T + 2, y * T + j + 1, T - 4, 1); } g.globalAlpha = 1; }
    else put(g, k, x, y, bare);
  }
  return c;
}
