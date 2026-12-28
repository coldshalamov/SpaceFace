// One deterministic release cook for the level tables, place inventories and
// the worker/renderer key space. Only the cook opens packages or measures GPU content.
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePlaceInventories } from './lib/cookedPlaces.mjs';
import { measurePackage } from './engine/asset-cost.mjs';
import { assetIndexEntries, lookupAsset } from '../src/render/assetIndex.js';
import {
  LEVEL_TITLE_SHELL, MANIFEST_TIERS, PRESET_NEED_SETS, SWARM_EXTRA_PICKUP_KINDS,
  levelManifest, levelStackFor, makeRow, manifestLevelIds, manifestTierRows,
  shipDefFiles, swarmArenaLevelId, swarmPackLevelId, WRECK_FAMILY_CLASSES,
} from '../src/render/contentManifest.js';
import { SECTORS } from '../src/data/sectors.js';
import { WRECK_PACKAGED_FILES, WRECK_PART_FILES } from '../src/render/bodyAdmissionFamilies.js';
import { HULL_HALF_FILES } from '../src/data/hullHalves.js';
import { FRAGMENT_FAMILY_LIST } from '../src/render/vfx/fragmentFamilies.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { ENEMY_BY_ID } from '../src/data/enemies.js';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_ARENA_LADDER } from '../src/data/swarmArenaLadder.js';
import { arenaBossIdentityFor } from '../src/data/arenaBossIdentities.js';
import { SWARM_BOSS_ROTATION, SWARM_ROSTER, SWARM_DEEP_WAVE_MAX, SWARM_SPAWN_CAP, bossPackagesFor } from '../src/data/swarmMode.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { SWARM_BROOD_FAMILIES, SWARM_BROOD_MAX } from '../src/data/swarmBrood.js';
import { SWARM_BROOD_LATE_FAMILIES } from '../src/data/swarmBroodLate.js';
import { SWARM_MACHINE_FAMILIES } from '../src/data/swarmMachine.js';
import { SWARM_CHARACTER_SHEET, SWARM_BROOD_CHARACTER } from '../src/data/swarmCharacter.js';
import { SWARM_DROP_DEFS } from '../src/data/swarmDrops.js';
import { SWARM_FORTIFY_DEVICES } from '../src/data/swarmFortify.js';
import { SWARM_FLOOR_PAD_KIND } from '../src/data/swarmFloor.js';
import { CREDIT_CHIP_KIND } from '../src/data/killRewards.js';
import { PICKUP_KIND } from '../src/core/pickupKind.js';
import { SWARM_EVENT_POD_KIND } from '../src/systems/swarmEvents.js';
import { SWARM_REPAIR_KIND } from '../src/systems/swarmSupply.js';
import { SURVIVAL_ENDLESS_TWISTS } from '../src/data/survivalWaves.js';
import { draftCatalogFor } from '../src/data/survivalDraft.js';
import { swarmCatalogOffers } from '../src/data/swarmCatalog.js';
import { BOSS_HULL_BY_DRESSING_KIND, ordinaryWholeShipVisualForEntity, wholeShipCarriesInFileTiers, WHOLE_SHIP_LOD_FAMILY_BY_FILE } from '../src/data/wholeShipVisualIdentity.js';
import { LAST_ARGUMENT } from '../src/data/lastArgument.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

