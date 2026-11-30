// FOUNDRY-HALL-1 — Madame Kiln's Foundry is one closed machine hall per run.
//
// The rule these tests pin (owner, 2026-11-30): the hall is placed once per run and never moves
// between rounds; it is closed (no bearing leads out of it, and a pilot boosting at any bearing
// ends inside it); every arrival comes in through a blast door inside the hall, never outside it
// and never on top of the pilot; nothing the debris owner places lands outside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUNDRY_FLOOR_TOP_Y, FOUNDRY_HALL_DOORS, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z, FOUNDRY_HALL_START,
  FOUNDRY_TUNNEL_DEPTH, FOUNDRY_WALL_HALF_DEPTH, foundryHallContains, foundryHallEnclosed, planFoundryHall, rankFoundryDoors,
} from '../src/data/foundryHall.js';
import { GATE_BEARINGS } from '../src/data/swarmArenaLayout.js';
import { SWARM_MIN_ARRIVAL_WU } from '../src/data/swarmMode.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { SWARM_DEBRIS_TAG } from '../src/systems/swarmArena.js';
import { bootFoundrySwarm, DT, steer } from './helpers/foundryHallRuntime.mjs';

/** Segment p->q against an oriented box (plate) inflated by `pad`, in the XZ plane. */
function segmentHitsPlate(plate, p, q, pad) {
  const n = plate.normal;
  const t = { x: -n.z, z: n.x };
  const hw = plate.halfWidth + pad;
  const hd = plate.halfDepth + pad;
  const toLocal = (pt) => {
    const dx = pt.x - plate.pos.x;
    const dz = pt.z - plate.pos.z;
    return { u: dx * t.x + dz * t.z, v: dx * n.x + dz * n.z };
  };
  const a = toLocal(p);
  const b = toLocal(q);
  let t0 = 0;
  let t1 = 1;
  for (const [s, e, h] of [[a.u, b.u, hw], [a.v, b.v, hd]]) {
    const d = e - s;
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(s) > h) return false;
      continue;
    }
    let ta = (-h - s) / d;
    let tb = (h - s) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

test('the hall is authored, closed at every bearing, and its floor is one named height', () => {
  const at = { x: -1234.5, z: 678.25 };
  const hall = planFoundryHall({ at });
  assert.deepEqual(hall, planFoundryHall({ at }), 'no RNG: the same anchor is the same hall');
  assert.equal(hall.floorTopY, FOUNDRY_FLOOR_TOP_Y);
  assert.ok(FOUNDRY_FLOOR_TOP_Y < 0 && FOUNDRY_FLOOR_TOP_Y > -40, 'the floor sits just under the play plane');
  // Every straight line out of the room meets a wall, a blast door or the end of a freight
  // tunnel (with a pilot-sized margin), so nothing can leave through a gap.
  const far = 2 * Math.hypot(FOUNDRY_HALL_HALF_X + FOUNDRY_TUNNEL_DEPTH + 120, FOUNDRY_HALL_HALF_Z + 120);
  for (const start of [{ x: 0, z: 0 }, FOUNDRY_HALL_START, { x: -400, z: 300 }, { x: 450, z: -350 }]) {
    for (let i = 0; i < 1440; i++) {
      const a = (i / 1440) * Math.PI * 2;
      const p = { x: at.x + start.x, z: at.z + start.z };
      const q = { x: p.x + Math.cos(a) * far, z: p.z + Math.sin(a) * far };
      assert.ok(hall.solids.some((plate) => segmentHitsPlate(plate, p, q, 6)),
        `a line out of the room at ${(a * 180 / Math.PI).toFixed(2)} deg from ${start.x},${start.z} escapes`);
    }
  }
  // A blast door for every Swarm gate but 'rear' (the south wall is the camera-side bulwark with
  // the freight line along it, so it carries none), on the inner face, facing the room.
  assert.deepEqual(hall.doors.map((door) => door.gate).sort(),
    Object.keys(GATE_BEARINGS).filter((gate) => gate !== 'rear').sort());
  assert.ok(hall.doors.every((door) => door.side !== 'south'), 'no door opens onto the freight line');
  for (const door of hall.doors) {
    const lx = door.pos.x - at.x;
    const lz = door.pos.z - at.z;
    assert.ok(Math.abs(Math.abs(lx) - FOUNDRY_HALL_HALF_X) < 1e-9 || Math.abs(Math.abs(lz) - FOUNDRY_HALL_HALF_Z) < 1e-9,
      `${door.id} sits on the wall's inner face`);
    assert.ok(foundryHallContains(hall, door.pos.x + door.normal.x * 30, door.pos.z + door.normal.z * 30, 0),
      `${door.id} opens into the room`);
  }
  assert.equal(FOUNDRY_HALL_DOORS.length, 7);
  assert.ok(FOUNDRY_WALL_HALF_DEPTH >= 12, 'walls are thick enough to bank off');
});

test('a gate is answered by its own door unless the pilot is standing in front of it', () => {
  const hall = planFoundryHall({ at: { x: 0, z: 0 } });
  const pilot = { x: 0, z: 150 };
  for (const gate of Object.keys(GATE_BEARINGS)) {
    const b = GATE_BEARINGS[gate];
    const ranked = rankFoundryDoors(hall, pilot, { x: pilot.x + b.x * 220, z: pilot.z + b.z * 220 }, gate);
    if (gate === 'rear') assert.ok(['sw', 'se'].includes(ranked[0].gate), 'the rear gate comes in low on a side wall');
    else assert.equal(ranked[0].gate, gate);
    assert.equal(ranked.length, 7);
  }
});

