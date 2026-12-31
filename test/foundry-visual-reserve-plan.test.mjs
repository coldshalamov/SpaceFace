import assert from 'node:assert/strict';
import test from 'node:test';
import { mulberry32 } from '../src/core/rng.js';
import { FOUNDRY_ARENA_ID } from '../src/data/survivalArenas.js';
import {
  createSwarmPressureState, noteSwarmPressureKills, pickSwarmArchetype, swarmPressureAt,
  swarmReinforceDecision, swarmStreamSeed, tickSwarmPressureHold, SWARM_BREATH_TICKS,
  SWARM_REINFORCE_BATCH, SWARM_REINFORCE_SURGE_MAX, SWARM_ROSTER, SWARM_SPAWN_CAP,
} from '../src/data/swarmMode.js';
import { planFoundryGeologyReserve } from '../src/runtime/foundryVisualReservePlan.js';
import { planFoundryVisualReserve } from './helpers/foundryStockForecast.mjs';
import { planSwarmTerrainStock } from '../src/systems/swarmArena.js';
import {
  foundryGeologyRecipes, makeSwarmStockVisualSpec, representativeCombatActorRecipe, representativeCombatRecipeForEntity,
} from '../src/runtime/representativeCombatActors.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_DEBRIS_MAX } from '../src/systems/swarmArena.js';

const arenaId = FOUNDRY_ARENA_ID;
// The older cases pin the forecast layer on its own; the batch floor has its own cases below.
const options = { arenaId, coverEveryStreamFamily: false };
const resolve = (wave, extra = {}) => planWave({
  arenaId, seed: 73311, wave, mode: 'swarm', swarmStake: 'ironbound', ...extra,
});
const capacities = (reserve) => Object.fromEntries(reserve.rows.map((row) => [row.enemyId, row.capacity]));
const scheduledById = (plan) => {
  const byId = new Map();
  for (const entry of plan.schedule) {
    if (entry?.count > 0) byId.set(entry.enemyId, (byId.get(entry.enemyId) ?? 0) + entry.count);
  }
  return byId;
};
const scheduledTotal = (plan) => [...scheduledById(plan).values()].reduce((sum, count) => sum + count, 0);
const rosterFor = (plan) => (plan.swarm.roster?.length ? plan.swarm.roster : SWARM_ROSTER);
const unlockedIds = (plan) => rosterFor(plan).filter((entry) => {
  const fromWave = Number.isInteger(entry.fromWave) ? entry.fromWave
    : SWARM_ROSTER.find((row) => row.enemyId === entry.enemyId)?.fromWave;
  return Number.isInteger(fromWave) && fromWave <= plan.swarm.wave;
}).map((entry) => entry.enemyId);
// The forecast helper's legal room, recomputed from the resolved wave: the hard spawn cap,
// the finite quota once scheduled bodies are owed, and concurrency plus over-target bodies.
const expectedLegalCapacity = (plan, { waveCarried = 0 } = {}) => {
  const hardCap = Math.min(SWARM_SPAWN_CAP, plan.swarm.spawnCap);
  const concurrent = Math.min(hardCap, plan.swarm.concurrent);
  const overTarget = plan.schedule.reduce((sum, entry) => sum
    + ((entry.champion === true || Boolean(entry.characterScoreId) || entry.debut === true || entry.wall === true)
      ? (entry.count > 0 ? entry.count : 0) : 0), 0);
  const finiteDemand = plan.swarm.killTarget > 0
    ? waveCarried + Math.max(scheduledTotal(plan), plan.swarm.killTarget) : hardCap;
  return Math.min(hardCap, finiteDemand, Math.max(concurrent, waveCarried) + overTarget);
};
// Scheduled seats are granted in schedule order to represented families only, the round's last ship after them.
const assignedById = (plan, seats, represented = () => true) => {
  const byId = new Map();
  let remaining = Math.max(0, seats);
  const closer = entry => Number.isInteger(entry.atOwedLeft);
  for (const entry of [...plan.schedule].sort((a, b) => closer(a) - closer(b))) {
    if (!entry?.count || !represented(entry)) continue;
    const assigned = Math.min(remaining, entry.count);
    if (assigned) byId.set(entry.enemyId, (byId.get(entry.enemyId) ?? 0) + assigned);
    remaining -= assigned;
  }
  return byId;
};

test('Foundry geology reserves exact authored recipes for simultaneous arrivals beyond carried lives', () => {
  const recipes = Array.from(foundryGeologyRecipes());
  const slag = recipes.find(recipe => recipe.data.placeId === 'place_rock_slag_pebble');
  const rows = planFoundryGeologyReserve(new Map([[slag.key, 2]]));
  assert.deepEqual(rows.map(row => row.key), recipes.map(recipe => recipe.key));
  const bursts = new Map([
    ['place_rock_silicate_monolith', 4], ['place_rock_metallic_ore_monolith', 3],
    ['place_rock_cooked_rock_monolith', 2], ['place_rock_ice_pebble', 2],
  ]);
  assert.equal(rows.reduce((sum, row) => sum + row.warmCount, 0), 29);
  for (const row of rows) {
    const expected = 1 + (bursts.get(row.exemplar.data.placeId) ?? 0);
    assert.equal(row.warmCount, expected);
    assert.equal(row.capacity, expected + (row.key === slag.key ? 2 : 0));
    assert.ok(row.exemplar.radius > 0);
    assert.equal(row.exemplar.data.placeTargetRadius, row.exemplar.radius);
    assert.equal(representativeCombatRecipeForEntity(row.exemplar)?.key, row.key);
  }
});

