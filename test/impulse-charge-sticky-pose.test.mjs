import test from 'node:test';
import assert from 'node:assert/strict';

import {
  impulseCharges,
  chargeThrowPlan,
  resolveImpulseChargeCapacity,
} from '../src/systems/impulseCharges.js';
import { makeEntity } from '../src/core/entity.js';
import { shouldSyncPhysicsBodyEntity } from '../src/core/physicsAuthority.js';
import { chargeLoad } from '../src/systems/powerVerbs.js';
import {
  buildStepSpatialQuery,
  hasStepSpatialQuery,
  syncStepSpatialQuery,
} from '../src/core/spatialQuery.js';
import { IMPULSE_CHARGES } from '../src/data/impulseCharges.js';
import { chargeTargetHeight } from '../src/data/impulseChargeReadModel.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { powerPreviewPlan } from '../src/data/powerPreview.js';

function entity(id, type, x, z, rot = 0) {
  return {
    id, type, alive: true, rot, prevRot: rot,
    pos: { x, z }, prevPos: { x, z }, vel: { x: 0, z: 0 },
    radius: type === 'charge' ? 1.2 : 6,
  };
}

test('the plate keeps its launch speed aiming down at zero, while wake drops stay level', () => {
  const pilot = entity(1, 'ship', 0, 0);
  const state = { input: { aimWorld: { x: 40, z: 0 }, actions: {} }, player: {} };
  const flat = chargeThrowPlan(state, pilot);
  assert.deepEqual(flat.pos, { x: 6, z: 0 });
  assert.deepEqual(flat.vel, { x: flat.throwSpeed, z: 0 });
  pilot._chaseFlight = true;
  pilot.pos.y = 30; pilot.vel.y = 7; pilot.pitch = 0.2;
  state.input.aimWorld.y = 0;
  const { pos, vel, throwSpeed } = chargeThrowPlan(state, pilot);
  const plate = makeEntity({ type: 'charge', pos, vel });
  assert.ok(Math.abs(plate.pos.y - 26.4) < 1e-6);
  assert.equal(plate.prevPos.y, plate.pos.y);
  assert.ok(Math.abs(plate.vel.y - (7 - throwSpeed * 0.6)) < 1e-6);
  assert.ok(Math.abs(Math.hypot(plate.vel.x, plate.vel.y - 7) - throwSpeed) < 1e-6);
  state.input.actions.brake = true;
  const fittings = ['mod_repulsion_trap_s'];
  state.player.ownedShips = [{ fittings }];
  const trap = chargeThrowPlan(state, pilot);
  assert.equal(trap.pos.y, 30);
  assert.equal(trap.vel.y, 0);
  fittings[0] = 'mod_charge_vector_rack';
  state.player.researchedNodes = ['tech_impulse_ballistics'];
  const aft = chargeThrowPlan(state, pilot);
  assert.equal(aft.pos.y, 30);
  assert.equal(aft.vel.y, 7);
});

test('a throw leads a falling floor wreck only when aimed at it, and stops leading on landing', () => {
  const pilot = entity(1, 'ship', 0, 0);
  const body = entity(2, 'wreck', 170, 0);
  body.quat = { x: 0, y: 0, z: 0, w: 1 };
  body.radius = 9;
  body.physicsBody = { dynamic: true, mass: 10 };
  body.pos.y = -.024;
  body.vel.y = -2.5;
  const state = { tick: 40, run: { arenaId: FOUNDRY_ARENA_ID }, player: { targetId: body.id },
    entities: new Map([[body.id, body]]), input: { aimWorld: { x: 170, y: 0, z: 0 }, actions: {} } };
  const shot = chargeThrowPlan(state, pilot);
  const t = (170 - shot.pos.x) / shot.vel.x;
  assert.ok(Math.abs(shot.pos.y + t * shot.vel.y - (-24 + .34 * 9)) < .01);
  assert.ok(Math.abs(Math.hypot(shot.vel.x, shot.vel.y) - shot.throwSpeed) < 1e-6);
  state.input.aimWorld.y = 25;
  assert.ok(chargeThrowPlan(state, pilot).vel.y > 0, 'a high cursor clears the locked wreck');
  state.input.aimWorld.y = 0;
  body._levelTick = 39;
  assert.equal(chargeThrowPlan(state, pilot).floorTarget, undefined, 'still in level flight');
  state.tick++;
  assert.ok(chargeThrowPlan(state, pilot).floorTarget);
  body.pos.y = -20.94;
  body.vel.y = 0;
  assert.equal(chargeThrowPlan(state, pilot).floorTarget, undefined, 'no pull to a resting body below the cursor');
});

