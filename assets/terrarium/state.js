// What every part of the page shares: the tick on screen, who is being followed, and a few words for showing people.
import * as source from './source.js?v=139c7003';
export const S = { w: null, live: null, past: null, ground: null, facts: null, follow: null, town: null, hunt: null, over: null, tile: null, days: [], tree: null, log: null, playing: false, every: 0 };
export const $ = id => document.getElementById(id);
export const el = (t, cls, ...kids) => { const e = document.createElement(t); if (cls) e.className = cls; e.append(...kids.flat(9).filter(k => k || k === 0)); return e; };
export const press = (cls, text, fn, label) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; if (label) b.setAttribute('aria-label', label); return b; };
export const svg = (t, a = {}, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) if (a[k] != null) e.setAttribute(k, a[k]); e.append(...kids); return e; };
// New content for a box. Whatever still looks the same stays where it is, so that a tick doesn't take away what somebody is reading, tapping or tabbing through.
// Pieces with a data-k belong together even when they look different
const alike = (a, b) => a.dataset?.k || b.dataset?.k ? a.dataset?.k === b.dataset?.k : a.isEqualNode(b);
const become = (a, b) => {
  if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return; } a.onclick = b.onclick;
  if (a.isEqualNode(b)) { const n = b.querySelectorAll('button,g'); a.querySelectorAll('button,g').forEach((e, i) => e.onclick = n[i].onclick); return; }
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name); for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value); swap(a, [...b.childNodes]);
};
export function swap(box, kids) {
  const old = [...box.childNodes]; let j = 0; kids.forEach((n, i) => {
    let m = j; while (m < old.length && !alike(old[m], n)) m++;
    if (m === old.length) { const o = old[j]; if (!o || n.dataset?.k || o.dataset?.k || o.nodeName !== n.nodeName || o.className !== n.className || kids.slice(i + 1).some(x => alike(o, x))) { box.insertBefore(n, o || null); return; } m = j; }
    while (j < m) old[j++].remove(); become(old[j++], n);
  }); while (j < old.length) old[j++].remove();
}
export const many = (n, s) => `${n} ${s}${n === 1 ? '' : 's'}`, cap = t => t ? t[0].toUpperCase() + t.slice(1) : '', list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
export const keep = { get(k) { try { return localStorage.getItem('terrarium:' + k); } catch { return null; } }, set(k, v) { try { localStorage.setItem('terrarium:' + k, v); } catch { } } };

// Parts of the page say what changed ('tick', 'who', 'tile', 'days', 'tree'), and whoever cares listens
const ears = []; export const on = f => ears.push(f), tell = what => { for (const f of ears) try { f(what); } catch (e) { console.error(e); } };

