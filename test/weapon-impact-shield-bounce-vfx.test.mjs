// CX-fh2-fix-weapon-impact-vfx: shielded heavy hits finish their effect (no throw before the
// shield skids + contact light), a bounce contact claims exactly one discharge slot (the bounce
// fan drawn once at the committed contact's presented surface), and intact shields throw no
// pooled hull-spark fan. Payloads come from the production projectile-contact builder
// (projectileHitPayload + surfaceContactFromBodies, the physics.js seam) and drive the live
// vfx impact handler / bus routes, never hand-set internals.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { presentedCombatCuePayload, snapshotCombatImpactCue } from '../src/runtime/requiredCombatOutcomes.js';
import { impactSeverityForAmount } from '../src/render/vfx/impactFeel.js';
import { resolveImpactPresentationProfile } from '../src/render/vfxProfiles.js';
import { readShieldContacts } from '../src/render/weapons/shieldContacts.js';
import { impactRead } from '../src/render/combat/impactRead.js';
import { createBus } from '../src/core/eventBus.js';
import { projectileHitPayload } from '../src/core/physics.js';
import { surfaceContactFromBodies } from '../src/core/surfaceContact.js';
import { vfx } from '../src/render/vfx.js';
import { SURFACE_ROLE } from '../src/render/forceLanguage/weaponDischargePool.js';

const PLAYER_ID = 1;
const TARGET_ID = 9;
const PROJECTILE_ID = 42;

function makeCanvas() {
  return {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
  };
}

function makeHarness({ shield = 0 } = {}) {
  const scene = new THREE.Scene();
  const player = {
    id: PLAYER_ID, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 4, z: 1 }, rot: 0, radius: 6, shield: 0,
  };
  const target = {
    id: TARGET_ID, type: 'ship', alive: true,
    pos: { x: 30, z: 5 }, vel: { x: -2, z: 0 }, rot: 0, radius: 8, shield,
  };
  const state = {
    playerId: PLAYER_ID,
    player: { targetId: TARGET_ID },
    entities: new Map([[PLAYER_ID, player], [TARGET_ID, target]]),
    entityList: [player, target],
    simTime: 12,
    tick: 720,
    settings: {
      video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
      accessibility: { flashReduce: false },
    },
    render: { scene, renderer: { domElement: makeCanvas() } },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player } });
  return { system, state, bus, player, target };
}

// The exact payload the physics seam publishes for one projectile contact.
function hitPayload(harness, weaponId, presentedPos) {
  const point = presentedPos || { x: 24, z: 3 };
  const projectile = {
    id: PROJECTILE_ID, type: 'projectile', ownerId: PLAYER_ID,
    pos: { x: point.x, z: point.z }, vel: { x: 60, z: 0 }, rot: 0,
    data: { weaponId, damage: 20, damageType: 'kinetic' },
  };
  const receipt = surfaceContactFromBodies(projectile, harness.target, {
    point, normal: { x: -1, z: 0 }, velocity: projectile.vel,
  }, harness.state.tick);
  return projectileHitPayload(projectile, harness.target, point, receipt);
}

const HEAVY_SHIELDED = [
  ['wpn_concussion_cannon_m', 'concussion'],
  ['wpn_flak_turret_s', 'flak'],
  ['wpn_railgun_m', 'railgun'],
  ['wpn_missile_rack_m', 'missile'],
];

test('shielded concussion/flak/rail/missile leave the contact to the damage owner', t => {
  const w = combatWorld(t);
  for (const [weaponId, label] of HEAVY_SHIELDED) {
    const ship = w.receiver(100);
    const hit = w.strike(ship, { x: 120, z: 0 }, weaponId);
    w.bus.emit('projectile:hit', hit);
    const contacts = readShieldContacts(ship.id);
    assert.equal(contacts.filter((value, i) => i % 4 === 3 && value > 0).length, 1, label);
    assert.equal(w.system._weaponPresenter.heavyImpacts.live, 0);
    assert.equal(w.system._weaponPresenter.scorches.live, 0);
  }
});

