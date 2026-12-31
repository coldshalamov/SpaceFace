import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { createDamageRouter, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { applyEntityMeshVisibility } from '../src/render/entityMeshVisibility.js';
import { KILL_HOLD_S } from '../src/render/feel.js';
import {
  createShipMicroMotionTracker,
  lineHaulPose,
} from '../src/render/shipMicroMotion.js';

function createMockMesh() {
  const hull = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
  };
  const barrel = { position: { x: 0.5, y: 0, z: 0 } };
  const wProp = {
    userData: {
      barrel,
      barrelBaseX: 0.5,
      barrelRecoilX: 0,
    },
  };
  const drillBit = { rotation: { x: 0, y: 0, z: 0 } };
  const drill = {
    userData: {
      drillBit,
    },
  };

  return {
    userData: {
      hull,
      weapons: [wProp],
      drill,
    },
  };
}

test('ship micro-motion: one pose per occupant composes powered bank and recoil once', () => {
  const tracker = createShipMicroMotionTracker();
  const entity = { id: 42, type: 'ship', occupantGeneration: 3, rot: 0,
    vel: { x: 50, z: 0 }, bank: 0.14, pitch: 0.06, flags: {} };
  const mesh = createMockMesh();
  const hull = mesh.userData.hull = new Group();
  hull.matrixAutoUpdate = false;
  function present(time) {
    hull.rotation.set(entity.bank, 0.17, entity.pitch);
    tracker.updateCraftMicroMotion(entity, mesh, time, 0.016, { motionReduce: true });
    return tracker.peekRecord(entity.id);
  }
  const rec = present(1);
  const pose = rec.localPose;
  const expected = new Group();
  expected.rotation.set(rec.turnBank, 0.17, entity.pitch);
  expected.scale.copy(hull.scale);
  expected.updateMatrix();
  assert.ok(expected.matrix.elements.every((v, i) => Math.abs(v - hull.matrix.elements[i]) < 1e-6));
  tracker.onFire({ ownerId: entity.id, weaponId: 'wpn_railgun_m', hardpointIdx: 0 });
  assert.equal(present(1.016).localPose, pose);
  assert.ok(pose.x < 0);
  assert.equal(hull.matrix.elements[12], pose.x);
  assert.equal(entity.bank, 0.14);
  assert.equal(entity.pitch, 0.06);
  entity.occupantGeneration++;
  const replacement = present(1.032);
  assert.notEqual(replacement.localPose, pose);
  assert.equal(replacement.recoilX, 0);
  assert.equal(hull.matrix.elements[12], 0);
});

test('ship micro-motion: weapon fire induces recoil kick and spring-damped recovery', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = { id: 42, vel: { x: 50, z: 0 }, flags: {} };

  // Initial update
  tracker.updateCraftMicroMotion(entity, mesh, 1.0, 0.016);
  assert.equal(mesh.userData.hull.position.x, 0, 'starts at rest');

  // Trigger weapon fire (needle railgun: family hull nudge 0.5 — the fake 'railgun_heavy' id
  // the substring ladder used to match has no gun family and no longer kicks the hull).
  tracker.onFire({ ownerId: 42, weaponId: 'wpn_railgun_m', hardpointIdx: 0 });

  // Update next frame: recoil kick should displace hull along -X
  tracker.updateCraftMicroMotion(entity, mesh, 1.016, 0.016);
  assert.ok(mesh.userData.hull.position.x < -0.05, `hull kicked backward: ${mesh.userData.hull.position.x}`);
  assert.ok(mesh.userData.weapons[0].userData.barrel.position.x < 0.5, 'barrel stroked backward');

  // Over several frames, spring returns hull and barrel back toward base
  for (let i = 0; i < 30; i++) {
    tracker.updateCraftMicroMotion(entity, mesh, 1.016 + (i + 1) * 0.016, 0.016);
  }

  assert.ok(Math.abs(mesh.userData.hull.position.x) < 0.05, `recoil settled back to near zero: ${mesh.userData.hull.position.x}`);
  assert.ok(Math.abs(mesh.userData.weapons[0].userData.barrel.position.x - 0.5) < 0.02, 'barrel returned to rest');
});

test('ship micro-motion: combat damage induces impact flinch and shudder', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = { id: 10, vel: { x: 20, z: 0 }, flags: {} };

  // Initial update
  tracker.updateCraftMicroMotion(entity, mesh, 1.0, 0.016);

  // Trigger damage from starboard hit normal
  tracker.onDamage({ targetId: 10, damage: 45, hitNormal: { x: 0.5, z: 0.8 } });

  // bc15703227: a damaging hit no longer writes flinchZ directly; the strike holds
  // 50 ms, then snaps the drawn hull along the shot (applyStrike) while the roll/pitch
  // springs answer at once. Displacement therefore lands a few frames in.
  for (let i = 1; i <= 10; i++) tracker.updateCraftMicroMotion(entity, mesh, 1.0 + i * 0.016, 0.016);
  assert.ok(mesh.userData.hull.rotation.x !== 0, 'hull flinched in roll');
  assert.ok(mesh.userData.hull.rotation.z !== 0, 'hull flinched in pitch');
  assert.ok(mesh.userData.hull.position.z > 0, 'hull received lateral impact displacement along the shot');
});

// The renderer rewrites the hull's base bank and pitch from the snapshot before every update.
function present(tracker, entity, mesh, t, dt, options) {
  const hull = mesh.userData.hull;
  hull.rotation.x = entity.bank || 0;
  hull.rotation.z = entity.pitch || 0;
  tracker.updateCraftMicroMotion(entity, mesh, t, dt, options);
  return hull;
}

function craft(over = {}) {
  return { id: 101, mass: 24, radius: 12, rot: 0, pos: { x: 0, z: 0 }, vel: { x: 60, z: 0 }, flags: {}, ...over };
}

