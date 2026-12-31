import { COMBAT_DRAW_PLAYER_RECIPE_CAPACITY, COMBAT_DRAW_ROW as ROW } from './combatDrawPacket.js';
import { combatCargoRecipe, combatCargoRecipeForEntity, payloadCommodityId, FIRST_COMBAT_CARGO_KEY } from './combatCargoRecipes.js';
import { adventureRockRecipe, adventureRockRecipeForEntity, FIRST_ADVENTURE_ROCK_KEY } from './adventureRockRecipes.js';
import { adventureGateRecipe, adventureGateRecipeForEntity, FIRST_ADVENTURE_GATE_KEY } from './adventureGateRecipes.js';
import { createAdventureTrafficRecipes, FIRST_ADVENTURE_TRAFFIC_KEY } from './adventureTrafficRecipes.js';
import { adventureStationRecipe, adventureStationRecipeForEntity, FIRST_ADVENTURE_STATION_KEY } from './adventureStationRecipes.js';
import { adventureSpectrumRecipe, adventureSpectrumRecipeForEntity, FIRST_ADVENTURE_SPECTRUM_KEY } from './adventureSpectrumRecipes.js';
import {
  createAdventurePlayerRecipe, FIRST_ADVENTURE_PLAYER_RECIPE_KEY, isAdventurePlayerRecipeKey, matchesAdventurePlayerRecipe,
} from './adventurePlayerPictureRecipe.js';
import { NEW_GAME } from '../data/newGameDefaults.js';
import { defaultShipAppearance, resolveShipDecal } from '../core/shipAppearance.js';
import { readPlayerVisualRevision } from '../core/playerVisualRevision.js';
import { applyRockSubstance, authoredRockPlaceId, ROCK_BODIES, ROCK_SUBSTANCES } from '../data/rockSubstances.js';
import { environmentSurfaceData } from '../data/environmentMaterials.js';
import { foundryPlateShape } from '../data/foundryPlate.js';
import { ARENA_BOSS_IDS, arenaBossIdentityFor } from '../data/arenaBossIdentities.js';
import { COMBAT_LAB_STARTER_PACKAGES } from '../data/combatLabSetups.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { CAPITAL_BOSS_ENCOUNTERS } from '../data/encounters/capital-boss.js';
import { SHIPS } from '../data/ships.js';
import { offerDraft } from '../data/survivalDraft.js';
import { swarmCharacterFor, swarmCharacterStamp } from '../data/swarmCharacter.js';
import { bossPackagesFor, SWARM_BOSS_ROTATION, SWARM_ROSTER, SWARM_RULESET } from '../data/swarmMode.js';
import { WEAPONS } from '../data/weapons.js';
import { fitSwarmWeapons, makeEnemySpawnSpec } from '../systems/enemySpawnSpec.js';
import { ARENA_ROOM_OWNER, planFoundryFurniture } from '../data/foundryArenaPlan.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../systems/shipSpec.js';
import { isWeaponDrawKey } from '../data/vfxProfiles.js';
import { promotedFieldRockSourceLife } from '../world/fieldRockIdentity.js';
import { finite } from '../core/math.js';
import { lookOf } from '../core/bagFacts.js';

export const REPRESENTATIVE_COMBAT_SCOPE = 2;
const FIRST_ACTOR_KEY = 1_000_000_000;
const FIRST_SWARM_PLAYER_KEY = FIRST_ACTOR_KEY + 1024;
const SWARM_PLAYER_KEYS_PER_HULL = 1024;
// A separate range keeps every prior actor recipe's wire key stable.
const FIRST_FOUNDRY_PLATE_KEY = 1_099_999_000;
const NO_INTERP = 1;
const BOOSTING = 2;
const DOCKED = 4;
const FORCE_RENDER = 8;
const NEVER_CULL = 16;
const OPENING_LESSON = 32;
const COMMANDER = 64;
const TERRAIN_ANCHOR = 128;
const TETHER_PAYLOAD = 256;
const CHAMPION = 512;
const HAND_BACK = 1024;
const TETHERABLE = 2048;
const NOT_TETHERABLE = 4096;
const ROCK_CHUNK = 8192;
const ROCK_FRAGMENT = 16384;
const ROCK_FRACTURED = 32768;
// Low 16 bits are flags. The remaining bits in the Float64 carry rock source life or ship dressing.
const FLAG_DETAIL_RADIX = 65536;
const bossDressings = [undefined,
  ...ARENA_BOSS_IDS.flatMap((law) => {
    const { dressing: kind } = arenaBossIdentityFor(law);
    return kind ? [Object.freeze({ kind, law })] : [];
  }),
  ...ENEMY_TYPES.flatMap(({ bossDressing }) => bossDressing ? [Object.freeze({ ...bossDressing })] : []),
  // FX-BOSS-HULL-ROUTE: appended after every existing entry so prior codes keep their numbers;
  // a capital score's own dressing kind crosses the worker like any other boss dressing.
  ...Object.values(CAPITAL_BOSS_ENCOUNTERS).flatMap(({ dressing }) =>
    typeof dressing === 'string' ? [Object.freeze({ kind: dressing })] : []),
];
const bossDressingCodes = new Map(bossDressings.slice(1).map(({ kind }, index) => [kind, index + 1]));
const recipes = [];
const rockRecipes = new Map();
const swarmHostileRecipes = new Map();
const APPEARANCE_FIELDS = ['version', 'hullColor', 'accentColor', 'finish', 'wear', 'decalId', 'variantId'];
const WEAPON_FIELDS = ['id', 'defId', 'slotIndex', 'facing', 'size'];
const PLATE_SHAPE_FIELDS = ['referenceRadius', 'halfWidth', 'halfDepth', 'halfHeight'];
const PLATE_SOLID_PREFIX = 'survival-room-w';
// Static plates have no owner. This column carries the one-based room wave for
// these recipe keys only, preserving the existing actor row layout.
const PLATE_ROOM_WAVE = ROW.OWNER_ID;

function makeRecipe(spec, data, key) {
  return Object.freeze({
    key,
    type: spec.type,
    isPlayer: spec.isPlayer === true,
    factionId: spec.factionId ?? null,
    team: spec.team,
    radius: spec.radius,
    data: Object.freeze(data),
  });
}

