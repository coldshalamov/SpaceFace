import { SHIP_DECALS, SHIP_FINISHES, SHIP_APPEARANCE_VERSION } from '../core/shipAppearance.js';
import { FACTION_KITS } from '../data/factions.js';
import { MODULES } from '../data/modules.js';
import { SAUCER_ID, SAUCER_WEAPON_SLOTS } from '../data/saucer.js';
import { SHIPS } from '../data/ships.js';
import { userContentCandidates } from '../data/userContent.js';
import { SHIPPED_WEAPONS } from '../data/weapons.js';
import { buildSlotList, fits } from '../data/rigShelves.js';

export const FIRST_ADVENTURE_PLAYER_RECIPE_KEY = 1_500_000_000;
const LAST_ADVENTURE_PLAYER_RECIPE_KEY = FIRST_ADVENTURE_PLAYER_RECIPE_KEY + 65_535;
const slotsByHull = new Map(SHIPS.map(hull => [hull.id, buildSlotList(hull)]));
const factions = new Set(FACTION_KITS.map(faction => faction.id));
const weaponById = new Map(SHIPPED_WEAPONS.map(weapon => [weapon.id, weapon]));
const customModuleIds = new Set(userContentCandidates('modules').map(candidate => candidate.record?.id));
const fittingById = new Map(MODULES.filter(module => !customModuleIds.has(module.id))
  .map(module => [module.id, module]));
for (const [id, weapon] of weaponById) fittingById.set(id, weapon);

const appearanceFields = ['version', 'hullColor', 'accentColor', 'finish', 'wear', 'decalId', 'variantId'];
const weaponFields = ['id', 'defId', 'slotIndex', 'facing', 'size'];
const dataFields = ['defId', 'factionId', 'team', 'appearance', 'kestrelPersonalMarkAtSpawn', 'fittings', 'weapons',
  'lootTableId'];
const recipeFields = ['key', 'type', 'factionId', 'team', 'isPlayer', 'radius', 'data'];
const customSelectors = ['assetRef', 'assetId', 'authoredAssetId', 'variantKit', 'hullDefId', 'silhouette', 'trafficRole',
  'towlineMemberId', 'towlineBody', 'persistenceOwner', 'mothlightKey', 'mothlightLampId', 'kilnbackKey', 'kilnbackCaskId',
  'authoredCharacter', 'redKiteActorId', 'worldRecordId', 'itinerary', 'ceresWorkfleetRole', 'placeId', 'placeScale',
  'placeTargetRadius', 'visualRadius', 'tint', 'paletteClass', 'archetypeGlb', 'landmarkGlb', 'swarmCharacter'];
const sizes = new Set(['S', 'M', 'L', 'XL']);
const plain = value => value != null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const token = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(value);
const paint = value => value === null || (typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value));
const faction = value => value === null || factions.has(value);
const team = value => Number.isSafeInteger(value) && value >= 0 && value <= 255;

export function isAdventurePlayerRecipeKey(key) {
  return Number.isSafeInteger(key) && key >= FIRST_ADVENTURE_PLAYER_RECIPE_KEY && key <= LAST_ADVENTURE_PLAYER_RECIPE_KEY;
}

function matchesFields(actual, expected, fields) {
  for (let i = 0; i < fields.length; i++) {
    if (actual[fields[i]] !== expected[fields[i]]) return false;
  }
  return true;
}

function validAppearance(value, hull) {
  return value === null || (plain(value) && Object.keys(value).every(key => appearanceFields.includes(key))
    && value.version === SHIP_APPEARANCE_VERSION && paint(value.hullColor) && paint(value.accentColor)
    && SHIP_FINISHES.includes(value.finish) && Number.isFinite(value.wear) && value.wear >= 0 && value.wear <= 1
    && SHIP_DECALS.includes(value.decalId)
    && (value.variantId === undefined || (hull === 'ship_hornet' && value.variantId === 'customs_cutter')));
}

function hasCustomSelectors(data) {
  if (data.lootTableId != null) return true;
  for (let i = 0; i < customSelectors.length; i++) {
    if (data[customSelectors[i]] != null) return true;
  }
  return false;
}