test('throttle load: braking dips the nose, power squats the tail, and a held speed is level', () => {
  const fly = (accel) => {
    const tracker = createShipMicroMotionTracker();
    const mesh = createMockMesh();
    const entity = craft({ vel: { x: 100, z: 0 } });
    let t = 1;
    present(tracker, entity, mesh, t, 1 / 60);
    for (let i = 0; i < 18; i++) {
      entity.vel.x += accel / 60;
      present(tracker, entity, mesh, t += 1 / 60, 1 / 60);
    }
    const loaded = mesh.userData.hull.rotation.z;
    for (let i = 0; i < 150; i++) present(tracker, entity, mesh, t += 1 / 60, 1 / 60);
    return { loaded, held: tracker.peekRecord(entity.id).accelSurge };
  };
  const brake = fly(-160);
  const power = fly(160);
  assert.ok(brake.loaded < -0.02, `braking loads the nose: ${brake.loaded}`);
  assert.ok(power.loaded > 0.008, `power loads the tail: ${power.loaded}`);
  assert.equal(brake.held, 0, 'the load leaves once the speed holds');
  assert.equal(power.held, 0);
});

test('throttle load: swinging the nose at constant velocity is not braking', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = craft({ vel: { x: 100, z: 0 } });
  for (let i = 0; i < 30; i++) {
    entity.rot = i * 0.05;
    present(tracker, entity, mesh, 1 + i / 60, 1 / 60);
  }
  assert.equal(tracker.peekRecord(entity.id).accelSurge, 0);
});

test('an idle hull rests exactly and never bobs, including after a hit', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = craft({ vel: { x: 0, z: 0 } });
  let t = 5;
  present(tracker, entity, mesh, t, 1 / 60);
  tracker.onDamage({ targetId: entity.id, damage: 45, approach: { x: 0, z: 1 } });
  for (let i = 0; i < 360; i++) present(tracker, entity, mesh, t += 1 / 60, 1 / 60);
  for (let i = 0; i < 60; i++) {
    const hull = present(tracker, entity, mesh, t += 1 / 60, 1 / 60);
    for (const v of [hull.position.x, hull.position.y, hull.position.z, hull.rotation.x, hull.rotation.z]) {
      assert.ok(Math.abs(v) < 1e-12, `settled hull moved: ${v}`);
    }
  }
});

test('recoil and hit recovery read the same at 30, 60 and 144 Hz', () => {
  const at = (hz) => {
    const tracker = createShipMicroMotionTracker();
    const mesh = createMockMesh();
    const entity = craft();
    present(tracker, entity, mesh, 1, 1 / hz);
    tracker.onFire({ ownerId: entity.id, weaponId: 'wpn_railgun_m', hardpointIdx: 0 });
    tracker.onDamage({ targetId: entity.id, damage: 40, approach: { x: 0, z: 1 } });
    for (let i = 1; i <= hz / 6; i++) present(tracker, entity, mesh, 1 + i / hz, 1 / hz);
    const rec = tracker.peekRecord(entity.id);
    return [rec.recoilX, rec.recoilPitch, rec.flinchRoll, rec.flinchZ,
      mesh.userData.weapons[0].userData.barrelRecoilX];
  };
  const reference = at(60);
  for (const hz of [30, 144]) {
    at(hz).forEach((v, i) => assert.ok(Math.abs(v - reference[i]) < 1e-9, `${hz} Hz channel ${i}: ${v} vs ${reference[i]}`));
  }
});

test('hull weight stretches the settle and keeps the peak, with no swing past rest', () => {
  const kick = (mass) => {
    const tracker = createShipMicroMotionTracker();
    const mesh = createMockMesh();
    const entity = craft({ mass });
    present(tracker, entity, mesh, 1, 1 / 240);
    tracker.onFire({ ownerId: entity.id, weaponId: 'wpn_railgun_m', hardpointIdx: 0 });
    let peak = 0, peakAt = 0, worst = -Infinity;
    for (let i = 1; i < 480; i++) {
      present(tracker, entity, mesh, 1 + i / 240, 1 / 240);
      const x = tracker.peekRecord(entity.id).recoilX;
      if (x < peak) { peak = x; peakAt = i; }
      worst = Math.max(worst, x);
    }
    return { peak, peakAt, worst };
  };
  const light = kick(11);
  const heavy = kick(600);
  assert.ok(Math.abs(light.peak / heavy.peak - 1) < 0.02, 'weight does not change the authored peak');
  assert.ok(heavy.peakAt > light.peakAt * 2, `heavy loads slower: ${heavy.peakAt} vs ${light.peakAt}`);
  assert.ok(light.worst <= 0 && heavy.worst <= 0, 'neither swings past rest');
});

test('a hit pushes the hull along the shot in its own frame, whichever way it faces', () => {
  for (const rot of [0, Math.PI / 2, -2.1]) {
    const tracker = createShipMicroMotionTracker();
    const mesh = createMockMesh();
    const entity = craft({ rot });
    present(tracker, entity, mesh, 1, 1 / 60);
    // Shot travelling toward the ship's own starboard.
    tracker.onDamage({ targetId: entity.id, damage: 45,
      approach: { x: -Math.sin(rot), z: Math.cos(rot) } });
    // bc15703227: the push is the strike snap written into localPose (ship frame)
    // after the 50 ms hold, not the old flinchZ spring offset.
    for (let i = 1; i <= 8; i++) present(tracker, entity, mesh, 1 + i / 60, 1 / 60);
    const rec = tracker.peekRecord(entity.id);
    assert.ok(rec.localPose.z > 0.05, `pushed to starboard at rot ${rot}: ${rec.localPose.z}`);
    assert.ok(Math.abs(rec.localPose.x) < rec.localPose.z * 0.01, 'no false fore-aft push');
    assert.ok(rec.flinchRoll > 0, 'and it leans with the push');
  }
});

