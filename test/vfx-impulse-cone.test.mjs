// PQ-139.03 — concussion, rail, and impulse-charge impacts are directional families, not spheres.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { SIM_DT } from '../src/core/sim.js';
import { vfx } from '../src/render/vfx.js';
import { resolveImpactPresentationProfile } from '../src/render/vfxProfiles.js';
import {
  IMPULSE_CHARGE_SHOVE_CAP,
  impulseCharges,
} from '../src/systems/impulseCharges.js';

const source = readFileSync(new URL('../src/render/vfx.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const flashKind = Number(source.match(/const SPR_FLASH = (\d+);/)[1]);
const ringKind = Number(source.match(/const SPR_RING = (\d+);/)[1]);

const PLAYER_ID = 1;
const TARGET_ID = 9;
const CHARGE_ID = 50;
const EAST_ID = 60;
const WEST_ID = 61;

function makeCanvas() {
  const listeners = [];
  return {
    addEventListener(type, fn) { listeners.push({ type, fn }); },
    removeEventListener(type, fn) {
      for (let i = listeners.length - 1; i >= 0; i--) {
        if (listeners[i].type === type && listeners[i].fn === fn) listeners.splice(i, 1);
      }
    },
    dispatchEvent() { return true; },
  };
}

function liveSprites(system) {
  return (system._spr || []).filter((sprite) => sprite && sprite.alive);
}

function liveParticles(system, id = 'spark') {
  const pool = system._leanEffects;
  pool.advance(0);
  return Array.from({ length: pool.families[id].highWater }, (_, i) => pool.evaluate(id, i)).filter(Boolean);
}

function makeVfxHarness({ motionReduce = false, flashReduce = false } = {}) {
  const scene = new THREE.Scene();
  const player = {
    id: PLAYER_ID,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 4, z: 1 },
    rot: 0,
    radius: 6,
    shield: 0,
  };
  const target = {
    id: TARGET_ID,
    type: 'ship',
    alive: true,
    pos: { x: 8, z: 3 },
    vel: { x: -2, z: 0 },
    rot: 0,
    radius: 8,
    shield: 0,
  };
  const state = {
    playerId: PLAYER_ID,
    player: { targetId: TARGET_ID },
    entities: new Map([[PLAYER_ID, player], [TARGET_ID, target]]),
    entityList: [player, target],
    simTime: 12,
    tick: 720,
    settings: {
      video: { particleQuality: 'high', motionReduce, engineTrails: true },
      accessibility: { flashReduce },
    },
    render: {
      scene,
      meshes: new Map(),
      renderer: { domElement: makeCanvas() },
    },
  };
  // FX-37 (9c29b716a2): heavy weapons seat on the hit hull through the presenter
  // heavy carrier, which requires the target's presentation mesh to anchor to.
  const targetMesh = new THREE.Group();
  targetMesh.position.set(target.pos.x, 0, target.pos.z);
  scene.add(targetMesh);
  state.render.meshes.set(TARGET_ID, targetMesh);
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player } });
  return { system, state, bus, player, target, scene };
}

function hitPayload(weaponId) {
  // The real physics emit shape (projectileHitPayload, src/core/physics.js):
  // FX-37 reads committed damage + projectile/target velocity, and a payload
  // without them earns only the generic flash.
  return {
    weaponId,
    targetId: TARGET_ID,
    pos: { x: 8, z: 3 },
    approach: { x: 1, z: 0 },
    normal: { x: -1, z: 0 },
    damage: 40,
    projectileVelocity: { x: 60, z: 0 },
    targetVelocity: { x: -2, z: 0 },
    ownerId: PLAYER_ID,
    projectileId: 42,
    tick: 720,
  };
}

function heavySeats(system) {
  return system._weaponPresenter.heavyImpacts.slots.filter((slot) => slot.alive);
}

