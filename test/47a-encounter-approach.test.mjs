import assert from 'node:assert/strict';
import test from 'node:test';
import { create47aEncounter } from '../scripts/lib/47a-handoff.mjs';
import { planNpcFieldDeploy } from '../src/ai/npcFieldDeploy.js';
import { createBus } from '../src/core/eventBus.js';
import { FIELD_DEFS } from '../src/data/fields.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { modelTruthPlanarRadius } from '../src/data/modelTruth.js';
import { FULL_THRUST, STICK_DEADZONE } from '../scripts/lib/47a-tow-pilot.mjs';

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

// The pilot is judged by flights, not by single stick samples: a 35 t ship and the 960 t spindle
// on the contract's own rope, in a small simulator with the thrust and spring the game measures.
const ROPE = { K: 170, damping: 2 * .9 * Math.sqrt(170 * 35 * 960 / 995), rating: 10250 };

function towing({ target = 'kessler_handoff_beacon', goal = { x: 780, z: 320 }, pilotAt = { x: 30, z: 0 }, loadAt = { x: 0, z: 0 }, bodies = [], dressing = [], solid = false } = {}) {
  const pilot = { id: 1, type: 'ship', alive: true, mass: 35, radius: 14, pos: { ...pilotAt }, vel: { x: 0, z: 0 } };
  const load = { id: 310, type: 'payload', alive: true, mass: 960, radius: 10, pos: { ...loadAt },
    vel: { x: 0, z: 0 }, data: { scenarioActorId: 'evidence_spindle_47a' } };
  const receiver = { id: 317, type: solid ? 'ship' : 'beacon', alive: true, radius: 22, pos: { ...goal }, vel: { x: 0, z: 0 },
    ...(solid ? {} : { collides: false, physicsBody: false }), data: { scenarioActorId: target } };
  const station = { id: 4, type: 'station', data: { stationId: 'station_helios' }, pos: { x: 1280, z: -420 } };
  const rocks = bodies.map((b, i) => ({ id: 500 + i, type: 'asteroid', alive: true, vel: { x: 0, z: 0 }, ...b, pos: { ...b.pos } }));
  const entityList = [pilot, load, receiver, station, ...rocks];
  const state = { playerId: pilot.id, entityList, entities: new Map(entityList.map(e => [e.id, e])), tick: 0,
    story: {}, simTime: 169, scenario: { enteredBeatIds: ['recovery_tug'] }, world: { dressing: { rows: dressing } } };
  const line = { id: 'line', defId: 'attachment_massline', state: 'active', ownerId: pilot.id, targetId: load.id, restLength: 90, loadRatio: 0 };
  ensureCombatState(state).attachments.byId.line = line;
  const bus = createBus();
  const route = create47aEncounter({ state, bus }, target, { hostileCombatFire: 2 }, { snapshot: () => [] });
  return { route, pilot, load, receiver, rocks, dressing, state, bus, line };
}

// Flies the scripted pilot and reports what a careful pilot avoids: touching anything, and loading the line.
function flyFor(tow, seconds, { shove, plows = [] } = {}) {
  const { route, pilot, load, receiver, rocks, dressing, state, line } = tow;
  const solids = [...rocks, ...(receiver.type === 'ship' ? [receiver] : []),
    ...dressing.filter(d => d.collides).map(d => ({ ...d, radius: modelTruthPlanarRadius(d) }))]; // the size physics gives it
  const out = { touched: [], peak: 0 };
  const end = state.tick + seconds * 60;
  for (const start = state.tick; state.tick < end; state.tick++) {
    if (shove && state.tick === start + shove.at * 60) { load.vel.x += shove.x; load.vel.z += shove.z; }
    const plow = plows.find(p => state.tick >= start + p.at * 60 && state.tick < start + (p.at + p.for) * 60);
    const { moveX = 0, moveZ = 0 } = route.steer(state.tick, {});
    const stick = Math.hypot(moveX, moveZ);
    assert(stick <= 1 + 1e-9);
    const push = stick > STICK_DEADZONE ? FULL_THRUST * (stick - STICK_DEADZONE) / (1 - STICK_DEADZONE) / stick : 0;
    let ax = moveX * push, az = moveZ * push;
    const dx = load.pos.x - pilot.pos.x, dz = load.pos.z - pilot.pos.z, d = Math.hypot(dx, dz);
    const opening = ((load.vel.x - pilot.vel.x) * dx + (load.vel.z - pilot.vel.z) * dz) / d;
    const tension = d > line.restLength ? Math.max(0, ROPE.K * (d - line.restLength) + ROPE.damping * opening) : 0;
    line.loadRatio = tension / ROPE.rating;
    out.peak = Math.max(out.peak, line.loadRatio);
    if (plow) { ax += plow.ship.x; az += plow.ship.z; load.vel.x += plow.load.x / 60; load.vel.z += plow.load.z / 60; }
    ax += dx / d * tension / 35; az += dz / d * tension / 35;
    load.vel.x -= dx / d * tension / 960 / 60; load.vel.z -= dz / d * tension / 960 / 60;
    pilot.vel.x += ax / 60; pilot.vel.z += az / 60;
    for (const e of [pilot, load, ...rocks]) { e.pos.x += e.vel.x / 60; e.pos.z += e.vel.z / 60; }
    for (const e of [pilot, load]) for (const s of solids) {
      if (Math.hypot(e.pos.x - s.pos.x, e.pos.z - s.pos.z) < e.radius + s.radius) out.touched.push(`${state.tick}:${e.id}/${s.id}`);
    }
    if (d < pilot.radius + load.radius) out.touched.push(`${state.tick}:pilot/load`);
  }
  out.left = Math.hypot(load.pos.x - receiver.pos.x, load.pos.z - receiver.pos.z);
  out.speed = Math.hypot(load.vel.x, load.vel.z);
  return out;
}