test('a shot through the real damage router leans the drawn hull with the push', () => {
  const tracker = createShipMicroMotionTracker();
  const bus = createBus();
  const ship = (id, team) => craft({ id, team, type: 'ship', alive: true, rot: -2.1,
    hull: 400, hullMax: 400, shield: 0, shieldMax: 0, armorHp: 0, armorMax: 0 });
  const target = ship(3, 2);
  const state = { tick: 1, playerId: 1, combat: { traces: [] },
    entities: new Map([[1, ship(1, 0)], [2, ship(2, 1)], [3, target]]),
    settings: { gameplay: { difficulty: 'veteran' } } };
  const route = createDamageRouter({ state, catalog: createCombatCatalog(), bus, helpers: {} },
    { schedule: () => {} });
  tracker.bindEvents(bus);
  try {
    const mesh = createMockMesh();
    present(tracker, target, mesh, 1, 1 / 60);
    // World direction that runs toward the target's own starboard.
    const approach = { x: -Math.sin(target.rot), z: Math.cos(target.rot) };
    route({ attackerId: 2, targetId: 3,
      origin: { kind: 'weapon', id: 'wpn_pulse_laser_s', weaponId: 'wpn_pulse_laser_s' },
      packet: scalarHitToDamagePacket({ damage: 40, damageType: 'kinetic', pos: { x: 0, z: 0 },
        approach, normal: { x: -approach.x, z: -approach.z } }) });
    // bc15703227: the routed hit lands as the strike snap in localPose after the hold.
    let hull;
    for (let i = 1; i <= 8; i++) hull = present(tracker, target, mesh, 1 + i / 60, 1 / 60);
    const rec = tracker.peekRecord(target.id);
    assert.ok(rec.localPose.z > 0.02, `the live payload pushes to starboard: ${rec.localPose.z}`);
    assert.ok(Math.abs(rec.localPose.x) < rec.localPose.z * 0.01, 'with no false fore-aft push');
    assert.ok(hull.rotation.x > 0, 'and the drawn hull leans that way');
    assert.deepEqual([target.pos.x, target.pos.z, target.rot], [0, 0, -2.1], 'the body itself is untouched');
  } finally { tracker.unbindEvents(); }
});

test('a stack of heavy hits and shots stays inside the hull envelope', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = craft();
  let t = 1;
  present(tracker, entity, mesh, t, 1 / 60);
  for (let i = 0; i < 40; i++) {
    tracker.onFire({ ownerId: entity.id, weaponId: 'wpn_torpedo_l', hardpointIdx: 0 });
    tracker.onDamage({ targetId: entity.id, damage: 500, approach: { x: 0.6, z: 0.8 } });
    const hull = present(tracker, entity, mesh, t += 1 / 60, 1 / 60);
    // bc15703227 envelope: one heavy strike snap is 2*radius*0.30 hull-lengths; a stack
    // coalesces into that single snap instead of summing old-spring offsets.
    assert.ok(Math.hypot(hull.position.x, hull.position.z) < 2 * 12 * 0.30 + 0.1);
    assert.ok(Math.abs(hull.rotation.x) < 0.32 && Math.abs(hull.rotation.z) < 0.22);
  }
});

// The same ship flown twice along one turning path, struck and unstruck. What differs is what the hits drew.
function underFire({ weaponId = 'wpn_autocannon_s', damage = 8, way = -1, side = 0, every = 10,
  you = true, turning = true, over = {}, options = {}, frames = 120 } = {}) {
  const twin = () => ({ tracker: createShipMicroMotionTracker(), mesh: createMockMesh(),
    entity: craft({ type: 'ship', isPlayer: you, radius: 14, mass: 35, hull: 100, hullMax: 100, ...over }) });
  const hit = twin(), clean = twin();
  const out = [];
  for (let i = 0; i <= 60 + frames; i++) {
    const strike = i >= 60 && (every ? (i - 60) % every === 0 : i === 60);
    const poses = [hit, clean].map((ship) => {
      const e = ship.entity;
      if (turning) e.rot = Math.sin(i / 40) * 1.2;
      const c = Math.cos(e.rot), s = Math.sin(e.rot);
      e.vel = { x: 200 * c, z: 200 * s };
      e.pos = { x: e.pos.x + e.vel.x / 60, z: e.pos.z + e.vel.z / 60 };
      if (strike && ship === hit) {
        const x = way * c - side * s, z = way * s + side * c;
        ship.tracker.onDamage({ targetId: e.id, weaponId, hullDamage: damage, applied: damage,
          origin: { kind: 'weapon' }, approach: { x, z },
          pos: { x: e.pos.x - x * e.radius, z: e.pos.z - z * e.radius } });
      }
      const h = present(ship.tracker, e, ship.mesh, 1 + i / 60, 1 / 60, { playerId: you ? e.id : 999, ...options });
      return [h.position.x, h.position.z, h.rotation.x, h.rotation.y, h.rotation.z];
    });
    if (i >= 60) out.push(poses[0].map((v, n) => v - poses[1][n]));
  }
  return { out,
    shift: Math.max(...out.map(p => Math.hypot(p[0], p[1]))),
    turn: Math.max(...out.map(p => Math.abs(p[3]))) * 180 / Math.PI,
    rock: Math.max(...out.map(p => Math.hypot(p[2], p[4]))) * 180 / Math.PI };
}

test('your own ship is drawn where it flies through any fire, and only rocks', () => {
  for (const [label, o] of Object.entries({
    'light gun ahead': { weaponId: 'wpn_flak_turret_s', damage: 4 },
    'six a second ahead': {},
    'one hit': { every: 0 },
    'from the side': { way: 0, side: 1 },
    'heavy gun, quartering': { weaponId: 'wpn_autocannon_m', damage: 46, way: 0.6, side: 0.8 },
    'torpedo': { weaponId: 'wpn_torpedo_l', damage: 320 },
    'a crowd firing': { every: 3, way: 0.6, side: 0.8 },
    'hull failing': { over: { hull: 30 } },
    'hull failing on a big ship': { over: { hull: 30, radius: 22, mass: 53 } },
    'third person': { options: { chase: true } },
  })) {
    const { shift, turn, rock } = underFire(o);
    assert.ok(shift < 0.5, `${label}: drawn ${shift.toFixed(2)} units off its true place`);
    assert.ok(turn < 1, `${label}: nose ${turn.toFixed(2)} degrees off`);
    assert.ok(rock >= 0.5 && rock <= 3, `${label}: rocked ${rock.toFixed(2)} degrees`);
  }
});

