// Audio analysis: decode MP3 → length, sample rate, bitrate (approx), BPM, waveform
window.OnlyNoiseAudio = (function () {
  let audioCtx;

  // The currently-active realtime AnalyserNode, set by previewSection() or
  // createRecordingSource() while audio is playing. Asset 5 reads from this
  // to drive its visualizations off the actual decoded audio.
  let activeAnalyser = null;
  function setActiveAnalyser(a) { activeAnalyser = a; }
  function getActiveAnalyser() { return activeAnalyser; }

  // The currently-active playback descriptor (preview or recording), used so
  // that audio-reactive visualisations can know exactly which song-second is
  // being played right now. Cleared on stop.
  //
  // Shape: { startedAt, songStart, duration, loop } where startedAt is the
  // AudioContext currentTime captured at the moment source.start() ran.
  let activePlayback = null;
  function getPlaybackTime() {
    if (!activePlayback || !audioCtx) return null;
    const elapsed = audioCtx.currentTime - activePlayback.startedAt;
    if (elapsed < 0) return null;
    if (activePlayback.loop) {
      const wrapped = elapsed % activePlayback.duration;
      return activePlayback.songStart + wrapped;
    }
    if (elapsed > activePlayback.duration) return null;
    return activePlayback.songStart + elapsed;
  }

  function makeAnalyser(ctx) {
    const node = ctx.createAnalyser();
    node.fftSize = 2048;
    node.smoothingTimeConstant = 0.7;
    node.minDecibels = -90;
    node.maxDecibels = -10;
    return node;
  }

  function getCtx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
  }

  async function analyzeFile(file) {
    const ctx = getCtx();
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));

    const duration = audioBuffer.duration;
    const sampleRate = audioBuffer.sampleRate;
    // Approx bitrate from file size and decoded duration
    const bitrate = Math.round((file.size * 8) / duration / 1000);
    // BPM detection
    const bpm = await detectBpm(audioBuffer);
    // Downsampled waveform (peaks per ~1024 samples) for visualizers
    const waveform = computeWaveform(audioBuffer, 2048);

    return {
      duration,
      sampleRate,
      bitrate,
      bpm,
      waveform,
      audioBuffer,
    };
  }

  function computeWaveform(audioBuffer, bins) {
    const ch = audioBuffer.getChannelData(0);
    const step = Math.max(1, Math.floor(ch.length / bins));
    const out = new Float32Array(bins);
    for (let i = 0; i < bins; i++) {
      let max = 0;
      const start = i * step;
      const end = Math.min(start + step, ch.length);
      for (let j = start; j < end; j++) {
        const v = Math.abs(ch[j]);
        if (v > max) max = v;
      }
      out[i] = max;
    }
    return out;
  }

  // BPM via broadband log-energy onset envelope + autocorrelation with
  // harmonic-sum scoring. Harmonic sum is the technique that actually
  // resolves the half-tempo / double-tempo ambiguity that plain ACF and
  // peak-picking methods get wrong: a true period at lag L produces ACF
  // peaks at L, 2L, 3L, 4L — adding them as 1·ACF(L) + 0.5·ACF(2L) +
  // 0.33·ACF(3L) + 0.25·ACF(4L) makes the fundamental dominate over any
  // 2·L candidate (which only gets contributions from 2L, 4L, 6L, 8L —
  // i.e. lags that decay further out and contribute less weight).
  //
  // Logs the top candidates so the user can see what's being chosen.
  async function detectBpm(audioBuffer) {
    // Use the first channel directly — no resampling, no biquad filtering.
    // Broadband onsets pick up kicks, snares, hats, and melodic transients
    // alike, so the algorithm doesn't depend on the track having a strong
    // bass-drum kick the way the previous lowpass-based version did.
    const data = audioBuffer.getChannelData(0);
    const sr = audioBuffer.sampleRate;

    // Cap the analysis at the first 90 seconds — most music has a stable
    // tempo and this keeps even multi-minute tracks well under 200 ms.
    const maxSamples = Math.min(data.length, Math.floor(90 * sr));

    // ~5.5 ms hop, ~22 ms window — frame rate ≈180 fps at 44.1 kHz. The
    // finer hop is what lets parabolic interpolation hit single-BPM accuracy
    // around 140–160 BPM (with a coarser hop the integer-lag grid jumps in
    // 2-BPM steps there and even refined picks land on the wrong side).
    const hop = Math.round(sr * 0.0055);
    const win = hop * 4;
    const frameRate = sr / hop;
    const numFrames = Math.floor((maxSamples - win) / hop);
    if (numFrames < 200) return 0;

    // Log-compressed RMS envelope (perceptually weighted)
    const env = new Float32Array(numFrames);
    for (let i = 0; i < numFrames; i++) {
      let sum = 0;
      const start = i * hop;
      for (let j = 0; j < win; j++) {
        const v = data[start + j];
        sum += v * v;
      }
      env[i] = Math.log(1 + 1000 * Math.sqrt(sum / win));
    }

    // Half-wave-rectified first difference = onset novelty
    const onset = new Float32Array(numFrames);
    for (let i = 1; i < numFrames; i++) {
      const d = env[i] - env[i - 1];
      onset[i] = d > 0 ? d : 0;
    }

    // Subtract sliding 1-second mean so we autocorrelate on bumps, not bias
    const meanWin = Math.round(frameRate * 1.0);
    const detrended = new Float32Array(numFrames);
    for (let i = 0; i < numFrames; i++) {
      const lo = Math.max(0, i - meanWin);
      const hi = Math.min(numFrames, i + meanWin);
      let s = 0;
      for (let k = lo; k < hi; k++) s += onset[k];
      const m = s / (hi - lo);
      const v = onset[i] - m;
      detrended[i] = v > 0 ? v : 0;
    }

    // ACF over [minLag .. 4·maxLag] so the harmonic sum has its 2L, 3L, 4L
    // values to work with.
    const minBpm = 60, maxBpm = 200;
    const minLag = Math.max(2, Math.floor(60 * frameRate / maxBpm));
    const maxLag = Math.ceil(60 * frameRate / minBpm);
    const extLag = Math.min(numFrames - 1, 4 * maxLag);
    const acf = new Float32Array(extLag + 1);
    for (let lag = minLag; lag <= extLag; lag++) {
      let sum = 0;
      const lim = numFrames - lag;
      for (let i = 0; i < lim; i++) sum += detrended[i] * detrended[i + lag];
      acf[lag] = sum / lim;
    }

    // Harmonic-summed scoring × log-Gaussian tempo prior (σ ≈ 0.6 octave,
    // centered at 120 BPM). The prior is mild enough to leave a clear 70 BPM
    // peak winning over a 140 BPM error, but firm enough to break a tie
    // between, say, 64 and 128 — half-tempo is a much more common reporting
    // error than a 30 BPM mismatch from the prior itself.
    const sigma = 0.6;
    const scores = [];
    for (let lag = minLag; lag <= maxLag; lag++) {
      let s = acf[lag];
      if (2 * lag <= extLag) s += 0.5  * acf[2 * lag];
      if (3 * lag <= extLag) s += 0.33 * acf[3 * lag];
      if (4 * lag <= extLag) s += 0.25 * acf[4 * lag];
      const bpm = 60 * frameRate / lag;
      const dlog = Math.log2(bpm / 120);
      const prior = Math.exp(-(dlog * dlog) / (2 * sigma * sigma));
      scores.push({ bpm, score: s * prior, raw: s });
    }

    // Pick the local-max scores so we don't return five neighbors of one peak
    const peaks = [];
    for (let i = 1; i < scores.length - 1; i++) {
      if (scores[i].score > scores[i - 1].score &&
          scores[i].score > scores[i + 1].score) {
        peaks.push(scores[i]);
      }
    }
    peaks.sort((a, b) => b.score - a.score);

    // Compound-time correction: when the top pick has a 1.5× sibling sitting
    // in the top 4 with at least 70% of its score, switch to the faster
    // sibling. This catches the very common case where a 12/8- or 6/8-feel
    // track in compound time has its DOTTED-QUARTER pulse (e.g. 97 BPM) win
    // out over its QUARTER-NOTE pulse (e.g. 146 BPM) in the harmonic sum.
    // Most people quote the quarter-note tempo when they say "BPM".
    let chosen = peaks[0] || null;
    if (chosen) {
      for (let i = 1; i < Math.min(peaks.length, 4); i++) {
        const ratio = peaks[i].bpm / chosen.bpm;
        if (ratio > 1.45 && ratio < 1.55 && peaks[i].score >= chosen.score * 0.7) {
          chosen = peaks[i];
          break;
        }
      }
    }

    // Sub-frame refinement: integer lag values give a coarse BPM grid (e.g.
    // around 146 BPM the nearest integer lags step to 143 then 147 with
    // nothing in between). Parabolic interpolation against the chosen peak's
    // two neighbors recovers a fractional lag and a much closer BPM estimate.
    let refinedBpm = chosen ? chosen.bpm : 0;
    if (chosen) {
      const chosenLag = Math.round(60 * frameRate / chosen.bpm);
      const idx = chosenLag - minLag;
      if (idx > 0 && idx < scores.length - 1) {
        const y0 = scores[idx - 1].score;
        const y1 = scores[idx].score;
        const y2 = scores[idx + 1].score;
        const denom = y0 - 2 * y1 + y2;
        if (denom !== 0) {
          const offset = 0.5 * (y0 - y2) / denom;
          if (offset > -1 && offset < 1) {
            refinedBpm = 60 * frameRate / (chosenLag + offset);
          }
        }
      }
    }

    // Console-log top candidates so it's possible to see what's happening
    if (peaks.length > 0) {
      // eslint-disable-next-line no-console
      console.log('[BPM] top candidates:', peaks.slice(0, 5).map(p => ({
        bpm: Math.round(p.bpm * 10) / 10,
        score: Math.round(p.score * 10000) / 10000,
        raw: Math.round(p.raw * 10000) / 10000,
      })), '→ picked', Math.round(refinedBpm * 10) / 10, '→', Math.round(refinedBpm));
    }

    return chosen ? Math.round(refinedBpm) : 0;
  }

  function formatLength(seconds) {
    if (!isFinite(seconds)) return '--:--';
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds - m * 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  // Heuristic "drop" detector: finds the start (in seconds) of the first
  // sustained loud section of the track. Works well on music with a clear
  // build/drop structure (electronic, house, dnb, dubstep). For music
  // without a drop structure it just lands on the first loud bar, which is
  // usually a reasonable default starting point too.
  //
  // Algorithm: split the track into 0.5s windows, compute RMS energy per
  // window, smooth lightly, then find the first window where smoothed
  // energy stays above a threshold (85% of the median energy among the
  // loudest 25% of windows) for at least 4 consecutive seconds.
  function detectDrop(audioBuffer) {
    const ch = audioBuffer.getChannelData(0);
    const sr = audioBuffer.sampleRate;
    const winSize = Math.floor(sr * 0.5);
    const numWins = Math.floor(ch.length / winSize);
    if (numWins < 8) return 0;

    const energy = new Float32Array(numWins);
    for (let w = 0; w < numWins; w++) {
      let sum = 0;
      const start = w * winSize;
      const end = start + winSize;
      for (let j = start; j < end; j++) sum += ch[j] * ch[j];
      energy[w] = Math.sqrt(sum / winSize);
    }

    // 3-window moving average to smooth out single-window spikes
    const smoothed = new Float32Array(numWins);
    for (let i = 0; i < numWins; i++) {
      let s = 0, c = 0;
      for (let k = -1; k <= 1; k++) {
        const idx = i + k;
        if (idx >= 0 && idx < numWins) { s += energy[idx]; c++; }
      }
      smoothed[i] = s / c;
    }

    // Threshold = 85% of the median energy in the top 25% of windows.
    // Using the median rather than max makes it robust to single loud spikes.
    const sorted = Array.from(smoothed).sort((a, b) => b - a);
    const top25 = sorted.slice(0, Math.max(2, Math.floor(numWins * 0.25)));
    const target = top25[Math.floor(top25.length / 2)] || 0;
    const threshold = target * 0.85;
    if (threshold < 1e-6) return 0;

    // Group consecutive above-threshold windows into "loud regions". A real
    // drop is typically the LONGEST such region; this filters out short
    // build-up spikes that briefly cross the threshold.
    const regions = [];
    let regionStart = -1;
    for (let w = 0; w < numWins; w++) {
      if (smoothed[w] >= threshold) {
        if (regionStart < 0) regionStart = w;
      } else if (regionStart >= 0) {
        regions.push({ start: regionStart, length: w - regionStart });
        regionStart = -1;
      }
    }
    if (regionStart >= 0) regions.push({ start: regionStart, length: numWins - regionStart });

    const minSustain = 8; // ≥4s
    const qualifying = regions.filter((r) => r.length >= minSustain);
    if (qualifying.length > 0) {
      // Longest region wins; ties broken by earliest start.
      qualifying.sort((a, b) => (b.length - a.length) || (a.start - b.start));
      return (qualifying[0].start * winSize) / sr;
    }

    // Fallback: time of the peak window
    let maxIdx = 0, maxE = 0;
    for (let i = 0; i < numWins; i++) {
      if (smoothed[i] > maxE) { maxE = smoothed[i]; maxIdx = i; }
    }
    return (maxIdx * winSize) / sr;
  }

  // Build a recordable audio stream from a section of an AudioBuffer.
  // Returns { stream, start(), stop() }. The caller must call start() right
  // after MediaRecorder.start() so video and audio align.
  function createRecordingSource(audioBuffer, startTime, duration) {
    const ctx = getCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const dest = ctx.createMediaStreamDestination();
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    const analyser = makeAnalyser(ctx);
    source.connect(analyser);
    analyser.connect(dest);
    let stopped = false;
    return {
      stream: dest.stream,
      analyser,
      start() {
        source.start(0, startTime, duration);
        activePlayback = {
          startedAt: ctx.currentTime,
          songStart: startTime,
          duration,
          loop: false,
        };
        setActiveAnalyser(analyser);
      },
      stop() {
        if (stopped) return;
        stopped = true;
        try { source.stop(); } catch (_) {}
        try { source.disconnect(); } catch (_) {}
        try { analyser.disconnect(); } catch (_) {}
        if (activeAnalyser === analyser) {
          setActiveAnalyser(null);
          activePlayback = null;
        }
      },
    };
  }

  // Audible preview of a selected snippet. When `loop` is true (default),
  // playback loops between [startTime, startTime + duration] indefinitely
  // until stop() is called. setLoopBounds(start, duration) updates the loop
  // region live without restarting playback.
  function previewSection(audioBuffer, startTime, duration, loop) {
    const ctx = getCtx();
    if (ctx.state === 'suspended') ctx.resume();
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    const analyser = makeAnalyser(ctx);
    source.connect(analyser);
    analyser.connect(ctx.destination);
    if (loop !== false) {
      source.loop = true;
      source.loopStart = startTime;
      source.loopEnd = startTime + duration;
      source.start(0, startTime);
    } else {
      source.start(0, startTime, duration);
    }
    activePlayback = {
      startedAt: ctx.currentTime,
      songStart: startTime,
      duration,
      loop: loop !== false,
    };
    setActiveAnalyser(analyser);
    let stopped = false;
    return {
      analyser,
      setLoopBounds(s, d) {
        source.loopStart = s;
        source.loopEnd = s + d;
        if (activePlayback) {
          activePlayback.songStart = s;
          activePlayback.duration = d;
        }
      },
      stop() {
        if (stopped) return;
        stopped = true;
        try { source.stop(); } catch (_) {}
        try { source.disconnect(); } catch (_) {}
        try { analyser.disconnect(); } catch (_) {}
        if (activeAnalyser === analyser) {
          setActiveAnalyser(null);
          activePlayback = null;
        }
      },
    };
  }

  return {
    analyzeFile,
    formatLength,
    createRecordingSource,
    previewSection,
    detectDrop,
    getActiveAnalyser,
    getPlaybackTime,
  };
})();
