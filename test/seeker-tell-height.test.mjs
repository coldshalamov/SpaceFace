import test from 'node:test';
import assert from 'node:assert/strict';
import { COMBAT_DRAW_ROW } from '../src/runtime/combatDrawPacket.js';
import { createProjectileDrawView, createProjectileDrawWriter, PROJECTILE_DRAW_SCOPE } from '../src/runtime/projectileDrawFrames.js';
import { seekerSampleUrgency, seekerTellUrgency, SEEKER_TELL_URGENT_S } from '../src/render/seekerTell.js';

test('seeker warning follows the descending draw segment until its displayed turn, even at identical XZ', () => {
  const view = createProjectileDrawView(), fill = createProjectileDrawWriter();
  const columns = { rows: new Float64Array(COMBAT_DRAW_ROW.STRIDE), capacity: 1 };
  const player = { radius: 8, pos: { x: 0, y: -10, z: 0 }, vel: { x: 0, y: -20, z: 0 } };
  const guidance = { id: 2, type: 'projectile', alive: true, occupantGeneration: 4, radius: 2,
    pos: { x: 0, y: 40, z: 0 }, vel: { x: 0, y: -120, z: 0 },
    data: { weaponId: 'wpn_missile_rack_m', kind: 'missile', turnRate: 1.5, targetId: 1, targetGeneration: 1 } };
  for (const tick of [10, 12]) {
    if (tick === 12) { guidance.pos.y = 36; guidance.vel.y = 120; }
    const counts = fill({ tick, entityList: [guidance] }, columns);
    assert.ok(view.apply({ ...columns, ...counts, scope: PROJECTILE_DRAW_SCOPE, epoch: 1,
      sequence: tick, coverageTick: tick, simTime: tick / 60 }));
  }
  view.presentAt(11 / 60);
  const entity = view.entities[0];
  assert.equal(entity.pos.y, 38);
  assert.equal(entity.vel.y, -120);
  const sample = { ...entity.pos, entity, guidance };
  assert.equal(seekerSampleUrgency(sample, player), 1 - .38 / SEEKER_TELL_URGENT_S);
  assert.equal(seekerSampleUrgency(sample, player, { x: 0, y: 0, z: 0 }), 1 - .28 / SEEKER_TELL_URGENT_S);
  view.presentAt(12 / 60);
  assert.equal(seekerSampleUrgency({ ...entity.pos, entity, guidance }, player), 0);
});

test('seeker warning keeps planar timing and turning margin while rejecting a distant overhead pass', () => {
  const guidance = { radius: 2, vel: { x: -60, y: -200, z: 0 } };
  const sample = { x: 100, z: 0, guidance, entity: { vel: { x: -60, y: 0, z: 0 } } };
  const pilot = { pos: { x: 0, z: 0 }, radius: 8, vel: { x: 40, z: 0 } };
  assert.equal(seekerSampleUrgency(sample, pilot), seekerTellUrgency(100, 0, -60, 0, 0, 0, 40, 0, 10));
  sample.y = 200;
  assert.equal(seekerSampleUrgency(sample, pilot), 0, 'drawn zero VY overrides a later steep descent');
  sample.y = 20;
  assert.ok(seekerSampleUrgency(sample, pilot) > 0, 'a seeker can bend into a closing pass');
  delete sample.entity;
  assert.ok(seekerSampleUrgency(sample, pilot) > 0, 'legacy guidance velocity fallback');
});
