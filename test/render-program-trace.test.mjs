// The closed program list. Every shader program the game links is a function of (material state x
// object axes) plus four session constants (light census, directional shadow flag, tone curve, fog
// type). This test enumerates, headless, every program each level of the content manifest can link
// under every preset and fails when a program is missing from the generated table or the list
// outgrows the I16 budget. No GL, no renderer import: renderer.js is read as text for its pins.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import {
  PROGRAM_KEY_BUDGET, PROGRAM_KEY_INPUTS, programKeyFor, programKeyTable,
} from '../src/render/programCanon.js';
import { MATERIAL_ABI_ROLE as ROLE } from '../src/render/materialAbi.js';
import { ADAPTIVE_QUALITY_TIERS } from '../src/render/adaptiveQuality.js';
import { DynamicLightPool } from '../src/render/dynamicLightPool.js';
import {
  applySectorDimmer, attachSectorDimmer, resetSectorDimmerForTest,
} from '../src/render/sectorDimmer.js';
import {
  PRESET_NEED_SETS, levelManifest, manifestLevelIds, needSetFor,
} from '../src/render/contentManifest.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRESETS = ['low', 'medium', 'high', 'phone', 'integrated'];
const TIERS = ['title', 'mode', 'sector', 'pack'];
const HULL_ROLES = [
  ROLE.OPAQUE_HULL, ROLE.PAINTED_METAL, ROLE.BARE_MECHANICAL, ROLE.GLASS,
  ROLE.EMISSIVE_DRIVE, ROLE.DECAL_DAMAGE,
];
const hull = (kinds, roles = HULL_ROLES) => roles.flatMap((role) => kinds.map((kind) => ({ role, kind })));
const vfx = [
  { role: ROLE.TRANSPARENT_VFX, kind: 'mesh' },
  { role: ROLE.TRANSPARENT_VFX, kind: 'points' },
  { role: ROLE.TRANSPARENT_VFX, kind: 'sprite' },
];

// What each manifest family puts on screen, as (material role x object kind) rows. A family the
// manifest names that is not listed here fails the test: a new family must say what it links.
const FAMILY_PROGRAMS = Object.freeze({
  'enemy-hull': hull(['mesh', 'instanced']),
  'enemy-wreck': hull(['mesh', 'instanced'], [ROLE.OPAQUE_HULL, ROLE.PAINTED_METAL, ROLE.BARE_MECHANICAL]),
  'wreck-class': hull(['mesh', 'instanced'], [ROLE.OPAQUE_HULL, ROLE.PAINTED_METAL, ROLE.BARE_MECHANICAL]),
  'traffic-role': hull(['mesh', 'instanced']),
  'traffic-hull': hull(['mesh', 'instanced']),
  'dock-preview': hull(['mesh']),
  'brood-body': hull(['mesh', 'instanced'], [ROLE.OPAQUE_HULL, ROLE.EMISSIVE_DRIVE]),
  'weapon-projectile': [...vfx, { role: ROLE.EMISSIVE_DRIVE, kind: 'mesh' }],
  'arena-prop': hull(['mesh', 'instanced'], [ROLE.OPAQUE_HULL, ROLE.PAINTED_METAL, ROLE.BARE_MECHANICAL, ROLE.TERRAIN_PLACE]),
  'arena-set': hull(['mesh', 'instanced'], [ROLE.OPAQUE_HULL, ROLE.PAINTED_METAL, ROLE.TERRAIN_PLACE]),
  'debris-body': hull(['mesh', 'instanced'], [ROLE.OPAQUE_HULL, ROLE.BARE_MECHANICAL]),
  'debris-rock': hull(['mesh', 'instanced'], [ROLE.TERRAIN_PLACE]),
  pickup: hull(['mesh'], [ROLE.PAINTED_METAL, ROLE.EMISSIVE_DRIVE]),
  'sector-ambient': hull(['mesh', 'instanced'], [ROLE.TERRAIN_PLACE, ROLE.OPAQUE_HULL]),
  'sector-field': hull(['mesh', 'instanced'], [ROLE.TERRAIN_PLACE]),
  'sector-place': hull(['mesh', 'instanced'], [ROLE.OPAQUE_HULL, ROLE.PAINTED_METAL, ROLE.BARE_MECHANICAL, ROLE.GLASS, ROLE.EMISSIVE_DRIVE, ROLE.TERRAIN_PLACE]),
});
// Authored boss packs animate on skinned meshes; every other level has none.
const BOSS_PACK_SKINNED = hull(['skinned'], [ROLE.OPAQUE_HULL, ROLE.PAINTED_METAL, ROLE.EMISSIVE_DRIVE]);
// Everything shows muzzle flashes, sparks, glow sprites and shield bubbles, the title included.
const SHELL_ENTRIES = [...vfx, ...hull(['mesh'], [ROLE.OPAQUE_HULL, ROLE.PAINTED_METAL, ROLE.GLASS, ROLE.EMISSIVE_DRIVE])];

