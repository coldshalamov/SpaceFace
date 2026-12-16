import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import * as partsLibrary from '../src/render/partsLibrary.js';
import { getLoadSession } from '../src/core/loadSession.js';

function makeStubCanvas() {
  const context = {
    canvas: { width: 256, height: 256 }, fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, strokeText() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {},
    bezierCurveTo() {}, quadraticCurveTo() {}, fill() {}, stroke() {}, drawImage() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    getImageData(_x, _y, width, height) { return { data: new Uint8ClampedArray(width * height * 4), width, height }; },
    putImageData() {}, measureText() { return { width: 10 }; },
    fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, globalAlpha: 1,
  };
  return { width: 256, height: 256, getContext: () => context, style: {}, addEventListener() {} };
}

globalThis.document = {
  createElement: (tag) => tag === 'canvas' ? makeStubCanvas() : { style: {}, appendChild() {}, addEventListener() {} },
};

const RELEASE_ROOT = 'assets/ships/release/parts/';
const BOOT_FILES = new Set([
  'wholeships/kestrel.glb',
  'places/place_station_trade_hub.glb',
]);

const FINGERPRINT_CASES = [
  {
    id: 'patrol-1', type: 'ship', alive: true, team: 2, factionId: 'faction_free', radius: 12,
    data: { defId: 'ship_wasp' },
  },
  {
    id: 'patrol-7', type: 'ship', alive: true, team: 2, factionId: 'faction_free', radius: 12,
    data: { defId: 'ship_wasp' },
  },
  {
    id: 'miner-3', type: 'ship', alive: true, team: 2, factionId: 'faction_union', radius: 18,
    data: { defId: 'ship_pelican' },
  },
  {
    id: 'hauler-4', type: 'ship', alive: true, team: 2, factionId: 'faction_union', radius: 20,
    data: { defId: 'ship_mule' },
  },
  {
    id: 'interceptor-9', type: 'ship', alive: true, team: 2, factionId: 'faction_free', radius: 11,
    data: { defId: 'ship_hornet' },
  },
];

const ALL_SHIP_CASES = SHIPS.flatMap((ship, index) => ([
  {
    id: `catalog-a-${ship.id}`, type: 'ship', alive: true, team: 2,
    factionId: index % 2 ? 'faction_union' : 'faction_free', radius: ship.collisionRadius,
    data: { defId: ship.id },
  },
  {
    id: `catalog-b-${ship.id}`, type: 'ship', alive: true, team: 2,
    factionId: index % 2 ? 'faction_free' : 'faction_union', radius: ship.collisionRadius,
    data: { defId: ship.id },
  },
]));

const BRANCH_CASES = [
  {
    id: 'unknown-team-one', type: 'ship', alive: true, team: 1,
    factionId: 'faction_free', radius: 13, data: { defId: 'ship_unknown_fixture' },
  },
  {
    id: 'vael-no-greebles', type: 'ship', alive: true, team: 2,
    factionId: 'faction_vael', radius: 14, data: { defId: 'ship_wasp' },
  },
  {
    id: 'team-one-repair-pod', type: 'ship', alive: true, team: 1,
    factionId: 'faction_free', radius: 18, data: { defId: 'ship_drifter' },
  },
  {
    id: 'runtime-weapon-branches', type: 'ship', alive: true, team: 2,
    factionId: 'faction_free', radius: 22,
    data: { defId: 'ship_bastion', weapons: [
      { defId: 'wpn_pulse_laser_s', facing: 'front', size: 'S' },
      { defId: 'wpn_autocannon_s', facing: 'front', size: 'S' },
      { defId: 'wpn_flak_turret_s', facing: 'turret', size: 'S' },
      { defId: 'wpn_beam_laser_m', facing: 'front', size: 'M' },
      { defId: 'wpn_railgun_m', facing: 'front', size: 'M' },
      { defId: 'wpn_plasma_cannon_m', facing: 'front', size: 'M' },
    ] },
  },
  {
    id: 'fitting-and-size-branches', type: 'ship', alive: true, team: 2,
    factionId: 'faction_union', radius: 18,
    data: {
      defId: 'ship_drifter',
      fittings: ['wpn_autocannon_m', 'wpn_missile_rack_m', 'wpn_siege_lance_l'],
      weapons: [
        { facing: 'turret', size: 'S' },
        { facing: 'rear', size: 'L' },
        { facing: 'left', size: 'M' },
      ],
    },
  },
];

const MODULAR_CASES = [...FINGERPRINT_CASES, ...ALL_SHIP_CASES, ...BRANCH_CASES];

// Required packaged whole-ship bodies: the roster defIds resolve their production GLB through
// wholeShipVisualForEntity, not the modular slot grammar. Keep the fingerprint entities on roster
// hulls so this table pins the exact production file each defId must select.
const WHOLE_SHIP_FILE_BY_DEF = Object.freeze({
  ship_kestrel: 'wholeships/kestrel.glb', ship_wasp: 'wholeships/wasp_production_v1.glb',
  ship_pelican: 'wholeships/pelican_production_v1.glb', ship_mule: 'wholeships/mule_production_v1.glb',
  ship_drifter: 'wholeships/drifter_production_v1.glb', ship_hornet: 'wholeships/hornet_production_v1.glb',
  ship_ironback: 'wholeships/ironback_production_v1.glb', ship_bastion: 'wholeships/bastion_production_v1.glb',
  ship_atlas: 'wholeships/atlas_production_v1.glb', ship_ranger: 'wholeships/ranger_production_v1.glb',
  ship_warden: 'wholeships/warden_production_v1.glb', ship_colossus: 'wholeships/colossus_production_v1.glb',
  ship_leviathan: 'wholeships/leviathan_production_v1.glb', ship_hawser: 'wholeships/yard_tug.glb',
  ship_saucer: 'wholeships/saucer_production_v1.glb',
});

// resolveRequiredWholeShipRecord matches records on file AND assetId, so fixtures must carry the
// real packaged identity (partsLibrary WHOLE_SHIP_ASSET_ID_* tables).
const WHOLE_SHIP_ASSET_ID_BY_FILE = Object.freeze({
  'wholeships/kestrel.glb': 'SF_K0_KESTREL_BORROWED_TIME_V4',
  'wholeships/wasp_production_v1.glb': 'SF_WASP_PRODUCTION_V1',
  'wholeships/pelican_production_v1.glb': 'SF_PELICAN_PRODUCTION_V1',
  'wholeships/mule_production_v1.glb': 'SF_MULE_PRODUCTION_V1',
  'wholeships/drifter_production_v1.glb': 'SF_DRIFTER_PRODUCTION_V1',
  'wholeships/hornet_production_v1.glb': 'SF_HORNET_PRODUCTION_V1',
  'wholeships/ironback_production_v1.glb': 'SF_IRONBACK_PRODUCTION_V1',
  'wholeships/bastion_production_v1.glb': 'SF_BASTION_PRODUCTION_V1',
  'wholeships/atlas_production_v1.glb': 'SF_ATLAS_PRODUCTION_V1',
  'wholeships/ranger_production_v1.glb': 'SF_RANGER_PRODUCTION_V1',
  'wholeships/warden_production_v1.glb': 'SF_WARDEN_PRODUCTION_V1',
  'wholeships/colossus_production_v1.glb': 'SF_COLOSSUS_PRODUCTION_V1',
  'wholeships/leviathan_production_v1.glb': 'SF_LEVIATHAN_PRODUCTION_V1',
  'wholeships/ashline_dart.glb': 'SF_WHOLESHIP_ASHLINE_DART',
  'wholeships/ashline_lode.glb': 'SF_WHOLESHIP_ASHLINE_LODE',
  'wholeships/ashline_rig.glb': 'SF_WHOLESHIP_ASHLINE_RIG',
  'wholeships/ashline_rig_corsair_blade.glb': 'SF_WHOLESHIP_ASHLINE_RIG_CORSAIR_BLADE',
  'wholeships/helios_span.glb': 'SF_WHOLESHIP_HELIOS_SPAN',
  'wholeships/helios_span_dmc.glb': 'SF_WHOLESHIP_HELIOS_SPAN_DMC',
  'wholeships/helios_span_mts.glb': 'SF_WHOLESHIP_HELIOS_SPAN_MTS',
  'wholeships/helios_span_reach.glb': 'SF_WHOLESHIP_HELIOS_SPAN_REACH',
  'wholeships/wasp_free_militia.glb': 'SF_WASP_FREE_MILITIA',
  'wholeships/wasp_mts_escort.glb': 'SF_WASP_MTS_ESCORT',
  'wholeships/wasp_scn_patrol.glb': 'SF_WASP_SCN_PATROL',
  'wholeships/hornet_scn_interdictor.glb': 'SF_HORNET_SCN_INTERDICTOR',
  'wholeships/wasp_quiet_ghost.glb': 'SF_WASP_QUIET_GHOST',
  'wholeships/ashline_dart_choir.glb': 'SF_WHOLESHIP_ASHLINE_DART_CHOIR',
  'wholeships/ashline_lode_vael.glb': 'SF_WHOLESHIP_ASHLINE_LODE_VAEL',
  'wholeships/ashline_rig_quiet.glb': 'SF_WHOLESHIP_ASHLINE_RIG_QUIET',
  'wholeships/helios_cradle_dmc.glb': 'SF_WHOLESHIP_HELIOS_CRADLE_DMC',
  'wholeships/yard_tug.glb': 'SF_WHOLESHIP_YARD_TUG',
  'wholeships/saucer_production_v1.glb': 'SF_SAUCER_PRODUCTION_V1',
});

