// Where the public page gets the world from: a Worker that the computer with the world sends every tick to. It only ever reads
import { watch } from './client.js?v=6b877d91';
const host = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('feed') || 'https://terrarium.joshg.us'; let world = null;
// The page looks at these two to see whether the days or the tech tree have changed
const ready = f => ({ ...f, days: f.docs?.days, objects: f.docs?.tree });
export const tick = '/assets/terrarium/tick.html';
export const at = async (t, by) => { const f = await world?.at(t, by).catch(() => null); return f ? ready(f) : null; };
export async function get(path) {
  if (!world) return null; const [, what, rest = ''] = path.split('/'), name = decodeURIComponent(rest); if (!world.live) await new Promise(r => setTimeout(r, 400));
  if (what === 'log') return (await world.log()).slice(+rest || 0); if (what === 'life') return world.life(name); return world.doc(rest ? `${what}/${name}` : what);
}
export function listen(got, lost) { world = watch(host, what => { if (what === 'live' && world.live) got(ready(world.live)); else if (what === 'lost' && world.lost) lost(); }); }
