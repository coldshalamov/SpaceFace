import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { factions as factionsBase, relationWeightFor } from '../src/systems/factions.js';

const PAIR = 'faction_reach:faction_scn';
const CONTESTED = 'sector_helios_prime';

function bootOldSave() {
  const bus = createBus();
  const state = {
    meta: { seed: 1 },
    simTime: 0,
    playerId: 1,
    player: { credits: 0 },
    factions: {},
    conflicts: {},
    world: {
      currentSectorId: CONTESTED,
      sectors: {
        [CONTESTED]: { owner: 'faction_reach' },
        sector_old_reach_hold_a: { owner: 'faction_reach' },
        sector_old_reach_hold_b: { owner: 'faction_reach' },
        sector_old_reach_hold_c: { owner: 'faction_reach' },
      },
    },
    entityList: [],
  };
  const sys = { ...factionsBase };
  sys.init({ state, bus, helpers: {}, registry: null });
  // v1-era Continue payload: reputations only. No power, no derived flags.
  sys.deserialize({
    factions: {
      faction_reach: { rep: -50 },
      faction_scn: { rep: 0 },
    },
    conflicts: {
      [PAIR]: { tension: 90, state: 'war', playerLean: 0, momentum: 0 },
    },
  });
  return { state, bus, sys };
}

test('Continue backfills missing faction fields so daily wars keep a finite power and progress', () => {
  const { state, bus } = bootOldSave();
  const before = state.conflicts[PAIR].momentum;

  bus.emit('day:tick', { elapsed: 1 });

  const reach = state.factions.faction_reach;
  const scn = state.factions.faction_scn;
  assert.equal(Number.isFinite(reach.power), true, 'reach power must be a finite number after Continue + a day');
  assert.equal(Number.isFinite(scn.power), true, 'scn power must be a finite number after Continue + a day');
  assert.notEqual(reach.power, before);
  assert.notEqual(
    state.conflicts[PAIR].momentum,
    before,
    'NPC war momentum must move from a power imbalance, not stall at 0',
  );
  assert.equal(Number.isFinite(state.conflicts[PAIR].momentum), true);
});

// ── P1 (plans/first-hour/ADVENTURE_WORLD.md): Continue an older factions bag ──
// Backfill rule under test (src/systems/factions.js backfillFactionRecord):
// a field defaults only when it is not a finite number (rep/power/counters) or
// absent (lastDelta/history/causeLosses); tier/aggro always re-derive from rep.
// A legitimate 0 is finite, so it must survive — never re-defaulted to the
// fresh-campaign value (vael rep 0 vs fresh -120, power 0 vs default 10).

const P1_TREATY_FLAG = 'crossRep.choirVaelTreaty';
const P1_LAST_FLIP = {
  pairKey: PAIR, sectorId: CONTESTED, previousOwner: 'faction_scn', newOwner: 'faction_reach',
  t: 42, flipId: `front:${PAIR}:2`, playerLeanMag: 0.4,
};
const P1_FRONT = { frontKills: 3, blockade: 1, siege: 0, thrown: 2 };
const P1_HISTORY = [
  { value: 20, reason: 'rescue_faction_distress', t: 999 },
  { value: -12, reason: 'fail_faction_mission', t: 1234, causeId: 'cause:p1' },
];
const P1_CAUSE_LOSSES = [{ causeId: 'cause:p1', applied: -12, settled: false }];

function bootP1Shell() {
  const bus = createBus();
  const state = {
    meta: { seed: 1 },
    simTime: 5000,
    playerId: 1,
    player: { credits: 0, flags: { [P1_TREATY_FLAG]: true } },
    factions: {},
    conflicts: {},
    world: {
      currentSectorId: CONTESTED,
      sectors: {
        [CONTESTED]: { owner: 'faction_reach' },
        sector_old_reach_hold_a: { owner: 'faction_reach' },
        sector_old_reach_hold_b: { owner: 'faction_reach' },
        sector_old_reach_hold_c: { owner: 'faction_reach' },
      },
    },
    entityList: [],
  };
  const sys = { ...factionsBase };
  sys.init({ state, bus, helpers: {}, registry: null });
  return { state, bus, sys };
}

