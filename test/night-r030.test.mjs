// R030 trial: hazardArcVfx trace sites — tickBolts position.needsUpdate (L485),
// tickStorm position.needsUpdate (card L583, L592 after this packet), tickCoil crawl
// position.needsUpdate (card L658, L667 after), placeInFrame root.updateMatrixWorld(true)
// (L399), tickCoil hull.traverse (card L617, L626 after).
//
// Census (derived live producers, current tree). Entry: updateHazardTotemVisuals
// (hazardArcVfx.js:672) from renderer.js:23389 once per presented frame (simNow =
// worldFrame.t, renderer.js:23369), reduced = reducedFlash||reducedMotion (:691 after
// shift ~L700; gate tuple below uses that same boolean). Early-out when no coils and
// no queued discharges (:686). Coil count is per-scene arc totems; costs are per coil.
//
// - tickBolts (caller :727, 28 slots x glow+core = 56 meshes, L36/L372-378, 11 quads =
//   132 glow position floats): live bolts rewrite on chase eye or rejag step change (step gate
//   :473-475, step=max 2 at 0.04s, BOLT_LIFE 0.11s) and spawn resets step=-1
//   (spawnBolt:421, spawnGroundStrike:441). Inputs change per spawn on the live route:
//   seed carries the sim serial (hazardTotems.js:370 serial=0, +=1 at :531/:700) and
//   groundStep increments per strike (tickStorm). STOP-COLD (test C): no derivation
//   proves a step-transition or respawn rewrite byte-identical on the ordinary route;
//   the only identical rewrites are off-route duplicates (same serial+pinned coords,
//   pinned in C) or degenerate ax==bx endpoints, neither elidable without a byte
//   snapshot the recipe does not allow. Existing step gate already elides unchanged
//   and same-simNow frames.
// - tickStorm swirls (3 meshes, storm.swirlCount hazardTotems.js:58 / build :264,
//   6 quads = 72 floats each): charged-only, written EVERY presented frame because
//   phase (now*(1.25+i*.34)) and rr (sin(now*3.1+i)) use continuous now even under
//   reduced motion, and the tick hash advances at 20Hz. No dirty signal existed.
//   LANDED (test A/B): derivation gate on (Object.is(now), reduced) — every other
//   input is a build constant (entityId, r, foot, top, count) that never mutates for
//   a coil object (assignments only in buildArcCoilVisual:286-290). Same-simNow
//   presents are ordinary (freeze/pause/high-refresh between sim steps; a11y reduced
//   flip is a gate input, proven in A). Visibility assignment and ground strikes are
//   untouched by the gate.
// - tickCoil crawls (2 meshes, 5 quads = 60 floats; dormant writes crawl 0 only):
//   STOP-COLD (test D). Trigger gate crawlNextAt (:638 now ~L647) already elides every
//   non-trigger frame; a trigger advances crawlStep (hash inputs change) and sets
//   crawlNextAt = now + period*(0.7+0.6*hash01) with period .24/.95, hash01 in [0,1),
//   so the next trigger is strictly later and a same-now repeat cannot retrigger.
// - placeInFrame (fx root: 76 flat children, 56 bolts + 20 flashes): STOP-COLD
//   (test E). Already guarded by position equality (:397) — fires only when the frame
//   origin moved, never on unchanged frames. Removing the forced updateMatrixWorld
//   would change fx.root.matrixWorld inside the same world pass (vendor draw parity
//   WOULD hold: three.module.js:19085 scene.updateMatrixWorld() in render recomposes
//   auto-update subtrees per three.core.js:12886-12918, and the guard already relies
//   on that path for parent/flash-scale changes), but in-window readers elsewhere in
//   renderer.js's world pass cannot be excluded from this write set, so the
//   vendor-proof bar fails for in-window matrix reads. Landing nothing.
// - tickCoil hull.traverse: STOP-COLD (test F). Guarded by hull identity
//   (c.hull !== hull, :614-615 now ~L623-624) so unchanged frames never walk; the walk
//   runs once per admission/LOD hull swap (root.userData.hull set by package
//   publishers, e.g. partsLibrary.js boundary setActive). No membership stamp marks
//   the Cyan_core_band mesh (material name only: arc-coil render-package.json:402),
//   so the first hunt is necessary, and a WeakMap cache would change swap-back
//   semantics if the dormant hull subtree were mutated while away. Pinned as-is.
//
// GPU parity (served build: index.html:108-109 maps three -> ./vendor/three.module.js
// re-exporting three.core.js): BufferAttribute.needsUpdate bumps a VERSION counter
// (three.core.js:16852-16856, unlike boolean-era builds — R028 note), WebGLAttributes
// uploads only when its cached version lags (:722-748 module), whole array when
// updateRanges is empty (:599-602), then clears ranges (:659). N bumps before one
// bind = one upload; eliding a bump whose CPU array is byte-identical uploads the
// same bytes in every state: first draw (cache miss createBuffer full array
// :718-720/:510-522 whatever the version), unchanged frame (no bump, no upload),
// transition (full array either way), detach (writes already stop at :704),
// slot reuse (fresh geometry/build sentinel forces the first gated write, test B),
// device replacement (fresh WebGLAttributes WeakMap :436 rebuilt initGLContext
// :17774-83 / restore :18459-69 = cache miss = full current CPU array; node pins the
// CPU precondition: bytes identical + version flat + zero ranges, test B).
// Limits: no GL context in node; version counters are the bump seam and float32
// array bytes are compared as uint32 (so +0/-0 would differ — gate uses Object.is).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { HAZARD_TOTEM_TAG } from '../src/data/hazardTotems.js';
import { buildArcCoilVisual, updateHazardTotemVisuals, installHazardTotemVisuals, hazardTotemVisualDiagnostics } from '../src/render/vfx/hazardArcVfx.js';
import { FlowEnvironment } from '../src/render/forceLanguage/flowEnvironment.js';

