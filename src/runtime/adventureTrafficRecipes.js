import { HELIOS_ACTIVITY_POCKETS, HELIOS_ACTIVITY_SECTOR_ID } from '../data/sectorActivityPockets.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { claimJumperSpec } from '../onboarding/claimJumper.js';
import { FLEET_BY_FACTION, TRAFFIC_ROLES } from '../data/trafficPresentationReads.js';
import { makeShipEntitySpec } from '../systems/shipSpec.js';

export const FIRST_ADVENTURE_TRAFFIC_KEY = 1_140_000_000;
const helios = SECTOR_BY_ID.get(HELIOS_ACTIVITY_SECTOR_ID);
const stockSlots = new Set([
  'helios_seam_miner', 'helios_seam_fence', 'helios_freight_hauler', 'helios_customs_patrol',
]);
const heliosStockSlots = HELIOS_ACTIVITY_POCKETS.flatMap(({ actorSlots }) =>
  actorSlots.filter(({ id }) => stockSlots.has(id)));
const starterShiftSlots = [
  { id: 'helios_starter_cutter', presentationRole: 'miner' },
  { id: 'helios_starter_ore_carrier', presentationRole: 'ore_carrier' },
];
const stockLayouts = [
  ...heliosStockSlots.map(slot => ({ slot, hullId: TRAFFIC_ROLES[slot.presentationRole].ship, authored: true })),
  ...starterShiftSlots.flatMap(slot => {
    // Ordinary apron traffic picks a hull from the first faction group that
    // contains the role's anchor. The role still selects the packaged body.
    const anchor = TRAFFIC_ROLES[slot.presentationRole].ship;
    const fleet = FLEET_BY_FACTION.get(helios.factionId)?.find(group => group.hullIds.includes(anchor));
    return (fleet?.hullIds ?? [anchor]).map(hullId => ({ slot, hullId, authored: false }));
  }),
];
const emptyReserve = Object.freeze([]);
const firstRaidKey = FIRST_ADVENTURE_TRAFFIC_KEY + stockLayouts.length;

// The Jumper is a disabled tow, its wing carries a single pulse mount. Neither
// is the generic hostile exemplar. A resolved lesson owes no stock on Continue.
export function adventureRaidReserveRows(state, recipeForKey) {
  const ob = state.onboarding;
  if (state.world?.currentSectorId !== HELIOS_ACTIVITY_SECTOR_ID || !ob
      || ob.finished || ob.beatDoneAt?.raider != null || (ob.castStaged !== true && !ob.raid?.active)) return emptyReserve;
  const rows = [];
  for (let i = 0; i < (ob.raid?.wingDone ? 1 : 2); i++) {
    const key = firstRaidKey + i;
    const recipe = recipeForKey(key);
    if (!recipe) continue;
    const slotId = i ? 'claim_jumper_wing' : 'claim_jumper';
    const exemplar = { ...recipe, id: `adventure-raid:${slotId}`, alive: true, homeSectorId: HELIOS_ACTIVITY_SECTOR_ID };
    rows.push({ key, slotId, capacity: 1, warmCount: 1, exemplar });
  }
  return rows;
}

/** Stage one visual layout per authored slot. World pose and live identity come from the packet. */
export function adventureTrafficVisualReserveRows(sectorId, recipeForKey) {
  if (sectorId !== HELIOS_ACTIVITY_SECTOR_ID) return emptyReserve;
  const rows = [];
  for (const [index, { slot, hullId, authored }] of stockLayouts.entries()) {
    const key = FIRST_ADVENTURE_TRAFFIC_KEY + index;
    const recipe = recipeForKey(key);
    if (!recipe) continue;
    const exemplar = Object.freeze({
      id: authored ? `adventure-traffic:${slot.id}` : `adventure-traffic:${slot.id}:${hullId}`, alive: true,
      type: recipe.type, radius: recipe.radius, isPlayer: recipe.isPlayer,
      factionId: recipe.factionId, team: recipe.team, homeSectorId: sectorId,
      data: recipe.data,
    });
    rows.push(Object.freeze({ key, slotId: slot.id, capacity: 1, warmCount: 1, exemplar }));
  }
  return Object.freeze(rows);
}

