import { hasExplicitAuthoredGeologyPresentation } from '../core/presentationAdmission.js';
import { mulberry32 } from '../core/rng.js';
import { SWARM_DEBRIS_MAX } from '../data/swarmArenaLayout.js';
import { authoredRockPlaceId, ROCK_BODIES } from '../data/rockSubstances.js';
import {
  pickSwarmArchetype, swarmStreamSeed, SWARM_REINFORCE_BATCH, SWARM_REINFORCE_SURGE_MAX,
  SWARM_ROSTER, SWARM_RULESET, SWARM_SPAWN_CAP,
} from '../data/swarmMode.js';
import {
  foundryGeologyRecipes, makeSwarmStockVisualSpec, representativeCombatActorRecipe, representativeCombatRecipeForEntity,
} from './representativeCombatActors.js';

const rosterById = new Map(SWARM_ROSTER.map((entry) => [entry.enemyId, entry]));
const specimenRadiusByPlace = new Map(ROCK_BODIES.map(({ id, radius }) => [`place_${id}`, radius]));
const geologyRecipes = Array.from(foundryGeologyRecipes());
const geologyByPlace = new Map(geologyRecipes.map(recipe => [recipe.data.placeId, recipe]));
const foundryGeologyBurstStock = new Map([
  ['place_rock_silicate_monolith', 4],
  ['place_rock_metallic_ore_monolith', 3],
  ['place_rock_cooked_rock_monolith', 2],
  ['place_rock_ice_pebble', 2],
]);
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const allowAll = () => true;
const earlyStreamPicks = 3;

export function foundryGeologyStockRecipe(placeId) {
  return geologyByPlace.get(placeId);
}

/** The worker's dormant projection carries the authored selectors, not the live recipe. */
export function foundryFieldGeologyStockRecipe(row) {
  if (row?.type !== 'asteroid' || row.fieldResident !== true || row.alive === false || row._noMesh
      || row.liveEntityId != null || !Number.isFinite(row.radius) || row.radius <= 0) return undefined;
  const data = row.data;
  if (!data || data.placeTargetRadius !== row.radius || data.opticStructureId
      || data.worldSitePresentation || data.worldSiteStructural || data.placeScale != null
      || data.visualRadius != null || data.authoredGeologySkin === false) return undefined;
  const recipe = foundryGeologyStockRecipe(data.placeId);
  if (!recipe || recipe.data.typeId !== data.typeId || recipe.data.tint !== data.tint
      || authoredRockPlaceId(recipe.data.substance, row.radius) !== data.placeId
      || (data.substance != null && recipe.data.substance !== data.substance)
      || (data.material != null && recipe.data.material !== data.material)) return undefined;
  return recipe;
}

function residentGeologyStockRecipe(row) {
  if (!hasExplicitAuthoredGeologyPresentation(row) || row.fieldResident === true || row._noMesh
      || row.isPlayer || row.team !== 0 || row.factionId != null || !Number.isFinite(row.radius)) return undefined;
  const { data, radius } = row;
  if (data.opticStructureId || data.worldSitePresentation || data.worldSiteStructural || data.role === 'world_site_root'
      || data.assetRef || data.assetId || data.landmarkGlb || data.archetypeGlb || data.claimSpecId || data.claimOwned
      || data.placeScale != null || data.visualRadius != null || authoredRockPlaceId(data.substance, radius) !== data.placeId) {
    return undefined;
  }
  const stock = foundryGeologyStockRecipe(data.placeId);
  const recipe = row.visualRecipe ?? representativeCombatRecipeForEntity(row);
  if (!stock || recipe?.type !== 'asteroid' || representativeCombatActorRecipe(recipe.key) !== recipe
      || recipe.data.placeId !== data.placeId) return undefined;
  const { typeId, substance, material, tint } = stock.data;
  return [data, recipe.data].every(candidate => candidate.typeId === typeId && candidate.substance === substance
    && candidate.material === material && candidate.tint === tint) ? stock : undefined;
}

/**
 * Carried counts already-bound stock. Resident candidates are current unbound lives,
 * in priority order. Reserve distinct idle roots for them, future bursts and field promotion.
 */
