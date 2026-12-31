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

  return { ready, url, tile };
})();
