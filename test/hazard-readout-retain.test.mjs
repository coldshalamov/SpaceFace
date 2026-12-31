// Nested same-type hazard discs: a machine mouth sits inside an authored sector field.
// Leaving the mouth while the field still holds the player must NOT drop the HUD readout -
// the exit event names only a zoneType, so hazardHints scans the live sector zones before
// clearing (the same law alerts.js already obeys for its pill).
import test from 'node:test';
import assert from 'node:assert/strict';

import { hazardHints } from '../src/data/hazardLanguage.js';

function fakeBus() {
  const handlers = new Map();
  return {
    on(ev, fn) {
      let list = handlers.get(ev);
      if (!list) handlers.set(ev, (list = []));
      list.push(fn);
    },
    off() {},
    emit(ev, payload) {
      for (const fn of handlers.get(ev) || []) fn(payload);
    },
  };
}

function makeState(playerPos, hazards) {
  const entities = new Map();
  entities.set('player', { id: 'player', pos: playerPos });
  return {
    playerId: 'player',
    simTime: 10,
    entities,
    ui: {},
    world: { activeSector: { hazards } },
  };
}

// Ashfall geometry: the scarecrow mouth disc nested inside the authored 800 WU debris field.
const ASHFALL_DISCS = [
  { id: null, type: 'debris', center: { x: 400, z: 300 }, radius: 800 },
  { id: 'ashfall_claim_scarecrow', type: 'debris', center: { x: 480, z: 410 }, radius: 260 },
];

test('hazard readout survives exiting a nested same-type disc', () => {
  const bus = fakeBus();
  const state = makeState({ x: 480, z: 410 }, ASHFALL_DISCS);
  hazardHints.init({ bus, state });
  try {
    bus.emit('hazard:enter', { entityId: 'player', zoneType: 'debris' });
    assert.ok(state.ui.hazardRead, 'hazard:enter raises the readout');
    assert.equal(state.ui.hazardRead.type, 'debris');

    // Exiting the machine mouth while the authored field still holds the player.
    bus.emit('hazard:exit', { entityId: 'player', zoneType: 'debris' });
    assert.ok(state.ui.hazardRead, 'a same-type disc still holds the player - readout stays');

    // A different hazard type leaving never touches the live readout.
    bus.emit('hazard:exit', { entityId: 'player', zoneType: 'radiation' });
    assert.ok(state.ui.hazardRead, 'untyped exit leaves the debris readout alone');

    // Truly leaving every debris zone clears it.
    state.entities.get('player').pos.x += 2000;
    bus.emit('hazard:exit', { entityId: 'player', zoneType: 'debris' });
    assert.equal(state.ui.hazardRead, null, 'the last same-type zone clears the readout');
  } finally {
    hazardHints.destroy();
  }
});

test('the once-per-type counterplay hint speaks on a channel that can win the floor', () => {
  const bus = fakeBus();
  const state = makeState({ x: 480, z: 410 }, ASHFALL_DISCS);
  const said = [];
  hazardHints.init({ bus, state, helpers: { voice: { say: (m) => { said.push(m); return true; } } } });
  try {
    bus.emit('hazard:enter', { entityId: 'player', zoneType: 'debris' });
    assert.equal(said.length, 1, 'first entry speaks the counterplay hint');
    // 'warn' was never an arbiter channel — it fell to info priority (10) and the hint lost
    // the floor to barks/news exactly when first contact made it matter. Teaching rides
    // 'tutorial' (70): preempts chatter/objective and can hold during onboarding protection.
    assert.equal(said[0].channel, 'tutorial');
    assert.match(said[0].text, /tether|route|speed|time/i);
    bus.emit('hazard:enter', { entityId: 'player', zoneType: 'debris' });
    assert.equal(said.length, 1, 'same type stays silent after the first hint');
  } finally {
    hazardHints.destroy();
  }
});

test('machinery boundary exits (zoneId, no entityId) obey the same retain law', () => {
  const bus = fakeBus();
  const state = makeState({ x: 480, z: 410 }, ASHFALL_DISCS);
  hazardHints.init({ bus, state });
  try {
    bus.emit('hazard:enter', { zoneType: 'debris', zoneId: 'ashfall_claim_scarecrow', siteId: 'ashfall_claim_scarecrow' });
    assert.ok(state.ui.hazardRead, 'machine enter raises the readout');

    // The mouth-field exit while the authored debris disc still wraps the player.
    bus.emit('hazard:exit', { zoneType: 'debris', zoneId: 'ashfall_claim_scarecrow', siteId: 'ashfall_claim_scarecrow' });
    assert.ok(state.ui.hazardRead, 'the authored disc still holds - readout stays');

    // Clearing happens once nothing of that type contains the player.
    state.entities.get('player').pos.x += 2000;
    bus.emit('hazard:exit', { zoneType: 'debris', zoneId: 'ashfall_claim_scarecrow', siteId: 'ashfall_claim_scarecrow' });
    assert.equal(state.ui.hazardRead, null);
  } finally {
    hazardHints.destroy();
  }
});

