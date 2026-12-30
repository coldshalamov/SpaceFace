// The staged Foundry's inner walls: a plain hall never changes, and a wall that stands closes its gap.
// Pure hall data and the hall's own readers, and one real run with the stamp.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUNDRY_WALL_MAX_HALF_WIDTH, FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryGateApproach, foundryGatehouseBay,
  foundryHallFieldSpot, foundryHallJoined, foundryHallOnPartition, foundryHallRoute, foundryInnerWalls,
  planFoundryHall, setFoundryHallWalls,
} from '../src/data/foundryHall.js';
import { FOUNDRY_SAFE_ROOMS, FOUNDRY_STAGE_PLACES, FOUNDRY_STAGES, FOUNDRY_WALLS, foundryWallStates } from '../src/data/foundryStages.js';
import { SWARM_FLOOR_PLANS } from '../src/data/swarmFloor.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { activeFoundryHall, ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { foundryCapitalSolidContact } from '../src/systems/foundryGate.js';
import { foundryBoostCrossing } from '../src/systems/swarmSafety.js';
import { mulberry32 } from '../src/core/rng.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { DT, bootFoundrySwarm } from './helpers/foundryHallRuntime.mjs';

const AT = { x: 300, z: -200 };
const LEVEL = { through: 14 };
const SHUT = foundryWallStates(LEVEL, 1);
const ALL_OPEN = foundryWallStates(null, 1);
const YARD_STACK = 'foundry_obstacle_104';
const staged = (states = SHUT) => {
  const hall = planFoundryHall({ at: AT });
  setFoundryHallWalls(hall, states);
  return hall;
};
const liveState = (telemetry = {}, wave = 0) => ({
  run: { kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, phase: 'arena_intro', wave, seed: 7, retireToken: 't', telemetry },
  playerId: 1, entities: new Map([[1, { pos: { x: 0, z: 0 } }]]), simTime: 0,
});
/** Hall-local: is this point inside something solid? */
const steelAt = (hall, x, z) => hall.solids.some((s) => Math.abs(x - s.local.x) <= s.halfX && Math.abs(z - s.local.z) <= s.halfZ);

test('with every wall open the hall is the plain hall, piece for piece, also after walls have stood in it', () => {
  const plain = planFoundryHall({ at: AT });
  assert.equal(plain.solids.length, 296);
  const untouched = planFoundryHall({ at: AT });
  assert.deepEqual(setFoundryHallWalls(untouched, ALL_OPEN), { added: [], removed: [] });
  assert.deepEqual(untouched, plain);
  const back = staged();
  assert.ok(back.solids.length > plain.solids.length);
  for (const { round, part } of FOUNDRY_STAGES) setFoundryHallWalls(back, foundryWallStates(LEVEL, round, part));
  setFoundryHallWalls(back, foundryWallStates(LEVEL, 11));
  assert.deepEqual({ ...back, version: 0 }, plain, 'the same pieces in the same order');
});

test('only a stamped run gets walls, and has them from the moment its hall exists', () => {
  const plain = ensureFoundryHall(liveState());
  assert.equal(plain.walls, null);
  assert.equal(plain.solids.length, 296);
  const first = ensureFoundryHall(liveState({ foundryLevel: LEVEL }));
  assert.ok(FOUNDRY_WALLS.every((wall) => first.walls[wall.id] === 'sleeping'));
  const later = ensureFoundryHall(liveState({ foundryLevel: { through: 4 } }, 4));
  assert.equal(later.walls.west_freight, 'open', 'a run resumed after round 4 finds its door down');
  assert.equal(later.walls.west_middle, 'sleeping');
});

test('a stamped run started on round 4 has its fuel wall down, its door up, and a body for every piece', async (t) => {
  const { runtime, state } = await bootFoundrySwarm({ startWave: 4, request: { foundryStages: 4 } });
  t.after(() => runtime.dispose());
  const hall = activeFoundryHall(state);
  assert.equal(hall.walls.fuel_wall, 'open');
  assert.equal(hall.walls.west_freight, 'live');
  assert.equal(hall.walls.west_middle, 'sleeping');
  const bodies = new Set(state.entityList.filter((e) => e.alive !== false).map((e) => e.data?.roomToyId));
  assert.deepEqual(hall.solids.filter((piece) => !bodies.has(piece.id)).map((piece) => piece.id), []);
});

