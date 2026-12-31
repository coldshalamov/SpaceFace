// R031 trial: alienEcology roster/lookup/alloc sites. Line numbers below are
// PRE-edit (snapshot .devshots/ember-night/20261219T000100Z/R031/before/);
// landed hunks shift later lines by +11 (import+scratch) and signals by +8 more.
//
// Owner/cadence census: tickAlienEcology is called by world.update
// (world.js:5979) every fixed tick; materializeAlienEcology runs in dressing
// spawn (world.js:4155) plus the veil-nursery 1 Hz retry inside
// tickAlienEcology (tick%60). tickAlienEcologySites already builds a
// version-latched fauna cast (FAUNA_SCAN_LANES, ex-L1816-1846) — the roster
// sites below were the remaining whole-entityList walks in the tick and in
// the relocation event.
//
// ROSTER landed (tests A-C): queryTypes(state,'prop',scratch,'list') + the
// original data predicate for relocate (ex-L204), tow find (ex-L252) and both
// rib-move loops (ex-L285, ex-L319); queryTypes(state,'fauna',scratch,'list')
// for fireClaimTorches (ex-L4114). Proof: ribs have exactly one producer,
// type 'prop' (veilRayNursery.js:200-213 materializeNurseryDressing, stamp at
// spawn, no setEntityType flip site stamps veilNurseryRib); fauna lane members
// are type 'fauna' by construction. entityQuery contract (entityQuery.js:12-23):
// dead members never served (every replaced loop already skipped
// alive===false), 'list' order is entityList order, and a stale/unpublished
// index answers with the full filtered walk — so no published-grid assumption
// is load-bearing. Each loop re-queries immediately before iterating: the
// scatter/toast listeners before the tow loop (ex-L274-278,261+) and any
// mid-tick spawn are seen exactly as the live entityList loop saw them.
// tickNurseryRelocation's adults list (ex-L309) already rides the passed
// fauna cast, untouched. claimCrewTarget (ex-L4074) STOP-COLD (test D):
// the proxyEntityId cache (ex-L4069-4073) makes the walk once-per-proxy-life,
// and the (worldSiteId,componentId) stamp is mixed-type across producers —
// 'wreck' proxy spec (worldSiteRuntime.js:593,627), 'payload' structural
// (worldSiteRuntime.js:1490), far-restore (farActorTable.js:605) — so a
// lane-only winner is a producer-enumeration gamble for a cache-miss-only gain.
//
// LOOKUP all STOP-COLD (tests D-G): clearWarmFreighterGrowth indexOf
// (ex-L377) runs only on host loss/re-materialize over cache.items
// (ring+ambient rows, tens) and dropDressingRow itself rebuilds by
// rows.indexOf (dressingTable.js:206), so batching the splice saves the
// smaller half of a rare-event cost; emitEcologyOffer board.slots.some /
// missions.active.some (ex-L927-929) run once per latched close-band entry
// and MUST re-read after each synchronous mission:offered answer
// (ex-L886-889 comment) — a cached Set across missions would be stale by
// construction; hullLosses.find (ex-L2096) is capped at 200 rows
// (worldRecords.js:81) whose winner mutates without any version: push +
// evict-splice (worldRecords.js:284-287), echo assignment onto the last row
// (playerHullEcho.js:15-18 boundLoss), whole-array normalize replace
// (worldRecords.js:323) — and boundLoss in the hull-echo owner still scans
// per tick outside this write set; morphologyMix.includes (ex-L2166,2179,
// 4213) scans frozen authored arrays of length 3-6 (alienEcology data).
//
// ALLOC: signals filter landed (test H) — ex-L2285 replaced the array every
// tick when non-empty; now the array is replaced only when a signal aged out
// (negated keep-predicate, NaN t ages out exactly as filter did). retire
// slice landed (test I) — ex-L423 copied the whole dressing table to walk it
// while dropDressingRow splices rows; now only doomed ids are collected
// (same forward drop order, same mid-retire side-effect behaviour).
// materialize onBoard Set (ex-L830) STOP (test J): it is already the O(1)
// dedupe structure, sized by active.pois, built per site-materialize
// (sector-enter + nursery 1 Hz retry), plan length <=3 phantoms + <=3
// false-fauna (alienEcology.js:1338-1361); a linear scan would trade the
// lookup away to save one small transient. mission.log.slice (ex-L910)
// STOP: once per latched offer, <=140 chars. tickAlienEcologySites
// predatorSiteIds Set (ex-L1813) STOP (test K): allocated once in the cache
// literal, cleared in place on rebuild (ex-L1827-1828), has() per site-tick.
//
// Limits: stub-world tests exercise the query walk fallbacks (no entityIndex);
// the fresh-index gather path is proven by test B's zero-walk enumeration and
// by entityQuery's own suite. Crew/hull/offer drives use the same stub seams
// as alienEcology.test.mjs/alienEcologyDeep.test.mjs (live helpers.spawnEntity,
// tickAlienEcology, synchronous bus handlers standing in for board/registry).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALIEN_SITES, NURSERY_CLAIM_CREW, ecologyMissionsForSite } from '../src/data/alienEcology.js';
import { ensureAlienEcologyState } from '../src/data/alienEcologyState.js';
import { WARM_FREIGHTER_HOST } from '../src/data/warmFreighter.js';
import { mulberry32, hash32 } from '../src/core/rng.js';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { entityListWalkCount, queryTypes } from '../src/core/entityQuery.js';
import { insertDressingRow } from '../src/world/dressingTable.js';
import { veilNurseryMemory } from '../src/world/veilRayNursery.js';
import {
  materializeAlienEcology, relocateAlienEcologySite, resolveWarmFreighterHost,
  setRevelation, tickAlienEcology,
} from '../src/systems/alienEcology.js';

