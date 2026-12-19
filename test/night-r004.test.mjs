// R004 (EMBER-NIGHT 20261219T000100Z) — census + parity pins for
// src/render/uiStage.js async / trace / events sites. Line refs are pre-hunk;
// the two landed hunks shift later lines. Live producers (derived):
// renderUpdatePhase.js frozen branch calls presentUiStage every presented frame
// (L107) and releases the stage on flight-resume (L129); its flight branch calls
// tickUiStagePrewarm every flight frame (L147). buildStage fires ONE
// loadSceneContent chain per build; presentUiStage swaps (release + rebuild on
// the reused scene shell, L467-472) are the only supersede path.
//
// CENSUS (per site: driver, duplicate/stale potential, before cost on identical
// input, consumer observability, verdict):
// A1 prepareForFirstDraw `await yieldToBrowser()` (pre-hunk L1443 chunk loop,
//   L1463 post-warmup). Once per build, never per frame. Sequential pacing
//   yields (ceil(textures/12) chunked-only + 1): no concurrent duplicate exists
//   to join, and bootShellPacing already joins concurrent boot yields
//   (worldHandoff). Coalescing changes upload cadence = semantics. Consumer:
//   main-thread responsiveness during admission. STOP-COLD.
// A2 loadSceneContent props (uiStage.js L996-1001): `await Promise.all(
//   spec.props.map(async (placement) => await loadPart(...)))`. Array.map
//   invokes each async callback synchronously and each callback reaches the
//   loader before suspending at its first await, so ALL placements are in
//   flight in one synchronous burst — not sequential awaits. arena-foundry
//   seats place_conveyor_truss TWICE consecutively (L132-133, Swarm-door
//   route), giving two equivalent requests (same file/slot/built/renderer,
//   null options) while the first is unsettled. assetLoader already joins
//   the DECODE (admitAuthoredAssetTask url+slot), but each unshared uiStage
//   call still mints its own residency lease, consumer predicate and
//   texture-preupload walk. LANDED (kept after premise re-derivation): one
//   in-flight per equivalent request per build, released at settlement,
//   non-primitive options never shared. The pin drives a HELD (gated) truss
//   load so both placements are issued before any settlement exists.
// A3 loadPart/loadPartOnce (uiStage.js L1010 hull leg; L1110-1114 urls).
//   The hull leg is a single sequential call after props (disjoint prefixes),
//   so no pair joins there. Release mode defaults true (releaseMode.js), so
//   one load tries the release url then the source url: a failing build costs
//   2 loader calls, a succeeding build 1 (first url) — a berth fail-then-retry
//   totals 3 hull calls, before==after for sharing. Killcam picks are deduped
//   by visual key (killcamStage.js L120-122) and decoded in awaited batches of
//   two via Promise.all(map) (L154-160): same-file different-key picks in one
//   batch join concurrently with identical {admissionDeadline:true} options,
//   later batches re-request after settlement. The sharing pin therefore uses
//   the failing truss PAIR: shared attempts = 2 calls (one loadPartOnce, two
//   urls) vs 4 unshared; settlement release plus fresh per-build scope let
//   the next build retry (+1 success call; total 3). STOP-COLD cross-build
//   sharing: residency owner differs per build, per-build scope is exact.
// A4 prepareForFirstDraw `await compileScenePipelinesSafely` (pre-hunk L1398).
//   Once per build, but the SCENE SHELL is reused across builds
//   (stageShells, L318) while the callee snapshots programs from the subject at
//   issue time (pipelineReadiness.js L2749 issueTargetPrograms) and joins by
//   subject identity (compilePipelinesSafely.js L170). A hull/scene swap during
//   the old build's compile therefore joined the dead build's snapshot: new
//   roots missed compilation and a stale drain failure rejected the valid new
//   build. LANDED: per-build AbortSignal passed to the helper, aborted in
//   disposeBuilt; settled compiles have no waiter (no-op), a live joiner keeps
//   the shared wait, late settlements deliver to no one (helper contract).
// A5 `await residencyLane(roots,{isActive:()=>!disposed})` (pre-hunk L1429).
//   Prewarm builds only, once per build. renderer.js keys pendingFor by subject
//   identity (pipelineReadiness.js L1559-1560) — a fresh roots array per build
//   can never join — and ownerKey falls back to the isActive arrow identity.
//   Uploads of cache-shared primitives are idempotent in three; the duplicated
//   cost is one JS walk per prewarm. Fix would need renderer.js subject
//   normalization (outside write set) for no GPU saving. STOP-COLD.
// T1 prepareForFirstDraw `root.traverse` texture census (pre-hunk L1412).
//   Once per build over admitted roots only; output is the texture Set +
//   prepared.textures observability. No dirty texture membership exists to
//   consume: authored roots arrive via groupFromBlueprint but killcam roots do
//   not, and the walk must precede the residency lane because lane success is
//   only known after its await (skipping it would change prepared.textures).
//   One bounded walk per build vs multi-second compile/decode: unproven
//   duplication. STOP-COLD (output pinned below).
// T2 `shadowLight.shadow.needsUpdate=true` in warmupStage (pre-hunk L1474) and
//   drawStage warm-berth branch (pre-hunk L1567). Exactly-once per mount by
//   construction: warmupPending arms in prepare (berth/non-requested) and is
//   consumed by warmupStage or the first berth draw (markStageWarm). Authored
//   rigs latch shadow.autoUpdate=false (L1316), so the flag IS the bake; live
//   rigs re-render shadows anyway. Removing/coalescing either write changes
//   GPU shadow cadence on an Intel iGPU path. STOP-COLD (counts pinned below).
// E1 presentLogbookCapture `request.signal.addEventListener('abort',…,once)`
//   (uiStage.js L416). Producer logbookMedia requestTapeStill (L50-64): one
//   real AbortController job per request; the producer attaches its onAbort
//   at L61 and its finish removes it (L58). finishLogbookCapture removes
//   uiStage's listener (L390) before aborting the INTERNAL capture signal
//   and calling request.finish; guarded by capture identity; every
//   termination path routes through it; the sync attach block has no await
//   between canCaptureLogbook's aborted check (L380-382) and registration.
//   STOP-COLD production (already disconnects on every termination path).
//   Listener-count seam (derived): the helper patches ONE signal instance
//   and counts cumulative add/remove CALLS on it; the producer's add predates
//   the patch and is uncounted. On replacement the stale signal therefore
//   reads add==1 (stale uiStage attach) and remove==2 (stale uiStage remove
//   plus producer remove in its finish). The successor is a NEW media job on
//   a NEW signal — frame() returns on 'interrupted' (logbookMedia L214), so
//   no successor exists until a fresh frame() after the first job settles;
//   its counts patch its own signal. Pins assert that truth plus behavior
//   (finish order and draws), never a cross-signal cumulative.
//
// Seam limits (honest): loads enter through setUiStagePartLoaderForTest (the
// module's own test seam, as ui-stage-berth-prewarm.test uses); node-visit
// counts for T1 are not observable without patching Object3D, so census OUTPUT
// (initTexture calls == Set size == prepared.textures) is pinned instead;
// shadow writes are counted via an instance setter on the real THREE shadow;
// AbortSignal counts patch one real signal instance's methods (cumulative
// add/remove calls on THAT signal only; a successor job's signal is patched
// separately) best-effort — behavioral finish/draw pins stand if refused.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  presentUiStage, releaseUiStage, releaseUiStagePrewarm,
  setUiStagePartLoaderForTest, tickUiStagePrewarm, uiStageReport,
} from '../src/render/uiStage.js';
import { stageLoadSession } from '../src/core/loadSession.js';
import { createSimulation } from '../src/core/sim.js';
import { chronicler } from '../src/systems/chronicler.js';
import { createLogbookMedia } from '../src/ui/logbookMedia.js';

