import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { readFileSync } from 'node:fs';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { foundryPlateShape } from '../src/data/foundryPlate.js';

test('Foundry walls draw through the instance-tint program and keep their authored dark steel colours', async t => {
  const fetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = fetch; });
  globalThis.fetch = async url => {
    if (!/^\/assets\/background\/foundry-light-bake\.(json|bin)$/.test(url)) return new Response(null, { status: 404 });
    return new Response(readFileSync(new URL('..' + url, import.meta.url)));
  };
  const geometry = new THREE.BoxGeometry(1, 0.6, 0.5);
  const material = new THREE.MeshStandardMaterial();
  const prop = { primitives: [{ name: 'LOD0_Hull', tags: { lod: 'lod0' }, geometry, material }] };
  t.after(() => { geometry.dispose(); material.dispose(); });
  const set = createFoundrySet(new THREE.Scene(), {
    renderer: { initTexture() {} },
    loadPart: async () => prop,
    loadDeckTexture: async () => new THREE.Texture(),
  });
  t.after(() => set.dispose());

  const at = { x: 1800, z: 2500 };
  const hall = planFoundryHall({ at });
  const piece = hall.solids.find(toy => toy.hallPiece === 'wall');
  const levelRow = { pos: Object.freeze(piece.pos), rot: 0, alive: true,
    data: Object.freeze({ roomKind: piece.kind, roomToyId: piece.id, foundryHallPiece: piece.hallPiece }) };
  const plate = { id: 'foundry_plate_1', kind: 'plate', pos: { x: at.x + 300, z: at.z - 200 },
    normal: { x: 0, z: 1 }, halfWidth: 48, referenceRadius: 26 };
  const shape = foundryPlateShape(plate);
  const bank = Object.freeze({ pos: Object.freeze(plate.pos), rot: shape.rot, alive: true,
    data: Object.freeze({ roomKind: 'plate', roomToyId: plate.id, roomSolidId: 'survival-room-w3-foundry_plate_1',
      foundryPlate: Object.freeze(shape) }) });
  assert.equal(set.installBanks(Object.freeze([levelRow, bank]), 3), true);
  await set.ready;

  const walls = set.root.getObjectByName('Foundry bank foundations');
  assert.ok(walls.count > 0);
  assert.match(walls.material.customProgramCacheKey(), /instance-tint/);
  const c = new THREE.Color();
  const colors = new Set();
  for (let i = 0; i < walls.count; i++) { walls.getColorAt(i, c); colors.add(c.getHex()); }
  assert.ok(!colors.has(0xffffff), 'no wall block is left white');
  assert.ok(colors.size >= 2, 'body, panel, foot and edge bands carry different colours');
});
