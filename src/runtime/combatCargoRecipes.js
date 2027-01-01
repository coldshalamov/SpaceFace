import { COMMODITIES } from '../data/commodities.js';
import { FACTION_META } from '../data/factions.js';
import { isLanternWardHardwareEntity } from '../data/lanternWardHardware.js';
import { isOrchardFrame, isOrchardPod } from '../data/anvilOrchardIdentity.js';
import { JETTISONED_CARGO_PAYLOAD_TYPE } from '../data/cargoPayloadTypes.js';
import { HELIOS_ROPE_CACHE } from '../data/worldOneOffs.js';

export const FIRST_COMBAT_CARGO_KEY = 1_100_000_000;
const genericStart = FIRST_COMBAT_CARGO_KEY + 4;
const commodityIds = [null, ...COMMODITIES.map(({ id }) => id)];
const factionIds = [null, 'player', ...FACTION_META.map(({ id }) => id)];
const commodities = new Map(commodityIds.map((id, index) => [id, index]));
const factions = new Map(factionIds.map((id, index) => [id, index]));
const cargoTypes = ['payload', 'container'];
const freightOwner = 'survival-freight';
const freightFile = 'places/place_cargo_pod_standard.glb';
const freightNames = ['FOUNDRY FREIGHT', 'EXCHANGE FREIGHT'];
const candleFleetKey = FIRST_COMBAT_CARGO_KEY + 10_000_000;
const trainKey = candleFleetKey + 1;
const candleFleetFile = `places/${HELIOS_ROPE_CACHE.placeId}.glb`;
const plainPayloadTypes = new Set([undefined, null, 'cut_panel', 'yard_net']);
const cache = new Map();

function recipe(key, type, factionId, data) {
  const value = Object.freeze({ key, type, factionId, isPlayer: false, data: Object.freeze(data) });
  cache.set(key, value);
  return value;
}

export function payloadCommodityId(data) {
  if (data.commodityId) return data.commodityId;
  const pool = data.salvagePool;
  if (!pool || typeof pool !== 'object') return null;
  for (const id in pool) {
    if (id && Object.hasOwn(pool, id) && Number(pool[id]) > 0) return id;
  }
  return null;
}

export function combatCargoRecipe(key) {
  const cached = cache.get(key);
  if (cached) return cached;
  if (key >= trainKey && key < trainKey + 16) {
    const freightIndex = (key - trainKey) >> 1;
    return recipe(key, 'container', null, {
      roomOwner: freightOwner, name: freightNames[0], freightString: freightOwner,
      scriptedTrain: true, freightIndex, trainLead: freightIndex === 0,
      trainFacing: (key - trainKey) & 1 ? -1 : 1,
    });
  }
  if (key === candleFleetKey) {
    return recipe(key, 'payload', null, {
      kind: 'cargo',
      payloadType: JETTISONED_CARGO_PAYLOAD_TYPE,
      commodityId: HELIOS_ROPE_CACHE.commodityId,
      factionId: 'faction_scn',
      oneOffId: HELIOS_ROPE_CACHE.id,
      name: HELIOS_ROPE_CACHE.name,
      worldOneOff: true,
      anchored: true,
      placeId: HELIOS_ROPE_CACHE.placeId,
      packagedPropFile: candleFleetFile,
      packagedPropSlot: 'place',
      homeSectorId: HELIOS_ROPE_CACHE.sectorId,
      sectorId: HELIOS_ROPE_CACHE.sectorId,
    });
  }
  if (key >= FIRST_COMBAT_CARGO_KEY && key < genericStart) {
    const offset = key - FIRST_COMBAT_CARGO_KEY;
    return recipe(key, 'container', null, {
      roomOwner: freightOwner,
      name: freightNames[offset >> 1],
      // The existing package selector only reads presence; the route owner
      // keeps the real freight string and convoy indexing on the authority.
      freightString: (offset & 1) ? null : freightOwner,
      packagedPropFile: freightFile,
      packagedPropSlot: 'place',
    });
  }
  const index = key - genericStart;
  const quotient = Math.floor(index / commodityIds.length);
  const type = cargoTypes[Math.floor(quotient / factionIds.length)];
  if (type === undefined) return undefined;
  const factionId = factionIds[quotient % factionIds.length];
  const commodityId = commodityIds[index % commodityIds.length];
  return recipe(key, type, factionId, {
    ...(type === 'payload' ? { kind: 'payload' } : {}),
    ...(commodityId == null ? {} : { commodityId }),
  });
}