function addRecipe(spec, data, key) {
  if (key !== undefined) return makeRecipe(spec, data, key);
  const recipe = makeRecipe(spec, data, FIRST_ACTOR_KEY + recipes.length);
  recipes.push(recipe);
  return recipe;
}

const foundryPlateRecipes = new Map();
const foundryPlateRecipesByKey = new Map();
const foundryInterior = planFoundryFurniture();
// FOUNDRY-HALL-1: the level's walls and machines are collision-only bodies (`_noMesh`); the
// Foundry set draws them, so only the round's own bank plates carry a recipe.
for (const toy of foundryInterior) {
  if (toy.kind !== 'plate' || !toy.id?.startsWith('foundry_plate_')) continue;
  const ordinal = Number(toy.id.slice(toy.id.lastIndexOf('_') + 1));
  const key = FIRST_FOUNDRY_PLATE_KEY + ordinal;
  const { radius, referenceRadius, halfWidth, halfDepth, halfHeight } = foundryPlateShape(toy);
  const recipe = makeRecipe({ type: 'station', radius }, {
    roomOwner: ARENA_ROOM_OWNER,
    roomToyId: toy.id,
    roomKind: 'plate',
    roomDynamic: false,
    dockable: false,
    foundryPlate: Object.freeze({ referenceRadius, halfWidth, halfDepth, halfHeight }),
    ...(toy.nocturne ? { nocturne: toy.nocturne } : {}),
    propRole: null,
    surfaceMaterial: toy.material,
  }, key);
  foundryPlateRecipes.set(toy.id, recipe);
  foundryPlateRecipesByKey.set(key, recipe);
}

function shipRecipe(spec, extra = {}, key) {
  const { defId, factionId, team, appearance, kestrelPersonalMarkAtSpawn, fittings, weapons, silhouette, lootTableId } = spec.data;
  return addRecipe(spec, {
    defId, kestrelPersonalMarkAtSpawn,
    appearance: appearance ? Object.freeze({ ...appearance }) : null,
    fittings: Object.freeze(fittings.slice()),
    weapons: Object.freeze(weapons.map(({ id, defId, slotIndex, facing, size }) =>
      Object.freeze({ id, defId, slotIndex, facing, size }))),
    silhouette, lootTableId, factionId, team, ...extra,
  }, key);
}

const adventureTraffic = createAdventureTrafficRecipes(shipRecipe, shipMatches);

const kestrelRecipes = [false, true].map((bare) => shipRecipe(makeShipEntitySpec('ship_kestrel', {
  factionId: 'faction_free',
  isPlayer: true,
  appearance: defaultShipAppearance('ship_kestrel'),
  fittings: fittingsFromDefaultModules('ship_kestrel', bare ? [] : NEW_GAME.fittedModules),
  legacyWeaponFallback: !bare,
})));
/** Canonical render exemplar also used by the existing Swarm root prewarm. */
export function makeSwarmStockVisualSpec(enemyId) {
  const spec = makeEnemySpawnSpec(enemyId, 1, { x: 0, z: 0 });
  fitSwarmWeapons(spec, enemyId);
  const character = swarmCharacterFor(enemyId);
  if (character) {
    spec.radius = character.radius;
    spec.data.swarmCharacter = swarmCharacterStamp(character);
  }
  spec.data.runCohort = 'survival';
  return spec;
}

function addStockHostileRecipe(enemyId) {
  const spec = makeSwarmStockVisualSpec(enemyId);
  const { detonator, fieldAnchor, physicalClass, runCohort, shipClass, swarmCharacter, telegraph, visualTier } = spec.data;
  const recipe = shipRecipe(spec, {
    runCohort, shipClass, visualTier, physicalClass,
    swarmCharacter: Object.freeze(swarmCharacter),
    ...(detonator ? { detonator: Object.freeze({ ...detonator }) } : {}),
    ...(fieldAnchor ? { fieldAnchor: Object.freeze({ ...fieldAnchor }) } : {}),
    ...(telegraph ? { telegraph: Object.freeze({ ...telegraph }) } : {}),
  });
  swarmHostileRecipes.set(enemyId, recipe);
}

addStockHostileRecipe('wasp_swarmer');

const spawnMaterialBySubstance = {
  silicate: 'rock', slag: 'rock', metallic_ore: 'metal', reef_metal: 'metal',
  cooked_rock: 'volatile', ice: 'cryo',
};
for (const { id, substance, radius } of ROCK_BODIES) {
  if (!spawnMaterialBySubstance[substance]) continue;
  // The surface family the sim stamps on this substance (slag is calcite), so stock matches.
  const material = ROCK_SUBSTANCES[substance].envMaterial;
  const placeId = `place_${id}`;
  const data = environmentSurfaceData(material, {
    typeId: material === 'metal' ? 'ast_metallic' : 'ast_common_rock',
    placeId, authoredGeologySkin: true, swarmArenaDebris: true, size: radius,
  });
  applyRockSubstance(data, substance);
  // The body family is immutable. The actual stamped radius and tier ride per life.
  delete data.size;
  delete data.tier;
  delete data.scaleCue;
  Object.freeze(data.materialCondition);
  rockRecipes.set(placeId, addRecipe({ type: 'asteroid' }, data));
}

export function foundryGeologyRecipes() {
  return rockRecipes.values();
}

// Keep the existing Wasp and geology wire keys stable.
for (const enemyId of new Set([
  ...SWARM_ROSTER.map((entry) => entry.enemyId),
  ...SWARM_BOSS_ROTATION.flatMap((boss) => bossPackagesFor(boss).map((entry) => entry.enemyId)),
])) {
  if (!swarmHostileRecipes.has(enemyId)) addStockHostileRecipe(enemyId);
}

function stockSwarmPlayerRecipe(hullId, fittings, key) {
  return shipRecipe(makeShipEntitySpec(hullId, {
    factionId: 'faction_free', isPlayer: true, appearance: defaultShipAppearance(hullId),
    fittings, legacyWeaponFallback: false,
  }), undefined, key);
}

// Append these after the existing actor keys. A catalog starter is a separate
// exact fit from the bare hull and the single-gun Wave 0 draft.
const combatLabStarterRecipes = COMBAT_LAB_STARTER_PACKAGES.map(({ hullId, loadout }) => {
  const fittings = [];
  for (const { slotIndex, defId } of loadout) fittings[slotIndex] = defId;
  return stockSwarmPlayerRecipe(hullId, fittings);
});