function reset() {
  releaseUiStage('r004-test-reset');
  releaseUiStagePrewarm('r004-test-reset');
  setUiStagePartLoaderForTest(null);
}

function ops(log, op) { return log.filter((entry) => entry.op === op); }

async function settle(predicate, label, tries = 500) {
  for (let i = 0; i < tries; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.fail(`timed out waiting for ${label}: ${JSON.stringify(uiStageReport())}`);
}

// Counting setter on the real light shadow (installed from the compile stub,
// which receives the scene before warmupStage/drawStage can write).
const shadowCounters = [];
function installShadowCounter(scene) {
  const light = scene && scene.children.find((node) => node.isDirectionalLight && node.shadow);
  if (!light || shadowCounters.some((counter) => counter.shadow === light.shadow)) return;
  const counter = { shadow: light.shadow, writes: 0, patched: false };
  try {
    let value = light.shadow.needsUpdate === true;
    Object.defineProperty(light.shadow, 'needsUpdate', {
      configurable: true,
      get: () => value,
      set: (next) => { counter.writes++; value = next; },
    });
    counter.patched = true;
  } catch (_) { /* behavioral pins below still stand */ }
  shadowCounters.push(counter);
}

function stubRenderer(log, { gatedCompile = false } = {}) {
  let target = null;
  const clear = new THREE.Color();
  const gates = [];
  return {
    gates,
    domElement: { isConnected: false },
    autoClear: true,
    shadowMap: { enabled: false },
    info: { programs: [] },
    scene: null,
    render(scene) { this.scene = scene; log.push({ op: 'render' }); },
    compileAsync(scene) {
      log.push({ op: 'compile' });
      installShadowCounter(scene);
      if (!gatedCompile) return new Promise((resolve) => setTimeout(resolve, 0));
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      gates.push({ resolve, reject });
      return promise;
    },
    initTexture(texture) { log.push({ op: 'initTexture', name: texture.name }); },
    getSize(v) { return v.set(1280, 720); },
    getRenderTarget() { return target; },
    setRenderTarget(value) { target = value; },
    getClearColor(out) { return out.copy(clear); },
    getClearAlpha() { return 1; },
    setClearColor(color) { clear.set(color); },
  };
}

function stubPartLoader(log) {
  return async (url, options = {}) => {
    log.push({ op: 'load', url, slot: options.slot || null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    texture.name = `map:${url}`;
    const material = new THREE.MeshStandardMaterial({ map: texture });
    return {
      primitives: [{
        name: `${url}#0`,
        geometry: new THREE.BoxGeometry(1, 1, 1),
        material,
        matrix: new THREE.Matrix4(),
      }],
    };
  };
}

function berthState() {
  return {
    mode: 'flight',
    ui: { docked: true, stageRequest: { scene: 'berth', hullDefId: 'ship_kestrel' } },
    player: { activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel' }] },
    settings: { video: { motionReduce: true } },
    render: {},
  };
}

test('A2: the foundry seats its duplicated truss placement from one in-flight load', async (t) => {
  reset(); t.after(reset);
  const log = [];
  const trussCalls = () => ops(log, 'load').filter((e) => e.url.includes('place_conveyor_truss')).length;
  const pendingTruss = [];
  const base = stubPartLoader(log);
  // Genuine concurrent overlap: the truss load is HELD unsettled, so both
  // placements — issued in the one synchronous Promise.all(map) burst — are
  // in flight before any loader outcome exists. Unshared, the burst records
  // two truss calls; sharing joins the second placement to the first (one).
  setUiStagePartLoaderForTest(async (url, options = {}) => {
    if (url.includes('place_conveyor_truss')) {
      log.push({ op: 'load', url, slot: options.slot || null });
      return new Promise((resolve) => pendingTruss.push(resolve));
    }
    return base(url, options);
  });
  const renderer = stubRenderer(log);
  const state = berthState();
  state.ui.stageRequest = { scene: 'arena-foundry' }; // crucible.js Swarm-door shape
  assert.equal(presentUiStage({ render: { renderer }, state }), true);
  await settle(() => trussCalls() >= 1, 'first truss load in flight');
  assert.equal(trussCalls(), 1,
    'both placements were issued while the first load was unsettled, and joined it (before sharing: two calls)');
  const trussRecord = () => ({
    primitives: [{
      name: 'place_conveyor_truss#0', geometry: new THREE.BoxGeometry(1, 1, 1),
      material: new THREE.MeshBasicMaterial(), matrix: new THREE.Matrix4(),
    }],
  });
  for (const resolve of pendingTruss.splice(0)) resolve(trussRecord());
  await settle(() => uiStageReport().phase === 'live', 'arena-foundry to build');
  presentUiStage({ render: { renderer }, state });
  assert.equal(trussCalls(), 1, 'settling the held load adds no second truss call');
  const loads = ops(log, 'load');
  assert.equal(loads.length, 6,
    'five unique places plus the hull, first release-mode url each; the duplicate placement adds no load');
  assert.equal(uiStageReport().props, 6, 'both truss placements are still seated');
  assert.ok(renderer.scene.getObjectByName('place_conveyor_truss_1'), 'first truss placement seated');
  assert.ok(renderer.scene.getObjectByName('place_conveyor_truss_2'), 'second truss placement seated');
});

test('A2/A3: abort at transfer — a disposed build starts no hull leg, its successor builds live', async (t) => {
  reset(); t.after(reset);
  const calls = [];
  const pending = [];
  setUiStagePartLoaderForTest((url, options) => {
    calls.push({ url, slot: options.slot });
    return new Promise((resolve) => pending.push(resolve));
  });
  const renderer = stubRenderer([]);
  const state = berthState();
  presentUiStage({ render: { renderer }, state });
  await settle(() => calls.length === 3, 'berth prop requests in flight');
  releaseUiStage('r004-abort-transfer');
  const record = () => ({
    primitives: [{
      name: 'late', geometry: new THREE.BoxGeometry(1, 1, 1),
      material: new THREE.MeshBasicMaterial(), matrix: new THREE.Matrix4(),
    }],
  });
  for (const resolve of pending.splice(0)) resolve(record());
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 2));
  assert.equal(calls.length, 3, 'no hull request starts after the build is superseded');
  assert.ok(calls.every((call) => call.slot === 'place'));
  // Transfer target: a fresh present builds and goes live on the same state.
  setUiStagePartLoaderForTest(stubPartLoader([]));
  presentUiStage({ render: { renderer }, state });
  await settle(() => uiStageReport().phase === 'live', 'successor berth to build');
  assert.equal(uiStageReport().hullDrawn, true);
});

test('A3: a failed concurrent pair shares its attempts, is released at settlement, and the next build retries', async (t) => {
  reset(); t.after(reset);
  const log = [];
  let failTruss = true;
  const trussCalls = () => ops(log, 'load').filter((e) => e.url.includes('place_conveyor_truss')).length;
  setUiStagePartLoaderForTest(async (url, options = {}) => {
    log.push({ op: 'load', url, slot: options.slot || null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (failTruss && url.includes('place_conveyor_truss')) throw new Error('r004 transient truss failure');
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    texture.name = `map:${url}`;
    return {
      primitives: [{
        name: `${url}#0`, geometry: new THREE.BoxGeometry(1, 1, 1),
        material: new THREE.MeshStandardMaterial({ map: texture }),
        matrix: new THREE.Matrix4(),
      }],
    };
  });
  const renderer = stubRenderer(log);
  const state = berthState();
  state.ui.stageRequest = { scene: 'arena-foundry' };
  presentUiStage({ render: { renderer }, state });
  await settle(() => uiStageReport().phase === 'live', 'first build settles live without its truss props');
  assert.equal(uiStageReport().props, 4, 'both truss placements failed closed to null');
  assert.equal(trussCalls(), 2,
    'one shared loadPartOnce tried both release-mode urls (before sharing: two placements x two urls = 4 calls)');
  // Settlement release plus fresh per-build scope: the retry build reaches
  // the loader again and succeeds on the first url. A failure cached at
  // settlement would leave the total at 2 and props at 4.
  failTruss = false;
  releaseUiStage('r004-truss-retry');
  presentUiStage({ render: { renderer }, state });
  await settle(() => uiStageReport().phase === 'live' && uiStageReport().props === 6,
    'retry build seats both truss placements');
  assert.equal(trussCalls(), 3,
    'retry build called the loader again: 2 failed urls + 1 success url');
  presentUiStage({ render: { renderer }, state });
  assert.ok(renderer.scene.getObjectByName('place_conveyor_truss_1'), 'retry seated the first truss placement');
  assert.ok(renderer.scene.getObjectByName('place_conveyor_truss_2'), 'retry seated the second truss placement');
  assert.equal(uiStageReport().hullDrawn, true);
});

test('A4: superseded compile is detached — B compiles afresh, settles first, late A resolution is inert', async (t) => {
  reset(); shadowCounters.length = 0; t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log, { gatedCompile: true });
  const state = berthState();
  presentUiStage({ render: { renderer }, state });
  await settle(() => ops(log, 'compile').length === 1, 'build A compile in flight');
  state.ui.stageRequest = { scene: 'berth', hullFile: 'wholeships/other_hull.glb' };
  presentUiStage({ render: { renderer }, state });
  await settle(() => ops(log, 'compile').length === 2,
    'build B starts its own compile snapshot on the reused shell (before: B joined A)');
  renderer.gates[1].resolve(); // B settles first
  await settle(() => uiStageReport().phase === 'live'
    && uiStageReport().hullFile === 'wholeships/other_hull.glb', 'build B live');
  renderer.gates[0].resolve(); // A settles late, delivered to no waiter
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 2));
  assert.equal(uiStageReport().phase, 'live', 'late A settlement cannot disturb B');
  assert.equal(uiStageReport().hullFile, 'wholeships/other_hull.glb');
  presentUiStage({ render: { renderer }, state });
  assert.equal(uiStageReport().hullDrawn, true);
});

test('A4: a late rejection from the detached build cannot steal the live successor', async (t) => {
  reset(); shadowCounters.length = 0; t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log, { gatedCompile: true });
  const state = berthState();
  presentUiStage({ render: { renderer }, state });
  await settle(() => ops(log, 'compile').length === 1, 'build A compile in flight');
  state.ui.stageRequest = { scene: 'berth', hullFile: 'wholeships/other_hull.glb' };
  presentUiStage({ render: { renderer }, state });
  await settle(() => ops(log, 'compile').length === 2, 'build B compile in flight');
  renderer.gates[1].resolve();
  await settle(() => uiStageReport().phase === 'live', 'build B live');
  const errorBefore = uiStageReport().lastError;
  renderer.gates[0].reject(new Error('r004 stale compile failure'));
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 2));
  assert.equal(uiStageReport().phase, 'live', 'stale rejection does not fail B');
  assert.equal(uiStageReport().lastError, errorBefore,
    'the disposed build swallows its failure before recording it (buildStage catch)');
  assert.equal(ops(log, 'compile').length, 2);
});

