// Assets 2 (spin), 3 (sticker), 4 (sleeve)
window.OnlyNoiseAssets = (function () {

  // Fill canvas background. If the active colorway is `bgImage` (ARTBLUR),
  // draw the artwork heavily blurred + 50% black overlay on top of black.
  function drawPaletteBackground(ctx, palette, image, w, h) {
    if (palette && palette.bgImage && image) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.filter = 'blur(120px)';
      // Overscale by 20% so the blur halo doesn't reveal canvas edges.
      drawCoverFit(ctx, image, -w * 0.1, -h * 0.1, w * 1.2, h * 1.2);
      ctx.filter = 'none';
      ctx.restore();
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = (palette && palette.bg) || '#000';
      ctx.fillRect(0, 0, w, h);
    }
  }

  // ---------- ASSET 2: spinning concentric rings over visible artwork ----------
  // Artwork is drawn cover-fit. Many concentric rings drawn on top, each with a
  // small angular gap that rotates clockwise at slightly different speeds.
  // Result: vinyl/shutter look — artwork mostly visible with rotating texture.

  function drawSpin(ctx, t, image, ringCount, palette, meta, speed, opts) {
    opts = opts || {};
    const driftAmt   = (opts.drift   != null ? opts.drift   : 25) / 100; // 0..1
    const scatterAmt = (opts.scatter != null ? opts.scatter : 20) / 100; // 0..1
    const gapsPerRingOpt = (opts.gapsPerRing != null ? opts.gapsPerRing : 8);
    const w = ctx.canvas.width, h = ctx.canvas.height;

    // base bg (solid or blurred-artwork depending on palette)
    drawPaletteBackground(ctx, palette, image, w, h);

    if (!image) {
      drawUploadPlaceholder(ctx, w, h);
      drawAsset2Chrome(ctx, palette, meta);
      return;
    }

    // Artwork sits in the IG-safe area (1080x1350) so the chrome reaches the edges
    // of where Instagram crops. We draw artwork as a square covered onto safe-zone width.
    const sz = (window.OnlyNoiseGenerators && window.OnlyNoiseGenerators.getSafeZone)
      ? window.OnlyNoiseGenerators.getSafeZone(w, h)
      : { x: 0, y: (h - 1350) / 2, w: 1080, h: 1350 };

    // Per Figma 10042:108 — frame 1080×1920, padding 110 L/R + 455 T/B,
    // inner area 860×1010 at (110, 455). Spinner block is 860×860:
    //   row 1 — top corners (30px tall, justified to inner L/R edges)
    //   row 2 — disc 800×800 (centered horizontally in the 860 row)
    //   row 3 — bottom corners (30px tall)
    // Vertically centered in the inner area so a 40px gap + text block fits
    // beneath it. drawAsset2Chrome handles the corners and text.
    const padY = 455;
    const radius = 400;                 // 800 / 2
    const cx = w / 2;                   // 540
    const cy = padY + 31 + radius;      // 1px-of-vertical-centering + 30 corner + 400 = 886

    // Geometry: outer guard ring, ring stack, inner guard ring
    const outerR        = radius * 0.99;
    const ringStackOut  = radius * 0.96;
    const ringStackIn   = radius * 0.21;
    const innerR        = radius * 0.18;

    const off = document.createElement('canvas');
    off.width = w; off.height = h;
    const offCtx = off.getContext('2d');

    const speedFactor = (speed || 35) / 100;
    const baseOmega = (0.4 + speedFactor * 1.6) * Math.PI * 2;
    const ringSpacing = (ringStackOut - ringStackIn) / Math.max(1, ringCount);
    const lineW = Math.max(1.2, Math.min(3, ringSpacing * 0.55));

    // Each ring has multiple gaps; gap arc length matches the *visible* gap
    // between rings (center-to-center spacing minus line width).
    const GAP_PX = Math.max(0.5, ringSpacing - lineW);
    const GAPS_PER_RING = Math.max(0, Math.round(gapsPerRingOpt));

    // Hash → pseudo-random in [0,1)
    const rand = (n) => {
      const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
      return x - Math.floor(x);
    };

    // Each ring carries its own rotated copy of the artwork (clockwise) at a
    // slightly different speed. Result: image looks glitched/sheared across
    // bands as faster rings outpace slower ones.
    const imgSide = ringStackOut * 2;
    for (let r = 0; r < ringCount; r++) {
      const ringR = ringStackIn + (r + 0.5) * ringSpacing;
      const u = rand(r + 1);
      // SCATTER (0..1): per-ring random initial-phase spread, up to ±π.
      const initialPhase = (rand(r * 3 + 7) - 0.5) * (scatterAmt * Math.PI * 2);

      // DRIFT (0..1): per-ring oscillating offset that slowly cycles in/out,
      // so the image distorts then re-aligns instead of accumulating tear.
      // Each ring has its own amplitude (signed) and oscillator phase.
      const driftAmpRing = (u - 0.5) * 2 * driftAmt * Math.PI; // ±driftAmt·π
      const driftPhase   = rand(r * 11 + 17) * Math.PI * 2;
      const driftOffset  = driftAmpRing * Math.sin(t * Math.PI * 2 + driftPhase);

      // All rings share the same base clockwise rotation (driven by SPEED).
      // Add a -25° starting offset so the artwork sits upright when stationary.
      const baseOffset = -25 * Math.PI / 180;
      const phase = baseOffset + initialPhase + t * baseOmega + driftOffset;

      const segCount = GAPS_PER_RING > 0 ? GAPS_PER_RING : 1;
      const segAngle = (Math.PI * 2) / segCount;
      // No gaps when GAPS_PER_RING is 0 — render a single full-circle band.
      const gapAngle = GAPS_PER_RING > 0 ? (GAP_PX / ringR) : 0;
      const segJitter = rand(r * 5 + 11) * segAngle;

      const inner = ringR - lineW / 2;
      const outer = ringR + lineW / 2;

      // Build a clip path for this ring's visible arc segments (annular bands
      // separated by gaps). All segments rotate together with `phase`.
      offCtx.save();
      offCtx.beginPath();
      for (let s = 0; s < segCount; s++) {
        const gapCenter = phase + s * segAngle + segJitter;
        const start = gapCenter + gapAngle / 2;
        const end   = gapCenter + segAngle - gapAngle / 2;
        if (end <= start) continue;
        offCtx.moveTo(cx + outer * Math.cos(start), cy + outer * Math.sin(start));
        offCtx.arc(cx, cy, outer, start, end, false);
        offCtx.lineTo(cx + inner * Math.cos(end), cy + inner * Math.sin(end));
        offCtx.arc(cx, cy, inner, end, start, true);
        offCtx.closePath();
      }
      offCtx.clip();

      // Draw the artwork rotated by this ring's phase, so image content within
      // this band is offset relative to slower/faster rings.
      offCtx.translate(cx, cy);
      offCtx.rotate(phase);
      drawCoverFit(offCtx, image, -imgSide / 2, -imgSide / 2, imgSide, imgSide);
      offCtx.restore();
    }

    // Outer guard ring (30% opacity, with breathing space from ring stack)
    offCtx.strokeStyle = hexA(palette.fg, 0.3);
    offCtx.lineWidth = 2;
    offCtx.beginPath();
    offCtx.arc(cx, cy, outerR, 0, Math.PI * 2);
    offCtx.stroke();

    // Inner guard ring (30% opacity)
    offCtx.beginPath();
    offCtx.arc(cx, cy, innerR, 0, Math.PI * 2);
    offCtx.stroke();

    ctx.drawImage(off, 0, 0);

    drawAsset2Chrome(ctx, palette, meta);
  }

  // Per Figma 10042:108 — spinner frame chrome.
  //   Inner area (110, 455) → (970, 1465). Spinner block is 860×860 vertically
  //   centred (with 1px slack), then 40px gap, then text block at inner-left.
  //   Corner brackets: 30×30 L-shapes at the 4 corners of the spinner block.
  //   Text block: 328 wide, two 160-wide columns + 8 gap, all rows 14px / 18 lh.
  function drawAsset2Chrome(ctx, palette, meta) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const padX = 110;
    const padY = 455;
    const innerW = w - padX * 2;        // 860
    const spinnerBlockTop = padY + 1;   // 456 (1px vertical centering slack)
    const spinnerBlockH = 860;          // 30 + 800 + 30
    const cornerLen = 30;
    const lineW = 1;

    ctx.save();
    ctx.strokeStyle = palette.fg;
    ctx.fillStyle = palette.fg;
    ctx.lineWidth = lineW;
    ctx.lineCap = 'butt';

    // Corner brackets — each is two perpendicular 30px strokes meeting at the
    // outer corner, opening inward toward the disc.
    const xL = padX, xR = w - padX;
    const yT = spinnerBlockTop, yB = spinnerBlockTop + spinnerBlockH;
    function bracket(x, y, dx, dy) {
      ctx.beginPath();
      ctx.moveTo(x + dx * cornerLen, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * cornerLen);
      ctx.stroke();
    }
    bracket(xL, yT, +1, +1);  // top-left
    bracket(xR, yT, -1, +1);  // top-right
    bracket(xL, yB, +1, -1);  // bottom-left
    bracket(xR, yB, -1, -1);  // bottom-right

    // Text block — anchored at inner-left, 40px below the spinner block.
    const textTop = yB + 40;
    const COL_W = 160;
    const COL_GAP = 8;
    const colLabelX = padX;
    const colValueX = padX + COL_W + COL_GAP;  // 278
    const FONT_SIZE = 14;
    const LINE_H = 18;
    const GROUP_GAP = 24;
    const ROW_GAP = 6;

    // baseline ≈ row top + ascent + half the leading
    const baseline = (rowTop) =>
      rowTop + FONT_SIZE * 0.78 + (LINE_H - FONT_SIZE) / 2;

    const row1Top = textTop;                              // title pair
    const row2Top = row1Top + LINE_H + GROUP_GAP;         // CATALOG NO
    const row3Top = row2Top + LINE_H + ROW_GAP;           // DURATION
    const row4Top = row3Top + LINE_H + ROW_GAP;           // BPM

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    if ('letterSpacing' in ctx) ctx.letterSpacing = '-0.07em';

    // Title pair — Roboto Mono Medium 14px
    ctx.font = `500 ${FONT_SIZE}px "Roboto Mono", monospace`;
    ctx.fillText(meta.artist.toUpperCase(), colLabelX, baseline(row1Top));
    ctx.fillText('"' + meta.title.toUpperCase() + '"', colValueX, baseline(row1Top));

    // Meta rows — Roboto Mono Light 14px
    ctx.font = `300 ${FONT_SIZE}px "Roboto Mono", monospace`;
    ctx.fillText('CATALOG NO:', colLabelX, baseline(row2Top));
    ctx.fillText(meta.release, colValueX, baseline(row2Top));
    ctx.fillText('DURATION', colLabelX, baseline(row3Top));
    ctx.fillText(meta.length || '[UPLOAD MP3]', colValueX, baseline(row3Top));
    ctx.fillText('BPM', colLabelX, baseline(row4Top));
    ctx.fillText(meta.bpm ? String(meta.bpm) : '[UPLOAD MP3]', colValueX, baseline(row4Top));

    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.restore();
  }

  function drawCoverFit(ctx, image, x, y, w, h) {
    const ir = image.width / image.height;
    const cr = w / h;
    let dw, dh, dx, dy;
    if (ir > cr) { dh = h; dw = h * ir; dx = x - (dw - w) / 2; dy = y; }
    else         { dw = w; dh = w / ir; dx = x; dy = y - (dh - h) / 2; }
    ctx.drawImage(image, dx, dy, dw, dh);
  }

  // ---------- ASSET 3: sticker on artwork ----------
  // Always rendered as a 3000×3000 square (cover-fit cropping for non-square
  // uploads), so the exported PNG has predictable dimensions regardless of
  // the user's source image.
  // Per Figma 10005:254:
  //   - Sticker container: 520×880 black, padding 43px X / 46px Y, rounded 20,
  //     flex column justify-between align-center
  //   - Wordmark: 434.259 × 32.898 (SVG, anchored to inner-top)
  //   - Brand mark: 270.076 × 270.076 (SVG, centered in remaining space)
  //   - Divider+text container (434 × 240.287, anchored to inner-bottom):
  //       · Vector divider line at top
  //       · 60 gap to text block
  //       · Text block (434 × 180.287): Roboto Mono Regular 40px, line-height 1.3,
  //         24.287 gap between ARTIST/TITLE group and release line
  const STICKER_SIZE = 3000;
  function drawSticker(canvas, image, palette, meta) {
    const ctx = canvas.getContext('2d');
    canvas.width = STICKER_SIZE; canvas.height = STICKER_SIZE;
    if (!image) {
      // Light grey placeholder background so the sticker design previews
      // before any artwork is uploaded.
      ctx.fillStyle = '#EBEBED';
      ctx.fillRect(0, 0, STICKER_SIZE, STICKER_SIZE);
      const fontPx = Math.round(STICKER_SIZE * 0.022);
      ctx.save();
      ctx.fillStyle = '#888888';
      ctx.font = `300 ${fontPx}px "Roboto Mono", monospace`;
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${fontPx * 0.2}px`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('[IMAGE REQUIRED]', STICKER_SIZE / 2, STICKER_SIZE / 2);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      ctx.restore();
      drawStickerOverlay(ctx, 0, 0, STICKER_SIZE, STICKER_SIZE, meta);
      return;
    }
    drawCoverFit(ctx, image, 0, 0, STICKER_SIZE, STICKER_SIZE);
    drawStickerOverlay(ctx, 0, 0, STICKER_SIZE, STICKER_SIZE, meta);
  }

  // Shared empty-state placeholder — minimal "[IMAGE REQUIRED]" caption on a
  // dark canvas. Used by every asset type that needs an artwork upload to
  // render meaningfully (sticker, spinner, sleeve).
  function drawUploadPlaceholder(ctx, w, h) {
    ctx.fillStyle = '#0c0c0c';
    ctx.fillRect(0, 0, w, h);

    const fontPx = Math.max(14, Math.round(Math.min(w, h) * 0.022));

    ctx.save();
    ctx.fillStyle = '#888888';
    ctx.font = `300 ${fontPx}px "Roboto Mono", monospace`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${fontPx * 0.2}px`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('[IMAGE REQUIRED]', w / 2, h / 2);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.restore();
  }

  // Reusable: draws the Only Noise sticker centered-vertically and right-aligned within
  // the rectangle (rx, ry, rw, rh). Width is sized to the region (matches Figma ratio).
  function drawStickerOverlay(ctx, rx, ry, rw, rh, meta) {
    const stickerW = Math.round(rw * 0.182);              // tuned to Figma proportions
    const stickerH = Math.round(stickerW * (880 / 520));
    const padX = Math.round(stickerW * (43 / 520));
    const padY = Math.round(stickerH * (46 / 880));
    const radius = Math.round(stickerW * (20 / 520));     // Figma: 20px corner radius
    const margin = Math.round(Math.min(rw, rh) * 0.045);

    const sx = rx + rw - stickerW - margin;
    const sy = ry + Math.round((rh - stickerH) / 2);

    // sticker bg is always solid black for max contrast on any artwork
    drawRoundedRect(ctx, sx, sy, stickerW, stickerH, radius, '#000000');

    const innerX = sx + padX;
    const innerY = sy + padY;
    const innerW = stickerW - padX * 2;
    const innerH = stickerH - padY * 2;

    const SVG = window.OnlyNoiseSVG;

    // 1. Wordmark
    const wmW = innerW;
    const wmH = wmW * (32.898 / 433.792);
    const wmY = innerY;
    if (SVG && SVG.getRaw('wordmark')) {
      const tinted = SVG.getTinted('wordmark', '#ffffff', wmW * 2, wmH * 2);
      ctx.drawImage(tinted, innerX, wmY, wmW, wmH);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = `500 italic ${Math.round(wmH * 0.95)}px "Roboto Mono", monospace`;
      ctx.fillText('ONLY NOISE', innerX, wmY + wmH * 0.85);
    }

    // 2. Brand mark
    const bmSize = innerW * (270.076 / 434);
    const bmX = innerX + (innerW - bmSize) / 2;
    // Divider sits at the top of the divider+text frame, which is anchored to
    // the inner-bottom and is 240.287 tall in the 788-tall inner area (Figma).
    const dividerY = innerY + innerH - innerH * (240.287 / 788);
    const bmCenterY = wmY + wmH + (dividerY - (wmY + wmH)) / 2;
    const bmY = bmCenterY - bmSize / 2;

    if (SVG && SVG.getRaw('brandmark')) {
      const tinted = SVG.getTinted('brandmark', '#ffffff', bmSize * 2, bmSize * 2);
      ctx.drawImage(tinted, bmX, bmY, bmSize, bmSize);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(bmX + bmSize / 2, bmY + bmSize / 2, bmSize / 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#000000';
      ctx.font = `500 ${Math.round(bmSize * 0.55)}px "Roboto Mono", monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('N', bmX + bmSize / 2, bmY + bmSize / 2);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }

    // 3. Divider line
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, innerW * (0.971495 / 433.792));
    ctx.beginPath();
    ctx.moveTo(innerX, dividerY);
    ctx.lineTo(innerX + innerW, dividerY);
    ctx.stroke();

    // 4. Text block — per Figma 10005:254
    //   - 60px gap from divider down to first text line (top of XANDOS row)
    //   - lines within ARTIST/TITLE group stack with 1.3 line-height
    //   - 24.287px gap between ARTIST/TITLE group bottom and release line top
    //   - Roboto Mono Regular 40px, line-height 1.3, tracking -0.4px
    // The release line offset from the title line baseline is therefore
    // (one full line-height) + group gap, not just the group gap + fontPx.
    const fontPx     = Math.max(10, Math.round(innerW * (40 / 434)));
    const dividerGap = Math.round(fontPx * (60 / 40));     // 60px Figma
    const groupGap   = Math.round(fontPx * (24.287 / 40)); // 24.287px Figma
    const lineH      = 1.3;
    ctx.fillStyle = '#ffffff';
    ctx.font = `400 ${fontPx}px "Roboto Mono", monospace`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${-fontPx * 0.01}px`;
    let textY = dividerY + dividerGap + fontPx;
    ctx.fillText(meta.artist.toUpperCase(), innerX, textY);
    textY += fontPx * lineH;
    ctx.fillText('"' + meta.title.toUpperCase() + '"', innerX, textY);
    textY += fontPx * lineH + groupGap;
    ctx.fillText(meta.release, innerX, textY);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }

  function drawRoundedRect(ctx, x, y, w, h, r, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
  }

  function hexA(hex, a) {
    if (!hex || hex[0] !== '#') return hex;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  // ---------- ASSET 4: artwork (with sticker) centered on plain colorway sleeve ----------
  // 760×760 artwork centered with 160 L/R padding on a 1080×1350 colorway sleeve,
  // then the Only Noise sticker overlaid on the artwork right-center.
  function drawSleeve(canvas, image, palette, meta, opts) {
    opts = opts || {};
    const radius      = (opts.cornerRadius != null) ? opts.cornerRadius : 4;
    const bevelSize   = (opts.bevelSize    != null) ? opts.bevelSize    : 2;
    const bevelBlur   = (opts.bevelBlur    != null) ? opts.bevelBlur    : 1;
    const bevelHi     = (opts.bevelHi      != null) ? opts.bevelHi      : 0.25;
    const bevelLo     = (opts.bevelLo      != null) ? opts.bevelLo      : 0.20;
    const shadowOp    = (opts.shadowOp     != null) ? opts.shadowOp     : 0.15;

    const ctx = canvas.getContext('2d');
    canvas.width = 1080; canvas.height = 1350;

    if (!image) {
      drawUploadPlaceholder(ctx, canvas.width, canvas.height);
      return;
    }

    drawPaletteBackground(ctx, palette, image, canvas.width, canvas.height);

    const size = 760;
    const x = (canvas.width - size) / 2;       // 160 L/R padding
    const y = Math.round((canvas.height - size) / 2);

    // Drop shadow — Photoshop ref: X 18, Y 25, Blur 80, Color #000 / 15%.
    // We cast it from a solid rounded rect that gets covered by the artwork,
    // so only the shadow halo remains visible outside the artwork edges.
    if (shadowOp > 0) {
      ctx.save();
      ctx.shadowColor = `rgba(0,0,0,${shadowOp})`;
      ctx.shadowBlur = 80;
      ctx.shadowOffsetX = 18;
      ctx.shadowOffsetY = 25;
      ctx.fillStyle = '#000';
      roundedRectPath(ctx, x, y, size, size, radius);
      ctx.fill();
      ctx.restore();
    }

    // Cover-fit artwork into a rounded square
    ctx.save();
    roundedRectPath(ctx, x, y, size, size, radius);
    ctx.clip();
    drawCoverFit(ctx, image, x, y, size, size);
    ctx.restore();

    // Inner bevel (light from 135°, top-left)
    if (bevelSize > 0) {
      drawInnerBevel(ctx, x, y, size, size, bevelSize, bevelHi, bevelLo, radius, bevelBlur);
    }

    // Sticker overlay on the artwork region
    drawStickerOverlay(ctx, x, y, size, size, meta);
  }

  function roundedRectPath(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // Approximate Photoshop "Inner Bevel" using inset edge gradients with
  // Screen / Multiply blend modes.
  function drawInnerBevel(ctx, x, y, w, h, size, hiAlpha, loAlpha, radius, blur) {
    if (hiAlpha == null) hiAlpha = 0.64;
    if (loAlpha == null) loAlpha = 0.18;
    if (blur == null) blur = 0;
    ctx.save();
    roundedRectPath(ctx, x, y, w, h, radius || 0);
    ctx.clip();
    if (blur > 0) ctx.filter = `blur(${blur}px)`;

    // Highlight strips on top + left (Screen, white) — sharp at blur=0,
    // softened progressively as the BEVEL BLUR slider increases.
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = `rgba(255,255,255,${hiAlpha})`;
    ctx.fillRect(x, y, w, size);            // top edge
    ctx.fillRect(x, y, size, h);            // left edge

    // Shadow strips on bottom + right (Multiply, black)
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(0,0,0,${loAlpha})`;
    ctx.fillRect(x, y + h - size, w, size); // bottom edge
    ctx.fillRect(x + w - size, y, size, h); // right edge

    ctx.restore();
  }

  return { drawSpin, drawSticker, drawSleeve };
})();
