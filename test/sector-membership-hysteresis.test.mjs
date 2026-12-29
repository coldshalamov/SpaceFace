// Free-flight membership hysteresis. The Voronoi membership test is a knife edge; a player
// patrolling rocks on a border used to flip residency every oscillation (measured: 38 continuous
// enter/exits in one hour). The switch now requires a committed lead + a dwell. Real corridor
// geometry, stubbed enterSectorChunked, no materialization.
//
// Sliced sector enters (owner freeze bug 2026-11-21): membership flips after the settle. A
// committed crossing no longer calls enterSector synchronously — _tickResidency mints an
// _activeContinuousEnter drained a few steps per world tick, and the flip lands at the
// generator's tail. The stub below yields more steps than one in-tick drain covers so the
// tests exercise exactly that contract.

import assert from 'node:assert/strict';
import test from 'node:test';

import { world } from '../src/systems/world.js';
import {
  CORRIDOR_SECTOR_IDS,
  SECTOR_GLOBAL_ORIGINS,
  sectorGlobalOrigin,
  sectorMembershipAtGlobal,
} from '../src/data/sectorCoordinates.js';

const SWITCH_FRACTION = 0.35;
const MIN_PENETRATION_WU = 2500;
const DWELL_S = 8;

function originsPair() {
  // Two corridor sectors whose origins are nearest neighbors of each other.
  const ids = CORRIDOR_SECTOR_IDS.slice().sort();
  let best = null;
  for (const a of ids) {
    const oa = sectorGlobalOrigin(a);
    if (!oa) continue;
    for (const b of ids) {
      if (a >= b) continue;
      const ob = sectorGlobalOrigin(b);
      if (!ob) continue;
      const d = Math.hypot(ob.x - oa.x, ob.z - oa.z);
      if (!best || d < best.d) best = { a, b, oa, ob, d };
    }
  }
  assert.ok(best, 'corridor must contain at least two sector origins');
  return best;
}

function makeHarness({ current, probe }) {
  const pair = originsPair();
  const { a, b, oa, ob, d } = pair;
  const from = current === b ? b : a;
  const to = from === a ? b : a;
  const ofrom = from === a ? oa : ob;
  const oto = from === a ? ob : oa;
  const ux = (oto.x - ofrom.x) / d;
  const uz = (oto.z - ofrom.z) / d;
  // The bisector sits at distance d/2 from each origin; the commitment point is the pair-scaled
  // penetration margin past the edge (the same law _tickResidency applies).
  const commit = Math.max(MIN_PENETRATION_WU, SWITCH_FRACTION * d);
  const posAt = (offset) => ({ x: ofrom.x + ux * (d / 2 + offset), z: ofrom.z + uz * (d / 2 + offset) });
  const state = {
    mode: 'flight',
    jump: null,
    playerId: 1,
    simTime: 0,
    entities: new Map([[1, { id: 1, alive: true, pos: posAt(probe), vel: { x: 0, z: 0 } }]]),
    world: { currentSectorId: from },
  };
  const calls = [];
  const w = Object.create(world);
  w.state = state;
  w._membershipCandidate = null;
  w.enterSectorChunked = function* (sectorId, opts) {
    // Five phase bricks outlast the 3 steps _tickResidency drains in-tick, so the flip
    // can only land when the test settles the lane — the real generator's atomic tail.
    yield 'residency:materialized';
    yield 'residency:materialized';
    yield 'residency:materialized';
    yield 'residency:materialized';
    yield 'residency:materialized';
    calls.push({ sectorId, opts });
    state.world.currentSectorId = sectorId;   // the real enterSector's membership contract
    return {};
  };
  function tickAt(simTime, offset) {
    const p = state.entities.get(1);
    const g = posAt(offset);
    p.pos.x = g.x;
    p.pos.z = g.z;
    state.simTime = simTime;
    w._tickResidency(state);
  }
  return { state, w, calls, from, to, commit, posAt, tickAt, pair };
}

// Drain the continuous membership handoff to its atomic tail — the same settle the
// world's own tick loop performs at ENTER_DEFER_STEPS_PER_TICK per update.
function settleEnters(w) {
  for (let i = 0; i < 64 && w._activeContinuousEnter; i++) {
    w._drainContinuousSectorEnter(64);
  }
}

