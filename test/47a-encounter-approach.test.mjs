import assert from 'node:assert/strict';
import test from 'node:test';
import { create47aEncounter } from '../scripts/lib/47a-handoff.mjs';
import { planNpcFieldDeploy } from '../src/ai/npcFieldDeploy.js';
import { createBus } from '../src/core/eventBus.js';
import { FIELD_DEFS } from '../src/data/fields.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';

// Pilot and spindle positions just before the gunner enters the long and
// reeled tow runs. The old station-relative approach plowed both loads.
for (const [tow, px, pz, sx, sz] of [
  ['long', -44.42, 25.25, -145.96, 17.77],
  ['reeled', -26.4, 34.18, -50.94, 8.84],
]) {
  test(`47-A ${tow} tow faces an armed approach without starting inside the plow`, () => {
    const pilot = { id: 1, type: 'ship', alive: true, pos: { x: px, z: pz } };
    const load = { id: 2, type: 'payload', alive: true, pos: { x: sx, z: sz },
      data: { scenarioActorId: 'evidence_spindle_47a' } };
    const guard = { id: 3, type: 'ship', team: 1, alive: true, pos: { x: 1900, z: 760 }, radius: 10,
      data: { scenarioActorId: 'scavenger_harasser', _liveColdStartActivated: true,
        weapons: [{ range: 240 }], ai: { doctrine: 'scavenger' } } };
    const station = { id: 4, type: 'station', data: { stationId: 'station_helios' }, pos: { x: 1280, z: -420 } };
    const entityList = [pilot, load, guard, station];
    const state = { playerId: pilot.id, entityList, entities: new Map(entityList.map(e => [e.id, e])), story: {} };
    const route = create47aEncounter({ state, bus: createBus() }, null, {});
    route.stage();
    const dx = px - guard.pos.x, dz = pz - guard.pos.z;
    assert(Math.hypot(dx, dz) <= guard.data.weapons[0].range);
    assert.equal(guard.rot, Math.atan2(dz, dx));
    assert(Math.hypot(sx - guard.pos.x, sz - guard.pos.z) > FIELD_DEFS.cone.radius + FIELD_DEFS.cone.originGap);
    assert.equal(planNpcFieldDeploy(guard, state).action, 'off');
    assert.deepEqual(pilot.pos, { x: px, z: pz });
    assert.deepEqual(load.pos, { x: sx, z: sz });

    // The approach sets only the entry. A gunner that closes on the load
    // retains control of its movement and the real combat cone.
    guard.pos = { x: px - dx / 4, z: pz - dz / 4 };
    route.stage();
    assert.equal(planNpcFieldDeploy(guard, state).massId, load.id);
  });
}

function crossingTow() {
  // The two ends straddle the path of rock 65. Its 17 WU/s drift reaches
  // the tow in seven seconds. The pilot should take both ends to one side.
  const pilot = { id: 1, type: 'ship', alive: true, mass: 35, radius: 12, pos: { x: 337, z: 71 }, vel: { x: 0, z: 0 } };
  const load = { id: 310, type: 'payload', alive: true, mass: 960, radius: 10, pos: { x: 333, z: 99 },
    vel: { x: 0, z: 0 }, data: { scenarioActorId: 'evidence_spindle_47a' } };
  const rock = { id: 65, type: 'asteroid', alive: true, radius: 40, pos: { x: 453, z: 79 }, vel: { x: -17, z: 0 } };
  const station = { id: 4, type: 'station', data: { stationId: 'station_helios' }, pos: { x: 1280, z: -420 } };
  const entityList = [pilot, load, rock, station];
  const state = { playerId: pilot.id, entityList, entities: new Map(entityList.map(e => [e.id, e])),
    story: {}, combat: {}, simTime: 169 };
  const bus = createBus();
  const route = create47aEncounter({ state, bus }, null, { hostileCombatFire: 2 }, { snapshot: () => [] });
  return { route, rock, pilot, load, state, bus };
}

test('47-A pilot corrects a belt crossing without abandoning the course', () => {
  const { route, rock } = crossingTow();
  const avoid = route.steer(10140, {});
  rock.vel.x = 17;
  const resume = route.steer(10152, {});
  assert(avoid.moveX > 0 && resume.moveX > 0);
  assert(avoid.moveZ > resume.moveZ);
});