test('a standing wall closes its whole gap with no seam, and an open one leaves it clear', () => {
  for (const stage of FOUNDRY_STAGES) {
    const states = foundryWallStates(LEVEL, stage.round, stage.part);
    const hall = staged(states);
    for (const wall of FOUNDRY_WALLS) {
      const x = wall.id === 'west_tunnel' ? wall.x - 24 : wall.x;
      const stands = states[wall.id] !== 'open';
      const past = stands ? 6 : -1; // into the wall at each end, or just inside the gap
      for (let z = wall.z - wall.half - past; z <= wall.z + wall.half + past; z += 0.5) {
        assert.equal(steelAt(hall, x, z), stands, `stage ${stage.number} ${wall.id} at ${z}`);
        if (Math.abs(z - wall.z) < wall.half - 20 && wall.id !== 'west_tunnel') {
          assert.equal(foundryHallOnPartition(hall, AT.x + x, AT.z + z, 10), stands, `${wall.id}: a hull at ${z}`);
          if (stands) assert.equal(foundryHallFieldSpot(hall, AT.x + x, AT.z + z, 10), false);
        }
      }
    }
  }
  for (const piece of foundryInnerWalls()) assert.ok(piece.halfWidth <= FOUNDRY_WALL_MAX_HALF_WIDTH, piece.id);
});

test('the yard and the Weighbridge are closed boxes with one way in on the inside and the freight gap behind', () => {
  // Walk the outline of each room just outside its floor, corners and all.
  const { yard } = FOUNDRY_STAGE_PLACES;
  const { weighbridge } = FOUNDRY_SAFE_ROOMS;
  const leaks = (hall, { x0, x1, z0, z1 }) => {
    const out = [];
    for (let x = x0 - 12; x <= x1 + 12; x += 1) for (const z of [z0 - 12, z1 + 12]) if (!steelAt(hall, x, z)) out.push([x, z]);
    for (let z = z0 - 12; z <= z1 + 12; z += 1) for (const x of [x0 - 12, x1 + 12]) if (!steelAt(hall, x, z)) out.push([x, z]);
    return out;
  };
  const shut = staged({ ...SHUT, [FOUNDRY_WEIGHBRIDGE_SHUTTER]: 'sleeping' });
  assert.deepEqual(leaks(shut, yard), []);
  assert.deepEqual(leaks(shut, weighbridge), []);
  const up = staged();
  assert.equal(up.walls[FOUNDRY_WEIGHBRIDGE_SHUTTER], 'open', 'the shutter is up unless told');
  assert.ok(leaks(up, weighbridge).every(([x, z]) => x === weighbridge.x0 - 12 && Math.abs(z - 800) <= 90));
  const blown = staged({ ...SHUT, fuel_wall: 'open' });
  assert.ok(leaks(blown, yard).every(([x]) => x === yard.x1 + 12));
  // Nothing stands in either room, by the moved stack, or where a ship sits on a shop pad.
  const inside = (box, s) => s.local.x + s.halfX > box.x0 && s.local.x - s.halfX < box.x1 && s.local.z + s.halfZ > box.z0 && s.local.z - s.halfZ < box.z1;
  for (const box of [yard, weighbridge]) assert.deepEqual(shut.solids.filter((s) => inside(box, s)).map((s) => s.id), []);
  const stack = shut.solids.find((s) => s.id === YARD_STACK);
  assert.ok(shut.solids.every((s) => s === stack || Math.hypot(Math.max(0, Math.abs(s.local.x - stack.local.x) - s.halfX - stack.halfX),
    Math.max(0, Math.abs(s.local.z - stack.local.z) - s.halfZ - stack.halfZ)) > 70), 'a ship fits all round it');
  const floor = SWARM_FLOOR_PLANS[FOUNDRY_ARENA_ID];
  for (const pad of [...floor.wallGuns, ...floor.crateSpots, floor.forge, ...floor.taps]) {
    assert.equal(foundryHallOnPartition(shut, AT.x + pad.dx, AT.z + pad.dz, 40), false, `pad ${pad.dx} ${pad.dz}`);
  }
});

