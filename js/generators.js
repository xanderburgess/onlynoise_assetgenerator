// 6 high-variation generative visual types for Asset 1.
// Each generator's init() pulls many parameters from the seed so REGEN produces
// wildly different outputs. draw(ctx, t, state, palette, frame) renders at time t in [0,1)
// over a 15s loop so animations loop cleanly.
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
    if (hex[0] !== '#') return hex;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  function sampleWf(wf, p) {
    if (!wf || wf.length === 0) return 0;
    const i = Math.floor(p * wf.length) % wf.length;
    return wf[i];
  }

  // ---------- 0. PHYLLO (Fibonacci sphere with parastichies, callouts) ----------
  function initPhyllo(seed) {
    const rng = mulberry32(seed);
    return {
      rng,
      N: irand(rng, 600, 1600),
      parastichy: pick(rng, [8, 13, 21, 34, 55]),
      dotStyle: pick(rng, ['circle', 'ring', 'square', 'dual']),
      sphereTilt: rand(rng, 0.2, 0.7),
      rotSpeed: rand(rng, 0.3, 1.2) * (rng() < 0.5 ? -1 : 1),
      polarBias: rng() < 0.5 ? 0 : rand(rng, 0.5, 1.5),
      hasGuides: rng() < 0.7,
      hasCallouts: rng() < 0.6,
      ringCount: rng() < 0.4 ? 0 : irand(rng, 3, 8),
    };
  }
  function drawPhyllo(ctx, t, st, pal, frame) {
    const { w, h, cx, cy } = frame;
    const r = Math.min(w, h) * 0.36;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    if (st.hasGuides) {
      ctx.strokeStyle = hexA(pal.fg, 0.4);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = hexA(pal.fg, 0.18);
      ctx.lineWidth = 0.5;
      for (let i = 0; i < st.ringCount; i++) {
        const rr = r * (0.2 + i / st.ringCount * 0.75);
        ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
      }
    }

    const phi = (1 + Math.sqrt(5)) / 2;
    const goldenAngle = Math.PI * 2 / (phi * phi);

    const yRot = t * Math.PI * 2 * st.rotSpeed;
    const xTilt = st.sphereTilt;
    const cosY = Math.cos(yRot), sinY = Math.sin(yRot);
    const cosX = Math.cos(xTilt), sinX = Math.sin(xTilt);

    const pts = new Array(st.N);
    for (let i = 0; i < st.N; i++) {
      const yNorm = 1 - 2 * (i + 0.5) / st.N;
      const yBiased = st.polarBias > 0
        ? Math.sign(yNorm) * Math.pow(Math.abs(yNorm), 1 + st.polarBias)
        : yNorm;
      const radAtY = Math.sqrt(Math.max(0, 1 - yBiased * yBiased));
      const a = i * goldenAngle;
      let x = Math.cos(a) * radAtY;
      let y = yBiased;
      let z = Math.sin(a) * radAtY;
      const x2 = x * cosY - z * sinY;
      const z2 = x * sinY + z * cosY;
      const y3 = y * cosX - z2 * sinX;
      const z3 = y * sinX + z2 * cosX;
      pts[i] = { x: x2, y: y3, z: z3, idx: i };
    }
    pts.sort((a, b) => a.z - b.z);

    const posByIdx = new Array(st.N);
    for (const p of pts) posByIdx[p.idx] = p;

    if (st.parastichy) {
      ctx.strokeStyle = hexA(pal.fg, 0.28);
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      for (let i = st.parastichy; i < st.N; i++) {
        const a = posByIdx[i - st.parastichy], b = posByIdx[i];
        if (a.z + b.z < -0.4) continue;
        ctx.moveTo(cx + a.x * r, cy + a.y * r);
        ctx.lineTo(cx + b.x * r, cy + b.y * r);
      }
      ctx.stroke();

      // highlighted parastichy (one chain)
      ctx.strokeStyle = hexA(pal.fg, 0.85);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      let started = false;
      for (let i = st.parastichy; i < st.N; i += st.parastichy) {
        const a = posByIdx[i - st.parastichy], b = posByIdx[i];
        if (a.z < -0.5) continue;
        if (!started) { ctx.moveTo(cx + a.x * r, cy + a.y * r); started = true; }
        ctx.lineTo(cx + b.x * r, cy + b.y * r);
      }
      ctx.stroke();
    }

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const depth = (p.z + 1) / 2;
      if (depth < 0.05) continue;
      const dotR = (0.7 + depth * 1.6);
      const op = (0.3 + depth * 0.7);
      const px = cx + p.x * r;
      const py = cy + p.y * r;
      ctx.fillStyle = hexA(pal.fg, Math.min(1, op));
      if (st.dotStyle === 'circle' || (st.dotStyle === 'dual' && i % 2 === 0)) {
        ctx.beginPath(); ctx.arc(px, py, dotR, 0, Math.PI * 2); ctx.fill();
      } else if (st.dotStyle === 'ring') {
        ctx.strokeStyle = hexA(pal.fg, op); ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.arc(px, py, dotR * 1.4, 0, Math.PI * 2); ctx.stroke();
      } else if (st.dotStyle === 'square') {
        ctx.fillRect(px - dotR, py - dotR, dotR * 2, dotR * 2);
      } else {
        ctx.strokeStyle = hexA(pal.fg, op); ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.arc(px, py, dotR * 1.3, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // nucleus
    ctx.fillStyle = pal.bg; ctx.strokeStyle = pal.fg; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.fg;
    ctx.beginPath(); ctx.arc(cx, cy, 2, 0, Math.PI * 2); ctx.fill();

    if (st.hasCallouts) {
      ctx.strokeStyle = hexA(pal.fg, 0.5); ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(cx + r + 12, cy); ctx.lineTo(cx + r + 56, cy); ctx.stroke();
      ctx.fillStyle = hexA(pal.fg, 0.85);
      ctx.font = '300 14px "Roboto Mono", monospace';
      ctx.fillText(`N=${st.N} φ${st.parastichy}`, cx + r + 64, cy + 5);
    }
  }

  // ---------- 1. LISSAJOUS (stacked 3D parametric figures) ----------
  function initLissajous(seed) {
    const rng = mulberry32(seed);
    return {
      rng,
      figureType: pick(rng, ['lissajous', 'polygon', 'rose', 'superellipse', 'epicycloid']),
      numLayers: irand(rng, 60, 180),
      separation: rand(rng, 0.06, 0.22),
      rotPerLayer: rand(rng, -0.2, 0.2),
      globalRot: rand(rng, 0, Math.PI * 2),
      lissA: irand(rng, 1, 6),
      lissB: irand(rng, 1, 6),
      lissPhase: rand(rng, 0, Math.PI * 2),
      polyVerts: irand(rng, 3, 11),
      roseN: irand(rng, 2, 8),
      roseD: irand(rng, 1, 4),
      seScale: rand(rng, 1.2, 6),
      epiK: irand(rng, 2, 8),
      epiR: rand(rng, 0.2, 0.6),
      breatheRate: rand(rng, 0.2, 1.0),
      dirMode: rng() < 0.5 ? 'oscillate' : 'continuous',
      hasAxis: rng() < 0.5,
    };
  }
  function drawParametricFigure(ctx, st, r) {
    ctx.beginPath();
    const samples = 220;
    if (st.figureType === 'lissajous') {
      for (let i = 0; i <= samples; i++) {
        const tt = i / samples * Math.PI * 2;
        const x = Math.sin(st.lissA * tt + st.lissPhase) * r;
        const y = Math.sin(st.lissB * tt) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    } else if (st.figureType === 'polygon') {
      for (let i = 0; i <= st.polyVerts; i++) {
        const a = i / st.polyVerts * Math.PI * 2;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    } else if (st.figureType === 'rose') {
      const k = st.roseN / st.roseD;
      const total = samples * st.roseD;
      for (let i = 0; i <= total; i++) {
        const tt = i / samples * Math.PI * 2;
        const rr = Math.cos(k * tt) * r;
        const x = Math.cos(tt) * rr, y = Math.sin(tt) * rr;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    } else if (st.figureType === 'superellipse') {
      const n = st.seScale;
      for (let i = 0; i <= samples; i++) {
        const tt = i / samples * Math.PI * 2;
        const ct = Math.cos(tt), s = Math.sin(tt);
        const x = Math.sign(ct) * Math.pow(Math.abs(ct), 2 / n) * r;
        const y = Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    } else { // epicycloid
      const Rr = r * st.epiR;
      for (let i = 0; i <= samples * 2; i++) {
        const tt = i / samples * Math.PI * 2;
        const x = (r - Rr) * Math.cos(tt) + Rr * Math.cos((r - Rr) / Rr * tt);
        const y = (r - Rr) * Math.sin(tt) - Rr * Math.sin((r - Rr) / Rr * tt);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }
  function drawLissajous(ctx, t, st, pal, frame) {
    const { w, h, cx, cy } = frame;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    const figureRadius = Math.min(w, h) * 0.28;
    const sep = figureRadius * st.separation;

    let phaseT;
    if (st.dirMode === 'oscillate') {
      phaseT = (Math.sin(t * Math.PI * 2) * 0.5 + 0.5) * st.numLayers * sep;
    } else {
      phaseT = (t * st.numLayers * sep) % (st.numLayers * sep);
    }

    const gRot = st.globalRot + t * Math.PI * 2 * 0.05;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(gRot);

    for (let i = st.numLayers - 1; i >= 0; i--) {
      const z = -sep * i + phaseT;
      const persp = 1 / (1 + Math.abs(z) * 0.0064);
      const fadePct = 0.6;
      const fadeStart = Math.floor(st.numLayers * fadePct);
      const op = i < fadeStart ? 1 : Math.max(0.05, 1 - (i - fadeStart) / (st.numLayers - fadeStart));
      const layerRot = i * st.rotPerLayer;
      ctx.save();
      ctx.scale(persp, persp);
      ctx.rotate(layerRot);
      const breathe = 1 + 0.04 * Math.sin(t * Math.PI * 2 * st.breatheRate + i * 0.1);
      ctx.strokeStyle = hexA(pal.fg, op * 0.85);
      ctx.lineWidth = 0.9;
      ctx.lineJoin = 'round';
      drawParametricFigure(ctx, st, figureRadius * breathe);
      ctx.restore();
    }
    ctx.restore();

    if (st.hasAxis) {
      ctx.strokeStyle = hexA(pal.fg, 0.15); ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(cx, 0); ctx.lineTo(cx, h);
      ctx.moveTo(0, cy); ctx.lineTo(w, cy);
      ctx.stroke();
    }
    ctx.fillStyle = hexA(pal.fg, 0.7);
    ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, Math.PI * 2); ctx.fill();
  }

  // ---------- 2. FLOW (Chladni / cymatic field — particles or contours) ----------
  function initFlow(seed) {
    const rng = mulberry32(seed);
    const modes = [];
    const modeCount = irand(rng, 3, 6);
    for (let i = 0; i < modeCount; i++) {
      modes.push({ n: irand(rng, 2, 8), m: irand(rng, 2, 8), sign: rng() < 0.5 ? 1 : -1 });
    }
    return {
      rng, modes,
      res: irand(rng, 80, 140),
      morphRate: rand(rng, 0.4, 1.4),
      dotMode: rng() < 0.45 ? 'particles' : 'contour',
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

    const size = Math.min(w, h) * 0.86;
    const half = size / 2;
    const x0 = cx - half, y0 = cy - half;

    if (st.hasFrame) {
      ctx.strokeStyle = hexA(pal.fg, 0.4); ctx.lineWidth = 1;
      ctx.strokeRect(x0, y0, size, size);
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

    // Mode is dictated explicitly by the FX toggle: 'noise' forces the
    // particle-stipple rendering, 'line' forces the smooth contour. The
    // initFlow random `st.dotMode` is no longer used to decide.
    if (mode === 'noise') {
      // Boosted visibility vs. the prior "sometimes appears" particles look:
      // ~2× particle count, ~1.6× dot size, near-full opacity, slightly
      // wider band so the contour reads as a thick noise stripe.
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
          ctx.fillRect(x0 + px * size, y0 + py * size, dotSize, dotSize);
        }
      }
    } else {
      const res = st.res;
      const cell = size / res;
      const field = new Float32Array((res + 1) * (res + 1));
      for (let j = 0; j <= res; j++) {
        for (let i = 0; i <= res; i++) {
          const px = i / res, py = j / res;
          field[j * (res + 1) + i] =
            Math.cos(n * Math.PI * px) * Math.cos(m * Math.PI * py)
          + sign * Math.cos(m * Math.PI * px) * Math.cos(n * Math.PI * py);
        }
      }
      ctx.strokeStyle = hexA(pal.fg, 0.85);
      ctx.lineWidth = st.lineWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const get = (i, j) => field[j * (res + 1) + i];
      for (let j = 0; j < res; j++) {
        for (let i = 0; i < res; i++) {
          const tl = get(i, j), tr = get(i + 1, j), br = get(i + 1, j + 1), bl = get(i, j + 1);
          const ex = [];
          if ((tl < 0) !== (tr < 0)) { const T = tl / (tl - tr); ex.push([i + T, j]); }
          if ((tr < 0) !== (br < 0)) { const T = tr / (tr - br); ex.push([i + 1, j + T]); }
          if ((bl < 0) !== (br < 0)) { const T = bl / (bl - br); ex.push([i + T, j + 1]); }
          if ((tl < 0) !== (bl < 0)) { const T = tl / (tl - bl); ex.push([i, j + T]); }
          if (ex.length === 2) {
            ctx.moveTo(x0 + ex[0][0] * cell, y0 + ex[0][1] * cell);
            ctx.lineTo(x0 + ex[1][0] * cell, y0 + ex[1][1] * cell);
          } else if (ex.length === 4) {
            ctx.moveTo(x0 + ex[0][0] * cell, y0 + ex[0][1] * cell);
            ctx.lineTo(x0 + ex[1][0] * cell, y0 + ex[1][1] * cell);
            ctx.moveTo(x0 + ex[2][0] * cell, y0 + ex[2][1] * cell);
            ctx.lineTo(x0 + ex[3][0] * cell, y0 + ex[3][1] * cell);
          }
        }
      }
      ctx.stroke();
    }

    if (st.hasLabel) {
      ctx.fillStyle = hexA(pal.fg, 0.55);
      ctx.font = '300 14px "Roboto Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`MODE n=${A.n}/${B.n}  m=${A.m}/${B.m}`, x0 + size - 8, y0 + 18);
      ctx.textAlign = 'left';
    }
  }

  // ---------- 3. TRUCHET (mixed tile grid) ----------
  function initTruchet(seed) {
    const rng = mulberry32(seed);
    const palette = ['arcs'];
    if (rng() < 0.85) palette.push('rings');
    if (rng() < 0.7)  palette.push('nested-sq');
    if (rng() < 0.5)  palette.push('diag');
    if (rng() < 0.5)  palette.push('half-disk');
    if (rng() < 0.4)  palette.push('diamond');
    if (rng() < 0.4)  palette.push('plus');
    const n = irand(rng, 8, 22);
    const cells = [];
    for (let i = 0; i < n * n; i++) {
      cells.push({
        type: pick(rng, palette),
        variant: irand(rng, 0, 3),
        rings: irand(rng, 2, 6),
        weight: rng() > 0.55,
      });
    }
    return { rng, n, cells, palette, pulseRate: rand(rng, 0.3, 0.9), hasMargin: rng() < 0.7, ringDensity: rand(rng, 2, 5) };
  }
  function drawTruchetCell(ctx, x, y, s, type, variant, rings, ringDensity) {
    const r = s / 2, cx = x + r, cy = y + r;
    if (type === 'arcs') {
      if (variant === 0) {
        ctx.moveTo(x, y + r); ctx.arc(x, y, r, Math.PI / 2, 0, true);
        ctx.moveTo(x + s, y + r); ctx.arc(x + s, y + s, r, -Math.PI / 2, Math.PI, true);
      } else if (variant === 1) {
        ctx.moveTo(x + r, y); ctx.arc(x + s, y, r, Math.PI, Math.PI / 2, true);
        ctx.moveTo(x + r, y + s); ctx.arc(x, y + s, r, 0, -Math.PI / 2, true);
      } else if (variant === 2) {
        ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI / 2, false);
        ctx.moveTo(x + s, y + r); ctx.arc(x + s, y + s, r, -Math.PI / 2, Math.PI, false);
      } else {
        ctx.moveTo(x, y + r); ctx.arc(x, y + s, r, -Math.PI / 2, 0, false);
        ctx.moveTo(x + r, y); ctx.arc(x + s, y, r, Math.PI, Math.PI / 2, true);
      }
    } else if (type === 'rings') {
      const corner = variant;
      const ax = corner === 0 || corner === 3 ? x : x + s;
      const ay = corner === 0 || corner === 1 ? y : y + s;
      const sa = [0, Math.PI / 2, Math.PI, -Math.PI / 2][corner];
      const ea = [Math.PI / 2, Math.PI, -Math.PI / 2, 0][corner];
      for (let i = 1; i <= rings; i++) {
        const rr = (i / rings) * s * 0.95;
        ctx.moveTo(ax + Math.cos(sa) * rr, ay + Math.sin(sa) * rr);
        ctx.arc(ax, ay, rr, sa, ea, false);
      }
    } else if (type === 'nested-sq') {
      for (let i = 1; i <= rings; i++) {
        const ss = (i / rings) * s * 0.85;
        ctx.moveTo(cx - ss / 2, cy - ss / 2);
        ctx.lineTo(cx + ss / 2, cy - ss / 2);
        ctx.lineTo(cx + ss / 2, cy + ss / 2);
        ctx.lineTo(cx - ss / 2, cy + ss / 2);
        ctx.lineTo(cx - ss / 2, cy - ss / 2);
      }
    } else if (type === 'diag') {
      const lines = Math.max(2, Math.floor(ringDensity));
      if (variant % 2 === 0) {
        for (let i = 0; i <= lines; i++) {
          const tt = i / lines;
          ctx.moveTo(x, y + tt * s); ctx.lineTo(x + (1 - tt) * s, y + s);
        }
      } else {
        for (let i = 0; i <= lines; i++) {
          const tt = i / lines;
          ctx.moveTo(x + tt * s, y); ctx.lineTo(x + s, y + (1 - tt) * s);
        }
      }
    } else if (type === 'half-disk') {
      const sa = [Math.PI, -Math.PI / 2, 0, Math.PI / 2][variant];
      const ea = [0, Math.PI / 2, Math.PI, -Math.PI / 2][variant];
      ctx.moveTo(cx + Math.cos(sa) * r, cy + Math.sin(sa) * r);
      ctx.arc(cx, cy, r, sa, ea, false);
    } else if (type === 'diamond') {
      for (let i = 1; i <= rings; i++) {
        const ss = (i / rings) * s * 0.85;
        ctx.moveTo(cx, cy - ss / 2);
        ctx.lineTo(cx + ss / 2, cy);
        ctx.lineTo(cx, cy + ss / 2);
        ctx.lineTo(cx - ss / 2, cy);
        ctx.lineTo(cx, cy - ss / 2);
      }
    } else if (type === 'plus') {
      ctx.moveTo(cx, y); ctx.lineTo(cx, y + s);
      ctx.moveTo(x, cy); ctx.lineTo(x + s, cy);
      if (variant > 1) {
        ctx.moveTo(cx + r * 0.4, cy);
        ctx.arc(cx, cy, r * 0.4, 0, Math.PI * 2);
      }
    }
  }
  function drawTruchet(ctx, t, st, pal, frame) {
    const { w, h, cx, cy } = frame;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    const size = Math.min(w, h) * 0.86;
    const half = size / 2;
    const x0 = cx - half, y0 = cy - half;
    const ts = size / st.n;

    if (st.hasMargin) {
      ctx.strokeStyle = hexA(pal.fg, 0.5); ctx.lineWidth = 1;
      ctx.strokeRect(x0, y0, size, size);
    }
    const pulseT = (t * st.pulseRate * 8) % 2;

    for (const heavy of [false, true]) {
      ctx.beginPath();
      for (let row = 0; row < st.n; row++) {
        for (let col = 0; col < st.n; col++) {
          const cell = st.cells[row * st.n + col];
          if (cell.weight !== heavy) continue;
          const tx = x0 + col * ts;
          const ty = y0 + row * ts;
          const dx = (col + 0.5) / st.n - 0.5;
          const dy = (row + 0.5) / st.n - 0.5;
          const dist = Math.sqrt(dx * dx + dy * dy) * 2;
          const flipPhase = (pulseT + dist * 1.2) % 2;
          const flipNow = flipPhase < 0.18 ? 1 : 0;
          const variant = (cell.variant + flipNow) % 4;
          drawTruchetCell(ctx, tx, ty, ts, cell.type, variant, cell.rings, st.ringDensity);
        }
      }
      ctx.strokeStyle = heavy ? hexA(pal.fg, 0.95) : hexA(pal.fg, 0.4);
      ctx.lineWidth = heavy ? 1.4 : 0.6;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  // ---------- 4. ORB (3D wireframe sphere with much more variation) ----------
  function initOrb(seed) {
    const rng = mulberry32(seed);
    const orbits = [];
    const count = irand(rng, 8, 18);
    for (let i = 0; i < count; i++) {
      orbits.push({
        tilt: rand(rng, 0, Math.PI),
        roll: rand(rng, 0, Math.PI),
        squash: rand(rng, 0.3, 1),
      });
    }
    return {
      rng, orbits,
      labelTop: irand(rng, 50, 250),
      labelMid: irand(rng, 50, 200),
      labelBot: irand(rng, 50, 250),
      angleHL: rand(rng, 0, Math.PI * 2),
      degree: irand(rng, 12, 88),
      hasGrid: rng() < 0.6,
      hasHighlight: rng() < 0.85,
      spinDir: rng() < 0.5 ? 1 : -1,
    };
  }
  function drawOrb(ctx, t, st, pal, frame) {
    const { w, h, cx, cy } = frame;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);
    const R = Math.min(w, h) * 0.32;
    const rot = t * Math.PI * 2 * st.spinDir;

    if (st.hasGrid) {
      ctx.strokeStyle = hexA(pal.fg, 0.18); ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - R, cy - R); ctx.lineTo(w * 0.92, cy - R);
      ctx.moveTo(cx - R, cy);     ctx.lineTo(w * 0.92, cy);
      ctx.moveTo(cx - R, cy + R); ctx.lineTo(w * 0.92, cy + R);
      ctx.stroke();
    }

    ctx.strokeStyle = pal.fg;
    ctx.lineWidth = 1.4;
    for (const o of st.orbits) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(o.roll + rot * 0.5);
      ctx.beginPath();
      const segs = 220;
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const x3 = Math.cos(a) * R;
        const y3 = Math.sin(a) * R * o.squash;
        const ct2 = Math.cos(o.tilt + rot * 0.2);
        if (s === 0) ctx.moveTo(x3, y3 * ct2); else ctx.lineTo(x3, y3 * ct2);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (st.hasHighlight) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(st.angleHL + rot * 1.6);
      ctx.strokeStyle = pal.fg;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      const segs = 240;
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const x3 = Math.cos(a) * R;
        const y3 = Math.sin(a) * R * 0.32;
        if (s === 0) ctx.moveTo(x3, y3); else ctx.lineTo(x3, y3);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = pal.bg;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.18, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = pal.fg; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.18, 0, Math.PI * 2); ctx.stroke();

    ctx.fillStyle = pal.fg;
    ctx.font = '300 22px "Roboto Mono", monospace';
    ctx.fillText(`${st.labelTop}kj`, cx + R + 30, cy - R + 6);
    ctx.fillText(`${st.labelMid}kj`, cx + R + 30, cy + 6);
    ctx.fillText(`${st.labelBot}kj`, cx + R + 30, cy + R + 6);
    ctx.fillText(`${st.degree}°`, cx + R + 30, cy - R * 0.4);
  }

  // ---------- 5. VECTOR (3D constellation with wide variation) ----------
  function initVector(seed) {
    const rng = mulberry32(seed);
    const N = irand(rng, 60, 140);
    const points = [];
    for (let i = 0; i < N; i++) {
      points.push({
        x: rand(rng, -1, 1),
        y: rand(rng, -1, 1),
        z: rand(rng, -1, 1),
        kind: rng() < 0.18 ? 'arrow' : (rng() < 0.4 ? 'x' : 'dot'),
        label: rng() < 0.22 ? `${irand(rng, 100, 9999)}` : null,
      });
    }
    const edges = [];
    const edgeCount = irand(rng, 30, 100);
    for (let i = 0; i < edgeCount; i++) {
      edges.push([irand(rng, 0, N - 1), irand(rng, 0, N - 1)]);
    }
    return { rng, points, edges, hasArc: rng() < 0.7, spinSpeed: rand(rng, 0.5, 1.5) };
  }
  function drawVector(ctx, t, st, pal, frame) {
    const { w, h, cx, cy } = frame;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);
    const ang = t * Math.PI * 2 * st.spinSpeed;
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    const focal = 1.6;
    const scale = Math.min(w, h) * 0.42;

    function project(p) {
      const x = p.x * cosA - p.z * sinA;
      const z = p.x * sinA + p.z * cosA;
      const persp = focal / (focal - z);
      return { sx: cx + x * scale * persp, sy: cy + p.y * scale * persp, depth: z };
    }
    const pts = st.points.map(project);

    ctx.strokeStyle = hexA(pal.fg, 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [a, b] of st.edges) {
      ctx.moveTo(pts[a].sx, pts[a].sy);
      ctx.lineTo(pts[b].sx, pts[b].sy);
    }
    ctx.stroke();

    ctx.fillStyle = pal.fg;
    ctx.strokeStyle = pal.fg;
    ctx.font = '300 12px "Roboto Mono", monospace';
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const k = st.points[i].kind;
      if (k === 'dot') {
        ctx.beginPath(); ctx.arc(p.sx, p.sy, 3, 0, Math.PI * 2); ctx.fill();
      } else if (k === 'x') {
        ctx.beginPath();
        ctx.moveTo(p.sx - 6, p.sy - 6); ctx.lineTo(p.sx + 6, p.sy + 6);
        ctx.moveTo(p.sx + 6, p.sy - 6); ctx.lineTo(p.sx - 6, p.sy + 6);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(p.sx, p.sy - 9);
        ctx.lineTo(p.sx - 6, p.sy + 5);
        ctx.lineTo(p.sx + 6, p.sy + 5);
        ctx.closePath(); ctx.fill();
      }
      if (st.points[i].label) ctx.fillText(st.points[i].label, p.sx + 9, p.sy - 9);
    }

    if (st.hasArc) {
      ctx.strokeStyle = pal.fg;
      ctx.lineWidth = 1;
      const ax = w * 0.16, ay = h * 0.10;
      for (let i = 0; i < 8; i++) {
        ctx.beginPath();
        ctx.arc(ax, ay, 32 + i * 9, Math.PI * 0.25, Math.PI * 0.75);
        ctx.stroke();
      }
    }
  }

  const generators = [
    { name: 'PHYLLO',    init: initPhyllo,    draw: drawPhyllo },
    { name: 'LISSAJOUS', init: initLissajous, draw: drawLissajous },
    { name: 'FLOW',      init: initFlow,      draw: drawFlow },
    { name: 'TRUCHET',   init: initTruchet,   draw: drawTruchet },
    { name: 'ORB',       init: initOrb,       draw: drawOrb },
    { name: 'VECTOR',    init: initVector,    draw: drawVector },
  ];

  // ---------- Safe zone helpers ----------
  // Canvas is 1080×1920; chrome safe zone has 100 L/R and 365 T/B padding → 880×1190.
  function getSafeZone(w, h) {
    const padX = 100, padY = 365;
    return { x: padX, y: padY, w: w - padX * 2, h: h - padY * 2 };
  }

  function pad2(n) { return String(Math.max(0, Math.min(99, n | 0))).padStart(2, '0'); }

  // ---------- BLEED FRAME (matches Figma 10001-8190 within new safe zone) ----------
  // Brackets at the safe-zone corners (the safe zone IS the inset).
  // Text block sits 40px inside the safe-zone top-left.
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

    // corner brackets
    ctx.beginPath();
    ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0);
    ctx.moveTo(x1 - arm, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + arm);
    ctx.moveTo(x0, y1 - arm); ctx.lineTo(x0, y1); ctx.lineTo(x0 + arm, y1);
    ctx.moveTo(x1 - arm, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - arm);
    ctx.stroke();

    // side ticks at vertical mid (60px tall)
    const midY = (y0 + y1) / 2;
    ctx.beginPath();
    ctx.moveTo(x0, midY - 30); ctx.lineTo(x0, midY + 30);
    ctx.moveTo(x1, midY - 30); ctx.lineTo(x1, midY + 30);
    ctx.stroke();

    // text block: starts 40px inside the safe-zone top-left
    const tx = sz.x + 40;
    const ty = sz.y + 40;
    const colW = 328, colGap = 24;

    // Column 1: ARTIST + CATALOG NO/RELEASE DATE
    ctx.font = '500 14px "Roboto Mono", monospace';
    ctx.fillText(meta.artist.toUpperCase(), tx, ty);

    const labelLineH = 18;
    const labelY1 = ty + 24 + 14;          // 14 = approx font height baseline offset; 24 = vertical gap
    const labelY2 = labelY1 + labelLineH + 6;
    ctx.font = '300 14px "Roboto Mono", monospace';
    ctx.fillText('CATALOG NO:', tx, labelY1);
    ctx.fillText(meta.release, tx + 168, labelY1);
    ctx.fillText('RELEASE DATE:', tx, labelY2);
    ctx.fillText(meta.releaseDate || '--.--.--', tx + 168, labelY2);

    // Column 2: TITLE + TRACK 01/TIME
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

  // ---------- CONTAIN FRAME (matches Figma 10001-7973) ----------
  // Outer frame, 6×6 grid, side ticks, "00" top-left, dotted left guide,
  // and a vertical/rotated text column on the right with two groups (40px gap inside, 24px between).
  function drawContainFrame(ctx, t, palette, meta) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const sz = getSafeZone(w, h);
    ctx.save();
    ctx.strokeStyle = palette.fg;
    ctx.fillStyle = palette.fg;

    // Outer rect IS the safe zone in the new layout
    const x = sz.x, y = sz.y;
    const innerW = sz.w, innerH = sz.h;

    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, innerW, innerH);

    // grid (faint)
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

    // side ticks
    ctx.lineWidth = 1.5;
    const midY = y + innerH / 2;
    const tickLen = 16;
    ctx.beginPath();
    ctx.moveTo(x - tickLen, midY); ctx.lineTo(x, midY);
    ctx.moveTo(x + innerW, midY); ctx.lineTo(x + innerW + tickLen, midY);
    ctx.stroke();

    // small "00" top-left
    ctx.font = '500 12px "Roboto Mono", monospace';
    ctx.fillText('00', x + 10, y + 18);

    // dotted left guide
    ctx.save();
    ctx.setLineDash([2, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + (innerW / cols), y + 6);
    ctx.lineTo(x + (innerW / cols), y + innerH - 6);
    ctx.stroke();
    ctx.restore();

    // RIGHT-SIDE rotated metadata column
    // Two groups, each a "card": heading + label/value rows
    // Group 1: ARTIST / CATALOG NO / RELEASE DATE
    // Group 2: TITLE / TRACK 01 / TIME
    // Each group rotated 90° — text reads top-to-bottom on the right edge.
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

  // Renders a single rotated group of text starting at canvas position (px, py).
  // Items flow downward in canvas terms (i.e. left-to-right in rotated text terms).
  function drawContainGroup(ctx, px, py, palette, items) {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = palette.fg;

    // For each item, advance y (in rotated frame) by appropriate height.
    let yCur = 0;
    for (const item of items) {
      if (item.type === 'heading') {
        ctx.font = '500 14px "Roboto Mono", monospace';
        ctx.fillText(item.text, yCur, 14);
        yCur += 14 + 24;     // heading + 24 gap
      } else if (item.type === 'kv') {
        ctx.font = '300 14px "Roboto Mono", monospace';
        ctx.fillText(item.label, yCur, 14);
        ctx.fillText(item.value, yCur, 14 + 18);
        yCur += 14 + 18 + 6;  // two lines + 6 gap
      }
    }
    ctx.restore();
  }

  // ---------- BOXED FRAME (matches Figma 10040-70) ----------
  // Dotted register-grid: vertical dotted lines at safe-zone L/R, horizontal
  // dotted lines at safe-zone top/bottom, plus a header strip line and a
  // footer-tick line aligned with the small "01"/"00" corner labels. A
  // 4-line metadata block sits 40px inside the safe-zone top-left.
  function drawBoxedFrame(ctx, t, palette, meta) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const sz = getSafeZone(w, h);
    ctx.save();
    ctx.strokeStyle = palette.fg;
    ctx.fillStyle = palette.fg;

    const x0 = sz.x, y0 = sz.y;
    const x1 = sz.x + sz.w, y1 = sz.y + sz.h;

    ctx.save();
    ctx.setLineDash([2, 4]);
    ctx.lineWidth = 1;
    // header strip ~190px from top
    ctx.beginPath(); ctx.moveTo(0, 190); ctx.lineTo(w, 190); ctx.stroke();
    // safe-zone top
    ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(w, y0); ctx.stroke();
    // safe-zone bottom
    ctx.beginPath(); ctx.moveTo(0, y1); ctx.lineTo(w, y1); ctx.stroke();
    // footer strip ~190px from bottom
    ctx.beginPath(); ctx.moveTo(0, h - 190); ctx.lineTo(w, h - 190); ctx.stroke();
    // verticals at safe-zone L/R
    ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x1, 0); ctx.lineTo(x1, h); ctx.stroke();
    ctx.restore();

    // Small corner labels — "01" outside-bottom-left of safe zone, "00" outside-bottom-right
    ctx.font = '400 9.4px "Roboto Mono", monospace';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('01', x0 - 32, y1 + 14);
    ctx.fillText('00', x1 + 12, y1 + 14);

    // Metadata text block — 40px inside safe-zone top-left, two columns
    const tx = x0 + 40;
    const ty = y0 + 40 + 14; // baseline of first row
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
  // Visual layer is rendered to an offscreen canvas at full size, then drawn onto
  // the main canvas with optional zoom. Frame chrome is drawn unscaled.
  // In CONTAIN mode, the visual is clipped to the inner frame.
  function renderAsset1(ctx, t, gen, state, palette, frameMode, meta, zoom, fxMode) {
    const w = ctx.canvas.width, h = ctx.canvas.height;
    const z = zoom || 1;
    const sz = getSafeZone(w, h);

    // visual offscreen
    const off = document.createElement('canvas');
    off.width = w; off.height = h;
    const octx = off.getContext('2d');
    const frame = {
      w, h, cx: w / 2, cy: h / 2,
      maxR: Math.min(w, h) * 0.5,
      waveform: meta.waveform,
    };
    gen.draw(octx, t, state, palette, frame, fxMode || 'line');

    // base bg
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, w, h);

    // visual layer (zoomed, clipped if contain)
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

    // chrome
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
