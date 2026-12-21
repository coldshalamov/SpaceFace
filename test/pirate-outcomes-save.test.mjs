// FND-LIFE-64: pirate outcomes survive the real save/Continue boundary exactly once.
// A paid toll must not re-demand and re-charge, a refused attack must stay hostile,
// an unpaid demand keeps its price and absolute deadline, a partial bribe stays
// partial, a yield offer stays answerable (accept spawns pods once, neglect expires
// once), and rumour/counter-intel receipts never replay. Every case drives the real
// producer (booted production systems, durable-identitied pirates) through
// serialize('quick') -> JSON disk round trip -> _restore into a differently-seeded
// sim -> ticks. No restored bag is ever hand-set.
// Run: node --test --test-concurrency=1 test/pirate-outcomes-save.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createSimulation } from '../src/core/sim.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { cargo, addCargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { salvage } from '../src/systems/salvage.js';
import { missions } from '../src/systems/missions.js';
import { world } from '../src/systems/world.js';
import { save, runMigrations } from '../src/save/saveSystem.js';
import { pirateParley } from '../src/systems/pirateParley.js';
import { pirateDisengage } from '../src/systems/pirateDisengage.js';
import { pirateRumor } from '../src/systems/pirateRumor.js';
import { sectorGlobalOrigin } from '../src/data/sectorCoordinates.js';
import { COMMODITY_VALUE_BY_ID, COMMODITY_LEGALITY_BY_ID } from '../src/data/commodities.js';
import { fnv1a } from '../src/save/checksum.js';

const SYSTEMS = [spawnBudget, cargo, economy, factions, heat, encounterDirector, salvage, missions, world, save,
  pirateParley, pirateDisengage, pirateRumor];
const SECTOR = 'sector_tethys_junction';
const ORIGIN = sectorGlobalOrigin(SECTOR);
const ANCHOR = { x: ORIGIN.x + 2500, z: ORIGIN.z + 2500 };
const REFINED = 'cmdty_refined_metals';
// Mirrors CREW_MEMORY_WINDOW_S in pirateParley.js (not exported): a paid or
// grudged stop is remembered for this long, and repair-2 holds the resolved
// tombstone for exactly that window before the prune may proceed.
const MEMORY_WINDOW_S = 1200;