test('an enemy still stops dead under a hit, jumps along the shot and eases back', () => {
  const { out } = underFire({ you: false, every: 0, way: 0, side: 1, turning: false });
  const back = out.map(p => p[0]), along = out.map(p => p[1]);
  // 200 units a second is 3.33 a picture, and the hold trails by half a radius at most.
  assert.ok(Math.abs(back[1] + 200 / 60) < 0.05 && Math.abs(back[2] + 400 / 60) < 0.05, `held in place: ${back.slice(0, 4)}`);
  assert.ok(Math.abs(back[3] + 7) < 0.05, `no further back than half a radius: ${back[3]}`);
  assert.ok(Math.abs(Math.max(...along) - 4.2) < 0.3, `thrown .15 of its length along the shot: ${Math.max(...along)}`);
  assert.ok(Math.abs(back[12]) < 0.2 && Math.abs(along[12]) < 0.2, `home again by .2 s: ${back[12]}, ${along[12]}`);
});

test('the blow that kills you still holds your ship under the death beat, then lets go', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = craft({ type: 'ship', isPlayer: true, vel: { x: 200, z: 0 } });
  const frame = (i) => {
    entity.pos.x = 200 * i / 60;
    return present(tracker, entity, mesh, 1 + i / 60, 1 / 60).position.x;
  };
  frame(0);
  tracker.onDamage({ targetId: entity.id, damage: 20, approach: { x: 0, z: 1 }, before: { hull: 5 }, after: { hull: 0 } });
  frame(1);
  assert.ok(Math.abs(frame(2) + 200 / 60) < 0.1, 'the drawn hull stays where it was struck');
  const { strike } = tracker.peekRecord(entity.id);
  assert.ok(strike.active && strike.lethal, 'the death beat can still read the blow');
  for (let i = 3; i <= 8; i++) frame(i);
  assert.equal(strike.active, false);
  assert.ok(Math.abs(frame(9)) < 0.5, 'and the hold ends');
});

test('a parked pilot hit once comes back to exact rest', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = craft({ type: 'ship', isPlayer: true, vel: { x: 0, z: 0 } });
  let t = 1;
  present(tracker, entity, mesh, t, 1 / 60);
  tracker.onDamage({ targetId: entity.id, damage: 20, approach: { x: 0, z: 1 } });
  for (let i = 0; i < 300; i++) present(tracker, entity, mesh, t += 1 / 60, 1 / 60);
  const { position, rotation } = mesh.userData.hull;
  assert.deepEqual([position.x, position.y, position.z, rotation.x, rotation.z], [0, 0, 0, 0, 0]);
});

test('teleport, rewound clock and respawn drop old impulses; ordinary flight does not', () => {
  const struck = () => {
    const tracker = createShipMicroMotionTracker();
    const mesh = createMockMesh();
    const entity = craft({ isPlayer: true });
    present(tracker, entity, mesh, 1, 1 / 60);
    tracker.onFire({ ownerId: entity.id, weaponId: 'wpn_railgun_m', hardpointIdx: 0 });
    tracker.onDamage({ targetId: entity.id, damage: 60, approach: { x: 0, z: 1 } });
    present(tracker, entity, mesh, 1 + 1 / 60, 1 / 60);
    return { tracker, mesh, entity };
  };
  const check = (label, act, t, kept) => {
    const o = struck();
    act(o);
    present(o.tracker, o.entity, o.mesh, t, 1 / 60);
    const rec = o.tracker.peekRecord(o.entity.id);
    const barrel = o.mesh.userData.weapons[0].userData.barrel;
    if (kept) {
      assert.ok(rec.recoilX < 0 && rec.flinchRoll > 0, label);
      return;
    }
    assert.equal(Math.abs(rec.recoilX), 0, label);
    assert.equal(Math.abs(rec.flinchRoll), 0, label);
    assert.equal(barrel.position.x, 0.5, `${label}: barrel home`);
  };
  const next = 1 + 2 / 60;
  check('teleport', (o) => { o.entity.pos.x += 900; }, next, false);
  check('rewound clock', () => {}, 0.2, false);
  check('respawn', (o) => o.tracker.onPlayerRespawn(), next, false);
  check('ordinary travel', (o) => { o.entity.pos.x += 1; }, next, true);
});

test('the player gives one hit one response: an admitted shove owns the roll', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = craft({ isPlayer: true, presentation: {} });
  let t = 1;
  present(tracker, entity, mesh, t, 1 / 60);
  tracker.onDamage({ targetId: entity.id, damage: 60, approach: { x: 0, z: 1 } });
  present(tracker, entity, mesh, t += 1 / 60, 1 / 60);
  entity.presentation.externalShove = {};
  entity.bank = 0.2;
  for (let i = 0; i < 12; i++) present(tracker, entity, mesh, t += 1 / 60, 1 / 60);
  assert.ok(Math.abs(mesh.userData.hull.rotation.x - 0.2) < 0.01,
    `only the shove roll is drawn: ${mesh.userData.hull.rotation.x}`);
});