test('a pending arena monolith keeps four free roots for the same-family fracture burst', () => {
  const ordinary = representativeCombatActorRecipe(1000000008);
  const fragment = representativeCombatActorRecipe(1120000031);
  const rock = (recipe, id, occupantGeneration, radius) => ({
    id, occupantGeneration, type: 'asteroid', alive: true, team: 0, radius,
    data: { ...recipe.data, size: radius, placeTargetRadius: radius },
  });
  const earlier = rock(ordinary, 54, 54, 30);
  const births = [70, 85, 86, 87].map((id, index) => {
    const sibling = rock(fragment, id, 103 + index, 28.97818414758208);
    Object.assign(sibling.data, { materialFragment: true, fractured: true, isChunk: true, tetherPayload: true });
    return sibling;
  });
  assert.equal(representativeCombatRecipeForEntity(earlier), ordinary);
  for (const sibling of births) {
    assert.equal(representativeCombatRecipeForEntity(sibling), fragment);
    assert.equal(sibling.data.placeId, earlier.data.placeId);
  }

  const claims = [earlier, ...births].map(({ id }) => id);
  const getStock = (rows) => rows.find(({ key }) => key === ordinary.key);
  const opening = getStock(planFoundryGeologyReserve());
  assert.equal(opening.warmCount, claims.length, 'opening stock covers an ordinary claim before the four siblings');

  const carried = new Map([[ordinary.key, 1]]);
  const residents = [
    earlier, { ...earlier }, { ...earlier, occupantGeneration: 53 },
    { ...earlier, id: 0 }, { ...earlier, id: 8, occupantGeneration: 0 },
    { ...earlier, id: 9, alive: false }, { ...earlier, id: 10, _noMesh: true },
    { ...earlier, id: 11, fieldResident: true },
    { ...earlier, id: 12, data: { ...earlier.data, tint: 0xabcdef } },
    { ...earlier, id: 13, data: { ...earlier.data, placeScale: 1.2 } },
  ];
  const planned = getStock(planFoundryGeologyReserve(carried, { residentCandidates: residents }));
  assert.equal(planned.residentCount, 1);
  assert.equal(planned.fieldCount, 0);
  assert.equal(planned.warmCount, 6);
  assert.equal(planned.capacity, 7);
  assert.deepEqual(claims.slice(planned.warmCount), []);

  const withOlderFragment = getStock(planFoundryGeologyReserve(carried, {
    residentCandidates: [...residents, { ...births[0], visualRecipe: fragment }],
  }));
  assert.equal(withOlderFragment.residentCount, 2);
  assert.equal(withOlderFragment.warmCount, 7);
  assert.equal(withOlderFragment.capacity, 8);
});

test('resident geology demand stays within the debris envelope and follows the newest eligible life', () => {
  const base = planFoundryGeologyReserve();
  const silicate = base.find(({ exemplar }) => exemplar.data.placeId === 'place_rock_silicate_monolith');
  const metallic = base.find(({ exemplar }) => exemplar.data.placeId === 'place_rock_metallic_ore_monolith');
  const limit = SWARM_DEBRIS_MAX * 2;
  const residents = Array.from({ length: limit + 1 }, (_, index) => ({
    ...silicate.exemplar, id: index + 1, occupantGeneration: index + 1,
  }));
  residents.push({ ...metallic.exemplar, id: 1, occupantGeneration: limit + 2 });
  const planned = planFoundryGeologyReserve(new Map(), { residentCandidates: residents });
  assert.equal(planned.find(({ key }) => key === silicate.key).residentCount, limit - 1);
  assert.equal(planned.find(({ key }) => key === metallic.key).residentCount, 1);
  assert.equal(planned.reduce((sum, row) => sum + row.warmCount, 0),
    base.reduce((sum, row) => sum + row.warmCount, 0) + limit);
});

