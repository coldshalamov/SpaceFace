// FOUNDRY-HALL-1 — Madame Kiln's Foundry is one closed machine hall per run.
//
// The rule these tests pin (owner, 2026-11-30): the hall is placed once per run and never moves
// between rounds; it is closed (no bearing leads out of it, and a pilot boosting at any bearing
// ends inside it); every arrival comes in through a blast door inside the hall, never outside it
// and never on top of the pilot; nothing the debris owner places lands outside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUNDRY_FLOOR_TOP_Y, FOUNDRY_HALL_DOORS, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z, FOUNDRY_HALL_START, FOUNDRY_PARTITION_X, FOUNDRY_TUNNEL_DEPTH, FOUNDRY_WALL_HALF_DEPTH, foundryHallContains, foundryHallEnclosed, planFoundryHall, rankFoundryDoors, foundryHallRoute, foundryHallOnPartition, FOUNDRY_PARTITION_GAPS, FOUNDRY_FREIGHT_LANE_Z, FOUNDRY_FREIGHT_STRIP_HALF, FOUNDRY_PORTAL_HALF_WIDTH,
  FOUNDRY_GATE_FACE_X, foundryGatehouseBay,
} from '../src/data/foundryHall.js';
import { GATE_BEARINGS } from '../src/data/swarmArenaLayout.js';
import { SWARM_MIN_ARRIVAL_WU } from '../src/data/swarmMode.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { SWARM_DEBRIS_TAG } from '../src/systems/swarmArena.js';
import { behindShutGate } from '../src/systems/foundryGate.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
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

test('the level is authored, five times the first hall, closed at every bearing, on one floor height', () => {
  const at = { x: -1234.5, z: 678.25 };
  const hall = planFoundryHall({ at });
  assert.deepEqual(hall, planFoundryHall({ at }), 'no RNG: the same anchor is the same hall');
  assert.equal(hall.floorTopY, FOUNDRY_FLOOR_TOP_Y);
  assert.ok(FOUNDRY_FLOOR_TOP_Y < 0 && FOUNDRY_FLOOR_TOP_Y > -40, 'the floor sits just under the play plane');
  // Owner 2026-11-30: a level about five times the width of the first closed hall (1040 x 800).
  assert.ok(FOUNDRY_HALL_HALF_X * 2 >= 5 * 1040 && FOUNDRY_HALL_HALF_Z * 2 >= 5 * 800, 'a level, not a room');
  const obstacles = hall.solids.filter((s) => s.hallPiece === 'obstacle');
  assert.ok(obstacles.length >= 60, `machinery fills the floor (${obstacles.length})`);
  for (const o of obstacles) assert.ok(foundryHallContains(hall, o.pos.x, o.pos.z, o.radius), `${o.id} stands inside`);
  // Every straight line out of the room meets a wall, a blast door or the end of a freight
  // tunnel (with a pilot-sized margin), so nothing can leave through a gap.
  const far = 2 * Math.hypot(FOUNDRY_HALL_HALF_X + FOUNDRY_TUNNEL_DEPTH + 120, FOUNDRY_HALL_HALF_Z + 120);
  for (const start of [{ x: 0, z: 0 }, FOUNDRY_HALL_START, { x: -1800, z: 900 }, { x: 2200, z: -1500 }]) {
    for (let i = 0; i < 1440; i++) {
      const a = (i / 1440) * Math.PI * 2;
      const p = { x: at.x + start.x, z: at.z + start.z };
      const q = { x: p.x + Math.cos(a) * far, z: p.z + Math.sin(a) * far };
      assert.ok(hall.solids.some((plate) => segmentHitsPlate(plate, p, q, 6)),
        `a line out of the room at ${(a * 180 / Math.PI).toFixed(2)} deg from ${start.x},${start.z} escapes`);
    }
  }
  // Blast doors around the perimeter and in the partitions' machine bays, never in the camera-side
  // south wall, each on a wall face and opening into the room.
  assert.ok(hall.doors.every((door) => door.side !== 'south'), 'no door opens onto the freight line');
  for (const door of hall.doors) {
    const lx = door.pos.x - at.x;
    const lz = door.pos.z - at.z;
    if (door.opening === true) {
      // Round one's gatehouse door: on the gatehouse's face, beside the start pocket.
      assert.equal(door, hall.gateDoor);
      assert.ok(Math.abs(lx - FOUNDRY_GATE_FACE_X) < 1e-9, 'the gate door is on the gatehouse face');
      continue;
    }
    const onOuter = Math.abs(Math.abs(lx) - FOUNDRY_HALL_HALF_X) < 1e-9 || Math.abs(Math.abs(lz) - FOUNDRY_HALL_HALF_Z) < 1e-9;
    const onPartition = Math.abs(Math.abs(Math.abs(lx) - FOUNDRY_PARTITION_X) - FOUNDRY_WALL_HALF_DEPTH) < 1e-9;
    assert.ok(onOuter || onPartition, `${door.id} sits on a wall face`);
    assert.ok(foundryHallContains(hall, door.pos.x + door.normal.x * 30, door.pos.z + door.normal.z * 30, 0),
      `${door.id} opens into the room`);
  }
  assert.equal(FOUNDRY_HALL_DOORS.length + 1, hall.doors.length, 'the perimeter doors plus the gatehouse door');
  assert.ok(hall.doors.length >= 12, 'doors all round the level');
  assert.ok(FOUNDRY_WALL_HALF_DEPTH >= 12, 'walls are thick enough to bank off');
});

