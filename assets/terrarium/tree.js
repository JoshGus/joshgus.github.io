// The tech tree, on a screen of its own. The server works out what can be made from what (tree.mjs), and this lays it
// out the way D2 does: a box for every thing, grouped by kind, going from left to right, with arrows from what it's made of.
import * as A from './art.js?v=4a5e3c89';
import { S, $, el, press, swap, svg, on, tell, askTree, go, follow, many, cap, list, when, dayOf, color } from './state.js?v=4a5e3c89';

const BW = 160, BH = 46, GAP = 10, COL = BW + 40, ROWS = 7, PAD = 26, HEAD = 44, SKILL = { craft: 'crafting', build: 'building', forage: 'foraging', farm: 'growing food' };
let box = null, view, sky, card, sel = null, lane = '', man = '', reveal = false, open = new Set(), spread = new Set(), cam = { x: 0, y: 0, k: 0 }, now = null, drawnFor = '', pressed;
askTree();

// The thing in the tree that somebody has in their bag. "Fine stone tool" is a stone tool
export function shownItem(name) { if (!S.tree) return null; const t = S.tree.byName ||= new Map(S.tree.nodes.map(n => [n.name.toLowerCase(), n])); let words = name.toLowerCase().replace(/ \(.*$/, '').split(' '); while (words.length) { const n = t.get(words.join(' ')); if (n) return n; words = words.slice(1); } return null; }
export function openTree(id) {
  if (!box) build(); box.hidden = false; history.replaceState(null, '', '#tree'); askTree(); cover(true); if (id) { sel = id; unfold(S.tree?.nodes.find(n => n.id === id)); if (lane) lane = ''; } draw(true); if (id && now?.at[id]) center(id); box.querySelector('.end').focus({ preventScroll: true });
}
function close() { box.hidden = true; history.replaceState(null, '', location.pathname); cover(false); ($('open-tree').offsetParent ? $('open-tree') : $('tree-tab')).focus({ preventScroll: true }); }
// The page behind it can't be reached with the keyboard, and the map rests
function cover(yes) { S.covered = yes; for (const e of document.body.children) if (e !== box) e.inert = yes; tell('covered'); }

// ------------------------------------------------------------- what's in it at the tick on screen
// Inventions that do the same job fold into one box. Two dozen ways to make something sharp are one step, not two dozen
const JOBS = { sharp: 'Blades', hard: 'Hammers', burns: 'Fire makers', holds: 'Containers', warm: 'Warm things', binds: 'Ties', pretty: 'Ornaments' }, jobOf = n => { const k = n?.kind === 'made' && Object.entries(n.p || {}).sort((a, b) => b[1] - a[1])[0]?.[0]; return JOBS[k] ? k : null; }, strong = n => Object.values(n.p || {})[0] || 0;
const unfold = n => { if (jobOf(n)) open.add('=' + jobOf(n)); else if (n?.dead) open.add(root(n)); };
const node = id => S.tree.nodes.find(n => n.id === id), root = n => { while (n?.dead) n = node(n.by); return n?.id; };
const needs = n => { const out = []; for (const x of n.any ? n.ways : n.ways.slice(0, 1)) { for (const i of x.of) out.push([i, '']); if (x.at) out.push([x.at, 'tool']); if (x.tool?.[2]) out.push([x.tool[2], 'tool']); } if (n.tool?.[2]) out.push([n.tool[2], 'tool']); const seen = new Set(); return out.filter(([i]) => i !== n.id && !seen.has(i) && seen.add(i)); };
function pick() {
  const t = S.w.tick, found = n => !!n.first && n.first.tick <= t, all = S.tree.nodes.filter(n => n.kind === 'made' ? found(n) : n.kind === 'goal' ? n.added <= t : true), has = new Set(all.map(n => n.id)), folds = {}, out = new Map();
  let keep = all; if (lane) { const mine = new Set(all.filter(n => n.lane === lane).map(n => n.id)); for (const n of all) if (n.lane === lane && !(n.dead && !open.has(root(n)))) for (const [i] of needs(n)) mine.add(i); keep = all.filter(n => mine.has(n.id)); }
  const jobs = {}, into = new Map(); for (const n of keep) if (jobOf(n)) (jobs[jobOf(n)] ||= []).push(n); for (const j in jobs) if (jobs[j].length < 3) delete jobs[j]; else if (!open.has('=' + j)) for (const n of jobs[j]) into.set(n.id, '=' + j);
  const link = (l, me) => { const seen = new Set([me]); return l.filter(([i]) => has.has(i)).map(([i, sort]) => [into.get(i) || i, sort]).filter(([i]) => !seen.has(i) && seen.add(i)); };
  for (const n of keep) if (n.dead && !jobs[jobOf(n)]) { const r = root(n); if (r && has.has(r) && (!lane || n.lane === lane)) (folds[r] ||= []).push(n); } for (const r in folds) if (folds[r].length < 2) delete folds[r];       // one alone isn't worth a box
  for (const n of keep) { if (into.has(n.id) || (n.dead && !jobs[jobOf(n)] && folds[root(n)] && !open.has(root(n)))) continue; out.set(n.id, { ...n, found: found(n), needs: link(needs(n), n.id) }); }
  for (const [j, l] of Object.entries(jobs)) { const id = '=' + j, first = l.reduce((a, n) => n.first.tick < a.tick ? n.first : a, l[0].first), lanes = l.map(n => n.lane), at = { id, job: j, members: l, lane: lanes.sort((a, b) => lanes.filter(x => x === b).length - lanes.filter(x => x === a).length)[0], depth: Math.min(...l.map(n => n.depth)), found: true, first };
    out.set(id, open.has(id) ? { ...at, kind: 'more', name: `Fold ${l.length} ${JOBS[j].toLowerCase()}`, needs: [] } : { ...at, kind: 'made', name: `${JOBS[j]} \u00d7 ${l.length}`, p: l.slice().sort((a, b) => strong(b) - strong(a))[0].p, needs: link(l.flatMap(needs).filter(([i]) => jobOf(node(i)) !== j), id) }); }
  for (const [r, l] of Object.entries(folds)) { const a = node(r); if (out.has(r)) out.set('+' + r, { id: '+' + r, fold: r, kind: 'more', name: open.has(r) ? `Fold ${l.length} away` : `+${l.length} that led nowhere`, lane: l[0].lane, depth: a.depth + 1, found: true, needs: [[r, '']] }); }
  return out;
}
const best = n => n.members.slice().sort((a, b) => strong(b) - strong(a))[0];
// Columns by how far along a thing is. In each column the order follows whatever a box is connected to, so that arrows cross less
function lay(nodes) {
  const lanes = Object.keys(S.tree.lanes).filter(l => [...nodes.values()].some(n => n.lane === l)), cells = {}, order = {}, kids = {}, deep = Math.max(...[...nodes.values()].map(n => n.depth)) + 1; for (const n of nodes.values()) { ((cells[n.lane] ||= [])[n.depth] ||= []).push(n); for (const [i] of n.needs) (kids[i] ||= []).push(n.id); }
  const rank = () => { let y = 0; for (const l of lanes) { let most = 0; for (const c of cells[l]) if (c) { c.forEach((n, i) => order[n.id] = y + (i + .5) / c.length * 8); most = Math.max(most, c.length); } y += 10; } }; for (const l of lanes) for (const c of cells[l]) c?.sort((a, b) => (a.kind === 'more') - (b.kind === 'more') || (a.name < b.name ? -1 : 1)); rank();
  for (let r = 0; r < 14; r++) { for (const l of lanes) for (const c of cells[l]) { if (!c) continue; const v = new Map(c.map(n => { const near = (r % 2 ? kids[n.id] || [] : n.needs.map(x => x[0])).filter(i => order[i] != null).map(i => order[i]); return [n, near.length ? near.reduce((a, b) => a + b, 0) / near.length : order[n.id]]; })); c.sort((a, b) => v.get(a) - v.get(b)); } rank(); }
  const wide = Array.from({ length: deep }, (_, d) => Math.max(1, ...lanes.map(l => Math.ceil((cells[l][d]?.length || 0) / ROWS)))), from = []; let x = PAD; for (const w of wide) { from.push(x); x += w * COL; }
  const at = {}, boxes = []; let y = 0; for (const l of lanes) {
    const rows = Math.max(...cells[l].filter(Boolean).map(c => Math.ceil(c.length / Math.ceil(c.length / ROWS)))), h = HEAD + rows * (BH + GAP) - GAP + PAD; cells[l].forEach((c, d) => { if (!c) return; const cols = Math.ceil(c.length / ROWS), each = Math.ceil(c.length / cols); c.forEach((n, i) => { const k = Math.floor(i / each), tall = Math.min(each, c.length - k * each); at[n.id] = [from[d] + k * COL + (d ? 0 : (wide[d] - cols) * COL), y + HEAD + ((rows - tall) / 2 + i % each) * (BH + GAP)]; }); });
    boxes.push([l, y, h]); y += h + 22;
  } return { at, boxes, w: x - 40 + PAD, h: y - 22, nodes };
}

// ------------------------------------------------------------- drawing it
const short = (t, n = 15) => t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t, mark = (id, c) => svg('marker', { id, viewBox: '0 0 8 8', refX: 7.4, refY: 4, markerWidth: 8, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto' }, svg('path', { d: 'M0 0.6L8 4L0 7.4Z', fill: c }));
function draw(fit) {
  if (!box || box.hidden || !S.w) return; pressed(); if (!S.tree) { card.hidden = true; return; } const t = S.w.tick; slider(); const nodes = pick(), key = [lane, man, reveal, [...open], [...nodes.values()].map(n => n.id + (n.found ? 1 : 0)).join()].join('|');
  if (key !== drawnFor) {
    drawnFor = key; now = lay(nodes); const g = svg('g', { id: 'tree-all' }), edges = svg('g'), tops = svg('g'), stations = new Set(Object.keys(S.tree.stations));
    for (const [l, y, h] of now.boxes) g.append(svg('g', { class: 'lane' }, svg('rect', { x: 0, y, width: now.w, height: h, rx: 8 }), svg('text', { x: PAD, y: y + 29 }, S.tree.lanes[l])));
    now.lines = []; for (const n of nodes.values()) for (const [i, sort] of n.needs) { const a = now.at[i], b = now.at[n.id]; if (!a || !b) continue; const x1 = a[0] + BW, y1 = a[1] + BH / 2, x2 = b[0], y2 = b[1] + BH / 2, back = x2 <= x1, dx = back ? 70 : Math.max(26, (x2 - x1) * .45), e = svg('path', { class: ['edge', sort, n.kind === 'made' || n.kind === 'more' ? 'made' : n.kind === 'goal' ? 'goal' : '', n.found && nodes.get(i).found ? '' : 'hidden'].filter(Boolean).join(' '), d: `M${x1} ${y1}C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`, 'marker-end': `url(#${n.kind === 'made' || n.kind === 'more' ? 'tip-made' : n.kind === 'goal' ? 'tip-goal' : 'tip'})` }); edges.append(e); now.lines.push([i, n.id, e]); }
    now.boxOf = {}; for (const n of nodes.values()) {
      const [x, y] = now.at[n.id], known = n.found || reveal || n.kind === 'goal', b = svg('g', { class: ['node', n.kind, stations.has(n.id) ? 'station' : '', n.found ? '' : 'hidden'].filter(Boolean).join(' '), transform: `translate(${x} ${y})`, tabindex: 0, role: 'button', 'aria-label': known ? n.name : 'Not found yet', 'data-id': n.id }, svg('rect', { width: BW, height: BH, rx: 6 }));
      if (n.kind === 'more') b.append(svg('text', { x: BW / 2, y: BH / 2 + 5, 'text-anchor': 'middle' }, n.name)); else if (!known) b.append(svg('text', { x: BW / 2, y: BH / 2 + 6, 'text-anchor': 'middle', style: 'font-size:18px' }, '?'));
      else b.append(svg('image', { href: A.url(A.icon(n.members ? best(n) : n)), x: 8, y: 8, width: 30, height: 30 }), svg('text', { x: 46, y: 20 }, short(n.name)), svg('text', { x: 46, y: 35, class: 'sub' }, n.members ? short(many(new Set(n.members.map(m => m.first.who)).size, 'inventor'), 20) : n.found ? short(`${n.first.who ? n.first.who + ', ' : ''}day ${dayOf(n.first.tick)}`, 20) : n.kind === 'goal' ? 'Not reached yet' : 'Not found yet'));
      tops.append(b); now.boxOf[n.id] = b;
    } g.append(edges, tops); sky.replaceChildren(svg('defs', {}, mark('tip', '#8b7a68'), mark('tip-made', '#7a5aa6'), mark('tip-goal', '#b07a00')), g);
  }
  if (sel && !nodes.has(sel)) sel = null; light(); if (fit && !cam.k || fit === 'whole') start(); move(); tellCard();
}
// Pick a box and everything it took to get there lights up, and what it leads to. Pick a person and it's what they can make
function light() {
  const lit = new Set(), up = id => { if (lit.has(id)) return; lit.add(id); for (const [i] of now.nodes.get(id)?.needs || []) up(i); }, g = $('tree-all'), who = S.w.people.find(p => p.name === man); let chain = null;
  if (sel) { up(sel); chain = new Set(lit); for (const [a, b] of now.lines) if (a === sel) lit.add(b); } else if (who) { const can = new Set((who.recipes || []).map(r => shownItem(r)?.id)), has = new Set((who.bag || []).map(b => shownItem(b[0])?.id)); for (const n of now.nodes.values()) if ([n, ...n.members || []].some(m => can.has(m.id) || has.has(m.id) || m.first?.who === man)) lit.add(n.id); }
  g.classList.toggle('picked', !!sel || !!who); for (const [id, b] of Object.entries(now.boxOf)) { b.classList.toggle('lit', lit.has(id)); b.classList.toggle('sel', id === sel); } for (const [a, b, e] of now.lines) e.classList.toggle('lit', sel ? a === sel || chain.has(a) && chain.has(b) : lit.has(a) && lit.has(b));
}
// Opens as wide as the screen, from the top. Fit shows all of it at once
function start() { whole(); const W = view.clientWidth, k = Math.min(1.1, Math.max(W < 700 ? .62 : .7, W / (now.w + 30))); if (k <= cam.k) return; cam.k = k; cam.x = Math.max(12, (W - now.w * k) / 2); cam.y = 12; if (W < 700) cam.x = 12 - Math.max(0, Math.min(...Object.values(now.at).map(a => a[0])) - 20) * k; move(); }
const move = () => $('tree-all')?.setAttribute('transform', `translate(${cam.x} ${cam.y}) scale(${cam.k})`);
function whole() { const W = view.clientWidth, H = view.clientHeight; if (!W || !now) return; const k = Math.min(W / (now.w + 40), H / (now.h + 40)); cam.k = Math.min(1.1, k); cam.x = Math.max(12, (W - now.w * cam.k) / 2); cam.y = Math.max(12, (H - now.h * cam.k) / 2); move(); }
function center(id) { const a = now.at[id]; if (!a) return; cam.k = Math.max(cam.k, .8); cam.x = view.clientWidth / 2 - (a[0] + BW / 2) * cam.k; cam.y = view.clientHeight / 2 - (a[1] + BH / 2) * cam.k; move(); }
function zoom(f, x = view.clientWidth / 2, y = view.clientHeight / 2) { const k = Math.max(.12, Math.min(2.5, cam.k * f)); cam.x = x - (x - cam.x) * k / cam.k; cam.y = y - (y - cam.y) * k / cam.k; cam.k = k; move(); }
function choose(id) { if (id?.[0] === '+' || id?.[0] === '=' && open.has(id)) { const r = id[0] === '=' ? id : id.slice(1), b = now.boxOf[id].getBoundingClientRect(); open.has(r) ? open.delete(r) : open.add(r); sel = null; draw(); const c = now.boxOf[id]?.getBoundingClientRect(); if (c) { cam.x += b.x - c.x; cam.y += b.y - c.y; move(); } return; } sel = sel === id ? null : id; if (sel) man = '', box.querySelector('select').value = ''; draw(); if (sel && view.clientWidth < 760) requestAnimationFrame(() => into(sel)); }
// Spreads a folded job out, where it was
function choose1(id) { open.add(id); sel = null; draw(); center(id); }
// On a phone the card covers part of the view. Bring the box back into what's left
function into(id) { const a = now.at[id], x = a[0] * cam.k + cam.x, y = a[1] * cam.k + cam.y; if (x < 8 || x + BW * cam.k > view.clientWidth - 8) cam.x += view.clientWidth / 2 - x - BW * cam.k / 2; if (y < 8 || y + BH * cam.k > view.clientHeight - 60) cam.y += view.clientHeight / 2 - y - BH * cam.k / 2; move(); }

// ------------------------------------------------------------- the card beside it
const chipOf = id => { const n = node(id); if (!n) return el('span', 'thing', id); const seen = n.first?.tick <= S.w.tick || reveal || n.kind === 'goal', b = press('thing', '', () => { unfold(n); lane = lane && now.nodes.has(id) ? lane : ''; sel = id; draw(); center(id); }); if (seen) { const i = el('img'); i.alt = ''; i.src = A.url(A.icon(n)); b.append(i, n.name); } else b.append('?'); return b; };
const KIND = { raw: 'Found in the wild', item: 'Made by hand', gear: 'A tool or something to wear', place: 'Built on the ground', piece: 'A piece of a house', plan: 'A whole building', knack: 'Something they can learn', made: 'An invention', goal: 'A goal from the dungeon master' };
function tellCard() {
  const n = sel && now.nodes.get(sel); card.hidden = !n; if (!n) return; const w = S.w, known = n.found || reveal || n.kind === 'goal', out = [press('close', 'Close', () => choose(sel))];
  const same = card.dataset.for === n.id, put = l => { if (same) swap(card, l); else { card.replaceChildren(...l); card.scrollTop = 0; } }; card.dataset.for = n.id;
  if (!known) { put([...out, el('h2', '', '?'), el('p', '', 'Nobody has found this yet.'), el('small', '', 'Turn on "Show unfound" to see what it is.')]); return; }
  if (n.members) { const l = n.members.slice().sort((a, b) => strong(b) - strong(a) || a.first.tick - b.first.tick), by = {}; for (const m of l) by[m.first.who] = (by[m.first.who] || 0) + 1; const i = el('img', 'big'); i.alt = ''; i.src = A.url(A.icon(l[0])); put([...out, i, el('h2', '', n.name), el('small', '', 'Inventions that all do the same job'), el('p', '', `The best is the ${l[0].name} (${n.job} ${strong(l[0])}). ${list(Object.entries(by).sort((a, b) => b[1] - a[1]).map(([w, k], i) => i ? `${w} ${k}` : `${w} came up with ${k}`))}.`), el('p', '', press('link', 'Show each of them in the tree', () => choose1(n.id))), el('h3', '', 'All of them'), el('div', 'things', l.map(m => chipOf(m.id)))]); return; }
  const i = el('img', 'big'); i.alt = ''; i.src = A.url(A.icon(n)); out.push(i, el('h2', '', cap(n.name)), el('small', '', KIND[n.kind] + (S.tree.stations[n.id] ? ', and other things are made at it' : '')));
  if (n.looks) out.push(el('p', '', cap(n.looks))); if (n.kind === 'goal') out.push(el('p', '', `The dungeon master thought of this on ${when(n.added)}. It's for ${n.use}.`));
  out.push(el('p', '', n.found ? n.first.who ? `${n.first.who} was the first to ${n.kind === 'raw' ? 'pick one up' : n.kind === 'made' ? 'come up with it' : 'have it'}, ` : 'First seen ' : n.kind === 'goal' ? 'Nobody has reached it yet.' : 'Nobody has found this yet.', n.found && press('link', when(n.first.tick), () => { go(n.first.tick); })));
  const able = w.people.filter(p => p.alive && (p.recipes || []).some(r => shownItem(r)?.id === n.id)).map(p => p.name), has = w.people.filter(p => p.alive && p.bag.some(b => shownItem(b[0])?.id === n.id)).map(p => p.name); if (n.kind !== 'raw') out.push(el('p', '', able.length ? `${list(able)} ${able.length > 1 ? 'know' : 'knows'} how to make it now.` : n.found && n.ways.length && n.kind !== 'plan' && n.kind !== 'knack' && n.kind !== 'piece' ? 'Nobody alive is known to remember how.' : '')); if (has.length) out.push(el('p', '', `${list(has)} ${has.length > 1 ? 'have' : 'has'} one.`));
  const good = Object.entries(n.p || {}); if (good.length) out.push(el('p', '', el('small', '', cap(good.map(([k, v]) => `${k} ${v}`).join(', ')))));
  if (n.from?.length) out.push(el('h3', '', 'Comes from'), el('p', '', cap(list(n.from.map(k => S.facts?.things[k]?.name || S.facts?.beasts[k]?.name || k))) + (n.tool ? `. Takes something ${n.tool[0]}` : '')));
  const ways = n.ways.filter(x => x.of.length || x.at || x.tool); if (ways.length) { const draw = x => el('div', 'way', el('div', 'things', x.of.map(chipOf)), el('small', '', [x.at && 'At ' + (S.tree.stations[x.at] || x.at), x.tool && `with something ${x.tool[0]}, ${x.tool[1]} or more`, x.stream && 'next to running water', x.needs && `${SKILL[x.needs[0]] || x.needs[0]} ${x.needs[1]} or more`, x.turns > 1 && `takes ${many(x.turns, 'turn')}`].filter(Boolean).map((t, i) => i ? t : cap(t)).join(', '))); out.push(el('h3', '', ways.length > 1 ? 'Ways to make it' : n.kind === 'knack' ? 'What it takes' : 'Made from'), ...ways.slice(0, spread.has(n.id) ? 99 : 3).map(draw)); if (ways.length > 3 && !spread.has(n.id)) { const b = press('link', `${ways.length - 3} more ways`, () => { spread.add(n.id); tellCard(); }); b.style.cssText = 'display:block;margin-top:10px'; out.push(b); } }
  const next = [...new Set(now.lines.filter(([a]) => a === n.id).map(x => x[1]))].filter(i => i[0] !== '+' && i[0] !== '='); if (next.length) out.push(el('h3', '', 'Leads to'), el('div', 'things', next.map(chipOf))); put(out);
}

// ------------------------------------------------------------- putting it on the screen
let range, label;
function slider() { range.min = S.live.from; range.max = S.live.tick; range.value = S.past ?? S.live.tick; label.textContent = S.past === null ? 'Now' : cap(when(S.past)); const s = box.querySelector('select'), names = S.live.people.map(p => p.name); if (s.options.length !== names.length + 1) { s.replaceChildren(new Option('Everyone', ''), ...names.map(n => new Option(n, n))); s.value = man; }
  for (const o of s.options) if (o.value) { const t = S.w.people.some(p => p.name === o.value) ? o.value : o.value + ', not here yet'; if (o.text !== t) o.text = t; } }
function build() {
  box = $('tree'); view = el('div', 'view'); sky = svg('svg', { 'aria-label': 'Everything that can be made, and what it is made of' }); card = el('aside', 'card'); card.hidden = true; const lanes = el('div', 'lanes'), LANE = { '': 'Everything', wood: 'Tools', clay: 'Metal', cloth: 'Cloth', food: 'Food', home: 'Building', farm: 'Farming', power: 'Power', sky: 'Sky' };
  pressed = () => { for (const b of lanes.children) if (b.dataset.lane != null) b.setAttribute('aria-pressed', b.dataset.lane === lane); show.setAttribute('aria-pressed', reveal); }; for (const [k, t] of Object.entries(LANE)) { const b = press('', t, () => { lane = k; sel = null; draw('whole'); }); b.dataset.lane = k; lanes.append(b); }
  const who = el('select'); who.setAttribute('aria-label', 'Show what one person knows'); who.onchange = () => { man = who.value; sel = null; draw(); }; const show = press('', 'Show unfound', () => { reveal = !reveal; draw(); }); lanes.append(show, who);
  range = el('input'); range.type = 'range'; range.setAttribute('aria-label', 'See the tree at an earlier tick'); range.style.cssText = 'padding:0;flex:1 1 120px;min-width:60px;max-width:320px;accent-color:var(--ink)'; range.oninput = () => go(+range.value); label = el('output'); label.style.cssText = 'align-self:center;font-size:.88rem;white-space:nowrap';
  const tools = el('div', 'tools', press('', '+', () => zoom(1.35), 'Zoom in'), press('', '\u2212', () => zoom(1 / 1.35), 'Zoom out'), press('', 'Fit', whole), range, label);
  const key = el('div', 'legend', [['#7d9140', '#eef0d8', 'Found in the wild'], ['#8b7a68', '', 'Made'], ['#c2571d', '', 'Things are made at it'], ['#7a5aa6', '#ece4f6', 'Invented'], ['#b07a00', '#fdeec3', 'Dungeon master\'s goal']].map(([c, b, t]) => { const i = el('i'); i.style.setProperty('--c', c); if (b) i.style.setProperty('--b', b); return el('span', '', i, t); }), el('span', '', el('u'), 'Ingredient'), el('span', '', el('u', 'tool'), 'Tool or place'));
  view.append(sky, tools); box.append(el('div', 'bar1', el('h2', '', 'Tech tree'), lanes, key, press('end', 'Back to the map', close)), view, card);
  // Drag, pinch, wheel, tap
  const held = new Map(), spot = e => { const r = view.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let tap = null, moved = false, from = null;
  sky.onpointerdown = e => { tap = held.size ? null : e.target.closest('.node')?.dataset.id || ''; moved = false; held.set(e.pointerId, from = spot(e)); sky.setPointerCapture(e.pointerId); }; sky.onpointercancel = e => { held.delete(e.pointerId); tap = null; };
  sky.onpointerup = e => { held.delete(e.pointerId); if (tap != null && !moved) { if (tap) choose(tap); else if (sel) choose(sel); } tap = null; };
  sky.onpointermove = e => { const a = held.get(e.pointerId); if (!a) return; const b = spot(e); if (!moved) { if (Math.hypot(b[0] - from[0], b[1] - from[1]) < 6 && held.size < 2) return; moved = true; } const other = [...held].find(([i]) => i !== e.pointerId)?.[1]; held.set(e.pointerId, b); if (other) { const d = q => Math.max(20, Math.hypot(q[0] - other[0], q[1] - other[1])); cam.x += (b[0] - a[0]) / 2; cam.y += (b[1] - a[1]) / 2; zoom(d(b) / d(a), (b[0] + other[0]) / 2, (b[1] + other[1]) / 2); } else { cam.x += b[0] - a[0]; cam.y += b[1] - a[1]; move(); } };
  view.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? .012 : .0045)), ...spot(e)); }, { passive: false });
  sky.onkeydown = e => { const id = e.target.dataset?.id; if (id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(id); now.boxOf[id]?.focus({ preventScroll: true }); } };
  addEventListener('keydown', e => { if (e.key !== 'Escape' || box.hidden) return; e.stopImmediatePropagation(); if (sel) choose(sel); else close(); }, true);
}
on(what => { if (what === 'tick' || what === 'tree') draw(true); });