const PRE_CHANGE_VISUAL_FINGERPRINTS = [
  { id: 'patrol-1', slots: { hull: ['wholeships/wasp_production_v1.glb'] } },
  { id: 'patrol-7', slots: { hull: ['wholeships/wasp_production_v1.glb'] } },
  { id: 'miner-3', slots: { hull: ['wholeships/pelican_production_v1.glb'] } },
  { id: 'hauler-4', slots: { hull: ['wholeships/mule_production_v1.glb'] } },
  { id: 'interceptor-9', slots: { hull: ['wholeships/hornet_production_v1.glb'] } },
];

const SHIP_BY_ID = new Map(SHIPS.map((ship) => [ship.id, ship]));
const WEAPON_BY_ID = new Map(WEAPONS.map((weapon) => [weapon.id, weapon]));
const HULL_BY_DEF_ID = {
  ship_kestrel: 'hulls/hull_starter.glb', ship_drifter: 'hulls/hull_multirole.glb',
  ship_wasp: 'hulls/hull_fighter.glb', ship_pelican: 'hulls/hull_miner.glb',
  ship_ironback: 'hulls/hull_miner.glb', ship_mule: 'hulls/hull_freighter.glb',
  ship_atlas: 'hulls/hull_freighter.glb', ship_hornet: 'hulls/hull_interceptor.glb',
  ship_ranger: 'hulls/hull_multirole.glb', ship_bastion: 'hulls/hull_corvette.glb',
  ship_warden: 'hulls/hull_frigate.glb', ship_colossus: 'hulls/hull_capital.glb',
  ship_leviathan: 'hulls/hull_capital.glb',
  ship_hawser: 'hulls/hull_freighter.glb',
};
const ENGINE_BY_DEF_ID = {
  ship_kestrel: 'engines/engine_ion_small.glb', ship_drifter: 'engines/engine_ion_small.glb',
  ship_ranger: 'engines/engine_ion_small.glb', ship_pelican: 'engines/engine_ion_twin.glb',
  ship_ironback: 'engines/engine_ion_twin.glb', ship_wasp: 'engines/engine_vector.glb',
  ship_hornet: 'engines/engine_vector.glb', ship_mule: 'engines/engine_industrial.glb',
  ship_atlas: 'engines/engine_industrial.glb', ship_bastion: 'engines/engine_plasma_ring.glb',
  ship_warden: 'engines/engine_plasma_ring.glb', ship_colossus: 'engines/engine_plasma_ring.glb',
  ship_leviathan: 'engines/engine_plasma_ring.glb',
  ship_hawser: 'engines/engine_industrial.glb',
};

function fixtureHash(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function fixtureSeededFile(slot, seed) {
  const files = partsLibrary.PART_LIBRARY_CONTRACT.slots[slot];
  return files[((seed ^ fixtureHash(slot)) >>> 0) % files.length];
}

function fixtureWeaponFile(wdef, facing, size) {
  const id = String(wdef && wdef.id || '').toLowerCase();
  const tracking = String(wdef && wdef.tracking || '').toLowerCase();
  if (facing === 'turret' || tracking === 'auto_turret') return 'weapons/weapon_turret_dual.glb';
  if (size === 'L' || id.includes('lance') || id.includes('beam')) return 'weapons/weapon_lance.glb';
  if (id.includes('rail')) return 'weapons/weapon_railgun.glb';
  if (id.includes('autocannon') || id.includes('gatling')) return 'weapons/weapon_gatling.glb';
  if (id.includes('torpedo') || id.includes('missile') || id.includes('plasma')) return 'weapons/weapon_heavy_cannon.glb';
  return 'weapons/weapon_pulse_cannon.glb';
}

function fixtureWeaponFiles(entity, shipDef, fittedOnly = false) {
  const data = entity.data || {};
  const runtime = Array.isArray(data.weapons) ? data.weapons : [];
  const fitted = Array.isArray(data.fittings) ? data.fittings.filter((id) => WEAPON_BY_ID.has(id)) : [];
  const hardpoints = shipDef && shipDef.visuals && Array.isArray(shipDef.visuals.hardpoints)
    ? shipDef.visuals.hardpoints : [];
  const slots = shipDef && shipDef.slots && Array.isArray(shipDef.slots.weapon) ? shipDef.slots.weapon : [];
  const count = fittedOnly
    ? Math.min(6, Math.max(runtime.length, fitted.length))
    : Math.min(6, Math.max(runtime.length, fitted.length, hardpoints.length, slots.length));
  const files = [];
  for (let index = 0; index < count; index++) {
    const live = runtime[index] || {};
    const hardpoint = hardpoints[index] || {};
    const slot = slots[index];
    const defId = live.defId || fitted[index] || null;
    const wdef = WEAPON_BY_ID.get(defId) || null;
    const facing = live.facing || hardpoint.facing
      || (slot && typeof slot === 'object' && slot.facing) || 'front';
    const size = live.size || (wdef && wdef.size) || hardpoint.size
      || (typeof slot === 'string' ? slot : slot && slot.size) || 'S';
    files.push(fixtureWeaponFile(wdef, facing, size));
  }
  return [...new Set(files)];
}

function fixturePodFiles(entity, shipDef) {
  const role = String(shipDef && shipDef.role || '').toLowerCase();
  const cargo = shipDef && shipDef.slots && Array.isArray(shipDef.slots.cargo) ? shipDef.slots.cargo.length : 0;
  const utility = shipDef && shipDef.slots && Array.isArray(shipDef.slots.utility) ? shipDef.slots.utility.length : 0;
  const files = [];
  if (cargo >= 2 || role.includes('freighter') || role.includes('miner')) {
    files.push(role.includes('miner') ? 'pods/pod_utility.glb' : 'pods/pod_cargo_container.glb');
  }
  if (utility > 0 && !role.includes('capital')) files.push('pods/pod_utility.glb');
  if (role === 'starter' || role === 'multirole' || entity.team === 1) files.push('pods/pod_repair_patch.glb');
  return [...new Set(files.slice(0, 3))];
}

function fixtureGreebleFiles(entity, shipDef) {
  if (entity.factionId === 'faction_vael') return [];
  const role = String(shipDef && shipDef.role || '').toLowerCase();
  const hints = shipDef && shipDef.visuals && shipDef.visuals.tiers && shipDef.visuals.tiers[0]
    && shipDef.visuals.tiers[0].hints || {};
  const files = role.includes('miner') || role.includes('freighter')
    ? ['greebles/greeble_pipes.glb', 'greebles/greeble_armor_plates.glb', 'greebles/greeble_vents.glb']
    : role.includes('fighter') || role.includes('interceptor')
      ? ['greebles/greeble_nav_lights.glb', 'greebles/greeble_rcs.glb', 'greebles/greeble_vents.glb']
      : ['greebles/greeble_hatches.glb', 'greebles/greeble_antennas.glb', 'greebles/greeble_armor_plates.glb'];
  return files.slice(0, Number.isFinite(hints.greeble) && hints.greeble > 0.75 ? 3 : 2);
}

function independentExpectedSlots(entity) {
  const defId = entity.data && entity.data.defId;
  const shipDef = SHIP_BY_ID.get(defId);
  const wholeShipFile = WHOLE_SHIP_FILE_BY_DEF[defId];
  if (wholeShipFile && partsLibrary.REQUIRED_WHOLE_SHIP_DEF_IDS.includes(defId)) {
    // Packaged whole-ship bodies bake their dressing and — since the fleet went Forge —
    // integrate their hardpoints too: fitted kit records never mount on these hulls
    // (hullIntegratesHardpoints gates the composition), so the demand is the body alone.
    return { hull: [wholeShipFile] };
  }
  const seed = fixtureHash(`${entity.id}|${defId}|${entity.factionId || ''}`);
  const regularHulls = partsLibrary.PART_LIBRARY_CONTRACT.slots.hull
    .filter((file) => !file.startsWith('wholeships/'));
  const role = String(shipDef && shipDef.role || '').toLowerCase();
  const heavy = (entity.radius || 0) >= 18 || role.includes('freighter')
    || role.includes('miner') || role.includes('capital');
  const slots = {
    hull: [HULL_BY_DEF_ID[defId]
      || regularHulls[((seed ^ fixtureHash('hull')) >>> 0) % regularHulls.length]],
    cockpit: [fixtureSeededFile('cockpit', seed)],
    engine: [ENGINE_BY_DEF_ID[defId] || 'engines/engine_ion_small.glb'],
    fin: [fixtureSeededFile('fin', seed)],
  };
  const weapons = fixtureWeaponFiles(entity, shipDef);
  const pods = fixturePodFiles(entity, shipDef);
  if (weapons.length) slots.weapon = weapons;
  if (pods.length) slots.pod = pods;
  slots.gear = [heavy ? 'gear/skid_quad.glb' : 'gear/skid_trio.glb'];
  const greebles = fixtureGreebleFiles(entity, shipDef);
  if (greebles.length) slots.greeble = greebles;
  return slots;
}

function fixtureRecord(url) {
  const geometry = new THREE.BoxGeometry(1, 0.5, 0.5);
  const material = new THREE.MeshStandardMaterial({ color: 0x8090a0, roughness: 0.7, metalness: 0.3 });
  return {
    url,
    assetId: WHOLE_SHIP_ASSET_ID_BY_FILE[relativeFile(url)] || `FIXTURE_${url}`,
    bounds: { min: [-0.5, -0.25, -0.25], max: [0.5, 0.25, 0.25], size: [1, 0.5, 0.5], center: [0, 0, 0] },
    primitives: [{
      key: `${url}#fixture`,
      name: 'LOD0_Body',
      geometry,
      material,
      matrix: new THREE.Matrix4(),
      tags: Object.freeze({ lod: 'lod0', tint: 'hull' }),
    }],
    markers: [],
  };
}

function fallbackShip() {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  hull.add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 0.5), new THREE.MeshBasicMaterial()));
  root.add(hull);
  root.userData.hull = hull;
  return root;
}

