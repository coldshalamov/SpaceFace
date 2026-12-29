// Fly the opening round on the public course. The fixture supplies the same helm
// axes used by the pilot and a cursor for F. Neither hull nor load is repositioned,
// given an impulse or made invulnerable. Control shots come after the flight.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CRYO_START, cryoLevelZoneAt } from '../src/data/cryoLevel.js';
import { FOUNDRY_HALL_START } from '../src/data/foundryHall.js';
import { LAGRANGE_START } from '../src/data/lagrangeLevel.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { bootFoundrySwarm, DT, steer } from './helpers/foundryHallRuntime.mjs';

const foundry = {
  arenaId: 'helios_core', start: FOUNDRY_HALL_START, shelf: [-30, 175], goal: [-45, -670],
  cut: 123, ticks: 320, plate: 'foundry_plate_1', axis: 'x', sign: -1, offset: -88, range: 108,
};
const lagrange = {
  arenaId: 'lagrange_crucible', start: LAGRANGE_START, shelf: [-10, 405], goal: [-1310, 525],
  cut: 187, ticks: 340, plate: 'jaw-south-hull', axis: 'z', sign: 1, offset: 255, range: 255,
};
const cryo = {
  arenaId: 'cryo_drift', start: CRYO_START, shelf: [-665, 345], goal: [1610, 690],
  cut: 85, ticks: 680, plate: 'place_io_reach_wreck-hull', axis: 'x', sign: 1, offset: 290, range: 240,
};

const distance = (a, [x, z]) => Math.hypot(a.pos.x - x, a.pos.z - z);
const speed = body => Math.hypot(body.vel.x, body.vel.z);

