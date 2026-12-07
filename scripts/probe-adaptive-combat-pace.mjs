#!/usr/bin/env node
// Windowless diagnostic. Run from repo root with scripts/fleet/game-lock.mjs.
// --tape=<reference-input-tape.json> [--transfer] [--hardware] [--full-buffer] [--reverse]
// SF_CHROMIUM can point to an installed Chrome or Chromium executable.
// [--baseline-source=<manifest> [--candidate-source=<manifest>] | --repeat-steady | --adaptive-only | --live-profile | --ao-format | --deep-field-order | --rigid-normal-replay] [--out=<dir>]
// --steady-only: run just the one steady arm (no adaptive arm). --crowd-sampler: per-frame prepare/draw/calls/undrawn600 rows for scripts/perf-crowd.mjs.
// --exact-program-comparison: compare the two presented shader owners at the same steady pace.
// --compiled-world-replay: compare retained color, normal and shadow submissions on one frozen picture.
// --scene-gpu-split: add four color GPU queries for the frozen compiled world, with deck and actor draw omissions.
// --timeline-profile: bounded Chromium trace of active play, for offline Perfetto analysis.
// --worker-picture-profile: trace the mounted candidate through opening or handback, optionally with --candidate-source.
// --worker-picture-profile-proto: save the bounded tick-triggered trace for offline Perfetto attribution.
// --live-profile --profile-worker-picture: sample the window and authority with the worker canvas mounted.
// --compiled-world-comparison: compare compiled and ordinary world submission on matching full fights.
// --covered-reply-comparison: compare inline compatibility replies with the work moved off the picture task.
// --worker-picture-comparison: compare the window and worker picture owners on the same recorded fight.
// --worker-picture-source-pair: run both source-overlay arms through the worker picture owner.
// --require-active-rigid-batch: stop a candidate-first worker pair if the new path never submitted a batch.
// --require-native-hdr-clear: stop a candidate-first worker pair if the native clear guard never applied.
// --diagnostic-1024: keep the 1024×576 buffer used by the capped worker-route smoke test.
// --rigid-normal-witness: check frozen raster parity after the candidate's timed flight.
// --arrival-witness --hardware --full-buffer [--arrival-place=<placeId>]: picture run without cadence scoring.
// --deep-stream-witness: match Round 32 native arrivals to the authority tape's sibling witness.
// --packet-window: run the same Deep packet-picture workload on a native window canvas.
// --packet-frame-owner-pair: compare independent and ordinary-window scheduling on that same native canvas.
// --deep-stream-index=2: select a different zero-based reinforcement from a matched authority witness.
// --checkpoint-range=152:182: collect bounded actor checkpoints. Its timings are diagnostic only.
// --swarm-window-handback: fault the mounted worker and witness recovered native window motion.
// --trace-window-handback: record a short native Chromium trace around recovered input and draw.
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createGameState } from '../src/core/gameState.js';
import { applyQualityPreset } from '../src/core/videoSettingsDefaults.js';
import { startBenchServer } from './lib/benchServer.mjs';
import { requireGameLock } from './lib/gameLockOwnership.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { consumePageConditionValue, installCspSafePlaywrightPolling } from './lib/playwrightCspPolling.mjs';
import { PRESS_THROUGH_SCREENS } from './lib/playHand.mjs';
import { startSimulationWorkerProfile } from './lib/workerCpuProfile.mjs';
import { startBoundedDiagnosticTrace } from './lib/boundedDiagnosticTrace.mjs';
import { bootToMenu } from './player-truth/routes.mjs';

const args = process.argv.slice(2);
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-adaptive-combat-pace.mjs --tape=path/to/reference-input-tape.json');
const tapePath = args.find(arg => arg.startsWith('--tape='))?.slice(7);
if (!tapePath) throw new Error('Supply --tape=<reference-input-tape.json>');
const tapeText = await readFile(tapePath, 'utf8');
const tape = JSON.parse(tapeText);
const tapeSha256 = createHash('sha256').update(tapeText).digest('hex');
if (tape.schema !== 'spaceface.reference-input-tape.v1' || !tape.commands?.length) {
  throw new Error('Expected a recorded SpaceFace reference input tape');
}
const transfer = args.includes('--transfer');
const hardware = args.includes('--hardware');
const chromiumExecutable = process.env.SF_CHROMIUM;
const deliveryTrace = args.includes('--delivery-trace');
if (deliveryTrace && !transfer) throw new Error('--delivery-trace requires --transfer');
const adaptiveOnly = args.includes('--adaptive-only');
const steadyOnly = args.includes('--steady-only');
const crowdSampler = args.includes('--crowd-sampler');
const liveProfile = args.includes('--live-profile');
const timelineProfile = args.includes('--timeline-profile');
const baselineSource = args.find(arg => arg.startsWith('--baseline-source='))?.slice(18);
const candidateSource = args.find(arg => arg.startsWith('--candidate-source='))?.slice(19);
if (candidateSource && !baselineSource) throw new Error('--candidate-source requires a matched --baseline-source');
const rigidNormalWitness = args.includes('--rigid-normal-witness');
const gpuColorWitness = args.includes('--gpu-color-witness');
const retentionWitness = args.includes('--retention-witness');
const renderReplay = args.includes('--compiled-world-replay') ? 'compiledWorld'
  : args.includes('--ao-format') ? 'aoFormat'
  : args.includes('--deep-field-order') ? 'deepFieldOrder'
    : args.includes('--rigid-normal-replay') ? 'rigidNormal' : null;
if (gpuColorWitness && (!baselineSource || !candidateSource || liveProfile || renderReplay)) {
  throw new Error('--gpu-color-witness requires two explicit steady source arms');
}
const sceneGpuSplit = args.includes('--scene-gpu-split');
if (sceneGpuSplit && renderReplay !== 'compiledWorld') throw new Error('--scene-gpu-split requires --compiled-world-replay');
const arrivalWitness = args.includes('--arrival-witness');
if (rigidNormalWitness && (!baselineSource || !candidateSource || arrivalWitness || renderReplay || liveProfile)) {
  throw new Error('--rigid-normal-witness requires two explicit steady source arms');
}
const exactProgramComparison = args.includes('--exact-program-comparison');
const compiledWorldComparison = args.includes('--compiled-world-comparison');
const coveredReplyComparison = args.includes('--covered-reply-comparison');
const silicateOverflowComparison = args.includes('--silicate-overflow-comparison');
if ([exactProgramComparison, compiledWorldComparison, coveredReplyComparison, silicateOverflowComparison].filter(Boolean).length > 1) {
  throw new Error('Compare one runtime change per pair');
}
const renderSwitch = compiledWorldComparison ? 'compiledWorldDrawCommands'
  : exactProgramComparison ? 'exactPresentedProgramSelection'
    : coveredReplyComparison ? 'deferCoveredReplyPlayback'
      : silicateOverflowComparison ? 'foundrySilicateOverflowPool' : null;
// SF_RENDER_PATH for the page (src/runtime/renderPath.js): exact values only.
const renderPathArg = args.find(arg => arg.startsWith('--render-path='))?.slice('--render-path='.length);
if (renderPathArg !== undefined && !['legacy', 'lean'].includes(renderPathArg)) {
  throw new Error('--render-path must be legacy or lean');
}
const renderPath = renderPathArg ?? null;
const arrivalPlace = args.find(arg => arg.startsWith('--arrival-place='))?.slice('--arrival-place='.length) || null;
if (arrivalWitness && (!hardware || !args.includes('--full-buffer') || liveProfile || renderReplay)) {
  throw new Error('--arrival-witness requires --hardware --full-buffer and a live tape without profiling or render replay');
}
if (arrivalPlace && !arrivalWitness) throw new Error('--arrival-place requires --arrival-witness');
if (renderSwitch && (baselineSource || adaptiveOnly || liveProfile || renderReplay || arrivalWitness || args.includes('--repeat-steady'))) {
  throw new Error('A renderer comparison requires two steady arms from one source');
}
if (timelineProfile && (baselineSource || renderSwitch || liveProfile || arrivalWitness || adaptiveOnly)) {
  throw new Error('Timeline attribution needs one steady source and no concurrent profiler');
}
const output = args.find(arg => arg.startsWith('--out='))?.slice(6)
  || (renderReplay ? `.devshots/runtime-graphics-replay/${renderReplay}`
    : liveProfile || timelineProfile ? '.devshots/runtime-live-profile/browser'
      : arrivalWitness ? '.devshots/adaptive-combat-pace/arrival' : '.devshots/adaptive-combat-pace/browser');
const fullBuffer = renderReplay || liveProfile || timelineProfile || args.includes('--full-buffer');
const diagnostic1024 = args.includes('--diagnostic-1024');
if (fullBuffer && diagnostic1024) throw new Error('--diagnostic-1024 requires a standalone diagnostic size');
const viewport = fullBuffer ? { width: 1536, height: 864 }
  : diagnostic1024 ? { width: 1024, height: 576 } : { width: 1280, height: 720 };
const deviceScaleFactor = fullBuffer ? 1.25 : 1;
const report = { tape: tapePath, tapeSha256,
  seed: tape.seed, wave: tape.wave, viewport, deviceScaleFactor,
  requestedBackend: hardware ? 'D3D11' : 'SwiftShader',
  transport: transfer ? 'transfer' : 'shared', liveProfile, timelineProfile, deliveryTrace, rigidNormalWitness,
  baselineSource, candidateSource, renderSwitch, ...(renderPath ? { renderPath } : {}),
  status: 'running', arms: [] };
if (arrivalWitness) report.arrivalWitness = { timingScored: false, source: 'accepted-combat-actors' };
const { chromium } = await loadPlaywright({ disposableScratch: true });
process.env.SPACEFACE_TEST_VISIBLE = '0';
await mkdir(output, { recursive: true });

