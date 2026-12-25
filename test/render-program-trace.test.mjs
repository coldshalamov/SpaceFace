// The closed program list, fed from the real producers. Every shader program the game links is a
// function of (material state x object axes) plus four session constants (light census, directional
// shadow flag, tone curve, fog type). The veil compiles programKeyTable(plan subjects): the producer
// subject keys the opening census records. This test drives the real visual producer and the real
// veil step; no synthetic role specimens. renderer.js is read as text for its pins, no GL.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { programKeyFor, programKeyTable, programTableRepresentatives } from '../src/render/programCanon.js';
import { DynamicLightPool } from '../src/render/dynamicLightPool.js';
import {
  applySectorDimmer, attachSectorDimmer, resetSectorDimmerForTest,
} from '../src/render/sectorDimmer.js';
import { lanternWardHardwareSpec } from '../src/data/lanternWardHardware.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { collectOpeningSubmissionLeaves, createOpeningProducerCensus } from '../src/render/openingSubmissionPlan.js';
import { compileOpeningProgramTable } from '../src/render/pipelineReadiness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function liveProducerPlan(t) {
  const factory = installVisualOverrides(createVisualFactory(), {
    releaseMode: true, directAuthoredMount: true, authoredWholeShipsOnly: true,
  });
  const root = factory.build({ ...lanternWardHardwareSpec('cradle'), id: 801, occupantGeneration: 3 });
  assert.ok(root);
  t.after(() => root.userData.disposeLanternWardVisual?.());
  const compileSubjects = collectOpeningSubmissionLeaves(root, { includeOffscreen: true });
  const census = createOpeningProducerCensus(root, { includeOffscreen: true });
  return { plan: { compileSubjects }, census };
}

test('a standalone opening plan issues all bindings in a single render graph pass', async (t) => {
  const { plan, census } = liveProducerPlan(t);
  const table = programKeyTable({ subjects: plan.compileSubjects });
  assert.ok(census.programKeys.length > 0);
  assert.deepEqual(table, census.programKeys.map((entry) => entry.key).sort(), 'the table is the census program set');
  const calls = [];
  const render = {
    camera: {}, scene: {}, state: {},
    _compilePostRoute(route, subject, camera, scene, options) {
      calls.push({ route, subject, options });
      return Promise.resolve({ skipped: false });
    },
  };
  const isActive = () => true;
  const receipt = await compileOpeningProgramTable(render, plan, { isActive });
  assert.equal(receipt.table, table.length);
  assert.equal(receipt.issued, calls.length);
  assert.equal(calls.length, 1);
  assert.ok(calls.every((call) => call.route === 'renderGraph' && call.options.isActive === isActive));
  const covered = new Set(calls.flatMap((call) => programKeyTable({ subjects: call.subject.draws })));
  assert.deepEqual([...covered].sort(), table, 'the compiled subjects together link every table program');
});

test('a retired owner aborts the veil program step instead of linking for a dead world', async (t) => {
  const { plan } = liveProducerPlan(t);
  const render = {
    camera: {}, scene: {},
    _compilePostRoute: () => Promise.reject(Object.assign(new Error('post-route compile owner became inactive'), { name: 'AbortError' })),
  };
  await assert.rejects(compileOpeningProgramTable(render, plan, { isActive: () => false }), { name: 'AbortError' });
});

test('table keys match the producer subject key rather than a driver program signature', () => {
  const material = new THREE.MeshStandardMaterial();
  const object = new THREE.Mesh(new THREE.SphereGeometry(1, 6, 4), material);
  const table = new Set(programKeyTable({ subjects: [object] }));
  assert.ok(table.has(programKeyFor(material, object)));
  assert.equal(table.has(programKeyFor(new THREE.MeshBasicMaterial(), object)), false);
  const twin = new THREE.Mesh(new THREE.SphereGeometry(1, 6, 4), material.clone());
  assert.equal(programTableRepresentatives([object, twin]).representatives.length, 1, 'same program, one compile');
  assert.throws(() => programKeyTable({ entries: [] }), /live producer subjects/);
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
  // fc04f84d5b moved the one FogExp2 write out of renderer.js into the sector palette rig.
  const rig = fs.readFileSync(path.join(ROOT, 'src/render/sectorPaletteRig.js'), 'utf8');
  assert.equal(count(/\bscene\.fog\s*=[^=]/g), 0, 'renderer.js no longer assigns scene.fog');
  assert.equal((rig.match(/\bscene\.fog\s*=[^=]/g) || []).length, 1, 'scene.fog is one FogExp2; only colour and density change after');
  assert.equal(count(/shadowMap\.enabled\s*=\s*false/g), 0, 'the shadow flag is never written false in renderer.js');
  assert.equal(count(/acesToneMapping\s*===\s*false/g), 0, 'a settings file cannot switch the tone curve');
});


test('read-proof fails sessions with late compiles or pop-in', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spaceface-proof-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'proof.json');
  const run = (drawMisses) => {
    fs.writeFileSync(file, JSON.stringify({ schema: 'spaceface.waveProof.v1', drawMisses }));
    return spawnSync(process.execPath, [path.join(ROOT, 'scripts/engine/read-proof.mjs'), file], { encoding: 'utf8' });
  };
  assert.equal(run({ lateCompile: 0, popIn: 0 }).status, 0);
  assert.equal(run({ lateCompile: 1, popIn: 0 }).status, 1);
  assert.equal(run({ lateCompile: 0, popIn: 1 }).status, 1);
});
