// Where the site's photos come from. Every page builds photo URLs here.
//
// HOST is the photo Worker (workers/photos). Photos it has come from there, and any
// it doesn't have yet come from Cloudinary. Empty HOST to use Cloudinary for all.
window.PHOTOS = (function () {
  const HOST = 'https://photos.joshg.us';
  const CLOUDINARY = 'https://res.cloudinary.com/dgxn8tymb/image/upload/';
  const FOLDERS = ['thumb', 'medium', 'large'];
  let index = {};   // id -> width in pixels of each folder's copy

  // Resolves even if the Worker can't be reached, so a page can always wait on it.
  const ready = !HOST ? Promise.resolve() :
    fetch(HOST + '/index.json')
      .then(r => { if (!r.ok) throw new Error('photo index ' + r.status); return r.json(); })
      .then(d => { index = d; })
      .catch(e => console.warn('Using Cloudinary for photos:', e.message));

  const widths = id => index[id.replace(/^portfolio\//, '')];
  const file = (id, i) => HOST + '/' + FOLDERS[i] + '/' + id.replace(/^portfolio\//, '') + '.jpg';

  // The smallest copy that is wide enough, give or take 15%.
  function url(id, width) {
    const w = widths(id);
    if (!w) return CLOUDINARY + 'w_' + width + ',f_auto,q_auto/' + id;
    let i = w.findIndex(x => x >= width * 0.85);
    if (i < 0) i = w.length - 1;
    return file(id, i);
  }

  // Set a gallery tile's image, letting the browser choose between the two small
  // copies. The large one is left out so phones don't download it for a tile.
  function tile(img, id, width, sizes) {
    const w = widths(id);
    if (w) {
      img.sizes = sizes;
      img.srcset = file(id, 0) + ' ' + w[0] + 'w, ' + file(id, 1) + ' ' + w[1] + 'w';
    }
    img.src = url(id, width);
  }

  // Extra-large copies live on a PC that isn't always on, and only some photos have
  // one. Resolves to this photo's address, or '' if there's nothing to offer now.
  const XL = 'https://photos-xl.joshg.us/';
  const XL_VERSION = 2;   // raise with VERSION in workers/photos-xl when the photos are remade
  let list = null;
  function xl(id) {
    list = list || fetch(XL + 'index.json')
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(ids => new Set(ids))
      .catch(() => { setTimeout(() => { list = null; }, 60000); return new Set(); });   // ask again in a minute
    const name = id.replace(/^portfolio\//, '');
    return list.then(ids => ids.has(name) ? XL + name + '.jpg?v=' + XL_VERSION : '');
  }

  return { ready, url, tile, xl };
})();