test('47-A tow anticipates a crossing ship only on its final approach', () => {
  const { route, rock } = crossingTow();
  Object.assign(rock, { type: 'ship', radius: 12 });
  const clear = route.steer(10140, {});
  rock.vel.x = -80;
  const avoid = route.steer(10152, {});
  assert(avoid.moveZ > clear.moveZ, 'make space for both hulls to pass');
  rock.vel.x = 80;
  assert.deepEqual(route.steer(10164, {}), clear, 'resume the course as the ship leaves');
});

test('after hostile fire the tow turns out of the debris lane toward Helios', () => {
  const { pilot, load, state, bus, rock } = crossingTow();
  pilot.pos = { x: 0, z: 0 };
  load.pos = { x: 92, z: 0 };
  rock.alive = false;
  state.scenario = { safeOpening: { response: 'refuse' } };
  const metrics = { hostileCombatFire: 0 };
  const route = create47aEncounter({ state, bus }, null, metrics, { snapshot: () => [] });
  const flank = route.steer(5352, {});
  assert(flank.moveZ > 0, 'keep crossing the gunner until the first shot');
  metrics.hostileCombatFire++;
  const escape = route.steer(5364, {});
  assert(escape.moveX > 0 && escape.moveZ < 0, 'fly toward Helios, clear of the drifting rocks');
});

test('47-A pilot brakes shared momentum but eases a stretched line first', () => {
  const { route, rock, pilot, load, state, bus } = crossingTow();
  rock.alive = false;
  pilot.vel.x = 4;
  load.vel.x = 24;
  assert.equal(route.steer(10140, {}).brake, true);
  state.combat.attachments = { byId: { line: { state: 'active', ownerId: pilot.id, targetId: load.id, loadRatio: 0.8 } } };
  bus.emit('tether:attached', { actorId: pilot.id, targetId: load.id, attachmentId: 'line' });
  const easing = route.steer(10141, {});
  assert(!easing.brake && easing.moveX < 0 && easing.moveZ > 0);
  state.combat.attachments.byId.line.loadRatio = 0.1;
  pilot.vel.x = -30;
  const swing = route.steer(10152, {});
  assert(!swing.brake && swing.moveX < 0);
});

test('47-A brakes a closing pilot before contact with the spindle, even between stick samples', () => {
  // In 52505809767 the pilot hit the spindle three times before the first
  // warning. Model a head-on closing pass over the same twelve-tick interval.
  for (const loadRatio of [.1, .6]) {
    const { route, pilot, load, state, rock, bus } = crossingTow();
    rock.alive = false;
    Object.assign(pilot, { radius: 14, pos: { x: 0, z: 0 } });
    load.pos = { x: 34, z: 0 }; // ten units between surfaces
    const line = { state: 'active', ownerId: pilot.id, targetId: load.id };
    ensureCombatState(state).attachments.byId.line = line;
    const cruise = route.steer(10608, {});
    assert(cruise.moveX > 0);
    load.vel.x = -30;
    assert.equal(route.steer(10609, {}), cruise, 'clear until the next steering sample');
    load.vel.x = -320;
    load.pos.z = 25;
    assert.equal(route.steer(10610, {}), cruise, 'a fast pass outside both radii stays clear');
    load.pos.z = 0;
    line.loadRatio = loadRatio;
    for (const [tick, speed] of [[10611, 420], [10612, 90]]) {
      load.vel.x = -speed;
      const relief = route.steer(tick, {});
      assert(relief.moveX < 0 && !relief.brake, 'match a closing spindle before the winch warns');
    }
    bus.emit('tether:broken', { actorId: pilot.id, targetId: load.id, reason: 'threshold' });
    assert.throws(() => route.steer(10613, {}), /line broke.*lastContactAvoidance=10612/);
  }
});

test('an overload warning leads the spindle instead of accelerating a wide swing', () => {
  const { route, pilot, load, state, bus } = crossingTow();
  // The actual endpoints at the first warning during a high-speed swing.
  Object.assign(pilot, { pos: { x: -63, z: -279 }, vel: { x: 164, z: -173 } });
  Object.assign(load, { pos: { x: 38, z: -291 }, vel: { x: 183, z: -2 } });
  state.combat.attachments = { byId: { line: { state: 'active', ownerId: pilot.id, targetId: load.id, loadRatio: 1, nearBreakWarned: true } } };
  bus.emit('tether:attached', { actorId: pilot.id, targetId: load.id, attachmentId: 'line' });
  const relief = route.steer(14755, {});
  assert(relief.moveX > 0 && relief.moveZ > 0 && !relief.brake,
    'still close the gap but counter the sideways separation');
});

