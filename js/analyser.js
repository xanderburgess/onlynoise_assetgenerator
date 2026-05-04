// Asset 5: ANALYSER — six selectable layout variations.
//
//   STRIPS   — architectural cross-section: stacked horizontal strips.
//   WIRE     — wireframe: bento + diagonal construction lines + coords.
//   ASCII    — three vertical ASCII panels.
//   TWINS    — two vertical halves: dense + sparse, topographic feel.
//   PILLARS  — many narrow vertical strips, each a frequency band.
//   BENTO    — refined version of the original bento grid.
//
// All variations consume the same Web Audio AnalyserNode while playback
// is active (and the same simulated fallback otherwise). Each layout has
// only ONE place where artist/title appears so there's no duplication.
window.OnlyNoiseAnalyser = (function () {

  // ---------- helpers ----------
  function hexA(hex, a) {
    if (!hex || hex[0] !== '#') return hex;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${a})`;
  }
  function pad2(n) { return String(Math.max(0, Math.min(99, n | 0))).padStart(2, '0'); }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function getFrame(st, t, meta) {
    const audio = window.OnlyNoiseAudio;
    const live = (audio && audio.getActiveAnalyser) ? audio.getActiveAnalyser() : null;
    if (live) {
      const fft = new Uint8Array(live.frequencyBinCount);
      const wave = new Uint8Array(live.fftSize);
      live.getByteFrequencyData(fft);
      live.getByteTimeDomainData(wave);
      let peak = 0, sumSq = 0;
      for (let i = 0; i < wave.length; i++) {
        const v = (wave[i] - 128) / 128;
        sumSq += v * v;
        const a = Math.abs(v);
        if (a > peak) peak = a;
      }
      const rms = Math.sqrt(sumSq / wave.length);
      return { fft, wave, peak, rms, live: true };
    }
    const wf = meta && meta.waveform;
    const N = 512, W = 1024;
    const fft = new Uint8Array(N);
    const wave = new Uint8Array(W);
    const env = wf
      ? wf[Math.floor(t * wf.length) % wf.length]
      : 0.5 + 0.4 * Math.sin(t * Math.PI * 2 * 4);
    for (let i = 0; i < N; i++) {
      const f = i / N;
      const rolloff = Math.exp(-f * 1.8) * (0.6 + 0.4 * Math.cos(f * 28 + t * 6));
      const beat = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * (1 + (i & 7)));
      const energy = (env * 0.55 + 0.45);
      fft[i] = Math.max(0, Math.min(255, energy * 295 * rolloff * (0.5 + 0.6 * beat)));
    }
    for (let i = 0; i < W; i++) {
      const p = (t + (i / W) * 0.04) % 1;
      const wEnv = wf ? wf[Math.floor(p * wf.length) % wf.length] : env;
      const v = wEnv * Math.sin(i * 0.18 + t * 32) * 0.95;
      wave[i] = 128 + Math.max(-128, Math.min(127, v * 127));
    }
    return { fft, wave, peak: env, rms: env * 0.7, live: false };
  }

  function getPlayFrac(t, meta) {
    const audio = window.OnlyNoiseAudio;
    const playTime = (audio && audio.getPlaybackTime) ? audio.getPlaybackTime() : null;
    const dur = meta && meta.duration ? meta.duration : 0;
    if (playTime !== null && dur > 0) {
      let f = playTime / dur;
      f = ((f % 1) + 1) % 1;
      return f;
    }
    return ((t * 0.6) % 1 + 1) % 1;
  }

  function init(seed) { return { seed: (seed >>> 0) || 1 }; }
  function getSafeZone(w, h) { return { x: 100, y: 365, w: w - 200, h: h - 730 }; }

  // ---------- ascii atlas ----------
  const STYLES = {
    block:    ' ░▒▓█',
    ascii:    ' .:-=+*#%@',
    dots:     ' ·∙•●⬤',
  };
  function getChars(opts) {
    const k = (opts && opts.style) || 'block';
    return STYLES[k] || STYLES.block;
  }
  function ensureAtlas(st, pal, fontSize, chars) {
    const wantKey = `${pal.fg}|${fontSize}|${chars}`;
    if (st._atlas && st._atlas.key === wantKey) return st._atlas;
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = `400 ${fontSize}px "Roboto Mono", monospace`;
    const charW = Math.max(1, Math.ceil(measure.measureText('M').width));
    const charH = Math.max(1, Math.ceil(fontSize * 1.25));
    const atlas = document.createElement('canvas');
    atlas.width = charW * chars.length;
    atlas.height = charH;
    const aCtx = atlas.getContext('2d');
    aCtx.fillStyle = pal.fg;
    aCtx.font = `400 ${fontSize}px "Roboto Mono", monospace`;
    aCtx.textBaseline = 'middle';
    aCtx.textAlign = 'center';
    for (let i = 0; i < chars.length; i++) {
      aCtx.fillText(chars[i], i * charW + charW / 2, charH / 2);
    }
    st._atlas = { canvas: atlas, charW, charH, key: wantKey };
    return st._atlas;
  }

  // ---------- spectrogram column buffer ----------
  function spectroState(st, key, cols, rows) {
    const k = `_spec_${key}`;
    if (!st[k] || st[k].cols !== cols || st[k].rows !== rows) {
      st[k] = { cols, rows, data: new Uint8Array(cols * rows), head: 0 };
    }
    return st[k];
  }
  function pushSpectroCol(sp, fft) {
    const { cols, rows, data } = sp;
    const off = sp.head * rows;
    for (let r = 0; r < rows; r++) {
      const tNorm = (rows - 1 - r) / (rows - 1);
      const fIdx = Math.pow(tNorm, 1.7) * (fft.length - 1);
      const lo = fIdx | 0, hi = Math.min(fft.length - 1, lo + 1);
      const frac = fIdx - lo;
      data[off + r] = ((fft[lo] * (1 - frac) + fft[hi] * frac) | 0);
    }
    sp.head = (sp.head + 1) % cols;
  }

  // Render an ASCII-style spectrogram into a rectangle. `key` namespaces
  // the column buffer so different cells don't share state.
  function drawAsciiSpectrogram(ctx, x, y, w, h, st, pal, frame, opts, key) {
    const chars = getChars(opts);
    const density = (opts && opts.density) || 1.0;
    const fontSize = Math.max(8, Math.round(16 / density));
    const atlas = ensureAtlas(st, pal, fontSize, chars);
    const cellW = atlas.charW, cellH = atlas.charH;
    const cols = Math.max(1, Math.floor(w / cellW));
    const rows = Math.max(1, Math.floor(h / cellH));
    const sp = spectroState(st, key, cols, rows);
    pushSpectroCol(sp, frame.fft);

    const gridW = cols * cellW;
    const gridH = rows * cellH;
    const gx = x + Math.floor((w - gridW) / 2);
    const gy = y + Math.floor((h - gridH) / 2);

    for (let c = 0; c < cols; c++) {
      const srcCol = (sp.head + c) % cols;
      const colOff = srcCol * rows;
      for (let r = 0; r < rows; r++) {
        const v = sp.data[colOff + r] / 255;
        const idx = Math.min(chars.length - 1, Math.floor(v * chars.length));
        if (idx === 0) continue;
        ctx.drawImage(
          atlas.canvas,
          idx * cellW, 0, cellW, cellH,
          gx + c * cellW, gy + r * cellH, cellW, cellH,
        );
      }
    }
  }

  // ---------- atoms ----------

  function frameRect(ctx, x, y, w, h, pal, alpha) {
    ctx.strokeStyle = hexA(pal.fg, alpha != null ? alpha : 0.55);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  function fillTint(ctx, x, y, w, h, pal, alpha) {
    ctx.fillStyle = hexA(pal.fg, alpha != null ? alpha : 0.04);
    ctx.fillRect(x, y, w, h);
  }

  // Mirrored vertical FFT bars + smoothed envelope. Used as a horizontal
  // spectrum strip in STRIPS / WIRE / BENTO.
  function drawSpectrumStrip(ctx, x, y, w, h, t, st, pal, frame, key) {
    const fft = frame.fft;
    const bars = Math.min(140, Math.floor(w / 5));
    const slot = w / bars;
    const barW = Math.max(1, slot * 0.55);
    const cy = y + h / 2;
    const halfH = h / 2 - 4;

    const holdKey = `_pkH_${key}`;
    if (!st[holdKey] || st[holdKey].length !== bars) st[holdKey] = new Float32Array(bars);
    const hold = st[holdKey];
    const decay = 0.01;

    const vals = new Float32Array(bars);
    for (let i = 0; i < bars; i++) {
      const tNorm = i / (bars - 1);
      const fIdx = Math.pow(tNorm, 2.0) * (fft.length - 1);
      const lo = fIdx | 0, hi = Math.min(fft.length - 1, lo + 1);
      const frac = fIdx - lo;
      vals[i] = (fft[lo] * (1 - frac) + fft[hi] * frac) / 255;
      if (vals[i] > hold[i]) hold[i] = vals[i];
      else hold[i] = Math.max(0, hold[i] - decay);
    }
    ctx.fillStyle = hexA(pal.fg, 0.45);
    for (let i = 0; i < bars; i++) {
      const bh = Math.max(1, vals[i] * halfH);
      const bx = x + i * slot + (slot - barW) / 2;
      ctx.fillRect(bx, cy - bh, barW, bh * 2);
    }
    ctx.fillStyle = pal.fg;
    for (let i = 0; i < bars; i++) {
      const hh = hold[i] * halfH;
      const bx = x + i * slot + (slot - barW) / 2;
      ctx.fillRect(bx, cy - hh - 1, barW, 1);
      ctx.fillRect(bx, cy + hh, barW, 1);
    }
    ctx.strokeStyle = pal.fg;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < bars; i++) {
      const lo = Math.max(0, i - 1), hi = Math.min(bars - 1, i + 1);
      const v = (vals[lo] + vals[i] + vals[hi]) / 3;
      const cx = x + i * slot + slot / 2;
      const yy = cy - v * halfH;
      if (i === 0) ctx.moveTo(cx, yy); else ctx.lineTo(cx, yy);
    }
    ctx.stroke();
  }

  // Horizontal L/R levels — two stacked horizontal bars filling left-to-right.
  // Used in STRIPS / WIRE.
  function drawHorizontalLevels(ctx, x, y, w, h, t, st, pal, frame) {
    if (!st._hlvl) st._hlvl = { peakL: 0, peakR: 0 };
    const lvl = st._hlvl;
    const wave = frame.wave;
    const half = (wave.length / 2) | 0;
    let pL = 0, rL = 0, pR = 0, rR = 0;
    for (let i = 0; i < half; i++) {
      const v = Math.abs((wave[i] - 128) / 128);
      if (v > pL) pL = v;
      rL += v * v;
    }
    for (let i = half; i < wave.length; i++) {
      const v = Math.abs((wave[i] - 128) / 128);
      if (v > pR) pR = v;
      rR += v * v;
    }
    rL = Math.sqrt(rL / half);
    rR = Math.sqrt(rR / Math.max(1, wave.length - half));
    lvl.peakL = Math.max(pL, lvl.peakL * 0.94);
    lvl.peakR = Math.max(pR, lvl.peakR * 0.94);

    const padL = 14, padR = 14;
    const innerX = x + padL, innerW = w - padL - padR;
    const channels = [
      { y: y + 4,             rms: rL, peak: lvl.peakL, label: 'L' },
      { y: y + h / 2 + 2,     rms: rR, peak: lvl.peakR, label: 'R' },
    ];
    const barH = h / 2 - 6;
    for (const c of channels) {
      ctx.strokeStyle = hexA(pal.fg, 0.4);
      ctx.lineWidth = 1;
      ctx.strokeRect(innerX + 0.5, c.y + 0.5, innerW - 1, barH - 1);
      const fillW = c.rms * (innerW - 2);
      ctx.fillStyle = hexA(pal.fg, 0.85);
      ctx.fillRect(innerX + 1, c.y + 1, fillW, barH - 2);
      // Tick marks at -3, -6, -12, -24
      const ticks = [0.708, 0.501, 0.251, 0.063];
      ctx.strokeStyle = hexA(pal.fg, 0.35);
      for (const tk of ticks) {
        const tx = innerX + tk * (innerW - 2) + 1;
        ctx.beginPath();
        ctx.moveTo(tx, c.y + 1);
        ctx.lineTo(tx, c.y + barH - 1);
        ctx.stroke();
      }
      // Peak hold
      const phx = innerX + 1 + c.peak * (innerW - 2);
      ctx.fillStyle = pal.fg;
      ctx.fillRect(phx - 1, c.y + 1, 2, barH - 2);
      // Channel label outside on the right
      ctx.fillStyle = hexA(pal.fg, 0.85);
      ctx.font = '500 11px "Roboto Mono", monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.label, x + 4, c.y + barH / 2 + 1);
      ctx.textBaseline = 'alphabetic';
    }
    // dB readout, top-right
    const peak = Math.max(lvl.peakL, lvl.peakR);
    const db = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
    ctx.fillStyle = hexA(pal.fg, 0.7);
    ctx.font = '300 10px "Roboto Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(isFinite(db) ? `${db.toFixed(1)} dB` : '-INF dB', x + w - 6, y + h - 6);
    ctx.textAlign = 'left';
  }

  // Vertical L/R levels — column variant for BENTO and similar.
  function drawVerticalLevels(ctx, x, y, w, h, t, st, pal, frame) {
    fillTint(ctx, x, y, w, h, pal);
    const padT = 18, padB = 28;
    const py = y + padT, ph = h - padT - padB;

    if (!st._lvl) st._lvl = { peakL: 0, peakR: 0, holdL: 0, holdR: 0 };
    const lvl = st._lvl;
    const wave = frame.wave;
    const half = (wave.length / 2) | 0;
    let pL = 0, rL = 0, pR = 0, rR = 0;
    for (let i = 0; i < half; i++) {
      const v = Math.abs((wave[i] - 128) / 128);
      if (v > pL) pL = v;
      rL += v * v;
    }
    for (let i = half; i < wave.length; i++) {
      const v = Math.abs((wave[i] - 128) / 128);
      if (v > pR) pR = v;
      rR += v * v;
    }
    rL = Math.sqrt(rL / half);
    rR = Math.sqrt(rR / Math.max(1, wave.length - half));
    const rel = 0.06;
    lvl.peakL = Math.max(pL, lvl.peakL * (1 - rel));
    lvl.peakR = Math.max(pR, lvl.peakR * (1 - rel));
    lvl.holdL *= 0.97; lvl.holdR *= 0.97;
    if (pL > lvl.holdL) lvl.holdL = pL;
    if (pR > lvl.holdR) lvl.holdR = pR;

    const scaleW = 22;
    const innerL = x + scaleW + 6;
    const innerR = x + w - scaleW - 6;
    const innerW = innerR - innerL;
    const colGap = 10;
    const colW = (innerW - colGap) / 2;
    const dbTicks = [
      { v: 1.0, l: '0' }, { v: 0.708, l: '-3' }, { v: 0.501, l: '-6' },
      { v: 0.251, l: '-12' }, { v: 0.063, l: '-24' }, { v: 0.0, l: '-INF' },
    ];
    const channels = [
      { x: innerL,                 rms: rL, peak: lvl.peakL, hold: lvl.holdL, label: 'L' },
      { x: innerL + colW + colGap, rms: rR, peak: lvl.peakR, hold: lvl.holdR, label: 'R' },
    ];
    for (const c of channels) {
      ctx.strokeStyle = hexA(pal.fg, 0.45);
      ctx.lineWidth = 1;
      ctx.strokeRect(c.x + 0.5, py + 0.5, colW - 1, ph - 1);
      const fillH = c.rms * (ph - 2);
      ctx.fillStyle = hexA(pal.fg, 0.85);
      ctx.fillRect(c.x + 1, py + ph - 1 - fillH, colW - 2, fillH);
    }
    ctx.fillStyle = hexA(pal.fg, 0.7);
    ctx.font = '300 9px "Roboto Mono", monospace';
    for (const dt of dbTicks) {
      const yy = py + (1 - dt.v) * ph;
      ctx.textAlign = 'right';
      ctx.fillText(dt.l, x + scaleW, yy + 3);
      ctx.textAlign = 'left';
      ctx.fillText(dt.l, x + w - scaleW, yy + 3);
      ctx.strokeStyle = hexA(pal.fg, 0.32);
      ctx.beginPath();
      for (const c of channels) {
        ctx.moveTo(c.x + 1, yy + 0.5);
        ctx.lineTo(c.x + colW - 1, yy + 0.5);
      }
      ctx.stroke();
    }
    for (const c of channels) {
      const holdY = py + ph - 1 - c.hold * (ph - 2);
      ctx.fillStyle = pal.fg;
      ctx.fillRect(c.x + 1, holdY - 1, colW - 2, 2);
    }
    ctx.fillStyle = hexA(pal.fg, 0.85);
    ctx.font = '500 11px "Roboto Mono", monospace';
    ctx.textAlign = 'center';
    for (const c of channels) ctx.fillText(c.label, c.x + colW / 2, py + ph + 16);
    ctx.textAlign = 'left';
  }

  // Sound field — XY scope. Stretches to fill the entire cell as an
  // ellipse so wide / short cells aren't wasted on a tiny inscribed circle.
  function drawSoundField(ctx, x, y, w, h, t, st, pal, frame, key) {
    fillTint(ctx, x, y, w, h, pal);
    const padX = 8, padY = 8;
    const px = x + padX, py = y + padY;
    const pw = w - padX * 2, ph = h - padY * 2;
    const cx = px + pw / 2, cy = py + ph / 2;
    // Independent X / Y radii — fills the full cell, ellipse-shaped.
    const ellipseRX = pw / 2 - 4;
    const ellipseRY = ph / 2 - 4;

    const trailKey = `_sf_${key}`;
    if (!st[trailKey] || st[trailKey].width !== pw || st[trailKey].height !== ph) {
      st[trailKey] = document.createElement('canvas');
      st[trailKey].width = pw; st[trailKey].height = ph;
    }
    const trail = st[trailKey];
    const tCtx = trail.getContext('2d');
    tCtx.globalCompositeOperation = 'destination-out';
    tCtx.fillStyle = 'rgba(0,0,0,0.10)';
    tCtx.fillRect(0, 0, pw, ph);
    tCtx.globalCompositeOperation = 'source-over';

    const wave = frame.wave;
    const N = Math.min(wave.length, 1200);
    const shift = Math.floor(wave.length * 0.073);
    const cxL = pw / 2, cyL = ph / 2;
    tCtx.fillStyle = hexA(pal.fg, 0.7);
    for (let i = 0; i < N; i++) {
      const idxA = (i * wave.length / N) | 0;
      const idxB = (idxA + shift) % wave.length;
      const a = (wave[idxA] - 128) / 128;
      const b = (wave[idxB] - 128) / 128;
      const rx = (a - b) * Math.SQRT1_2;
      const ry = (a + b) * Math.SQRT1_2;
      const dx = cxL + rx * ellipseRX * 0.95;
      const dy = cyL - ry * ellipseRY * 0.95;
      tCtx.fillRect(dx, dy, 1, 1);
    }
    ctx.drawImage(trail, px, py);

    // Reference ellipse + cross + diagonals fill the cell.
    ctx.strokeStyle = hexA(pal.fg, 0.3);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, ellipseRX, ellipseRY, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - ellipseRX, cy); ctx.lineTo(cx + ellipseRX, cy);
    ctx.moveTo(cx, cy - ellipseRY); ctx.lineTo(cx, cy + ellipseRY);
    ctx.stroke();
    ctx.strokeStyle = hexA(pal.fg, 0.15);
    ctx.beginPath();
    ctx.moveTo(cx - ellipseRX * 0.71, cy - ellipseRY * 0.71);
    ctx.lineTo(cx + ellipseRX * 0.71, cy + ellipseRY * 0.71);
    ctx.moveTo(cx - ellipseRX * 0.71, cy + ellipseRY * 0.71);
    ctx.lineTo(cx + ellipseRX * 0.71, cy - ellipseRY * 0.71);
    ctx.stroke();
  }

  // CDJ-scrolling waveform; thin lines.
  function drawWaveformBlock(ctx, x, y, w, h, t, st, pal, meta) {
    fillTint(ctx, x, y, w, h, pal);
    const midY = y + h / 2;
    const wf = meta && meta.waveform;
    const bars = Math.min(360, Math.max(120, Math.floor(w / 3)));
    const slot = w / bars;
    const barW = Math.max(1, slot * 0.55);

    if (wf && wf.length > 0) {
      const wfLen = wf.length;
      const playFrac = getPlayFrac(t, meta);
      const center = playFrac * wfLen;
      const displayBins = Math.max(80, Math.min(wfLen * 0.15, bars * 1.4));
      for (let i = 0; i < bars; i++) {
        const offset = (i - bars / 2) * (displayBins / bars);
        let idx = Math.floor(center + offset);
        idx = ((idx % wfLen) + wfLen) % wfLen;
        const v = wf[idx];
        const peakH = Math.max(1, v * (h / 2 - 2));
        const bx = x + i * slot + (slot - barW) / 2;
        const isPast = i < bars / 2;
        ctx.fillStyle = isPast ? pal.fg : hexA(pal.fg, 0.45);
        ctx.fillRect(bx, midY - peakH, barW, peakH * 2);
      }
    } else {
      ctx.fillStyle = hexA(pal.fg, 0.55);
      for (let i = 0; i < bars; i++) {
        const ph01 = (i + t * bars * 4) / bars;
        const v = (0.4 + 0.4 * Math.abs(Math.sin(ph01 * 8))) *
                  (0.4 + 0.4 * Math.sin(ph01 * 35));
        const peakH = Math.max(1, v * (h / 2 - 2));
        const bx = x + i * slot + (slot - barW) / 2;
        ctx.fillRect(bx, midY - peakH, barW, peakH * 2);
      }
    }
    ctx.strokeStyle = hexA(pal.fg, 0.12);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, midY); ctx.lineTo(x + w, midY);
    ctx.stroke();
    const phx = x + w / 2;
    ctx.fillStyle = pal.fg;
    ctx.fillRect(Math.round(phx) - 0.5, y, 1.5, h);
  }

  // Vertical waveform — rotated for ASCII / PILLARS layouts.
  function drawWaveformVertical(ctx, x, y, w, h, t, st, pal, meta) {
    fillTint(ctx, x, y, w, h, pal);
    const midX = x + w / 2;
    const wf = meta && meta.waveform;
    const bars = Math.max(80, Math.floor(h / 3));
    const slot = h / bars;
    const barH = Math.max(1, slot * 0.55);
    if (wf && wf.length > 0) {
      const wfLen = wf.length;
      const playFrac = getPlayFrac(t, meta);
      const center = playFrac * wfLen;
      const displayBins = Math.max(80, Math.min(wfLen * 0.15, bars * 1.4));
      for (let i = 0; i < bars; i++) {
        const offset = (i - bars / 2) * (displayBins / bars);
        let idx = Math.floor(center + offset);
        idx = ((idx % wfLen) + wfLen) % wfLen;
        const v = wf[idx];
        const peakW = Math.max(1, v * (w / 2 - 2));
        const by = y + i * slot + (slot - barH) / 2;
        const isPast = i < bars / 2;
        ctx.fillStyle = isPast ? pal.fg : hexA(pal.fg, 0.45);
        ctx.fillRect(midX - peakW, by, peakW * 2, barH);
      }
    }
    ctx.strokeStyle = hexA(pal.fg, 0.12);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(midX, y); ctx.lineTo(midX, y + h);
    ctx.stroke();
    const phy = y + h / 2;
    ctx.fillStyle = pal.fg;
    ctx.fillRect(x, Math.round(phy) - 0.5, w, 1.5);
  }

  // ---------- header / footer / chrome ----------

  // Shared top-of-canvas header: ARTIST_"TITLE" on the left, catalog · date
  // on the right, both at the same size, with a hairline divider beneath.
  // Returns the total height consumed (so layouts can place content below).
  function drawSharedHeader(ctx, x, y, w, t, pal, meta) {
    const fs = 16;
    ctx.textBaseline = 'top';
    ctx.fillStyle = pal.fg;
    ctx.font = `500 ${fs}px "Roboto Mono", monospace`;
    const headerText = `${(meta.artist || 'ARTIST').toUpperCase()}_"${(meta.title || 'UNTITLED').toUpperCase()}"`;
    ctx.fillText(headerText, x, y + 6);
    ctx.font = `300 ${fs}px "Roboto Mono", monospace`;
    ctx.fillStyle = hexA(pal.fg, 0.85);
    ctx.textAlign = 'right';
    ctx.fillText(`${meta.release}  ·  ${meta.releaseDate || '--.--.--'}`, x + w, y + 6);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    // Hairline below
    ctx.strokeStyle = hexA(pal.fg, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 32); ctx.lineTo(x + w, y + 32);
    ctx.stroke();
    return 38;
  }

  function drawCornerTicks(ctx, x, y, w, h, pal, arm) {
    arm = arm || 12;
    ctx.strokeStyle = hexA(pal.fg, 0.6);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + arm); ctx.lineTo(x, y); ctx.lineTo(x + arm, y);
    ctx.moveTo(x + w - arm, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + arm);
    ctx.moveTo(x, y + h - arm); ctx.lineTo(x, y + h); ctx.lineTo(x + arm, y + h);
    ctx.moveTo(x + w - arm, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - arm);
    ctx.stroke();
  }

  function drawTimecode(ctx, x, y, t, meta, pal) {
    ctx.fillStyle = hexA(pal.fg, 0.85);
    ctx.font = '300 12px "Roboto Mono", monospace';
    const tcDisplay = meta.length
      ? `${meta.length.replace(':', ';')};${pad2(Math.floor(((15 * t) % 1) * 24))}`
      : `00;00;${pad2(Math.floor(15 * t))};${pad2(Math.floor(((15 * t) % 1) * 24))}`;
    ctx.fillText(tcDisplay, x, y);
  }

  // ---------- LAYOUT 1: STRIPS ----------
  // Architectural cross-section; horizontal bands stack vertically.
  function layoutStrips(ctx, sz, t, st, pal, frame, meta, opts) {
    const x = sz.x, y = sz.y, w = sz.w, h = sz.h;
    const G = 8;

    const hH = drawSharedHeader(ctx, x, y, w, t, pal, meta);

    function strip(yy, hh, label, drawer) {
      ctx.strokeStyle = hexA(pal.fg, 0.35);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, yy + 0.5, w - 1, hh - 1);
      ctx.save();
      ctx.translate(x - 6, yy + hh / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = hexA(pal.fg, 0.7);
      ctx.font = '500 10px "Roboto Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(label, 0, 0);
      ctx.textAlign = 'left';
      ctx.restore();
      drawer(yy, hh);
    }

    let cy = y + hH;
    const stripDefs = [
      { hh: 320, label: 'SPECTROGRAM',  draw: (yy, hh) => drawAsciiSpectrogram(ctx, x + 4, yy + 4, w - 8, hh - 8, st, pal, frame, opts, 'strips_main') },
      { hh: 130, label: 'WAVEFORM',     draw: (yy, hh) => drawWaveformBlock(ctx, x + 4, yy + 4, w - 8, hh - 8, t, st, pal, meta) },
      { hh: 240, label: 'SPECTRUM',     draw: (yy, hh) => drawSpectrumStrip(ctx, x + 14, yy + 6, w - 28, hh - 12, t, st, pal, frame, 'strips') },
      { hh: 130, label: 'LEVELS',       draw: (yy, hh) => drawHorizontalLevels(ctx, x + 4, yy + 4, w - 8, hh - 8, t, st, pal, frame) },
      { hh: 200, label: 'SOUND FIELD',  draw: (yy, hh) => drawSoundField(ctx, x, yy, w, hh, t, st, pal, frame, 'strips') },
    ];
    // Distribute the entire remaining safe-zone height across the strips
    // (footer removed, so the strips fill all the way down).
    const totalNeeded = stripDefs.reduce((a, s) => a + s.hh, 0) + (stripDefs.length - 1) * G;
    const remaining = (y + h) - (y + hH);
    const scale = remaining / totalNeeded;
    for (let i = 0; i < stripDefs.length; i++) {
      const sd = stripDefs[i];
      const hh = (i < stripDefs.length - 1)
        ? Math.floor(sd.hh * scale)
        : (y + h) - cy;  // last strip absorbs any pixel rounding
      strip(cy, hh, sd.label, sd.draw);
      cy += hh + G;
    }
  }

  // ---------- LAYOUT 2: WIRE ----------
  // Wireframe / construction line aesthetic.
  function layoutWire(ctx, sz, t, st, pal, frame, meta, opts) {
    const x = sz.x, y = sz.y, w = sz.w, h = sz.h;

    // Background construction lines spanning the entire safe zone
    ctx.save();
    ctx.strokeStyle = hexA(pal.fg, 0.18);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, y);            ctx.lineTo(x + w, y + h);
    ctx.moveTo(x + w, y);        ctx.lineTo(x, y + h);
    ctx.moveTo(x + w / 2, y);    ctx.lineTo(x + w / 2, y + h);
    ctx.moveTo(x, y + h / 2);    ctx.lineTo(x + w, y + h / 2);
    ctx.moveTo(x, y + h * 0.33); ctx.lineTo(x + w, y + h * 0.33);
    ctx.moveTo(x, y + h * 0.66); ctx.lineTo(x + w, y + h * 0.66);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Anchor circles at intersections
    const anchors = [
      [x, y], [x + w, y], [x, y + h], [x + w, y + h],
      [x + w / 2, y + h / 2], [x + w / 2, y + h * 0.33], [x + w / 2, y + h * 0.66],
    ];
    ctx.strokeStyle = hexA(pal.fg, 0.5);
    for (const [ax, ay] of anchors) {
      ctx.beginPath();
      ctx.arc(ax, ay, 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Coordinate ruler labels rotated on the left edge
    ctx.save();
    ctx.fillStyle = hexA(pal.fg, 0.6);
    ctx.font = '300 9px "Roboto Mono", monospace';
    for (let i = 0; i <= 8; i++) {
      const yy = y + (i / 8) * h;
      ctx.fillText(String(i * 10).padStart(3, '0'), x - 28, yy + 4);
    }
    ctx.restore();

    // Top header — shared style: ARTIST_"TITLE" + catalog · date
    const tBarH = drawSharedHeader(ctx, x, y, w, t, pal, meta);

    // Main ASCII spectrogram fills the upper area
    const mainY = y + tBarH + 6;
    const mainH = 560;
    drawAsciiSpectrogram(ctx, x + 12, mainY + 8, w - 24, mainH - 16, st, pal, frame, opts, 'wire_main');
    ctx.strokeStyle = hexA(pal.fg, 0.55);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, mainY + 0.5, w - 1, mainH - 1);
    drawCornerTicks(ctx, x, mainY, w, mainH, pal, 16);

    // Lower row: levels (bottom-left), waveform (full row underneath that),
    // sound field on the right.
    const lowerY = mainY + mainH + 14;
    const lowerH = 240;
    const sfW = 260;
    const lvlW = 320;
    const wfW = w - sfW - lvlW - 20;
    drawHorizontalLevels(ctx, x, lowerY + 12, lvlW, lowerH - 24, t, st, pal, frame);
    ctx.strokeRect(x + 0.5, lowerY + 0.5, lvlW - 1, lowerH - 1);
    drawWaveformBlock(ctx, x + lvlW + 10, lowerY + 4, wfW, lowerH - 8, t, st, pal, meta);
    ctx.strokeRect(x + lvlW + 10 + 0.5, lowerY + 0.5, wfW - 1, lowerH - 1);
    drawSoundField(ctx, x + w - sfW, lowerY + 4, sfW, lowerH - 8, t, st, pal, frame, 'wire_sf');
    ctx.strokeRect(x + w - sfW + 0.5, lowerY + 0.5, sfW - 1, lowerH - 1);

    // Footer kv
    const fy = lowerY + lowerH + 22;
    ctx.fillStyle = hexA(pal.fg, 0.55);
    ctx.font = '300 10px "Roboto Mono", monospace';
    ctx.fillText(`CAT ${meta.release}`, x, fy);
    ctx.fillText(`REL ${meta.releaseDate || '--.--.--'}`, x + 200, fy);
    ctx.fillText(`BPM ${meta.bpm || '---'}`, x + 400, fy);
    ctx.fillText(`SR ${meta.sampleRate ? (meta.sampleRate / 1000).toFixed(1) + 'K' : '--'}`,
                  x + 600, fy);
  }

  // ---------- LAYOUT 3: ASCII PANELS ----------
  // Three vertical panels of dense ASCII data, each forced to a different
  // STYLE so the same audio reads three different ways.
  function layoutAscii(ctx, sz, t, st, pal, frame, meta, opts) {
    const x = sz.x, y = sz.y, w = sz.w, h = sz.h;

    const hH = drawSharedHeader(ctx, x, y, w, t, pal, meta);

    const py = y + hH;
    // Reserve room at the bottom for a waveform strip
    const wfH = 110;
    const pH = h - hH - wfH - 14;
    const G = 4;
    const pW = (w - G * 2) / 3;

    // Pick three distinct styles starting from opts.style
    const order = ['block', 'ascii', 'dots'];
    const baseIdx = Math.max(0, order.indexOf(opts.style || 'block'));
    const s1 = order[baseIdx];
    const s2 = order[(baseIdx + 1) % order.length];
    const s3 = order[(baseIdx + 2) % order.length];

    const p1x = x;
    drawAsciiSpectrogram(ctx, p1x + 6, py + 6, pW - 12, pH - 12, st, pal, frame, { ...opts, style: s1 }, 'ascii_p1');
    ctx.strokeStyle = pal.fg;
    ctx.lineWidth = 2;
    ctx.strokeRect(p1x + 1, py + 1, pW - 2, pH - 2);

    const p2x = p1x + pW + G;
    drawAsciiSpectrogram(ctx, p2x + 6, py + 6, pW - 12, pH - 12, st, pal, frame, { ...opts, style: s2 }, 'ascii_p2');
    ctx.strokeRect(p2x + 1, py + 1, pW - 2, pH - 2);

    const p3x = p2x + pW + G;
    drawAsciiSpectrogram(ctx, p3x + 6, py + 6, pW - 12, pH - 12, st, pal, frame, { ...opts, style: s3 }, 'ascii_p3');
    ctx.strokeRect(p3x + 1, py + 1, pW - 2, pH - 2);

    // Bottom waveform strip
    const wfY = py + pH + 14;
    drawWaveformBlock(ctx, x, wfY, w, wfH, t, st, pal, meta);
    ctx.strokeStyle = pal.fg;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, wfY + 1, w - 2, wfH - 2);
  }

  // ---------- LAYOUT 4: TWINS ----------
  // Two vertical halves: a dense spectrogram next to a sparse spectrum
  // with topographic-style coordinate gridlines.
  function layoutTwins(ctx, sz, t, st, pal, frame, meta, opts) {
    const x = sz.x, y = sz.y, w = sz.w, h = sz.h;

    const hH = drawSharedHeader(ctx, x, y, w, t, pal, meta);

    // Two halves
    const py = y + hH;
    const pH = h - hH - 80;  // leave room for footer
    const halfW = (w - 8) / 2;

    // Left half: DENSE spectrogram (force higher density visually)
    const denseOpts = { ...opts, density: Math.min(1.8, (opts.density || 1) * 1.3) };
    drawAsciiSpectrogram(ctx, x + 8, py + 8, halfW - 16, pH - 16, st, pal, frame, denseOpts, 'twins_dense');
    ctx.strokeStyle = hexA(pal.fg, 0.6);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, py + 0.5, halfW - 1, pH - 1);

    // Right half: SPARSE — vertical FFT bars only, very thin
    const rx = x + halfW + 8;
    fillTint(ctx, rx, py, halfW, pH, pal, 0.04);
    ctx.strokeRect(rx + 0.5, py + 0.5, halfW - 1, pH - 1);
    drawSpectrumStrip(ctx, rx + 16, py + 16, halfW - 32, pH - 32, t, st, pal, frame, 'twins_sparse');

    // Coordinate gridlines on each half (faint horizontal rules)
    ctx.strokeStyle = hexA(pal.fg, 0.15);
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const yy = py + (i / 6) * pH;
      ctx.beginPath();
      ctx.moveTo(x, yy); ctx.lineTo(x + halfW, yy);
      ctx.moveTo(rx, yy); ctx.lineTo(rx + halfW, yy);
      ctx.stroke();
    }
    // Vertical scale labels on outside edges
    ctx.fillStyle = hexA(pal.fg, 0.55);
    ctx.font = '300 9px "Roboto Mono", monospace';
    const verticalLabels = ['90°', '60°', '30°', '0°', '-30°', '-60°', '-90°'];
    for (let i = 0; i < verticalLabels.length; i++) {
      const yy = py + (i / (verticalLabels.length - 1)) * pH;
      ctx.fillText(verticalLabels[i], x - 30, yy + 3);
      ctx.textAlign = 'left';
      ctx.fillText(verticalLabels[i], x + w + 6, yy + 3);
    }

    // Footer: waveform across the bottom
    const fY = py + pH + 12;
    const fH = h - (fY - y);
    drawWaveformBlock(ctx, x, fY, w, fH, t, st, pal, meta);
    ctx.strokeStyle = hexA(pal.fg, 0.55);
    ctx.strokeRect(x + 0.5, fY + 0.5, w - 1, fH - 1);
  }

  // ---------- removed layouts (PILLARS / BENTO) ----------
  // Kept here as an anchor — see git history for prior implementations.
  /*
  // ---------- LAYOUT 5: PILLARS ----------
  // Many narrow vertical strips, each a frequency band amplitude over time.
  function layoutPillars(ctx, sz, t, st, pal, frame, meta, opts) {
    const x = sz.x, y = sz.y, w = sz.w, h = sz.h;

    // Top header
    const hH = 56;
    ctx.fillStyle = pal.fg;
    ctx.font = '500 22px "Roboto Mono", monospace';
    ctx.textBaseline = 'top';
    const headerText = `${(meta.artist || 'ARTIST').toUpperCase()}  /  "${(meta.title || 'UNTITLED').toUpperCase()}"`;
    ctx.fillText(headerText, x, y);
    ctx.font = '300 11px "Roboto Mono", monospace';
    ctx.fillStyle = hexA(pal.fg, 0.65);
    ctx.fillText(`${meta.release}  ·  ${meta.releaseDate || '--.--.--'}  ·  BPM ${meta.bpm || '---'}`,
                 x, y + 30);
    ctx.textBaseline = 'alphabetic';

    // Pillars area
    const pY = y + hH + 8;
    const pH = h - hH - 8 - 100;  // leave footer space
    const pillars = 18;
    const G = 4;
    const totalGap = (pillars - 1) * G;
    const pW = (w - totalGap) / pillars;

    // Each pillar maintains a ring of FFT values for that band
    if (!st._pillars || st._pillars.length !== pillars) {
      st._pillars = [];
      for (let i = 0; i < pillars; i++) {
        st._pillars.push(new Float32Array(120));
      }
      st._pillarsHead = 0;
    }
    const histN = st._pillars[0].length;
    // Push current FFT into the ring
    const fft = frame.fft;
    for (let i = 0; i < pillars; i++) {
      const tNorm = i / (pillars - 1);
      const fIdx = Math.pow(tNorm, 1.7) * (fft.length - 1);
      const lo = fIdx | 0, hi = Math.min(fft.length - 1, lo + 1);
      const frac = fIdx - lo;
      const v = (fft[lo] * (1 - frac) + fft[hi] * frac) / 255;
      st._pillars[i][st._pillarsHead] = v;
    }
    st._pillarsHead = (st._pillarsHead + 1) % histN;

    // Render each pillar
    for (let i = 0; i < pillars; i++) {
      const px = x + i * (pW + G);
      ctx.strokeStyle = hexA(pal.fg, 0.5);
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, pY + 0.5, pW - 1, pH - 1);
      // Fill the bottom with density that grows with the band's recent amp
      const band = st._pillars[i];
      // Most recent amplitude is at (head - 1)
      const recentIdx = (st._pillarsHead - 1 + histN) % histN;
      const recent = band[recentIdx];
      // Average across history → "average amplitude of this band"
      let avg = 0;
      for (let k = 0; k < histN; k++) avg += band[k];
      avg /= histN;
      // Bottom-dense: solid fill near the bottom, sparse dots higher up
      const fillH = Math.min(pH - 4, recent * pH * 0.95);
      ctx.fillStyle = hexA(pal.fg, 0.85);
      ctx.fillRect(px + 2, pY + pH - 2 - fillH, pW - 4, fillH);
      // Above the fill, scatter dots whose density falls off with height
      const dotsCount = Math.floor(avg * 40);
      ctx.fillStyle = hexA(pal.fg, 0.55);
      for (let k = 0; k < dotsCount; k++) {
        const seedHash = ((i * 374761393) ^ (k * 668265263) ^ st.seed) >>> 0;
        const u = (seedHash % 1000) / 1000;
        const v2 = ((seedHash >>> 10) % 1000) / 1000;
        const dx = px + 3 + u * (pW - 6);
        const dy = pY + pH - 4 - fillH - v2 * v2 * (pH - fillH - 8);
        if (dy < pY + 4) continue;
        ctx.fillRect(dx, dy, 1, 1);
      }
      // Tiny frequency label at the top of the pillar
      const tNorm = i / (pillars - 1);
      const freq = Math.round(20 * Math.pow(1000, tNorm));
      const freqLabel = freq >= 1000 ? `${(freq / 1000).toFixed(0)}K` : String(freq);
      ctx.fillStyle = hexA(pal.fg, 0.55);
      ctx.font = '300 8px "Roboto Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(freqLabel, px + pW / 2, pY - 4);
      ctx.textAlign = 'left';
    }

    // Footer: wide thin waveform + tiny meta
    const fY = pY + pH + 10;
    const wfH = 70;
    drawWaveformBlock(ctx, x, fY, w, wfH, t, st, pal, meta);
    ctx.strokeStyle = hexA(pal.fg, 0.55);
    ctx.strokeRect(x + 0.5, fY + 0.5, w - 1, wfH - 1);

    const tcY = fY + wfH + 16;
    ctx.fillStyle = hexA(pal.fg, 0.7);
    ctx.font = '300 11px "Roboto Mono", monospace';
    drawTimecode(ctx, x, tcY, t, meta, pal);
    ctx.textAlign = 'right';
    ctx.fillText(`${meta.length || '--:--'}  ·  ${meta.bitrate || '---'} kbps`, x + w, tcY);
    ctx.textAlign = 'left';
  }

  // ---------- LAYOUT 6: BENTO ----------
  // Refined version of the original bento grid.
  function layoutBento(ctx, sz, t, st, pal, frame, meta, opts) {
    const x = sz.x, y = sz.y, w = sz.w, h = sz.h;

    // Window-style title bar with ARTIST_"TITLE"
    const tH = 28;
    ctx.fillStyle = hexA(pal.fg, 0.18);
    ctx.fillRect(x, y, w, tH);
    ctx.strokeStyle = hexA(pal.fg, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 0.5); ctx.lineTo(x + w, y + 0.5);
    ctx.moveTo(x, y + tH + 0.5); ctx.lineTo(x + w, y + tH + 0.5);
    ctx.stroke();
    ctx.fillStyle = pal.fg;
    ctx.font = '500 12px "Roboto Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${(meta.artist || 'ARTIST').toUpperCase()}_"${(meta.title || 'UNTITLED').toUpperCase()}"`,
      x + w / 2, y + tH / 2 + 1,
    );
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // Main spectrogram body
    const mY = y + tH;
    const mH = 690;
    drawAsciiSpectrogram(ctx, x + 8, mY + 8, w - 16, mH - 16, st, pal, frame, opts, 'bento_main');
    ctx.strokeStyle = hexA(pal.fg, 0.55);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, mY - y + mH - 1);

    // Three small modules
    const r2Y = mY + mH + 10;
    const r2H = 240;
    const c1W = 287, c2W = 286, c3W = w - c1W - c2W - 20;
    drawSpectrumStripCell(ctx, x,                          r2Y, c1W, r2H, t, st, pal, frame, 'bento_sp');
    drawVerticalLevels   (ctx, x + c1W + 10,               r2Y, c2W, r2H, t, st, pal, frame);
    drawSoundField       (ctx, x + c1W + c2W + 20,         r2Y, c3W, r2H, t, st, pal, frame, 'bento_sf');
    frameRect(ctx, x,                          r2Y, c1W, r2H, pal);
    frameRect(ctx, x + c1W + 10,               r2Y, c2W, r2H, pal);
    frameRect(ctx, x + c1W + c2W + 20,         r2Y, c3W, r2H, pal);

    // Waveform
    const r3Y = r2Y + r2H + 10;
    const r3H = 100;
    drawWaveformBlock(ctx, x, r3Y, w, r3H, t, st, pal, meta);
    frameRect(ctx, x, r3Y, w, r3H, pal);

    // Compact footer (no artist/title — those are in the title bar)
    const fY = r3Y + r3H + 24;
    ctx.fillStyle = pal.fg;
    ctx.font = '300 12px "Roboto Mono", monospace';
    const cells = [
      `CATALOG NO  ${meta.release}`,
      `RELEASE  ${meta.releaseDate || '--.--.--'}`,
      `TIME  ${meta.length
        ? `${meta.length.replace(':', ';')};${pad2(Math.floor(((15 * t) % 1) * 24))}`
        : `00;00;${pad2(Math.floor(15 * t))};${pad2(Math.floor(((15 * t) % 1) * 24))}`}`,
      `BPM  ${meta.bpm || '---'}`,
    ];
    const colW = w / cells.length;
    for (let i = 0; i < cells.length; i++) {
      ctx.fillText(cells[i], x + i * colW, fY);
    }
  }

  // Wrapper: the small spectrum cell — bars + envelope + frequency labels.
  function drawSpectrumStripCell(ctx, x, y, w, h, t, st, pal, frame, key) {
    fillTint(ctx, x, y, w, h, pal);
    const padL = 18, padR = 12, padT = 18, padB = 22;
    const px = x + padL, py = y + padT;
    const pw = w - padL - padR, ph = h - padT - padB;

    ctx.strokeStyle = hexA(pal.fg, 0.1);
    ctx.lineWidth = 1;
    ctx.fillStyle = hexA(pal.fg, 0.45);
    ctx.font = '300 8px "Roboto Mono", monospace';
    const dbLabels = [
      { y: 0.0, l: '0' }, { y: 0.25, l: '-12' },
      { y: 0.5, l: '-24' }, { y: 0.75, l: '-48' }, { y: 1.0, l: '-80' },
    ];
    for (const d of dbLabels) {
      const yy = py + d.y * ph;
      ctx.beginPath();
      ctx.moveTo(px, yy); ctx.lineTo(px + pw, yy);
      ctx.stroke();
      ctx.fillText(d.l, x + 2, yy + 3);
    }

    const fft = frame.fft;
    const bars = Math.min(96, Math.floor(pw / 2.4));
    const slot = pw / bars;
    const barW = Math.max(1, slot * 0.6);

    const holdKey = `_pkH_${key}`;
    if (!st[holdKey] || st[holdKey].length !== bars) st[holdKey] = new Float32Array(bars);
    const hold = st[holdKey];
    const decay = 0.012;

    const vals = new Float32Array(bars);
    for (let i = 0; i < bars; i++) {
      const tNorm = i / (bars - 1);
      const fIdx = Math.pow(tNorm, 2.2) * (fft.length - 1);
      const lo = fIdx | 0, hi = Math.min(fft.length - 1, lo + 1);
      const frac = fIdx - lo;
      vals[i] = (fft[lo] * (1 - frac) + fft[hi] * frac) / 255;
      if (vals[i] > hold[i]) hold[i] = vals[i];
      else hold[i] = Math.max(0, hold[i] - decay);
    }
    ctx.fillStyle = hexA(pal.fg, 0.45);
    for (let i = 0; i < bars; i++) {
      const v = vals[i];
      const bh = Math.max(1, v * ph);
      const bx = px + i * slot + (slot - barW) / 2;
      ctx.fillRect(bx, py + ph - bh, barW, bh);
    }
    ctx.fillStyle = pal.fg;
    for (let i = 0; i < bars; i++) {
      const hh = hold[i] * ph;
      const bx = px + i * slot + (slot - barW) / 2;
      ctx.fillRect(bx, py + ph - hh - 1, barW, 1);
    }
    ctx.strokeStyle = pal.fg;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < bars; i++) {
      const lo = Math.max(0, i - 1), hi = Math.min(bars - 1, i + 1);
      const v = (vals[lo] + vals[i] + vals[hi]) / 3;
      const cx = px + i * slot + slot / 2;
      const cy = py + ph - v * ph;
      if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
    }
    ctx.stroke();

    ctx.fillStyle = hexA(pal.fg, 0.55);
    ctx.font = '300 9px "Roboto Mono", monospace';
    ctx.textAlign = 'center';
    const fLabels = ['20', '200', '1K', '5K', '20K'];
    for (let i = 0; i < fLabels.length; i++) {
      const tx = px + (i / (fLabels.length - 1)) * pw;
      ctx.fillText(fLabels[i], tx, py + ph + 12);
    }
    ctx.textAlign = 'left';
  }

  */ // end removed layouts

  // ---------- top-level render ----------
  const LAYOUTS = {
    strips:  layoutStrips,
    wire:    layoutWire,
    ascii:   layoutAscii,
    twins:   layoutTwins,
  };

  function render(ctx, t, st, palette, meta, opts) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const sz = getSafeZone(w, h);
    const frame = getFrame(st, t, meta);

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, w, h);

    const layoutKey = (opts && opts.layout) || 'strips';
    const fn = LAYOUTS[layoutKey] || LAYOUTS.strips;
    fn(ctx, sz, t, st, palette, frame, meta, opts || {});
  }

  return { init, render, getSafeZone };
})();