test('a pack comes in by the door nearest the pilot; of several near ones, the asked side chooses', () => {
  const hall = planFoundryHall({ at: { x: 0, z: 0 } });
  const facing = (d, p) => -((d.pos.x - p.x) * d.normal.x + (d.pos.z - p.z) * d.normal.z) >= 0;
  const far = (d, p) => Math.hypot(d.pos.x - p.x, d.pos.z - p.z);
  for (const pilot of [FOUNDRY_HALL_START, { x: -1800, z: -900 }, { x: 1900, z: 900 }, { x: 0, z: -1500 }, { x: 1800, z: 600 }]) {
    for (const gate of Object.keys(GATE_BEARINGS)) {
      const b = GATE_BEARINGS[gate];
      const ranked = rankFoundryDoors(hall, pilot, { x: pilot.x + b.x * 220, z: pilot.z + b.z * 220 });
      assert.equal(ranked.length, hall.doors.length, 'every door is a candidate, the gatehouse too');
      const near = hall.doors.filter((d) => facing(d, pilot) && far(d, pilot) <= 600);
      if (near.length) {
        const turn = (d) => { const a = Math.atan2(d.pos.z - pilot.z, d.pos.x - pilot.x) - Math.atan2(b.z, b.x); return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); };
        assert.ok(near.includes(ranked[0]), `${gate} from ${pilot.x},${pilot.z}: ${ranked[0].id} is a near door`);
        assert.ok(near.every((d) => turn(d) >= turn(ranked[0]) - 1e-9), 'and the one closest to the asked side');
      } else {
        const best = Math.min(...hall.doors.filter((d) => facing(d, pilot)).map((d) => far(d, pilot)));
        assert.equal(far(ranked[0], pilot), best, 'nothing near: the nearest door that faces the pilot');
      }
    }
  }
  assert.equal(rankFoundryDoors(hall, FOUNDRY_HALL_START, { x: 900, z: 260 })[0], hall.gateDoor, 'from the start court that is the gatehouse');
  const out = { x: 0, z: 0 };
  assert.equal(foundryHallRoute(hall, -400, 200, 300, -400, out), true, 'a hull in the bay goes round no wall');
  assert.deepEqual(out, { x: FOUNDRY_GATE_FACE_X + 60, z: 220 }, 'it leaves by the door');
});

const packShips = (state) => state.entityList.filter((e) => e.alive !== false && e.type === 'ship' && e.data?.runCohort === 'survival');