test('live Foundry run: one fixed hall, arrivals through its doors, mass inside, no way out', async () => {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ seed: 4242 });
  const hall = activeFoundryHall(state);
  assert.ok(hall, 'a Foundry Swarm run has a hall from its first round');
  const arena = runtime.getSystem('survivalArena');
  const firstAt = { ...hall.at };
  const hallSolids = state.entityList.filter((e) => e.alive !== false && e.data?.foundryHallPiece);
  assert.equal(hallSolids.length, hall.solids.length, 'every wall, door seal and tunnel piece is a live solid');
  assert.ok(Math.hypot(player.pos.x - (hall.at.x + FOUNDRY_HALL_START.x), player.pos.z - (hall.at.z + FOUNDRY_HALL_START.z)) < 1,
    'the pilot starts in the hall\'s start pocket');

  // Every hostile admitted into the round arrives at a blast door, inside the room, clear of the pilot.
  const arrivals = [];
  const seen = new Set();
  const capture = () => {
    for (const e of state.entityList) {
      if (!e || e.alive === false || e.type !== 'ship' || seen.has(e.id) || e.data?.runCohort !== 'survival') continue;
      seen.add(e.id);
      arrivals.push({ id: e.id, x: e.pos.x, z: e.pos.z, r: e.radius, pilot: { x: player.pos.x, z: player.pos.z } });
    }
  };
  const loose = () => state.entityList.filter((e) => e && e.alive !== false && e.pos && !e.data?.foundryHallPiece
    && ['ship', 'asteroid', 'wreck', 'drone', 'pickup', 'station'].includes(e.type));
  // A body in contact with a wall may sit up to its own radius past the inner face; anything
  // further out has gone through steel.
  const touching = (e) => Math.abs(e.pos.x - hall.at.x) <= FOUNDRY_HALL_HALF_X + (e.radius || 0)
    && Math.abs(e.pos.z - hall.at.z) <= FOUNDRY_HALL_HALF_Z + (e.radius || 0);
  const assertInside = (label) => {
    for (const e of loose()) {
      assert.ok(foundryHallEnclosed(hall, e.pos.x, e.pos.z, 0) || touching(e),
        `${label}: ${e.type} ${e.id} at ${(e.pos.x - hall.at.x).toFixed(0)},${(e.pos.z - hall.at.z).toFixed(0)} is outside the hall`);
    }
  };
  capture();
  for (let i = 0; i < 60 * 20; i++) {
    runtime.step(DT);
    capture();
    if (i % 60 === 0) assertInside(`t=${(i / 60).toFixed(0)}s`);
  }
  capture();
  const unique = [...new Map(arrivals.map((a) => [a.id, a])).values()];
  assert.ok(unique.length >= 3, `the round admitted hostiles (${unique.length})`);
  for (const a of unique) {
    const door = hall.doors.reduce((best, d) => (Math.hypot(a.x - d.pos.x, a.z - d.pos.z)
      < Math.hypot(a.x - best.pos.x, a.z - best.pos.z) ? d : best), hall.doors[0]);
    const fromDoor = Math.hypot(a.x - door.pos.x, a.z - door.pos.z);
    assert.ok(foundryHallContains(hall, a.x, a.z, a.r), `arrival ${a.id} is inside the hall`);
    assert.ok(fromDoor <= 260, `arrival ${a.id} came in at ${door.id} (${fromDoor.toFixed(0)} WU from it)`);
    assert.ok(Math.hypot(a.x - a.pilot.x, a.z - a.pilot.z) >= SWARM_MIN_ARRIVAL_WU,
      `arrival ${a.id} never materialises on top of the pilot`);
  }
  const debris = state.entityList.filter((e) => e.alive !== false && e.data?.[SWARM_DEBRIS_TAG]);
  assert.ok(debris.length > 0, 'the hall has loose mass to throw');

  // Boost at every bearing: the pilot ends every run inside the hall. (The pilot is made
  // tough enough to survive eight boost slams into steel: the wall law still bites.)
  player.hull = player.hullMax = 1e7;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2;
    for (let i = 0; i < 60 * 4; i++) {
      steer(state, player, Math.cos(a), Math.sin(a), { boost: true });
      runtime.step(DT);
    }
    assert.ok(foundryHallEnclosed(hall, player.pos.x, player.pos.z, 0),
      `boosting at ${(a * 180 / Math.PI).toFixed(0)} deg left the pilot at ${(player.pos.x - hall.at.x).toFixed(0)},${(player.pos.z - hall.at.z).toFixed(0)}`);
    assertInside(`boost ${k}`);
    assert.equal(state.run.phase, 'active', 'the round is still being fought');
  }

  // A new round is installed in the same room: the hall does not follow the pilot.
  const plan = { arenaPhase: 'shutter_slow', packages: [], schedule: [{ gateGroup: 'rear', count: 4, atTick: 0, packageIndex: 0 }] };
  arena._teardown('wave_cleared');
  arena._onWavePlanned({ wave: 2, plan });
  assert.equal(activeFoundryHall(state), hall, 'the same hall');
  assert.deepEqual(hall.at, firstAt, 'the hall did not move');
  for (const solid of hallSolids) assert.ok(solid.alive !== false, `${solid.data.roomToyId} still stands`);
  for (const toy of arena.diagnostics().toyIds) {
    const body = state.entityList.find((e) => e.alive !== false && e.data?.roomToyId === toy && !e.data.foundryHallPiece);
    if (body) assert.ok(foundryHallContains(hall, body.pos.x, body.pos.z, 0), `round toy ${toy} stands inside the hall`);
  }
  assert.equal(state.entityList.filter((e) => e.alive !== false && e.data?.foundryHallPiece).length, hall.solids.length,
    'no second set of walls');
  runtime.destroy?.();
});
