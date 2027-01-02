// What can be drawn over the map, and which of it is on. Everybody starts with the same map, and nothing of this is remembered
import { S, el, press, tell, parties } from './state.js?v=1d899ef4';
import { url } from './art.js?v=1d899ef4';

// ------------------------------------------------------------- symbols, nine pixels wide, with a dark edge like everything else on the map
const INK = { w: '#fdf5ea', y: '#f6c945', r: '#e0432f', o: '#f08a26', g: '#6fae2c', b: '#4a9bd0', n: '#9a6a40', s: '#c3bcb1', p: '#b49ae0', i: '#c9ebf7', k: '#1d1712' };
const SHAPES = {
  leader: '........./y...y...y/y...y...y/yy.yyy.yy/yyyyyyyyy/yyyyyyyyy/yryyryyry/yyyyyyyyy/.........',
  guard: 'sssssssss/sbbbwbbbs/sbbbwbbbs/swwwwwwws/sbbbwbbbs/.sbbwbbs./.sbbwbbs./..sbwbs../...sss...',
  hunter: '......sss/.......ss/.....nn.s/....nn.../...nn..../..nn...../.nn....../nn......./n........',
  healer: '...ggg.../...ggg.../...ggg.../ggggggggg/ggggwgggg/ggggggggg/...ggg.../...ggg.../...ggg...',
  builder: '.sssssss./.ssssssss/.sssssss./....nn.../....nn.../....nn.../....nn.../....nn.../....nn...',
  keeper: '........./..nnnnn../.n.....n./.n.....n./ooooooooo/onononono/ooooooooo/.ononono./..ooooo..',
  scout: '........./...www.../.wwwwwww./wwwbbbwww/wwbbkbbww/wwwbbbwww/.wwwwwww./...www.../.........',
  down: '...rrr.../...rrr.../...rrr.../...rrr.../...rrr.../........./...rrr.../...rrr.../.........',
  hurt: '........./.rrr.rrr./rrwrrrrrr/rwrrrrrrr/rrrrrrrrr/.rrrrrrr./..rrrrr../...rrr.../....r....',
  water: '....b..../....b..../...bbb.../...bbb.../..bbbbb../.bbwbbbb./.bwbbbbb./.bbbbbbb./..bbbbb..',
  food: '.....ooo./....ooooo/....ooooo/....ooooo/....oooo./...woo.../..w....../www....../.ww......',
  cold: '....i..../.i..i..i./..i.i.i../...iii.../iiiiiiiii/...iii.../..i.i.i../.i..i..i./....i....',
  tired: '...ppp.../..ppp..../.ppp...../.ppp...../.ppp....p/.pppp..pp/..ppppppp/...ppppp./.........',
  danger: '....r..../....r..../...rrr.../...rwr.../..rrwrr../..rrwrr../.rrrrrrr./.rrrwrrr./rrrrrrrrr',
  hunt: 'ss.....ss/sss...sss/.snn.nns./...nnn.../...nnn.../..nn.nn../.nn...nn./nn.....nn/n.......n',
  tame: '........./..gg.gg../..gg.gg../gg.....gg/gg.ggg.gg/..ggggg../.ggggggg./.ggggggg./..gg.gg..',
  grave: '....s..../....s..../..sssss../....s..../....s..../....s..../..ggsgg../.ggggggg./.........',
};
const made = new Map(); export function symbol(k) {
  let c = made.get(k); if (c) return c; c = new OffscreenCanvas(11, 11); const g = c.getContext('2d'), rows = SHAPES[k].split('/'), at = (x, y) => rows[y]?.[x] && rows[y][x] !== '.';
  for (let y = -1; y < 10; y++) for (let x = -1; x < 10; x++) { const on = at(x, y); if (on) g.fillStyle = INK[rows[y][x]]; else if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) g.fillStyle = '#1d1712'; else continue; g.fillRect(x + 1, y + 1, 1, 1); }
  made.set(k, c); return c;
}
export const sign = (k, label) => { const i = el('img', 'sign'); i.src = url(symbol(k)); i.alt = ''; if (label) i.title = label; return i; };