test('round two: the whole opening pack stands behind the shut door and bursts out together', { timeout: 240_000 }, async (t) => {
  const { FOUNDRY_GATE_OPEN_S } = await import('../src/systems/foundryGate.js');
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 2 });
  t.after(() => runtime.dispose());
  const hall = activeFoundryHall(state);
  const seen = new Map();
  for (let i = 0; i < 9 * 60; i++) {
    player.hull = player.hullMax = 1e7;
    runtime.step(DT);
    for (const e of packShips(state)) {
      const inBay = foundryGatehouseBay(hall, e.pos.x, e.pos.z, 0);
      let r = seen.get(e.id);
      if (!r) seen.set(e.id, r = { born: i, bay: inBay, out: null });
      if (r.out == null && !inBay && (e.pos.x - hall.gateDoor.pos.x) * hall.gateDoor.normal.x > 0) r.out = i;
    }
  }
  // The rear group is due 80 ticks behind the front one: it joins its mates behind the same door.
  const pack = [...seen.values()].filter((r) => r.born < FOUNDRY_GATE_OPEN_S * 60);
  assert.ok(pack.length >= 8, `both Wasp groups wait together (${pack.length})`);
  for (const r of pack) {
    assert.ok(r.bay, 'each is lifted into the gatehouse bay');
    assert.ok(r.out != null && r.out >= FOUNDRY_GATE_OPEN_S * 60 - 3, `none flies through the shut door (tick ${r.out})`);
    assert.ok(r.out <= 6 * 60, `they burst out as one, none stuck against the shed (tick ${r.out})`);
  }
});

test('round three in the far wing: each pack is one tight knot at one door of that wing', { timeout: 240_000 }, async (t) => {
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 3 });
  t.after(() => runtime.dispose());
  const hall = activeFoundryHall(state);
  const park = { x: hall.at.x + 1800, z: hall.at.z + 560 };
  const step = () => {
    player.hull = player.hullMax = 1e7;
    player.pos.x = park.x; player.pos.z = park.z; player.vel.x = 0; player.vel.z = 0;
    runtime.step(DT);
  };
  const seen = new Set(packShips(state).map((e) => e.id));
  const packs = [];
  for (let i = 0; i < 6 * 60; i++) {
    step();
    const batches = new Map();
    for (const e of packShips(state)) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      const key = e.data.ai.wingId;
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key).push({ x: e.pos.x, z: e.pos.z, r: e.radius });
    }
    packs.push(...batches.values());
  }
  // Round three's lone Dart and the file behind it always use the gatehouse.
  const groups = packs.filter((pack) => pack.length > 1 && !foundryGatehouseBay(hall, pack[0].x, pack[0].z, 0));
  assert.ok(groups.length >= 2, `packs arrived in the wing (${packs.map((p) => p.length)})`);
  for (const pack of groups) {
    const doorOf = (s) => hall.doors.reduce((a, d) => (Math.hypot(s.x - d.pos.x, s.z - d.pos.z) < Math.hypot(s.x - a.pos.x, s.z - a.pos.z) ? d : a));
    const door = doorOf(pack[0]);
    assert.ok(door.pos.x - hall.at.x > FOUNDRY_PARTITION_X, `${door.id} is in the pilot's wing`);
    for (const s of pack) assert.equal(doorOf(s), door, 'one pack, one door');
    for (const axis of ['x', 'z']) {
      const span = Math.max(...pack.map((s) => s[axis] + s.r)) - Math.min(...pack.map((s) => s[axis] - s.r));
      assert.ok(span <= 121, `the knot spans ${Math.round(span)} on ${axis}`);
    }
  }
});