test('nearby dormant field lives add bounded exact stock beyond earlier claims', () => {
  const silicate = representativeCombatActorRecipe(1120000031);
  const stock = planFoundryGeologyReserve().find(row => row.exemplar.data.placeId === silicate.data.placeId);
  const row = (id, { placeId, typeId, tint } = silicate.data) => ({
    id, type: 'asteroid', fieldResident: true, alive: true, radius: 28.97818414758208,
    data: { placeId, typeId, tint, placeTargetRadius: 28.97818414758208 },
  });
  const fieldLives = [70, 85, 86, 87].map(id => row(id));
  const differentAuthoredFamily = planFoundryGeologyReserve().find(({ exemplar }) =>
    exemplar.data.placeId === 'place_rock_metallic_ore_monolith');
  const candidates = [
    { ...row(1), liveEntityId: 1 }, { ...row(2), _noMesh: true },
    { ...row(3), data: { ...row(3).data, opticStructureId: 'foreign-optic-lattice' } },
    { ...row(4), data: { ...row(4).data, tint: 0xabcdef } },
    ...fieldLives, fieldLives[0], row(90, differentAuthoredFamily.exemplar.data),
  ];
  const carried = new Map([[stock.key, 1]]);
  const withField = planFoundryGeologyReserve(carried, { fieldCandidates: candidates, fieldBudget: 4 });
  const planned = withField.find(({ key }) => key === stock.key);
  assert.equal(planned.fieldCount, fieldLives.length);
  assert.equal(planned.warmCount, stock.warmCount + fieldLives.length);
  assert.equal(planned.capacity, planned.warmCount + 1);
  assert.equal(withField.reduce((sum, row) => sum + row.fieldCount, 0), 4);
  const withFifth = planFoundryGeologyReserve(carried, { fieldCandidates: candidates, fieldBudget: 5 });
  assert.equal(withFifth.find(({ key }) => key === stock.key).fieldCount, 4);
  assert.equal(withFifth.find(({ key }) => key === differentAuthoredFamily.key).fieldCount, 1);
});

test('Foundry reserve follows resolved course R1, R6 and R12 at the high stake', () => {
  const rounds = [resolve(1, { teachOpening: true }), resolve(6), resolve(12)];
  for (const plan of rounds) {
    const original = structuredClone(plan);
    const reserve = planFoundryVisualReserve(plan, options);
    const byId = scheduledById(plan);
    const legal = expectedLegalCapacity(plan);
    const assigned = assignedById(plan, legal);
    assert.equal(reserve.legalCapacity, legal);
    assert.equal(reserve.reserveCapacity, legal, 'every legal seat is scheduled or stream-filled');
    assert.equal(reserve.scheduled, scheduledTotal(plan));
    assert.equal(reserve.unrepresentedScheduled, 0);
    assert.deepEqual(reserve.unrepresentedStream, []);
    assert.equal(reserve.uncoveredScheduled,
      scheduledTotal(plan) - [...assigned.values()].reduce((sum, count) => sum + count, 0));
    for (const [enemyId, count] of byId) {
      const row = reserve.rows.find((candidate) => candidate.enemyId === enemyId);
      assert.ok(row, `${enemyId} is stocked`);
      assert.equal(row.scheduled, count);
      assert.ok(row.capacity >= (assigned.get(enemyId) ?? 0),
        `${enemyId} holds at least its granted scheduled seats`);
    }
    const stream = unlockedIds(plan);
    for (const enemyId of stream) {
      assert.ok(reserve.rows.some((row) => row.enemyId === enemyId), `${enemyId} is in the stream`);
    }
    for (const row of reserve.rows) {
      assert.equal(representativeCombatRecipeForEntity(row.exemplar)?.key, row.key);
      assert.equal(row.warmCount, row.capacity);
      const canRefill = stream.includes(row.enemyId);
      assert.equal(row.streamWeight > 0, canRefill);
      assert.equal(row.streamCapacityGap,
        canRefill ? Math.max(0, Math.min(reserve.concurrent, reserve.legalCapacity) - row.capacity) : 0);
    }
    assert.deepEqual(plan, original);
  }
  const r12 = rounds[2];
  const reserve = planFoundryVisualReserve(r12, options);
  const riders = r12.schedule.filter((entry) => entry.rideFreight);
  assert.ok(riders.length > 0, 'R12 fields a freight rider');
  const riderRow = reserve.rows.find((row) => row.enemyId === riders[0].enemyId);
  assert.equal(riderRow.scheduled, scheduledById(r12).get(riders[0].enemyId));
  assert.deepEqual(reserve.rows.filter(row => row.streamCapacityGap === 0).map(row => row.enemyId), ['picket'],
    'the lone Picket never refills and no stream family alone fills the R12 room');
});