function makeChargeWorld() {
  const player = {
    id: PLAYER_ID, type: 'ship', alive: true, team: 'player',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, mass: 32,
    hull: 100, data: {},
  };
  const charge = {
    id: CHARGE_ID, type: 'charge', alive: true, team: 'player',
    pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 1.2, mass: 0.5,
    data: {
      kind: 'impulse_charge', chargeId: 'charge_standard', ownerId: PLAYER_ID,
      hostId: null, localOffset: null, armed: true, spawnedAt: 0,
    },
  };
  const east = {
    id: EAST_ID, type: 'ship', alive: true, team: 'pirate',
    pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 32,
    hull: 100, data: {},
  };
  const west = {
    id: WEST_ID, type: 'ship', alive: true, team: 'pirate',
    pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 32,
    hull: 100, data: {},
  };
  const state = {
    mode: 'flight',
    tick: 500,
    simTime: 500 / 60,
    playerId: PLAYER_ID,
    entities: new Map([
      [PLAYER_ID, player], [CHARGE_ID, charge], [EAST_ID, east], [WEST_ID, west],
    ]),
    entityList: [player, charge, east, west],
    input: { actions: { chargeThrow: false, chargeDetonate: false } },
  };
  return { player, charge, east, west, state };
}

test('declared families stay cone/sheet/ribbon, not rings', () => {
  const concussion = resolveImpactPresentationProfile('wpn_concussion_cannon_m');
  const rail = resolveImpactPresentationProfile('wpn_railgun_m');
  const mine = resolveImpactPresentationProfile('wpn_vector_mine_m');
  assert.equal(concussion.mode, 'concussive-slam');
  assert.equal(rail.mode, 'penetration-streak');
  assert.equal(mine.mode, 'radial-shove');
  assert.notEqual(concussion.primaryShape, 'ring');
  assert.notEqual(rail.primaryShape, 'ring');
  assert.notEqual(mine.primaryShape, 'ring');
});

test('concussion projectile hit seats its heavy-carrier shock family', () => {
  // FX-37 (9c29b716a2) removed the concussive-slam sprite case: concussion now
  // seats through the presenter heavy carrier (concussion-slug) on the hit hull.
  const { system, bus } = makeVfxHarness();
  bus.emit('projectile:hit', hitPayload('wpn_concussion_cannon_m'));
  const sprites = liveSprites(system);
  const seats = heavySeats(system);
  assert.ok(seats.length >= 1, 'concussion must seat a heavy-carrier impact');
  assert.equal(seats[0].variant, 'concussion-slug', 'concussion seat carries the concussion-slug variant');
  assert.equal(seats[0].attached, true, 'concussion seat anchors to the hit hull');
  assert.equal(sprites.some((sprite) => sprite.kind === ringKind), false);
  const particles = liveParticles(system);
  assert.ok(particles.length >= 4, 'concussion spark cone must spawn');
  const left = particles.filter((p) => p.vx < 0).length;
  assert.ok(left > particles.length * 0.6, 'spall opens back along the signed approach, not as a sphere');
  system.destroy();
});

test('rail projectile hit seats its heavy-carrier axial family with the weapon presenter live', () => {
  // FX-37 (9c29b716a2) removed the penetration-streak sprite case: rail now
  // seats through the presenter heavy carrier (railgun) on the hit hull.
  const { system, bus } = makeVfxHarness();
  assert.ok(system._weaponPresenter, 'the shipping presenter must be mounted');
  bus.emit('projectile:hit', hitPayload('wpn_railgun_m'));
  const seats = heavySeats(system);
  assert.ok(seats.length >= 1, 'rail must keep its penetration seat while the presenter is active');
  assert.equal(seats[0].variant, 'railgun', 'rail seat carries the railgun variant');
  assert.equal(seats[0].attached, true, 'rail seat anchors to the hit hull');
  assert.equal(liveSprites(system).some((sprite) => sprite.kind === ringKind), false);
  const particles = liveParticles(system);
  assert.ok(particles.length >= 2, 'rail keeps a tight exit cone, not generic impact clutter alone');
  system.destroy();
});

