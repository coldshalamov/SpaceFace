// CARGO-81 — salvage-sort core custody: the core TAKES the host wreck's leading
// pool entry at mint; it must not copy it. The same entry was previously paid
// twice on one visit — once by mining._drainWreck on the host pool and once by
// salvage._deliverSortPocket on the core — in either order.
//
// Pins through the real producers: _makeSortPocket (mint), mining._drainWreck
// (host drain to pickups), and the salvage update loop's clamp/delivery path
// into cargo's real salvage bay (addSalvage). Total paid per commodity must
// never exceed the authored pool, mint-first or drain-first.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { addSalvage, cashInSalvage } from '../src/systems/cargo.js';
import { mining } from '../src/systems/mining.js';
import { salvage } from '../src/systems/salvage.js';
import { getFarActor, insertFarActor, promoteFarActor } from '../src/world/farActorTable.js';
import { zonesForSector, VESTA_DERELICT_SALVAGE_SOURCE } from '../src/data/sectorZones.js';
import { createSimulation } from '../src/core/sim.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { traffic } from '../src/systems/traffic.js';
import { NPC_JOB_PHASE as JOB_PHASE } from '../src/systems/npcJobs.js';
import { SECTORS } from '../src/data/sectors.js';

const SEED = 4242; // same seed/sector/zone/point as pb-mass-b — the pocket roll lands
const DT = 1 / 60;
const LEAD = 'cmdty_salvage_electronics';
const OTHER = 'cmdty_scrap_metal';
const AUTHORED = { [LEAD]: 5, [OTHER]: 3 };

function stubCombatPhysics() {
  let telemetry = null;
  return {
    physics: {
      createAttachment(input) {
        return {
          id: input.attachmentId, attachmentId: input.attachmentId,
          ownerId: input.ownerId, targetId: input.targetId,
        };
      },
      cutAttachment() { return true; },
      setAttachmentReel() { return true; },
      getAttachmentTelemetry() { return telemetry; },
    },
    loadTelemetry(next) { telemetry = next; },
  };
}

function spawn(id, type, pos, extra = {}) {
  return {
    id, type, team: extra.team ?? null, alive: true,
    pos: { x: pos.x, z: pos.z },
    vel: extra.vel ? { x: extra.vel.x, z: extra.vel.z } : { x: 0, z: 0 },
    rot: 0, radius: extra.radius ?? 8, mass: extra.mass ?? 20,
    collides: extra.collides ?? true,
    hull: extra.hull ?? 100, hullMax: extra.hullMax ?? 100,
    homeSectorId: extra.homeSectorId ?? null, sectorId: extra.sectorId ?? null,
    flags: {}, data: extra.data || {},
  };
}

function makeWorld({ withAuthoredMirror = true } = {}) {
  const bus = createBus();
  const playerShip = spawn(1, 'ship', { x: 40, z: 40 }, { team: 0, radius: 6 });
  const wreckData = {
    parentType: 'debris',
    persistenceOwner: 'salvage',
    homeSectorId: 'sec_test',
    sectorId: 'sec_test',
    salvagePool: { ...AUTHORED },
    salvageTimeLeft: 8,
    salvagePointId: 'z1:sal0',
  };
  if (withAuthoredMirror) wreckData.authoredSalvagePool = { ...AUTHORED };
  const wreck = spawn(2, 'wreck', { x: 0, z: 0 }, { radius: 9, mass: 1800, data: wreckData });
  const entityList = [playerShip, wreck];
  const entities = new Map(entityList.map((e) => [e.id, e]));
  const state = {
    mode: 'flight', simTime: 10, tick: 600, seed: SEED, rng: mulberry32(SEED),
    meta: { seed: SEED }, playerId: 1,
    player: { cargo: { capVolume: 200 } },
    world: { currentSectorId: 'sec_test' },
    entities, entityList, input: { actions: {} }, combat: null,
  };
  ensureCombatState(state);
  const catalog = createCombatCatalog();
  const physics = stubCombatPhysics();
  const attachments = createAttachmentService({
    state, catalog, helpers: { combatPhysics: physics.physics, catalog }, bus,
  });
  const pickups = [];
  let nextId = 100;
  const spawnEntity = (spec) => {
    const spawnId = spec.id != null ? spec.id : nextId++;
    if (spawnId >= nextId) nextId = spawnId + 1;
    const ent = spawn(spawnId, spec.type, spec.pos, {
      vel: spec.vel, radius: spec.radius, mass: spec.mass,
      hull: spec.hull, hullMax: spec.hullMax, collides: spec.collides, data: spec.data,
      homeSectorId: spec.homeSectorId, sectorId: spec.data?.sectorId || spec.homeSectorId,
    });
    entityList.push(ent);
    entities.set(ent.id, ent);
    if (spec.type === 'pickup') {
      pickups.push({ commodityId: spec.data.commodityId, amount: spec.data.amount });
    }
    return ent;
  };
  // One shared helpers bag, exactly as the production sim wires every system:
  // salvage.init publishes helpers.salvage on it and mining reads it back.
  const sharedHelpers = { hash32, mulberry32, spawnEntity, combatPhysics: physics.physics, catalog };
  const system = Object.assign({}, salvage);
  system.init({
    state, bus,
    helpers: sharedHelpers,
    registry: {
      get(name) {
        if (name === 'actions' || name === 'combat') return { kernel: { attachments } };
        return null;
      },
    },
  });
  const mine = Object.create(mining);
  mine.init({ state, bus, helpers: sharedHelpers, registry: { get: () => null } });
  const removeEntity = (id) => {
    const ent = entities.get(id);
    if (ent) ent.alive = false;
    entities.delete(id);
    const at = entityList.indexOf(ent);
    if (at >= 0) entityList.splice(at, 1);
  };
  sharedHelpers.removeEntity = removeEntity;
  const receipts = [];
  bus.on('salvage:sortDelivered', (r) => receipts.push(r));
  return { state, bus, system, mine, attachments, physics, wreck, playerShip, entities, entityList, pickups, receipts, spawnEntity, removeEntity };
}