test('a warned pilot cancels sideways slip throughout the warning, including a brief slack tick', () => {
  // First warnings of the courier and specialist in endurance 52441995696.
  for (const [tick, x, z, vx, vz, lx, lz, lvx, lvz] of [
    [7976, 111, -254, 44, -124, 152, -228, 4, -10],
    [16329, 261, -368, 14, 22, 220, -369, -35, -23],
  ]) {
    const { route, pilot, load, state } = crossingTow();
    Object.assign(pilot, { pos: { x, z }, vel: { x: vx, z: vz } });
    Object.assign(load, { pos: { x: lx, z: lz }, vel: { x: lvx, z: lvz } });
    const line = { state: 'active', ownerId: pilot.id, targetId: load.id,
      loadRatio: 1, nearBreakWarned: true };
    state.combat.attachments = { byId: { line } };
    for (const dt of [0, 1]) {
      if (dt) line.loadRatio = .2;
      const { moveX, moveZ, brake } = route.steer(tick + dt, {});
      const effort = Math.hypot(moveX, moveZ);
      const along = (lvx - vx) * moveX + (lvz - vz) * moveZ;
      assert(!brake && effort > .5 && effort <= 1 && along > 0);
      const slip = Math.abs((lvx - vx) * moveZ - (lvz - vz) * moveX) / effort;
      assert(slip <= 12, `tick ${tick + dt}: no more than tow speed left across the thrust axis`);
    }
  }
});

test('a warned specialist damps a clear crossing without thrusting out against the line', () => {
  // The two observed specialist warnings after asteroid 7 struck the spindle.
  for (const [tick, x, z, vx, vz, lx, lz, lvx, lvz] of [
    [10732, 255, -454, -120, -50, 224, -477, 29, -98],
    [10733, 258, -456, -127, -47, 224, -479, 29, -105],
  ]) {
    const { route, pilot, load, state, rock } = crossingTow();
    rock.alive = false;
    Object.assign(pilot, { radius: 14, pos: { x, z }, vel: { x: vx, z: vz } });
    Object.assign(load, { pos: { x: lx, z: lz }, vel: { x: lvx, z: lvz } });
    ensureCombatState(state).attachments.byId.line = {
      state: 'active', ownerId: pilot.id, targetId: load.id, nearBreakWarned: true,
    };
    const { moveX, moveZ, brake } = route.steer(tick, {});
    assert(!brake && Math.hypot(moveX, moveZ) > .5);
    assert(Math.abs((lx - x) * moveX + (lz - z) * moveZ) < 1e-9, 'keep thrust across the line');
    assert((lvx - vx) * moveX + (lvz - vz) * moveZ > 0, 'oppose sideways slip');
  }
});

test('warning recovery still brakes for the load and respects an intervening rock', () => {
  const { route, pilot, load, state, rock } = crossingTow();
  Object.assign(pilot, { radius: 14, pos: { x: 0, z: 0 } });
  Object.assign(load, { pos: { x: 40, z: 0 }, vel: { x: -70, z: 0 } });
  ensureCombatState(state).attachments.byId.line = {
    state: 'active', ownerId: pilot.id, targetId: load.id, nearBreakWarned: true,
  };
  assert(route.steer(10733, {}).moveX < -.5, 'brake a head-on approach');
  load.vel.z = 115;
  const clear = route.steer(10734, {});
  assert(Math.abs(clear.moveX) < 1e-9 && clear.moveZ > .5);
  Object.assign(rock, { pos: { x: 12, z: 16 }, radius: 6, vel: { x: 0, z: 0 } });
  const blocked = route.steer(10735, {});
  assert(12 * blocked.moveX + 16 * blocked.moveZ <= 1e-9, 'never thrust into the rock');
  assert(blocked.moveZ > 0, 'still oppose the crossing');
});