const shipIndexById = new Map(SHIPS.map((ship, index) => [ship.id, index]));
const openingWeaponIds = new Set(WEAPONS.filter((weapon) =>
  weapon.slotType === 'weapon' && weapon.tier <= 1 && weapon.id.startsWith('wpn_')).map((weapon) => weapon.id));
const swarmPlayerRecipesByHull = new Map();

function swarmPlayerRecipes(hullIndex) {
  const cached = swarmPlayerRecipesByHull.get(hullIndex);
  if (cached) return cached;
  const hullId = SHIPS[hullIndex].id;
  const baseKey = FIRST_SWARM_PLAYER_KEY + hullIndex * SWARM_PLAYER_KEYS_PER_HULL;
  const entries = [stockSwarmPlayerRecipe(hullId, [], baseKey)];
  // The public door takes the first Wave 0 offer for each eligible opening gun.
  const draft = offerDraft({ seed: 1, wave: 0, hullId, fittings: [], ruleset: SWARM_RULESET, count: 1000 });
  const seen = new Set();
  for (const { defId, slotIndex } of draft.offers) {
    if (!openingWeaponIds.has(defId) || !Number.isInteger(slotIndex) || seen.has(defId)) continue;
    seen.add(defId);
    const fittings = [];
    fittings[slotIndex] = defId;
    entries.push(stockSwarmPlayerRecipe(hullId, fittings, baseKey + entries.length));
  }
  swarmPlayerRecipesByHull.set(hullIndex, entries);
  return entries;
}

export function representativeCombatActorRecipe(key) {
  if (key >= FIRST_ADVENTURE_SPECTRUM_KEY) return adventureSpectrumRecipe(key);
  if (key >= FIRST_ADVENTURE_STATION_KEY) return adventureStationRecipe(key);
  if (key >= FIRST_ADVENTURE_TRAFFIC_KEY) return adventureTraffic.forKey(key);
  if (key >= FIRST_ADVENTURE_GATE_KEY) return adventureGateRecipe(key);
  if (key >= FIRST_ADVENTURE_ROCK_KEY) return adventureRockRecipe(key);
  if (key >= FIRST_COMBAT_CARGO_KEY) return combatCargoRecipe(key);
  if (key >= FIRST_FOUNDRY_PLATE_KEY) return foundryPlateRecipesByKey.get(key);
  if (key < FIRST_SWARM_PLAYER_KEY) return recipes[key - FIRST_ACTOR_KEY];
  const index = key - FIRST_SWARM_PLAYER_KEY;
  const hullIndex = Math.floor(index / SWARM_PLAYER_KEYS_PER_HULL);
  if (!SHIPS[hullIndex]) return undefined;
  return swarmPlayerRecipes(hullIndex)[index % SWARM_PLAYER_KEYS_PER_HULL];
}

function fieldsMatch(actual, expected, fields) {
  if (!actual) return false;
  for (const field of fields) {
    if (actual[field] !== expected[field]) return false;
  }
  return true;
}

function plateRoomWave(data) {
  const id = data.roomSolidId;
  if (typeof id !== 'string' || !id.startsWith(PLATE_SOLID_PREFIX)) return null;
  const suffixStart = id.indexOf('-', PLATE_SOLID_PREFIX.length);
  if (suffixStart < 0 || id.slice(suffixStart + 1) !== data.roomToyId) return null;
  const digits = id.slice(PLATE_SOLID_PREFIX.length, suffixStart);
  const wave = Number(digits);
  return Number.isSafeInteger(wave) && wave >= 0 && wave < Number.MAX_SAFE_INTEGER && String(wave) === digits ? wave : null;
}

function foundryPlateRecipeForEntity(entity) {
  const { data } = entity;
  const recipe = foundryPlateRecipes.get(data.roomToyId);
  if (!recipe || entity._noMesh === true || entity.collides !== true || entity.ownerId != null || entity.radius !== recipe.radius
      || data.roomOwner !== recipe.data.roomOwner || data.roomDynamic !== false
      || data.surfaceMaterial !== recipe.data.surfaceMaterial || data.propRole !== recipe.data.propRole
      || data.packagedPropFile || !fieldsMatch(data.foundryPlate, recipe.data.foundryPlate, PLATE_SHAPE_FIELDS)
      || plateRoomWave(data) === null) return undefined;
  const { nocturne } = recipe.data;
  if (data.nocturne !== nocturne) {
    const actual = data.nocturne;
    if (!nocturne || actual?.profile !== nocturne.profile || actual.medium !== nocturne.medium
        || actual.lights?.length !== 1) return undefined;
    const [light] = actual.lights;
    const [expected] = nocturne.lights;
    if (!fieldsMatch(light, expected, ['id', 'profile', 'intensity', 'range', 'priority'])
        || !fittingsMatch(light.offset, expected.offset)) return undefined;
  }
  return recipe;
}

function fittingsMatch(actual, expected) {
  if (actual?.length !== expected.length) return false;
  for (let index = 0; index < expected.length; index++) {
    if (actual[index] !== expected[index]) return false;
  }
  return true;
}

function weaponsMatch(actual, expected) {
  if (actual?.length !== expected.length) return false;
  for (let index = 0; index < expected.length; index++) {
    if (!fieldsMatch(actual[index], expected[index], WEAPON_FIELDS)) return false;
  }
  return true;
}

function shipMatches(entity, recipe) {
  const { data } = entity;
  const expected = recipe.data;
  return entity.factionId === recipe.factionId && entity.team === recipe.team && data.defId === expected.defId
    && data.factionId === expected.factionId && data.team === expected.team
    && data.silhouette === expected.silhouette && data.lootTableId === expected.lootTableId
    && (expected.appearance ? fieldsMatch(data.appearance, expected.appearance, APPEARANCE_FIELDS) : data.appearance == null)
    && resolveShipDecal(entity) === resolveShipDecal(recipe)
    && fittingsMatch(data.fittings, expected.fittings)
    && weaponsMatch(data.weapons, expected.weapons);
}

function bossDressingCode(dressing) {
  const code = bossDressingCodes.get(dressing.kind);
  return code && bossDressings[code].law === dressing.law ? code : 0;
}

