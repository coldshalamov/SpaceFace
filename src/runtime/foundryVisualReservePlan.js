import { hasExplicitAuthoredGeologyPresentation } from '../core/presentationAdmission.js';
import { SWARM_DEBRIS_MAX } from '../data/swarmArenaLayout.js';
import { authoredRockPlaceId, ROCK_BODIES } from '../data/rockSubstances.js';
import {
  foundryGeologyRecipes, representativeCombatActorRecipe, representativeCombatRecipeForEntity,
} from './representativeCombatActors.js';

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
