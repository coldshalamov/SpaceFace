// Fly the opening round on the public course. The fixture supplies the same helm
// axes used by the pilot and a cursor for F. Neither hull nor load is repositioned,
// given an impulse or made invulnerable. Control shots come after the flight.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { CRYO_START, cryoLevelZoneAt } from '../../src/data/cryoLevel.js';
import { FOUNDRY_HALL_START } from '../../src/data/foundryHall.js';
import { LAGRANGE_START } from '../../src/data/lagrangeLevel.js';
import { SWARM_ARCADE_SEEDS } from '../../src/data/swarmLadder.js';
import { bootFoundrySwarm, DT, steer } from './foundryHallRuntime.mjs';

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

export const courses = { foundry, lagrange, cryo };
const point = e => e?.alive && [e.pos.x, e.pos.z, e.vel.x, e.vel.z].map(Math.round);

export async function flyCourse(name, { cut = courses[name].cut, boostAt = 0 } = {}) {
  const room = courses[name], { arenaId, start, shelf, goal, ticks } = room;
  const seed = SWARM_ARCADE_SEEDS[arenaId];
  const game = await bootFoundrySwarm({ seed, arenaId, hullId: 'ship_kestrel', start });
  try {
    const { runtime, state, bus, player } = game;
    const plate = state.entityList.find(e => e.alive && e.data?.roomToyId === room.plate);
    assert.ok(plate, room.plate);
    const rock = state.entityList.find(e => e.alive && e.type === 'asteroid' && distance(e, shelf) < 2);
    assert.ok(rock, 'the starting pocket supplies the throw');
    const throwId = rock.id, generation = rock.occupantGeneration;
    const exists = () => rock.alive && rock.id === throwId && rock.occupantGeneration === generation;
    const held = () => state.player.tether?.active ? state.player.tether.targetId : null;
    const at = state.tick, track = [], { input } = state;
    const row = { name, seed, arenaId, wave: 1, cut, boostAt, goal, throwId, generation,
      plateId: plate.id, impacts: [], throws: [], rides: 0, returns: [], path: [] };
    const tick = () => state.tick - at;
    const sample = () => ({ tick: tick(), pilot: point(player), load: exists() ? point(rock) : null, held: held() });
    bus.on('massline:throw', e => {
      if (e.payloadId === throwId) row.throws.push({ tick: tick(), exitSpeed: e.exitSpeed, physicsEarned: e.physicsEarned });
    });
    bus.on('lagrange:ride', e => { if (e.entityId === throwId) row.rides++; });
    bus.on('lagrange:slingshot', e => { if (e.entityId === throwId && e.round) row.returns.push(speed(rock)); });
    bus.on('physics:impact', e => {
      if (row.impacts.length >= 10 || !(e.preSolveClosingSpeed > 5) || (e.aId !== throwId && e.bId !== throwId)) return;
      const other = state.entities.get(e.aId === throwId ? e.bId : e.aId);
      row.impacts.push([tick(), other?.data?.roomToyId || other?.type, Math.round(e.preSolveClosingSpeed)]);
    });
    function step() {
      const before = held();
      runtime.step(DT);
      track.push({ pilot: { ...player.pos }, load: exists() ? { ...rock.pos } : null });
      if (tick() % 30 === 0) row.path.push(sample());
      if (before === throwId && held() !== throwId) row.lost ??= sample();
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
    row.caught = sample();
    if (held() !== throwId) return row;
    for (let i = 0; i < ticks && distance(player, goal) > 35; i++) {
      const { pos, rot } = player;
      steer(state, { pos, rot }, goal[0] - pos.x, goal[1] - pos.z, { boost: i >= boostAt });
      if (i === cut) {
        row.release = sample();
        if (held() !== throwId || !exists()) return row;
        tapLine();
      }
      step();
    }
    row.arrival = { ...sample(), phase: state.run?.phase, alive: player.alive, gap: distance(player, goal) };
    if (!player.alive || state.run.phase !== 'active' || !row.throws.length) return row;
    const side = room.axis === 'x' ? 'z' : 'x';
    if (exists()) row.beside = rock.pos[side] - plate.pos[side];
    // Compare two parallel bullets at the fixed plate. Only the Foundry
    // adds a third shot to ask if the moving rock can itself stop it.
    const { axis, sign, range } = room;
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
    const extraId = room === foundry && exists() ? shoot(row.beside).id : null;
    Object.assign(input, { moveX: 0, moveZ: 0, turnIntent: 0, brake: true, boost: false });
    Object.assign(input.actions, { brake: true, boost: false });
    for (let i = 0; i < Math.ceil(2 * range / (700 * DT)) + 1; i++) step();
    row.blocked = hits.get(blockedId);
    row.clear = !hits.has(clearId) && clear.alive && clear.id === clearId
      && sign * (clear.pos[axis] - plate.pos[axis]) > 0.8 * range;
    if (extraId != null) row.movingCover = hits.get(extraId);
    if (room === lagrange) for (let i = 0; i < 360 && !row.returns.length; i++) step();
    row.gates = crossings(name, track);
    return row;
  } finally { game.runtime.dispose(); }
}

function crossings(name, track) {
  if (name === 'foundry') return {
    pilot: track.findIndex(({ pilot }) => Math.abs(pilot.z + 285) < 15 && pilot.x > -150 && pilot.x < -20),
    load: track.findIndex(({ load }) => load && Math.abs(load.z + 65) < 15 && load.x > -245 && load.x < -140),
  };
  if (name === 'lagrange') {
    const crossing = body => track.findIndex(({ [body]: p }) => p && Math.abs(p.x + 320) < 15 && p.z > 250 && p.z < 550);
    return { pilot: crossing('pilot'), load: crossing('load'),
      jaw: track.findIndex(({ pilot }) => Math.abs(pilot.x + 1050) < 15 && pilot.z > 380 && pilot.z < 540) };
  }
  const crossing = body => track.findIndex(({ [body]: p }) => p && Math.abs(p.x - 1095) < 15
    && Math.abs(p.z - 640) < 85 && cryoLevelZoneAt(p.x, p.z) === 'insulated');
  return { pilot: crossing('pilot'), load: crossing('load'),
    cold: track.findIndex(({ pilot }) => cryoLevelZoneAt(pilot.x, pilot.z) === 'cold') };
}

export function checkCourse(row) {
  const room = courses[row.name];
  assert.equal(row.caught.held, row.throwId, 'F caught the opening rock');
  assert.equal(row.release?.held, row.throwId, 'the same rock is on the line at the cut');
  assert.ok(row.arrival?.phase === 'active' && row.arrival.alive && row.arrival.gap <= 35,
    'reach the far side in the opening round');
  assert.equal(row.throws.length, 1);
  assert.equal(row.throws[0].physicsEarned, true);
  assert.ok(row.throws[0].exitSpeed > 250, 'leave at speed');
  assert.equal(row.blocked, row.plateId, 'solid cover intercepts the control shot');
  assert.equal(row.clear, true, 'the opening passes the parallel shot');
  if (room === foundry) {
    assert.ok(row.beside < -100 && row.beside > -175, 'the rock clears the shoulder of the bank');
    assert.equal(row.movingCover, row.throwId, 'the rock itself provides moving cover');
  }
  if (room === lagrange) {
    assert.equal(row.rides, 1, 'ride once');
    assert.equal(row.returns.length, 1, 'complete the orbit');
    assert.ok(row.returns[0] > 1.4 * row.throws[0].exitSpeed, 'a full orbit returns the ore faster');
    assert.ok(row.gates.jaw >= 0, 'clear the southern jaw');
  }
  if (room === cryo) {
    assert.ok(row.gates.cold >= 0, 'enter the cold channel');
    assert.ok(row.gates.load > 0 && row.gates.pilot > row.gates.load, 'rock crosses into warmth first');
  }
  assert.ok(row.gates.pilot >= 0 && row.gates.load >= 0, 'the ship and its load both cross the opening');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failures = [];
  for (const [name, room] of Object.entries(courses)) {
    const cases = [{}, ...[-8, 8, -20, 20, -36, -55].map(d => ({ cut: room.cut + d })), { boostAt: 18 }];
    for (const [i, settings] of cases.entries()) {
      const row = await flyCourse(name, settings);
      try { checkCourse(row); } catch (error) {
        if (error.code !== 'ERR_ASSERTION') throw error;
        row.missed = error.message.split('\n')[0];
        if (!i) failures.push(name + ' ' + row.missed);
      }
      console.log(JSON.stringify({ ...row, control: !i }));
      if (!row.missed || !process.argv.includes('--compare')) break;
    }
  }
  assert.deepEqual(failures, [], 'check the named opening routes');
}