const posOf = (mesh) => mesh.geometry.attributes.position;
const versOf = (meshes) => meshes.map((m) => posOf(m).version);
const bytesOf = (mesh) => Array.from(new Uint32Array(
  posOf(mesh).array.buffer, posOf(mesh).array.byteOffset, posOf(mesh).array.length));
const disposeRoot = (root) => { root.userData.disposeOwned?.(); root.removeFromParent(); };

function makeCoil(id, { x = 0, z = 0, hull = null } = {}) {
  const scene = new THREE.Scene();
  const bus = createBus();
  const entity = { id, type: 'prop', alive: true, radius: 24, pos: { x, z },
    data: { [HAZARD_TOTEM_TAG]: 'arc' } };
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  buildArcCoilVisual(entity, root);
  if (hull) root.userData.hull = hull;
  scene.add(root);
  const host = { scene, bus, state: { entities: new Map([[id, entity]]), entityList: [entity], tick: 0 } };
  return {
    scene, bus, entity, root, host, c: root.userData.hazardCoil,
    tick: (now, a11y) => updateHazardTotemVisuals(host, now, 1 / 60, a11y || {}),
    // Live producer shape (hazardTotems.js:588-589 / :1010-1011).
    setMode: (mode) => bus.emit('hazard:totemMode', { coilId: id, kind: 'arc', mode,
      latched: mode === 'charged', reachWu: mode === 'charged' ? 280 : 120, atSim: 0 }),
  };
}