function boot(t, seed = 2026) {
  const sim = createSimulation({ seed, systems: SYSTEMS });
  t.after(() => { try { sim.dispose(); } catch { /* already disposed */ } });
  const { state, bus } = sim;
  state.mode = 'flight';
  // Real boot route (envelope-fidelity precedent): materialize the sector, then stage
  // the encounter far from lawful-station protection in a low-security sector so the
  // toll ladder is eligible exactly as check-pirate-parley's fixture stages it.
  sim.registry.get('world').enterSector(SECTOR);
  if (state.world.sectors && state.world.sectors[SECTOR]) state.world.sectors[SECTOR].security = 0.35;
  const player = sim.spawn({
    type: 'ship', team: 0,
    pos: { ...ANCHOR }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  state.player.credits = 5000;
  addCargo(state, REFINED, 12);
  addCargo(state, 'cmdty_food', 5);
  sim.registry.get('cargo').recompute();
  const log = { demand: [], resolved: [], yieldOffer: [], yieldResolved: [], intelApplied: [] };
  bus.on('pirateParley:demand', (p) => log.demand.push(p));
  bus.on('pirateParley:resolved', (p) => log.resolved.push(p));
  bus.on('pirateDisengage:surrenderOffer', (p) => log.yieldOffer.push(p));
  bus.on('pirateDisengage:yieldResolved', (p) => log.yieldResolved.push(p));
  bus.on('pirateRumor:counterIntelApplied', (p) => log.intelApplied.push(p));
  return { sim, state, bus, player, log };
}

function clearLog(ctx) {
  for (const rows of Object.values(ctx.log)) rows.length = 0;
}

function spawnPirates(ctx, { squadId, durable = true, hull = 90, doctrine = 'toll', count = 2, entityKeyed = false } = {}) {
  const pirates = [];
  for (let i = 0; i < count; i++) {
    pirates.push(ctx.sim.spawn({
      type: 'ship',
      team: 1,
      factionId: 'faction_reach',
      pos: { x: ANCHOR.x + 120 + i * 24, z: ANCHOR.z + 20 + i * 10 },
      vel: { x: 0, z: 0 },
      hull, hullMax: 90, radius: 6,
      data: {
        ...(durable ? { worldRecordId: `life64:${squadId}:${i}` } : {}),
        ai: {
          ...(doctrine ? { doctrine } : {}),
          ...(entityKeyed ? {} : { squadId }),
          archetype: 'pirate_raider',
          spawnContext: 'ambient',
          sectorId: SECTOR,
        },
        intent: { moveX: 0, moveZ: 0, fire: true },
        combat: { targetId: ctx.player.id },
      },
    }));
  }
  return pirates;
}

function findPirates(state, squadId) {
  return state.entityList.filter((e) => e.data && e.data.worldRecordId === `life64:${squadId}:0`
    || (e.data && typeof e.data.worldRecordId === 'string' && e.data.worldRecordId.startsWith(`life64:${squadId}:`)));
}

function runToDemand(ctx, squadId) {
  ctx.sim.runTicks(160);
  const rec = ctx.state.pirateParley.squads[squadId];
  assert.ok(rec, `parley record exists for ${squadId}`);
  assert.equal(rec.phase, 'demand', `parley reached demand for ${squadId} (phase=${rec.phase})`);
  return rec;
}

function paySquad(ctx, squadId) {
  ctx.bus.emit('pirateParley:choose', { squadId, choice: 'comply' });
}

function killHulls(hulls) {
  for (const hull of hulls) hull.alive = false;
}

// Crew-memory expiry is simTime-based; jumping the clock past the window and
// ticking through the real update loop exercises the same prune path an
// idle 72k-tick wait would, without the idle ticks.
function advancePastCrewMemory(ctx) {
  ctx.state.simTime += MEMORY_WINDOW_S + 1;
  ctx.sim.runTicks(120);
}

// The real Continue lane the envelope harness uses: serialize('quick') -> disk JSON
// -> _restore into a fresh, differently-seeded production sim.
function continueFrom(t, src, seed = 999) {
  const saver = src.sim.registry.get('save');
  const data = saver.serializeData();
  assert.ok(data.pirateParley && data.pirateDisengage && data.pirateRumor,
    'pirate sections ride the serialized envelope');
  const disk = JSON.parse(JSON.stringify(saver.serialize('quick')));
  const fresh = boot(t, seed);
  fresh.sim.registry.get('save')._restore(disk.data, 'quick');
  // _restore cleared the boot player and spawned the saved one: the boot-time
  // entity reference is stale from here on — always re-resolve through playerId.
  fresh.player = fresh.state.entities.get(fresh.state.playerId);
  clearLog(fresh);
  return { fresh, disk };
}

function forSquad(rows, squadId) {
  return rows.filter((p) => p.squadId === squadId);
}

function assertHostileHull(entity, playerId) {
  assert.equal(entity.data.ai.passive, false, 'hull is not passive');
  assert.equal(entity.data.ai.forcePlayerTarget, true, 'hull force-targets the player');
  assert.equal(entity.data.combat.targetId, playerId, 'combat target is the (restored) player');
}

test('accept (credits): the toll is charged once and never re-demanded after Continue', (t) => {
  const ctx = boot(t, 1); // seed 1 / sq_credit deterministically prices a credit demand
  spawnPirates(ctx, { squadId: 'sq_credit' });
  const rec = runToDemand(ctx, 'sq_credit');
  assert.equal(rec.demand.kind, 'credits');
  const amount = rec.demand.amount;
  assert.ok(amount > 0);
  const creditsBefore = ctx.state.player.credits;
  ctx.bus.emit('pirateParley:choose', { squadId: 'sq_credit', choice: 'pay' });
  assert.equal(ctx.state.player.credits, creditsBefore - amount, 'toll debited through economy');
  assert.equal(rec.outcome, 'complied');

  const { fresh } = continueFrom(t, ctx, 4242);
  const restored = fresh.state.pirateParley.squads['sq_credit'];
  assert.ok(restored, 'paid record survives Continue');
  assert.equal(restored.resolved, true);
  assert.equal(restored.outcome, 'complied');
  assert.deepEqual(restored.payment, { kind: 'credits', amount, commodityId: null });
  assert.deepEqual([...restored.memberIds].sort((a, b) => a - b),
    findPirates(fresh.state, 'sq_credit').map((e) => e.id).sort((a, b) => a - b),
    'member ids rebind to the restored hulls');
  assert.equal(fresh.state.player.credits, creditsBefore - amount, 'credits stay paid');
  assert.equal(fresh.state.pirateParley.crews['faction_reach'].paid, 1, 'crew ledger survives');
  assert.equal(fresh.state.pirateParley.crews['faction_reach'].consecutivePays, 1);
  for (const hull of findPirates(fresh.state, 'sq_credit')) {
    assert.equal(hull.data.ai.passive, true, 'paid crew stays passive');
    assert.equal(hull.data.pirateParley.phase, 'break-off');
  }

  // Past the break-off window, and a second comply verb: no re-charge, no new demand.
  fresh.sim.runTicks(20 * 60);
  fresh.bus.emit('pirateParley:choose', { squadId: 'sq_credit', choice: 'comply' });
  fresh.sim.runTicks(120);
  assert.equal(fresh.state.player.credits, creditsBefore - amount, 'no second charge');
  assert.deepEqual(forSquad(fresh.log.demand, 'sq_credit'), [], 'no new demand after Continue');
  assert.deepEqual(forSquad(fresh.log.resolved, 'sq_credit'), [], 'no second resolution');
});

test('accept (cargo): the tithe is jettisoned once and the hold is identical after Continue', (t) => {
  const ctx = boot(t, 2026);
  spawnPirates(ctx, { squadId: 'sq_toll_1' });
  const rec = runToDemand(ctx, 'sq_toll_1');
  assert.equal(rec.demand.kind, 'cargo');
  ctx.bus.emit('pirateParley:choose', { squadId: 'sq_toll_1', choice: 'comply' });
  assert.equal(rec.outcome, 'complied');
  assert.equal(rec.payment.kind, 'cargo');
  const holdAfterPay = { ...ctx.state.player.cargo.items };
  const creditsAfterPay = ctx.state.player.credits;

  const { fresh } = continueFrom(t, ctx, 777);
  const restored = fresh.state.pirateParley.squads['sq_toll_1'];
  assert.ok(restored, 'cargo deal survives Continue');
  assert.equal(restored.outcome, 'complied');
  assert.deepEqual(restored.payment, rec.payment);
  assert.deepEqual({ ...fresh.state.player.cargo.items }, holdAfterPay, 'hold unchanged by Continue');
  assert.equal(fresh.state.player.credits, creditsAfterPay);

  fresh.bus.emit('pirateParley:choose', { squadId: 'sq_toll_1', choice: 'comply' });
  fresh.sim.runTicks(600);
  assert.deepEqual({ ...fresh.state.player.cargo.items }, holdAfterPay, 'no second jettison');
  assert.deepEqual(forSquad(fresh.log.demand, 'sq_toll_1'), []);
  assert.deepEqual(forSquad(fresh.log.resolved, 'sq_toll_1'), []);
});

test('refused attack: hostility survives Continue and is never re-passived into a new demand', (t) => {
  const ctx = boot(t, 2026);
  const pirates = spawnPirates(ctx, { squadId: 'sq_refused' });
  runToDemand(ctx, 'sq_refused');
  ctx.bus.emit('pirateParley:choose', { squadId: 'sq_refused', choice: 'refuse', reason: 'player_attack' });
  const rec = ctx.state.pirateParley.squads['sq_refused'];
  assert.equal(rec.outcome, 'player_attack');
  for (const hull of pirates) assertHostileHull(hull, ctx.player.id);

  const { fresh } = continueFrom(t, ctx, 31337);
  const restored = fresh.state.pirateParley.squads['sq_refused'];
  assert.ok(restored, 'violence record survives Continue');
  assert.equal(restored.phase, 'violence');
  assert.equal(restored.resolved, true);
  assert.equal(restored.outcome, 'player_attack');
  const hulls = findPirates(fresh.state, 'sq_refused');
  assert.equal(hulls.length, 2, 'both durable hulls restored');
  for (const hull of hulls) assertHostileHull(hull, fresh.player.id);

  fresh.sim.runTicks(600);
  for (const hull of findPirates(fresh.state, 'sq_refused')) assertHostileHull(hull, fresh.player.id);
  assert.deepEqual(forSquad(fresh.log.demand, 'sq_refused'), [], 'no repriced second negotiation');
  assert.deepEqual(forSquad(fresh.log.resolved, 'sq_refused'), []);
  assert.equal(fresh.state.pirateParley.squads['sq_refused'].phase, 'violence');
});

test('expiry timeout: the escalated crew stays hostile after Continue', (t) => {
  const ctx = boot(t, 2026);
  spawnPirates(ctx, { squadId: 'sq_timeout' });
  runToDemand(ctx, 'sq_timeout');
  ctx.sim.runTicks(9 * 60); // past the 8 s demand window with no answer
  const rec = ctx.state.pirateParley.squads['sq_timeout'];
  assert.equal(rec.outcome, 'timeout');
  assert.equal(rec.phase, 'violence');

  const { fresh } = continueFrom(t, ctx, 2718);
  const restored = fresh.state.pirateParley.squads['sq_timeout'];
  assert.ok(restored, 'timeout record survives Continue');
  assert.equal(restored.outcome, 'timeout');
  assert.equal(restored.phase, 'violence');
  for (const hull of findPirates(fresh.state, 'sq_timeout')) assertHostileHull(hull, fresh.player.id);

  fresh.sim.runTicks(600);
  assert.deepEqual(forSquad(fresh.log.demand, 'sq_timeout'), []);
  for (const hull of findPirates(fresh.state, 'sq_timeout')) assertHostileHull(hull, fresh.player.id);
});

test('unpaid demand: same price and same absolute deadline after Continue, expiry fires once', (t) => {
  const ctx = boot(t, 1);
  spawnPirates(ctx, { squadId: 'sq_credit' });
  const rec = runToDemand(ctx, 'sq_credit');
  const demandBefore = { ...rec.demand };
  const deadlineBefore = rec.deadlineAt;
  assert.equal(demandBefore.kind, 'credits');

  const { fresh } = continueFrom(t, ctx, 555);
  const restored = fresh.state.pirateParley.squads['sq_credit'];
  assert.ok(restored, 'open demand survives Continue');
  assert.equal(restored.phase, 'demand');
  assert.equal(restored.resolved, false);
  assert.deepEqual(restored.demand, demandBefore, 'price is the saved price, not a redraw');
  assert.equal(restored.deadlineAt, deadlineBefore, 'deadline is absolute simTime, not +8 s');
  for (const hull of findPirates(fresh.state, 'sq_credit')) {
    assert.equal(hull.data.ai.passive, true, 'demand hulls hold fire');
    assert.equal(hull.data.pirateParley.phase, 'demand');
  }

  const ticks = Math.ceil((deadlineBefore - fresh.state.simTime) * 60) + 30;
  fresh.sim.runTicks(ticks);
  const resolved = forSquad(fresh.log.resolved, 'sq_credit');
  assert.equal(resolved.length, 1, 'expiry fires exactly once, at the original deadline');
  assert.equal(resolved[0].outcome, 'timeout');
  for (const hull of findPirates(fresh.state, 'sq_credit')) assertHostileHull(hull, fresh.player.id);
});

test('partial bribe: dumped value survives Continue, completing the remainder resolves once', (t) => {
  const ctx = boot(t, 1);
  spawnPirates(ctx, { squadId: 'sq_credit' });
  const rec = runToDemand(ctx, 'sq_credit');
  assert.equal(rec.demand.kind, 'credits');
  const outstanding = rec.demand.amount;
  const unitValue = COMMODITY_VALUE_BY_ID.get(REFINED)
    * (String(COMMODITY_LEGALITY_BY_ID.get(REFINED) || 'legal') !== 'legal' ? 1.5 : 1);
  const cargoSys = ctx.sim.registry.get('cargo');
  assert.ok(cargoSys.jettison(REFINED, 1) > 0, 'one unit dumped as a real jettison');
  assert.equal(rec.phase, 'demand', 'partial bribe leaves the demand open');
  assert.ok(rec.bribeValue > 0 && rec.bribeValue < outstanding,
    `partial bribe tallies below the demand (${rec.bribeValue} < ${outstanding})`);
  assert.equal(rec.bribeLots.length, 1);
  const bribeBefore = rec.bribeValue;
  const lotsBefore = rec.bribeLots.map((lot) => ({ ...lot }));
  const deadlineBefore = rec.deadlineAt;

  const { fresh } = continueFrom(t, ctx, 606);
  const restored = fresh.state.pirateParley.squads['sq_credit'];
  assert.ok(restored, 'bribed demand survives Continue');
  assert.equal(restored.phase, 'demand');
  assert.equal(restored.bribeValue, bribeBefore, 'bribe value is not reset — no double-pay in value terms');
  assert.deepEqual(restored.bribeLots, lotsBefore);
  assert.equal(restored.deadlineAt, deadlineBefore);

  const freshCargo = fresh.sim.registry.get('cargo');
  const needed = Math.ceil((outstanding - restored.bribeValue) / unitValue);
  assert.ok(freshCargo.jettison(REFINED, needed) > 0, 'remainder dumped after Continue');
  assert.equal(restored.phase, 'scooping');
  assert.equal(forSquad(fresh.log.resolved, 'sq_credit').length, 1, 'bribe resolution fires once');

  // And the scoop itself crosses a second boundary: finish silently, no replay.
  const again = continueFrom(t, fresh, 707);
  const scooping = again.fresh.state.pirateParley.squads['sq_credit'];
  assert.ok(scooping, 'scooping record survives a second Continue');
  assert.equal(scooping.phase, 'scooping');
  again.fresh.sim.runTicks(11 * 60);
  assert.equal(scooping.phase, 'break-off');
  assert.equal(scooping.resolved, true);
  assert.deepEqual(forSquad(again.fresh.log.resolved, 'sq_credit'), [],
    'scoop finish emits no second receipt');
  assert.equal(again.fresh.state.pirateParley.crews['faction_reach'].paid, 1,
    'crew paid exactly once across both boundaries');
});

test('a wing destroyed during its nerve delay leaves no deadline or strength baseline', (t) => {
  const ctx = boot(t, 9017);
  const squadId = 'sq:gone-before-yield';
  const ships = spawnPirates(ctx, { squadId, hull: 8, doctrine: null });
  for (const ship of ships) ship.data.role = ship.data.ai.role = 'pirate';
  ctx.sim.runTicks(15);
  const own = ctx.state.pirateDisengage;
  assert.equal(own.squads[squadId].disengaged, false);
  assert.equal(own.baselines[squadId], ships.length);
  killHulls(ships);
  ctx.sim.runTicks(2);
  assert.equal(own.squads[squadId], undefined);
  assert.equal(own.baselines[squadId], undefined);
});

function forceYieldOffer(ctx) {
  // No toll doctrine: parley ignores this crew; disengage owns the surrender.
  const squad = spawnPirates(ctx, { squadId: 'sq:yield', hull: 8, doctrine: null });
  for (const ship of squad) {
    ship.data.role = 'pirate';
    ship.data.ai.role = 'pirate';
  }
  ctx.sim.runTicks(90); // past the 1 s nerve beat at 8% hull
  const rec = ctx.state.pirateDisengage.squads['sq:yield'];
  assert.ok(rec, 'disengage record exists');
  assert.equal(rec.yieldState, 'offered', 'yield offer opened');
  return { squad, rec };
}

test('yield offer: survives Continue answerable — accept dumps pods exactly once', (t) => {
  const ctx = boot(t, 9017);
  const { rec } = forceYieldOffer(ctx);
  const offerUntilBefore = rec.offerUntil;

  const { fresh } = continueFrom(t, ctx, 9018);
  const restored = fresh.state.pirateDisengage.squads['sq:yield'];
  assert.ok(restored, 'yield record survives Continue');
  assert.equal(restored.yieldState, 'offered');
  assert.equal(restored.offerUntil, offerUntilBefore, 'offer window is absolute simTime');
  for (const hull of findPirates(fresh.state, 'sq:yield')) {
    assert.equal(hull.data.ai.fsm, 'surrender', 'yielding crew stays surrendered');
    assert.equal(hull.data.ai.passive, true);
  }

  const podsBefore = fresh.state.entityList.filter((e) => e.type === 'payload').length;
  fresh.bus.emit('pirateDisengage:verdict', { squadId: 'sq:yield', accept: true, source: 'deck' });
  assert.equal(restored.yieldState, 'accepted');
  const resolved = forSquad(fresh.log.yieldResolved, 'sq:yield');
  assert.equal(resolved.length, 1, 'yield resolution fires once');
  assert.equal(resolved[0].accepted, true);
  assert.equal(resolved[0].pods, 2, 'one dumped pod per crew hull');
  const podsAfter = fresh.state.entityList.filter((e) => e.type === 'payload').length;
  assert.equal(podsAfter - podsBefore, 2, 'pods spawn exactly once');

  fresh.bus.emit('pirateDisengage:verdict', { squadId: 'sq:yield', accept: true, source: 'deck' });
  assert.equal(forSquad(fresh.log.yieldResolved, 'sq:yield').length, 1, 'a second verdict is a no-op');
});

test('yield offer: neglect after Continue expires the offer exactly once', (t) => {
  const ctx = boot(t, 9017);
  forceYieldOffer(ctx);

  const { fresh } = continueFrom(t, ctx, 9020);
  const restored = fresh.state.pirateDisengage.squads['sq:yield'];
  assert.ok(restored, 'yield record survives Continue');
  assert.equal(restored.yieldState, 'offered');
  const podsBefore = fresh.state.entityList.filter((e) => e.type === 'payload').length;

  const ticks = Math.ceil((restored.offerUntil - fresh.state.simTime) * 60) + 30;
  fresh.sim.runTicks(ticks);
  assert.equal(restored.yieldState, 'refused', 'neglect reads as let-them-go');
  const resolved = forSquad(fresh.log.yieldResolved, 'sq:yield');
  assert.equal(resolved.length, 1, 'expiry resolution fires once');
  assert.equal(resolved[0].accepted, false);
  assert.equal(resolved[0].reason, 'expired');
  assert.equal(resolved[0].pods, 0);
  assert.equal(fresh.state.entityList.filter((e) => e.type === 'payload').length, podsBefore,
    'expiry dumps nothing');
});

test('rumour receipts: zone danger and counter-intel dedupe survive Continue without replay', (t) => {
  const ctx = boot(t, 5001);
  const intel = {
    profileId: 'faction_reach:reaver_pirate',
    networkName: 'Red Latch Network',
    factionId: 'faction_reach',
    authorityFactionId: 'faction_scn',
    sectorId: 'sector_ceres_belt',
    milestone: 2,
  };
  ctx.bus.emit('encounter:spawned', {
    encounterId: 'life64-ambush', kind: 'ambush_snare',
    sectorId: 'sector_ceres_belt', zoneId: 'zone_ceres_ambush', count: 3,
  });
  ctx.bus.emit('pirateRumor:counterIntel', intel);
  assert.equal(ctx.log.intelApplied.length, 1, 'intel applied before save');
  const zoneId = ctx.log.intelApplied[0].zoneId;
  const key = `sector_ceres_belt:${zoneId}`;
  const zoneBefore = { ...ctx.state.pirateRumor.zones[key] };
  assert.ok(zoneBefore.routeDanger < 0, 'intel lowered route danger');
  assert.deepEqual(ctx.state.pirateRumor.counterIntelReceipts, ['faction_reach:reaver_pirate:2']);

  const { fresh } = continueFrom(t, ctx, 5002);
  const zoneAfter = fresh.state.pirateRumor.zones[key];
  assert.ok(zoneAfter, 'rumour zone survives Continue');
  assert.equal(zoneAfter.routeDanger, zoneBefore.routeDanger);
  assert.equal(zoneAfter.routeConvoy, zoneBefore.routeConvoy);
  assert.equal(zoneAfter.heat, zoneBefore.heat);
  assert.deepEqual(fresh.state.pirateRumor.counterIntelReceipts, ['faction_reach:reaver_pirate:2']);

  fresh.bus.emit('pirateRumor:counterIntel', intel);
  assert.deepEqual(fresh.log.intelApplied, [], 'the same receipt never replays its deltas');
  assert.equal(fresh.state.pirateRumor.zones[key].routeDanger, zoneBefore.routeDanger);
});

test('older slot: a v33 envelope migrates to fresh pirate bags and Continues cleanly', (t) => {
  const raw = readFileSync(new URL('./fixtures/save-migrations/v33.json', import.meta.url), 'utf8');
  const envelope = JSON.parse(raw);
  assert.equal(envelope.version, 33);
  assert.equal('pirateParley' in envelope.data, false, 'v33 slot has no pirate sections');

  const migrated = JSON.parse(JSON.stringify(envelope.data));
  assert.equal(runMigrations(migrated, 33), true);
  assert.deepEqual(migrated.pirateParley, { squads: {}, crews: {} });
  assert.deepEqual(migrated.pirateDisengage, { squads: {}, baselines: {} });
  assert.deepEqual(migrated.pirateRumor.counterIntelReceipts, []);

  const ctx = boot(t, 60606);
  const saver = ctx.sim.registry.get('save');
  assert.equal(saver.loadEnvelope(envelope, 'quick'), true, 'v33 slot loads through the real lane');
  assert.deepEqual(ctx.state.pirateParley, { squads: {}, crews: {} }, 'no phantom squads');
  assert.deepEqual(ctx.state.pirateDisengage, { squads: {}, baselines: {} });
  assert.deepEqual(ctx.state.pirateRumor.counterIntelReceipts, []);
  const player = ctx.state.entities.get(ctx.state.playerId);
  assert.ok(player && player.alive !== false, 'player survived the older-slot Continue');
  ctx.sim.runTicks(120);
  assert.deepEqual(ctx.state.pirateRumor.counterIntelReceipts, [], 'first ticks invent no receipts');
});

test('corrupt slot: malformed pirate sections refuse the load and leave the world untouched', (t) => {
  const ctx = boot(t, 2026);
  spawnPirates(ctx, { squadId: 'sq_toll_1' });
  runToDemand(ctx, 'sq_toll_1');
  const saver = ctx.sim.registry.get('save');
  const base = JSON.parse(JSON.stringify(saver.serialize('quick')));
  const reseal = (env) => { env.checksum = fnv1a(JSON.stringify(env.data)); return env; };

  const squadsArray = reseal(JSON.parse(JSON.stringify(base)));
  squadsArray.data.pirateParley = { squads: [], crews: {} };
  assert.deepEqual(saver._prepareEnvelope(reseal(squadsArray)),
    { ok: false, reason: 'invalid_pirateParley' });

  const badDeadline = JSON.parse(JSON.stringify(base));
  badDeadline.data.pirateParley.squads['sq_toll_1'].deadlineAt = 'never';
  assert.equal(saver._prepareEnvelope(reseal(badDeadline)).reason, 'invalid_pirateParley');

  const badDisengage = JSON.parse(JSON.stringify(base));
  badDisengage.data.pirateDisengage = { squads: [], baselines: {} };
  assert.equal(saver._prepareEnvelope(reseal(badDisengage)).reason, 'invalid_pirateDisengage');

  const badRumor = JSON.parse(JSON.stringify(base));
  badRumor.data.pirateRumor = { zones: [] };
  assert.equal(saver._prepareEnvelope(reseal(badRumor)).reason, 'invalid_pirateRumor');

  // Fixture sanity: the pristine envelope itself loads through the same lane.
  assert.equal(saver.loadEnvelope(reseal(JSON.parse(JSON.stringify(base))), 'quick'), true);

  // The refusal is atomic: loading the corrupt slot changes nothing live.
  const target = boot(t, 777001);
  target.state.player.credits = 7777;
  const targetSaver = target.sim.registry.get('save');
  const playerIdBefore = target.state.playerId;
  const parleyBefore = JSON.stringify(target.state.pirateParley ?? null);
  assert.equal(targetSaver.loadEnvelope(squadsArray, 'quick'), false, 'corrupt slot refused');
  assert.equal(target.state.playerId, playerIdBefore, 'current world untouched by the refusal');
  assert.equal(target.state.player.credits, 7777, 'credits untouched by the refusal');
  assert.equal(JSON.stringify(target.state.pirateParley ?? null), parleyBefore,
    'pirate bag unchanged by the refusal');
});

test('ephemeral drop: a squad whose hulls were not durable leaves no record and no gone spam', (t) => {
  const ctx = boot(t, 2026);
  spawnPirates(ctx, { squadId: 'sq_ephemeral', durable: false });
  const rec = runToDemand(ctx, 'sq_ephemeral');
  assert.equal(rec.phase, 'demand');

  const saver = ctx.sim.registry.get('save');
  const data = saver.serializeData();
  assert.ok(data.pirateParley.squads['sq_ephemeral'], 'the record itself was saved');
  const savedShips = [...(data.entities.persistent || [])];
  assert.equal(savedShips.some((row) => row.data && row.data.ai && row.data.ai.squadId === 'sq_ephemeral'),
    false, 'non-durable hulls are not in the envelope');

  const { fresh } = continueFrom(t, ctx, 1357);
  assert.equal(fresh.state.pirateParley.squads['sq_ephemeral'], undefined,
    'no surviving members — no restored record');
  fresh.sim.runTicks(600);
  assert.deepEqual(forSquad(fresh.log.resolved, 'sq_ephemeral'), [],
    'no spurious gone receipt for the dropped squad');
  assert.deepEqual(forSquad(fresh.log.demand, 'sq_ephemeral'), []);
});

test('crew memory: waived after two pays — the third stop is free across Continue', (t) => {
  const ctx = boot(t, 1);
  spawnPirates(ctx, { squadId: 'sq_credit' });
  runToDemand(ctx, 'sq_credit');
  paySquad(ctx, 'sq_credit');
  assert.equal(ctx.state.pirateParley.crews['faction_reach'].paid, 1);
  assert.equal(ctx.state.pirateParley.crews['faction_reach'].consecutivePays, 1);

  spawnPirates(ctx, { squadId: 'sq_second' });
  runToDemand(ctx, 'sq_second');
  paySquad(ctx, 'sq_second');
  const mem = ctx.state.pirateParley.crews['faction_reach'];
  assert.equal(mem.paid, 2, 'second pay lands on the same faction ledger');
  assert.equal(mem.consecutivePays, 2, 'two reliable pays in a row');
  const creditsAfterTwoPays = ctx.state.player.credits;

  spawnPirates(ctx, { squadId: 'sq_third' });
  ctx.sim.runTicks(200); // scan crosses to demand — the waive fires instead
  const third = ctx.state.pirateParley.squads['sq_third'];
  assert.ok(third, 'third record exists');
  assert.equal(third.outcome, 'waived', 'a crew paid twice running waves you through');
  assert.equal(third.phase, 'break-off');
  assert.equal(third.resolved, true);
  assert.equal(third.payment, null, 'the waive charges nothing');
  assert.deepEqual(forSquad(ctx.log.demand, 'sq_third'), [], 'no demand is named for a waived stop');
  assert.equal(ctx.state.player.credits, creditsAfterTwoPays, 'credits untouched by the waive');

  const { fresh } = continueFrom(t, ctx, 8080);
  const restored = fresh.state.pirateParley.squads['sq_third'];
  assert.ok(restored, 'waived record survives Continue');
  assert.equal(restored.outcome, 'waived');
  assert.equal(restored.resolved, true);
  assert.equal(restored.payment, null);
  assert.equal(fresh.state.pirateParley.crews['faction_reach'].paid, 2,
    'the waive itself is not a third pay');
  assert.equal(fresh.state.pirateParley.crews['faction_reach'].consecutivePays, 2);
  for (const hull of findPirates(fresh.state, 'sq_third')) {
    assert.equal(hull.data.ai.passive, true, 'waived crew stays broken off');
    assert.equal(hull.data.pirateParley.phase, 'break-off');
  }

  fresh.sim.runTicks(600);
  assert.deepEqual(forSquad(fresh.log.demand, 'sq_third'), [], 'no demand after Continue');
  assert.equal(fresh.state.player.credits, creditsAfterTwoPays, 'no charge after Continue');
});

test('scan phase: a hail caught mid-scan crosses to demand exactly once after Continue', (t) => {
  const ctx = boot(t, 1);
  spawnPirates(ctx, { squadId: 'sq_credit' });
  ctx.sim.runTicks(90); // 1.5 s in — still inside the 2 s scan
  const scanning = ctx.state.pirateParley.squads['sq_credit'];
  assert.ok(scanning, 'scan record exists');
  assert.equal(scanning.phase, 'scan');
  const demandAtBefore = scanning.demandAt;

  const { fresh } = continueFrom(t, ctx, 8181);
  const restored = fresh.state.pirateParley.squads['sq_credit'];
  assert.ok(restored, 'scan record survives Continue');
  assert.equal(restored.phase, 'scan', 'still scanning after Continue');
  assert.equal(restored.demandAt, demandAtBefore, 'scan boundary is absolute simTime');
  assert.deepEqual(forSquad(fresh.log.demand, 'sq_credit'), [], 'no demand before the boundary');

  fresh.sim.runTicks(120); // cross the boundary
  assert.equal(restored.phase, 'demand', 'scan crosses to demand after Continue');
  assert.equal(forSquad(fresh.log.demand, 'sq_credit').length, 1, 'demand fires exactly once');
  assert.ok(restored.deadlineAt > restored.demandAt, 'a fresh 8 s window opens at the crossing');
  assert.ok(restored.deadlineAt <= restored.demandAt + 8.5, 'window is the standard demand window');
});

test('brake-hold comply: a held brake completes the toll exactly once across Continue', (t) => {
  const ctx = boot(t, 1);
  spawnPirates(ctx, { squadId: 'sq_credit' });
  const rec = runToDemand(ctx, 'sq_credit');
  assert.equal(rec.demand.kind, 'credits');
  const amount = rec.demand.amount;
  const creditsBefore = ctx.state.player.credits;

  // Real brake input, held 1.0 s — short of the 1.25 s comply hold.
  ctx.state.input = ctx.state.input || {};
  ctx.state.input.brake = true;
  ctx.sim.runTicks(60);
  assert.equal(rec.phase, 'demand', 'brake held under the compliance time has not paid yet');
  assert.equal(ctx.state.player.credits, creditsBefore, 'no charge before a full hold');
  assert.ok(Number.isFinite(rec.brakeSince), 'the hold start is stamped on the record');
  const brakeSinceBefore = rec.brakeSince;

  const { fresh } = continueFrom(t, ctx, 9191);
  const restored = fresh.state.pirateParley.squads['sq_credit'];
  assert.ok(restored, 'open demand survives Continue');
  assert.equal(restored.phase, 'demand');
  assert.equal(restored.brakeSince, brakeSinceBefore, 'brake hold accumulation survives Continue');
  assert.equal(fresh.state.player.credits, creditsBefore, 'still unpaid after Continue');

  fresh.state.input = fresh.state.input || {};
  fresh.state.input.brake = true;
  fresh.sim.runTicks(60); // total hold now past 1.25 s
  assert.equal(restored.outcome, 'complied', 'the carried-over hold completes the toll');
  assert.equal(fresh.state.player.credits, creditsBefore - amount, 'charged exactly once');
  assert.equal(forSquad(fresh.log.resolved, 'sq_credit').length, 1, 'comply resolves once');

  fresh.sim.runTicks(300);
  assert.equal(fresh.state.player.credits, creditsBefore - amount, 'no second brake charge');
});

test('wing baseline: the wing-loss ratio survives Continue on the saved baseline', (t) => {
  const ctx = boot(t, 2026);
  spawnPirates(ctx, { squadId: 'sq_wing', doctrine: null, hull: 90, count: 4 });
  ctx.sim.runTicks(120); // healthy wing — baseline settles at 4, no decision fires
  assert.equal(ctx.state.pirateDisengage.baselines['sq_wing'], 4, 'baseline recorded at full strength');

  const { fresh } = continueFrom(t, ctx, 7007);
  assert.equal(fresh.state.pirateDisengage.baselines['sq_wing'], 4,
    'baseline survives Continue — the ratio does not reset to the survivors');
  const hulls = findPirates(fresh.state, 'sq_wing');
  assert.equal(hulls.length, 4, 'all four durable hulls restored');

  // Half the wing gone, survivors at 50% hull: wing-loss, not damage-retreat
  // (50% is above the 28% retreat bar, so only the saved baseline can fire it).
  hulls[0].hull = 45;
  hulls[1].hull = 45;
  killHulls([hulls[2], hulls[3]]);
  fresh.sim.runTicks(180); // past the 1 s nerve beat
  const rec = fresh.state.pirateDisengage.squads['sq_wing'];
  assert.ok(rec, 'disengage record opened after Continue');
  assert.equal(rec.reason, 'wing-loss', 'decision reads the saved baseline (2 of 4)');
  assert.equal(rec.outcome, 'fled');
  assert.equal(rec.disengaged, true);
  assert.equal(fresh.state.pirateDisengage.baselines['sq_wing'], 4, 'baseline still 4 while the wing lives');
  for (const hull of [hulls[0], hulls[1]]) {
    assert.equal(hull.data.ai.pirateDisengaged, true, 'survivors stamped fleeing');
    assert.equal(hull.data.ai.fsm, 'flee');
  }
});

test('fled disengage: a crew that broke off stays fleeing after Continue', (t) => {
  const ctx = boot(t, 2026);
  const squad = spawnPirates(ctx, { squadId: 'sq_fled', doctrine: null, hull: 20 });
  ctx.sim.runTicks(180); // past the nerve beat at ~22% hull
  const rec = ctx.state.pirateDisengage.squads['sq_fled'];
  assert.ok(rec, 'disengage record exists');
  assert.equal(rec.outcome, 'fled', 'crippled wing breaks off fleeing');
  assert.equal(rec.disengaged, true);
  for (const hull of squad) {
    assert.equal(hull.data.ai.pirateDisengaged, true);
    assert.equal(hull.data.ai.fsm, 'flee');
    assert.equal(hull.data.ai.disengageUntil, rec.until, 'flee window stamped from the record');
  }
  const untilBefore = rec.until;

  const { fresh } = continueFrom(t, ctx, 7008);
  const restored = fresh.state.pirateDisengage.squads['sq_fled'];
  assert.ok(restored, 'fled record survives Continue');
  assert.equal(restored.disengaged, true);
  assert.equal(restored.outcome, 'fled');
  assert.equal(restored.until, untilBefore, 'flee deadline is absolute simTime');
  const hulls = findPirates(fresh.state, 'sq_fled');
  assert.equal(hulls.length, 2, 'both durable hulls restored');
  for (const hull of hulls) {
    assert.equal(hull.data.ai.pirateDisengaged, true, 'flee stamp re-asserted before the first tick');
    assert.equal(hull.data.ai.fsm, 'flee');
    assert.equal(hull.data.ai.passive, true);
    assert.equal(hull.data.ai.disengageUntil, untilBefore);
  }

  fresh.sim.runTicks(600);
  assert.deepEqual(forSquad(fresh.log.yieldOffer, 'sq_fled'), [], 'no second decision after Continue');
  assert.equal(fresh.state.pirateDisengage.squads['sq_fled'].disengaged, true);
});

test('yield refuse: a refused offer stays refused after Continue and dumps nothing', (t) => {
  const ctx = boot(t, 9017);
  forceYieldOffer(ctx);

  const { fresh } = continueFrom(t, ctx, 9019);
  const restored = fresh.state.pirateDisengage.squads['sq:yield'];
  assert.ok(restored, 'yield record survives Continue');
  assert.equal(restored.yieldState, 'offered');
  const podsBefore = fresh.state.entityList.filter((e) => e.type === 'payload').length;

  fresh.bus.emit('pirateDisengage:verdict', { squadId: 'sq:yield', accept: false, source: 'deck' });
  assert.equal(restored.yieldState, 'refused', 'the refusal lands after Continue');
  const resolved = forSquad(fresh.log.yieldResolved, 'sq:yield');
  assert.equal(resolved.length, 1, 'refusal resolves exactly once');
  assert.equal(resolved[0].accepted, false);
  assert.equal(resolved[0].reason, 'refused');
  assert.equal(resolved[0].pods, 0, 'a refusal dumps no pods');
  assert.equal(fresh.state.entityList.filter((e) => e.type === 'payload').length, podsBefore,
    'payload count unchanged by the refusal');
  for (const hull of findPirates(fresh.state, 'sq:yield')) {
    assert.equal(hull.data.ai.fsm, 'surrender', 'refused crew stays surrendered-passive, as in live play');
    assert.equal(hull.data.ai.passive, true);
  }

  fresh.bus.emit('pirateDisengage:verdict', { squadId: 'sq:yield', accept: true, source: 'deck' });
  assert.equal(forSquad(fresh.log.yieldResolved, 'sq:yield').length, 1,
    'a late accept after refusal is a no-op');
});

test('entity-keyed squads: a hull with no squad id rebinds its record key on Continue', (t) => {
  const ctx = boot(t, 1);
  spawnPirates(ctx, { squadId: 'sq_entity', entityKeyed: true, count: 1 });
  ctx.sim.runTicks(160);
  const oldKey = Object.keys(ctx.state.pirateParley.squads).find((k) => k.startsWith('entity:'));
  assert.ok(oldKey, `record keyed by entity id (keys: ${Object.keys(ctx.state.pirateParley.squads).join(',')})`);
  const before = ctx.state.pirateParley.squads[oldKey];
  assert.equal(before.phase, 'demand');
  const demandBefore = { ...before.demand };
  const deadlineBefore = before.deadlineAt;

  const { fresh } = continueFrom(t, ctx, 6060);
  const hull = findPirates(fresh.state, 'sq_entity')[0];
  assert.ok(hull, 'durable hull restored');
  const newKey = `entity:${hull.id}`;
  const restored = fresh.state.pirateParley.squads[newKey];
  assert.ok(restored, `record rebinds to the restored hull id (${newKey})`);
  assert.equal(fresh.state.pirateParley.squads[oldKey], oldKey === newKey ? restored : undefined,
    'no phantom record under the pre-save key');
  assert.deepEqual(restored.memberIds, [hull.id], 'members rebind to the restored hull');
  assert.deepEqual(restored.demand, demandBefore, 'saved price rides the rebind');
  assert.equal(restored.deadlineAt, deadlineBefore);

  const creditsBefore = fresh.state.player.credits;
  const holdBefore = { ...fresh.state.player.cargo.items };
  paySquad(fresh, newKey);
  assert.equal(restored.outcome, 'complied', 'comply under the rebound key settles once');
  if (demandBefore.kind === 'credits') {
    assert.equal(fresh.state.player.credits, creditsBefore - demandBefore.amount);
  } else {
    assert.notDeepEqual({ ...fresh.state.player.cargo.items }, holdBefore, 'cargo tithe jettisoned once');
  }
  paySquad(fresh, newKey);
  fresh.sim.runTicks(300);
  assert.equal(restored.outcome, 'complied', 'second comply under the rebound key is a no-op');
});

test('evaded outcome: a demand outrun past 1200 survives Continue as break-off', (t) => {
  const ctx = boot(t, 1);
  spawnPirates(ctx, { squadId: 'sq_credit' });
  runToDemand(ctx, 'sq_credit');
  const creditsBefore = ctx.state.player.credits;
  const player = ctx.state.entities.get(ctx.state.playerId);
  player.pos = { x: ANCHOR.x + 6000, z: ANCHOR.z }; // clear of every hull by >1200
  ctx.sim.runTicks(60);
  const rec = ctx.state.pirateParley.squads['sq_credit'];
  assert.equal(rec.outcome, 'evaded', 'escape radius resolves the demand as evaded');
  assert.equal(rec.phase, 'break-off');
  assert.equal(rec.resolved, true);
  assert.equal(ctx.state.player.credits, creditsBefore, 'evading pays nothing');
  assert.ok(Number.isFinite(ctx.state.pirateParley.crews['faction_reach'].grudgeAt),
    'the run stamps a crew grudge before Continue');

  const { fresh } = continueFrom(t, ctx, 7009);
  const restored = fresh.state.pirateParley.squads['sq_credit'];
  assert.ok(restored, 'evaded record survives Continue');
  assert.equal(restored.outcome, 'evaded');
  assert.equal(restored.phase, 'break-off');
  assert.equal(restored.resolved, true);
  assert.ok(Number.isFinite(fresh.state.pirateParley.crews['faction_reach'].grudgeAt),
    'grudge memory survives Continue');
  for (const hull of findPirates(fresh.state, 'sq_credit')) {
    assert.equal(hull.data.ai.passive, true, 'evaded-off crew stays passive');
    assert.equal(hull.data.pirateParley.phase, 'break-off');
  }

  fresh.sim.runTicks(600);
  assert.deepEqual(forSquad(fresh.log.demand, 'sq_credit'), [], 'no re-demand after Continue');
  assert.equal(fresh.state.player.credits, creditsBefore, 'no charge after Continue');
});

test('corrupt slot: resealed pirate shapes refuse the load and leave the world untouched', (t) => {
  const ctx = boot(t, 1);
  spawnPirates(ctx, { squadId: 'sq_credit' });
  runToDemand(ctx, 'sq_credit');
  const saver = ctx.sim.registry.get('save');
  const base = JSON.parse(JSON.stringify(saver.serialize('quick')));
  const reseal = (env) => { env.checksum = fnv1a(JSON.stringify(env.data)); return env; };
  const recOf = (env) => env.data.pirateParley.squads['sq_credit'];

  // Pristine first: a legitimately-produced envelope passes the tightened
  // validators unchanged (no false refusals on real saves).
  assert.equal(saver._prepareEnvelope(reseal(JSON.parse(JSON.stringify(base)))).ok, true,
    'pristine pirate sections prepare clean');

  const cases = [
    ['null deadlineAt', (env) => { recOf(env).deadlineAt = null; }, 'invalid_pirateParley'],
    ['string bribeValue', (env) => { recOf(env).bribeValue = 'lots'; }, 'invalid_pirateParley'],
    ['string demand.amount', (env) => { recOf(env).demand.amount = 'lots'; }, 'invalid_pirateParley'],
    ['string tithe.qty', (env) => { recOf(env).tithe.qty = 'lots'; }, 'invalid_pirateParley'],
    ['numeric phase', (env) => { recOf(env).phase = 42; }, 'invalid_pirateParley'],
    ['string resolved', (env) => { recOf(env).resolved = 'yes'; }, 'invalid_pirateParley'],
    ['string brakeSince', (env) => { recOf(env).brakeSince = 'held'; }, 'invalid_pirateParley'],
    ['numeric planKey', (env) => { env.data.pirateRumor.lastRouteFeedbackPlanKey = 42; }, 'invalid_pirateRumor'],
    ['null offerUntil', (env) => {
      env.data.pirateDisengage.squads = {
        sq_offer: { squadId: 'sq_offer', firstSeenAt: 0, triggerAt: 1, offerUntil: null, memberIds: [1] },
      };
    }, 'invalid_pirateDisengage'],
  ];
  const refused = [];
  for (const [label, mutate, reason] of cases) {
    const env = JSON.parse(JSON.stringify(base));
    mutate(env);
    reseal(env);
    assert.deepEqual(saver._prepareEnvelope(JSON.parse(JSON.stringify(env))),
      { ok: false, reason }, `${label} refuses as ${reason}`);
    refused.push(env);
  }

  // Every refusal is atomic through the public lane: the live world is untouched.
  const target = boot(t, 777002);
  target.state.player.credits = 7777;
  const targetSaver = target.sim.registry.get('save');
  const playerIdBefore = target.state.playerId;
  const parleyBefore = JSON.stringify(target.state.pirateParley ?? null);
  for (const env of refused) {
    assert.equal(targetSaver.loadEnvelope(env, 'quick'), false, 'resealed corrupt slot refused');
  }
  assert.equal(target.state.playerId, playerIdBefore, 'current world untouched by the refusals');
  assert.equal(target.state.player.credits, 7777, 'credits untouched by the refusals');
  assert.equal(JSON.stringify(target.state.pirateParley ?? null), parleyBefore,
    'pirate bag unchanged by the refusals');
});

test('tombstone purge: a paid squad pruned after its hulls vanish stays paid across Continue', (t) => {
  const ctx = boot(t, 1);
  spawnPirates(ctx, { squadId: 'sq_credit' });
  const rec = runToDemand(ctx, 'sq_credit');
  const amount = rec.demand.amount;
  paySquad(ctx, 'sq_credit');
  const creditsPaid = ctx.state.player.credits;
  assert.equal(creditsPaid, 5000 - amount);

  const { fresh } = continueFrom(t, ctx, 5150);
  assert.ok(fresh.state.pirateParley.squads['sq_credit'], 'paid record survives the first Continue');
  assert.equal(fresh.state.pirateParley.crews['faction_reach'].paid, 1);

  // Hulls gone + break-off window passed: the tombstone is still held —
  // repair-2 gate: a sector-regenerated same-squadId crew must not re-demand
  // while this faction's crew memory is live, and memory outlasts break-off.
  killHulls(findPirates(fresh.state, 'sq_credit'));
  fresh.sim.runTicks(20 * 60);
  assert.ok(fresh.state.pirateParley.squads['sq_credit'],
    'resolved tombstone held while crew memory is live, even with hulls gone');
  // Past crew-memory expiry the gate lifts and the prune proceeds (bounded).
  advancePastCrewMemory(fresh);
  assert.equal(fresh.state.pirateParley.squads['sq_credit'], undefined,
    'resolved tombstone pruned once crew memory has expired');
  assert.equal(fresh.state.pirateParley.crews['faction_reach'].paid, 1,
    'crew ledger survives the purge — memory is not the tombstone');

  const again = continueFrom(t, fresh, 5151);
  assert.equal(again.fresh.state.pirateParley.squads['sq_credit'], undefined,
    'pruned record stays pruned after a second Continue');
  assert.equal(again.fresh.state.player.credits, creditsPaid, 'paid stays paid');
  assert.equal(again.fresh.state.pirateParley.crews['faction_reach'].paid, 1);
  again.fresh.sim.runTicks(600);
  assert.deepEqual(forSquad(again.fresh.log.demand, 'sq_credit'), [], 'no re-demand from the purged squad');
  assert.equal(again.fresh.state.player.credits, creditsPaid);
});

test('regenerated crew (paid): same squadId cannot re-demand inside crew memory, demands full price after expiry', (t) => {
  const ctx = boot(t, 1); // seed 1 / sq_credit deterministically prices a credit demand
  const first = spawnPirates(ctx, { squadId: 'sq_credit' });
  const rec = runToDemand(ctx, 'sq_credit');
  assert.equal(rec.demand.kind, 'credits');
  const fullAmount = rec.demand.amount;
  assert.ok(fullAmount > 0);
  paySquad(ctx, 'sq_credit');
  assert.equal(rec.outcome, 'complied');
  const creditsPaid = ctx.state.player.credits;
  assert.equal(creditsPaid, 5000 - fullAmount);
  assert.equal(ctx.state.pirateParley.crews['faction_reach'].paid, 1);

  // Hulls gone and the old prune point (break-off) passed: the tombstone is
  // held by the crew-memory gate, so a regenerated crew under the same
  // squadId (sector ambient respawn reuses ambient_toll:<sector>:<zone>)
  // rebinds to it instead of scanning into a second demand.
  killHulls(first);
  ctx.sim.runTicks(20 * 60);
  assert.ok(ctx.state.pirateParley.squads['sq_credit'],
    'paid tombstone held past break-off while crew memory lives');
  clearLog(ctx);
  const second = spawnPirates(ctx, { squadId: 'sq_credit' });
  ctx.sim.runTicks(300); // well past the 2 s scan a fresh crew would demand at
  assert.deepEqual(forSquad(ctx.log.demand, 'sq_credit'), [],
    'regenerated same-squad crew names no new demand inside crew memory');
  assert.equal(ctx.state.player.credits, creditsPaid, 'no second charge inside crew memory');
  const held = ctx.state.pirateParley.squads['sq_credit'];
  assert.ok(held && held.resolved && held.outcome === 'complied',
    'the paid tombstone still owns the squadId');

  // Past memory expiry the gate lifts: prune, then a same-id crew is a new
  // stop and may demand again — at full price, the memory being expired.
  killHulls(second);
  advancePastCrewMemory(ctx);
  assert.equal(ctx.state.pirateParley.squads['sq_credit'], undefined,
    'tombstone pruned after crew-memory expiry');
  clearLog(ctx);
  spawnPirates(ctx, { squadId: 'sq_credit' });
  const fresh = runToDemand(ctx, 'sq_credit');
  assert.equal(forSquad(ctx.log.demand, 'sq_credit').length, 1,
    'demand allowed again after crew-memory expiry');
  assert.equal(fresh.demand.amount, fullAmount, 'post-expiry demand is full price, not discounted');
  assert.notEqual(fresh.recognized, true, 'expired memory does not discount');
  assert.notEqual(fresh.grudged, true, 'expired memory does not inflate');
  assert.equal(ctx.state.player.credits, creditsPaid, 'the new demand alone charges nothing');
});

test('regenerated crew (hostile): a refused squadId cannot re-demand inside crew memory, demands after expiry', (t) => {
  const ctx = boot(t, 2026);
  const first = spawnPirates(ctx, { squadId: 'sq_hostile_regen' });
  runToDemand(ctx, 'sq_hostile_regen');
  ctx.bus.emit('pirateParley:choose', { squadId: 'sq_hostile_regen', choice: 'refuse', reason: 'player_attack' });
  const rec = ctx.state.pirateParley.squads['sq_hostile_regen'];
  assert.equal(rec.outcome, 'player_attack');
  assert.ok(Number.isFinite(ctx.state.pirateParley.crews['faction_reach'].grudgeAt),
    'refusal stamps a crew grudge');

  // Violence records pruned immediately before repair-2; now the same
  // crew-memory gate holds them, so regenerated same-id hulls cannot open
  // a fresh negotiation inside the window.
  killHulls(first);
  ctx.sim.runTicks(20 * 60);
  assert.ok(ctx.state.pirateParley.squads['sq_hostile_regen'],
    'hostile tombstone held while the grudge memory lives');
  clearLog(ctx);
  const second = spawnPirates(ctx, { squadId: 'sq_hostile_regen' });
  ctx.sim.runTicks(300);
  assert.deepEqual(forSquad(ctx.log.demand, 'sq_hostile_regen'), [],
    'regenerated hostile squad opens no fresh demand inside crew memory');
  const held = ctx.state.pirateParley.squads['sq_hostile_regen'];
  assert.ok(held && held.resolved && held.outcome === 'player_attack',
    'the violence tombstone still owns the squadId');

  killHulls(second);
  advancePastCrewMemory(ctx);
  assert.equal(ctx.state.pirateParley.squads['sq_hostile_regen'], undefined,
    'hostile tombstone pruned after crew-memory expiry');
  clearLog(ctx);
  spawnPirates(ctx, { squadId: 'sq_hostile_regen' });
  const fresh = runToDemand(ctx, 'sq_hostile_regen');
  assert.equal(forSquad(ctx.log.demand, 'sq_hostile_regen').length, 1,
    'demand allowed again after crew-memory expiry');
  assert.notEqual(fresh.grudged, true, 'expired grudge does not inflate the new demand');
  assert.notEqual(fresh.recognized, true, 'expired memory does not discount the new demand');
});

test('bounded bags: many resolved encounters leave bounded squads and baselines', (t) => {
  const ctx = boot(t, 2026);
  const allHulls = [];
  for (let i = 0; i < 5; i++) {
    const squadId = `sq_bound_${i}`;
    spawnPirates(ctx, { squadId });
    if (i < 2) {
      runToDemand(ctx, squadId);
      paySquad(ctx, squadId);
      assert.equal(ctx.state.pirateParley.squads[squadId].outcome, 'complied', `${squadId} resolved`);
    } else {
      // After two consecutive pays the crew waives every later stop at the
      // scan→demand crossing (its own leg covers the verdict) — still a
      // resolved tombstone for the purge to bound.
      ctx.sim.runTicks(200);
      assert.equal(ctx.state.pirateParley.squads[squadId].outcome, 'waived', `${squadId} resolved`);
    }
    allHulls.push(...findPirates(ctx.state, squadId));
  }
  const baselineHulls = [];
  for (let j = 0; j < 3; j++) {
    baselineHulls.push(...spawnPirates(ctx, { squadId: `sq_base_${j}`, doctrine: null, hull: 90, count: 3 }));
  }
  ctx.sim.runTicks(120); // healthy baseline squads settle their baselines
  assert.equal(Object.keys(ctx.state.pirateParley.squads).length, 5,
    'resolved records retained while their hulls live — they still block re-demand');
  for (let j = 0; j < 3; j++) {
    assert.equal(ctx.state.pirateDisengage.baselines[`sq_base_${j}`], 3, `baseline ${j} recorded`);
  }
  assert.equal(ctx.state.pirateParley.crews['faction_reach'].paid, 2, 'two pays on the ledger');

  killHulls([...allHulls, ...baselineHulls]);
  ctx.sim.runTicks(20 * 60); // past every break-off / flee window
  assert.ok(Object.keys(ctx.state.pirateParley.squads).length > 0,
    'parley tombstones held while crew memory is live (repair-2 gate)');
  advancePastCrewMemory(ctx); // past the crew-memory expiry the gate waits on
  assert.deepEqual(Object.keys(ctx.state.pirateParley.squads), [],
    'parley squads bag empties once every resolved crew is gone and memory expired');
  assert.deepEqual(
    Object.keys(ctx.state.pirateDisengage.baselines).filter((k) => k.startsWith('sq_base_')), [],
    'disengage baselines for vanished squads are pruned (ambient live squads keep theirs)');
  assert.equal(ctx.state.pirateParley.crews['faction_reach'].paid, 2,
    'purge never launders the crew ledger');

  const creditsAfter = ctx.state.player.credits;
  const { fresh } = continueFrom(t, ctx, 4243);
  assert.deepEqual(Object.keys(fresh.state.pirateParley.squads), [], 'empty bag rides Continue');
  assert.deepEqual(
    Object.keys(fresh.state.pirateDisengage.baselines).filter((k) => k.startsWith('sq_base_')), [],
    'pruned baselines stay pruned across Continue');
  assert.equal(fresh.state.pirateParley.crews['faction_reach'].paid, 2);
  fresh.sim.runTicks(300);
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(forSquad(fresh.log.demand, `sq_bound_${i}`), [],
      'no phantom demand from a purged encounter');
  }
  assert.equal(fresh.state.player.credits, creditsAfter);
});