const VEIL = ALIEN_SITES.veil_ray_nursery;
const CINDER = ALIEN_SITES.cinder_nursery;

function makeState(sectorId = 'sector_charon_expanse') {
  return {
    meta: { seed: 47 }, simTime: 0, tick: 0, playerId: 1,
    entities: new Map(), entityList: [],
    world: { currentSectorId: sectorId, sectors: {}, activeSector: { dressing: [], pois: [] } },
  };
}

function makeWorld(state, { onEmit = null } = {}) {
  const emitLog = [];
  const world = {
    state, emitLog,
    helpers: {
      mulberry32, hash32,
      spawnEntity: (spec) => {
        const e = { ...spec, alive: true, pos: { x: spec.pos.x, z: spec.pos.z } };
        e.id = state.entities.size + 100;
        state.entities.set(e.id, e);
        state.entityList.push(e);
        return e;
      },
      removeEntity: (id) => { const e = state.entities.get(id); if (e) e.alive = false; },
    },
    _toGlobal: (local) => ({ x: local.x, z: local.z }),
    _toLocal: (pos) => ({ x: pos.x, z: pos.z }),
    bus: {
      emit: (type, p) => { emitLog.push({ type, p }); if (onEmit) onEmit(type, p); },
      on: () => {},
    },
  };
  world.active = state.world.activeSector;
  return world;
}

function addPlayer(state, x, z) {
  const player = { id: state.playerId, type: 'ship', pos: { x, z }, vel: { x: 0, z: 0 }, data: { fittings: [] } };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  return player;
}

function makeNursery() {
  const state = makeState();
  const world = makeWorld(state);
  setRevelation(state, 2);
  const active = { dressing: [], pois: [] };
  state.world.activeSector = active; world.active = active;
  materializeAlienEcology(world, { id: VEIL.sectorId }, active, [VEIL]);
  return { state, world, active };
}

const ribsOf = (state) => state.entityList
  .filter((e) => e.alive !== false && Number.isInteger(e.data?.veilNurseryRib))
  .sort((a, b) => a.data.veilNurseryRib - b.data.veilNurseryRib);

