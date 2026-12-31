// One key walk of a body's `data` bag, shared by the readers that ask for it every step:
// which keys the bag carries, which watched values changed, and the nested leaves some
// readers look one level into. The table holds one bag open per row (openBag/closeBag) so
// the walk done for the row answers every reader of that row; outside a row, bagFacts
// walks honestly on each ask. Nothing here writes to the bag or the entity.

const factsOf = new WeakMap();
let bag = null, held = null;

// Every top-level `data` field the archetype naming and the remembered combat recipes
// read. A watched value changing in place invalidates the memo on the bag's look.
export const LOOK_KEYS = Object.freeze(new Set([
  // archetypeKeyOf and its helpers
  'defId', 'hullDefId', 'silhouette', 'lootTableId', 'enemyId', 'enemyTypeId',
  'appearance', 'bossDressing', 'trafficRole', 'worldRecordId', 'itinerary',
  'activityCastId', 'activityId', 'broodFamilyId', 'familyId', 'broodId',
  'hulkVisual', 'wreckClass', 'typeId', 'rockType', 'bodyId', 'placeId',
  'rockPlaceId', 'dropId', 'kind', 'weaponDefId', 'weaponId', 'isGate',
  'stationTypeId', 'stationType', 'archetypeGlb', 'authoredPayloadAssetId',
  'dressingId', 'modelId',
  // representative recipes: the shared early rejects
  'assetRef', 'authoredAssetId', 'variantKit',
  // rocks: geology, field, rescue and helios branches, plus the maw lineage
  'swarmArenaDebris', 'authoredGeologySkin', 'placeTargetRadius', 'substance',
  'sublimatesPerS', 'tint', 'material', 'size', 'opticStructureId', 'opticCell',
  'activityObjectSlotId', 'activityCollisionAnchorSlotId', 'markerId', 'provenance',
  'name', 'scanLabel', 'packagedPropFile', 'landmarkGlb', 'worldDressing',
  'worldSiteStructural', 'placeScale', 'visualRadius', 'masslineRadius',
  'opticMaterial', 'materialFragment', 'restock', 'authoredBoulderId', 'fieldId',
  'asteroidSlotId', 'homeSectorId', 'veilNurseryRib', 'ruckusPart', 'ruudPart',
  'ravelPart', 'bracketPart', 'solsticePart', 'rubricPart', 'persistenceOwner',
  'mawWorksiteVersion', 'mawSlot', 'missionStoryTag', 'mawMissionId', 'furnaceMaw',
  'onboarding', 'rescue', 'rescueRole', 'impactVfx', 'breakSpeed', 'tier',
  // cargo: rejects, the candle fleet, the freight containers and the generic canister
  'volatileClass', 'volatileLamp', 'foldAberrant', 'playerJettisonOrigin',
  'homesteadModule', 'supplyCargo', 'distressBeacon', 'rescuePriority', 'looseCannon',
  'freightCustodyPod', 'precompileProbe', 'lanternWardId', 'ninthMouthRole',
  'ceresWorkfleetRole', 'rigWorkshop', 'rigWorkshopRole', 'rigWorkshopOwner',
  'rigWorkshopCargo', 'rigWorkshopJob', 'payloadStableId', 'oneOffId', 'commodityId',
  'salvagePool', 'payloadType', 'roomOwner', 'freightString', 'storyPropKind',
  'packagedPropSlot', 'packagedPropRadius', 'factionId', 'worldOneOff', 'anchored',
  'sectorId', 'masslineTetherable',
  // spectrum bodies: the identity fields and every unsupported visual field
  'spectrumKey', 'spectrumCaseId', 'isLandmark', 'landmarkId', 'combatProfileId',
  'placeRadius', 'worldSitePresentation', 'hidden', 'textureOverride', 'scale',
]));

// A watched object is compared by identity, but readers look one level into it and
// that inside can change in place, so lookOf snapshots these leaves too.
const NESTED = [
  ['appearance', 'variantId'],
  ['itinerary', 'kind'],
  ['itinerary', 'role'],
  ['hulkVisual', 'lootTableId'],
  ['bossDressing', 'kind'],
  ['provenance', 'markerId'],
];

function collect(data, live) {
  const keys = [], watched = [], values = [];
  for (const key in data) {
    const seen = LOOK_KEYS.has(key);
    keys.push(key);
    watched.push(seen);
    values.push(seen ? data[key] : undefined);
  }
  const facts = { keys, watched, values, bits: -1, live, told: null, look: null };
  factsOf.set(data, facts);
  return facts;
}

function readBag(data) {
  const old = factsOf.get(data);
  if (!old) return collect(data, null);
  let i = 0;
  for (const key in data) {
    if (i >= old.keys.length || old.keys[i] !== key) return collect(data, old.live);
    if (old.watched[i]) {
      const value = data[key];
      if (value !== old.values[i]) { old.values[i] = value; old.look = null; }
    }
    i++;
  }
  if (i !== old.keys.length) return collect(data, old.live);
  return old;
}

export function openBag(data) {
  if (data !== null && typeof data === 'object') { held = readBag(data); bag = data; }
  else { held = null; bag = null; }
}

export function closeBag() {
  bag = null;
  held = null;
}

export function bagFacts(data) {
  return data === bag ? held : readBag(data);
}

function leavesKept(leaves) {
  if (!leaves) return true;
  for (let i = 0; i < leaves.length; i += 3) {
    if (leaves[i][leaves[i + 1]] !== leaves[i + 2]) return false;
  }
  return true;
}

// Rebuilt when the entity, its type or player flag, a watched value, or a leaf moves:
// those are all a look's readers depend on.
export function lookOf(entity) {
  const data = entity?.data;
  if (!data || typeof data !== 'object') return null;
  const facts = bagFacts(data);
  const look = facts.look;
  if (look && look.entity === entity && look.type === entity.type
      && look.isPlayer === entity.isPlayer && leavesKept(look.leaves)) return look;
  let leaves = null;
  for (const [parent, name] of NESTED) {
    const inside = data[parent];
    if (inside && typeof inside === 'object') (leaves ??= []).push(inside, name, inside[name]);
  }
  const fresh = { entity, type: entity.type, isPlayer: entity.isPlayer, index: -1, leaves, recipe: null };
  facts.look = fresh;
  return fresh;
}