test('live Foundry run: one fixed hall, arrivals through its doors, mass inside, no way out', async (t) => {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ seed: 4242 });
  t.after(() => runtime.dispose());
  const hall = activeFoundryHall(state);
  assert.ok(hall, 'a Foundry Swarm run has a hall from its first round');
  const arena = runtime.getSystem('survivalArena');
  const firstAt = { ...hall.at };
  const hallSolids = state.entityList.filter((e) => e.alive !== false && e.data?.foundryHallPiece);
  assert.equal(hallSolids.length, hall.solids.length, 'every wall, partition, tunnel piece and machine is a live solid');
  assert.ok(hallSolids.every((e) => e._noMesh === true), 'the level is drawn by the Foundry set, not one mesh per piece');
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
      if (state.run.phase === 'draft') bus.emit('run:draftResolved', {});
      if (state.run.phase === 'wave_intro') bus.emit('run:waveIntroComplete', {});
      steer(state, player, Math.cos(a), Math.sin(a), { boost: true });
      runtime.step(DT);
    }
    assert.ok(foundryHallEnclosed(hall, player.pos.x, player.pos.z, 0),
      `boosting at ${(a * 180 / Math.PI).toFixed(0)} deg left the pilot at ${(player.pos.x - hall.at.x).toFixed(0)},${(player.pos.z - hall.at.z).toFixed(0)}`);
    assertInside(`boost ${k}`);
    assert.notEqual(state.run.phase, 'inactive', 'the run is still in the same hall');
  }

  // A new round is installed in the same room: the hall does not follow the pilot.
  const plan = { arenaPhase: 'shutter_slow', packages: [], schedule: [{ gateGroup: 'rear', count: 4, atTick: 0, packageIndex: 0 }] };
  arena._teardown('wave_cleared');
  arena._onWavePlanned({ wave: 2, plan });
  assert.equal(activeFoundryHall(state), hall, 'the same hall');
  assert.deepEqual(hall.at, firstAt, 'the hall did not move');
  for (const solid of hallSolids) {
    if (!solid.data.foundryBreach) assert.ok(solid.alive !== false, `${solid.data.roomToyId} still stands`);
  }
  for (const toy of arena.diagnostics().toyIds) {
    const body = state.entityList.find((e) => e.alive !== false && e.data?.roomToyId === toy && !e.data.foundryHallPiece);
    if (body) assert.ok(foundryHallContains(hall, body.pos.x, body.pos.z, 0), `round toy ${toy} stands inside the hall`);
  }
  assert.equal(state.entityList.filter((e) => e.alive !== false && e.data?.foundryHallPiece).length, hall.solids.length,
    'no second set of walls');
  runtime.destroy?.();
});

test('a pursuer routes through the partition gaps, never into a partition', () => {
  const hall = planFoundryHall({ at: { x: 300, z: -200 } });
  const out = { x: 0, z: 0 };
  const w = (x, z) => ({ x: hall.at.x + x, z: hall.at.z + z });
  // Same room, or a straight line through a gap: fly straight.
  let a = w(0, 0); let b = w(-600, 400);
  assert.equal(foundryHallRoute(hall, a.x, a.z, b.x, b.z, out), false);
  a = w(0, 0); b = w(1800, 0);
  assert.equal(foundryHallRoute(hall, a.x, a.z, b.x, b.z, out), false, 'the middle gap is on the line');
  // Main floor to a wing behind solid partition: line up on the near side of a gap first...
  a = w(920, -570); b = w(1800, 300);
  assert.equal(foundryHallRoute(hall, a.x, a.z, b.x, b.z, out), true);
  assert.ok(out.x - hall.at.x < FOUNDRY_PARTITION_X, 'the first waypoint is on the near side');
  const gap = FOUNDRY_PARTITION_GAPS.find((g) => Math.abs(out.z - hall.at.z - g.c) < g.h);
  assert.ok(gap && gap.c !== FOUNDRY_FREIGHT_LANE_Z, 'it lines up on a real gap, never the freight line');
  // ...then, lined up, on through the gap: either the straight line now threads it, or the
  // waypoint is on the far side.
  const lined = { x: out.x, z: out.z };
  const next = foundryHallRoute(hall, lined.x, lined.z, b.x, b.z, out) ? { x: out.x, z: out.z } : b;
  if (next !== b) assert.ok(next.x - hall.at.x > FOUNDRY_PARTITION_X, 'lined up, the waypoint is past the partition');
  const crossT = (hall.at.x + FOUNDRY_PARTITION_X - lined.x) / (next.x - lined.x);
  const crossZ = lined.z + (next.z - lined.z) * crossT;
  assert.ok(!foundryHallOnPartition(hall, hall.at.x + FOUNDRY_PARTITION_X, crossZ, 12), 'the leg through clears the partition');
  // Wing to wing crosses its own partition first.
  a = w(-1800, 900); b = w(1800, -900);
  assert.equal(foundryHallRoute(hall, a.x, a.z, b.x, b.z, out), true);
  assert.ok(out.x - hall.at.x < -FOUNDRY_PARTITION_X, 'the west wing body lines up on the west partition');
});