test('restoring a tow discards the old course and reads the restored winch without a new latch', () => {
  const { route, pilot, load, state, rock } = crossingTow();
  rock.alive = false;
  const before = route.steer(11988, {});
  assert(before.moveX > 0);
  const restored = { ...load, id: 702, pos: { x: 282, z: 71 } };
  state.entityList[state.entityList.indexOf(load)] = restored;
  state.entities.delete(load.id);
  state.entities.set(restored.id, restored);
  state.combat.attachments = { byId: { restored: {
    state: 'active', ownerId: pilot.id, targetId: restored.id, loadRatio: 0.8,
  } } };
  const after = route.steer(12001, {});
  assert(after.moveX < 0 && after.moveZ === 0, 'the first sample after centering must ease the restored line');
});

function approachingBeacon() {
  const { pilot, load, state, bus, rock } = crossingTow();
  rock.alive = false;
  const beacon = { id: 317, type: 'beacon', alive: true, collides: false, physicsBody: false, pos: { x: 780, z: 320 },
    data: { scenarioActorId: 'kessler_handoff_beacon' } };
  state.entities.set(beacon.id, beacon);
  state.entityList.push(beacon);
  state.scenario = { enteredBeatIds: ['recovery_tug'] };
  const route = create47aEncounter({ state, bus }, beacon.data.scenarioActorId,
    { hostileCombatFire: 2 }, { snapshot: () => [] });
  return { route, pilot, load, state, beacon };
}

function approachingTug() {
  const { pilot, load, state, bus, rock } = crossingTow();
  rock.alive = false;
  const tug = { id: 315, type: 'ship', alive: true, radius: 22, pos: { x: 815, z: 95 },
    vel: { x: 0, z: 0 }, data: { scenarioActorId: 'official_recovery_tug' } };
  state.entities.set(tug.id, tug);
  state.entityList.push(tug);
  state.scenario = { enteredBeatIds: ['recovery_tug'] };
  const route = create47aEncounter({ state, bus }, tug.data.scenarioActorId,
    { hostileCombatFire: 2 }, { snapshot: () => [] });
  return { route, pilot, load, state, rock, tug };
}

test('47-A routes both ends past a stationary rock before accelerating or braking into it', () => {
  for (const speed of [0, 56]) {
    const { route, pilot, load, rock, tug } = approachingTug();
    pilot.pos = { x: 55, z: 0 };
    load.pos = { x: 25, z: 0 };
    pilot.vel.x = load.vel.x = speed;
    tug.pos.z = 0;
    Object.assign(rock, { alive: true, radius: 22, pos: { x: 108, z: 2 }, vel: { x: 0, z: 0 } });
    const steer = route.steer(18000, {});
    assert(steer.moveZ < 0, 'clear the near side at ' + speed);
    assert(speed ? steer.moveX < 0 : steer.moveX > 0, 'keep controlling forward speed');
    rock.alive = false;
    const clear = route.steer(18012, {});
    assert.equal(clear.moveZ, 0);
    if (speed) assert.equal(clear.brake, true);
  }
});

test('the warned specialist slides around the rock between the pilot and a departing spindle', () => {
  // Integration 1966a5d887, reload tick 18813. The warning reported these rounded
  // poses, not the asteroid sizes. Check both ends of the common-rock size range.
  for (const radius of [6, 14]) {
    const { route, pilot, load, state, tug } = approachingTug();
    Object.assign(pilot, { pos: { x: 625, z: -128 }, vel: { x: 6, z: -1 }, radius: 14 });
    Object.assign(load, { pos: { x: 653, z: -96 }, vel: { x: 15, z: 37 } });
    tug.vel = { x: 1, z: -1 };
    for (const [id, x, z, vx, vz] of [[14, 636, -113, 1, 2], [12, 642, -140, 14, 7], [31, 603, -122, 0, 0]]) {
      const rock = { id, type: 'asteroid', alive: true, radius, pos: { x, z }, vel: { x: vx, z: vz } };
      state.entities.set(id, rock);
      state.entityList.push(rock);
    }
    ensureCombatState(state).attachments.byId.line = {
      state: 'active', ownerId: pilot.id, targetId: load.id, loadRatio: .8, nearBreakWarned: true,
    };
    const relief = route.steer(18813, {});
    assert(!relief.brake && Math.hypot(relief.moveX, relief.moveZ) > .2);
    assert(11 * relief.moveX + 15 * relief.moveZ <= 1e-9, 'do not thrust into asteroid 14');
    assert(9 * relief.moveX + 38 * relief.moveZ > 0, 'still reduce slip against the spindle');
    // A departing or non-solid rock at the same coordinates cannot pin the pilot.
    const blocker = state.entities.get(14);
    blocker.vel = { x: 30, z: 60 };
    const clear = route.steer(18814, {});
    assert(clear.moveX > 0 && clear.moveZ > .5);
    blocker.vel = { x: 1, z: 2 };
    blocker.collides = false;
    assert.deepEqual(route.steer(18815, {}), clear);
  }
});

