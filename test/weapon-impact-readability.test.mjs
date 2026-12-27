// A weapon hit has to be seen where it lands, at the camera the player actually plays on.
//
// Three defects made the light weapons' contact answer vanish at the 144 WU chase camera:
//   1. an impact attached to a moving target re-resolved from the world pose it had just been
//      written back as, so the contact walked off the hull a frame after it spawned;
//   2. the strips never sent their working heat, so the shader's emission (all of it gated on
//      heat) was zero: dim flat pigment, nothing above the bloom threshold (standard B8);
//   3. strips are authored in world units, so a 0.15 WU ribbon is one pixel at the chase camera.
// This file pins the fix for each at the pool, with no GPU: the descriptor handed to the batch is
// the contract the shader consumes.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { WEAPONS } from '../src/data/weapons.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { publishProjectileHit } from '../src/core/physics.js';
import { surfaceContactFromBodies } from '../src/core/surfaceContact.js';
import { combat } from '../src/systems/combat.js';
import { weapons } from '../src/systems/weapons.js';
import { vfx } from '../src/render/vfx.js';
import { impactSeverityForAmount } from '../src/render/vfx/impactFeel.js';
import { resolveImpactPresentationProfile } from '../src/render/vfxProfiles.js';
import { presentedCombatCuePayload, snapshotCombatImpactCue } from '../src/runtime/requiredCombatOutcomes.js';
import { createCombatBeamDrawView, fillCombatBeamRows } from '../src/runtime/combatBeamFrames.js';
import { COMBAT_DRAW_BEAM } from '../src/runtime/combatDrawPacket.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';

import {
  BYSTANDER_SOURCE_HEAT_SCALE,
  IMPACT_HEAT,
  IMPACT_KIND,
  IMPACT_MIN_STRIP_PX,
  SOURCE_HEAT,
  WeaponDischargePool,
} from '../src/render/forceLanguage/weaponDischargePool.js';

const IMPACT_FLASH = { life: 0.16, size0: 1.9, size1: 3.3, opacity0: 1.15, opacity1: 1.15, r: 0.2, g: 0.8, b: 1, pxw: 0 };
const SOURCE_FLASH = { life: 0.11, size0: 1.55, size1: 2.6, opacity0: 1.35, opacity1: 1.35, pxw: 0 };

/** Records every descriptor the pool hands to the batch (36 floats: iOrigin .. iPivot). */
function recordedPool(capacity = 8) {
  const pool = new WeaponDischargePool(new THREE.Scene(), { capacity });
  const rows = [];
  const add = pool.batch.add.bind(pool.batch);
  pool.batch.add = (values) => { rows.push(Array.from(values)); return add(values); };
  return { pool, rows };
}

test('an attached impact stays pinned to its hull-local anchor while the hull sits far from the origin', () => {
  const { pool } = recordedPool();
  const mesh = { position: new THREE.Vector3(240, 0.0, -130), quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.6) };
  const local = new THREE.Vector3(3.2, 0.35, -1.4);
  // Same contract as WeaponVfxPresenter._resolveSurfacePose for an IMPACT slot: slot.x/y/z are
  // target-local going in, world coming out.
  const resolve = (slot) => {
    const out = resolve.out;
    const p = new THREE.Vector3(slot.x, slot.y, slot.z).applyQuaternion(mesh.quaternion).add(mesh.position);
    out.x = p.x; out.y = p.y; out.z = p.z; out.ax = 1; out.ay = 0; out.az = 0;
    return out;
  };
  resolve.out = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 };
  assert.equal(pool.spawnImpact({ x: local.x, y: local.y, z: local.z, ax: 1, ay: 0, az: 0, attached: true, slant: 0, targetId: 7 },
    IMPACT_KIND.HULL, 'pulse-bolt', { ...IMPACT_FLASH }), true);
  const expected = local.clone().applyQuaternion(mesh.quaternion).add(mesh.position);
  const slot = pool.slots.find((s) => s.alive);
  for (let frame = 0; frame < 8; frame++) {
    pool.update(1 / 60, resolve);
    assert.ok(Math.abs(slot.x - expected.x) < 1e-4 && Math.abs(slot.z - expected.z) < 1e-4,
      `frame ${frame}: the contact must stay on the hull (${slot.x.toFixed(2)}, ${slot.z.toFixed(2)} vs ${expected.x.toFixed(2)}, ${expected.z.toFixed(2)})`);
  }
  // The hull turns: the anchor follows the hull instead of integrating its own drift.
  mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1.1);
  const turned = local.clone().applyQuaternion(mesh.quaternion).add(mesh.position);
  pool.update(1 / 60, resolve);
  assert.ok(Math.abs(slot.x - turned.x) < 1e-4 && Math.abs(slot.z - turned.z) < 1e-4, 'the contact rides the turning hull');
});

