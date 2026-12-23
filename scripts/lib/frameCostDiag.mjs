// FRAME-COST diagnosis phases for probe-owner-baseline.mjs (--frame-cost / --perf-counters).
// Measurement only: nothing here changes game source or game settings that outlive the run.
//
//   profile   a V8 CPU profile (CDP Profiler) of steady fighting seconds -> <out>/fight.cpuprofile
//   census    renderer.renderBufferDirect wrapped for N frames: every draw by pass and owner
//   hold      the game's rAF is parked, then the real post route is drawn repeatedly on one held
//             frame: dynamic-resolution scale A/B (gl.finish-bounded + GPU timer query when the
//             browser exposes it), and one owner class hidden at a time (draw calls + ms each)
//   ledger    (--frame-ledger) the accepted-picture ledger: one CPU profile split into the draw
//             buckets of cpuProfileSummary, then a short census of renderer.info and the passes
//   counters  (a separate run, --perf-counters) per-frame Tier-1 counter deltas beside frame time
//   wait      (--frame-wait) what does the frame wait for? Trial 1 of design/bible/engine-target.md
//             section 4: one fight in alternating blocks, with the verdict its table gives
//
// The census and hold wrappers distort timings, so they run after the profile has stopped.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { summarizeDrawCpuStages } from './cpuProfileSummary.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runProfile({ cdp, out, seconds = 45, intervalUs = 250, log = () => {} }) {
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: intervalUs });
  await cdp.send('Profiler.start');
  log(`profile started (${seconds} s)`);
  await sleep(seconds * 1000);
  const { profile } = await cdp.send('Profiler.stop');
  await cdp.send('Profiler.disable').catch(() => {});
  const file = path.join(out, 'fight.cpuprofile');
  writeFileSync(file, JSON.stringify(profile));
  log(`profile saved: ${profile.samples.length} samples`);
  return { file, samples: profile.samples.length, seconds, intervalUs, drawStages: summarizeDrawCpuStages(profile) };
}

