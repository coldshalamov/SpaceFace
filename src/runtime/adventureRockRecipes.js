import { environmentSurfaceData, ENVIRONMENT_MATERIALS } from '../data/environmentMaterials.js';
import { applyRockSubstance, authoredRockPlaceId, ROCK_SIZE_CLASSES, ROCK_SUBSTANCES } from '../data/rockSubstances.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { RESCUE_ROCK_RADIUS } from '../onboarding/rescueOpening.js';
import { isIntactMawWorksiteBody } from '../data/mawWorksiteIdentity.js';

export const FIRST_ADVENTURE_ROCK_KEY = 1_120_000_000;
// Keep the field-rock index layout stable for every existing packet recipe.
export const ADVENTURE_RESCUE_ROCK_KEY = FIRST_ADVENTURE_ROCK_KEY + 9_000_000;
const FIRST_HELIOS_BOULDER_KEY = ADVENTURE_RESCUE_ROCK_KEY + 1;
const HELIOS_SECTOR_ID = 'sector_helios_prime';
const heliosStarterField = SECTOR_BY_ID.get(HELIOS_SECTOR_ID)
  .fields.find(field => field.id === 'f_helios_starter');
const rescueRockData = {
  typeId: 'ast_rescue_rock', onboarding: true, rescue: true, rescueRole: 'rock',
  size: RESCUE_ROCK_RADIUS,
  authoredGeologySkin: true,
  placeId: authoredRockPlaceId('silicate', RESCUE_ROCK_RADIUS),
  placeTargetRadius: RESCUE_ROCK_RADIUS,
};
applyRockSubstance(rescueRockData, 'silicate');
const rescueRock = Object.freeze({
  key: ADVENTURE_RESCUE_ROCK_KEY, type: 'asteroid', isPlayer: false, factionId: null, radius: RESCUE_ROCK_RADIUS,
  data: Object.freeze(rescueRockData),
});
const types = ['ast_common_rock', 'ast_metallic', 'ast_crystalline'];
const substances = Object.keys(ROCK_SUBSTANCES);
const tints = [...new Set([undefined, ...Object.keys(ENVIRONMENT_MATERIALS)
  .map((material) => environmentSurfaceData(material).tint)])];
const sizes = [null, ...Object.keys(ROCK_SIZE_CLASSES)];
const typeIndex = new Map(types.map((type, index) => [type, index]));
const substanceIndex = new Map(substances.map((substance, index) => [substance, index]));
const tintIndex = new Map(tints.map((tint, index) => [tint, index]));
const recipes = new Map();
const heliosBoulders = new Map();
const heliosRecipes = [];
for (const boulder of heliosStarterField.boulders) {
  const nativeSurface = environmentSurfaceData(boulder.material);
  heliosBoulders.set(boulder.id, { boulder, firstKey: FIRST_HELIOS_BOULDER_KEY + heliosRecipes.length });
  for (const substance of substances) {
    heliosRecipes.push(Object.freeze({
      key: FIRST_HELIOS_BOULDER_KEY + heliosRecipes.length,
      type: 'asteroid', isPlayer: false, factionId: null,
      data: Object.freeze({
        typeId: boulder.type,
        fieldId: heliosStarterField.id,
        homeSectorId: HELIOS_SECTOR_ID,
        asteroidSlotId: `boulder:${boulder.id}`,
        authoredBoulderId: boulder.id,
        substance,
        material: ROCK_SUBSTANCES[substance].envMaterial,
        ...(nativeSurface.tint === undefined ? {} : { tint: nativeSurface.tint }),
      }),
    }));
  }
}

export function adventureRockRecipe(key) {
  if (key === ADVENTURE_RESCUE_ROCK_KEY) return rescueRock;
  if (key >= FIRST_HELIOS_BOULDER_KEY) return heliosRecipes[key - FIRST_HELIOS_BOULDER_KEY];
  const cached = recipes.get(key);
  if (cached) return cached;
  let index = key - FIRST_ADVENTURE_ROCK_KEY;
  if (!Number.isSafeInteger(index) || index < 0) return undefined;
  const size = sizes[index % sizes.length];
  index = Math.floor(index / sizes.length);
  const tint = tints[index % tints.length];
  index = Math.floor(index / tints.length);
  const substance = substances[index % substances.length];
  const typeId = types[Math.floor(index / substances.length)];
  if (typeId === undefined) return undefined;
  const placeId = size === null ? null : authoredRockPlaceId(substance, ROCK_SIZE_CLASSES[size].radius);
  if (size !== null && !placeId) return undefined;
  const r = Object.freeze({
    key, type: 'asteroid', isPlayer: false, factionId: null,
    data: Object.freeze({
      typeId, substance, material: ROCK_SUBSTANCES[substance].envMaterial,
      ...(tint === undefined ? {} : { tint }),
      ...(placeId ? { placeId, authoredGeologySkin: true } : {}),
    }),
  });
  recipes.set(key, r);
  return r;
}

