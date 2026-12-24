// Serialized directly into the source smoke's existing page. A start call adds one
// timestamp and selected-picture age to fixed buffers per accepted draw. A stop
// call reads the existing rings.
export function observePlayerFlightCadence({ durationMs = null } = {}) {
  const captureKey = '__SF_PLAYER_FLIGHT_CADENCE__';
  const witnessKey = '__SF_WORLD_DRAW_WITNESS__';
  if (durationMs === null) {
    return window[captureKey]?.finish() ?? { status: 'unavailable', reason: 'capture-missing' };
  }
  const prior = window[captureKey];
  if (prior && window.performance.now() > prior.deadline) prior.close();
  if (window[captureKey] || window[witnessKey] != null) {
    return { status: 'unavailable', reason: 'draw-witness-in-use' };
  }
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return { status: 'unavailable', reason: 'invalid-window' };
  }
  const state = window.SF?.state;
  const render = state?.render;
  if (state?.mode !== 'flight' || !Number.isFinite(render?.loadSession?.paint?.firstPlayableFrameAt)
      || render.loadSession?.veil?.holdsSim === true) {
    return { status: 'unavailable', reason: 'flight-not-revealed' };
  }

  const matureSwarm = durationMs === 120_000;
  const world = state.world;
  const generation = render.admissionRunGeneration;
  const startRound = state.run?.wave ?? null;
  const runToken = state.run?.retireToken;
  const arenaId = state.run?.arenaId ?? null;
  function continuityFault() {
    const run = state.run;
    if (window.SF?.state !== state || state.mode !== 'flight' || state.render !== render
      || state.world !== world || render.admissionRunGeneration !== generation
      || run?.kind !== 'survival' || run.ruleset !== 'swarm' || run.phase !== 'active'
      || run.retireToken !== runToken || !Number.isInteger(run.wave)) return 'swarm-fight-changed';
    if (window.document?.visibilityState === 'hidden') return 'page-hidden';
    if (state.timeScale === 0 || render.loadSession?.veil?.holdsSim === true) return 'simulation-paused';
    return null;
  }
  if (matureSwarm) {
    const reason = continuityFault();
    if (reason) return { status: 'unavailable', reason };
  }

  const stamp = () => window.performance.now();
  const settings = () => {
    const video = state.settings?.video;
    const raster = render.readWorldRaster?.();
    const gl = matureSwarm ? render.renderer?.getContext?.() : null;
    return { resolution: video?.resolution ?? null, qualityPreset: video?.qualityPreset ?? null,
      qualityMode: video?.qualityMode ?? null, frameCap: render.frameCap ?? null,
      ...(matureSwarm ? { drawingBuffer: gl
        ? { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight } : null } : {}),
      worldRaster: raster ? { width: raster.width, height: raster.height, path: raster.path } : null };
  };
  const startSettings = settings();
  const startedAtMs = stamp();
  const deadline = startedAtMs + durationMs;
  // 7,200 samples at the CX-001 60 Hz reference fit with room for boundary samples.
  const submissions = new Float64Array(8192);
  const pictureAges = new Float64Array(submissions.length);
  let count = 0;
  let pictureCount = 0;
  let firstSimTime, lastSimTime;
  let overflow = false;
  let detached = false;
  let witnessReplaced = false;
  let interruption = null;

  function onBlur() {
    if (stamp() <= deadline) interruption ??= 'page-blurred';
  }
  function onVisibilityChange() {
    if (stamp() <= deadline && window.document.visibilityState === 'hidden') interruption ??= 'page-hidden';
  }

  function detach() {
    if (detached) return;
    detached = true;
    if (matureSwarm) {
      window.removeEventListener?.('blur', onBlur);
      window.document?.removeEventListener?.('visibilitychange', onVisibilityChange);
    }
    if (window[witnessKey] === observe) delete window[witnessKey];
    else witnessReplaced = true;
  }

  function observe(drawRender) {
    const at = stamp();
    if (at > deadline) { detach(); return; }
    if (matureSwarm) interruption ??= continuityFault();
    if (drawRender !== render || state.mode !== 'flight') return;
    if (count >= submissions.length) { overflow = true; return; }
    if (!count) firstSimTime = state.simTime;
    lastSimTime = state.simTime;
    submissions[count++] = at;
    // The renderer calls this before the picture receipt is stamped. Read the
    // packet this frame selected, since a later arrival can already be newer.
    const picture = window.SF?.loop?.getPresentationFrame?.()?.committedPicture;
    if (picture?.admissionGeneration !== generation
        || !Number.isFinite(picture?.timeOrigin) || !Number.isFinite(picture?.monotonicMs)) return;
    pictureAges[pictureCount++] = Math.max(0, (window.performance.timeOrigin - picture.timeOrigin)
      + at - picture.monotonicMs);
  }

  const quantiles = (values) => {
    values.sort((a, b) => a - b);
    const at = (p) => values.length ? values[Math.ceil(p * values.length) - 1] : null;
    return { count: values.length, p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) };
  };

  function close() {
    window.clearTimeout(timer);
    detach();
    if (window[captureKey] === capture) delete window[captureKey];
  }

  function finish() {
    const endedAtMs = Math.min(deadline, stamp());
    close();
    const intervalMs = [];
    for (let i = 1; i < count; i++) intervalMs.push(submissions[i] - submissions[i - 1]);
    const truth = state.frameTruth ?? window.__SF_FRAME_TRUTH__;
    const costs = (ring, fields) => {
      if (!ring?.columns?.wallMs || !Number.isFinite(truth?.startedAtMs)) return {};
      const values = Object.fromEntries(fields.map(field => [field, []]));
      const start = (ring.write - ring.count + ring.size) % ring.size;
      for (let i = 0; i < ring.count; i++) {
        const index = (start + i) % ring.size;
        const at = truth.startedAtMs + ring.columns.wallMs[index];
        if (at < startedAtMs || at > endedAtMs) continue;
        if (matureSwarm && ring === truth.frames && ring.columns.timeScale?.[index] === 0) {
          interruption ??= 'simulation-paused';
        }
        for (const field of fields) {
          const value = ring.columns[field]?.[index];
          if (Number.isFinite(value)) values[field].push(value);
        }
      }
      return Object.fromEntries(fields.map(field => [field, quantiles(values[field])]));
    };
    const { rawFrameDtMs, callbackMs, ...groups } = costs(truth?.frames,
      ['rawFrameDtMs', 'callbackMs', 'renderPrepareMs', 'renderDrawMs', 'renderPostMs', 'vfxMs', 'uiMs', 'feelMs']);
    const frameGroups = Object.entries(groups)
      .filter(([, cost]) => cost.count > 0 && cost.max > 0)
      .sort((a, b) => b[1].p99 - a[1].p99).map(([group, cost]) => ({ group, ...cost }));
    const longWork = (truth?.timeline ?? []).filter(row =>
      (row.kind === 'longtask' || row.kind === 'long-animation-frame')
      && row.startMs < endedAtMs && row.startMs + row.durationMs > startedAtMs)
      .map(row => ({ kind: row.kind, startMs: row.startMs, durationMs: row.durationMs,
        overlapMs: Math.min(row.startMs + row.durationMs, endedAtMs) - Math.max(row.startMs, startedAtMs),
        scripts: row.scripts?.slice(0, 3) ?? [] }))
      .sort((a, b) => b.overlapMs - a.overlapMs).slice(0, 5);

    const drawSpanMs = submissions[count - 1] - submissions[0];
    const pace = drawSpanMs > 0 && Number.isFinite(lastSimTime) && Number.isFinite(firstSimTime)
      ? 1000 * (lastSimTime - firstSimTime) / drawSpanMs : null;
    const endSettings = settings();
    const fixed720Balanced = [startSettings, endSettings].every(sample => sample.resolution === 720
      && sample.qualityPreset === 'medium' && sample.qualityMode === 'manual'
      && Math.min(sample.worldRaster?.width, sample.worldRaster?.height) === 720);
    const sameFlight = window.SF?.state === state && state.render === render
      && state.world === world && render.admissionRunGeneration === generation && state.mode === 'flight';
    const truncated = (ring) => !!ring?.columns?.wallMs && ring.count === ring.size
      && truth.startedAtMs + ring.columns.wallMs[ring.write] > startedAtMs;
    const measuredMs = endedAtMs === deadline ? durationMs : endedAtMs - startedAtMs;
    if (matureSwarm) interruption ??= continuityFault();
    return { status: sameFlight && !interruption && endedAtMs === deadline && !overflow && !witnessReplaced && count >= 2
      ? 'captured' : 'incomplete',
      evidence: 'accepted world submissions, display scanout unmeasured', requestedMs: durationMs, startedAtMs, endedAtMs, measuredMs,
      ...(matureSwarm ? { startRound, endRound: state.run?.wave ?? null, arenaId, interruption } : {}),
      timeOriginMs: window.performance.timeOrigin, startSettings, endSettings, sameFlight, fixed720Balanced,
      overflow, witnessReplaced,
      pace, gpu: render.gpu?.renderer ?? null, software: render.gpu?.software ?? null,
      submits: count, intervalMs: quantiles(intervalMs),
      pictureAgeAtSubmitMs: quantiles(Array.from(pictureAges.subarray(0, pictureCount))),
      leadingWaitMs: count > 0 ? submissions[0] - startedAtMs : measuredMs,
      trailingWaitMs: count > 0 ? endedAtMs - submissions[count - 1] : measuredMs,
      frameTruthAvailable: !!truth?.frames,
      attributionTruncated: { frames: truncated(truth?.frames), replies: truncated(truth?.replies) },
      browserCallback: rawFrameDtMs ?? null, callbackWork: callbackMs ?? null, frameGroups,
      workerReplyGroups: costs(truth?.replies, ['stepsMs', 'packMs', 'applyMs', 'steps', 'stallMs']), longWork };
  }

  const capture = { deadline, finish, close };
  const timer = window.setTimeout(detach, durationMs);
  window[captureKey] = capture;
  window[witnessKey] = observe;
  if (matureSwarm) {
    window.addEventListener?.('blur', onBlur);
    window.document?.addEventListener?.('visibilitychange', onVisibilityChange);
  }
  return { status: 'armed' };
}