function tick(w) {
  w.state.tick += 1;
  w.state.simTime += DT;
  w.system.update(DT, w.state);
}

function mint(w) {
  const pocket = w.system._makeSortPocket('sec_test', { id: 'z1' }, 'z1:sal0', w.wreck, SEED, w.spawnEntity);
  assert.ok(pocket, 'the pocket roll lands for this seed');
  return pocket;
}

function drainHost(w) {
  w.mine._drainWreck(w.playerShip, w.wreck, 18, 8);
}

function pickupTotal(w, commodityId) {
  return w.pickups.filter((p) => p.commodityId === commodityId).reduce((a, p) => a + p.amount, 0);
}

function bayTotal(w, commodityId) {
  return w.state.player.salvageBay?.items?.[commodityId] || 0;
}

function setCoreInCradle(w, pocket) {
  const core = w.entities.get(pocket.coreId);
  const cradle = w.entities.get(pocket.cradleId);
  core.pos = { x: cradle.pos.x, z: cradle.pos.z };
  core.vel = { x: 0, z: 0 };
  return core;
}

test('mint debits the host pool and its authored mirror — the core takes the leading entry', () => {
  const w = makeWorld();
  const pocket = mint(w);
  assert.equal(pocket.commodityId, LEAD);
  assert.equal(pocket.poolQty, AUTHORED[LEAD]);
  assert.deepEqual(w.wreck.data.salvagePool, { [OTHER]: AUTHORED[OTHER] },
    'host pool lacks the debited leading entry after mint');
  assert.deepEqual(w.wreck.data.authoredSalvagePool, { [OTHER]: AUTHORED[OTHER] },
    'authored mirror is debited too, so far-actor promotion can never refill it');
  const core = w.entities.get(pocket.coreId);
  assert.deepEqual(core.data.salvagePool, { [LEAD]: AUTHORED[LEAD] },
    'the core carries the taken entry exactly once');

  // A host without an authored mirror still debits its live pool, without fault.
  const bare = makeWorld({ withAuthoredMirror: false });
  const barePocket = mint(bare);
  assert.deepEqual(bare.wreck.data.salvagePool, { [OTHER]: AUTHORED[OTHER] });
  assert.equal(bare.wreck.data.authoredSalvagePool, undefined);
  assert.equal(barePocket.poolQty, AUTHORED[LEAD]);
});

test('cradle-spawn failure leaves the host pool untouched, registers no pocket, and a re-mint can still take the entry', () => {
  const w = makeWorld();
  // Force the cradle spawn to fail through the spawnEntity seam _makeSortPocket
  // actually calls; every other spawn (core, debris) goes through the real spawner.
  const failingCradleSpawn = (spec) =>
    (spec.data && spec.data.parentType === 'sort_cradle' ? null : w.spawnEntity(spec));
  const failed = w.system._makeSortPocket('sec_test', { id: 'z1' }, 'z1:sal0', w.wreck, SEED, failingCradleSpawn);
  assert.equal(failed, null, 'a failed cradle spawn mints no pocket');
  assert.deepEqual(w.wreck.data.salvagePool, AUTHORED,
    'host pool is untouched when the cradle spawn fails — the entry is not debited into an orphan core');
  assert.deepEqual(w.wreck.data.authoredSalvagePool, AUTHORED,
    'authored mirror is untouched when the cradle spawn fails');
  assert.equal((w.state.salvage?.sortPockets ?? []).length, 0,
    'no pocket is registered on cradle-spawn failure');

  const pocket = mint(w);
  assert.equal(pocket.commodityId, LEAD, 're-mint still takes the leading entry');
  assert.equal(pocket.poolQty, AUTHORED[LEAD]);
  assert.deepEqual(w.wreck.data.salvagePool, { [OTHER]: AUTHORED[OTHER] },
    're-mint debits the leading entry from the live pool exactly once');
  assert.deepEqual(w.wreck.data.authoredSalvagePool, { [OTHER]: AUTHORED[OTHER] },
    're-mint debits the authored mirror exactly once');
  const core = w.entities.get(pocket.coreId);
  assert.deepEqual(core.data.salvagePool, { [LEAD]: AUTHORED[LEAD] },
    'the re-minted core carries the taken entry exactly once');
});

