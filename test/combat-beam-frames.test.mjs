import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.js';
import { PersistentCombatBeamPool } from '../src/render/combat/persistentBeams.js';
import { createCombatBeamDrawView } from '../src/runtime/combatBeamFrames.js';
import { createCombatTable } from './helpers/combatTableFeed.mjs';

test('a single committed mount switches from a planar seat to a climbing beam and back', t => {
  const ray = { ownerId: 4, sourceLife: 11, beamBurst: 6, weaponId: 'wpn_beam_laser_m', beamKey: '4:0',
    from: { x: 8, z: 10 }, to: { x: 11, z: 10 }, blocked: true, thermalContact: 'material',
    contactId: 21, contactLife: 3, contactLocalX: 2, contactLocalZ: -5 };
  const state = { combat: { beams: [ray] } };
  const table = createCombatTable(), view = createCombatBeamDrawView();
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 1 });
  t.after(() => pool.dispose());
  function draw(tick) {
    state.tick = tick;
    assert.ok(view.applyTable(table.publish(state)));
    pool.applyCombatFrame({ active: true, epoch: view.epoch, sequence: view.sequence,
      tick: view.tick, beams: view.beams }, tick / 60, () => null);
    pool.update(tick / 60, null, null, 0, () => ({ x: 8, y: 0, z: 10 }));
    return view.beams[0];
  }
  const p = pool.geometry.attributes.position;
  const seat = draw(1);
  assert.equal(seat.contactId, 21);
  assert.equal(p.getY(0), Math.fround(.35));
  ray.from.y = 0;
  ray.to.y = 4;
  const beam = draw(2);
  assert.equal(beam, seat);
  assert.deepEqual([beam.contactId, beam.contactLife, beam.contactLocalX, beam.contactLocalZ], [null, null, null, null]);
  assert.equal(beam.dir, 0);
  assert.deepEqual([p.getY(0), p.getY(2)], [0, 4]);
  assert.equal(pool.geometry.attributes.aSfAxial.getX(2), 5);
  ray.to.y = 0;
  draw(3);
  assert.equal(p.getY(2), 0);
  delete ray.from.y;
  delete ray.to.y;
  const again = draw(4);
  assert.equal(again.contactLocalZ, -5);
  assert.deepEqual([p.getY(0), p.getY(2)], [Math.fround(.35), Math.fround(.35)]);
});

test('the committed beam carries the shortened barrel and Sunlance width without leaving either on the next shot', t => {
  const ray = { ownerId: 7, sourceLife: 8, beamBurst: 12, weaponId: 'wpn_beam_laser_m', beamKey: '7:2',
    from: { x: 0, y: 3, z: 2 }, to: { x: 1, y: 4, z: 2 } };
  const state = { combat: { beams: [ray] } };
  const table = createCombatTable(), view = createCombatBeamDrawView();
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 1 });
  t.after(() => pool.dispose());
  for (const [tick, fraction, width] of [[1, 0, 1.35], [3, 0.48, 1.35], [5, undefined, undefined]]) {
    Object.assign(ray, { muzzleFraction: fraction, beamWidthMult: width });
    state.tick = tick;
    assert(view.applyTable(table.publish(state)));
    const beam = view.beams[0];
    assert.equal(beam.hardpointIdx, 2);
    assert.equal(beam.muzzleFraction, fraction ?? 1);
    assert.equal(beam.beamWidthMult, width ?? 1);
    pool.applyCombatFrame({ active: true, epoch: view.epoch, sequence: view.sequence,
      tick: view.tick, beams: view.beams }, tick / 60, () => ({ sizeMul: 1 }));
    assert.equal(pool._byKey.get('7:2').widthMul, width ?? 1);
  }
});

test('the committed beam moves and cools without compatibility updates, preserving its exact life and clipped endpoint', () => {
  const nativeBeam = { ownerId: 4, sourceLife: 11, beamBurst: 6, weaponId: 'wpn_beam_laser_m', beamKey: '4:0',
    from: { x: 8, z: 10 }, to: { x: 27, z: 10 } };
  const state = { combat: { beams: [nativeBeam] } };
  const table = createCombatTable();
  const view = createCombatBeamDrawView();
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 2 });
  const publish = (tick) => {
    state.tick = tick;
    assert(view.applyTable(table.publish(state)));
    pool.applyCombatFrame({ active: true, epoch: view.epoch, sequence: view.sequence,
      tick: view.tick, beams: view.beams }, tick / 60, () => ({ sizeMul: 1 }));
  };
  try {
    publish(20);
    const entry = pool._byKey.get('4:0');
    assert.equal(entry.toX, 27);
    assert.equal(entry.ownerGeneration, 11);
    assert(pool.upsert({ ...nativeBeam, ownerGeneration: 11, tick: 20, to: { x: 400, z: 10 } }, 0.33));
    assert.equal(entry.toX, 27, 'a compatibility begin at the same tick cannot replace the clipped ray');
    assert.equal(pool.retarget({ attackerId: 4, weaponId: nativeBeam.weaponId, pos: { x: 150, z: 10 } }, 0.4), 0);
    nativeBeam.to.x = 45;
    publish(21);
    assert.equal(pool._byKey.get('4:0'), entry);
    assert.equal(entry.toX, 45);
    assert.equal(pool.startCount, 1);
    nativeBeam.beamBurst++;
    publish(23); // Tick 22's empty table was coalesced away.
    assert.equal(pool.startCount, 2);
    assert.equal(pool._byKey.get('4:0').bornAt, 23 / 60);
    assert.equal(pool.stop({ beamKey: '4:0', beamBurst: 6, ownerGeneration: 11, tick: 23 }, 0.4), false);
    nativeBeam.sourceLife = 12;
    nativeBeam.beamBurst++;
    publish(24);
    assert.equal(pool._byKey.get('4:0').ownerGeneration, 12);
    assert.equal(pool.startCount, 3);
    assert.equal(pool.stop({ beamKey: '4:0', ownerGeneration: 11, tick: 20 }, 0.4), false);
    assert.equal(pool.upsert({ ...nativeBeam, ownerGeneration: 11, tick: 20 }, 0.4), false);
    state.combat.beams.length = 0;
    publish(25);
    assert(pool._byKey.get('4:0').stopping);
    assert.equal(pool.update(1, null), 0);
  } finally {
    pool.dispose();
  }
});