test('a rising payload is led during carry only and the preview follows its lift', () => {
  const pilot = entity(1, 'ship', 0, 0);
  const body = entity(2, 'payload', 170, -70);
  body.quat = { x: 0, y: 0, z: 0, w: 1 };
  body.pos.y = -18;
  body.vel.y = 20;
  const tether = { active: true, targetId: body.id };
  const state = { run: { arenaId: FOUNDRY_ARENA_ID }, player: { targetId: body.id, tether },
    entities: new Map([[body.id, body]]), input: { aimWorld: { ...body.pos }, actions: {} } };
  const shot = chargeThrowPlan(state, pilot);
  assert.equal(chargeTargetHeight(shot.floorTarget, 0), -18);
  assert.ok(Math.abs(chargeTargetHeight(shot.floorTarget, 1.4)) < .01);
  assert.ok(Math.abs(shot.vel.y) < .01);
  tether.active = false;
  assert.ok(chargeThrowPlan(state, pilot).vel.y < -10, 'released payload no longer gets the carry lead');
});

test('a plate clears a high hull, follows a close one and keeps its climb on release', () => {
  const host = entity(1, 'ship', 0, 0);
  const plate = entity(2, 'charge', 4, 0);
  host.pos.y = 35;
  plate.pos.y = 3;
  const d = plate.data = { chargeId: 'charge_standard', ownerId: 99, hostId: null, armed: false };
  const state = { simTime: 1, entityList: [host, plate], entities: new Map([[1, host], [2, plate]]) };
  const system = Object.create(impulseCharges);
  system._stickScratch = [];
  system.bus = { emit() {} };
  system._tryStick(plate, d, state);
  assert.equal(d.hostId, null);
  assert.equal(chargeLoad(host, plate.pos, null, { radius: 30, impulse: 1, impulseMult: 1 }), null);
  host.pos.y = 5;
  system._tryStick(plate, d, state);
  assert.equal(d.localOffset.y, -2);
  host.pos.y = 18; host.vel.y = 6;
  system._tickCharges(1 / 60, state);
  assert.equal(plate.pos.y, 16);
  let blast;
  system.bus.emit = (topic, p) => { if (topic === 'charge:detonated') blast = p; };
  system._blastVictims = () => ({ hits: [], shoves: [] });
  system._detonateOne({ ...plate }, d, 99, state);
  assert.equal(blast.pos.y, 16);
  assert.equal(blast.hostVelocity.y, 6);
  host.alive = false;
  system._tickCharges(0.5, state);
  assert.equal(d.hostId, null);
  assert.equal(plate.pos.y, 19);
  assert.equal(plate.vel.y, 6);
});