test('A4: the successor\'s own compile failure fails only itself; a fresh build retries live', async (t) => {
  reset(); shadowCounters.length = 0; t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log, { gatedCompile: true });
  const state = berthState();
  presentUiStage({ render: { renderer }, state });
  await settle(() => ops(log, 'compile').length === 1, 'build A compile in flight');
  renderer.gates[0].resolve();
  await settle(() => uiStageReport().phase === 'live', 'build A live');
  state.ui.stageRequest = { scene: 'berth', hullFile: 'wholeships/other_hull.glb' };
  presentUiStage({ render: { renderer }, state });
  await settle(() => ops(log, 'compile').length === 2, 'build B compile in flight');
  renderer.gates[1].reject(new Error('r004 successor compile failure'));
  await settle(() => uiStageReport().phase === 'failed' && uiStageReport().hullDrawn === false,
    'build B reports its own failure');
  releaseUiStage('r004-retry');
  presentUiStage({ render: { renderer }, state });
  await settle(() => ops(log, 'compile').length === 3, 'retry build compiles afresh');
  renderer.gates[2].resolve();
  await settle(() => uiStageReport().phase === 'live'
    && uiStageReport().hullFile === 'wholeships/other_hull.glb', 'retry build live');
  assert.equal(uiStageReport().hullDrawn, true);
});