test('ion hits shed short blue needles, and a shell still throws hot falling metal', t => {
  for (const weaponId of ['wpn_pulse_laser_s', 'wpn_saucer_annihilator', 'wpn_autocannon_s']) {
    const w = combatWorld(t), target = w.receiver();
    const hit = w.strike(target, { x: 120, z: 0 }, weaponId);
    w.bus.emit('projectile:hit', hit);
    const sparks = w.system._leanEffects.families.spark;
    assert.ok(sparks.spawned > 0, weaponId);
    // Read the actual particle attributes, including velocity, life,
    // acceleration and both endpoints of the colour ramp.
    const { aGp1, aGp2, aGp4, aGp5 } = sparks.geometry.attributes;
    assert.ok(aGp1.getX(0) < 0, 'the measured hit reflects back from the plate');
    if (weaponId === 'wpn_autocannon_s') {
      assert.ok(aGp2.getY(0) < 0 && aGp1.getW(0) >= 0.25);
      assert.ok(aGp4.getX(0) > aGp4.getZ(0) && aGp5.getX(0) > aGp5.getZ(0));
    } else {
      assert.equal(aGp2.getY(0), 0);
      assert.ok(aGp1.getW(0) < 0.21);
      assert.ok(aGp4.getZ(0) > aGp4.getX(0) && aGp5.getZ(0) > aGp5.getX(0));
      assert.equal(w.system._gas.liveCount, 0);
      assert.equal(w.system._explosions.activeCount, 0);
      assert.equal(w.system._spr.some(s => s.alive && (s.kind === 2 || s.kind === 4)), false);
    }
  }
});

test('a real torpedo burns its charge once on a surviving hull and leaves cooling soot', t => {
  const w = combatWorld(t), target = w.receiver();
  const hit = w.strike(target, { x: 145, z: 0 }, 'wpn_torpedo_l');
  w.bus.emit('projectile:hit', hit);
  const fx = w.system;
  assert.ok(target.alive && target.hull > 0);
  assert.equal(fx._explosions.activeCount, 1);
  const event = fx._explosions.entries.find(e => e.active);
  assert.equal(event.sourceType, 'warhead');
  assert.ok(event.impulseX < 0 && event.impulseZ === 0);
  fx._explosions.update(0.02, fx._explosionEmitter);
  assert.ok(fx._spr.some(s => s.alive && s.kind === 4));
  fx._explosions.update(0.8, fx._explosionEmitter);
  assert.ok(fx._spr.some(s => s.alive && s.kind === 2 && s.r < 0.1 && s.op1 === 0));
  fx._explosions.update(1, fx._explosionEmitter);
  assert.equal(fx._explosions.activeCount, 0);
});

test('a shielded pulse hit asks for no pooled hot-spark fan; a bare-hull pulse still does', () => {
  const shielded = makeHarness({ shield: 25 });
  let shieldedCones = 0;
  const shieldedOrig = shielded.system._impactParticleCone;
  shielded.system._impactParticleCone = (...args) => {
    shieldedCones++;
    return shieldedOrig.apply(shielded.system, args);
  };
  shielded.system._onProjectileHit(hitPayload(shielded, 'wpn_pulse_laser_s'));
  assert.equal(shieldedCones, 0, 'intact shield throws no hull sparks');
  shielded.system.destroy();

  const bare = makeHarness({ shield: 0 });
  let bareCones = 0;
  const bareOrig = bare.system._impactParticleCone;
  bare.system._impactParticleCone = (...args) => {
    bareCones++;
    return bareOrig.apply(bare.system, args);
  };
  bare.system._onProjectileHit(hitPayload(bare, 'wpn_pulse_laser_s'));
  assert.ok(bareCones >= 1, 'bare hull keeps its hot-spark fan');
  bare.system.destroy();
});