export const ARCHETYPE_TABLE_SCHEMA = 'spaceface.archetypeTable.v1';
export const ARCHETYPE_TABLE_DIR = 'assets/cooked';
export const ARCHETYPE_TABLE_INDEX_PATH = `${ARCHETYPE_TABLE_DIR}/archetypes.index.json`;
export const PLACE_DIR = `${ARCHETYPE_TABLE_DIR}/places`;
export const ARCHETYPE_NAMES_PATH = 'src/data/archetypeNames.generated.js';
export const FLIGHT_PROGRAMS_PATH = 'src/render/flightPrograms.generated.js';
const REPO_ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const BUDGET_FACTOR = 2;
// Per-family field caps for keys outside a wave table (props and dressing a sector holds at once).
const FAMILY_FIELD_CAP = Object.freeze({
  'enemy-hull': SWARM_SPAWN_CAP, 'enemy-wreck': SWARM_SPAWN_CAP, 'brood-body': SWARM_BROOD_MAX,
  'player-hull': 1, 'title-plate': 1, 'title-prefetch': 1, 'refit': 1,
  'traffic-hull': 12, 'traffic-role': 12, 'dock-preview': 1, 'sector-place': 8, 'sector-ambient': 8,
  'arena-prop': 8, 'arena-set': 1, 'sector-field': 64, 'debris-rock': 64, 'debris-body': 64,
  'pickup': 32, 'weapon-projectile': 64, 'wreck-class': 16,
});
const DEFAULT_FIELD_CAP = 16;

const round4 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10000) / 10000 : 0);

/** Roles a part or socket plays, read from its authored name. */
export function partRoles(name) {
  const n = String(name || '').toUpperCase();
  const roles = [];
  if (/WEAPON|GUN|TURRET|MOUNT|MINING|TETHER|UTILITY|CARGO/.test(n)) roles.push('mount');
  if (/TRAIL|ENGINE|PLUME|RCS|THRUST/.test(n)) roles.push('plume');
  if (/NAV|BEACON|LIGHTS/.test(n)) roles.push('nav');
  if (/HOOK_DRIVE|DRIVEN|ROTOR|SPIN|PROP_/.test(n)) roles.push('driven');
  return roles;
}

const LOD_RE = /^LOD(\d+)_/i;

/** Compact part rows of one packaged asset: every renderable node of every LOD. */
export function cookParts(metadata) {
  const geometryByNode = new Map();
  for (const g of metadata.geometry || []) {
    if (!g || g.materialPipelineKey === 'non-render') continue;
    const list = geometryByNode.get(g.nodeId) || [];
    list.push(g);
    geometryByNode.set(g.nodeId, list);
  }
  const parts = [];
  for (const node of metadata.nodes || []) {
    if (node.materialPipelineKey === 'non-render') continue;
    const prims = geometryByNode.get(node.id);
    if (!prims) continue;
    const lodMatch = LOD_RE.exec(node.nodeName || '');
    const lod = lodMatch ? Number(lodMatch[1]) : 0;
    const name = lodMatch ? node.nodeName.slice(lodMatch[0].length) : node.nodeName;
    for (const g of prims) {
      parts.push({
        bank: node.spatialClusterId ? String(node.spatialClusterId).split('.').pop() : 'body',
        geometry: g.geometryHash,
        local: (node.localTransform || []).map(round4),
        lod,
        material: g.materialHash || null,
        name,
        pipeline: g.materialPipelineKey,
        roles: partRoles(name),
        tris: Math.floor((g.indexed ? g.indexCount : g.vertexCount) / 3),
      });
    }
  }
  return parts.sort((a, b) => a.lod - b.lod || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    || (a.geometry < b.geometry ? -1 : a.geometry > b.geometry ? 1 : 0));
}

function budgetFor(row, levelId) {
  const cap = FAMILY_FIELD_CAP[row.family] ?? DEFAULT_FIELD_CAP;
  return (levelId === 'mode:swarm' || levelId.startsWith('swarm:') ? cap : Math.min(cap, DEFAULT_FIELD_CAP * 2)) * BUDGET_FACTOR;
}

async function readJson(repoRoot, rel) {
  return JSON.parse(await readFile(resolve(repoRoot, rel), 'utf8'));
}

export const levelFileName = (levelId) => `archetypes.${String(levelId).replace(/[^A-Za-z0-9_-]+/g, '.')}.json`;