test('impulse charge producer emits bounded per-hit directions and no spherical explosion cue', () => {
  const { state } = makeChargeWorld();
  const bus = createBus();
  const detonated = [];
  const cues = [];
  bus.on('charge:detonated', (payload) => detonated.push(payload));
  bus.on('presentation:vfxCue', (payload) => cues.push(payload));
  const system = Object.create(impulseCharges);
  system.init({
    state,
    bus,
    helpers: {
      combatPhysics: { applyImpulse() { return true; } },
      routeCombatDamage() { return { ok: true }; },
    },
    registry: null,
  });
  state.input.actions.chargeDetonate = true;
  system.update(SIM_DT, state);

  assert.equal(detonated.length, 1);
  const payload = detonated[0];
  assert.ok(payload.hits.includes(EAST_ID) && payload.hits.includes(WEST_ID));
  assert.ok(Array.isArray(payload.shoves));
  assert.ok(payload.shoves.length >= 2);
  assert.ok(payload.shoves.length <= IMPULSE_CHARGE_SHOVE_CAP);
  const east = payload.shoves.find((row) => row.id === EAST_ID);
  const west = payload.shoves.find((row) => row.id === WEST_ID);
  assert.ok(east && east.dx > 0.9 && Math.abs(east.dz) < 0.1);
  assert.ok(west && west.dx < -0.9 && Math.abs(west.dz) < 0.1);
  assert.ok(east.mag > 0 && west.mag > 0);
  assert.equal(cues.some((cue) => cue && cue.id === 'combat.explosion.small'), false,
    'impulse charges must not emit the generic spherical explosion cue');
});

// The charge blast is drawn by the VFX kit (vfx/kit/powerFx.js): a real explosion (flash, shock
// front, fire, soot, sparks) plus a jet of sparks along every shoved body's own push direction.
function kitBlastAxes(fx) {
  const kit = fx._powerFx;
  const out = { kit, plusX: false, minusX: false, soot: 0, fronts: 0 };
  if (!kit) return out;
  const V = kit.sparks.attrs[1]; const C1 = kit.sparks.attrs[4];
  for (let i = 0; i < kit.sparks.highWater; i++) {
    const vx = V.getX(i); const vz = V.getZ(i); const sp = Math.hypot(vx, vz);
    if (sp > 1) { if (vx / sp > 0.97) out.plusX = true; if (vx / sp < -0.97) out.minusX = true; }
    if (C1.getW(i) >= 0.8) out.soot++;
  }
  for (let i = 0; i < kit.shells.highWater; i++) if (kit.shells.arrays[3][i * 4] === 0) out.fronts++;
  return out;
}

test('live charge handler paints a real blast with causal axes, not sheets or rings', () => {
  const world = makeChargeWorld();
  const bus = createBus();
  const charges = Object.create(impulseCharges);
  charges.init({
    state: world.state,
    bus,
    helpers: {
      combatPhysics: { applyImpulse() { return true; } },
      routeCombatDamage() { return { ok: true }; },
    },
    registry: null,
  });
  world.state.settings = {
    video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
    accessibility: { flashReduce: false },
  };
  world.state.render = {
    scene: new THREE.Scene(),
    renderer: { domElement: makeCanvas() },
  };
  const fx = Object.create(vfx);
  fx.init({ state: world.state, bus, helpers: {} });

  world.state.input.actions.chargeDetonate = true;
  charges.update(SIM_DT, world.state);

  assert.equal(liveSprites(fx).some((sprite) => sprite.kind === ringKind), false,
    'charge detonation must not use the old soft ring card');
  const blast = kitBlastAxes(fx);
  assert.ok(blast.kit, 'the VFX kit draws the blast');
  assert.ok(blast.fronts >= 1, 'a thin shock front races out');
  assert.ok(blast.soot >= 4, 'fire cools into soot that darkens what is behind it');
  assert.ok(blast.plusX && blast.minusX,
    'two opposite victims must produce two real directions, not one invented axis');
  fx.destroy();
});