test('allowlist, granted room and carry bound replenishment without dropping bound roots', () => {
  const plan = resolve(6);
  const full = planFoundryVisualReserve(plan, options);
  const wasp = full.rows.find((row) => row.enemyId === 'wasp_swarmer');
  const carried = [{ key: wasp.key, count: 3 }, { key: 0, count: 1 }];
  const carriedCount = carried.reduce((sum, item) => sum + item.count, 0);
  const bodyLimit = 8;
  const limited = planFoundryVisualReserve(plan, {
    ...options, bodyLimit, allowKey: (key) => key === wasp.key, carried,
  });
  const byId = scheduledById(plan);
  const representedScheduled = byId.get('wasp_swarmer') ?? 0;
  const legal = expectedLegalCapacity(plan, { waveCarried: carriedCount });
  const seats = Math.min(Math.max(0, Math.min(SWARM_SPAWN_CAP, bodyLimit) - carriedCount),
    Math.max(0, legal - carriedCount));
  const assigned = assignedById(plan, seats, (entry) => entry.enemyId === 'wasp_swarmer');
  assert.equal(limited.carriedCount, carriedCount);
  assert.equal(limited.unrepresentedCarried, 1, 'only the keyless carried root has no stock row');
  assert.equal(limited.unrepresentedScheduled, scheduledTotal(plan) - representedScheduled);
  assert.deepEqual(limited.unrepresentedStream,
    unlockedIds(plan).filter((enemyId) => enemyId !== 'wasp_swarmer'));
  assert.equal(limited.uncoveredScheduled, representedScheduled - (assigned.get('wasp_swarmer') ?? 0));
  assert.equal(limited.reserveCapacity, 3 + seats, 'bound Wasp roots plus every granted free seat');
  assert.equal(limited.rows.length, 1);
  assert.equal(limited.rows[0].enemyId, 'wasp_swarmer');
  assert.equal(limited.rows[0].carried, 3);
  assert.equal(limited.rows[0].warmCount, seats);
  const saturated = planFoundryVisualReserve(plan, {
    ...options, bodyLimit: 1, carried: [{ key: wasp.key, count: 3 }],
  });
  assert.equal(saturated.reserveCapacity, 3, 'carried roots stay bound even with no free seat');
  assert.ok(saturated.rows.every((row) => row.warmCount === 0));
});

// Enemy slots follow roster order. The Corsair still flies a Hornet regardless of the pilot's hull.
const corsairRecipe = () => representativeCombatRecipeForEntity(makeSwarmStockVisualSpec('corsair_raider'));

test('Standard Foundry R12 stages the exact Hornet recipe for its scheduled ships and one early surge', () => {
  const seed = 73311;
  const plan = resolve(12, { swarmStake: 'contender' });
  const picks = Array.from({ length: 3 }, (_, index) => {
    const roll = mulberry32(swarmStreamSeed(seed, plan.swarm.wave, index))();
    return pickSwarmArchetype(plan.swarm.wave, roll, plan.swarm.roster).enemyId;
  });
  // The Picket takes one Corsair seat in the opening cast, never a stream pick.
  assert.deepEqual(picks, ['corsair_raider', 'choir_zealot', 'choir_zealot']);
  const baseline = planFoundryVisualReserve(plan, options);
  const reserve = planFoundryVisualReserve(plan, { ...options, seed });
  const hornet = reserve.rows.find(({ enemyId }) => enemyId === 'corsair_raider');
  const recipe = corsairRecipe();
  assert.equal(recipe.data.defId, 'ship_hornet');
  assert.equal(recipe.data.lootTableId, 'corsair_raider');
  assert.equal(representativeCombatActorRecipe(hornet.key), recipe);
  assert.equal(representativeCombatRecipeForEntity(hornet.exemplar)?.key, hornet.key);
  assert.equal(hornet.scheduled, 2);
  assert.equal(hornet.warmCount, hornet.scheduled + 7);
  assert.deepEqual(capacities(reserve), {
    wasp_swarmer: 8, choir_zealot: 11, corsair_raider: 9, reaver_pirate: 5, picket: 1,
  });
  assert.equal(reserve.legalCapacity, baseline.legalCapacity);
  // One seven-ship surge per distinct pick tops up Corsairs from 5 to 9 and Choir from 6 to 11.
  assert.deepEqual(capacities(baseline), {
    wasp_swarmer: 8, choir_zealot: 6, corsair_raider: 5, reaver_pirate: 5, picket: 1,
  });
  assert.equal(reserve.reserveCapacity - baseline.reserveCapacity, 9);
});

test('early surge stock counts held roots once and respects room and finite quota', () => {
  const plan = resolve(12, { swarmStake: 'contender' });
  const { key } = corsairRecipe();
  const held = { ...options, seed: 73311, carried: [{ key, count: 2 }, { key: 0, count: 1 }] };
  const hornet = (reserve) => reserve.rows.find((row) => row.key === key);
  const limited = hornet(planFoundryVisualReserve(plan, { ...held, bodyLimit: 21 }));
  assert.equal(limited.carried, 2);
  assert.equal(limited.enemyId, 'corsair_raider');
  assert.equal(limited.scheduled, 2);
  assert.equal(limited.capacity, 7);
  assert.equal(limited.warmCount, 5, '15 scheduled and 3 carried leave 3 surge seats in this room');
  const quotaLimited = hornet(planFoundryVisualReserve({
    ...plan, swarm: { ...plan.swarm, killTarget: 16 },
  }, held));
  assert.equal(quotaLimited.warmCount, 3, '15 scheduled leave one new arrival in the finite quota');
  const fullRoom = hornet(planFoundryVisualReserve(plan, { ...held, bodyLimit: 18 }));
  assert.equal(fullRoom.warmCount, 2);
  assert.equal(fullRoom.capacity, 4);
});