test('reduced motion drops the strike snap and nothing swings back', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = craft();
  let t = 1;
  present(tracker, entity, mesh, t, 1 / 60, { motionReduce: true });
  tracker.onDamage({ targetId: entity.id, damage: 60, weaponId: 'wpn_concussion_cannon_m',
    approach: { x: 0, z: 1 }, origin: { kind: 'weapon' } });
  // bc15703227: reduced motion zeroes the strike snap translation outright
  // (applyStrike `reduced ? 0`); the hit still reads as a one-way roll, no rebound.
  let peakRoll = 0;
  for (let i = 0; i < 90; i++) {
    const hull = present(tracker, entity, mesh, t += 1 / 60, 1 / 60, { motionReduce: true });
    peakRoll = Math.max(peakRoll, hull.rotation.x);
    assert.equal(hull.position.z, 0, `no translational snap under reduced motion on frame ${i}`);
    assert.ok(hull.rotation.x >= -1e-9, `no rebound on frame ${i}`);
  }
  assert.ok(peakRoll > 0.02, `hit still reads as a one-way roll: ${peakRoll}`);
});

test('ship micro-motion: mining drill bit rotates during active extraction', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const miner = { id: 7, vel: { x: 0, z: 0 }, flags: {}, data: { miningBeamActive: true } };

  tracker.updateCraftMicroMotion(miner, mesh, 10.0, 0.016, { playerMiningActive: true, playerId: 7 });
  assert.ok(mesh.userData.drill.userData.drillBit.rotation.x > 0.4, 'drill bit spun during mining');
});

function createScaledHullMesh() {
  const scale = {
    x: 1,
    y: 1,
    z: 1,
    set(x, y, z) { this.x = x; this.y = y; this.z = z; },
  };
  return {
    userData: {
      hull: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale,
      },
    },
  };
}

function ship(id, mass, x, z, rot = 0) {
  return {
    id,
    mass,
    pos: { x, z },
    rot,
    radius: 12,
    vel: { x: 0, z: 0 },
    flags: {},
  };
}

test('line haul: a taut tether stretches both hulls toward the line, and letting go snaps them back', () => {
  const ahead = lineHaulPose(1, 1, 1, 0);
  assert.ok(ahead.x > 1.1, 'full haul elongates along the line');
  assert.ok(ahead.y < 1, 'the cross-section pinches');
  const aside = lineHaulPose(0, 1, 0, 1);
  assert.ok(aside.bank > 0.05, 'a line off the bow banks the hull');
  assert.ok(aside.yaw > 0.02, 'the nose yaws toward the line');

  const tracker = createShipMicroMotionTracker();
  const playerMesh = createScaledHullMesh();
  const targetMesh = createScaledHullMesh();
  const player = ship(1, 280, 0, 0, 0);
  const target = ship(2, 260, 80, 0, Math.PI);
  const entities = new Map([[1, player], [2, target]]);
  const options = {
    playerId: 1,
    tetherActive: true,
    tetherTargetId: 2,
    tetherLoad: 0.9,
    tetherPhase: 'loaded',
    entities,
  };
  let playerPeak = 1;
  let targetPeak = 1;
  for (let i = 0; i < 28; i++) {
    const t = 2 + i * 0.016;
    tracker.updateCraftMicroMotion(player, playerMesh, t, 0.016, options);
    tracker.updateCraftMicroMotion(target, targetMesh, t, 0.016, options);
    playerPeak = Math.max(playerPeak, playerMesh.userData.hull.scale.x);
    targetPeak = Math.max(targetPeak, targetMesh.userData.hull.scale.x);
  }
  assert.ok(playerPeak > 1.07, `player hull hauls: ${playerPeak}`);
  assert.ok(targetPeak > 1.07, `towed hull hauls back: ${targetPeak}`);

  const sideMesh = createScaledHullMesh();
  const sideTracker = createShipMicroMotionTracker();
  const sidePlayer = ship(11, 400, 0, 0, 0);
  const sideTarget = ship(12, 400, 0, 90, 0);
  const sideOptions = {
    playerId: 11,
    tetherActive: true,
    tetherTargetId: 12,
    tetherLoad: 0.85,
    tetherPhase: 'loaded',
    entities: new Map([[11, sidePlayer], [12, sideTarget]]),
  };
  const pilotMesh = createScaledHullMesh();
  for (let i = 0; i < 28; i++) {
    sideTracker.updateCraftMicroMotion(sideTarget, sideMesh, 3 + i * 0.016, 0.016, sideOptions);
    sideTracker.updateCraftMicroMotion(sidePlayer, pilotMesh, 3 + i * 0.016, 0.016, sideOptions);
  }
  assert.ok(sideMesh.userData.hull.rotation.x < -0.015, 'a line to port banks the towed hull that way');
  assert.equal(pilotMesh.userData.hull.rotation.x, 0, 'your own ship leans by what pulls it (hullLean.js), not by the line');

  options.tetherActive = false;
  options.tetherLoad = 0;
  options.tetherPhase = 'slack';
  tracker.onTetherLetGo({ targetId: 2 });
  for (let i = 0; i < 10; i++) {
    const t = 4 + i * 0.016;
    tracker.updateCraftMicroMotion(player, playerMesh, t, 0.016, options);
    tracker.updateCraftMicroMotion(target, targetMesh, t, 0.016, options);
  }
  assert.ok(playerMesh.userData.hull.scale.x < playerPeak - 0.04,
    `release collapses the haul: ${playerMesh.userData.hull.scale.x} from ${playerPeak}`);
  assert.ok(tracker.getRecord(1).lineRelease > 0, 'the release collapse is keyed on both ends');
  assert.ok(tracker.getRecord(2).lineRelease > 0, 'the other end releases too');
});

test('ship micro-motion: reduced motion suppresses high-frequency shudder', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = { id: 99, vel: { x: 120, z: 0 }, flags: { boosting: true } };

  tracker.updateCraftMicroMotion(entity, mesh, 20.0, 0.016, { motionReduce: true });
  assert.equal(mesh.userData.hull.position.y, 0, 'reduced motion zeroes out idle heave and boost jitter Y');
  assert.equal(mesh.userData.hull.position.z, 0, 'reduced motion zeroes out lateral shudder Z');
});

