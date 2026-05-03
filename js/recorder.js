// Canvas → MP4 (H.264 + optional AAC audio) video export, with WebM fallback.
// Renders frames at fixed FPS into a captureStream, optionally mixing in an
// audio MediaStream, and wraps it all in MediaRecorder.
window.OnlyNoiseRecorder = (function () {

  function pickMimeType(hasAudio) {
    const candidates = hasAudio ? [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1,mp4a',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ] : [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    for (const c of candidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(c)) return c;
    }
    return 'video/webm';
  }

  function extensionForMime(mimeType) {
    return mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
  }

  // renderFrame(t01) draws one full frame for normalized time t in [0,1)
  // opts.audio: { stream, start(), stop() } from OnlyNoiseAudio.createRecordingSource
  // returns a Promise<Blob>
  function record(canvas, durationMs, fps, renderFrame, onProgress, opts) {
    opts = opts || {};
    return new Promise((resolve, reject) => {
      const stream = canvas.captureStream(fps);
      if (opts.audio && opts.audio.stream) {
        opts.audio.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
      const mimeType = pickMimeType(!!opts.audio);
      let recorder;
      try {
        const recorderOpts = { mimeType, videoBitsPerSecond: 25_000_000 };
        if (opts.audio) recorderOpts.audioBitsPerSecond = 192_000;
        recorder = new MediaRecorder(stream, recorderOpts);
      } catch (err) {
        if (opts.audio && opts.audio.stop) opts.audio.stop();
        reject(err);
        return;
      }
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onerror = (e) => {
        if (opts.audio && opts.audio.stop) opts.audio.stop();
        reject(e.error || new Error('MediaRecorder error'));
      };
      recorder.onstop = () => {
        if (opts.audio && opts.audio.stop) opts.audio.stop();
        const blob = new Blob(chunks, { type: mimeType.split(';')[0] });
        resolve(blob);
      };

      const totalFrames = Math.floor((durationMs / 1000) * fps);
      let frame = 0;
      const startWall = performance.now();
      recorder.start();
      // Start audio playback immediately after recorder.start() so video and
      // audio share the same wall-clock start.
      if (opts.audio && opts.audio.start) {
        try { opts.audio.start(); } catch (err) { /* tolerate audio failure */ }
      }

      function tick() {
        const t = frame / totalFrames;
        renderFrame(t);
        if (onProgress) onProgress(frame / totalFrames);
        frame++;
        if (frame > totalFrames) {
          recorder.stop();
          return;
        }
        // pace to fps using requestAnimationFrame; if we're behind we still draw the next frame
        const target = startWall + (frame * 1000) / fps;
        const now = performance.now();
        const wait = target - now;
        if (wait > 0) setTimeout(() => requestAnimationFrame(tick), wait);
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadCanvasPNG(canvas, filename) {
    canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, filename);
    }, 'image/png');
  }

  return { record, downloadBlob, downloadCanvasPNG, extensionForMime };
})();