// The same order as SHIRTS in world.mjs, which is how strangers describe each other
export const COLORS = ['#d8432b', '#2f6fd0', '#e0a21b', '#a04cc0', '#2a9d8f', '#e57aa0', '#e8742c', '#efeae0', '#8a5a34', '#2b2b2b', '#9b9ba3', '#8ecae6', '#8c1d2f', '#a5d332', '#f3dc9b', '#1f2f6b', '#6b7d1e', '#c9a7e8', '#0f6e78', '#f5b08c', '#4b2a78', '#a6e3c0', '#b4531f', '#b9a27a'];
export const color = n => COLORS[Math.max(0, (S.live || S.w).people.findIndex(p => p.name === n)) % COLORS.length];
export const person = n => S.w?.people.find(p => p.name === n), DAY = 240, dayOf = t => 1 + Math.floor(t / DAY);
export const when = t => `day ${dayOf(t)}, tick ${t}`;
export const KIN = { baby: ['baby boy', 'baby girl'], child: ['boy', 'girl'], young: ['young man', 'young woman'], grown: ['man', 'woman'], old: ['old man', 'old woman'] };
// The server goes on counting for the dead, so that's taken off again
const aged = p => Math.max(0, Math.floor(p.age - (p.alive || p.died == null ? 0 : (S.w.tick - p.died) / DAY)));
export const who = p => p.sex ? `${KIN[p.stage]?.[p.sex === 'man' ? 0 : 1] || p.sex}, ${aged(p) ? many(aged(p), 'day') + ' old' : 'born today'}` : '';
const PLURAL = { wolf: 'wolves', sheep: 'sheep', fish: 'fish', ox: 'wild oxen', bird: 'grouse' };
export const counted = (k, n) => n === 1 ? `1 ${NAMES[k] || k}` : `${n} ${PLURAL[k] || (NAMES[k] || k) + 's'}`;
export const NAMES = { bird: 'grouse', goat: 'wild goat', horse: 'wild horse', ox: 'wild ox' }, VERB = { whisper: 'whispers', talk: 'says', shout: 'shouts' };
export const feels = p => (p.bonds || []).map(([n, t, f]) => { const a = [t >= 60 ? 'trusts ' + n + ' deeply' : t >= 20 ? 'trusts ' + n : t <= -60 ? 'does not trust ' + n + ' at all' : t <= -20 ? 'distrusts ' + n : '', f >= 60 ? 'is terrified of ' + n : f >= 25 ? 'is afraid of ' + n : ''].filter(Boolean); return a.join(' and '); }).filter(Boolean);
// What to show of a line: everything, or only what the person you're following caught of it
export const caught = l => { if (!S.follow || l.who === S.follow) return l.text; const h = l.heard.find(h => h[0] === S.follow); return h ? h[2] : null; };
export const follow = n => { S.follow = n; tell('who'); };
export const pickTile = t => { S.tile = t; tell('tile'); };
// A settlement people made. Opening one shows who lives there, and marks them on the map
export const pickTown = n => { S.town = n; S.hunt = null; if (n) S.follow = null; tell('town'); };
// People who are out hunting together, by the settlement they come from
export const pickHunt = n => { S.hunt = n; if (n) S.follow = null; tell('hunt'); };
export const town = n => (S.w?.towns || []).find(t => t[0] === n), homeTown = n => (S.w?.towns || []).find(t => t[5].includes(n));
// A tick from before the hunt itself was sent along only knows it from what everybody was doing
const hunts = new WeakMap(), TOGETHER = /^hunting (?:the )?(.+) with the others$/; export const parties = w => {
  if (!hunts.has(w)) hunts.set(w, (w.towns || []).flatMap(t => { const h = t[7]?.hunt; if (h) return [{ ...h, town: t[0], left: Math.max(1, h.n - h.killed), what: counted(h.kind, Math.max(1, h.n - h.killed)) }]; const l = w.people.filter(p => p.alive && t[5].includes(p.name) && TOGETHER.test(p.task?.[0] || '')); return l.length > 1 ? [{ town: t[0], folk: l.map(p => p.name), what: 'the ' + TOGETHER.exec(l[0].task[0])[1] }] : []; })); return hunts.get(w);
};
export const party = n => S.w && parties(S.w).find(h => h.town === n), PHASES = [['call', 'Calling the others'], ['arm', 'Getting weapons'], ['meet', 'Gathering'], ['go', 'On the way'], ['fight', 'Fighting']];
export const goal = h => h.phase === 'fight' ? `Fighting ${h.what}` : ['call', 'arm', 'meet'].includes(h.phase) ? `Getting ready to hunt ${h.what}` : `Hunting ${h.what}`;
// Where a group is: the middle one of them, so that somebody who lags behind doesn't matter
export const middle = l => { const m = f => l.map(f).sort((a, b) => a - b)[l.length >> 1]; return l.length ? { x: m(p => p.x), y: m(p => p.y) } : null; };

