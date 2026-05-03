// Loads brand SVGs and provides a recolored canvas for each colorway.
// Uses 'source-in' compositing trick to tint the SVG to any target color.
window.OnlyNoiseSVG = (function () {
  const cache = {};       // key: name -> Image
  const tintCache = {};   // key: name + '|' + color -> HTMLCanvasElement

  function load(name, src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      // Note: do NOT set crossOrigin — same-origin static servers (Python's
      // http.server) don't emit CORS headers, which would block the load.
      img.onload = () => { cache[name] = img; resolve(img); };
      img.onerror = (e) => reject(e);
      img.src = src;
    });
  }

  function getRaw(name) { return cache[name]; }

  // Render the SVG image into an offscreen canvas tinted to `color`.
  // Returns a canvas you can drawImage from.
  function getTinted(name, color, w, h) {
    const key = `${name}|${color}|${w}x${h}`;
    if (tintCache[key]) return tintCache[key];
    const img = cache[name];
    if (!img) return null;

    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'source-over';
    tintCache[key] = c;
    return c;
  }

  function loadAll() {
    return Promise.all([
      load('wordmark', 'assets/wordmark.svg'),
      load('brandmark', 'assets/brandmark.svg'),
      load('divider', 'assets/divider.svg'),
    ]);
  }

  return { loadAll, getRaw, getTinted };
})();
