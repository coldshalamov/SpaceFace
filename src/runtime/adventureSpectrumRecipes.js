import { forEachSpectrumBody, spectrumBodyVisualData } from '../data/spectrum/liveBodies.js';
import { SPECTRUM_PLACEMENTS } from '../data/spectrum/placements.js';
import { spectrumCaseById } from '../data/spectrum/scenarios.js';

export const FIRST_ADVENTURE_SPECTRUM_KEY = 1_160_000_000;
export const ADVENTURE_SPECTRUM_RESERVE_LIMIT = 5;
const KEY_RANGE = 10_000_000;
const byKey = new Map();
const byIdentity = new Map();
const liveIdentity = (sectorId, caseId, bodyKey) => `${sectorId}|${caseId}|${bodyKey}`;

function recipeKey(identity) {
  let hash = 2166136261;
  for (let i = 0; i < identity.length; i++) {
    hash = Math.imul(hash ^ identity.charCodeAt(i), 16777619);
  }
  return FIRST_ADVENTURE_SPECTRUM_KEY + (hash >>> 0) % KEY_RANGE;
}

for (const [sectorId, caseIds] of Object.entries(SPECTRUM_PLACEMENTS)) {
  for (const caseId of caseIds) {
    const bodies = new Set();
    forEachSpectrumBody(spectrumCaseById(caseId), (bodyKey, at, radius, _velocity, kind) => {
      if (!at) return;
      bodies.add(bodyKey);
      if (bodies.size > ADVENTURE_SPECTRUM_RESERVE_LIMIT) {
        throw new Error(`Spectrum picture reserve exceeds its bound for ${caseId}`);
      }
      const identity = liveIdentity(sectorId, caseId, bodyKey);
      const key = recipeKey(identity);
      if (byKey.has(key)) throw new Error(`Duplicate Spectrum picture key for ${identity}`);
      const data = Object.freeze(spectrumBodyVisualData(sectorId, caseId, bodyKey, kind));
      const recipe = Object.freeze({ key, type: 'fx', isPlayer: false, factionId: null, team: 2, radius, data });
      byKey.set(key, recipe);
      byIdentity.set(identity, recipe);
    });
  }
}

export function adventureSpectrumRecipe(key) {
  return byKey.get(key);
}

export function adventureSpectrumRecipeForBody(sectorId, caseId, bodyKey) {
  return byIdentity.get(liveIdentity(sectorId, caseId, bodyKey));
}

const unsupportedVisualFields = [
  'assetRef', 'authoredAssetId', 'archetypeGlb', 'landmarkGlb', 'packagedPropFile',
  'placeRadius', 'placeTargetRadius', 'placeScale', 'visualRadius', 'worldSitePresentation',
  'appearance', 'variantKit', 'tint', 'hidden', 'storyPropKind', 'textureOverride', 'scale',
];

export function adventureSpectrumRecipeForEntity(entity) {
  const data = entity?.data;
  if (entity?.type !== 'fx' || entity.alive === false || entity._noMesh || entity.dressingResident
    || data?.persistenceOwner !== 'spectrum' || entity.collides !== true || entity.team !== 2
    || entity.factionId != null || entity.placeTargetRadius != null
    || unsupportedVisualFields.some(key => data[key] != null)) return undefined;
  const recipe = adventureSpectrumRecipeForBody(data.sectorId, data.spectrumCaseId, data.spectrumKey);
  if (!recipe || recipe.radius !== entity.radius
    || Object.keys(recipe.data).some(key => data[key] !== recipe.data[key])) return undefined;
  return recipe;
}