test('a bounce contact claims exactly one discharge slot, at the presented contact surface', () => {
  const harness = makeHarness({ shield: 0 });
  const { system, bus } = harness;
  assert.ok(system._weaponPresenter, 'the shipping presenter must be mounted');
  const impactSlots = () => system._weaponPresenter.discharges.slots
    .filter((s) => s.alive && s.role === SURFACE_ROLE.IMPACT);
  const before = impactSlots().length;
  const streaks = [];
  const trail = system._spawnProjectileTrailStreak;
  system._spawnProjectileTrailStreak = function (...args) {
    streaks.push(args);
    return trail.apply(this, args);
  };

  // Main-thread replay order (worker lane): the ordinary projectile:bounced lands while the
  // matching projectile:hit waits for its committed presentation. Build the hit first so the
  // bounced emit carries the exact producer pairing fields (weapons.js:2782: bolt + tick);
  // bounceKey pairs on projectileId/slot/generation/tick/targetId, so a bounced payload
  // without them can never claim its committed contact.
  const hit = hitPayload(harness, 'wpn_pulse_laser_s', { x: 26, z: 4 });
  bus.emit('projectile:bounced', {
    tick: hit.tick, bolt: hit.bolt,
    x: 24, z: 3, nx: -1, ny: 0, outX: 0, outZ: 400,
    weaponId: 'wpn_pulse_laser_s', rank: 1,
    projectileId: PROJECTILE_ID, ownerId: PLAYER_ID, targetId: TARGET_ID,
  });
  // The committed contact presents at its presented surface, a step on from the sim point.
  bus.emit('projectile:hit', hit);

  const claimed = impactSlots().slice(before);
  assert.equal(claimed.length, 1, 'one bounce contact, one discharge flash');
  assert.ok(Math.abs(claimed[0].x - 26) < 1e-9 && Math.abs(claimed[0].z - 4) < 1e-9,
    'the flash sits at the presented contact, not the raw sim point');
  assert.ok(Math.abs(Math.cos(claimed[0].angle) + 1) < 1e-6
    && Math.abs(Math.sin(claimed[0].angle)) < 1e-6,
    'the flash is oriented by the bounce surface normal');
  const turn = streaks.find(args => args[7] === 0xb650ff);
  assert.ok(turn, 'the departing angle remains visible after the fan');
  assert.deepEqual(turn.slice(10, 12), [0, 1], 'the assisted bank follows steering');
  assert.equal(turn[0], 26);
  assert.equal(turn[2] - turn[5] * .5, 4, 'the trail starts on the presented seat');
  system.destroy();
});


function combatWorld(t) {
  const state = createGameState(9032), bus = createBus(), helpers = {};
  state.mode = 'flight';
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  core.init(ctx);
  const gun = Object.create(weapons), fight = Object.create(combat);
  gun.init(ctx);
  fight.init(ctx);
  const player = helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, radius: 6, mass: 12,
    hull: 400, hullMax: 400, cap: 4000, capMax: 4000, collides: true, team: 0, rot: 0,
    data: { weapons: [{ defId: 'wpn_incinerator_m', slotIndex: 0, heatPerSec: 0 }] } });
  state.playerId = player.id;
  player.isPlayer = true;
  const scene = new THREE.Scene(), meshes = new Map();
  state.render = { ...state.render, scene, meshes, renderer: { domElement: makeCanvas() } };
  const system = Object.create(vfx);
  system.init(ctx);
  t.after(() => system.destroy());
  function receiver(shield = 0, z = 0, radius = 8) {
    const ship = helpers.spawnEntity({ type: 'ship', pos: { x: 40, z }, vel: { x: -2, z: 0 },
      radius, mass: 12, team: 1, hull: 5000, hullMax: 5000, shield, shieldMax: shield,
      shieldRegen: 0, armorFlat: 0, collides: true, rot: 0, data: {} });
    const mesh = new THREE.Group();
    mesh.position.set(ship.pos.x, 0, ship.pos.z);
    mesh.userData.sfStableEntityKey = ship.occupantGeneration;
    mesh.userData.presentationOccupantGeneration = ship.occupantGeneration;
    meshes.set(ship.id, mesh);
    scene.add(mesh);
    return ship;
  }
  function strike(target, velocity, weaponId, side = -1) {
    const point = { x: target.pos.x + side * target.radius, z: target.pos.z };
    const bolt = helpers.spawnEntity({ type: 'projectile', ownerId: player.id, team: 0,
      pos: point, vel: velocity, radius: .1, mass: .1, rot: 0, data: { weaponId, damage: 20, damageType: 'kinetic' } });
    const receipt = surfaceContactFromBodies(bolt, target, { point, normal: { x: side, z: 0 } }, state.tick);
    const hit = projectileHitPayload(bolt, target, point, receipt);
    assert.equal(gun.resolveProjectileHit(hit).keepAlive, false, 'the live weapon terminates this bolt');
    return hit;
  }
  function fire() {
    primeCoreRows(state);
    state.input.fire = true;
    fight.kernel.prePhysics(1/60);
    gun.update(1/60, state);
    fight.update(1/60, state);
    state.simTime += 1/60;
    state.tick++;
  }
  return { state, bus, helpers, meshes, system, receiver, strike, fire };
}

