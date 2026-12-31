// Fly the opening round on the public course. The fixture supplies the same helm
// axes used by the pilot and a cursor for F. Neither hull nor load is repositioned,
// given an impulse or made invulnerable. Control shots come after the flight.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { CRYO_START, cryoLevelZoneAt } from '../../src/data/cryoLevel.js';
import { FOUNDRY_HALL_START } from '../../src/data/foundryHall.js';
import { LAGRANGE_CORE, LAGRANGE_START } from '../../src/data/lagrangeLevel.js';
import { startLagrangeRide } from '../../src/systems/lagrangeCrucible.js';
import { SWARM_ARCADE_SEEDS } from '../../src/data/swarmLadder.js';
import { bootFoundrySwarm, DT, steer } from './foundryHallRuntime.mjs';

const foundry = {
  arenaId: 'helios_core', start: FOUNDRY_HALL_START, shelf: [-30, 175], goal: [-45, -670],
  // Lead the load west, then release while it is still swinging toward the bank.
  opening: { via: [-220, -65], until: 42, cut: 70 }, directCut: 123,
  ticks: 320, plate: 'foundry_plate_1', axis: 'x', sign: -1, offset: -88, range: 108,
};
const lagrange = {
  arenaId: 'lagrange_crucible', start: LAGRANGE_START, shelf: [-10, 405], goal: [-1310, 525],
  // Keep the ore south of the keel debris, then release on its tangent to the core.
  opening: { via: [-320, 470], until: 85, boostAt: 0, cut: 'jaw' }, directCut: 187,
  ticks: 340, plate: 'jaw-south-hull', axis: 'z', sign: 1, offset: 255, range: 255,
};
const cryo = {
  arenaId: 'cryo_drift', start: CRYO_START, shelf: [-665, 345], goal: [1610, 690],
  // Let the swing straighten into the warm lane before letting go.
  opening: { cut: 92 }, directCut: 85,
  ticks: 680, plate: 'place_io_reach_wreck-hull', axis: 'x', sign: 1, offset: 290, range: 240,
};

const distance = (a, [x, z]) => Math.hypot(a.pos.x - x, a.pos.z - z);
const speed = body => Math.hypot(body.vel.x, body.vel.z);

export const courses = { foundry, lagrange, cryo };
const point = e => e?.alive && [e.pos.x, e.pos.z, e.vel.x, e.vel.z].map(Math.round);

const xy = e => e?.pos && [Math.round(e.pos.x), Math.round(e.pos.z)];

// Keep the original straight flight, its cut sweep and the delayed boost
// as controls. A comparison never substitutes for a failing named flight.
export function courseControls(name) {
  const room = courses[name];
  const cases = [0, -8, 8, -20, 20, -36, -55].map(d => ({ cut: room.directCut + d }));
  cases.push({ cut: room.directCut, boostAt: 18 });
  if (room === foundry) {
    // The direct run has already carried the load east of the opening by t90.
    // Lead west first, then turn back toward the original finish.
    for (const [x, until] of [[-140, 45], [-220, 42], [-160, 61], [-210, 55]]) {
      for (const cut of [88, 103, 123, 70]) cases.push({ via: [x, -65], until, cut });
    }
    // Delay acceleration too. The direct throw overshoots the bank by arrival.
    for (const boostAt of [24, 36, 50]) {
      for (const cut of [85, 107]) cases.push({ via: [-175, -65], until: 55, boostAt, cut });
    }
  } else if (room === lagrange) {
    // A late cut cannot save ore lost to debris at t74. Try the near edge
    // and then the middle of the keel opening before heading to the jaw.
    for (const z of [380, 420, 470]) {
      for (const boostAt of [0, 18, 35]) cases.push({ via: [-320, z], until: 85, boostAt, cut: 'jaw' });
    }
  } else {
    // At t93 the load clips the wreck and a ship catches the parallel shot.
    for (const cut of [92, 91, 90, 94, 95, 89]) cases.push({ cut });
    for (const boostAt of [4, 8, 12]) cases.push({ cut: 93, boostAt });
  }
  return [room.opening, ...cases.filter(settings => !isDeepStrictEqual(settings, room.opening))];
}

export function atSouthernJaw(rock) {
  const dx = rock.pos.x - LAGRANGE_CORE.x, dz = rock.pos.z - LAGRANGE_CORE.z;
  return Math.abs(dx) < 115 && dz > 350 && dz < 545 && speed(rock) > 250
    && !!startLagrangeRide(dx, dz, rock.vel.x, rock.vel.z);
}