function relativeFile(url) {
  return String(url).replace(/\\/g, '/').replace(RELEASE_ROOT, '');
}

function flattenUnique(slotMap) {
  return [...new Set(Object.values(slotMap || {}).flat().map(relativeFile))].sort();
}

const complexityCache = new Map();
function releaseGlbComplexity(file) {
  let cached = complexityCache.get(file);
  if (cached) return cached;
  const bytes = readFileSync(new URL(`../assets/ships/release/parts/${file}`, import.meta.url));
  assert.equal(bytes.readUInt32LE(0), 0x46546c67, `${file} must be a binary glTF`);
  const jsonLength = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString().replace(/[\0\s]+$/, ''));
  let triangles = 0;
  for (const mesh of gltf.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      if ((primitive.mode ?? 4) !== 4) continue;
      const accessorIndex = primitive.indices ?? (primitive.attributes && primitive.attributes.POSITION);
      triangles += Math.floor(((gltf.accessors && gltf.accessors[accessorIndex] || {}).count || 0) / 3);
    }
  }
  cached = { compressedBytes: bytes.length, textureRefs: (gltf.textures || []).length, triangles };
  complexityCache.set(file, cached);
  return cached;
}

function releasePlanComplexity(slotMap) {
  const total = { compressedBytes: 0, textureRefs: 0, triangles: 0 };
  for (const file of flattenUnique(slotMap)) {
    const row = releaseGlbComplexity(file);
    for (const key of Object.keys(total)) total[key] += row[key];
  }
  return total;
}

const PROFESSIONAL_ENTITY_ADMISSION_BUDGET = Object.freeze({
  // This is an incremental residency/admission ceiling, not an art-quality cap: assets retain their
  // authored LODs and textures, while one entity cannot monopolize a 60 Hz frame with a family dump.
  // 2026-09-26: the Sep-19 Helios remaster shipped the kestrel flagship's catalog admission at
  // 33.0 MiB compressed — the pin is set above measured truth so it stays a ceiling, not a tautology.
  compressedBytes: 36 * 1024 * 1024,
  // Same remaster: the runtime weapon-branches entity references 72 textures.
  textureRefs: 80,
  triangles: 100_000,
});

function fullModularFamilyComplexity() {
  // The family is the whole authored contract — packaged whole-ship bodies included. An entity's
  // demand plan must stay a small slice of that catalog, not merely of the modular subset.
  const files = Object.entries(partsLibrary.PART_LIBRARY_CONTRACT.slots)
    .filter(([slot]) => slot !== 'place')
    .flatMap(([, slotFiles]) => slotFiles);
  return releasePlanComplexity({ family: files });
}