import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { installHazardTotemVisuals, updateHazardTotemVisuals, hazardTotemVisualDiagnostics } from '../src/render/vfx/hazardArcVfx.js';
import { inductionCrucibleVisualDiagnostics } from '../src/render/vfx/hazardFireVfx.js';
import { FlowEnvironment } from '../src/render/forceLanguage/flowEnvironment.js';
import { INDUCTION_CRUCIBLE } from '../src/data/hazardTotems.js';

function hazardScene(kinds) {
  const scene = new THREE.Scene(), bus = createBus(), origin = { x: 0, z: 0 };
  const state = { world: { frameOrigin: origin }, entities: new Map(), simTime: 1 };
  const host = { scene, bus, state, _frameMembrane: { origin } };
  const factory = installHazardTotemVisuals({ build: () => new THREE.Group() });
  const roots = kinds.map((hazardTotem, i) => {
    const root = factory.build({ id: i + 1, radius: 20, data: { hazardTotem } });
    scene.add(root);
    return root;
  });
  const tick = (time, options) => {
    state.simTime = time;
    updateHazardTotemVisuals(host, time, 1 / 60, options);
  };
  tick(1);
  return { roots, bus, state, scene, origin, tick };
}

test('the coil shows its reach by sparking at what is inside it, and only that', () => {
  const { bus, tick, state } = hazardScene(['arc']);
  const ship = (id, x) => ({ id, type: 'ship', team: 1, alive: true, pos: { x, z: 0 }, radius: 10 });
  state.entityList = [ship(20, 200), ship(21, 330)];
  state.entities.set(1, { id: 1, pos: { x: 0, z: 0 } });
  bus.emit('hazard:totemMode', { coilId: 1, kind: 'arc', mode: 'charged', latched: true, reachWu: 280 });
  const ends = new Set();
  for (let i = 1; i <= 60; i++) {
    tick(1 + i / 60);
    for (const { ax, bx } of hazardTotemVisualDiagnostics().bolts) { ends.add(bx); assert.ok(bx - ax <= 40, 'short'); }
  }
  assert.ok(ends.has(194), 'one lands on the hull in reach');
  assert.ok(Math.max(...ends) < 200, 'none for the hull outside it');
});

test('charge stays local until a real segment, breaks on disconnect and reprojects on a new strike', () => {
  const { roots: [coil], bus, tick, scene, origin } = hazardScene(['arc']);
  const mode = { coilId: 1, kind: 'arc', mode: 'charged', latched: true, reachWu: 280 };
  const strike = { coilId: 1, serial: 78, charged: true, segments: [
    { ax: 10, az: 12, bx: 93, bz: 36, hop: 0 }, { ax: 93, az: 36, bx: 134, bz: 20, hop: 1 },
  ] };
  const read = hazardTotemVisualDiagnostics;
  bus.emit('hazard:totemMode', mode);
  for (let i = 1; i <= 60; i++) {
    tick(1 + i / 60);
    assert.equal(read().liveBolts, 0);
  }
  assert.ok(coil.getObjectByName('coil-swirl-0').visible);
  assert.equal(coil.getObjectByName('coil-reach-ring'), undefined);
  bus.emit('hazard:arcDischarge', strike);
  tick(2.01);
  const before = read();
  assert.deepEqual(before.bolts.map(({ ax, az, bx, bz }) => [ax, az, bx, bz]),
    [[10, 12, 93, 36], [93, 36, 134, 20]]);
  assert.deepEqual(before.junctions.map(j => [j.x, j.z]), [[93, 36], [134, 20]]);
  tick(2.06);
  assert.ok(read().bolts[0].head > before.bolts[0].head);
  assert.equal(read().bolts[0].step, 1);
  bus.emit('hazard:totemMode', { ...mode, mode: 'dormant', latched: false, reachWu: 120 });
  assert.equal(read().liveBolts, 0);
  assert.equal(read().junctions.length, 0);
  origin.x = 4096;
  origin.z = -2048;
  bus.emit('hazard:totemMode', mode);
  tick(2.07);
  assert.equal(read().liveBolts, 0);
  bus.emit('hazard:arcDischarge', strike);
  tick(2.08);
  const pool = scene.getObjectByName('hazard_arc_fx');
  assert.equal(pool.position.x + read().junctions[0].x, 93 - origin.x);
  assert.equal(pool.position.z + read().junctions[0].z, 36 - origin.z);
  bus.emit('save:loaded', {});
  assert.equal(read().liveBolts, 0);
  bus.emit('hazard:totemMode', mode);
  bus.emit('hazard:arcDischarge', strike);
  tick(2.09);
  coil.removeFromParent();
  tick(2.10);
  assert.equal(read().liveBolts, 0);
  assert.deepEqual(read().modes, {});
  assert.ok(pool.parent === null, 'pool must detach from the scene');
});