export async function flyCourse(name, { cut = courses[name].directCut, boostAt = 0, via, until } = courses[name].opening) {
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
      plateId: plate.id, plate: xy(plate), via, until, impacts: [], throws: [], rides: 0, returns: [], path: [] };
    const tick = () => state.tick - at;
    const sample = () => ({ tick: tick(), pilot: point(player), load: exists() ? point(rock) : null, held: held() });
    bus.on('massline:throw', e => {
      if (e.payloadId === throwId && (e.payloadGeneration == null || e.payloadGeneration === generation)) {
        row.throws.push({ tick: tick(), exitSpeed: e.exitSpeed, physicsEarned: e.physicsEarned });
      }
    });
    bus.on('lagrange:ride', e => { if (e.entityId === throwId && exists()) row.rides++; });
    bus.on('lagrange:slingshot', e => { if (e.entityId === throwId && e.round && exists()) row.returns.push(speed(rock)); });
    bus.on('physics:impact', e => {
      if (row.impacts.length >= 10 || !(e.preSolveClosingSpeed > 5) || (e.aId !== throwId && e.bId !== throwId)) return;
      const life = e.aId === throwId ? e.aGeneration : e.bGeneration;
      if (life != null && life !== generation) return;
      const other = state.entities.get(e.aId === throwId ? e.bId : e.aId);
      row.impacts.push([tick(), other?.data?.roomToyId || other?.type, Math.round(e.preSolveClosingSpeed),
        xy(rock), xy(other), other?.id]);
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
    function finish() {
      row.gates = crossings(name, track);
      // Even a miss can cross the gate plane, outside its playable opening.
      const axis = room === foundry ? 'z' : 'x';
      const plane = room === foundry ? -65 : room === lagrange ? -320 : 1095;
      const index = track.findIndex(({ load }) => load && Math.abs(load[axis] - plane) < 15);
      if (index >= 0) row.loadAtGate = { tick: index + 1, at: xy({ pos: track[index].load }) };
      return row;
    }
    tapLine();
    row.caught = sample();
    if (held() !== throwId) return finish();
    for (let i = 0; i < ticks && distance(player, goal) > 35; i++) {
      const { pos, rot } = player;
      const aim = via && i < until ? via : goal;
      steer(state, { pos, rot }, aim[0] - pos.x, aim[1] - pos.z, { boost: i >= boostAt });
      if (cut === 'jaw' && !row.release && (held() !== throwId || !exists())) return finish();
      if (i === cut || (cut === 'jaw' && !row.release && atSouthernJaw(rock))) {
        row.release = sample();
        if (held() !== throwId || !exists()) return finish();
        tapLine();
      }
      step();
    }
    row.arrival = { ...sample(), phase: state.run?.phase, alive: player.alive, gap: distance(player, goal) };
    if (!player.alive || state.run.phase !== 'active' || !row.throws.length) return finish();
    const side = room.axis === 'x' ? 'z' : 'x';
    if (exists()) row.beside = rock.pos[side] - plate.pos[side];
    // Compare two parallel bullets at the fixed plate. Only the Foundry
    // adds a third shot to ask if the moving rock can itself stop it.
    const { axis, sign, range } = room;
    const hits = new Map();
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
    bus.on('projectile:hit', e => {
      hits.set(e.projectileId, e.targetId);
      if (e.projectileId === clearId) {
        const target = state.entities.get(e.targetId);
        row.clearHit = { tick: tick(), id: e.targetId, kind: target?.data?.roomToyId || target?.type, at: xy(target) };
      }
    });
    Object.assign(input, { moveX: 0, moveZ: 0, turnIntent: 0, brake: true, boost: false });
    Object.assign(input.actions, { brake: true, boost: false });
    for (let i = 0; i < Math.ceil(2 * range / (700 * DT)) + 1; i++) step();
    row.blocked = hits.get(blockedId);
    row.clear = !hits.has(clearId) && clear.alive && clear.id === clearId
      && sign * (clear.pos[axis] - plate.pos[axis]) > 0.8 * range;
    if (!row.clear) row.clearEnd = { id: clearId, tick: tick(), at: clear.id === clearId ? xy(clear) : null,
      alive: clear.alive && clear.id === clearId, requiredWU: 0.8 * range,
      pastPlateWU: clear.id === clearId ? Math.round(sign * (clear.pos[axis] - plate.pos[axis])) : null };
    if (extraId != null) row.movingCover = hits.get(extraId);
    if (room === lagrange) for (let i = 0; i < 360 && !row.returns.length; i++) step();
    return finish();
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
  for (const name of Object.keys(courses)) {
    let namedPassed = false;
    for (const [i, settings] of courseControls(name).entries()) {
      const row = await flyCourse(name, settings);
      try { checkCourse(row); } catch (error) {
        if (error.code !== 'ERR_ASSERTION') throw error;
        row.missed = error.message.split('\n')[0];
        if (!i) failures.push(name + ' ' + row.missed);
      }
      const label = !i ? 'named flight' : i === 1 ? 'original straight flight' : 'comparison';
      const summary = [name, label, row.via && 'via ' + row.via + ' to t' + row.until,
        'boost ' + row.boostAt, 'cut ' + (row.cut === 'jaw' && row.release ? 'jaw t' + row.release.tick : row.cut),
        row.throws[0] && Math.round(row.throws[0].exitSpeed) + ' WU/s',
        row.loadAtGate && 'at gate ' + row.loadAtGate.at, 'load / pilot ' + row.gates.load + ' / ' + row.gates.pilot,
        !row.throws.length && row.lost && 'lost t' + row.lost.tick,
        row.clearHit && 'shot hit ' + (row.clearHit.kind || row.clearHit.id), row.missed || 'through'].filter(Boolean).join(' · ');
      console.log(JSON.stringify({ ...row, control: !i, summary }));
      if (!process.argv.includes('--compare')) break;
      // Show the old straight flight alongside a success. Only search for
      // another approach if both the named and straight flights missed.
      if (!i) namedPassed = !row.missed;
      else if (namedPassed || !row.missed) break;
    }
  }
  assert.deepEqual(failures, [], 'check the named opening routes');
}
