import { createFootageVideoCodec } from './footageVideoCodec.js';
import { getLoadSession } from '../../render/loadSession.js';

// Actual presented pixels, independent of simulation and its native renderer objects.
// The ring lives only in this UI module; no Blob, stream, video or bitmap enters GameState.
export const FLIGHT_FOOTAGE_LIMITS = Object.freeze({ seconds: 30, fps: 10, width: 640, height: 360, maxBytes: 32 * 1024 * 1024 });

export function createFootageRing(limits = FLIGHT_FOOTAGE_LIMITS) {
  const frames = [];
  let bytes = 0;
  const frameBytes = (frame) => {
    if (Number.isFinite(frame?.byteSize)) return Math.max(0, frame.byteSize);
    if (frame?.blob && Number.isFinite(frame.blob.size)) return Math.max(0, frame.blob.size);
    if (frame?.encoded && Number.isFinite(frame.encoded.byteLength)) return Math.max(0, frame.encoded.byteLength);
    if (frame?.encoded?.data && Number.isFinite(frame.encoded.data.byteLength)) return Math.max(0, frame.encoded.data.byteLength);
    return 0;
  };
  return {
    frames,
    push(frame) {
      const size = frameBytes(frame);
      if ((!frame?.blob && !frame?.encoded) || !Number.isFinite(frame.tick) || size <= 0 || size > limits.maxBytes) return false;
      if (frames.length && frame.tick <= frames.at(-1).tick) return false;
      const stored = Number.isFinite(frame.byteSize) ? frame : { ...frame, byteSize: size };
      frames.push(stored); bytes += size;
      while (frames.length && (bytes > limits.maxBytes || frames.length > limits.seconds * limits.fps
        || frame.tick - frames[0].tick > limits.seconds * 60)) bytes -= frameBytes(frames.shift());
      return true;
    },
    window(start, end) { return frames.filter((frame) => frame.tick >= start && frame.tick <= end); },
    clear() { frames.length = 0; bytes = 0; },
    get bytes() { return bytes; },
  };
}

let active = null;
export function getFlightFootage() { return active; }

