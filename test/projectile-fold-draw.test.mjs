// A folded bolt row (fh2-feel-swarm-curve-13) must reach the player's picture fatter. This goes
// through the live draw-frame route: writer -> render table -> committed view (createTrack/apply) ->
// presenter, and reads the width the presenter hands the bolt layer. No entity.data set by hand
// on the presented entity.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { WeaponVfxPresenter } from '../src/render/weapons/index.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { acceptCombatSlot, createCombatTable } from './helpers/combatTableFeed.mjs';

test('a folded bolt row draws fatter through the real draw-frame route; an unfolded row draws at 1x', () => {
  const bolt = (id, z, foldCount) => ({
    id, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
    pos: { x: 0, y: 0, z }, vel: { x: 60, y: 0, z: 0 },
    data: foldCount ? { weaponId: 'wpn_pulse_laser_m', foldCount } : { weaponId: 'wpn_pulse_laser_m' },
  });
  const plain = bolt(24, 8, 0);
  const folded = bolt(25, -8, 3);
  const source = { tick: 10, entityIndex: { ready: true, projectiles: [plain, folded] } };
  const table = createCombatTable();
  const view = createCommittedCombatFrameView();
  const commit = (tick) => {
    source.tick = tick;
    for (const p of [plain, folded]) p.pos.x = (tick - 10);
    assert.equal(acceptCombatSlot(view, table.publish(source, { admissionGeneration: 2 }), 2), true);
  };
  for (let tick = 10; tick <= 19; tick++) commit(tick);
  folded.data.goldThread = true;
  commit(20);
  assert.equal(view.presentOnClock(19 / 60), true);
  assert.equal(view.projectiles.entities.find(p => p.id === 25).goldThread, false, 'no gold before the kill');
  assert.equal(view.presentOnClock(20 / 60), true);

  const byId = new Map(view.projectiles.entities.map((e) => [e.id, e]));
  assert.equal(byId.get(25).foldCount, 3, 'the track entity carries the row\'s fold count');
  assert.equal(byId.get(24).foldCount, 0);

  const scene = new THREE.Scene();
  const state = { weaponVfxProjectiles: view.projectiles.entities, entities: new Map(), settings: { video: {}, accessibility: {} } };
  const presenter = new WeaponVfxPresenter({ scene, state });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, 80, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const widths = new Map();
  const write = presenter.bolts.writeBolt.bind(presenter.bolts);
  presenter.bolts.writeBolt = (b) => { widths.set(b.entityId, b.width); return write(b); };
  presenter.update(1 / 60, { state, camera, interpolationAlpha: 0, viewportHeight: 720 });
  assert.ok(widths.has(24) && widths.has(25), 'both bolts were drawn');
  assert.ok(Math.abs(widths.get(25) / widths.get(24) - 1.3) < 1e-6, 'three folds draw 30% fatter');
  assert.ok(widths.get(25) > widths.get(24));
  const pool = presenter.ribbons;
  const slot = pool.byEntity.get(25);
  assert.ok(slot != null, 'the continuing pulse gets a filament');
  assert.ok(pool.colTail[slot * 3] > pool.colTail[slot * 3 + 1] && pool.colTail[slot * 3 + 1] > pool.colTail[slot * 3 + 2]);
  assert.equal(byId.get(24).goldThread, false);
  presenter.dispose();
});