/** Split fixed Helios stock into rows spawned traffic can claim now and possible later variants. */
export function splitAdventureTrafficVisualReserveRows(rows, entities, recipeForEntity) {
  const liveRecipeKeys = new Set();
  for (const entity of entities || []) {
    const recipe = entity?.visualRecipe ?? recipeForEntity(entity);
    if (recipe?.key >= FIRST_ADVENTURE_TRAFFIC_KEY) liveRecipeKeys.add(recipe.key);
  }
  return {
    rows: rows.filter((row) => liveRecipeKeys.has(row.key)),
    deferredRows: rows.filter((row) => !liveRecipeKeys.has(row.key)),
  };
}

export function createAdventureTrafficRecipes(makeRecipe, shipMatches) {
  const recipes = [];
  const bySlot = new Map();
  for (const { slot, hullId, authored } of stockLayouts) {
    const trafficRole = slot.presentationRole;
    const role = TRAFFIC_ROLES[trafficRole];
    const spec = makeShipEntitySpec(hullId, {
      team: role.team, factionId: slot.factionId || helios.factionId,
    });
    const recipe = makeRecipe(spec, {
      trafficRole, trafficLabel: role.label, role: trafficRole,
      homeSectorId: helios.id, sectorId: helios.id,
      activityActorSlotId: slot.id,
      ...(authored ? { authoredActivityCast: true, authoredActivityJobOwned: true } : {}),
    }, FIRST_ADVENTURE_TRAFFIC_KEY + recipes.length);
    recipes.push(recipe);
    if (!bySlot.has(slot.id)) bySlot.set(slot.id, new Map());
    bySlot.get(slot.id).set(hullId, { recipe, authored });
  }
  for (const wing of [false, true]) {
    const spec = claimJumperSpec(wing, { x: 0, z: 0 }, 0);
    const { shipClass, visualTier, physicalClass } = spec.data;
    recipes.push(makeRecipe(spec, {
      homeSectorId: helios.id, sectorId: helios.id, shipClass, visualTier, physicalClass,
      onboarding: true, [wing ? 'onboardingRaidWing' : 'onboardingRaid']: true,
    }, firstRaidKey + Number(wing)));
  }

  function forEntity(entity) {
    const data = entity.data;
    if (data.onboardingRaid || data.onboardingRaidWing) {
      const recipe = recipes[stockLayouts.length + (data.onboardingRaidWing ? 1 : 0)];
      return entity.radius === recipe.radius && shipMatches(entity, recipe) ? recipe : undefined;
    }
    const layout = bySlot.get(data.activityActorSlotId)?.get(data.defId);
    if (!layout) return undefined;
    const { recipe, authored } = layout;
    if (entity.radius !== recipe.radius) return undefined;
    if (authored ? data.authoredActivityCast !== true || data.authoredActivityJobOwned !== true
      : data.authoredActivityCast === true || data.authoredActivityJobOwned === true) return undefined;
    const expected = recipe.data;
    if (data.homeSectorId !== expected.homeSectorId || data.sectorId !== expected.sectorId
        || data.trafficRole !== expected.trafficRole || data.trafficLabel !== expected.trafficLabel
        || data.role !== expected.role) return undefined;
    // Public job labels on these slots are canonical. Named contacts, unusual
    // skins and player/quest handoffs have a different identity.
    if (data.name || data.ai?.name || data.callsign || data.scanLabel || data.captainId
        || data.namedLaneContactId || data.missionTag || data.assetRef || data.assetId
        || data.authoredAssetId || data.variantKit || data.visualRadius || data.hullDefId
        || data.bossDressing || data.swarmCharacter || data.kitId) return undefined;
    return shipMatches(entity, recipe) ? recipe : undefined;
  }

  return { forKey: (key) => recipes[key - FIRST_ADVENTURE_TRAFFIC_KEY], forEntity };
}
