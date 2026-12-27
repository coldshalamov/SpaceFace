import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector4 } from 'three';
import { SWARM_RANK_SHIELD_ID } from '../src/data/swarmRanks.js';
import { planPlayerShieldSplash } from '../src/render/weapons/playerSurfaceSplash.js';
import { updateEntityShieldBubblePresentation } from '../src/render/weapons/shieldBubblePresentation.js';
import {
  ageShieldContacts, clearShieldContacts, readShieldContactMeta, readShieldContacts, submitShieldHit,
} from '../src/render/weapons/shieldContacts.js';

function strike(rank, { reduced = false, quality, shield = 90, kind = 'survival' } = {}) {
  clearShieldContacts();
  const entity = { id: 7, radius: 12, shieldMax: 100, shield, quality };
  const run = { kind, pilot: { nodes: Array(rank).fill(SWARM_RANK_SHIELD_ID) } };
  const uniforms = { uFlash: { value: 0 } };
  for (let i = 0; i < 4; i++) uniforms['uHit' + i] = { value: new Vector4() };
  const bubble = { userData: { _prevShield: shield + 10 }, material: { uniforms } };
  const draw = dt => updateEntityShieldBubblePresentation(entity, bubble, dt, dt, reduced, dt, run);
  submitShieldHit(planPlayerShieldSplash({ shieldDamage: 10, before: { shield: shield + 10 } }, entity, { x: 1, z: 0 }));
  draw(0);
  ageShieldContacts(0.07);
  draw(0.07);
  const packed = readShieldContacts(entity.id);
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(Float32Array.from(uniforms['uHit' + i].value.toArray()), packed.slice(i * 4, i * 4 + 4));
  }
  return { packed, draw, bubble };
}

test('Swarm shield rank splits one absorbed strike into concentric fronts within its brightness budget', t => {
  t.after(() => clearShieldContacts());
  const starter = strike(0).packed;
  const first = strike(1).packed;
  const { packed, bubble, draw } = strike(3);
  assert.equal(starter[7], 0);
  assert.ok(first[7] > 0 && first[11] === 0);
  assert.ok(packed[7] > first[7] && packed[11] > 0 && packed[15] === 0);
  assert.ok(Math.abs(packed[3] + packed[7] + packed[11] - starter[3]) < 1e-6);
  const radius = i => Math.hypot(...packed.slice(i, i + 3)) - (i ? 17 : 1);
  assert.ok(radius(0) > radius(4) && radius(4) > radius(8) && radius(8) > 0);
  assert.equal(readShieldContactMeta(7).length, 1);
  ageShieldContacts(0.3);
  draw(0.3);
  assert.equal(bubble.visible, false);
  assert.equal(readShieldContacts(7), null);
});

test('real hits immediately reclaim every echo slot and danger cues keep the original response', t => {
  t.after(() => clearShieldContacts());
  for (const options of [{ reduced: true }, { quality: 'low' }, { shield: 12 }, { shield: 0 }, { kind: 'adventure' }]) {
    assert.equal(strike(3, options).packed[7], 0);
  }
  const { draw } = strike(3);
  for (const [x, z] of [[-1, 0], [0, 1], [0, -1]]) {
    submitShieldHit({ entityId: 7, origin: { x, z }, absorbed: 1 });
  }
  assert.ok(readShieldContacts(7)[4] < 0);
  draw(0);
  const packed = readShieldContacts(7);
  assert.ok(packed[0] > 0 && packed[4] < 0 && packed[10] > 0 && packed[14] < 0);
  assert.equal(readShieldContactMeta(7).length, 4);
});