async function writeReport() {
  const pendingPath = join(output, `report-${process.pid}.tmp`);
  await writeFile(pendingPath, JSON.stringify(report, null, 2));
  await rename(pendingPath, join(output, 'report.json'));
}

async function captureReferenceTimeline(page, arm) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const finish = await startBoundedDiagnosticTrace(cdp,
      ['toplevel', 'blink.user_timing'],
      { maxBytes: 8 * 1024 * 1024, maxEvents: 36_000 });
    let start;
    let end;
    let trace;
    try {
      start = await withinProbeTime('Start timeline markers', 3_000, () => page.evaluate(() => {
        const { state } = window.SF;
        performance.mark('sf.reference.begin');
        window.__referenceTimelineActive = true;
        return { tick: state.tick, at: performance.now(), phase: state.run.phase };
      }));
      await new Promise(resolve => setTimeout(resolve, 2_500));
    } finally {
      try {
        end = await withinProbeTime('End timeline markers', 3_000, () => page.evaluate(() => {
          const { state } = window.SF;
          window.__referenceTimelineActive = false;
          performance.mark('sf.reference.end');
          return { tick: state.tick, at: performance.now(), phase: state.run.phase };
        }));
      } finally { trace = await finish(); }
    }
    if (start.phase !== 'active' || end.phase !== 'active' || end.tick <= start.tick ||
        !trace.events.some(event => event.name === 'sf.reference.submit')) {
      throw new Error('The bounded timeline did not witness active flight and a world submission');
    }
    const file = `${arm.label}-timeline.json`;
    await writeFile(join(output, file), JSON.stringify({ traceEvents: trace.events }));
    return { file, eventCount: trace.events.length, sourceBytes: trace.bytes, start, end };
  } finally {
    await cdp.detach().catch(() => {});
  }
}

