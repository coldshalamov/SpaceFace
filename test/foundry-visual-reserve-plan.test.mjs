import assert from 'node:assert/strict';
import test from 'node:test';
import { mulberry32 } from '../src/core/rng.js';
import { FOUNDRY_ARENA_ID } from '../src/data/survivalArenas.js';
import {
  createSwarmPressureState, noteSwarmPressureKills, pickSwarmArchetype, swarmPressureAt,
  swarmReinforceDecision, swarmStreamSeed, tickSwarmPressureHold, SWARM_REINFORCE_SURGE_MAX, SWARM_ROSTER,
} from '../src/data/swarmMode.js';
import { planFoundryGeologyReserve, planFoundryVisualReserve } from '../src/runtime/foundryVisualReservePlan.js';
import { planSwarmTerrainStock } from '../src/systems/swarmArena.js';
import { foundryGeologyRecipes, representativeCombatActorRecipe, representativeCombatRecipeForEntity } from '../src/runtime/representativeCombatActors.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_DEBRIS_MAX } from '../src/systems/swarmArena.js';

const arenaId = FOUNDRY_ARENA_ID;
// The older cases pin the forecast layer on its own; the batch floor has its own cases below.
const options = { arenaId, coverEveryStreamFamily: false };
const resolve = (wave, extra = {}) => planWave({
  arenaId, seed: 73311, wave, mode: 'swarm', swarmStake: 'ironbound', ...extra,
});
const capacities = (reserve) => Object.fromEntries(reserve.rows.map((row) => [row.enemyId, row.capacity]));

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
  const rounds = [
    [resolve(1, { teachOpening: true }), 10, { wasp_swarmer: 10 }],
    [resolve(6), 22, { wasp_swarmer: 8, bruiser_brawler: 14 }],
    [resolve(12), 31, { wasp_swarmer: 8, choir_zealot: 6, corsair_raider: 5, reaver_pirate: 12 }],
  ];
  for (const [plan, cap, expected] of rounds) {
    const original = structuredClone(plan);
    const reserve = planFoundryVisualReserve(plan, options);
    assert.deepEqual(capacities(reserve), expected);
    assert.equal(reserve.legalCapacity, cap);
    assert.equal(reserve.reserveCapacity, cap);
    assert.equal(reserve.uncoveredScheduled, 0);
    assert.equal(reserve.unrepresentedScheduled, 0);
    assert.equal(reserve.scheduled, plan.schedule.reduce((sum, entry) => sum + entry.count, 0));
    for (const row of reserve.rows) {
      assert.equal(representativeCombatRecipeForEntity(row.exemplar)?.key, row.key);
      assert.equal(row.warmCount, row.capacity);
    }
    assert.deepEqual(plan, original);
  }
  const reserve = planFoundryVisualReserve(rounds[2][0], options);
  const riders = rounds[2][0].schedule.find((entry) => entry.rideFreight);
  assert.equal(reserve.rows.find((row) => row.enemyId === riders.enemyId).scheduled, riders.count);
  assert.ok(reserve.rows.every((row) => row.streamCapacityGap > 0));
});

test('allowlist, granted room and carry bound replenishment without dropping bound roots', () => {
  const plan = resolve(6);
  const full = planFoundryVisualReserve(plan, options);
  const wasp = full.rows.find((row) => row.enemyId === 'wasp_swarmer');
  const limited = planFoundryVisualReserve(plan, {
    ...options, bodyLimit: 8, allowKey: (key) => key === wasp.key, carried: [
      { key: wasp.key, count: 3 }, { key: 0, count: 1 },
    ],
  });
  assert.equal(limited.carriedCount, 4);
  assert.equal(limited.unrepresentedCarried, 1);
  assert.equal(limited.unrepresentedScheduled, 5);
  assert.deepEqual(limited.unrepresentedStream, ['bruiser_brawler']);
  assert.equal(limited.uncoveredScheduled, 4);
  assert.equal(limited.reserveCapacity, 7);
  assert.equal(limited.rows[0].carried, 3);
  assert.equal(limited.rows[0].warmCount, 4);
  const saturated = planFoundryVisualReserve(plan, {
    ...options, bodyLimit: 1, carried: [{ key: wasp.key, count: 3 }],
  });
  assert.equal(saturated.reserveCapacity, 3);
  assert.ok(saturated.rows.every((row) => row.warmCount === 0));
});

