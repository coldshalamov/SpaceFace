import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { FOUNDRY_SHOP_PRESS_IDS } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_GATEHOUSE } from '../src/data/foundryHall.js';
import { FOUNDRY_LEVEL_PLAN, buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import {
  FOUNDRY_STENCIL_TEXTURE_PATH, MAX_SMILEY_TAGS, STENCIL_CELL, WALL_TAG_HEIGHT_FRAC, buildFoundryStencilGeometry, foundryStencilRows, machineFootprints,
} from '../src/render/arenaSets/foundryStencils.js';

test('Foundry stencils: deterministic, sparse, and the smiley is two deck tags plus one wall tag', () => {
  const rows = foundryStencilRows(FOUNDRY_LEVEL_PLAN);
  assert.deepEqual(rows, foundryStencilRows(FOUNDRY_LEVEL_PLAN));
  // Each shop adds two five-piece bands, 14 face quads and one KEEP CLEAR.
  assert.ok(rows.length > 40 && rows.length < 400 + 25 * FOUNDRY_SHOP_PRESS_IDS.length);
  const tags = rows.filter(r => r.cell === STENCIL_CELL.smiley || r.cell === STENCIL_CELL.smileyFlip);
  const deck = tags.filter(t => !t.wall);
  const wall = tags.filter(t => t.wall);
  assert.ok(deck.length >= 1 && deck.length <= MAX_SMILEY_TAGS, 'two deck tags at most');
  assert.equal(wall.length, 1, 'one big tag on the wall');
  assert.equal(tags.length, 3, 'three tags in the whole hall');
  assert.ok(existsSync(new URL(`../${FOUNDRY_STENCIL_TEXTURE_PATH}`, import.meta.url)));
});

test('Foundry stencils: every quad is flat and faces up', () => {
  const rows = foundryStencilRows(FOUNDRY_LEVEL_PLAN).filter(r => !r.wall);
  const g = buildFoundryStencilGeometry(rows);
  const p = g.getAttribute('position');
  const idx = g.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    const e1 = [p.getX(b) - p.getX(a), p.getZ(b) - p.getZ(a)];
    const e2 = [p.getX(c) - p.getX(a), p.getZ(c) - p.getZ(a)];
    assert.ok(e1[1] * e2[0] - e1[0] * e2[1] > 0, 'triangle faces +y');
  }
  const ys = new Set(); for (let i = 0; i < p.count; i++) ys.add(p.getY(i));
  assert.equal(ys.size, 2, 'the deck, and the sawn column tops');
});

test('Foundry stencils: the wall tag is the smiley cell, flush on the camera-facing gatehouse wall, hash-stable, facing the camera', () => {
  const rows = foundryStencilRows(FOUNDRY_LEVEL_PLAN);
  const tag = rows.find(r => r.wall);
  assert.equal(tag.cell, STENCIL_CELL.smiley);
  assert.deepEqual(foundryStencilRows(FOUNDRY_LEVEL_PLAN).find(r => r.wall), tag, 'same position every build');
  assert.ok(Math.abs(tag.x - FOUNDRY_GATEHOUSE.x) <= 20, 'on the gatehouse');
  const face = FOUNDRY_GATEHOUSE.z - FOUNDRY_GATEHOUSE.hz;
  assert.ok(tag.z < face && tag.z > face - 4, 'flush with the wall face');
  const wallH = FOUNDRY_GATEHOUSE.top - FOUNDRY_FLOOR_TOP_Y;
  assert.ok(tag.y - tag.size / 2 > FOUNDRY_FLOOR_TOP_Y - 4 && tag.y + tag.size / 2 <= FOUNDRY_GATEHOUSE.top, 'inside the wall height');
  assert.ok(Math.abs((tag.y - FOUNDRY_FLOOR_TOP_Y) / wallH - WALL_TAG_HEIGHT_FRAC) < 1e-9);
  const g = buildFoundryStencilGeometry([tag]);
  const p = g.getAttribute('position');
  const idx = g.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    const e1 = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a)];
    const e2 = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a)];
    assert.ok(e1[0] * e2[1] - e1[1] * e2[0] < 0, 'triangle faces -z, toward the chase camera');
  }
  for (let i = 0; i < p.count; i++) assert.equal(p.getZ(i), tag.z);
});

test('Foundry stencils: every BAY label is whole, reads toward -x, and spells its bay number', () => {
  const rows = foundryStencilRows(FOUNDRY_LEVEL_PLAN);
  const bays = rows.filter(r => r.cell === STENCIL_CELL.bay);
  assert.ok(bays.length > 20);
  for (const bay of bays) {
    const digits = rows.filter(r => r.cell < 10 && r.z === bay.z && r.x < bay.x && r.x > bay.x - 110).sort((a, b) => b.x - a.x);
    assert.equal(digits.length, 2, `BAY at ${bay.x},${bay.z} carries two digits`);
    const n = digits[0].cell * 10 + digits[1].cell;
    assert.ok(n >= 1 && n <= 42);
  }
  assert.equal(rows.filter(r => r.cell < 10 && r.y === undefined).length, bays.length * 2, 'no lone digits');
});