test('T2: the shadow bake is armed exactly once per mount across frames, swaps, reuse and replacement', async (t) => {
  reset(); shadowCounters.length = 0; t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log);
  const state = berthState();
  presentUiStage({ render: { renderer }, state });
  await settle(() => uiStageReport().phase === 'live', 'berth prepared (warmup deferred)');
  const berthShadow = shadowCounters.at(-1);
  assert.ok(berthShadow, 'compile stub reached the berth key light');
  if (berthShadow.patched) {
    assert.equal(berthShadow.writes, 0, 'no bake is armed before the first visible berth draw');
  }
  presentUiStage({ render: { renderer }, state });
  assert.equal(uiStageReport().prepared.warm, true, 'first docked draw consumed the warmup');
  if (berthShadow.patched) assert.equal(berthShadow.writes, 1, 'first visible draw arms exactly one bake');
  for (let i = 0; i < 3; i++) presentUiStage({ render: { renderer }, state });
  if (berthShadow.patched) assert.equal(berthShadow.writes, 1, 'unchanged frames never re-arm');

  // Transition: warmupStage path (non-berth) bakes its own new light once.
  state.ui.stageRequest = { scene: 'arena-foundry' };
  presentUiStage({ render: { renderer }, state });
  await settle(() => uiStageReport().phase === 'live', 'foundry prepared and warmed');
  const foundryShadow = shadowCounters.at(-1);
  assert.notEqual(foundryShadow.shadow, berthShadow.shadow);
  if (foundryShadow.patched) assert.equal(foundryShadow.writes, 1, 'foundry warmup arms one bake');
  presentUiStage({ render: { renderer }, state });
  presentUiStage({ render: { renderer }, state });
  if (berthShadow.patched) assert.equal(berthShadow.writes, 1, 'released berth light is never written again');
  if (foundryShadow.patched) assert.equal(foundryShadow.writes, 1, 'foundry frames do not re-arm');

  // Slot reuse: back to berth on the reused shell — a NEW light, one bake, old counters frozen.
  state.ui.stageRequest = { scene: 'berth', hullDefId: 'ship_kestrel' };
  presentUiStage({ render: { renderer }, state });
  await settle(() => uiStageReport().phase === 'live', 'rebuilt berth prepared');
  const reusedShadow = shadowCounters.at(-1);
  assert.notEqual(reusedShadow.shadow, berthShadow.shadow);
  if (reusedShadow.patched) assert.equal(reusedShadow.writes, 0, 'reused slot starts unarmed');
  presentUiStage({ render: { renderer }, state });
  if (reusedShadow.patched) assert.equal(reusedShadow.writes, 1, 'reused slot bakes once on its first draw');
  if (berthShadow.patched) assert.equal(berthShadow.writes, 1, 'detached first light stays silent');

  // Device replacement: a new renderer rebuilds; only its light is armed.
  const log2 = [];
  const replacement = stubRenderer(log2);
  presentUiStage({ render: { renderer: replacement }, state });
  await settle(() => uiStageReport().phase === 'live', 'replacement-renderer berth prepared');
  const replacementShadow = shadowCounters.at(-1);
  presentUiStage({ render: { renderer: replacement }, state });
  if (replacementShadow.patched) assert.equal(replacementShadow.writes, 1);
  if (reusedShadow.patched) assert.equal(reusedShadow.writes, 1, 'retired renderer light stays silent');
});

