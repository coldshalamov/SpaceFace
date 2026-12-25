// BOSS-UNSTICK-1 — the round-five Iron Maw never wedges on a Foundry pillar.
//
// The rule these tests pin: a capital's seat must be reachable by the straight run the level
// actually flies (every hall solid cleared by the boss's own radius), and a boss that has come to
// rest against steel while its orders are still pushing it backs off one and a half radii along
// the contact normal and takes a different seat. The first test places the boss on the far side
// of a pillar from a parked pilot (the run-1 look) and reads the result off the real fixed-step
// runtime twice; the second drives the level rule directly and checks the back-off state itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootFoundrySwarm, DT } from './helpers/foundryHallRuntime.mjs';
import { activeFoundryHall, ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { foundryCapitalSeat } from '../src/systems/foundryGate.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { foundryHallFieldSpot } from '../src/data/foundryHall.js';

/** A hall solid's world XZ footprint; plates carry half extents in their own axis frame. */
function solidBox(piece) {
  let hx = Number(piece.halfX);
  let hz = Number(piece.halfZ);
  if (!Number.isFinite(hx) || !Number.isFinite(hz)) {
    const w = Number(piece.halfWidth) || Number(piece.radius) || 0;
    const d = Number(piece.halfDepth) || w;
    const alongX = !piece.normal || Math.abs(piece.normal.z) > 0.5;
    hx = alongX ? w : d;
    hz = alongX ? d : w;
  }
  return { x: piece.pos.x, z: piece.pos.z, hx, hz, id: piece.id };
}

function segmentHitsBox(ax, az, bx, bz, loX, hiX, loZ, hiZ) {
  let t0 = 0;
  let t1 = 1;
  for (const [origin, delta, lo, hi] of [[ax, bx - ax, loX, hiX], [az, bz - az, loZ, hiZ]]) {
    if (Math.abs(delta) < 1e-9) {
      if (origin < lo || origin > hi) return false;
      continue;
    }
    const inv = 1 / delta;
    let ta = (lo - origin) * inv;
    let tb = (hi - origin) * inv;
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return t1 > t0 + 1e-6;
}

/** True when the run from a to b clears every hall solid by `pad`. */
function runClear(hall, ax, az, bx, bz, pad) {
  for (const piece of hall.solids) {
    const b = solidBox(piece);
    const nx = Math.max(b.x - b.hx, Math.min(b.x + b.hx, ax));
    const nz = Math.max(b.z - b.hz, Math.min(b.z + b.hz, az));
    if (Math.hypot(ax - nx, az - nz) <= pad + 4) continue;
    if (segmentHitsBox(ax, az, bx, bz,
      b.x - b.hx - pad, b.x + b.hx + pad, b.z - b.hz - pad, b.z + b.hz + pad)) return false;
  }
  return true;
}

/** True when the segment a->b touches a hall solid at all (a gun line, no hull margin). */
function lineClear(hall, ax, az, bx, bz) {
  return runClear(hall, ax, az, bx, bz, 0);
}

/**
 * The run-1 shape, found on the live hall: a pillar with open floor either side of it, the
 * boss on one side facing the pillar and a parked pilot on the other. Directions are tried in a
 * fixed order so two runs pick the same pillar and the same points.
 */
function pickPillarGeometry(hall) {
  const boxes = hall.solids.filter((s) => s.hallPiece === 'obstacle' || s.hallPiece === 'gatehouse')
    .map((s) => ({ ...solidBox(s), obstacle: s.obstacle }));
  const onMachine = (x, z, pad) => boxes.some((b) => Math.abs(x - b.x) <= b.hx + pad && Math.abs(z - b.z) <= b.hz + pad);
  for (const piece of hall.solids) {
    if (piece.obstacle !== 'pillar') continue;
    const p = solidBox(piece);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const ux = Math.cos(a);
      const uz = Math.sin(a);
      const boss = { x: p.x - ux * 280, z: p.z - uz * 280 };
      const pilot = { x: p.x + ux * 450, z: p.z + uz * 450 };
      if (!foundryHallFieldSpot(hall, boss.x, boss.z, 60) || onMachine(boss.x, boss.z, 60)) continue;
      if (!foundryHallFieldSpot(hall, pilot.x, pilot.z, 16) || onMachine(pilot.x, pilot.z, 16)) continue;
      // The pillar alone stands on the line; the seat behind it (275 WU from the pilot toward
      // the boss) is open ground the old picker would have accepted.
      const hit = hall.solids.filter((s) => {
        const b = solidBox(s);
        return segmentHitsBox(boss.x, boss.z, pilot.x, pilot.z,
          b.x - b.hx, b.x + b.hx, b.z - b.hz, b.z + b.hz);
      });
      if (hit.length !== 1 || hit[0].id !== piece.id) continue;
      const seat = { x: pilot.x - ux * 275, z: pilot.z - uz * 275 };
      if (!foundryHallFieldSpot(hall, seat.x, seat.z, 60) || onMachine(seat.x, seat.z, 60)) continue;
      // The fix needs somewhere to go: at least one ring seat must have a clear straight run
      // from the boss, or the level would rightly keep the nav-reachable fallback.
      let clearSeat = null;
      for (const ring of [275, 340, 420]) {
        for (let j = 0; j < 16; j++) {
          const b = (j / 16) * Math.PI * 2;
          const sx = pilot.x + Math.cos(b) * ring;
          const sz = pilot.z + Math.sin(b) * ring;
          if (!foundryHallFieldSpot(hall, sx, sz, 60) || onMachine(sx, sz, 60)) continue;
          if (runClear(hall, boss.x, boss.z, sx, sz, 60)) { clearSeat = { x: sx, z: sz, ring }; break; }
        }
        if (clearSeat) break;
      }
      if (!clearSeat) continue;
      return { pillar: p, boss, pilot, seat, angle: a };
    }
  }
  return null;
}

async function wedgedRoundFiveRun() {
  const { runtime, state, player } = await bootFoundrySwarm({ startWave: 5 });
  try {
    const hall = activeFoundryHall(state);
    assert.ok(hall, 'round five stands in the Foundry hall');
    const found = pickPillarGeometry(hall);
    assert.ok(found, 'the hall has a pillar with open floor either side of it');
    const boss = state.entityList.find((e) => e.alive !== false && e.data && e.data.missionTag === 'capital_boss');
    assert.ok(boss, 'round five has its capital boss');
    player.hull = player.hullMax = 1e7;
    player.pos.x = found.pilot.x; player.pos.z = found.pilot.z;
    player.vel.x = 0; player.vel.z = 0;
    boss.pos.x = found.boss.x; boss.pos.z = found.boss.z;
    boss.vel.x = 0; boss.vel.z = 0;
    boss.rot = Math.atan2(found.pillar.z - found.boss.z, found.pillar.x - found.boss.x);
    boss.angVel = 0;
    boss.data.foundryCapitalLeg = null;
    // Let the level lay its first leg on this exact state.
    for (let i = 0; i < 2; i++) { player.hull = 1e7; runtime.step(DT); }
    const leg = boss.data.foundryCapitalLeg;
    assert.ok(leg, 'the boss is on a level leg');
    const seat = { x: leg.x, z: leg.z };

    const bossStart = { x: boss.pos.x, z: boss.pos.z };
    // The seat the leg flies into is reachable by the straight run the port actually uses.
    assert.ok(runClear(hall, bossStart.x, bossStart.z, seat.x, seat.z, Number(boss.radius)),
      `the seat at ${Math.round(seat.x - hall.at.x)},${Math.round(seat.z - hall.at.z)} has a clear straight run from the boss`);
    const trace = [];
    let firstClearTick = null;
    for (let tick = 1; tick <= 360; tick++) {
      player.hull = 1e7;
      player.pos.x = found.pilot.x; player.pos.z = found.pilot.z;
      player.vel.x = 0; player.vel.z = 0;
      runtime.step(DT);
      if (tick % 30 === 0) trace.push({ t: tick / 60, x: boss.pos.x, z: boss.pos.z });
      if (firstClearTick == null
        && lineClear(hall, boss.pos.x, boss.pos.z, found.pilot.x, found.pilot.z)) firstClearTick = tick;
    }
    return { firstClearTick, trace, seat, found, bossStart };
  } finally {
    runtime.dispose();
  }
}

test('round five: a boss on the far side of a pillar finds a clear line to the parked pilot in 6 s',
  { timeout: 600_000 }, async () => {
    const runA = await wedgedRoundFiveRun();
    assert.ok(runA.firstClearTick != null,
      'within 6 s the boss has a clear line to the pilot');
    assert.ok(runA.firstClearTick <= 360,
      `the line clears at ${(runA.firstClearTick / 60).toFixed(2)} s`);
    const runB = await wedgedRoundFiveRun();
    assert.equal(runB.firstClearTick, runA.firstClearTick, 'two runs clear the line at the same tick');
    assert.deepEqual(runB.trace, runA.trace, 'two runs fly the same path');
    assert.deepEqual(runB.seat, runA.seat, 'two runs take the same seat');
  });

/** A minimal Foundry run state: one live hall with its machinery stripped to a single pillar. */
function brokenSeatState() {
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, radius: 16 };
  const boss = {
    id: 2, alive: true, missionTag: 'capital_boss', radius: 60, rot: 0, angVel: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { missionTag: 'capital_boss' },
  };
  const state = {
    playerId: 1, simTime: 0, tick: 0, run: {
      kind: 'survival', phase: 'active', arenaId: FOUNDRY_ARENA_ID, ruleset: SWARM_RULESET,
      retireToken: 11, seed: 7,
    },
    entities: new Map([[1, player], [2, boss]]),
    capitalBossEncounters: {
      version: 1, fights: {}, orders: { 'number:2': { fightId: 'test', brake: false, forward: 0.12 } },
    },
  };
  const hall = ensureFoundryHall(state);
  const pillar = hall.solids.find((piece) => piece.obstacle === 'pillar'
    && Math.abs(piece.pos.x - hall.at.x - 550) < 1 && Math.abs(piece.pos.z - hall.at.z - 590) < 1);
  assert.ok(pillar, 'the standard hall keeps its isolated pillar');
  hall.solids = hall.solids.filter((piece) => piece.hallPiece !== 'obstacle' || piece === pillar);
  return { state, player, boss, hall, pillar };
}

