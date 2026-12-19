// X41 pins: restoring a populated sector reattaches each mission's targets by
// durable mission+slot identity in ONE producer pass (no per-mission full
// living-actor walk, no retained cache), preserving per-site tie rules, and
// the skim-wreck idempotence check reads entityList membership through the
// maintained position owner instead of a full includes() scan per wreck.
//
//   restore adopt — pre-existing bodies attach once; a dead same-slot body
//                   stays dead; a generic duplicate slot is promoted to the
//                   lowest vacant slot (old rule, unchanged); a re-created
//                   body under a recycled numeric id attaches by its durable
//                   stamp as the new object, an unstamped recycled id never
//                   attaches; a repeat pass changes nothing (no duplicate
//                   ids, no completion, progress/reward preserved).
//   midway abort  — abandoning the chunked pass between missions leaves the
//                   unreached mission unadopted, and the next full pass
//                   completes the reattach exactly once.
//   skim wrecks   — a live pre-existing wreck is never duplicated, a dead one
//                   is replaced once, and membership still resolves after the
//                   entityList array itself is replaced (position column
//                   discarded, owner falls back to identity search).
//   engagement    — the chunked restore over a populated sector performs
//                   exactly one living-view walk for all missions (the pass
//                   sink reaches the adopter), counted at the entityList
//                   seam; outcomes alone cannot see a dropped sink. The
//                   fixture is adoption-only (spawn seam nulled, every
//                   target pre-placed and stamped) so the entity-index
//                   version never moves mid-pass and no rebuild is owed.
//   tow incumbent — a tow core already named in targetEntityIds before the
//                   pass adopt appears exactly once (merge vs rockHits).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as missionData from '../src/data/missions.js';
import { missions } from '../src/systems/missions.js';
import { entityListPosition, noteEntityListPush } from '../src/core/entityQuery.js';

class Bus {
  constructor() { this.handlers = new Map(); this.log = []; }
  on(name, fn) { const rows = this.handlers.get(name) || []; rows.push(fn); this.handlers.set(name, rows); }
  emit(name, payload) {
    this.log.push({ name, payload });
    for (const fn of [...(this.handlers.get(name) || [])]) fn(payload);
  }
}

function baseState() {
  return {
    meta: { seed: 41, playtimeS: 0 },
    seed: 41,
    tick: 0,
    simTime: 100,
    mode: 'flight',
    playerId: 1,
    player: {
      credits: 500000,
      researchPoints: 0,
      cargo: { items: {}, capVolume: 500, capMass: 500, usedVolume: 0, usedMass: 0 },
      stats: {},
    },
    missions: {
      boards: {},
      active: [],
      completedLog: [],
      receipts: [],
      nextId: 1,
      config: JSON.parse(JSON.stringify(missionData.MISSION_TUNING)),
    },
    story: { beatIndex: 2, branch: null, flags: {}, chainProgress: 0 },
    factions: { faction_scn: { rep: 500 } },
    world: { currentSectorId: 'sector_forge', activeSector: { stations: [] } },
    economy: { markets: {} },
    entities: new Map(),
    entityList: [],
    ui: { docked: false, dockedStationId: null, trackedMissionId: null },
    nav: {},
    settings: { gameplay: { tutorialHints: false } },
  };
}

function boot(state, helpers = {}) {
  const bus = new Bus();
  const sys = { ...missions };
  sys.init({
    state, bus,
    helpers: { voice: { say: () => true }, ...helpers },
    registry: { get: () => null },
  });
  return { bus, sys };
}

function register(state, e) {
  state.entities.set(e.id, e);
  state.entityList.push(e);
  return e;
}

function body(state, id, data = {}, extra = {}) {
  return register(state, {
    id, type: 'ship', alive: true, pos: { x: 120, z: -40 }, data, ...extra,
  });
}

function stamped(state, id, missionId, slot = 0, extra = {}) {
  return body(state, id, {
    missionId, missionTag: missionId, missionTargetSlot: slot,
    worldRecordId: `wr:x41:${missionId}:${id}`,
    identityKey: `mission:${missionId}:${slot}`,
  }, extra);
}