test('A R030 storm: first charged flags all swirls; same-simNow elides; reduced is a gate input', () => {
  const h = makeCoil(9101);
  try {
    assert.equal(h.c.swirls.length, 3, 'census: storm.swirlCount 3');
    assert.equal(posOf(h.c.swirls[0]).array.length, 72, 'census: 6 quads x 4 verts x 3 floats');
    h.tick(10); // prime: binds the bus, dormant storm writes nothing
    assert.deepEqual(versOf(h.c.swirls), [0, 0, 0], 'dormant prime: no swirl versions');
    h.setMode('charged');
    h.tick(11);
    assert.deepEqual(versOf(h.c.swirls), [1, 1, 1], 'first charged frame flags every swirl once (sentinel gate)');
    assert.ok(h.c.swirls.every((m) => m.visible), 'charged frame shows every swirl');
    const at11 = h.c.swirls.map(bytesOf);
    h.tick(11);
    assert.deepEqual(versOf(h.c.swirls), [1, 1, 1], 'same-simNow repeat elides every swirl bump');
    assert.deepEqual(h.c.swirls.map(bytesOf), at11, 'elided frame keeps byte-identical position arrays');
    assert.ok(h.c.swirls.every((m) => m.visible), 'gated frame still assigns visibility');
    h.tick(11, { reducedFlash: true });
    assert.deepEqual(versOf(h.c.swirls), [2, 1, 1], 'reduced flip at same simNow flags swirl 0 only (count 1)');
    assert.deepEqual(h.c.swirls.map((m) => m.visible), [true, false, false], 'reduced shows swirl 0 only');
    h.tick(11, { reducedFlash: true });
    assert.deepEqual(versOf(h.c.swirls), [2, 1, 1], 'reduced same-simNow repeat elides');
    h.tick(11);
    assert.deepEqual(versOf(h.c.swirls), [3, 2, 2], 'flip back at same simNow flags every swirl');
    assert.deepEqual(h.c.swirls.map(bytesOf), at11, 'flip-back reproduces the original simNow bytes exactly');
    h.tick(11 + 1 / 60);
    assert.deepEqual(versOf(h.c.swirls), [4, 3, 3], 'advancing simNow flags every swirl');
    h.setMode('dormant');
    h.tick(11 + 1 / 60);
    assert.deepEqual(versOf(h.c.swirls), [4, 3, 3], 'dormant transition writes nothing');
    assert.ok(h.c.swirls.every((m) => !m.visible), 'dormant hides every swirl');
    h.setMode('charged');
    h.tick(11 + 1 / 60);
    assert.deepEqual(versOf(h.c.swirls), [4, 3, 3], 'same-simNow re-charge elides (array untouched while dormant)');
    assert.ok(h.c.swirls.every((m) => m.visible), 're-charge restores visibility on the gated frame');
    for (const m of h.c.swirls)
      assert.equal(posOf(m).updateRanges.length, 0, 'storm uploads are whole-array only, never ranges');
  } finally { disposeRoot(h.root); }
});

test('B R030 storm: detach freezes, reattach gates, fresh-root slot reuse re-flags, scene move keeps CPU source', () => {
  const h = makeCoil(9102);
  let root2 = null;
  try {
    h.tick(20);
    h.setMode('charged');
    h.tick(21);
    assert.deepEqual(versOf(h.c.swirls), [1, 1, 1]);
    const drawn = h.c.swirls.map(bytesOf);
    h.root.removeFromParent();
    h.tick(22);
    assert.deepEqual(versOf(h.c.swirls), [1, 1, 1], 'detached root is skipped: versions frozen');
    assert.deepEqual(h.c.swirls.map(bytesOf), drawn);
    assert.equal(h.scene.getObjectByName('hazard_arc_fx'), undefined, 'detached coil leaves no scene-level strike pool');
    h.scene.add(h.root);
    h.tick(21);
    assert.deepEqual(versOf(h.c.swirls), [1, 1, 1], 'reattached at the last written simNow: gate still hits');
    assert.ok(h.c.swirls.every((m) => m.visible));
    h.tick(21 + 1 / 60);
    assert.deepEqual(versOf(h.c.swirls), [2, 2, 2], 'reattached advancing frame writes again');
    h.c.swirls.forEach((mesh, i) => {
      assert.ok(mesh.visible && mesh.parent === h.root);
      assert.notDeepEqual(bytesOf(mesh), drawn[i], 'each visible spiral actually moved');
    });
    // Device replacement CPU seam: a new scene (fresh attributes cache in the live
    // renderer) would createBuffer from exactly this array (vendor lines in header).
    const scene2 = new THREE.Scene();
    const sourceBytes = h.c.swirls.map(bytesOf);
    h.root.removeFromParent();
    scene2.add(h.root);
    h.host.scene = scene2;
    h.tick(21 + 1 / 60);
    assert.deepEqual(versOf(h.c.swirls), [2, 2, 2], 'scene move at same simNow: no bump to lose');
    assert.deepEqual(h.c.swirls.map(bytesOf), sourceBytes, 'fresh-cache source array byte-identical after the move');
    // Slot reuse: a fresh root for the same entity re-flags its first write.
    root2 = new THREE.Group();
    buildArcCoilVisual(h.entity, root2);
    disposeRoot(h.root);
    scene2.add(root2);
    const c2 = root2.userData.hazardCoil;
    assert.deepEqual(versOf(c2.swirls), [0, 0, 0], 'fresh root geometries start at version 0');
    updateHazardTotemVisuals({ scene: scene2, bus: h.bus, state: h.host.state }, 21 + 1 / 60, 1 / 60, {});
    assert.deepEqual(versOf(c2.swirls), [1, 1, 1], 'fresh sentinel forces the first charged write on the reused slot');
    assert.deepEqual(c2.swirls.map(bytesOf), sourceBytes, 'same entity/simNow recompose byte-identical swirls');
    assert.ok(c2.swirls.every(m => m.visible));
    root2.removeFromParent();
    h.setMode('dormant');
    h.tick(22);
    scene2.add(root2);
    h.tick(23);
    assert.ok(c2.swirls.every(m => !m.visible), 'a mode edge while off-scene supersedes the old charge');
  } finally {
    if (root2) disposeRoot(root2);
    disposeRoot(h.root);
  }
});