test('a terminating graze follows relative slip and its scratch rotates with the displayed hull', t => {
  const w = combatWorld(t), ship = w.receiver();
  ship.vel.z = -160;
  const hit = w.strike(ship, { x: 30, z: 0 }, 'wpn_autocannon_s');
  const snapshot = snapshotCombatImpactCue(w.state, 'projectile:hit', hit);
  ship.rot = Math.PI / 2;
  ship.pos.x += 5;
  const root = w.meshes.get(ship.id);
  root.position.x = ship.pos.x;
  root.rotation.y = -ship.rot;
  const shown = presentedCombatCuePayload('projectile:hit', snapshot, w.state, w.state.tick);
  const fans = [], leaders = [];
  const cone = w.system._impactParticleCone, streak = w.system._spawnProjectileTrailStreak;
  w.system._impactParticleCone = function (...args) { fans.push(args); return cone.apply(this, args); };
  w.system._spawnProjectileTrailStreak = function (...args) { leaders.push(args); return streak.apply(this, args); };
  w.system._onProjectileHit(shown);
  assert.equal(fans.length, 1);
  // Sparks leave on the reflected direction (bc15703227), turned with the hull that was struck.
  // A 160 WU/s slip against an 800 WU/s round: mostly along the slide, a little off the plate.
  assert.ok(Math.cos(fans[0][2]) < -.95, 'they keep running the way the hull slid past');
  assert.ok(Math.sin(fans[0][2]) < -.1, 'and lift off the struck plate, which now faces -Z');
  assert.equal(leaders.length, 0, 'no reflected leader or unreported exit');
  const presenter = w.system._weaponPresenter;
  const marks = presenter.scorches.slots.filter(s => s.alive);
  assert.equal(marks.length, 1);
  assert.ok(marks[0].attached && marks[0].stretch > 1);
  assert.ok(Math.abs(marks[0].localX + ship.radius) < 1e-5);
  root.rotation.y = -Math.PI;
  root.position.z += 3;
  presenter.scorches.update(.1, presenter._scorchPoseCallback);
  assert.equal(presenter.scorches.mesh.count, 1);
  assert.ok(Math.abs(presenter.scorches.pos.getX(0) - root.position.x - ship.radius) < 1e-5);
  assert.ok(Math.abs(presenter.scorches.pos.getZ(0) - root.position.z) < 1e-5);
});

test('a square terminating rail hit spends one heavy seat without a second cone or exit', t => {
  const w = combatWorld(t), ship = w.receiver();
  const hit = w.strike(ship, { x: 400, z: 0 }, 'wpn_railgun_m');
  const fans = [];
  w.system._impactParticleCone = (...args) => { fans.push(args); };
  w.system._spawnProjectileTrailStreak = () => assert.fail('unreported exit');
  w.system._composeImpact = () => assert.fail('second blast');
  w.system._onProjectileHit(hit);
  assert.equal(fans.length, 1, 'one spark fan off the struck plate (bc15703227), no second');
  const presenter = w.system._weaponPresenter;
  assert.equal(presenter.heavyImpacts.live, 1);
  assert.equal(presenter.scorches.slots.find(s => s.alive).stretch, 1);
});

for (const shield of [100, 2]) {
  test(shield === 100 ? 'a held shield keeps moving armour clean' : 'a split hit spends only applied solid damage once', t => {
    const w = combatWorld(t), ship = w.receiver(shield);
    const hit = w.strike(ship, { x: 80, z: 0 }, 'wpn_autocannon_s');
    const reads = [], amounts = [];
    w.bus.on('combat:damage', p => reads.push(impactRead(p)));
    const compose = w.system._composeImpact;
    w.system._composeImpact = function (...args) { amounts.push(args); return compose.apply(this, args); };
    w.bus.emit('projectile:hit', hit);
    assert.equal(reads.length, 1);
    assert.ok(Math.abs(reads[0].shieldDamage - (shield - ship.shield)) < 1e-5);
    assert.ok(Math.abs(reads[0].solidDamage - (ship.hullMax - ship.hull)) < 1e-5);
    assert.equal(reads[0].shapeId, shield === 100 ? 'shield-scar' : 'hull-cone');
    const profile = resolveImpactPresentationProfile(hit.weaponId, hit);
    assert.deepEqual(amounts.map(args => args[7]), shield === 100 ? []
      : [impactSeverityForAmount(reads[0].solidDamage, profile)]);
    assert.equal(w.system._weaponPresenter.scorches.live, 0, 'the intercepted bolt never stamps a second wound');
  });
}