/** Select only authored recipes this scope can reconstruct from its own rows. */
export function representativeCombatRecipeForEntity(entity) {
  const data = entity?.data;
  if (!data || entity.alive === false || data.assetRef || data.authoredAssetId || data.variantKit) return undefined;
  if (entity.type === 'ship') {
    if (entity.isPlayer === true) {
      const kestrel = data.defId === 'ship_kestrel' && kestrelRecipes.find((recipe) => shipMatches(entity, recipe));
      if (kestrel) return kestrel;
      const hullIndex = shipIndexById.get(data.defId);
      if (hullIndex !== undefined) {
        const opening = swarmPlayerRecipes(hullIndex).find((recipe) => shipMatches(entity, recipe));
        if (opening) return opening;
        return combatLabStarterRecipes.find((recipe) => shipMatches(entity, recipe));
      }
      return undefined;
    }
    if (data.pl61Stowaway === true) return swarmHostileRecipes.get('wasp_swarmer');
    const hostile = data.runCohort === 'survival' ? swarmHostileRecipes.get(data.lootTableId) : undefined;
    if (hostile && !data.trafficRole && !data.hullDefId && !data.visualRadius && !data.spawnFallbackFor
        && (!data.bossDressing || bossDressingCode(data.bossDressing))) {
      // The roster ID selects the stock hull even when combat changes its loadout.
      // Player ships above still require an exact fitting match.
      return hostile;
    }
    return adventureTraffic.forEntity(entity);
  }
  if (entity.type === 'asteroid' && data.swarmArenaDebris === true && data.authoredGeologySkin === true) {
    const recipe = rockRecipes.get(data.placeId);
    const expected = recipe?.data;
    const birthRadius = data.placeTargetRadius;
    // Sunlight changes the ice body's live radius without changing its authored asset.
    const sameSize = birthRadius === entity.radius;
    const sublimatingIce = data.substance === 'ice' && data.sublimatesPerS === ROCK_SUBSTANCES.ice.sublimatesPerS
      && Number.isFinite(birthRadius) && Number.isFinite(entity.radius) && entity.radius > 0
      && entity.radius < birthRadius && data.placeId === authoredRockPlaceId('ice', birthRadius);
    if (expected && expected.typeId === data.typeId && expected.substance === data.substance
      && expected.tint === data.tint && expected.material === data.material
      && data.size === birthRadius && (sameSize || sublimatingIce)) return recipe;
  }
  if (entity.type === 'asteroid') return adventureRockRecipeForEntity(entity);
  if (entity.type === 'station') {
    if (data.roomKind === 'plate') return foundryPlateRecipeForEntity(entity);
    return data.isGate === true ? adventureGateRecipeForEntity(entity) : adventureStationRecipeForEntity(entity);
  }
  if (entity.type === 'fx') return adventureSpectrumRecipeForEntity(entity);
  return combatCargoRecipeForEntity(entity);
}

// These types are asked for their recipe every publish, and the slow answer probes
// absent fields. The bag look proves the watched fields unchanged instead; bodies
// read deep (ward and orchard records) are never remembered. A salvage pool's
// contents matter only through the commodity it answers for, kept below.
const REMEMBERED_TYPES = new Set(['asteroid', 'payload', 'container', 'fx']);

// The pool object itself is watched by identity; its contents can only move
// the recipe through this answer, so it is recomputed on every ask.
function poolCommodity(data) {
  const pool = data?.salvagePool;
  return pool !== null && typeof pool === 'object' ? payloadCommodityId(data) : null;
}

function recipeFieldsKept(recipe, entity) {
  const body = entity.physicsBody;
  return recipe.alive === entity.alive && recipe.noMesh === entity._noMesh
    && recipe.factionId === entity.factionId && recipe.radius === entity.radius
    && recipe.homeSectorId === entity.homeSectorId && recipe.collides === entity.collides
    && recipe.team === entity.team && recipe.placeTargetRadius === entity.placeTargetRadius
    && recipe.dressingResident === entity.dressingResident
    && recipe.dynamic === body?.dynamic && recipe.material === body?.material
    && recipe.commodity === poolCommodity(entity.data);
}

export function rememberedCombatRecipe(entity) {
  if (!REMEMBERED_TYPES.has(entity?.type)) return representativeCombatRecipeForEntity(entity);
  const look = lookOf(entity);
  if (!look) return representativeCombatRecipeForEntity(entity);
  if (look.recipe !== null && recipeFieldsKept(look.recipe, entity)) return look.recipe.value;
  const recipe = representativeCombatRecipeForEntity(entity);
  const data = entity.data;
  if (data.lanternWardRole !== undefined || data.lanternWardId !== undefined
      || data.orchardKind !== undefined) return recipe;
  const body = entity.physicsBody;
  look.recipe = {
    alive: entity.alive, noMesh: entity._noMesh, factionId: entity.factionId,
    radius: entity.radius, homeSectorId: entity.homeSectorId, collides: entity.collides,
    team: entity.team, placeTargetRadius: entity.placeTargetRadius,
    dressingResident: entity.dressingResident, dynamic: body?.dynamic, material: body?.material,
    commodity: poolCommodity(data), value: recipe,
  };
  return recipe;
}

const rowsFor = (state) => state.entityIndex?.ready
  ? [state.entityIndex.ships, state.entityIndex.asteroids, state.entityIndex.payloads, state.entityIndex.containers,
    state.entityIndex.stations, state.entityIndex.fx]
  : [state.entityList];
const representativeType = (type) => type === 'ship' || type === 'asteroid' || type === 'container'
  || type === 'payload' || type === 'station' || type === 'fx';
const bit = (condition, flag) => condition === true ? flag : 0;
const PROXY_BOSS = Object.freeze({ kind: 'proxy' });
const COMMANDER_BOSS = Object.freeze({ kind: 'commander' });

