import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { passageBarSpec } from '../src/world/flightPassageLayout.js';
import { buildFallbackPlaceProp } from '../src/render/proceduralPlaces.js';
import { lampSurface, lendMachineSheet, machineSurface, reclaimMachineSheet, steelFinish } from '../src/render/holdSurface.js';
import { machineGeometry } from '../src/render/holdMachinery.js';
import { glow, HOLDS } from '../src/render/wreckHoldKit.js';

const KINDS = ['gantry', 'wall', 'rib', 'conduit', 'rail', 'baffle'];
const bars = WRECK_VAULTS.flatMap(vault => vault.bars.flatMap((bar, i) => KINDS.includes(bar[0])
  ? [{ vault, bar, spec: passageBarSpec(vault, i), name: `${vault.name} ${bar[0]} ${i}` }] : []));
const meshesOf = root => { const out = []; root.traverse(o => { if (o.isMesh) out.push(o); }); return out; };
const sizeOf = root => new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());

test('every machine over a wreck hold is worn steel, as long as its bar, in two draws', () => {
  assert.ok(bars.length > 20);
  for (const { vault, bar, spec, name } of bars) {
    const root = buildFallbackPlaceProp(spec), meshes = meshesOf(root);
    assert.equal(root.userData.holdMachine, spec.data.placeId, name);
    assert.equal(meshes.length, 2, name);
    assert.equal(meshes[0].material, machineSurface(vault.id), name);
    assert.equal(meshes[1].material, lampSurface(), name);
    assert.ok(Math.abs(sizeOf(root).x - bar[3]) < bar[3] * .035, `${name}: ${sizeOf(root).x} for ${bar[3]}`);
    const tris = meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0);
    assert.ok(tris < 2800, `${name}: ${tris}`);
    for (const m of meshes) for (const key of ['position', 'normal', 'color']) {
      assert.ok(m.geometry.attributes[key].array.every(Number.isFinite), `${name} ${key}`);
    }
  }
});

test('a machine is lit by its own work lamps and never by the rail of the wall', () => {
  const dark = glow(0, true)[1], rows = glow(1, true)[1] - dark;
  for (const { vault, bar, name } of bars) {
    const { steel } = machineGeometry(vault, vault.bars.indexOf(bar)), { uv1 } = steel.attributes;
    let lit = 0;
    for (let i = 0; i < uv1.count; i++) {
      const level = (uv1.getY(i) - dark) / rows;
      assert.ok(level > -1e-4 && level < 1 + 1e-4, `${name}: ${level}`);
      if (level > .3) lit++;
    }
    // Some of it, and not all: what the lamps do not reach stays dark.
    assert.ok(lit > uv1.count * .03 && lit < uv1.count * .6, `${name}: ${lit} of ${uv1.count}`);
  }
});

test('the same kits anywhere else keep their own finish', () => {
  for (const { spec, name } of bars) {
    const root = buildFallbackPlaceProp({ ...spec, data: { ...spec.data, vaultId: undefined } });
    assert.equal(root.userData.holdMachine, undefined, name);
    assert.ok(meshesOf(root).every(m => !m.geometry.attributes.uv1), name);
  }
});

test('the machines wear the shader of the walls and borrow their sheet', () => {
  const { id } = WRECK_VAULTS[0], machine = machineSurface(id);
  const wall = steelFinish(new THREE.Color(HOLDS[id].lamp)).surface;
  assert.equal(machine.customProgramCacheKey(), wall.customProgramCacheKey());
  assert.deepEqual(machine.defines, wall.defines);
  // Dry paint beside a lacquered hull, so that its thin sides do not take the blue rim. Numbers alone, no second shader.
  assert.ok(machine.roughness > wall.roughness && machine.metalness < wall.metalness);
  for (const key of ['vertexColors', 'side', 'transparent', 'alphaTest', 'flatShading', 'toneMapped', 'fog']) {
    assert.equal(machine[key], wall[key], key);
  }
  for (const key of ['map', 'bumpMap', 'lightMap']) assert.equal(machine[key].channel, wall[key].channel, key);

  const bare = machine.map, first = new THREE.Texture(), second = new THREE.Texture();
  lendMachineSheet(id, first);
  assert.equal(machine.map, first);
  assert.equal(machine.bumpMap, first);
  assert.notEqual(machineSurface(WRECK_VAULTS[1].id).map, first);
  // Left and come back: the old walls go after the new ones have their sheet.
  lendMachineSheet(id, second);
  reclaimMachineSheet(id, first);
  assert.equal(machine.map, second);
  reclaimMachineSheet(id, second);
  assert.equal(machine.map, bare);
  wall.dispose();
});