test('a stack the pilot broke never comes back when the walls change', () => {
  const hall = staged();
  hall.solids.splice(hall.solids.findIndex((s) => s.id === YARD_STACK), 1);
  const { added, removed } = setFoundryHallWalls(hall, ALL_OPEN);
  assert.deepEqual(added, []);
  assert.ok(removed.length > 0);
  assert.equal(hall.solids.length, 295);
});

test('swapping one wall for another is seen by a list kept from the hall', () => {
  const state = liveState({ foundryLevel: LEVEL });
  const hall = ensureFoundryHall(state);
  const at = (id) => { const { x, z } = FOUNDRY_WALLS.find((wall) => wall.id === id); return { pos: { x: hall.at.x + x, z: hall.at.z + z }, radius: 60 }; };
  const touches = (id) => foundryCapitalSolidContact(state, { ...at(id), pos: { x: at(id).pos.x + 80, z: at(id).pos.z } }) !== null;
  setFoundryHallWalls(hall, { ...SHUT, west_freight: 'open' });
  assert.deepEqual([touches('west_freight'), touches('east_freight')], [false, true]);
  const { length } = hall.solids;
  const { added, removed } = setFoundryHallWalls(hall, { ...SHUT, east_freight: 'open' });
  assert.deepEqual([added.map((p) => p.wallId), removed.map((p) => p.wallId)], [['west_freight'], ['east_freight']]);
  assert.equal(hall.solids.length, length, 'the count is the same');
  assert.deepEqual([touches('west_freight'), touches('east_freight')], [true, false]);
  const { version } = hall;
  setFoundryHallWalls(hall, { ...SHUT, east_freight: 'open', fuel_wall: 'live' });
  assert.equal(hall.version, version, 'waking a wall moves nothing');
  assert.equal(hall.walls.fuel_wall, 'live');
});

// ---- the ways between the rooms -----------------------------------------------------------------

/** The hall's two answers as they were before it had inner walls, copied word for word. */
const PX = 1150, GAPS = [{ c: -1300, h: 190 }, { c: 0, h: 230 }, { c: 1420, h: 190 }, { c: 800, h: 90 }];
const oldRoom = (lx) => (lx < -PX ? -1 : lx > PX ? 1 : 0);
function oldOnPartition(hall, x, z, radius = 0) {
  const lx = x - hall.at.x;
  const lz = z - hall.at.z;
  const r = Math.max(0, Number(radius) || 0);
  if (Math.abs(Math.abs(lx) - PX) >= 24 + r) return false;
  return !GAPS.some((gap) => Math.abs(lz - gap.c) <= gap.h - r);
}
function oldRoute(hall, fromX, fromZ, toX, toZ, out) {
  const fx = fromX - hall.at.x;
  const fz = fromZ - hall.at.z;
  const tx = toX - hall.at.x;
  const tz = toZ - hall.at.z;
  const gate = hall.gateDoor;
  if (gate && foundryGatehouseBay(hall, fromX, fromZ, 0) && !foundryGatehouseBay(hall, toX, toZ, 0)) {
    out.x = gate.pos.x + 60 * gate.normal.x;
    out.z = Math.max(gate.pos.z - 40, Math.min(gate.pos.z + 40, fromZ));
    return true;
  }
  if (!(Math.abs(fx) <= 2600 && Math.abs(fz) <= 2000)) return false;
  const from = oldRoom(fx);
  const to = oldRoom(tx);
  if (from === to) return false;
  const lineX = (from === 0 ? to : from) * PX;
  const dir = lineX > fx ? 1 : -1;
  const span = tx - fx;
  const zCross = Math.abs(span) > 1e-6 ? fz + (tz - fz) * ((lineX - fx) / span) : fz;
  const gaps = GAPS.filter((gap) => gap.c !== 800);
  for (const gap of gaps) if (Math.abs(zCross - gap.c) <= gap.h - 56) return false;
  let best = null;
  let bestZ = 0;
  let bestCost = Infinity;
  for (const gap of gaps) {
    const lim = gap.h - 56;
    const z = Math.max(gap.c - lim, Math.min(gap.c + lim, zCross));
    const cost = Math.hypot(lineX - fx, z - fz) + Math.hypot(tx - lineX, tz - z);
    if (cost < bestCost) { bestCost = cost; best = gap; bestZ = z; }
  }
  const lim = best.h - 56;
  if (Math.abs(fz - best.c) <= lim) {
    out.x = hall.at.x + lineX + dir * 120;
    out.z = hall.at.z + fz;
  } else {
    out.x = hall.at.x + lineX - dir * 120;
    out.z = hall.at.z + bestZ;
  }
  return true;
}

