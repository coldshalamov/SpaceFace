export function playerBuildViewport({ routeOnly, smallViewport }) {
  if (smallViewport) {
    if (!routeOnly) throw new Error('--small-viewport requires --route-only');
    return { width: 1024, height: 576 };
  }
  return routeOnly ? { width: 1280, height: 720 } : { width: 1536, height: 864 };
}

export function readPngDimensions(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47
      || bytes.readUInt32BE(4) !== 0x0d0a1a0a || bytes.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

// Serialized into the page by Playwright. Read only the game's existing renderer.
export function readPlayerBuildResolution(flightAdapter = false) {
  const size = (width, height) => Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
    ? { width, height } : null;
  const canvas = document.getElementById('gl-canvas');
  const box = canvas?.getBoundingClientRect();
  const game = window.SF;
  const state = game?.state;
  const render = state?.render;
  const video = state?.settings?.video;
  const renderer = render?.renderer;
  let gl = renderer?.domElement === canvas ? renderer?.getContext?.() : null;
  let gpu = render?.gpu;
  // The release has no window.SF. Only ask the canvas after the game has
  // drawn flight, never on the title where getContext could create it first.
  if (flightAdapter === true && !gpu?.renderer) {
    gl ??= canvas?.getContext?.('webgl2');
    const debug = gl?.getExtension?.('WEBGL_debug_renderer_info');
    const name = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
    if (name) gpu = {
      renderer: name,
      software: /SwiftShader|llvmpipe|software|basic render driver|WARP\b/i.test(name),
    };
  }
  let raster = null;
  let post = null;
  let postError = null;
  try {
    if (typeof render?.readWorldRaster === 'function') raster = render.readWorldRaster();
    else post = game?.registry?.get?.('render')?._getPostDiagnostics?.() ?? null;
  } catch (error) { postError = String(error?.message || error).slice(0, 160); }

  return {
    observedAtMs: window.performance.now(),
    viewportCss: size(window.innerWidth, window.innerHeight),
    devicePixelRatio: window.devicePixelRatio ?? null,
    canvasCss: size(box?.width, box?.height),
    canvasBacking: size(canvas?.width, canvas?.height),
    webglDrawingBuffer: size(gl?.drawingBufferWidth, gl?.drawingBufferHeight),
    worldRaster: raster ? size(raster.width, raster.height) : size(post?.sceneTargetWidth, post?.sceneTargetHeight),
    activePath: raster?.path ?? post?.activePath ?? null,
    effectiveSceneScale: post?.effectiveSceneScale ?? null,
    resolutionSetting: video?.resolution ?? null,
    configuredRenderScale: video?.renderScale ?? null,
    pixelRatioCap: video?.pixelRatioCap ?? null,
    renderScaleOverride: render?.renderScaleOverride ?? null,
    debugSubRectScale: render?.dynResScale !== 1 ? render?.dynResScale ?? null : null,
    gpu: gpu ? { tier: gpu.tier ?? null, renderer: gpu.renderer ?? null, software: gpu.software ?? null } : null,
    postError,
  };
}

// Serialized into the page. The lean build uses this same DOM signal without a source mark.
export function waitForPlayerBuildFlightDom(domReadyMark) {
  const hud = document.getElementById('hud');
  const screens = document.getElementById('screens');
  const canvas = document.getElementById('gl-canvas');
  const loading = document.getElementById('boot-overlay');
  const hudReady = !!hud && hud.getAttribute('aria-hidden') !== 'true' && hud.inert !== true;
  const screensClosed = !!screens && screens.getAttribute('aria-hidden') === 'true'
    && window.getComputedStyle(screens).display === 'none';
  const rect = canvas && canvas.getBoundingClientRect();
  const canvasReady = !!rect && rect.width > 100 && rect.height > 100
    && window.getComputedStyle(canvas).visibility !== 'hidden';
  const loadingHidden = !loading || loading.classList.contains('hidden')
    || window.getComputedStyle(loading).display === 'none';
  const failure = !loadingHidden && loading.querySelector?.('[data-startup-failure="true"]');
  if (failure) {
    const number = (name) => {
      const value = Number(failure.getAttribute(name));
      return Number.isFinite(value) && failure.getAttribute(name) !== null ? value : null;
    };
    return { startupFailure: {
      code: failure.getAttribute('data-startup-code'),
      stage: failure.getAttribute('data-startup-stage'),
      message: failure.getAttribute('data-startup-diagnostic')?.replace(/\s+/g, ' ').trim().slice(0, 240),
      bytesUsed: number('data-startup-bytes-used'),
      bytesRequested: number('data-startup-bytes-requested'),
      bytesLimit: number('data-startup-bytes-limit'),
      gpuTier: failure.getAttribute('data-gpu-tier'),
      gpuRenderer: failure.getAttribute('data-gpu-renderer'),
      qualityPreset: failure.getAttribute('data-quality-preset'),
    } };
  }
  // A fresh Swarm slot may open the starting shelf before the first flight.
  // Return control to the driver once. Never stamp the shelf as a flight frame.
  if (domReadyMark?.allowArmory && loadingHidden && !screensClosed) {
    const draft = screens?.querySelector?.('[data-screen="crucibleDraft"][aria-modal="true"]');
    if (draft?.getClientRects().length && window.getComputedStyle(draft).visibility !== 'hidden') {
      return { openingArmory: true };
    }
  }
  if (domReadyMark?.allowArmory) domReadyMark = domReadyMark.mark;
  if (!(hudReady && screensClosed && canvasReady && loadingHidden)) return false;
  if (domReadyMark) {
    try {
      if (!window.performance.getEntriesByName(domReadyMark, 'mark').length) window.performance.mark(domReadyMark);
    } catch (_) { /* An optional mark cannot block the DOM wait. */ }
  }
  return true;
}

// Serialized into the page. A new launch can inherit the prior door's cook and stamps.
export function readPlayerBuildOpening({ beforeLaunch, domReadyMark, includeLongWork = false } = {}) {
  const render = window.SF?.state?.render;
  const observedAtMs = window.performance.now();
  const timeOriginMs = window.performance.timeOrigin;
  const onThisClock = (sample) => Number.isFinite(timeOriginMs) && sample?.timeOriginMs === timeOriginMs
    && Number.isFinite(sample.atMs) ? sample.atMs : null;
  const beforeLaunchAtMs = onThisClock(beforeLaunch);
  const fromThisLaunch = (at) => beforeLaunchAtMs !== null && Number.isFinite(at) && at >= beforeLaunchAtMs ? at : null;
  const domReadyAt = domReadyMark ? window.performance.getEntriesByName?.(domReadyMark, 'mark')?.[0]?.startTime : null;
  const flightDomReadyAtMs = Number.isFinite(domReadyAt) && (beforeLaunchAtMs === null || domReadyAt >= beforeLaunchAtMs)
    ? domReadyAt : null;
  const marks = window.__SF_BOOT_TIMELINE__?.marks;
  const flightEnteredIndex = marks?.findIndex(mark => mark?.name === 'flight-entered'
    && fromThisLaunch(mark.t) !== null) ?? -1;
  const flightEnteredAtMs = flightEnteredIndex >= 0 ? marks[flightEnteredIndex].t : null;
  // Stage starts and completed gate durations share the trusted launch's browser clock.
  // Use the append boundary too, since adjacent marks can have the same timestamp.
  const stageEndAtMs = Math.min(observedAtMs, flightEnteredAtMs ?? observedAtMs);
  const openingStageMarks = beforeLaunchAtMs === null || !marks ? null : marks.filter((mark, index) =>
    (flightEnteredIndex < 0 || index < flightEnteredIndex)
    && (mark?.name?.startsWith('stage:') || mark?.name?.startsWith('gate:'))
    && fromThisLaunch(mark.t) !== null && mark.t <= stageEndAtMs).slice(0, 24);
  // The loop stamps an accepted world draw independently of the strict identity validation.
  const firstFlightFrameAtMs = flightEnteredAtMs === null ? null : marks.find(mark =>
    mark?.name === 'first-flight-frame' && Number.isFinite(mark.t)
    && mark.t >= flightEnteredAtMs && mark.t <= observedAtMs)?.t ?? null;
  const openingPaintMarks = flightEnteredAtMs === null ? null : marks.filter(mark =>
    mark?.name?.startsWith('opening-paint-') && Number.isFinite(mark.t)
    && mark.t >= flightEnteredAtMs && mark.t <= observedAtMs).slice(0, 24);
  const ledger = render?.loadSession?.census?.cookLedger;
  const programCensus = (() => {
    try {
      const live = render?.programCensus;
      if (live && typeof live.snapshot === 'function') {
        return { ...live.snapshot(), lateLinked: typeof live.lateLinked === 'function' ? live.lateLinked().slice(0, 24) : [] };
      }
    } catch (_) { /* diagnostics only */ }
    return render?.programCensusSnapshot ?? null;
  })();
  const begin = Array.isArray(ledger) ? ledger.find(row => row?.step === 'begin') : null;
  const openingCookStartedAtMs = fromThisLaunch(begin?.startedAt);
  let rows = openingCookStartedAtMs === null ? null : ledger.filter(row => row?.step && row.step !== 'lane');
  if (rows && rows.length > 20) {
    // Keep the residency boundary alongside the clock origin and the slowest cook steps.
    const residency = rows.findLast(row => row.step === 'exact.residency');
    const slow = rows.filter(row => row !== begin && row !== residency).sort((a, b) => b.ms - a.ms)
      .slice(0, residency ? 18 : 19);
    rows = [begin, ...slow];
    if (residency) rows.push(residency);
    rows.sort((a, b) => a.t - b.t);
  }
  const phase = render?.loadSession?.picture?.phase;
  const openingFirstPicturePhase = fromThisLaunch(phase?.startedAt) === null ? null : phase;
  const veilLiftAtMs = fromThisLaunch(render?.loadSession?.veil.liftAt);
  const truth = includeLongWork ? window.SF?.state?.frameTruth ?? window.__SF_FRAME_TRUTH__ : null;
  const openingLongWork = truth && firstFlightFrameAtMs !== null && veilLiftAtMs > firstFlightFrameAtMs
    ? (truth.timeline ?? []).filter(row => (row.kind === 'longtask' || row.kind === 'long-animation-frame')
      && row.startMs < veilLiftAtMs && row.startMs + row.durationMs > firstFlightFrameAtMs)
      .map(row => ({ kind: row.kind, startMs: row.startMs, durationMs: row.durationMs,
        overlapMs: Math.min(row.startMs + row.durationMs, veilLiftAtMs) - Math.max(row.startMs, firstFlightFrameAtMs),
        scripts: row.scripts?.slice(0, 3) ?? [] }))
      .sort((a, b) => b.overlapMs - a.overlapMs).slice(0, 5)
    : null;
  const validation = flightEnteredAtMs !== null && (rows || openingFirstPicturePhase)
    ? render?.loadSession?.picture.preSubmitValidation : null;
  return {
    programCensus,
    browserTiming: {
      timeOriginMs: Number.isFinite(timeOriginMs) ? timeOriginMs : null,
      observedAtMs,
      beforeLaunchAtMs,
      openingCookStartedAtMs,
      flightEnteredAtMs,
      firstFlightFrameAtMs,
      firstDrawSubmittedAtMs: fromThisLaunch(render?.loadSession?.picture.firstDrawSubmittedAt),
      firstPlayableFrameAtMs: fromThisLaunch(render?.loadSession?.paint?.firstPlayableFrameAt),
      veilShownAtMs: fromThisLaunch(render?.loadSession?.veil.shownAt),
      veilLiftAtMs,
      veilHideStartedAtMs: fromThisLaunch(render?.loadSession?.veil.liftCost?.at),
      flightDomReadyAtMs,
    },
    openingCookLedger: rows,
    menuSceneWarm: render?.menuSceneWarm ?? null,
    titleSwarmWarm: render?.titleSwarmWarm ?? null,
    titleFlightReserve: render?.titleFlightReserve ? {
      target: render.titleFlightReserve.target,
      staged: render.titleFlightReserve.staged,
      missing: render.titleFlightReserve.missing,
      retained: render.titleFlightReserve.retained,
      shipTarget: render.titleFlightReserve.shipTarget,
      shipStaged: render.titleFlightReserve.shipStaged,
    } : null,
    flightReserveRefusal: render?.flightReserveRefusal ?? null,
    openingStageMarks,
    openingPaintMarks,
    openingFirstPicturePhase,
    openingPlanCaptureFailure: openingFirstPicturePhase?.outcome === 'error'
      ? render?.openingPlanCaptureFailure ?? null : null,
    ...(includeLongWork ? { openingLongWork } : {}),
    veilLiftReason: veilLiftAtMs === null ? null : render?.loadSession?.veil.liftReason ?? null,
    veilPreroll: veilLiftAtMs === null ? null : render?.loadSession?.veil.preroll ?? null,
    openingSubmissionPreSubmitValidation: validation ? {
      ok: validation.ok ?? null,
      reason: validation.reason ?? null,
      pendingAdmissionHandles: validation.pendingAdmissionHandles ?? null,
      refusedFrames: validation.refusedFrames ?? null,
    } : null,
  };
}
