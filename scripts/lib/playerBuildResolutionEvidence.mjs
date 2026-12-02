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
export function readPlayerBuildResolution() {
  const size = (width, height) => Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
    ? { width, height } : null;
  const canvas = document.getElementById('gl-canvas');
  const box = canvas?.getBoundingClientRect();
  const game = window.SF;
  const state = game?.state;
  const render = state?.render;
  const video = state?.settings?.video;
  const renderer = render?.renderer;
  const gl = renderer?.domElement === canvas ? renderer?.getContext?.() : null;
  const gpu = render?.gpu;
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

// The cook ledger also contains 1 Hz lane probes. Retain actual cook steps and cap the
// result without dropping the slowest stages that explain the player's wait.
export function readPlayerBuildOpening() {
  const render = window.SF?.state?.render;
  const ledger = render?.openingCookLedger;
  let rows = Array.isArray(ledger) ? ledger.filter(row => row?.step && row.step !== 'lane') : null;
  if (rows && rows.length > 20) {
    const begin = rows.find(row => row.step === 'begin');
    rows = rows.filter(row => row !== begin).sort((a, b) => b.ms - a.ms)
      .slice(0, begin ? 19 : 20).sort((a, b) => a.t - b.t);
    if (begin) rows.unshift(begin);
  }
  return { openingCookLedger: rows, openingFirstPicturePhase: render?.openingFirstPicturePhase ?? null };
}