test('live Foundry run: every arrival reaches a pilot parked in a wing', { timeout: 240_000 }, async (t) => {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ startWave: 3 });
  t.after(() => runtime.dispose());
  player.hull = player.hullMax = 1e7;
  const hall = activeFoundryHall(state);
  assert.ok(hall);
  const park = { x: hall.at.x + 1800, z: hall.at.z + 300 };
  for (let i = 0; i < 40 * 60; i++) {
    player.hull = 1e7;
    player.pos.x = park.x; player.pos.z = park.z; player.vel.x = 0; player.vel.z = 0;
    runtime.step(DT);
  }
  const cohort = state.entityList.filter((e) => e.alive !== false && e.type === 'ship' && e.id !== player.id
    && e.data && e.data.runCohort != null);
  assert.ok(cohort.length > 3, `the round is live (${cohort.length})`);
  for (const e of cohort) {
    assert.ok(e.pos.x - hall.at.x > FOUNDRY_PARTITION_X,
      `${e.data.defId} ${e.id} reached the east wing (at ${Math.round(e.pos.x - hall.at.x)}, ${Math.round(e.pos.z - hall.at.z)})`);
  }
});

test('round one: the pack is lifted into the gatehouse, pours out the door on camera and waits round the crate until the pilot shoots', { timeout: 240_000 }, async (t) => {
  const { FOUNDRY_GATE_OPEN_S, FOUNDRY_OPENING_LANES } = await import('../src/systems/foundryGate.js');
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 1 });
  t.after(() => runtime.dispose());
  player.hull = player.hullMax = 1e7;
  const hall = activeFoundryHall(state);
  const door = hall.gateDoor;
  assert.ok(door, 'the level has a gatehouse door');
  const start = { x: player.pos.x, z: player.pos.z };
  const toDoor = Math.hypot(door.pos.x - start.x, door.pos.z - start.z);
  assert.ok(toDoor >= 250 && toDoor <= 340, `the gate door is beside the start pocket (${Math.round(toDoor)} WU)`);
  const cohort = () => state.entityList.filter((e) => e.alive !== false && e.type === 'ship' && e.id !== player.id
    && e.data && e.data.runCohort === 'survival');
  // The first pack is in the bay, behind the closed door.
  runtime.step(DT);
  const first = cohort();
  assert.ok(first.length >= 1, 'round one has its opening pack');
  for (const e of first) assert.ok(foundryGatehouseBay(hall, e.pos.x, e.pos.z, 0), `wasp ${e.id} waits in the gatehouse bay`);
  // It stays in the bay while the door's lamps spin up and the leaves grind open...
  for (let i = 0; i < Math.floor((FOUNDRY_GATE_OPEN_S - 0.4) * 60); i++) { player.hull = 1e7; runtime.step(DT); }
  for (const e of first) assert.ok(foundryGatehouseBay(hall, e.pos.x, e.pos.z, 0), 'nobody leaves before the door stands open');
  // ...then pours out and holds just inside the room, on camera, while the pilot has not acted.
  for (let i = 0; i < 6 * 60; i++) { player.hull = 1e7; runtime.step(DT); }
  const waiting = (when) => {
    const lanes = new Set();
    for (const e of first) {
      const at = FOUNDRY_OPENING_LANES.findIndex((l) => Math.hypot(e.pos.x - start.x - l.x, e.pos.z - start.z - l.z) < 26);
      assert.ok(at >= 0, `${when}: wasp ${e.id} waits in a lane (${Math.round(e.pos.x - start.x)}, ${Math.round(e.pos.z - start.z)})`);
      lanes.add(at);
    }
    assert.equal(lanes.size, first.length, `${when}: each has its own lane`);
  };
  waiting('nobody has acted');
  assert.equal(player.hull, 1e7, 'nothing hits the pilot meanwhile');
  // A tap on the stick is not a fight: three seconds on, all of them still wait.
  noteSwarmPilotAction(state);
  for (let i = 0; i < 3 * 60; i++) runtime.step(DT);
  waiting('three seconds after a first tap');
  assert.equal(player.hull, 1e7, 'nor after the tap');
  // The pilot shoots: the pack comes.
  state.input.fire = true;
  state.input.actions.fire = true;
  for (let i = 0; i < 10; i++) { player.hull = 1e7; runtime.step(DT); }
  state.input.fire = false;
  state.input.actions.fire = false;
  let closest = Infinity;
  for (let i = 0; i < 4 * 60; i++) {
    player.hull = 1e7;
    runtime.step(DT);
    for (const e of cohort()) closest = Math.min(closest, Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z));
  }
  assert.ok(closest < 120, `once the pilot acts the pack closes (${Math.round(closest)} WU)`);
});