test('drain-first: host drain pays only the remainder, wreck_lost core delivery pays the taken entry — total equals authored', () => {
  const w = makeWorld();
  const pocket = mint(w);
  drainHost(w);
  assert.equal(w.wreck.alive, false, 'host fully drained');
  assert.equal(pickupTotal(w, LEAD), 0, 'drain never pays the leading entry the core took');
  assert.equal(pickupTotal(w, OTHER), AUTHORED[OTHER]);

  tick(w); // wreck died holding the core → separated as free, still deliverable
  assert.equal(pocket.phase, 'free');
  const core = setCoreInCradle(w, pocket);
  tick(w);
  assert.equal(pocket.phase, 'delivered');
  assert.equal(core.alive, false);
  assert.equal(w.receipts.length, 1);
  assert.equal(w.receipts[0].accepted, AUTHORED[LEAD]);
  assert.equal(bayTotal(w, LEAD), AUTHORED[LEAD]);

  const paidLead = pickupTotal(w, LEAD) + bayTotal(w, LEAD);
  assert.ok(paidLead <= AUTHORED[LEAD], `leading entry paid ${paidLead} > authored ${AUTHORED[LEAD]}`);
  const paidTotal = pickupTotal(w, LEAD) + pickupTotal(w, OTHER) + bayTotal(w, LEAD) + bayTotal(w, OTHER);
  assert.ok(paidTotal <= AUTHORED[LEAD] + AUTHORED[OTHER], `total paid ${paidTotal} exceeds authored pool`);
});

test('deliver-first: sheared-clamp delivery pays the taken entry, later host drain pays only the remainder', () => {
  const w = makeWorld();
  const pocket = mint(w);
  tick(w); // clamp adopts
  const clamp = Object.values(w.state.combat.attachments.byId)
    .find((a) => a.defId === 'attachment_salvage_clamp');
  assert.ok(clamp && clamp.state === 'active');
  w.state.tick += 20;
  clamp.createdTick = w.state.tick - 20;
  w.physics.loadTelemetry({ tension: 5000, impulse: 0, yank: 0 });
  // Every break announces itself for 0.6s (36 ticks) first (2cfba106ea), so a
  // sustained overload needs more than the old 24-tick loop to shear the clamp.
  for (let i = 0; i < 48 && clamp.state !== 'broken'; i++) {
    w.state.tick += 1;
    w.attachments.updateTelemetryAndBreak();
  }
  assert.equal(clamp.state, 'broken', 'the clamp shears under a genuine tow load');
  tick(w);
  assert.equal(pocket.phase, 'free');

  setCoreInCradle(w, pocket);
  tick(w);
  assert.equal(pocket.phase, 'delivered');
  assert.equal(bayTotal(w, LEAD), AUTHORED[LEAD]);
  assert.equal(w.wreck.alive, true, 'host still live after core delivery');

  drainHost(w);
  assert.equal(pickupTotal(w, LEAD), 0, 'post-delivery drain never re-pays the leading entry');
  assert.equal(pickupTotal(w, OTHER), AUTHORED[OTHER]);
  const paidLead = pickupTotal(w, LEAD) + bayTotal(w, LEAD);
  assert.ok(paidLead <= AUTHORED[LEAD], `leading entry paid ${paidLead} > authored ${AUTHORED[LEAD]}`);
  const paidTotal = pickupTotal(w, LEAD) + pickupTotal(w, OTHER) + bayTotal(w, LEAD) + bayTotal(w, OTHER);
  assert.ok(paidTotal <= AUTHORED[LEAD] + AUTHORED[OTHER], `total paid ${paidTotal} exceeds authored pool`);
});

test('partial bay refusal retains the refused balance on the core, and a later set-down pays exactly that balance', () => {
  const w = makeWorld();
  const pocket = mint(w);
  // Fill the real bay to a measured capacity, empty it, then refill to leave
  // exactly two units of room — all through cargo's own addSalvage/cashInSalvage.
  const fitTotal = addSalvage(w.state, LEAD, 1000000);
  assert.ok(fitTotal > AUTHORED[LEAD], 'bay capacity exceeds the core load');
  assert.ok(cashInSalvage(w.state), 'bay cashes in empty');
  assert.equal(addSalvage(w.state, LEAD, fitTotal - 2), fitTotal - 2);

  w.wreck.alive = false;
  tick(w); // wreck_lost separation frees the core
  assert.equal(pocket.phase, 'free');
  const core = setCoreInCradle(w, pocket);
  tick(w); // delivery attempt: bay takes 2, refuses 3
  assert.equal(pocket.phase, 'free', 'a refused set-down does not deliver');
  assert.equal(pocket.poolQty, AUTHORED[LEAD] - 2, 'refused balance stays on the core');
  assert.equal(pocket.integrity, 1, 'the retained balance resets to a clean set-down');
  assert.equal(core.alive, true, 'the core body survives a partial set-down');
  assert.equal(bayTotal(w, LEAD), fitTotal, 'the bay took exactly the two units that fit');
  assert.equal(w.receipts.length, 0, 'no delivery receipt on a partial set-down');

  assert.ok(cashInSalvage(w.state), 'bay empties at dock');
  tick(w); // retry finishes the set-down with the retained balance only
  assert.equal(pocket.phase, 'delivered');
  assert.equal(w.receipts.length, 1);
  assert.equal(w.receipts[0].accepted, AUTHORED[LEAD] - 2, 'retry pays only the retained balance');
  assert.equal(bayTotal(w, LEAD), AUTHORED[LEAD] - 2);
  const corePaid = 2 + w.receipts[0].accepted;
  assert.ok(corePaid <= AUTHORED[LEAD], `core paid ${corePaid} exceeds the taken entry`);
});