test('A R031 roster relocate: shuffled order, dead-rib edge, late rejoin, one walk per query (stub index-less state)', () => {
  // Shuffled: relocation parity is order-independent (count of 7), and the
  // prop query costs exactly one fallback walk on an index-less state.
  {
    const { state, world } = makeNursery();
    assert.equal(ribsOf(state).length, 7, 'census: seven substrate ribs materialize');
    assert.ok(ribsOf(state).every((e) => e.type === 'prop'), 'sole rib producer stamps type prop');
    state.entityList.reverse();
    assert.equal(state.entityList.filter((e) => e.alive !== false && e.type === 'prop'
      && e.data?.siteId === VEIL.siteId && Number.isInteger(e.data.veilNurseryRib)).length, 7,
      'oracle: shuffled list still holds seven live ribs');
    const walks = entityListWalkCount();
    const r = relocateAlienEcologySite(world, { siteId: VEIL.siteId,
      center: { x: VEIL.center.x + 5, z: VEIL.center.z }, duration: 10 });
    assert.equal(r.ok, true, `shuffled relocate accepted (${JSON.stringify(r)})`);
    assert.equal(entityListWalkCount() - walks, 1, 'one prop-lane query walk, no second entityList pass');
  }
  // Edge: a dead rib breaks the substrate count.
  {
    const { state, world } = makeNursery();
    ribsOf(state)[3].alive = false;
    const r = relocateAlienEcologySite(world, { siteId: VEIL.siteId,
      center: { x: VEIL.center.x + 5, z: VEIL.center.z }, duration: 10 });
    assert.deepEqual(r, { ok: false, reason: 'substrate-unavailable' });
  }
  // Late spawn/rejoin: absent rib fails, rejoining at the list end restores.
  {
    const { state, world } = makeNursery();
    const rib = ribsOf(state)[1];
    state.entityList.splice(state.entityList.indexOf(rib), 1);
    assert.equal(relocateAlienEcologySite(world, { siteId: VEIL.siteId,
      center: { x: VEIL.center.x + 5, z: VEIL.center.z }, duration: 10 }).reason,
      'substrate-unavailable', 'rib absent from the live list is not resurrected');
    state.entityList.push(rib);
    assert.equal(relocateAlienEcologySite(world, { siteId: VEIL.siteId,
      center: { x: VEIL.center.x + 5, z: VEIL.center.z }, duration: 10 }).ok, true,
      'late rejoin at the list end counts again');
  }
});

test('B R031 roster relocate on a real indexed state: fresh gather walks nothing, foreign splice falls back to one walk', (t) => {
  const sim = createSimulation({ seed: 31031 });
  t.after(() => sim.dispose());
  const state = sim.state;
  state.world.currentSectorId = VEIL.sectorId;
  ensureAlienEcologyState(state).sites[VEIL.siteId] = {};
  setRevelation(state, 2);
  const world = { state, _toGlobal: (l) => ({ x: l.x, z: l.z }) };
  const decoys = [];
  for (let i = 0; i < 6; i += 1) {
    decoys.push(sim.spawn({ type: 'asteroid', pos: { x: i * 100, z: 0 }, radius: 5, data: {} }));
  }
  const ribs = [];
  for (let i = 0; i < 7; i += 1) {
    ribs.push(sim.spawn({ type: 'prop', pos: { x: VEIL.center.x + i * 10, z: VEIL.center.z }, radius: 13,
      data: { siteId: VEIL.siteId, veilNurseryRib: i, ...(i === 0 ? { nurseryTowOffset: { x: 60, z: 0 } } : {}) } }));
  }
  assert.deepEqual(queryTypes(state, 'prop', [], 'list').map((e) => e.id),
    state.entityList.filter((e) => e.alive !== false && e.type === 'prop').map((e) => e.id),
    'prop lane equals the typed walk on a fresh index');
  const walks = entityListWalkCount();
  const r = relocateAlienEcologySite(world, { siteId: VEIL.siteId,
    center: { x: VEIL.center.x + 5, z: VEIL.center.z }, duration: 10 });
  assert.equal(r.ok, true, `indexed relocate accepted (${JSON.stringify(r)})`);
  assert.equal(entityListWalkCount() - walks, 0, 'fresh published index: lane gather, zero list walks');
  // Foreign splice bypasses the upkeep hooks: the index goes stale and the
  // same query must answer by fallback walk with the same count.
  const rib3 = ribs[3];
  state.entityList.splice(state.entityList.indexOf(rib3), 1);
  state.entityList.push(rib3);
  const walks2 = entityListWalkCount();
  const dup = relocateAlienEcologySite(world, { siteId: VEIL.siteId,
    center: { x: VEIL.center.x + 5, z: VEIL.center.z }, duration: 10 });
  assert.equal(dup.ok, true, 'duplicate same-center request still accepted after foreign rejoin');
  assert.equal(entityListWalkCount() - walks2, 1, 'stale index after foreign splice: exactly one fallback walk');
  assert.deepEqual(queryTypes(state, 'prop', [], 'list').map((e) => e.id),
    state.entityList.filter((e) => e.alive !== false && e.type === 'prop').map((e) => e.id),
    'lane answer still equals the walk after the foreign splice');
});