function bounty(id) {
  return {
    id,
    type: 'bounty_hunt',
    status: 'active',
    needsTargets: true,
    title: `Writ: ${id}`,
    factionId: 'faction_scn',
    stationId: 'station_helios',
    destStationId: 'station_forge',
    destSectorId: 'sector_forge',
    reward_cr: 800,
    collateral_cr: 0,
    objectiveProgress: 0,
    objectiveTarget: 1,
    targetEntityIds: [],
    params: { clearCount: 1, killCount: 0, targetStrength: 1.5 },
    storyTag: null,
    storyTarget: null,
    source: null,
    cause: null,
  };
}

test('x41 restore pass reattaches pre-existing targets once, by durable stamp', () => {
  const state = baseState();
  const { sys } = boot(state);
  body(state, 1, {}, { isPlayer: true });
  // Populated sector: ambient hulls no mission owns.
  for (let id = 300; id < 320; id++) body(state, id, { defId: 'ship_kestrel' });

  const a = bounty('mx41a');
  const b = bounty('mx41b');
  const c = bounty('mx41c');
  state.missions.active.push(a, b, c);

  // A: two live bodies stamped slot 0 — the lodged duplicate keeps the old
  // generic rule (promoted to the lowest vacant slot, never dropped).
  const a20 = stamped(state, 20, 'mx41a', 0);
  const a30 = stamped(state, 30, 'mx41a', 0);
  // B: one live body and one dead body stamped the same slot.
  const b40 = stamped(state, 40, 'mx41b', 0);
  const b41dead = stamped(state, 41, 'mx41b', 0, { alive: false });
  // C: the original slot-0 body left the world; a re-created body carries the
  // same numeric id and stamp as a new object, beside an unstamped recycled id.
  const orphan = { id: 50, type: 'ship', alive: true, pos: { x: 0, z: 0 },
    data: { missionId: 'mx41c', missionTag: 'mx41c', missionTargetSlot: 0 } };
  const c50 = stamped(state, 50, 'mx41c', 0, { occupantGeneration: 9 });
  const recycled51 = body(state, 51, { defId: 'ship_kestrel' });

  sys.spawnTargetsForSector('sector_forge');

  // Old-code order (before snapshot src/systems/missionSpawningOps.js
  // _adoptLiveMissionTargets): candidates.sort (:247-254) compares durable
  // slots only when they differ; an equal-slot pair falls into the
  // slotted-first `if (aSlot != null) return -1` (:251) before the stable-id
  // tiebreak (:253) is ever reached, so equal-slot duplicates are decided by
  // living-actor roster input order (entityList 20-before-30 above), reversed
  // by that always--1 comparator. The first processed body keeps slot 0, the
  // later duplicate is promoted via lowestVacantSlot (:277), and
  // targetEntityIds follows assigned slots (:334-335): [30, 20].
  assert.deepEqual(a.targetEntityIds, [30, 20],
    'both stamped bodies attach, in the old equal-slot roster order');
  assert.equal(a30.data.missionTargetSlot, 0);
  assert.equal(a20.data.missionTargetSlot, 1,
    'the duplicate slot-0 body is promoted to the lowest vacant slot, as before');
  assert.deepEqual(b.targetEntityIds, [40], 'only the live stamped body attaches');
  assert.equal(b41dead.alive, false, 'the dead same-slot body is never revived or adopted');
  assert.deepEqual(c.targetEntityIds, [50]);
  assert.equal(state.entities.get(50), c50,
    'the re-created body attaches as the new object under the recycled id');
  assert.notEqual(state.entities.get(50), orphan);
  for (const m of [a, b, c]) {
    assert.equal(m.status, 'active', 'reattach never completes the mission');
    assert.equal(m.objectiveProgress, 0, 'reattach never moves progress');
    assert.equal(m.reward_cr, 800, 'reattach never touches the reward');
    assert.equal(new Set(m.targetEntityIds).size, m.targetEntityIds.length,
      'no duplicate target ids');
    assert.ok(!m.targetEntityIds.includes(51), 'an unstamped recycled id never attaches');
    assert.ok(!m.targetEntityIds.some((id) => id >= 300), 'ambient hulls never attach');
  }
  assert.equal(recycled51.alive, true, 'the unrelated recycled body is untouched');
  assert.equal(b40.alive, true);

  // A repeat restore pass re-derives the same attachment exactly once.
  sys.spawnTargetsForSector('sector_forge');
  assert.deepEqual(a.targetEntityIds, [30, 20]);
  assert.deepEqual(b.targetEntityIds, [40]);
  assert.deepEqual(c.targetEntityIds, [50]);
  assert.equal(a20.data.missionTargetSlot, 1, 'the promoted slot is stable across passes');
});