test('a new coil occupant does not inherit a recycled slot’s charge', () => {
  const h = makeCoil(9112);
  const replacement = new THREE.Group();
  try {
    h.tick(1);
    h.setMode('charged');
    h.tick(2);
    const next = { ...h.entity, occupantGeneration: 2 };
    h.host.state.entities.set(next.id, next);
    buildArcCoilVisual(next, replacement);
    h.root.removeFromParent();
    h.scene.add(replacement);
    h.tick(3);
    assert.ok(replacement.userData.hazardCoil.swirls.every(m => !m.visible));
    h.setMode('charged');
    h.bus.emit('hazard:arcDischarge', { coilId: next.id, serial: 2, charged: true,
      segments: [{ hop: 1, ax: 0, az: 0, bx: 80, bz: 0 }] });
    disposeRoot(h.root);
    h.tick(4);
    assert.ok(replacement.userData.hazardCoil.swirls.every(m => m.visible));
    assert.equal(hazardTotemVisualDiagnostics().liveBolts, 1, 'late disposal leaves the new strike alone');
    replacement.removeFromParent();
    h.host.state.entities.delete(next.id);
    h.tick(4.01);
    assert.equal(hazardTotemVisualDiagnostics().liveBolts, 0);
    assert.equal(hazardTotemVisualDiagnostics().modes[next.id], undefined);
    assert.equal(h.scene.getObjectByName('hazard_arc_fx'), undefined);
  } finally { disposeRoot(replacement); disposeRoot(h.root); }
});

test('live hazards suspend local effects and resume at the current charge and reach', () => {
  const scene = new THREE.Scene(), bus = createBus();
  const state = { entities: new Map(), entityList: [], world: { frameOrigin: { x: 0, z: 0 } } };
  const host = { scene, bus, state };
  const factory = installHazardTotemVisuals({ build: () => new THREE.Group() });
  const flow = new FlowEnvironment();
  const tick = t => {
    state.simTime = t;
    updateHazardTotemVisuals(host, t, 1 / 60, {});
    return flow.update(state, 0, 0, 320, null).count;
  };
  for (const kind of ['gravity', 'heat', 'fire', 'radiation']) {
    const entity = { id: 9113, alive: true, radius: 24, type: 'prop', pos: { x: 0, z: 0 },
      data: { [HAZARD_TOTEM_TAG]: kind } };
    state.entities.set(entity.id, entity);
    let root = factory.build(entity);
    const mode = charged => bus.emit('hazard:totemMode', { coilId: entity.id, kind,
      mode: charged ? 'charged' : 'dormant', latched: charged, reachWu: charged ? 300 : 120 });
    const verifyMode = charged => {
      if (kind === 'fire') {
        assert.equal(root.userData.hazardCrucible.charged, charged);
        return;
      }
      const lens = root.getObjectByName('hazard-gravity-lens');
      const reach = lens ? lens.scale.x * lens.material.uniforms.uFieldRatio.value / 2
        : root.getObjectByName(kind === 'heat' ? 'hazard-heat-shimmer' : 'hazard-radiation-field').scale.x / 2;
      assert.ok(Math.abs(reach - (charged ? 300 : 120)) < 1e-6, kind);
    };
    try {
      scene.add(root);
      tick(1);
      mode(true);
      tick(2);
      verifyMode(true);
      root.removeFromParent();
      assert.equal(tick(3), 0, 'no detached gravity source in the shared flow sample');
      mode(false);
      scene.add(root);
      assert.equal(tick(4), kind === 'gravity' ? 1 : 0);
      verifyMode(false);
      mode(true);
      const previous = root;
      root = factory.build(entity);
      disposeRoot(previous);
      scene.add(root);
      tick(5);
      verifyMode(true);
    } finally { disposeRoot(root); }
  }
});