function withinProbeTime(label, timeoutMs, operation) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs} ms`)), timeoutMs);
  });
  return Promise.race([Promise.resolve().then(operation), timeout]).finally(() => clearTimeout(timer));
}

function requireHardwareD3D11(backend) {
  if (typeof backend !== 'string' || !/\b(?:Direct3D\s*11|D3D11)\b/i.test(backend)
      || !/\b(?:Intel|NVIDIA|AMD|ATI|Radeon|Qualcomm|Adreno)\b/i.test(backend)
      || /swiftshader|llvmpipe|lavapipe|softpipe|swrast|software|basic render|microsoft basic|virtualbox|vmware|\b(?:warp|cpu)\b/i.test(backend)) {
    throw new Error(`Expected a hardware D3D11 renderer, got ${backend || 'no renderer identification'}`);
  }
}

function summarizeFrames(rows, proof, origin) {
  if (proof?.status !== 'complete') return null;
  const start = proof.start.wallMs - origin;
  const end = proof.comparison.wallMs - origin;
  const window = rows.filter(row => row.at >= start && row.at <= end);
  const gaps = window.slice(1).map((row, i) => row.at - window[i].at).sort((a, b) => a - b);
  const percentile = p => gaps[Math.min(gaps.length - 1, Math.ceil(gaps.length * p) - 1)] ?? null;
  const seconds = (end - start) / 1000;
  return {
    seconds, completedWorldTicks: proof.comparison.tick - proof.start.tick,
    absoluteWorldPace: (proof.comparison.tick - proof.start.tick) / (seconds * 60),
    submissions: window.length, submissionsPerSecond: window.length / seconds,
    submissionGapP95Ms: percentile(0.95), submissionGapP99Ms: percentile(0.99),
    submissionGaps50Ms: gaps.filter(gap => gap >= 50).length,
    coveredSubmissions: window.filter(row => row.covered).length,
    minObservedScale: window.length ? Math.min(...window.map(row => row.scale)) : null,
    cuePeak: window.length ? Math.max(...window.map(row => row.cue)) : null,
    window,
  };
}

// Serialized by Playwright. Install before requesting the Swarm launch so the first
// uncovered submission can be observed even when the worker's tape starts later.
function installArrivalWitness({ wave, placeId }) {
  const { state, registry, THREE } = window.SF;
  const owner = registry.get('render');
  const report = { installedAt: performance.now(), uncoveredFrames: 0, graphFrames: 0,
    coveredFrames: 0, colorDraws: 0, wrapped: [], unknown: {}, errors: [], lives: [], pictures: [],
    pixelVisibility: 'unknown: submission does not resolve occlusion, clipping, or final visible pixels',
    sharedDraws: 'direct draws and verified package slots are tracked; other shared draws are unresolved' };
  window.__adaptiveArrivalWitness = report;
  const count = (key) => { report.unknown[key] = (report.unknown[key] || 0) + 1; };
  const fail = (error) => { if (report.errors.length < 8) report.errors.push(String(error)); };
  const lives = new Map();
  const pictureKinds = new Set();
  const handle = {};
  const projection = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const center = new THREE.Vector3();
  const screen = new THREE.Vector3();
  const up = new THREE.Vector3();
  const identityMatrix = new THREE.Matrix4();
  let frame = null;
  let patchedRenderer = null;
  const isOpaqueColorMaterial = (material) => material?.isMeshStandardMaterial && material.colorWrite !== false
    && material.visible !== false && !material.transparent && material.opacity === 1
    && !(material.transmission > 0) && !material.clippingPlanes?.length;

  function wrapRenderer(renderer) {
    if (!renderer || renderer === patchedRenderer) return;
    patchedRenderer = renderer;
    const gl = renderer.getContext();
    const bufferDirect = renderer.renderBufferDirect;
    let draw = null;
    renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      if (!frame?.pass || scene !== frame.pass.scene || camera !== frame.pass.camera || !object?.isMesh
          || renderer.getRenderTarget() !== frame.pass.target) {
        return Reflect.apply(bufferDirect, this, arguments);
      }
      const previous = draw;
      draw = { object, material, geometry };
      try { return Reflect.apply(bufferDirect, this, arguments); }
      finally { draw = previous; }
    };
    const calls = [
      ['drawElements', 1], ['drawArrays', 2], ['drawRangeElements', 3],
      ['drawElementsInstanced', 1, 4], ['drawArraysInstanced', 2, 3],
    ];
    for (const [name, size, instances] of calls) {
      if (typeof gl[name] !== 'function') continue;
      const original = gl[name];
      gl[name] = function () {
        const result = Reflect.apply(original, this, arguments);
        if (draw && frame?.pass && arguments[size] > 0
            && (instances === undefined || arguments[instances] > 0)
            && renderer.getRenderTarget() === frame.pass.target) {
          const { object, material, geometry } = draw;
          frame.colorDraws++;
          if (instances === undefined && !object.isBatchedMesh && isOpaqueColorMaterial(material)) {
            frame.draws.set(object, { material, geometry, call: name });
          } else if (instances !== undefined && arguments[0] === gl.TRIANGLES && arguments[size] >= 3
              && object.isInstancedMesh && object.userData?.spacefaceInstancePool === true && isOpaqueColorMaterial(material)) {
            try { recordPackageSlots(object, material, geometry, name, arguments[instances]); }
            catch (error) { fail(error); }
          }
        }
        return result;
      };
      if (!report.wrapped.includes(name)) report.wrapped.push(name);
    }
  }

  const post = owner._renderPostRoute;
  owner._renderPostRoute = function (route, scene, camera) {
    const target = this._renderGraph?.sceneTarget;
    const observing = frame && route === 'renderGraph' && target && scene === this.scene && camera === this.cam?.obj;
    if (observing) frame.pass = { scene, camera, target };
    try {
      const result = Reflect.apply(post, this, arguments);
      if (observing && result !== false) frame.graph = frame.pass;
      return result;
    } finally {
      if (observing) frame.pass = null;
    }
  };

  function category(actor) {
    if (actor.type === 'ship') return actor.id === state.playerId || actor.isPlayer ? 'player' : 'ship';
    if (actor.type === 'container' || actor.type === 'payload') return 'cargo';
    if (actor.type === 'asteroid') return 'rock';
    return null;
  }

  function packetIdentity(view, actor, kind) {
    const { id, occupantGeneration, birthTick, worldEpoch, visualRecipe, appearanceRevision } = actor;
    if (![id, occupantGeneration, birthTick, worldEpoch, visualRecipe?.key, appearanceRevision].every(Number.isSafeInteger)
        || worldEpoch !== view.epoch || !view.owns(id, occupantGeneration) || view.entities.get(id) !== actor) return null;
    if (view.coverageTick < birthTick) return null;
    const file = actor.data?.packagedPropFile ?? null;
    // A freight release can change only admission policy. The same source at the
    // same fit is the same picture and must not borrow from an earlier occupant.
    const appearance = kind === 'cargo' && file ? [file, actor.radius] : [visualRecipe.key, appearanceRevision];
    return { key: JSON.stringify([worldEpoch, id, occupantGeneration, birthTick, ...appearance]),
      id, occupantGeneration, birthTick, worldEpoch, recipe: visualRecipe.key, appearanceRevision, kind, file,
      defId: actor.data?.defId ?? null, placeId: actor.data?.placeId ?? null, radius: actor.radius };
  }

  function currentRoot(actor, identity) {
    const root = owner._meshes?.get(identity.id);
    const world = owner._presentationWorld;
    const slot = world?.handleForEntityId(identity.id, handle)?.slot;
    const data = root?.userData;
    if (!root || !data) return 'no-root';
    if (slot == null || world.alive[slot] !== 1 || world.doomed[slot] === 1) return 'no-live-slot';
    if (world.entityIds[slot] !== identity.id || world.occupantGenerations[slot] !== identity.occupantGeneration) {
      return 'slot-has-other-occupant';
    }
    if (world.meshRefs[slot] !== root || world.boundEntityRefs[slot] !== actor || world.entityRefs[slot] !== actor
        || actor.mesh !== root || actor.view?.root !== root) return 'root-bound-to-other-owner';
    if (data.presentationEntityId !== identity.id || data.presentationEntityType !== actor.type
        || data.presentationOccupantGeneration !== identity.occupantGeneration) return 'root-has-other-occupant';
    if (data.combatActorEpoch !== identity.worldEpoch) return 'root-from-other-epoch';
    if (identity.kind === 'cargo') {
      return data.combatCargoFile === identity.file && data.combatCargoRadius === identity.radius ? root : 'cargo-fit';
    }
    return data.boundCombatActorRecipeKey === identity.recipe
      && (identity.kind === 'rock' || data.presentationShipDefId === identity.defId) ? root : 'authored-recipe';
  }

  function belongsToBody(object, root, files, packageSlot = false) {
    let fromFile = null;
    for (let node = object; node; node = node.parent) {
      if (node === root) return fromFile;
      const data = node.userData;
      if (!data || node.visible === false || data.authoredResolvingMarker || data.authoredAdmissionSubstrate
          || data.spacefaceReadabilityCore || data.spacefaceStaticBatchProxy
          || data.authoredVisualRoot === 'procedural-fallback') return null;
      if ((data.spacefaceInstanceProxy || data.spacefaceRenderPackagePooled)
          && !(packageSlot && node === object && data.spacefaceRenderPackagePooled === true)) return null;
      const urls = data.spacefacePartUrls ?? [data.spacefacePartUrl];
      // Mixed-part batches do not show which part supplied the submitted material group.
      if (!fromFile && urls.some(Boolean)) {
        if (!urls.every(url => typeof url === 'string' && files.some(file => url.endsWith(file)))) return null;
        fromFile = urls[0];
      }
    }
    return null;
  }

  function bodyFiles(root, identity) {
    const data = root.userData;
    if (identity.kind === 'cargo') return [`/${identity.file}`];
    if (identity.kind === 'rock') return data.authoredSlots?.place;
    const activeHull = data.hull?.userData?.renderContract?.authoredSlots?.hull;
    return Array.isArray(activeHull) && activeHull.length ? activeHull : data.authoredSlots?.hull;
  }

  function packageSlotTargets() {
    const targets = new Map();
    const view = state.render.combatActors;
    if (view?.active !== true) return targets;
    for (const actor of view.entities.values()) {
      const kind = category(actor);
      if ((kind !== 'ship' && kind !== 'player') || actor.alive === false) continue;
      const identity = packetIdentity(view, actor, kind);
      if (!identity || lives.get(identity.key)?.firstAuthoredDraw) continue;
      const root = currentRoot(actor, identity);
      if (typeof root === 'string') continue;
      const files = bodyFiles(root, identity);
      if (!Array.isArray(files) || !files.length) continue;
      root.traverse((proxy) => {
        const data = proxy.userData;
        if (data?.spacefaceRenderPackagePooled !== true || data.spacefaceInstanceProxy !== true
            || !belongsToBody(proxy, root, files, true)) return;
        const { spacefaceInstancePoolKey: key, spacefaceInstancePoolChunk: chunk, spacefaceInstancePoolSlot: index } = data;
        if (!key || !Number.isSafeInteger(chunk) || !Number.isSafeInteger(index) || index < 0) return;
        const token = JSON.stringify([key, chunk]);
        let slots = targets.get(token);
        if (!slots) targets.set(token, slots = new Map());
        slots.set(index, slots.has(index) ? null : proxy);
      });
    }
    return targets;
  }

  function recordPackageSlots(object, material, geometry, call, count) {
    // The pool seats already carry world transforms and may contain zeroed holes.
    if (!object.matrixWorld.equals(identityMatrix)) return;
    const { spacefaceInstancePoolKey: key, spacefaceInstancePoolChunk: chunk } = object.userData;
    const targets = frame.packageSlots ?? (frame.packageSlots = packageSlotTargets());
    const slots = targets.get(JSON.stringify([key, chunk]));
    const matrices = object.instanceMatrix?.array;
    if (!slots || !matrices) return;
    for (const [index, proxy] of slots) {
      if (!proxy || index >= count || proxy.geometry !== geometry) continue;
      const offset = index * 16;
      if (matrices[offset + 15] !== 1 || [0, 4, 8].some(column =>
        matrices[offset + column] === 0 && matrices[offset + column + 1] === 0 && matrices[offset + column + 2] === 0)) continue;
      const expected = proxy.matrixWorld.elements;
      let exact = true;
      for (let i = 0; i < 16; i++) {
        if (!Number.isFinite(matrices[offset + i]) || matrices[offset + i] !== Math.fround(expected[i])) exact = false;
      }
      if (exact) frame.draws.set(proxy, { material, geometry, call, seat: { key, chunk, index, batch: object.uuid } });
    }
  }

  function bodyDraw(root, identity, graph) {
    const data = root.userData;
    if (data.authoredVisualRoot !== 'authored-root'
        || !['authored', 'authored-with-cleanup-error'].includes(data.authoredAssetState)) return null;
    const files = bodyFiles(root, identity);
    if (!Array.isArray(files) || !files.length || !files.every(file => typeof file === 'string' && file)) return null;
    for (let node = root; node; node = node.parent) {
      if (node.visible === false) return null;
      if (node === graph.scene) break;
      if (!node.parent) return null;
    }
    for (const [object, stamp] of frame.draws) {
      const { material, geometry, call, seat } = stamp;
      if (!seat && !graph.camera.layers.test(object.layers)) continue;
      const file = belongsToBody(object, root, files, !!seat);
      if (!file) continue;
      return { call, file, root: root.uuid, leaf: object.uuid, geometry: geometry.uuid, material: material.uuid,
        ...(seat ? { seat } : {}) };
    }
    return null;
  }

  function getEntry(gr, actor) {
    const origin = owner._frameMembrane?.origin;
    const { pos, radius } = actor;
    if (!origin || ![pos?.x, pos?.y, pos?.z, radius, origin.x, origin.z].every(Number.isFinite) || radius <= 0) {
      count('invalid-actor-bounds');
      return null;
    }
    center.set(pos.x - origin.x, pos.y - (origin.y ?? 0), pos.z - origin.z);
    // Require the physical-radius envelope to be wholly inside the camera volume
    // and large enough to inspect. Intersection alone admits edge grazing.
    if (frustum.planes.some(plane => plane.distanceToPoint(center) < radius)) return null;
    screen.copy(center).project(gr.camera);
    up.setFromMatrixColumn(gr.camera.matrixWorld, 1).multiplyScalar(radius).add(center).project(gr.camera);
    const diameterPx = Math.abs(up.y - screen.y) * gr.target.height;
    if (!(diameterPx >= 3)) return null;
    return { projected: [screen.x, screen.y, screen.z], diameterPx };
  }

  function inspectFrame(canvas) {
    const result = { covered: true };
    const render = state.render;
    const boot = document.getElementById('boot-overlay');
    if (document.getElementById('sf-world-hold') || (boot && !boot.classList.contains('hidden') && boot.style.display !== 'none')
        || render.contextRecovery?.pending === true
        || render.loadSession?.holds?.sectorShellAdmission === true || render.loadSession?.veil?.holdsSim === true
        || state.ui?.fulfillmentBlackoutActive === true) return result;
    result.covered = false;
    result.graph = Boolean(frame.graph);
    if (!frame.graph) return result;
    const graph = frame.graph;
    const view = render.combatActors;
    if (!view?.active || !view.entities?.values) {
      count('no-active-accepted-actor-view');
      return result;
    }
    if (!view.entities.has(state.playerId)) count('player-outside-accepted-actor-scope');
    projection.multiplyMatrices(graph.camera.projectionMatrix, graph.camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection);
    const at = { frame: render.worldSubmittedFrames, tick: state.tick,
      coverageTick: view.coverageTick, phase: state.run?.phase, at: performance.now() };
    const rows = result.rows = [];
    const pictureSubjects = [];
    for (const actor of view.entities.values()) {
      const kind = category(actor);
      if (!kind || actor.alive === false) continue;
      if ((kind === 'cargo' && !actor.data?.packagedPropFile) || (kind === 'rock' && !actor.data?.authoredGeologySkin)) {
        count('actor-without-explicit-authored-body');
        continue;
      }
      const identity = packetIdentity(view, actor, kind);
      if (!identity) { count('unverified-packet-identity'); continue; }
      const previous = lives.get(identity.key);
      if (previous?.firstAuthoredDraw) continue;
      const entry = getEntry(graph, actor);
      if (!entry) continue;
      const binding = currentRoot(actor, identity);
      const bindingIssue = typeof binding === 'string' ? binding : null;
      const root = bindingIssue ? null : binding;
      const stamp = root && bodyDraw(root, identity, graph);
      const authoredState = root?.userData?.authoredAssetState ?? null;
      const status = stamp ? 'authored-color-draw'
        : !root ? 'unknown-current-binding'
        : !['authored', 'authored-with-cleanup-error'].includes(authoredState) ? 'unknown-authored-admission'
        : 'unknown-body-draw-provenance';
      const receipt = { ...at, ...entry, recipe: identity.recipe, appearanceRevision: identity.appearanceRevision,
        status, authoredState, stamp: stamp || null };
      const stockKey = root?.userData?.foundryPreparedRecipeKey;
      if (Number.isSafeInteger(stockKey)) receipt.preparedStockKey = stockKey;
      if (root?.userData?.flightStockTemplateCopy === true) receipt.flightStockTemplateCopy = true;
      if (bindingIssue) {
        const reserve = state.render.foundryFlightReserve;
        const family = identity.placeId && reserve?.rows?.find(row => row.placeId === identity.placeId);
        const queueHead = owner._meshBuildQueueHead | 0;
        const queueIndex = owner._meshBuildQueue?.indexOf(identity.id, queueHead) ?? -1;
        receipt.binding = { issue: bindingIssue, queued: owner._meshBuildQueuedIds?.has(identity.id) === true,
          queueRank: queueIndex >= queueHead ? queueIndex - queueHead : null,
          reserve: reserve ? { wave: reserve.wave, target: reserve.target, staged: reserve.staged,
            bound: reserve.bound, parked: reserve.parked, startedIn: reserve.startedIn,
            startedPhase: reserve.startedPhase, finishedPhase: reserve.finishedPhase } : null,
          family: family ? { key: family.key, target: family.target, staged: family.staged, retained: family.retained,
            resident: family.residentCount, field: family.fieldCount, status: family.lastStatus,
            requestStatus: family.requestStatus } : null };
      }
      rows.push({ identity, receipt });
      const event = !previous ? (stamp ? 'first-eligible-draw' : 'first-eligible-without-stamp')
        : stamp ? 'first-draw-after-eligibility' : null;
      const pictureKind = `${kind}:${event}`;
      if (event && !pictureKinds.has(pictureKind)) {
        pictureSubjects.push({ key: identity.key, pictureKind, receipt });
      }
      if (event && placeId && identity.placeId === placeId) {
        const focusKind = `${placeId}:${event}`;
        if (!pictureKinds.has(focusKind)) pictureSubjects.push({ key: identity.key, pictureKind: focusKind, receipt });
      }
    }
    if (pictureSubjects.length && report.pictures.length < 6 && canvas === owner.renderer?.domElement) {
      try {
        const png = canvas.toDataURL('image/png');
        if (!png.startsWith('data:image/png;base64,')) throw new Error('Submitted canvas produced no PNG');
        result.picture = { ...at, buffer: [canvas.width, canvas.height], subjects: pictureSubjects, png };
      } catch (error) { fail(error); }
    }
    return result;
  }

  const drawPreparedFrame = owner.drawPreparedFrame;
  owner.drawPreparedFrame = function () {
    if (state.mode !== 'flight' || state.run?.wave !== wave) return Reflect.apply(drawPreparedFrame, this, arguments);
    const render = state.render;
    const previousHook = render.flightFootagePresentHook;
    try { wrapRenderer(this.renderer); }
    catch (error) { fail(error); }
    const flightFrame = frame = { draws: new Map(), colorDraws: 0 };
    render.flightFootagePresentHook = (canvas) => {
      try { previousHook?.(canvas); }
      finally {
        try { flightFrame.result = inspectFrame(canvas); }
        catch (error) { fail(error); }
      }
    };
    let submitted;
    try { submitted = Reflect.apply(drawPreparedFrame, this, arguments); }
    finally {
      frame = null;
      render.flightFootagePresentHook = previousHook;
    }
    if (submitted !== true) return submitted;
    const result = flightFrame.result;
    if (!result) { count('submitted-canvas-hook-unobserved'); return submitted; }
    if (result.covered) { report.coveredFrames++; return submitted; }
    report.uncoveredFrames++;
    if (result.graph) report.graphFrames++;
    else count('world-graph-color-pass-unobserved');
    report.colorDraws += flightFrame.colorDraws;
    for (const { identity, receipt } of result.rows ?? []) {
      let row = lives.get(identity.key);
      if (!row) {
        row = { ...identity, firstEligible: receipt, firstAuthoredDraw: null, eligibleWithoutStamp: 0 };
        lives.set(identity.key, row);
        report.lives.push(row);
      }
      if (receipt.stamp) row.firstAuthoredDraw = receipt;
      else {
        row.eligibleWithoutStamp++;
        if (receipt.binding) row.lastBindingIssue = receipt.binding;
      }
    }
    if (result.picture) {
      report.pictures.push(result.picture);
      for (const { pictureKind } of result.picture.subjects) pictureKinds.add(pictureKind);
    }
    return submitted;
  };
}

async function inspectArrivalPng(buffer, expectedSize = null) {
  try {
    const { PNG } = await import('pngjs');
    const { width, height, data } = PNG.sync.read(buffer);
    const size = [width, height];
    if (expectedSize && (width !== expectedSize[0] || height !== expectedSize[1])) {
      return { status: 'invalid', reason: 'PNG size differs from the submitted canvas', size };
    }
    let nonblack = false;
    let uniform = true;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 0 && (data[i] !== 0 || data[i + 1] !== 0 || data[i + 2] !== 0)) nonblack = true;
      if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2] || data[i + 3] !== data[3]) {
        uniform = false;
      }
      if (nonblack && !uniform) return { status: 'nonblank', size };
    }
    return { status: 'invalid', reason: nonblack ? 'uniform PNG' : 'all-black or transparent PNG', size };
  } catch (error) {
    return { status: 'invalid', reason: `PNG could not be decoded: ${error.message}` };
  }
}

async function saveArrivalWitness(page, arm) {
  const evidence = await page.evaluate(() => ({
    result: window.__adaptiveArrivalWitness ?? null,
    openingReserve: window.SF?.state?.render?.loadSession?.census?.cookLedger?.filter(row => row.step?.includes('foundry')),
  }));
  if (!evidence.result) return { status: 'unknown', reason: 'witness was not installed' };
  const { pictures, ...data } = evidence.result;
  data.openingReserve = evidence.openingReserve;
  data.reason = !data.uncoveredFrames ? 'no successful uncovered world submission'
    : !data.graphFrames ? 'no uncovered submission used the graph color target'
    : !data.lives.length ? 'no accepted authored actor met the camera eligibility bounds'
    : !data.colorDraws ? 'no nonempty world color draw was intercepted' : null;
  data.status = data.reason ? 'unknown' : 'observed';
  data.byKind = {};
  for (const row of data.lives) {
    const counts = data.byKind[row.kind] ??= { eligible: 0, firstEligibleDraw: 0, laterDraw: 0, unknown: 0 };
    counts.eligible++;
    if (row.firstEligible.stamp) counts.firstEligibleDraw++;
    else if (row.firstAuthoredDraw) counts.laterDraw++;
    else counts.unknown++;
  }
  data.pictures = [];
  for (const { png, ...picture } of pictures) {
    const file = `${arm.label}-arrival-${picture.frame}.png`;
    const buffer = Buffer.from(png.slice('data:image/png;base64,'.length), 'base64');
    await writeFile(join(output, file), buffer);
    const pixels = await inspectArrivalPng(buffer, picture.buffer);
    data.pictures.push({ ...picture, file, pixels });
    if (pixels.status === 'invalid') console.warn(arm.label, file, pixels.reason);
  }
  return data;
}

async function captureArrivalTapeBoundary(page, arm) {
  const receipt = () => page.evaluate(() => {
    const { state } = window.SF;
    return { tick: state.tick, frame: state.render.worldSubmittedFrames, mode: state.mode, at: performance.now() };
  });
  const before = await receipt();
  const file = `${arm.label}-arrival-tape-boundary.png`;
  const png = await page.screenshot({ path: join(output, file) });
  const after = await receipt();
  return { file, before, after, tapeComparisonTick: arm.proof?.comparison?.tick ?? null,
    scope: 'later browser compositor observation', pixels: await inspectArrivalPng(png) };
}

function readReferencePictureStamp() {
  const { state, registry, THREE } = window.SF;
  const owner = registry.get('render');
  const camera = owner.cam?.obj;
  const root = state.render.meshes?.get(state.playerId);
  const actor = state.render.combatActors?.entities?.get(state.playerId);
  const point = camera && root?.matrixWorld && new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
  const rigidBatch = state.render.rigidOpaqueBatch;
  const hornetSeats = [];
  root?.traverse(node => {
    if (node.isMesh && /LOD0_MOTION_HORNET_/.test(node.name)) {
      hornetSeats.push({ name: node.name, visible: node.visible, layerMask: node.layers.mask });
    }
  });
  return {
    tick: state.tick, mode: state.mode, frame: state.render.worldSubmittedFrames,
    acceptedTick: state.render.combatActors?.coverageTick ?? null,
    covered: !!document.getElementById('sf-world-hold') || state.render.contextRecovery?.pending === true,
    camera: camera ? { position: camera.position.toArray(), rotation: camera.quaternion.toArray() } : null,
    player: { id: state.playerId, pose: actor?.pos ?? state.player?.pos ?? null,
      attached: !!root?.parent, visible: root?.visible ?? null, authored: root?.userData?.authoredAssetState ?? null,
      root: point ? point.toArray() : null, clip: point ? point.project(camera).toArray() : null },
    rigidBatch: rigidBatch && { status: rigidBatch.status, supported: rigidBatch.supported,
      roots: rigidBatch.roots, totalMeshes: rigidBatch.totalMeshes, eligibleMeshes: rigidBatch.eligibleMeshes,
      batches: rigidBatch.batches,
      hiddenSources: rigidBatch.hiddenSources, visibleInstances: rigidBatch.visibleInstances,
      activations: rigidBatch.activations, rollbacks: rigidBatch.rollbacks,
      lastReason: rigidBatch.lastReason, lastDetail: rigidBatch.lastDetail, hornetSeats },
  };
}

async function readRetentionSnapshot(page) {
  return page.evaluate(async () => {
    const sf = window.SF;
    const state = sf?.state;
    const owner = sf?.registry?.get?.('render');
    const renderer = owner?.renderer;
    const info = renderer?.info;
    const population = {};
    let entities = 0;
    if (state?.entities?.values) {
      for (const entity of state.entities.values()) {
        if (!entity || entity.alive === false) continue;
        entities++;
        const kind = entity.kind || entity.type || 'unknown';
        population[kind] = (population[kind] || 0) + 1;
      }
    }
    const objectCounts = { objects: 0, meshes: 0, visibleMeshes: 0, instancedMeshes: 0, hull: 0, brood: 0, asteroid: 0, specimen: 0 };
    const samples = { hull: [], brood: [], asteroid: [], specimen: [] };
    owner?.scene?.traverse?.((object) => {
      objectCounts.objects++;
      if (object.isMesh || object.isInstancedMesh) {
        objectCounts.meshes++;
        if (object.visible !== false) objectCounts.visibleMeshes++;
        if (object.isInstancedMesh) objectCounts.instancedMeshes++;
      }
      const text = `${object.name || ''} ${object.userData?.geologyTypeId || ''} ${object.userData?.visualRecipe || ''} ${object.userData?.partId || ''}`.toLowerCase();
      for (const key of ['hull', 'brood', 'asteroid', 'specimen']) {
        if (!text.includes(key)) continue;
        objectCounts[key]++;
        if (samples[key].length < 8) samples[key].push({ name: object.name || null, visible: object.visible !== false,
          geometry: object.geometry?.uuid || null, userData: Object.keys(object.userData || {}).slice(0, 12) });
      }
    });
    let cache = null;
    try {
      const module = await import('/src/render/staticBatchGeometryCache.js');
      cache = module.staticBatchGeometryCacheStats();
    } catch (_) { /* exact older sources may not export this census */ }
    let rigidMergeCache = null;
    try {
      const module = await import('/src/render/visualFactory.js');
      rigidMergeCache = module.staticMergeGeometryCacheStats?.() ?? null;
    } catch (_) { /* exact older sources may not export this census */ }
    return {
      mode: state?.mode ?? null,
      phase: state?.run?.phase ?? null,
      wave: state?.run?.wave ?? null,
      tick: state?.tick ?? null,
      timeScale: state?.timeScale ?? null,
      entities,
      population,
      jsHeapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576 * 100) / 100 : null,
      jsHeapTotalMB: performance.memory ? Math.round(performance.memory.totalJSHeapSize / 1048576 * 100) / 100 : null,
      renderer: info ? {
        geometries: info.memory?.geometries ?? null,
        textures: info.memory?.textures ?? null,
        programs: Array.isArray(info.programs) ? info.programs.length : null,
        calls: info.render?.calls ?? null,
        triangles: info.render?.triangles ?? null,
      } : null,
      staticBatchCache: cache,
      rigidMergeCache,
      objectCounts,
      samples,
    };
  });
}

function compareObservedArt(baseline, candidate) {
  const first = baseline?.artResponses?.revisions || {};
  const second = candidate?.artResponses?.revisions || {};
  const firstPaths = Object.keys(first);
  const common = firstPaths.filter(path => Object.hasOwn(second, path));
  const changes = common.filter(path => first[path] !== second[path]);
  const unversioned = common.filter(path => !first[path] || !second[path]);
  return {
    common: common.length,
    onlyBaseline: firstPaths.length - common.length,
    onlyCandidate: Object.keys(second).length - common.length,
    changes,
    unversioned,
    sameObservedRevisions: common.length > 0 && !changes.length && !unversioned.length
      && baseline.artResponses.stable && candidate.artResponses.stable
      && !baseline.artResponses.truncated && !candidate.artResponses.truncated,
  };
}

async function captureRenderReplay(page, arm, mode = renderReplay, visualOnly = false) {
  const ready = await withinProbeTime('Authored fight picture wait', 70_000, () => page.waitForFunction(wave => {
    const failure = window.__readReferenceFightFailure();
    if (failure) return failure;
    const { state, registry } = window.SF;
    if (state.mode !== 'flight' || state.run?.phase !== 'active' || state.run.wave !== wave
        || state.tick < 240 || state.timeScale <= 0 || document.getElementById('sf-world-hold')) return false;
    const graph = registry.get('render')._renderGraph;
    if (!graph?.normalTarget || !state.render.meshes?.get(state.playerId)) return false;
    let opponents = 0;
    for (const entity of state.entities.values()) {
      if (entity.type === 'ship' && entity.id !== state.playerId && entity.alive !== false && ++opponents >= 6) return true;
    }
    return false;
  }, tape.wave, { timeout: 70_000, polling: 100 }).then(consumePageConditionValue));
  if (typeof ready === 'string') throw new Error(ready);
  arm.stage = 'frozen-picture';
  await writeReport();
  const { frames, ...comparison } = await withinProbeTime('Frozen frame comparison', 30_000, () => page.evaluate(async ({ mode, visualOnly, sceneGpuSplit }) => {
    const experiments = await import('/scripts/lib/depthNormalReplay.mjs');
    const compare = {
      aoFormat: experiments.compareAoTargetFormats,
      deepFieldOrder: experiments.compareDeepFieldOrder,
      rigidNormal: experiments.compareRigidNormalSubmission,
      compiledWorld: experiments.compareCompiledWorldDrawCommands,
    }[mode];
    const { ctx, state, registry } = window.SF;
    const owner = registry.get('render');
    const gl = owner.renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const backend = gl.getParameter(debugInfo?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const lease = 'probe:render-replay-picture';
    // The time-effects lease holds this prepared scene at its flight viewport without opening the pause UI.
    ctx.timeEffects.set(lease, { scale: 0 });
    try {
      const quality = { preset: state.settings.video.qualityPreset, ao: owner._renderGraph.options.ao,
        renderScale: state.settings.video.renderScale, shadows: state.settings.video.shadows,
        bloom: state.settings.video.bloom, particles: state.settings.video.particleQuality };
      return { backend, quality, ...await compare({ pairs: mode === 'rigidNormal' ? 4 : 6, visualOnly, sceneGpuSplit }) };
    } finally {
      ctx.timeEffects.clear(lease);
    }
  }, { mode, visualOnly, sceneGpuSplit }));
  arm[mode] = { ...comparison, pictures: {} };
  if (hardware) {
    arm.backend = comparison.backend;
    requireHardwareD3D11(arm.backend);
  }
  for (const [variant, crops] of Object.entries(frames || {})) {
    const pictures = arm[mode].pictures[variant] = {};
    for (const [crop, url] of Object.entries(crops)) {
      const file = `${mode}-${variant}-${crop}.png`;
      await writeFile(join(output, file), Buffer.from(url.slice('data:image/png;base64,'.length), 'base64'));
      pictures[crop] = file;
    }
  }
  console.log(mode, comparison.ok, comparison.reason || comparison.gpu?.status, comparison.identity?.canvas);
}

async function startLiveProfiles(page, arm) {
  const receipt = () => page.evaluate(() => {
    const { state } = window.SF;
    const gl = state.render.renderer.getContext();
    return { wallMs: performance.timeOrigin + performance.now(), tick: state.tick, mode: state.mode,
      phase: state.run.phase, pictureOwner: 'window',
      buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      worldSubmittedFrames: state.render.worldSubmittedFrames };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1500 });
  const profile = arm.profiles = { start: await receipt() };
  await cdp.send('Profiler.start');
  let worker;
  try { worker = await startSimulationWorkerProfile(cdp, 2500); }
  catch (error) { profile.workerError = error.message; }
  return async () => {
    const [main, workerResult, end] = await Promise.allSettled([
      cdp.send('Profiler.stop'), worker?.stop(), receipt(),
    ]);
    try {
      if (end.status === 'fulfilled') profile.end = end.value;
      if (main.status !== 'fulfilled') throw main.reason;
      profile.main = 'main.cpuprofile';
      await writeFile(join(output, profile.main), JSON.stringify(main.value.profile));
      if (workerResult.status === 'fulfilled' && workerResult.value) {
        profile.worker = 'simulation-worker.cpuprofile';
        profile.workerUrl = worker.targetUrl;
        await writeFile(join(output, profile.worker), JSON.stringify(workerResult.value));
      } else if (workerResult.status === 'rejected') profile.workerError = workerResult.reason.message;
    } finally {
      await cdp.detach();
    }
  };
}

async function sampleBrowserProcessRoles(browser, arm, stage) {
  if (process.env.SF_LOCK_MEMORY_SAMPLES !== '1') return;
  arm.processRoles ??= [];
  const sample = { stage, utc: new Date().toISOString(), node: process.memoryUsage() };
  try {
    const members = await withinProbeTime('Read Chromium process roles', 2000, async () => {
      const cdp = await browser.newBrowserCDPSession();
      try {
        const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
        return processInfo.map(({ id, type }) => ({ pid: id, type }));
      } finally {
        await cdp.detach().catch(() => {});
      }
    });
    arm.processRoles.push({ ...sample, members });
  } catch (error) {
    arm.processRoles.push({ ...sample, unavailable: error.message });
  }
}

async function runArm(adaptive, label = adaptive ? 'adaptive' : 'steady') {
  const arm = { label, adaptive, errors: [] };
  if (renderSwitch) arm.renderSwitchEnabled = label === 'candidate';
  if (exactProgramComparison) arm.exactProgramSelection = label === 'candidate';
  report.arms.push(arm);
  const sourceOverlay = label === 'baseline' ? baselineSource : label === 'candidate' ? candidateSource : null;
  if (isMatchedPair) arm.artResponses = { revisions: {}, stable: true, truncated: false };
  let observedArtPaths = 0;
  let server;
  let browserServer;
  let page;
  let stopProfiles;
  let laterCompositorPicture;
  try {
    server = await startBenchServer({ sourceOverlay });
    const launchUrl = new URL(server.baseUrl);
    // The transfer measurement deliberately strips the isolation headers. The first-run gate
    // would refuse that unsupported ordinary-browser shape before the probe can measure the
    // explicit transfer fallback, so the probe uses the gate's deliberate override.
    if (transfer) launchUrl.searchParams.set('tryAnyway', '1');
    browserServer = await chromium.launchServer({
      headless: true, host: '127.0.0.1',
      ...(chromiumExecutable ? { executablePath: chromiumExecutable } : { channel: 'chromium' }),
      args: [
        '--disable-background-timer-throttling', '--use-gl=angle',
        ...(hardware ? ['--use-angle=d3d11', '--enable-gpu', '--disable-software-rasterizer']
          : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
        '--mute-audio',
      ],
    });
    const browser = await chromium.connect(browserServer.wsEndpoint(), { timeout: 15_000 });
    page = await browser.newPage({ viewport, deviceScaleFactor });
    installCspSafePlaywrightPolling(page);
    page.on('pageerror', error => { if (arm.errors.length < 12) arm.errors.push(error.message); });
    if (sourceOverlay) arm.overlayFiles = {};
    if (sourceOverlay || arm.artResponses) {
      page.context().on('response', response => {
        const headers = response.headers();
        const path = new URL(response.url()).pathname;
        const digest = headers['x-spaceface-source-overlay-digest'];
        if (digest && arm.overlayFiles) arm.overlayFiles[path] = digest;
        if (!arm.artResponses || !path.startsWith('/assets/')
            || (!response.ok() && response.status() !== 304)) return;
        const { revisions } = arm.artResponses;
        const seen = Object.hasOwn(revisions, path);
        if (!seen) {
          if (observedArtPaths >= 1024) {
            arm.artResponses.truncated = true;
            return;
          }
          observedArtPaths++;
        }
        const revision = headers['x-spaceface-source-file-sha256'] || headers.etag || null;
        if (seen && revisions[path] !== revision) arm.artResponses.stable = false;
        revisions[path] = revision;
      });
    }
    if (transfer) await page.route(launchUrl.href, async route => {
      const response = await route.fetch();
      const headers = response.headers();
      delete headers['cross-origin-opener-policy'];
      delete headers['cross-origin-embedder-policy'];
      await route.fulfill({ response, headers });
    });

    const settings = createGameState(tape.seed).settings;
    applyQualityPreset(settings, 'high');
    Object.assign(settings.video, { frameCap: 60, vsync: true, renderScale: 1, dynamicResolution: false });
    const profile = { video: settings.video, gameplay: {
      adaptiveCombatPace: adaptive, gameSpeed: 1, stuntMoments: 'flow', pauseOnFocusLoss: false,
    }, accessibility: { firstLightOffered: true } };
    await page.addInitScript(({ tape, profile, renderSwitch, renderSwitchEnabled, renderPath }) => {
      localStorage.setItem('sf.settings.profile.v1', JSON.stringify({ version: 1, settings: profile }));
      sessionStorage.setItem('sf.cinematicSeen', '1');
      if (renderSwitch) {
        window.__sfRfx = { ...window.__sfRfx, [renderSwitch]: renderSwitchEnabled };
      }
      if (renderPath) window.__sfRfx = { ...window.__sfRfx, renderPath };
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...options) {
        if (message?.kind === 'init' && message.profile === 'production' && message.clockMode === 'worker-local') {
          Worker.prototype.postMessage = post;
          if (tape) message = { ...message, referenceInputTape: tape };
          window.__adaptivePaceTapeSent = !!tape;
          window.__referenceWorkerBootSeed = message.seed;
        }
        return Reflect.apply(post, this, [message, ...options]);
      };
    }, { tape, profile,
      renderSwitch: renderReplay === 'compiledWorld' ? 'compiledWorldDrawCommands' : renderSwitch,
      renderSwitchEnabled: renderReplay === 'compiledWorld' || arm.renderSwitchEnabled, renderPath });

    await bootToMenu(page, launchUrl.href, (name, ok) => console.log(label, name, ok));
    await sampleBrowserProcessRoles(browser, arm, 'menu');
    if (arrivalWitness) await page.evaluate(installArrivalWitness, { wave: tape.wave, placeId: arrivalPlace });
    arm.launch = await page.evaluate(async ({
      seed, wave, arrivalWitness, deliveryTrace, timelineProfile, crowdSampler,
    }) => {
      const sf = window.SF;
      const L = await import('/src/ui/crucibleLaunch.js');
      const { SWARM_RULESET, SWARM_WAVE_MAX } = await import('/src/data/swarmMode.js');
      const renderer = sf.registry.get('render');
      const draw = renderer.drawPreparedFrame;
      const { state } = sf;
      let startFailure = null;
      sf.bus.on('game:startFailed', (failure) => {
        startFailure = String(failure?.error || 'Game startup failed').slice(0, 500);
      });
      window.__readReferenceFightFailure = () => {
        const pane = document.getElementById('runtime-failure-headline')?.closest('.boot-error');
        const code = pane?.querySelector('[data-sf-code]')?.getAttribute('data-sf-code');
        return code ? `${code} ${pane.getAttribute('data-failure-message') || ''}`.trim().slice(0, 500) : startFailure;
      };
      const samples = window.__adaptivePaceFrames = [];
      const crowdFrame = {};
      const deliveries = deliveryTrace ? (window.__referenceCombatDeliveries = []) : null;
      let lastDeliverySampleAt = -Infinity;
      if (!arrivalWitness) {
        renderer.drawPreparedFrame = function (...args) {
          const traceStart = timelineProfile && window.__referenceTimelineActive === true ? performance.now() : null;
          const submitted = Reflect.apply(draw, this, args);
          if (traceStart !== null) {
            const name = submitted === true ? 'sf.reference.submit' : 'sf.reference.deferred';
            performance.measure(name, { start: traceStart, end: performance.now() });
            performance.clearMeasures(name);
          }
          if (submitted === true && state.run?.phase === 'active' && state.run.wave === wave) {
            const at = performance.now();
            const covered = !!document.getElementById('sf-world-hold') || state.render.contextRecovery?.pending === true;
            samples.push({ at, tick: state.tick, scale: state.timeScale,
              cue: state.render.combatPaceVignette || 0, covered, owner: 'window' });
            if (crowdSampler) {
              // scripts/perf-crowd.mjs: previous frame's prepare/draw split (recorded after this call returns).
              const frame = state.perfRuntime?.readFrameSample?.(crowdFrame) ?? crowdFrame;
              const row = samples[samples.length - 1];
              row.prep = frame.renderPrepareMs ?? null; row.drawMs = frame.renderDrawMs ?? null;
              row.post = frame.renderPostMs ?? null; row.render = frame.renderMs ?? null;
              row.calls = window.__THREE_GAME_DIAGNOSTICS__?.info?.calls ?? null;
              row.undrawn600 = state.render.streamingCensus?.solidUndrawn600 ?? null;
            }
            if (deliveries && deliveries.length < 96 && at - lastDeliverySampleAt >= 125) {
              lastDeliverySampleAt = at;
              const packets = sf.simLaneDiag()?.combatDrawPackets;
              const sampled = packets?.sampledTransfer;
              deliveries.push({ at, covered, displayedTick: packets?.tick ?? null,
                sampled, latest: packets?.latestTransfer ?? null, submittedAtMs: performance.timeOrigin + at });
            }
          }
          return submitted;
        };
      }
      const args = { seed, arenaId: L.CRUCIBLE_ARENA_ID, ruleset: SWARM_RULESET, startWave: wave };
      const setup = L.crucibleSetupFor({ ...args, starterId: L.CRUCIBLE_DEFAULT_STARTER_ID });
      if (setup.ok && wave > SWARM_WAVE_MAX) {
        const { normalizeSwarmResume } = await import('/src/systems/survivalRecords.js');
        setup.value.resume = normalizeSwarmResume({ wave, seed, arenaId: args.arenaId, ruleset: SWARM_RULESET,
          ship: { defId: setup.value.hullId, loadout: setup.value.loadout },
          run: { wave: wave - 1, telemetry: { startWave: wave, deepContinued: true, swarmStake: 'contender' } } });
        if (!setup.value.resume) throw new Error('Reference Deep resume did not validate');
      }
      if (!setup.ok || !L.requestCrucibleRun(sf.bus, setup, SWARM_RULESET)) {
        throw new Error('Reference Swarm launch was rejected');
      }
      return { tapeSent: window.__adaptivePaceTapeSent === true, isolated: crossOriginIsolated,
        lane: sf.ctx.simLane, workerBootSeed: window.__referenceWorkerBootSeed,
        ...(wave > SWARM_WAVE_MAX ? { deepResume: true } : {}),
        settings: state.settings.gameplay.adaptiveCombatPace === true };
    }, {
      seed: tape.seed, wave: tape.wave, arrivalWitness, deliveryTrace, timelineProfile, crowdSampler,
    });
    if (arm.launch.tapeSent !== true || arm.launch.lane !== 'worker' || arm.launch.settings !== adaptive
      || arm.launch.isolated === transfer) throw new Error(`Wrong browser route: ${JSON.stringify(arm.launch)}`);

    arm.stage = 'entering-round';
    await writeReport();
    // Round entry is outside the measured window. The T4 VM reached only 78% of the
    // authored-visual load at the old 150 s bound; 300 s is a harness ceiling, not a
    // performance budget or part of the reported flight timing.
    const launchDeadline = Date.now() + 300_000;
    let active = false;
    while (Date.now() < launchDeadline) {
      const budget = Math.min(15_000, Math.max(1, launchDeadline - Date.now()));
      const { active: ready, ...transition } = await withinProbeTime('Round entry page query', budget, () => page.evaluate(({ wave }) => {
        const state = window.SF.state;
        const overlay = document.getElementById('boot-overlay');
        return { active: state.mode === 'flight' && state.run?.phase === 'active' && state.run.wave === wave
            && !state.render.loadSession?.veil?.holdsSim,
          mode: state.mode, tick: state.tick, phase: state.run?.phase ?? null, wave: state.run?.wave ?? null,
          loadingStage: overlay?.dataset.loadingStage ?? null,
          failure: window.__readReferenceFightFailure() };
      }, { wave: tape.wave }));
      if (JSON.stringify(transition) !== JSON.stringify(arm.transition)) {
        arm.transition = transition;
        await writeReport();
      }
      if (transition.failure) throw new Error(`Reference round launch failed (${transition.failure})`);
      active = ready;
      if (active) break;
      if (transition.mode !== 'loading') {
        await withinProbeTime('Round entry screen query', budget, () => page.evaluate(PRESS_THROUGH_SCREENS));
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (!active) throw new Error('Reference round did not reach active flight before the launch deadline');
    if (retentionWitness) {
      if (!arm.retention) arm.retention = {};
      arm.retention.firstActive = await withinProbeTime('Read first active retention snapshot', 8_000, () => readRetentionSnapshot(page));
    }
    arm.stage = 'reference-fight';
    if (hardware) {
      arm.backend = await withinProbeTime('Read hardware D3D11 renderer', 5_000, () => page.evaluate(() => {
        const gl = window.SF.registry.get('render').renderer.getContext();
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        return gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
      }));
      requireHardwareD3D11(arm.backend);
    }
    await sampleBrowserProcessRoles(browser, arm, 'active');
    await writeReport();
    if (timelineProfile) {
      try { arm.timeline = await captureReferenceTimeline(page, arm); }
      catch (error) { arm.errors.push(`Timeline: ${error.message}`); }
      if (!renderReplay) {
        arm.stage = arm.timeline ? 'attributed' : 'trace-failed';
        await writeReport();
        return arm;
      }
      await writeReport();
    }
    if (renderReplay) {
      arm.stage = 'frozen-picture';
      await captureRenderReplay(page, arm);
      arm.stage = 'captured';
      await writeReport();
      return arm;
    }
    if (liveProfile) stopProfiles = await startLiveProfiles(page, arm);
    const completed = await withinProbeTime('Reference fight wait', 150_000, () => page.waitForFunction(({ wave, ticks }) => {
      const failure = window.__readReferenceFightFailure();
      if (failure) return failure;
      const state = window.SF.state;
      return state.run?.wave === wave && (state.mode === 'flight' && state.run.phase === 'active' && state.tick > ticks
        || !!document.querySelector('.sf-runover__again')?.offsetParent);
    }, { wave: tape.wave, ticks: tape.commands.at(-1).tick + 135 }, { timeout: 150_000, polling: 500 })
      .then(consumePageConditionValue));
    if (typeof completed === 'string') throw new Error(completed);
    if (stopProfiles) {
      const stop = stopProfiles;
      stopProfiles = null;
      await stop();
    }

    arm.stage = 'reading-reference-result';
    const end = await withinProbeTime('Read reference result', 15_000, () => page.evaluate(async ({ exactProgramComparison, coveredReplyComparison }) => {
      const sf = window.SF;
      const reply = await sf.laneRpc('probeState', {});
      const { state } = sf;
      const { video } = state.settings;
      const owner = sf.registry.get('render');
      const gl = owner.renderer.getContext();
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const normalMaterial = exactProgramComparison && owner._renderGraph?.normalMaterial;
      const normalProps = normalMaterial ? owner.renderer.properties.get(normalMaterial) : null;
      const exactProgramSeen = !!normalProps?.__sfSelectedReadyProgram?.program
        && normalProps.__sfSelectedReadyProgram.program === normalProps.__sfSelectedReadyHandle;
      const timers = state.render.gpuTimers?.getCapability?.();
      const samples = window.__adaptivePaceFrames;
      const hudScope = sf.registry.get('ui')?.hud?.frameTasks?.stats().tasks.find(task => task.name === 'scope');
      return { proof: reply?.result?.referenceInputTape ?? null, origin: performance.timeOrigin,
        exactProgramSeen, gpuTimerActivity: timers ? { available: timers.available, status: timers.status,
          enabled: timers.enabled, armed: owner._gpuDrsArmed === true, counts: timers.queryCounts } : null,
        backend: gl.getParameter(debugInfo?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
        deliveries: window.__referenceCombatDeliveries ?? null, hudScope: hudScope ?? null,
        replyWork: coveredReplyComparison ? sf.simLaneDiag()?.replyOnFrame : null,
        rigidNormalDraws: owner.renderer.__sfRigidNormalDraws ?? 0,
        compiledWorldDraws: owner._renderGraph?._worldDrawCommands?.metrics ?? null,
        samples, quality: { preset: video.qualityPreset, scale: video.renderScale,
          resolutionDynamic: video.dynamicResolution, graph: video.renderGraph,
          graphAvailable: !state.render.renderGraphUnavailable,
          shadows: video.shadows, bloom: video.bloom,
          particles: video.particleQuality, frameCap: video.frameCap,
          buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight] } };
    }, { exactProgramComparison, coveredReplyComparison }));
    arm.proof = end.proof;
    arm.backend = end.backend;
    arm.quality = end.quality;
    if (hardware) requireHardwareD3D11(arm.backend);
    arm.gpuTimerActivity = end.gpuTimerActivity;
    arm.hudScope = end.hudScope;
    arm.rigidNormalDraws = end.rigidNormalDraws;
    if (coveredReplyComparison) arm.replyWork = end.replyWork;
    if (compiledWorldComparison) arm.compiledWorldDraws = end.compiledWorldDraws;
    if (exactProgramComparison) arm.exactProgramSeen = end.exactProgramSeen;
    if (end.deliveries) arm.combatDeliveries = end.deliveries;
    if (!arrivalWitness) arm.motion = summarizeFrames(end.samples, end.proof, end.origin);
    if (arm.motion) {
      arm.workerTiming = await withinProbeTime('Read worker timing', 8_000, () =>
        page.evaluate(([start, end]) => window.__SF_LANE_FLIGHT_TIMING__?.(start, end),
          [end.proof.start.wallMs - end.origin, end.proof.comparison.wallMs - end.origin]));
    }
    if (gpuColorWitness) {
      await page.screenshot({ path: join(output, `${label}-color.png`), timeout: 8_000 }).catch(() => {});
      arm.gpuColor = await withinProbeTime('Measure post-tape color GPU passes', 8_000, () => page.evaluate(async () => {
        const sf = window.SF;
        const state = sf?.state;
        const owner = sf?.registry?.get?.('render');
        const timers = state?.render?.gpuTimers;
        if (!owner?.renderer || !timers?.setEnabled || !timers.drainPending || !timers.getReport) {
          return { ok: false, reason: 'GPU timers unavailable' };
        }
        const run = state?.run;
        const isActiveFight = () => sf.state === state && state.mode === 'flight'
          && state.run === run && run?.phase === 'active';
        if (!isActiveFight()) return { ok: false, reason: 'post-tape round is not active' };
        const before = { frame: owner.renderer.info.render.frame, tick: state.tick, at: performance.now() };
        const previous = timers.getCapability();
        timers.reset();
        try {
          if (!timers.setEnabled(true)) return { ok: false, reason: 'GPU timer extension unavailable or refused' };
          await new Promise(resolve => setTimeout(resolve, 2500));
          const after = { frame: owner.renderer.info.render.frame, tick: state.tick, at: performance.now() };
          const drain = await timers.drainPending();
          const report = timers.getReport();
          const active = isActiveFight();
          const usable = active && drain.drained && report.captureValid === true;
          return { ok: usable, reason: usable ? null : 'GPU timer capture incomplete, inactive or rejected',
            active, frames: after.frame - before.frame, ticks: after.tick - before.tick, wallMs: after.at - before.at,
            drain, passes: report.passes, queryCounts: report.queryCounts, captureValid: report.captureValid,
            terminals: report.terminals?.slice?.(-12) ?? [] };
        } finally {
          timers.setEnabled(previous.enabled);
          if (previous.submissionsPaused) timers.pauseSubmissions();
        }
      }));
      if (!arm.gpuColor.ok) arm.errors.push(`gpu color witness: ${arm.gpuColor.reason}`);
    }
    if (retentionWitness) {
      if (!arm.retention) arm.retention = {};
      arm.retention.afterFight = await withinProbeTime('Read post-fight retention snapshot', 8_000, () => readRetentionSnapshot(page));
    }
    if (arrivalWitness) {
      try { laterCompositorPicture = await captureArrivalTapeBoundary(page, arm); }
      catch (error) { laterCompositorPicture = { status: 'unknown', reason: error.message }; }
    } else await withinProbeTime('Capture reference picture', 15_000, async () => {
      if (isMatchedPair) arm.picture = { before: await page.evaluate(readReferencePictureStamp) };
      await page.screenshot({ path: join(output, `${label}.png`), timeout: 12_000 });
      if (arm.picture) arm.picture.after = await page.evaluate(readReferencePictureStamp);
    });
    if (rigidNormalWitness && label === 'candidate') {
      try { await captureRenderReplay(page, arm, 'rigidNormal', true); }
      catch (error) { arm.rigidNormal = { ok: false, reason: error.message }; }
    }
    if (retentionWitness) {
      if (!arm.retention) arm.retention = {};
      try {
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: /^End run\b/ }).click({ timeout: 15_000 });
        await page.getByRole('button', { name: /^Retire run\b/ }).click({ timeout: 15_000 });
        await page.waitForFunction(() => window.SF?.ctx?.screenManager?.top() === 'crucibleResults', null, { timeout: 30_000 });
        await page.locator('[data-action="hangar"], button.sf-runover__hangar').first().click({ timeout: 15_000 });
        await page.waitForFunction(() => window.SF?.ctx?.screenManager?.top() === 'crucible', null, { timeout: 30_000 });
        const crucibleBack = page.locator('[data-screen="crucible"] .sf-back').first();
        await crucibleBack.evaluate((button) => button.click());
        await page.waitForTimeout(300);
        if (await page.evaluate(() => window.SF?.ctx?.screenManager?.top() === 'crucible').catch(() => false)) {
          await crucibleBack.evaluate((button) => button.click()).catch(() => {});
        }
        await page.waitForFunction(() => window.SF?.ctx?.screenManager?.top() === 'mainMenu'
          && window.SF?.state?.mode === 'menu' && window.SF?.state?.run?.phase === 'inactive', null, { timeout: 30_000 });
        await page.waitForTimeout(1500);
        arm.retention.afterTitleReturn = await withinProbeTime('Read title retention snapshot', 8_000, () => readRetentionSnapshot(page));
        await page.screenshot({ path: join(output, `${label}-title.png`), timeout: 8_000 }).catch(() => {});
        await page.evaluate(({ seed, wave }) => (async () => {
          const sf = window.SF;
          const L = await import('/src/ui/crucibleLaunch.js');
          const { SWARM_RULESET, SWARM_WAVE_MAX } = await import('/src/data/swarmMode.js');
          const launchArgs = { seed, arenaId: L.CRUCIBLE_ARENA_ID, ruleset: SWARM_RULESET, startWave: wave };
          const setup = L.crucibleSetupFor({ ...launchArgs, starterId: L.CRUCIBLE_DEFAULT_STARTER_ID });
          if (setup.ok && wave > SWARM_WAVE_MAX) {
            const { normalizeSwarmResume } = await import('/src/systems/survivalRecords.js');
            setup.value.resume = normalizeSwarmResume({ wave, seed, arenaId: launchArgs.arenaId, ruleset: SWARM_RULESET,
              ship: { defId: setup.value.hullId, loadout: setup.value.loadout },
              run: { wave: wave - 1, telemetry: { startWave: wave, deepContinued: true, swarmStake: 'contender' } } });
          }
          if (!setup.ok || !L.requestCrucibleRun(sf.bus, setup, SWARM_RULESET)) throw new Error('second launch rejected');
        })(), { seed: tape.seed, wave: tape.wave });
        const secondDeadline = Date.now() + 180_000;
        let secondActive = false;
        while (Date.now() < secondDeadline) {
          secondActive = await page.evaluate(({ wave }) => {
            const state = window.SF.state;
            return state.mode === 'flight' && state.run?.phase === 'active' && state.run.wave === wave
              && !state.render.loadSession?.veil?.holdsSim;
          }, { wave: tape.wave }).catch(() => false);
          if (secondActive) break;
          await page.evaluate(PRESS_THROUGH_SCREENS).catch(() => {});
          await page.waitForTimeout(500);
        }
        if (!secondActive) throw new Error('second launch did not reach active flight');
        arm.retention.secondLaunchActive = await withinProbeTime('Read second launch retention snapshot', 8_000, () => readRetentionSnapshot(page));
        await page.screenshot({ path: join(output, `${label}-second.png`), timeout: 8_000 }).catch(() => {});
      } catch (error) {
        arm.retention.error = String(error?.message || error).slice(0, 500);
      }
    }
    arm.stage = 'captured';
    console.log(label, end.proof?.status, arm.motion?.submissionsPerSecond, arm.motion?.minObservedScale);
  } catch (error) {
    arm.errors.push(error.message);
    console.error(label, error.message);
    if (arm.stage === 'entering-round' || arm.stage === 'reference-fight' || arm.stage === 'frozen-picture'
) {
      const transition = await withinProbeTime('Failure state query', 3_000, () => page.evaluate(() => {
        const { state, loop } = window.SF;
        const overlay = document.getElementById('boot-overlay');
        const graphics = loop?.getDiagnostics?.()?.presentationFailure?.graphics ?? null;
        return { mode: state.mode, tick: state.tick, phase: state.run?.phase ?? null, wave: state.run?.wave ?? null,
          loadingStage: overlay?.dataset.loadingStage ?? null,
          failure: window.__readReferenceFightFailure?.() ?? overlay?.dataset.startupFailure ?? null, graphics };
      })).catch(() => null);
      if (transition) arm.transition = transition;
      await writeReport();
      await withinProbeTime('Failure picture', 3_000, () =>
        page.screenshot({ path: join(output, `${label}-failure.png`), timeout: 3_000 })).catch(() => {});
    }
  } finally {
    try {
      await stopProfiles?.().catch(error => arm.errors.push(error.message));
      if (arrivalWitness && page) {
        try { arm.arrivalWitness = await saveArrivalWitness(page, arm); }
        catch (error) { arm.arrivalWitness = { status: 'unknown', reason: error.message }; }
        if (laterCompositorPicture) arm.arrivalWitness.laterCompositorPicture = laterCompositorPicture;
        if (arm.arrivalWitness.reason) console.error(label, 'arrival witness:', arm.arrivalWitness.reason);
      }
    } finally {
      try { if (browserServer) await withinProbeTime('Browser close', 5_000, () => browserServer.close()); }
      catch (error) {
        try {
          await withinProbeTime('Owned browser termination', 5_000, () => browserServer.kill());
          arm.browserCleanup = { terminated: true, reason: error.message };
        } catch (killError) {
          arm.cleanupFailed = true;
          arm.errors.push(`browser cleanup: ${error.message}; ${killError.message}`);
        }
      }
      try { if (server) await withinProbeTime('Bench server close', 5_000, () => server.close()); }
      catch (error) {
        arm.cleanupFailed = true;
        arm.errors.push('bench cleanup: ' + error.message);
      }
    }
  }
  return arm;
}

const reverse = args.includes('--reverse');
const fightKey = arm => arm.proof?.status === 'complete'
    && arm.proof.appliedCommands === tape.commands.length && arm.proof.totalCommands === tape.commands.length
  ? JSON.stringify([arm.proof.start.tick, arm.proof.start.sha256, arm.proof.start.rngState, arm.proof.start.weaponEntropy,
    arm.proof.comparison.tick, arm.proof.comparison.sha256, arm.proof.comparison.rngState, arm.proof.comparison.weaponEntropy,
    arm.proof.comparison.census, arm.quality, arm.backend]) : null;
const armCompleted = arm => !arm.errors.length
  && (arrivalWitness ? arm.proof?.status === 'complete' && arm.arrivalWitness?.status === 'observed'
    : !!arm.motion?.submissions);
const isMatchedPair = Boolean(baselineSource || renderSwitch)
  && !renderReplay && !liveProfile && !arrivalWitness;
const order = baselineSource || renderSwitch ? (reverse ? ['candidate', 'baseline'] : ['baseline', 'candidate'])
  : renderReplay || liveProfile || timelineProfile || steadyOnly ? ['steady'] : adaptiveOnly ? ['adaptive']
    : arrivalWitness ? ['steady'] : reverse ? ['adaptive', 'steady'] : ['steady', 'adaptive'];
if (!baselineSource && !renderSwitch && order.length === 2 && args.includes('--repeat-steady')) {
  order.push('steady-repeat');
}
for (const label of order) {
  const arm = await runArm(label === 'adaptive', label);
  if (arm.cleanupFailed) {
    report.status = 'aborted';
    await writeReport();
    // Returning to game-lock ends the Windows job even if a browser child or server socket survived.
    process.exit(1);
  }
  if (isMatchedPair && report.arms.length === 1 && (!armCompleted(arm) || !fightKey(arm))) {
    report.status = 'aborted';
    await writeReport();
    process.exit(1);
  }
  await writeReport();
}
if (renderReplay) {
  if (!report.arms[0][renderReplay]?.ok || report.arms[0].errors.length) process.exitCode = 1;
} else if (timelineProfile) {
  if (!report.arms[0].timeline || report.arms[0].errors.length) process.exitCode = 1;
} else if (liveProfile) {
  const [arm] = report.arms;
  if (!arm.profiles?.main || !arm.profiles?.worker || arm.proof?.status !== 'complete' || arm.errors.length) process.exitCode = 1;
} else if (baselineSource || renderSwitch) {
  const baseline = report.arms.find(arm => arm.label === 'baseline');
  const candidate = report.arms.find(arm => arm.label === 'candidate');
  report.artComparison = compareObservedArt(baseline, candidate);
  report.matched = !!fightKey(baseline) && fightKey(baseline) === fightKey(candidate);
  if (exactProgramComparison) report.exactProgramCompared = candidate.exactProgramSeen && !baseline.exactProgramSeen;
  if (compiledWorldComparison) {
    report.compiledWorldCompared = baseline.compiledWorldDraws === null
      && ['color', 'normal', 'program', 'layout'].every(key => candidate.compiledWorldDraws?.[key] > 0);
  }
  if (coveredReplyComparison) {
    report.coveredReplyCompared = baseline.replyWork?.deferredForPicture === 0
      && candidate.replyWork?.deferredForPicture > 0;
  }
  if (!report.matched || !report.artComparison.sameObservedRevisions || (exactProgramComparison && !report.exactProgramCompared)
    || (compiledWorldComparison && !report.compiledWorldCompared)
    || (coveredReplyComparison && !report.coveredReplyCompared)
    || (rigidNormalWitness && !candidate.rigidNormal?.ok)
    || (retentionWitness && !report.arms.every(arm => arm.retention?.afterTitleReturn && arm.retention?.secondLaunchActive))
    || (baselineSource && !Object.keys(baseline.overlayFiles || {}).length)
    || (candidateSource && !Object.keys(candidate.overlayFiles || {}).length)
    || !report.arms.every(armCompleted)) process.exitCode = 1;
} else {
  const steady = report.arms.find(arm => arm.label === 'steady');
  const adaptive = report.arms.find(arm => arm.label === 'adaptive');
  const repeat = report.arms.find(arm => arm.label === 'steady-repeat');
  report.steadyRepeatMatched = repeat ? !!fightKey(steady) && fightKey(steady) === fightKey(repeat) : null;
  report.matched = adaptiveOnly || arrivalWitness || steadyOnly ? null : !!fightKey(steady) && fightKey(steady) === fightKey(adaptive)
    && report.steadyRepeatMatched !== false;
  if (!arrivalWitness && !steadyOnly) report.adaptiveActivated = adaptive.motion?.minObservedScale < 1 && adaptive.motion.cuePeak > 0;
  if (report.matched === false || (!arrivalWitness && !steadyOnly && !report.adaptiveActivated)
    || !report.arms.every(armCompleted)) process.exitCode = 1;
}
report.status = 'finished';
await writeReport();