const json = value => JSON.stringify(value) + '\n';
const unique = values => [...new Set(values)].sort();
const sorted = obj => Object.fromEntries(Object.keys(obj).sort().map(key => [key, obj[key]]));
// Check the renderer's shared list against the kinds the spawners actually emit.
const requiredPickupKinds = [SWARM_REPAIR_KIND, SWARM_EVENT_POD_KIND, SWARM_FLOOR_PAD_KIND, CREDIT_CHIP_KIND, PICKUP_KIND.SCRAP];

const hullOf = body => body.split('/').pop().replace(/\.glb$/, '');

// The renderer chooses these at the Bench, on a kill, or when a tell fires. Keep
// the complete set out of the legacy opening warm (which only needs its first cast).
function swarmExtras(arenaId) {
  const rows = [];
  function add(family, id, files = []) {
    if (id) rows.push(makeRow({ family, id, files }));
  }
  for (const ship of SHIPS) add('player-hull', ship.id, shipDefFiles(ship.id));
  const fittings = new Set(draftCatalogFor().map(card => card.defId));
  for (const offer of swarmCatalogOffers(fittings)) fittings.add(offer.defId);
  for (const id of fittings) add('refit', id);
  for (const weapon of WEAPONS) if (fittings.has(weapon.id)) add('weapon-projectile', weapon.id);
  for (const id of Object.keys(SWARM_FORTIFY_DEVICES)) add('fortify', id);
  for (const id of SWARM_EXTRA_PICKUP_KINDS) add('pickup', id);
  for (const file of unique([...WRECK_PACKAGED_FILES, ...Object.values(WRECK_PART_FILES)])) {
    add('breakage', file.split('/').pop().replace(/\.glb$/, ''), [file]);
  }
  for (const [body, files] of Object.entries(HULL_HALF_FILES)) add('breakage', hullOf(body), files);
  for (const id of FRAGMENT_FAMILY_LIST) add('breakage', id);
  for (const row of [...SWARM_CHARACTER_SHEET, ...SWARM_BROOD_CHARACTER]) add('tell', row.tellId);
  for (const boss of SWARM_BOSS_ROTATION) {
    add('tell', boss.trickId);
    add('tell', boss.scoreId);
  }
  add('tell', arenaBossIdentityFor(arenaId)?.trickId);
  return rows;
}

// Include the bodies that can appear without a live entity at load time.
// A place's detailed budget and its compact bank rows share this closure.
const sectorBodies = [
  ...WRECK_PACKAGED_FILES,
  'places/place_gate_jump_ring.glb', 'places/place_mining_drone.glb',
  'places/place_47a_rescue_capsule.glb', 'places/place_breakaway_sp07.glb',
  'pods/pod_cargo_container.glb',
];

function sectorPlaceFor(sectorId, options = {}) {
  const levels = levelStackFor({ ...options, mode: 'adventure', sectorId });
  const rows = levels.flatMap(level => level.rows);
  const known = new Set(rows.flatMap(row => row.files.map(file => lookupAsset(file)?.key)));
  const extraRows = [];
  for (const file of sectorBodies) {
    if (known.has(lookupAsset(file).key)) continue;
    const id = file.split('/').pop().replace(/\.glb$/, '');
    extraRows.push(makeRow({
      family: 'sector-place', id, tier: 'sector', files: [file],
      slot: file.startsWith('pods/') ? 'pod' : 'place',
    }));
  }
  return { levels, rows: rows.concat(extraRows), extraRows };
}

