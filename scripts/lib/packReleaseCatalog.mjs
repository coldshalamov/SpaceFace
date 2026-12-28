// The pack publisher owns these release paths even when a dev model with
// the same name is also registered in parts_manifest.json.
import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const RELEASE_PLACES = 'assets/ships/release/parts/places';
const WRECK_REPORT = 'assets/incubator/wreck_aftermath_pack/evidence/build-report.json';
const WRECK_AUTHORED_DOWN = 'assets/incubator/wreck_aftermath_pack/authored_down';
const KIT_REPORT = 'assets/incubator/everyday_space_kit/evidence/build-report.json';
const KIT_SOURCE = 'assets/incubator/everyday_space_kit/source';

const EXPECTED_WRECK_SOURCE_COUNT = 37;
const EXPECTED_WRECK_AUTHORED_DOWN_COUNT = 8;
const EXPECTED_KIT_SOURCE_ONLY_COUNT = 30;
const EXPECTED_RELEASE_COUNT = 75;

const KIT_SOURCE_ONLY_STEMS = Object.freeze([
  'cargo_pod_hazmat',
  'cargo_pod_standard_breached',
  'ore_bulk_container',
  'container_rack_abandoned',
  'tanker_coupling',
  'drill_platform_cold',
  'crusher_module',
  'ore_sorter',
  'repair_scaffold',
  'repair_scaffold_bent',
  'construction_frame',
  'welding_drone',
  'parts_rack',
  'power_skid',
  'customs_pylon',
  'inspection_platform',
  'traffic_signal',
  'habitat_pod',
  'habitat_pod_derelict',
  'shuttle_dock',
  'observation_blister',
  'comms_array',
  'solar_array',
  'utility_module',
  'passenger_platform',
  'salvage_clamp',
  'hull_rack',
  'illicit_transfer_frame',
  'pirate_sensor_mast',
  'power_skid_patched',
]);

const WRECK_AUTHORED_DOWN_STEMS = Object.freeze([
  'aft_armor_slab',
  'deb_liner_hull_panel',
  'deb_ore_freighter_hopper_lid',
  'frag_grating_sheet',
  'wreck_liner_boatbay',
  'wreck_liner_bow',
  'wreck_mining_barge',
  'wreck_ore_freighter_hopper',
]);

let canonical;
export function packReleaseCatalog() {
  return canonical ??= Object.freeze(buildReleaseCatalog());
}

// Ordinary place-only checkouts need no unrelated incubator files.
const kitIds = new Set(KIT_SOURCE_ONLY_STEMS.map((stem) => 'place_' + stem));
const possiblePackId = (id) => id.startsWith('place_aftermath_') || kitIds.has(id);

export function packReleaseForPlace(id, release) {
  if (!possiblePackId(id) && !possiblePackId(basename(release, '.glb'))) return undefined;
  const entry = packReleaseCatalog().find((asset) => asset.id === id || asset.release === release);
  if (entry && (entry.id !== id || entry.release !== release)) {
    throw new Error(`pack release id/path conflict for ${id} at ${release}`);
  }
  return entry;
}

export function assertOrdinaryPlaceRelease(id, release) {
  if (packReleaseForPlace(id, release)) {
    throw new Error(`${id} belongs to the pack publisher. Use node scripts/build-pack-release-assets.mjs --only=${id}`);
  }
}