for (const [who, taps, at] of [['taps a key', true, 6], ['does nothing', false, 20]]) {
  test(`round one: a pilot who ${who} is met after ${at} s, not before`, { timeout: 240_000 }, async (t) => {
    const { runtime, state, player } = await bootFoundrySwarm({ startWave: 1 });
    t.after(() => runtime.dispose());
    for (let i = 0; i < 3 * 60; i++) runtime.step(DT);
    if (taps) noteSwarmPilotAction(state);
    const from = taps ? state.simTime : state.simTime - 3;
    let came = null;
    const freed = () => state.entityList.some((e) => e.alive !== false && e.data?.foundryGateLane != null && e.data.foundryGateDone === true);
    for (let i = 0; i < 24 * 60 && came == null; i++) {
      player.hull = player.hullMax;
      runtime.step(DT);
      if (freed()) came = state.simTime - from;
    }
    assert.ok(came != null && Math.abs(came - at) < 0.5, `the pack comes at ${came}`);
  });
}

test('round one: a pilot who acts at once still sees the pack wait for the door, then come out through its mouth', { timeout: 240_000 }, async (t) => {
  const { FOUNDRY_GATE_OPEN_S } = await import('../src/systems/foundryGate.js');
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 1 });
  t.after(() => runtime.dispose());
  player.hull = player.hullMax = 1e7;
  const hall = activeFoundryHall(state);
  const door = hall.gateDoor;
  const seen = new Map();
  for (let i = 0; i < 8 * 60; i++) {
    player.hull = 1e7;
    state.input.fire = true;
    state.input.actions.fire = true;
    runtime.step(DT);
    const now = (i + 1) * DT;
    for (const e of state.entityList) {
      if (e.alive === false || e.type !== 'ship' || e.id === player.id || !e.data || e.data.runCohort !== 'survival') continue;
      const inBay = foundryGatehouseBay(hall, e.pos.x, e.pos.z, 0);
      let r = seen.get(e.id);
      if (!r) { r = { born: now, bay: inBay, exit: null }; seen.set(e.id, r); }
      if (r.bay && !inBay && r.exit == null) {
        const along = (e.pos.x - door.pos.x) * door.along.x + (e.pos.z - door.pos.z) * door.along.z;
        r.exit = { t: now, along };
      }
    }
  }
  state.input.fire = false;
  state.input.actions.fire = false;
  const opening = [...seen.values()].filter((r) => r.bay && r.born <= 2 * DT);
  assert.ok(opening.length >= 1, 'round one opens with a pack in the gatehouse bay');
  for (const r of opening) {
    assert.ok(r.exit, 'every hull of the opening pack comes out of the bay');
    assert.ok(r.exit.t - r.born >= FOUNDRY_GATE_OPEN_S - 0.05, `nobody leaves before the door stands open (${r.exit.t.toFixed(2)} s)`);
    assert.ok(r.exit.t - r.born <= FOUNDRY_GATE_OPEN_S + 4, `and nobody lingers in the bay (${r.exit.t.toFixed(2)} s)`);
    assert.ok(Math.abs(r.exit.along) <= door.halfWidth, `it comes out through the door's mouth (${Math.round(r.exit.along)} WU off centre)`);
  }
});