function rowEntries(tier, row) {
  const programs = FAMILY_PROGRAMS[row.family];
  assert.ok(programs, `the manifest names family "${row.family}" and this test does not say what it links; add it to FAMILY_PROGRAMS`);
  const out = [...programs];
  if (tier === 'pack' && row.family === 'enemy-hull') out.push(...BOSS_PACK_SKINNED);
  return out;
}

const entryKey = (e) => `${e.role}/${e.kind}${e.transparent ? '/t' : ''}${e.vertexColors ? '/vc' : ''}`;

const needSetCache = new Map();
/** One need set per (level, preset), read from the content manifest, never a local table. */
function needSetFor_(levelId, presetId) {
  const preset = needSetFor(presetId);
  const cacheKey = `${levelId}@${preset.id}`;
  if (needSetCache.has(cacheKey)) return needSetCache.get(cacheKey);
  const entries = new Map();
  for (const entry of SHELL_ENTRIES) entries.set(entryKey(entry), entry);
  for (const tier of TIERS) {
    for (const row of levelManifest({ tier, levelId, presetId }).rows) {
      for (const entry of rowEntries(tier, row)) entries.set(entryKey(entry), entry);
    }
  }
  const out = { levelId, presetId, entries: [...entries.values()] };
  needSetCache.set(cacheKey, out);
  return out;
}

function allNeedSets(presetId) {
  return manifestLevelIds().map((levelId) => needSetFor_(levelId, presetId));
}

/** Both shadow values: the Shadows setting can differ from the tier default. */
function tableFor(needSet) {
  return [...new Set([
    ...programKeyTable(needSet, { shadows: false }),
    ...programKeyTable(needSet, { shadows: true }),
  ])];
}

function unionFor(presetId) {
  const union = new Set();
  for (const needSet of allNeedSets(presetId)) for (const key of tableFor(needSet)) union.add(key);
  return union;
}

// ---- real objects, built the way the runtime hands them to the admission choke point -----------

function tex() { const t = new THREE.Texture(); t.channel = 0; return t; }

/** A few authored slot sets for one PBR material: none, base map only, the full set. */
function authoredVariants(make) {
  return [
    () => make({}),
    () => make({ map: tex() }),
    () => make({ map: tex(), normalMap: tex(), roughnessMap: tex(), metalnessMap: tex(), aoMap: tex(), emissiveMap: tex() }),
  ];
}

function realGeometry(kind, vertexColors) {
  if (kind === 'points' || kind === 'sprite') {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    if (vertexColors) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3), 3));
    return g;
  }
  const g = new THREE.SphereGeometry(1, 6, 4);
  if (vertexColors) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
  if (kind === 'skinned') {
    const n = g.attributes.position.count;
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  }
  return g;
}

function realObject(kind, geometry, material) {
  if (kind === 'instanced') return new THREE.InstancedMesh(geometry, material, 4);
  if (kind === 'skinned') return new THREE.SkinnedMesh(geometry, material);
  if (kind === 'points') return new THREE.Points(geometry, material);
  if (kind === 'sprite') return new THREE.Sprite(material);
  return new THREE.Mesh(geometry, material);
}

/** Every real (material, object) pair one entry can show, across authored variants. */
function realSubjects(entry) {
  const { role, kind } = entry;
  if (role === ROLE.TRANSPARENT_VFX) {
    const material = kind === 'points'
      ? new THREE.PointsMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
      : kind === 'sprite'
        ? new THREE.SpriteMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
        : new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    return [{ material, object: realObject(kind, realGeometry(kind, false), material) }];
  }
  const vertexColors = role === ROLE.TERRAIN_PLACE;
  const make = role === ROLE.GLASS
    ? (maps) => new THREE.MeshPhysicalMaterial({
      ...maps, color: 0x88aacc, roughness: 0.05, transmission: 0.6, thickness: 0.5, clearcoat: 1, transparent: true, opacity: 0.7,
    })
    : (maps) => new THREE.MeshStandardMaterial({
      ...maps, color: 0x667788, roughness: 0.6, metalness: 0.4, vertexColors,
      transparent: role === ROLE.DECAL_DAMAGE, opacity: role === ROLE.DECAL_DAMAGE ? 0.8 : 1,
      emissive: role === ROLE.EMISSIVE_DRIVE ? 0xff8844 : 0x000000,
    });
  return authoredVariants(make).map((build) => {
    const material = build();
    return { material, object: realObject(kind, realGeometry(kind, vertexColors), material) };
  });
}