test('a sectorless arena stays empty while a campaign can acquire its first sector', () => {
  const h = makeHarness({ probe: -800 });
  h.state.world.currentSectorId = null;
  h.state.world.sectors = {};
  h.tickAt(0, -800);
  h.tickAt(60, -800);
  settleEnters(h.w);
  assert.equal(h.calls.length, 0);
  h.state.world.sectors[h.from] = { id: h.from };
  h.tickAt(61, -800);
  h.tickAt(80, -800);
  settleEnters(h.w);
  assert.equal(h.state.world.currentSectorId, h.from);
});

test('membership holds deep inside the current cell', () => {
  const h = makeHarness({ probe: -800 });
  h.tickAt(0, -800);
  h.tickAt(60, -800);
  assert.equal(h.state.world.currentSectorId, h.from);
  assert.equal(h.calls.length, 0);
});

test('a graze across the bisector does not flip membership', () => {
  const h = makeHarness({ probe: 0 });
  // Oscillate ±40 WU around the edge (well inside the 150 WU lead) for a full patrol hour.
  for (let s = 0; s <= 3600; s += 2) h.tickAt(s, (s % 4 === 0) ? 40 : -40);
  assert.equal(h.state.world.currentSectorId, h.from, 'patrol on the border never flips');
  assert.equal(h.calls.length, 0, 'no residency plan re-runs on a border graze');
});

test('a committed crossing flips exactly once, after the dwell', () => {
  const h = makeHarness({ probe: 0 });
  const offset = h.commit + 60;
  h.tickAt(0, offset);
  assert.equal(h.state.world.currentSectorId, h.from, 'candidate armed, no flip yet');
  h.tickAt(4, offset);
  assert.equal(h.calls.length, 0, 'no flip before the dwell elapses');
  h.tickAt(8.5, offset);
  assert.equal(h.calls.length, 0,
    'dwell arms the handoff — sliced sector enters (owner freeze bug 2026-11-21): '
    + 'membership flips after the settle');
  settleEnters(h.w);
  assert.equal(h.calls.length, 1, 'one flip after the settle');
  assert.equal(h.calls[0].sectorId, h.to);
  assert.equal(h.calls[0].opts.continuous, true, 'free-flight handoff stays continuous');
  assert.equal(h.state.world.currentSectorId, h.to);
  h.tickAt(60, offset);
  assert.equal(h.calls.length, 1, 'no repeat flips while the pose holds');
});

test('a lead that lapses resets the dwell', () => {
  const h = makeHarness({ probe: 0 });
  const offset = h.commit + 60;
  h.tickAt(0, offset);
  h.tickAt(6, offset);
  h.tickAt(7, -offset);     // back across the bisector: the lead lapses
  h.tickAt(20, -offset);    // dwelling on the wrong side never flips
  assert.equal(h.calls.length, 0);
  h.tickAt(21, offset);     // fresh commitment restarts the dwell
  assert.equal(h.calls.length, 0, 'lapsed lead must not bank the old dwell');
  h.tickAt(29.5, offset);
  assert.equal(h.calls.length, 0, 'restarted dwell arms the handoff, no flip until the settle');
  settleEnters(h.w);
  assert.equal(h.calls.length, 1, 'flip only after the restarted dwell settles');
});

test('a border-straddling patrol at the measured loop scale never flips', () => {
  const h = makeHarness({ probe: 0 });
  // The measured failure: hunter s4242 h3 commuted between two origins with legs penetrating
  // ~30% of the inter-origin span past the edge, flipping membership every ~59-118 s. A patrol
  // that deep must hold membership on the first side; only past the 35% margin does it switch.
  const deep = Math.floor(0.30 * h.pair.d);
  for (let s = 0; s <= 3600; s += 15) {
    h.tickAt(s, (s % 120 < 60) ? deep : -deep);
  }
  assert.equal(h.calls.length, 0, 'straddling patrol must not flip residency');
  // Just past the margin, a hold flips exactly once per genuine transit.
  const committed = h.commit + 60;
  h.tickAt(3700, committed);
  h.tickAt(3712, committed);
  assert.equal(h.calls.length, 0, 'the committed hold arms the handoff, not a synchronous flip');
  settleEnters(h.w);
  assert.equal(h.calls.length, 1, 'a genuinely committed transit still switches');
});