async function run(t, room) {
  const { arenaId, start, shelf, goal, ticks } = room;
  const { runtime, state, bus, player } = await bootFoundrySwarm({
    seed: SWARM_ARCADE_SEEDS[arenaId], arenaId, hullId: 'ship_kestrel', start,
  });
  t.after(() => runtime.dispose());
  const plate = state.entityList.find(e => e.alive && e.data?.roomToyId === room.plate);
  assert.ok(plate, room.plate);
  const rock = state.entityList.find(e => e.alive && e.type === 'asteroid' && distance(e, shelf) < 2);
  assert.ok(rock, 'the starting pocket supplies the throw');
  const throwId = rock.id, throws = [], rides = [], returns = [];
  bus.on('massline:throw', e => { if (e.payloadId === throwId) throws.push(e); });
  bus.on('lagrange:ride', e => { if (e.entityId === throwId) rides.push(e); });
  bus.on('lagrange:slingshot', e => { if (e.entityId === throwId && e.round) returns.push(speed(rock)); });
  const { input } = state;
  const track = [];
  function step() {
    runtime.step(DT);
    track.push({ pilot: { ...player.pos }, load: rock.alive && rock.id === throwId ? { ...rock.pos } : null });
  }
  function tapLine() {
    input.tetherPointer = { x: rock.pos.x, z: rock.pos.z, active: true, screenX: 515, screenY: 342 };
    input.actions.tetherFire = true;
    step();
    input.actions.tetherFire = false;
    input.tetherPointer = null;
    step();
  }
  tapLine();
  assert.equal(state.player.tether?.targetId, throwId);
  for (let i = 0; i < ticks && distance(player, goal) > 35; i++) {
    const { pos, rot } = player;
    steer(state, { pos, rot }, goal[0] - pos.x, goal[1] - pos.z, { boost: true });
    if (i === room.cut) {
      assert.equal(state.player.tether?.targetId, throwId);
      tapLine();
    }
    step();
  }
  assert.equal(state.run?.phase, 'active');
  assert.ok(player.alive && distance(player, goal) <= 35, 'reach the far side in the opening round');
  assert.equal(throws.length, 1);
  assert.equal(throws[0].physicsEarned, true);
  assert.ok(throws[0].exitSpeed > 250);
  t.diagnostic(arenaId + ' · released at ' + Math.round(throws[0].exitSpeed) + ' WU/s · crossed in '
    + (track.length * DT).toFixed(1) + ' s');

  // Two parallel bullets. One tackles the face and one takes the actual opening.
  // At the Foundry the thrown rock can intercept another shot beside the bank.
  const { axis, sign, range } = room, side = axis === 'x' ? 'z' : 'x';
  const hits = new Map();
  bus.on('projectile:hit', e => hits.set(e.projectileId, e.targetId));
  function shoot(offset) {
    const pos = { [axis]: plate.pos[axis] - sign * range, [side]: plate.pos[side] + offset };
    return runtime.spawn({
      type: 'projectile', pos, vel: { [axis]: sign * 700, [side]: 0 }, ownerId: player.id, team: player.team,
      collides: true, radius: 0.7, ttl: 1, data: { damage: 1, damageType: 'kinetic', kind: 'bullet',
        weaponId: 'wpn_pulse_laser_s', maxDistance: 650, spawnPos: { ...pos } },
    });
  }
  const blockedId = shoot(0).id, clear = shoot(room.offset), clearId = clear.id;
  let extraId;
  if (room === foundry) {
    assert.ok(rock.alive && rock.pos.z < plate.pos.z - 100 && rock.pos.z > plate.pos.z - 175);
    extraId = shoot(rock.pos.z - plate.pos.z).id;
  }
  Object.assign(input, { moveX: 0, moveZ: 0, turnIntent: 0, brake: true, boost: false });
  Object.assign(input.actions, { brake: true, boost: false });
  for (let i = 0; i < Math.ceil(2 * range / (700 * DT)) + 1; i++) step();
  assert.equal(hits.get(blockedId), plate.id, 'solid cover intercepts the control shot');
  assert.ok(!hits.has(clearId) && clear.alive && clear.id === clearId
    && sign * (clear.pos[axis] - plate.pos[axis]) > 0.8 * range, 'the opening passes the parallel shot');
  if (room === foundry) assert.equal(hits.get(extraId), throwId, 'the rock itself provides moving cover');
  if (room === lagrange) {
    for (let i = 0; i < 360 && !returns.length; i++) step();
    assert.equal(rides.length, 1);
    assert.equal(returns.length, 1);
    assert.ok(returns[0] > 1.4 * throws[0].exitSpeed, 'a full orbit returns the ore faster');
    t.diagnostic('one lap · ' + Math.round(returns[0]) + ' WU/s');
  }
  return track;
}

test('Foundry · launch the gate rock beside the west bank and cut left of the central post', async t => {
  const track = await run(t, foundry);
  assert.ok(track.some(({ pilot }) => Math.abs(pilot.z + 285) < 15 && pilot.x > -150 && pilot.x < -20));
  assert.ok(track.some(({ load }) => load && Math.abs(load.z + 65) < 15 && load.x > -245 && load.x < -140));
});

test('Lagrange · thread the broken keel, round the southern jaw and return the ore in one orbit', async t => {
  const track = await run(t, lagrange);
  for (const body of ['pilot', 'load']) {
    assert.ok(track.some(({ [body]: p }) => p && Math.abs(p.x + 320) < 15 && p.z > 250 && p.z < 550));
  }
  assert.ok(track.some(({ pilot }) => Math.abs(pilot.x + 1050) < 15 && pilot.z > 380 && pilot.z < 540));
});

test('Cryo · throw through the reactor and follow the rock back into warmth', async t => {
  const track = await run(t, cryo);
  const crossing = body => track.findIndex(({ [body]: p }) => p && Math.abs(p.x - 1095) < 15
    && Math.abs(p.z - 640) < 85 && cryoLevelZoneAt(p.x, p.z) === 'insulated');
  assert.ok(track.some(({ pilot }) => cryoLevelZoneAt(pilot.x, pilot.z) === 'cold'));
  assert.ok(crossing('load') > 0 && crossing('pilot') > crossing('load'));
});