test('a new quota round keeps old Wasp roots without charging them against its arrivals', () => {
  const plan = resolve(2, { swarmStake: null });
  const key = 1000000002;
  const held = { ...options, seed: 73311, carried: [{ key, count: 7 }] };
  const byId = scheduledById(plan);
  const represented = scheduledTotal(plan);
  const seatsFor = (reserveOptions, waveCarried) => {
    const legal = expectedLegalCapacity(plan, { waveCarried });
    const bodyLimit = reserveOptions.bodyLimit ?? SWARM_SPAWN_CAP;
    return Math.min(Math.max(0, Math.min(SWARM_SPAWN_CAP, bodyLimit) - 7), Math.max(0, legal - waveCarried));
  };
  const sameCohort = planFoundryVisualReserve(plan, held);
  const sameAssigned = assignedById(plan, seatsFor(held, 7));
  assert.equal(sameCohort.rows.find(row => row.key === key).warmCount, sameAssigned.get('wasp_swarmer') ?? 0,
    'shared-budget carries spend wave seats before new Wasp arrivals');
  const newCohort = planFoundryVisualReserve(plan, { ...held, carriedSharesWaveBudget: false });
  const newAssigned = assignedById(plan, seatsFor({ ...held, carriedSharesWaveBudget: false }, 0));
  assert.equal(newCohort.concurrent, sameCohort.concurrent);
  assert.equal(newCohort.uncoveredScheduled,
    represented - [...newAssigned.values()].reduce((sum, count) => sum + count, 0));
  const wasps = newCohort.rows.find(row => row.key === key);
  assert.equal(wasps.scheduled, byId.get('wasp_swarmer') ?? 0);
  assert.equal(wasps.opensWave, plan.schedule.some((entry) => entry.enemyId === 'wasp_swarmer' && entry.atTick === 0));
  assert.equal(wasps.carried, 7);
  assert.ok(wasps.warmCount >= (newAssigned.get('wasp_swarmer') ?? 0));
  assert.equal(wasps.capacity, wasps.carried + wasps.warmCount);

  const cappedOptions = { ...held, bodyLimit: 12, carriedSharesWaveBudget: false };
  const capped = planFoundryVisualReserve(plan, cappedOptions);
  const cappedSeats = seatsFor(cappedOptions, 0);
  const cappedAssigned = assignedById(plan, cappedSeats);
  assert.equal(capped.rows.find(row => row.key === key).warmCount, cappedAssigned.get('wasp_swarmer') ?? 0);
  assert.equal(capped.uncoveredScheduled,
    represented - [...cappedAssigned.values()].reduce((sum, count) => sum + count, 0));
  assert.equal(capped.reserveCapacity, 7 + cappedSeats, 'every granted seat is bound or warmed');
});

test('a pending debut adds its filtered stream picks alongside the full roster picks', () => {
  const earlyPicks = (plan, roster, seed) => Array.from({ length: 3 }, (_, index) => (
    pickSwarmArchetype(plan.swarm.wave, mulberry32(swarmStreamSeed(seed, plan.swarm.wave, index))(), roster).enemyId
  ));
  // Contender R3 with seed 1 draws a Wasp while the newcomer waits.
  const seed = 1;
  const plan = resolve(3, { seed, swarmStake: 'contender' });
  const newcomerId = plan.swarm.newcomer.enemyId;
  const roster = rosterFor(plan);
  const fullPicks = earlyPicks(plan, roster, seed);
  const heldPicks = earlyPicks(plan, roster.filter(row => row.enemyId !== newcomerId), seed);
  assert.notDeepEqual(heldPicks, fullPicks);
  const debutReserve = planFoundryVisualReserve(plan, { ...options, seed });
  const afterDebut = { ...plan, schedule: plan.schedule.map(entry => ({ ...entry, debut: false })) };
  const baseline = planFoundryVisualReserve(afterDebut, { ...options, seed });
  const surge = debutReserve.worstStreamBatch;
  const floored = 'wasp_swarmer';
  assert.ok(surge > 0);
  assert.ok(plan.schedule.some((entry) => entry.debut === true));
  assert.ok(!heldPicks.includes(newcomerId));
  for (const enemyId of [...fullPicks, ...heldPicks]) {
    const row = debutReserve.rows.find((candidate) => candidate.enemyId === enemyId);
    assert.ok(row, `${enemyId} is stocked`);
    assert.equal(row.scheduled, scheduledById(plan).get(enemyId) ?? 0);
    assert.ok(row.capacity >= row.scheduled + surge,
      `${enemyId} holds scheduled stock plus one surge for its early pick`);
  }
  const gained = debutReserve.rows.find((row) => row.enemyId === floored);
  const before = baseline.rows.find((row) => row.enemyId === floored);
  assert.ok(gained.capacity > (before?.capacity ?? 0),
    'the filtered-roster pick adds stock the full-roster forecast alone did not reserve');
});