// Walk one Adventure sector's own level stack independently of the place's
// records: every row of the mode, sector and pack tiers a jump or Continue
// loads must be closed in the sector place, with its packaged files and packs.
export function assertSectorClosure(place) {
  const id = place && place.id;
  if (!id || !SECTORS.some((sector) => sector.id === id)) throw new Error(`unknown Adventure sector place ${id}`);
  const placeMeta = sectorPlaceFor(id);
  for (const level of placeMeta.levels) {
    if (!place.levels.includes(level.levelId)) throw new Error(`${id}: missing sector place level ${level.levelId}`);
  }
  for (const row of placeMeta.rows) {
    const record = place.records[row.key];
    if (!record) throw new Error(`${id}: missing sector row ${row.key}`);
    for (const file of row.files) {
      const asset = lookupAsset(file);
      if (!asset) throw new Error(`${id} ${row.key}: unpackaged ${file}`);
      if (!record.packages.includes(asset.key) || !place.packages[asset.key]) {
        throw new Error(`${id} ${row.key}: missing package ${asset.key} for ${file}`);
      }
    }
  }
  for (const level of placeMeta.levels) {
    if (level.tier === 'pack') {
      const pack = place.packs[level.levelId];
      if (!Array.isArray(pack) || !level.rows.every((row) => pack.includes(row.key))) {
        throw new Error(`${id}: pack ${level.levelId} is not closed in the place`);
      }
    }
  }
  assertPlaceBudget(place);
  return true;
}

// Walk the producer independently of the manifest. A fixed opening roll is
// supplemented with every possible roster pick, twist, escort and family.
export function assertSwarmClosure(place, maxWave = SWARM_DEEP_WAVE_MAX) {
  const { id, records } = place;
  const need = key => {
    if (!Object.hasOwn(records, key)) throw new Error(`${id}: missing spawnable ${key}`);
  };
  need('arena-set|' + id);
  const dressing = arenaBossIdentityFor(id)?.dressing;
  const hull = BOSS_HULL_BY_DRESSING_KIND[dressing];
  if (hull) {
    const key = 'enemy-hull|' + dressing;
    need(key);
    const asset = lookupAsset(hull.file);
    if (!asset || !records[key].packages.includes(asset.key) || !place.packages[asset.key]) {
      throw new Error(id + ': missing champion hull ' + hull.file);
    }
  }
  const enemies = new Set(SWARM_ROSTER.map(row => row.enemyId));
  for (const twist of SURVIVAL_ENDLESS_TWISTS) {
    for (const pkg of twist.opening || []) enemies.add(pkg.enemyId);
  }
  for (const boss of SWARM_BOSS_ROTATION) {
    const pack = place.packs[swarmPackLevelId(boss.id)];
    for (const key of pack || []) need(key);
    for (const pkg of bossPackagesFor(boss)) {
      enemies.add(pkg.enemyId);
      if (!pack?.some(key => key.startsWith('enemy-hull|' + pkg.enemyId + '|'))) {
        throw new Error(id + ': missing boss package ' + boss.id + '/' + pkg.enemyId);
      }
    }
  }
  for (let wave = 1; wave <= maxWave; wave++) {
    const plan = planWave({ mode: 'swarm', seed: SWARM_ARCADE_SEEDS[id] || 1, arenaId: id, wave });
    if (!plan.swarm) throw new Error(`${id} wave ${wave}: invalid Swarm plan ${json(plan)}`);
    for (const pkg of plan.packages) enemies.add(pkg.enemyId);
    for (const row of plan.swarm.roster) enemies.add(row.enemyId);
  }
  for (const enemyId of enemies) {
    const { data } = makeEnemySpawnSpec(enemyId, 1, { x: 0, z: 0 });
    need(['enemy-hull', enemyId, data.defId, data.silhouette || 'base'].join('|'));
    need('enemy-wreck|' + enemyId);
    for (const weapon of ENEMY_BY_ID.get(enemyId).weapons || []) need('weapon-projectile|' + weapon.id);
  }
  for (const kind of WRECK_FAMILY_CLASSES) need('wreck-class|' + kind);
  for (const body of Object.keys(HULL_HALF_FILES)) need('breakage|' + hullOf(body));
  for (const family of FRAGMENT_FAMILY_LIST) need('breakage|' + family);
  for (const device of Object.keys(SWARM_FORTIFY_DEVICES)) need('fortify|' + device);
  for (const drop of SWARM_DROP_DEFS) need('pickup|' + drop.id);
  for (const kind of requiredPickupKinds) need('pickup|' + kind);
  for (const ship of SHIPS) need('player-hull|' + ship.id);
  for (const family of [...SWARM_BROOD_FAMILIES, ...SWARM_BROOD_LATE_FAMILIES, ...SWARM_MACHINE_FAMILIES]) {
    if ((family.fromWave || 1) <= maxWave) need('brood-body|' + family.id);
  }
  for (const tier of SWARM_ARENA_LADDER) {
    for (const rock of tier.rockTypeIds || []) need('debris-rock|' + rock);
    for (const body of tier.bodyIds || []) need('debris-body|' + body);
    for (const prop of tier.placeIds || []) need('arena-prop|' + prop);
  }
}