function validRecipe(recipe) {
  if (!plain(recipe) || !isAdventurePlayerRecipeKey(recipe.key) || recipe.type !== 'ship'
      || recipe.isPlayer !== true || !faction(recipe.factionId) || !team(recipe.team)
      || !Number.isFinite(recipe.radius) || recipe.radius <= 0 || recipe.radius > 4096) return false;
  const { data } = recipe;
  const slots = slotsByHull.get(data?.defId);
  if (!slots || !plain(data) || !faction(data.factionId) || !team(data.team)
      || (data.lootTableId !== null && data.lootTableId !== undefined)
      || (data.kestrelPersonalMarkAtSpawn !== undefined
        && (data.defId !== 'ship_kestrel' || typeof data.kestrelPersonalMarkAtSpawn !== 'boolean'))
      || !validAppearance(data.appearance, data.defId)
      || !Array.isArray(data.fittings) || data.fittings.length !== slots.length
      || !Array.isArray(data.weapons) || data.weapons.length > slots.length) return false;
  for (let index = 0; index < slots.length; index++) {
    const fit = data.fittings[index];
    if (fit !== null && (typeof fit !== 'string' || !fits(slots[index], fittingById.get(fit)))) return false;
  }
  let priorSlot = -1;
  for (const weapon of data.weapons) {
    if (!plain(weapon) || !Object.keys(weapon).every(key => weaponFields.includes(key))
        || (weapon.id !== undefined && !token(weapon.id))
        || !weaponById.has(weapon.defId)
        || !Number.isSafeInteger(weapon.slotIndex) || weapon.slotIndex <= priorSlot
        || slots[weapon.slotIndex]?.type !== 'weapon'
        || (weapon.size !== undefined && !sizes.has(weapon.size))
        || data.fittings[weapon.slotIndex] !== weapon.defId) return false;
    const nativeFacing = slots[weapon.slotIndex].facing;
    if (weapon.facing !== nativeFacing && !(data.defId === SAUCER_ID && weapon.facing === 'turret'
        && weapon.defId === SAUCER_WEAPON_SLOTS[weapon.slotIndex])) return false;
    priorSlot = weapon.slotIndex;
  }
  return true;
}

function copyFields(source, fields) {
  const copy = {};
  for (const key of fields) if (source[key] !== undefined) copy[key] = source[key];
  return copy;
}

// Used at the start and commit of a render admission, including non-Adventure
// fits. Keep it on the same projection as the worker picture recipe. A turret
// slewing, firing or cooling down must not invalidate a prepared package.
// The spawn mark picks a decal only while no appearance record owns it (resolveShipDecal). A restore
// adds it to a pilot that has one, and the catalogue recipe that pilot matches does not carry it.
export function playerFlightFitKey(entity) {
  const data = entity?.data || {};
  return JSON.stringify([
    data.defId, entity?.factionId, entity?.team, entity?.radius, data.factionId, data.team,
    data.appearance ? null : data.kestrelPersonalMarkAtSpawn,
    data.appearance && copyFields(data.appearance, appearanceFields),
    data.fittings, Array.isArray(data.weapons)
      ? data.weapons.map(weapon => weapon && copyFields(weapon, weaponFields)) : [],
  ]);
}

function freezeRecipe(recipe) {
  const { data } = recipe;
  if (data.appearance) Object.freeze(data.appearance);
  Object.freeze(data.fittings);
  for (const weapon of data.weapons) Object.freeze(weapon);
  Object.freeze(data.weapons);
  Object.freeze(data);
  return Object.freeze(recipe);
}

export function createAdventurePlayerRecipe(entity, key) {
  const data = entity?.data;
  const slots = slotsByHull.get(data?.defId);
  if (!data || entity.alive === false || entity.type !== 'ship' || entity.isPlayer !== true
      || entity._noMesh || hasCustomSelectors(data) || !isAdventurePlayerRecipeKey(key)
      || !slots || !Array.isArray(data.fittings) || data.fittings.length !== slots.length
      || !Array.isArray(data.weapons) || data.weapons.length > slots.length) return null;
  const recipe = { key, type: 'ship', isPlayer: true, factionId: entity.factionId ?? null,
    team: entity.team, radius: entity.radius, data: {
      ...copyFields(data, dataFields), factionId: data.factionId ?? null,
      appearance: data.appearance == null ? null : copyFields(data.appearance, appearanceFields),
      fittings: data.fittings.slice(), weapons: data.weapons.map(weapon => weapon && copyFields(weapon, weaponFields)),
    } };
  return validRecipe(recipe) ? freezeRecipe(recipe) : null;
}

export function matchesAdventurePlayerRecipe(entity, recipe) {
  const actual = entity?.data;
  const expected = recipe?.data;
  if (!actual || !expected || entity.alive === false || entity.type !== 'ship' || entity.isPlayer !== true
      || entity._noMesh || hasCustomSelectors(actual) || !isAdventurePlayerRecipeKey(recipe.key)
      || (entity.factionId ?? null) !== recipe.factionId || entity.team !== recipe.team || entity.radius !== recipe.radius
      || actual.defId !== expected.defId || (actual.factionId ?? null) !== expected.factionId || actual.team !== expected.team
      || actual.lootTableId !== expected.lootTableId || actual.kestrelPersonalMarkAtSpawn !== expected.kestrelPersonalMarkAtSpawn
      || (expected.appearance === null ? actual.appearance != null
        : !actual.appearance || !matchesFields(actual.appearance, expected.appearance, appearanceFields))
      || actual.fittings?.length !== expected.fittings.length || actual.weapons?.length !== expected.weapons.length) return false;
  for (let i = 0; i < expected.fittings.length; i++) if (actual.fittings[i] !== expected.fittings[i]) return false;
  for (let i = 0; i < expected.weapons.length; i++) {
    if (!actual.weapons[i] || !matchesFields(actual.weapons[i], expected.weapons[i], weaponFields)) return false;
  }
  return true;
}

export function readAdventurePlayerRecipe(payload) {
  if (!validRecipe(payload) || !Object.keys(payload).every(key => recipeFields.includes(key))
      || !Object.keys(payload.data).every(key => dataFields.includes(key))) return null;
  return createAdventurePlayerRecipe(payload, payload.key);
}