test('round one: the Rope cannot take a ship through the shut door, and can once it is out', { timeout: 240_000 }, async (t) => {
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 1 });
  t.after(() => runtime.dispose());
  const wasp = state.entityList.find((e) => e.alive !== false && e.data?.runCohort === 'survival');
  const press = () => {
    state.input.aimWorld = { x: wasp.pos.x, z: wasp.pos.z };
    state.input.tetherPointer = { active: true, x: wasp.pos.x, z: wasp.pos.z };
    state.input.actions.tetherFire = true;
    runtime.step(DT);
    state.input.actions.tetherFire = false;
    for (let i = 0; i < 12; i++) runtime.step(DT);
    return state.player.tether?.active ? state.player.tether.targetId : null;
  };
  for (let i = 0; i < 6; i++) runtime.step(DT);
  assert.ok(behindShutGate(state, wasp));
  assert.notEqual(press(), wasp.id);
  for (let i = 0; i < 6 * 60 && behindShutGate(state, wasp); i++) runtime.step(DT);
  for (let i = 0; i < 60; i++) runtime.step(DT);
  if (state.player.tether?.active) { state.input.actions.tetherCut = true; runtime.step(DT); state.input.actions.tetherCut = false; }
  for (let i = 0; i < 60; i++) runtime.step(DT);
  player.pos.x = wasp.pos.x + 90; player.pos.z = wasp.pos.z;
  runtime.step(DT);
  assert.equal(press(), wasp.id);
});

test('round five: a pilot crowding the gate door never leaves the boss shut in the bay', { timeout: 300_000 }, async (t) => {
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 5 });
  t.after(() => runtime.dispose());
  player.hull = player.hullMax = 1e7;
  const hall = activeFoundryHall(state);
  const door = hall.gateDoor;
  const boss = () => state.entityList.find((e) => e.alive !== false && e.data && e.data.missionTag === 'capital_boss');
  // The pilot parks right in front of the gate door's mouth: no seat ring is reachable at first.
  const hold = { x: door.pos.x + door.normal.x * 100, z: door.pos.z + door.normal.z * 100 };
  const step = (n) => {
    for (let i = 0; i < n; i++) {
      player.hull = 1e7;
      player.pos.x = hold.x; player.pos.z = hold.z; player.vel.x = 0; player.vel.z = 0;
      runtime.step(DT);
    }
  };
  step(1);
  const b = boss();
  assert.ok(b, 'round five has its capital boss');
  assert.ok(foundryGatehouseBay(hall, b.pos.x, b.pos.z, 0), 'the boss is lifted into the gatehouse bay');
  let outAt = null;
  for (let s = 1; s <= 20 && outAt == null; s++) {
    step(60);
    if (!foundryGatehouseBay(hall, b.pos.x, b.pos.z, 0)) outAt = s;
  }
  assert.ok(outAt != null, `the boss comes out of the bay (still at ${Math.round(b.pos.x - hall.at.x)}, ${Math.round(b.pos.z - hall.at.z)})`);
  const leg = b.data.foundryCapitalLeg;
  assert.ok(leg && leg.phase, 'the boss is on a level leg');
});