// WebP canvas sizes in the first RIFF chunk. Budget the decoded RGBA image.
function plateBytes(bytes) {
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return 4 * (1 + bytes.readUIntLE(24, 3)) * (1 + bytes.readUIntLE(27, 3));
  if (chunk === 'VP8 ') return 4 * (bytes.readUInt16LE(26) & 16383) * (bytes.readUInt16LE(28) & 16383);
  if (chunk === 'VP8L') {
    const size = bytes.readUInt32LE(21);
    return 4 * (1 + (size & 16383)) * (1 + ((size >>> 14) & 16383));
  }
  throw new Error('Unreadable title plate');
}

async function cookPackage(root, hit, index) {
  const meta = await readJson(root, hit.metadataUrl);
  const cost = measurePackage({ key: hit.key, outputDir: dirname(resolve(root, hit.releaseGlb)) });
  if (!cost || !Number.isSafeInteger(cost.geometryBytes)) throw new Error('unreadable package ' + hit.releaseGlb);
  const textures = cost.imageList.map(({ ref, hash, gpuBytes }) => {
    if (!hash || !gpuBytes) throw new Error(`${hit.key}: unreadable texture ${ref}`);
    return { ref, hash, gpuBytes };
  });
  const parts = cookParts(meta);
  const lods = [...new Set(parts.map(part => part.lod))];
  return {
    assetId: hit.assetId, bounds: hit.bounds, hash: hit.hash,
    lodSiblings: ['-lod1', '-lod2'].filter(s => index.has(hit.key + s)), lods,
    parts, releaseGlb: hit.releaseGlb, sockets: hit.sockets, tris: hit.tris,
    geometryBytes: cost.geometryBytes, fileBytes: cost.fileBytes, textures,
  };
}

export function assertPlaceBudget(place, presets = PRESET_NEED_SETS) {
  for (const { id, byteBudgetMB } of Object.values(presets)) {
    const bytes = place.bytesByPreset[id];
    const cap = byteBudgetMB * 1048576;
    if (!Number.isSafeInteger(bytes) || bytes > cap) {
      throw new Error(`${place.id} exceeds ${id} budget: ${bytes} bytes (limit ${cap})`);
    }
  }
}

function placeTotals(place) {
  const totals = {};
  for (const preset of Object.values(PRESET_NEED_SETS)) {
    const packages = new Set();
    const textures = new Set();
    let bytes = 0;
    for (const record of Object.values(place.records)) {
      const dropped = preset.dropFamilies.includes(record.family);
      let own = 0;
      if (!dropped) {
        for (const key of record.packages) {
          const size = place.packages[key].geometryBytes;
          own += size;
          if (!packages.has(key)) bytes += size;
          packages.add(key);
        }
        for (const key of record.textures) {
          const size = place.textures[key];
          own += size;
          if (!textures.has(key)) bytes += size;
          textures.add(key);
        }
      }
      record.bytesByPreset[preset.id] = own;
    }
    totals[preset.id] = bytes;
  }
  return totals;
}