test('C R031 roster tow + scripted relocation: non-tow ribs follow the tow rib; move telescopes to the goal', () => {
  // Tow: displacing rib 0 with velocity starts a tow; ribs 1-6 shift by the
  // same delta and rib 0 is left to native physics (not moved by the loop).
  {
    const { state, world } = makeNursery();
    addPlayer(state, 0, 0);
    veilNurseryMemory(state); // tickVeilNursery would create this on tick 1; tow reads it first
    const ribs = ribsOf(state);
    const before = ribs.map((e) => ({ ...e.pos }));
    ribs[0].pos.x += 30;
    ribs[0].vel = { x: 10, z: 0 };
    state.simTime = 1 / 60;
    tickAlienEcology(world, 1 / 60);
    for (let i = 1; i < 7; i += 1) {
      assert.ok(Math.abs(ribs[i].pos.x - (before[i].x + 30)) < 1e-4,
        `rib ${i} followed the tow by 30 (got ${ribs[i].pos.x - before[i].x})`);
      assert.ok(Math.abs(ribs[i].pos.z - before[i].z) < 1e-4, `rib ${i} tow is purely along dx`);
    }
    assert.ok(Math.abs(ribs[0].pos.x - (before[0].x + 30)) < 1e-4, 'tow rib itself is not moved by the ecology loop');
  }
  // Scripted move: every rib shifts by the interpolated delta each tick.
  {
    const { state, world } = makeNursery();
    addPlayer(state, 0, 0);
    const r = relocateAlienEcologySite(world, { siteId: VEIL.siteId,
      center: { x: VEIL.center.x + 5, z: VEIL.center.z }, duration: 1 });
    assert.equal(r.ok, true, `gentle move accepted (${JSON.stringify(r)})`);
    const ribs = ribsOf(state);
    const before = ribs.map((e) => ({ ...e.pos }));
    for (let i = 0; i < 60; i += 1) { state.simTime += 1 / 60; tickAlienEcology(world, 1 / 60); }
    for (let i = 0; i < 7; i += 1) {
      assert.ok(Math.abs(ribs[i].pos.x - (before[i].x + 5)) < 1e-3,
        `rib ${i} relocation telescopes to +5 (got ${ribs[i].pos.x - before[i].x})`);
    }
  }
});