/** Points all over the hall, and thick round the partitions, their gaps, the boxes and the shed. */
function points(seed) {
  const roll = mulberry32(seed);
  const near = [[-PX, -1300], [-PX, 0], [-PX, 800], [-PX, 1420], [PX, -1300], [PX, 0], [PX, 800], [PX, 1420], [-640, 710], [-1524, 800], [-360, 260]];
  return () => {
    if (roll() < 0.5) return { x: (roll() * 2 - 1) * 2650, z: (roll() * 2 - 1) * 2050 };
    const [x, z] = near[Math.floor(roll() * near.length)];
    return { x: x + (roll() * 2 - 1) * 300, z: z + (roll() * 2 - 1) * 330 };
  };
}

test('with everything open every route and wall answer is the one the hall gave before', () => {
  const next = points(4242);
  const plain = planFoundryHall({ at: AT });
  const back = staged();
  setFoundryHallWalls(back, ALL_OPEN);
  let routed = 0;
  for (let i = 0; i < 100000; i++) {
    const a = next(), b = next();
    const line = [AT.x + a.x, AT.z + a.z, AT.x + b.x, AT.z + b.z];
    const was = { x: NaN, z: NaN };
    const answer = oldRoute(plain, ...line, was);
    if (answer) routed++;
    for (const hall of [plain, back]) {
      const out = { x: NaN, z: NaN };
      assert.equal(foundryHallRoute(hall, ...line, out), answer);
      assert.ok(Object.is(out.x, was.x) && Object.is(out.z, was.z), `${line}`);
      assert.equal(foundryHallOnPartition(hall, line[0], line[1], i % 70), oldOnPartition(plain, line[0], line[1], i % 70));
      assert.equal(foundryHallJoined(hall, ...line), true);
    }
  }
  assert.ok(routed > 20000, `${routed} of them needed a way round`);
});

/** Fly a point the way the ships' own pilot does (levelRoute in tacticalAI.js) in steps of 12, and stop it dead at any inner wall, partition or shed wall. */
function fly(hall, from, to) {
  const walls = hall.solids.filter((s) => hall.innerWalls.includes(s) || s.side === 'partition_w' || s.side === 'partition_e' || s.hallPiece === 'gatehouse');
  const at = { x: from.x, z: from.z };
  const out = { x: 0, z: 0 };
  let far = 0;
  for (let step = 0; step < 2500; step++) {
    const line = [AT.x + at.x, AT.z + at.z, AT.x + to.x, AT.z + to.z];
    const goal = foundryGateApproach(hall, ...line, out) || foundryHallRoute(hall, ...line, out)
      ? { x: out.x - AT.x, z: out.z - AT.z } : to;
    const gap = Math.hypot(goal.x - at.x, goal.z - at.z);
    if (goal === to && gap < 12) return { arrived: true, at, far };
    if (gap < 1e-6) return { arrived: false, waits: true, at, far };
    const k = Math.min(1, 12 / gap);
    at.x += (goal.x - at.x) * k;
    at.z += (goal.z - at.z) * k;
    far += Math.min(12, gap);
    const hit = walls.find((s) => Math.abs(at.x - s.local.x) < s.halfX && Math.abs(at.z - s.local.z) < s.halfZ);
    if (hit) return { arrived: false, hit: hit.id, at, far };
  }
  return { arrived: false, at, far };
}