async function composeWithFixtureLoader(entity) {
  const renderer = {};
  const scene = new THREE.Scene();
  const requests = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const loadAuthoredPart = async (url) => {
    requests.push(url);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await Promise.resolve();
    inFlight--;
    return fixtureRecord(url);
  };

  await partsLibrary.preloadAuthoredPartLibrary(renderer, { releaseMode: true, loadAuthoredPart });
  const boundary = partsLibrary.wrapShipWithAuthoredParts(entity, fallbackShip(), {
    releaseMode: true,
    loadAuthoredPart,
  });
  entity.mesh = boundary;
  scene.add(boundary);
  boundary.userData.requestAuthoredUpgrade(renderer, scene);

  for (let turn = 0; turn < 20 && boundary.userData.authoredAssetState !== 'authored'; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  assert.equal(boundary.userData.authoredAssetState, 'authored');
    assert.equal(boundary.userData.authoredPreparePhase, undefined, 'settled wait restores existing phase semantics');

  const demandRequests = requests.map(relativeFile).filter((file) => !BOOT_FILES.has(file));
  const result = {
    plan: partsLibrary.authoredPreloadPlanForEntity(entity),
    requested: [...new Set(demandRequests)].sort(),
    used: flattenUnique(boundary.userData.authoredSlots),
    slots: Object.fromEntries(Object.entries(boundary.userData.authoredSlots)
      .map(([slot, urls]) => [slot, urls.map(relativeFile)])),
    maxInFlight,
  };
  partsLibrary.invalidatePartsLibraryCaches(renderer);
  return result;
}

test('modular demand plans contain exactly the deterministic authored files the composition uses', async () => {
  const results = [];
  for (const source of MODULAR_CASES) {
    const entity = structuredClone(source);
    results.push({ id: entity.id, ...(await composeWithFixtureLoader(entity)) });
  }

  const fingerprintIds = new Set(FINGERPRINT_CASES.map((entity) => entity.id));
  assert.deepEqual(results.filter((result) => fingerprintIds.has(result.id))
    .map(({ id, slots }) => ({ id, slots })), PRE_CHANGE_VISUAL_FINGERPRINTS,
    'exact demand must preserve the pre-change seed-to-part visual fingerprints byte-for-byte');

  for (const result of results) {
    const source = MODULAR_CASES.find((entity) => entity.id === result.id);
    assert.deepEqual(result.slots, independentExpectedSlots(source),
      `${result.id} composition must retain the independent pre-change selection contract`);
    assert.deepEqual(result.requested, result.used.filter((file) => !BOOT_FILES.has(file)),
      `${result.id} must not decode or retain authored files absent from its final composition`);
    assert.deepEqual(flattenUnique(result.plan), result.used,
      `${result.id} pure demand plan must predict the live composition exactly`);
    assert.equal(result.maxInFlight, 1, `${result.id} must preserve serial decode admission`);
  }

  const wasp = results.find((result) => result.id === 'patrol-1');
  assert.ok(wasp.requested.length < 16, `ordinary Wasp demand must be far below the former 34 files; got ${wasp.requested.length}`);

  const fullFamily = fullModularFamilyComplexity();
  for (const result of results) {
    const workload = releasePlanComplexity(result.plan);
    assert.ok(workload.compressedBytes <= PROFESSIONAL_ENTITY_ADMISSION_BUDGET.compressedBytes,
      `${result.id} exact admission is ${(workload.compressedBytes / 1048576).toFixed(1)} MiB compressed`);
    assert.ok(workload.textureRefs <= PROFESSIONAL_ENTITY_ADMISSION_BUDGET.textureRefs,
      `${result.id} exact admission references ${workload.textureRefs} textures`);
    assert.ok(workload.triangles <= PROFESSIONAL_ENTITY_ADMISSION_BUDGET.triangles,
      `${result.id} exact admission decodes ${workload.triangles} triangles`);
    assert.ok(workload.compressedBytes <= fullFamily.compressedBytes * 0.40,
      `${result.id} must avoid at least 60% of the former family compressed workload`);
    assert.ok(workload.textureRefs <= fullFamily.textureRefs * 0.45,
      `${result.id} must avoid at least 55% of the former family texture workload`);
    assert.ok(workload.triangles <= fullFamily.triangles * 0.60,
      `${result.id} must avoid at least 40% of the former family geometry workload`);
  }

});

test('whole-ship demand remains a one-file path', () => {
  const entity = {
    id: 'hostile-body', type: 'ship', factionId: 'faction_pirate',
    data: { defId: 'ship_wasp', lootTableId: 'wasp_swarmer' },
  };
  assert.deepEqual(partsLibrary.authoredPreloadPlanForEntity(entity), {
    hull: ['wholeships/ashline_dart.glb'],
  });
});

test('authored preload memo reselects a stormshift receiver when its work itinerary is stamped', () => {
  const entity = {
    id: 'late-stamped-stormshift-receiver',
    type: 'ship',
    alive: true,
    data: { trafficRole: 'stormshift_receiver', worldRecordId: 'anvil:receiver' },
  };

  const beforeWorkItinerary = partsLibrary.authoredPreloadPlanForEntity(entity, { requiredWholeShip: true });
  assert.deepEqual(beforeWorkItinerary.hull, ['wholeships/helios_span.glb'],
    'a role without its owning work itinerary keeps the ordinary hauler hull');

  entity.data.itinerary = { kind: 'anvil_work', role: 'receiver' };
  const receiverPlan = partsLibrary.authoredPreloadPlanForEntity(entity, { requiredWholeShip: true });
  assert.deepEqual(receiverPlan.hull, ['wholeships/ship_stormshift_receiver_v01.glb'],
    'the complete predicate input must invalidate the earlier memoized plan');
});

test('concurrent entity demands merge into one serial renderer admission lane', async () => {
  const renderer = {};
  const loads = new Map();
  let inFlight = 0;
  let maxInFlight = 0;
  const loadAuthoredPart = async (url) => {
    loads.set(url, (loads.get(url) || 0) + 1);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 2));
    inFlight--;
    return fixtureRecord(url);
  };
  const options = { releaseMode: true, loadAuthoredPart };
  await partsLibrary.preloadAuthoredPartLibrary(renderer, options);

  const dart = { id: 'dart-a', type: 'ship', data: { defId: 'ship_wasp', lootTableId: 'wasp_swarmer' } };
  const lode = { id: 'lode-a', type: 'ship', data: { defId: 'ship_bastion', lootTableId: 'bruiser_brawler' } };
  const [dartLibrary, lodeLibrary] = await Promise.all([
    partsLibrary.preloadAuthoredAssetsForEntity(renderer, dart, options),
    partsLibrary.preloadAuthoredAssetsForEntity(renderer, lode, options),
  ]);
  const repeatedDartLibrary = await partsLibrary.preloadAuthoredAssetsForEntity(renderer, dart, options);

  assert.equal(dartLibrary, lodeLibrary);
  assert.equal(lodeLibrary, repeatedDartLibrary);
  assert.equal(maxInFlight, 1, 'all entity plans sharing a renderer must admit one decode at a time');
  const dartUrl = `${RELEASE_ROOT}wholeships/ashline_dart.glb`;
  const lodeUrl = `${RELEASE_ROOT}wholeships/ashline_lode.glb`;
  assert.equal(loads.get(dartUrl), 1, 'overlapping and repeated Dart demand must decode once');
  assert.equal(loads.get(lodeUrl), 1, 'overlapping Lode demand must decode once');
  const retained = (repeatedDartLibrary.get('hull') || []).map((record) => record.url);
  assert.ok(retained.includes(dartUrl), 'merged hull slot must retain Dart');
  assert.ok(retained.includes(lodeUrl), 'merged hull slot must retain Lode');
  partsLibrary.invalidatePartsLibraryCaches(renderer);
});

test('an evicted matching authored record is reloaded before a repeated entity plan resolves', async () => {
  const renderer = {};
  const loads = new Map();
  const loadAuthoredPart = async (url) => {
    loads.set(url, (loads.get(url) || 0) + 1);
    const record = fixtureRecord(url);
    record.residency = {
      key: `${url}::fixture`,
      generation: loads.get(url),
      state: 'resident',
    };
    return record;
  };
  const options = { releaseMode: true, loadAuthoredPart };
  const wasp = {
    id: 'continue-wasp', type: 'ship', alive: true, team: 0,
    factionId: 'faction_free', radius: 12, data: { defId: 'ship_wasp' },
  };
  const hullFile = partsLibrary.authoredPreloadPlanForEntity(wasp).hull[0];
  const hullUrl = `${RELEASE_ROOT}${hullFile}`;

  await partsLibrary.preloadAuthoredPartLibrary(renderer, options);
  const firstLibrary = await partsLibrary.preloadAuthoredAssetsForEntity(renderer, wasp, options);
  const evictedHull = (firstLibrary.get('hull') || []).find((record) => record.url === hullUrl);
  assert.ok(evictedHull, 'the initial Wasp request must install its authored hull record');
  assert.equal(loads.get(hullUrl), 1, 'the initial Wasp request must decode its hull once');

  evictedHull.residency.state = 'evicted';
  const continuedLibrary = await partsLibrary.preloadAuthoredAssetsForEntity(renderer, wasp, options);
  const matchingHulls = (continuedLibrary.get('hull') || []).filter((record) => record.url === hullUrl);

  assert.equal(continuedLibrary, firstLibrary, 'repeated demand must update the renderer library in place');
  assert.equal(loads.get(hullUrl), 2,
    'an evicted URL match must miss the loaded-plan check and trigger a fresh decode');
  assert.equal(matchingHulls.length, 1,
    'the fresh resident record must replace, rather than accumulate beside, the evicted generation');
  assert.notEqual(matchingHulls[0], evictedHull, 'Continue must not reuse the disposed blueprint record');
  assert.equal(matchingHulls[0].residency.state, 'resident');
  partsLibrary.invalidatePartsLibraryCaches(renderer);
});

