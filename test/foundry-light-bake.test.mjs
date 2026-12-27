import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_SHOP_PRESS_IDS } from '../src/data/foundryArenaPlan.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { forEachFoundryPlate, foundryFloorPlan, foundryOverChannel } from '../src/render/arenaSets/foundryUnderfloor.js';
import {
  bakeFoundryLight, buildFoundryLightBakeSpec, foundryWorkLamps, hashFoundryLightBakeSpec,
} from '../src/render/arenaSets/foundryLightBake.js';

test('house light pools only where work happens', () => {
  const spec = buildFoundryLightBakeSpec();
  const house = spec.lamps.filter(l => l.layer === 0);
  const authored = foundryWorkLamps().length + 1 + 9 * 5; // bays, doors, the gate and nine lantern smears
  const floods = house.length - authored;
  assert.ok(floods > 80 && floods < 260, `${floods} floods fill the dark between them; a press that can be thrown away leaves no light behind`);
  assert.equal(foundryWorkLamps().filter(l => l.kind === 'bay').length, 109);
  assert.equal(foundryWorkLamps().filter(l => l.kind === 'door').length, 18);
  assert.ok(house.every(l => l.strength <= 1));
  assert.ok(house.every(l => Math.hypot(l.x, l.z - 260) >= 150 || l.radius <= 80), 'no wide pool near the start');
  // Night Shift: the open throw ground stays dark. No pool of any kind reaches the pilot's start.
  assert.ok(spec.lamps.every(l => l.halfAngle || Math.hypot(l.x, l.z - 260) > l.radius), 'the start pad has no pool on it');
});

test('no place on the floor is empty dark plate: a pool, a hot run or a way down is in every fight view', () => {
  const plan = foundryFloorPlan();
  const { lamps } = buildFoundryLightBakeSpec();
  const solids = planFoundryHall().solids.filter(s => s.halfX);
  let worst = 0;
  for (let x = -2450; x <= 2450; x += 70) for (let z = -1850; z <= 1850; z += 70) {
    if (Math.hypot(x, z - 260) < 160 || solids.some(s => Math.abs(s.local.x - x) < s.halfX + 40 && Math.abs(s.local.z - z) < s.halfZ + 40)) continue;
    const pool = Math.min(...lamps.filter(l => l.strength > 0.2).map(l => Math.hypot(l.x - x, l.z - z) - l.radius));
    worst = Math.max(worst, pool);
  }
  assert.ok(worst < 110, `the darkest place stands ${Math.round(worst)} from the nearest light`);
  // Bays and channels tile the hall exactly, and no plate lies over a channel.
  const area = rects => rects.reduce((sum, r) => sum + r, 0);
  const hall = area(plan.bays.map(b => (b.x1 - b.x0) * (b.z1 - b.z0))) + area(plan.channels.map(c => 4 * c.halfX * c.halfZ));
  assert.ok(hall > 5200 * 4000 * 0.985 && hall <= 5200 * 4000 + 1, `${hall}`);
  const sizes = new Set();
  forEachFoundryPlate((x, z, w, d) => {
    assert.ok(w > 12 && d > 12 && foundryOverChannel(x, z, w / 2, d / 2) < 1e-6);
    sizes.add(`${Math.round(w / 20)}x${Math.round(d / 20)}`);
  });
  assert.ok(sizes.size > 40, 'plates of many sizes, not one repeated square');
});

test('every live press keeps a low fire and grounded feet, passive gantries stay cold', () => {
  const spec = buildFoundryLightBakeSpec();
  const live = ['foundry_start_press', 'foundry_crusher_press', ...FOUNDRY_SHOP_PRESS_IDS];
  assert.equal(spec.feet.length, live.length * 2, 'two columns each');
  const presses = planFoundryHall().presses;
  for (const press of presses) {
    const lit = spec.lamps.some(l => l.layer === 1 && l.x === press.local.x && l.z === press.local.z);
    assert.equal(lit, live.includes(press.id), press.id);
  }
});

function texel(bake, x, z, direction = false) {
  const width = direction ? bake.directionWidth : bake.width;
  const height = direction ? bake.directionHeight : bake.height;
  const ix = Math.floor((x - bake.minX) * width / (bake.maxX - bake.minX));
  const iz = Math.floor((z - bake.minZ) * height / (bake.maxZ - bake.minZ));
  const index = (iz * width + ix) * 4;
  return (direction ? bake.direction : bake.layers).subarray(index, index + 4);
}

test('each smelter lights the apron and its two shoulders without shining through the back wall', () => {
  const hall = planFoundryHall();
  const spec = buildFoundryLightBakeSpec(hall);
  const furnaces = hall.solids.filter(piece => piece.obstacle === 'smelter');
  assert.equal(furnaces.length, 12);
  for (const { local: { x, z }, halfX, halfZ, id } of furnaces) {
    // Isolate this mouth from neighbouring floor grates and work lamps.
    const lamp = spec.lamps.find(l => l.layer === 1 && l.x === x && l.z === z + halfZ + 1);
    const box = spec.occluders.find(b => b.x === x && b.z === z);
    assert.ok(lamp && box, id);
    const area = { minX: x - 100, maxX: x + 100, minZ: z - 100, maxZ: z + 100, lamps: [lamp] };
    const baked = bakeFoundryLight({ ...area, occluders: [box] });
    const clear = bakeFoundryLight({ ...area, occluders: [] });
    for (const dx of [-halfX - 12, 0, halfX + 12]) {
      const front = texel(baked, x + dx, z + halfZ + 20)[1];
      assert.ok(front > 100, id);
      assert.equal(front, texel(clear, x + dx, z + halfZ + 20)[1]);
      assert.equal(texel(baked, x + dx, z - halfZ - 8)[1], 0, id);
    }
    assert.equal(texel(baked, x, z)[1], 0, id);
    assert.equal(texel(baked, x, z - halfZ - 8, true)[3], 0, 'no phantom directional light');
  }
});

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
  assert.equal(a.lamps.find(lamp => lamp.layer === 2 && lamp.halfAngle > 0).radius, 230);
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
