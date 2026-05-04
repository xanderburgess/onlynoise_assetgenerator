// Asset 6: VIDEO — user-uploaded MP4 framed to 1080×1920 with OVERLAY or
// ASCII conversion effects. Reuses generators.js frame chrome
// (BLEED / CONTAIN / BOXED) for the frame-on-top variations.
window.OnlyNoiseVideo = (function () {

  // ---------- helpers ----------
  function hexA(hex, a) {
    if (!hex || hex[0] !== '#') return hex;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  // Cover-fit a video frame into a destination rect.
  function drawVideoCover(ctx, video, x, y, w, h) {
    const vw = video.videoWidth || 1;
    const vh = video.videoHeight || 1;
    const ir = vw / vh;
    const cr = w / h;
    let dw, dh, dx, dy;
    if (ir > cr) { dh = h; dw = h * ir; dx = x - (dw - w) / 2; dy = y; }
    else         { dw = w; dh = w / ir; dx = x; dy = y - (dh - h) / 2; }
    ctx.drawImage(video, dx, dy, dw, dh);
  }

  // ---------- ascii char sets (mirror analyser.js STYLES) ----------
  const STYLES = {
    block: ' ░▒▓█',
    ascii: ' .:-=+*#%@',
    dots:  ' ·∙•●⬤',
  };
  function chars(style) { return STYLES[style] || STYLES.block; }

  // Atlas cache keyed by `${pal.fg}|${cellW}x${cellH}|${chars}`. Pre-rasterizes
  // each glyph centered in a charW×charH cell so we can drawImage() per cell
  // instead of fillText() per cell — the latter tanks framerate above ~10k cells.
  const _atlasCache = new Map();
  function getAtlas(pal, cellW, cellH, charSet) {
    const key = `${pal.fg}|${cellW}x${cellH}|${charSet}`;
    if (_atlasCache.has(key)) return _atlasCache.get(key);
    const cv = document.createElement('canvas');
    cv.width = cellW * charSet.length;
    cv.height = cellH;
    const cx = cv.getContext('2d');
    cx.fillStyle = pal.fg;
    // Fit the glyph height comfortably inside the cell. 0.78 leaves a touch
    // of margin so dense styles like "█" don't tile edge-to-edge.
    cx.font = `400 ${Math.round(cellH * 0.78)}px "Roboto Mono", monospace`;
    cx.textBaseline = 'middle';
    cx.textAlign = 'center';
    for (let i = 0; i < charSet.length; i++) {
      cx.fillText(charSet[i], i * cellW + cellW / 2, cellH / 2);
    }
    const out = { canvas: cv, cellW, cellH };
    _atlasCache.set(key, out);
    return out;
  }

  // Tiny offscreen canvas used to downsample the current video frame to a
  // brightness map matching the ascii grid. Reused across calls.
  let _sampleCv = null;
  function ensureSampleCanvas(cols, rows) {
    if (!_sampleCv) _sampleCv = document.createElement('canvas');
    if (_sampleCv.width !== cols || _sampleCv.height !== rows) {
      _sampleCv.width = cols;
      _sampleCv.height = rows;
    }
    return _sampleCv;
  }

  // ---------- ASCII renderer ----------
  // Samples the current video frame at a low resolution (one pixel per ascii
  // cell), then maps each pixel's luma to a glyph in the chosen style and
  // blits from the atlas. Background = palette.bg, glyphs = palette.fg.
  function drawAscii(ctx, video, palette, opts) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, w, h);

    if (!video || !video.videoWidth) return;

    const size = Math.max(8, Math.min(64, opts.size | 0 || 14));
    const gridMul = Math.max(0.4, Math.min(2.5, (opts.grid || 100) / 100));
    const spacing = Math.max(0, Math.min(80, opts.spacing | 0 || 0));
    const charSet = chars(opts.style || 'block');

    // Cell footprint (including extra spacing). Width is driven by SIZE * grid;
    // height tracks a 1.6× monospace aspect for natural text proportion.
    const cellW = Math.max(2, Math.round(size * gridMul));
    const cellH = Math.max(3, Math.round(cellW * 1.6));
    const stepX = cellW + spacing;
    const stepY = cellH + Math.round(spacing * 0.6);

    const cols = Math.max(1, Math.floor(w / stepX));
    const rows = Math.max(1, Math.floor(h / stepY));

    // Sample video → cols×rows grid via cover-fit on a tiny offscreen canvas.
    const sample = ensureSampleCanvas(cols, rows);
    const sCtx = sample.getContext('2d', { willReadFrequently: true });
    sCtx.fillStyle = '#000';
    sCtx.fillRect(0, 0, cols, rows);
    const vw = video.videoWidth, vh = video.videoHeight;
    const ir = vw / vh, cr = cols / rows;
    let dw, dh, dx, dy;
    if (ir > cr) { dh = rows; dw = rows * ir; dx = -(dw - cols) / 2; dy = 0; }
    else         { dw = cols; dh = cols / ir; dx = 0; dy = -(dh - rows) / 2; }
    sCtx.drawImage(video, dx, dy, dw, dh);
    const data = sCtx.getImageData(0, 0, cols, rows).data;

    const atlas = getAtlas(palette, cellW, cellH, charSet);
    const offX = Math.floor((w - cols * stepX) / 2);
    const offY = Math.floor((h - rows * stepY) / 2);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = (r * cols + c) * 4;
        // Rec. 709 luma — better perceptual mapping than a flat avg.
        const lum = (data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) / 255;
        const idx = Math.min(charSet.length - 1, Math.floor(lum * charSet.length));
        if (idx === 0) continue;
        ctx.drawImage(
          atlas.canvas,
          idx * cellW, 0, cellW, cellH,
          offX + c * stepX, offY + r * stepY, cellW, cellH,
        );
      }
    }
  }

  // ---------- OVERLAY renderer ----------
  // Cover-fit the video into 1080×1920 then draw the chosen frame chrome on top.
  function drawOverlay(ctx, video, palette) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, w, h);
    if (video && video.videoWidth) {
      drawVideoCover(ctx, video, 0, 0, w, h);
    } else {
      drawPlaceholder(ctx, w, h);
    }
  }

  function drawPlaceholder(ctx, w, h) {
    ctx.fillStyle = '#0c0c0c';
    ctx.fillRect(0, 0, w, h);
    const fontPx = Math.max(14, Math.round(Math.min(w, h) * 0.022));
    ctx.save();
    ctx.fillStyle = '#888';
    ctx.font = `300 ${fontPx}px "Roboto Mono", monospace`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${fontPx * 0.2}px`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('[VIDEO REQUIRED]', w / 2, h / 2);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.restore();
  }

  // ---------- top-level render ----------
  // Draws one full video-asset frame at normalized time t.
  //   opts.type    'overlay' | 'ascii'
  //   opts.frame   'boxed' | 'bleed' | 'contain'
  //   opts.style   'block' | 'ascii' | 'dots'   (ascii only)
  //   opts.size    px      (ascii only, 8..32)
  //   opts.grid    %       (ascii only, 60..180)
  //   opts.spacing px      (ascii only, 0..50)
  //
  // The caller is responsible for advancing the video element (.currentTime)
  // before calling render() — both preview and recording paths drive playback
  // independently so this just samples whatever the element currently shows.
  function render(ctx, t, video, palette, meta, opts) {
    opts = opts || {};
    const type = opts.type || 'overlay';
    const Gen = window.OnlyNoiseGenerators;
    if (type === 'ascii') {
      drawAscii(ctx, video, palette, opts);
    } else {
      drawOverlay(ctx, video, palette);
    }
    const frameMode = opts.frame || 'boxed';
    if (!Gen) return;
    if (frameMode === 'bleed' && Gen.drawBleedFrame) Gen.drawBleedFrame(ctx, t, palette, meta);
    else if (frameMode === 'contain' && Gen.drawContainFrame) Gen.drawContainFrame(ctx, t, palette, meta);
    else if (Gen.drawBoxedFrame) Gen.drawBoxedFrame(ctx, t, palette, meta);
  }

  // ---------- video file → HTMLVideoElement ----------
  // Returns a muted, off-DOM <video> element ready to use as a drawImage source.
  // Resolves once metadata is loaded so dimensions and duration are known.
  function loadVideoFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.src = url;
      v.addEventListener('loadedmetadata', () => resolve({ video: v, url }), { once: true });
      v.addEventListener('error', () => reject(new Error('Could not load video')), { once: true });
    });
  }

  return { render, loadVideoFile };
})();