test('C R030 bolts STOP pin: step gate elides repeats; spawn reset rewrites even an identical payload', () => {
  const h = makeCoil(9103);
  try {
    h.tick(30); // bind + prime fx
    h.bus.emit('game:started'); // reset: every bolt slot until=0 (bind reset)
    const fxRoot = h.scene.getObjectByName('hazard_arc_fx');
    assert.ok(fxRoot, 'fx root admitted to the scene');
    assert.equal(fxRoot.children.length, 76, 'census: 56 bolt meshes + 20 flashes, flat under fx root');
    const glow = fxRoot.children[0];
    const core = fxRoot.children[1];
    assert.equal(posOf(glow).array.length, 132, 'census: bolt ribbon 11 quads x 4 x 3');
    const base = [posOf(glow).version, posOf(core).version];
    // Live producer shape (hazardTotems.js:701-705).
    const payload = { serial: 7, coilId: 9103, kind: 'arc', charged: false, atSim: 31, tick: 0,
      origin: { x: 0, z: 0 }, hits: [], strikes: 1, suppressed: 0,
      segments: [{ ax: 0, az: 0, bx: 100, bz: 40, hop: 0 }] };
    h.bus.emit('hazard:arcDischarge', payload);
    h.tick(31);
    assert.deepEqual([posOf(glow).version, posOf(core).version], [base[0] + 1, base[1] + 2],
      'first live frame writes step 0 on slot 0 (glow once, core main-ribbon + race hot quad)');
    const step0Glow = bytesOf(glow);
    const step0Core = bytesOf(core);
    h.tick(31);
    assert.deepEqual([posOf(glow).version, posOf(core).version], [base[0] + 1, base[1] + 2],
      'same-simNow repeat: step gate elides');
    // Derivation (hazardArcVfx.js spawnBolt:420-422, tickBolts:476-502): spawn sets
    // bornAt=now, until=now+0.11, step=-1; a live frame computes
    // step=min(2,floor((now-bornAt)/0.04)) and writes iff step!==slot.step — glow gets
    // one needsUpdate bump, core gets two (main ribbon in tickBolts plus the race()
    // travelling hot quad added by FX-47 e958283af4; one bind still uploads once).
    // So spawn@31 writes step0 (glow base+1, core base+2) and repeat@31 elides. A rejag tick
    // must sit INSIDE the next window, not on its edge: the old born+0.04 tick (31.04) is
    // inexact in binary and (31.04-31)/0.04 floors to 0, so the gate correctly elided it
    // ([1,1], not [2,2]) -- the fixture tick, not the gate, was wrong. Mid-window ages pin
    // it robustly: 31.06 (age .06 -> step1, glow base+2/core base+4), 31.09 (age .09 ->
    // step2, glow base+3/core base+6); at 31.10 the step stays clamped at 2 so the
    // main ribbon is gated, but race()'s head still advances and rewrites the core
    // hot quad (core base+7); 31.2 is past until. Respawn below reuses slot0
    // (until<=now), spawnBolt resets step=-1, so step0 rewrites (glow base+4/core
    // base+9) even though the identical payload reproduces the step0 bytes.
    h.tick(31.06);
    assert.deepEqual([posOf(glow).version, posOf(core).version], [base[0] + 2, base[1] + 4],
      'rejag step 1 writes (mid-window age .06, not the inexact .04 edge)');
    h.tick(31.09);
    assert.deepEqual([posOf(glow).version, posOf(core).version], [base[0] + 3, base[1] + 6], 'rejag step 2 writes');
    h.tick(31.10);
    assert.deepEqual([posOf(glow).version, posOf(core).version], [base[0] + 3, base[1] + 7],
      'step stays 2: main ribbon gated, race head advances and rewrites the core hot quad');
    h.tick(31.2);
    assert.deepEqual([posOf(glow).version, posOf(core).version], [base[0] + 3, base[1] + 7],
      'expired bolt writes nothing');
    h.bus.emit('hazard:arcDischarge', payload);
    h.tick(31.3);
    assert.deepEqual([posOf(glow).version, posOf(core).version], [base[0] + 4, base[1] + 9],
      'STOP pin: spawn resets step=-1, identical payload rewrites and bumps (no tuple elision landed)');
    assert.deepEqual(bytesOf(glow), step0Glow, 'identical respawn reproduces step-0 glow bytes');
    assert.deepEqual(bytesOf(core), step0Core, 'identical respawn reproduces step-0 core bytes');
  } finally { disposeRoot(h.root); }
});