function heliosBoulderRecipe(entity) {
  const { data, radius } = entity;
  const entry = heliosBoulders.get(data.authoredBoulderId);
  const sub = substanceIndex.get(data.substance);
  if (!entry || sub === undefined || entity.type !== 'asteroid'
    || data.opticMaterial != null || data.placeId != null || data.placeTargetRadius != null
    || data.authoredGeologySkin === true || data.authoredAssetId || data.assetRef
    || data.appearance || data.variantKit || data.materialFragment === true
    || data.veilNurseryRib != null || isIntactMawWorksiteBody(entity)
    || data.ruckusPart || data.ruudPart || data.ravelPart || data.bracketPart || data.solsticePart
    || data.rubricPart) return undefined;
  const recipe = adventureRockRecipe(entry.firstKey + sub);
  const expected = recipe.data;
  // The packet carries current radius and Massline role flags. Ice is allowed to
  // shrink through the native sublimation path while preserving the authored slot.
  const nativeRadius = radius === entry.boulder.radius
    || (radius >= 1 && radius < entry.boulder.radius && data.substance === 'ice'
      && data.size === entry.boulder.radius && data.sublimatesPerS === ROCK_SUBSTANCES.ice.sublimatesPerS);
  if (!nativeRadius || data.typeId !== expected.typeId || data.fieldId !== expected.fieldId
    || data.asteroidSlotId !== expected.asteroidSlotId
    || (entity.homeSectorId ?? data.homeSectorId) !== expected.homeSectorId
    || data.material !== expected.material || data.tint !== expected.tint) return undefined;
  return recipe;
}

export function adventureRockRecipeForEntity(entity) {
  const { data, radius } = entity;
  if (!data || entity._noMesh || entity.factionId != null || !Number.isFinite(radius) || radius <= 0
    || data.opticStructureId || data.opticCell || data.storyPropKind
    || data.activityObjectSlotId || data.activityCollisionAnchorSlotId || data.worldRecordId
    || data.markerId || data.provenance?.markerId || data.name || data.scanLabel
    || data.packagedPropFile || data.authoredPayloadAssetId || data.landmarkGlb || data.archetypeGlb
    || data.worldDressing || data.worldSiteStructural || data.placeScale != null
    || data.visualRadius != null || data.masslineRadius != null
    || data.swarmArenaDebris === true) return undefined;
  if (data.authoredBoulderId != null) return heliosBoulderRecipe(entity);

  if (data.typeId === rescueRock.data.typeId) {
    const expected = rescueRock.data;
    if (entity.type !== rescueRock.type || radius !== rescueRock.radius
      || data.tint != null || data.opticMaterial != null) return undefined;
    for (const key of Object.keys(expected)) {
      if (data[key] !== expected[key]) return undefined;
    }
    return rescueRock;
  }

  // Canonical field/restock bodies and breakup debris only. A field's ordinary
  // metal/diamond surface tag is not an optic visual when a fieldId is present.
  const field = typeof data.fieldId === 'string' && data.fieldId.length > 0;
  if (!field && data.materialFragment !== true && data.restock !== true) return undefined;
  if (data.opticMaterial != null && !(field && (data.opticMaterial === 'metal' || data.opticMaterial === 'diamond'))) {
    return undefined;
  }
  const type = typeIndex.get(data.typeId);
  const substance = substanceIndex.get(data.substance);
  const tint = tintIndex.get(data.tint ?? undefined);
  if (type === undefined || substance === undefined || tint === undefined
    || data.material !== ROCK_SUBSTANCES[data.substance].envMaterial) return undefined;

  let size = 0;
  if (data.authoredGeologySkin === true) {
    const placeId = authoredRockPlaceId(data.substance, radius);
    if (!placeId || data.placeId !== placeId || data.placeTargetRadius !== radius) return undefined;
    const sizeClass = radius < 14 ? 'pebble' : radius < 24 ? 'boulder' : 'monolith';
    size = sizes.indexOf(sizeClass);
  } else if (data.placeId != null || data.placeTargetRadius != null) {
    return undefined;
  }
  return adventureRockRecipe(FIRST_ADVENTURE_ROCK_KEY
    + ((type * substances.length + substance) * tints.length + tint) * sizes.length + size);
}