function encodeFlags(entity) {
  const { flags, data } = entity;
  const flagsWord = bit(flags?.noInterp, NO_INTERP) | bit(flags?.boosting, BOOSTING) | bit(flags?.docked, DOCKED)
    | bit(flags?.forceRender, FORCE_RENDER) | bit(flags?.neverCull, NEVER_CULL)
    | bit(data.openingLesson, OPENING_LESSON) | bit(data.boss?.kind === 'commander', COMMANDER)
    | bit(data.terrainAnchor, TERRAIN_ANCHOR) | bit(data.tetherPayload, TETHER_PAYLOAD)
    | bit(data.boss != null, CHAMPION)
    | bit(data.masslineTetherable, TETHERABLE) | bit(data.masslineTetherable === false, NOT_TETHERABLE)
    | bit(data.isChunk, ROCK_CHUNK) | bit(data.materialFragment, ROCK_FRAGMENT) | bit(data.fractured, ROCK_FRACTURED);
  const detail = entity.type === 'asteroid' ? promotedFieldRockSourceLife(entity)
    : entity.type === 'ship' && data.bossDressing ? bossDressingCode(data.bossDressing) : 0;
  return flagsWord + detail * FLAG_DETAIL_RADIX;
}

/** Append a complete representative roster after existing packet rows. */
export function createRepresentativeCombatActorWriter() {
  const lives = new WeakMap();
  const staged = [];
  const encodeRecipe = new TextEncoder();
  let nextPlayerRecipeKey = FIRST_ADVENTURE_PLAYER_RECIPE_KEY;
  let playerVisual = null;
  let stagedPlayerRecipe = null;
  let fillGeneration = 0;
  let publishedGeneration = 0;

  function playerRecipeFor(entity, generation) {
    const recipe = createAdventurePlayerRecipe(entity, nextPlayerRecipeKey);
    if (!recipe) return playerVisual = null;
    const playerRecipeBytes = encodeRecipe.encode(JSON.stringify(recipe));
    if (playerRecipeBytes.length > COMBAT_DRAW_PLAYER_RECIPE_CAPACITY) return playerVisual = null;
    nextPlayerRecipeKey++;
    return playerVisual = { entity, generation, recipe, playerRecipeKey: recipe.key, playerRecipeBytes };
  }

  function recordBirth(state, entity) {
    if (!representativeType(entity?.type) || (entity.type === 'fx' && entity.data?.persistenceOwner !== 'spectrum')) return;
    const generation = entity.occupantGeneration;
    const existing = lives.get(entity);
    if (existing && existing.generation === generation) return;
    lives.set(entity, { generation, birthTick: state.tick, key: 0, revision: 0, handedBack: false, coveredVisualRevision: 0 });
  }

  function begin() {
    staged.length = 0;
    stagedPlayerRecipe = null;
    fillGeneration++;
  }

  // The live roster already owns the pose, generation and health. Only the
  // standalone picture adapter has to supply those columns itself.
  function writeActor(state, entity, rows, at, R) {
    if (!representativeType(entity.type) || entity.alive === false) return false;
    const generation = entity.occupantGeneration;
    let life = lives.get(entity);
    if (life?.generation !== generation) life = undefined;
    if (entity.type === 'fx' && !life && entity.data?.persistenceOwner !== 'spectrum') return false;
    const adventurePlayer = state.run?.kind === 'adventure' && entity.id === state.playerId && entity.isPlayer === true;
    let recipe;
    if (adventurePlayer && playerVisual?.entity === entity && playerVisual.generation === generation
        && matchesAdventurePlayerRecipe(entity, playerVisual.recipe)) {
      stagedPlayerRecipe = playerVisual;
      recipe = playerVisual.recipe;
    } else {
      recipe = rememberedCombatRecipe(entity);
      if (adventurePlayer && !recipe) {
        stagedPlayerRecipe = playerRecipeFor(entity, generation);
        recipe = stagedPlayerRecipe?.recipe;
      } else if (adventurePlayer) playerVisual = null;
    }
    if (!recipe && !life?.key) return false;
    if (!life) {
      recordBirth(state, entity);
      life = lives.get(entity);
    }
    const key = recipe?.key ?? life.key;
    const handedBack = !recipe;
    const dynamicPlayer = isAdventurePlayerRecipeKey(key);
    const sourceVisualRevision = dynamicPlayer ? readPlayerVisualRevision(entity) : 0;
    const handbackVisualRevision = handedBack && dynamicPlayer
      ? Math.max(sourceVisualRevision, life.coveredVisualRevision + 1) : null;
    if (!handedBack) life.stagedCoverage = fillGeneration;
    const changed = Boolean(life.key) && (life.key !== key || life.handedBack !== handedBack);
    const revision = life.revision + Number(changed);
    const coveredVisualRevision = handedBack ? life.coveredVisualRevision : sourceVisualRevision;
    if (!life.key || changed || coveredVisualRevision !== life.coveredVisualRevision) {
      staged.push({ life, key, handedBack, revision, coveredVisualRevision });
    }
    rows[at + R.BIRTH_TICK] = life.birthTick;
    rows[at + R.VISUAL_KEY] = key;
    rows[at + R.APPEARANCE_REVISION] = revision;
    rows[at + R.FLAGS] = handedBack ? HAND_BACK : encodeFlags(entity);
    rows[at + R.RADIUS] = entity.radius;
    rows[at + R.TEAM] = entity.team ?? 0;
    rows[at + R.OWNER_ID] = Number.isSafeInteger(entity.ownerId) && entity.ownerId > 0 ? entity.ownerId : 0;
    // A dynamic player handback draws no owner. The structural source
    // proves its exact replacement with its own visual revision.
    if (handbackVisualRevision !== null) rows[at + R.OWNER_ID] = handbackVisualRevision;
    if (recipe?.data.roomKind === 'plate') rows[at + R.OWNER_ID] = plateRoomWave(entity.data) + 1;
    return true;
  }

  function append(state, { rows, capacity }, rowStart = 0) {
    begin();
    if (!Number.isSafeInteger(rowStart) || rowStart < 0 || rowStart > capacity) return 1;
    let count = 0;
    for (const entities of rowsFor(state)) {
      for (const entity of entities ?? []) {
        if (!representativeType(entity?.type)) continue;
        if (entity.alive === false || state.entities?.get(entity.id) !== entity) continue;
        const at = (rowStart + count) * ROW.STRIDE;
        if (!writeActor(state, entity, rows, at, ROW)) continue;
        if (rowStart + count === capacity) return count + 1;
        count++;
        rows[at + ROW.ID] = entity.id;
        rows[at + ROW.BIRTH_GENERATION] = entity.occupantGeneration;
        rows[at + ROW.X] = entity.pos.x;
        rows[at + ROW.Y] = finite(entity.pos.y);
        rows[at + ROW.Z] = entity.pos.z;
        rows[at + ROW.ROT] = finite(entity.rot);
        rows[at + ROW.BANK] = finite(entity.bank);
        rows[at + ROW.PITCH] = finite(entity.pitch);
        rows[at + ROW.VX] = entity.vel.x;
        rows[at + ROW.VY] = finite(entity.vel.y);
        rows[at + ROW.VZ] = entity.vel.z;
        rows[at + ROW.ANGULAR_VELOCITY] = finite(entity.angVel);
        rows[at + ROW.ATTACHMENT_START] = 0;
        rows[at + ROW.ATTACHMENT_COUNT] = 0;
        rows[at + ROW.HULL] = finite(entity.hull);
        rows[at + ROW.HULL_MAX] = finite(entity.hullMax);
        rows[at + ROW.SHIELD] = finite(entity.shield);
        rows[at + ROW.SHIELD_MAX] = finite(entity.shieldMax);
      }
    }
    return count;
  }

  append.begin = begin;
  append.writeActor = writeActor;
  append.recordBirth = recordBirth;
  append.playerRecipe = () => stagedPlayerRecipe;
  // A partial or invalid fill cannot establish packet ownership or hand it back.
  append.confirmPublication = () => {
    for (const { life, key, handedBack, revision, coveredVisualRevision } of staged) {
      life.key = key;
      life.handedBack = handedBack;
      life.revision = revision;
      life.coveredVisualRevision = coveredVisualRevision;
    }
    staged.length = 0;
    publishedGeneration = fillGeneration;
  };
  append.coversPose = (entity) => {
    const life = lives.get(entity);
    return publishedGeneration > 0 && entity.alive !== false
      && life?.generation === entity.occupantGeneration && life?.stagedCoverage === publishedGeneration;
  };
  return append;
}