test('a returning 47-A pilot at the back of a stalled spindle goes around it to pull', () => {
  // Endurance 52512367664 at tick 36118. The receiver is behind the load.
  // Driving through the 960-ton spindle pins the 35-ton pilot to its back.
  for (const side of [1, -1]) {
    const { route, pilot, load, tug } = approachingTug();
    pilot.pos = { x: 1331, z: side * 416 };
    load.pos = { x: 1312, z: side * 418 };
    tug.pos.z *= side;
    pilot.vel = { x: 1, z: side };
    load.vel = { x: 1, z: side };
    const slip = route.steer(36118, {});
    assert(slip.moveZ * side < -.1, 'round the load on the receiver side');
    assert(slip.moveX * 19 - slip.moveZ * side * 2 >= -1e-9, 'do not thrust into the load');
    pilot.pos.x = 1288;
    assert(route.steer(36120, {}).moveX < -.1, 'resume delivery when ahead of the load');
  }
});

test('the 47-A pilot can still slow a close spindle when already leading it', () => {
  const { route, pilot, load } = approachingTug();
  load.pos = { x: 951, z: 95 };
  pilot.pos = { x: 928, z: 95 };
  pilot.vel.x = load.vel.x = -16;
  const slow = route.steer(36120, {});
  assert(slow.moveX > .1 && slow.moveZ === 0, 'brake along the course');
  load.pos = { x: 1312, z: 95 };
  pilot.pos = { x: 1331, z: 95.2 };
  pilot.vel = { x: 0, z: 8 };
  load.vel = { x: 0, z: 0 };
  assert(route.steer(36132, {}).moveZ > .1, 'sideways drift cannot flip the chosen shoulder');
});

test('the outbound courier avoids the rack before the tug arrives or the line warns', () => {
  const { route, pilot, load, state, rock } = crossingTow();
  rock.alive = false;
  pilot.pos = { x: 434, z: -333 };
  load.pos = { x: 400, z: -333 };
  const rack = { id: 243, type: 'fx', alive: true, collides: true, pos: { x: 470, z: -333 },
    radius: 20, data: { placeId: 'place_container_rack' }, physicsBody: { dynamic: false } };
  state.world = { dressing: { rows: [rack] } };
  const avoid = route.steer(10140, {});
  rack.collides = false;
  assert.notDeepEqual(avoid, route.steer(10152, {}));
});

test('a fast spindle can coast into a rack beyond the slow tow command', () => {
  const { route, pilot, load, state, rock } = crossingTow();
  rock.alive = false;
  pilot.pos = { x: 434, z: -333 };
  load.pos = { x: 400, z: -333 };
  pilot.vel.x = load.vel.x = 100;
  const rack = { alive: true, collides: true, pos: { x: 548, z: -322 },
    radius: 20, data: { placeId: 'place_container_rack' }, physicsBody: { dynamic: false } };
  state.world = { dressing: { rows: [rack] } };
  const avoid = route.steer(9840, {});
  rack.collides = false;
  const cruise = route.steer(9852, {});
  assert(avoid.moveZ < cruise.moveZ, 'steer off the rack before a warning');
});