export function installFlightFootage(bus, {
  stateOf,
  startDelayMs = 5000,
} = {}) {
  active?.dispose();
  if (typeof document === 'undefined' || typeof stateOf !== 'function') { active = null; return null; }
  const ring = createFootageRing();
  const poses = [];
  let marks = [], lastPoseTick = -1;
  let source = null, timer = null, stopped = false, epoch = 0;
  const subscriptions = [];
  const clock = () => globalThis.performance?.now?.() ?? Date.now();
  const openingDelay = Number.isFinite(startDelayMs) ? Math.max(0, startDelayMs) : 5000;
  let openingSince = null;
  let videoCodec = null, webCodecState = 'unknown';
  let webCodecFailure = null;
  let presentedHook = null, presentedHookState = null;
  let pixelCaptureEnabled = true;
  const makeCaptureSession = () => ({
    token: epoch,
    active: true,
    nextSequence: 0,
    nextCommitSequence: 0,
    inFlight: 0,
    maxInFlight: 0,
    lastSubmittedTick: ring.frames.at(-1)?.tick ?? -1,
    droppedBusy: 0,
    committed: 0,
    ready: new Map(),
  });
  let captureSession = makeCaptureSession();
  const disposeVideoCodec = () => {
    try { videoCodec?.dispose?.(); } catch { /* best-effort worker cleanup */ }
    videoCodec = null;
  };
  const detachPresentedHook = () => {
    const render = presentedHookState?.render;
    if (render?.flightFootagePresentHook === presentedHook) render.flightFootagePresentHook = null;
    presentedHook = null;
    presentedHookState = null;
  };
  const stopStream = () => {
    epoch += 1;
    captureSession.active = false;
    captureSession.ready.clear();
    captureSession = makeCaptureSession();
    detachPresentedHook();
    disposeVideoCodec();
    source = null;
  };
  // With no WebCodecs backend there is no off-thread encoder at all. The recorder closes the
  // frame, stops the pipeline and reports itself unavailable through status(); the logbook
  // still-grab keeps coming from the pose tape, which records either way.
  let pixelCaptureUnavailable = false;
  const markPixelCaptureUnavailable = () => {
    pixelCaptureUnavailable = true;
    pixelCaptureEnabled = false; // poll keeps only the pose tape; no pipeline rebuild churn
    stopStream();
  };
  // HITCH-HUNT-2: the presented recorder (the production arm) is built once per renderer canvas and
  // kept. It used to be torn down on every pause, loading veil and game:new and rebuilt 5 s after
  // each first picture — a codec worker and the present hook rebuilt about 3-4 s after every lift,
  // Again included. A new run only needs a new capture session: in-flight results of the old one
  // carry its epoch and are dropped. The present hook itself records only while eligible and past
  // the opening delay.
  const presentedPipelineLive = () => !!presentedHook;
  const resetSession = () => {
    epoch += 1;
    captureSession.active = false;
    captureSession.ready.clear();
    captureSession = makeCaptureSession();
  };
  const clear = () => {
    if (presentedPipelineLive()) resetSession();
    else stopStream();
    ring.clear();
    captureSession.lastSubmittedTick = -1;
    poses.length = 0; marks = []; lastPoseTick = -1; openingSince = null;
  };
  const recordMetadata = (state) => {
    const sample = state?.replay?.latestPoseSample;
    if (!sample || sample.tick === lastPoseTick) return;
    lastPoseTick = sample.tick;
    poses.push({ tick: sample.tick,
      poses: sample.poses.map((pose) => ({ ...pose, ...(pose.visualData ? { visualData: { ...pose.visualData } } : {}) })),
      lines: (sample.lines || []).map((line) => ({ ...line })),
      fields: (sample.fields || []).map((field) => ({ ...field, center: { ...field.center }, dir: { ...field.dir } })),
      scene: sample.scene ? { ...sample.scene, ...(sample.scene.bolusFlags ? { bolusFlags: { ...sample.scene.bolusFlags } } : {}) } : null,
      boost: sample.boost });
    while (poses.length > 301 || (poses.length && sample.tick - poses[0].tick > 1800)) poses.shift();
    marks = (sample.events || []).map((event) => ({ ...event }));
  };
  const eligible = (state) => state?.mode === 'flight' && !state.paused && !document.hidden;
  const outputSize = (frame = null) => {
    const frameWidth = Number(frame?.displayWidth || frame?.codedWidth || frame?.width);
    const frameHeight = Number(frame?.displayHeight || frame?.codedHeight || frame?.height);
    const sourceWidth = Number.isFinite(frameWidth) && frameWidth > 0 ? frameWidth : (source?.width || 640);
    const sourceHeight = Number.isFinite(frameHeight) && frameHeight > 0 ? frameHeight : (source?.height || 360);
    const scale = Math.min(1, FLIGHT_FOOTAGE_LIMITS.width / sourceWidth, FLIGHT_FOOTAGE_LIMITS.height / sourceHeight);
    return {
      width: Math.max(1, Math.round(sourceWidth * scale)),
      height: Math.max(1, Math.round(sourceHeight * scale)),
    };
  };
  const drainWorkerResults = (session) => {
    while (session.ready.has(session.nextCommitSequence)) {
      const sequence = session.nextCommitSequence++;
      const result = session.ready.get(sequence);
      session.ready.delete(sequence);
      if (!result?.encoded || !session.active || session.token !== epoch || stopped) continue;
      if (ring.push({ tick: result.tick, encoded: result.encoded,
        width: result.width, height: result.height, byteSize: result.byteSize })) {
        session.committed += 1;
      }
    }
  };
  const reserveCodecCapture = (state, tick, width, height) => {
    const session = captureSession;
    if (!session.active || session.token !== epoch || stopped) return null;
    if (session.inFlight >= 1) {
      session.droppedBusy += 1;
      return null;
    }
    if (session.lastSubmittedTick >= 0 && tick - session.lastSubmittedTick < 6) return null;
    const claim = {
      session,
      token: session.token,
      sequence: session.nextSequence++,
      state,
      tick,
      width,
      height,
      presented: false,
      encoded: true,
    };
    session.inFlight += 1;
    session.maxInFlight = Math.max(session.maxInFlight, session.inFlight);
    session.lastSubmittedTick = tick;
    return claim;
  };
  const finishCodecCapture = (claim, encoded = null, error = null) => {
    const { session } = claim;
    session.inFlight = Math.max(0, session.inFlight - 1);
    if (!session.active || session.token !== epoch || stopped) return;
    session.ready.set(claim.sequence, {
      encoded,
      tick: claim.tick,
      width: claim.width,
      height: claim.height,
      byteSize: encoded?.byteLength,
    });
    drainWorkerResults(session);
  };
  const submitCodecFrame = (frame, claim = null) => {
    if (stopped || !frame) {
      frame?.close?.();
      if (claim) finishCodecCapture(claim);
      return;
    }
    if (claim && (claim.token !== epoch || claim.session !== captureSession || !claim.session.active)) {
      frame.close?.();
      finishCodecCapture(claim);
      return;
    }
    const state = claim?.state || stateOf();
    if (!eligible(state) || !videoCodec?.usable) {
      frame.close?.();
      if (claim) finishCodecCapture(claim, null, new Error('footage video codec unavailable'));
      return;
    }
    recordMetadata(state);
    const size = outputSize(frame);
    const capture = claim || reserveCodecCapture(state, Number(state.tick), size.width, size.height);
    if (!capture) { frame.close?.(); return; }
    const timestamp = Number.isFinite(frame.timestamp)
      ? frame.timestamp : Math.round(Number(capture.tick) * 1_000_000 / 60);
    try {
      videoCodec.encode(frame, {
        tick: capture.tick,
        timestamp,
        width: capture.width,
        height: capture.height,
      }).then((encoded) => finishCodecCapture(capture, encoded),
        (error) => finishCodecCapture(capture, null, error));
    } catch (error) {
      frame.close?.();
      finishCodecCapture(capture, null, error);
    }
  };
  const attachPresentedHook = (state, presentedCanvas) => {
    if (!state?.render || !presentedCanvas) return false;
    if (typeof globalThis.VideoFrame !== 'function') return false;
    // No codec, no hook: a hook that can never capture would read as capturing in status().
    if (!videoCodec) return false;
    // The presented arm is only safe when the source is the live renderer canvas.
    if (state.render.renderer?.domElement !== presentedCanvas) return false;
    const hookState = state;
    const hookCanvas = presentedCanvas;
    const hook = (canvas) => {
      if (stopped || presentedHook !== hook || presentedHookState !== hookState || canvas !== hookCanvas) return;
      const current = stateOf();
      if (current !== hookState || !eligible(current)) return;
      const now = clock();
      if (openingSince == null || now - openingSince < openingDelay) return;
      const tick = Number(current.tick);
      const { width, height } = outputSize(hookCanvas);
      const claim = reserveCodecCapture(current, tick, width, height);
      if (!claim) return;
      claim.presented = true;
      // Reserve first so rejected render callbacks do not clone pose/event metadata. Keep this
      // before VideoFrame snapshots the submitted canvas, preserving the captured tick.
      recordMetadata(current);
      let frame = null;
      try {
        // VideoFrame snapshots the successfully submitted canvas at this boundary. The frame is
        // transferred to WebCodecs; no readback is performed on this path.
        frame = new globalThis.VideoFrame(hookCanvas, {
          timestamp: Math.round(tick * 1_000_000 / 60), alpha: 'discard',
        });
        submitCodecFrame(frame, claim);
      } catch (error) {
        // A throw ahead of the helper's own try leaves the frame owned by us, so the close
        // belongs beside the claim cleanup.
        try { frame?.close?.(); } catch { /* already released */ }
        finishCodecCapture(claim, null, error);
      }
    };
    try {
      state.render.flightFootagePresentHook = hook;
      presentedHook = hook;
      presentedHookState = state;
      return true;
    } catch { return false; }
  };
  // A presented recorder that could not be built ahead of flight is not retried every poll behind
  // the veil; it falls back to the ordinary delayed start once flight is live.
  let presentedPrebuildFailedFor = null;
  const buildPresentedAhead = (state, next) => {
    stopStream(); source = next;
    try {
      if (webCodecState !== 'unavailable') {
        const { width, height } = outputSize(next);
        videoCodec = createFootageVideoCodec(globalThis, {
          width,
          height,
          fps: FLIGHT_FOOTAGE_LIMITS.fps,
          maxPending: 1,
        });
        if (videoCodec) webCodecState = 'available';
        else webCodecState = 'unavailable';
      }
      if (attachPresentedHook(state, next)) return true;
    } catch { /* fall through to the ordinary start */ }
    stopStream();
    presentedPrebuildFailedFor = next;
    return false;
  };
  const poll = () => {
    const state = stateOf();
    if (state?.mode === 'menu' && ring.frames.length) clear();
    if (!pixelCaptureEnabled) {
      if (eligible(state)) recordMetadata(state);
      return;
    }
    const liveCanvas = state?.render?.renderer?.domElement || state?.render?.canvas;
    const presentedCandidate = !!liveCanvas
      && state?.render?.renderer?.domElement === liveCanvas && liveCanvas.width > 0 && liveCanvas.height > 0;
    if (!eligible(state)) {
      // HITCH-HUNT-2: keep (or build, behind the veil / at the title) the presented recorder; it
      // records nothing while ineligible.
      if (presentedHook && !presentedCandidate) stopStream();
      if (presentedCandidate && !document.hidden && presentedPrebuildFailedFor !== liveCanvas
        && !(source === liveCanvas && presentedHook)) buildPresentedAhead(state, liveCanvas);
      return;
    }
    recordMetadata(state);
    const firstPictureAt = getLoadSession(state.render)?.paint.firstPlayableFrameAt;
    const current = clock();
    openingSince ??= Number.isFinite(firstPictureAt) ? firstPictureAt : current;
    if (current - openingSince < openingDelay) return;
    const next = state.render?.renderer?.domElement || state.render?.canvas;
    if (!next || next.width <= 0 || next.height <= 0) return;
    if (source === next && presentedHook) return;
    stopStream(); source = next;
    try {
      if (webCodecState !== 'unavailable') {
        const { width, height } = outputSize(next);
        videoCodec = createFootageVideoCodec(globalThis, {
          width,
          height,
          fps: FLIGHT_FOOTAGE_LIMITS.fps,
          maxPending: 1,
        });
        if (videoCodec) webCodecState = 'available';
        else webCodecState = 'unavailable';
      }
      if (attachPresentedHook(state, next)) return;
      // No codec and no VideoFrame: this host records no pixels; the pose tape continues.
      markPixelCaptureUnavailable();
    } catch { stopStream(); }
  };
  for (const event of ['game:new', 'game:load', 'game:loaded', 'save:loaded', 'game:exitToMenu']) {
    const off = bus?.on?.(event, clear); if (off) subscriptions.push(off);
  }
  const visibility = () => { if (document.hidden) stopStream(); else poll(); };
  document.addEventListener('visibilitychange', visibility);
  timer = setInterval(poll, 100);
  active = {
    ring,
    status() {
      return {
        pixelCaptureEnabled,
        pixelCaptureAvailable: !pixelCaptureUnavailable,
        poseFrames: poses.length,
        capturing: !!presentedHook,
        frames: ring.frames.length,
        bytes: ring.bytes,
        captureSource: 'presented',
        captureBackend: 'webcodecs',
        videoCodec: videoCodec?.info || null,
        videoCodecFailure: webCodecFailure,
        activeReadbackJobs: captureSession.inFlight,
        maxReadbackJobs: captureSession.maxInFlight,
        droppedReadbackFrames: captureSession.droppedBusy,
        committedReadbackFrames: captureSession.committed,
      };
    },
    disablePixelCapture() {
      if (!pixelCaptureEnabled) return;
      pixelCaptureEnabled = false;
      stopStream();
    },
    recording() {
      // The worker's pose tape is useful even before a pixel capture is committed.
      // The logbook re-renders these poses and must not depend on a WebCodecs backend.
      if (!poses.length) return null;
      const base = poses[0].tick, end = poses.at(-1).tick, rows = poses.slice();
      return { seed: stateOf()?.meta?.seed || 0, playerId: stateOf()?.playerId, tickRate: 60, ticks: end - base + 1,
        seconds: (end - base + 1) / 60, absoluteBaseTick: base, base,
        poseFrames: rows, samples: rows.flatMap((row) => row.poses),
        events: marks.filter((mark) => mark.absoluteTick >= base && mark.absoluteTick <= end)
          .map((mark) => ({ ...mark, tick: mark.absoluteTick - base })),
        inputRing: { read(tick) { const row = rows.find((entry) => entry.tick >= base + tick); return { data: { boost: !!row?.boost } }; } },
      };
    },
    clear,
    dispose() {
      stopped = true; clear(); stopStream(); clearInterval(timer);
      subscriptions.forEach((off) => off()); document.removeEventListener('visibilitychange', visibility);
      if (active === this) active = null;
    },
  };
  return active;
}