test('Arc Coil chase widths follow the global eye while the strike clock stays still', () => {
  const h = makeCoil(9107);
  try {
    const camera = new THREE.PerspectiveCamera(60, 1, .1, 1000);
    camera.position.set(0, 5, 100);
    camera.lookAt(0, 5, 0);
    camera.updateMatrixWorld();
    h.host.state.render = { camera };
    h.host.state.camera = { viewMix: 0 };
    h.tick(10);
    h.bus.emit('hazard:arcDischarge', { coilId: 9107, serial: 1, charged: true,
      segments: [{ hop: 1, ax: -50, az: 0, bx: 50, bz: 0 }] });
    h.tick(10.01);
    const [glow, core] = h.scene.getObjectByName('hazard_arc_fx').children;
    const flat = [bytesOf(glow), bytesOf(core)];
    const span = (mesh, i) => {
      const y = j => new THREE.Vector3().fromBufferAttribute(posOf(mesh), j).project(camera).y * 500;
      return Math.abs(y(i) - y(i + 1));
    };
    assert.equal(span(core, 0), 0);
    h.host.state.camera.viewMix = 1;
    h.tick(10.01);
    assert.ok(span(glow, 0) > 100 && span(core, 0) > 25);
    assert.ok(span(core, 32) > 15 && span(core, 44) > 100, 'fork and travelling hot quad');
    const versions = versOf([glow, core]);
    h.host._frameMembrane = { origin: { x: 300, z: -200 } };
    camera.position.set(-300, 5, 300);
    h.tick(10.01);
    assert.deepEqual(versOf([glow, core]), versions, 'camera and frame rebase together');
    camera.position.y += 30;
    h.tick(10.01);
    assert.ok(posOf(glow).version > versions[0] && posOf(core).version > versions[1]);
    h.host.state.camera.viewMix = 0;
    h.tick(10.01);
    assert.deepEqual([bytesOf(glow), bytesOf(core)], flat);
  } finally { disposeRoot(h.root); }
});

test('D R030 crawl STOP pin: writes only on trigger, existing crawlNextAt gate covers repeats', () => {
  const h = makeCoil(9104);
  try {
    assert.equal(h.c.crawls.length, 2, 'census: two crawl ribbons per coil');
    assert.equal(posOf(h.c.crawls[0]).array.length, 60, 'census: 5 quads x 4 verts x 3 floats');
    h.tick(40);
    assert.deepEqual(versOf(h.c.crawls), [1, 0], 'first trigger writes crawl 0 only (dormant)');
    h.tick(40);
    assert.deepEqual(versOf(h.c.crawls), [1, 0], 'same-simNow repeat cannot retrigger');
    h.tick(40.05);
    assert.deepEqual(versOf(h.c.crawls), [1, 0], 'frame before crawlNextAt writes nothing');
    const next = h.c.crawlNextAt;
    assert.ok(next >= 40.665, 'dormant period floor: 0.95 * 0.7');
    h.tick(next);
    assert.deepEqual(versOf(h.c.crawls), [2, 0], 'trigger at crawlNextAt writes crawl 0 again');
  } finally { disposeRoot(h.root); }
});

