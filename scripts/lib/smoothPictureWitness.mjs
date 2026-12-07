// Read one submitted canvas and its preceding scene buffer outside the timed window.
export function captureSmoothWorldFrame(halfFloatType, page = window) {
  const { state, registry } = page.SF;
  const render = state.render;
  const owner = registry.get('render');
  const prior = render.flightFootagePresentHook;
  return new Promise(resolve => {
    const finish = result => {
      page.clearTimeout(timer);
      if (render.flightFootagePresentHook === capture) render.flightFootagePresentHook = prior;
      resolve(result);
    };
    const capture = canvas => {
      try {
        if (!canvas || state.render !== render || state.mode !== 'flight') return;
        let sceneRgbNonzero = null;
        let sceneRgbPeakHalf = null;
        let sceneTextureType = null;
        try {
          const target = owner.bloom?.contextLossResources().find(resource => resource.isWebGLRenderTarget && resource.depthTexture);
          sceneTextureType = target?.texture?.type ?? null;
          if (target?.isWebGLRenderTarget && target.texture.type === halfFloatType) {
            const scene = new Uint16Array(4 * 16 * 16);
            scene.fill(0xffff);
            owner.renderer.readRenderTargetPixels(target,
              Math.floor(target.width / 2) - 8, Math.floor(target.height / 2) - 8, 16, 16, scene);
            if (scene.some(value => value !== 0xffff)) {
              sceneRgbNonzero = 0;
              sceneRgbPeakHalf = 0;
              for (let i = 0; i < scene.length; i += 4) {
                const peak = Math.max(scene[i], scene[i + 1], scene[i + 2]);
                if (peak > 0) sceneRgbNonzero++;
                sceneRgbPeakHalf = Math.max(sceneRgbPeakHalf, peak);
              }
            }
          }
        } catch { /* the canvas still identifies the next boundary */ }
        finish({ frame: render.worldSubmittedFrames, tick: state.tick,
          png: canvas.toDataURL('image/png'), sceneTextureType, sceneRgbNonzero, sceneRgbPeakHalf });
      } catch (error) { finish({ reason: String(error) }); }
      finally { if (typeof prior === 'function') prior(canvas); }
    };
    const timer = page.setTimeout(() => finish({ reason: 'no-submitted-canvas' }), 2_000);
    render.flightFootagePresentHook = capture;
  });
}

