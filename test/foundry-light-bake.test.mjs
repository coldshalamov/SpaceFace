import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFoundryHall } from '../src/data/foundryHall.js';
import {
  bakeFoundryLight, buildFoundryLightBakeSpec, foundryWorkLamps, hashFoundryLightBakeSpec,
} from '../src/render/arenaSets/foundryLightBake.js';

test('house light pools only where work happens', () => {
  const spec = buildFoundryLightBakeSpec();
  const house = spec.lamps.filter(l => l.layer === 0);
  assert.equal(house.length, foundryWorkLamps().length + 1);
  assert.equal(foundryWorkLamps().filter(l => l.kind === 'bay').length, 91);
  assert.equal(foundryWorkLamps().filter(l => l.kind === 'door').length, 18);
  assert.ok(house.every(l => l.strength <= 0.95));
  assert.ok(house.every(l => Math.hypot(l.x - 0, l.z - 260) >= 150));
});

function texel(bake, x, z, direction = false) {
  const width = direction ? bake.directionWidth : bake.width;
  const height = direction ? bake.directionHeight : bake.height;
  const ix = Math.floor((x - bake.minX) * width / (bake.maxX - bake.minX));
  const iz = Math.floor((z - bake.minZ) * height / (bake.maxZ - bake.minZ));
  const index = (iz * width + ix) * 4;
  return (direction ? bake.direction : bake.layers).subarray(index, index + 4);
}

const bounds = { minX: -240, minZ: -240, maxX: 240, maxZ: 240, texelWu: 2, directionTexelWu: 10 };

test('three rectangular footprints cast finite shadows with softening away from the obstacle', () => {
  const occluders = [
    { x: 30, z: 0, halfX: 4, halfZ: 4, height: 40 },
    { x: 20, z: 34.6, halfX: 3, halfZ: 7, height: 40, yaw: Math.PI * 25 / 180 },
    { x: 20, z: -34.6, halfX: 2, halfZ: 6, height: 40, yaw: -Math.PI * 35 / 180 },
  ];
  const spec = { ...bounds, lamps: [{ layer: 0, x: 0, z: 0, radius: 220, strength: 1 }], occluders };
  const baked = bakeFoundryLight(spec);
  const clear = bakeFoundryLight({ ...spec, occluders: [] });
  const covered = (x, z) => 1 - texel(baked, x, z)[0] / texel(clear, x, z)[0];
  assert.ok(covered(10, 0) < 0.05);
  assert.ok(covered(175, 0) < 0.15);

  for (const box of occluders) {
    const distance = Math.hypot(box.x, box.z);
    const ux = box.x / distance;
    const uz = box.z / distance;
    const x = box.x + ux * 30;
    const z = box.z + uz * 30;
    assert.ok(covered(x, z) > 0.85, `shadow behind ${box.x},${box.z}`);
    for (const side of [-1, 1]) {
      const coverageAt = offset => covered(x - side * uz * offset, z + side * ux * offset);
      assert.ok(coverageAt(25) < 0.15);
      assert.ok(coverageAt(4) >= coverageAt(8) && coverageAt(8) >= coverageAt(12));
    }
  }
});

test('layer intensities add independently and the direction points away from the strongest lamp', () => {
  const bake = bakeFoundryLight({
    ...bounds, occluders: [],
    lamps: [
      { layer: 0, x: 0, z: 0, radius: 100, strength: 0.27 },
      { layer: 0, x: 0, z: 0, radius: 100, strength: 0.27 },
      { layer: 1, x: 30, z: -35, radius: 175, strength: 0.9 },
      { layer: 2, x: 0, z: 0, radius: 175, strength: 0.6, dirX: 1, dirZ: 0, halfAngle: Math.PI / 12 },
    ],
  });
  assert.ok(texel(bake, 10, 0)[0] > 120, 'both house lamps add in red');
  assert.ok(texel(bake, 35, 5)[1] > 180, 'fire is in green');
  assert.ok(texel(bake, 95, 0)[2] > 60, 'door spills light along its inward axis');
  assert.equal(texel(bake, -95, 0)[2], 0);
  assert.equal(texel(bake, 95, 65)[2], 0);
  assert.equal(texel(bake, 95, 0)[3], 255);
  const [dx, dz, strength, valid] = texel(bake, 35, 5, true);
  assert.ok(dx > 137 && dx < 150 && dz >= 250, 'the strongest lamp lights the point from low Z');
  assert.ok(strength > 185);
  assert.equal(valid, 255);
  assert.deepEqual(Array.from(texel(bake, 235, 235, true)), [128, 128, 0, 0]);
});

test('normal load input uses the fixed hall and its layout hash is stable across cloned inputs', () => {
  const a = buildFoundryLightBakeSpec();
  const b = buildFoundryLightBakeSpec(planFoundryHall({ at: { x: 17500, z: -9500 } }));
  assert.deepEqual(b, a);
  assert.deepEqual([a.maxX - a.minX, a.maxZ - a.minZ, a.texelWu, a.directionTexelWu], [5200, 4000, 5, 20]);
  assert.equal(a.lamps.find(lamp => lamp.layer === 2 && lamp.halfAngle > 0).radius, 420);
  assert.equal(hashFoundryLightBakeSpec(structuredClone(a)), hashFoundryLightBakeSpec(a));
  b.occluders[0].halfX += 1;
  assert.notEqual(hashFoundryLightBakeSpec(b), hashFoundryLightBakeSpec(a));

  const tiny = { ...bounds, lamps: [a.lamps.find(lamp => lamp.layer === 1)], occluders: [] };
  const cloned = structuredClone(tiny);
  const first = bakeFoundryLight(tiny);
  const second = bakeFoundryLight(cloned);
  assert.equal(first.key, second.key);
  assert.deepEqual(first.layers, second.layers);
  assert.deepEqual(first.direction, second.direction);
});
