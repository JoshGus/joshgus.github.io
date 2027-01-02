// Everything around the map: the line at the top, scrolling back in time, the tabs, a page for every person and the
// dungeon master's box. map.js draws the world and tree.js the tech tree.
import { S, $, get, el, press, swap, svg, on, tell, start, go, play, pace, SPEEDS, askLog, follow, pickTile, many, cap, list, keep, color, person, who, NAMES, VERB, feels, caught, when, dayOf, DAY } from './state.js?v=4a5e3c89';
import * as M from './map.js?v=4a5e3c89';
import * as A from './art.js?v=4a5e3c89';
import { atlas } from './atlas.js?v=4a5e3c89';
import { trust } from './trust.js?v=4a5e3c89';
import { openTree, shownItem } from './tree.js?v=4a5e3c89';

const face = (p, dir = 'south') => { const i = el('img', 'face'); i.alt = ''; i.src = A.url(A.person({ shirt: color(p.name), name: p.name, dir, f: 0, woman: p.sex === 'woman', old: p.stage === 'old', marks: A.marksOf(p.injuries), lost: p.injuries?.filter(i => i.what === 'lost').map(i => i.part) || [], hat: p.wearing?.some(h => /hat|cap/.test(h)) })); return i; };
const pic = c => { const i = el('img'); i.alt = ''; i.src = A.url(c); return i; }, pc = c => Math.round(c * 100) + '%';
// The server writes to people as "you". On the page it's about them
const about = t => (t || '').split(/(?<=[.!?]) /).map(s => cap(s.replace(/^You (are|were|have) /, (_, v) => ({ are: 'is ', were: 'was ', have: 'has ' })[v]).replace(/^You /, ''))).join(' ').replace(/\byour\b/g, 'their').replace(/\byou\b/g, 'them');

// ------------------------------------------------------------- tabs
let tab = keep.get('tab') || 'talk'; const TABS = ['talk', 'people', 'story', 'animals']; if (!TABS.includes(tab)) tab = 'talk';
function show(t) { tab = t; keep.set('tab', t); document.body.dataset.tab = t; for (const b of document.querySelectorAll('[data-tab][role=tab]')) b.setAttribute('aria-selected', b.dataset.tab === t); for (const k of TABS) $(k).classList.toggle('on', k === t); P.scrollTop = 0; document.body.classList.remove('tall'); $('taller').setAttribute('aria-pressed', 'false'); fill(); }
// Only the tab on screen is built. What's being read stays where it is on the screen, also when something new comes in above it
const P = $('panel'); function fill() {
  if (!S.w) return; const top = P.getBoundingClientRect().top, seen = P.scrollTop ? [...$(tab).children].map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.bottom > top + 1) : [];
  ({ talk, people, story, animals })[tab](); const same = seen.find(([e]) => e.isConnected), d = same ? same[0].getBoundingClientRect().top - same[1].top : 0; if (Math.abs(d) > .5) P.scrollTop += d;
}
// Another list takes the place of the old one. The same list a tick later only changes where it has to
const put = (id, key, ...kids) => { const box = $(id); kids = kids.flat(9).filter(Boolean); if (box.dataset.list === key) swap(box, kids); else { box.dataset.list = key; box.replaceChildren(...kids); } };
// A tick waits while there's a finger on a list or the list is moving, so that a tap lands on what it was meant for. On an iPhone the click comes a moment after the finger is gone
let quiet = 0, due = 0; const hush = ms => { quiet = Math.max(quiet, performance.now() + ms); };
function refill() { clearTimeout(due); const left = quiet - performance.now(); if (left > 0) due = setTimeout(refill, Math.min(left, 100)); else { inspect(); fill(); } }
for (const b of [P, $('tile')]) { b.addEventListener('pointerdown', () => hush(5000)); b.addEventListener('scroll', () => hush(150), { passive: true }); b.addEventListener('click', () => { quiet = 0; }); }
for (const k of ['pointerup', 'pointercancel']) addEventListener(k, () => { quiet = Math.min(quiet, performance.now() + 350); });
const openPerson = n => { follow(n); show('people'); };

// ------------------------------------------------------------- what they say
const chip = text => { const d = el('div', 'chip', text); d.append(press('', 'Show everyone', () => follow(null))); return d; };
function talk() {
  const w = S.w, rows = (w.talk || []).slice().reverse().filter(([, l]) => caught(l) !== null).map(([t, l]) => {
    const p = person(l.who) || { name: l.who }, b = press('line ' + l.volume + (t === w.tick ? ' now' : ''), '', () => { go(t); M.look(l.x, l.y); }); b.dataset.k = t + l.who; b.append(face(p), el('span', '', el('b', '', l.who), el('small', '', `${cap(VERB[l.volume])}, ${when(t)}`)), el('p', '', caught(l) || '(only a voice)'));
    b.children[1].children[1].style.display = 'inline'; b.children[1].insertBefore(document.createTextNode(' '), b.children[1].children[1]);
    if (!S.follow) { const all = l.heard.filter(h => h[1] === 'all').map(h => h[0]), some = l.heard.filter(h => h[1] === 'parts').map(h => `${h[0]} caught "${h[2]}"`), only = l.heard.filter(h => h[1] === 'voice').map(h => h[0]); b.append(el('small', '', [all.length ? 'Heard by ' + list(all) : '', ...some, only.length ? list(only) + ' heard only a voice' : ''].filter(Boolean).join('. ') || 'Nobody heard')); }
    return b;
  }); put('talk', S.follow || '', S.follow && chip(`What ${S.follow} said and heard`), rows, !rows.length && el('p', 'none', 'Nothing yet'));
}