// ---- cases ---------------------------------------------------------------------------------------

test('every level of the manifest names only families this test can enumerate, and every preset gets a table', () => {
  const levels = manifestLevelIds();
  assert.ok(levels.length > 10, 'the manifest names the title shell, the Swarm levels and every sector');
  for (const presetId of PRESETS) {
    assert.ok(needSetFor(presetId), `preset ${presetId} has a need set`);
    for (const needSet of allNeedSets(presetId)) {
      assert.ok(needSet.entries.length > 0, `${needSet.levelId}/${presetId} has entries`);
      assert.ok(tableFor(needSet).length > 0, `${needSet.levelId}/${presetId} produces a non-empty table`);
    }
  }
  assert.deepEqual(Object.keys(PRESET_NEED_SETS).sort(), ['high', 'low', 'medium', 'phone']);
});

test('every real object the manifest can put on screen links a program that is in the table', () => {
  for (const presetId of PRESETS) {
    for (const needSet of allNeedSets(presetId)) {
      const tables = {
        false: new Set(programKeyTable(needSet, { shadows: false })),
        true: new Set(programKeyTable(needSet, { shadows: true })),
      };
      for (const entry of needSet.entries) {
        for (const { material, object } of realSubjects(entry)) {
          for (const dirShadow of [false, true]) {
            const key = programKeyFor(material, object, { dirShadow });
            assert.ok(tables[dirShadow].has(key),
              `${needSet.levelId}/${presetId}: ${entryKey(entry)} (${material.type}, dirShadow ${dirShadow ? 1 : 0}) links a program the table does not hold:\n${key}`);
          }
        }
      }
    }
  }
});

test('a row outside the table is reported missing, so the coverage check can fail', () => {
  const needSet = needSetFor_(manifestLevelIds()[0], 'high');
  const table = new Set(programKeyTable(needSet, { shadows: true }));
  const clearcoatHull = new THREE.MeshPhysicalMaterial({ clearcoat: 1 });
  const object = new THREE.Mesh(realGeometry('mesh', false), clearcoatHull);
  assert.equal(table.has(programKeyFor(clearcoatHull, object, { dirShadow: true })), false,
    'a clearcoat hull on a non-glass role is a program nobody listed');
  const morphed = new THREE.InstancedMesh(realGeometry('mesh', false), new THREE.MeshStandardMaterial(), 1);
  morphed.morphTexture = new THREE.DataTexture(new Float32Array(4), 1, 1);
  assert.throws(() => programKeyFor(morphed.material, morphed), /cannot express/,
    'an axis the signature cannot express throws instead of hiding from the count');
});

test('the program list is closed and within the budget for every preset', () => {
  const counts = {};
  for (const presetId of PRESETS) {
    const union = unionFor(presetId);
    counts[presetId] = union.size;
  }
  // Documentation only: the tier default for shadows. The live driver is the player setting.
  const tierShadows = Object.fromEntries(PRESETS.map((id) => [id, ADAPTIVE_QUALITY_TIERS[id].shadows === true]));
  assert.deepEqual(tierShadows, { low: false, medium: false, high: true, phone: false, integrated: false });
  const perPreset = PRESETS.map((id) => `${id}=${counts[id]}`).join(' ');
  console.log(`program keys per preset (union over every level, both shadow values): ${perPreset}`);
  for (const presetId of PRESETS) {
    assert.ok(counts[presetId] > 0 && counts[presetId] <= PROGRAM_KEY_BUDGET,
      `${presetId} links ${counts[presetId]} programs, over the budget of ${PROGRAM_KEY_BUDGET} (${perPreset})`);
  }
  // The table is data from the runtime's own functions: a hot axis shows as a dirShadow pair.
  const high = [...unionFor('high')];
  assert.ok(high.some((k) => k.startsWith('depth|')), 'shadows on adds the depth-pass programs');
  assert.ok(high.some((k) => k.includes('|dirShadow=1|')) && high.some((k) => k.includes('|dirShadow=0|')),
    'both values of the shadow term are enumerated');
  assert.equal(PROGRAM_KEY_INPUTS.lights.point, 2, 'the pool always seats its two point lights');
});