// Each actor keeps a short pose record so it can be read at the sim moment the picture is on
// (the snapshot fence's presented time, or the lead time for the player's own ship), not only
// between its two newest commits.
const POSE_SAMPLES = 32;
const POSE = 7; // t, x, y, z, rot, bank, pitch
const POSE_COAST_MAX_S = 1 / 60;

function createEntity() {
  return {
    alive: true, flags: {}, data: {}, rosterSlot: -1,
    pos: {}, prevPos: {}, latestPos: {}, vel: {},
    rot: 0, prevRot: 0, latestRot: 0,
    bank: 0, prevBank: 0, latestBank: 0,
    pitch: 0, prevPitch: 0, latestPitch: 0,
    poseSamples: new Float64Array(POSE_SAMPLES * POSE), poseStart: 0, poseCount: 0,
  };
}

function recordPose(e, time, interpolate) {
  if (!Number.isFinite(time)) return;
  const samples = e.poseSamples;
  if (!interpolate) e.poseStart = e.poseCount = 0;
  let slot;
  if (e.poseCount > 0 && samples[((e.poseStart + e.poseCount - 1) % POSE_SAMPLES) * POSE] >= time) {
    slot = (e.poseStart + e.poseCount - 1) % POSE_SAMPLES;
    time = samples[slot * POSE];
  } else {
    if (e.poseCount === POSE_SAMPLES) {
      e.poseStart = (e.poseStart + 1) % POSE_SAMPLES;
      e.poseCount--;
    }
    slot = (e.poseStart + e.poseCount++) % POSE_SAMPLES;
  }
  const o = slot * POSE;
  samples[o] = time;
  samples[o + 1] = e.latestPos.x;
  samples[o + 2] = e.latestPos.y;
  samples[o + 3] = e.latestPos.z;
  samples[o + 4] = e.latestRot;
  samples[o + 5] = e.latestBank;
  samples[o + 6] = e.latestPitch;
}

function presentPoseAt(e, timeS) {
  const samples = e.poseSamples;
  if (e.poseCount === 0) return;
  const newest = ((e.poseStart + e.poseCount - 1) % POSE_SAMPLES) * POSE;
  const { pos } = e;
  if (timeS >= samples[newest]) {
    const coast = e.poseCount > 1 ? Math.min(POSE_COAST_MAX_S, timeS - samples[newest]) : 0;
    pos.x = samples[newest + 1] + coast * e.vel.x;
    pos.y = samples[newest + 2] + coast * e.vel.y;
    pos.z = samples[newest + 3] + coast * e.vel.z;
    e.rot = samples[newest + 4] + coast * e.angVel;
    e.bank = samples[newest + 5];
    e.pitch = samples[newest + 6];
    return;
  }
  let from = e.poseStart * POSE;
  let to = from;
  for (let index = e.poseCount - 2; index >= 0; index--) {
    const o = ((e.poseStart + index) % POSE_SAMPLES) * POSE;
    if (timeS < samples[o]) continue;
    from = o;
    to = ((e.poseStart + index + 1) % POSE_SAMPLES) * POSE;
    break;
  }
  const k = to === from ? 0 : (timeS - samples[from]) / (samples[to] - samples[from]);
  pos.x = samples[from + 1] + (samples[to + 1] - samples[from + 1]) * k;
  pos.y = samples[from + 2] + (samples[to + 2] - samples[from + 2]) * k;
  pos.z = samples[from + 3] + (samples[to + 3] - samples[from + 3]) * k;
  e.rot = samples[from + 4] + angleDelta(samples[from + 4], samples[to + 4]) * k;
  e.bank = samples[from + 5] + angleDelta(samples[from + 5], samples[to + 5]) * k;
  e.pitch = samples[from + 6] + angleDelta(samples[from + 6], samples[to + 6]) * k;
}

function updateGeometry(e, rows, at, interpolate, time, R) {
  const x = rows[at + R.X];
  const y = rows[at + R.Y];
  const z = rows[at + R.Z];
  const rot = rows[at + R.ROT];
  const bank = rows[at + R.BANK];
  const pitch = rows[at + R.PITCH];
  e.prevPos.x = interpolate ? e.latestPos.x : x;
  e.prevPos.y = interpolate ? e.latestPos.y : y;
  e.prevPos.z = interpolate ? e.latestPos.z : z;
  e.prevRot = interpolate ? e.latestRot : rot;
  e.prevBank = interpolate ? e.latestBank : bank;
  e.prevPitch = interpolate ? e.latestPitch : pitch;
  e.pos.x = e.latestPos.x = x;
  e.pos.y = e.latestPos.y = y;
  e.pos.z = e.latestPos.z = z;
  e.rot = e.latestRot = rot;
  e.bank = e.latestBank = bank;
  e.pitch = e.latestPitch = pitch;
  e.vel.x = rows[at + R.VX];
  e.vel.y = rows[at + R.VY];
  e.vel.z = rows[at + R.VZ];
  e.angVel = rows[at + R.ANGULAR_VELOCITY];
  recordPose(e, time, interpolate);
}

