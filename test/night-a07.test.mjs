// A07 (NIGHT-2): reusable shared engagement facts once per authoritative decision.
//
// Live-producer derivation (before this change):
// - authorizeAIEngagement (engagementAuthority.js) is the final gate. Per pilot per think it
//   reaches protectedStationAt(state, target) exactly once on the far path, and every K-pilot
//   decision batch (brain._authorized, aiPorts commit gate, tacticalAI body launches) repeats
//   that call with the SAME state/roster. Before A07 every call re-gathered the station lane:
//   stationEntities(state) -> queryLane walk/gather over the roster (entityListWalkCount +1
//   per call on an unindexed roster), then a fresh scan of every station-typed row, calling
//   bubblesFor (four fresh ring objects) per lawful station. A07 T-estimate on the fixture
//   below: 4 authorizations/accessors in one tick = 4 roster walks before, 1 after.
// - isHostileForAI itself builds NO role lists: it is a pairwise O(1) predicate (team, named
//   security/retaliation targets, lawful WANTED gating). Its result is deliberately NOT
//   memoized: authorizeAIEngagement revalidates live hostility at execution time, so a
//   same-tick retaliation stamp must be seen. Per-pilot ROE/motive/heat stay local per call.
// - playerAwareness.js is already cold for this card: playerFixFor does one Map.get(playerId)
//   plus the O(1) cloak gate per observer, updatePlayerAwareness is once-per-tick guarded by
//   rt.lastTick, and no accessor builds or scans a roster. It is pinned for parity only.
//
// Substrate (after): the station lane slice (membership/order) is built once per
// (state identity, tick, entityList identity+length, entityIndex identity,
// stations lane version) and served to every accessor that tick. The slice holds live
// entity references; alive/pos/stationId/factionId/gate and bubblesFor are re-read
// per call exactly as before (only the gather is shared, not any field verdict).
// Accepted divergence class, live-unreachable: a same-length, same-tick, in-place roster
// swap that bumps neither length nor the stations lane version. Live core mutations are
// push / swap-pop (length-changing) and lane-version-bumping index writes, and a think is
// synchronous, so no producer performs that shape mid-decision; frame copies are plain.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  authorizeAIEngagement,
  isHostileForAI,
  is47aScavengerCounterplayAuthorized,
  protectedStationAt,
} from '../src/ai/engagementAuthority.js';
import {
  AWARENESS_REACTION_S,
  playerFixFor,
  updatePlayerAwareness,
} from '../src/ai/playerAwareness.js';
import { entityListWalkCount } from '../src/core/entityQuery.js';
import { ActivityKind, RulesOfEngagement, normalizeActivity } from '../src/ai/doctrine.js';

function ship(id, team, pos, ai = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    team,
    pos: { ...pos },
    vel: { x: 0, z: 0 },
    rot: 0,
    data: {
      ai: { ...ai },
      intent: { fire: false },
      combat: {},
    },
  };
}

function station(id, stationId, factionId, pos, dockRadius) {
  return {
    id,
    type: 'station',
    alive: true,
    factionId,
    pos: { ...pos },
    radius: 42,
    data: { stationId, dockRadius },
  };
}

function authorizedAI(overrides = {}) {
  return {
    passive: false,
    lawful: false,
    forcePlayerTarget: true,
    hostileTeams: [0],
    motive: 'cargo_extortion',
    engagementTrigger: 'explicit_refusal',
    zoneId: 'zone_ceres_ambush',
    approachTelegraph: 'engine_flare',
    noFireResponseWindowS: 1,
    combatDoctrineId: 'interceptor_flyby',
    activity: normalizeActivity({
      kind: ActivityKind.ATTACK_RUN,
      reason: 'pirate_toll:refused',
      anchor: { x: 1400, z: 0 },
      leashRadius: 2200,
      startedTick: 100,
    }),
    roe: RulesOfEngagement.WEAPONS_FREE,
    ...overrides,
  };
}