test('ship micro-motion: engine-bell heat-skin clone preserves shader hooks (no cold program link)', () => {
  // captureBellHeatSkin clones the bell material on the ship's first presented frame.
  // Material.clone() drops own-property onBeforeCompile/customProgramCacheKey — without the
  // restore the clone keys a fresh program and links it inside the bloom pass (the measured
  // LOD0_engine_fan_Mechanical / LOD0_static_EngineCeramic GPU bricks). The thermal channel
  // only moves emissive uniforms, so the clone must share the source's already-linked program.
  const tracker = createShipMicroMotionTracker();
  let cloneCalls = 0;
  class CountedMaterial extends MeshStandardMaterial {
    clone() { cloneCalls += 1; return super.clone(); }
  }
  const src = new CountedMaterial({ name: 'SF_Shared_mechanical_dark' });
  src.onBeforeCompile = function authoredHook(shader) {
    shader.uniforms.uIllustratedPigment = { value: 1 };
  };
  src.customProgramCacheKey = () => 'spaceface-authored-heat-skin-key';
  const bellNode = {
    name: 'LOD0_engine_fan_Mechanical',
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    material: src,
    children: [],
  };
  const hull = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    children: [bellNode],
  };
  // mesh.children reaches hull too — the scan roots are [hull, mesh]; without the visited
  // set every node under hull registers twice and the second entry clones the first clone
  // (baking the hot tint into its restore base instead of the authored emissive).
  const mesh = { userData: { hull, weapons: [] }, children: [hull] };
  const entity = { id: 7, mass: 280, pos: { x: 0, z: 0 }, rot: 0, radius: 12, vel: { x: 60, z: 0 }, flags: { boosting: true } };

  tracker.updateCraftMicroMotion(entity, mesh, 1.0, 0.016);

  assert.notEqual(bellNode.material, src, 'heat skin swapped to a per-ship clone');
  assert.equal(
    bellNode.material.onBeforeCompile,
    src.onBeforeCompile,
    'clone must reuse the authored shader hook so the program key matches the warmed variant',
  );
  assert.equal(
    bellNode.material.customProgramCacheKey,
    src.customProgramCacheKey,
    'clone must reuse the authored cache key so the presented draw resolves the already-linked program',
  );
  assert.equal(bellNode.material.customProgramCacheKey(), 'spaceface-authored-heat-skin-key');
  // One capture per mesh identity: the scan roots [hull, mesh] both reach the bell — without
  // the visited set a second entry clones the first clone (detached C1 written every frame,
  // C2's restore base baked warm).
  assert.equal(cloneCalls, 1, 'heat skin captured exactly once per node');
});

test('ship micro-motion: heat-skin recapture on authored-root repoint clones the new source', () => {
  // scanMountPivots reruns when the entity's mesh/hull identity changes (authored upgrade
  // swaps the root). The stale-heatSrc defect cloned the OLD node's material onto the new
  // bell — a detached instance that re-links its program in a presented pass. The entry
  // must release heatSrc with heatMats so recapture reads the live node's material.
  const tracker = createShipMicroMotionTracker();
  const src1 = new MeshStandardMaterial({ name: 'SF_Shared_mech_a' });
  src1.onBeforeCompile = function hookA() {};
  src1.customProgramCacheKey = () => 'src1-key';
  const src2 = new MeshStandardMaterial({ name: 'SF_Shared_mech_b' });
  src2.onBeforeCompile = function hookB() {};
  src2.customProgramCacheKey = () => 'src2-key';
  src2.userData = { authoredHeatSkin: 'source-b' };
  const mkBell = (material) => ({
    name: 'LOD0_engine_fan_Mechanical',
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    material,
    children: [],
  });
  const mkHull = (bell) => ({
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    children: [bell],
  });
  const bell1 = mkBell(src1);
  const hull1 = mkHull(bell1);
  const mesh1 = { userData: { hull: hull1, weapons: [] }, children: [hull1] };
  const bell2 = mkBell(src2);
  const hull2 = mkHull(bell2);
  const mesh2 = { userData: { hull: hull2, weapons: [] }, children: [hull2] };
  const entity = { id: 8, mass: 280, pos: { x: 0, z: 0 }, rot: 0, radius: 12, vel: { x: 60, z: 0 }, flags: { boosting: true } };

  tracker.updateCraftMicroMotion(entity, mesh1, 1.0, 0.016);
  assert.notEqual(bell1.material, src1, 'first capture installed a clone');
  tracker.updateCraftMicroMotion(entity, mesh2, 1.016, 0.016);

  assert.equal(bell1.material, src1, 'returning a hull to its pool restores the authored bell');
  assert.notEqual(bell2.material, src2, 'repointed bell captured a clone');
  assert.equal(
    bell2.material.customProgramCacheKey(),
    'src2-key',
    'the repointed clone must come from the new node material, not the stale heatSrc of the old tree',
  );
  assert.deepEqual(bell2.material.userData, src2.userData,
    'the repointed clone retains the new authored source metadata');
  assert.equal(bell2.material.onBeforeCompile, src2.onBeforeCompile, 'shader hook preserved on repoint clone');
  tracker.releaseMesh(mesh1);
  assert.notEqual(bell2.material, src2, 'retiring the old mesh leaves the current bell live');
  tracker.unbindEvents();
  assert.equal(bell2.material, src2, 'teardown restores the last bell too');
});

test('ship micro-motion: authored-root repoint drops stale RCS nozzle references', () => {
  const tracker = createShipMicroMotionTracker();
  const oldNozzle = { name: 'LOD0_RCS_Nozzle_Port', scale: { x: 1, y: 1, z: 1 }, children: [] };
  const mkHull = (children = []) => ({
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    children,
  });
  const hull1 = mkHull([oldNozzle]);
  const mesh1 = { userData: { hull: hull1, weapons: [] }, children: [hull1] };
  const hull2 = mkHull();
  const mesh2 = { userData: { hull: hull2, weapons: [] }, children: [hull2] };
  const entity = { id: 81, mass: 280, pos: { x: 0, z: 0 }, rot: 0, radius: 12,
    vel: { x: 60, z: 0 }, flags: { boosting: true } };

  tracker.updateCraftMicroMotion(entity, mesh1, 1.0, 0.016);
  const rec = tracker.peekRecord(entity.id);
  assert.equal(rec.rcsNozzleCount, 1);
  assert.equal(rec.rcsNozzles[0].node, oldNozzle);

  tracker.updateCraftMicroMotion(entity, mesh2, 1.016, 0.016);
  assert.equal(rec.rcsNozzleCount, 0);
  assert.equal(rec.rcsNozzles[0].node, null, 'retired nozzle is no longer retained by the live record');
});

