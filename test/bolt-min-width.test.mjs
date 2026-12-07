// Starter shots must read as bolts, not sparks: a player bolt keeps a 3 px core plus its soft edge at
// the current camera height, and the player's own bolts are 1.5x the enemy bolt width.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOLT_CORE_FRACTION,
  PLAYER_BOLT_CORE_PIXELS,
  PLAYER_BOLT_MIN_QUAD_PIXELS,
  boltPixelFloor,
  boltWorldWidth,
} from '../src/render/weapons/pixelFloor.js';

test('a player bolt is never narrower than a 3 px core inside its quad', () => {
  assert.ok(PLAYER_BOLT_MIN_QUAD_PIXELS * BOLT_CORE_FRACTION >= PLAYER_BOLT_CORE_PIXELS);
  // The starter pulse authors a 9 px floor: the player's copy is lifted to the core rule.
  const starter = boltPixelFloor(9, true);
  assert.ok(starter * BOLT_CORE_FRACTION >= PLAYER_BOLT_CORE_PIXELS, `starter core ${starter * BOLT_CORE_FRACTION}px`);
  for (const authored of [1, 4, 8, 9, 12, 15]) {
    assert.ok(boltPixelFloor(authored, true) >= PLAYER_BOLT_MIN_QUAD_PIXELS, `authored ${authored}`);
  }
});

test('the player bolt is 1.5x the enemy bolt width, on screen and in the world', () => {
  assert.equal(boltPixelFloor(20, true), 30);
  assert.equal(boltPixelFloor(20, false), 20, 'enemy bolts keep their authored floor');
  assert.equal(boltWorldWidth(2.6, true), 2.6 * 1.5);
  assert.equal(boltWorldWidth(2.6, false), 2.6);
});

test('a floor of zero is not a bolt and stays zero for everyone', () => {
  assert.equal(boltPixelFloor(0, true), 0);
  assert.equal(boltPixelFloor(0, false), 0);
  assert.equal(boltPixelFloor(NaN, true), 0);
});