// Every place is independently readable. A pack keeps its membership even
// when the mode also names the same hull. Parts and sockets live once per package.
async function cookPlace(id, levels, root, getPackage, names, maxWave, kind = 'swarm', extraRows = []) {
  const records = {};
  const packages = {};
  const textures = {};
  const packs = {};
  const title = kind === 'title';
  const sector = kind === 'sector';
  const rows = new Map();
  for (const level of levels) {
    if (level.tier === 'pack') packs[level.levelId] = level.rows.map(row => row.key);
    for (const row of level.rows) if (!rows.has(row.key)) rows.set(row.key, row);
  }
  for (const row of extraRows) if (!rows.has(row.key)) rows.set(row.key, row);
  if (!title && !sector) {
    for (const row of swarmExtras(id)) if (!rows.has(row.key)) rows.set(row.key, row);
  }
  // The worker publishes the sector key for rocks and props that also occur
  // in Adventure. Include that key without loading another copy of its assets.
  for (const row of [...rows.values()]) {
    const shared = row.family === 'debris-rock' ? 'sector-field' : row.family === 'arena-prop' ? 'sector-place' : null;
    if (shared && names.has(shared + '|' + row.id)) {
      const alias = makeRow({ ...row, family: shared, key: shared + '|' + row.id });
      rows.set(alias.key, alias);
    }
  }
  for (const row of rows.values()) {
    const { family, key, tier } = row;
    let files = row.files;
    const enemy = family === 'enemy-hull' || family === 'enemy-wreck' ? ENEMY_BY_ID.get(row.id) : null;
    if (enemy) {
      const spec = makeEnemySpawnSpec(enemy.id, 1, { x: 0, z: 0 });
      const live = ordinaryWholeShipVisualForEntity(spec, { requiredWholeShip: true });
      files = [...files, live?.file];
      if (enemy.id === LAST_ARGUMENT.enemyId) files.push(LAST_ARGUMENT.file);
      if (enemy.id === 'dreadnought_boss') files.push('wholeships/iron_maw.glb');
    }
    const refs = [];
    const keys = [];
    // Match the live hull selection. Some GLBs already carry all distance tiers,
    // even though the catalog still has external siblings for older consumers.
    const allFiles = files.filter(Boolean).flatMap(file => {
      const family = !title && WHOLE_SHIP_LOD_FAMILY_BY_FILE[file];
      return family && !wholeShipCarriesInFileTiers(file) ? Object.values(family) : [file];
    });
    for (const file of unique(allFiles)) {
      const hit = lookupAsset(file);
      if (!hit) throw new Error(`${id} ${key}: unpackaged ${file}`);
      const pkg = packages[hit.key] ??= await getPackage(hit);
      keys.push(hit.key);
      for (const tex of pkg.textures) {
        textures[tex.hash] = tex.gpuBytes;
        refs.push(tex.hash);
      }
    }
    if (row.texture) {
      textures[row.texture] = plateBytes(await readFile(resolve(root, row.texture)));
      refs.push(row.texture);
    }
    records[key] = {
      family, id: row.id, tier,
      budget: budgetFor(row, title ? LEVEL_TITLE_SHELL : sector ? `sector:${id}` : swarmArenaLevelId(id)),
      packages: unique(keys), textures: unique(refs), bytesByPreset: {},
    };
  }
  const place = {
    schema: 'spaceface.place.v1', id, levels: levels.map(level => level.levelId),
    packs: sorted(packs), records: sorted(records), packages: sorted(packages), textures: sorted(textures),
  };
  place.bytesByPreset = placeTotals(place);
  assertPlaceBudget(place);
  if (!title) {
    if (sector) assertSectorClosure(place);
    else assertSwarmClosure(place, maxWave);
  }
  return place;
}

