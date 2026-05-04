// Main controller: wires UI, manages state, drives previews and exports.
(function () {
  const Audio = window.OnlyNoiseAudio;
  const Generators = window.OnlyNoiseGenerators;
  const Analyser = window.OnlyNoiseAnalyser;
  const Assets = window.OnlyNoiseAssets;
  const Video = window.OnlyNoiseVideo;
  const Recorder = window.OnlyNoiseRecorder;

  // Version label sourced from this script's cache-bust query (?v=NN).
  const versionEl = document.getElementById('appVersion');
  if (versionEl) {
    const v = (document.currentScript && document.currentScript.src.match(/\?v=(\d+)/)) ||
              [...document.querySelectorAll('script[src]')].map(s => s.src.match(/\?v=(\d+)/)).find(Boolean);
    if (v) versionEl.textContent = `v0.${v[1]}`;
  }

  // Colorways
  const COLORWAYS = [
    { name: 'BLACK',  bg: '#000000', fg: '#ffffff', dim: 'rgba(255,255,255,0.18)' },
    { name: 'WHITE',  bg: '#EBEBED', fg: '#000000', dim: 'rgba(0,0,0,0.18)' },
    { name: 'BLUE',   bg: '#0000ff', fg: '#ffffff', dim: 'rgba(255,255,255,0.22)' },
    { name: 'ORANGE', bg: '#ff2b00', fg: '#000000', dim: 'rgba(0,0,0,0.22)' },
    { name: 'ARTBLUR', bg: '#000000', fg: '#ffffff', dim: 'rgba(255,255,255,0.18)', bgImage: true },
  ];

  const state = {
    artist: 'Artist',
    title: 'Untitled',
    release: 1,
    audio: null,        // { duration, sampleRate, bitrate, bpm, waveform }
    artwork: null,      // HTMLImageElement
    cw: 0,              // colorway index
    // asset 1
    genIndex: 0,
    songSeed: 0xC0DEA1 ^ 0x517E,  // derived from uploaded audio fingerprint
    seed: Math.floor(Math.random() * 1e9),
    frameMode: 'bleed',
    fxMode: 'line',  // 'line' or 'noise'
    zoom: 1.0,
    asciiSpacing: 15,
    asciiThreshold: 0.04,
    asciiMode: 'flow',      // 'flow' | 'pulse'
    asciiCharset: 'circles',
    vectorDensity: 0.5,        // 0..1
    vectorRandomness: 0.6,     // 0 = clean polyhedron, 1 = chaotic point cloud
    // asset 2
    rings: 43,
    speed: 0,
    drift: 2,
    scatter: 2,
    gapsPerRing: 0,
    // asset 4
    sleeveScale: 100,
    cornerRadius: 4,
    bevelSize: 2,
    bevelBlur: 1,
    bevelHi: 25,
    bevelLo: 20,
    shadowOp: 15,
    // audio trim selection
    snippetStart: 0,        // seconds
    snippetDuration: 15,    // seconds, 15..20
    // asset 5 (analyser)
    seed5: Math.floor(Math.random() * 1e9),
    layout5: 'strips',   // strips | wire | ascii | twins
    style5: 'block',     // block | ascii | dots
    density5: 1.8,       // grid density multiplier (0.6..1.8)
    // asset 6 (video)
    video: null,            // { video: HTMLVideoElement, url, duration }
    videoStart: 0,          // seconds within the source video
    videoType: 'overlay',   // 'overlay' | 'ascii'
    videoFrameOverlay: 'boxed',
    videoFrameAscii: 'boxed',
    videoStyle: 'block',    // ascii: block | ascii | dots
    videoSize: 14,          // ascii cell size px
    videoGrid: 100,         // ascii grid % (60..180)
    videoSpacing: 0,        // ascii extra spacing px
    // release date — editable, defaults to today (DD.MM.YY).
    releaseDate: '',
    // active tab
    activeTab: 1, // 1=STICKER, 2=ARTWORK, 3=SPINNER, 4=CODEART, 5=ANALYSIS, 6=VIDEO
  };

  // Tab index → renderer
  const TAB_RENDERERS = {
    1: () => renderAsset3Preview(),
    2: () => renderAsset4Preview(),
    3: () => renderAsset2Preview(),
    4: () => renderAsset1Preview(),
    5: () => renderAsset5Preview(),
    6: () => renderAsset6Preview(),
  };

  // Load brand SVGs for the sticker (asynchronously kicks off; render falls back until ready)
  if (window.OnlyNoiseSVG) {
    window.OnlyNoiseSVG.loadAll()
      .then(() => renderActive())
      .catch((e) => console.warn('SVG load failed', e));
  }

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const statusEl = $('status');
  const setStatus = (msg, kind) => {
    statusEl.textContent = msg;
    statusEl.className = 'status' + (kind ? ' ' + kind : '');
  };

  // Inputs: meta
  $('artistInput').addEventListener('input', (e) => { state.artist = e.target.value || 'Artist'; renderActive(); });
  $('titleInput').addEventListener('input', (e) => { state.title = e.target.value || 'Untitled'; renderActive(); });
  function updateReleaseState() {
    const n = parseInt($('releaseInput').value || '0', 10);
    state.release = Math.max(0, Math.min(999, n));
  }
  $('releaseInput').addEventListener('input', () => { updateReleaseState(); renderActive(); });
  updateReleaseState();

  // Release date — three DD/MM/YY cells, default to today, joined into
  // state.releaseDate so every frame (BLEED / CONTAIN / BOXED) picks it up.
  (function initReleaseDate() {
    const dd = $('releaseDateDD'), mm = $('releaseDateMM'), yy = $('releaseDateYY');
    if (!dd || !mm || !yy) return;
    const todayParts = todayDDMMYY().split('.');
    dd.value = todayParts[0] || '';
    mm.value = todayParts[1] || '';
    yy.value = todayParts[2] || '';
    state.releaseDate = `${dd.value}.${mm.value}.${yy.value}`;
    const cells = [dd, mm, yy];
    cells.forEach((cell, i) => {
      cell.addEventListener('input', () => {
        // Strip non-digits but keep the input editable.
        const cleaned = cell.value.replace(/[^0-9]/g, '').slice(0, 2);
        if (cleaned !== cell.value) cell.value = cleaned;
        state.releaseDate = `${dd.value}.${mm.value}.${yy.value}`;
        if (cell.value.length === 2 && i < cells.length - 1) cells[i + 1].focus();
        renderActive();
      });
      cell.addEventListener('focus', (e) => e.target.select());
    });
  })();

  // Audio upload
  async function handleAudioFile(file) {
    if (!file) return;
    $('audioLabel').textContent = file.name;
    setStatus('ANALYZING AUDIO...', 'busy');
    try {
      const result = await Audio.analyzeFile(file);
      state.audio = result;
      state.songSeed = computeSongSeed(result);
      rebuildAsset1State();
      $('metaLength').value = Audio.formatLength(result.duration);
      $('metaBitrate').value = `${result.bitrate} kbps`;
      $('metaSample').value = `${(result.sampleRate / 1000).toFixed(1)} kHz`;
      $('metaBpm').value = result.bpm ? String(result.bpm) : '---';
      // Auto-fill ARTIST / TITLE from ID3 tags only when those fields are
      // empty — preserves anything the user has already typed.
      const tags = result.tags || {};
      const artistEl = $('artistInput');
      const titleEl = $('titleInput');
      if (tags.artist && !artistEl.value.trim()) {
        artistEl.value = tags.artist;
        state.artist = tags.artist;
      }
      if (tags.title && !titleEl.value.trim()) {
        titleEl.value = tags.title;
        state.title = tags.title;
      }
      // Auto-pick a sensible default snippet on load:
      //   • length = 8 bars at the detected BPM (clamped to 10..30s),
      //     falling back to 15s if BPM is unknown
      //   • start = the first sustained-loud section ("drop") of the track
      // The user can still drag/nudge/edit the length to override these.
      const bpm = result.bpm || 0;
      const eightBarSec = bpm > 0 ? (8 * 4 * 60) / bpm : 15;
      let dur = Math.max(10, Math.min(30, eightBarSec));
      if (result.duration < dur) dur = Math.max(1, result.duration);
      const dropStart = window.OnlyNoiseAudio.detectDrop(result.audioBuffer);
      const maxStart = Math.max(0, result.duration - dur);
      state.snippetStart = Math.max(0, Math.min(maxStart, dropStart));
      state.snippetDuration = dur;
      showTrimPicker();
      setStatus('AUDIO LOADED', 'ok');
      renderActive();
    } catch (err) {
      console.error(err);
      setStatus('AUDIO ERROR', '');
    }
  }
  $('audioInput').addEventListener('change', (e) => {
    handleAudioFile(e.target.files && e.target.files[0]);
  });

  // Manual edits to audio stats — initialise a partial state.audio if needed
  // so the user can override (or pre-set) BPM, duration, etc. without having
  // an MP3 loaded.
  function ensureAudio() {
    if (!state.audio) state.audio = { duration: 0, bitrate: 0, sampleRate: 0, bpm: 0, waveform: null };
    return state.audio;
  }
  $('metaLength').addEventListener('change', (e) => {
    const a = ensureAudio();
    const m = String(e.target.value).trim().match(/^(\d+):(\d{1,2})$/);
    if (m) {
      a.duration = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
      e.target.value = Audio.formatLength(a.duration);
    } else {
      e.target.value = a.duration ? Audio.formatLength(a.duration) : '--:--';
    }
    renderActive();
  });
  $('metaBitrate').addEventListener('change', (e) => {
    const a = ensureAudio();
    const n = parseInt(String(e.target.value).replace(/[^0-9]/g, ''), 10);
    if (!isNaN(n) && n > 0) {
      a.bitrate = n;
      e.target.value = `${n} kbps`;
    } else {
      e.target.value = a.bitrate ? `${a.bitrate} kbps` : '--- kbps';
    }
    renderActive();
  });
  $('metaSample').addEventListener('change', (e) => {
    const a = ensureAudio();
    const n = parseFloat(String(e.target.value).replace(/[^0-9.]/g, ''));
    if (!isNaN(n) && n > 0) {
      // Heuristic: values <1000 are kHz, >=1000 are Hz
      a.sampleRate = n < 1000 ? Math.round(n * 1000) : Math.round(n);
      e.target.value = `${(a.sampleRate / 1000).toFixed(1)} kHz`;
    } else {
      e.target.value = a.sampleRate ? `${(a.sampleRate / 1000).toFixed(1)} kHz` : '-- kHz';
    }
    renderActive();
  });
  $('metaBpm').addEventListener('change', (e) => {
    const a = ensureAudio();
    const n = parseInt(String(e.target.value).replace(/[^0-9]/g, ''), 10);
    if (!isNaN(n) && n > 0) {
      a.bpm = n;
      e.target.value = String(n);
    } else {
      e.target.value = a.bpm ? String(a.bpm) : '---';
    }
    renderActive();
  });

  // Artwork upload
  function handleArtworkFile(file) {
    if (!file) return;
    $('artworkLabel').textContent = file.name;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      state.artwork = img;
      $('artworkThumb').style.backgroundImage = `url(${url})`;
      $('artworkThumb').classList.remove('empty');
      updateArtBlurSwatch(img);
      refreshPreviewClickable();
      renderActive();
    };
    img.src = url;
  }
  $('artworkInput').addEventListener('change', (e) => {
    handleArtworkFile(e.target.files && e.target.files[0]);
  });
  $('artworkThumb').classList.add('empty');

  // Refresh the ARTBLUR colorway swatch to a real blurred sample of the
  // uploaded artwork (instead of the default rainbow gradient).
  function updateArtBlurSwatch(img) {
    const swatch = document.querySelector('.cw[data-cw="4"]');
    if (!swatch) return;
    const c = document.createElement('canvas');
    c.width = 48; c.height = 48;
    const cx = c.getContext('2d');
    // Cover-fit then blur — reads as a soft color sample of the artwork.
    cx.filter = 'blur(8px)';
    const ir = img.width / img.height;
    let dw, dh, dx, dy;
    if (ir > 1) { dh = 48; dw = 48 * ir; dx = -(dw - 48) / 2; dy = 0; }
    else        { dw = 48; dh = 48 / ir; dx = 0; dy = -(dh - 48) / 2; }
    cx.drawImage(img, dx - 6, dy - 6, dw + 12, dh + 12);
    cx.filter = 'none';
    cx.fillStyle = 'rgba(0,0,0,0.35)';
    cx.fillRect(0, 0, 48, 48);
    swatch.style.setProperty('--swatch', `url(${c.toDataURL()}) center / cover no-repeat`);
  }

  // ---------- Drag & drop ----------
  // Route by file type: image/* → artwork, audio/* → audio.
  function routeDroppedFile(file) {
    if (!file) return;
    if (file.type.startsWith('image/')) handleArtworkFile(file);
    else if (file.type.startsWith('audio/') || /\.mp3$/i.test(file.name)) handleAudioFile(file);
    else if (file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name)) handleVideoFile(file);
  }

  function attachDropTarget(el, opts) {
    opts = opts || {};
    let depth = 0;
    el.addEventListener('dragenter', (e) => {
      e.preventDefault(); e.stopPropagation();
      depth++;
      el.classList.add('dragover');
    });
    el.addEventListener('dragover', (e) => {
      e.preventDefault(); e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
    });
    el.addEventListener('dragleave', (e) => {
      e.preventDefault(); e.stopPropagation();
      depth = Math.max(0, depth - 1);
      if (depth === 0) el.classList.remove('dragover');
    });
    el.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation();
      depth = 0;
      el.classList.remove('dragover');
      const files = (e.dataTransfer && e.dataTransfer.files) || [];
      for (const f of files) {
        if (opts.handler) opts.handler(f);
        else routeDroppedFile(f);
      }
    });
  }

  // Per-control drop targets — strict file type per zone.
  document.querySelectorAll('label.file-drop').forEach((label) => {
    const input = label.querySelector('input[type="file"]');
    if (!input) return;
    attachDropTarget(label, {
      handler: (f) => {
        if (input.id === 'audioInput') handleAudioFile(f);
        else if (input.id === 'artworkInput') handleArtworkFile(f);
        else if (input.id === 'videoInput') handleVideoFile(f);
      },
    });
  });

  // Whole sidebars accept drops too — auto-route by file type.
  document.querySelectorAll('.sidebar').forEach((side) => attachDropTarget(side));

  // Preview-wrap: click to open artwork picker when no artwork is loaded;
  // accept dropped files (artwork or audio) on any preview tab.
  document.querySelectorAll('.preview-wrap').forEach((wrap) => {
    attachDropTarget(wrap);
    wrap.addEventListener('click', (e) => {
      // Only trigger when no artwork is loaded — otherwise canvas is just a preview
      if (!state.artwork) {
        $('artworkInput').click();
      }
    });
  });

  // Toggle a "clickable" cursor hint on preview-wraps based on artwork presence.
  function refreshPreviewClickable() {
    document.querySelectorAll('.preview-wrap').forEach((w) => {
      w.classList.toggle('clickable', !state.artwork);
    });
  }
  refreshPreviewClickable();

  // Colorways
  document.querySelectorAll('.cw').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cw').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.cw = parseInt(btn.dataset.cw, 10);
      renderActive();
    });
  });
  document.querySelector('.cw[data-cw="0"]').classList.add('active');

  // Tabs
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      const idx = parseInt(tab.dataset.tab, 10);
      state.activeTab = idx;
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.classList.toggle('active', parseInt(p.dataset.panel, 10) === idx);
      });
      document.querySelectorAll('.ctrl-panel').forEach((p) => {
        p.classList.toggle('active', parseInt(p.dataset.ctrl, 10) === idx);
      });
      // Auto-play (muted) while on the video tab; pause everywhere else so
      // the element doesn't tick in the background.
      if (idx === 6) playVideoForPreview();
      else pauseVideoPreview();
      renderActive();
    });
  });

  // Asset 1 controls
  function updateTypeSubVisibility() {
    document.querySelectorAll('.ctrl-panel[data-ctrl="4"] .type-sub').forEach((el) => {
      el.classList.toggle('active', String(state.genIndex) === el.dataset.type);
    });
  }
  if ($('genSelect')) {
    $('genSelect').addEventListener('change', (e) => {
      state.genIndex = parseInt(e.target.value, 10) || 0;
      rebuildAsset1State();
      updateTypeSubVisibility();
      renderActive();
    });
  }
  updateTypeSubVisibility();
  document.querySelectorAll('#framePills .pill').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#framePills .pill').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.frameMode = b.dataset.frame;
      renderActive();
    });
  });
  document.querySelectorAll('#fxPills .pill').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#fxPills .pill').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.fxMode = b.dataset.fx;
      renderActive();
    });
  });
  $('regenBtn').addEventListener('click', () => {
    state.seed = Math.floor(Math.random() * 1e9);
    rebuildAsset1State();
    renderActive();
  });
  $('zoomSlider').addEventListener('input', (e) => {
    state.zoom = parseInt(e.target.value, 10) / 100;
    $('zoomVal').textContent = `${e.target.value}%`;
  });
  // ASCII-specific
  if ($('asciiSpacing')) {
    $('asciiSpacing').addEventListener('input', (e) => {
      state.asciiSpacing = parseInt(e.target.value, 10);
      $('asciiSpacingVal').textContent = `${state.asciiSpacing}px`;
    });
  }
  if ($('asciiThreshold')) {
    $('asciiThreshold').addEventListener('input', (e) => {
      const pct = parseInt(e.target.value, 10);
      state.asciiThreshold = pct / 100;
      $('asciiThresholdVal').textContent = `${pct}%`;
    });
  }
  if ($('asciiCharset')) {
    $('asciiCharset').addEventListener('change', (e) => {
      state.asciiCharset = e.target.value;
    });
  }
  document.querySelectorAll('#asciiModePills .pill').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#asciiModePills .pill').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.asciiMode = b.dataset.asciiMode;
    });
  });
  // VECTOR-specific
  if ($('vectorDensity')) {
    $('vectorDensity').addEventListener('input', (e) => {
      const pct = parseInt(e.target.value, 10);
      state.vectorDensity = pct / 100;
      $('vectorDensityVal').textContent = `${pct}%`;
      if (state.genIndex === 3) rebuildAsset1State();
    });
  }
  if ($('vectorRandomness')) {
    $('vectorRandomness').addEventListener('input', (e) => {
      const pct = parseInt(e.target.value, 10);
      state.vectorRandomness = pct / 100;
      $('vectorRandomnessVal').textContent = `${pct}%`;
      if (state.genIndex === 3) rebuildAsset1State();
    });
  }

  // Asset 2 controls
  $('ringsSlider').addEventListener('input', (e) => {
    state.rings = parseInt(e.target.value, 10);
    $('ringsVal').textContent = String(state.rings);
    renderActive();
  });
  $('speedSlider').addEventListener('input', (e) => {
    state.speed = parseInt(e.target.value, 10);
    $('speedVal').textContent = String(state.speed);
  });
  $('driftSlider').addEventListener('input', (e) => {
    state.drift = parseInt(e.target.value, 10);
    $('driftVal').textContent = String(state.drift);
    renderActive();
  });
  $('scatterSlider').addEventListener('input', (e) => {
    state.scatter = parseInt(e.target.value, 10);
    $('scatterVal').textContent = String(state.scatter);
    renderActive();
  });
  $('gapsSlider').addEventListener('input', (e) => {
    state.gapsPerRing = parseInt(e.target.value, 10);
    $('gapsVal').textContent = String(state.gapsPerRing);
    renderActive();
  });

  // Asset 4 controls
  if ($('sleeveScale')) {
    $('sleeveScale').addEventListener('input', (e) => {
      state.sleeveScale = parseInt(e.target.value, 10);
      const v = $('sleeveScaleVal'); if (v) v.textContent = `${state.sleeveScale}%`;
      renderActive();
    });
  }
  $('radiusSlider').addEventListener('input', (e) => {
    state.cornerRadius = parseInt(e.target.value, 10);
    $('radiusVal').textContent = `${state.cornerRadius}px`;
    renderActive();
  });
  $('bevelSizeSlider').addEventListener('input', (e) => {
    state.bevelSize = parseInt(e.target.value, 10);
    $('bevelSizeVal').textContent = `${state.bevelSize}px`;
    renderActive();
  });
  $('bevelBlurSlider').addEventListener('input', (e) => {
    state.bevelBlur = parseInt(e.target.value, 10);
    $('bevelBlurVal').textContent = `${state.bevelBlur}px`;
    renderActive();
  });
  $('bevelHiSlider').addEventListener('input', (e) => {
    state.bevelHi = parseInt(e.target.value, 10);
    $('bevelHiVal').textContent = `${state.bevelHi}%`;
    renderActive();
  });
  $('bevelLoSlider').addEventListener('input', (e) => {
    state.bevelLo = parseInt(e.target.value, 10);
    $('bevelLoVal').textContent = `${state.bevelLo}%`;
    renderActive();
  });
  $('shadowOpSlider').addEventListener('input', (e) => {
    state.shadowOp = parseInt(e.target.value, 10);
    $('shadowOpVal').textContent = `${state.shadowOp}%`;
    renderActive();
  });

  // ---------- State for asset 1 generator ----------
  // FNV-1a hash over downsampled waveform + bpm + duration. Same upload always
  // produces the same songSeed, so the visual is the song's "brand"; REGEN
  // varies state.seed but generators only perturb within the song's family.
  function computeSongSeed(audio) {
    let h = 2166136261 >>> 0;
    function mix(n) { h ^= (n | 0); h = Math.imul(h, 16777619) >>> 0; }
    if (audio && audio.waveform) {
      const wf = audio.waveform;
      const samples = 256;
      for (let i = 0; i < samples; i++) {
        const idx = Math.floor((i / samples) * wf.length);
        mix(Math.floor((wf[idx] || 0) * 1e6));
      }
    }
    mix(Math.floor((audio && audio.duration) || 0));
    mix(Math.floor((audio && audio.bpm) || 0));
    return (h || 1) >>> 0;
  }

  let genState = null;
  function rebuildAsset1State() {
    const gen = Generators.list[state.genIndex];
    genState = gen.init(state.songSeed, state.seed, {
      vectorDensity: state.vectorDensity,
      vectorRandomness: state.vectorRandomness,
    });
  }
  rebuildAsset1State();

  // ---------- State for asset 5 (analyser) ----------
  let analyserState = null;
  function rebuildAnalyserState() {
    if (Analyser) analyserState = Analyser.init(state.seed5);
  }
  rebuildAnalyserState();

  // Tab 5 controls — layout, style, density, export
  document.querySelectorAll('#layoutPills5 .pill').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#layoutPills5 .pill').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.layout5 = b.dataset.layout;
      renderActive();
    });
  });
  document.querySelectorAll('#stylePills5 .pill').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#stylePills5 .pill').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.style5 = b.dataset.style;
      renderActive();
    });
  });
  $('densitySlider5').addEventListener('input', (e) => {
    state.density5 = parseInt(e.target.value, 10) / 100;
    $('densityVal5').textContent = `${e.target.value}%`;
    renderActive();
  });

  // ---------- Tab 6 (video) controls ----------
  function fmtVideoTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const rem = sec - m * 60;
    const whole = Math.floor(rem);
    const tenths = Math.round((rem - whole) * 10);
    return `${m}:${whole.toString().padStart(2, '0')}.${tenths}`;
  }
  function clampVideoStart() {
    if (!state.video) { state.videoStart = 0; return; }
    const max = Math.max(0, state.video.duration - state.snippetDuration);
    state.videoStart = Math.max(0, Math.min(max, state.videoStart));
  }
  function updateVideoScrubUI() {
    const scrub = $('videoScrub');
    if (!state.video) { scrub.classList.add('no-video'); return; }
    scrub.classList.remove('no-video');
    clampVideoStart();
    const total = state.video.duration || 1;
    const startPct = (state.videoStart / total) * 100;
    const widthPct = Math.max(2, (state.snippetDuration / total) * 100);
    const win = $('videoScrubWindow');
    win.style.left = `${startPct}%`;
    win.style.width = `${widthPct}%`;
    $('videoStartVal').textContent = fmtVideoTime(state.videoStart);
  }
  // Wraps the video element back to videoStart whenever it crosses past the
  // end of the selected window so the preview loops the chosen clip. Also
  // self-heals if the element happens to be paused while we're on tab 6 —
  // without this, the video silently stays paused after audio events that
  // briefly steal focus, or if the source clip naturally ran past its end
  // before our snippet-end check fired.
  function syncVideoToPhase() {
    if (!state.video) return;
    const v = state.video.video;
    if (!v.videoWidth) return;
    const end = state.videoStart + state.snippetDuration;
    if (v.currentTime < state.videoStart - 0.05 || v.currentTime >= end) {
      try { v.currentTime = state.videoStart; } catch (_) {}
    }
    if (v.paused && state.activeTab === 6) {
      v.play().catch(() => {});
    }
  }
  function playVideoForPreview() {
    if (!state.video) return;
    const v = state.video.video;
    v.muted = true;
    v.loop = true;
    if (v.paused) {
      try { v.currentTime = state.videoStart; } catch (_) {}
      v.play().catch(() => {});
    }
  }
  function pauseVideoPreview() {
    if (!state.video) return;
    try { state.video.video.pause(); } catch (_) {}
  }

  async function handleVideoFile(file) {
    if (!file) return;
    $('videoLabel').textContent = file.name;
    setStatus('LOADING VIDEO...', 'busy');
    try {
      const result = await Video.loadVideoFile(file);
      // Release any prior object URL so we don't pile up blobs across re-uploads.
      if (state.video && state.video.url) URL.revokeObjectURL(state.video.url);
      state.video = {
        video: result.video,
        url: result.url,
        duration: result.video.duration || 0,
      };
      state.videoStart = 0;
      // Loop at the source level so the element never naturally ends; the
      // snippet-bound wrap in syncVideoToPhase still drives the visible loop.
      result.video.loop = true;
      // Seek to first frame so something draws immediately even before play.
      try { result.video.currentTime = 0; } catch (_) {}
      updateVideoScrubUI();
      if (state.activeTab === 6) playVideoForPreview();
      setStatus('VIDEO LOADED', 'ok');
      renderActive();
    } catch (err) {
      console.error(err);
      setStatus('VIDEO ERROR', '');
    }
  }
  $('videoInput').addEventListener('change', (e) => {
    handleVideoFile(e.target.files && e.target.files[0]);
  });

  // TYPE pills (overlay / ascii) — also swaps the visible setting block below.
  document.querySelectorAll('#videoTypePills .pill').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#videoTypePills .pill').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.videoType = b.dataset.vtype;
      document.querySelectorAll('.video-type-panel').forEach((p) => {
        p.hidden = (p.dataset.vtypePanel !== state.videoType);
      });
      renderActive();
    });
  });

  // FRAME pills — separate sets per type so each remembers its own frame.
  document.querySelectorAll('#videoOverlayFramePills .pill').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#videoOverlayFramePills .pill').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.videoFrameOverlay = b.dataset.vframe;
      renderActive();
    });
  });
  document.querySelectorAll('#videoAsciiFramePills .pill').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#videoAsciiFramePills .pill').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.videoFrameAscii = b.dataset.vframe;
      renderActive();
    });
  });
  document.querySelectorAll('#videoAsciiStylePills .pill').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#videoAsciiStylePills .pill').forEach((x) => x.classList.remove('active'));
      b.classList.add('active');
      state.videoStyle = b.dataset.vstyle;
      renderActive();
    });
  });
  $('videoSizeSlider').addEventListener('input', (e) => {
    state.videoSize = parseInt(e.target.value, 10);
    $('videoSizeVal').textContent = `${state.videoSize}px`;
    renderActive();
  });
  $('videoGridSlider').addEventListener('input', (e) => {
    state.videoGrid = parseInt(e.target.value, 10);
    $('videoGridVal').textContent = `${state.videoGrid}%`;
    renderActive();
  });
  $('videoSpacingSlider').addEventListener('input', (e) => {
    state.videoSpacing = parseInt(e.target.value, 10);
    $('videoSpacingVal').textContent = `${state.videoSpacing}px`;
    renderActive();
  });

  // Video position scrubber — drag the window to set the in-point. The
  // window width = audio snippet duration as a proportion of video length.
  (function () {
    const bar = $('videoScrubBar');
    const win = $('videoScrubWindow');
    let drag = null;
    function pxToSeconds(dx) {
      const rect = bar.getBoundingClientRect();
      return (dx / rect.width) * (state.video ? state.video.duration : 0);
    }
    function pointerToSeconds(clientX) {
      const rect = bar.getBoundingClientRect();
      return ((clientX - rect.left) / rect.width) * (state.video ? state.video.duration : 0);
    }
    win.addEventListener('pointerdown', (e) => {
      if (!state.video) return;
      e.preventDefault();
      win.setPointerCapture(e.pointerId);
      drag = { startX: e.clientX, startStart: state.videoStart };
    });
    win.addEventListener('pointermove', (e) => {
      if (!drag || !state.video) return;
      const dt = pxToSeconds(e.clientX - drag.startX);
      state.videoStart = drag.startStart + dt;
      updateVideoScrubUI();
    });
    function endDrag(e) {
      if (!drag) return;
      drag = null;
      try { win.releasePointerCapture(e.pointerId); } catch (_) {}
    }
    win.addEventListener('pointerup', endDrag);
    win.addEventListener('pointercancel', endDrag);
    bar.addEventListener('pointerdown', (e) => {
      if (!state.video) return;
      if (e.target.closest('.video-scrub-window')) return;
      const t = pointerToSeconds(e.clientX);
      state.videoStart = Math.max(0, t - state.snippetDuration / 2);
      updateVideoScrubUI();
    });
  })();

  // ---------- Helpers ----------
  function paletteFor(cw) { return COLORWAYS[cw]; }
  function todayDDMMYY() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${String(d.getFullYear()).slice(-2)}`;
  }
  function metaFor() {
    const release = `ON_${String(Math.max(0, Math.min(999, state.release))).padStart(3, '0')}`;
    return {
      artist: state.artist,
      title: state.title,
      release,
      releaseDate: state.releaseDate || todayDDMMYY(),
      length: state.audio ? Audio.formatLength(state.audio.duration) : '',
      duration: state.audio ? state.audio.duration : 0,
      bitrate: state.audio ? state.audio.bitrate : 0,
      sampleRate: state.audio ? state.audio.sampleRate : 0,
      bpm: state.audio ? state.audio.bpm : 0,
      waveform: state.audio ? state.audio.waveform : null,
      userOpts: {
        asciiSpacing: state.asciiSpacing,
        asciiThreshold: state.asciiThreshold,
        asciiMode: state.asciiMode,
        asciiCharset: state.asciiCharset,
        vectorDensity: state.vectorDensity,
      },
    };
  }

  // ---------- Render loop ----------
  let rafId = null;
  let phaseT = 0;          // normalized [0,1) over 15s
  let lastFrameTime = 0;

  function tick(ts) {
    if (!lastFrameTime) lastFrameTime = ts;
    const dt = (ts - lastFrameTime) / 1000;
    lastFrameTime = ts;
    phaseT = (phaseT + dt / 15) % 1;
    renderActive();
    rafId = requestAnimationFrame(tick);
  }
  rafId = requestAnimationFrame(tick);

  // ---------- Renderers ----------
  function renderActive() {
    const fn = TAB_RENDERERS[state.activeTab];
    if (fn) fn();
  }

  function renderAsset1Preview() {
    const canvas = $('canvas1');
    const ctx = canvas.getContext('2d');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    const gen = Generators.list[state.genIndex];
    Generators.render(ctx, phaseT, gen, genState, pal, state.frameMode, meta, state.zoom, state.fxMode);
  }

  function renderAsset2Preview() {
    const canvas = $('canvas2');
    const ctx = canvas.getContext('2d');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    Assets.drawSpin(ctx, phaseT, state.artwork, state.rings, pal, meta, state.speed, { drift: state.drift, scatter: state.scatter, gapsPerRing: state.gapsPerRing });
  }

  function renderAsset3Preview() {
    const canvas = $('canvas3');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    Assets.drawSticker(canvas, state.artwork, pal, meta);
  }

  function renderAsset4Preview() {
    const canvas = $('canvas4');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    Assets.drawSleeve(canvas, state.artwork, pal, meta, {
      cornerRadius: state.cornerRadius,
      bevelSize: state.bevelSize,
      bevelBlur: state.bevelBlur,
      bevelHi: state.bevelHi / 100,
      bevelLo: state.bevelLo / 100,
      shadowOp: state.shadowOp / 100,
    });
  }

  function renderAsset5Preview() {
    if (!Analyser) return;
    const canvas = $('canvas5');
    const ctx = canvas.getContext('2d');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    Analyser.render(ctx, phaseT, analyserState, pal, meta, {
      layout: state.layout5,
      style: state.style5,
      density: state.density5,
    });
  }

  function renderAsset6Preview() {
    if (!Video) return;
    const canvas = $('canvas6');
    const ctx = canvas.getContext('2d');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    syncVideoToPhase();
    const v = state.video ? state.video.video : null;
    const frame = (state.videoType === 'ascii') ? state.videoFrameAscii : state.videoFrameOverlay;
    Video.render(ctx, phaseT, v, pal, meta, {
      type: state.videoType,
      frame,
      style: state.videoStyle,
      size: state.videoSize,
      grid: state.videoGrid,
      spacing: state.videoSpacing,
    });
  }

  // ---------- Trim picker ----------
  const MIN_DUR = 10;  // seconds
  const MAX_DUR = 30;  // seconds
  const trimBlock = $('trimBlock');
  const trimWaveEl = $('trimWave');
  const trimCanvas = $('trimCanvas');
  const trimWindowEl = $('trimWindow');
  const trimPlayheadEl = $('trimPlayhead');
  const trimPlayBtn = $('trimPlay');
  const trimLengthInput = $('trimLengthInput');

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const total = Math.round(sec * 10) / 10;
    const m = Math.floor(total / 60);
    const rem = total - m * 60;
    const whole = Math.floor(rem);
    const tenths = Math.round((rem - whole) * 10);
    return `${m}:${whole.toString().padStart(2, '0')}.${tenths}`;
  }

  function clampSnippetStart() {
    if (!state.audio || !state.audio.duration) { state.snippetStart = 0; return; }
    const max = Math.max(0, state.audio.duration - state.snippetDuration);
    state.snippetStart = Math.max(0, Math.min(max, state.snippetStart));
  }

  function drawTrimWaveform() {
    if (!state.audio || !state.audio.waveform) return;
    const wave = state.audio.waveform;
    const total = state.audio.duration || 1;
    const dpr = window.devicePixelRatio || 1;
    const cssW = trimCanvas.clientWidth;
    const cssH = trimCanvas.clientHeight;
    if (!cssW || !cssH) return;
    trimCanvas.width = Math.round(cssW * dpr);
    trimCanvas.height = Math.round(cssH * dpr);
    const ctx = trimCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const mid = cssH / 2;
    const startPx = (state.snippetStart / total) * cssW;
    const endPx = ((state.snippetStart + state.snippetDuration) / total) * cssW;
    for (let x = 0; x < cssW; x++) {
      const i = Math.floor((x / cssW) * wave.length);
      const v = wave[i] || 0;
      // Fill the full canvas height (no top/bottom inset).
      const h = Math.max(1, v * cssH);
      ctx.fillStyle = (x >= startPx && x <= endPx) ? 'rgba(0,0,0,0.85)' : 'rgba(0,0,0,0.18)';
      ctx.fillRect(x, mid - h / 2, 1, h);
    }
  }

  function fmtLength(sec) {
    const v = Math.round(sec * 10) / 10;
    return Number.isInteger(v) ? `${v.toFixed(1)}s` : `${v.toFixed(1)}s`;
  }

  function updateTrimUI() {
    if (!state.audio || !state.audio.duration) return;
    clampSnippetStart();
    const total = state.audio.duration;
    const startPct = (state.snippetStart / total) * 100;
    const widthPct = (state.snippetDuration / total) * 100;
    trimWindowEl.style.left = `${startPct}%`;
    trimWindowEl.style.width = `${widthPct}%`;
    if (document.activeElement !== trimLengthInput) {
      trimLengthInput.value = fmtLength(state.snippetDuration);
    }
    drawTrimWaveform();
    updateExportLabels();
    if (preview) updateLoopBounds();
  }

  function updateExportLabels() {
    const dur = Math.round(state.snippetDuration * 10) / 10;
    const durStr = Number.isInteger(dur) ? `${dur}s` : `${dur.toFixed(1)}s`;
    const t = `MP4 · ${durStr}`;
    const e1 = $('exportTypeLabel1'); if (e1) e1.textContent = t;
    const e2 = $('exportTypeLabel2'); if (e2) e2.textContent = t;
    const e5 = $('exportTypeLabel5'); if (e5) e5.textContent = t;
    const e6 = $('exportTypeLabel6'); if (e6) e6.textContent = t;
    const ex1 = $('export1'); if (ex1) ex1.textContent = `EXPORT ${durStr} MP4`;
    const ex2 = $('export2'); if (ex2) ex2.textContent = `EXPORT ${durStr} MP4`;
    const ex5 = $('export5'); if (ex5) ex5.textContent = `EXPORT ${durStr} MP4`;
    const ex6 = $('export6'); if (ex6) ex6.textContent = `EXPORT ${durStr} MP4`;
    if (typeof updateVideoScrubUI === 'function') updateVideoScrubUI();
  }

  function showTrimPicker() {
    trimBlock.classList.remove('no-audio');
    trimLengthInput.disabled = false;
    trimPlayBtn.disabled = false;
    drawTrimWaveform();
    updateTrimUI();
  }

  // Redraw whenever the canvas actually has a measurable size — covers the
  // first paint after unhide, sidebar resizes, and dpr changes.
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      if (!trimBlock.hidden) {
        drawTrimWaveform();
        updateTrimUI();
      }
    }).observe(trimCanvas);
  }

  // Drag handling — drag whole window vs left/right edge resize
  let drag = null; // { mode: 'move'|'left'|'right', startX, startSnippet, startDur }
  function pxToSeconds(px) {
    const rect = trimWaveEl.getBoundingClientRect();
    return (px / rect.width) * (state.audio ? state.audio.duration : 0);
  }
  function pointerToSeconds(clientX) {
    const rect = trimWaveEl.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * state.audio.duration;
  }

  trimWindowEl.addEventListener('pointerdown', (e) => {
    if (!state.audio || !state.audio.duration) return;
    // Edge nudge buttons live inside the handles; let their click fire
    // without starting a drag.
    if (e.target.closest && e.target.closest('.edge-nudge')) return;
    e.preventDefault();
    trimWindowEl.setPointerCapture(e.pointerId);
    const handle = e.target.closest && e.target.closest('.trim-handle');
    let mode = 'move';
    if (handle && handle.classList.contains('trim-handle-left')) mode = 'left';
    else if (handle && handle.classList.contains('trim-handle-right')) mode = 'right';
    drag = { mode, startX: e.clientX, startSnippet: state.snippetStart, startDur: state.snippetDuration };
  });
  trimWindowEl.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dt = pxToSeconds(e.clientX - drag.startX);
    const total = state.audio.duration;
    if (drag.mode === 'move') {
      state.snippetStart = Math.max(0, Math.min(total - state.snippetDuration, drag.startSnippet + dt));
    } else if (drag.mode === 'right') {
      // Right-edge drag changes the duration (sub-second), start fixed.
      const newDur = Math.max(MIN_DUR, Math.min(MAX_DUR, Math.min(total - state.snippetStart, drag.startDur + dt)));
      state.snippetDuration = newDur;
    } else if (drag.mode === 'left') {
      // Left-edge drag changes the start (sub-second), end pinned.
      const endTime = drag.startSnippet + drag.startDur;
      const minStart = Math.max(0, endTime - MAX_DUR);
      const maxStart = Math.max(0, endTime - MIN_DUR);
      const newStart = Math.max(minStart, Math.min(maxStart, drag.startSnippet + dt));
      state.snippetStart = newStart;
      state.snippetDuration = endTime - newStart;
    }
    updateTrimUI();
  });
  function endDrag(e) {
    if (!drag) return;
    drag = null;
    try { trimWindowEl.releasePointerCapture(e.pointerId); } catch (_) {}
  }
  trimWindowEl.addEventListener('pointerup', endDrag);
  trimWindowEl.addEventListener('pointercancel', endDrag);

  // Click on the waveform (outside the window) → recenter snippet there
  trimWaveEl.addEventListener('pointerdown', (e) => {
    if (!state.audio || !state.audio.duration) return;
    if (e.target.closest('.trim-window')) return;
    const t = pointerToSeconds(e.clientX);
    state.snippetStart = Math.max(0, Math.min(state.audio.duration - state.snippetDuration, t - state.snippetDuration / 2));
    updateTrimUI();
  });

  // Fine-tune nudge buttons. Each anchor (start, end) has both - and +.
  // Duration is clamped to MIN_DUR..MAX_DUR and end is clamped to the track
  // length.
  function nudgeStart(deltaSec) {
    if (!state.audio || !state.audio.duration) return;
    const total = state.audio.duration;
    const endTime = state.snippetStart + state.snippetDuration;
    const minStart = Math.max(0, endTime - MAX_DUR);
    const maxStart = Math.max(0, endTime - MIN_DUR);
    const newStart = Math.max(minStart, Math.min(maxStart, state.snippetStart + deltaSec));
    state.snippetStart = newStart;
    state.snippetDuration = Math.max(MIN_DUR, Math.min(MAX_DUR, endTime - newStart));
    if (state.snippetStart + state.snippetDuration > total) {
      state.snippetStart = Math.max(0, total - state.snippetDuration);
    }
    updateTrimUI();
  }
  function nudgeEnd(deltaSec) {
    if (!state.audio || !state.audio.duration) return;
    const total = state.audio.duration;
    const startTime = state.snippetStart;
    const minEnd = startTime + MIN_DUR;
    const maxEnd = Math.min(total, startTime + MAX_DUR);
    const currentEnd = startTime + state.snippetDuration;
    const newEnd = Math.max(minEnd, Math.min(maxEnd, currentEnd + deltaSec));
    state.snippetDuration = Math.max(MIN_DUR, Math.min(MAX_DUR, newEnd - startTime));
    updateTrimUI();
  }
  document.getElementById('nudgeStart-').addEventListener('click', () => nudgeStart(-0.1));
  document.getElementById('nudgeStart+').addEventListener('click', () => nudgeStart(0.1));
  document.getElementById('nudgeEnd-').addEventListener('click', () => nudgeEnd(-0.1));
  document.getElementById('nudgeEnd+').addEventListener('click', () => nudgeEnd(0.1));

  // LENGTH input — accepts "15.5", "17.5s", etc. Clamps to 15..20s and to the
  // remaining track length. End extends from current start; if that overshoots
  // the track, start is pulled back to fit.
  trimLengthInput.addEventListener('change', (e) => {
    if (!state.audio || !state.audio.duration) {
      e.target.value = fmtLength(state.snippetDuration);
      return;
    }
    const n = parseFloat(String(e.target.value).replace(/[^0-9.]/g, ''));
    if (!isFinite(n) || n <= 0) {
      e.target.value = fmtLength(state.snippetDuration);
      return;
    }
    const total = state.audio.duration;
    const clamped = Math.max(MIN_DUR, Math.min(MAX_DUR, Math.min(total, n)));
    state.snippetDuration = clamped;
    if (state.snippetStart + state.snippetDuration > total) {
      state.snippetStart = Math.max(0, total - state.snippetDuration);
    }
    e.target.value = fmtLength(state.snippetDuration);
    updateTrimUI();
  });
  // Selecting the input highlights the current value for quick replacement
  trimLengthInput.addEventListener('focus', (e) => e.target.select());

  window.addEventListener('resize', () => {
    if (!trimBlock.hidden) {
      drawTrimWaveform();
      updateTrimUI();
    }
  });

  // Preview play/stop with looping playback and a wrapping playhead.
  let preview = null;
  let previewRaf = null;
  let previewStartedAt = 0;
  function stopPreview() {
    if (preview) { preview.stop(); preview = null; }
    if (previewRaf) { cancelAnimationFrame(previewRaf); previewRaf = null; }
    trimPlayheadEl.hidden = true;
    trimPlayBtn.textContent = '▶ PREVIEW';
  }
  function updateLoopBounds() {
    if (!preview || !preview.setLoopBounds) return;
    preview.setLoopBounds(state.snippetStart, state.snippetDuration);
  }
  function startPreview() {
    if (!state.audio || !state.audio.audioBuffer) return;
    stopPreview();
    preview = Audio.previewSection(state.audio.audioBuffer, state.snippetStart, state.snippetDuration, true);
    previewStartedAt = performance.now();
    trimPlayheadEl.hidden = false;
    trimPlayBtn.textContent = '■ STOP';
    function tickHead() {
      if (!preview) return;
      const elapsed = (performance.now() - previewStartedAt) / 1000;
      const wrapped = elapsed % state.snippetDuration;
      const t = state.snippetStart + wrapped;
      const pct = (t / state.audio.duration) * 100;
      trimPlayheadEl.style.left = `${pct}%`;
      previewRaf = requestAnimationFrame(tickHead);
    }
    previewRaf = requestAnimationFrame(tickHead);
  }
  trimPlayBtn.addEventListener('click', () => {
    if (preview) stopPreview(); else startPreview();
  });

  // Spacebar always — and only — toggles the audio preview, mirroring the
  // trim PREVIEW button. Run in capture phase and preventDefault outside
  // text-typing fields so a button/file-input that happens to still hold
  // focus (e.g. right after picking a file) never gets re-activated by space.
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' && e.key !== ' ') return;
    const t = e.target;
    if (t) {
      if (t.tagName === 'TEXTAREA' || t.isContentEditable) return;
      if (t.tagName === 'INPUT') {
        const type = (t.type || 'text').toLowerCase();
        const TYPING = ['text', 'search', 'url', 'email', 'tel', 'password', 'number'];
        if (TYPING.includes(type)) return;
      }
    }
    e.preventDefault();
    e.stopPropagation();
    if (!state.audio || !state.audio.audioBuffer) return;
    if (preview) stopPreview(); else startPreview();
  }, { capture: true });

  function buildAudioSource() {
    if (!state.audio || !state.audio.audioBuffer) return null;
    return Audio.createRecordingSource(state.audio.audioBuffer, state.snippetStart, state.snippetDuration);
  }

  updateExportLabels();

  // ---------- Exports ----------
  function fileBase() {
    const release = `ON_${String(state.release).padStart(3, '0')}`;
    const safe = (s) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
    return `${release}-${safe(state.artist)}-${safe(state.title)}`;
  }

  $('export1').addEventListener('click', async () => {
    const canvas = $('canvas1');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    const gen = Generators.list[state.genIndex];
    const ctx = canvas.getContext('2d');

    const btn = $('export1');
    btn.disabled = true;
    stopPreview();
    const dur = state.snippetDuration;
    const audio = buildAudioSource();
    setStatus(`RECORDING ${dur}s${audio ? ' + AUDIO' : ''}...`, 'busy');

    try {
      const blob = await Recorder.record(canvas, dur * 1000, 30, (t) => {
        Generators.render(ctx, t, gen, genState, pal, state.frameMode, meta, state.zoom, state.fxMode);
      }, (p) => setStatus(`RECORDING ${Math.round(p * 100)}%`, 'busy'), { audio });
      const cwName = COLORWAYS[state.cw].name.toLowerCase();
      const genName = gen.name.toLowerCase();
      const ext = Recorder.extensionForMime(blob.type);
      Recorder.downloadBlob(blob, `${fileBase()}-visual-${genName}-${cwName}.${ext}`);
      setStatus('EXPORTED', 'ok');
    } catch (err) {
      console.error(err);
      setStatus('EXPORT FAILED', '');
      alert('Export failed: ' + (err.message || err));
    } finally {
      btn.disabled = false;
    }
  });

  $('export2').addEventListener('click', async () => {
    const canvas = $('canvas2');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    const ctx = canvas.getContext('2d');

    const btn = $('export2');
    btn.disabled = true;
    stopPreview();
    const dur = state.snippetDuration;
    const audio = buildAudioSource();
    setStatus(`RECORDING ${dur}s${audio ? ' + AUDIO' : ''}...`, 'busy');
    try {
      const blob = await Recorder.record(canvas, dur * 1000, 30, (t) => {
        Assets.drawSpin(ctx, t, state.artwork, state.rings, pal, meta, state.speed, { drift: state.drift, scatter: state.scatter, gapsPerRing: state.gapsPerRing });
      }, (p) => setStatus(`RECORDING ${Math.round(p * 100)}%`, 'busy'), { audio });
      const cwName = COLORWAYS[state.cw].name.toLowerCase();
      const ext = Recorder.extensionForMime(blob.type);
      Recorder.downloadBlob(blob, `${fileBase()}-spin-${cwName}.${ext}`);
      setStatus('EXPORTED', 'ok');
    } catch (err) {
      console.error(err);
      setStatus('EXPORT FAILED', '');
      alert('Export failed: ' + (err.message || err));
    } finally {
      btn.disabled = false;
    }
  });

  $('export3').addEventListener('click', () => {
    const canvas = $('canvas3');
    const cwName = COLORWAYS[state.cw].name.toLowerCase();
    Recorder.downloadCanvasPNG(canvas, `${fileBase()}-sticker-${cwName}.png`);
    setStatus('EXPORTED', 'ok');
  });

  $('export4').addEventListener('click', () => {
    const canvas = $('canvas4');
    const cwName = COLORWAYS[state.cw].name.toLowerCase();
    Recorder.downloadCanvasPNG(canvas, `${fileBase()}-sleeve-${cwName}.png`);
    setStatus('EXPORTED', 'ok');
  });

  $('export5').addEventListener('click', async () => {
    if (!Analyser) return;
    const canvas = $('canvas5');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    const ctx = canvas.getContext('2d');

    const btn = $('export5');
    btn.disabled = true;
    stopPreview();
    const dur = state.snippetDuration;
    const audio = buildAudioSource();
    setStatus(`RECORDING ${dur}s${audio ? ' + AUDIO' : ''}...`, 'busy');
    try {
      const blob = await Recorder.record(canvas, dur * 1000, 30, (t) => {
        Analyser.render(ctx, t, analyserState, pal, meta, {
          layout: state.layout5,
          style: state.style5,
          density: state.density5,
        });
      }, (p) => setStatus(`RECORDING ${Math.round(p * 100)}%`, 'busy'), { audio });
      const cwName = COLORWAYS[state.cw].name.toLowerCase();
      const ext = Recorder.extensionForMime(blob.type);
      Recorder.downloadBlob(blob, `${fileBase()}-analyser-${cwName}.${ext}`);
      setStatus('EXPORTED', 'ok');
    } catch (err) {
      console.error(err);
      setStatus('EXPORT FAILED', '');
      alert('Export failed: ' + (err.message || err));
    } finally {
      btn.disabled = false;
    }
  });

  $('export6').addEventListener('click', async () => {
    if (!Video) return;
    if (!state.video) {
      alert('Upload a video first.');
      return;
    }
    const canvas = $('canvas6');
    const pal = paletteFor(state.cw);
    const meta = metaFor();
    const ctx = canvas.getContext('2d');
    const v = state.video.video;
    const frame = (state.videoType === 'ascii') ? state.videoFrameAscii : state.videoFrameOverlay;

    const btn = $('export6');
    btn.disabled = true;
    stopPreview();
    const dur = state.snippetDuration;
    const audio = buildAudioSource();
    setStatus(`RECORDING ${dur}s${audio ? ' + AUDIO' : ''}...`, 'busy');

    // Drive the source video so it plays in lock-step with the recording. We
    // seek to the in-point, play it muted, and let the renderer sample the
    // current frame each tick — far simpler than manual seek-per-frame which
    // is unreliable across browsers for arbitrary timestamps.
    try { v.currentTime = state.videoStart; } catch (_) {}
    v.muted = true;
    try { await v.play(); } catch (_) {}

    try {
      const blob = await Recorder.record(canvas, dur * 1000, 30, (t) => {
        Video.render(ctx, t, v, pal, meta, {
          type: state.videoType,
          frame,
          style: state.videoStyle,
          size: state.videoSize,
          grid: state.videoGrid,
          spacing: state.videoSpacing,
        });
      }, (p) => setStatus(`RECORDING ${Math.round(p * 100)}%`, 'busy'), { audio });
      const cwName = COLORWAYS[state.cw].name.toLowerCase();
      const ext = Recorder.extensionForMime(blob.type);
      const tag = state.videoType === 'ascii' ? 'video-ascii' : 'video-overlay';
      Recorder.downloadBlob(blob, `${fileBase()}-${tag}-${cwName}.${ext}`);
      setStatus('EXPORTED', 'ok');
    } catch (err) {
      console.error(err);
      setStatus('EXPORT FAILED', '');
      alert('Export failed: ' + (err.message || err));
    } finally {
      try { v.pause(); } catch (_) {}
      btn.disabled = false;
    }
  });
})();