test('at every stage a pursuer gets there if a way is open, waits in front of a shut gap if not, and never flies into a wall', () => {
  const next = points(77);
  const clear = (hall, p, gap) => Math.abs(p.x) < 2560 && Math.abs(p.z) < 1960 && !foundryHallOnPartition(hall, AT.x + p.x, AT.z + p.z, gap)
    && !(Math.abs(p.x + 360) < 110 && Math.abs(p.z - 260) < 120);
  const seen = { arrived: 0, waits: 0 };
  const states = FOUNDRY_STAGES.map((stage) => foundryWallStates(LEVEL, stage.round, stage.part));
  states.push({ ...foundryWallStates(LEVEL, 4, 1, true), [FOUNDRY_WEIGHBRIDGE_SHUTTER]: 'sleeping' });
  for (const [i, table] of states.entries()) {
    const hall = staged(table);
    for (let n = 0; n < 200; n++) {
      const a = next(), b = next();
      if (!clear(hall, a, 14) || !clear(hall, b, 14)) continue;
      const joined = foundryHallJoined(hall, AT.x + a.x, AT.z + a.z, AT.x + b.x, AT.z + b.z);
      const flight = fly(hall, a, b);
      const what = `table ${i + 1}: ${JSON.stringify(a)} to ${JSON.stringify(b)} gave ${JSON.stringify(flight)}`;
      assert.equal(flight.hit, undefined, what);
      assert.equal(flight.arrived, joined, what);
      if (!joined) assert.equal(flight.waits, true, what);
      seen[joined ? 'arrived' : 'waits']++;
    }
  }
  assert.ok(seen.arrived > 600 && seen.waits > 600, JSON.stringify(seen));
});

test('the freight gap is a way through once it is open, and a box is entered by its mouth', () => {
  const route = (states, a, b) => {
    const hall = staged(states), out = { x: 0, z: 0 }, at = { ...a }, stops = [];
    while (stops.length < 12 && foundryHallRoute(hall, AT.x + at.x, AT.z + at.z, AT.x + b.x, AT.z + b.z, out)) {
      stops.push(at.x = out.x - AT.x, at.z = out.z - AT.z);
    }
    return stops;
  };
  const court = { x: 0, z: 700 }, melt = { x: -2000, z: 700 }, yard = { x: -900, z: 800 }, above = { x: -900, z: 1200 };
  const shut = route(foundryWallStates(LEVEL, 4), court, melt);
  assert.ok(shut.every((v, i) => i % 2 || v > -1150), `before the door falls nobody passes it: ${shut}`);
  const down = foundryWallStates(LEVEL, 4, 1, true);
  const through = route(down, court, melt);
  assert.ok(through.some((v, i) => i % 2 === 0 && v < -1150), `once it is down they come through: ${through}`);
  const [cornerX, cornerZ, mouthX, mouthZ] = route(down, above, yard);
  assert.ok(cornerX > -616 && cornerZ > 1024, 'round the corner of the low wall first');
  assert.ok(mouthX > -640 && mouthZ > 444 && mouthZ < 976, 'then in front of the way in');
  // No turning point stands in a machine.
  const machines = planFoundryHall().solids.filter((s) => s.hallPiece === 'obstacle');
  for (const [a, b] of [[above, yard], [above, { x: -900, z: 300 }], [{ x: -1300, z: 1200 }, { x: -1300, z: 300 }], [court, melt], [melt, court]]) {
    const stops = route(down, a, b);
    for (let i = 0; i < stops.length; i += 2) {
      const on = machines.find((s) => Math.abs(stops[i] - s.local.x) < s.halfX + 16 && Math.abs(stops[i + 1] - s.local.z) < s.halfZ + 16);
      assert.equal(on, undefined, `${stops[i]} ${stops[i + 1]} is on ${on?.id}`);
    }
  }
});

// Both sides of both boxes, and through the freight gap.
const ROUND_THE_BOXES = [
  [{ x: -900, z: 1250 }, { x: -900, z: 700 }], [{ x: -800, z: 130 }, { x: -900, z: 700 }],
  [{ x: -1400, z: 1250 }, { x: -1300, z: 700 }], [{ x: -1350, z: 300 }, { x: -1300, z: 700 }],
  [{ x: -1300, z: 300 }, { x: -1400, z: 1250 }], [{ x: -900, z: 370 }, { x: -900, z: 1250 }],
  [{ x: -900, z: 700 }, { x: -1300, z: 800 }],
].flatMap(([a, b]) => [[a, b], [b, a]]);