export async function cookArchetypeTables({ repoRoot = REPO_ROOT, maxWave, log = null } = {}) {
  const indexRows = new Map(assetIndexEntries().map(row => [row.key, row]));
  const cache = new Map();
  const getPackage = hit => {
    if (!cache.has(hit.key)) cache.set(hit.key, cookPackage(repoRoot, hit, indexRows));
    return cache.get(hit.key);
  };
  const problems = [];
  const files = new Map();
  const levels = [];
  const places = [];
  const cookedPlaces = [];
  const swarmPlaces = [];
  const names = new Set();
  for (const levelId of manifestLevelIds({ maxWave })) {
    const records = {};
    for (const tier of MANIFEST_TIERS) {
      for (const row of manifestTierRows(tier, { levelId, maxWave })) {
        if (records[row.key]) continue;
        const record = { budget: budgetFor(row, levelId), family: row.family, id: row.id, tier };
        if (row.texture) {
          record.kind = 'texture';
          record.texture = row.texture;
        } else if (!row.files.length) {
          record.kind = 'procedural';
          record.variant = row.key;
        } else {
          record.kind = 'authored';
          record.assets = [];
          for (const file of row.files) {
            const hit = lookupAsset(file);
            if (!hit) {
              problems.push(`${levelId} ${row.key}: ${file} is not a packaged asset (stand-in)`);
              continue;
            }
            await getPackage(hit);
            record.assets.push({ file, key: hit.key });
          }
        }
        records[row.key] = record;
        names.add(row.key);
      }
    }
    const file = levelFileName(levelId);
    const text = json({ levelId, records: sorted(records), schema: ARCHETYPE_TABLE_SCHEMA });
    files.set(`${ARCHETYPE_TABLE_DIR}/${file}`, text);
    levels.push({ count: Object.keys(records).length, file, levelId, bytes: Buffer.byteLength(text) });
  }
  for (const id of ['title', ...COMBAT_LAB_ARENAS.map(arena => arena.id).sort()]) {
    const kind = id === 'title' ? 'title' : 'swarm';
    const stack = kind === 'title'
      ? [levelManifest({ tier: 'title', maxWave })]
      : levelStackFor({ mode: 'swarm', arenaId: id, maxWave });
    const place = await cookPlace(id, stack, repoRoot, getPackage, names, maxWave, kind);
    const file = `places/${id}.json`;
    cookedPlaces.push(place);
    if (kind === 'swarm') swarmPlaces.push({ id, place });
    places.push({ id, file, bytesByPreset: place.bytesByPreset });
    for (const key of Object.keys(place.records)) names.add(key);
  }
  // The bank only needs loader rows. Intern them once across sectors so selecting
  // an arrival doesn't parse mesh, material and texture metadata for other places.
  const sectorRows = [];
  const rowIds = new Map();
  function loaderRow({ family, id, files, shipId, slot }) {
    const row = { family, id, files, shipId, slot };
    const key = JSON.stringify(row);
    if (!rowIds.has(key)) {
      rowIds.set(key, sectorRows.length);
      sectorRows.push(row);
    }
    return rowIds.get(key);
  }
  for (const sector of [...SECTORS].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const id = sector.id;
    const placeMeta = sectorPlaceFor(sector.id, { maxWave });
    const place = await cookPlace(id, placeMeta.levels, repoRoot, getPackage, names, maxWave, 'sector', placeMeta.extraRows);
    const file = `places/${id}.json`;
    cookedPlaces.push(place);
    const cast = placeMeta.levels.map(({ tier, levelId, manifestId, rows }) => ({
      tier, levelId, manifestId,
      rows: (tier === 'sector' ? rows.concat(placeMeta.extraRows) : rows).map(loaderRow),
    }));
    places.push({ id, file, bytesByPreset: place.bytesByPreset, cast });
    for (const key of Object.keys(place.records)) names.add(key);
  }
  // Bake the flight shader collection from the freshly cooked places, fitted variants and
  // registered procedural effects inside this one graphics build, then attach its effect
  // family records to every Swarm place closure.
  const { bakeFlightPrograms, flightCollectionSource } = await import('./engine/flight-programs.mjs');
  const bakedPrograms = await bakeFlightPrograms({ repoRoot, places: cookedPlaces, log });
  files.set(FLIGHT_PROGRAMS_PATH, flightCollectionSource(bakedPrograms.recipes, bakedPrograms.programs, bakedPrograms));
  const zeroBytesByPreset = Object.fromEntries(Object.values(PRESET_NEED_SETS).map(preset => [preset.id, 0]));
  for (const entry of swarmPlaces) {
    for (const effect of bakedPrograms.effects) {
      const row = makeRow({ family: 'effect', id: effect.name, files: [] });
      if (entry.place.records[row.key]) continue;
      entry.place.records[row.key] = {
        family: row.family, id: row.id, tier: row.tier,
        budget: budgetFor(row, swarmArenaLevelId(entry.id)),
        packages: [], textures: [], bytesByPreset: { ...zeroBytesByPreset },
      };
      names.add(row.key);
    }
    entry.place.records = sorted(entry.place.records);
  }
  writePlaceInventories(files, cookedPlaces);
  files.set(ARCHETYPE_TABLE_INDEX_PATH, json({ levels, places, sectorRows, schema: `${ARCHETYPE_TABLE_SCHEMA}.index` }));
  files.set(ARCHETYPE_NAMES_PATH, '// Generated by scripts/build-archetype-table.mjs. Zero means unnamed.\n'
    + 'export const ARCHETYPE_NAMES = Object.freeze(' + JSON.stringify([null, ...[...names].sort()], null, 2) + ');\n');
  const flightPrograms = Object.freeze({
    count: bakedPrograms.programs.length,
    fingerprint: bakedPrograms.fingerprint,
    effects: bakedPrograms.effects.length,
    surfaces: bakedPrograms.surfaces.length,
  });
  return { files, problems, flightPrograms };
}