test('pocket lost loses the taken entry with the core — no duplication through the host', () => {
  const w = makeWorld();
  const pocket = mint(w);
  assert.deepEqual(w.wreck.data.salvagePool, { [OTHER]: AUTHORED[OTHER] });
  const core = w.entities.get(pocket.coreId);
  core.alive = false;
  tick(w);
  assert.equal(pocket.phase, 'lost');
  tick(w);
  assert.equal(w.receipts.length, 0, 'a lost pocket never delivers');

  drainHost(w);
  assert.equal(pickupTotal(w, LEAD), 0, 'the lost entry does not reappear in the host drain');
  assert.equal(pickupTotal(w, OTHER), AUTHORED[OTHER]);
  assert.equal(bayTotal(w, LEAD), 0);
  const paidTotal = pickupTotal(w, LEAD) + pickupTotal(w, OTHER) + bayTotal(w, LEAD) + bayTotal(w, OTHER);
  assert.ok(paidTotal <= AUTHORED[LEAD] + AUTHORED[OTHER], `total paid ${paidTotal} exceeds authored pool`);
});

// ── FND-LIFE-65: the remainder survives field unload and Continue ───────────────────
// Real producers only: the derelict-field planner lays CERES points (seed 4242:
// zone_ceres_derelict:sal0 authored {scrap 1, food 2}; seed 1: sal1 hosts the sort
// pocket — scrap 2 taken by the core, iron 3 left on the host), mining drains them,
// and a Continue is the salvage section's real serialize→deserialize round-trip into
// a fresh world followed by the same sector plan. Paid + held + remaining + lost
// must equal the authored pool on every cycle.
const CERES = 'sector_ceres_belt';
const SAL0 = 'zone_ceres_derelict:sal0';
const SAL1 = 'zone_ceres_derelict:sal1';

function makeFieldWorld(seed) {
  const bus = createBus();
  const playerShip = spawn(1, 'ship', { x: 40, z: 40 }, { team: 0, radius: 6, homeSectorId: CERES, sectorId: CERES });
  const entityList = [playerShip];
  const entities = new Map(entityList.map((e) => [e.id, e]));
  const state = {
    mode: 'flight', simTime: 10, tick: 600, seed, rng: mulberry32(seed),
    meta: { seed }, playerId: 1,
    player: { cargo: { capVolume: 200 } },
    world: { currentSectorId: CERES, farActors: null },
    entities, entityList, input: { actions: {} }, combat: null,
  };
  ensureCombatState(state);
  const catalog = createCombatCatalog();
  const physics = stubCombatPhysics();
  const attachments = createAttachmentService({
    state, catalog, helpers: { combatPhysics: physics.physics, catalog }, bus,
  });
  const pickups = [];
  let nextId = 100;
  const spawnEntity = (spec) => {
    if (!spec || !spec.pos) return null;
    const spawnId = spec.id != null ? spec.id : nextId++;
    if (spawnId >= nextId) nextId = spawnId + 1;
    const ent = spawn(spawnId, spec.type, spec.pos, {
      vel: spec.vel, radius: spec.radius, mass: spec.mass,
      hull: spec.hull, hullMax: spec.hullMax, collides: spec.collides, data: spec.data,
      homeSectorId: spec.homeSectorId, sectorId: spec.data?.sectorId || spec.homeSectorId,
    });
    entityList.push(ent);
    entities.set(ent.id, ent);
    if (spec.type === 'pickup') pickups.push({ commodityId: spec.data.commodityId, amount: spec.data.amount });
    return ent;
  };
  const removeEntity = (id) => {
    const ent = entities.get(id);
    if (ent) ent.alive = false;
    entities.delete(id);
    const at = entityList.indexOf(ent);
    if (at >= 0) entityList.splice(at, 1);
  };
  const sharedHelpers = { hash32, mulberry32, spawnEntity, removeEntity, combatPhysics: physics.physics, catalog };
  const system = Object.assign({}, salvage);
  system.init({
    state, bus, helpers: sharedHelpers,
    registry: {
      get(name) {
        if (name === 'actions' || name === 'combat') return { kernel: { attachments } };
        return null;
      },
    },
  });
  const mine = Object.create(mining);
  mine.init({ state, bus, helpers: sharedHelpers, registry: { get: () => null } });
  const receipts = [];
  bus.on('salvage:sortDelivered', (r) => receipts.push(r));
  const lostEvents = [];
  bus.on('salvage:sortLost', (r) => lostEvents.push(r));
  return { state, bus, system, mine, playerShip, entities, entityList, pickups, receipts, lostEvents, spawnEntity, removeEntity };
}