test('x41 abandoning the chunked restore pass midway leaves the rest for the next pass', () => {
  const state = baseState();
  const { sys } = boot(state);
  body(state, 1, {}, { isPlayer: true });
  const a = bounty('mx41a');
  const b = bounty('mx41b');
  state.missions.active.push(a, b);
  stamped(state, 20, 'mx41a', 0);
  stamped(state, 40, 'mx41b', 0);

  const it = sys.spawnTargetsForSectorChunked('sector_forge');
  const first = it.next();
  assert.equal(first.done, false);
  assert.equal(first.value, 'mission-targets');
  assert.deepEqual(a.targetEntityIds, [20], 'the reached mission is adopted');
  assert.deepEqual(b.targetEntityIds, [], 'the unreached mission is not half-adopted');

  it.return();
  sys.spawnTargetsForSector('sector_forge');

  assert.deepEqual(a.targetEntityIds, [20], 'no duplicate attachment after the abort');
  assert.deepEqual(b.targetEntityIds, [40], 'the next full pass finishes the reattach once');
  assert.equal(b.status, 'active');
});

test('x41 skim wrecks never duplicate a live body, and membership survives an entityList swap', () => {
  const state = baseState();
  let nextId = 5000;
  const spawned = [];
  const spawnEntity = (spec) => {
    const e = { ...spec, alive: true, id: nextId++, data: spec.data || {} };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    noteEntityListPush(state.entityList, e);
    spawned.push(e);
    return e;
  };
  const { sys } = boot(state, { spawnEntity });
  const player = body(state, 1, {}, { isPlayer: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 });

  const skimData = (label) => ({
    contract47aSkim: true, scanLabel: label, salvagePool: { cmdty_alloys: 1 },
  });
  const escort1 = register(state, {
    id: 9001, type: 'wreck', alive: true, pos: { x: 10, z: 0 }, data: skimData('ESCORT-01 — WRECK'),
  });
  noteEntityListPush(state.entityList, escort1);
  assert.equal(entityListPosition(state.entityList, escort1), state.entityList.indexOf(escort1),
    'the maintained position owner resolves the pre-existing wreck');

  const liveSkim = () => [...state.entities.values()]
    .filter((e) => e.alive && e.data && e.data.contract47aSkim === true);
  const liveByLabel = (label) => liveSkim()
    .filter((e) => e.data.scanLabel === label).length;

  assert.equal(sys._spawnContract47aSkimWrecks({ id: 'mx41skim' }, 'dock'), 3);
  assert.equal(liveByLabel('ESCORT-01 — WRECK'), 1, 'the pre-existing wreck is not duplicated');
  assert.equal(liveSkim().length, 3);

  const escort2 = liveSkim().find((e) => e.data.scanLabel === 'ESCORT-02 — WRECK');
  escort2.alive = false;
  assert.equal(sys._spawnContract47aSkimWrecks({ id: 'mx41skim' }, 'dock'), 3);
  assert.equal(liveByLabel('ESCORT-02 — WRECK'), 1, 'the dead wreck is replaced exactly once');
  assert.equal(liveSkim().length, 3);

  // Replacing the entityList array discards its position column; the owner
  // must still answer by identity, and the idempotence check must not mint
  // a second copy of any label.
  state.entityList = state.entityList.slice();
  assert.equal(entityListPosition(state.entityList, escort1), state.entityList.indexOf(escort1),
    'the owner falls back to identity search on a swapped list');
  const spawnedBefore = spawned.length;
  assert.equal(sys._spawnContract47aSkimWrecks({ id: 'mx41skim' }, 'dock'), 3);
  assert.equal(spawned.length, spawnedBefore, 'no label is minted twice after the swap');
  assert.equal(liveSkim().length, 3);
  assert.equal(player.alive, true);
});