// Live-route shape (brain._authorized / aiPorts commit gate): hostile omitted, so the gate
// re-derives hostility itself. No entityIndex: stationEntities answers with the roster walk
// entityQuery counts, which is the counting seam for substrate builds.
function makeState({ tick = 160, wanted = false, playerPos = { x: 1600, z: 0 } } = {}) {
  const player = ship(1, 0, playerPos);
  const wingman = ship('wing_1', 0, { x: 1410, z: 0 });
  wingman.data.cloak = { active: true, radius: 200 };
  const enemy = ship(2, 1, { x: 1200, z: 0 }, authorizedAI());
  const cloaked = ship(4, 1, { x: 1300, z: 0 }, authorizedAI());
  cloaked.data.cloak = { active: true, radius: 200 };
  const friendly = ship(5, 1, { x: 1250, z: 0 }, authorizedAI());
  const patrol = ship(6, 1, { x: 1200, z: 0 }, authorizedAI({
    lawful: true,
    motive: 'law_enforcement',
    engagementTrigger: 'wanted_status',
    zoneId: 'zone_helios_core',
  }));
  const helios = station(3, 'station_helios', 'faction_scn', { x: 0, z: 0 }, 72);
  const ceres = station(7, 'station_ceres', 'faction_dmc', { x: 3000, z: 0 }, 80);
  const gate = station(8, null, 'faction_dmc', { x: 3050, z: 0 }, 80);
  gate.data.isGate = true;
  const rock = { id: 9, type: 'asteroid', alive: true, pos: { x: 2000, z: 0 }, data: {} };
  const list = [player, wingman, enemy, cloaked, friendly, patrol, helios, ceres, gate, rock];
  const state = {
    tick,
    playerId: 1,
    player: { heat: wanted ? 0.3 : 0 },
    world: { currentSectorId: 'sector_helios_prime' },
    entities: new Map(list.map((e) => [e.id, e])),
    entityList: list,
    combat: { entities: {} },
    factions: {},
  };
  return { state, player, wingman, enemy, cloaked, friendly, patrol, helios, ceres, gate, rock };
}

const STRIKE = 'combat_doctrine:interceptor_flyby:strike';
function authorize(state, self, target) {
  return authorizeAIEngagement({ state, self, target, tick: state.tick, objectiveReason: STRIKE });
}

test('A07 A: station substrate builds once per decision tick, not per accessor (fails before)', () => {
  const f = makeState();
  const before = entityListWalkCount();
  assert.equal(protectedStationAt(f.state, { pos: { x: 900, z: 0 } })?.stationId, 'station_helios');
  assert.equal(protectedStationAt(f.state, { pos: { x: 900, z: 0 } })?.entityId, 3);
  assert.deepEqual(authorize(f.state, f.enemy, f.player), { ok: true, reason: 'authorized' });
  assert.deepEqual(authorize(f.state, f.cloaked, f.player), { ok: true, reason: 'authorized' });
  // Before A07: 4 protectedStationAt reaches = 4 roster walks. After: 1 build + 3 key checks.
  assert.equal(entityListWalkCount() - before, 1);
});

test('A07 B: hostility and authorize parity on player / wingman / friendly / lawful shapes', () => {
  const f = makeState();
  // Player target: pirate hostility via hostileTeams/force-target, gate authorizes.
  assert.equal(isHostileForAI(f.state, f.enemy, f.player), true);
  assert.deepEqual(authorize(f.state, f.enemy, f.player), { ok: true, reason: 'authorized' });
  // Wingman (team 0, carries an active cloak): the authority ignores cloak; live sensor
  // contracts filter contacts upstream, engagementAuthority has no cloak input at all.
  assert.equal(isHostileForAI(f.state, f.enemy, f.wingman), true, 'authority sees through cloak');
  assert.deepEqual(authorize(f.state, f.enemy, f.wingman), { ok: true, reason: 'authorized' });
  // Same-team friendly: no named-target exception, so friendly fire denies at hostility.
  assert.equal(isHostileForAI(f.state, f.enemy, f.friendly), false);
  assert.deepEqual(authorize(f.state, f.enemy, f.friendly), { ok: false, reason: 'target_not_hostile' });
  // Lawful patrol vs the whole player flight: clean heat denies, WANTED heat allows. The
  // heat value is the live producer field (heat system writes state.player.heat), read
  // locally per call - never folded into the shared substrate.
  assert.equal(isHostileForAI(f.state, f.patrol, f.player), false, 'clean lawful vs player');
  assert.equal(isHostileForAI(f.state, f.patrol, f.wingman), false, 'clean lawful vs wingman');
  f.state.player.heat = 0.3;
  assert.equal(isHostileForAI(f.state, f.patrol, f.player), true, 'wanted lawful vs player');
  assert.equal(isHostileForAI(f.state, f.patrol, f.wingman), true, 'wanted lawful vs wingman');
});

test('A07 B: hold-fire and station-protection literals stay local per decision', () => {
  const hold = makeState();
  hold.enemy.data.ai.roe = RulesOfEngagement.HOLD_FIRE;
  assert.deepEqual(authorize(hold.state, hold.enemy, hold.player), { ok: false, reason: 'hold_fire' });

  const inside = makeState({ playerPos: { x: 900, z: 0 } });
  assert.deepEqual(authorize(inside.state, inside.enemy, inside.player),
    { ok: false, reason: 'station_protection' });
});