async function orphanFiles(root, files) {
  const orphans = [];
  for (const dir of [ARCHETYPE_TABLE_DIR, PLACE_DIR]) {
    let names;
    try { names = await readdir(resolve(root, dir)); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    for (const name of names) {
      if (dir === PLACE_DIR ? !name.endsWith('.json') : !/^archetypes\..*\.json$/.test(name)) continue;
      const rel = dir + '/' + name;
      if (!files.has(rel)) orphans.push(rel);
    }
  }
  return orphans;
}

export async function buildArchetypeTables({ check = false, repoRoot = REPO_ROOT, maxWave, log = null } = {}) {
  const root = resolve(repoRoot);
  const { files, problems, flightPrograms } = await cookArchetypeTables({ repoRoot: root, maxWave, log });
  if (problems.length) throw new Error(problems.join('\n'));
  const orphans = await orphanFiles(root, files);
  const stale = orphans.map(rel => rel + ' (orphan)');
  for (const [rel, text] of files) {
    const target = resolve(root, rel);
    try { if (await readFile(target, 'utf8') === text) continue; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (check) { stale.push(rel); continue; }
    await mkdir(dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    try { await writeFile(tmp, text, { flag: 'wx' }); await rename(tmp, target); } finally { await rm(tmp, { force: true }); }
  }
  if (check && stale.length) throw new Error(`archetype tables are stale (${stale.length}); run node scripts/build-archetype-table.mjs:\n${stale.join('\n')}`);
  if (!check) for (const rel of orphans) await rm(resolve(root, rel));
  return Object.freeze({ action: check ? 'fresh' : 'written', count: files.size, flightPrograms });
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--check');
  if (unknown.length) throw new Error(`Unknown archetype-table option: ${unknown.join(', ')}`);
  const result = await buildArchetypeTables({ check: args.includes('--check') });
  console.log(`archetype-table: ${result.action} ${result.count} files`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error?.stack || error); process.exitCode = 1; });
}