test('D R031 claim crew: proxy cache wins ties, removal re-walks, same-id respawn serves the new object; torches ride the fauna lane', () => {
  const state = makeState();
  const world = makeWorld(state);
  const active = { dressing: [], pois: [] };
  state.world.activeSector = active; world.active = active;
  materializeAlienEcology(world, { id: CINDER.sectorId }, active);
  addPlayer(state, CINDER.center.x, CINDER.center.z);
  const c = NURSERY_CLAIM_CREW;
  // Cutter spawn bearings (spawnClaimCutters): ang=(i/crewSize)*2PI+0.7 at spawnRadius-120.
  const cutterSpawn = (i) => {
    const ang = (i / c.crewSize) * Math.PI * 2 + 0.7;
    return { x: CINDER.center.x + Math.cos(ang) * (c.spawnRadius - 120),
      z: CINDER.center.z + Math.sin(ang) * (c.spawnRadius - 120) };
  };
  const proxySpec = (pos) => ({ type: 'wreck', pos: { ...pos }, radius: 10,
    data: { worldSiteId: c.worldSiteId, worldSiteComponentId: c.componentId } });
  const proxyA = world.helpers.spawnEntity(proxySpec(cutterSpawn(0)));
  const proxyB = world.helpers.spawnEntity(proxySpec(cutterSpawn(1)));
  state.sites = { worldById: { [c.worldSiteId]: { completedOperations: {} } } };
  let beamCalls = 0;
  world.registry = { get: (name) => (name === 'asteroidSites'
    ? { applyWorldSiteBeamOperation: () => { beamCalls += 1; return { ok: true, duplicate: false, receipt: { complete: false } }; } }
    : undefined) };
  const cinderFauna = state.entityList.filter((e) => e.data?.ecology?.siteId === CINDER.siteId && !e.data.ecology.aggregate);
  assert.ok(cinderFauna.length >= 2, 'cinder cast materialized for the torch beat');
  const normalFauna = cinderFauna[0];
  const fleeFauna = cinderFauna[1];
  assert.equal(normalFauna.type, 'fauna', 'torch subject is a fauna-lane member (materialize stamps type fauna)');
  assert.equal(normalFauna.data.ecology.siteId, CINDER.siteId, 'torch subject carries the cinder nursery siteId');
  const crewRec = () => ensureAlienEcologyState(state).sites[CINDER.siteId].claimCrew;

  state.simTime = 0;
  tickAlienEcology(world, 1 / 60); // arm: arriving, armedAt = 0 + armedS
  assert.equal(crewRec()?.state, 'arriving');
  state.simTime = c.armedS + 1;
  tickAlienEcology(world, 1 / 60); // spawn cutters, working
  assert.equal(crewRec()?.state, 'working');
  assert.equal(crewRec().cutterIds.length, c.crewSize);
  const fireTime = state.simTime;
  // Torch subjects are set on the firing tick (torches run before tickFauna).
  // The player sits on the site centre, inside needle_swarm's threaten ring
  // (cast offsets r 40..200 from centre, threatenR 150), so the two pre-fire
  // tickFauna ticks panic the aim subject to 'flee' — a drive fireClaimTorches
  // skips in both the pre-R031 entityList walk and the landed fauna-lane query
  // (identical failure on before-code). Return it to its spawn drive ('drift')
  // as the non-flee counterpart of the fleeing subject below; the lureTarget
  // asserted next is still written live by fireClaimTorches.
  normalFauna.data.ecology.driveState = 'drift';
  fleeFauna.data.ecology.driveState = 'flee';
  tickAlienEcology(world, c.workBatchS); // cutter 0 sits on proxyA: batch fires torches
  assert.equal(beamCalls, 1, 'one accepted crew batch reached the world-site intake');
  assert.equal(crewRec().proxyEntityId, proxyA.id, 'tied proxies: first in list order wins the cache');
  assert.equal(normalFauna.data.ecology.lureTarget?.x, proxyA.pos.x, 'torches aim at the winning proxy');
  assert.equal(normalFauna.data.ecology.lureTarget?.z, proxyA.pos.z);
  // tickFauna's lure resolution writes null on ordinary ticks, so pin the aim
  // absence (no torch coordinates), not the null/undefined representation.
  assert.equal(fleeFauna.data.ecology.lureTarget?.x, undefined, 'fleeing fauna are skipped by the torch loop');
  assert.ok(ensureAlienEcologyState(state).sites[CINDER.siteId].signals
    .some((s) => s.kind === 'agitation' && s.t === fireTime), 'agitation signal posted at fire time');

  // Removal: dead proxy invalidates the cache; next tick re-walks to proxyB.
  proxyA.alive = false;
  tickAlienEcology(world, 1 / 60);
  assert.equal(crewRec().proxyEntityId, proxyB.id, 'dead proxy: re-walk finds the surviving tied proxy');

  // Same-id respawn: a new object under the cached id serves from
  // entities.get without a re-walk (the stale list object at -500 is ignored).
  const cutter0 = state.entities.get(crewRec().cutterIds[0]);
  cutter0.pos = { x: 0, z: 0 }; cutter0.vel = { x: 0, z: 0 };
  proxyB.pos = { x: -500, z: 0 };
  const replacement = { ...proxyB, alive: true, pos: { x: 500, z: 0 } };
  state.entities.set(proxyB.id, replacement);
  consumePhysicsCommand(cutter0); // drop the pushes toward the old proxies
  tickAlienEcology(world, 0.1);
  const push = (consumePhysicsCommand(cutter0)?.impulses ?? []).reduce((sum, i) => sum + i.x, 0);
  assert.ok(push > 0, `same-id respawn steers toward the replacement at +500 (push.x=${push})`);
});