function bootP1OldSave() {
  const boot = bootP1Shell();
  boot.sys.deserialize({
    factions: {
      // ABSENT daily fields (v1-era row): reputation only.
      faction_reach: { rep: -50 },
      // REAL ZEROES beside it. tier/aggro are saved stale on purpose: they are
      // derived from rep (backfillFactionRecord recomputes them), not progress.
      faction_vael: {
        rep: 0, tier: 'Sworn Enemy', aggro: true, bribesPaid: 0,
        lastDelta: { value: 0, reason: 'init', t: 0 }, history: [], causeLosses: [],
        knownContrabandStrikes: 0, discoveredHostileBy: 0, power: 0, powerNonce: 0,
      },
      // NEGATIVE rating (-25 sits above the -30 day-decay floor, so exactly one
      // boundary must leave it untouched) plus earned standing/history/loss.
      faction_choir: {
        rep: -25, tier: 'Hero', aggro: true, bribesPaid: 3,
        lastDelta: { value: -12, reason: 'fail_faction_mission', t: 1234 },
        history: structuredClone(P1_HISTORY),
        causeLosses: structuredClone(P1_CAUSE_LOSSES),
        knownContrabandStrikes: 2, discoveredHostileBy: 777, power: 7, powerNonce: 4,
      },
    },
    conflicts: {
      // Pending transition: a live war with a banked front ledger and a prior
      // flip receipt that has not resolved into a new flip yet.
      [PAIR]: {
        tension: 90, state: 'war', playerLean: 0, momentum: 5, flipSequence: 2,
        lastFlip: structuredClone(P1_LAST_FLIP), front: { ...P1_FRONT },
      },
    },
  });
  return boot;
}

test('P1-A: one day boundary backfills absent daily fields, keeps real zeroes and a negative rating, and preserves losses, treaty and the pending front', () => {
  const { state, bus } = bootP1OldSave();

  // Restore-time backfill (deserialize → ensureFaction), before any boundary.
  const reach0 = state.factions.faction_reach;
  assert.equal(reach0.power, 10, 'absent power backfills to the default 10');
  assert.equal(reach0.powerNonce, 0, 'absent powerNonce backfills to 0');
  assert.equal(reach0.bribesPaid, 0, 'absent bribesPaid backfills to 0');
  assert.deepEqual(reach0.lastDelta, { value: 0, reason: 'init', t: 0 }, 'absent lastDelta backfills to the init receipt');
  assert.deepEqual(reach0.history, [], 'absent history backfills to an empty register');
  assert.deepEqual(reach0.causeLosses, [], 'absent causeLosses backfills to an empty ledger');
  assert.equal(reach0.knownContrabandStrikes, 0);
  assert.equal(reach0.discoveredHostileBy, 0);
  assert.equal(reach0.tier, 'Disliked', 'tier derives from the loaded rep -50');
  assert.equal(reach0.aggro, false);

  const vael0 = state.factions.faction_vael;
  assert.equal(vael0.rep, 0, 'a real rep 0 is not re-defaulted to vael\u2019s fresh-campaign -120');
  assert.equal(vael0.power, 0, 'a real power 0 is not re-defaulted to 10');
  assert.equal(vael0.tier, 'Neutral', 'stale saved tier re-derives from rep 0');
  assert.equal(vael0.aggro, false, 'stale saved aggro re-derives from rep 0');

  // Exactly one day boundary.
  bus.emit('day:tick', { elapsed: 1 });

  const reach = state.factions.faction_reach;
  assert.equal(reach.rep, -48, 'loaded rep -50 decays +2 toward the -30 cap — processed in place, not re-initialized to the fresh -50');
  assert.equal(reach.power, 19.5, 'backfilled power 10 eases halfway to its territory target 29 (baseline 5 + 4 owned sectors × 6)');
  assert.equal(reach.tier, 'Disliked');
  assert.equal(reach.powerNonce, 0);
  assert.deepEqual(reach.history, []);

  const vael = state.factions.faction_vael;
  assert.equal(vael.rep, 0, 'real zero rep survives the boundary un-re-defaulted');
  assert.equal(vael.bribesPaid, 0, 'real zero counters survive');
  assert.equal(vael.powerNonce, 0);
  assert.equal(vael.knownContrabandStrikes, 0);
  assert.equal(vael.discoveredHostileBy, 0);
  assert.deepEqual(vael.lastDelta, { value: 0, reason: 'init', t: 0 });
  // 0 eased halfway toward the baseline-5 target is 2.5 — a re-defaulted 10
  // would ease to 7.5, and a stuck-at-default read would sit at 10.
  assert.equal(vael.power, 2.5, 'real power 0 eases from 0 toward target 5; it was not re-defaulted to 10 first');
  assert.equal(vael.tier, 'Neutral');
  assert.equal(vael.aggro, false);

  const choir = state.factions.faction_choir;
  assert.equal(choir.rep, -25, 'negative rating preserved exactly (above the -30 decay floor)');
  assert.equal(choir.tier, 'Neutral', 'stale saved tier re-derives from rep -25');
  assert.equal(choir.aggro, false, 'stale saved aggro re-derives from rep -25');
  assert.equal(choir.power, 6, 'loaded power 7 eases halfway toward target 5');
  assert.equal(choir.bribesPaid, 3, 'earned bribe count survives');
  assert.equal(choir.knownContrabandStrikes, 2, 'contraband strike ledger survives');
  assert.equal(choir.discoveredHostileBy, 777, 'discovery stamp survives');
  assert.equal(choir.powerNonce, 4, 'power nonce survives');
  assert.deepEqual(choir.lastDelta, { value: -12, reason: 'fail_faction_mission', t: 1234 }, 'last earned receipt survives');
  assert.deepEqual(choir.history, P1_HISTORY, 'earned deed register survives the boundary');
  assert.deepEqual(choir.causeLosses, P1_CAUSE_LOSSES, 'the unsettled standing loss stays pending — not settled, not dropped');

  assert.equal(state.player.flags[P1_TREATY_FLAG], true, 'treaty flag rides the loaded state');
  assert.equal(relationWeightFor(state, 'faction_choir', 'faction_vael'), 0.25, 'the Cassandra treaty still binds choir↔vael after restore + boundary');

  const conflict = state.conflicts[PAIR];
  assert.equal(conflict.tension, 90, 'pending war tension survives');
  assert.equal(conflict.state, 'war', 'pending war state survives');
  assert.equal(conflict.playerLean, 0);
  assert.equal(Number.isFinite(conflict.momentum), true);
  assert.notEqual(conflict.momentum, 5, 'the banked front advances on the boundary (power imbalance resolves into momentum)');
  assert.equal(Math.abs(conflict.momentum) < 100, true, 'no flip fires from one boundary');
  assert.deepEqual(conflict.front, P1_FRONT, 'the banked front ledger survives');
  assert.equal(conflict.flipSequence, 2, 'flip counter survives');
  assert.deepEqual(conflict.lastFlip, P1_LAST_FLIP, 'prior flip receipt survives, playerLeanMag included');
  assert.equal(state.world.sectors[CONTESTED].owner, 'faction_reach', 'contested sector ownership is unchanged — the transition stays pending');
});