export function combatCargoRecipeForEntity(entity) {
  const typeIndex = cargoTypes.indexOf(entity.type);
  if (typeIndex < 0 || entity._noMesh === true) return undefined;
  const { data } = entity;
  if (!data || data.assetRef || data.authoredAssetId || data.authoredPayloadAssetId || data.variantKit
    || data.volatileClass || data.volatileLamp || data.foldAberrant || data.playerJettisonOrigin
    || typeof data.homesteadModule === 'string' || data.supplyCargo === true
    || data.distressBeacon || data.rescuePriority || data.looseCannon || data.freightCustodyPod
    || data.landmarkGlb || data.archetypeGlb || data.storyPropKind
    || data.precompileProbe || data.worldDressing || data.worldSiteStructural || data.lanternWardId || data.ninthMouthRole
    || data.ceresWorkfleetRole || data.rigWorkshop || data.rigWorkshopRole || data.rigWorkshopOwner
    || data.rigWorkshopCargo || data.rigWorkshopJob || data.payloadStableId
    || isOrchardPod(entity) || isOrchardFrame(entity) || isLanternWardHardwareEntity(entity)) return undefined;

  if (data.oneOffId === HELIOS_ROPE_CACHE.id) {
    const candleFleet = combatCargoRecipe(candleFleetKey);
    const { type, factionId, data: expected } = candleFleet;
    return entity.type === type && entity.factionId === factionId && entity.radius === HELIOS_ROPE_CACHE.radius
      && data.packagedPropRadius == null && data.placeScale == null && data.placeTargetRadius == null
      && data.visualRadius == null
      && Object.keys(expected).every(key => data[key] === expected[key])
      ? candleFleet : undefined;
  }
  if (data.placeId || !plainPayloadTypes.has(data.payloadType)) return undefined;

  if (data.scriptedTrain && data.roomOwner === freightOwner && entity.type === 'container') {
    return combatCargoRecipe(trainKey + 2 * data.freightIndex + Number(data.trainFacing === -1));
  }
  if (data.packagedPropFile) {
    const name = freightNames.indexOf(data.name);
    if (entity.type !== 'container' || data.roomOwner !== freightOwner || name < 0
      || entity.factionId != null || data.packagedPropFile !== freightFile
      || data.packagedPropSlot !== 'place' || data.packagedPropRadius !== entity.radius
      || data.commodityId || data.salvagePool) return undefined;
    return combatCargoRecipe(FIRST_COMBAT_CARGO_KEY + (name << 1) + Number(data.freightString == null));
  }

  if (data.packagedPropSlot || data.packagedPropRadius != null) return undefined;
  if (entity.type === 'payload' && data.kind !== 'payload' && !data.salvagePool && !data.commodityId) {
    // Older sealed tow bodies serialized native payload geometry and descriptive
    // metadata before the inventory-kind fields existed. They already select
    // the same generic canister; do not infer a recipe from the displayed name.
    if (data.kind != null || data.payloadType != null || entity.collides !== true
      || entity.physicsBody?.dynamic !== true || entity.physicsBody.material !== 'payload') return undefined;
  }
  const commodity = commodities.get(payloadCommodityId(data));
  const faction = factions.get(entity.factionId ?? null);
  if (commodity === undefined || faction === undefined) return undefined;
  return combatCargoRecipe(genericStart + (typeIndex * factionIds.length + faction) * commodityIds.length + commodity);
}