for (const stalePipeline of [false, true]) {
test(`a resolved authored ship ${stalePipeline?'cannot overwrite a newer admission phase':'still awaits exact pipeline admission before publication'}`, async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const entity = {
    id: 'resolved-mule-pipeline-gate',
    type: 'ship',
    alive: true,
    team: 2,
    factionId: 'faction_union',
    radius: 20,
    pos: { x: 0, z: 0 },
    data: { defId: 'ship_mule', sectorId: 'sector_helios_prime' },
  };
  const loadAuthoredPart = async (url) => fixtureRecord(url);
  const options = { releaseMode: true, loadAuthoredPart };

  await partsLibrary.preloadAuthoredPartLibrary(renderer, options);
  await partsLibrary.preloadAuthoredAssetsForEntity(renderer, entity, options);

  const priorWindow = globalThis.window;
  const priorRaf = globalThis.requestAnimationFrame;
  const priorScheduler = globalThis.scheduler;
  const scheduledFrames = [];
  let compiledRoot = null;
  let residentRoot = null;
  let releasePipeline;
  let releaseResidency;
  const pipelineGate = new Promise((resolve) => { releasePipeline = resolve; });
  const residencyGate = new Promise((resolve) => { releaseResidency = resolve; });
  globalThis.requestAnimationFrame = (callback) => {
    scheduledFrames.push(callback);
    return scheduledFrames.length;
  };
  // The pumped frame channel never yields the real event loop, so production's
  // background-priority compose resume must join the same queue or it never runs.
  globalThis.scheduler = {
    postTask: (callback) => { scheduledFrames.push(callback); return scheduledFrames.length; },
  };
  globalThis.window = {
    SF: {
      state: {
        mode: 'flight',
        player: null,
        world: { currentSectorId: 'sector_helios_prime' },
        render: {
          scene,
          compileObjectPipelines(root) {
            compiledRoot = root;
            return pipelineGate;
          },
          prepareAuthoredGpuResidency(root) {
            residentRoot = root;
            return residencyGate;
          },
        },
      },
    },
  };

  try {
    const fallback = fallbackShip();
    // Live ships mount a zero-draw admission substrate, which is what mayComposeAuthoredShipLive
    // lets compose during flight; a plain visible fallback would be gated to procedural-settled.
    fallback.userData.authoredAdmissionSubstrate = true;
    const boundary = partsLibrary.wrapShipWithAuthoredParts(entity, fallback, options);
    entity.mesh = boundary;
    scene.add(boundary);
    const upgradeDone = boundary.userData.requestAuthoredUpgrade(renderer, scene);

    assert.equal(boundary.userData.authoredAssetState, 'loading');
    assert.equal(boundary.children.includes(fallback), true,
      'a decoded cache hit must remain unpublished until its exact material programs are ready');
    assert.equal(scheduledFrames.length, 1, 'resolved plans still use the frame-bounded admission queue');

    scheduledFrames.shift()();
    // The resume rides the pumped frame queue (rAF and background-priority postTask land in
    // scheduledFrames), so each wait turn drains it before settling microtasks.
    for (let turn = 0; turn < 50 && !compiledRoot; turn++) {
      while (scheduledFrames.length) scheduledFrames.shift()();
      await Promise.resolve();
    }

    assert.ok(compiledRoot, 'the resolved composition must enter the exact GPU pipeline compiler');
    assert.equal(boundary.userData.authoredAssetState, 'compiling-pipelines');
    assert.equal(boundary.userData.authoredPreparePhase, 'preparing-pipelines:root=renderer-compile-chain;pendingPools=0');
    assert.equal(boundary.children.includes(fallback), true,
      'pipeline work cannot publish the authored root early');
    assert.equal(compiledRoot.parent, null, 'pipeline admission compiles the detached authored root');

    if (stalePipeline) {
      boundary.userData.admissionEpoch = (boundary.userData.admissionEpoch || 0) + 1;
      boundary.userData.authoredPreparePhase = 'newer-owner-phase';
      releasePipeline({ skipped:false });releaseResidency({ skipped:false });
      let settled=false;upgradeDone.then(()=>{settled=true;});
      for(let turn=0;turn<150&&!settled;turn++){
        while(scheduledFrames.length)scheduledFrames.shift()();await Promise.resolve();
      }
      assert.equal(settled,true);await upgradeDone;
      assert.equal(boundary.userData.authoredPreparePhase,'newer-owner-phase');
      assert.notEqual(boundary.userData.authoredAssetState,'authored');
      return;
    }
    releasePipeline({ skipped: false, programCount: 1 });
    for (let turn = 0; turn < 50 && !residentRoot; turn++) {
      while (scheduledFrames.length) scheduledFrames.shift()();
      await Promise.resolve();
    }

    assert.equal(residentRoot, compiledRoot,
      'the exact compiled root must enter texture residency before publication');
    assert.equal(boundary.userData.authoredAssetState, 'compiling-pipelines');
    assert.equal(boundary.userData.authoredPreparePhase, 'preparing-pipelines:root=gpu-residency;pendingPools=0');
    assert.equal(boundary.children.includes(fallback), true,
      'pipeline readiness alone cannot publish a root whose hidden LOD textures are not resident');

    releaseResidency({ skipped: false, textures: 3 });
    for (let turn = 0; turn < 50 && boundary.userData.authoredAssetState !== 'authored'; turn++) {
      while (scheduledFrames.length) scheduledFrames.shift()();
      await Promise.resolve();
    }

    assert.equal(boundary.userData.authoredAssetState, 'authored');
    assert.equal(boundary.userData.authoredPreparePhase, undefined, 'settled wait restores existing phase semantics');
    assert.equal(boundary.children.includes(fallback), false);
    assert.equal(boundary.children.includes(compiledRoot), true,
      'the exact compiled root is the one atomically published');
  } finally {
    if (priorRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = priorRaf;
    if (priorScheduler === undefined) delete globalThis.scheduler;
    else globalThis.scheduler = priorScheduler;
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
    partsLibrary.invalidatePartsLibraryCaches(renderer);
  }
});

}

// PQ-033.02 v6 warning class "whole-ship LOD demotion failed … release mode
// requires …": the demotion's residency owner can die while the scoped
// whole-ship-lod-family preload is in flight; the owner's loads resolve null by
// design and the resident-only slot rewrite can leave the library without the
// required body. ensureEntityLibrary must reject with the established
// owner-inactive signal (handleAuthoredBoundaryAdmissionError and the demotion
// owner-gone classifier both log it informationally and retry later) — never
// resolve an incomplete library for compose to throw over.

test('an owner that dies mid-preload aborts the whole-ship demand instead of resolving an incomplete library', async () => {
  const lod1File = 'wholeships/massline_express_liner_v1_lod1.glb';
  const expressMule = {
    id: 'express-mule', type: 'ship', alive: true, team: 2, radius: 20,
    data: { defId: 'ship_mule', trafficRole: 'express' },
  };

  // Case A — the scoped family library was evicted before the loop began
  // (bootstrap plan empty): the inactive owner must abort, not resolve a
  // library with zero whole-ship records.
  {
    const renderer = {};
    const options = {
      releaseMode: true,
      loadAuthoredPart: async () => { throw new Error('an evicted library must not decode'); },
      requiredWholeShip: true,
      forceWholeShipFile: lod1File,
      libraryScope: 'whole-ship-lod-family',
      residencyRole: 'whole-ship-lod-family',
      bootstrapPlan: {},
      isResidencyOwnerActive: () => false,
    };
    const plan = partsLibrary.authoredPreloadPlanForEntity(expressMule, options);
    assert.deepEqual(plan, { hull: [lod1File] },
      'the v6 express-mule demotion identity must demand the lod1 massline body');
    await assert.rejects(
      partsLibrary.preloadAuthoredAssetsForEntity(renderer, expressMule, options),
      /owner became inactive/,
      'an inactive owner with an unsatisfied plan must abort, not resolve an incomplete library',
    );
    partsLibrary.invalidatePartsLibraryCaches(renderer);
  }

  // Case B — the body decoded while the owner lived, then the owner died and
  // the sweep released it before the admission loop: same abort, and the load
  // path itself must never be re-entered by a dead owner.
  {
    const renderer = {};
    let ownerActive = true;
    const loadedRecords = new Map();
    const options = {
      releaseMode: true,
      loadAuthoredPart: async (url) => {
        assert.equal(ownerActive, true, 'a dead owner must not re-enter the decode path');
        const record = fixtureRecord(url);
        record.residency = { state: 'resident' };
        loadedRecords.set(url, record);
        // The boundary dies while its demotion preload is still decoding.
        ownerActive = false;
        return record;
      },
      requiredWholeShip: true,
      forceWholeShipFile: lod1File,
      libraryScope: 'whole-ship-lod-family',
      residencyRole: 'whole-ship-lod-family',
      bootstrapPlan: { hull: [lod1File] },
      isResidencyOwnerActive: () => {
        // The soft-cap sweep drops the dead owner's retains; the first liveness
        // probe after the death observes the post-sweep library.
        if (!ownerActive) {
          for (const record of loadedRecords.values()) record.residency = { state: 'released' };
        }
        return ownerActive;
      },
    };
    await assert.rejects(
      partsLibrary.preloadAuthoredAssetsForEntity(renderer, expressMule, options),
      /owner became inactive/,
      'a body released by the owner-gone sweep must abort the preload, not compose blind',
    );
    partsLibrary.invalidatePartsLibraryCaches(renderer);
  }
});