test('Foundry hazard paint: every live machine is ringed on its open sides, cut to the footprint the plan authors, and the work-light matches', async () => {
  const { foundryGroundEventSpec } = await import('../src/render/arenaSets/foundryEventLight.js');
  const feet = machineFootprints(FOUNDRY_LEVEL_PLAN);
  assert.ok(feet.some(f => f.id === 'foundry_start_press') && feet.some(f => f.id === 'foundry_crusher_press') && feet.some(f => f.kind === 'hearth'));
  assert.equal(feet.filter(f => f.kind === 'press').length, 22, 'gantry slalom beds stay out of the warning lights');
  // The deck's warning bands stand outside each footprint. The ram and bed share
  // that atlas patch but carry their own paint inside the physical throat.
  const rows = foundryStencilRows(FOUNDRY_LEVEL_PLAN);
  const solids = rows.filter(r => r.cell === STENCIL_CELL.solid);
  const strips = solids.filter(r => !r.pressId);
  for (const face of solids.filter(r => r.pressId)) {
    const press = feet.find(row => row.id === face.pressId);
    assert.ok(['proofLoad', 'receivingNotch'].includes(face.role));
    for (const [x, z] of face.corners) {
      assert.ok(Math.abs(x - press.x) <= press.halfX && Math.abs(z - press.z) <= press.halfZ,
        face.pressId + ' ' + face.role + ' stays inside the throat');
    }
  }
  assert.ok(strips.length > 0);
  for (const id of ['foundry_start_press', 'foundry_crusher_press', 'foundry_hearth', ...FOUNDRY_SHOP_PRESS_IDS]) {
    const f = feet.find(row => row.id === id);
    const near = strips.filter(s => s.corners.every(([x, z]) => Math.abs(x - f.x) < f.halfX + 70 && Math.abs(z - f.z) < f.halfZ + 70));
    assert.ok(near.length >= 5, `${id} carries chevron paint`);
    if (FOUNDRY_SHOP_PRESS_IDS.includes(id)) {
      for (const sign of [-1, 1]) {
        assert.ok(near.filter(s => s.corners.every(([, z]) => (z - f.z) * sign > f.halfZ)).length >= 5,
          `${id} has a chevron band at each end`);
      }
      for (const role of ['proofLoad', 'receivingNotch', 'hook']) {
        assert.ok(rows.some(r => r.pressId === id && r.role === role), `${id} carries its ${role}`);
      }
      assert.ok(rows.some(r => r.cell === STENCIL_CELL.keepClear && r.x === f.x && Math.abs(r.z - f.z) === f.halfZ + 80),
        `${id} has KEEP CLEAR beyond its band`);
    }
    for (const s of near) for (const [x, z] of s.corners) {
      assert.ok(Math.abs(x - f.x) >= f.halfX || Math.abs(z - f.z) >= f.halfZ, `${id} paint stays outside the footprint`);
    }
  }
  const spec = foundryGroundEventSpec('machine_warning', '', { distance: 80 });
  assert.ok(spec && spec.radius >= 40 && spec.colorHex === 0xffa13b);
});

test('Foundry hazard paint: every smelter chevron band starts past its floor grate, so paint never covers the grate', () => {
  const smelters = machineFootprints(FOUNDRY_LEVEL_PLAN).filter(f => f.kind === 'smelter');
  assert.ok(smelters.length > 0, 'the Foundry plan carries its smelters');
  const bands = foundryStencilRows(FOUNDRY_LEVEL_PLAN).filter(r => r.cell === STENCIL_CELL.solid);
  const grates = buildFoundryLevelRows(FOUNDRY_LEVEL_PLAN).grates.filter(grate => grate.kind === 'smelter');
  // A point is inside the grate only when it is strictly between all four edges: the band is authored to
  // start exactly on the grate's outer edge, and touching that edge is not painting over it.
  const inside = ([x, z], [x0, x1, z0, z1]) => x > x0 + 1e-9 && x < x1 - 1e-9 && z > z0 + 1e-9 && z < z1 - 1e-9;
  const edgeInside = ([ax, az], [bx, bz], rect) => {
    const [x0, x1, z0, z1] = rect;
    return Math.max(ax, bx) > x0 + 1e-9 && Math.min(ax, bx) < x1 - 1e-9
      && Math.max(az, bz) > z0 + 1e-9 && Math.min(az, bz) < z1 - 1e-9;
  };
  for (const f of smelters) {
    // The grate sits in front of the mouth (centre z = machine z + 19, 92 wide, 44 deep); match it by x
    // and that authored centre so a hall with two smelters on one x picks the right grate.
    const grate = grates.find(row => Math.abs(row.x - f.x) < 1e-6 && Math.abs(row.z - (f.z + 19)) < 1e-6);
    assert.ok(grate, `${f.id} has a floor grate in front of its mouth that the danger paint must stay off`);
    assert.ok(grate.alongX && grate.length === 92 && grate.depth === 44, `${f.id} grate is 92 wide and 44 deep`);
    const rect = [grate.x - grate.length / 2, grate.x + grate.length / 2, grate.z - grate.depth / 2, grate.z + grate.depth / 2];
    const farEdge = rect[3];
    const own = bands.filter(r => r.corners.every(([x, z]) => Math.abs(x - f.x) <= f.halfX + 1 && z >= f.z && z <= f.z + 140));
    assert.ok(own.length >= 3, `${f.id} carries its black band and two chevrons on the mouth side, so the grate check cannot pass vacuously`);
    for (const band of own) {
      assert.ok(Math.min(...band.corners.map(([, z]) => z)) >= farEdge - 1e-9,
        `${f.id} chevron paint starts at or past the floor grate's outer edge, so the grate stays clear to walk on`);
      for (let k = 0; k < band.corners.length; k++) {
        assert.ok(!inside(band.corners[k], rect), `${f.id}: paint never covers the smelter's floor grate`);
        assert.ok(!edgeInside(band.corners[k], band.corners[(k + 1) % band.corners.length], rect),
          `${f.id}: paint never covers the smelter's floor grate`);
      }
    }
  }
});