test('reduced-motion keeps causal axes for concussion, rail, and impulse charge', () => {
  const concussion = makeVfxHarness({ motionReduce: true, flashReduce: true });
  concussion.bus.emit('projectile:hit', hitPayload('wpn_concussion_cannon_m'));
  const concSprites = liveSprites(concussion.system);
  const concStreaks = liveParticles(concussion.system, 'streak');
  const concSparks = liveParticles(concussion.system);
  const concSeats = heavySeats(concussion.system);
  assert.ok(concSeats.length >= 1 && concSeats[0].variant === 'concussion-slug',
    'reduced concussion still seats its heavy-carrier slug');
  assert.ok(concSparks.some((spark) => Number.isFinite(spark.vx) && Number.isFinite(spark.vz)));
  assert.ok(concSprites.length + concStreaks.length + concSparks.length < 20, 'reduced concussion uses fewer primitives');
  concussion.system.destroy();

  const rail = makeVfxHarness({ motionReduce: true, flashReduce: true });
  assert.ok(rail.system._weaponPresenter);
  rail.bus.emit('projectile:hit', hitPayload('wpn_railgun_m'));
  const railSparks = liveParticles(rail.system);
  const railSeats = heavySeats(rail.system);
  assert.ok(railSeats.length >= 1 && railSeats[0].variant === 'railgun',
    'reduced rail still seats its heavy-carrier penetration');
  const fullRail = makeVfxHarness();
  fullRail.bus.emit('projectile:hit', hitPayload('wpn_railgun_m'));
  assert.ok(railSparks.length <= liveParticles(fullRail.system).length);
  rail.system.destroy();
  fullRail.system.destroy();

  const world = makeChargeWorld();
  const bus = createBus();
  const charges = Object.create(impulseCharges);
  charges.init({
    state: world.state,
    bus,
    helpers: {
      combatPhysics: { applyImpulse() { return true; } },
      routeCombatDamage() { return { ok: true }; },
    },
    registry: null,
  });
  world.state.settings = {
    video: { particleQuality: 'high', motionReduce: true, engineTrails: true },
    accessibility: { flashReduce: true },
  };
  world.state.render = {
    scene: new THREE.Scene(),
    renderer: { domElement: makeCanvas() },
  };
  const fx = Object.create(vfx);
  fx.init({ state: world.state, bus, helpers: {} });
  world.state.input.actions.chargeDetonate = true;
  charges.update(SIM_DT, world.state);
  const reduced = kitBlastAxes(fx);
  assert.ok(reduced.plusX && reduced.minusX, 'reduced motion keeps both causal axes');
  assert.equal(liveSprites(fx).some((sprite) => sprite.kind === ringKind), false);
  fx.destroy();
});

test('ordinary collision consequences stay bilateral with no invented signed departure', () => {
  // The shipped presentation is the CombatContactVfx seat family: opposed shoulder pieces at
  // the contact angle and angle+PI. Capture the composer calls the seat's draw emits.
  const run = (normalX) => {
    const { system, state } = makeVfxHarness();
    const admitted = system._onCollisionConsequence({
      tick: 40,
      targetId: PLAYER_ID,
      otherId: TARGET_ID,
      pos: { x: 2, z: 0 },
      normal: { x: normalX, z: 0 },
      control: 'tumble',
      impactDamage: 6,
      deltaV: 18,
      surface: 'terrain',
    });
    assert.equal(admitted, true);
    const seat = system._combatContactVfx;
    assert.ok(seat, 'a real scene seats the consequence on the contact family');
    const headings = [];
    const composer = seat.composer;
    const original = composer._piece;
    composer._piece = function (kind, x, z, angle, ...rest) {
      headings.push({ kind, angle });
      return original.call(this, kind, x, z, angle, ...rest);
    };
    seat.update(state);
    composer._piece = original;
    system.destroy();
    return headings;
  };
  const positive = run(1);
  const negative = run(-1);
  assert.deepEqual(negative, positive, 'unoriented contact cannot pick a signed departure');
  const cosines = positive.map((piece) => Math.cos(piece.angle));
  assert.ok(cosines.some((c) => c > 0.9) && cosines.some((c) => c < -0.9),
    'medium collision retains both contact-axis halves');
});