test('a boss resting on steel while ordered on backs off 1.5 radii and refuses the failed seat', () => {
  const { state, player, boss, hall, pillar } = brokenSeatState();
  const p = { x: pillar.pos.x, z: pillar.pos.z };
  // The old +450 pose put both clear approaches on the freight strip
  // (z=743, inside 800 ± (36 + 60 + 12)). Leave the outer ring a legal diagonal.
  player.pos.x = p.x; player.pos.z = p.z + 380;
  boss.pos.x = p.x; boss.pos.z = p.z - 82; // 60 WU of hull clears the 22 WU half face
  boss.rot = Math.PI / 2;
  const failed = { x: player.pos.x, z: player.pos.z - 275 };
  boss.data.foundryCapitalLeg = {
    phase: 'held', x: failed.x, z: failed.z, path: [], step: 0,
    waitUntil: 0, farSince: null, seated: true, retryAt: 0,
  };
  const out = { x: 0, z: 0 };
  let backoff = null;
  for (let tick = 0; tick <= 120; tick++) {
    state.simTime = tick * DT;
    foundryCapitalSeat(state, boss, out);
    const leg = boss.data.foundryCapitalLeg;
    if (leg.phase === 'backoff' && !backoff) backoff = { ...leg.backoff, at: state.simTime, x: out.x, z: out.z };
  }
  assert.ok(backoff, 'two seconds of contact under orders starts a back-off');
  assert.ok(backoff.at >= 2 && backoff.at <= 2 + DT, `the back-off starts on sim time (${backoff.at.toFixed(3)} s)`);
  assert.ok(Math.abs(backoff.x - p.x) < 1e-6, 'the back-off runs straight out of the contacted face');
  assert.ok(backoff.z < boss.pos.z, 'the back-off runs away from the pillar');
  assert.ok(Math.abs((boss.pos.z - backoff.z) - 1.5 * boss.radius) <= 1e-6,
    'the back-off is one and a half hull radii');
  // Fly the back-off (the port's leg): a reached target hands the level back to a new seat.
  boss.pos.x = backoff.x; boss.pos.z = backoff.z;
  const diagonal = 420 * Math.SQRT1_2;
  const x = player.pos.x - diagonal, z = player.pos.z - diagonal;
  assert.ok(foundryHallFieldSpot(hall, x, z, boss.radius)
    && runClear(hall, boss.pos.x, boss.pos.z, x, z, boss.radius),
    'the fixture must offer a legal, directly reachable seat around the pillar');
  state.simTime = backoff.at + DT;
  foundryCapitalSeat(state, boss, out);
  const leg = boss.data.foundryCapitalLeg;
  assert.equal(leg.phase, 'seek', 'the level flies a fresh seat after the back-off');
  assert.notDeepEqual({ x: leg.x, z: leg.z }, failed, 'the seat it was pinned on is refused');
  assert.ok(runClear(hall, boss.pos.x, boss.pos.z, leg.x, leg.z, boss.radius),
    'the fresh seat has a clear straight run');
});

test('a seat refusal follows the pilot-relative seat when the pilot drifts', () => {
  const { state, player, boss, hall } = brokenSeatState();
  player.pos.x = hall.at.x;
  player.pos.z = hall.at.z;
  boss.pos.x = player.pos.x + 360;
  boss.pos.z = player.pos.z;
  const rel = { x: 275, z: 0 };
  boss.data.foundryCapitalLeg = {
    phase: 'backoff', x: boss.pos.x, z: boss.pos.z, path: [], step: 0,
    waitUntil: 0, farSince: null, seated: true, retryAt: 0,
    backoff: { x: boss.pos.x, z: boss.pos.z, until: state.simTime + 1, speed: 40 },
    skipSeat: { x: player.pos.x + rel.x, z: player.pos.z + rel.z, dx: rel.x, dz: rel.z, until: state.simTime + 10 },
  };
  player.pos.x += 5;
  foundryCapitalSeat(state, boss, { x: 0, z: 0 });
  const leg = boss.data.foundryCapitalLeg;
  assert.notDeepEqual({ x: leg.x - player.pos.x, z: leg.z - player.pos.z }, rel,
    'the same pilot-relative seat stays refused after the pilot drifts');
});
