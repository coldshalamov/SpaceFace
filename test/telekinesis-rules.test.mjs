// The telekinesis rulebook (src/data/telekinesis.js): the box test the highlight and the sim
// share, and the budget law (one budget per cast over the total box area, mass-coupled).
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TELEKINESIS_MIN_EDGE_WU, telekinesisBox, telekinesisCatches, telekinesisDeltaV, telekinesisDensity,
  telekinesisDirection, telekinesisEligible, telekinesisImpulse, telekinesisOwned,
} from '../src/data/telekinesis.js';

const drone = { id: 2, type: 'ship', mass: 16, radius: 12, pos: { x: 0, z: 0 } };
const heavy = { id: 3, type: 'ship', mass: 420, radius: 32, pos: { x: 0, z: 0 } };
const rock = { id: 4, type: 'asteroid', mass: 680, radius: 12, pos: { x: 0, z: 0 } };
const box = (w, h) => telekinesisBox({ x: -w / 2, z: -h / 2 }, { x: w / 2, z: h / 2 });

test('a drag shorter than the tap edge on either axis is a tap, not a box; corners normalise', () => {
  assert.equal(telekinesisBox({ x: 0, z: 0 }, { x: TELEKINESIS_MIN_EDGE_WU - 1, z: 200 }), null);
  assert.deepEqual(telekinesisBox({ x: 50, z: 10 }, { x: -50, z: -40 }), { x0: -50, z0: -40, x1: 50, z1: 10 });
});

test('a body is caught when its collision circle overlaps any box', () => {
  const boxes = [telekinesisBox({ x: 0, z: 0 }, { x: 100, z: 100 })];
  assert.equal(telekinesisCatches(boxes, { pos: { x: 50, z: 50 }, radius: 1 }), true);
  assert.equal(telekinesisCatches(boxes, { pos: { x: 110, z: 50 }, radius: 12 }), true, 'overlapping the edge counts');
  assert.equal(telekinesisCatches(boxes, { pos: { x: 120, z: 50 }, radius: 12 }), false);
});

test('one budget per cast: a tiny box hits like a bullet, a big box is a shove, heavy things shrug', () => {
  const tiny = [box(48, 48)];
  const ref = [box(160, 160)];
  const big = [box(600, 400)];
  assert.ok(telekinesisDensity(tiny) > telekinesisDensity(ref) && telekinesisDensity(ref) > telekinesisDensity(big));
  assert.equal(Math.round(telekinesisDeltaV(1, tiny, drone)), 390, 'tiny box: drone at bullet speed');
  assert.equal(Math.round(telekinesisDeltaV(1, ref, drone)), 195);
  assert.ok(telekinesisDeltaV(1, big, drone) > 18, 'a big box still tumbles a light drone (tumbleDeltaV 18)');
  assert.ok(telekinesisDeltaV(1, tiny, rock) > 500, 'a rock in a tiny box is a thrown rock');
  assert.ok(telekinesisDeltaV(1, tiny, heavy) < 30, 'a heavy barely moves at level 1');
  assert.ok(telekinesisDeltaV(5, tiny, drone) > telekinesisDeltaV(1, tiny, drone), 'level raises the hit');
  const split = [box(160, 160), box(160, 160)];
  assert.ok(Math.abs(telekinesisDeltaV(1, split, drone) * 2 - telekinesisDeltaV(1, ref, drone)) < 1e-9,
    'two equal boxes share the budget: each gets half');
});

test('impulse is deltaV x mass along the drag; a short drag falls back to the given direction', () => {
  const dir = telekinesisDirection({ x: 0, z: 0 }, { x: 30, z: 40 });
  assert.deepEqual(dir, { x: 0.6, z: 0.8 });
  assert.deepEqual(telekinesisDirection({ x: 0, z: 0 }, { x: 1, z: 1 }, { x: 0, z: -5 }), { x: 0, z: -1 });
  assert.equal(telekinesisDirection({ x: 0, z: 0 }, { x: 1, z: 1 }), null);
  const j = telekinesisImpulse(1, [box(160, 160)], drone, dir);
  const dv = telekinesisDeltaV(1, [box(160, 160)], drone);
  assert.ok(Math.abs(j.x - 0.6 * dv * 16) < 1e-9 && Math.abs(j.z - 0.8 * dv * 16) < 1e-9);
});

test('never the player or anchored things; Swarm always owns it, Adventure needs the Powers node', () => {
  assert.equal(telekinesisEligible(drone, 1), true);
  assert.equal(telekinesisEligible({ ...drone, id: 1 }, 1), false, 'never the player');
  assert.equal(telekinesisEligible({ id: 9, type: 'station', mass: 1e6 }, 1), false);
  assert.equal(telekinesisEligible({ id: 9, type: 'asteroid', mass: 900, data: { isLandmarkRock: true } }, 1), false);
  assert.equal(telekinesisOwned({ run: { ruleset: 'swarm' } }), true);
  assert.equal(telekinesisOwned({ run: null, pilot: null }), false);
});