test('A07 B: cloaked player is lost by awareness, inside the ring still seen (playerAwareness parity)', () => {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const observer = { id: 2, type: 'ship', alive: true, team: 1, pos: { x: 600, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const state = {
    playerId: 1, tick: 600, simTime: 10,
    entities: new Map([[1, player], [2, observer]]),
    entityList: [player, observer], input: { actions: {} }, massline2: {},
  };
  const step = (seconds) => {
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) { state.tick += 1; state.simTime += 1 / 60; updatePlayerAwareness(state); }
  };
  updatePlayerAwareness(state);
  state.massline2.cloak = { active: true, radius: 200 };
  updatePlayerAwareness(state);
  step(AWARENESS_REACTION_S * 0.5);
  assert.equal(playerFixFor(state, observer, {}).seen, true, 'inside the reaction window');
  step(AWARENESS_REACTION_S);
  player.pos.x = -900;
  const fix = playerFixFor(state, observer, {});
  assert.equal(fix.seen, false, 'dropped after the reaction window');
  assert.equal(fix.x, 0, 'search goes to the last known position, not the live one');
  observer.pos.x = player.pos.x + 50;
  assert.equal(playerFixFor(state, observer, {}).seen, true, 'inside the detection ring the cloak hides nothing');
});

test('A07 C: target swap and removal between decisions follow the new frame, never stale membership', () => {
  const f = makeState();
  assert.deepEqual(authorize(f.state, f.enemy, f.player), { ok: true, reason: 'authorized' });
  // Swap between decisions: the occupant under the attacker's gun is a new hull/id (the live
  // shape is getEntity(state, id) returning the current occupant each decision).
  f.state.tick = 161;
  const relief = ship(11, 0, { x: 1600, z: 0 });
  f.state.entities.delete(1);
  f.state.entities.set(11, relief);
  f.state.entityList[f.state.entityList.indexOf(f.player)] = relief;
  assert.equal(isHostileForAI(f.state, f.enemy, relief), true);
  assert.deepEqual(authorize(f.state, f.enemy, relief), { ok: true, reason: 'authorized' });
  // Removed target: the live caller resolves null, and the gate fails closed on it.
  assert.deepEqual(authorize(f.state, f.enemy, null), { ok: false, reason: 'actor_or_target_missing' });

  // Removed stations between decisions: no stale substrate slice on the next tick.
  const g = makeState();
  assert.equal(protectedStationAt(g.state, { pos: { x: 900, z: 0 } })?.entityId, 3);
  assert.equal(protectedStationAt(g.state, { pos: { x: 3000, z: 0 } })?.stationId, 'station_ceres');
  g.state.tick = 161;
  for (const id of [3, 7]) {
    const e = g.state.entities.get(id);
    g.state.entities.delete(id);
    g.state.entityList.splice(g.state.entityList.indexOf(e), 1);
  }
  const heliosGeo = protectedStationAt(g.state, { pos: { x: 900, z: 0 } });
  assert.equal(heliosGeo?.stationId, 'station_helios', 'starter sanctuary is geographic');
  assert.equal(heliosGeo?.entityId, null, 'removed helios entity is never served stale');
  assert.equal(protectedStationAt(g.state, { pos: { x: 3000, z: 0 } }), null, 'removed ceres leaves no protection');
});

test('A07 C: same-tick roster length change rebuilds the substrate (removal guard)', () => {
  const f = makeState();
  const before = entityListWalkCount();
  assert.equal(protectedStationAt(f.state, { pos: { x: 3000, z: 0 } })?.stationId, 'station_ceres');
  assert.equal(entityListWalkCount() - before, 1);
  f.state.entityList.splice(f.state.entityList.indexOf(f.ceres), 1);
  assert.equal(protectedStationAt(f.state, { pos: { x: 3000, z: 0 } }), null);
  assert.equal(entityListWalkCount() - before, 2, 'length key misses and rebuilds inside the same tick');
});

test('A07 D: two pilots with different factions share one substrate build, decisions stay local (fails before)', () => {
  const f = makeState();
  const before = entityListWalkCount();
  assert.deepEqual(authorize(f.state, f.enemy, f.player), { ok: true, reason: 'authorized' });
  assert.equal(isHostileForAI(f.state, f.patrol, f.player), false, 'clean lawful patrol holds fire');
  f.state.player.heat = 0.3;
  assert.equal(isHostileForAI(f.state, f.patrol, f.player), true, 'wanted heat flips only the lawful read');
  assert.deepEqual(authorize(f.state, f.patrol, f.player), { ok: true, reason: 'authorized' });
  // Before A07: two authorize reaches = 2 walks. After: the pirate builds, the patrol reuses.
  assert.equal(entityListWalkCount() - before, 1);
});

// --- Round-5 pins (reviewer r1, round 4): variant-killing blocks appended below. ---
// Shared 47-A rig derivation: the guards at engagementAuthority.js:238-261 require the
// player target with finite pos (:238-239), sector_helios_prime (:240), the
// scenario.47a.mass-discrepancy actor set (:243), safeOpening spindleClaimed + refuse with
// the no-fire deadline reached (:244-248), story beat >= 1 (:249), and the binding/AI stamps
// (:250-261). Values mirror the live fixture in test/47a-jurisdiction-engagement.test.mjs:11-85
// (simTime 20 = noFireUntilS 20; player at 1250, outside the 1200-WU inner sanctuary).
// scavenger_harasser expects motive screen_recovery_claim + ranged_disengager
// (engagementAuthority.js:91-99).
function make47aRig() {
  const f = makeState({ playerPos: { x: 1250, z: 0 } });
  const actor = ship(42, 1, { x: 1300, z: 0 }, {
    passive: false,
    lawful: false,
    liveColdStartSafe: true,
    dormantUntilBeat: 'scavenger_arrival',
    engagementTrigger: 'explicit_refusal',
    motive: 'screen_recovery_claim',
    combatDoctrineId: 'ranged_disengager',
    zoneId: 'zone_47a_wreck_field',
    approachTelegraph: 'weapon_charge',
    noFireResponseWindowS: 1,
    roe: RulesOfEngagement.WEAPONS_FREE,
  });
  actor.data.scenarioActorId = 'scavenger_harasser';
  actor.data._liveColdStartActivated = true;
  f.state.simTime = 20;
  f.state.story = { beatIndex: 1 };
  f.state.scenario = {
    active: { id: 'scenario.47a.mass-discrepancy' },
    safeOpening: { spindleClaimed: true, response: 'refuse', demandIssuedAt: 7, noFireUntilS: 20 },
    actorBindings: { scavenger_harasser: { status: 'bound', entityId: actor.id } },
  };
  return { ...f, actor };
}

test('A07 E: tick is the unique substrate-key catch on the index-less route (round-5 pin B)', () => {
  // Derivation: makeState has no entityIndex, so every key component except tick is constant
  // across the swap below: laneVersion from queryVersion(state, 'stations') is -1 whenever
  // the index is not fresh (src/core/entityQuery.js:802-803), entityIndexVersion is null with
  // no index (src/core/entityIndexRead.js:73-76), and the substrate key is state + tick +
  // list identity/length + index + indexVersion + laneVersion
  // (src/ai/engagementAuthority.js:715-727). Deleting the tick component therefore serves the
  // stale slice after an in-place same-length swap; only the tick advance can miss. This is
  // the cross-tick half of the documented residual divergence (engagementAuthority.js:705-709):
  // same-tick the stale slice is accepted, next tick it must not be served.
  const f = makeState();
  assert.equal(f.state.entityIndex, undefined, 'index-less route: laneVersion -1, indexVersion null');
  const list = f.state.entityList;
  const length = list.length;
  const probe = { pos: { x: 3000, z: 0 } };
  const before = entityListWalkCount();
  assert.equal(protectedStationAt(f.state, probe)?.stationId, 'station_ceres');
  assert.equal(protectedStationAt(f.state, probe)?.entityId, 7);
  assert.equal(entityListWalkCount() - before, 1, 'first call builds the substrate');
  assert.equal(protectedStationAt(f.state, probe)?.entityId, 7);
  assert.equal(entityListWalkCount() - before, 1, 'same-tick repeat serves the cached slice');
  // In-place swap: same array, same slot, same length, a different station entity
  // (station_beltout: faction_dmc station, src/data/sectors.js:366).
  const slot = list.indexOf(f.ceres);
  const replacement = station(77, 'station_beltout', 'faction_dmc', { x: 3000, z: 0 }, 90);
  list[slot] = replacement;
  f.state.entities.delete(7);
  f.state.entities.set(77, replacement);
  assert.equal(f.state.entityList, list, 'list identity unchanged by the swap');
  assert.equal(list.length, length, 'same-length swap: length key component unchanged');
  f.state.tick += 1;
  const verdict = protectedStationAt(f.state, probe);
  assert.equal(verdict?.stationId, 'station_beltout', 'next-tick verdict is the replacement station, not the stale slice');
  assert.equal(verdict?.entityId, 77);
  assert.equal(entityListWalkCount() - before, 2, 'tick miss rebuilds exactly once');
});

test('A07 F: pos-less and NaN-pos helios never authorize 47-A counterplay, and never throw (round-5 pin C)', () => {
  // Derivation: the helios find at engagementAuthority.js:263-267 requires entity.pos with
  // finite x/z before the floor computation at :269-272 reads station.pos. A variant that
  // drops the entity.pos clause first-matches a pos-less helios and throws reading
  // station.pos.x at :269 (or throws inside the find reading entity.pos.x); a variant that
  // drops the finite clauses first-matches a NaN-pos helios and floors NaN to false. The
  // pos-less station still enters the substrate slice: the index-less stations lane gathers
  // by type only (src/core/entityQuery.js:84; list walk at :530-537), with no pos requirement.
  const control = make47aRig();
  assert.equal(is47aScavengerCounterplayAuthorized(control.state, control.actor, control.player), true,
    'pos-ful helios control: player at 1250 is outside the 1200-WU inner sanctuary');

  const posLess = make47aRig();
  delete posLess.helios.pos;
  assert.equal(posLess.helios.pos, undefined, 'fixture: helios entity lacks pos entirely');
  let verdict;
  assert.doesNotThrow(() => {
    verdict = is47aScavengerCounterplayAuthorized(posLess.state, posLess.actor, posLess.player);
  }, 'pos-less helios must fail closed, not throw at station.pos.x');
  assert.equal(verdict, false, 'no pos-ful helios in slice: counterplay not authorized');

  const nanFirst = make47aRig();
  nanFirst.helios.pos = { x: NaN, z: 0 };
  const validHelios = station(33, 'station_helios', 'faction_scn', { x: 0, z: 0 }, 72);
  nanFirst.state.entityList.push(validHelios);
  nanFirst.state.entities.set(33, validHelios);
  // A lone NaN-pos helios asserting false would be vacuous against the finite-clause variant
  // (NaN >= 1200^2 is also false), so the NaN helios sits first with a valid helios behind it:
  // only the finite clauses let the find reach the valid station and authorize.
  assert.equal(is47aScavengerCounterplayAuthorized(nanFirst.state, nanFirst.actor, nanFirst.player), true,
    'NaN-pos helios is skipped, the pos-ful helios behind it authorizes');
});

test('A07 G: is47a reuses the shared station substrate within a tick (round-5 pin D)', () => {
  // Derivation: is47a reads stationSubstrateFor(state).slice at engagementAuthority.js:263 —
  // the same shared entry protectedStationAt builds at :642 — not stationEntities(state) per
  // call. On this index-less rig a substrate build is exactly one roster walk (counter at
  // src/core/entityQuery.js:510-514, index-less walkInto via queryLane at :735), the counting
  // seam the A/C/D blocks above use. A variant calling stationEntities directly inside is47a
  // walks once per is47a call, so repeat same-tick calls would raise the count instead of
  // adding zero.
  const rig = make47aRig();
  assert.equal(rig.state.entityIndex, undefined, 'index-less rig: builds count as walks');
  const before = entityListWalkCount();
  assert.equal(is47aScavengerCounterplayAuthorized(rig.state, rig.actor, rig.player), true);
  assert.equal(entityListWalkCount() - before, 1, 'first is47a builds the substrate once');
  assert.equal(is47aScavengerCounterplayAuthorized(rig.state, rig.actor, rig.player), true);
  assert.equal(is47aScavengerCounterplayAuthorized(rig.state, rig.actor, rig.player), true);
  assert.equal(entityListWalkCount() - before, 1, 'second+ is47a calls in the same tick add zero walks');

  const shared = make47aRig();
  const sharedBefore = entityListWalkCount();
  assert.equal(protectedStationAt(shared.state, { pos: { x: 900, z: 0 } })?.stationId, 'station_helios');
  assert.equal(entityListWalkCount() - sharedBefore, 1, 'protectedStationAt builds the substrate');
  assert.equal(is47aScavengerCounterplayAuthorized(shared.state, shared.actor, shared.player), true);
  assert.equal(is47aScavengerCounterplayAuthorized(shared.state, shared.actor, shared.player), true);
  assert.equal(entityListWalkCount() - sharedBefore, 1, 'is47a hits the entry protectedStationAt built, adds zero walks');
});