test('Standard R32 tops up only the three early stream families from its unlocked roster', () => {
  const seed = 73311;
  const plan = resolve(32, { swarmStake: 'contender' });
  const baseline = planFoundryVisualReserve(plan, options);
  const reserve = planFoundryVisualReserve(plan, { ...options, seed });
  const baselineById = capacities(baseline);
  const unlocked = unlockedIds(plan);
  assert.equal(reserve.rows.length, unlocked.length);
  for (const enemyId of unlocked) assert.ok(baselineById[enemyId] !== undefined, `${enemyId} has baseline stock`);
  const roster = rosterFor(plan);
  const newcomerId = plan.swarm.newcomer?.enemyId;
  const rosters = newcomerId && plan.schedule.some((entry) => entry.debut === true)
    ? [roster, roster.filter((entry) => entry.enemyId !== newcomerId)] : [roster];
  const pickSequence = [];
  for (let index = 0; index < 3; index++) {
    const roll = mulberry32(swarmStreamSeed(seed, plan.swarm.wave, index))();
    for (const candidates of rosters) pickSequence.push(pickSwarmArchetype(plan.swarm.wave, roll, candidates).enemyId);
  }
  const earlyFamilies = new Set(pickSequence);
  const surge = reserve.worstStreamBatch;
  assert.ok(surge > 0, 'R32 leaves surge room beside its schedule');
  let expectedDelta = 0;
  for (const row of reserve.rows) {
    const floor = row.scheduled + surge;
    if (earlyFamilies.has(row.enemyId)) {
      assert.equal(row.capacity, Math.max(baselineById[row.enemyId], floor),
        `${row.enemyId} is topped up to scheduled plus one surge`);
      expectedDelta += Math.max(0, floor - baselineById[row.enemyId]);
    } else {
      assert.equal(row.capacity, baselineById[row.enemyId], `${row.enemyId} is not an early pick`);
    }
    assert.equal(row.scheduled, scheduledById(plan).get(row.enemyId) ?? 0);
  }
  assert.equal(reserve.reserveCapacity - baseline.reserveCapacity, expectedDelta);
  let refillSeats = surge;
  const expectedRefill = new Map();
  for (const enemyId of pickSequence) {
    const row = reserve.rows.find((candidate) => candidate.enemyId === enemyId);
    if (row?.scheduled > 0 && !expectedRefill.has(enemyId) && refillSeats > 0) {
      const amount = Math.min(SWARM_REINFORCE_BATCH, refillSeats);
      expectedRefill.set(enemyId, amount);
      refillSeats -= amount;
    }
  }
  assert.deepEqual(reserve.rows.filter(row => row.openingRefillCount)
    .map(({ enemyId, openingRefillCount }) => [enemyId, openingRefillCount]),
  reserve.rows.filter((row) => expectedRefill.has(row.enemyId))
    .map((row) => [row.enemyId, expectedRefill.get(row.enemyId)]));
  const saturated = planFoundryVisualReserve(plan, { ...options, seed, bodyLimit: 17 });
  assert.ok(scheduledTotal(plan) >= 17, 'scheduled bodies alone fill a seventeen-seat room');
  assert.equal(saturated.worstStreamBatch, 0);
  assert.equal(saturated.rows.some(row => row.openingRefillCount), false,
    'scheduled bodies fill the physical room and leave no covered refill');
});