function fieldTick(w) {
  w.state.tick += 1;
  w.state.simTime += DT;
  w.system.update(DT, w.state);
}

function hostFor(w, pointId) {
  return w.entityList.find((e) => e.alive !== false && e.type === 'wreck' && e.data
    && e.data.salvagePointId === pointId && !e.data.sortPocketId) || null;
}

function poolTotalOf(pool) {
  return Object.values(pool || {}).reduce((a, b) => a + (Number(b) || 0), 0);
}

function continueField(w, seed) {
  const data = JSON.parse(JSON.stringify(w.system.serialize()));
  const w2 = makeFieldWorld(seed);
  w2.system.deserialize(data);
  return { w2, data };
}

test('LIFE-65 partial pickup survives Continue: only the remainder returns, unrelated source untouched', () => {
  const w = makeFieldWorld(4242);
  w.system._planForSector(CERES);
  const host = hostFor(w, SAL0);
  assert.ok(host, 'the planner laid the sal0 wreck');
  const authored = { ...host.data.salvagePool };
  assert.deepEqual(authored, { cmdty_scrap_metal: 1, cmdty_food: 2 }, 'seeded authored roll for seed 4242');
  const tallyBefore = hostFor(w, 'ceres:tally-three:crate') || w.entityList.find((e) => e.data?.worldRecordId);

  w.mine._drainWreck(w.playerShip, host, 18, 4); // partial: beam leaves early
  const paid = pickupTotal(w, 'cmdty_scrap_metal') + pickupTotal(w, 'cmdty_food');
  assert.ok(paid > 0 && paid < poolTotalOf(authored), 'the drain was genuinely partial');
  const remainder = { ...host.data.salvagePool };
  assert.equal(poolTotalOf(remainder), poolTotalOf(authored) - paid);

  const { w2 } = continueField(w, 4242);
  w2.system._planForSector(CERES);
  const host2 = hostFor(w2, SAL0);
  assert.ok(host2, 'the remainder wreck is there after Continue');
  assert.deepEqual(host2.data.salvagePool, remainder,
    'Continue returns exactly the uncollected remainder, not the authored roll');
  assert.equal(paid + poolTotalOf(host2.data.salvagePool), poolTotalOf(authored),
    'paid + remaining conserves the authored pool across Continue');

  const tallyAfter = hostFor(w2, 'ceres:tally-three:crate') || w2.entityList.find((e) => e.data?.worldRecordId);
  assert.ok(tallyAfter, 'the unrelated authored source also replans');
  assert.deepEqual(tallyAfter.data.salvagePool, tallyBefore.data.salvagePool,
    'the unrelated field is untouched by the drain and the Continue');
});

test('LIFE-65 full drain stays drained across Continue — no respawned wreck', () => {
  const w = makeFieldWorld(4242);
  w.system._planForSector(CERES);
  const host = hostFor(w, SAL0);
  const authoredTotal = poolTotalOf(host.data.salvagePool);
  w.mine._drainWreck(w.playerShip, host, 18, 8);
  assert.equal(host.alive, false, 'host fully drained');
  const paid = pickupTotal(w, 'cmdty_scrap_metal') + pickupTotal(w, 'cmdty_food');
  assert.equal(paid, authoredTotal, 'the full drain paid the whole authored pool');

  const { w2 } = continueField(w, 4242);
  w2.system._planForSector(CERES);
  assert.equal(hostFor(w2, SAL0), null, 'Continue does not respawn a worked-out wreck');
  assert.ok(w2.state.salvage.points.some((p) => p.id === SAL0),
    'the point record still plans (mission hooks survive the drained pool)');
});

test('LIFE-65 repeated Continue cycles keep draining the same remainder', () => {
  const w = makeFieldWorld(4242);
  w.system._planForSector(CERES);
  const host = hostFor(w, SAL0);
  const authored = { ...host.data.salvagePool };
  w.mine._drainWreck(w.playerShip, host, 18, 4);
  const paid1 = pickupTotal(w, 'cmdty_scrap_metal') + pickupTotal(w, 'cmdty_food');
  assert.ok(paid1 > 0, 'first cycle paid something');

  const { w2 } = continueField(w, 4242);
  w2.system._planForSector(CERES);
  const host2 = hostFor(w2, SAL0);
  assert.ok(host2, 'remainder present in cycle two');
  assert.equal(poolTotalOf(host2.data.salvagePool), poolTotalOf(authored) - paid1,
    'cycle two starts from the cycle-one remainder, not the authored roll');
  w2.mine._drainWreck(w2.playerShip, host2, 18, 8); // finish the job in cycle two
  const paid2 = pickupTotal(w2, 'cmdty_scrap_metal') + pickupTotal(w2, 'cmdty_food');
  assert.equal(host2.alive, false, 'remainder fully drained in cycle two');

  const { w2: w3 } = continueField(w2, 4242);
  w3.system._planForSector(CERES);
  assert.equal(hostFor(w3, SAL0), null, 'nothing respawns in cycle three');
  assert.equal(paid1 + paid2, poolTotalOf(authored),
    'paid across both cycles equals the authored pool exactly');
});