function makeOfferWorld(onOffer) {
  const state = makeState('sector_sker_haven');
  const world = makeWorld(state, { onEmit: onOffer ? (type, p) => { if (type === 'mission:offered') onOffer(p); } : null });
  materializeAlienEcology(world, { id: 'sector_sker_haven' }, { dressing: [], pois: [] });
  state.world.sectors.sector_sker_haven = { tier: 3, stations: [{ id: 'station_sker' }] };
  state.missions = { boards: { station_sker: { slots: [] } }, active: [] };
  const player = addPlayer(state, -1500, -1600);
  return { state, world, player };
}

test('E R031 lookup offers: tied board slots mark once, synchronous removal forces retry, accepted ids mark, brief truncates at 140', () => {
  const missions = ecologyMissionsForSite(ALIEN_SITES.harvest_deep.siteId);
  assert.equal(missions.length, 3, 'census: harvest_deep carries three authored desks');
  const offerIds = missions.map((m) => `ecology_${m.id}`);
  // Tied slots + brief shape: pre-seeded duplicate slots satisfy the aboard
  // check even though the board handler adds nothing.
  {
    const seen = [];
    const { state, world } = makeOfferWorld((p) => seen.push(p));
    state.missions.boards.station_sker.slots = [
      { id: offerIds[0] }, { id: offerIds[0] }, { id: offerIds[1] }, { id: offerIds[2] }];
    tickAlienEcology(world, 0.5);
    const rec = ensureAlienEcologyState(state).sites.harvest_deep;
    assert.deepEqual(offerIds.map((id) => rec.offersEmitted[id.slice('ecology_'.length)] === true),
      [true, true, true], 'all three offers marked from the pre-seeded board');
    assert.equal(seen.length, 3);
    const m0 = missions[0];
    assert.equal(seen[0].brief, m0.log ? `"${m0.log.slice(0, 140)}"` : (m0.summary || null),
      'brief is the 140-char quoted log slice');
  }
  // Removal during the synchronous answer: slot vanishes inside emit, the
  // aboard check re-reads and refuses; leaving the band re-arms the retry.
  {
    let emits = 0;
    const { state, world, player } = makeOfferWorld((p) => {
      emits += 1;
      const slots = state.missions.boards.station_sker.slots;
      const at = slots.findIndex((s) => s.id === p.id);
      if (at >= 0) slots.splice(at, 1);
    });
    state.missions.boards.station_sker.slots = offerIds.map((id) => ({ id }));
    tickAlienEcology(world, 0.5);
    let rec = ensureAlienEcologyState(state).sites.harvest_deep;
    assert.equal(Object.keys(rec.offersEmitted).length, 0, 'slots removed inside emit: nothing marked');
    player.pos = { x: 8000, z: 8000 };
    tickAlienEcology(world, 0.5); // leave past close*1.5: offerArmed resets
    player.pos = { x: -1500, z: -1600 };
    state.missions.boards.station_sker.slots = offerIds.map((id) => ({ id }));
    tickAlienEcology(world, 0.5);
    assert.equal(emits, 6, 're-entry retries all three offers');
    rec = ensureAlienEcologyState(state).sites.harvest_deep;
    assert.equal(Object.keys(rec.offersEmitted).length, 0, 'retry answered by removal again: still unmarked');
  }
  // Same-id respawn into active custody: accepted check marks despite no slot.
  {
    const { state, world } = makeOfferWorld((p) => {
      state.missions.active.push({ id: p.id }, { sourceOfferId: p.id });
    });
    tickAlienEcology(world, 0.5);
    const rec = ensureAlienEcologyState(state).sites.harvest_deep;
    assert.deepEqual(offerIds.map((id) => rec.offersEmitted[id.slice('ecology_'.length)] === true),
      [true, true, true], 'accepted custody (id and sourceOfferId ties) marks every offer');
  }
});