test('Standard seed 73311 R32 pressure receipts stay in roster, surge and quota, with Quiet Ghost stock ready', () => {
  const seed = 73311;
  const wave = 32;
  const plan = resolve(wave, { seed, swarmStake: 'contender' });
  const { swarm } = plan;
  // Fast Fodder's round sends mostly Wasps and Reavers, so a ghost is ready by the batch floor, not by its share.
  const reserve = planFoundryVisualReserve(plan, { arenaId, seed });
  assert.equal(plan.schedule.some(entry => entry.debut || entry.champion || entry.characterScoreId), false);
  const scheduled = scheduledTotal(plan);
  const ghost = reserve.rows.find(row => row.enemyId === 'quiet_ghost');
  assert.ok(ghost, 'quiet_ghost is in the unlocked R32 stream');
  assert.equal(ghost.scheduled, scheduledById(plan).get('quiet_ghost') ?? 0);
  assert.ok(reserve.worstStreamBatch > 0);
  assert.equal(ghost.warmCount, reserve.worstStreamBatch, 'a Quiet Ghost pick finds a whole group ready, and no more');
  assert.equal(ghost.capacity, ghost.carried + ghost.warmCount);
  // The stream eventually rolls a Quiet Ghost for this seed; its first body is covered.
  let ghostPickIndex = -1;
  for (let index = 0; index < 2000 && ghostPickIndex < 0; index++) {
    const roll = mulberry32(swarmStreamSeed(seed, wave, index))();
    if (pickSwarmArchetype(wave, roll, rosterFor(plan)).enemyId === 'quiet_ghost') ghostPickIndex = index;
  }
  assert.ok(ghostPickIndex >= 0, 'the R32 stream can roll a Quiet Ghost');

  // Four defeats of distinct opening Wasps, timed off the wave's own reinforce gap.
  // All issued arrivals are granted and remain alive. The ledger counts scheduled
  // arrivals whether pending or admitted.
  const gap = swarm.reinforceGapTicks;
  const openingWasps = plan.schedule.find(entry => entry.atTick === 0 && entry.enemyId === 'wasp_swarmer');
  assert.ok(openingWasps.count >= 4);
  const defeats = new Map([[2 * gap, 1], [3 * gap, 1], [4 * gap, 2]]);
  const horizon = 4 * gap + SWARM_BREATH_TICKS;
  const pressure = createSwarmPressureState();
  const receipts = [];
  let committed = scheduled;
  let resolved = 0;
  let last = 0;
  for (let tick = 1; tick <= horizon; tick++) {
    const killed = defeats.get(tick) ?? 0;
    resolved += killed;
    noteSwarmPressureKills(killed, pressure);
    if (tick - last < gap) continue;
    const alive = committed - resolved;
    const target = Math.min(swarm.concurrent, Math.round(swarmPressureAt(wave, resolved / swarm.killTarget) * swarm.pressureScale));
    if (alive >= target) {
      tickSwarmPressureHold(pressure);
      continue;
    }
    const { count } = swarmReinforceDecision(pressure, target - alive, { alive });
    const seats = Math.min(swarm.killTarget - committed, swarm.spawnCap - alive);
    const admitted = Math.min(seats, count);
    if (!admitted) continue;
    assert.equal(admitted, count, 'quota and spawn seats never truncate a pressure group here');
    const index = receipts.length;
    const roll = mulberry32(swarmStreamSeed(seed, wave, index))();
    const { enemyId } = pickSwarmArchetype(wave, roll, rosterFor(plan));
    receipts.push({ tick, enemyId, admitted });
    committed += admitted;
    last = tick;
  }
  assert.ok(receipts.length > 0, 'the pressure stream admits at least one group');
  const unlocked = new Set(unlockedIds(plan));
  let previousTick = 0;
  receipts.forEach(({ tick, enemyId, admitted }, index) => {
    assert.ok(tick > previousTick && tick <= horizon, 'receipts land in tick order inside the breath');
    previousTick = tick;
    assert.ok(unlocked.has(enemyId), `${enemyId} is unlocked at R${wave}`);
    const roll = mulberry32(swarmStreamSeed(seed, wave, index))();
    assert.equal(enemyId, pickSwarmArchetype(wave, roll, rosterFor(plan)).enemyId,
      'receipts follow the deterministic stream sequence');
    assert.ok(admitted >= 1 && admitted <= SWARM_REINFORCE_SURGE_MAX, 'one group is within the surge ceiling');
  });
  assert.ok(committed <= swarm.killTarget, 'stream admissions never exceed the finite quota');
  assert.ok(committed - resolved <= swarm.spawnCap, 'admitted bodies never exceed the hard spawn cap');
  assert.equal(committed, scheduled + receipts.reduce((sum, receipt) => sum + receipt.admitted, 0));
});

test('later variants reserve exact stock for champions and bosses within the global budget', () => {
  const plan = resolve(15);
  const reserve = planFoundryVisualReserve(plan, options);
  assert.equal(reserve.unrepresentedScheduled, 0,
    'champions use their roster archetype stock instead of falling out of the reserve');
  assert.equal(reserve.rows.some((row) => row.enemyId === plan.swarm.bossEnemyId), true,
    'a boss package uses its exact stock recipe instead of a cold direct build');
  const later = planFoundryVisualReserve(resolve(32), options);
  assert.ok(later.rows.length > 4);
  assert.equal(later.reserveCapacity, later.legalCapacity);
  assert.ok(later.reserveCapacity <= resolve(32).swarm.spawnCap);
  assert.ok(planFoundryVisualReserve(plan, { arenaId: 'cinder_sluice' })?.reserveCapacity > 0,
    'every Swarm arena uses the same authoritative reserve');
  assert.equal(planFoundryVisualReserve(plan, { arenaId: '' }), null);
});

test('every Swarm arena publishes bounded terrain refill stock for the reserve', () => {
  for (const arena of ['helios_core', 'cinder_sluice', 'asteroid_mill', 'the_hive']) {
    const rows = planSwarmTerrainStock({ arenaId: arena, wave: 12 });
    assert.ok(rows.length > 0, `${arena} publishes refill rows`);
    assert.ok(rows.every(({ placeId, refillLimit }) => placeId.startsWith('place_rock_')
      && Number.isInteger(refillLimit) && refillLimit > 0 && refillLimit <= 20));
  }
  assert.deepEqual(planSwarmTerrainStock({ wave: 12 }), []);
});