test('a superseded or incompletely admitted whole-ship sibling leaves the drawn hull attached', async (t) => {
  const renderer = {};
  const scene = new THREE.Scene();
  const boundary = new THREE.Group();
  const original = new THREE.Group();
  boundary.add(original);
  scene.add(boundary);
  const ship = { id: 27, type: 'ship', alive: true, team: 1, radius: 20, data: { defId: 'ship_atlas' } };
  const gates = Array.from({ length: 3 }, () => ({ started: Promise.withResolvers(), receipt: Promise.withResolvers() }));
  let nextCompile = 0;
  t.after(() => {
    for (const gate of gates) gate.receipt.resolve({ skipped: false });
    boundary.userData.disposeWholeShipLodRetained?.();
    partsLibrary.invalidatePartsLibraryCaches(renderer);
  });
  assert.equal(partsLibrary.installWholeShipLodFamilyController(boundary, ship, null, {
    renderer, scene, releaseMode: true, loadAuthoredPart: async (url) => fixtureRecord(url),
    prepareAuthoredPipelines(root) {
      const gate = gates[nextCompile++];
      gate.started.resolve(root);
      return gate.receipt.promise;
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
  }), true);

  async function request(level, gate) {
    boundary.userData.updateLod(level);
    const run = boundary.userData.wholeShipLodTransitionPromise;
    assert.ok(run);
    const root = await Promise.race([
      gate.started.promise,
      run.then(() => assert.fail('LOD transition ended before compiling its sibling')),
    ]);
    assert.equal(root.visible, false, 'the requested sibling stays hidden during native admission');
    return { run, root };
  }

  const first = await request('lod1', gates[0]);
  const second = await request('lod2', gates[1]);
  gates[0].receipt.resolve({ skipped: false });
  await first.run;
  assert.equal(first.root.parent, null);
  assert.equal(original.parent, boundary);
  assert.equal(boundary.userData.wholeShipLodTransitionPromise, second.run);

  gates[1].receipt.resolve({ skipped: false, results: [{ readinessTimedOut: true }] });
  await second.run;
  assert.equal(original.parent, boundary, 'incomplete exact compile must retain the drawn hull');
  assert.equal(original.visible, true);
  assert.equal(second.root.parent, null);
  assert.equal(boundary.userData.wholeShipLodRoots.lod2, undefined);

  const retry = await request('lod2', gates[2]);
  gates[2].receipt.resolve({ skipped: false });
  await retry.run;
  assert.equal(retry.root.parent, boundary, 'successful admission publishes the retry');
  assert.equal(original.parent, null);
});

for (const evicted of [false,true]) {
 test(`a ${evicted?'nonresident':'resident'} current plan ${evicted?'joins':'does not wait behind'} unrelated serial decode`,async()=>{
  const renderer={},loads=[];let releaseCold,startedCold;
  const coldGate=new Promise(resolve=>{releaseCold=resolve;});
  const started=new Promise(resolve=>{startedCold=resolve;});
  const warm={id:'warm-mule',type:'ship',alive:true,data:{defId:'ship_mule'}};
  const cold={id:'cold-pelican',type:'ship',alive:true,data:{defId:'ship_pelican'}};
  const warmFile=partsLibrary.authoredPreloadPlanForEntity(warm).hull[0];
  const coldFile=partsLibrary.authoredPreloadPlanForEntity(cold).hull[0];
  const options={releaseMode:true,loadAuthoredPart:async url=>{
   loads.push(url);if(url.endsWith(coldFile)){startedCold();await coldGate;}
   const record=fixtureRecord(url);record.residency={state:'resident'};return record;
  }};
  let coldDemand,warmDemand;
  try {
   await partsLibrary.preloadAuthoredPartLibrary(renderer,options);
   const library=await partsLibrary.preloadAuthoredAssetsForEntity(renderer,warm,options);
   const warmRecord=library.get('hull').find(row=>row.url.endsWith(warmFile));
   if(evicted)warmRecord.residency.state='evicted';
   coldDemand=partsLibrary.preloadAuthoredAssetsForEntity(renderer,cold,options);await started;
   let settled=false;
   warmDemand=partsLibrary.preloadAuthoredAssetsForEntity(renderer,warm,{...options,admissionVisible:true}).then(value=>{settled=true;return value;});
   for(let i=0;i<40;i++)await Promise.resolve();
   assert.equal(settled,!evicted,'only an already-resident exact plan avoids serial decode admission');
   assert.equal(loads.filter(url=>url.endsWith(warmFile)).length,1,'a queued reload cannot overlap the active cold decode');
   releaseCold();assert.equal(await warmDemand,library);await coldDemand;
   assert.equal(loads.filter(url=>url.endsWith(warmFile)).length,evicted?2:1);
  }finally{releaseCold();await Promise.allSettled([coldDemand,warmDemand]);partsLibrary.invalidatePartsLibraryCaches(renderer);}
 });
}

for (const scenario of ['pending-old', 'failed-old', 'late-failed-old', 'failed-current', 'cancelled-owner']) {
test(`current identity owns admission independently of speculative work: ${scenario}`, async () => {
  const renderer = {}, scene = new THREE.Scene(), frames = [];
  const entity = {id:'changing-prefetch',type:'ship',alive:true,team:2,factionId:'faction_union',radius:20,
    pos:{x:0,z:0},activity:{presentationTier:'R0_GLASS'},data:{defId:'ship_mule',sectorId:'sector_helios_prime'}};
  let releaseOld, rejectOld, oldStarted=false, compiled=null, releasePipeline, ownerActive=true, currentFailed=false;
  const oldGate=new Promise((resolve,reject)=>{releaseOld=resolve;rejectOld=reject;});
  const pipelineGate=new Promise(resolve=>{releasePipeline=resolve;});
  const oldEntity={...entity,data:{...entity.data,defId:'ship_pelican'}};
  const oldFiles=new Set(flattenUnique(partsLibrary.authoredPreloadPlanForEntity(oldEntity)));
  const currentFiles=new Set(flattenUnique(partsLibrary.authoredPreloadPlanForEntity(entity)));
  const loadAuthoredPart=async url=>{if(oldFiles.has(relativeFile(url))){oldStarted=true;await oldGate;}
    if(scenario==='failed-current'&&currentFiles.has(relativeFile(url))){currentFailed=true;throw new Error('exact-current-plan-failed');}
    return fixtureRecord(url);};
  const options={releaseMode:true,loadAuthoredPart,isResidencyOwnerActive:()=>ownerActive};
  await partsLibrary.preloadAuthoredPartLibrary(renderer,options);
  if(scenario!=='failed-current')await partsLibrary.preloadAuthoredAssetsForEntity(renderer,entity,options);
  const previous={window:globalThis.window,raf:globalThis.requestAnimationFrame,scheduler:globalThis.scheduler};
  globalThis.requestAnimationFrame=fn=>{frames.push(fn);return frames.length;};
  globalThis.scheduler={postTask:fn=>{frames.push(fn);return frames.length;}};
  globalThis.window={SF:{state:{mode:'flight',entities:new Map([[entity.id,entity]]),world:{currentSectorId:'sector_helios_prime'},render:stageLoadSession({scene,'paint.firstPlayableFrameAt':1,
    compileObjectPipelines(root){compiled=root;return pipelineGate;},prepareAuthoredGpuResidency(){return {skipped:false};}})}}};
  let done;
  const pump=async n=>{for(let i=0;i<n;i++){const pending=frames.splice(0);for(const fn of pending)fn();await Promise.resolve();}};
  try {
    entity.data.defId='ship_pelican';
    const fallback=fallbackShip();fallback.userData.authoredAdmissionSubstrate=true;
    const boundary=partsLibrary.wrapShipWithAuthoredParts(entity,fallback,options);entity.mesh=boundary;scene.add(boundary);
    done=boundary.userData.requestAuthoredUpgrade(renderer,scene);
    assert.equal(partsLibrary.holdAuthoredUpgradeQueueForFirstFlight(scene),true);
    for(let i=0;i<100&&!oldStarted;i++)await Promise.resolve();
    assert.equal(oldStarted,true,'real queued prefetch must start its old exact plan before admission');
    if(scenario==='failed-current'){releaseOld();for(let i=0;i<150;i++)await Promise.resolve();}
    entity.data.defId='ship_mule';
    if(scenario==='failed-old')rejectOld(new Error('obsolete-prefetch-failed'));
    await pump(250);
    if(scenario==='failed-current'){
      assert.equal(compiled,null,'successful old decode cannot replace failed current plan');
      assert.notEqual(boundary.userData.authoredAssetState,'authored');
      assert.equal(currentFailed,true,'the exact current plan error must be reached');
      assert.equal(boundary.userData.authoredAssetState,'unavailable');
      return;
    }
    assert.ok(compiled,'current resident plan must reach its real pipeline gate without the obsolete prefetch');
    assert.equal(boundary.userData.authoredPreparePhase,'preparing-pipelines:root=renderer-compile-chain;pendingPools=0');
    assert.notEqual(boundary.userData.authoredAssetState,'authored','pipeline remains authoritative');
    if(scenario==='cancelled-owner'){ownerActive=false;entity.alive=false;boundary.userData.authoredPreparePhase='retired-owner-phase';}
    releasePipeline({skipped:false});await pump(200);
    if(scenario==='cancelled-owner'){assert.notEqual(boundary.userData.authoredAssetState,'authored');assert.equal(boundary.userData.authoredPreparePhase,'retired-owner-phase');return;}
    assert.equal(boundary.userData.authoredAssetState,'authored');
    assert.deepEqual(flattenUnique(boundary.userData.authoredSlots),flattenUnique(partsLibrary.authoredPreloadPlanForEntity(entity)));
    if(scenario==='pending-old'){
      await done;
      const children=[...boundary.children],phase=boundary.userData.authoredPreparePhase;
      releaseOld();await pump(150);
      assert.equal(boundary.userData.authoredAssetState,'authored');
      assert.deepEqual(boundary.children,children,'settled admission must fence late speculative completion without queue cancellation');
      assert.equal(boundary.userData.authoredPreparePhase,phase);
    }
    if(scenario==='late-failed-old'){
      rejectOld(new Error('obsolete-prefetch-failed-after-publication'));
      await pump(100);await new Promise(resolve=>setTimeout(resolve,0));
      assert.equal(boundary.userData.authoredAssetState,'authored','late speculative failure cannot revoke current authored success');
    }
  } finally {
    partsLibrary.cancelAuthoredUpgradeQueue(scene,'fixture-cleanup');
    releaseOld();releasePipeline({skipped:false});await pump(500);
    partsLibrary.invalidatePartsLibraryCaches(renderer);
    if(previous.window===undefined)delete globalThis.window;else globalThis.window=previous.window;
    if(previous.raf===undefined)delete globalThis.requestAnimationFrame;else globalThis.requestAnimationFrame=previous.raf;
    if(previous.scheduler===undefined)delete globalThis.scheduler;else globalThis.scheduler=previous.scheduler;
  }
});

}

test('the prepared Seed Ark publishes after first paint when it is in view', async () => {
  const renderer = {};
  const scene = new THREE.Scene();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const ark = {
    id: 628, type: 'ship', alive: true, occupantGeneration: 97, radius: 21.15,
    pos: { x: 9000, z: 9000 },
    data: { defId: 'ship_hawser', authoredAssetId: 'SF_SHIP_ILEX_ARK', persistenceOwner: 'ilexArk' },
  };
  let releasePublication;
  const publication = new Promise(resolve => { releasePublication = resolve; });
  const state = {
    mode: 'loading', playerId: player.id, camera: { zoom: 144 },
    entities: new Map([[player.id, player], [ark.id, ark]]), entityList: [player, ark],
    world: { currentSectorId: 'sector_tethys_junction' },
    render: stageLoadSession({
      scene, renderer, admissionRunGeneration: 1, 'holds.graphPublicationFrozen': true,
      'holds.waitForGraphPublicationRelease': () => publication,
      compileObjectPipelines: async () => ({ skipped: false }),
      prepareAuthoredGpuResidency: async () => ({ skipped: false }),
    }),
  };
  const loadAuthoredPart = async url => {
    const record = fixtureRecord(url);
    if (relativeFile(url) === 'wholeships/ilex_ark.glb') {
      record.assetId = 'SF_SHIP_ILEX_ARK';
      record.markers = Array.from({ length: 6 }, (_, index) => ({
        name: `MOTION_ILEX_VAULT_${index + 1}`, matrix: new THREE.Matrix4(), tags: {},
      }));
    }
    return record;
  };
  const options = { releaseMode: true, loadAuthoredPart };
  const frames = [];
  const oldRaf = globalThis.requestAnimationFrame;
  const oldScheduler = globalThis.scheduler;
  globalThis.requestAnimationFrame = fn => { frames.push(fn); return frames.length; };
  globalThis.scheduler = { postTask: fn => { frames.push(fn); return frames.length; } };
  const pump = async count => {
    for (let step = 0; step < count; step++) {
      for (const fn of frames.splice(0)) fn();
      await Promise.resolve();
    }
  };
  const unbind = partsLibrary.bindAuthoredPartsRuntime(renderer, scene, () => state);
  let completion;
  try {
    await partsLibrary.preloadAuthoredPartLibrary(renderer, options);
    const fallback = fallbackShip();
    fallback.userData.authoredAdmissionSubstrate = true;
    const boundary = partsLibrary.wrapShipWithAuthoredParts(ark, fallback, options);
    Object.assign(boundary.userData, {
      presentationEntityId: ark.id, presentationOccupantGeneration: ark.occupantGeneration,
      presentationEntityType: ark.type,
    });
    ark.mesh = boundary;
    scene.add(boundary);
    completion = boundary.userData.requestAuthoredUpgrade(renderer, scene);
    await pump(300);
    assert.equal(boundary.userData.authoredPreparePhase, 'awaiting-publication');
    ark.pos.x = 42;
    ark.pos.z = 0;
    await pump(20);
    assert.notEqual(boundary.userData.authoredAssetState, 'authored', 'the first picture still owns loading');
    ark.pos.x = 9000;
    state.mode = 'flight';
    getLoadSession(state.render).paint.firstPlayableFrameAt = 1;
    await pump(20);
    assert.notEqual(boundary.userData.authoredAssetState, 'authored', 'off-camera preparation remains parked');
    ark.pos.x = 42;
    await pump(120);
    assert.equal(boundary.userData.authoredAssetState, 'authored', 'visible Ark publishes without releasing the frozen graph');
    assert.equal(getLoadSession(state.render).holds.graphPublicationFrozen, true);
    assert((await completion).result);
  } finally {
    partsLibrary.cancelAuthoredUpgradeQueue(scene);
    getLoadSession(state.render).holds.graphPublicationFrozen = false;
    releasePublication();
    await pump(120);
    await completion;
    unbind();
    partsLibrary.invalidatePartsLibraryCaches(renderer);
    if (oldRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = oldRaf;
    if (oldScheduler === undefined) delete globalThis.scheduler;
    else globalThis.scheduler = oldScheduler;
  }
});

test('pipeline substage observation reports actual waits and cannot change success or error', async () => {
  for (const broken of [false, true]) {
    const phases=[];let releaseCompile,releaseResidency;
    const compile=new Promise(r=>{releaseCompile=r;}),residency=new Promise(r=>{releaseResidency=r;});
    const options={prepareAuthoredPipelines:()=>compile,prepareAuthoredGpuResidency:()=>residency};
    Object.defineProperty(options,'onAuthoredPipelinePhase',{get(){throw new Error('unrelated-option-getter');}});
    const result=partsLibrary.prepareAuthoredVisualPipelines(new THREE.Group(),options,
      phase=>{phases.push(phase);if(broken)throw new Error('observer-only');});
    for(let i=0;i<50;i++)await Promise.resolve();
    assert.equal(phases.at(-1),'renderer-compile-chain');
    releaseCompile({skipped:false});for(let i=0;i<50;i++)await Promise.resolve();
    assert.equal(phases.at(-1),'gpu-residency');
    releaseResidency({skipped:false});await result;
    assert.deepEqual(phases,['material-policies','renderer-compile-chain','present-yield','gpu-residency','complete']);
  }
  const original=new Error('pipeline-original-error');
  const options={prepareAuthoredPipelines:()=>Promise.reject(original)};
  Object.defineProperty(options,'onAuthoredPipelinePhase',{get(){throw new Error('observer-getter');}});
  await assert.rejects(partsLibrary.prepareAuthoredVisualPipelines(new THREE.Group(),options,()=>{throw new Error('observer-only');}),e=>e===original);
});

test('ship pipeline aggregate distinguishes pending pool siblings from completed or rejected root', async () => {
  const source=readFileSync(process.env.ENTRY_PARTS_SOURCE || new URL('../src/render/partsLibrary.js',import.meta.url),'utf8');
  const start=source.indexOf('async function prepareAuthoredShipVisualPipelines(');
  const end=source.indexOf('export async function retryAuthoredPartLibrary',start);
  const reportStart=source.indexOf('function reportAuthoredPipelinePhase(');
  const reportEnd=source.indexOf('export async function prepareAuthoredVisualPipelines',reportStart);
  assert.ok(start>=0&&end>start&&reportStart>=0&&reportEnd>reportStart);
  for(const failRoot of [false,true]){
    let resolveRoot,rejectRoot,resolvePool,activated=0;
    const root=new Promise((yes,no)=>{resolveRoot=yes;rejectRoot=no;}),pool=new Promise(r=>{resolvePool=r;});
    const phases=[],original=new Error('root-original-error'),options={};
    Object.defineProperty(options,'onAuthoredPipelinePhase',{get(){throw new Error('unrelated-option-getter');}});
    const env={EMPTY_ARRAY:[],authoredRuntimeState:()=>null,
      prepareAuthoredVisualPipelines:(_root,_options,observer)=>{observer('renderer-compile-chain');return root;},
      prepareRenderPackagePoolAdmission:(_pool,poolOptions)=>{assert.equal(poolOptions,options,'pool retains original option identity and getters');return pool;},
      activateRenderPackagePoolAdmission:()=>{activated++;}};
    const prepare=new Function('env',`with(env){${source.slice(reportStart,reportEnd)}\n${source.slice(start,end)};return prepareAuthoredShipVisualPipelines;}`)(env);
    let settled=false;
    const result=prepare({root:{},packagePoolAdmissions:[{}]},options,phase=>{phases.push(phase);throw new Error('observer-only');});
    result.then(()=>{settled=true;},()=>{settled=true;});
    if(failRoot)rejectRoot(original);else resolveRoot({ok:true});
    for(let i=0;i<20;i++)await Promise.resolve();
    assert.equal(settled,false,'root settlement must still wait for package pool work');
    assert.equal(phases.at(-1),`preparing-pipelines:root=${failRoot?'rejected':'complete'};pendingPools=1`);
    resolvePool({ok:true});
    if(failRoot)await assert.rejects(result,error=>error instanceof AggregateError&&error.errors[0]===original);
    else assert.deepEqual(await result,{ok:true});
    assert.equal(phases.at(-1),`preparing-pipelines:root=${failRoot?'rejected':'complete'};pendingPools=0`);
    assert.equal(activated,failRoot?0:1);
  }
});

for (const scenario of ['coarse', 'approach', 'identity-change', 'context-loss']) {
  test(`initial ship admission prepares exact family and fences ${scenario}`, async () => {
    const renderer = {}, scene = new THREE.Scene(), scheduled = [], loads = [];
    const entity = { id: `initial-${scenario}`, type: 'ship', alive: true, team: 1, radius: 12,
      pos: { x: 0, z: 0 }, activity: { presentationTier: 'R0_GLASS' },
      data: { defId: 'ship_wasp', sectorId: 'sector_helios_prime' } };
    const camera = new THREE.PerspectiveCamera(60, 2, 1, 1000);
    camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    const viewport = { width: 1600, height: 800 };
    let releasePipeline, compiled = 0, ownerActive = true;
    const gate = new Promise(resolve => { releasePipeline = resolve; });
    const previous = { window: globalThis.window, raf: globalThis.requestAnimationFrame, scheduler: globalThis.scheduler };
    globalThis.requestAnimationFrame = fn => { scheduled.push(fn); return scheduled.length; };
    globalThis.scheduler = { postTask: fn => { scheduled.push(fn); return scheduled.length; } };
    globalThis.window = { SF: { state: { mode: 'flight', entities: new Map([[entity.id, entity]]),
      camera: { obj: camera }, world: { currentSectorId: 'sector_helios_prime' },
      render: stageLoadSession({ scene, viewport, 'paint.firstPlayableFrameAt': 1,
        compileObjectPipelines() { compiled++; return gate; },
        prepareAuthoredGpuResidency() { return { skipped: false }; } }) } } };
    const options = { releaseMode: true, isResidencyOwnerActive: () => ownerActive,
      loadAuthoredPart: async url => { loads.push(url); const record = fixtureRecord(url);
        if (url.includes('wasp_production_v1')) record.assetId = 'SF_WASP_PRODUCTION_V1'; return record; } };
    const pump = async count => { for (let i = 0; i < count; i++) {
      const tasks = scheduled.splice(0); for (const fn of tasks) fn(); await Promise.resolve();
    } };
    let done;
    try {
      await partsLibrary.preloadAuthoredPartLibrary(renderer, options);
      const fallback = fallbackShip(); fallback.userData.authoredAdmissionSubstrate = true;
      const boundary = partsLibrary.wrapShipWithAuthoredParts(entity, fallback, options);
      entity.mesh = boundary; scene.add(boundary);
      const sample = { entity, px: 24, at: performance.now(), protectedBody: false, camera, viewport,
        width: viewport.width, height: viewport.height, view: camera.matrixWorldInverse.elements.slice(),
        projection: camera.projectionMatrix.elements.slice() };
      boundary.userData.initialShipLodSample = sample;
      done = boundary.userData.requestAuthoredUpgrade(renderer, scene);
      for (let i = 0; i < 400 && !compiled; i++) await pump(1);
      assert.ok(compiled, 'the initial exact sibling reaches preparation');
      assert.ok(loads.some(url => url.endsWith('wasp_production_v1_lod2.glb')));
      assert.equal(boundary.children.includes(fallback), true, 'old visual remains until preparation and publication');
      if (scenario === 'approach') sample.px = 450;
      if (scenario === 'identity-change') entity.data.defId = 'ship_hornet';
      if (scenario === 'context-loss') {
        ownerActive = false;
        boundary.userData.admissionEpoch = (boundary.userData.admissionEpoch || 0) + 1;
      }
      sample.at = performance.now();
      releasePipeline({ skipped: false });
      for (let i = 0; i < 700; i++) { sample.at = performance.now(); await pump(1); }
      await done;
      if (scenario === 'context-loss') {
        assert.notEqual(boundary.userData.authoredAssetState, 'authored');
      } else {
        assert.equal(boundary.userData.authoredAssetState, 'authored');
        if (scenario === 'identity-change') {
          assert.equal(boundary.userData.wholeShipLodFamilyInstalled, true);
          assert.equal(boundary.userData.wholeShipLodFamily.lod1, 'wholeships/hornet_production_v1_lod1.glb');
          assert.equal(boundary.userData.wholeShipLodRoots.lod0, boundary.children.find(child => child.visible !== false));
          assert.ok(loads.some(url => url.endsWith('hornet_production_v1.glb')));
        } else {
          assert.equal(boundary.userData.wholeShipLodActiveLevel, scenario === 'approach' ? 'lod0' : 'lod2');
        }
        if (scenario === 'approach') assert.ok(loads.some(url => url.endsWith('wasp_production_v1.glb')));
        if (scenario === 'coarse') {
          const coarseRoot = boundary.userData.wholeShipLodRoots.lod2;
          sample.px = 150;
          boundary.userData.updateLod('lod0');
          assert.equal(coarseRoot.parent, boundary, 'keep the coarse root visible during promotion');
          for (let i = 0; i < 700; i++) { sample.at = performance.now(); await pump(1); }
          assert.equal(boundary.userData.wholeShipLodActiveLevel, 'lod0', 'a missing full body is prepared and promoted');
          assert.ok(loads.some(url => url.endsWith('wasp_production_v1.glb')));
        }
      }
    } finally {
      releasePipeline({ skipped: false });
      partsLibrary.cancelAuthoredUpgradeQueue(scene, 'fixture-cleanup');
      await pump(100);
      partsLibrary.invalidatePartsLibraryCaches(renderer);
      if (previous.window === undefined) delete globalThis.window; else globalThis.window = previous.window;
      if (previous.raf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = previous.raf;
      if (previous.scheduler === undefined) delete globalThis.scheduler; else globalThis.scheduler = previous.scheduler;
    }
  });
}