test('ship micro-motion: new game discards deferred player intent from the prior run', () => {
  const tracker = createShipMicroMotionTracker();
  const listeners = new Map();
  const bus = {
    on(name, handler) {
      const rows = listeners.get(name) || new Set();
      rows.add(handler); listeners.set(name, rows);
      return () => rows.delete(handler);
    },
    emit(name, payload = {}) {
      for (const handler of listeners.get(name) || []) handler(payload);
    },
  };
  tracker.bindEvents(bus);
  try {
    bus.emit('dock:docked'); // event has no player id, so presentation queues the clonk
    bus.emit('game:newGame');
    const mesh = createMockMesh();
    tracker.updateCraftMicroMotion({ id: 82, isPlayer: true, vel: { x: 0, z: 0 }, flags: {} }, mesh, 1, 0.016);
    assert.equal(mesh.userData.hull.position.x, 0, 'the new hull does not inherit the old run’s clamp kick');
  } finally { tracker.unbindEvents(); }
});

test('ship micro-motion: a burst of contact squashes delivers each emission intact to the deferred presentation listener', () => {
  // Production ordering: the frame loop claims the presentation drain, so the tracker's own
  // physics:impact tail and feel's ship:contactSquash classification both run deferred. Two
  // contacts in one burst refill the shared mutable emission payload before the FIRST squash
  // listener runs — without the emit-time snapshot (the bus's pooled-payload contract) every
  // queued tail would read the last emission's entity, severity, normal and contact point.
  const tracker = createShipMicroMotionTracker();
  const bus = createBus();
  tracker.bindEvents(bus);
  try {
    bus.claimPresentationDrain();
    const seen = [];
    bus.on('ship:contactSquash', (p) => {
      seen.push({
        raw: p,
        entityId: p.entityId,
        dv: p.dv,
        mass: p.mass,
        nx: p.normal && p.normal.x,
        nz: p.normal && p.normal.z,
        px: p.pos && p.pos.x,
        pz: p.pos && p.pos.z,
      });
    }, { presentation: true });

    bus.emit('physics:impact', {
      aId: 1, bId: 2, dp: 8000, impulse: 8000,
      normal: { x: 0.6, z: 0.8 }, pos: { x: 5, z: 5 },
    });
    bus.emit('physics:impact', {
      aId: 3, bId: 4, dp: 4000, impulse: 4000,
      normal: { x: -0.8, z: 0.6 }, pos: { x: 9, z: 9 },
    });

    // Drain exactly the two impact tails: all four squash emissions have now refilled the
    // pooled payload, and not one squash delivery has run yet — the overwrite window.
    bus.drainPresentationTail(2);
    assert.equal(seen.length, 0, 'every squash emission queues behind the burst that caused it');

    bus.drainPresentationTail(Number.MAX_SAFE_INTEGER);
    assert.equal(seen.length, 4, 'each hull of each contact squashes once');
    assert.deepEqual(
      seen.map((s) => [s.entityId, s.dv, s.nx, s.nz, s.px, s.pz]),
      [
        [1, 20, -0.6, -0.8, 5, 5],
        [2, 20, 0.6, 0.8, 5, 5],
        [3, 10, 0.8, -0.6, 9, 9],
        [4, 10, -0.8, 0.6, 9, 9],
      ],
      'each deferred delivery carries the values its own emission wrote, not the burst’s last',
    );
    assert.ok(seen.every((s) => s.mass === 400), 'the struck hull mass rides each receipt');
    const distinctPayloads = new Set(seen.map((s) => s.raw));
    assert.equal(distinctPayloads.size, 4,
      'no two deliveries share the one mutable emission record');
  } finally {
    tracker.unbindEvents();
  }
});

test('a wreck presented before the kill clock catches up stays on screen until the delayed receipt', () => {
  for (const split of [false, true]) for (const reducedMotion of [false, true]) {
    const tracker = createShipMicroMotionTracker();
    const dt = 1 / 60, killedAt = 10;
    const data = { parentType: 'ship', killedAt, aftermath: { victimId: 7 } };
    if (split) Object.assign(data, { fracturePiece: 'remainder', fractureVisual: { sourceId: 7, sourceGeneration: 1 } });
    const wreck = { id: 8, occupantGeneration: 1, type: 'wreck', alive: true, data, pos: { x: 1, z: 2 } };
    const root = new Group();
    root.add(new Mesh(new BoxGeometry()));
    root.userData.authoredAssetState = 'authored';
    root.userData.freeAttitude = true;
    root.rotation.set(0.17, 0.8, -0.24);
    const solved = root.quaternion.clone();
    const picture = (age, submitted = true) => {
      applyEntityMeshVisibility(root, submitted);
      if (submitted) tracker.updateDeathSpiral(wreck, root, killedAt + age, dt, { reducedMotion });
      assert.ok(root.quaternion.equals(solved), 'the free-body pose remains physical');
      return root.visible;
    };
    assert.equal(picture(-dt), true);
    assert.equal(picture(0), true, 'no copy has taken over the silhouette');
    assert.equal(picture(dt, false), false, 'ordinary offscreen culling still applies');
    assert.equal(picture(2 * dt), true, 're-enter during the nominal hold');
    tracker.noteKillStill(7, killedAt, killedAt + 3 * dt); // the victim left before the receipt
    assert.equal(picture(3 * dt), true);
    assert.equal(picture(KILL_HOLD_S + dt), true);

    // A new occupant has no previous picture. A pending body is not evidence of one.
    wreck.occupantGeneration++;
    data.killedAt = killedAt + 1;
    root.userData.authoredAssetState = 'awaiting-authored-admission';
    root.children[0].visible = false;
    picture(1 - dt);
    root.userData.authoredAssetState = 'authored';
    root.children[0].visible = true;
    assert.equal(picture(1), false, 'preserve the first-picture hold');
    tracker.noteKillStill(7, data.killedAt, data.killedAt + KILL_HOLD_S + dt);
    assert.equal(picture(1 + KILL_HOLD_S), false, 'a late intact copy owns its full hold');
    assert.equal(picture(1 + KILL_HOLD_S + 2 * dt), true);
  }
});

