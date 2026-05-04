// 7 audio-reactive generative visual types for Asset 1 (CODEART).
//
// Per-song "brand": init(songSeed, regenSeed). songSeed picks the family
// (mode, density tier, motion mode, palette of characters), regenSeed
// only perturbs *within* that family — so every uploaded song produces a
// distinct visual identity but REGEN stays inside that song's range.
//
// draw(ctx, t, state, palette, frame, fxMode) renders at time t in [0,1)
// over a 15s loop. Frame is { w, h, cx, cy, waveform, lyrics, title }.
window.OnlyNoiseGenerators = (function () {

  // ---------- seedable RNG ----------
  function mulberry32(seed) {
    let s = seed >>> 0;
    return function () {
      s |= 0; s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
  function rand(rng, a, b) { return a + (b - a) * rng(); }
  function irand(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }

  function hexA(hex, a) {
    if (!hex || hex[0] !== '#') return hex;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  function makeSeeds(songSeed, regenSeed) {
    return {
      song: mulberry32((songSeed >>> 0) || 1),
      regen: mulberry32(((regenSeed ^ 0x5a17b00b) >>> 0) || 1),
    };
  }

  // ---------- audio frame helper ----------
  function getAudioFrame(t, frame) {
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
      return { fft, wave, peak, rms: Math.sqrt(sumSq / wave.length), live: true };
    }
    const wf = frame && frame.waveform;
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
      fft[i] = Math.max(0, Math.min(255, env * 295 * rolloff * (0.5 + 0.6 * beat)));
    }
    for (let i = 0; i < W; i++) {
      const p = (t + (i / W) * 0.04) % 1;
      const wEnv = wf ? wf[Math.floor(p * wf.length) % wf.length] : env;
      const v = wEnv * Math.sin(i * 0.18 + t * 32) * 0.95;
      wave[i] = 128 + Math.max(-128, Math.min(127, v * 127));
    }
    return { fft, wave, peak: env, rms: env * 0.7, live: false };
  }

  // ---------- ascii atlas (cached on state) ----------
  function ensureAtlas(st, key, fontSize, chars, color) {
    const wantKey = `${key}|${fontSize}|${chars}|${color}`;
    if (st._atlases && st._atlases[wantKey]) return st._atlases[wantKey];
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = `400 ${fontSize}px "Roboto Mono", monospace`;
    const charW = Math.max(1, Math.ceil(measure.measureText('M').width));
    const charH = Math.max(1, Math.ceil(fontSize * 1.25));
    const atlas = document.createElement('canvas');
    atlas.width = charW * chars.length;
    atlas.height = charH;
    const aCtx = atlas.getContext('2d');
    aCtx.fillStyle = color;
    aCtx.font = `400 ${fontSize}px "Roboto Mono", monospace`;
    aCtx.textBaseline = 'middle';
    aCtx.textAlign = 'center';
    for (let i = 0; i < chars.length; i++) {
      aCtx.fillText(chars[i], i * charW + charW / 2, charH / 2);
    }
    if (!st._atlases) st._atlases = {};
    st._atlases[wantKey] = { canvas: atlas, charW, charH, chars };
    return st._atlases[wantKey];
  }

  function pad2(n) { return String(Math.max(0, Math.min(99, n | 0))).padStart(2, '0'); }

  // =========================================================
  // 0. ASCII — audio reactive ASCII flow with depth
  //    Concentric/spiral character field with multiple focal
  //    points; abstract (not eye-shaped). Each song gets a
  //    different character set, focal arrangement, ring freq.
  // =========================================================
  // Named charsets — runtime-selectable from the UI.
  const ASCII_CHARSETS = {
    circles: ' .·∙•○◎●',
    blocks:  ' ░▒▓█',
    punct:   ' .,:;-=+oO0%@',
    ascii:   ' .-:=+*o#',
    lines:   ' .|/\\-+*#',
    dots:    ' .,°·•∙',
  };
  function initAscii(songSeed, regenSeed) {
    const { song: s, regen: r } = makeSeeds(songSeed, regenSeed);
    return {
      // Both modes use the same generator state — `mode` is read at draw time
      // from frame.userOpts so the user can flip without REGEN.
      ringFreq: rand(s, 1.8, 3.4),
      spiral: rand(s, -2.6, 2.6),
      twist: rand(s, 0, Math.PI * 2),
      spinSpeed: rand(s, 0.25, 0.85) * (s() < 0.5 ? -1 : 1),
      depthAmt: rand(s, 0.30, 0.55),
      audioBoost: rand(s, 0.18, 0.32),
      bandRegions: irand(s, 5, 9),
      bandAmt: rand(s, 0.45, 0.85),
      spotCount: irand(s, 2, 4),
      spotSpeedA: rand(s, 0.35, 0.85) * (s() < 0.5 ? -1 : 1),
      spotSpeedB: rand(s, 0.55, 1.10) * (s() < 0.5 ? -1 : 1),
      spotRadius: rand(s, 0.18, 0.32),
      spotStrength: rand(s, 0.30, 0.55),
      // PULSE mode parameters — multi-focal pulsating field
      pulseCenters: irand(s, 2, 4),
      pulseOffset: rand(s, 0.10, 0.22),
      pulseRate: rand(s, 0.5, 1.4),
      // regen
      phaseOffset: rand(r, 0, Math.PI * 2),
      ringJitter: rand(r, -0.3, 0.3),
    };
  }
  function drawAscii(ctx, t, st, pal, frame, fxMode) {
    const { w, h } = frame;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    const opts = (frame && frame.userOpts) || {};
    const cell = Math.max(8, Math.min(40, opts.asciiSpacing || 15));
    const threshold = Math.max(0, Math.min(1, (opts.asciiThreshold ?? 0.04)));
    const mode = opts.asciiMode === 'pulse' ? 'pulse' : 'flow';
    const chars = ASCII_CHARSETS[opts.asciiCharset] || ASCII_CHARSETS.circles;

    const a = getAudioFrame(t, frame);
    const cols = Math.ceil(w / cell);
    const rows = Math.ceil(h / cell);
    const atlas = ensureAtlas(st, 'ascii_' + (opts.asciiCharset || 'circles'), cell - 1, chars, pal.fg);
    const cw = atlas.charW, ch = atlas.charH;

    const ringFreq = st.ringFreq + st.ringJitter;
    const time = t * Math.PI * 2;
    const spin = time * st.spinSpeed;

    // Aspect compensation (we want circles, not ellipses).
    const aspect = h / w;

    // Mode-specific focal points: FLOW = single centred, PULSE = multi-focal orbiting
    const centers = [];
    if (mode === 'pulse') {
      for (let i = 0; i < st.pulseCenters; i++) {
        const ang = (i / st.pulseCenters) * Math.PI * 2 + st.twist + spin * 0.4;
        centers.push({
          x: 0.5 + Math.cos(ang) * st.pulseOffset,
          y: 0.5 + Math.sin(ang) * st.pulseOffset,
        });
      }
    } else {
      centers.push({ x: 0.5, y: 0.5 });
    }
    // Pulse beat scalar: stronger heartbeat-style modulation when in pulse mode
    const pulseBeat = mode === 'pulse'
      ? (1 + Math.sin(time * Math.PI * 2 * st.pulseRate) * 0.18 + a.rms * 0.45)
      : 1;

    // Build a low-res region energy grid: each cell pulls a different FFT bin.
    // This gives independent brightness per region — no single global pulse.
    const bN = st.bandRegions;
    const region = new Float32Array(bN * bN);
    for (let by = 0; by < bN; by++) {
      for (let bx = 0; bx < bN; bx++) {
        const idx = by * bN + bx;
        const seedHash = ((bx * 73856093) ^ (by * 19349663)) >>> 0;
        const fftBin = (seedHash + Math.floor(time * 0.7)) % a.fft.length;
        region[idx] = a.fft[fftBin] / 255;
      }
    }
    function regionAt(px, py) {
      // Bilinear interpolation across the band grid for smooth edges
      const fx = Math.min(bN - 1.0001, Math.max(0, px * bN - 0.5));
      const fy = Math.min(bN - 1.0001, Math.max(0, py * bN - 0.5));
      const ix = fx | 0, iy = fy | 0;
      const tx = fx - ix, ty = fy - iy;
      const a00 = region[iy * bN + ix];
      const a10 = region[iy * bN + ix + 1];
      const a01 = region[(iy + 1) * bN + ix];
      const a11 = region[(iy + 1) * bN + ix + 1];
      return a00 * (1 - tx) * (1 - ty) + a10 * tx * (1 - ty) + a01 * (1 - tx) * ty + a11 * tx * ty;
    }

    // Moving spotlights: add brightness to the regions they pass through.
    const spots = [];
    for (let i = 0; i < st.spotCount; i++) {
      const baseA = (i / st.spotCount) * Math.PI * 2 + st.phaseOffset;
      spots.push({
        x: 0.5 + Math.cos(time * st.spotSpeedA + baseA) * (0.32 + i * 0.04),
        y: 0.5 + Math.sin(time * st.spotSpeedB + baseA * 1.13) * (0.30 + i * 0.05),
      });
    }
    const spotRSq = st.spotRadius * st.spotRadius;

    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const px = (cx + 0.5) / cols;
        const py = (cy + 0.5) / rows;

        // Concentric/spiral wave summed across mode-specific centres
        let v = 0;
        let minR = 1;
        for (const c of centers) {
          const dx = px - c.x;
          const dy = (py - c.y) * aspect;
          const r = Math.sqrt(dx * dx + dy * dy);
          if (r < minR) minR = r;
          const angle = Math.atan2(dy, dx);
          const phase = r * ringFreq * Math.PI * 2 + angle * st.spiral - spin * 1.4 + st.phaseOffset;
          v += Math.cos(phase) * (1 - Math.min(1, r / 0.65));
        }
        v /= centers.length;
        const r = minR; // distance to nearest focus, used for falloff

        const regionVal = regionAt(px, py);

        let spotV = 0;
        for (const sp of spots) {
          const sdx = px - sp.x;
          const sdy = (py - sp.y) * aspect;
          const sd = sdx * sdx + sdy * sdy;
          if (sd < spotRSq) {
            spotV = Math.max(spotV, (1 - sd / spotRSq));
          }
        }

        let intensity = (v * 0.5 + 0.5) * (1 - st.depthAmt) + st.depthAmt * (1 - r * 1.4);
        intensity += regionVal * st.bandAmt;
        intensity += spotV * st.spotStrength;
        intensity += a.rms * st.audioBoost * 0.4;
        intensity *= Math.max(0, 1 - r * 0.55);
        intensity *= pulseBeat; // PULSE mode — visible beat

        if (fxMode === 'noise') {
          const n = (Math.sin(cx * 13.13 + cy * 7.71 + time * 5) * 0.5 + 0.5);
          intensity = intensity * 0.6 + n * regionVal * 0.7;
        }

        intensity = Math.max(0, Math.min(1, intensity));
        if (intensity < threshold) continue;
        const ci = Math.min(chars.length - 1, Math.floor(intensity * chars.length));
        if (ci <= 0) continue;
        ctx.drawImage(
          atlas.canvas,
          ci * cw, 0, cw, ch,
          cx * cell + (cell - cw) / 2,
          cy * cell + (cell - ch) / 2,
          cw, ch
        );
      }
    }
  }

  // =========================================================
  // 1. WAVE — Waveform circle with offset rotating layers
  //    Outer ring uses lyrics or title.
  // =========================================================
  function initWave(songSeed, regenSeed) {
    const { song: s, regen: r } = makeSeeds(songSeed, regenSeed);
    return {
      layers: irand(s, 2, 4),
      raysPerLayer: irand(s, 220, 420),
      innerR: rand(s, 0.18, 0.30),
      outerR: rand(s, 0.55, 0.78),
      thicknessBase: rand(s, 1.0, 2.4),
      offsetMode: pick(s, ['orbit', 'drift', 'still']),
      offsetAmt: rand(s, 0.02, 0.10),
      spinSpeed: rand(s, 0.2, 0.85) * (s() < 0.5 ? -1 : 1),
      layerSpinDelta: rand(s, 0.15, 0.6),
      style: pick(s, ['lines', 'dots', 'mixed']),
      hasInnerDot: s() < 0.7,
      // regen
      phase: rand(r, 0, Math.PI * 2),
      sample: rand(r, 0, 1),
    };
  }
  function drawWave(ctx, t, st, pal, frame, fxMode) {
    const { w, h, cx, cy } = frame;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);
    const a = getAudioFrame(t, frame);
    const R = Math.min(w, h) * 0.5;
    const innerR = R * st.innerR;
    const outerR = R * st.outerR;
    const time = t * Math.PI * 2;

    for (let L = 0; L < st.layers; L++) {
      ctx.save();
      const layerSpin = time * st.spinSpeed * (1 + L * st.layerSpinDelta * 0.6);
      let ox = 0, oy = 0;
      if (st.offsetMode === 'orbit') {
        ox = Math.cos(time * 0.7 + L) * R * st.offsetAmt;
        oy = Math.sin(time * 0.7 + L) * R * st.offsetAmt;
      } else if (st.offsetMode === 'drift') {
        ox = Math.cos(layerSpin * 0.4 + L * 1.7) * R * st.offsetAmt;
        oy = Math.sin(layerSpin * 0.5 + L * 0.9) * R * st.offsetAmt;
      }
      ctx.translate(cx + ox, cy + oy);
      ctx.rotate(layerSpin + st.phase + L * 0.7);

      const rays = st.raysPerLayer;
      const ampScale = (1 - L * 0.16);

      // Sample audio waveform / FFT around the ring
      const useFft = (L % 2 === 1);
      const lineW = st.thicknessBase * ampScale * (1 + a.rms * 1.2);
      ctx.lineCap = 'round';
      ctx.strokeStyle = hexA(pal.fg, 0.85 - L * 0.12);
      ctx.fillStyle = hexA(pal.fg, 0.9 - L * 0.12);
      ctx.lineWidth = lineW;

      // WAVE renders only as dots/noise — the line variant has been retired.
      const useDots = true;
      const layerInner = innerR * (0.9 - L * 0.04);
      const layerOuter = outerR * (1 - L * 0.16);
      const baseRange = layerOuter - layerInner;

      if (useDots) {
        for (let i = 0; i < rays; i++) {
          const ang = (i / rays) * Math.PI * 2;
          let amp;
          if (useFft) {
            const bin = Math.floor((i / rays) * a.fft.length * 0.7);
            amp = a.fft[Math.min(a.fft.length - 1, bin)] / 255;
          } else {
            const idx = Math.floor((i / rays) * a.wave.length);
            amp = Math.abs(a.wave[idx % a.wave.length] - 128) / 128;
          }
          const r = layerInner + amp * baseRange;
          const x = Math.cos(ang) * r, y = Math.sin(ang) * r;
          const dotR = 1.2 + amp * 1.8;
          ctx.beginPath();
          ctx.arc(x, y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.beginPath();
        for (let i = 0; i < rays; i++) {
          const ang = (i / rays) * Math.PI * 2;
          let amp;
          if (useFft) {
            const bin = Math.floor((i / rays) * a.fft.length * 0.7);
            amp = a.fft[Math.min(a.fft.length - 1, bin)] / 255;
          } else {
            const idx = Math.floor((i / rays) * a.wave.length);
            amp = Math.abs(a.wave[idx % a.wave.length] - 128) / 128;
          }
          const r1 = layerInner;
          const r2 = layerInner + amp * baseRange;
          ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
          ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Inner core circle
    if (st.hasInnerDot) {
      ctx.fillStyle = pal.bg;
      ctx.strokeStyle = pal.fg;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

  }

  // =========================================================
  // 2. FLOW (Chladni / cymatic field)  — kept from previous build
  // =========================================================
  function initFlow(songSeed, regenSeed) {
    const rng = mulberry32(((songSeed >>> 0) ^ (regenSeed >>> 0)) || 1);
    const modes = [];
    const modeCount = irand(rng, 3, 6);
    for (let i = 0; i < modeCount; i++) {
      modes.push({ n: irand(rng, 2, 8), m: irand(rng, 2, 8), sign: rng() < 0.5 ? 1 : -1 });
    }
    return {
      rng, modes,
      res: irand(rng, 80, 140),
      morphRate: rand(rng, 0.4, 1.4),
      particleCount: irand(rng, 6000, 14000),
      lineWidth: rand(rng, 0.6, 1.4),
      hasFrame: rng() < 0.85,
      hasLabel: rng() < 0.7,
    };
  }
  function drawFlow(ctx, t, st, pal, frame, mode) {
    const { w, h, cx, cy } = frame;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    // Fill the full canvas — pattern is rendered at canvas aspect so it
    // covers all of 1080×1920 with no top/bottom black bars.
    const sizeX = w;
    const sizeY = h;
    const x0 = 0, y0 = 0;

    if (st.hasFrame) {
      ctx.strokeStyle = hexA(pal.fg, 0.4); ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 8, y0 + 8, sizeX - 16, sizeY - 16);
    }

    const morphT = t * st.morphRate * st.modes.length;
    const cyc = morphT % st.modes.length;
    const idxA = Math.floor(cyc);
    const idxB = (idxA + 1) % st.modes.length;
    const lerp = cyc - idxA;
    const ls = lerp * lerp * (3 - 2 * lerp);
    const A = st.modes[idxA], B = st.modes[idxB];
    const n = A.n * (1 - ls) + B.n * ls;
    const m = A.m * (1 - ls) + B.m * ls;
    const sign = (1 - ls) * A.sign + ls * B.sign;

    if (mode === 'noise') {
      ctx.fillStyle = hexA(pal.fg, 0.95);
      const rng = mulberry32((st.rng() * 0xfffffff) | 0);
      const particleCount = 26000;
      const band = 0.07;
      const dotSize = 2.2;
      for (let i = 0; i < particleCount; i++) {
        const px = rng();
        const py = rng();
        const fx = Math.cos(n * Math.PI * px) * Math.cos(m * Math.PI * py)
                 + sign * Math.cos(m * Math.PI * px) * Math.cos(n * Math.PI * py);
        if (Math.abs(fx) < band) {
          ctx.fillRect(x0 + px * sizeX, y0 + py * sizeY, dotSize, dotSize);
        }
      }
    } else {
      // Resolution scaled to match canvas aspect so cells aren't visibly stretched.
      const resX = st.res;
      const resY = Math.round(st.res * (sizeY / sizeX));
      const cellW = sizeX / resX;
      const cellH = sizeY / resY;
      const field = new Float32Array((resX + 1) * (resY + 1));
      for (let j = 0; j <= resY; j++) {
        for (let i = 0; i <= resX; i++) {
          const px = i / resX, py = j / resY;
          field[j * (resX + 1) + i] =
            Math.cos(n * Math.PI * px) * Math.cos(m * Math.PI * py)
          + sign * Math.cos(m * Math.PI * px) * Math.cos(n * Math.PI * py);
        }
      }
      ctx.strokeStyle = hexA(pal.fg, 0.85);
      ctx.lineWidth = st.lineWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const get = (i, j) => field[j * (resX + 1) + i];
      for (let j = 0; j < resY; j++) {
        for (let i = 0; i < resX; i++) {
          const tl = get(i, j), tr = get(i + 1, j), br = get(i + 1, j + 1), bl = get(i, j + 1);
          const ex = [];
          if ((tl < 0) !== (tr < 0)) { const T = tl / (tl - tr); ex.push([i + T, j]); }
          if ((tr < 0) !== (br < 0)) { const T = tr / (tr - br); ex.push([i + 1, j + T]); }
          if ((bl < 0) !== (br < 0)) { const T = bl / (bl - br); ex.push([i + T, j + 1]); }
          if ((tl < 0) !== (bl < 0)) { const T = tl / (tl - bl); ex.push([i, j + T]); }
          if (ex.length === 2) {
            ctx.moveTo(x0 + ex[0][0] * cellW, y0 + ex[0][1] * cellH);
            ctx.lineTo(x0 + ex[1][0] * cellW, y0 + ex[1][1] * cellH);
          } else if (ex.length === 4) {
            ctx.moveTo(x0 + ex[0][0] * cellW, y0 + ex[0][1] * cellH);
            ctx.lineTo(x0 + ex[1][0] * cellW, y0 + ex[1][1] * cellH);
            ctx.moveTo(x0 + ex[2][0] * cellW, y0 + ex[2][1] * cellH);
            ctx.lineTo(x0 + ex[3][0] * cellW, y0 + ex[3][1] * cellH);
          }
        }
      }
      ctx.stroke();
    }

    if (st.hasLabel) {
      ctx.fillStyle = hexA(pal.fg, 0.55);
      ctx.font = '300 14px "Roboto Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`MODE n=${A.n}/${B.n}  m=${A.m}/${B.m}`, x0 + sizeX - 16, y0 + 24);
      ctx.textAlign = 'left';
    }
  }


  // =========================================================
  // 4. VECTOR — polyhedron skeleton blended with random points.
  //    DENSITY    — point count + bonus cross-edges (sparse → dense)
  //    RANDOMNESS — 0 = clean recognisable polyhedron, 1 = chaotic
  //                 hub-and-spoke point cloud
  //    Audio reactivity adds/removes edges per band; no scale pulse.
  // =========================================================
  const VECTOR_POLYS = (() => {
    const phi = (1 + Math.sqrt(5)) / 2;
    function norm(v) {
      const L = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
      return [v[0] / L, v[1] / L, v[2] / L];
    }
    function uniqEdges(faces) {
      const set = new Set();
      const out = [];
      const k = (a, b) => a < b ? `${a}_${b}` : `${b}_${a}`;
      for (const [a, b, c] of faces) {
        for (const [x, y] of [[a, b], [b, c], [c, a]]) {
          const ek = k(x, y);
          if (!set.has(ek)) { set.add(ek); out.push([x, y]); }
        }
      }
      return out;
    }
    return {
      cube: {
        verts: [
          [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
          [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
        ],
        edges: [
          [0, 1], [1, 2], [2, 3], [3, 0],
          [4, 5], [5, 6], [6, 7], [7, 4],
          [0, 4], [1, 5], [2, 6], [3, 7],
        ],
      },
      octahedron: {
        verts: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
        edges: [
          [0, 2], [0, 3], [0, 4], [0, 5],
          [1, 2], [1, 3], [1, 4], [1, 5],
          [2, 4], [2, 5], [3, 4], [3, 5],
        ],
      },
      icosahedron: {
        verts: [
          [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
          [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
          [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
        ].map(norm),
        edges: uniqEdges([
          [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
          [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
          [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
          [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
        ]),
      },
    };
  })();
  function initVector(songSeed, regenSeed, opts) {
    const { song: s, regen: r } = makeSeeds(songSeed, regenSeed);
    const density = (opts && typeof opts.vectorDensity === 'number') ? opts.vectorDensity : 0.5;
    const randomness = (opts && typeof opts.vectorRandomness === 'number') ? opts.vectorRandomness : 0.6;

    const polyKey = pick(s, ['cube', 'octahedron', 'icosahedron']);
    const poly = VECTOR_POLYS[polyKey];
    const skelN = poly.verts.length;
    const extraN = Math.floor(density * 26);
    const N = skelN + extraN;

    // Skeleton points: lerp between exact polyhedron position and a random
    // unit-sphere position. randomness=0 keeps the recognisable polyhedron.
    const points = [];
    for (let i = 0; i < skelN; i++) {
      const v = poly.verts[i];
      let rx = rand(s, -1, 1), ry = rand(s, -1, 1), rz = rand(s, -1, 1);
      const L = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1;
      rx /= L; ry /= L; rz /= L;
      const inv = 1 - randomness;
      points.push({
        x: v[0] * inv + rx * randomness,
        y: v[1] * inv + ry * randomness,
        z: v[2] * inv + rz * randomness,
      });
    }
    // Extra random points (added by DENSITY)
    for (let i = 0; i < extraN; i++) {
      points.push({ x: rand(s, -1, 1), y: rand(s, -1, 1), z: rand(s, -1, 1) });
    }

    const edges = [];
    const seen = new Set();
    const ekey = (a, b) => a < b ? `${a}_${b}` : `${b}_${a}`;
    function addEdge(a, b) {
      if (a === b) return;
      const k = ekey(a, b);
      if (seen.has(k)) return;
      seen.add(k); edges.push([a, b]);
    }

    // 1) Polyhedron edges — kept proportionally to (1 - randomness).
    for (const [a, b] of poly.edges) {
      if (s() < (1 - randomness * 0.85)) addEdge(a, b);
    }

    // 2) Hub edges — count grows with randomness so chaos comes from here.
    const hubCount = Math.max(1, Math.floor(1 + randomness * 3));
    const hubs = new Set();
    let hubAttempts = 0;
    while (hubs.size < hubCount && hubAttempts < hubCount * 4) {
      hubs.add(irand(s, 0, N - 1));
      hubAttempts++;
    }
    for (const h of hubs) {
      const cnt = Math.max(2, Math.floor(2 + randomness * 6 + density * 3));
      for (let i = 0; i < cnt; i++) addEdge(h, irand(s, 0, N - 1));
    }

    // 3) Density-driven cross-connections — more density = more clutter.
    const bonus = Math.floor(density * 14);
    for (let i = 0; i < bonus; i++) addEdge(irand(s, 0, N - 1), irand(s, 0, N - 1));

    return {
      polyKey, points, edges,
      hubs: Array.from(hubs),
      spinSpeed: rand(s, 0.20, 0.70) * (s() < 0.5 ? -1 : 1),
      tilt: rand(s, 0.15, 0.55),
      labelEvery: irand(s, 2, 5),
      zoom: rand(s, 0.72, 1.05),
      // regen
      phase: rand(r, 0, Math.PI * 2),
      sizeJitter: rand(r, 0.95, 1.05),
    };
  }
  function drawVector(ctx, t, st, pal, frame, fxMode) {
    const { w, h, cx, cy } = frame;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);
    const a = getAudioFrame(t, frame);
    const ang = t * Math.PI * 2 * st.spinSpeed + st.phase;
    const ang2 = ang * st.tilt;
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    const cosB = Math.cos(ang2), sinB = Math.sin(ang2);
    const focal = 2.2;
    const zoom = (st.zoom || 1);
    // No audio-driven scale pulse: the silhouette stays steady; only edges
    // add/remove with the music.
    const baseScale = Math.min(w, h) * 0.55 * zoom * st.sizeJitter;

    function project(p) {
      const x1 = p.x * cosA - p.z * sinA;
      const z1 = p.x * sinA + p.z * cosA;
      const y2 = p.y * cosB - z1 * sinB;
      const z2 = p.y * sinB + z1 * cosB;
      const persp = focal / (focal - z2);
      return { sx: cx + x1 * baseScale * persp, sy: cy + y2 * baseScale * persp, depth: z2 };
    }
    const pts = st.points.map(project);

    // Edges add/remove with audio. A small "always-on" set of edges keeps the
    // structure readable when the track is quiet.
    ctx.lineCap = 'round';
    const edgeCount = st.edges.length;
    const alwaysOnCount = Math.max(3, Math.floor(edgeCount * 0.25));
    for (let ei = 0; ei < edgeCount; ei++) {
      const [ai, bi] = st.edges[ei];
      const pa = pts[ai], pb = pts[bi];
      const avgZ = (pa.depth + pb.depth) / 2;
      const depth01 = (avgZ + 1) / 2;
      const fftBin = (ei * 11 + 3) % a.fft.length;
      const audioVal = a.fft[fftBin] / 255;
      const isAlwaysOn = ei < alwaysOnCount;
      if (!isAlwaysOn && audioVal < 0.14) continue;
      const audioMix = isAlwaysOn ? (0.6 + audioVal * 0.4) : audioVal;
      const op = (0.32 + depth01 * 0.55) * (0.55 + audioMix * 0.55);
      ctx.strokeStyle = hexA(pal.fg, Math.min(1, op));
      ctx.lineWidth = 1.0 + depth01 * 1.2 + audioVal * 0.5;
      ctx.beginPath();
      ctx.moveTo(pa.sx, pa.sy);
      ctx.lineTo(pb.sx, pb.sy);
      ctx.stroke();
    }

    // Vertex markers — squares; hubs draw a touch larger so the structure reads.
    const hubSet = new Set(st.hubs || []);
    ctx.fillStyle = pal.fg;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const depth = (p.depth + 1) / 2;
      if (depth < 0.05) continue;
      const isHub = hubSet.has(i);
      const sz = (isHub ? 7 : 4) + depth * (isHub ? 8 : 5);
      const op = 0.5 + depth * 0.5;
      ctx.globalAlpha = op;
      ctx.fillRect(p.sx - sz / 2, p.sy - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;

    if (st.labelEvery > 0) {
      ctx.fillStyle = hexA(pal.fg, 0.65);
      ctx.font = '300 11px "Roboto Mono", monospace';
      for (let i = 0; i < pts.length; i += st.labelEvery) {
        const p = pts[i];
        const depth = (p.depth + 1) / 2;
        if (depth < 0.5) continue;
        ctx.fillText(`${pad2((i * 13) % 100)}`, p.sx + 9, p.sy - 9);
      }
    }
  }


  // ========================================================
  const generators = [
    { name: 'ASCII',  init: initAscii,  draw: drawAscii },
    { name: 'WAVE',   init: initWave,   draw: drawWave },
    { name: 'FLOW',   init: initFlow,   draw: drawFlow },
    { name: 'VECTOR', init: initVector, draw: drawVector },
  ];

  // ---------- Safe zone helpers ----------
  // Canvas is 1080×1920; chrome safe zone has 100 L/R and 365 T/B padding → 880×1190.
  function getSafeZone(w, h) {
    const padX = 100, padY = 365;
    return { x: padX, y: padY, w: w - padX * 2, h: h - padY * 2 };
  }

  // ---------- BLEED FRAME ----------
  function drawBleedFrame(ctx, t, palette, meta) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const sz = getSafeZone(w, h);
    ctx.save();
    ctx.strokeStyle = palette.fg;
    ctx.fillStyle = palette.fg;
    ctx.lineWidth = 1.5;

    const x0 = sz.x, y0 = sz.y;
    const x1 = sz.x + sz.w, y1 = sz.y + sz.h;
    const arm = 30;

    ctx.beginPath();
    ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0);
    ctx.moveTo(x1 - arm, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + arm);
    ctx.moveTo(x0, y1 - arm); ctx.lineTo(x0, y1); ctx.lineTo(x0 + arm, y1);
    ctx.moveTo(x1 - arm, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - arm);
    ctx.stroke();

    const midY = (y0 + y1) / 2;
    ctx.beginPath();
    ctx.moveTo(x0, midY - 30); ctx.lineTo(x0, midY + 30);
    ctx.moveTo(x1, midY - 30); ctx.lineTo(x1, midY + 30);
    ctx.stroke();

    const tx = sz.x + 40;
    const ty = sz.y + 40;
    const colW = 328, colGap = 24;

    ctx.font = '500 14px "Roboto Mono", monospace';
    ctx.fillText(meta.artist.toUpperCase(), tx, ty);

    const labelLineH = 18;
    const labelY1 = ty + 24 + 14;
    const labelY2 = labelY1 + labelLineH + 6;
    ctx.font = '300 14px "Roboto Mono", monospace';
    ctx.fillText('CATALOG NO:', tx, labelY1);
    ctx.fillText(meta.release, tx + 168, labelY1);
    ctx.fillText('RELEASE DATE:', tx, labelY2);
    ctx.fillText(meta.releaseDate || '--.--.--', tx + 168, labelY2);

    const tx2 = tx + colW + colGap;
    ctx.font = '500 14px "Roboto Mono", monospace';
    ctx.fillText('"' + meta.title.toUpperCase() + '"', tx2, ty);
    ctx.font = '300 14px "Roboto Mono", monospace';
    ctx.fillText('TRACK 01:', tx2, labelY1);
    ctx.fillText(meta.title.toUpperCase(), tx2 + 168, labelY1);
    ctx.fillText('TIME:', tx2, labelY2);
    const tcDisplay = meta.length
      ? `${meta.length.replace(':', ';')};${pad2(Math.floor(((15 * t) % 1) * 24))}`
      : `00;00;${pad2(Math.floor(15 * t))};${pad2(Math.floor(((15 * t) % 1) * 24))}`;
    ctx.fillText(tcDisplay, tx2 + 168, labelY2);

    ctx.restore();
  }

  // ---------- CONTAIN FRAME ----------
  function drawContainFrame(ctx, t, palette, meta) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const sz = getSafeZone(w, h);
    ctx.save();
    ctx.strokeStyle = palette.fg;
    ctx.fillStyle = palette.fg;

    const x = sz.x, y = sz.y;
    const innerW = sz.w, innerH = sz.h;

    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, innerW, innerH);

    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 1;
    const cols = 6, rows = 6;
    for (let i = 1; i < cols; i++) {
      const gx = x + (innerW / cols) * i;
      ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + innerH); ctx.stroke();
    }
    for (let i = 1; i < rows; i++) {
      const gy = y + (innerH / rows) * i;
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + innerW, gy); ctx.stroke();
    }
    ctx.restore();

    ctx.lineWidth = 1.5;
    const midY = y + innerH / 2;
    const tickLen = 16;
    ctx.beginPath();
    ctx.moveTo(x - tickLen, midY); ctx.lineTo(x, midY);
    ctx.moveTo(x + innerW, midY); ctx.lineTo(x + innerW + tickLen, midY);
    ctx.stroke();

    ctx.font = '500 12px "Roboto Mono", monospace';
    ctx.fillText('00', x + 10, y + 18);

    ctx.save();
    ctx.setLineDash([2, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + (innerW / cols), y + 6);
    ctx.lineTo(x + (innerW / cols), y + innerH - 6);
    ctx.stroke();
    ctx.restore();

    const rightX = x + innerW;
    drawContainGroup(ctx, rightX - 40, y + 40, palette, [
      { type: 'heading', text: meta.artist.toUpperCase() },
      { type: 'kv', label: 'CATALOG NO:', value: meta.release },
      { type: 'kv', label: 'RELEASE DATE:', value: meta.releaseDate || '--.--.--' },
    ]);
    drawContainGroup(ctx, rightX - 40, y + innerH / 2 + 40, palette, [
      { type: 'heading', text: '"' + meta.title.toUpperCase() + '"' },
      { type: 'kv', label: 'TRACK 01:', value: meta.title.toUpperCase() },
      { type: 'kv', label: 'TIME:', value: meta.length
        ? `${meta.length.replace(':', ';')};${pad2(Math.floor(((15 * t) % 1) * 24))}`
        : `00;00;${pad2(Math.floor(15 * t))};${pad2(Math.floor(((15 * t) % 1) * 24))}` },
    ]);

    ctx.restore();
  }

  function drawContainGroup(ctx, px, py, palette, items) {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = palette.fg;

    let yCur = 0;
    for (const item of items) {
      if (item.type === 'heading') {
        ctx.font = '500 14px "Roboto Mono", monospace';
        ctx.fillText(item.text, yCur, 14);
        yCur += 14 + 24;
      } else if (item.type === 'kv') {
        ctx.font = '300 14px "Roboto Mono", monospace';
        ctx.fillText(item.label, yCur, 14);
        ctx.fillText(item.value, yCur, 14 + 18);
        yCur += 14 + 18 + 6;
      }
    }
    ctx.restore();
  }

  // ---------- BOXED FRAME ----------
  // Solid main lines along the safe-zone top/bottom and L/R, plus a single
  // dashed center line. A 3-line metadata block sits 40px inside the
  // safe-zone top-left.
  function drawBoxedFrame(ctx, t, palette, meta) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const sz = getSafeZone(w, h);
    ctx.save();
    ctx.strokeStyle = palette.fg;
    ctx.fillStyle = palette.fg;

    const x0 = sz.x, y0 = sz.y;
    const x1 = sz.x + sz.w, y1 = sz.y + sz.h;

    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(w, y0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, y1); ctx.lineTo(w, y1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1, 0); ctx.lineTo(x1, h); ctx.stroke();

    ctx.save();
    ctx.setLineDash([2, 4]);
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    ctx.restore();

    const tx = x0 + 40;
    const ty = y0 + 40 + 14;
    const colW = 168;
    const lineH = 18;
    const groupGap = 24;

    ctx.font = '500 14px "Roboto Mono", monospace';
    ctx.fillText(meta.artist.toUpperCase(), tx, ty);
    ctx.fillText('"' + meta.title.toUpperCase() + '"', tx + colW, ty);

    ctx.font = '300 14px "Roboto Mono", monospace';
    const row2 = ty + groupGap + lineH - 14;
    ctx.fillText('CATALOG NO:', tx, row2);
    ctx.fillText(meta.release, tx + colW, row2);
    const row3 = row2 + lineH + 6;
    ctx.fillText('TIME:', tx, row3);
    const tcDisplay = meta.length
      ? `${meta.length.replace(':', ';')};${pad2(Math.floor(((15 * t) % 1) * 24))}`
      : `00;00;${pad2(Math.floor(15 * t))};${pad2(Math.floor(((15 * t) % 1) * 24))}`;
    ctx.fillText(tcDisplay, tx + colW, row3);

    ctx.restore();
  }

  // ---------- top-level draw ----------
  function renderAsset1(ctx, t, gen, state, palette, frameMode, meta, zoom, fxMode) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const z = zoom || 1;
    const sz = getSafeZone(w, h);

    const off = document.createElement('canvas');
    off.width = w; off.height = h;
    const octx = off.getContext('2d');
    const frame = {
      w, h, cx: w / 2, cy: h / 2,
      maxR: Math.min(w, h) * 0.5,
      waveform: meta.waveform,
      title: meta.title,
      lyrics: meta.lyrics,
      userOpts: meta.userOpts || {},
    };
    gen.draw(octx, t, state, palette, frame, fxMode || 'line');

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    if (frameMode === 'contain') {
      ctx.beginPath();
      ctx.rect(sz.x, sz.y, sz.w, sz.h);
      ctx.clip();
    }
    if (z !== 1) {
      ctx.translate(w / 2, h / 2);
      ctx.scale(z, z);
      ctx.translate(-w / 2, -h / 2);
    }
    ctx.drawImage(off, 0, 0);
    ctx.restore();

    if (frameMode === 'bleed') drawBleedFrame(ctx, t, palette, meta);
    else drawContainFrame(ctx, t, palette, meta);
  }

  return {
    list: generators,
    render: renderAsset1,
    getSafeZone,
    drawBleedFrame,
    drawContainFrame,
    drawBoxedFrame,
  };
})();
