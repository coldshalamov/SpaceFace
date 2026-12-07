import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MARKER = { left: 888, top: 160, width: 144, height: 3 };

export async function armSmoothDisplayWitness(page, { exe, hwnd, out, seconds }) {
  const offset = await page.evaluate(({ marker, capacity }) => {
    const { state, THREE, registry } = window.SF;
    const render = state.render;
    const renderer = render.renderer;
    const canvas = renderer.domElement;
    const box = canvas.getBoundingClientRect();
    const pixelRatio = window.devicePixelRatio;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      depthTest: false, depthWrite: false,
      uniforms: { left: { value: marker.left }, frameId: { value: 0 } },
      vertexShader: 'precision highp float; in vec3 position; void main() { gl_Position = vec4(position, 1.0); }',
      fragmentShader: `precision highp float;
        precision highp int;
        uniform float left;
        uniform uint frameId;
        out vec4 color;
        void main() {
          uint cell = uint(floor((gl_FragCoord.x - left) / 3.0));
          if (cell < 8u) {
            color = (cell & 1u) == 0u ? vec4(1.0, 0.0, 1.0, 1.0) : vec4(0.0, 1.0, 1.0, 1.0);
          } else {
            uint checkByte = (frameId ^ (frameId >> 8u) ^ (frameId >> 16u) ^ (frameId >> 24u)) & 255u;
            uint bit = cell < 40u ? (frameId >> (cell - 8u)) & 1u : (checkByte >> (cell - 40u)) & 1u;
            color = vec4(float(bit), float(bit), float(bit), 1.0);
          }
        }`,
    });
    const scene = new THREE.Scene();
    const camera = new THREE.Camera();
    const quad = new THREE.Mesh(geometry, material);
    quad.frustumCulled = false;
    scene.add(quad);
    renderer.compile(scene, camera);
    const viewport = new THREE.Vector4();
    const rows = [];
    const inputs = [];
    let error;
    const captureInput = event => {
      if (window.__sm?.seg !== 1 || event.repeat || inputs.length >= 2048) return;
      if (event.type === 'mousedown' || event.type === 'mouseup') {
        if (event.button !== 0 || event.target !== canvas) return;
      } else if (!['KeyA', 'KeyD', 'KeyS', 'KeyW', 'KeyF', 'Space'].includes(event.code)) return;
      inputs.push({ type: event.type, code: event.code, timeStamp: event.timeStamp, handlerMs: performance.now(),
        trusted: event.isTrusted, tick: state.tick });
    };
    const events = ['keydown', 'keyup', 'mousedown', 'mouseup'];
    for (const type of events) window.addEventListener(type, captureInput, true);

    function drawMarker(frameId) {
      const scale = renderer.getPixelRatio();
      if (canvas.width !== Math.round(box.width * pixelRatio) || canvas.height !== Math.round(box.height * pixelRatio)
          || renderer.getRenderTarget()) throw new Error('Final canvas coordinates do not match the physical capture region');
      const autoClear = renderer.autoClear;
      const autoReset = renderer.info.autoReset;
      const scissorTest = renderer.getScissorTest();
      renderer.getViewport(viewport);
      material.uniforms.frameId.value = frameId;
      renderer.autoClear = false;
      renderer.info.autoReset = false;
      renderer.setScissorTest(false);
      renderer.setViewport(marker.left / scale, (canvas.height - marker.top - marker.height) / scale,
        marker.width / scale, marker.height / scale);
      try { renderer.render(scene, camera); }
      finally {
        renderer.setViewport(viewport);
        renderer.setScissorTest(scissorTest);
        renderer.autoClear = autoClear;
        renderer.info.autoReset = autoReset;
      }
    }

    // Verify the byte colors before the judged window. This synchronous readback is never
    // used in a measured frame. It also pays the marker program and geometry's first draw.
    drawMarker(0x08c0ff2a);
    const gl = renderer.getContext();
    const pixels = new Uint8Array(6 * 4);
    gl.readPixels(marker.left, canvas.height - marker.top - 2, 6, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (pixels[0] !== 255 || pixels[1] !== 0 || pixels[2] !== 255
        || pixels[12] !== 0 || pixels[13] !== 255 || pixels[14] !== 255) {
      throw new Error(`Unexpected marker pixels ${Array.from(pixels).join(',')}`);
    }

    const sampleActor = (id, role) => {
      const actor = render.combatActors?.entities.get(id);
      const entity = state.entities.get(id);
      const mesh = render.meshes?.get(id);
      if (!mesh?.visible || !entity && !actor) return null;
      const origin = registry.get('render')?._frameMembrane?.origin;
      return { id, role, generation: actor?.occupantGeneration ?? entity?.occupantGeneration,
        x: mesh.position.x + (origin?.x ?? 0), z: mesh.position.z + (origin?.z ?? 0), yaw: mesh.rotation.y,
        speed: Math.hypot(actor?.vel?.x ?? entity?.vel?.x ?? 0, actor?.vel?.z ?? entity?.vel?.z ?? 0) };
    };
    const hook = sourceRender => {
      if (error || window.__sm?.seg !== 1 || rows.length >= capacity) return;
      if (sourceRender !== render) {
        error = 'World renderer lease changed during the display capture';
        return;
      }
      try {
        const frameId = render.worldSubmittedFrames;
        const t = performance.now();
        const line = render.combatLine?.tether;
        const player = sampleActor(state.playerId, 'player');
        const actors = player ? [player] : [];
        if (line) {
          const anchor = sampleActor(line.targetId, 'anchor');
          if (anchor?.generation === line.targetGeneration) actors.push(anchor);
        }
        let nearest = null;
        let nearestDistance = 800 ** 2;
        if (player && render.combatActors?.active) {
          for (const actor of render.combatActors.entities.values()) {
            if (actor.type !== 'ship' || actor.isPlayer || actor.id === line?.targetId) continue;
            const distance = (actor.pos.x - player.x) ** 2 + (actor.pos.z - player.z) ** 2;
            if (distance < nearestDistance && render.meshes?.get(actor.id)?.visible) {
              nearest = actor.id;
              nearestDistance = distance;
            }
          }
        }
        const threat = nearest == null ? null : sampleActor(nearest, 'threat');
        if (threat) actors.push(threat);
        // The simulation can continue while the boot veil fades or a hold plate covers the canvas.
        const veil = document.getElementById('boot-overlay');
        const cover = veil && veil.style.display !== 'none' ? 'boot'
          : document.getElementById('sf-world-hold') ? 'world-hold'
          : document.getElementById('sf-focus-pause') ? 'focus-pause'
          : null;
        drawMarker(frameId);
        rows.push({ frameId, t, simTime: state.simTime, tick: state.tick, worldEpoch: render.combatActors?.epoch,
          coverageTick: render.combatActors?.coverageTick, graphicsGeneration: render.presentedContextGeneration,
          revealed: Number.isFinite(render.loadSession?.paint?.firstPlayableFrameAt) && render.loadSession?.paint?.firstPlayableFrameAt <= t, cover,
          live: state.mode === 'flight' && state.timeScale > 0 && state.entities.get(state.playerId)?.alive !== false
            && render.loadSession?.veil?.holdsSim !== true && !state.ui?.screenStack?.length,
          actors, line: line ? { targetId: line.targetId, generation: line.targetGeneration,
            attachmentId: line.attachmentId, length: line.restLength } : null,
          shots: state.weaponVfxProjectiles?.filter(row => row.ownerId === state.playerId)
            .map(row => `${row.id}:${row.occupantGeneration}`) ?? [], markerCpuMs: performance.now() - t });
      } catch (failure) { error = String(failure.message ?? failure); }
    };
    window.__SF_WORLD_DRAW_WITNESS__ = hook;
    window.__smFinishDisplayWitness = () => {
      if (window.__SF_WORLD_DRAW_WITNESS__ === hook) delete window.__SF_WORLD_DRAW_WITNESS__;
      for (const type of events) window.removeEventListener(type, captureInput, true);
      geometry.dispose();
      material.dispose();
      delete window.__smFinishDisplayWitness;
      return { timeOrigin: performance.timeOrigin, rows, inputs, error, overflow: rows.length >= capacity };
    };
    return { x: Math.round(box.left * pixelRatio) + marker.left, y: Math.round(box.top * pixelRatio) + marker.top };
  }, { marker: MARKER, capacity: 180 + Math.ceil(seconds * 65) });
  const captureFile = join(out, 'display-dxgi.ndjson');
  const child = spawn(exe, ['--client-hwnd', hwnd, '--x', String(offset.x), '--y', String(offset.y),
    '--seconds', String(Math.min(600, 320 + seconds)), '--out', captureFile], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let error = '';
  child.stdin.on('error', () => {});
  child.stderr.on('data', data => { if (error.length < 800) error += String(data).slice(0, 800 - error.length); });
  const ended = new Promise(resolve => {
    child.once('error', failure => resolve({ code: null, error: failure.message }));
    child.once('close', code => resolve({ code, error }));
  });
  let stopped = null;
  return {
    finish(window) {
      stopped ??= (async () => {
        child.stdin.end('x');
        const browser = await page.evaluate(() => window.__smFinishDisplayWitness?.()).catch(() => null);
        const result = await ended;
        if (!browser) return { ok: false, reason: 'Page marker record unavailable', ...result };
        writeFileSync(join(out, 'display-world-frames.json'), JSON.stringify(browser));
        const native = result.code === null ? []
          : readFileSync(captureFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
        if (result.code !== 0) return { ok: false, reason: 'Desktop duplication failed', ...result,
          nativeError: native.find(row => row.kind === 'error') };
        return summarizeDisplayWitness(native, browser, window);
      })();
      return stopped;
    },
  };
}

const FILETIME_UNIX_OFFSET = 116444736000000000n;

export function summarizeDisplayWitness(native, browser, window) {
  const start = native.find(row => row.kind === 'calibration' && row.boundary === 'start');
  const end = native.find(row => row.kind === 'calibration' && row.boundary === 'end');
  const output = native.find(row => row.kind === 'output');
  const nativeSummary = native.find(row => row.kind === 'summary');
  if (!start || !end || !output || !nativeSummary || !window || browser.error || browser.overflow) {
    return { ok: false, reason: browser.error ?? 'Missing or incomplete capture data', output, nativeSummary };
  }
  const utc = row => Number(BigInt(row.utcFileTime100ns) - FILETIME_UNIX_OFFSET) / 10000;
  const pageClock = qpc => (utc(start) - browser.timeOrigin) + (qpc - start.qpc) * 1000 / start.qpcFrequency;
  const clockDriftMs = (utc(end) - browser.timeOrigin) - pageClock(end.qpc);
  const config = { qpcHz: start.qpcFrequency, clockDriftMs, refreshHz: output.refreshNumerator / output.refreshDenominator };
  const byId = new Map(browser.rows.map(row => [row.frameId, row]));
  const intervals = [];
  const gaps = [];
  const holds = [];
  const lateSource = [];
  const seen = new Map();
  let unobserved = 0;
  let unqualifiedFrames = 0;
  let foregroundLostUpdates = 0;
  let previous = null;
  let displayed = 0;
  let firstAt = null;
  let lastAt = null;
  for (const row of native) {
    if (row.kind !== 'frame') continue;
    const t = pageClock(row.qpc);
    if (t < window.start || t > window.end) continue;
    if (row.foreground === false) foregroundLostUpdates++;
    if (!(row.foreground && row.valid) || !byId.has(row.frameId) || row.accumulatedFrames !== 1) {
      unobserved += Math.max(1, row.accumulatedFrames - 1);
      previous = null;
      seen.clear();
      continue;
    }
    const source = byId.get(row.frameId);
    const qualifies = source.revealed === true && source.cover === null;
    if (!qualifies) unqualifiedFrames++;
    if (!source.live || !qualifies) {
      previous = null;
      seen.clear();
      continue;
    }
    if (previous?.frameId === row.frameId) continue;
    const dt = previous ? t - previous.t : 0;
    if (dt > 0) {
      intervals.push(dt);
      if (dt >= 50) gaps.push({ from: previous.frameId, to: row.frameId, ms: dt });
    }
    const actorsPresent = new Set();
    for (const actor of source.actors) {
      const key = `${actor.role}:${actor.id}:${actor.generation}`;
      actorsPresent.add(key);
      const pose = seen.get(key);
      if (pose) {
        const moving = Math.hypot(actor.x - pose.x, actor.z - pose.z) > 0.01
          || Math.abs(actor.yaw - pose.yaw) > 0.0001;
        if (!moving && actor.speed > 0.5 && pose.speed > 0.5) {
          const sameMs = t - pose.t;
          if (sameMs >= 50 && !pose.hadHold) {
            holds.push({ role: actor.role, id: actor.id, from: pose.frameId, to: row.frameId, ms: sameMs });
            pose.hadHold = true;
          }
          continue;
        }
      }
      seen.set(key, { ...actor, t, frameId: row.frameId, hadHold: false });
    }
    for (const key of seen.keys()) if (!actorsPresent.has(key)) seen.delete(key);
    if (Number.isFinite(source.t)) lateSource.push(t - source.t);
    previous = { t, frameId: row.frameId };
    firstAt ??= t;
    lastAt = t;
    displayed++;
  }
  const summarize = values => {
    values.sort((a, b) => a - b);
    const p = fraction => values.length ? +values[Math.ceil(values.length * fraction) - 1].toFixed(3) : null;
    return { count: values.length, p95: p(0.95), p99: p(0.99), max: p(1) };
  };
  return { ok: displayed > 1 && unobserved === 0 && unqualifiedFrames === 0 && Math.abs(clockDriftMs) <= 2,
    basis: 'DXGI LastPresentTime with validated in-canvas frame ID', ...config, output, nativeSummary,
    displayed, unobserved, unqualifiedFrames, foregroundLostUpdates, firstAt, lastAt,
    liveWindowMs: firstAt === null ? 0 : lastAt - firstAt,
    displayedFps: lastAt > firstAt ? 1000 * (displayed - 1) / (lastAt - firstAt) : null,
    intervals: summarize(intervals), gaps50: gaps.length, worstGaps: gaps.sort((a, b) => b.ms - a.ms).slice(0, 8),
    motionHolds50: holds.length, firstHolds: holds.slice(0, 8), outputAfterDrawMs: summarize(lateSource),
    markerCpuMs: summarize(browser.rows.map(row => row.markerCpuMs)), inputEvents: browser.inputs.length };
}
