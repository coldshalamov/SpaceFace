import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEntity } from '../src/core/entity.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';

const dt = 1 / 60;
function birth(type, data, id = 1, y = 26.7) {
  return makeEntity({
    id, type, data, radius: 5, hull: 10, alive: true, mass: 24, occupantGeneration: 1, collides: true,
    pos: { x: id * 60, y, z: -200 }, vel: { x: 4, y: -12, z: 2 },
    physicsBody: { schemaVersion: 1, dynamic: true, shape: 'capsule', revision: 0, mass: 24, radius: 5, inertiaY: 48 },
  });
}

test('only loose flight material carries launch height and rise out of a kill or harvest', () => {
  for (const [type, data] of [
    ['wreck', { killedAt: 0 }], ['wreck', { physicalBreakup: true }], ['wreck', { swarmBossChunk: true }],
    ['wreck', { mawHalf: true }], ['debris', { detachedBossPlate: true }], ['pickup', { kind: 'credits' }],
    ['asteroid', { isChunk: true }], ['payload', { payloadType: 'cut_panel' }],
    ['payload', { payloadType: 'jettisoned_cargo' }],
  ]) {
    const b = birth(type, data);
    assert.deepEqual([b.prevPos.y, b.pos.y, b.vel.y], [26.7, 26.7, -12], type);
    const crossing = birth(type, data, 1, 0);
    assert.deepEqual([crossing.pos.y, crossing.vel.y], [0, -12], type);
  }
  for (const type of ['station', 'debris', 'wreck', 'asteroid', 'payload']) {
    const fixture = birth(type, {});
    assert.deepEqual([fixture.pos.y, fixture.vel.y], [0, 0], type);
  }
});

test('a torn hull falls in the Foundry, coasts in a depth site and holds a raised open lane', async () => {
  for (const mode of ['lane', 'deck', 'volume']) {
    const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: dt });
    try {
      const bounds = { at: { x: 0, z: 0 }, halfX: 2000, halfZ: 2000 };
      if (mode === 'deck') owner.setFloorLaw({ ...FOUNDRY_FLOOR_LAW, ...bounds });
      if (mode === 'volume') owner.setDepthBoxes([{ id: 'room', ...bounds, floorY: -50, ceilingY: 55 }]);
      const body = birth('wreck', { fracturePiece: 'seam', physicalBreakup: true });
      for (let i = 0; i < 20; ++i) {
        owner.syncFromEntities([body]);
        owner.step(dt);
        const native = owner.records.get(body.id).body;
        assert.equal(Math.fround(body.pos.y), native.translation().y, mode);
        assert.equal(body.vel.y, native.linvel().y, mode);
      }
      if (mode === 'deck') {
        assert.ok(body.pos.y < 22.7 && body.pos.y > 0);
        assert.ok(body.vel.y < -12);
      } else if (mode === 'volume') {
        assert.ok(Math.abs(body.pos.y - 22.7) < .001);
        assert.equal(body.vel.y, -12);
      } else {
        assert.equal(body.pos.y, 26.7);
        assert.equal(body.vel.y, 0);
      }
    } finally { owner.dispose(); }
  }
});