test('LIFE-65 minted pocket survives Continue once: no second mint, stock conserved', () => {
  const w = makeFieldWorld(1);
  w.system._planForSector(CERES);
  const pocket = w.state.salvage.sortPockets.find((p) => p.id === `${SAL1}:sort`);
  assert.ok(pocket, 'seed 1 mints the sal1 pocket at plan time');
  const host = hostFor(w, SAL1);
  const authoredTotal = poolTotalOf(host.data.salvagePool) + pocket.poolQty;
  const hostRemainder = { ...host.data.salvagePool };
  const corePool = { ...w.entities.get(pocket.coreId).data.salvagePool };

  const { w2 } = continueField(w, 1);
  w2.system._planForSector(CERES);
  const pockets2 = w2.state.salvage.sortPockets.filter((p) => p.id === `${SAL1}:sort`);
  assert.equal(pockets2.length, 1, 'Continue restores exactly one pocket — no duplicate mint');
  assert.equal(pockets2[0].commodityId, pocket.commodityId);
  assert.equal(pockets2[0].poolQty, pocket.poolQty);
  const host2 = hostFor(w2, SAL1);
  assert.deepEqual(host2.data.salvagePool, hostRemainder, 'host remainder is not re-debited');
  const core2 = w2.entities.get(pockets2[0].coreId);
  assert.deepEqual(core2.data.salvagePool, corePool, 'the held core entry survives intact');
  assert.equal(poolTotalOf(host2.data.salvagePool) + pockets2[0].poolQty, authoredTotal,
    'remaining + held conserves the authored pool across Continue');
  assert.equal(w2.entityList.filter((e) => e.data?.parentType === 'sort_core').length, 1,
    'exactly one sort core body exists after Continue');

  const { w2: w3 } = continueField(w2, 1);
  w3.system._planForSector(CERES);
  const pockets3 = w3.state.salvage.sortPockets.filter((p) => p.id === `${SAL1}:sort`);
  assert.equal(pockets3.length, 1, 'a second Continue still restores exactly one pocket');
  assert.equal(pockets3[0].poolQty, pocket.poolQty);
  assert.deepEqual(hostFor(w3, SAL1).data.salvagePool, hostRemainder);
});

test('LIFE-65 Continue with restored entities adopts the pocket bodies instead of minting twins', () => {
  const w = makeFieldWorld(1);
  w.system._planForSector(CERES);
  const pocket = w.state.salvage.sortPockets.find((p) => p.id === `${SAL1}:sort`);
  assert.ok(pocket, 'seed 1 mints the sal1 pocket');
  const host = hostFor(w, SAL1);
  const { coreId, cradleId } = pocket;
  const data = JSON.parse(JSON.stringify(w.system.serialize()));
  w.system.deserialize(data); // entities stay live, as a real Continue restores them
  w.system._planForSector(CERES);
  const pockets2 = w.state.salvage.sortPockets.filter((p) => p.id === `${SAL1}:sort`);
  assert.equal(pockets2.length, 1);
  assert.equal(pockets2[0].coreId, coreId, 'the very core the player left is adopted');
  assert.equal(pockets2[0].cradleId, cradleId, 'the very cradle is adopted');
  assert.equal(w.entityList.filter((e) => e.data?.parentType === 'sort_core').length, 1,
    'no twin core was minted beside the restored one');
  assert.deepEqual(host.data.salvagePool, { cmdty_ore_iron: 3 }, 'host remainder un-debited');
});

test('LIFE-65 lost core stays lost across Continue: no re-mint, entry accounted', () => {
  const w = makeFieldWorld(1);
  w.system._planForSector(CERES);
  const pocket = w.state.salvage.sortPockets.find((p) => p.id === `${SAL1}:sort`);
  assert.ok(pocket, 'seed 1 mints the sal1 pocket');
  const host = hostFor(w, SAL1);
  const authoredTotal = poolTotalOf(host.data.salvagePool) + pocket.poolQty;
  w.entities.get(pocket.coreId).alive = false; // the core is lost with its entry
  fieldTick(w);
  assert.equal(pocket.phase, 'lost');
  assert.equal(w.lostEvents.length, 1);

  const { w2, data } = continueField(w, 1);
  const entry = data.points[`${CERES}|zone_ceres_derelict|${SAL1}`];
  assert.ok(entry?.pocket, 'the lost claim persisted in the ledger');
  assert.equal(entry.pocket.state, 'lost');
  assert.equal(entry.pocket.lostQty, pocket.poolQty, 'the lost entry is accounted, not erased');
  w2.system._planForSector(CERES);
  assert.equal(w2.state.salvage.sortPockets.filter((p) => p.id === `${SAL1}:sort`).length, 0,
    'Continue never re-mints a lost core');
  const host2 = hostFor(w2, SAL1);
  assert.equal(poolTotalOf(host2.data.salvagePool) + entry.pocket.lostQty, authoredTotal,
    'remaining + lost conserves the authored pool');
});