test('x41 chunked restore engages the single-pass join: one living-view walk for the whole pass', () => {
  const state = baseState();
  // Null the spawn seam for the measured pass: _spawnTargetsFor returns right
  // after adopt (missionSpawningOps.js:1108) when helpers.spawnEntity is
  // absent, so no mission target spawns between missions. Nothing appends to
  // the entity list or bumps entityIndexVersion during the pass, the version
  // the chunked pass rebuilds passLists on stays stable, and one snapshot
  // serves all three missions. Every mission's slot-0 body is pre-placed and
  // stamped below, so adopt alone satisfies each bounty quota and the spawn
  // pass owes nothing even where a seam exists.
  const { sys } = boot(state, { spawnEntity: null });
  body(state, 1, {}, { isPlayer: true });
  // Populated sector: ambient hulls no mission owns.
  for (let id = 300; id < 320; id++) body(state, id, { defId: 'ship_kestrel' });

  const a = bounty('mx41a');
  const b = bounty('mx41b');
  const c = bounty('mx41c');
  state.missions.active.push(a, b, c);
  stamped(state, 20, 'mx41a', 0);
  stamped(state, 40, 'mx41b', 0);
  stamped(state, 50, 'mx41c', 0);

  // Count living-view walks at the data seam: with no entity index the walk
  // reads every entityList slot exactly once, so one snapshot build costs
  // exactly entityList.length indexed reads. 24 bodies (player + 20 ambient
  // + 3 stamped) → one shared snapshot costs 24 reads; the pin requires the
  // total in [24, 48).
  //
  // Discrimination: on frozen code the composite _adoptLiveMissionTargets
  // wrapper in missions.js drops the passLists sink, so _spawnTargetsFor
  // reaches the adopter with passLists=null and each mission pays its own
  // direct forEachLivingWorldActor walk — 3 × 24 = 72 reads, attachments
  // still correct. No spawns are involved in that failure (this fixture
  // nulls the spawn seam and pre-places every target), so the frozen code
  // fails the <48 bound on visits alone, exactly as this pin intends.
  let visits = 0;
  const realList = state.entityList;
  const listLength = realList.length;
  state.entityList = new Proxy(realList, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^(0|[1-9]\d*)$/.test(prop)) visits++;
      return Reflect.get(target, prop, receiver);
    },
  });

  sys.spawnTargetsForSector('sector_forge');

  assert.deepEqual(a.targetEntityIds, [20]);
  assert.deepEqual(b.targetEntityIds, [40]);
  assert.deepEqual(c.targetEntityIds, [50]);
  assert.equal(listLength, 24, 'fixture holds 24 bodies: player + 20 ambient + 3 stamped');
  assert.ok(visits >= 24 && visits < 48,
    `one living-view walk served all three missions (${visits} indexed reads for ${listLength} bodies, want [24, 48))`);
});

test('x41 tow rock already named in targetEntityIds is adopted once, not merged and rock-hit twice', () => {
  const state = baseState();
  const { sys } = boot(state);
  body(state, 1, {}, { isPlayer: true });

  const tow = {
    id: 'mx41tow',
    type: 'tow_recovery',
    status: 'active',
    needsTargets: true,
    title: 'Tow: mx41tow',
    factionId: 'faction_scn',
    stationId: 'station_helios',
    destStationId: 'station_forge',
    destSectorId: 'sector_forge',
    reward_cr: 800,
    collateral_cr: 0,
    objectiveProgress: 0,
    objectiveTarget: 1,
    // The ensure pass between chunk slices already attached the live core.
    targetEntityIds: [60],
    params: {},
    storyTag: null,
    storyTarget: null,
    source: null,
    cause: null,
  };
  state.missions.active.push(tow);

  const rock = register(state, {
    id: 60, type: 'asteroid', alive: true, pos: { x: 10, z: -20 },
    data: {
      missionId: 'mx41tow', missionTag: 'mx41tow', missionTargetSlot: 0,
      physicalRole: 'slag_core',
      worldRecordId: 'wr:x41tow:60', identityKey: 'mission:mx41tow:0',
    },
  });
  register(state, {
    id: 61, type: 'asteroid', alive: true, pos: { x: -30, z: 40 }, data: {},
  });

  sys.spawnTargetsForSector('sector_forge');

  assert.deepEqual(tow.targetEntityIds, [60],
    'the incumbent tow core appears exactly once');
  assert.equal(new Set(tow.targetEntityIds).size, tow.targetEntityIds.length,
    'no duplicate target ids');
  assert.equal(rock.data.missionTargetSlot, 0,
    'the core keeps its durable slot instead of being promoted as a second copy');
  assert.ok(!tow.targetEntityIds.includes(61), 'an unrelated field rock never attaches');
  assert.equal(tow.status, 'active');
});