test('every unlocked family holds one whole legal stream batch, so no stream pick can miss stock', () => {
  let checkedPicks = 0;
  for (const swarmStake of ['contender', 'ironbound']) {
    for (const wave of [2, 3, 6, 7, 9, 12, 16, 20, 27, 32, 41]) {
      for (const seed of [73311, 5, 918273]) {
        const plan = planWave({ arenaId, seed, wave, mode: 'swarm', swarmStake });
        const reserve = planFoundryVisualReserve(plan, { arenaId, seed });
        const forecast = planFoundryVisualReserve(plan, { arenaId, seed, coverEveryStreamFamily: false });
        const batch = reserve.worstStreamBatch;
        assert.ok(batch <= SWARM_REINFORCE_SURGE_MAX);
        const byId = new Map(reserve.rows.map((row) => [row.enemyId, row]));
        const roster = plan.swarm.roster?.length ? plan.swarm.roster : SWARM_ROSTER;
        const unlocked = roster.filter((entry) => (Number.isInteger(entry.fromWave) ? entry.fromWave
          : SWARM_ROSTER.find((row) => row.enemyId === entry.enemyId)?.fromWave) <= wave);
        assert.equal(reserve.unrepresentedStream.length, 0);
        for (const { enemyId } of unlocked) {
          const row = byId.get(enemyId);
          assert.ok(row, `${enemyId} is stocked at R${wave}`);
          assert.ok(row.warmCount >= row.scheduled + batch,
            `${swarmStake} R${wave} ${enemyId}: ${row.warmCount} free roots cover ${row.scheduled} scheduled + a batch of ${batch}`);
          assert.equal(row.batchDepth, batch);
          // The stock is only claimable when the spawned hull selects this exact recipe.
          assert.equal(representativeCombatRecipeForEntity(row.exemplar)?.key, row.key);
          const before = forecast.rows.find((old) => old.enemyId === enemyId);
          assert.ok(row.capacity >= (before?.capacity ?? 0), 'the floor never removes forecast stock');
        }
        // Whatever the stream actually rolls for its first twenty picks, that family's batch is on the shelf.
        for (let index = 0; index < 20; index++) {
          const pick = pickSwarmArchetype(wave, mulberry32(swarmStreamSeed(seed, wave, index))(), roster);
          const row = byId.get(pick.enemyId);
          assert.ok(row && row.warmCount - row.scheduled >= batch, `R${wave} pick ${index} ${pick.enemyId}`);
          checkedPicks++;
        }
      }
    }
  }
  assert.ok(checkedPicks > 1000);
});

test('the plan stocks ordinary special bodies and names only specials with no recipe', () => {
  const plan = resolve(10);
  const reserve = planFoundryVisualReserve(plan, { arenaId, seed: 73311 });
  const special = plan.schedule.filter((entry) => entry.champion === true || entry.characterScoreId);
  assert.ok(special.length > 0, 'round 10 fields a champion');
  assert.equal(reserve.unrepresentedScheduled, 0,
    'a champion of a roster archetype is covered by that archetype stock');
  assert.deepEqual(reserve.unstockedSpecial, [],
    'only a special whose archetype has no stock recipe may remain unstocked');
});

test('a root budget closes the one-family room where it fits and leaves wide rosters on the batch floor', () => {
  const budget = 64;
  for (const [swarmStake, wave, demand] of [
    ['ironbound', 6, 63], ['ironbound', 7, 46], ['contender', 6, 48], ['ironbound', 12, 64],
  ]) {
    const plan = resolve(wave, { swarmStake });
    const reserve = planFoundryVisualReserve(plan, { arenaId, seed: 73311, oneFamilyRootBudget: budget });
    assert.equal(reserve.reserveCapacity, demand);
    const room = Math.min(reserve.concurrent, reserve.legalCapacity);
    const stream = unlockedIds(plan);
    const refillable = reserve.rows.filter(row => stream.includes(row.enemyId));
    assert.equal(refillable.length, stream.length);
    const fixed = reserve.rows.filter(row => !stream.includes(row.enemyId));
    assert.deepEqual(fixed.map(row => [row.enemyId, row.scheduled, row.capacity, row.roomDepthCount, row.streamCapacityGap]),
      wave === 12 ? [['picket', 1, 1, 0, 0]] : [], 'only the debut Picket has one fixed seat in this budget');
    const depths = refillable.map(row => row.capacity);
    assert.ok(Math.max(...depths) - Math.min(...depths) <= 1);
    for (const row of refillable) {
      assert.equal(row.streamCapacityGap, room - row.capacity);
      if (demand < budget) assert.equal(row.warmCount, room);
    }
  }
  const wide = resolve(32);
  const floor = planFoundryVisualReserve(wide, { arenaId, seed: 73311 });
  const budgeted = planFoundryVisualReserve(wide, { arenaId, seed: 73311, oneFamilyRootBudget: budget });
  assert.ok(floor.reserveCapacity >= budget);
  assert.deepEqual(capacities(budgeted), capacities(floor), 'a roster over budget gains nothing');
});