test('a sticky impulse charge preserves local orientation as its host turns', () => {
  const host = entity(1, 'asteroid', 20, -5, 0.35);
  const charge = entity(2, 'charge', 26, -3, 1.1);
  charge.data = {
    chargeId: 'charge_standard', ownerId: 99, spawnedAt: 0,
    hostId: null, localOffset: null, localRot: null, armed: false,
  };
  const state = {
    simTime: 1,
    entityList: [host, charge],
    entities: new Map([[host.id, host], [charge.id, charge]]),
  };
  const system = Object.create(impulseCharges);
  system.state = state;
  system.bus = { emit() {} };
  system._stickScratch = [];

  system._tryStick(charge, charge.data, state);
  assert.equal(charge.data.hostId, host.id);
  assert.ok(Number.isFinite(charge.data.localRot));
  const localRot = charge.data.localRot;

  host.rot += 0.8;
  host.pos.x += 4;
  host.pos.z -= 3;
  system._tickCharges(1 / 60, state);

  const expected = ((host.rot + localRot + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  assert.ok(Math.abs(charge.rot - expected) < 1e-9, 'charge must rotate rigidly with its host');
  assert.equal(charge.data.armed, true);
});

test('legacy stuck charges initialize local rotation without a visible first-tick snap', () => {
  const host = entity(10, 'ship', 0, 0, 0.75);
  const charge = entity(11, 'charge', 8, 0, -0.4);
  charge.data = { chargeId: 'charge_standard', hostId: host.id, localOffset: { x: 8, z: 0 }, armed: true };
  const state = { entityList: [host, charge], entities: new Map([[host.id, host], [charge.id, charge]]) };
  const system = Object.create(impulseCharges);

  system._tickCharges(1 / 60, state);

  assert.ok(Number.isFinite(charge.data.localRot));
  assert.ok(Math.abs(charge.rot - (-0.4)) < 1e-9, 'legacy pose should be preserved when local rotation is inferred');
});

function throwWithFit(fittings, activeCount, setup) {
  const player = entity(99, 'ship', 0, 0, 0);
  player.team = 1;
  player.data = {};
  const charges = Array.from({ length: activeCount }, (_, index) => {
    const charge = entity(200 + index, 'charge', 20 + index, 0, 0);
    charge.data = {
      chargeId: 'charge_standard',
      ownerId: player.id,
      spawnedAt: index,
      armed: true,
    };
    return charge;
  });
  const state = {
    simTime: 20,
    tick: 1200,
    player: {
      activeShipIndex: 0,
      ownedShips: [{ defId: 'ship_kestrel', fittings: fittings.slice() }],
      moduleInventory: [{ instanceId: 'stored-rack', defId: 'mod_charge_rack' }],
      cargo: {
        items: { cmdty_impulse_charge: 1 },
        usedVolume: 2,
        usedMass: 1,
        capVolume: 40,
        capMass: 60,
      },
    },
    input: { aimAngle: 0, actions: { chargeThrow: true } },
    ui: { screenStack: [] },
    entityList: [player, ...charges],
    entities: new Map([[player.id, player], ...charges.map((charge) => [charge.id, charge])]),
  };
  const system = Object.create(impulseCharges);
  system.state = state;
  system.bus = { emit() {} };
  system.helpers = {
    spawnEntity(spec) {
      const spawned = {
        ...spec,
        id: 500,
        alive: true,
        prevPos: { ...spec.pos },
        prevRot: spec.rot,
      };
      state.entityList.push(spawned);
      state.entities.set(spawned.id, spawned);
      return spawned;
    },
  };

  system._resetChainState();
  system._stickScratch = [];
  setup?.(state, player);
  system._handleThrow(player, { throwCdT: 0 }, state);
  return { charges, state, system };
}

function towThrow({ blocker = false, change } = {}) {
  const load = entity(2, 'asteroid', 92, 0);
  load.occupantGeneration = 8;
  load.vel.z = 260;
  const grip = { state: 'active', ownerId: 99, ownerGeneration: 7, targetId: 2, targetGeneration: 8 };
  const line = { active: true, phase: 'loaded', targetId: 2, attachmentId: 'rope', latchedTick: 1190 };
  let preview;
  const { state, system } = throwWithFit([], 0, (s, player) => {
    s.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
    s.playerId = player.id;
    player.occupantGeneration = 7;
    s.combat = { attachments: { byId: { rope: grip } } };
    s.player.tether = line;
    for (const body of blocker ? [load, entity(3, 'ship', 48, 0)] : [load]) {
      s.entityList.push(body);
      s.entities.set(body.id, body);
    }
    s.input.aimWorld = { x: 0, z: 92 }; // pointer has moved since this edge
    Object.assign(s.input.actions, { bombAimX: 92, bombAimZ: 0 });
    change?.(s, grip);
    preview = powerPreviewPlan(s, 'bomb');
  });
  const step = () => {
    state.tick++;
    state.simTime += 1 / 60;
    system._tickCharges(1 / 60, state);
  };
  return { state, system, step, grip, load, line, plate: state.entities.get(500), preview };
}

test('only a deliberate Swarm press on the taut load sends Bomb down the Rope', () => {
  const { preview, plate, step, load, state } = towThrow();
  assert.equal(preview.areas[0].role, 'cable');
  assert.equal(preview.host?.id, load.id);
  assert.equal(plate.data.armed, false);
  assert.equal(state.player.cargo.items.cmdty_impulse_charge ?? 0, 0);
  for (let tick = 1; tick <= 37; tick++) {
    const angle = tick * 260 / 92 / 60;
    load.pos = { x: 92 * Math.cos(angle), z: 92 * Math.sin(angle) };
    load.vel = { x: -260 * Math.sin(angle), z: 260 * Math.cos(angle) };
    step();
    if (tick < 37) {
      assert.equal(plate.data.hostId, null);
      assert.ok(Math.abs(Math.hypot(plate.pos.x, plate.pos.z) - (6 + 2 * tick)) < 1e-6);
    }
  }
  assert.equal(plate.data.hostId, load.id);
  assert.equal(plate.data.armed, true);
  assert.ok(plate.pos.z > 70, 'followed the swing');
  for (const change of [
    s => { s.run = null; },
    s => { s.input.actions.bombAimZ = 6.01; },
    s => { s.player.tether.phase = 'slack'; },
    s => { s.input.actions.tetherCut = true; },
    (s, grip) => { grip.ownerId = 4; },
    (s, grip) => { grip.targetGeneration++; },
  ]) {
    const free = towThrow({ change });
    assert.equal(free.preview.areas[0].role, 'route', String(change));
    free.step();
    assert.ok(Math.abs(free.plate.vel.z) < 10, String(change));
  }
});

test('a hull between pilot and load catches the moving plate and the preview agrees', () => {
  const { preview, plate, step } = towThrow({ blocker: true });
  assert.equal(preview.host?.id, 3);
  for (let i = 0; i < 20; i++) step();
  assert.equal(plate.data.hostId, 3);
});

test('an interrupted cable keeps its tangent, never retargets, and restores in free flight', () => {
  for (const interrupt of ['cut', 'slack', 'relatch', 'recycle', 'change load', 'retry', 'restore']) {
    const { state, system, step, line, load, grip, plate } = towThrow();
    for (let i = 0; i < 8; i++) step();
    const { x, z } = plate.pos;
    const { x: vx, z: vz } = plate.vel;
    assert.ok(vz > 60, 'the moving cable lent its velocity');
    if (interrupt === 'cut') line.active = false;
    if (interrupt === 'slack') line.phase = 'slack';
    if (interrupt === 'relatch') line.latchedTick++;
    if (interrupt === 'recycle') grip.targetGeneration = ++load.occupantGeneration;
    if (interrupt === 'change load') {
      line.targetId = grip.targetId = 5;
      state.entities.set(5, { ...load, id: 5 });
    }
    if (interrupt === 'retry') system._resetChainState();
    if (interrupt === 'restore') {
      const saved = JSON.parse(JSON.stringify(system.serialize()));
      plate.alive = false;
      system.deserialize(saved);
      system._onSaveLoaded();
      assert.notEqual(state.entities.get(500), plate);
    }
    load.pos = { x: 0, z: 92 };
    step();
    line.active = true;
    line.phase = 'loaded';
    step();
    const free = state.entities.get(500);
    assert.equal(free.vel.z, vz, interrupt);
    assert.ok(Math.abs(free.pos.x - x - vx / 30) < 1e-6, interrupt);
    assert.ok(Math.abs(free.pos.z - z - vz / 30) < 1e-6, interrupt);
  }
});

test('the charge system owns flight alone before and after a save', () => {
  const { state } = throwWithFit([], 0);
  const system = Object.create(impulseCharges);
  system.state = state;
  const plate = state.entities.get(500);
  assert.equal(shouldSyncPhysicsBodyEntity(plate), false);
  plate.pos.y = 15;
  plate.vel.y = -6;
  const saved = system.serialize();
  let restored;
  system.helpers = { spawnEntity(spec) { restored = makeEntity(spec); } };
  system.deserialize(saved);
  system._applyRestoredChain(system._pendingRestoredChain);
  assert.equal(shouldSyncPhysicsBodyEntity(restored), false);
  assert.equal(restored.pos.y, 15);
  assert.equal(restored.vel.y, -6);
});

test('Impulse Charge Rack raises the live deployment limit from four to eight', () => {
  const storedOnly = {
    player: {
      activeShipIndex: 0,
      ownedShips: [{ fittings: [] }],
      moduleInventory: [{ instanceId: 'stored-rack', defId: 'mod_charge_rack' }],
    },
  };
  assert.equal(resolveImpulseChargeCapacity(storedOnly), 4,
    'an inventory rack must not improve the active hull');
  assert.equal(resolveImpulseChargeCapacity({
    player: { activeShipIndex: 0, ownedShips: [{ fittings: ['mod_charge_rack'] }] },
  }), 8);

  const unfitted = throwWithFit([], 4);
  assert.equal(unfitted.charges[0].alive, false,
    'the fifth unfitted charge evicts the oldest of four');

  const fitted = throwWithFit(['mod_charge_rack'], 4);
  assert.equal(fitted.charges[0].alive, true,
    'the fitted rack keeps all four existing charges when the fifth is thrown');
  assert.equal(fitted.state.entityList.filter((entry) => entry.type === 'charge' && entry.alive).length, 5);
});

// Q05 — the repulsion batch must collect every trap's candidates before the first
// detonation resolves. The receipt listener below stands in for the blast owners
// (physics knockback / damage) reacting to a detonation mid-batch: it knocks the
// second zone's intruder INTO the later trap's ring. A published batch gathered
// that trap before the knockback, so it stays unfired this tick; the preserved
// cold fallback gathers per trap and still fires it. Both runs move a collider
// onto the exact trigger boundary in the same step (sync after motion published).
test('repulsion traps collect all candidates before resolving any trap', () => {
  const trapDef = IMPULSE_CHARGES.charge_repulsion_trap;
  const boundary = trapDef.triggerRadius + 6; // intruder radius 6: the exact <= edge

  function trapWorld() {
    const ship = (id, x, z, team, collides) => {
      const e = entity(id, 'ship', x, z);
      e.team = team; e.collides = collides; e._physicsPartition = 1;
      e.mass = 16; e.combatSpeed = 210; e.data = {};
      return e;
    };
    const trap = (id, x, z, armed, spawnedAt) => {
      const e = entity(id, 'charge', x, z);
      e.team = 1; e.collides = false; e.mass = 0.5;
      e.data = {
        chargeId: 'charge_repulsion_trap', ownerId: 99, spawnedAt, armed,
        hostId: null, localOffset: null, localRot: null,
      };
      return e;
    };
    const player = ship(99, 5000, 5000, 1, true);
    const boundaryIntruder = ship(101, 300, 0, 2, true); // moved onto the boundary below
    const knockedIntruder = ship(102, 1000 + boundary, 0, 2, true); // trap A boundary, trap B outside
    // Also supplied by the proximity census. It is outside B at gather time
    // even though A's blast will move it into B before B resolves.
    knockedIntruder._physicsPartition = 0;
    const friendly = ship(103, 2010, 0, 1, true); // trap team's own hull, inside its trap's ring
    const ghost = ship(104, 3010, 0, 2, false); // enemy hull that is not a collider
    const host = ship(301, 4000, 3900, 2, true);
    host.rot = 0.2;
    const t1 = trap(201, 0, 0, true, 0);
    const t2 = trap(202, 20, 0, true, 0); // overlaps t1; the boundary intruder is inside both
    const tUnarmed = trap(203, 30, 0, false, 10); // age 0 < arming delay at simTime 10
    const trapA = trap(204, 1000, 0, true, 0);
    const trapB = trap(205, 1120, 0, true, 0); // intruder starts 62 > boundary away: outside
    const tFriendly = trap(206, 2000, 0, true, 0);
    const tGhost = trap(207, 3000, 0, true, 0);
    const sticky = entity(302, 'charge', 0, 0);
    sticky.team = 1; sticky.collides = false; sticky.mass = 0.5;
    sticky.data = {
      chargeId: 'charge_standard', ownerId: 99, spawnedAt: 0, armed: true,
      hostId: host.id, localOffset: { x: 6, z: 0 }, localRot: 0.3,
    };
    const entityList = [player, boundaryIntruder, knockedIntruder, friendly, ghost, host,
      t1, t2, tUnarmed, trapA, trapB, tFriendly, tGhost, sticky];
    const state = {
      simTime: 10, tick: 600, playerId: 99, player: { tether: { active: false } },
      entityList,
      entities: new Map(entityList.map((row) => [row.id, row])),
    };
    const events = [];
    let knocked = false;
    const system = Object.create(impulseCharges);
    system.state = state;
    system._resetChainState();
    system._stickScratch = [];
    system.helpers = {};
    system.bus = {
      emit(name, payload) {
        events.push({ name, payload });
        if (name === 'charge:detonated' && payload?.id === trapA.id && !knocked) {
          knocked = true;
          // The blast reaction lands while trap B is still unresolved: the
          // intruder arrives on trap B's exact boundary.
          knockedIntruder.pos.x = 1120 - boundary;
        }
      },
    };
    return {
      boundaryIntruder, knockedIntruder, host, sticky, tUnarmed, trapB, tFriendly, tGhost,
      state, system, events,
      traps: { t1, t2, trapA },
    };
  }

  function drive(world, published) {
    const { state, system, boundaryIntruder, host } = world;
    if (published) {
      buildStepSpatialQuery(state);
      assert.equal(hasStepSpatialQuery(state), true, 'step grid published after the real roster is in place');
    }
    // Same-step motion onto the exact boundary (and the sticky host's new pose),
    // refit into the published grid before the consumer runs.
    boundaryIntruder.pos.x = boundary; boundaryIntruder.pos.z = 0;
    host.pos.x = 4010; host.pos.z = 3990; host.rot = 1.1; host.vel = { x: 3, z: -2 };
    if (published) syncStepSpatialQuery(state, 1 / 60);
    const rosterBefore = state.entityList.map((row) => row.id);
    system._tickCharges(1 / 60, state);
    assert.deepEqual(state.entityList.map((row) => row.id), rosterBefore,
      'the borrowed roster is never mutated or reordered by gathers');
    return world.events.filter((e) => e.name === 'charge:detonated').map((e) => e.payload.id);
  }

  function assertStickyPose(world) {
    const { host, sticky } = world;
    const expectedX = host.pos.x + 6 * Math.cos(host.rot);
    const expectedZ = host.pos.z + 6 * Math.sin(host.rot);
    assert.ok(Math.abs(sticky.pos.x - expectedX) < 1e-9 && Math.abs(sticky.pos.z - expectedZ) < 1e-9,
      'sticky plate keeps its attached pose on the moved host');
    assert.ok(Math.abs(sticky.rot - (host.rot + 0.3)) < 1e-9, 'sticky plate keeps its attached rotation');
    assert.deepEqual({ x: sticky.vel.x, z: sticky.vel.z }, { x: host.vel.x, z: host.vel.z });
  }

  // Published: boundary collider fires both overlapping traps in charge order;
  // the knocked-in intruder was not gathered for trap B, so trap B stays unfired;
  // friendly-only and noncollider-only traps stay unfired; nothing fires twice.
  const pub = trapWorld();
  const pubDetonated = drive(pub, true);
  assert.deepEqual(pubDetonated, [pub.traps.t1.id, pub.traps.t2.id, pub.traps.trapA.id],
    'published trigger order is the eligible charge order');
  assert.equal(new Set(pubDetonated).size, pubDetonated.length, 'no trap detonates twice in one tick');
  assert.equal(pub.traps.t1.alive, false);
  assert.equal(pub.traps.t2.alive, false);
  assert.equal(pub.knockedIntruder.pos.x, 1120 - boundary,
    'the knockback really landed inside trap B\'s ring during the batch');
  assert.equal(pub.trapB.alive, true,
    'trap B gathered before the knockback and does not fire on the knocked-in intruder');
  assert.equal(pub.tUnarmed.alive, true, 'unarmed trap does not fire');
  assert.equal(pub.tUnarmed.data.armed, false, 'unarmed trap is not armed early by the gather');
  assert.equal(pub.tFriendly.alive, true, 'friendly-only trap does not fire');
  assert.equal(pub.tGhost.alive, true, 'noncollider does not trip a trap on the published path');
  assertStickyPose(pub);

  // Cold fallback preserved: same boundary/overlap order, but the per-trap
  // gather sees the knocked-in intruder (and the noncollider) as before.
  const cold = trapWorld();
  const coldDetonated = drive(cold, false);
  assert.deepEqual(coldDetonated,
    [cold.traps.t1.id, cold.traps.t2.id, cold.traps.trapA.id, cold.trapB.id, cold.tGhost.id],
    'cold fallback keeps its legacy per-trap gather and trigger order');
  assert.equal(cold.tUnarmed.alive, true, 'cold: unarmed trap does not fire');
  assert.equal(cold.tFriendly.alive, true, 'cold: friendly-only trap does not fire');
  assertStickyPose(cold);
});