// ------------------------------------------------------------- people: a row each, and a page behind it
const NEEDS = [['Health', p => p.hp, '#c8402e'], ['Food', p => p.food, '#c98a1b'], ['Water', p => p.water, '#3f7fa6'], ['Warmth', p => p.warm, '#d9682b'], ['Stamina', p => p.stamina, '#5b7f12'], ['Rest', p => 100 - (p.tired || 0), '#7a5aa6']];
const meter = (e, v, c) => { e.style.setProperty('--v', Math.max(0, Math.min(100, v)) + '%'); e.style.setProperty('--c', c); return e; };
const state = p => [p.down != null ? `Collapsed, ${p.down} ticks to live` : '', p.asleep ? 'Asleep' : '', p.ill ? 'Sick' : '', p.expects ? 'Expecting a child' : '', p.wet > 70 ? 'Soaked' : p.wet > 30 ? 'Damp' : '', p.carries ? 'Carrying ' + p.carries : '', p.rides ? 'On a horse' : '', p.grief ? 'Grieving for ' + p.grief : ''].filter(Boolean);
const doing = p => p.working != null ? `Making something, ${many(p.working, 'more turn')}` : p.asleep ? 'Asleep' : p.result ? about(p.result) : 'Nothing in particular';
function people() {
  const w = S.w, one = S.follow && person(S.follow); if (one) { page(one); return; } const later = S.follow && S.live.people.find(p => p.name === S.follow);
  const rows = w.people.slice().sort((a, b) => b.alive - a.alive || (b.died || 0) - (a.died || 0)).map(p => {
    const b = press('who' + (p.alive ? '' : ' dead'), '', () => openPerson(p.name), 'Open ' + p.name), txt = el('span', '', el('b', '', p.name)); b.dataset.k = p.name; b.append(face(p), txt);
    if (!p.alive) { txt.append(el('small', '', `Died of ${p.cause || 'their wounds'}, day ${dayOf(p.died)}`)); b.append(el('span')); return b; }
    const bad = p.down != null || p.injuries.length; txt.append(el('small', bad ? 'bad' : '', p.down != null ? state(p)[0] : p.injuries.length ? cap(p.injuries.map(i => i.text).join(', ')) : doing(p)));
    b.append(el('span', 'mini', NEEDS.slice(0, 4).map(([n, f, c]) => meter(el('i'), f(p), c)))); return b;
  }), living = w.people.filter(p => p.alive).length;
  const end = rows.splice(living); put('people', '', later && chip(`${later.name} hasn't ${later.parents?.length ? 'been born' : 'arrived'} yet`), el('h3', '', many(living, 'person').replace('persons', 'people') + ' alive'), rows, ties(), end.length && [el('h3', '', 'The dead'), end]);
}
const maps = new Map(); let asked3 = ''; async function atlasOf(p) { const k = p.name + '|' + Math.floor(S.live.tick / 10); if (asked3 === k) return; asked3 = k; const d = await get('/map/' + encodeURIComponent(p.name)); if (d && S.ground) { const c = atlas({ ...d, x: p.x, y: p.y }); c.dataset.k = k; maps.set(p.name, c); if (S.follow === p.name) fill(); } }
const diaries = new Map(); let asked2 = ''; async function diary(p) { const k = p.name + '|' + dayOf(S.live.tick) + '|' + Math.floor(S.live.tick / 20); if (asked2 === k) return; asked2 = k; const d = await get('/diary/' + encodeURIComponent(p.name)); if (d) { diaries.set(p.name, d); if (S.follow === p.name) fill(); } }
const ends = new Map(); async function end1(p) { ends.set(p.name, null); const a = await get('/after/' + encodeURIComponent(p.name)); if (a) { ends.set(p.name, a); if (S.follow === p.name) fill(); } else setTimeout(() => ends.delete(p.name), 20000); }
const lives = new Map(); let asked = '';
async function life(p) { const k = p.name + '|' + S.live.tick; if (asked === k) return; asked = k; const l = await get('/life/' + encodeURIComponent(p.name)); if (!l) return; lives.set(p.name, l); if (S.follow === p.name && tab === 'people') refill(); }
const thing = (name, n, rare) => { const t = shownItem(name); return el('span', 'thing' + (rare ? ' rare' : ''), t && pic(A.icon(t)), name + (n > 1 ? ' \u00d7 ' + n : '')); };
// Tools have words like "fine" in front of their name that the tree doesn't know
const makes = name => { const t = shownItem(name), b = t ? press('thing', '', () => openTree(t.id)) : el('span', 'thing'); b.append(...[t && pic(A.icon(t)), name].filter(Boolean)); return b; };
function page(p) {
  life(p); const w = S.w, out = [], h = (t, ...k) => { k = k.flat(9).filter(Boolean); if (k.length) out.push(el('h3', '', t), ...k); }, lines = a => el('div', 'plain', a.filter(Boolean).map(t => el('p', '', t)));
  out.push(press('back', 'All people', () => follow(null)), el('div', 'top', face(p), el('div', '', el('h2', '', p.name), el('small', '', [cap(who(p)), p.alive ? '' : `Died of ${p.cause || 'their wounds'} on day ${dayOf(p.died)}, after ${many(p.died - p.born, 'tick')}`].filter(Boolean).join('. ')), el('p', '', cap(p.nature)))));
  if (p.fame?.length) out.push(el('p', '', `Known for: ${list(p.fame)}.`));
  if (p.alive) {
    out.push(el('div', 'bars', NEEDS.map(([n, f, c]) => meter(el('div', 'bar', `${n} ${Math.round(Math.max(0, f(p)))}`, el('i')), f(p), c))));
    const st = state(p); if (st.length) out.push(el('p', p.down != null ? 'bad' : '', st.join('. '))); if (p.injuries.length) out.push(el('p', 'bad', cap(p.injuries.map(i => `${i.text}, by ${i.by}`).join('. ')))); if (p.think) out.push(el('p', 'think', p.think)); out.push(el('p', '', doing(p)));
    const at = press('link', `Show on the map`, () => { M.cam.who = null; document.body.classList.remove('tall'); M.poke(); }); out.push(at);
    h(`Carrying ${p.load ?? 0} of ${p.space ?? 0}`, p.bag.length || p.holding?.length || p.wearing?.length ? [el('div', 'things', p.bag.map(([n, k, r]) => thing(n, k, r))), lines([p.holding?.length && 'In hand: ' + list(p.holding), p.wearing?.length && 'Wearing: ' + list(p.wearing)])] : el('small', '', 'Nothing'));
  }
  const made = [...new Set(p.recipes || [])]; h('Knows how to make', made.length && el('div', 'things', made.map(makes)));
  const kin = [p.partner && `Partners with ${p.partner}`, p.parents?.length && `Child of ${list(p.parents)}`, p.kids?.length && `Parent of ${list(p.kids)}`], op = Object.entries(p.opinions || {}).map(([n, t]) => `About ${n}: "${t}"`), vows = p.vows?.length && 'Promised ' + list(p.vows.map(v => v[0])), learnt = (p.ways || []).map(x => `Knows a ${x[0]} by ${x[2]}: "${x[1]}"`);
  h('Family and friends', lines([...kin, ...feels(p).map(cap), ...op, vows, ...learnt]).childNodes.length ? lines([...kin, ...feels(p).map(cap), ...op, vows, ...learnt]) : el('small', '', 'Nobody in particular yet'));
  const mo = p.mood; if (mo) { const bar = el('div', 'mood', el('i'), el('u')); bar.style.setProperty('--m', mo.mood + '%'); bar.style.setProperty('--e', mo.edge + '%'); bar.title = `Mood ${mo.mood}. Below ${mo.edge} it can get too much`; h(`Mood ${mo.mood}${mo.resolve ? `, ${mo.resolve[0]}` : mo.snap ? ', it got too much' : mo.mood < mo.edge ? ', close to too much' : ''}`, el('div', 'plain', mo.resolve && el('p', mo.resolve[1] ? 'rose' : 'hurt', `It was too much, and ${p.name} ${mo.resolve[2]}.`), mo.snap && el('p', 'hurt', `${p.name} ${mo.snap}.`), mo.burst && el('p', '', el('b', '', 'Today '), cap(mo.burst) + '.'), bar, el('ul', 'why', mo.why.map(([t, v]) => el('li', v > 0 ? 'up' : 'down', el('b', '', (v > 0 ? '+' : '') + v), ' ' + cap(t)))), !!mo.loves.length && el('p', '', el('b', '', 'Loves '), list(mo.loves) + '.'))); }
  if (p.chose?.length) h('Chose lately', el('div', 'plain', p.chose.slice().reverse().map(([t, x, y, why]) => el('p', '', el('b', '', cap(x) + ' '), `and not to ${y}, ${when(t)}.${why ? ` "${why}"` : ''}`))));
  if (p.role) h('Role', el('p', '', `${cap(p.role[0])} of ${p.role[1]}.`)); const nest = (S.w.homes || []).find(x => x[6] && x[5] === p.name && x[10]) || (S.w.homes || []).find(x => x[6] && x[11]?.live.includes(p.name)), mates = (nest?.[11]?.live || []).filter(n => n !== p.name); if (nest) h('Home', el('p', '', `${nest[5] === p.name ? 'A' : `${nest[5]}'s`} ${nest[4]}, ${nest[10]}.${mates.length ? ` Shared with ${list(mates)}.` : ''}${OPEN[nest[11]?.open] ? ` ${OPEN[nest[11].open]}.` : ''}`, press('link', 'Show on the map', () => M.look(nest[0] + (nest[2] >> 1), nest[1] + (nest[3] >> 1))))); if (p.task) h('Working on', el('p', '', `${cap(p.task[0])}${p.task[1] ? `, ${p.task[1]}` : ''}.`)); if (p.keeps?.length) h('Pictures they carry', el('div', 'plain', p.keeps.map(([n, t]) => el('p', '', el('b', '', cap(n) + ' '), t))));
  const in1 = p.inner; if (in1) h('What goes on inside', el('div', 'plain', in1.drive && el('p', '', el('b', '', 'Drive '), `${cap(in1.drive)}${in1.feeling ? `. Feels ${in1.feeling} about it` : ''}.${in1.second ? ` Also a little: ${in1.second}.` : ''}`), in1.dark && el('p', 'hurt', el('b', '', 'Deep down '), cap(in1.dark) + `.${in1.craves ? ` Wants ${in1.craves}.` : ''} Nobody is told.`), in1.secret && el('p', '', el('b', '', 'Secret '), `${cap(in1.secret)}. ${in1.knownBy?.length ? `Found out by ${list(in1.knownBy)}` : 'Nobody knows'}.`), !!in1.gifts?.length && el('p', '', el('b', '', 'Gifts '), `${cap(list(in1.gifts))}.`), !!in1.woke?.length && el('p', '', el('b', '', 'Woke up later '), `${cap(list(in1.woke))}.`)));
  if (p.self) { const col = (t, k) => el('div', '', el('h4', '', t), p.self[k].map(([n, v, most]) => { const r = el('div', '', cap(n), v != null && el('span', '', String(v))); if (most) r.title = 'Could reach ' + most; return r; }), !p.self[k].length && el('div', '', 'Nothing')); h('What they know about themselves', el('div', 'two', col('Knows', 'known'), col('Hasn\'t found out', 'unknown'))); }
  if (p.alive) { const f = [...(p.hears || []).map(x => 'Hears ' + x), ...(p.smells || []).map(cap), p.swim ? `Swims ${p.swim} of 100` : '', p.places?.length ? 'Has named ' + list(p.places.map(x => x.name)) : '', p.scripts ? 'Can read and write' : '']; if (f.some(Boolean)) h('Senses and places', lines(f)); }
  diary(p); const own = diaries.get(p.name), l = (own?.days || []).filter(x => x.day * DAY < w.tick).reverse(); if (S.past === null && own?.story) h('Their life, in their own words', el('p', 'think', own.story), own.want && el('p', '', `Wants: ${own.want.text}`)); if (l.length) h('Diary', el('div', 'plain', l.slice(0, 12).map(x => el('p', '', el('b', '', `Day ${x.day + 1} `), x.text))));
  if (S.past === null) { atlasOf(p); const c = maps.get(p.name); if (c) h('The map in their head', c, el('p', 'key', meter(el('span', '', meter(el('i'), 0, '#1d1712'), 'Seen'), 0, ''), el('span', '', meter(el('i'), 0, '#7a5aa6'), 'Told, or a sign'), el('span', '', meter(el('i'), 0, '#b3261e'), 'A lie'))); }
  h('Remembers', p.memories?.length && lines(p.memories.slice().reverse().map(([t, x, n]) => `${cap(when(t))}: ${x}${n > 1 ? ` (${n} times)` : ''}`)));
  if (!p.alive) { const a = ends.get(p.name), good = a?.ways?.filter(x => x.saved > 0) || []; if (a === undefined) end1(p); else if (a?.ways?.length) h('What could have saved them', el('p', '', a.luck * 2 >= a.of ? `Mostly better luck. Doing exactly the same, they live in ${a.luck} of ${a.of} tries.` : !good.length ? 'Nothing that was tried. From the moment it began it was too late.' : good[0].saved * 2 >= a.of ? 'Played again from when it began, with other luck each time:' : 'Probably nothing. Played again from when it began, with other luck each time:'), lines(good.slice(0, 4).map(x => `${cap(x.text)}: alive in ${x.saved} of ${x.of} tries`))); }
  const ev = plain(lives.get(p.name) || []).filter(([t, x]) => t <= w.tick && !/ (goes to sleep|wakes up)\.$/.test(x)).reverse(); const rows = []; let d = 0; for (const [t, x] of ev) { if (dayOf(t) !== d) { d = dayOf(t); rows.push(el('h4', '', 'Day ' + d)); } rows.push(event(t, x)); } h('Life so far', rows);
  put('people', p.name, out);
}
// Whoever invents a thing is also the first to make it. Once is enough
const plain = l => l.filter(([t, x]) => { const m = /^(.+) is the first to make (.+)\.$/.exec(x); return !m || !l.some(([u, y]) => u === t && y === `${m[1]} invents the ${m[2]}.`); });
const BIG = /\b(dies|died|is dead|invents|born|arrives|partners)\b|^It comes to | dreams of how /
const event = (t, x) => { const b = press('event' + (BIG.test(x) ? ' big' : ''), '', () => go(t)); b.title = 'Go to this moment'; b.append(el('time', '', String(t)), el('span', '', x)); return b; };
// The diagram of who trusts whom (trust.js), small in the panel and big over the map
const OPEN = { all: 'Open to everybody', family: 'Nobody else is let in', friends: 'Friends may come in' };
let wide = null; const bigger = () => { if (!wide) { wide = el('div', ''); wide.id = 'web'; wide.setAttribute('role', 'dialog'); wide.setAttribute('aria-label', 'Who trusts whom'); document.body.append(wide); addEventListener('keydown', e => { if (e.key === 'Escape') wide.hidden = true; }); } wide.hidden = false; const shut = press('', 'Back to the map', () => wide.hidden = true), draw = () => { const top = wide.scrollTop; wide.replaceChildren(el('div', 'bar1', el('h2', '', 'Who trusts whom'), shut), el('div', 'web', trust(n => { wide.hidden = true; openPerson(n); }, draw, true))); wide.scrollTop = top; }; draw(); shut.focus(); };
function ties() {
  const w = S.w, folk = w.people.filter(p => p.alive);
  const groups = (w.groups || []).map(g => el('p', '', el('b', '', g.name), `: ${list(g.members)}. ${g.leader ? g.leader + ' leads. ' : ''}${g.rules.length ? 'Rules: ' + g.rules.join('; ') + '. ' : ''}${g.votes.map(([r, y]) => `Talking about a rule: ${r} (for it: ${list(y)}). `).join('')}${g.places ? `Holds ${many(g.places, 'place')}. ` : ''}${g.broke.map(([n, r, t]) => `${n} was seen breaking "${r}" at tick ${t}. `).join('')}`));
  const kin = [...folk.filter(p => p.partner && p.name < p.partner).map(p => `${p.name} and ${p.partner} are partners${folk.some(o => [p.name, p.partner].includes(o.name) && o.expects) ? ' and are expecting a child' : ''}`), ...w.people.filter(p => p.parents?.length).map(p => `${p.name} is the child of ${list(p.parents)}${p.alive ? '' : ', and has died'}`)];
  return [el('h3', '', 'Who trusts whom'), ...trust(openPerson, fill), press('link', 'Show it bigger', bigger), ...(groups.length ? [el('h3', '', 'Groups'), el('div', 'plain', groups)] : []), ...(kin.length ? [el('h3', '', 'Families'), el('div', 'plain', kin.map(t => el('p', '', t)))] : [])];
}

// ------------------------------------------------------------- the story, a day at a time
const firsts = () => (S.live.firsts || []).filter(f => !f[3]?.startsWith('made:')), deaths = () => S.live.people.filter(p => !p.alive).map(p => [`${p.name} died of ${p.cause || 'their wounds'}`, p.died]);
let part = 'days', sort = 'all', far = 120; const KINDS = { all: 'Everything', dream: 'Dreams', idea: 'Ideas', world: 'The world', asked: 'Requests', talk: 'Speech it stopped' };
const chooser = () => el('div', 'switch', [['days', 'Days'], ['log', 'Dungeon master']].map(([k, t]) => { const b = press('', t, () => { part = k; P.scrollTop = 0; fill(); }); b.setAttribute('aria-pressed', part === k); return b; }));
// Everything the dungeon master did, newest first, and why
function master() {
  askLog(); const kinds = el('div', 'switch small', Object.entries(KINDS).filter(([k]) => k === 'all' || S.log?.some(l => l.kind === k)).map(([k, t]) => { const b = press('', t, () => { sort = k; far = 120; fill(); }); b.setAttribute('aria-pressed', sort === k); return b; })), all = (S.log || []).filter(l => l.tick <= S.w.tick && (sort === 'all' || l.kind === sort)).reverse(), box = []; let d = 0;
  for (const l of all.slice(0, far)) { if (dayOf(l.tick) !== d) { d = dayOf(l.tick); box.push(el('h4', '', 'Day ' + d)); } const b = press('event' + (l.kind === 'asked' ? ' big' : ''), '', () => { go(l.tick); if (l.who) follow(l.who); }); b.title = 'Go to this moment'; b.append(el('time', '', String(l.tick)), el('span', '', S.sway ? l.text : l.text.replace(/^You asked/, 'The creator asked'), l.why && el('small', '', cap(l.why)))); box.push(b); }
  if (all.length > far) { const b = press('link', `${all.length - far} more`, () => { far += 300; fill(); }); b.style.cssText = 'display:block;margin:12px 0'; box.push(b); } put('story', 'log', chooser(), kinds, box.length ? box : el('p', 'none', S.log ? 'Nothing like that yet' : 'Reading it back'));
}
// Going to another day makes another list, which starts at the top
const opened = new Set(), back = t => go(t).then(() => { P.scrollTop = 0; });
function story() {
  if (part === 'log') { master(); return; } const w = S.w, today = dayOf(w.tick), now = plain(w.recent).filter(([t, x]) => dayOf(t) === today && !/ (goes to sleep|wakes up)\.$/.test(x)).reverse(), s = w.story, found = Object.entries(s?.found || {});
  const days = S.days.slice().sort((a, b) => b.day - a.day).filter(d => d.day + 1 < today || S.past === null).map(d => {
    const on = t => t > d.day * DAY && t <= (d.day + 1) * DAY, rows = [...deaths().filter(x => on(x[1])).map(([x, t]) => [x, t, 'died']), ...(S.live.firsts || []).filter(f => on(f[2])).map(([n, by, t]) => [`${by} made the first ${n}`, t, ''])].sort((a, b) => a[1] - b[1]), li = rows.map(([x, t, c]) => el('li', c, press('link', x, () => back(t))));
    const more = opened.has(d.day) ? [] : li.splice(6), ul = el('ul', '', li); if (more.length) ul.append(el('li', '', press('link', `${more.length} more`, () => { opened.add(d.day); fill(); }))); const a = el('article', 'day', el('small', '', press('link', 'Day ' + (d.day + 1), () => back(d.day * DAY + 1))), el('h3', '', d.title), el('p', '', d.text), ul); a.dataset.k = 'day' + d.day; return a;
  });
  put('story', 'days', chooser(), el('h3', '', `Day ${today}, ${S.past === null ? 'so far' : 'up to here'}`), now.length ? folded(now.map(([t, x]) => event(t, x)), 12) : el('p', 'none', 'Nothing yet'), days.length && el('h3', '', 'The days before'), days,
    w.towns?.length && [el('h3', '', 'Places people have made'), el('div', 'plain', w.towns.map(([n, size, x, y, homes, folk, , r]) => el('p', '', el('b', '', n + ' '), `a ${size} of ${many(homes, 'home')}${r?.open ? `, ${r.open} still going up` : ''}. ${folk.length ? list(folk) : 'Nobody'} ${folk.length === 1 ? 'belongs' : 'belong'} there. ${Object.entries(r?.roles || {}).filter(x => x[1].length).map(([k, l]) => `${cap(k)}: ${list(l)}`).join('. ')}${Object.keys(r?.roles || {}).length ? '. ' : ''}${r?.evenings ? `${r.evenings > 1 ? `${r.evenings} evenings` : 'One evening'} around the fire so far. ` : ''}${Object.keys(r?.ties || {}).length ? `Trades with ${list(Object.keys(r.ties))}. ` : ''}`, press('link', 'Show on the map', () => M.look(x, y)))))],
    w.crimes?.length && [el('h3', '', 'Wrongs'), el('div', 'plain', w.crimes.slice().reverse().map(([t, x, by, , known, done]) => el('p', '', el('b', '', cap(when(t)) + ' '), `${x}. ${done ? done === 'denies it' ? `${by} denies it` : `${by} ${done}` : known ? (known === 1 ? '1 person knows' : `${known} people know`) : 'Nobody knows'}.`)))],
    w.pictures?.length && [el('h3', '', 'Things that remember'), el('div', 'plain', w.pictures.slice(-12).reverse().map(x => el('p', '', el('b', '', `${cap(x[0])} `), `by ${x[1]}, ${when(x[2])}. ${x[4] || cap(x[3]) + '.'}`)))], tension(),
    w.lost?.length && [el('h3', '', 'Forgotten'), el('div', 'plain', w.lost.map(l => el('p', '', `${cap(l.name)}. ${l.who} was the last who knew how`)))],
    s?.of && [el('h3', '', 'Who lived here before'), el('div', 'plain', el('p', '', found.length ? `${s.name ? cap(s.name) + '. ' : ''}${found.length} of ${s.of} pieces found` : `Somebody lived here before them. None of the ${s.of} stones that tell of it have been read yet`), found.sort((a, b) => a[0] - b[0]).map(([, f]) => el('p', '', el('b', '', `"${f.text}"`), ` Read by ${f.who}, ${when(f.tick)}`)))]);
}
// Only for whoever steers: how hard the dungeon master may push right now, and when it did
function tension() {
  const t = S.live.tension; if (!t?.line?.length || S.past !== null) return null; const l = t.line, a = l[0][0], b = Math.max(a + 1, l.at(-1)[0]), X = v => (v - a) / (b - a) * 320, Y = v => 74 - (v - .4) / 1.07 * 64, g = svg('svg', { class: 'tense', viewBox: '0 0 320 92', role: 'img', 'aria-label': 'How hard the dungeon master pushes' });
  for (let i = 0; i < l.length; i++) if (l[i][2]) g.append(svg('rect', { x: X(l[i][0]), y: 6, width: Math.max(2, 320 / l.length + .5), height: 70, fill: 'rgba(179,38,30,.1)' })); g.append(svg('line', { x1: 0, x2: 320, y1: Y(1), y2: Y(1), stroke: 'rgba(29,23,18,.25)', 'stroke-dasharray': '3 4' }), svg('polyline', { points: l.map(x => `${X(x[0]).toFixed(1)},${Y(x[1]).toFixed(1)}`).join(' '), fill: 'none', stroke: '#b3261e', 'stroke-width': 2 }));
  for (const p of t.past) if (p.tick >= a) { const c = svg('circle', { cx: X(p.tick), cy: 84, r: 4, fill: p.bad ? '#b3261e' : '#5b7f12' }); c.append(svg('title', {}, `Tick ${p.tick}: ${p.text}`)); g.append(c); }
  return [el('h3', '', 'Pressure'), g, el('p', 'think', `${t.phase === 'push' ? 'Trouble is allowed now' : 'People get time to breathe'}. Strength ${t.now}. Next around tick ${t.next}. Red dots were trouble, green dots were luck.`), t.past.length && el('div', 'plain', t.past.slice(-6).reverse().map(p => el('p', '', press('link', when(p.tick), () => back(p.tick)), ` ${p.text}`)))];
}
let unfolded = false; const folded = (rows, n) => { if (unfolded || rows.length <= n + 2) return rows; const b = press('link', `${rows.length - n} more`, () => { unfolded = true; fill(); }); return [...rows.slice(0, n), b]; };

// ------------------------------------------------------------- animals
let tally = null, asked4 = -1; async function counts() { const k = Math.floor(S.live.tick / 5); if (asked4 === k) return; asked4 = k; const r = await get('/tally'); if (!r) return; tally = r; if (tab === 'animals') fill(); }
// What was hunted, with what, and how often each thing came out of it next to how often it should have
function hunted() {
  counts(); if (!tally || S.past !== null) return null; const pct = (a, b) => b ? `${Math.round(a / b * 100)}%` : '', top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} ${n}`).join(', ');
  const kills = tally.kills.map(k => el('div', 'hunt', pic(A.beast(k.kind, 0)), el('div', '', el('b', '', `${cap(name(k.kind))}, ${k.n} killed`), el('p', '', `${top(k.by)}${Object.keys(k.with).length ? `. With: ${top(k.with)}` : ''}`), !!k.drops.length && el('table', '', el('tr', '', el('th', '', 'Left behind'), el('th', '', 'Came'), el('th', '', 'Expected')), k.drops.map(([n, came, could, exp]) => el('tr', '', el('td', '', cap(n)), el('td', '', `${came} of ${could}, ${pct(came, could)}`), el('td', '', pct(exp, could))))))));
  const finds = tally.finds.map(([n, found, tried, got]) => el('p', '', `${cap(n)}: found ${found}, studied ${tried} ${tried === 1 ? 'time' : 'times'}, worked out ${got}`)); return [el('h3', '', `Hunted since day ${dayOf(tally.since)}`), ...(kills.length ? kills : [el('p', 'think', 'Nothing yet.')]), el('h3', '', 'Old things that turned up'), ...(finds.length ? finds : [el('p', 'think', 'Nothing yet.')])];
}
function animals() {
  const w = S.w, n = {}, odd = [], tame = []; for (const b of w.beasts) { n[b[0]] = (n[b[0]] || 0) + 1; if (b[4]?.title) odd.push(b); if (b[4]?.tame) tame.push(b); }
  const name = k => NAMES[k] || k, row = b => press('link', 'Show on the map', () => { const a = S.w.beasts.find(a => a[3] === b[3]) || b; M.look(a[1], a[2]); });
  put('animals', '', odd.length && [el('h3', '', 'Legends'), ...odd.map(b => el('div', 'day', el('h3', '', `${b[4].title}, a huge ${name(b[0])}`), el('p', '', b[4].story), row(b)))], tame.length && [el('h3', '', 'Tame'), el('div', 'plain', tame.map(b => el('p', '', `${b[4].tame}'s ${name(b[0])}. `, row(b))))], el('h3', '', many(w.beasts.length, 'animal')), el('div', 'beasts', Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, v]) => el('div', '', pic(A.beast(k, 0)), cap(name(k)), el('b', '', String(v))))), w.gone?.length && el('p', 'none', 'Dying out or gone: ' + list(w.gone)), hunted());
}

// ------------------------------------------------------------- what's on a tile
const gives = d => d.map(([n, c, k, tool]) => `${n}${c < 1 ? ' ' + pc(c) : ''}${k > 1 ? ', up to ' + k : ''}${tool ? ' (needs something ' + tool + ')' : ''}`).join('; ');
const SOIL = { water: 'Water. Soaks whoever wades in', sand: 'Sand. Slower to walk on than grass', grass: 'Grass. Easy to walk on', forest: 'Forest. Slower to walk on, and half a roof against rain', rock: 'Rock. The slowest to walk on', sea: 'Sea. Too salty to drink, and deep enough to swim in', deep: 'Deep water. Has to be swum or paddled, and is fine to drink', ford: 'Shallow crossing. Gets your feet wet, no more', snow: 'Snow. Slow to walk on and cold to be in', swamp: 'Swamp. Very slow to walk on', dry: 'Dry land. Hot by day, and makes people thirsty', cave: 'Cave. Dark inside, and out of the wind and rain', wall: 'Solid rock. No way through' };
function inspect() {
  const box = $('tile'), w = S.w, tile = S.tile, facts = S.facts; box.hidden = !tile || !w || !S.ground; if (box.hidden) return; const [x, y] = tile, here = l => l.filter(([a, b]) => a === x && b === y), rows = [], add = (title, ...lines) => rows.push(el('div', 'bit', el('b', '', title), lines.flat().filter(Boolean).map(l => typeof l === 'string' ? el('small', '', l) : l)));
  const soon = t => t > w.tick ? `in ${many(t - w.tick, 'tick')}` : 'soon';
  for (const p of w.people.filter(p => p.alive && p.x === x && p.y === y)) { const mine = S.follow === p.name, r = el('div', 'row', press('', mine ? 'Stop following' : 'Follow', () => follow(mine ? null : p.name)), press('', 'Open page', () => { openPerson(p.name); pickTile(null); })); add(p.name, cap(who(p)), `Health ${Math.round(p.hp)}, food ${Math.round(p.food)}, water ${Math.round(p.water)}, warmth ${Math.round(p.warm)}`, state(p).join('. '), p.injuries.length ? cap(p.injuries.map(i => i.text).join(', ')) : '', doing(p), r); }
  for (const [k, , , id, m = {}] of w.beasts.filter(b => b[1] === x && b[2] === y)) { const f = facts?.beasts[k], n = f?.name || k;
    add(m.title ? `${m.title}, a huge ${n}` : cap((m.young ? 'young ' : '') + n), m.story, [m.tame && 'Tame, follows ' + m.tame, m.stuck && 'Caught in a snare', m.z && 'Asleep', m.hurt && 'Limping', m.bleeds && 'Bleeding', m.angry && 'Angry at ' + m.angry, m.smart && !m.title && 'Cleverer than most'].filter(Boolean).join('. '), m.hp != null ? `Health ${m.hp}${f && !m.title ? ' of ' + f.hp : ''}, food ${m.f}, water ${m.w}` : '', m.trust && !m.tame ? 'Getting used to ' + Object.entries(m.trust).filter(t => t[1]).map(([a, c]) => `${a} (${c} of ${f?.tame ?? '?'})`).join(', ') : '', m.herd != null ? `Lives with ${many(w.beasts.filter(b => b[4]?.herd === m.herd).length - 1, 'other')}` : '',
      f ? `${cap(f.mood)}. Awake by ${f.awake}. Eats ${f.eats === 'both' ? 'plants and meat' : f.eats}${f.prey ? ', hunts ' + f.prey.join(', ') : ''}` : '', f?.hurts ? 'Bites or kicks for about ' + f.hurts : '', f?.takes ? `Can be tamed with ${f.takes.join(', ')}` : '', f ? 'Leaves ' + gives(f.drops) : ''); }
  for (const [k, , , bare] of w.things.filter(t => t[1] === x && t[2] === y)) { const f = facts?.things[k], n = w.notes?.[x + ',' + y] || {};
    if (k === 'crop' && n.crop) { add('Sown ' + n.crop, n.grown >= 100 ? 'Ripe' : `${n.grown}% grown`, `Water ${n.wet}, weeds ${n.weeds}, health ${n.health}`, n.by ? 'Sown by ' + n.by : ''); continue; }
    add(cap(f?.name || k), n.lock ? (n.lock === 'two' ? 'Two people have to push it together' : 'Needs the right key') : '', n.says ? `The marks say: "${n.says}"` : '', n.whose ? 'This was ' + n.whose : '', n.of ? 'Claimed by ' + n.of : '', n.by ? 'Set by ' + n.by : '', bare ? `Picked clean, grows back ${n.again ? soon(n.again) : 'later'}` : f?.hits ? `${n.left ?? f.hits} of ${f.hits} left` : '', f?.drops ? 'Gives ' + gives(f.drops) : '', f?.needs ? `Needs something ${f.needs[0]} in the hand (${f.needs[1]} or more)` : '', f?.rare ? `Something rare ${(f.rare * 100).toFixed(1)}% of the time` : '', n.out ? (k === 'fire' ? 'Burns out ' : 'Falls apart ') + soon(n.out) : '', n.bag ? 'Holds ' + n.bag.map(([a, c]) => (c > 1 ? c + ' ' : '') + a).join(', ') : '', f?.solid ? 'Blocks the way and the view' : ''); }
  for (const [, , by, left] of here(w.rafts || [])) add('Raft', 'Made by ' + by, `Holds together for ${left} more steps`);
  for (const [, , , , kind, by, done, , , heir, nice, who] of (w.homes || []).filter(h => x >= h[0] && y >= h[1] && x < h[0] + h[2] && y < h[1] + h[3])) add(cap(kind), done ? `Finished on ${when(done)}` : 'Still going up', 'Marked out by ' + by, heir?.length ? 'Now belongs to ' + list(heir) : '', who ? who.live.length ? `${list(who.live)} ${who.live.length > 1 ? 'live' : 'lives'} here` : 'Nobody lives here any more' : '', who?.live.length ? OPEN[who.open] || '' : '', nice ? `${cap(nice)} inside` : '', (w.crimes || []).filter(c => /broke into|took things/.test(c[1]) && c[3].includes(by)).slice(-1).map(c => `${c[1]}, ${when(c[0])}`)[0] || '');
  for (const [, , roof] of (w.houses || []).filter(h => Math.abs(h[0] - x) <= 3 && Math.abs(h[1] - y) <= 3)) add('Old house', roof >= 4 ? 'Rebuilt, with a roof' : roof ? `Roof ${roof} of 4 done` : 'A ruin of the people who lived here before');
  for (const q of here(w.soil || [])) add('Broken earth', `Richness ${q[2]} of 100`); if (here(w.loose || []).length) add('Loose stones', 'They may fall on whoever walks under them'); if (here(w.trod || []).length) add('Worn path', 'Quicker to walk on. Fades if nobody uses it');
  for (const [, , n, bag] of here(w.piles)) add('On the ground', bag ? bag.map(([a, c]) => (c > 1 ? c + ' ' : '') + a).join(', ') : many(n, 'thing')); if (here(w.blood || []).length) add('Blood', 'Something hurt came past here');
  const named = w.people.flatMap(p => (p.places || []).filter(c => c.x === x && c.y === y).map(c => `${p.name} calls this ${c.name}`)), g = S.ground[y * w.size + x], seers = w.people.filter(p => { if (!p.alive || !p.field) return 0; const n = Math.sqrt(p.field.length), m = (n - 1) / 2, a = x - p.x + m, b = y - p.y + m; return a >= 0 && b >= 0 && a < n && b < n && p.field[b * n + a] === '1'; }).map(p => p.name);
  add(cap(g), SOIL[g].split('. ').slice(1).join('. '), named.join('. '), seers.length ? 'In sight of ' + list(seers) : 'Nobody is looking at it', `${x} across, ${y} down`);
  const all = [press('close', 'Close', () => pickTile(null)), ...rows]; if (box.dataset.at === x + ',' + y) swap(box, all); else { box.replaceChildren(...all); box.dataset.at = x + ',' + y; box.scrollTop = 0; }
}

// ------------------------------------------------------------- time. Red marks are deaths, green ones are firsts
let spots = [], picked = null, markKey = '';
function marks() {
  const a = S.live.from, b = S.live.tick, key = [a, b, S.live.firsts?.length].join(); if (key === markKey || b <= a) return; markKey = key; const at = t => (t - a) / (b - a) * 100 + '%', put = (t, c) => { const i = el('i', c); i.style.left = at(t); return i; };
  spots = [...deaths().map(([x, t]) => ({ t, x, c: 'died' })), ...firsts().map(([n, by, t]) => ({ t, x: `${by} made the first ${n}`, c: '' }))].filter(s => s.t >= a).sort((p, q) => p.t - q.t); const days = []; for (let t = Math.ceil(a / DAY) * DAY; t <= b; t += DAY) if (t > a) days.push(put(t, 'day'));
  $('marks').replaceChildren(...days, ...spots.map(s => s.i = put(s.t, s.c)));
}
function slide() {
  const at = S.past ?? S.live.tick; $('tick').min = S.live.from; $('tick').max = S.live.tick; $('tick').value = at; $('shown').replaceChildren(el('span', 'day', `Day ${dayOf(at)}, `), `tick ${at}`); $('now').setAttribute('aria-pressed', S.past === null); $('prev').disabled = at <= S.live.from; $('next').disabled = S.past === null; marks();
  if (picked && picked.t !== at) { picked.i?.classList.remove('on'); picked = null; caption([]); }
  const w = S.w; $('when').textContent = S.lost ? 'The world is not answering. Trying again' : `Day ${w.day}, ${w.season ? w.season + ', ' : ''}${w.night ? 'night' : 'daytime'}, ${w.weather}${S.past !== null ? '. Looking back' : ''}${S.live.paused ? '. Paused' : w.seconds && S.past === null ? `. ${w.seconds.toFixed(0)}s a tick` : ''}`;
}

// Lines over the map: what a mark stands for, and while playing, whatever just happened. Each stays long enough to read, however many ticks are left out in between
let gone = 0, last = 0, lines = []; function caption(list) {
  clearTimeout(gone); lines = list; $('caption').hidden = !list.length || !!S.tile; swap($('caption'), list.map(l => el('span', l.c, l.x)));
  const until = Math.min(...list.map(l => l.until)); if (until < Infinity) gone = setTimeout(() => caption(lines.filter(l => l.until > until)), until - performance.now());
}
function film() {
  const w = S.w, from = last; last = w.tick; if (!S.playing || w.tick <= from || w.tick - from > 30) return; const until = performance.now() + 3200, day = S.days.find(d => d.day + 1 === dayOf(w.tick));
  const now = plain(w.recent).filter(([t, x]) => t > from && BIG.test(x)).map(([, x]) => ({ x, c: / died /.test(x) ? 'died' : '', until })); if (dayOf(w.tick) !== dayOf(from)) now.unshift({ x: `Day ${dayOf(w.tick)}${day ? '. ' + day.title : ''}`, c: '', until });
  if (!now.length) return; const all = [...lines, ...now]; while (all.length > 4) all.splice(Math.max(0, all.findIndex(l => l.c !== 'died')), 1); caption(all);   // four at most, and deaths are the last to go
}
const playing = () => { $('play').textContent = S.playing ? 'Stop' : 'Play'; $('play').setAttribute('aria-pressed', S.playing); $('prev').hidden = $('next').hidden = S.playing; if (!S.playing && S.past !== null) caption([]); };

// ------------------------------------------------------------- putting it together
on(what => {
  if (what === 'slide') slide(); if (what === 'tick') { slide(); refill(); film(); } if (what === 'play') playing(); if (what === 'log' && tab === 'story' && part === 'log') refill(); if (what === 'days' && tab === 'story') refill(); if (what === 'tree' && tab === 'people' && S.follow) refill();
  if (what === 'who') { inspect(); fill(); if (S.follow) P.scrollTop = 0; } if (['tile', 'ground', 'facts'].includes(what)) inspect();
});
for (const b of document.querySelectorAll('[data-tab][role=tab]')) b.onclick = () => { if (b.dataset.tab === 'people' && tab === 'people' && S.follow) follow(null); show(b.dataset.tab); };
$('tabs').onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const t = TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]; show(t); document.querySelector(`[data-tab=${t}][role=tab]`).focus(); };
$('tick').oninput = e => go(+e.target.value); $('now').onclick = () => { play(false); go(Infinity); }; $('play').onclick = () => play(); $('speed').append(...SPEEDS.map(([x]) => new Option(x + '\u00d7', x))); $('speed').value = pace(); $('speed').onchange = e => pace(e.target.value); on(what => { if (what === 'open log') { part = 'log'; show('story'); } }); $('prev').onclick = () => go((S.past ?? S.live.tick) - 1); $('next').onclick = () => go((S.past ?? S.live.tick) + 1);
$('marks').onclick = e => { if (!spots.length) return; const r = $('marks').getBoundingClientRect(), t = S.live.from + (e.clientX - r.left) / r.width * (S.live.tick - S.live.from), s = spots.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a); picked?.i?.classList.remove('on'); picked = s; s.i.classList.add('on'); play(false); go(s.t); caption([{ x: s.x, c: s.c, until: Infinity }]); };
$('in').onclick = () => M.step(1); $('out').onclick = () => M.step(-1); $('all').onclick = M.whole; $('taller').onclick = () => { const on = document.body.classList.toggle('tall'); $('taller').setAttribute('aria-pressed', on); };
$('open-tree').onclick = $('tree-tab').onclick = () => openTree();
addEventListener('keydown', e => { if (e.key === 'Escape' && $('tree').hidden) { if (S.tile) pickTile(null); else if (S.follow) follow(null); } });
M.start(); show(tab); start(); if (location.hash === '#tree') openTree();