// ------------------------------------------------------------- what the symbols go by
export const ROLES = ['leader', 'guard', 'hunter', 'healer', 'builder', 'keeper', 'scout'], NEEDS = { down: 'Collapsed', hurt: 'Hurt', water: 'Thirsty', food: 'Hungry', cold: 'Cold', tired: 'Worn out' };
export const needsOf = p => [p.down != null && 'down', p.down == null && (p.hp < 40 || p.injuries.some(i => /bleeding|infected/.test(i.text) && !/bandaged/.test(i.text))) && 'hurt', p.water < 30 && 'water', p.food < 30 && 'food', p.warm < 35 && 'cold', p.tired > 80 && !p.asleep && 'tired'].filter(Boolean);
export const alone = p => /^hunting$/.test(p.task?.[0] || '');
// Dangerous animals that are close to each other count as one group
const packs = new WeakMap(); export function dangers(w) {
  if (packs.has(w)) return packs.get(w); const out = [], left = new Set(w.beasts.filter(b => S.facts?.beasts[b[0]]?.hurts >= 8 && !b[4]?.tame && b[0] !== 'ox'));
  for (const b of left) { left.delete(b); const l = [b]; for (let i = 0; i < l.length; i++) for (const o of left) if (o[0] === b[0] && Math.max(Math.abs(o[1] - l[i][1]), Math.abs(o[2] - l[i][2])) <= 7) { left.delete(o); l.push(o); } out.push({ kind: b[0], l, x: l.reduce((n, o) => n + o[1], 0) / l.length, y: Math.min(...l.map(o => o[2])) }); }
  if (S.facts) packs.set(w, out); return out;
}
const pairs = new WeakMap(); export function trades(w) {
  if (pairs.has(w)) return pairs.get(w); const all = new Map(); for (const t of w.towns || []) for (const [k, n] of Object.entries(t[7]?.ties || {})) { const o = w.towns.find(x => x[0] === k); if (!o) continue; const key = [t[0], k].sort().join('|'); if (!all.has(key) || all.get(key).n < n) all.set(key, { a: t, b: o, n }); }
  pairs.set(w, [...all.values()]); return pairs.get(w);
}

// ------------------------------------------------------------- the switches
const living = w => w.people.filter(p => p.alive), sum = (l, f) => l.reduce((n, x) => n + f(x), 0);
const GROUPS = [
  ['Names', [['names', 'People', 1], ['towns', 'Settlements', 1], ['builds', 'Stores and building sites', 1], ['homes', 'Who lives where', 0], ['says', 'What people say', 1], ['jobs', 'What they are doing', 0]]],
  ['Symbols', [['hunts', 'Hunting', 1, 'hunt', w => sum(parties(w), h => h.folk.length) + living(w).filter(alone).length], ['needs', 'Who needs help', 0, 'hurt', w => living(w).filter(p => needsOf(p).length).length], ['roles', 'Roles', 0, 'leader', w => living(w).filter(p => p.role).length], ['tame', 'Tame animals', 1, 'tame', w => w.beasts.filter(b => b[4]?.tame).length], ['danger', 'Dangerous animals', 0, 'danger', w => sum(dangers(w), d => d.l.length)], ['graves', 'Where people died', 0, 'grave', w => w.people.filter(p => !p.alive && p.x != null).length]]],
  ['Lines', [['rounds', 'Guard rounds', 1], ['borders', 'Edges of settlements', 0], ['trade', 'Trade', 0, null, w => trades(w).length]]]];
const ALL = GROUPS.flatMap(g => g[1]); export const see = Object.fromEntries(ALL.map(([k, , on]) => [k, !!on]));
const set = f => { for (const [k, , on] of ALL) see[k] = f(k, !!on); show(); tell('layers'); };
let box = null, open = null; const key = (kinds, names) => el('div', 'key2', kinds.map((k, i) => el('span', '', sign(k), names[i])));
function show() {
  if (!box || box.hidden) return; const at = box.scrollTop, was = document.activeElement?.dataset?.layer; box.replaceChildren(...GROUPS.flatMap(([title, l]) => [el('b', '', title), el('div', 'switches', l.map(([k, text, , pic, n]) => { const b = press('', '', () => set((q, on) => q === k ? !see[q] : see[q])); b.append(...[pic && sign(pic), text, n && S.w && el('small', '', String(n(S.w)))].filter(Boolean)); b.setAttribute('aria-pressed', see[k]); b.dataset.layer = k; return b; }))]),
    ...[see.needs && key(Object.keys(NEEDS), Object.values(NEEDS)), see.roles && key(ROLES, ROLES.map(r => r[0].toUpperCase() + r.slice(1)))].filter(Boolean), el('div', 'usual', press('link', 'The usual', () => set((_, on) => on)), press('link', 'All on', () => set(() => true)), press('link', 'All off', () => set(() => false)))); box.scrollTop = at; if (was) box.querySelector(`[data-layer=${was}]`)?.focus({ preventScroll: true });
}
export const closeLayers = () => { if (!box || box.hidden) return false; box.hidden = true; open.setAttribute('aria-expanded', false); return true; };
export function startLayers(frame, bar) {
  open = press('', 'Layers', () => { if (!closeLayers()) { box.hidden = false; open.setAttribute('aria-expanded', true); show(); } }); open.setAttribute('aria-expanded', false); bar.append(open);
  box = el('div', ''); box.id = 'layers'; box.hidden = true; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'What the map shows'); frame.append(box);
}
// The numbers change with the world. A finger on the list goes first
export const freshLayers = () => { if (box && !box.hidden && !box.matches(':active')) show(); };
