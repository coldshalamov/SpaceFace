import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { vfx } from '../src/render/vfx.js';
import { CauseMarkLayer } from '../src/render/vfx/causeMarks.js';

const hull = (occupantGeneration, x, radius = 20) => ({
  id: 4, occupantGeneration, alive: true, type: 'ship', radius,
  pos: { x, y: 0, z: 20 }, vel: { x: radius + 3, y: 2, z: 4 },
});

function harness() {
  const actor = hull(8, 100, 12);
  const replacement = hull(9, 250, 70);
  const entities = new Map([[4, replacement]]);
  const represented = new Map([[4, actor]]);
  const scene = new Scene();
  const layer = new CauseMarkLayer(scene);
  const owner = Object.assign(Object.create(vfx), {
    _causeSectorId: 'test', _ensureCauseMarks: () => layer, _causeNow: () => 1,
    _isReduced: () => false,
    state: { sectorId: 'test', entityList: [], entities, render: { combatActors: {
      active: true, epoch: 1, entities: represented,
      owns: (id, generation) => represented.get(id)?.occupantGeneration === generation,
    } } },
  });
  return { actor, replacement, represented, owner, layer };
}

test('a delayed collision follows the exact drawn hull and its scar vanishes on ID reuse', () => {
  const { actor, replacement, represented, owner, layer } = harness();
  const impact = { targetId: 4, targetGeneration: 8, pos: { x: 105, z: 20 } };
  owner._noteHullScarFromContact(impact, 0, 1, 0.6);
  assert.equal(layer.scars.slots[0].lx, 5);
  assert.equal(layer.scars.slots[0].hullGeneration, 8);
  owner._updateCauseMarks();
  assert.equal(layer.scars.slots.length, 1);
  const ongoing = owner._fillCollisionStructuralReq({ ...impact, normal: { x: 0, z: 1 } });
  assert.equal(ongoing.radius, actor.radius);
  assert.equal(ongoing.velX, actor.vel.x);

  represented.set(4, replacement);
  owner._updateCauseMarks();
  assert.equal(layer.scars.slots.length, 0);
  owner._noteHullScarFromContact(impact, 0, 1, 0.6);
  assert.equal(layer.scars.slots.length, 0, 'the old impact cannot scar the new occupant');
  const retired = owner._fillCollisionStructuralReq({ ...impact, normal: { x: 0, z: 1 } });
  assert.deepEqual([retired.x, retired.z, retired.axisAngle], [105, 20, Math.PI / 2]);
  assert.deepEqual([retired.radius, retired.velX, retired.velY, retired.velZ], [6, 0, 0, 0]);
  const captured = owner._fillCollisionStructuralReq({
    ...impact, targetRadius: 11, targetVelocity: { x: 7, z: 3 }, normal: { x: 1, z: 0 },
  });
  assert.deepEqual([captured.radius, captured.velX, captured.velY, captured.velZ], [11, 7, 0, 3]);
});

test('untagged synthetic contacts keep using legacy hull geometry', () => {
  const { replacement, owner, layer } = harness();
  owner._noteHullScarFromContact({ targetId: 4, pos: { x: 255, z: 20 } }, 0, 1, 0.6);
  assert.equal(layer.scars.slots[0].lx, 5);
  assert.equal(layer.scars.slots[0].hullGeneration, null);
  const req = owner._fillCollisionStructuralReq({ targetId: 4, pos: { x: 255, z: 20 } });
  assert.equal(req.radius, replacement.radius);
  assert.equal(req.velX, replacement.vel.x);
});