test('a shoved tow spends thrust crossing clear before trying to shed all its speed', () => {
  // 6ec8f14fb2, courier at tick 9756. The spindle is coasting past the
  // upper side of the rack. Its pilot is swinging across the projected line.
  const { pilot, load, rock, state } = crossingTow();
  rock.alive = false;
  pilot.pos = { x: 0, z: 0 };
  const route = create47aEncounter({ state, bus: createBus() }, null, { hostileCombatFire: 6 }, { snapshot: () => [] });
  Object.assign(pilot, { radius: 14, pos: { x: 259.45, z: -422.13 }, vel: { x: 96.37, z: 75.37 } });
  Object.assign(load, { pos: { x: 313.21, z: -407.72 }, vel: { x: 108.47, z: 34.98 } });
  const rack = { type: 'fx', alive: true, collides: true, pos: { x: 450, z: -340 },
    radius: 18, data: { placeId: 'place_container_rack' }, physicsBody: { dynamic: false } };
  state.world = { dressing: { rows: [rack] } };
  const steer = route.steer(9756, {});
  const across = steer.moveX * load.vel.z - steer.moveZ * load.vel.x;
  const braking = -(steer.moveX * load.vel.x + steer.moveZ * load.vel.z);
  assert(across > braking && braking > 0, 'prioritize clearance while still slowing the pair');
  assert(Math.hypot(steer.moveX, steer.moveZ) <= 1 && !steer.brake);
  rack.collides = false;
  assert.equal(route.steer(9768, {}).brake, true, 'resume normal overspeed braking on a clear path');
});

test('a warned courier respects solid berth equipment before the tug arrives', () => {
  const { route, pilot, load, state, rock } = crossingTow();
  rock.alive = false;
  pilot.pos = { x: 434, z: -333 };
  pilot.vel = { x: 5, z: 46 };
  load.pos = { x: 494, z: -349 };
  load.vel = { x: 106, z: 35 };
  // Use the recorded endpoints and velocities with a rack across the recovery path.
  const rack = { id: 243, type: 'fx', alive: true, collides: true, pos: { x: 451, z: -333 },
    radius: 20, data: { placeId: 'place_container_rack' }, physicsBody: { dynamic: false } };
  state.world = { dressing: { rows: [rack] } };
  ensureCombatState(state).attachments.byId.line = {
    state: 'active', ownerId: pilot.id, targetId: load.id, loadRatio: .8, nearBreakWarned: true,
  };
  const avoid = route.steer(9857, {});
  assert(avoid.moveX < 0 && avoid.moveZ < 0, 'brake toward the rack and damp sideways slip');
  rack.collides = false;
  assert(route.steer(9858, {}).moveX > .1, 'ignore non-solid decoration');
});

test('47-A specialist holds the spindle at a physical berth instead of coasting away', () => {
  const { route, pilot, load, rock } = approachingTug();
  // Endurance 52447651981, tick 30623. The load made it to the tug,
  // then left before the resolution beat. Model a coasting, reeled pair.
  load.pos = { x: 841, z: 60 };
  pilot.pos = { x: 878, z: 45 };
  pilot.vel.x = load.vel.x = 1;
  const hold = route.steer(30624, {});
  assert.equal(hold.brake, true);
  assert.equal(Math.hypot(hold.moveX, hold.moveZ), 0);
  pilot.vel.x = -1;
  assert(!route.steer(30636, {}).brake, 'never brake against a separating load');
  pilot.vel.x = 1;
  Object.assign(rock, { alive: true, pos: { x: 975, z: 67 } });
  const dodge = route.steer(30648, {});
  assert(!dodge.brake && Math.abs(dodge.moveZ) > .12, 'yield to an incoming rock even while holding');
});

test('47-A surrender tracks the spindle even when the midpoint has already arrived', () => {
  const { route, pilot, load, tug } = approachingTug();
  pilot.pos = { x: tug.pos.x + 72, z: tug.pos.z };
  load.pos = { x: tug.pos.x + 112, z: tug.pos.z };
  assert(route.steer(30624, {}).moveX < -.12, 'pull the load to the berth before parking');

  // The same campaign at tick 36108. Keep recovering both axes after a shove.
  Object.assign(pilot, { pos: { x: 1042, z: -6 }, vel: { x: -5, z: 2 } });
  Object.assign(load, { pos: { x: 1079, z: -21 }, vel: { x: -5, z: 3 } });
  const recover = route.steer(36108, {});
  assert(!recover.brake && recover.moveX < -.12 && recover.moveZ > 0);
});