test('round five: the boss comes through the gatehouse, seats a few hundred WU off the pilot and follows a far pilot', { timeout: 300_000 }, async (t) => {
  const { FOUNDRY_CAPITAL_SEAT_WU, FOUNDRY_CAPITAL_RESEAT_S } = await import('../src/systems/foundryGate.js');
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 5 });
  t.after(() => runtime.dispose());
  player.hull = player.hullMax = 1e7;
  const hall = activeFoundryHall(state);
  const start = { x: player.pos.x, z: player.pos.z };
  const boss = () => state.entityList.find((e) => e.alive !== false && e.data && e.data.missionTag === 'capital_boss');
  let hold = start;
  const step = (n) => {
    for (let i = 0; i < n; i++) {
      player.hull = 1e7;
      player.pos.x = hold.x; player.pos.z = hold.z; player.vel.x = 0; player.vel.z = 0;
      runtime.step(DT);
    }
  };
  step(1);
  const b = boss();
  assert.ok(b, 'round five has its capital boss');
  assert.ok(foundryGatehouseBay(hall, b.pos.x, b.pos.z, 0), 'the boss is lifted into the gatehouse bay');
  let closest = Infinity;
  for (let s = 0; s < 24; s++) {
    step(60);
    closest = Math.min(closest, Math.hypot(b.pos.x - start.x, b.pos.z - start.z));
  }
  const seated = Math.hypot(b.pos.x - start.x, b.pos.z - start.z);
  assert.ok(!foundryGatehouseBay(hall, b.pos.x, b.pos.z, 0), 'it came out through the door');
  assert.ok(Math.abs(seated - FOUNDRY_CAPITAL_SEAT_WU) < 70, `it holds about a seat's distance off the pilot (${Math.round(seated)} WU)`);
  assert.ok(closest > Number(b.radius) + 60, `its leg never sweeps over the pilot (closest ${Math.round(closest)} WU)`);
  // The pilot leaves for the far side of the main floor: the boss re-seats toward them.
  hold = { x: hall.at.x + 700, z: hall.at.z - 1100 };
  const before = Math.hypot(b.pos.x - hold.x, b.pos.z - hold.z);
  step(Math.ceil((FOUNDRY_CAPITAL_RESEAT_S + 20) * 60));
  const after = Math.hypot(b.pos.x - hold.x, b.pos.z - hold.z);
  assert.ok(after < before - 400, `the boss follows a far pilot along open floor (${Math.round(before)} -> ${Math.round(after)} WU)`);
});

test('the freight line stays within one short flight of the opening fight', () => {
  assert.ok(Math.abs(FOUNDRY_FREIGHT_LANE_Z - FOUNDRY_HALL_START.z) <= 600, 'the freight line stays within one short flight of the opening fight');
});

test('no side-wall door overlaps the freight line portal band', () => {
  const lo = FOUNDRY_FREIGHT_LANE_Z - FOUNDRY_PORTAL_HALF_WIDTH - 24;
  const hi = FOUNDRY_FREIGHT_LANE_Z + FOUNDRY_PORTAL_HALF_WIDTH + 24;
  for (const door of FOUNDRY_HALL_DOORS) {
    if (door.side !== 'west' && door.side !== 'east') continue;
    assert.ok(door.along + 56 < lo || door.along - 56 > hi, `${door.id} (${door.along - 56}..${door.along + 56}) stays clear of the portal band ${lo}..${hi}`);
  }
});

test('the optic fuse berth stays clear of the freight strip', () => {
  const berthZ = 498;
  const berthR = 230;
  const gap = Math.abs(berthZ - FOUNDRY_FREIGHT_LANE_Z) - berthR - FOUNDRY_FREIGHT_STRIP_HALF;
  assert.ok(gap >= 36, `the berth disc clears the crush strip by at least 36 WU (${gap})`);
});