test('P1-B: serialize + reload after the boundary reproduces the whole faction bag (fresh normalized control)', () => {
  const { bus, sys } = bootP1OldSave();
  bus.emit('day:tick', { elapsed: 1 });

  // JSON round-trip stands in for the durable save envelope, as in the
  // faction-ledgers suite; serialize() itself returns live references.
  const bag1 = JSON.parse(JSON.stringify(sys.serialize()));

  // Fresh normalized control: a clean shell normalized only through the
  // production deserialize path (which ensures every faction row). No day
  // boundary runs in the control — power recomputes on the tick, not on
  // load — so the whole bag, factions and conflicts, must come back equal.
  // No volatile fields are excepted: none were observed (the bastion pool
  // on faction_scn and the rep-history/cause-loss ledgers normalize
  // idempotently; tier/aggro re-derive to the same values).
  const control = bootP1Shell();
  control.sys.deserialize(JSON.parse(JSON.stringify(bag1)));
  const bag2 = JSON.parse(JSON.stringify(control.sys.serialize()));

  assert.deepEqual(bag2, bag1, 'serialize → reload reproduces the entire factions bag and conflicts exactly');
  assert.deepEqual(bag2.factions.faction_choir.causeLosses, P1_CAUSE_LOSSES, 'the pending loss is still pending after the second restore');
});

test('P1-C: loaded progress is not re-initialized — the earned row differs from a fresh campaign in exactly the earned fields', () => {
  const { state, bus } = bootP1OldSave();
  bus.emit('day:tick', { elapsed: 1 });
  const choir = state.factions.faction_choir;
  const vael = state.factions.faction_vael;

  // Fresh-campaign control through the production initializer — the thing a
  // Continue path must never run over loaded progress.
  const fresh = bootP1Shell();
  fresh.sys.newGame();
  const freshChoir = fresh.state.factions.faction_choir;
  const freshVael = fresh.state.factions.faction_vael;

  assert.equal(vael.rep, 0, 'loaded vael keeps its legitimate rep 0');
  assert.equal(freshVael.rep, -120, '…where a fresh campaign starts vael at -120 — the initializer did not overwrite the loaded row');

  // Field-by-field: the loaded choir row differs from fresh in exactly the
  // earned ways — rep, the ledgers it earned, and power (eased by the one
  // boundary from its loaded 7, not the fresh default 10). Derived tier/
  // aggro match the fresh row because both derive from a non-aggro rep.
  const diffKeys = [...new Set([...Object.keys(choir), ...Object.keys(freshChoir)])]
    .filter((key) => JSON.stringify(choir[key]) !== JSON.stringify(freshChoir[key]))
    .sort();
  assert.deepEqual(diffKeys, [
    'bribesPaid', 'causeLosses', 'discoveredHostileBy', 'history',
    'knownContrabandStrikes', 'lastDelta', 'power', 'powerNonce', 'rep',
  ], 'loaded ≠ fresh in exactly the earned fields — no fresh-initializer overwrite, no silent extras');
  assert.equal(choir.tier, freshChoir.tier, 'tier is derived, not earned');
  assert.equal(choir.aggro, freshChoir.aggro, 'aggro is derived, not earned');
  assert.equal(choir.rep, -25);
  assert.equal(freshChoir.rep, 0);
  assert.equal(choir.power, 6, 'loaded power eased from 7 — not reset to the fresh default 10');
  assert.equal(freshChoir.power, 10);
});