export function planFoundryGeologyReserve(carried = new Map(), {
  fieldCandidates = [], fieldBudget = 0, residentCandidates = [],
} = {}) {
  const residentById = new Map();
  // Swarm's debris top-up allows up to two sets of its normal maximum across the room and its tail.
  const residentLimit = SWARM_DEBRIS_MAX * 2;
  for (const row of residentCandidates) {
    if (!Number.isSafeInteger(row?.id) || row.id <= 0
        || !Number.isSafeInteger(row.occupantGeneration) || row.occupantGeneration <= 0) continue;
    const previous = residentById.get(row.id);
    if (previous ? previous.life >= row.occupantGeneration : residentById.size >= residentLimit) continue;
    const stock = residentGeologyStockRecipe(row);
    if (stock) residentById.set(row.id, { key: stock.key, life: row.occupantGeneration });
  }
  const residentByKey = new Map();
  for (const { key } of residentById.values()) {
    residentByKey.set(key, (residentByKey.get(key) ?? 0) + 1);
  }
  const fieldByKey = new Map();
  const seen = new Set();
  if (count(fieldBudget) && fieldBudget > 0) {
    for (const row of fieldCandidates) {
      const recipe = foundryFieldGeologyStockRecipe(row);
      if (!recipe || !Number.isSafeInteger(row.id) || seen.has(row.id)) continue;
      fieldByKey.set(recipe.key, (fieldByKey.get(recipe.key) ?? 0) + 1);
      seen.add(row.id);
      if (seen.size === fieldBudget) break;
    }
  }
  return geologyRecipes.map(({ key, data }) => {
    const radius = specimenRadiusByPlace.get(data.placeId);
    const fieldCount = fieldByKey.get(key) ?? 0;
    const residentCount = residentByKey.get(key) ?? 0;
    // The first ordinary arrival can claim a root after preflight. Its root
    // cannot be reused for children born in the same publication as its death.
    const burstCount = foundryGeologyBurstStock.get(data.placeId) ?? 0;
    const warmCount = 1 + burstCount + fieldCount + residentCount;
    return {
      key,
      capacity: (carried.get(key) ?? 0) + warmCount,
      warmCount,
      burstCount,
      fieldCount,
      residentCount,
      exemplar: {
        type: 'asteroid', alive: true, team: 0, factionId: null, radius,
        pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
        data: { ...data, size: radius, placeTargetRadius: radius },
      },
    };
  });
}

/**
 * Plan an off-fight reserve from the authoritative run:wavePlanned plan.
 * carried lists already-bound lives by { key, count }; key 0 is unrepresented.
 * Capacity is total roots per recipe, including that recipe's carried lives.
 * warmCount is the *desired free inventory*, to reconcile with existing idle roots.
 */