test('contact and muzzle strips carry working heat so the hit has a hot seat above the bloom threshold', () => {
  const impact = recordedPool();
  impact.pool.spawnImpact({ x: 0, y: 0.35, z: 0, ax: 1, ay: 0, az: 0, attached: false, slant: 0 }, IMPACT_KIND.HULL, 'pulse-bolt', { ...IMPACT_FLASH });
  impact.pool.update(1 / 60);
  assert.ok(impact.rows.length >= 5, 'slit, hot seat, fan blades and ring all draw');
  for (const row of impact.rows) {
    assert.equal(row.length, 36, 'the descriptor carries iLife/iBehavior/iPivot explicitly');
    assert.deepEqual(row.slice(24, 28), [0, 0, -1, 1], 'legacy iLife defaults are preserved (not a cycle-driven strip)');
    assert.ok(row[35] > 0.4 && row[35] <= 1, `working heat (iPivot.w) must ride the descriptor, got ${row[35]}`);
  }
  assert.ok(impact.rows.some((row) => row[35] === Math.fround(IMPACT_HEAT)), 'the contact seat uses the full impact heat');

  const source = recordedPool();
  source.pool.spawn({ variant: 'pulse-bolt' }, { x: 0, y: 0.4, z: 0, ax: 1, ay: 0, az: 0 }, 1, { ...SOURCE_FLASH }, 1);
  source.pool.update(1 / 60);
  assert.ok(source.rows.length > 0);
  assert.ok(source.rows.every((row) => row[35] === Math.fround(SOURCE_HEAT)), 'every muzzle strip carries source heat');

  // A muzzle that is not the player's own is cooler, so a crowded fight cannot stack its bloom.
  const npc = recordedPool();
  npc.pool.spawn({ variant: 'pulse-bolt' }, { x: 0, y: 0.4, z: 0, ax: 1, ay: 0, az: 0 }, 9, { ...SOURCE_FLASH }, 0.45);
  npc.pool.update(1 / 60);
  assert.ok(npc.rows.length > 0);
  assert.ok(npc.rows.every((row) => row[35] === Math.fround(SOURCE_HEAT * BYSTANDER_SOURCE_HEAT_SCALE)), 'NPC muzzles run cooler than the player muzzle');
  assert.ok(BYSTANDER_SOURCE_HEAT_SCALE < 1 && BYSTANDER_SOURCE_HEAT_SCALE > 0.5, 'cooler, not dark');
});

test('strip thickness never falls under the pixel floor at the camera it was spawned for, and never shrinks authored size', () => {
  const chase = recordedPool();
  const pxw = 0.134; // world units per pixel at the 144 WU chase camera, 1000 px tall
  chase.pool.spawnImpact({ x: 0, y: 0.35, z: 0, ax: 1, ay: 0, az: 0, attached: false, slant: 0 }, IMPACT_KIND.HULL, 'pulse-bolt', { ...IMPACT_FLASH, pxw });
  chase.pool.update(1 / 60);
  const floor = pxw * IMPACT_MIN_STRIP_PX;
  for (const row of chase.rows) assert.ok(row[9] >= floor - 1e-9, `strip width ${row[9]} is under the ${IMPACT_MIN_STRIP_PX} px floor (${floor})`);

  // Close zoom: one pixel is a sliver of a world unit, the authored cross-section is untouched.
  const close = recordedPool();
  close.pool.spawnImpact({ x: 0, y: 0.35, z: 0, ax: 1, ay: 0, az: 0, attached: false, slant: 0 }, IMPACT_KIND.HULL, 'pulse-bolt', { ...IMPACT_FLASH, pxw: 0.054 });
  close.pool.update(1 / 60);
  const unfloored = recordedPool();
  unfloored.pool.spawnImpact({ x: 0, y: 0.35, z: 0, ax: 1, ay: 0, az: 0, attached: false, slant: 0 }, IMPACT_KIND.HULL, 'pulse-bolt', { ...IMPACT_FLASH, pxw: 0 });
  unfloored.pool.update(1 / 60);
  const widths = (rows) => rows.map((row) => row[9]).sort((a, b) => a - b);
  const w0 = widths(unfloored.rows);
  const w1 = widths(close.rows);
  assert.equal(w1.length, w0.length);
  for (let i = 0; i < w0.length; i++) assert.ok(w1[i] >= w0[i] - 1e-9, 'a floor only ever thickens');

  // Wide camera: the whole footprint scales up so a hit is still a shape, not a speck.
  const wide = recordedPool();
  wide.pool.spawnImpact({ x: 0, y: 0.35, z: 0, ax: 1, ay: 0, az: 0, attached: false, slant: 0 }, IMPACT_KIND.HULL, 'pulse-bolt', { ...IMPACT_FLASH, pxw: 0.31 });
  const slot = wide.pool.slots.find((s) => s.alive);
  assert.ok(slot.width >= 0.31 * 12 - 1e-9 && slot.length >= 0.31 * 46 - 1e-9, 'footprint floors apply at the wide camera');
});

