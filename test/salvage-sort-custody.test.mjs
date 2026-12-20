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
    flags: {}, data: extra.data || {},
  };
}

function makeWorld({ withAuthoredMirror = true } = {}) {
  const bus = createBus();
  const playerShip = spawn(1, 'ship', { x: 40, z: 40 }, { team: 0, radius: 6 });
  const wreckData = {
    parentType: 'debris',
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
    const ent = spawn(nextId++, spec.type, spec.pos, {
      vel: spec.vel, radius: spec.radius, mass: spec.mass,
      hull: spec.hull, hullMax: spec.hullMax, collides: spec.collides, data: spec.data,
    });
    entityList.push(ent);
    entities.set(ent.id, ent);
    if (spec.type === 'pickup') {
      pickups.push({ commodityId: spec.data.commodityId, amount: spec.data.amount });
    }
    return ent;
  };
  const system = Object.assign({}, salvage);
  system.init({
    state, bus,
    helpers: { hash32, mulberry32, spawnEntity, combatPhysics: physics.physics, catalog },
    registry: {
      get(name) {
        if (name === 'actions' || name === 'combat') return { kernel: { attachments } };
        return null;
      },
    },
  });
  const mine = Object.create(mining);
  mine.init({ state, bus, helpers: { spawnEntity }, registry: { get: () => null } });
  const receipts = [];
  bus.on('salvage:sortDelivered', (r) => receipts.push(r));
  return { state, bus, system, mine, attachments, physics, wreck, playerShip, entities, pickups, receipts, spawnEntity };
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
  for (let i = 0; i < 24 && clamp.state !== 'broken'; i++) {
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