test('a distant handoff uses the tow’s momentum and slows down at the berth', () => {
  const { route, pilot, load, beacon } = approachingBeacon();
  for (const body of [pilot, load]) {
    body.pos.x = beacon.pos.x;
    body.pos.z -= 850;
    body.vel.z = 20;
  }
  const cruise = route.steer(30624, {});
  assert(cruise.moveZ > 0 && !cruise.brake, 'do not stop a whole kilometre short');
  pilot.pos.z = 264;
  load.pos.z = 292;
  assert.equal(route.steer(30636, {}).brake, true, 'brake before crossing the marker');
});

test('the tow rounds the solid Berth Rib and settles inside the open marker', () => {
  const { route, pilot, load, state, beacon } = approachingBeacon();
  const truss = { id: 237, type: 'fx', alive: true, collides: true, pos: { x: 800, z: 470 },
    radius: 30, data: { placeId: 'place_conveyor_truss' }, physicsBody: { dynamic: false } };
  state.world = { dressing: { rows: [truss] } };
  pilot.pos = { x: 780, z: 564 };
  load.pos = { x: 780, z: 592 };
  const avoid = route.steer(30624, {});
  assert(avoid.moveX < 0 && avoid.moveZ < 0, 'pass left of the truss without hitting it');
  pilot.pos.z = 375;
  load.pos.z = 405;
  assert(route.steer(30636, {}).moveZ < 0, 'approach the middle of the empty zone');
  beacon.collides = true;
  assert.equal(route.steer(30648, {}).moveZ, 0, 'hold back from a physical receiver');
});

test('a stopped courier clears the mast between the hull and the spindle on either flank', () => {
  // Endurance 52431838585, tick 30623. The midpoint has passed the mast,
  // but the load is still against it, 242 units from the handoff.
  for (const side of [-1, 1]) {
    const { route, pilot, load, state } = approachingBeacon();
    const mast = { id: 238, type: 'fx', alive: true, collides: true, pos: { x: 730, z: 540 },
      radius: 24, data: { placeId: 'place_extraction_mast' }, physicsBody: { dynamic: false } };
    state.world = { dressing: { rows: [mast] } };
    pilot.pos = { x: 730 + side * 3, z: 497 };
    load.pos = { x: 730 + side * 8, z: 555 };
    const clear = route.steer(30623, {});
    assert(side * clear.moveX > Math.abs(clear.moveZ), 'pull sideways off the mast first');
    assert(!clear.brake);
    pilot.pos.x = load.pos.x = 730 + side * 80;
    const resume = route.steer(30636, {});
    assert(resume.moveZ < 0, 'return to the marker once both ends are clear');
  }
});

test('a separating tow responds within the warning and a real threshold break still fails', () => {
  const { route, pilot, load, state, bus } = crossingTow();
  // Endurance 52431838585. The 36-tick warning starts before the first rock hits.
  Object.assign(pilot, { pos: { x: 435, z: -341 }, vel: { x: -9, z: -5 } });
  Object.assign(load, { pos: { x: 458, z: -325 }, vel: { x: 19, z: -2 } });
  const line = { id: 'line', defId: 'tether_standard', state: 'active', ownerId: pilot.id,
    targetId: load.id, loadRatio: .8, nearBreakWarned: true };
  ensureCombatState(state).attachments.byId.line = line;
  const cuts = [];
  const helpers = { combatPhysics: { cutAttachment: ({ attachmentId }) => cuts.push(attachmentId) } };
  const attachments = createAttachmentService({ state, bus, helpers, catalog: createCombatCatalog() });
  state.tick = 13753;
  bus.emit('tether:nearBreak', line);
  const input = route.steer(state.tick, {});
  assert(!input.brake && input.moveX > .6 && input.moveZ > 0, 'match the departing load before impact');
  pilot.vel.x = 37;
  const closing = route.steer(13754, {});
  assert(Math.hypot(closing.moveX, closing.moveZ) < .3, 'ease off once closing');
  state.tick = 13789;
  assert.equal(attachments.breakAttachment(line, 'threshold', pilot.id, { tension: 26310.75 }).ok, true);
  assert.deepEqual(cuts, ['line']);
  assert.equal(line.state, 'broken');
  assert.throws(() => route.steer(state.tick, {}), /line broke \(threshold.*tick=13789.*warning=tick=13753/);
});

test('a lost load fails even between steering samples', () => {
  const { route, load } = approachingBeacon();
  route.steer(30624, {});
  load.alive = false;
  assert.throws(() => route.steer(30625, {}), /lost evidence_spindle_47a/);
});