function updateAppearance(e, recipe, rows, at, R) {
  const changedRecipe = e.visualRecipe !== recipe;
  if (changedRecipe) e.data = { ...recipe.data };
  const flags = rows[at + R.FLAGS];
  e.flags.noInterp = Boolean(flags & NO_INTERP);
  e.flags.boosting = Boolean(flags & BOOSTING);
  e.flags.docked = Boolean(flags & DOCKED);
  e.flags.forceRender = Boolean(flags & FORCE_RENDER);
  e.flags.neverCull = Boolean(flags & NEVER_CULL);
  e.type = recipe.type;
  e.fieldRockSourceLife = recipe.type === 'asteroid' ? Math.floor(flags / FLAG_DETAIL_RADIX) : 0;
  e.isPlayer = recipe.isPlayer;
  e.factionId = recipe.factionId;
  e.homeSectorId = recipe.data.homeSectorId;
  e.visualRecipe = recipe;
  e.radius = rows[at + R.RADIUS];
  e.team = rows[at + R.TEAM];
  e.ownerId = rows[at + R.OWNER_ID] || null;
  e.hull = rows[at + R.HULL];
  e.hullMax = rows[at + R.HULL_MAX];
  e.shield = rows[at + R.SHIELD];
  e.shieldMax = rows[at + R.SHIELD_MAX];
  if (recipe.type === 'asteroid') {
    e.data.size = e.radius;
    if (recipe.data.authoredGeologySkin === true) e.data.placeTargetRadius = e.radius;
    e.data.openingLesson = Boolean(flags & OPENING_LESSON);
    e.data.terrainAnchor = Boolean(flags & TERRAIN_ANCHOR);
    e.data.tetherPayload = Boolean(flags & TETHER_PAYLOAD);
    e.data.masslineTetherable = flags & TETHERABLE ? true : flags & NOT_TETHERABLE ? false : undefined;
    e.data.isChunk = Boolean(flags & ROCK_CHUNK);
    e.data.materialFragment = Boolean(flags & ROCK_FRAGMENT);
    e.data.fractured = Boolean(flags & ROCK_FRACTURED);
  } else if (recipe.type === 'ship') {
    // The worker packs "this hull is a boss" in one bit; the render side needs presence only.
    e.data.boss = flags & CHAMPION ? (flags & COMMANDER ? COMMANDER_BOSS : PROXY_BOSS) : null;
    // A fitting belongs to this actor's life. Bind it when the facade first receives its recipe.
    if (changedRecipe && flags >= FLAG_DETAIL_RADIX) {
      e.data.bossDressing = bossDressings[Math.floor(flags / FLAG_DETAIL_RADIX)];
    }
  } else if (recipe.type === 'station') {
    e.collides = true;
    if (recipe.data.roomKind === 'plate') {
      e.ownerId = null;
      const wave = rows[at + R.OWNER_ID] - 1;
      if (e.data.roomWave !== wave) {
        e.data.roomWave = wave;
        e.data.roomSolidId = `${PLATE_SOLID_PREFIX}${wave}-${recipe.data.roomToyId}`;
      }
    }
  } else {
    if (recipe.type === 'fx') e.collides = true;
    if (recipe.data.packagedPropFile) e.data.packagedPropRadius = e.radius;
    e.data.masslineTetherable = flags & TETHERABLE ? true : flags & NOT_TETHERABLE ? false : undefined;
  }
}

