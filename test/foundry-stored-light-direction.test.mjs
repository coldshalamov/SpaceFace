import assert from 'node:assert/strict';
import test from 'node:test';
import { createFoundryStoredLightDirection } from '../src/render/arenaSets/foundryStoredLightDirection.js';
import { FLOOR_MARK_SHADOW_MIN_SHEAR, sampleLightDirectionField } from '../src/render/floorMarks.js';

test('the adapter reads the original RGBA8 rows and uses validity and default shear', () => {
  const direction = new Uint8Array(32).subarray(4, 28);
  direction.set([
    255, 128, 64, 255,  0, 128, 128, 255,
    128, 255, 192, 255,  128, 0, 255, 255,
    128, 128, 200, 0,  255, 0, 80, 255,
  ]);
  const field = createFoundryStoredLightDirection({
    direction, directionWidth: 2, directionHeight: 3,
    minX: -30, maxX: 10, minZ: -40, maxZ: 20,
  });
  const out = { awayX: 0, awayZ: 0, strength: 1, shear: 6 };

  assert.equal(field.sample(-20, -30, out), out);
  assert.equal(out.awayX, 1);
  assert.equal(out.strength, 64 / 255);
  field.sample(-10, -30, out);
  assert.equal(out.awayX, -1);
  assert.equal(out.strength, 128 / 255);
  field.sample(-20, -20, out);
  assert.equal(out.awayZ, 1);

  assert.equal(sampleLightDirectionField(field, 0, -10, null, out), out);
  assert.ok(out.awayZ < -0.999);
  assert.equal(out.strength, 1);
  assert.equal(out.shear, FLOOR_MARK_SHADOW_MIN_SHEAR);

  field.sample(-20, 10, out);
  assert.deepEqual(out, { awayX: 0, awayZ: 0, strength: 0, shear: 0 });
  sampleLightDirectionField(field, -20, 10, null, out);
  assert.equal(out.strength, 0, 'invalid texels never fall through to the full-strength key light');

  direction[22] = 21;
  field.sample(100, 100, out);
  assert.deepEqual(out, { awayX: 1, awayZ: -1, strength: 21 / 255, shear: 0 });
});