// ------------------------------------------------------------- the world as it runs, and looking back while it does
const seen = new Map();
const load = (t, by = 1) => { let f = seen.get(t); if (!f) { f = source.at(t, by); seen.set(t, f); f.then(x => { if (!x) seen.delete(t); }); if (seen.size > 70) seen.delete(seen.keys().next().value); } return f; };
// One tick is asked for at a time. Dragging the slider wants hundreds of them, so whatever comes back is shown, and then the newest one wanted is next
let asked = null; export async function go(t) {
  if (!S.live) return; if (t >= S.live.tick) { S.past = null; S.w = S.live; tell('tick'); return; }
  S.past = Math.max(t, S.live.from); tell('slide');
  await (asked ||= (async () => { for (let at = null; S.past !== null && S.past !== at;) { at = S.past; const f = await load(at, S.playing ? speed[1] : 1); if (f && S.past !== null) { S.w = f; tell('tick'); } } asked = null; })());
}
// Playing the past like a film: how fast, how many ticks at a time, and how long each picture stays. Above 2 it leaves ticks out instead of asking for more
// pictures a second, so that the server and a phone can keep up. When everybody sleeps it takes at least 4 at a time
export const SPEEDS = [[.5, 1, 1400], [1, 1, 700], [2, 1, 350], [4, 2, 350], [10, 5, 350], [30, 15, 350]]; const find = x => SPEEDS.find(s => s[0] === +x); let speed = find(keep.get('speed')) || SPEEDS[1], wake = () => { };
export const pace = x => { if (find(x)) { speed = find(x); keep.set('speed', x); wake(); } return speed[0]; };
// Stopping and starting again quickly begins a new film, and the old one ends when it wakes up
let film = 0; export async function play(on = !S.playing) {
  if (on === S.playing || !S.live) return; const me = ++film; S.playing = on; tell('play'); if (!on) return; const day = Math.floor(S.live.tick / DAY) * DAY;
  if (S.past === null) await go(Math.max(S.live.from, S.live.tick - day < 30 ? day - DAY : day));                             // from the start of today, or of yesterday when today has only begun
  while (me === film) {
    const [, by, ms] = speed, all = S.w.people.every(p => !p.alive || p.asleep) ? Math.max(4, by) : by, next = S.past === null ? Infinity : S.past + all, from = performance.now(); S.every = ms; if (next >= S.live.tick) { go(Infinity); play(false); return; }
    for (let i = 1; i < 4; i++) if (next + i * all < S.live.tick) load(next + i * all, by); await go(next); await new Promise(r => { wake = r; setTimeout(r, Math.max(30, ms - (performance.now() - from))); }); if (document.hidden) play(false);
  }
}
export const get = source.get, TICK = source.tick;
// Parts that are only asked for when the world says there's more of them (n). What didn't arrive doesn't count, so the next tick asks again
const had = {}, asking = new Set(), part = async (what, n, url, take) => { if (had[what] === n || asking.has(what)) return; asking.add(what); const x = await get(url); asking.delete(what); if (x) { had[what] = n; take(x); tell(what); } };
const refresh = () => { part('days', S.live.days, '/days', x => S.days = x); if (S.wantTree) part('tree', S.live.objects, '/tree', x => S.tree = x); if (S.wantLog) askLog(); };
// Only the lines that are new. A shorter log than last time means it was written again, so that starts over
export const askLog = () => { S.wantLog = true; if (!S.live) return; const start = S.live.log < had.log ? 0 : S.log?.length || 0; part('log', S.live.log, '/log/' + start, x => S.log = [...(S.log || []).slice(0, start), ...x]); };
export const askTree = () => { S.wantTree = true; if (S.live) refresh(); };
export function start() {
  const basics = () => { part('ground', 1, '/ground', x => S.ground = x); part('facts', 1, '/facts', x => S.facts = x); if (!S.ground || !S.facts) setTimeout(basics, 3000); }; basics(); listen();
}
function listen() {
  source.listen(x => { S.live = x; S.lost = false; if (S.past === null) { S.w = S.live; tell('tick'); } else if (S.w) tell('slide'); refresh(); }, () => { S.lost = true; if (S.w) tell('slide'); });
}