test('ship micro-motion: zero world dt does not advance recoil or death spiral springs', () => {
  const tracker = createShipMicroMotionTracker();
  const mesh = createMockMesh();
  const entity = { id: 42, vel: { x: 50, z: 0 }, flags: {} };
  tracker.updateCraftMicroMotion(entity, mesh, 1.0, 0.016);
  tracker.onFire({ ownerId: 42, weaponId: 'railgun_heavy', hardpointIdx: 0 });
  tracker.updateCraftMicroMotion(entity, mesh, 1.016, 0.016);
  const rec = tracker.peekRecord(42);
  const recoilX = rec.recoilX;
  const recoilVelX = rec.recoilVelX;
  const hullX = mesh.userData.hull.position.x;
  tracker.updateCraftMicroMotion(entity, mesh, 1.016, 0);
  tracker.updateCraftMicroMotion(entity, mesh, 1.016, 0);
  assert.equal(rec.recoilX, recoilX, 'recoil spring does not integrate while the world is held');
  assert.equal(rec.recoilVelX, recoilVelX, 'recoil velocity does not integrate while the world is held');
  assert.equal(mesh.userData.hull.position.x, hullX, 'hull offset is frozen');

  const wreckMesh = {
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    userData: {},
    children: [],
  };
  const wreck = { id: 77, type: 'wreck', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {} };
  tracker.updateDeathSpiral(wreck, wreckMesh, 2.0, 0.016);
  const wreckRec = tracker.peekRecord(77);
  const spiralT0 = wreckRec.spiralT0;
  const yaw = wreckMesh.rotation.y;
  tracker.updateDeathSpiral(wreck, wreckMesh, 2.0, 0);
  assert.equal(wreckRec.spiralT0, spiralT0, 'death spiral clock does not advance while the world is held');
  assert.equal(wreckMesh.rotation.y, yaw, 'death spiral pose is frozen');
});

test('a hull turns toward the anchor as the Rope bites, eases back, and your own leans instead', () => {
  const bus = createBus();
  const tracker = createShipMicroMotionTracker();
  tracker.bindEvents(bus);
  const foe = { id: 5, type: 'ship', mass: 14, radius: 6, rot: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {} };
  const mesh = createMockMesh();
  const show = (t, options = {}) => {
    mesh.userData.hull.rotation.x = mesh.userData.hull.rotation.z = 0;
    tracker.updateCraftMicroMotion(foe, mesh, t, 0.016, options);
    return mesh.userData.hull.rotation;
  };
  show(1);
  bus.emit('tether:attached', { actorId: 5, targetId: 9, sourceX: 0, sourceZ: 0, targetX: 0, targetZ: 40 });
  assert.ok(show(1.07).y < -0.08, `nose swings toward the anchor: ${mesh.userData.hull.rotation.y}`);
  assert.ok(Math.abs(show(1.9).y) < 0.001, 'and comes back');
  show(2, { playerId: 5 });
  bus.emit('tether:attached', { actorId: 5, targetId: 9, sourceX: 0, sourceZ: 0, targetX: 0, targetZ: 40 });
  const mine = show(2.07, { playerId: 5 });
  assert.equal(Math.abs(mine.y), 0, 'your nose stays on the pointer');
  assert.ok(mine.x > 0.08, `your hull leans into the bite: ${mine.x}`);
});

test('a live ship on your line fights it, and goes still when let go', () => {
  const bus = createBus();
  const puffs = [];
  bus.on('ship:rcsPulse', (p) => puffs.push({ dirX: p.dirX }));
  const tracker = createShipMicroMotionTracker();
  tracker.bindEvents(bus);
  const you = { id: 1, type: 'ship', isPlayer: true, mass: 20, radius: 6, rot: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {} };
  const foe = { id: 5, type: 'ship', mass: 14, radius: 6, rot: 0, pos: { x: 40, z: 0 }, vel: { x: 0, z: 0 }, flags: {} };
  const yours = createMockMesh(), theirs = createMockMesh();
  const yaws = (from, options) => {
    const out = [];
    for (let i = 0; i < 12; i++) {
      theirs.userData.hull.rotation.x = theirs.userData.hull.rotation.z = 0;
      tracker.updateCraftMicroMotion(you, yours, from + i / 30, 1 / 30, { playerId: 1, ...options });
      tracker.updateCraftMicroMotion(foe, theirs, from + i / 30, 1 / 30, { playerId: 1, ...options });
      out.push(theirs.userData.hull.rotation.y);
    }
    return Math.max(...out) - Math.min(...out);
  };
  assert.ok(yaws(1, { orbit: [{ id: 5 }] }) > 0.2, 'held in a telekinesis orbit it wrenches');
  assert.ok(puffs.length >= 2 && puffs.every((p) => p.dirX <= 0), 'its thrusters fire at you, to push it away');
  assert.ok(yaws(3, {}) < 0.001, 'let go, it flies straight');
  bus.emit('massSeed:staked', { targetId: 5 });
  assert.ok(yaws(5, {}) > 0.2, 'staked by a mass seed it wrenches');
  bus.emit('massSeed:stakeReleased', { targetId: 5 });
  assert.ok(yaws(7, {}) < 0.001);
});