// ---- in-page: draw census over live frames -------------------------------------------------
function pageCensus(frames) {
  return new Promise((resolve) => {
    const owner = window.SF.registry.get('render');
    const r = owner.renderer; const scene = owner.scene;
    const orig = r.renderBufferDirect;
    const agg = new Map(); const detail = []; let frameNo = 0; let cur = null; const passSeen = new Map();
    const norm = (s) => String(s || '').replace(/[0-9a-f]{8}-[0-9a-f-]{20,}/gi, '#').replace(/\d+/g, '#').slice(0, 70);
    const passOf = (sc) => {
      const rt = r.getRenderTarget();
      const key = (rt ? `rt:${rt.texture?.name || rt.name || ''}:${rt.width}x${rt.height}` : 'screen') + (sc === scene ? '|world' : `|${norm(sc && (sc.name || sc.type))}`);
      return key;
    };
    r.renderBufferDirect = function (camera, sc, geometry, material, object, group) {
      try {
        const pass = passOf(sc);
        let root = object; const chain = [];
        while (root && root.parent && root.parent !== sc) { root = root.parent; if (chain.length < 5) chain.push(norm(root.name || root.type)); }
        const rootName = norm(root && (root.name || root.type));
        const inst = object.isInstancedMesh ? (object.count | 0) : 0;
        const range = group ? group.count : (geometry.index ? geometry.index.count : (geometry.attributes.position ? geometry.attributes.position.count : 0));
        const dr = geometry.drawRange; const cnt = Math.min(range, Number.isFinite(dr.count) ? dr.count : range);
        const tris = (object.isMesh ? cnt / 3 : 0) * (inst || 1);
        const k = `${pass}||${rootName}||${object.isInstancedMesh ? 'I' : object.isPoints ? 'P' : object.isLine ? 'L' : object.isSprite ? 'S' : 'M'}||${material.transparent ? 'T' : 'O'}`;
        let a = agg.get(k); if (!a) { a = { draws: 0, tris: 0, inst: 0, pairs: new Map(), objs: new Set(), mats: new Set() }; agg.set(k, a); }
        a.draws++; a.tris += tris; a.inst += inst;
        if (a.objs.size < 6) a.objs.add(norm(object.name || object.type));
        if (a.mats.size < 6) a.mats.add(norm(material.name || material.type));
        const pk = geometry.uuid.slice(0, 8) + '/' + material.uuid.slice(0, 8);
        if (a.pairs.size < 4000) a.pairs.set(pk, (a.pairs.get(pk) || 0) + 1);
        passSeen.set(pass, (passSeen.get(pass) || 0) + 1);
        if (cur && !cur.vp.has(pass)) { const v = r.getContext().getParameter(0x0BA2); cur.vp.set(pass, [v[0], v[1], v[2], v[3]]); }
        if (cur && cur.length < 1200) cur.push([pass, rootName, chain.join('<'), norm(object.name || object.type), geometry.uuid.slice(0, 8), norm(material.name || material.type), material.uuid.slice(0, 8), inst, Math.round(tris), material.transparent ? 1 : 0, material.blending]);
      } catch (_) { /* census only */ }
      return orig.apply(this, arguments);
    };
    const infoRows = [];
    const tick = () => {
      frameNo++;
      infoRows.push([r.info.render.calls, r.info.render.triangles, r.info.render.points, r.info.render.lines]);
      if (cur) detail.push({ draws: cur, viewports: Object.fromEntries(cur.vp), dyn: window.SF.state.render.dynResScale });
      cur = (frameNo === 5 || frameNo === Math.floor(frames / 2) || frameNo === frames - 2) ? Object.assign([], { vp: new Map() }) : null;
      if (frameNo >= frames) {
        delete r.renderBufferDirect;
        if (r.renderBufferDirect !== orig) r.renderBufferDirect = orig;
        const rows = [...agg.entries()].map(([k, a]) => {
          const [pass, root, kind, alpha] = k.split('||');
          let repeatDraws = 0; let distinctPairs = 0;
          for (const n of a.pairs.values()) { distinctPairs++; repeatDraws += n; }
          return { pass, root, kind, alpha, drawsPerFrame: +(a.draws / frames).toFixed(2), trisPerFrame: Math.round(a.tris / frames), instancesPerFrame: +(a.inst / frames).toFixed(1),
            distinctGeomMat: distinctPairs, objs: [...a.objs], mats: [...a.mats] };
        }).sort((x, y) => y.drawsPerFrame - x.drawsPerFrame);
        const S = window.SF.state;
        resolve({ frames, rows, passes: Object.fromEntries([...passSeen.entries()].map(([k, v]) => [k, +(v / frames).toFixed(2)])), detail, infoRows,
          ships: (() => { let n = 0; try { for (const e of S.entities.values()) if (e && e.type === 'ship') n++; } catch (_) { /* census only */ } return n; })(),
          entities: S.entities ? S.entities.size : null, dyn: S.render.dynResScale, wave: S.run?.wave ?? null, phase: S.run?.phase ?? null,
          programs: r.info.programs.length, geometries: r.info.memory.geometries, textures: r.info.memory.textures });
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export async function runCensus({ page, out, frames = 90, log = () => {} }) {
  const res = await page.evaluate(pageCensus, frames);
  writeFileSync(path.join(out, 'draw-census.json'), JSON.stringify(res));
  log(`census: ${res.rows.length} owner rows over ${frames} rAF ticks`);
  return { file: 'draw-census.json', rows: res.rows.length };
}

// A separate, short structural census. Sampling native binding calls and per-pass
// targets is deliberately outside the cadence window. A refused draw contributes no row.
export function readAcceptedFrameLedger({ frames = 12, timeoutMs = 2500 } = {}) {
  const sf = window.SF;
  const owner = sf?.registry?.get('render');
  const renderer = owner?.renderer;
  const gl = renderer?.getContext?.();
  if (!gl || typeof renderer.info?.update !== 'function' || typeof owner?.drawPreparedFrame !== 'function') {
    return { status: 'unavailable', reason: 'World renderer has no WebGL draw counters' };
  }
  const restores = [];
  const rows = [];
  const timerQuery = gl.getExtension?.('EXT_disjoint_timer_query_webgl2');
  const gpuQueries = [];
  let frame = null;
  let shadow = false;
  let shadowBody = null;

  function wrap(object, key, instrument) {
    const original = object?.[key];
    if (typeof original !== 'function') return false;
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    const installed = function (...args) { return instrument(original, this, args); };
    try { object[key] = installed; } catch { return false; }
    if (object[key] !== installed) return false;
    restores.push(() => {
      if (object[key] !== installed) return;
      if (descriptor) Object.defineProperty(object, key, descriptor);
      else delete object[key];
    });
    return true;
  }

  return new Promise(resolve => {
    const finish = status => {
      clearTimeout(deadline);
      for (const restore of restores.reverse()) restore();
      if (!timerQuery || gpuQueries.length === 0) {
        resolve({ status, frames, rows, gpuTiming: { status: timerQuery ? 'unavailable' : 'unsupported' } });
        return;
      }
      // Let queued GPU work finish normally. An unavailable result costs no synchronous flush.
      setTimeout(() => {
        const lost = gl.isContextLost?.() === true;
        const disjoint = !lost && Boolean(gl.getParameter(timerQuery.GPU_DISJOINT_EXT));
        let captured = 0;
        for (const { query, pass } of gpuQueries) {
          if (!lost && !disjoint && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
            pass.gpuMs = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
            captured++;
          }
          gl.deleteQuery(query);
        }
        resolve({ status, frames, rows, gpuTiming: { status: lost || disjoint ? 'invalid' : captured ? 'captured' : 'unavailable',
          captured, basis: 'WebGL render pass timer; the world pass includes its nested shadow work' } });
      }, 150);
    };
    const deadline = setTimeout(() => finish(rows.length ? 'partial' : 'unavailable'), timeoutMs);
    const nativeBindings = [
      ['useProgram', 'programSwitches'], ['bindTexture', 'textureBinds'], ['bindFramebuffer', 'framebufferBinds'],
    ];
    const trackedBindings = nativeBindings.filter(([method, field]) => wrap(gl, method, (original, self, args) => {
      const result = original.apply(self, args);
      if (frame) frame[field]++;
      return result;
    })).map(([, field]) => field);
    const countDraws = wrap(renderer.info, 'update', (original, self, args) => {
      const result = original.apply(self, args);
      if (frame) {
        frame.drawCalls++;
        if (args[1] === gl.TRIANGLES) frame.triangles += args[0] * args[2] / 3;
        if (shadowBody) frame.shadowBodies.add(shadowBody);
      }
      return result;
    });
    const countShadowPass = wrap(renderer.shadowMap, 'render', (original, self, args) => {
      if (!frame) return original.apply(self, args);
      shadow = true;
      try { return original.apply(self, args); }
      finally { shadow = false; }
    });
    const countShadowBodies = countShadowPass && wrap(renderer, 'renderBufferDirect', (original, self, args) => {
      if (!shadow) return original.apply(self, args);
      shadowBody = args[4];
      try { return original.apply(self, args); }
      finally { shadowBody = null; }
    });
    const countTargets = wrap(renderer, 'setRenderTarget', (original, self, args) => {
      if (!frame) return original.apply(self, args);
      const previous = renderer.getRenderTarget();
      const result = original.apply(self, args);
      if (renderer.getRenderTarget() !== previous) frame.renderTargetSwitches++;
      return result;
    });
    const countPasses = wrap(renderer, 'render', (original, self, args) => {
      if (!frame) return original.apply(self, args);
      const [scene, camera] = args;
      const target = renderer.getRenderTarget();
      const drawStart = frame.drawCalls;
      const pass = {
        target: target?.texture?.name || target?.name || (target ? 'unnamed target' : 'canvas'),
        width: target?.width ?? gl.drawingBufferWidth, height: target?.height ?? gl.drawingBufferHeight,
        format: target?.texture?.format ?? null, type: target?.texture?.type ?? null,
        internalFormat: target?.texture?.internalFormat ?? null,
        purpose: scene === owner.scene ? 'world' : camera?.isOrthographicCamera ? 'screen-space' : 'auxiliary',
        draws: 0, gpuMs: null,
      };
      frame.passes.push(pass);
      const query = timerQuery && gpuQueries.length < 96 && !gl.getQuery(timerQuery.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)
        ? gl.createQuery() : null;
      if (query) gl.beginQuery(timerQuery.TIME_ELAPSED_EXT, query);
      try { return original.apply(self, args); }
      finally {
        pass.draws = frame.drawCalls - drawStart;
        if (query) {
          gl.endQuery(timerQuery.TIME_ELAPSED_EXT);
          gpuQueries.push({ query, pass });
        }
      }
    });
    // The ordinary present path draws its full-screen steps through the vendored fast quad
    // funnel, not through renderer.render, so the pass list and its pixel area need this wrapper.
    const countQuadPasses = wrap(renderer, 'renderQuadPass', (original, self, args) => {
      if (!frame) return original.apply(self, args);
      const target = renderer.getRenderTarget();
      const quad = args[0]?.children?.find?.(object => object.material) ?? args[0];
      const material = quad?.material;
      frame.fullscreenPasses.push({
        target: target?.texture?.name || target?.name || (target ? 'unnamed target' : 'canvas'),
        width: target?.width ?? gl.drawingBufferWidth, height: target?.height ?? gl.drawingBufferHeight,
        format: target?.texture?.format ?? null, type: target?.texture?.type ?? null,
        material: material?.name || material?.type || 'unnamed',
      });
      return original.apply(self, args);
    });
    const countFrames = wrap(owner, 'drawPreparedFrame', (original, self, args) => {
      const queryStart = gpuQueries.length;
      const row = { drawCalls: 0, triangles: 0, renderTargetSwitches: countTargets ? 0 : null,
        passes: [], fullscreenPasses: [], shadowBodies: new Set(),
        ...Object.fromEntries(trackedBindings.map(field => [field, 0])) };
      frame = row;
      let accepted;
      try { accepted = original.apply(self, args); }
      finally {
        frame = null;
        if (accepted !== true) {
          while (gpuQueries.length > queryStart) gl.deleteQuery(gpuQueries.pop().query);
        }
      }
      if (accepted === true) {
        const lights = {};
        const worldCamera = owner.cam?.obj;
        owner.scene?.traverseVisible?.(object => {
          if (object.isLight && (!worldCamera?.layers || object.layers?.test(worldCamera.layers))) {
            lights[object.type] = (lights[object.type] || 0) + 1;
          }
        });
        rows.push({ ...row, visibleLightsByKind: lights, wave: sf.state?.run?.wave ?? null,
          shadowBodies: countShadowBodies ? row.shadowBodies.size : null });
        if (rows.length === frames) finish('captured');
      }
      return accepted;
    });
    if (!countFrames || !countDraws || !countPasses) finish('unavailable');
  });
}

// The accepted-picture ledger CX-001 stage 0 asks for: a live CDP CPU profile of the ordinary
// fight gives the split of draw time on the main thread (the buckets in cpuProfileSummary), then
// the short structural census reads renderer.info and the pass owners. The profile stops before
// the census installs its wrappers, so no measured frame is shared between the two windows.
export async function runFrameLedger({ page, out = null, profileSeconds = 12, intervalUs = 250,
  frames = 12, log = () => {} } = {}) {
  const round = (value, digits = 2) => Number.isFinite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : null;
  let cdp = null;
  let profile = null;
  let profileError = null;
  let framesBefore = null;
  let framesAfter = null;
  try {
    cdp = await page.context().newCDPSession(page);
    const readFrames = () => page.evaluate(() => window.SF?.state?.render?.worldSubmittedFrames ?? null);
    framesBefore = await readFrames();
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: intervalUs });
    await cdp.send('Profiler.start');
    log(`frame ledger profile started (${profileSeconds} s at ${intervalUs} us)`);
    await sleep(profileSeconds * 1000);
    ({ profile } = await cdp.send('Profiler.stop'));
    framesAfter = await readFrames();
    await cdp.send('Profiler.disable').catch(() => {});
    log(`frame ledger profile stopped: ${profile.samples.length} samples over ${framesAfter - framesBefore} pictures`);
  } catch (error) {
    profileError = String(error?.message || error).slice(0, 200);
    log(`frame ledger profile unavailable: ${profileError}`);
  } finally {
    try { await cdp?.detach?.(); } catch (_) { /* the census runs without it */ }
  }

  const pictures = Number.isFinite(framesBefore) && Number.isFinite(framesAfter)
    ? Math.max(0, framesAfter - framesBefore) : null;
  let drawCpu = { status: profile ? 'captured' : 'unavailable', reason: profileError, pictures };
  if (profile) {
    const buckets = summarizeDrawCpuStages(profile);
    const totalMs = Object.values(buckets).reduce((sum, bucket) => sum + bucket.ms, 0);
    const perPicture = (ms) => pictures > 0 ? round(ms / pictures) : null;
    drawCpu = {
      status: 'captured',
      basis: 'CDP CPU profile of the page main thread while the ordinary fight keeps presenting',
      seconds: profileSeconds,
      samples: profile.samples.length,
      pictures,
      picturesPerSecond: pictures > 0 ? round(pictures / profileSeconds) : null,
      buckets: Object.fromEntries(Object.entries(buckets).map(([name, bucket]) =>
        [name, { samples: bucket.samples, ms: round(bucket.ms), msPerPicture: perPicture(bucket.ms) }])),
      drawNestedMs: round(totalMs),
      drawNestedMsPerPicture: perPicture(totalMs),
    };
    if (out) writeFileSync(path.join(out, 'frame-ledger.cpuprofile'), JSON.stringify(profile));
  }

  let census;
  try {
    census = await page.evaluate(readAcceptedFrameLedger, { frames });
  } catch (error) {
    census = { status: 'unavailable', reason: String(error?.message || error).slice(0, 160) };
  }
  let runtime = null;
  try {
    runtime = await page.evaluate(() => {
      const S = window.SF?.state;
      const provider = window.SF?.registry?.get?.('render');
      const renderer = provider?.renderer;
      const gl = renderer?.getContext?.();
      let ships = 0;
      let entities = null;
      try {
        entities = S?.entities?.size ?? null;
        for (const entity of S?.entities?.values() ?? []) if (entity && entity.type === 'ship') ships++;
      } catch (_) { /* ledger only */ }
      const raster = S?.render?.readWorldRaster?.() ?? null;
      return { wave: S?.run?.wave ?? null, phase: S?.run?.phase ?? null, arenaId: S?.run?.arenaId ?? null,
        entities, ships, programs: renderer?.info?.programs?.length ?? null,
        geometries: renderer?.info?.memory?.geometries ?? null, textures: renderer?.info?.memory?.textures ?? null,
        drawingBuffer: gl ? { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight } : null,
        worldRaster: raster ? { width: raster.width, height: raster.height, path: raster.path } : null };
    });
  } catch (_) { /* the ledger keeps the census rows */ }
  const rows = Array.isArray(census?.rows) ? census.rows : [];
  const median = (values) => {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  };
  const present = (field) => rows.map(row => row[field]).filter(Number.isFinite);
  const counts = rows.length ? {
    frames: rows.length,
    drawCalls: { median: median(present('drawCalls')), min: Math.min(...present('drawCalls')), max: Math.max(...present('drawCalls')) },
    triangles: { median: median(present('triangles')) },
    programSwitches: { median: median(present('programSwitches')) },
    textureBinds: { median: median(present('textureBinds')) },
    framebufferBinds: { median: median(present('framebufferBinds')) },
    renderTargetSwitches: present('renderTargetSwitches').length
      ? { median: median(present('renderTargetSwitches')) } : null,
    shadowBodies: present('shadowBodies').length ? { median: median(present('shadowBodies')) } : null,
    programs: runtime?.programs ?? null,
    geometries: runtime?.geometries ?? null,
    textures: runtime?.textures ?? null,
  } : null;

  // One row per full-screen pass signature (material + target + size + format), with its share of
  // a picture's pixels so the stage-3 "screens of pixels" exit can be read from the same ledger.
  const fullscreenRows = new Map();
  const drawingBuffer = runtime?.drawingBuffer ?? null;
  const screenPixels = drawingBuffer?.width > 0 && drawingBuffer?.height > 0
    ? drawingBuffer.width * drawingBuffer.height : null;
  let pixelsPerPictureSum = 0;
  for (const row of rows) {
    let pixels = 0;
    for (const pass of row.fullscreenPasses || []) {
      const key = `${pass.material}|${pass.target}|${pass.width}x${pass.height}|${pass.format}/${pass.type}`;
      let entry = fullscreenRows.get(key);
      if (!entry) fullscreenRows.set(key, entry = { ...pass, count: 0 });
      entry.count++;
      pixels += (pass.width || 0) * (pass.height || 0);
    }
    pixelsPerPictureSum += pixels;
  }
  const fullscreenPasses = [...fullscreenRows.values()]
    .map(entry => ({ ...entry, passesPerPicture: rows.length ? round(entry.count / rows.length) : null }))
    .sort((a, b) => (b.width * b.height) - (a.width * a.height));
  const screensOfPixelsPerPicture = screenPixels && rows.length
    ? round(pixelsPerPictureSum / rows.length / screenPixels) : null;

  // One row per pass signature; the median draw count and GPU time over the census frames.
  const passRows = new Map();
  for (const row of rows) for (const pass of row.passes || []) {
    const key = `${pass.purpose}|${pass.target}|${pass.width}x${pass.height}|${pass.format}/${pass.type}/${pass.internalFormat}`;
    let entry = passRows.get(key);
    if (!entry) passRows.set(key, entry = { ...pass, draws: [], gpuMs: [] });
    entry.draws.push(pass.draws);
    if (Number.isFinite(pass.gpuMs)) entry.gpuMs.push(pass.gpuMs);
  }
  const passes = [...passRows.entries()].map(([key, entry]) => ({
    key, purpose: entry.purpose, target: entry.target, width: entry.width, height: entry.height,
    format: entry.format, type: entry.type, internalFormat: entry.internalFormat,
    draws: median(entry.draws),
    gpuMs: entry.gpuMs.length ? round(median(entry.gpuMs)) : null,
  }));
  const worldPass = passes.find(pass => pass.purpose === 'world') ?? null;

  const lightKinds = new Map();
  for (const row of rows) for (const [kind, value] of Object.entries(row.visibleLightsByKind || {})) {
    if (!lightKinds.has(kind)) lightKinds.set(kind, []);
    lightKinds.get(kind).push(value);
  }
  const visibleLightsByKind = Object.fromEntries([...lightKinds.entries()].map(([kind, values]) => [kind, median(values)]));
  // Ambient light does not enter the per-pixel loop; every other visible kind does.
  const perPixelKinds = Object.keys(visibleLightsByKind).filter(kind => kind !== 'AmbientLight' && kind !== 'HemisphereLight');
  const lightsInPerPixelLoop = {
    perPixelKinds,
    estimate: perPixelKinds.reduce((sum, kind) => sum + (visibleLightsByKind[kind] || 0), 0),
    basis: 'visible scene lights that are not ambient/hemisphere',
  };

  return {
    status: census?.status === 'captured' ? 'captured' : rows.length ? 'partial' : 'unavailable',
    ...(census?.reason ? { reason: census.reason } : {}),
    drawCpu,
    counts,
    lightsInPerPixelLoop,
    visibleLightsByKind,
    passes,
    fullscreenPasses,
    screensOfPixelsPerPicture,
    worldPassGpuMs: worldPass?.gpuMs ?? null,
    gpuTiming: census?.gpuTiming ?? null,
    runtime,
    wave: runtime?.wave ?? rows[rows.length - 1]?.wave ?? null,
    entities: runtime?.entities ?? null,
    ships: runtime?.ships ?? null,
    dyn: runtime ? undefined : census?.dyn ?? null,
  };
}

// These reversible switches run only inside the source probe. Keep the configured video
// preset intact so the changed cost can be read separately from the ordinary baseline.
export function setFrameCostAblation(variant) {
  const slot = '__sfFrameCostAblation';
  if (variant === null) {
    window[slot]?.restore();
    delete window[slot];
    return { status: 'restored' };
  }
  if (window[slot]) return { status: 'unavailable', reason: 'Another frame ablation is active' };
  const owner = window.SF?.registry?.get('render');
  if (!owner?.scene || !owner.renderer) return { status: 'unavailable', reason: 'World draw owner is absent' };

  const changes = [];
  const change = (object, key, value) => {
    const previous = Object.getOwnPropertyDescriptor(object, key);
    object[key] = value;
    changes.push(() => {
      if (previous) Object.defineProperty(object, key, previous);
      else delete object[key];
    });
  };
  const restore = () => { for (const undo of changes.reverse()) undo(); };
  let affected = 0;
  try {
    switch (variant) {
      case 'hud0': {
        // This removes the HUD composition. Its update callbacks retain their ordinary inputs.
        const style = document.getElementById('hud')?.style;
        if (!style) break;
        const value = style.getPropertyValue('display');
        const priority = style.getPropertyPriority('display');
        style.setProperty('display', 'none', 'important');
        changes.push(() => style.setProperty('display', value, priority));
        affected = 1;
        break;
      }
      case 'post0':
        if (typeof owner._selectPostRoute !== 'function') break;
        change(owner, '_selectPostRoute', () => 'straight');
        affected = 1;
        break;
      case 'shadow0':
        if (typeof owner.renderer.shadowMap?.render !== 'function') break;
        change(owner.renderer.shadowMap, 'render', () => {});
        affected = 1;
        break;
      case 'world0': {
        const root = owner._foundrySet?.root;
        if (!root?.parent) break;
        for (const child of root.children) {
          if (child.isLight || !child.visible || child.name?.startsWith('Foundry blast door ')) continue;
          change(child, 'visible', false);
          affected++;
        }
        break;
      }
      case 'lights1': {
        if (!owner._keyLight?.isLight) break;
        owner.scene.traverse(light => {
          if (!light.isLight || light === owner._keyLight || !light.layers?.mask) return;
          change(light.layers, 'mask', 0);
          affected++;
        });
        break;
      }
      default:
        return { status: 'unavailable', reason: 'Unknown frame ablation' };
    }
    if (affected) {
      window[slot] = { restore };
      return { status: 'active', variant, affected };
    }
  } catch (error) {
    restore();
    return { status: 'unavailable', reason: String(error?.message || error) };
  }
  restore();
  return { status: 'unavailable', reason: 'No matching draw owner for this ablation' };
}

// ---- in-page: held frame ---------------------------------------------------------------------
async function pageHold(opts) {
  const owner = window.SF.registry.get('render');
  const S = window.SF.state; const r = owner.renderer; const scene = owner.scene; const cam = owner.cam.obj;
  const gl = r.getContext();
  const out = { notes: [], scale: [], hide: [], native: null };
  // Park the game's own frames: callbacks requested during the hold are queued and replayed after.
  const realRaf = window.requestAnimationFrame.bind(window); const parked = [];
  await new Promise((res) => realRaf(() => realRaf(res)));
  window.requestAnimationFrame = (cb) => { parked.push(cb); return 0; };
  await new Promise((res) => realRaf(() => realRaf(res)));
  const route = owner._selectPostRoute();
  out.route = String(route); out.dynAtStart = S.render.dynResScale;
  out.canvas = [r.domElement.width, r.domElement.height];
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  out.timerQuery = !!ext;
  const queries = [];
  const draw = () => owner._renderPostRoute(route, scene, cam, owner._bgTime || 0, null, null);
  const drawNative = () => { r.setRenderTarget(null); return r.render(scene, cam); };
  const px = new Uint8Array(4);
  const sync = () => { gl.finish(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  const prevAuto = r.info.autoReset; r.info.autoReset = false;
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const measure = (label, fn, n, warm, withQuery) => {
    for (let i = 0; i < warm; i++) { fn(); sync(); }
    const cpu = []; const wall = []; let calls = 0; let tris = 0; const qs = [];
    for (let i = 0; i < n; i++) {
      r.info.reset();
      let qy = null;
      if (withQuery && ext) { qy = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, qy); }
      const t0 = performance.now();
      fn();
      const t1 = performance.now();
      if (qy) { gl.endQuery(ext.TIME_ELAPSED_EXT); qs.push(qy); }
      sync();
      const t2 = performance.now();
      cpu.push(t1 - t0); wall.push(t2 - t0);
      calls = r.info.render.calls; tris = r.info.render.triangles;
    }
    const row = { label, n, cpuP50: +med(cpu).toFixed(2), cpuMin: +Math.min(...cpu).toFixed(2), cpuP90: +q(cpu, 0.9).toFixed(2), wallP50: +med(wall).toFixed(2), wallMin: +Math.min(...wall).toFixed(2), wallP90: +q(wall, 0.9).toFixed(2), calls, tris };
    if (qs.length) queries.push({ row, qs });
    return row;
  };
  try {
    // ---- 1. dynamic-resolution A/B on the held frame (interleaved so drift cancels)
    const setScale = (s) => { S.render.dynResScale = s; owner._applySize(); };
    for (const s of opts.scales) {
      setScale(s);
      const vps = {}; const ob = r.renderBufferDirect;
      r.renderBufferDirect = function () { const rt = r.getRenderTarget(); const k = rt ? `rt:${rt.texture?.name || ''}:${rt.width}x${rt.height}` : 'screen'; if (!vps[k]) { const v = gl.getParameter(gl.VIEWPORT); vps[k] = [v[2], v[3]]; } return ob.apply(this, arguments); };
      try { draw(); } finally { delete r.renderBufferDirect; if (r.renderBufferDirect !== ob) r.renderBufferDirect = ob; }
      const row = measure(`scale ${s}`, draw, opts.n, opts.warm, true);
      row.viewports = vps;
      row.scale = s;
      out.scale.push(row);
    }
    // ---- 2. passes: the world drawn straight to the screen (no bloom / post chain)
    setScale(1);
    out.full1 = measure('full route @1.0', draw, opts.n, opts.warm, true);
    out.native = measure('world only, straight to screen @1.0', drawNative, opts.n, opts.warm, true);
    // ---- 3. one owner class hidden at a time
    const norm = (s) => String(s || '').replace(/[0-9a-f]{8}-[0-9a-f-]{20,}/gi, '#').replace(/\d+/g, '#');
    const cls = (o) => { const t = norm(o.name || o.type).split(/[_\-:. ]/).filter(Boolean); return t.slice(0, 2).join('_').slice(0, 40) || o.type; };
    const groups = new Map();
    for (const c of scene.children) { if (c.visible === false) continue; const k = cls(c); (groups.get(k) || groups.set(k, []).get(k)).push(c); }
    out.topLevel = [...groups.entries()].map(([k, v]) => ({ cls: k, roots: v.length, sample: String(v[0].name || v[0].type).slice(0, 80), childCount: v.reduce((s, o) => s + o.children.length, 0) }));
    out.baseline = measure('all visible', draw, opts.n, opts.warm, false);
    const hideSet = (label, objs) => {
      for (const o of objs) o.visible = false;
      let row;
      try { row = measure(label, draw, opts.nHide, 2, false); } finally { for (const o of objs) o.visible = true; }
      row.roots = objs.length;
      out.hide.push(row);
    };
    for (const [k, objs] of groups) hideSet(k, objs);
    // one level down for container roots that own most of the draws
    const big = [...groups.entries()].filter(([, v]) => v.length === 1 && v[0].children.length >= 3 && v[0].children.length <= 400);
    for (const [k, v] of big) {
      const sub = new Map();
      for (const c of v[0].children) { if (c.visible === false) continue; const kk = cls(c); (sub.get(kk) || sub.set(kk, []).get(kk)).push(c); }
      if (sub.size < 2 || sub.size > 40) continue;
      for (const [kk, objs] of sub) hideSet(`${k} > ${kk}`, objs);
    }
    const all = scene.children.filter((c) => c.visible !== false);
    hideSet('EVERYTHING (empty world, post chain only)', all);
    out.baselineAgain = measure('all visible (again)', draw, opts.n, 2, false);
    setScale(0.5);
    out.emptyHalf = (() => { for (const o of all) o.visible = false; try { return measure('empty world @0.5', draw, opts.nHide, 2, false); } finally { for (const o of all) o.visible = true; } })();
  } catch (e) { out.error = String(e && e.stack || e).slice(0, 600); }
  // ---- timer queries need a trip through the event loop before they resolve
  await new Promise((res) => setTimeout(res, 250));
  if (ext) {
    out.disjoint = !!gl.getParameter(ext.GPU_DISJOINT_EXT);
    for (const { row, qs } of queries) {
      const ns = [];
      for (const qy of qs) { if (gl.getQueryParameter(qy, gl.QUERY_RESULT_AVAILABLE)) ns.push(gl.getQueryParameter(qy, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(qy); }
      row.gpuQueryN = ns.length; if (ns.length) { row.gpuP50 = +med(ns).toFixed(2); row.gpuMin = +Math.min(...ns).toFixed(2); }
    }
  }
  r.info.autoReset = prevAuto;
  S.render.dynResScale = out.dynAtStart; owner._applySize();
  window.requestAnimationFrame = realRaf;
  for (const cb of parked.splice(0)) realRaf(cb);
  out.ships = (() => { let n = 0; try { for (const e of S.entities.values()) if (e && e.type === 'ship') n++; } catch (_) { /* census only */ } return n; })();
  out.entities = S.entities ? S.entities.size : null;
  return out;
}

export async function runHold({ page, out, log = () => {}, scales = [1, 0.5, 1, 0.5, 0.75, 0.6, 1, 0.5], n = 14, warm = 4, nHide = 9 }) {
  const res = await page.evaluate(pageHold, { scales, n, warm, nHide });
  writeFileSync(path.join(out, 'held-frame.json'), JSON.stringify(res, null, 1));
  log(`hold: route ${res.route}, timerQuery ${res.timerQuery}, ${res.hide.length} hide rows${res.error ? `, ERROR ${res.error}` : ''}`);
  return { file: 'held-frame.json', error: res.error || null };
}

// ---- in-page: Tier-1 counters per frame (only meaningful when the page booted with them on) ----
function pageCountersStart(fields) {
  const S = window.SF.state; const perf = S.perfRuntime;
  if (!perf || !perf.tier1 || !perf.tier1.isEnabled()) return { ok: false, why: 'tier1 counters are not enabled in this page' };
  const C = { on: true, fields, rows: [], last: null, lastT: 0, events: [] };
  window.__fcCounters = C;
  const sample = {};
  const loop = (now) => {
    if (!C.on) return;
    const snap = perf.tier1.snapshot(); const t = snap.totals;
    let cb = 0; let rnd = 0;
    if (perf.readFrameSample) { const s = perf.readFrameSample(sample); cb = s.callbackMs || 0; rnd = s.renderMs || 0; }
    const row = [+now.toFixed(1), +(C.lastT ? now - C.lastT : 0).toFixed(1), +cb.toFixed(1), +rnd.toFixed(1)];
    for (const f of fields) row.push(C.last ? (t[f] || 0) - (C.last[f] || 0) : 0);
    C.last = { ...t }; C.lastT = now;
    if (C.rows.length < 20000) C.rows.push(row);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return { ok: true };
}
function pageCountersStop() {
  const C = window.__fcCounters; if (!C) return null; C.on = false;
  const S = window.SF.state; const snap = S.perfRuntime.tier1.snapshot();
  return { fields: C.fields, rows: C.rows, causes: snap.causes, totals: snap.totals, postBoot: snap.postBoot, peakPerFrame: snap.peakPerFrame, events: (snap.events || snap.nondeterministic?.events || []).slice(-400),
    live: { wave: S.run?.wave ?? null, dyn: S.render.dynResScale } };
}
export const COUNTER_FIELDS = ['shaderLinks', 'shaderCompiles', 'textureUploads', 'textureSubUploads', 'mipmapGenerations', 'bufferFullUploads', 'bufferPartialUploads', 'bufferUploadBytes',
  'drawCalls', 'drawInstancedCalls', 'programSwitches', 'textureBinds', 'renderTargetAllocations', 'renderTargetResizes', 'packageDecodes', 'runtimeSemanticCompiles', 'graphCloneOperations', 'graphNodesCloned',
  'planInstantiations', 'geometryTransforms', 'geometryMerges', 'geometryConstructed', 'materialsConstructed', 'object3dConstructed', 'resourcesDisposed', 'vfxEmissions', 'vfxPoolGrowth', 'domMutations', 'layoutReads', 'authoredAdmissionJobs'];

export async function runCounters({ page, out, seconds = 60, log = () => {} }) {
  const started = await page.evaluate(pageCountersStart, COUNTER_FIELDS);
  if (!started.ok) { log(`counters: ${started.why}`); return { ok: false, why: started.why }; }
  await sleep(seconds * 1000);
  const res = await page.evaluate(pageCountersStop);
  writeFileSync(path.join(out, 'counters.json'), JSON.stringify(res));
  log(`counters: ${res.rows.length} frames`);
  return { ok: true, file: 'counters.json', frames: res.rows.length };
}

// ---- in-page: wasted-work ledger (built then thrown away, and was it rebuilt?) ------------------
// three.js registers a 'dispose' listener on a geometry / texture the first time it reaches the GPU,
// so that registration is the upload and dispose() is the throw-away. A signature that is uploaded
// again after its dispose was rebuilt. Programs are read from renderer.info.programs by cacheKey.
function pageWasteStart() {
  const owner = window.SF.registry.get('render'); const r = owner.renderer; const scene = owner.scene; const S = window.SF.state;
  let geoProto = null; let texProto = null;
  scene.traverse((o) => {
    if (!geoProto && o.geometry && o.geometry.isBufferGeometry) { let p = Object.getPrototypeOf(o.geometry); while (p && !Object.prototype.hasOwnProperty.call(p, 'computeBoundingSphere')) p = Object.getPrototypeOf(p); geoProto = p; }
    const m = o.material && (Array.isArray(o.material) ? o.material[0] : o.material);
    if (!texProto && m && m.map && m.map.isTexture) { let p = Object.getPrototypeOf(m.map); while (p && !Object.prototype.hasOwnProperty.call(p, 'transformUv')) p = Object.getPrototypeOf(p); texProto = p; }
  });
  if (!geoProto) return { ok: false, why: 'no BufferGeometry prototype found' };
  const W = { on: true, ev: [], resid: [], progs: [], seenProg: new Map(), geoProto, texProto, t0: performance.now() };
  window.__fcWaste = W;
  const gsig = (g) => { const a = g.attributes || {}; const pos = a.position; return `${pos ? pos.count : 0}v/${g.index ? g.index.count : 0}i/${Object.keys(a).sort().join(',')}/${String(g.name || '').replace(/\d+/g, '#').slice(0, 40)}/${g.boundingSphere ? g.boundingSphere.radius.toFixed(2) : '-'}`; };
  const gbytes = (g) => { let b = 0; const a = g.attributes || {}; for (const k in a) { const arr = a[k] && a[k].array; if (arr) b += arr.byteLength; } if (g.index && g.index.array) b += g.index.array.byteLength; return b; };
  const tsig = (t) => { const im = t.image || {}; return `${t.source ? t.source.uuid.slice(0, 8) : '-'}/${im.width || 0}x${im.height || 0}/${String(t.name || '').slice(0, 40)}`; };
  const push = (k, kind, sig, extra) => { if (W.on && W.ev.length < 60000) W.ev.push([+performance.now().toFixed(1), k, kind, sig, extra | 0]); };
  const gAdd = geoProto.addEventListener; const gDisp = geoProto.dispose;
  geoProto.addEventListener = function (type, fn) { if (type === 'dispose') { try { push('up', 'geo', gsig(this), gbytes(this)); } catch (_) { /* ledger only */ } } return gAdd.call(this, type, fn); };
  geoProto.dispose = function () { try { push('dis', 'geo', gsig(this), this._listeners && this._listeners.dispose && this._listeners.dispose.length ? 1 : 0); } catch (_) { /* ledger only */ } return gDisp.call(this); };
  W.restore = () => { delete geoProto.addEventListener; geoProto.dispose = gDisp; };
  if (texProto) {
    const tDisp = texProto.dispose; const tAdd = texProto.addEventListener || Object.getPrototypeOf(texProto).addEventListener;
    texProto.addEventListener = function (type, fn) { if (type === 'dispose') { try { push('up', 'tex', tsig(this), ((this.image && this.image.width) | 0) * ((this.image && this.image.height) | 0) * 4); } catch (_) { /* ledger only */ } } return tAdd.call(this, type, fn); };
    texProto.dispose = function () { try { push('dis', 'tex', tsig(this), this._listeners && this._listeners.dispose && this._listeners.dispose.length ? 1 : 0); } catch (_) { /* ledger only */ } return tDisp.call(this); };
    const prev = W.restore; W.restore = () => { prev(); delete texProto.addEventListener; texProto.dispose = tDisp; };
  }
  for (const p of r.info.programs) W.seenProg.set(p.id, p.cacheKey);
  W.cache = []; let cacheSize = null;
  import('/src/render/staticBatchGeometryCache.js').then((m) => { cacheSize = m.staticBatchGeometryCacheSize; }).catch(() => {});
  let lastSec = 0;
  const loop = (now) => {
    if (!W.on) return;
    const list = r.info.programs;
    if (list.length !== W.lastProgLen || true) {
      for (let i = list.length - 1; i >= 0; i--) { const p = list[i]; if (W.seenProg.has(p.id)) continue; W.seenProg.set(p.id, p.cacheKey); let h = 0; const ck = String(p.cacheKey); for (let j = 0; j < ck.length; j++) h = (h * 31 + ck.charCodeAt(j)) | 0; W.progs.push([+now.toFixed(1), p.id, h, String(p.name || '').slice(0, 60), ck.length]); }
    }
    if (now - lastSec >= 1000) {
      lastSec = now;
      try { if (cacheSize) W.cache.push([+now.toFixed(0), cacheSize()]); } catch (_) { /* ledger only */ }
      try { const m = r.__sfResidencyManager || owner._residencyManager; const sn = m && m.snapshot ? m.snapshot() : null;
        W.resid.push([+now.toFixed(0), sn ? JSON.parse(JSON.stringify(sn, (k, v) => (typeof v === 'object' && v && !Array.isArray(v) && k && Object.keys(v).length > 24 ? undefined : v))) : null,
          r.info.memory.geometries, r.info.memory.textures, list.length, S.entities ? S.entities.size : 0]); } catch (_) { /* ledger only */ }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return { ok: true, tex: !!texProto };
}
function pageWasteStop() {
  const W = window.__fcWaste; if (!W) return null; W.on = false; try { W.restore(); } catch (_) { /* ledger only */ }
  const r = window.SF.registry.get('render').renderer;
  const live = new Map(); for (const p of r.info.programs) { const ck = String(p.cacheKey); live.set(ck, (live.get(ck) || 0) + 1); }
  return { t0: W.t0, ev: W.ev, resid: W.resid, progs: W.progs, cache: W.cache, liveProgramDuplicateKeys: [...live.values()].filter((n) => n > 1).length, livePrograms: r.info.programs.length };
}
export async function wasteStart({ page, log = () => {} }) { const res = await page.evaluate(pageWasteStart); log(`waste ledger: ${JSON.stringify(res)}`); return res; }
export async function wasteStop({ page, out, log = () => {} }) {
  const res = await page.evaluate(pageWasteStop); if (!res) return { ok: false };
  writeFileSync(path.join(out, 'waste.json'), JSON.stringify(res));
  log(`waste ledger: ${res.ev.length} events, ${res.progs.length} new programs`);
  return { ok: true, file: 'waste.json', events: res.ev.length };
}

// ---- in-page: live dynamic-resolution A/B. The governor's scale is pinned for alternating blocks of
// the real fight and the frame callback / frame interval are read for each, so the question "does
// lower resolution make this machine's frames arrive sooner" is answered on the live route.
async function pageDrsAB(opts) {
  const owner = window.SF.registry.get('render'); const S = window.SF.state; const perf = S.perfRuntime; const R = S.render;
  const original = R.dynResScale; let pinned = original; const rows = []; const sample = {};
  Object.defineProperty(R, 'dynResScale', { configurable: true, enumerable: true, get() { return pinned; }, set() { /* pinned for the A/B */ } });
  let block = -1; let blockStart = 0; let last = 0; let on = true;
  const loop = (now) => {
    if (!on) return;
    let cb = 0; let rnd = 0; if (perf && perf.readFrameSample) { const sm = perf.readFrameSample(sample); cb = sm.callbackMs || 0; rnd = sm.renderMs || 0; }
    if (block >= 0 && now - blockStart > opts.settleMs) rows.push([block, pinned, +(now - last).toFixed(1), +cb.toFixed(2), +rnd.toFixed(2), (R.worldSubmittedFrames | 0)]);
    last = now; requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  for (let i = 0; i < opts.scales.length; i++) { pinned = opts.scales[i]; try { owner._applySize(); } catch (_) { /* A/B only */ } block = i; blockStart = performance.now(); await new Promise((res) => setTimeout(res, opts.blockMs)); }
  on = false;
  delete R.dynResScale; R.dynResScale = original; try { owner._applySize(); } catch (_) { /* A/B only */ }
  let ships = 0; try { for (const e of S.entities.values()) if (e && e.type === 'ship') ships++; } catch (_) { /* A/B only */ }
  return { rows, ships, frameCap: R.frameCap, original };
}
export async function runDrsAB({ page, out, log = () => {}, scales = [1, 0.6, 1, 0.6, 1, 0.6, 1, 0.6, 1, 0.6], blockMs = 6000, settleMs = 1200 }) {
  const res = await page.evaluate(pageDrsAB, { scales, blockMs, settleMs });
  writeFileSync(path.join(out, 'drs-ab.json'), JSON.stringify(res));
  const q = (a, x) => { const s2 = [...a].sort((u, v) => u - v); return s2.length ? s2[Math.min(s2.length - 1, Math.floor(x * s2.length))] : NaN; };
  const summary = {};
  for (const sc of [...new Set(scales)]) {
    // one row per drawn frame
    const sel = []; let lastF = -1; let acc = 0;
    for (const r of res.rows) { if (r[1] !== sc) { lastF = -1; acc = 0; continue; } acc += r[2]; if (r[5] !== lastF) { if (lastF !== -1) sel.push([acc, r[3], r[4]]); lastF = r[5]; acc = 0; } }
    summary[sc] = { frames: sel.length, dtP50: q(sel.map((r) => r[0]), 0.5), dtP95: q(sel.map((r) => r[0]), 0.95), late45: +(sel.filter((r) => r[0] >= 45).length / Math.max(1, sel.length)).toFixed(3), cbP50: q(sel.map((r) => r[1]), 0.5), cbP95: q(sel.map((r) => r[1]), 0.95), renderP50: q(sel.map((r) => r[2]), 0.5) };
  }
  log(`drs A/B: ${JSON.stringify(summary)}`);
  return { file: 'drs-ab.json', summary };
}

// ---- what does the frame wait for? (engine-target.md section 4, trial 1) ----------------------
// A ordinary; B draw calls swallowed; C the world at 640x360; D ordinary with a spare thread burning
// 5 ms of every 1/60 s. Each round is A B C D A, so each has two ordinary blocks to size the noise.
export const WAIT_ROUND = Object.freeze(['A', 'B', 'C', 'D', 'A']);

export function pageWaitInstall() {
  const owner = window.SF.registry.get('render'); const S = window.SF.state; const R = S.render; const perf = S.perfRuntime;
  if (!perf?.readFrameSample || !owner?.renderer || !owner._frameExtent) return { ok: false, why: 'no live renderer to read' };
  const gl = owner.renderer.getContext(); const multi = gl.getExtension?.('WEBGL_multi_draw') || null;
  const draws = [[gl, ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']],
    [multi, ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']]];
  const swallowed = [];
  const unswallow = () => { for (const [target, name, own, value] of swallowed.splice(0)) { if (own) target[name] = value; else delete target[name]; } };
  const swallow = () => {
    for (const [target, names] of draws) {
      if (!target) continue;
      for (const name of names) {
        if (typeof target[name] !== 'function') continue;
        swallowed.push([target, name, Object.prototype.hasOwnProperty.call(target, name), target[name]]);
        target[name] = () => {};
      }
    }
  };
  const original = R.dynResScale; let pinned = original;
  Object.defineProperty(R, 'dynResScale', { configurable: true, enumerable: true, get: () => pinned, set: () => { /* held for the trial */ } });
  const burn = URL.createObjectURL(new Blob([
    'let next=performance.now();(function beat(){const end=performance.now()+5;while(performance.now()<end);next=Math.max(next+1000/60,performance.now());setTimeout(beat,next-performance.now());})();',
  ], { type: 'text/javascript' }));
  let worker = null; let on = true; let lastFrame = null; let lastGpu = null; const sample = {};
  const got = { renderMs: [], callbackMs: [], stepMs: [], gpuMs: [] };
  const fighting = () => S.mode === 'flight' && (S.run ? S.run.phase === 'active' : true);
  const loop = () => {
    if (!on) return;
    const frame = R.worldSubmittedFrames | 0;
    if (frame !== lastFrame) {
      lastFrame = frame;
      if (fighting()) { const s = perf.readFrameSample(sample); got.renderMs.push(s.renderMs || 0); got.callbackMs.push(s.callbackMs || 0); }
    }
    const gpu = R.gpuTimers;
    if (gpu?.enabled && gpu.frameTotalSeq() !== lastGpu) { lastGpu = gpu.frameTotalSeq(); if (lastGpu > 0 && fighting()) got.gpuMs.push(gpu.frameTotalMs()); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  // Step time comes from the sim worker's last reply; a main-thread sim reports on the frame sample.
  const steps = setInterval(() => {
    if (!fighting()) return;
    const work = window.SF.simLaneDiag?.()?.lastReplyWork;
    if (work?.stepsExecuted > 0 && Number.isFinite(work.stepsMs)) { got.stepMs.push(work.stepsMs / work.stepsExecuted); return; }
    const s = perf.readFrameSample(sample);
    if (s.stepsThisFrame > 0) got.stepMs.push(s.simMs / s.stepsThisFrame);
  }, 200);
  const restore = () => { unswallow(); worker?.terminate(); worker = null; pinned = original; };
  window.__fcWait = {
    set(state) {
      restore();
      const extent = owner._frameExtent;
      if (state === 'B') swallow();
      // Content height is the plan's scale of the buffer, so this pins the world to 360 lines.
      if (state === 'C') pinned = Math.min(1, 360 / (extent.scale * extent.bufferHeight));
      if (state === 'D') worker = new Worker(burn);
      owner._applySize();
      const target = R.renderGraph?.sceneTarget;
      return { state, world: target ? [target.width, target.height] : null };
    },
    reset() { for (const list of Object.values(got)) list.length = 0; },
    collect() { return Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.slice()])); },
    stop() {
      restore(); on = false; clearInterval(steps); URL.revokeObjectURL(burn);
      delete R.dynResScale; R.dynResScale = original; owner._applySize();
      delete window.__fcWait;
    },
  };
  return { ok: true, gpuTimer: R.gpuTimers?.enabled === true };
}

const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? +s[Math.floor(s.length / 2)].toFixed(3) : null; };
const mean = (a) => { const s = a.filter(Number.isFinite); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : null; };

/**
 * The trial's table, applied to its blocks (`{ round, state, renderMs }`). A change counts only if it
 * has the same sign every round and beats the gap between that round's two ordinary blocks. When two
 * rows are true the one that explains more of the draw time wins; when none is, the default is pixels.
 */
export function readFrameWait(blocks) {
  const rounds = [...new Set(blocks.map((b) => b.round))].map((round) => blocks.filter((b) => b.round === round));
  const effect = (state) => {
    const rows = rounds.map((round) => {
      const ordinary = round.filter((b) => b.state === 'A').map((b) => b.renderMs);
      const under = round.find((b) => b.state === state)?.renderMs;
      const base = mean(ordinary);
      if (ordinary.length < 2 || !(base > 0) || !Number.isFinite(under)) return null;
      return { change: (under - base) / base, gap: Math.abs(ordinary[0] - ordinary[1]) / base };
    }).filter(Boolean);
    const changes = rows.map((r) => r.change);
    const counts = rows.length === rounds.length && rows.length > 0
      && (changes.every((c) => c > 0) || changes.every((c) => c < 0))
      && rows.every((r) => Math.abs(r.change) > r.gap);
    return { change: rows.length ? +mean(changes).toFixed(3) : null, counts, changes: changes.map((c) => +c.toFixed(3)), read: rows.length === rounds.length && rows.length > 0 };
  };
  const B = effect('B'), C = effect('C'), D = effect('D');
  const cutB = B.counts && B.change <= -0.3, cutC = C.counts && C.change <= -0.3;
  const flatB = B.read && B.changes.every((c) => c > -0.2);
  const found = [];
  if (cutB && cutC) found.push({ verdict: 'pixels', weight: Math.min(-B.change, -C.change), build: 'solid shader, light map, final image' });
  if (cutB && !cutC) found.push({ verdict: 'number of calls', weight: -B.change, build: 'table of parts; trial 5 opens' });
  if (flatB) found.push({ verdict: 'our own code', weight: 1 + Math.min(0, B.change), build: 'table of parts and the end of scene walks' });
  if (D.counts && D.change >= 0.2) found.push({ verdict: 'threads fight for the chip', weight: D.change, build: 'simulation cost, then consider moving drawing to its own thread' });
  found.sort((a, b) => b.weight - a.weight);
  const pick = found[0] || { verdict: 'pixels', build: 'solid shader, light map, final image' };
  return { verdict: pick.verdict, build: pick.build, unclear: !found.length, B, C, D };
}

// Package watts (processor and its built-in graphics) once a second from the Windows energy meter.
function samplePackageWatts(log) {
  const samples = [];
  if (process.platform !== 'win32') return { mean: () => null, stop() {} };
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Get-Counter -Counter '\\Energy Meter(RAPL_Package0_PKG)\\Power' -SampleInterval 1 -Continuous | ForEach-Object { [Console]::Out.WriteLine($_.CounterSamples[0].CookedValue) }"],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  child.on('error', (error) => log(`watts unavailable: ${error.message}`));
  let tail = '';
  child.stdout.on('data', (chunk) => {
    const lines = (tail + chunk).split(/\r?\n/); tail = lines.pop();
    for (const line of lines) { const milliwatts = Number(line.replace(',', '.')); if (line && milliwatts > 0) samples.push([Date.now(), milliwatts / 1000]); }
  });
  return {
    mean(from, to) { const w = mean(samples.filter(([t]) => t >= from && t <= to).map((r) => r[1])); return w == null ? null : +w.toFixed(1); },
    stop() { child.kill(); },
  };
}

export async function runFrameWait({ page, out, log = () => {}, rounds = 4, blockMs = 8000, settleMs = 1500 }) {
  const installed = await page.evaluate(pageWaitInstall);
  if (!installed.ok) { log(`wait: ${installed.why}`); return { ok: false, why: installed.why }; }
  if (!installed.gpuTimer) log('wait: no GPU timer on this build or driver; graphics time will be empty');
  const watts = samplePackageWatts(log);
  const blocks = [];
  try {
    for (let round = 1; round <= rounds; round++) {
      for (const state of WAIT_ROUND) {
        const set = await page.evaluate((s) => window.__fcWait.set(s), state);
        await sleep(settleMs);
        await page.evaluate(() => window.__fcWait.reset());
        const from = Date.now();
        await sleep(blockMs - settleMs);
        const to = Date.now();
        const got = await page.evaluate(() => window.__fcWait.collect());
        const block = { round, state, world: set.world, frames: got.renderMs.length, renderMs: median(got.renderMs),
          callbackMs: median(got.callbackMs), stepMs: median(got.stepMs), gpuMs: median(got.gpuMs), watts: watts.mean(from, to) };
        blocks.push(block);
        log(`wait ${round} ${state}: draw ${block.renderMs} ms, page ${block.callbackMs} ms, step ${block.stepMs} ms, graphics ${block.gpuMs} ms, ${block.watts} W (${block.frames} frames, world ${block.world?.join('x')})`);
      }
    }
  } finally {
    watts.stop();
    await page.evaluate(() => window.__fcWait?.stop()).catch(() => {});
  }
  const result = readFrameWait(blocks);
  writeFileSync(path.join(out, 'frame-wait.json'), JSON.stringify({ ...result, blocks }, null, 1));
  log(`wait: ${result.unclear ? 'UNCLEAR (repeat once, then take the default)' : 'result'}: ${result.verdict} -> build ${result.build}. Draw time under B ${result.B.change}, C ${result.C.change}, D ${result.D.change}`);
  return { ok: true, file: 'frame-wait.json', verdict: result.verdict, unclear: result.unclear };
}