test('LIFE-65 partial delivery survives Continue: refused balance stays on the core, pays exactly once', () => {
  const w = makeFieldWorld(1);
  w.system._planForSector(CERES);
  const pocket = w.state.salvage.sortPockets.find((p) => p.id === `${SAL1}:sort`);
  assert.ok(pocket, 'seed 1 mints the sal1 pocket');
  const host = hostFor(w, SAL1);
  const core = w.entities.get(pocket.coreId);
  const cradle = w.entities.get(pocket.cradleId);
  assert.equal(pocket.commodityId, 'cmdty_scrap_metal');

  const fitTotal = addSalvage(w.state, 'cmdty_scrap_metal', 1000000);
  assert.ok(fitTotal > pocket.poolQty, 'bay capacity exceeds the core load');
  assert.ok(cashInSalvage(w.state), 'bay cashes in empty');
  assert.equal(addSalvage(w.state, 'cmdty_scrap_metal', fitTotal - 1), fitTotal - 1);

  host.alive = false;
  fieldTick(w); // wreck_lost separation frees the core
  assert.equal(pocket.phase, 'free');
  core.pos = { x: cradle.pos.x, z: cradle.pos.z };
  core.vel = { x: 0, z: 0 };
  fieldTick(w); // set-down: bay takes 1, refuses the rest
  assert.equal(pocket.phase, 'free', 'a refused set-down does not deliver');
  assert.equal(pocket.poolQty, 1, 'exactly the refused balance stays on the core');
  assert.equal(w.receipts.length, 0, 'no delivery receipt on the partial set-down');
  const paidFirstWorld = 1;

  const { w2 } = continueField(w, 1);
  w2.system._planForSector(CERES);
  const pocket2 = w2.state.salvage.sortPockets.find((p) => p.id === `${SAL1}:sort`);
  assert.ok(pocket2, 'the pocket restores after Continue');
  assert.equal(pocket2.phase, 'free', 'the free separation survives Continue');
  assert.equal(pocket2.poolQty, 1, 'the refused balance — not the original entry — is held');
  const core2 = w2.entities.get(pocket2.coreId);
  const cradle2 = w2.entities.get(pocket2.cradleId);
  assert.deepEqual(core2.data.salvagePool, { cmdty_scrap_metal: 1 });
  core2.pos = { x: cradle2.pos.x, z: cradle2.pos.z };
  core2.vel = { x: 0, z: 0 };
  fieldTick(w2);
  assert.equal(pocket2.phase, 'delivered');
  assert.equal(w2.receipts.length, 1);
  assert.equal(w2.receipts[0].accepted, 1, 'the retry pays exactly the refused balance');
  assert.equal(paidFirstWorld + w2.receipts[0].accepted, 2,
    'paid across the Continue boundary equals the minted entry exactly');
});

test('LIFE-65 A->B->A unload: far-shelved remainder reconciles on replan and promotion', () => {
  const w = makeFieldWorld(4242);
  w.system._planForSector(CERES);
  const host = hostFor(w, SAL0);
  assert.ok(host, 'the planner laid the sal0 wreck');
  w.mine._drainWreck(w.playerShip, host, 18, 4);
  const remainder = { ...host.data.salvagePool };
  assert.ok(poolTotalOf(remainder) > 0, 'partial drain left a remainder to shelve');

  // Unload: shelve to the far table, drop the live body and the sector's plan rows.
  insertFarActor(w.state, host, w.state.simTime);
  w.removeEntity(host.id);
  w.state.salvage.points = [];
  w.state.salvage.plannedSectorId = null;
  w.state.salvage.sortPockets = [];

  w.system._planForSector(CERES); // re-entry plans A again
  assert.equal(hostFor(w, SAL0), null, 'the host is adopted far, not respawned live');
  const point = w.state.salvage.points.find((p) => p.id === SAL0);
  assert.equal(point.entityId, host.id, 'the point binds the shelved host');
  const farRow = getFarActor(w.state, host.id);
  assert.ok(farRow, 'the far row survives the replan');
  assert.deepEqual(farRow.data.salvagePool, remainder, 'the shelved remainder is the drained pool');
  assert.deepEqual(farRow.data.authoredSalvagePool, remainder,
    'the authored mirror was synced at drain time — promotion can never refill');

  const promoted = promoteFarActor(w.state, host.id, { spawnEntity: w.spawnEntity });
  assert.ok(promoted, 'the shelved host promotes on return');
  assert.deepEqual(promoted.data.salvagePool, remainder,
    'the promoted wreck carries exactly the genuinely uncollected remainder');
});