test('the way round a box leaves a Bruiser room beside every machine on it', () => {
  const { radius } = makeEnemySpawnSpec('bruiser_brawler', 4, { x: 0, z: 0 });
  assert.ok(radius >= 16, `a heavy hull: ${radius}`);
  const hall = staged(foundryWallStates(LEVEL, 4, 1, true));
  const machines = hall.solids.filter((s) => s.hallPiece === 'obstacle');
  assert.ok(machines.length > 20);
  const out = { x: 0, z: 0 };
  let legs = 0;
  for (const [a, b] of ROUND_THE_BOXES) {
    let at = a;
    for (let n = 0; n < 12 && foundryHallRoute(hall, AT.x + at.x, AT.z + at.z, AT.x + b.x, AT.z + b.z, out); n++) {
      const to = { x: out.x - AT.x, z: out.z - AT.z };
      const length = Math.hypot(to.x - at.x, to.z - at.z);
      for (let d = 0; d <= length; d += 2) {
        const x = at.x + (to.x - at.x) * d / length, z = at.z + (to.z - at.z) * d / length;
        const on = machines.find((s) => Math.hypot(Math.max(0, Math.abs(x - s.local.x) - s.halfX), Math.max(0, Math.abs(z - s.local.z) - s.halfZ)) < radius);
        assert.equal(on, undefined, `${JSON.stringify(a)} to ${JSON.stringify(b)}: the leg to ${JSON.stringify(to)} runs into ${on?.id} at ${x} ${z}`);
      }
      at = to;
      legs++;
    }
  }
  assert.ok(legs > 25, `${legs} legs flown`);
});

test('Bruisers above the yard get round to a pilot inside it', async (t) => {
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 4, request: { foundryStages: 4 } });
  t.after(() => runtime.dispose());
  const hall = activeFoundryHall(state);
  const physics = runtime.getSystem('physics');
  const seat = (e, x, z) => {
    Object.assign(e.pos, { x: hall.at.x + x, z: hall.at.z + z });
    Object.assign(e.vel, { x: 0, z: 0 });
  };
  const hold = () => { player.hull = player.hullMax; seat(player, -900, 700); physics.seatRelocatedPlayerBody(); };
  hold();
  let wasp = null;
  for (let i = 0; i < 300 && !wasp; i++) {
    runtime.step(DT);
    player.hull = player.hullMax;
    wasp = state.entityList.find((e) => e.type === 'ship' && e !== player && e.alive !== false && e.data?.runCohort);
  }
  assert.ok(wasp, 'the round has begun');
  const heavies = [-900, -850, -800].map((x) => {
    const e = runtime.spawn(makeEnemySpawnSpec('bruiser_brawler', 4, { x: hall.at.x + x, z: hall.at.z + 1250 }));
    for (const key of ['runCohort', 'missionTag', 'waveId', 'swarmWave', 'engagementPosture']) {
      if (wasp.data[key] !== undefined) e.data[key] = wasp.data[key];
    }
    return e;
  });
  const near = new Set();
  for (let i = 0; i < 1500 && near.size < 3; i++) {
    if (i % 20 === 0) hold();
    runtime.step(DT);
    for (const e of heavies) if (Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 260) near.add(e.id);
  }
  assert.equal(near.size, 3, `they stand at ${heavies.map((e) => [e.pos.x - hall.at.x, e.pos.z - hall.at.z].map(Math.round))}`);
});

test('round one: a pack meets a boosting pilot at a gap only while that gap is open', () => {
  const state = liveState({ foundryLevel: LEVEL });
  const hall = ensureFoundryHall(state);
  const pilot = { pos: { x: hall.at.x + 700, z: hall.at.z - 580 }, vel: { x: 500, z: 560 }, flags: {}, radius: 12, rot: 0 };
  const plain = planFoundryHall({ at: hall.at });
  assert.ok(foundryBoostCrossing(liveState(), pilot, plain), 'today the pack meets the run there');
  assert.equal(foundryBoostCrossing(state, pilot, hall), null, 'a shut gap is no passage');
});
