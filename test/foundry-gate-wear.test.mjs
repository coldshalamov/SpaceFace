import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FOUNDRY_FLOOR_TOP_Y as floor, FOUNDRY_GATE_FACE_X as face, FOUNDRY_GATEHOUSE as gate } from '../src/data/foundryHall.js';
import { buildGateCasting } from '../src/render/arenaSets/foundryGateCasting.js';
import { buildFoundryLevelRows, FOUNDRY_LEVEL_PLAN as hall } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { buildFoundryLightBakeSpec, hashFoundryLightBakeSpec } from '../src/render/arenaSets/foundryLightBake.js';
import { decodeShippedFoundryLightBake } from '../src/render/arenaSets/foundryLightBakeClient.js';
import { buildFoundryStencilGeometry, foundryStencilRows } from '../src/render/arenaSets/foundryStencils.js';
import { foundryGateSills, WEAR } from '../src/render/arenaSets/foundryWear.js';

test('the four lift scores stop at the fixed shoes and survive the billet and pipe cuts', () => {
  const rows = foundryStencilRows(hall).filter(row => !row.wall);
  const geometry = buildFoundryStencilGeometry(rows);
  assert.ok(geometry.index.array instanceof Uint16Array);
  assert.ok(geometry.index.array.every(index => index < geometry.attributes.position.count));
  geometry.dispose();

  const casting = buildGateCasting();
  const p = casting.attributes.position;
  const sills = foundryGateSills();
  for (const side of [-1, 1]) {
    let toe = -Infinity;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < floor + 1 && side * (p.getZ(i) - gate.z) > 0) toe = Math.max(toe, p.getX(i));
    }
    const jamb = sills.find(s => side * (s.z - gate.z) > 0 && s.x > gate.x);
    assert.equal(jamb.x + jamb.halfX, toe);
    const near = rows.filter(row => row.cell === WEAR.score && row.x > gate.x - gate.hx && row.x < face + gate.hx
      && Math.abs(row.z - jamb.z) < gate.wall * 2);
    assert.equal(near.length, 2);
    for (const row of near) {
      assert.deepEqual(row.crop, [0, 0, 1, 1], 'neither runner is cut short by a channel');
      const end = row.x - row.uz * row.size / 2;
      if (row.x > face) {
        assert.equal(end, toe);
        assert.ok(Math.abs(row.z - gate.z) - row.height / 2 >= gate.doorHalfWidth);
      } else {
        assert.equal(end, jamb.x - jamb.halfX);
        const rail = sills.find(s => s.x === gate.x && side * (s.z - gate.z) > 0);
        assert.equal(row.z + side * row.height / 2, rail.z - side * rail.halfZ);
      }
    }
  }
  casting.dispose();
});

test('shipped floor light seats the three cutaway rails and every fixed smelter, leaving the door clear', async () => {
  const spec = buildFoundryLightBakeSpec();
  const key = hashFoundryLightBakeSpec(spec);
  assert.notEqual(key, hashFoundryLightBakeSpec({ ...spec, sills: [] }));
  const file = ext => readFileSync(new URL('../assets/background/foundry-light-bake.' + ext, import.meta.url));
  const bake = await decodeShippedFoundryLightBake(JSON.parse(file('json')), file('bin'), key, spec);
  const alpha = (x, z) => {
    const ix = Math.floor((x - bake.minX) / spec.texelWu);
    const iz = Math.floor((z - bake.minZ) / spec.texelWu);
    return bake.layers[(iz * bake.width + ix) * 4 + 3];
  };
  const { blocks } = buildFoundryLevelRows();
  const rails = foundryGateSills().filter(s => s.x <= gate.x);
  assert.equal(rails.length, 3);
  for (const s of rails) {
    assert.ok(blocks.some(([x, y, z, w, h, d]) => x === s.x && z === s.z && y - h / 2 === floor
      && w === 2 * s.halfX && d === 2 * s.halfZ), 'the stored footprint matches the visible rail');
    assert.ok(alpha(s.x, s.z) < 128);
  }
  for (const side of [-1, 1]) {
    const inner = gate.z + side * (gate.hz - gate.wall - 1);
    const lip = alpha(gate.x, inner - side * 2);
    assert.ok(lip > 150 && lip < 200);
    assert.equal(alpha(gate.x, inner - side * 13), 255);
  }
  for (let x = gate.x; x < face + 60; x += spec.texelWu) assert.equal(alpha(x, gate.z), 255);
  const furnaces = hall.solids.filter(s => s.obstacle === 'smelter' && !s.breach);
  assert.equal(spec.sills.length, furnaces.length + foundryGateSills().length);
  for (const s of furnaces) {
    assert.ok(alpha(s.local.x + s.halfX + 3, s.local.z) < 255);
    assert.equal(alpha(s.local.x + s.halfX + 15, s.local.z), 255);
  }
});