test('the 47-A pilot takes both hulls round a row of rocks and never loads the line', () => {
  const wall = [-130, -60, 10, 80, 150].map(z => ({ pos: { x: 360, z: z + 60 }, radius: 30 }));
  const flight = flyFor(towing({ bodies: wall }), 150);
  assert.deepEqual(flight.touched, []);
  assert(flight.peak < .75, `the line never warns (${flight.peak})`);
  assert(flight.left < 160, `the load is inside the beacon's ring (${flight.left})`);
});

test('the 47-A pilot lets a drifting belt go by', () => {
  const belt = [[300, -260, 0, 9], [420, 380, -3, -12], [520, -120, -14, 4], [640, 300, -9, -6], [700, -40, -12, 8]]
    .map(([x, z, vx, vz]) => ({ pos: { x, z }, vel: { x: vx, z: vz }, radius: 26 }));
  const flight = flyFor(towing({ bodies: belt }), 150);
  assert.deepEqual(flight.touched, []);
  assert(flight.peak < .75 && flight.left < 160, JSON.stringify(flight));
});

test('the 47-A pilot gathers in a thrown spindle and still delivers it', () => {
  // A scavenger's plow throws the load at about this speed. Nothing but the rope can stop it.
  for (const [x, z] of [[-60, 0], [0, 70], [50, -50]]) {
    const flight = flyFor(towing(), 260, { shove: { at: 20, x, z } });
    assert.deepEqual(flight.touched, []);
    assert(flight.peak < 1, `no overload for a ${x},${z} throw (${flight.peak})`);
    assert(flight.left < 160 && flight.speed < 20, JSON.stringify(flight));
  }
});

test('the 47-A pilot goes with a load that two plows are pulling off a short rope', () => {
  // Endurance 53080584260, tick 5454. One scavenger drove the load west while the other held the ship back,
  // and the old pilot spent its thrust walking round the load until the line parted.
  const tow = towing({ loadAt: { x: 0, z: 0 }, pilotAt: { x: 28, z: -8 } });
  tow.line.restLength = 31.7;
  const plows = [[6, -60, 0, 60, -70], [16, 20, 70, 0, -90], [26, -50, -50, 80, 40]]
    .map(([at, lx, lz, sx, sz]) => ({ at, for: 1.5, load: { x: lx, z: lz }, ship: { x: sx, z: sz } }));
  const flight = flyFor(tow, 150, { plows });
  assert(flight.peak < .75, `the line never warns (${flight.peak})`);
  assert(flight.left < 160, JSON.stringify(flight.left));
});

test('the 47-A pilot shoots back at a pirate, leads it, and never through his own load', () => {
  // Endurance 53131475355: one pirate fired at a pilot who never answered for 110 seconds, until the load was gone.
  const at = (hit, foeData = {}, where = { x: -200, z: 0 }) => {
    const tow = towing();
    const pirate = { id: 716, type: 'ship', team: 1, alive: true, radius: 12, pos: where, vel: { x: 0, z: 60 }, data: foeData };
    tow.pilot.data = { weapons: [{ range: 320, projSpeed: 480 }] };
    tow.pilot.pos = { x: 0, z: 0 }; tow.load.pos = { x: 60, z: 0 };
    tow.state.entityList.push(pirate); tow.state.entities.set(pirate.id, pirate);
    if (hit) tow.bus.emit('combat:damage', { targetId: hit, attackerId: pirate.id, amount: 6 });
    return tow.route.steer(0, { fire: false });
  };
  const shot = at(1);
  assert.equal(shot.fire, true);
  assert(Math.abs(shot.aimAngle - Math.atan2(25, -200)) < .01, `ahead of where it is going (${shot.aimAngle})`);
  assert.equal(at(310).fire, true, 'a hit on the load counts too');
  assert.equal(at(null).fire, false, 'a pirate who leaves him alone is left alone');
  assert.equal(at(1, { scenarioActorId: 'scavenger_harasser' }).fire, false, 'the scene keeps its scavengers');
  assert.equal(at(1, {}, { x: 200, z: -25 }).fire, false, 'the load is in the way');
  assert.equal(at(1, {}, { x: -400, z: 0 }).fire, false, 'out of range');
});