function buildReleaseCatalog() {
  const wreckReport = readJsonAtRoot(WRECK_REPORT);
  if (!Array.isArray(wreckReport.assets)
      || wreckReport.assets.length !== EXPECTED_WRECK_SOURCE_COUNT) {
    throw new Error(
      `wreck source report must enumerate ${EXPECTED_WRECK_SOURCE_COUNT} assets`,
    );
  }
  const wreckSources = wreckReport.assets.map((record) => {
    const donorId = String(record.id || '');
    return makeCatalogEntry({
      id: `place_aftermath_${donorId}`,
      family: 'wreck_aftermath_pack',
      sourceClass: 'source',
      donorId,
      role: String(record.reads || record.was || 'Wreck and aftermath donor body'),
      source: normalizeRel(record.file),
      expectedSourceSha256: String(record.sha256 || '').toLowerCase(),
      expectedSourceBytes: Number(record.bytes),
    });
  });

  const authoredDownOnDisk = readdirSync(resolve(ROOT, WRECK_AUTHORED_DOWN))
    .filter((name) => name.toLowerCase().endsWith('.glb'))
    .map((name) => basename(name, '.glb'))
    .sort();
  if (JSON.stringify(authoredDownOnDisk) !== JSON.stringify([...WRECK_AUTHORED_DOWN_STEMS].sort())
      || authoredDownOnDisk.length !== EXPECTED_WRECK_AUTHORED_DOWN_COUNT) {
    throw new Error('wreck authored_down inventory differs from the exact eight-file contract');
  }
  const authoredDown = authoredDownOnDisk.map((donorId) => makeCatalogEntry({
    id: `place_aftermath_${donorId}_authored_down`,
    family: 'wreck_aftermath_pack',
    sourceClass: 'authored_down',
    donorId,
    role: `Authored-down wreck dressing body derived from ${donorId}`,
    source: `${WRECK_AUTHORED_DOWN}/${donorId}.glb`,
  }));

  const kitReport = readJsonAtRoot(KIT_REPORT);
  const kitRecords = new Map((kitReport.assets || []).map((record) => [record.id, record]));
  if (KIT_SOURCE_ONLY_STEMS.length !== EXPECTED_KIT_SOURCE_ONLY_COUNT) {
    throw new Error(`everyday-space-kit source-only inventory must contain ${EXPECTED_KIT_SOURCE_ONLY_COUNT} stems`);
  }
  const kitSources = KIT_SOURCE_ONLY_STEMS.map((donorId) => {
    const record = kitRecords.get(donorId);
    if (!record) throw new Error(`everyday-space-kit report has no record for ${donorId}`);
    return makeCatalogEntry({
      id: `place_${donorId}`,
      family: 'everyday_space_kit',
      sourceClass: 'source',
      donorId,
      role: String(record.role || 'Everyday space infrastructure donor body'),
      source: `${KIT_SOURCE}/${donorId}.glb`,
      expectedSourceSha256: String(record.sha256 || '').toLowerCase(),
      expectedSourceBytes: Number(record.bytes),
    });
  });

  const catalog = [...wreckSources, ...authoredDown, ...kitSources];
  validateCatalog(catalog);
  return catalog;
}

function makeCatalogEntry(entry) {
  return Object.freeze({
    ...entry,
    kind: 'part:places',
    release: `${RELEASE_PLACES}/${entry.id}.glb`,
  });
}

function validateCatalog(catalog) {
  if (catalog.length !== EXPECTED_RELEASE_COUNT) {
    throw new Error(`pack release catalog must contain ${EXPECTED_RELEASE_COUNT} assets`);
  }
  for (const key of ['id', 'source', 'release']) {
    const values = catalog.map((entry) => entry[key]);
    if (new Set(values).size !== values.length) {
      throw new Error(`pack release catalog contains duplicate ${key} values`);
    }
  }
  const familyCounts = countBy(catalog, (entry) => entry.family);
  if (familyCounts.get('wreck_aftermath_pack') !== 45
      || familyCounts.get('everyday_space_kit') !== 30) {
    throw new Error('pack release catalog family membership must be wreck=45 and kit=30');
  }
  for (const entry of catalog) {
    if (!/^place_[a-z0-9_]+$/.test(entry.id)) {
      throw new Error(`invalid pack release id: ${entry.id}`);
    }
    if (!entry.source.startsWith('assets/incubator/') || !entry.source.endsWith('.glb')) {
      throw new Error(`pack source escaped its read-only incubator roots: ${entry.source}`);
    }
    if (!entry.release.startsWith(`${RELEASE_PLACES}/`) || !entry.release.endsWith('.glb')) {
      throw new Error(`pack release escaped the release place tree: ${entry.release}`);
    }
  }
}

function readJsonAtRoot(path) {
  return JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));
}

function countBy(values, keyFor) {
  const counts = new Map();
  for (const value of values) {
    const key = keyFor(value);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

function normalizeRel(path) {
  return String(path || '').replace(/\\/g, '/').replace(/^\.\//, '');
}
