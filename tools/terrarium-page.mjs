// Puts the public terrarium page together: node tools/terrarium-page.mjs
// The page itself lives in terrarium/page, which stays on this computer. Everything but the steering is copied to
// assets/terrarium, and the public page gets the world from a Worker (workers/terrarium) instead of the PC.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const root = new URL('..', import.meta.url), read = p => readFileSync(new URL(p, root), 'utf8'), out = 'assets/terrarium/';
const files = Object.fromEntries(['app.js', 'art.js', 'atlas.js', 'land.js', 'layers.js', 'map.js', 'state.js', 'tree.js', 'trust.js', 'style.css'].map(f => [f, read('terrarium/page/' + f)]));
files['tick.html'] = read('terrarium/page/tick.html'); files['source.js'] = read('terrarium/page/source-public.js'); files['client.js'] = read('workers/terrarium/client.js');
// Cloudflare keeps files in assets/ for 4 hours, so every version gets its own address
const v = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 8);
rmSync(new URL(out, root), { recursive: true, force: true }); mkdirSync(new URL(out, root), { recursive: true });
for (const [f, text] of Object.entries(files)) { if (/['"`]\/steer|['"`/]sway\.js/.test(text)) throw new Error(f + ' can steer'); writeFileSync(new URL(out + f, root), f.endsWith('.js') ? text.replace(/(from '\.\/[a-z]+\.js)'/g, `$1?v=${v}'`) : text); }
const html = read('terrarium.html').replace(/(assets\/terrarium\/[a-z]+\.(?:js|css))\?v=\w+/g, `$1?v=${v}`); writeFileSync(new URL('terrarium.html', root), html); console.log('version', v);