test('a lone gravity core bends shared samples only inside reach, without another query', () => {
  const { roots: [core, heat], bus, tick, state } = hazardScene(['gravity', 'heat']);
  const env = new FlowEnvironment();
  core.position.set(30, 0, 20);
  const sample = () => env.update(state, 30, 20, 320, null);
  const still = { reducedMotion: true };
  tick(1.01, still);
  sample();
  assert.ok(env.count > 0);
  assert.equal(env.samplePoint(200, 20).dx, 0);
  const queries = env.queryCount;
  bus.emit('hazard:totemMode', { coilId: 1, mode: 'charged', reachWu: 300 });
  bus.emit('hazard:totemMode', { coilId: 2, mode: 'charged', reachWu: 220 });
  tick(1.02, still);
  sample();
  const near = env.samplePoint(80, 20).dx;
  assert.ok(near < env.samplePoint(200, 20).dx && env.samplePoint(200, 20).dx < 0);
  assert.equal(env.samplePoint(330, 20).dx, 0);
  const lens = core.getObjectByName('hazard-gravity-lens');
  assert.equal(lens.scale.x * lens.material.uniforms.uFieldRatio.value / 2, 300);
  const shimmer = heat.getObjectByName('hazard-heat-shimmer');
  assert.equal(shimmer.scale.x / 2, 220);
  assert.ok(shimmer.material.uniforms.uMotion.value > 0);
  tick(1.04, still);
  assert.equal(shimmer.material.uniforms.uClock.value, 0);
  assert.equal(sample().samplePoint(80, 20).dx, near);
  assert.equal(env.queryCount, queries);
  core.removeFromParent();
  heat.removeFromParent();
  tick(1.05);
  assert.equal(sample().samplePoint(80, 20).dx, 0);
  assert.equal(env.count, 0);
});

test('a cast tightens the gravity lens, dust and light bend to the same reach, even on reduced motion', () => {
  const { roots: [core], bus, tick, state } = hazardScene(['gravity']);
  const env = new FlowEnvironment();
  const lens = core.getObjectByName('hazard-gravity-lens'), dust = core.getObjectByName('hazard-gravity-dust');
  const load = (time, share, inFlight = false) => {
    bus.emit('hazard:totemMode', { coilId: 1, mode: 'charged', latched: !inFlight,
      reachWu: inFlight ? 160 : 300, load: share, inFlight });
    tick(time, { reducedMotion: true });
    assert.equal(lens.material.uniforms.uClock.value, 0);
    assert.equal(lens.material.uniforms.uLoad.value, share);
    assert.ok(dust.visible && dust.count > 0);
    assert.ok(Math.abs(lens.scale.x * lens.material.uniforms.uFieldRatio.value / 2 - (inFlight ? 160 : 300)) < 1e-6);
    return env.update(state, 0, 0, 320, null).samplePoint(70, 0).dx;
  };
  const base = load(1.10, 0);
  assert.ok(base < 0);
  assert.ok(load(1.20, 0.75) < base);
  const full = dust.count;
  assert.ok(load(1.30, 0.75, true) < 0, 'the released core still bends light beside its hulls');
  assert.equal(env.samplePoint(170, 0).dx, 0, 'the larger tow field has gone');
  assert.ok(dust.count < full && dust.boundingSphere.radius < 161);
  const drawn = dust.instanceMatrix.version;
  tick(1.30, { reducedMotion: true });
  assert.equal(dust.instanceMatrix.version, drawn, 'presenting the same frame reuses its motes');
  assert.equal(load(1.40, 0), base);
  assert.ok(env.samplePoint(170, 0).dx < 0, 'catching the core expands the field again');
  core.removeFromParent();
  tick(1.5);
});

test('crucible wake cools on sim ticks and leaves with its sector', () => {
  const { roots: [fire], bus, tick, state, scene } = hazardScene(['fire']);
  const wake = t => {
    state.tick = t;
    bus.emit('hazard:fireWake', { kind: 'fire', entityId: 1, points: [{ x: 50, z: 4, tick: t }] });
    tick(t / 60);
  };
  wake(60);
  const mesh = scene.getObjectByName('hazard-induction-wake');
  const version = mesh.instanceColor.version;
  tick(1);
  assert.equal(mesh.instanceColor.version, version);
  state.tick += INDUCTION_CRUCIBLE.charged.pointLifetimeTicks;
  tick(state.tick / 60);
  assert.ok(mesh.parent === null, 'mesh must detach from the scene');
  wake(state.tick + 1);
  assert.equal(inductionCrucibleVisualDiagnostics().wakePoints, 1);
  fire.removeFromParent();
  tick(state.simTime + .01);
  assert.deepEqual(inductionCrucibleVisualDiagnostics(), { crucibles: 0, wakePoints: 0 });
});