test('E R030 placeInFrame STOP pin: forced updateMatrixWorld(true) only when the origin moved', () => {
  const h = makeCoil(9105);
  try {
    h.host._frameMembrane = { origin: { x: 0, z: 0 } };
    h.tick(50);
    const fxRoot = h.scene.getObjectByName('hazard_arc_fx');
    assert.ok(fxRoot);
    let calls = 0;
    const forces = [];
    const original = fxRoot.updateMatrixWorld.bind(fxRoot);
    fxRoot.updateMatrixWorld = (force) => { calls++; forces.push(force); return original(force); };
    h.tick(50.01);
    assert.equal(calls, 0, 'unchanged origin: position guard skips the forced walk entirely');
    h.host._frameMembrane.origin = { x: 120, z: -70 };
    h.tick(50.02);
    assert.equal(calls, 1, 'origin move: exactly one forced updateMatrixWorld');
    assert.deepEqual(forces, [true], 'the call is updateMatrixWorld(true), forcing all 76 children');
    assert.equal(fxRoot.position.x, -120, 'fx root sits at -origin.x');
    assert.equal(fxRoot.position.z, 70, 'fx root sits at -origin.z');
    assert.equal(fxRoot.matrixWorld.elements[12], -120, 'matrixWorld translation current in-window after the call');
    assert.equal(fxRoot.matrixWorld.elements[14], 70);
    h.tick(50.03);
    assert.equal(calls, 1, 'settled origin: no further walks');
    h.host._frameMembrane.origin = { x: 120, z: -71 };
    h.tick(50.04);
    assert.equal(calls, 2, 'next origin move walks once more');
  } finally { disposeRoot(h.root); }
});

test('F R030 hull STOP pin: traverse runs once per hull identity, never per frame, re-hunts on swap-back', () => {
  const makeHull = () => {
    const hull = new THREE.Group();
    const bandMat = new THREE.MeshStandardMaterial({ name: 'Material_Emissive_Cyan_core_band' });
    const band = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), bandMat);
    band.name = 'LOD0_Lights_Cyan_core_band';
    hull.add(band);
    const sub = new THREE.Group();
    sub.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    sub.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
    hull.add(sub);
    let hunts = 0;
    let visits = 0;
    const original = hull.traverse.bind(hull);
    hull.traverse = (cb) => { hunts++; return original((node) => { visits++; cb(node); }); };
    return { hull, band, bandMat, hunts: () => hunts, visits: () => visits };
  };
  const h1 = makeHull();
  const h2 = makeHull();
  const h = makeCoil(9106, { hull: h1.hull });
  try {
    h.tick(60);
    assert.equal(h1.hunts(), 1, 'first admission hunts the hull subtree once');
    assert.equal(h1.visits(), 5, 'hunt visits hull + band + subgroup + 2 leaves');
    assert.ok(h.c.bandMat, 'band material cloned on admission');
    assert.equal(h1.band.material, h.c.bandMat, 'band mesh now carries the clone');
    assert.ok(h.c.bandMat.emissiveIntensity > 0, 'coil tick drives the cloned band');
    const firstBand = h.c.bandMat;
    h.tick(60.01);
    h.tick(60.02);
    assert.equal(h1.hunts(), 1, 'unchanged hull identity: no walk on later frames');
    assert.equal(h.c.bandMat, firstBand, 'band clone identity stable across frames');
    h.root.userData.hull = h2.hull;
    h.tick(60.03);
    assert.equal(h2.hunts(), 1, 'hull swap hunts the new hull once');
    assert.notEqual(h.c.bandMat, firstBand, 'swap disposes and re-clones the band');
    assert.equal(h2.band.material, h.c.bandMat);
    const secondBand = h.c.bandMat;
    h.root.userData.hull = h1.hull;
    h.tick(60.04);
    assert.equal(h1.hunts(), 2, 'STOP pin: swap-back re-hunts (no cached membership landed)');
    assert.notEqual(h.c.bandMat, secondBand, 'swap-back re-clones');
    assert.equal(h1.band.material, h.c.bandMat, 're-clone lands on the same band mesh (clone name survives)');
  } finally { disposeRoot(h.root); }
});