test('F R031 lookup hullLosses: first tied echo wins, removal promotes the next, replacement object is served fresh (no cache)', () => {
  const site = ALIEN_SITES.preserved_cockpit;
  const lossRow = (name, lossId, echoSiteId = site.siteId) => ({
    lossId, name, shipDefId: 'ship_hornet', shipClass: 'Hornet',
    sectorId: 'sector_charon_expanse', lostAt: 1, rot: 0, radius: 14,
    echo: { siteId: echoSiteId, observed: false, leg: 0, aligned: false, recovered: false },
  });
  const run = (losses) => {
    const state = makeState();
    const world = makeWorld(state);
    state.world.records = { hullLosses: losses };
    materializeAlienEcology(world, { id: site.sectorId }, state.world.activeSector, [site]);
    addPlayer(state, site.center.x + 1500, site.center.z); // long band: 1200 < d < 2000
    tickAlienEcology(world, 1 / 60);
    return world.emitLog.filter((e) => e.type === 'toast' && /old flight signature/.test(e.p.text || ''));
  };
  const a = lossRow('Alpha Hull', 'loss_a');
  const b = lossRow('Bravo Hull', 'loss_b');
  const c = lossRow('Charlie Hull', 'loss_c', 'other_site');
  const first = run([a, b, c]);
  assert.equal(first.length, 1, 'long-band arrival beat fires once');
  assert.ok(first[0].p.text.includes('Alpha Hull'), 'tied echo.siteId: first row wins');
  assert.ok(!first[0].p.text.includes('Bravo Hull'));
  const promoted = run([b, c]);
  assert.ok(promoted[0]?.p.text.includes('Bravo Hull'), 'removing the winner promotes the next tied row');
  const a2 = lossRow('Respawned Hull', 'loss_a');
  const replaced = run([a2, b]);
  assert.ok(replaced[0]?.p.text.includes('Respawned Hull'),
    'same lossId, new object: the live row is read, proving no stale lookup cache is safe to add');
});

test('G R031 lookup census: morphology mixes are frozen authored arrays of at most six', () => {
  let counted = 0;
  for (const site of Object.values(ALIEN_SITES)) {
    if (!Array.isArray(site.morphologyMix)) continue;
    counted += 1;
    assert.ok(Object.isFrozen(site.morphologyMix), `${site.siteId} mix is frozen`);
    assert.ok(site.morphologyMix.length <= 6, `${site.siteId} mix length ${site.morphologyMix.length} <= 6`);
  }
  assert.ok(counted >= 10, `census covered ${counted} authored mixes`);
});

function makeSignalWorld() {
  const state = makeState();
  const world = makeWorld(state);
  materializeAlienEcology(world, { id: 'sector_charon_expanse' }, state.world.activeSector);
  addPlayer(state, 0, 0);
  state.simTime = 100;
  const rec = ensureAlienEcologyState(state).sites.cinder_nursery;
  return { state, world, rec };
}