// Serialized directly into Playwright. The world hook runs before the picture receipt is stamped.
export function observeSmoothPicture({ mode = 'arm', capacity = 0, wave, bounds } = {}, page = window) {
  const captureKey = '__SF_SMOOTH_PICTURE_WITNESS__';
  const witnessKey = '__SF_WORLD_DRAW_WITNESS__';
  const capture = page[captureKey];
  if (mode === 'finish' || mode === 'cancel') {
    if (!capture) return { status: 'unavailable', reason: 'capture-missing' };
    capture.detach();
    return mode === 'finish' ? capture.collect(bounds) : { status: 'cancelled' };
  }
  if (mode !== 'arm' || !Number.isSafeInteger(capacity) || capacity < 1 || !Number.isSafeInteger(wave)) {
    return { status: 'unavailable', reason: 'invalid-capture-config' };
  }
  if (capture) return { status: 'unavailable', reason: 'capture-in-use' };
  const game = page.SF;
  const state = game?.state;
  const render = state?.render;
  const owner = game?.registry?.get('render');
  const prior = page[witnessKey];
  const doc = page.document;
  const clock = page.performance;
  const veil = doc.getElementById('boot-overlay');
  if (!render || !owner || typeof game.loop?.getPresentationFrame !== 'function' || !Number.isFinite(clock.timeOrigin)) {
    return { status: 'unavailable', reason: 'world-draw-owner-missing' };
  }

  const columns = ['frameId', 'atMs', 'covered', 'pictureEpoch', 'pictureSequence', 'coverageTick',
    'pictureAgeMs', 'cameraX', 'cameraY', 'cameraZ', 'cameraQx', 'cameraQy', 'cameraQz', 'cameraQw', 'fov', 'zoom'];
  const stride = columns.length;
  const values = new Float64Array(capacity * stride);
  let count = 0;
  let overflow = false;
  let ownershipLost = false;
  let lastId = -1;

  function record(drawRender) {
    if (page.__sm?.seg !== 1 || state.mode !== 'flight' || state.run?.phase !== 'active' || state.run.wave !== wave) return;
    if (drawRender !== render || state.render !== render || page.SF?.state !== state) {
      ownershipLost = true;
      return;
    }
    const frameId = render.worldSubmittedFrames;
    if (!Number.isSafeInteger(frameId) || frameId <= lastId) return;
    lastId = frameId;
    if (count === capacity) { overflow = true; return; }
    const at = clock.now();
    const covered = !Number.isFinite(render.loadSession?.paint?.firstPlayableFrameAt) || render.loadSession?.veil?.holdsSim === true
      || render.contextRecovery?.pending === true || doc.visibilityState !== 'visible'
      || doc.getElementById('sf-world-hold') || doc.getElementById('sf-focus-pause')
      || (veil && veil.style.display !== 'none' && !veil.classList.contains('hidden'));
    // The next arrival may already have changed the live packet epoch. The selected picture is
    // the immutable one this draw consumed, including when it repeats an older packet.
    const selected = game.loop.getPresentationFrame()?.committedPicture;
    const picture = selected?.admissionGeneration === (render.admissionRunGeneration ?? 0) ? selected : null;
    const age = picture && Number.isFinite(picture.timeOrigin) && Number.isFinite(picture.monotonicMs)
      ? (clock.timeOrigin - picture.timeOrigin) + at - picture.monotonicMs : NaN;
    const camera = owner.cam?.obj;
    const origin = owner._frameMembrane?.origin;
    const position = camera?.matrixWorld?.elements;
    const rotation = camera?.quaternion;
    let i = count++ * stride;
    values[i++] = frameId;
    values[i++] = at;
    values[i++] = covered ? 1 : 0;
    values[i++] = picture?.epoch ?? NaN;
    values[i++] = picture?.sequence ?? NaN;
    values[i++] = picture?.coverageTick ?? NaN;
    values[i++] = age >= 0 ? age : NaN;
    values[i++] = position && origin ? position[12] + origin.x : NaN;
    values[i++] = position?.[13] ?? NaN;
    values[i++] = position && origin ? position[14] + origin.z : NaN;
    values[i++] = rotation?.x ?? NaN;
    values[i++] = rotation?.y ?? NaN;
    values[i++] = rotation?.z ?? NaN;
    values[i++] = rotation?.w ?? NaN;
    values[i++] = camera?.fov ?? NaN;
    values[i] = camera?.zoom ?? NaN;
  }

  function hook(drawRender) {
    try { record(drawRender); }
    catch { ownershipLost = true; }
    // A native display marker can own the prior hook. Record before it adds any marker draw work.
    prior?.(drawRender);
  }

  function detach() {
    delete page[captureKey];
    if (page[witnessKey] !== hook) { ownershipLost = true; return; }
    if (prior === undefined) delete page[witnessKey];
    else page[witnessKey] = prior;
  }

  function collect(bounds) {
    if (!Number.isFinite(bounds?.start) || !Number.isFinite(bounds?.end) || bounds.end <= bounds.start) {
      return { status: 'unavailable', reason: 'exact-tape-window-missing' };
    }
    const rows = [];
    const ages = [];
    let uncovered = 0;
    let cameraSamples = 0;
    for (let i = 0; i < count; i++) {
      const offset = i * stride;
      const at = values[offset + 1];
      if (at < bounds.start || at > bounds.end) continue;
      const row = Array.from(values.subarray(offset, offset + stride), value => Number.isFinite(value) ? value : null);
      rows.push(row);
      if (row[2] === 1) continue;
      uncovered++;
      if (Number.isFinite(row[6])) ages.push(row[6]);
      if (row.slice(7).every(Number.isFinite)) cameraSamples++;
    }
    ages.sort((a, b) => a - b);
    const quantile = fraction => ages[Math.ceil(ages.length * fraction) - 1] ?? null;
    return {
      status: !rows.length ? 'unavailable'
        : !uncovered || overflow || ownershipLost || ages.length !== uncovered || cameraSamples !== uncovered ? 'partial' : 'captured',
      basis: 'accepted renderer world submissions',
      timeOrigin: clock.timeOrigin, bounds, overflow, ownershipLost, samples: rows.length,
      uncovered, covered: rows.length - uncovered, cameraSamples,
      pictureAgeMs: { count: ages.length, p50: quantile(.5), p95: quantile(.95), p99: quantile(.99), max: quantile(1) },
      columns, rows,
    };
  }

  page[captureKey] = { detach, collect };
  page[witnessKey] = hook;
  return { status: 'armed' };
}