function angleDelta(from, to) {
  const delta = to - from;
  // Most adjacent samples already take the short arc. Preserve wrap direction at the seam.
  if (delta >= -Math.PI && delta <= Math.PI) return delta;
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

/** A retained render-side roster of only the recipe subset owned by scope 2. */
export function createRepresentativeCombatActorView() {
  const entities = [];
  const poseEntities = [];
  const byId = new Map();
  const removals = new Map();
  let handbacks = new Map();
  let nextHandbacks = new Map();
  let epoch = 0;
  let sequence = 0;
  let coverageTick = 0;
  let sampledTime = NaN;
  let rosterRevision = 0;

  function clear() {
    rosterRevision++;
    entities.length = 0;
    poseEntities.length = 0;
    byId.clear();
    sampledTime = NaN;
    removals.clear();
    handbacks.clear();
    nextHandbacks.clear();
    epoch = sequence = coverageTick = 0;
  }

  function validateRows(frame, ranges) {
    if (frame?.scope !== REPRESENTATIVE_COMBAT_SCOPE) return false;
    const { rows } = frame;
    let hasPlayerRecipe = false;
    let actorStart = frame.rowCount;
    let projectileEnd = 0;
    // The codec checked lengths, identities and values. Validate the visual keys
    // before advancing the reader or mutating a retained actor.
    for (let i = 0; i < frame.rowCount; i++) {
      const at = i * ROW.STRIDE;
      const key = rows[at + ROW.VISUAL_KEY];
      const handedBack = (rows[at + ROW.FLAGS] & HAND_BACK) !== 0;
      if (isAdventurePlayerRecipeKey(key)) {
        if (actorStart === frame.rowCount) actorStart = i;
        if (rows[at + ROW.ID] !== frame.playerId) return false;
        if (handedBack) {
          const handbackVisualRevision = rows[at + ROW.OWNER_ID];
          if (!Number.isSafeInteger(handbackVisualRevision) || handbackVisualRevision < 1) return false;
        } else {
          if (frame.playerRecipe?.key !== key || rows[at + ROW.TEAM] !== frame.playerRecipe.team) return false;
          hasPlayerRecipe = true;
        }
        continue;
      }
      const recipe = representativeCombatActorRecipe(key);
      if (!recipe) {
        if (handedBack || !isWeaponDrawKey(key)) return false;
        projectileEnd = i + 1;
        continue;
      }
      if (actorStart === frame.rowCount) actorStart = i;
      if (recipe.data.roomKind === 'plate' && !handedBack
          && (rows[at + PLATE_ROOM_WAVE] < 1 || rows[at + ROW.RADIUS] !== recipe.radius)) return false;
    }
    if (hasPlayerRecipe !== !!frame.playerRecipe) return false;
    // Live packets write bolts first and actors second. Older interleaved packets can
    // have overlapping ranges and still use the same per-row recipe filters.
    if (ranges) {
      ranges.actorStart = actorStart;
      ranges.projectileEnd = projectileEnd;
    }
    return true;
  }

  function applyAccepted(frame, actorStart = 0) {
    if (frame.epoch < epoch || (frame.epoch === epoch
      && (frame.sequence <= sequence || frame.coverageTick < coverageTick))) return false;
    const { rows, layout: R = ROW } = frame;
    if (epoch !== frame.epoch) clear();
    poseEntities.length = 0;
    sampledTime = NaN;
    let count = 0, changed = false;
    const adjacent = sequence > 0 && coverageTick + 1 === frame.coverageTick;
    for (let i = actorStart; i < frame.rowCount; i++) {
      const at = i * R.STRIDE;
      const key = rows[at + R.VISUAL_KEY];
      if (!key) continue;
      const handedBack = (rows[at + R.FLAGS] & HAND_BACK) !== 0;
      const dynamic = isAdventurePlayerRecipeKey(key);
      const recipe = dynamic ? frame.playerRecipe : representativeCombatActorRecipe(key);
      if (!recipe && !(dynamic && handedBack)) continue;
      const id = rows[at + R.ID];
      const generation = rows[at + R.BIRTH_GENERATION];
      const birthTick = rows[at + R.BIRTH_TICK];
      const revision = rows[at + R.APPEARANCE_REVISION];
      if (handedBack) {
        const old = byId.get(id) ?? handbacks.get(id);
        const sameLife = old?.occupantGeneration === generation && old.birthTick === birthTick;
        // A held old visual and the façade both receive this commit. A marker
        // alone has pose authority but cannot introduce a visual or a new life.
        const actor = sameLife ? old : createEntity();
        actor.id = id;
        actor.occupantGeneration = generation;
        actor.birthTick = birthTick;
        actor.worldEpoch = frame.epoch;
        actor.canInterpolate = false;
        updateGeometry(actor, rows, at, false, frame.simTime, R);
        if (dynamic) {
          actor.handbackVisualRevision = rows[at + R.OWNER_ID];
          actor.ownerId = null;
        }
        nextHandbacks.set(id, actor);
        poseEntities.push(actor);
        continue;
      }
      const old = byId.get(id);
      const sameLife = old?.occupantGeneration === generation && old.birthTick === birthTick;
      const actor = sameLife ? old : createEntity();
      const interpolate = adjacent && sameLife && old.appearanceRevision === revision
        && old.visualRecipe === recipe && !(rows[at + R.FLAGS] & NO_INTERP);
      actor.id = id;
      actor.occupantGeneration = generation;
      actor.birthTick = birthTick;
      actor.worldEpoch = frame.epoch;
      actor.appearanceRevision = revision;
      actor.canInterpolate = interpolate;
      updateGeometry(actor, rows, at, interpolate, frame.simTime, R);
      updateAppearance(actor, recipe, rows, at, R);
      // Keep the dense order and byId intact on a pose-only publication.
      if (entities[count] !== actor) {
        entities[count] = actor;
        actor.rosterSlot = count;
        changed = true;
      }
      count++;
      poseEntities.push(actor);
    }
    if (changed || count !== entities.length) {
      rosterRevision++;
      entities.length = count;
      for (const old of byId.values()) {
        if (entities[old.rosterSlot] !== old && nextHandbacks.get(old.id) !== old) {
          removals.set(old.id, { generation: old.occupantGeneration, tick: frame.coverageTick });
        }
      }
      byId.clear();
      for (const actor of entities) byId.set(actor.id, actor);
    }
    while (removals.size > 512) removals.delete(removals.keys().next().value);
    [handbacks, nextHandbacks] = [nextHandbacks, handbacks];
    nextHandbacks.clear();
    epoch = frame.epoch;
    sequence = frame.sequence;
    coverageTick = frame.coverageTick;
    return true;
  }

  function presentSample(alpha, coast) {
    sampledTime = NaN;
    for (const e of entities) {
      if (!e.canInterpolate) continue;
      const { pos, prevPos, latestPos, vel } = e;
      pos.x = prevPos.x + (latestPos.x - prevPos.x) * alpha + coast * vel.x;
      pos.y = prevPos.y + (latestPos.y - prevPos.y) * alpha + coast * vel.y;
      pos.z = prevPos.z + (latestPos.z - prevPos.z) * alpha + coast * vel.z;
      e.rot = e.prevRot + angleDelta(e.prevRot, e.latestRot) * alpha + coast * e.angVel;
      e.bank = e.prevBank + angleDelta(e.prevBank, e.latestBank) * alpha;
      e.pitch = e.prevPitch + angleDelta(e.prevPitch, e.latestPitch) * alpha;
    }
  }

  function presentAt(timeS) {
    if (!Number.isFinite(timeS) || sampledTime === timeS) return;
    for (const e of entities) presentPoseAt(e, timeS);
    sampledTime = timeS;
  }

  return {
    entities, poseEntities, byId, validateRows, applyAccepted, presentSample, presentAt, clear,
    apply(frame) {
      return validateRows(frame) && applyAccepted(frame);
    },
    owns(id, generation) {
      const actor = byId.get(id);
      return actor !== undefined && actor.occupantGeneration === generation;
    },
    handedBack(id, generation, birthTick) {
      const actor = handbacks.get(id);
      return actor !== undefined && actor.occupantGeneration === generation
        && (birthTick === undefined || actor.birthTick === birthTick);
    },
    removedAt(id, generation) {
      const row = removals.get(id);
      return row && (generation == null || row.generation === generation) ? row : null;
    },
    get rosterRevision() { return rosterRevision; },
    get handbackPoses() { return handbacks; },
    get epoch() { return epoch; },
    get coverageTick() { return coverageTick; },
    get active() { return sequence > 0; },
  };
}
