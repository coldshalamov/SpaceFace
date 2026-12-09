import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  PAINT_PROFILES, STATION_SURFACE_CLASS, STATION_SURFACE_PROGRAM, WEAR_BY_CLASS, stationSurfaceFor, wearClassFor,
} from '../src/data/palettes.js';
import { stationOwnerClass } from '../src/data/stationOwnerClass.js';
import { applyStationOwnerSurface } from '../src/render/authoredMaterialProfiles.js';
import { wornSteelAlbedoGlsl } from '../src/render/arenaSets/foundryStoredLightMaterial.js';

test('every personality in PAINT_PROFILES maps to a station surface class', () => {
  for (const personality of Object.keys(PAINT_PROFILES)) {
    assert.ok(STATION_SURFACE_CLASS[personality], `${personality} has a STATION_SURFACE_CLASS row`);
    assert.ok(STATION_SURFACE_PROGRAM[STATION_SURFACE_CLASS[personality].surface], `${personality} names a real program`);
  }
});

test('the listed owners fall in the brief\'s classes', () => {
  for (const p of ['lawful', 'corporate', 'independent', 'xenophobic', 'paper', 'archivist', 'clinical_automaton', 'nacre_precursor', 'zealot', 'default']) {
    assert.equal(stationSurfaceFor(p).surface, 'civil', p);
  }
  for (const p of ['blue_collar', 'blue-collar']) assert.equal(stationSurfaceFor(p).surface, 'yard', p);
  for (const p of ['pirate', 'smuggler', 'saprophyte', 'pitborn_patchwork']) assert.equal(stationSurfaceFor(p).surface, 'outlaw', p);
  assert.equal(stationSurfaceFor('nobody').surface, 'civil');
});

test('the program numbers are the brief\'s, and wear is the one WEAR_BY_CLASS number', () => {
  assert.deepEqual([STATION_SURFACE_PROGRAM.civil.roughness, STATION_SURFACE_PROGRAM.civil.albedoFloor], [0.45, 0.32]);
  assert.deepEqual([STATION_SURFACE_PROGRAM.yard.roughness, STATION_SURFACE_PROGRAM.yard.albedo], [0.70, 0.16]);
  assert.deepEqual([STATION_SURFACE_PROGRAM.outlaw.roughness, STATION_SURFACE_PROGRAM.outlaw.albedo], [0.75, 0.14]);
  assert.equal(WEAR_BY_CLASS[STATION_SURFACE_PROGRAM.yard.wearClass], 0.70);
  assert.equal(WEAR_BY_CLASS[STATION_SURFACE_PROGRAM.outlaw.wearClass], 0.80);
  assert.equal(WEAR_BY_CLASS[STATION_SURFACE_PROGRAM.civil.wearClass], 0);
  assert.equal(wearClassFor({ type: 'station' }, { personality: 'independent' }), 'civil_station');
});

test('Helios resolves civil; yards and outlaws resolve yard; institutions are their own class', () => {
  assert.equal(stationOwnerClass('station_helios'), 'civil');
  assert.equal(stationOwnerClass({ factionId: 'faction_dmc' }), 'yard');
  assert.equal(stationOwnerClass({ factionId: 'faction_reach' }), 'yard');
  assert.equal(stationOwnerClass({ factionId: 'faction_archive' }), 'institutional');
  assert.equal(stationOwnerClass('station_does_not_exist'), 'civil');
});

function plate(extra = {}) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  material.userData = { spacefaceMaterialRole: 'hull', ...extra };
  return material;
}

test('Helios keeps its authored paint: a civil forge material is untouched', () => {
  const helios = plate({ spacefaceFinish: 'forge-v1' });
  assert.equal(applyStationOwnerSurface(helios, 'civil_station', 0), false);
  assert.equal(helios.roughness, 0.3);
});

test('a yard or outlaw station plate gets the worn program with the shared Foundry steel math', () => {
  for (const [cls, rough] of [['yard_station', 0.70], ['outlaw_station', 0.75]]) {
    const m = plate({ spacefaceFinish: 'forge-v1' });
    assert.equal(applyStationOwnerSurface(m, cls, WEAR_BY_CLASS[cls]), true);
    assert.equal(m.roughness, rough);
    assert.equal(m.userData.spacefaceStationSurface, cls);
    const shader = {
      uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>',
    };
    m.onBeforeCompile(shader, null);
    assert.ok(shader.fragmentShader.includes(wornSteelAlbedoGlsl('sfSteelUv', 'sfSteelMap')), 'uses the Foundry worn-steel gain');
    assert.ok(shader.uniforms.sfSteelMap && shader.uniforms.sfSteelWear.value === WEAR_BY_CLASS[cls]);
  }
  const glass = plate(); glass.userData.spacefaceMaterialRole = 'glass';
  assert.equal(applyStationOwnerSurface(glass, 'yard_station', 0.7), false);
  assert.equal(applyStationOwnerSurface(plate(), 'civil_trader', 0), false);
});

test('a non-authored civil plate is lifted to the clean-paint floor and coated smooth', () => {
  const m = plate();
  assert.equal(applyStationOwnerSurface(m, 'civil_station', 0), true);
  assert.equal(m.roughness, 0.45);
});