test('the strip batch is sized for the extra hot-seat strip at full slot occupancy', () => {
  const { pool } = recordedPool(48);
  assert.ok(pool.batch.capacity >= 48 * 9, `batch capacity ${pool.batch.capacity} must hold nine strips per slot`);
});


function contactWorld(t, weaponId = 'wpn_autocannon_s') {
  const state = createGameState(9032), bus = createBus(), helpers = {};
  state.mode = 'flight';
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  core.init(ctx);
  const gun = Object.create(weapons), fight = Object.create(combat);
  gun.init(ctx);
  fight.init(ctx);
  const owner = helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 }, radius: 6, mass: 12,
    hull: 400, hullMax: 400, cap: 4000, capMax: 4000, collides: true, team: 0, rot: 0,
    data: { weapons: [{ defId: weaponId, slotIndex: 0, heatPerSec: 0 }] } });
  state.playerId = owner.id;
  owner.isPlayer = true;
  const scene = new THREE.Scene(), meshes = new Map();
  const domElement = { addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } };
  state.render = { ...state.render, scene, meshes, renderer: { domElement } };
  const system = Object.create(vfx);
  system.init(ctx);
  t.after(() => system.destroy());
  function receiver({ shield = 0, hull = 5000, attached = true, z = 0, radius = 8 } = {}) {
    const target = helpers.spawnEntity({ type: 'ship', pos: { x: 40, z }, vel: { x: 0, z: 0 },
      radius, mass: 12, team: 1, hull, hullMax: hull, shield, shieldMax: shield,
      shieldRegen: 0, armorFlat: 0, collides: true, rot: 0, data: {} });
    if (attached) {
      // A real plate smaller than its collision circle, with no renderer identity hints.
      const plate = new THREE.Mesh(new THREE.BoxGeometry(radius, 2, radius), new THREE.MeshBasicMaterial());
      plate.position.set(target.pos.x, 0, z);
      meshes.set(target.id, plate);
      scene.add(plate);
      t.after(() => { plate.geometry.dispose(); plate.material.dispose(); });
    }
    return target;
  }
  function strike(target, modifier = null) {
    const point = { x: target.pos.x - target.radius, z: target.pos.z };
    let bolt;
    if (modifier) {
      const def = { ...WEAPONS.find(row => row.id === weaponId), hullRicochet: modifier === 'mod_bank_shot' };
      const { ok, spec } = compileAttackSpec({ weaponId, modifiers: [[modifier, 1]] });
      assert.equal(ok, true);
      const liveRuntime = createLineage({ spec, createdTick: state.tick, sourceEntityId: owner.id });
      gun._spawnProjectile(owner, { ...def, defId: weaponId }, def, 0, target, false, state, { spec, liveRuntime });
      bolt = state.entityIndex.projectiles.at(-1);
      point.x -= bolt.radius;
      bolt.pos.set(point.x, 0, point.z);
      bolt.vel.set(800, 0, 0);
    } else bolt = helpers.spawnEntity({ type: 'projectile', ownerId: owner.id, team: 0,
      pos: point, vel: { x: 80, z: 0 }, radius: .1, mass: .1, rot: 0,
      data: { weaponId, damage: 20, damageType: 'kinetic' } });
    const receipt = surfaceContactFromBodies(bolt, target, { point, normal: { x: -1, z: 0 } }, state.tick);
    let hit;
    const off = bus.on('projectile:hit', payload => { hit = payload; });
    const result = publishProjectileHit(bus, gun, bolt, target, point, receipt, owner.pos);
    off();
    assert.equal(result.keepAlive, modifier != null);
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

function recordCalls(system, method) {
  const calls = [], original = system[method];
  system[method] = function (...args) {
    calls.push(args);
    return original.apply(this, args);
  };
  return calls;
}

for (const attached of [true, false]) {
  test(`shield split spends the applied solid once with an ${attached ? 'attached' : 'unattached'} presenter`, t => {
    const w = contactWorld(t), target = w.receiver({ shield: 2, attached });
    const events = [];
    w.bus.installCommittedPresentationCapture((type, p) => {
      if (type !== 'projectile:hit' && type !== 'combat:damage') return false;
      events.push([type, snapshotCombatImpactCue(w.state, type, p)]);
      return true;
    });
    const compositions = recordCalls(w.system, '_composeImpact');
    const fans = recordCalls(w.system, '_impactParticleCone');
    const sprites = recordCalls(w.system, '_spawnSprite');
    const hit = w.strike(target);
    assert.deepEqual(events.map(([type]) => type), ['projectile:hit', 'combat:damage']);
    const damage = events[1][1];
    assert.equal(damage.projectileId, hit.projectileId);
    assert.deepEqual(damage.bolt, hit.bolt);
    assert.equal(damage.tick, hit.tick);
    assert.ok(hit.shieldDamage > 0 && hit.hullDamage > 0 && hit.hullDamage < hit.damage);
    assert.equal(hit.hullDamage, damage.hullDamage);
    assert.equal(hit.armorDamage, damage.armorDamage);
    assert.equal(hit.shieldDamage, damage.shieldDamage);
    assert.equal(w.system._contactReceipt(hit), w.system._contactReceipt(damage));
    const order = attached ? events : events.slice().reverse();
    for (const [type, p] of order) w.bus.emitCommittedPresentation(type, p);
    assert.deepEqual(compositions.map(args => args[7]), [
      impactSeverityForAmount(hit.hullDamage + hit.armorDamage, resolveImpactPresentationProfile(hit.weaponId, hit)),
    ]);
    // bc15703227: a split whose solid remainder lands throws sparks once from the real
    // contact point (damageLayer's settled split wins as 'hull'); the solid itself is
    // still composed exactly once above, with no sprite bloom.
    assert.equal(fans.length, 1);
    assert.equal(sprites.length, 0, 'no duplicate vent or shield centre bloom');
    assert.equal(w.system._weaponPresenter.scorches.live, 0);
  });
}

for (const [stopper, options] of [['rock', {}], ['raised shield', { shield: 900 }], ['bare hull', {}]]) {
  test(`a missile bursts once on ${stopper}`, t => {
    const w = contactWorld(t, 'wpn_missile_rack_m'), target = w.receiver(options);
    if (stopper === 'rock') target.type = 'asteroid';
    const bursts = recordCalls(w.system, '_emitWarheadBurst');
    const hit = w.strike(target);
    if (stopper !== 'bare hull') assert.equal(hit.hullDamage + hit.armorDamage, 0, 'the surface itself lost nothing');
    assert.equal(bursts.length, 1);
    assert.ok(Math.abs(bursts[0][0] - hit.pos.x) < target.radius, 'the burst sits where the missile stopped');
  });
}

test('piercing fire draws the moving far face and reprojects both ends on committed delivery', t => {
  const w = contactWorld(t, 'wpn_pulse_laser_s'), target = w.receiver();
  target.vel.x = 160;
  const events = [];
  w.bus.installCommittedPresentationCapture((kind, p) => {
    if (kind !== 'projectile:hit' && kind !== 'combat:damage') return false;
    events.push([kind, snapshotCombatImpactCue(w.state, kind, p)]);
    return true;
  });
  const streaks = recordCalls(w.system, '_spawnProjectileTrailStreak');
  const hit = w.strike(target, 'mod_piercing_core');
  const chord = 2 * (target.pos.x - hit.pos.x);
  const expected = hit.pos.x + chord * 800 / (800 - hit.targetVelocity.x);
  assert.ok(hit.hullDamage > 0 && hit.pierceThrough);
  assert.ok(Math.abs(hit.receipt.exitPoint.x - expected) < 1e-4);
  assert.ok(Object.isFrozen(hit.receipt.exitPoint));
  const actor = { occupantGeneration: target.occupantGeneration, pos: { x: 52, z: 10 }, rot: Math.PI / 2 };
  const actors = { byId: new Map([[target.id, actor]]) };
  // The far surface is one hull radius along +X at entry, now turned toward +Z.
  const farZ = actor.pos.z + target.radius * Math.sin(actor.rot - target.rot);
  for (const [kind, p] of events) {
    const cue = presentedCombatCuePayload(kind, p, actors, w.state.tick);
    assert.ok(Math.abs(cue.exitPoint.z - farZ) < 1e-4);
    w.bus.emitCommittedPresentation(kind, cue);
  }
  const far = streaks.filter(([x,,z]) => Math.abs(x - 52) < 1e-4 && Math.abs(z - farZ) < 1e-4);
  assert.equal(far.length, 1);
  assert.equal(far[0][7], 0x2cfff2);
  const bore = streaks.find(args => args[7] === 0xe1ffff);
  assert.ok(bore && Math.abs(bore[10]) < 1e-4 && bore[11] > .99, 'a measured exit points along the presented chord');
});

for (const order of ['live', 'hit first', 'damage first']) {
  test(`a damaging hull bank shows one bounce and one solid fan (${order})`, t => {
    const w = contactWorld(t, 'wpn_pulse_laser_s'), target = w.receiver();
    const events = [];
    if (order !== 'live') w.bus.installCommittedPresentationCapture((kind, p) => {
      if (kind !== 'projectile:hit' && kind !== 'combat:damage') return false;
      events.push([kind, snapshotCombatImpactCue(w.state, kind, p)]);
      return true;
    });
    const bounces = recordCalls(w.system._weaponPresenter, 'handleBounce');
    const fans = recordCalls(w.system, '_impactParticleCone');
    const hit = w.strike(target, 'mod_bank_shot');
    assert.ok(hit.bounced && hit.hullDamage > 0);
    assert.equal(hit.receipt.exitPoint, undefined);
    if (order === 'damage first') events.reverse();
    for (const [kind, p] of [...events, ...events]) w.bus.emitCommittedPresentation(kind, p);
    assert.equal(bounces.length, 1);
    assert.equal(fans.length, 1);
  });
}

test('mesh-less twin contact refreshes one pooled work face without a sprite burst', t => {
  const w = contactWorld(t, 'wpn_incinerator_m');
  const target = w.receiver({ attached: false, z: -1.92, radius: 1.4 });
  const sprites = recordCalls(w.system, '_spawnSprite');
  w.fire();
  w.fire();
  const slots = w.system._weaponPresenter.scorches.slots.filter(s => s.alive && s.targetId === target.id);
  assert.equal(slots.length, 1);
  assert.ok(slots[0].workKey != null && !slots[0].attached);
  assert.equal(sprites.filter(([, x]) => x > target.pos.x - 4).length, 0);
});

test('a stopped bolt kills the victim without reporting or drawing a far-side exit', t => {
  const w = contactWorld(t), target = w.receiver({ hull: 1 });
  const streaks = recordCalls(w.system, '_spawnProjectileTrailStreak');
  const damage = recordCalls(w.system, '_onDamage');
  const projectile = recordCalls(w.system, '_onProjectileHit');
  const hit = w.strike(target);
  assert.equal(projectile.length, 1);
  assert.equal(damage.length, 1);
  assert.ok(hit.before.hull > 0 && hit.after.hull <= 0);
  assert.equal(hit.receipt.exitPoint, undefined);
  assert.ok(streaks.every(([x]) => x <= target.pos.x), 'entry ticks cannot become exit debris');
});

test('two simultaneous bolts on one plate retain separate fans without a body bloom', t => {
  const w = contactWorld(t), target = w.receiver();
  const fans = recordCalls(w.system, '_impactParticleCone');
  const sprites = recordCalls(w.system, '_spawnSprite');
  const first = w.strike(target), second = w.strike(target);
  assert.equal(first.tick, second.tick);
  assert.notEqual(w.system._contactReceipt(first), w.system._contactReceipt(second));
  assert.equal(fans.length, 2);
  assert.equal(sprites.length, 0);
  const marks = w.system._weaponPresenter.scorches.slots.filter(s => s.alive);
  assert.ok(marks.length > 0);
  // bc15703227 seats the spark fan on the receipt's real contact point (the collision
  // surface at target.pos.x - radius), while the scorch mark clips to the drawn plate
  // fragment — this fixture's plate is half the collision circle, so the seats differ.
  assert.ok(fans.every(([x,z]) => Math.abs(x - (target.pos.x - target.radius)) < 1e-4 && z === 0),
    `fans seat on the real contact point, got ${JSON.stringify(fans)}`);
  const mesh = w.meshes.get(target.id);
  mesh.rotation.y = -Math.PI / 2;
  const presenter = w.system._weaponPresenter;
  presenter.scorches.update(.1, presenter._scorchPoseCallback);
  assert.ok(Math.abs(presenter.scorches.pos.getZ(0) - marks[0].localX) < 1e-4);
  assert.ok(marks.every(s => Math.abs(s.localX + target.radius / 2) < 1e-4));
});

test('ordinary scorch heat follows the flash setting at the time of each strike', t => {
  const w = contactWorld(t);
  const a = w.receiver(), b = w.receiver({ z: 20 });
  w.strike(a);
  w.state.settings = { ...w.state.settings, video: { ...w.state.settings?.video, flashReduce: true } };
  w.strike(b);
  const slots = w.system._weaponPresenter.scorches.slots;
  const first = slots.find(s => s.alive && s.targetId === a.id);
  const second = slots.find(s => s.alive && s.targetId === b.id);
  assert.ok(first.heat0 > second.heat0 && second.heat0 > 0);
});

for (const weaponId of ['wpn_beam_laser_m', 'wpn_incinerator_m']) {
  test(`${weaponId} clips to the turning plate and cannot transfer a seam to its replacement`, t => {
    const w = contactWorld(t, weaponId);
    const twin = weaponId === 'wpn_incinerator_m';
    const shape = twin ? { z: -1.92, radius: 1.4 } : { radius: 8 };
    const target = w.receiver(shape), mesh = w.meshes.get(target.id);
    const presenter = w.system._weaponPresenter, pool = presenter.scorches;
    const view = createCombatBeamDrawView();
    const frame = { epoch: 1, sequence: 0, beams: new Float64Array(COMBAT_DRAW_BEAM.STRIDE), beamCapacity: 1 };
    if (!twin) w.state.render.combatBeams = Object.assign(view, { active: true });
    function sweep() {
      w.fire();
      if (twin) return;
      frame.beamCount = fillCombatBeamRows(w.state, frame);
      frame.coverageTick = w.state.tick - 1;
      frame.sequence++;
      assert.equal(frame.beamCount, 1);
      assert.ok(view.apply(frame));
      assert.equal(view.beams[0].thermalContact, 'material');
      assert.equal(view.beams[0].contactLife, target.occupantGeneration);
      w.system._combatBeams.applyCombatFrame(view, w.system._t, w.system._packetBeamProfile);
    }
    const casts = recordCalls(mesh, 'raycast');
    sweep();
    const initial = casts.length;
    assert.ok(initial > 0);
    sweep();
    assert.equal(casts.length, initial, 'a held beam reuses the plate intersection across ticks');
    const seat = pool.slots.find(s => s.alive && s.cutLife === target.occupantGeneration);
    assert.ok(seat);
    assert.ok(Math.abs(seat.localX + target.radius / 2) < 1e-4, 'mesh face, not collision radius');
    target.pos.z += .15;
    target.prevPos.z = target.pos.z;
    mesh.position.z = target.pos.z;
    sweep();
    assert.ok(seat.width > .7);
    mesh.rotation.y = -Math.PI / 2;
    pool.update(.1, presenter._scorchPoseCallback);
    assert.equal(pool.mesh.count, 1);
    assert.ok(Math.abs(pool.pos.getZ(0) - mesh.position.z - seat.localX) < 1e-4);
    const oldId = target.id, oldLife = target.occupantGeneration;
    w.helpers.removeEntity(oldId, { immediate: true });
    const replacement = w.receiver(shape);
    assert.equal(replacement.id, oldId);
    assert.notEqual(replacement.occupantGeneration, oldLife);
    pool.update(.1, presenter._scorchPoseCallback);
    assert.equal(pool.mesh.count, 0);
  });
}