function lightCensus(scene) {
  const rows = [];
  scene.traverse((o) => { if (o.isLight) rows.push(`${o.type}:${o.visible}:${o.castShadow}`); });
  return rows.join(',');
}

function flightScene() {
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffffff, 1);
  key.castShadow = true;
  const rim = new THREE.DirectionalLight(0x88aaff, 0.4);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x222233, 0.3);
  const hero = new THREE.SpotLight(0xffffff, 1);
  const headlight = new THREE.SpotLight(0xffffff, 1);
  headlight.castShadow = true;
  scene.add(key, rim, hemi, hero, headlight);
  const pool = new DynamicLightPool(scene);
  pool.setFocus(0, 0, 0);
  return { scene, pool };
}

test('200 mixed light requests over 600 frames leave the seven-light census byte-identical', () => {
  const { scene, pool } = flightScene();
  const before = lightCensus(scene);
  assert.equal(before.split(',').length, 7, 'two directionals, one hemisphere, two pool points, two spots');
  let seed = 7;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  let requests = 0;
  for (let frame = 0; frame < 600; frame++) {
    if (requests < 200 && frame % 3 === 0) {
      const sustained = requests % 4 === 0;
      pool.requestLight({
        id: sustained ? `s${requests % 5}` : undefined,
        x: rand() * 200 - 100, y: 2, z: rand() * 200 - 100,
        color: 0xffaa66, intensity: 500 + rand() * 4000, range: 80, ttl: 0.1 + rand() * 0.6, priority: rand(),
        ...(requests % 7 === 0 ? { tx: 5, ty: 0, tz: 5 } : {}),
      });
      requests++;
    }
    pool.update(1 / 60, null);
  }
  assert.equal(requests, 200);
  assert.equal(lightCensus(scene), before, 'a light is switched by intensity only, never added, removed, hidden or shadowed');
});

test('the sector dimmer fades the rig to dark and back changing only intensity', () => {
  resetSectorDimmerForTest();
  const handlers = new Map();
  const bus = { on: (name, fn) => handlers.set(name, fn) };
  attachSectorDimmer(bus);
  const scene = new THREE.Scene();
  const lights = {
    ambient: new THREE.AmbientLight(0xffffff, 0.85),
    key: new THREE.DirectionalLight(0xffffff, 1.7),
    rim: new THREE.DirectionalLight(0xffffff, 0.7),
    fill: new THREE.HemisphereLight(0xffffff, 0x222233, 0.35),
  };
  lights.key.castShadow = true;
  scene.add(...Object.values(lights));
  const render = { _sectorPaletteRig: { lights } };
  const before = lightCensus(scene);
  try {
    handlers.get('swarm:arenaLights')({ level: 0, fadeS: 1, reason: 'test' });
    for (let i = 0; i < 80; i++) applySectorDimmer(render, 1 / 60);
    assert.equal(lights.key.intensity, 0, 'the rig reaches level 0');
    assert.equal(lightCensus(scene), before, 'dark is still the same lights, visible and shadowed as before');
    handlers.get('swarm:arenaLights')({ level: 1, fadeS: 1, reason: 'test' });
    for (let i = 0; i < 80; i++) applySectorDimmer(render, 1 / 60);
    assert.equal(lights.key.intensity, 1.7);
    assert.equal(lightCensus(scene), before);
  } finally {
    resetSectorDimmerForTest();
  }
});

test('renderer.js writes the tone curve once, the fog type once, and never flips the shadow flag off', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/render/renderer.js'), 'utf8');
  const count = (re) => (source.match(re) || []).length;
  assert.equal(count(/\.toneMapping\s*=[^=]/g), 1, 'renderer.toneMapping is written once, at renderer init');
  assert.equal(count(/\bscene\.fog\s*=[^=]/g), 1, 'scene.fog is one FogExp2; only colour and density change after');
  assert.equal(count(/shadowMap\.enabled\s*=\s*false/g), 0, 'the shadow flag is never written false in renderer.js');
  assert.equal(count(/acesToneMapping\s*===\s*false/g), 0, 'a settings file cannot switch the tone curve');
});