test('T1: the texture census output is pinned on both lanes (chunked uploads vs residency)', async (t) => {
  reset(); shadowCounters.length = 0; t.after(reset);
  const log = [];
  setUiStagePartLoaderForTest(stubPartLoader(log));
  const renderer = stubRenderer(log);
  const state = berthState();
  presentUiStage({ render: { renderer }, state });
  await settle(() => uiStageReport().phase === 'live', 'chunked berth prepared');
  assert.equal(uiStageReport().prepared.lane, 'chunked');
  assert.equal(uiStageReport().prepared.textures, 4, 'three props plus hull, one map each');
  assert.equal(ops(log, 'initTexture').length, 4, 'chunked lane uploads exactly the census set');

  reset(); shadowCounters.length = 0;
  const log2 = [];
  setUiStagePartLoaderForTest(stubPartLoader(log2));
  const flight = {
    mode: 'flight',
    ui: { dockInRange: true, docked: false, screenStack: [] },
    player: { activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel' }] },
    settings: { video: { motionReduce: true } },
    render: stageLoadSession({
      'paint.firstPlayableFrameAt': 1,
      prepareAuthoredGpuResidency(subject) {
        const roots = Array.isArray(subject) ? subject : [subject];
        log2.push({ op: 'residency', roots: roots.map((root) => root.name) });
        return Promise.resolve({ skipped: false });
      },
    }),
  };
  assert.equal(tickUiStagePrewarm({ render: { renderer: stubRenderer(log2) }, state: flight }), true);
  await settle(() => uiStageReport().prewarm?.warmupPending === true, 'prewarm prepared on the lane');
  assert.equal(uiStageReport().prewarm.prepared.lane, 'residency');
  assert.equal(uiStageReport().prewarm.prepared.textures, 4,
    'the census still runs before the lane: prepared.textures is lane-independent observability');
  assert.equal(ops(log2, 'initTexture').length, 0, 'no timer-burst uploads while flying');
  assert.equal(ops(log2, 'residency').length, 1, 'one lane pass over the admitted roots');
});

// --- E1: logbook capture listener lifecycle through the live media producer ---

function logbookRun() {
  const sim = createSimulation({ seed: 4242, systems: [chronicler] });
  sim.state.mode = 'flight'; sim.state.meta.createdAt = 'logbook-4242';
  sim.state.world.currentSectorId = 'sector_helios'; sim.state.playerId = 1;
  const record = (id, tick) => {
    sim.state.tick = tick; sim.state.simTime = tick / 60;
    sim.bus.emit('entity:killed', { id, victimId: id, victimName: `Gull ${id}`, killerId: 1, killerName: 'You',
      cause: 'kinetic', pos: { x: 12, z: 30 } });
    sim.registry.get('chronicler').update(1 / 60, sim.state);
  };
  record(7, 600); record(8, 1200);
  return sim;
}

function memoryStore() {
  const records = new Map();
  return { records, async all() { return [...records.values()]; },
    async put(row) { records.set(row.key, row); return true; }, async close() {} };
}

function urlApi() {
  let seq = 0;
  return { revoked: [], createObjectURL() { return `blob:logbook-${++seq}`; },
    revokeObjectURL(url) { this.revoked.push(url); } };
}

function payoffRecording(sectorId = 'sector_helios') {
  return { seed: 4242, tickRate: 60, playerId: 1,
    poseFrames: [1197, 1203].map((tick) => ({ tick, scene: { sectorId },
      poses: [1, 8].map((id) => ({ id: String(id), generation: 0, tick, type: 'ship',
        visual: 'ship_kestrel', x: id * 15 + tick - 1200, z: 0, heading: 0, player: id === 1 })) })) };
}

const stillBlob = new Blob(['staged still']);
function encodeTapeStill(frame) {
  assert.equal(frame.width, 480);
  assert.equal(frame.height, 270);
  assert.equal(frame.data[0], 35);
  return stillBlob;
}

function goldRenderer() {
  const renderer = {
    draws: 0, readbacks: 0, target: null,
    autoClear: false, shadowMap: { enabled: true },
    getSize: (out) => out.set(1920, 1080),
    getRenderTarget: () => renderer.target,
    setRenderTarget: (value) => { renderer.target = value; },
    getClearColor: (out) => out.set(0xff8811), getClearAlpha: () => 1, setClearColor: () => {},
    render() { renderer.draws++; assert.equal(renderer.target?.width, 480, 'the held framebuffer is kept'); },
    readRenderTargetPixels(rt, _x, _y, width, height, pixels) {
      renderer.readbacks++;
      assert.equal(width, rt.width);
      pixels[(height - 1) * width * 4] = 35;
    },
  };
  return renderer;
}

function okRecord() {
  return { primitives: [{
    geometry: new THREE.BoxGeometry(), material: new THREE.MeshBasicMaterial(),
    matrix: new THREE.Matrix4(),
  }] };
}

function countSignalListeners(signal) {
  const counts = { add: 0, remove: 0, patched: false };
  try {
    const { addEventListener, removeEventListener } = signal;
    Object.defineProperty(signal, 'addEventListener', {
      configurable: true,
      value: function (...args) { counts.add++; return addEventListener.apply(this, args); },
    });
    Object.defineProperty(signal, 'removeEventListener', {
      configurable: true,
      value: function (...args) { counts.remove++; return removeEventListener.apply(this, args); },
    });
    counts.patched = true;
  } catch (_) { /* behavioral pins stand without listener counts */ }
  return counts;
}

function countFinish(request) {
  const calls = [];
  const orig = request.finish;
  request.finish = (status, frame) => { calls.push(status); return orig(status, frame); };
  return calls;
}

async function pumpLogbook(renderer, state, done, tries = 300) {
  for (let i = 0; i < tries && !done(); i++) {
    presentUiStage({ render: { renderer }, state });
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test('E1: abort mid-attach finishes once, disconnects, and late loads cannot resurrect it', async (t) => {
  reset(); t.after(reset);
  const { state, bus } = logbookRun();
  state.ui.screenStack = ['codex'];
  const store = memoryStore();
  const pending = [];
  setUiStagePartLoaderForTest(() => {
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    pending.push(resolve);
    return promise;
  });
  const media = createLogbookMedia({ state, bus }, { store, urlApi: urlApi(),
    footage: () => ({ recording: () => payoffRecording() }), encodeTapeStill });
  t.after(() => media.dispose());
  const renderer = goldRenderer();
  await media.restore();
  const still = media.frame();
  const request = state.ui.logbookStillRequest;
  assert.ok(request && request.tick === 1200, 'live producer issued the tape still request');
  const listeners = countSignalListeners(request.signal);
  const finishes = countFinish(request);
  assert.equal(presentUiStage({ render: { renderer }, state }), false);
  assert.ok(pending.length >= 1, 'capture build started its loads');
  if (listeners.patched) assert.equal(listeners.add, 1, 'uiStage attached one abort listener');
  // Transfer: flight resumes — the media producer aborts the job on its next frame.
  state.mode = 'flight'; state.ui.screenStack.length = 0;
  media.frame();
  await still;
  assert.deepEqual(finishes, ['interrupted'], 'exactly one finish reaches the producer');
  // Counts include the producer's own disconnect on the same signal (its onAbort
  // fires first and removes itself), so >=1 proves uiStage disconnected too.
  if (listeners.patched) assert.ok(listeners.remove >= 1, 'finish disconnected the abort listener');
  for (const resolve of pending.splice(0)) resolve(okRecord());
  await pumpLogbook(renderer, state, () => false, 3);
  assert.equal(store.records.size, 0, 'late loads write no still');
  assert.equal(state.ui.logbookStillRequest, undefined);
  tickUiStagePrewarm({ state });
  releaseUiStage('flight-resumed');
  assert.deepEqual(finishes, ['interrupted'], 'repeated teardown paths cannot finish twice');
});

test('E1: renderer replacement disconnects the stale capture; the successor re-captures on its own signal; re-entry succeeds', async (t) => {
  reset(); t.after(reset);
  const { state, bus } = logbookRun();
  state.ui.screenStack = ['codex'];
  const store = memoryStore();
  let mode = 'pending';
  const pending = [];
  setUiStagePartLoaderForTest(() => {
    if (mode === 'ok') return okRecord();
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    pending.push(resolve);
    return promise;
  });
  const media = createLogbookMedia({ state, bus }, { store, urlApi: urlApi(),
    footage: () => ({ recording: () => payoffRecording() }), encodeTapeStill });
  t.after(() => media.dispose());
  const renderer1 = goldRenderer();
  const renderer2 = goldRenderer();
  await media.restore();
  const still = media.frame();
  const request = state.ui.logbookStillRequest;
  assert.ok(request && request.tick === 1200);
  const listeners = countSignalListeners(request.signal);
  const finishes = countFinish(request);
  presentUiStage({ render: { renderer: renderer1 }, state });
  presentUiStage({ render: { renderer: renderer2 }, state }); // device replacement
  assert.deepEqual(finishes, ['interrupted'], 'replacement finished the first capture in order');
  // Derived per-signal truth: the producer's add on this signal predates the
  // patch (uncounted), so add==1 is the stale uiStage attach alone; remove==2
  // is the stale uiStage remove in finishLogbookCapture plus the producer's
  // remove in its finish. No successor can have attached on this signal:
  // replacement deleted logbookStillRequest, and a successor is a new media
  // job on a new signal (frame() returns on 'interrupted').
  if (listeners.patched) {
    assert.equal(listeners.add, 1, 'only the stale uiStage capture attached on this signal');
    assert.equal(listeners.remove, 2, 'stale capture and producer both disconnected on replacement');
  }
  mode = 'ok';
  for (const resolve of pending.splice(0)) resolve(okRecord());
  await still; // first media job settled 'interrupted' and cleared `active`
  const still2 = media.frame();
  const request2 = state.ui.logbookStillRequest;
  assert.ok(request2 && request2.tick === 1200, 'successor job issued a fresh tape still request');
  const finishes2 = countFinish(request2);
  const listeners2 = countSignalListeners(request2.signal);
  await pumpLogbook(renderer2, state, () => finishes2.includes('ready'));
  await still2;
  assert.deepEqual(finishes, ['interrupted'], 'stale capture finished exactly once, in order');
  assert.deepEqual(finishes2, ['ready'], 'successor capture finishes ready on the replacement renderer');
  assert.equal(renderer1.draws, 0, 'stale capture never reached the successor renderer');
  assert.equal(renderer2.draws, 1);
  assert.equal(renderer2.readbacks, 1);
  assert.equal([...store.records.values()][0]?.tick, 1200);
  assert.equal([...store.records.values()][0]?.blob, stillBlob);
  if (listeners.patched) {
    assert.equal(listeners.add, 1, 'successor never touched the stale signal');
    assert.equal(listeners.remove, 2, 'stale signal counts stand after the successor');
  }
  if (listeners2.patched) {
    assert.equal(listeners2.add, 1, 'successor attached its own listener on its own signal');
    assert.equal(listeners2.remove, 2, 'successor and its producer disconnected at the ready finish');
  }

  // Re-entry on the live bus: a fresh media owner captures the same entry again.
  media.dispose();
  store.records.clear();
  const again = createLogbookMedia({ state, bus }, { store, urlApi: urlApi(),
    footage: () => ({ recording: () => payoffRecording() }), encodeTapeStill });
  t.after(() => again.dispose());
  await again.restore();
  const second = again.frame();
  await pumpLogbook(renderer2, state, () => store.records.size === 1);
  await second;
  assert.equal(store.records.size, 1, 're-entered capture stored its still');
  assert.equal([...store.records.values()][0]?.blob, stillBlob);
});