test('the 47-A pilot brings the load up beside the solid tug and stops', () => {
  for (const loadAt of [{ x: 0, z: 0 }, { x: 815, z: 700 }]) {
    const tow = towing({ target: 'official_recovery_tug', goal: { x: 815, z: 95 }, solid: true, loadAt, pilotAt: { x: loadAt.x, z: loadAt.z - 40 } });
    const flight = flyFor(tow, 150);
    assert.deepEqual(flight.touched, []);
    assert(flight.left < 180, `inside the contract's handoff distance (${flight.left})`);
    const later = flyFor(tow, 60);
    assert(later.left < 180, `and stays there (${later.left})`);
    assert.deepEqual(later.touched, []);
  }
});

test('the 47-A pilot rounds solid berth equipment and ignores painted decoration', () => {
  const rack = { id: 243, type: 'fx', alive: true, collides: true, pos: { x: 390, z: 160 }, radius: 90,
    data: { placeId: 'place_container_rack' }, physicsBody: { dynamic: false } };
  const solid = flyFor(towing({ dressing: [rack] }), 150);
  assert.deepEqual(solid.touched, []);
  assert(solid.left < 160);
  const open = towing(), painted = towing({ dressing: [{ ...rack, collides: false }] });
  flyFor(open, 30);
  flyFor(painted, 30);
  assert.deepEqual(painted.load.pos, open.load.pos);
});

test('after hostile fire the tow turns out of the debris lane toward Helios', () => {
  const { pilot, load, state, bus } = towing();
  pilot.pos = { x: 0, z: 0 };
  load.pos = { x: 92, z: 0 };
  state.scenario = { safeOpening: { response: 'refuse' } };
  const metrics = { hostileCombatFire: 0 };
  const route = create47aEncounter({ state, bus }, null, metrics, { snapshot: () => [] });
  const heading = () => {
    const from = { ...load.pos };
    const tow = { route, pilot, load, receiver: load, rocks: [], dressing: [], state, line: state.combat.attachments.byId.line };
    flyFor(tow, 20);
    return { x: load.pos.x - from.x, z: load.pos.z - from.z };
  };
  assert(heading().z > 0, 'keep crossing the gunner until the first shot');
  metrics.hostileCombatFire++;
  heading(); // turn 960 tons around
  const escape = heading();
  assert(escape.x > 0 && escape.z < 0, 'fly toward Helios, clear of the drifting rocks');
});

test('restoring a tow reads the restored load and winch without a new latch', () => {
  const tow = towing(), { route, load, state, line } = tow;
  flyFor(tow, 20);
  const restored = { ...load, id: 702, pos: { ...load.pos }, vel: { ...load.vel } };
  state.entityList[state.entityList.indexOf(load)] = restored;
  state.entities.delete(load.id);
  state.entities.set(restored.id, restored);
  state.combat.attachments.byId = { restored: { ...line, id: 'restored', targetId: restored.id } };
  const flight = flyFor({ ...tow, route, load: restored, line: state.combat.attachments.byId.restored }, 130);
  assert(flight.left < 160 && flight.peak < .75, JSON.stringify(flight));
});

test('a real threshold break still fails the campaign and says what led to it', () => {
  const { route, pilot, load, state, bus, line } = towing();
  const cuts = [];
  const helpers = { combatPhysics: { cutAttachment: ({ attachmentId }) => cuts.push(attachmentId) } };
  const attachments = createAttachmentService({ state, bus, helpers, catalog: createCombatCatalog() });
  state.tick = 13753;
  line.nearBreakWarned = true;
  bus.emit('tether:nearBreak', line);
  route.steer(state.tick, {});
  bus.emit('physics:impact', { aId: load.id, bId: 4, dp: 900 });
  state.tick = 13789;
  assert.equal(attachments.breakAttachment(line, 'threshold', pilot.id, { tension: 26310.75 }).ok, true);
  assert.deepEqual(cuts, ['line']);
  assert.throws(() => route.steer(state.tick, {}), /line broke \(threshold.*tick=13789.*:900.*warning=tick=13753/);
});

test('a lost load fails even between steering samples', () => {
  const { route, load } = towing();
  route.steer(30624, {});
  load.alive = false;
  assert.throws(() => route.steer(30625, {}), /lost evidence_spindle_47a/);
});