export function planFoundryVisualReserve(plan, {
  arenaId, seed, allowKey = allowAll, carried = [], carriedSharesWaveBudget = true, bodyLimit = SWARM_SPAWN_CAP,
  coverEveryStreamFamily = true, oneFamilyRootBudget = 0,
} = {}) {
  const swarm = plan?.swarm;
  if (typeof arenaId !== 'string' || !arenaId || plan?.mode !== SWARM_RULESET || plan.ok === false
      || !Array.isArray(plan.schedule) || !count(swarm?.concurrent) || !swarm.concurrent
      || !count(swarm?.spawnCap) || !swarm.spawnCap || !count(bodyLimit)) return null;
  const hardCap = Math.min(SWARM_SPAWN_CAP, swarm.spawnCap);
  const rows = new Map();
  const stockById = new Map();
  function stock(enemyId) {
    if (!stockById.has(enemyId)) {
      const exemplar = makeSwarmStockVisualSpec(enemyId);
      const recipe = exemplar && representativeCombatRecipeForEntity(exemplar);
      stockById.set(enemyId, recipe && allowKey(recipe.key) ? {
        enemyId, key: recipe.key, exemplar, scheduled: 0, openingCount: 0,
        opensWave: false, carried: 0, capacity: 0, streamWeight: 0,
      } : null);
    }
    const row = stockById.get(enemyId);
    if (row) rows.set(row.key, row);
    return row;
  }

  let carriedCount = 0;
  let unrepresentedCarried = 0;
  for (const item of carried) {
    if (!count(item?.key) || !count(item?.count) || carriedCount + item.count > hardCap) return null;
    if (item.count === 0) continue;
    carriedCount += item.count;
    const recipe = representativeCombatActorRecipe(item.key);
    const row = recipe?.data.runCohort === 'survival' ? stock(recipe.data.lootTableId) : null;
    if (!row || row.key !== item.key) unrepresentedCarried += item.count;
    else {
      row.carried += item.count;
      row.capacity += item.count;
    }
  }

  let scheduled = 0;
  let unrepresentedScheduled = 0;
  let overTargetDemand = 0;
  const scheduledRows = [];
  for (const entry of plan.schedule) {
    if (!count(entry?.count) || entry.count === 0) continue;
    scheduled += entry.count;
    const special = entry.champion === true || Boolean(entry.characterScoreId);
    // Debut/wall/character/champion batches can bypass the normal wave target.
    // Their actual admission, like any batch, still belongs to the hard budget.
    if (special || entry.debut === true || entry.wall === true) overTargetDemand += entry.count;
    const row = stock(entry.enemyId);
    if (!row) unrepresentedScheduled += entry.count;
    else {
      row.scheduled += entry.count;
      row.opensWave ||= entry.atTick === 0;
      if (entry.atTick === 0 && entry.afterOpeningBeat !== true) row.openingCount += entry.count;
      scheduledRows.push({ row, count: entry.count });
    }
  }

  // A root still bound to a previous wave always occupies a physical seat.
  // Only survivors carried by the simulation occupy the new wave's concurrency.
  const waveCarried = carriedSharesWaveBudget ? carriedCount : 0;
  const freePhysicalSeats = Math.max(0, Math.min(hardCap, bodyLimit) - carriedCount);
  const concurrent = Math.min(hardCap, swarm.concurrent);
  const finiteDemand = swarm.killTarget > 0
    ? waveCarried + Math.max(scheduled, swarm.killTarget) : hardCap;
  const legalCapacity = Math.min(hardCap, finiteDemand, Math.max(concurrent, waveCarried) + overTargetDemand);
  let seats = Math.min(freePhysicalSeats, Math.max(0, legalCapacity - waveCarried));
  let uncoveredScheduled = 0;
  for (const entry of scheduledRows) {
    const assigned = Math.min(seats, entry.count);
    entry.row.capacity += assigned;
    seats -= assigned;
    uncoveredScheduled += entry.count - assigned;
  }

  // The stream chooses a whole batch after observing kills, pressure and usable
  // spawn grants. Reserve known scheduled bodies first, then divide the remaining
  // room by the resolved roster weights. There is no per-type hard-cap replica.
  const stream = [];
  const unrepresentedStream = [];
  const roster = swarm.roster?.length ? swarm.roster : SWARM_ROSTER;
  for (const entry of roster) {
    const canonical = rosterById.get(entry.enemyId);
    if (!canonical) continue;
    const unlock = Number.isInteger(entry.fromWave) ? entry.fromWave : canonical.fromWave;
    if (unlock > swarm.wave) continue;
    const row = stock(entry.enemyId);
    if (!row) {
      unrepresentedStream.push(entry.enemyId);
      continue;
    }
    const fresh = swarm.wave - unlock < 2;
    row.streamWeight += Math.max(0.001, (Number(entry.weight) || 0) * (fresh ? 2.5 : 1));
    if (!stream.includes(row)) stream.push(row);
  }
  const waveCapacity = row => row.capacity - (carriedSharesWaveBudget ? 0 : row.carried);
  while (seats > 0 && stream.length) {
    let best = stream[0];
    for (const row of stream) {
      if (row.streamWeight / (waveCapacity(row) + 1) > best.streamWeight / (waveCapacity(best) + 1)) best = row;
    }
    best.capacity++;
    seats--;
  }

  // Forecast the first few stream families before their timing or batch size is
  // known. Give each selected family stock for one pressure spend that fits
  // alongside the scheduled bodies and carried lives still in the room.
  const streamRoom = Math.min(freePhysicalSeats, Math.min(concurrent, legalCapacity) - waveCarried) - scheduled;
  const finiteRemainder = swarm.killTarget > 0 ? swarm.killTarget - scheduled : streamRoom;
  const surge = Math.min(SWARM_REINFORCE_SURGE_MAX, streamRoom, finiteRemainder);
  // Any unlocked family can be the stream's next pick, and one pick arrives as one batch of
  // up to `surge` bodies beside that family's scheduled bodies. A forecast of three picks
  // left every other family one root deep, so its first batch built on glass. Every
  // stream family therefore holds one whole legal batch; the builder fills these after
  // the scheduled and forecast stock (`batchFloorCount` marks the roots this added).
  if (surge > 0 && coverEveryStreamFamily) {
    for (const row of stream) {
      const floor = row.carried + row.scheduled + surge;
      row.batchDepth = surge;
      if (row.capacity < floor) {
        row.batchFloorCount = floor - row.capacity;
        row.capacity = floor;
      }
    }
  }
  if (surge > 0 && Number.isInteger(seed)) {
    const newcomerId = swarm.newcomer?.enemyId;
    const heldRoster = newcomerId && plan.schedule.some((entry) => entry?.debut === true)
      ? roster.filter((entry) => entry.enemyId !== newcomerId) : [];
    const rosters = heldRoster.length > 0 ? [roster, heldRoster] : [roster];
    let openingRefillSeats = surge;
    for (let index = 0; index < earlyStreamPicks; index++) {
      const roll = mulberry32(swarmStreamSeed(seed, swarm.wave, index))();
      for (const candidates of rosters) {
        const row = stock(pickSwarmArchetype(swarm.wave, roll, candidates).enemyId);
        if (!row) continue;
        row.capacity = Math.max(row.capacity, row.carried + row.scheduled + surge);
        // A scheduled cohort can use every prepared unit of this family before
        // the first forecast refill. Hold actual idle depth for that overlap.
        if (row.scheduled > 0 && !row.openingRefillCount && openingRefillSeats > 0) {
          row.openingRefillCount = Math.min(SWARM_REINFORCE_BATCH, openingRefillSeats);
          openingRefillSeats -= row.openingRefillCount;
        }
      }
    }
  }

  // Repeated picks of one family while its earlier bodies still live can fill the whole room
  // with it (observed: the 13th Bastion against 14 roots). Under a total root budget, deepen
  // the shallowest stream family one root at a time toward a one-family room. Off unless the
  // builder asks: it must stage scheduled depth for every row before this extra depth.
  if (count(oneFamilyRootBudget) && oneFamilyRootBudget > 0 && stream.length) {
    const room = Math.min(concurrent, legalCapacity);
    let total = 0;
    for (const row of rows.values()) total += row.capacity;
    while (total < oneFamilyRootBudget) {
      let best = null;
      for (const row of stream) {
        if (waveCapacity(row) >= room) continue;
        if (!best || waveCapacity(row) < waveCapacity(best)) best = row;
      }
      if (!best) break;
      best.capacity++;
      best.roomDepthCount = (best.roomDepthCount ?? 0) + 1;
      total++;
    }
  }

  const result = [...rows.values()].map((row) => ({
    ...row,
    warmCount: row.capacity - row.carried,
    // Idle roots the builder should restore after a batch claims them (one legal stream batch).
    batchDepth: row.batchDepth ?? 0,
    batchFloorCount: row.batchFloorCount ?? 0,
    roomDepthCount: row.roomDepthCount ?? 0,
    // Upper bound for the ordinary refill's one-family crowd, not a forecast.
    streamCapacityGap: row.streamWeight > 0 ? Math.max(0, Math.min(concurrent, legalCapacity) - waveCapacity(row)) : 0,
  }));
  return {
    concurrent, legalCapacity, carriedCount, unrepresentedCarried, scheduled, uncoveredScheduled,
    unrepresentedScheduled, unrepresentedStream,
    // Bodies this plan cannot stock at all. Champion and character entries use their roster
    // archetype's stock recipe; only a special whose archetype itself has no recipe belongs here.
    unstockedSpecial: plan.schedule.filter((entry) => count(entry?.count) && entry.count > 0
      && (entry.champion === true || Boolean(entry.characterScoreId)) && !stock(entry.enemyId))
      .map((entry) => ({ enemyId: entry.enemyId ?? null, count: entry.count, champion: entry.champion === true,
        characterScoreId: entry.characterScoreId ?? null })),
    worstStreamBatch: Math.max(0, surge),
    reserveCapacity: result.reduce((sum, row) => sum + row.capacity, 0),
    rows: result,
  };
}