test('Standard Foundry R12 stages the exact Hornet recipe for its scheduled ships and one early surge', () => {
  const seed = 73311;
  const plan = resolve(12, { swarmStake: 'contender' });
  const picks = Array.from({ length: 3 }, (_, index) => {
    const roll = mulberry32(swarmStreamSeed(seed, plan.swarm.wave, index))();
    return pickSwarmArchetype(plan.swarm.wave, roll, plan.swarm.roster).enemyId;
  });
  assert.deepEqual(picks, ['reaver_pirate', 'corsair_raider', 'corsair_raider']);
  const baseline = planFoundryVisualReserve(plan, options);
  const reserve = planFoundryVisualReserve(plan, { ...options, seed });
  const hornet = reserve.rows.find(({ enemyId }) => enemyId === 'corsair_raider');
  assert.equal(hornet.key, 1000000027);
  assert.equal(representativeCombatRecipeForEntity(hornet.exemplar)?.key, hornet.key);
  assert.equal(hornet.scheduled, 3);
  assert.equal(hornet.warmCount, hornet.scheduled + 7);
  assert.deepEqual(capacities(reserve), {
    wasp_swarmer: 6, choir_zealot: 5, corsair_raider: 10, reaver_pirate: 10,
  });
  assert.equal(reserve.legalCapacity, baseline.legalCapacity);
  assert.equal(reserve.reserveCapacity - baseline.reserveCapacity, 7);
});

test('early surge stock counts held roots once and respects room and finite quota', () => {
  const plan = resolve(12, { swarmStake: 'contender' });
  const key = 1000000027;
  const held = { ...options, seed: 73311, carried: [{ key, count: 2 }, { key: 0, count: 1 }] };
  const hornet = (reserve) => reserve.rows.find((row) => row.key === key);
  const limited = hornet(planFoundryVisualReserve(plan, { ...held, bodyLimit: 21 }));
  assert.equal(limited.carried, 2);
  assert.equal(limited.capacity, 8);
  assert.equal(limited.warmCount, 6, '15 scheduled and 3 carried leave 3 surge seats in this room');
  const quotaLimited = hornet(planFoundryVisualReserve({
    ...plan, swarm: { ...plan.swarm, killTarget: 16 },
  }, held));
  assert.equal(quotaLimited.warmCount, 4, '15 scheduled leave one new arrival in the finite quota');
  const fullRoom = hornet(planFoundryVisualReserve(plan, { ...held, bodyLimit: 18 }));
  assert.equal(fullRoom.warmCount, 3);
  assert.equal(fullRoom.capacity, 5);
});

test('a new quota round keeps old Wasp roots without charging them against its arrivals', () => {
  const plan = resolve(2, { swarmStake: null });
  const key = 1000000002;
  const held = { ...options, seed: 73311, carried: [{ key, count: 7 }] };
  const sameCohort = planFoundryVisualReserve(plan, held);
  const newCohort = planFoundryVisualReserve(plan, { ...held, carriedSharesWaveBudget: false });
  assert.equal(sameCohort.rows.find(row => row.key === key).warmCount, 4);
  assert.equal(newCohort.concurrent, sameCohort.concurrent);
  assert.equal(newCohort.uncoveredScheduled, 0);
  const wasps = newCohort.rows.find(row => row.key === key);
  assert.equal(wasps.scheduled, 10);
  assert.equal(wasps.opensWave, true);
  assert.equal(wasps.carried, 7);
  assert.ok(wasps.warmCount >= wasps.scheduled);
  assert.equal(wasps.capacity, wasps.carried + wasps.warmCount);

  const capped = planFoundryVisualReserve(plan, { ...held, bodyLimit: 12, carriedSharesWaveBudget: false });
  assert.equal(capped.rows.find(row => row.key === key).warmCount, 5);
  assert.equal(capped.uncoveredScheduled, 5);
  assert.equal(capped.reserveCapacity, 12);
});

test('a pending debut adds its filtered stream picks alongside the full roster picks', () => {
  const seed = 1;
  const plan = resolve(6, { seed, swarmStake: 'contender' });
  const room = { ...options, seed, bodyLimit: 14 };
  assert.ok(plan.schedule.some((entry) => entry.debut === true));
  assert.deepEqual(capacities(planFoundryVisualReserve(plan, room)), {
    wasp_swarmer: 10, bruiser_brawler: 8,
  });
  const afterDebut = { ...plan, schedule: plan.schedule.map((entry) => ({ ...entry, debut: false })) };
  assert.deepEqual(capacities(planFoundryVisualReserve(afterDebut, room)), {
    wasp_swarmer: 6, bruiser_brawler: 8,
  });
});