test('LIFE-65 repair: NPC salvor extraction of an authored wreck stays taken across unload + Continue', (t) => {
  // Real producers: an authored wreck (the production spawner's stamps) holds a
  // player-worked remainder recorded through the salvage owner's own API, traffic
  // assigns a general salvor, and the npcJobs work tick performs the extraction
  // that empties the host. The Continue is the salvage section round-trip into a
  // fresh field world + the real Ceres planner replan.
  const sim = createSimulation({ seed: 4242, systems: [npcJobsRuntime, traffic, salvage], updateOrder: [npcJobsRuntime, traffic] });
  t.after(() => sim.dispose());
  const s = sim.state;
  s.mode = 'flight';
  s.settings.gameplay.physicsBackend = 'custom';
  // General salvors never dispatch in the Ceres activity sector (trafficTugOps
  // gate), so the extraction encounter stages in Vesta like the salvor fixtures;
  // the wreck itself carries the Ceres authored point's durable identity.
  const VESTA = VESTA_DERELICT_SALVAGE_SOURCE.sectorId;
  s.world.currentSectorId = VESTA;
  s.world.sectors = Object.fromEntries(SECTORS.map((x) => [x.id, x]));
  s.playerId = sim.spawn({ type: 'ship', team: 0, pos: { x: -10000, z: -10000 }, hull: 100, radius: 6, flags: { persistent: true } }).id;
  const yard = sim.spawn({ type: 'station', pos: { x: 0, z: 0 }, radius: 40, data: { stationId: 'station_forge' }, flags: { persistent: true } });
  const wreck = sim.spawn({
    type: 'wreck', pos: { x: yard.pos.x + 320, z: yard.pos.z + 40 }, radius: 9, mass: 1800, hull: 1, hullMax: 1,
    flags: { persistent: true },
    data: {
      persistenceOwner: 'salvage', homeSectorId: CERES, sectorId: CERES,
      parentType: 'communicator', salvagePointId: SAL0,
      salvagePool: { cmdty_food: 1 }, authoredSalvagePool: { cmdty_food: 1 },
      salvageTimeLeft: 8, salvorNoticeAt: 0,
    },
  });
  assert.ok(wreck, 'the authored sal0 wreck is staged');
  assert.equal(wreck.data.persistenceOwner, 'salvage');
  // Player worked it first: one food unit remains, recorded as durable stock.
  const noted = sim.helpers.salvage.noteAuthoredRemaining({
    sectorId: CERES, salvagePointId: SAL0, remainingPool: { cmdty_food: 1 },
  });
  assert.equal(noted.ok, true);
  assert.deepEqual(wreck.data.salvagePool, { cmdty_food: 1 });
  // Stage the cutter encounter beside the yard, as the salvor fixtures do.
  wreck.pos = { x: yard.pos.x + 320, z: yard.pos.z + 40 };
  wreck.data.salvorNoticeAt = 0;
  const sys = sim.registry.get('traffic');
  const jobs = sim.registry.get('npcJobsRuntime');
  sys.update(0.25, s);
  const cutter = s.entityList.find((e) => e.alive !== false && e.data?.generalSalvor
    && sim.helpers.npcJobs.get(e.data.jobId)?.job?.payload?.targetId === wreck.id);
  assert.ok(cutter, 'traffic assigned a general salvor to the authored wreck');
  const entry = sim.helpers.npcJobs.get(cutter.data.jobId);
  const events = [];
  sim.bus.on('salvage:npcExtraction', (p) => events.push(p));
  entry.job.phase = JOB_PHASE.WORK;
  entry.job.routeIndex = 1;
  entry.job.progress = 0.99;
  entry.job.workS = 1;
  cutter.pos = { x: wreck.pos.x - 20, z: wreck.pos.z };
  cutter.vel = { ...wreck.vel };
  for (let i = 0; i < 12 && poolTotalOf(wreck.data.salvagePool) > 0; i++) {
    jobs.update(0.25, s);
    sim.bus.flush();
  }
  assert.ok(events.length >= 1, 'the NPC extraction ran through the real work tick');
  assert.equal(events[0].totalQty, 1, 'the cutter took the one remaining food unit');
  assert.deepEqual(wreck.data.salvagePool, {}, 'the extraction emptied the host body');

  // The durable ledger must say empty — before the repair it kept {food: 1} and
  // replan wrote that remainder back over the emptied host.
  const data = JSON.parse(JSON.stringify(sim.registry.get('salvage').serialize()));
  const ledgerEntry = data.points[`${CERES}|zone_ceres_derelict|${SAL0}`];
  assert.ok(ledgerEntry, 'the authored point has a ledger row after NPC extraction');
  assert.deepEqual(ledgerEntry.remaining, {}, 'NPC-taken goods are durably taken');
  assert.deepEqual(wreck.data.authoredSalvagePool, {}, 'the authored mirror is emptied with the host');

  const w2 = makeFieldWorld(4242);
  w2.system.deserialize(data);
  w2.system._planForSector(CERES);
  assert.equal(hostFor(w2, SAL0), null,
    'after unload + Continue the NPC-taken wreck does not resurrect its goods');
});

test('LIFE-65 v34-shaped salvage section (no points bag) loads as an empty ledger', () => {
  const w = makeFieldWorld(4242);
  w.system.deserialize({ schema: 'spaceface.salvageSourceLedger.v1', sources: {} });
  assert.deepEqual(w.system.serialize().points, {}, 'an absent bag serializes back empty');
  w.system._planForSector(CERES);
  const host = hostFor(w, SAL0);
  assert.deepEqual(host.data.salvagePool, { cmdty_scrap_metal: 1, cmdty_food: 2 },
    'v34 play left every authored point untouched — the roll is the authored pool');
  assert.ok(zonesForSector(CERES).some((z) => z.id === 'zone_ceres_derelict'));
});