test('H R031 alloc signals: fresh array kept when nothing aged out, replaced only on expiry, retained array untouched', () => {
  // All fresh: no replacement (the landed allocation saving); contents kept.
  {
    const { state, world, rec } = makeSignalWorld();
    rec.signals = [{ kind: 'fresh', t: 95 }];
    const retained = rec.signals;
    tickAlienEcology(world, 1 / 60);
    assert.equal(rec.signals, retained, 'no-aged-out tick keeps the same array (no filter allocation)');
    assert.equal(rec.signals[0].kind, 'fresh');
  }
  // Mixed: aged entries drop into a fresh array; the retained old array is unchanged.
  {
    const { state, world, rec } = makeSignalWorld();
    rec.signals = [{ kind: 'old', t: 0 }, { kind: 'fresh', t: 90 }];
    const retained = rec.signals;
    tickAlienEcology(world, 1 / 60);
    assert.notEqual(rec.signals, retained, 'expiry tick replaces the array exactly once');
    assert.deepEqual(retained.map((s) => s.kind), ['old', 'fresh'], 'retained pre-tick array is unchanged');
    assert.ok(!rec.signals.some((s) => s.kind === 'old'), 'aged signal dropped');
    assert.ok(rec.signals.some((s) => s.kind === 'fresh'), 'fresh signal kept');
  }
  // Shrink to empty, then re-enter: producers push into the live array.
  {
    const { state, world, rec } = makeSignalWorld();
    rec.signals = [{ kind: 'old', t: 0 }];
    const retained = rec.signals;
    tickAlienEcology(world, 1 / 60);
    assert.equal(rec.signals.length, 0);
    assert.notEqual(rec.signals, retained);
    assert.equal(retained.length, 1, 'retained array still holds the aged signal');
    rec.signals.push({ kind: 'new', t: 100 });
    const live = rec.signals;
    tickAlienEcology(world, 1 / 60);
    assert.equal(rec.signals, live, 're-entered fresh signal survives with no replacement');
    assert.ok(rec.signals.some((s) => s.kind === 'new'));
  }
  // Empty stays put; non-finite t ages out exactly as the old filter dropped it.
  {
    const { state, world, rec } = makeSignalWorld();
    rec.signals = [];
    const retained = rec.signals;
    tickAlienEcology(world, 1 / 60);
    assert.equal(rec.signals, retained, 'empty signals untouched');
    rec.signals = [{ kind: 'nan', t: NaN }];
    tickAlienEcology(world, 1 / 60);
    assert.ok(!rec.signals.some((s) => s.kind === 'nan'), 'NaN-aged signal dropped like the filter dropped it');
  }
});

test('I R031 alloc retire: only marker rows drop, in forward order, survivors keep order; re-enter and empty are stable', () => {
  const state = makeState();
  const world = makeWorld(state);
  world.registry = { get: () => ({ siteWreckBinding: () => null }) };
  const marker = WARM_FREIGHTER_HOST.markerId;
  const insert = (data) => insertDressingRow(state, { type: 'fx', pos: { x: 1, z: 1 }, data });
  const keep1 = insert({ tag: 'keep1' });
  const drop1 = insert({ warmFreighterHostMarkerId: marker });
  const keep2 = insert({ warmFreighterHostMarkerId: 'someone_else' });
  const drop2 = insert({ warmFreighterHostMarkerId: marker });
  const table = state.world.dressing;
  assert.equal(resolveWarmFreighterHost(world), null, 'no binding: retire runs');
  assert.deepEqual(table.rows.map((r) => r.id), [keep1.id, keep2.id],
    'marker rows dropped, survivors retain relative order');
  assert.equal(table.byId.has(drop1.id), false);
  assert.equal(table.byId.has(drop2.id), false);
  const drop3 = insert({ warmFreighterHostMarkerId: marker });
  resolveWarmFreighterHost(world);
  assert.deepEqual(table.rows.map((r) => r.id), [keep1.id, keep2.id], 're-entered marker row drops on the next retire');
  assert.equal(table.byId.has(drop3.id), false);
  const empty = makeState();
  const emptyWorld = makeWorld(empty);
  emptyWorld.registry = world.registry;
  assert.equal(resolveWarmFreighterHost(emptyWorld), null, 'empty dressing table: retire is a no-op');
});

test('J R031 alloc/STOP materialize phantoms: pre-boarded phantom ids are not duplicated on re-materialize', () => {
  const state = makeState();
  const world = makeWorld(state);
  const active = { dressing: [], pois: [{ poiId: 'phantom_sector_charon_expanse_0', phantom: true, pos: { x: 0, z: 0 } }] };
  materializeAlienEcology(world, { id: 'sector_charon_expanse' }, active);
  materializeAlienEcology(world, { id: 'sector_charon_expanse' }, active);
  const phantomIds = active.pois.filter((p) => p && p.phantom === true && p.poiId).map((p) => p.poiId);
  assert.equal(new Set(phantomIds).size, phantomIds.length,
    `phantom poiIds unique after two materializes (${phantomIds.join(',')})`);
  assert.ok(phantomIds.includes('phantom_sector_charon_expanse_0'), 'pre-boarded phantom retained once');
});