test('Standard R32 tops up only the three early stream families from its fifteen-family roster', () => {
  const plan = resolve(32, { swarmStake: 'contender' });
  const baseline = planFoundryVisualReserve(plan, options);
  const reserve = planFoundryVisualReserve(plan, { ...options, seed: 73311 });
  const baselineById = capacities(baseline);
  assert.equal(reserve.rows.length, 15);
  assert.deepEqual(reserve.rows.filter((row) => row.capacity > baselineById[row.enemyId]).map((row) => row.enemyId),
    ['reaver_pirate', 'choir_zealot', 'customs_cutter']);
  assert.equal(reserve.reserveCapacity - baseline.reserveCapacity, 19);
  assert.deepEqual(reserve.rows.filter(row => row.openingRefillCount)
    .map(({ enemyId, openingRefillCount }) => [enemyId, openingRefillCount]),
  [['reaver_pirate', 3], ['choir_zealot', 3]]);
  const saturated = planFoundryVisualReserve(plan, { ...options, seed: 73311, bodyLimit: 17 });
  assert.equal(saturated.rows.some(row => row.openingRefillCount), false,
    'scheduled bodies fill the physical room and leave no covered refill');
});

test('Standard seed 73311 R32 can admit two Quiet Ghosts on its fourth stream pick with one ready slot', () => {
  const seed = 73311;
  const wave = 32;
  const plan = resolve(wave, { seed, swarmStake: 'contender' });
  const { swarm } = plan;
  const reserve = planFoundryVisualReserve(plan, { ...options, seed });
  assert.equal(plan.schedule.some(entry => entry.debut || entry.champion || entry.characterScoreId), false);
  const scheduled = plan.schedule.reduce((sum, entry) => sum + entry.count, 0);
  const ghost = reserve.rows.find(row => row.enemyId === 'quiet_ghost');
  assert.equal(ghost.scheduled, 0);
  assert.equal(ghost.warmCount, 1);

  // Four defeats of distinct opening Wasps. All issued arrivals are granted and
  // remain alive. The ledger counts scheduled arrivals whether pending or admitted.
  assert.ok(plan.schedule.find(entry => entry.atTick === 0 && entry.enemyId === 'wasp_swarmer').count >= 4);
  const defeats = new Map([[24, 1], [36, 1], [48, 2]]);
  const pressure = createSwarmPressureState();
  const receipts = [];
  let committed = scheduled;
  let resolved = 0;
  let last = 0;
  for (let tick = 1; tick <= 288; tick++) {
    const killed = defeats.get(tick) ?? 0;
    resolved += killed;
    noteSwarmPressureKills(killed, pressure);
    if (tick - last < swarm.reinforceGapTicks) continue;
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
    assert.equal(admitted, count);
    const index = receipts.length;
    const roll = mulberry32(swarmStreamSeed(seed, wave, index))();
    const { enemyId } = pickSwarmArchetype(wave, roll, swarm.roster);
    receipts.push({ tick, enemyId, admitted });
    committed += admitted;
    last = tick;
  }
  assert.deepEqual(receipts, [
    { tick: 12, enemyId: 'customs_cutter', admitted: 2 },
    { tick: 24, enemyId: 'reaver_pirate', admitted: 1 },
    { tick: 36, enemyId: 'choir_zealot', admitted: 2 },
    { tick: 288, enemyId: 'quiet_ghost', admitted: 2 },
  ]);
  assert.equal(receipts[3].admitted - ghost.warmCount, 1);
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
  for (const [swarmStake, wave, total] of [['ironbound', 6, 42], ['ironbound', 7, 46], ['contender', 6, 32]]) {
    const plan = planWave({ arenaId, seed: 73311, wave, mode: 'swarm', swarmStake });
    const reserve = planFoundryVisualReserve(plan, { arenaId, seed: 73311, oneFamilyRootBudget: 64 });
    assert.equal(reserve.reserveCapacity, total);
    for (const row of reserve.rows) {
      assert.equal(row.streamCapacityGap, 0, `${swarmStake} R${wave} ${row.enemyId} covers a room of only its kind`);
      assert.equal(row.warmCount, Math.min(reserve.concurrent, reserve.legalCapacity));
    }
  }
  const wide = planWave({ arenaId, seed: 73311, wave: 32, mode: 'swarm', swarmStake: 'ironbound' });
  const floor = planFoundryVisualReserve(wide, { arenaId, seed: 73311 });
  const budgeted = planFoundryVisualReserve(wide, { arenaId, seed: 73311, oneFamilyRootBudget: 64 });
  assert.deepEqual(capacities(budgeted), capacities(floor), 'a roster already past the budget gains nothing');
  const partial = planFoundryVisualReserve(planWave({ arenaId, seed: 73311, wave: 12, mode: 'swarm', swarmStake: 'ironbound' }),
    { arenaId, seed: 73311, oneFamilyRootBudget: 64 });
  assert.equal(partial.reserveCapacity, 64, 'the budget is spent, never exceeded');
  const depths = partial.rows.map((row) => row.capacity);
  assert.ok(Math.max(...depths) - Math.min(...depths) <= 1, 'the shallowest family is deepened first');
});