test('twin cutter joins real consecutive points and breaks on a miss and replacement life', t => {
  const w = combatWorld(t);
  const target = w.receiver(0, -1.92, 1.4);
  w.receiver(1000, 1.92, 1.4);
  const pool = w.system._weaponPresenter.scorches;
  w.fire();
  assert.equal(pool.live, 1, 'the other aperture hit a shield');
  const first = pool.slots.find(s => s.alive);
  target.pos.z += .25;
  target.prevPos.z = target.pos.z;
  w.meshes.get(target.id).position.z = target.pos.z;
  w.fire();
  assert.equal(pool.live, 1);
  assert.ok(first.width > .7);
  target.pos.z -= 10;
  w.fire();
  target.pos.z += 10;
  w.fire();
  assert.equal(pool.live, 2, 'a missed sample breaks the seam');
  const life = target.occupantGeneration;
  w.helpers.removeEntity(target.id, { immediate: true });
  const next = w.receiver(0, -1.92, 1.4);
  assert.equal(next.id, target.id);
  assert.notEqual(next.occupantGeneration, life);
  w.fire();
  assert.equal(pool.slots.filter(s => s.alive && s.cutLife === next.occupantGeneration).length, 1);
  pool.update(2, w.system._weaponPresenter._scorchPoseCallback);
  assert.equal(pool.live, 0);
});

import { readShieldContactMeta, clearShieldContacts, submitShieldHit } from '../src/render/weapons/shieldContacts.js';
import { planPlayerShieldSplash } from '../src/render/weapons/playerSurfaceSplash.js';
import { updateEntityShieldBubblePresentation } from '../src/render/weapons/shieldBubblePresentation.js';

test('FX-38 combatWorld bolts carry charge loss on opposite seats, reuse clears fallback and pool', t => {
  const w = combatWorld(t), ship = w.receiver(100);
  clearShieldContacts();
  const uniforms = { uFlash: { value: 0 }, uHit0: { value: new THREE.Vector4() } };
  const bubble = { material: { uniforms }, userData: {} };
  const sample = () => updateEntityShieldBubblePresentation(ship, bubble, 1, 1, false, .01);
  sample();
  for (const side of [-1,1]) {
    const before = ship.shield;
    const hit = w.strike(ship, { x: -80*side, z: 10 }, 'wpn_autocannon_s', side);
    w.bus.emit('projectile:hit', hit);
    sample();
    const seat = readShieldContactMeta(ship.id).at(-1);
    assert.ok(side*seat.origin.x > .9);
    assert.equal(seat.absorbed, before-ship.shield);
    // FX-38B tangent migration (old rule: live producers discarded the
    // incident, so shieldTangent fell back to frame (-n.z, 0, n.x) with
    // |tz| = 1.0; new rule: tangent-plane projection of the true incident,
    // |tz| ~ 0.72 for these strikes). Pin the projection, not the fallback.
    assert.ok(Math.abs(seat.tangent.z) > .6 && Math.abs(seat.tangent.z) < .85,
      `tangent is the incident projection (|tz|=${Math.abs(seat.tangent.z)})`);
    assert.equal(uniforms.uFlash.value, 0);
  }
  assert.equal(readShieldContactMeta(ship.id).length, 2);
  assert.ok(uniforms.uHit0.value.w > 0);
  ship.occupantGeneration = 'replacement';
  sample();
  assert.equal(readShieldContacts(ship.id), null);
  assert.equal(uniforms.uHit0.value.w, 0);
  assert.equal(bubble.visible, false);
});

test('FX-38 combatWorld split receipt supplies the incident and both damage portions to the adapter', t => {
  const w = combatWorld(t), ship = w.receiver(2);
  clearShieldContacts();
  w.bus.on('combat:damage', p => submitShieldHit(planPlayerShieldSplash(p, ship)));
  const hit = w.strike(ship, { x: 80, z: 20 }, 'wpn_autocannon_s');
  w.bus.emit('projectile:hit', hit);
  const [seat] = readShieldContactMeta(ship.id);
  assert.ok(seat.broken && seat.origin.x < -.9);
  assert.equal(seat.absorbed, 2);
  assert.ok(Math.abs(seat.passed - (ship.hullMax - ship.hull)) < 1e-5);
  assert.ok(seat.tangent.z > 0);
});
