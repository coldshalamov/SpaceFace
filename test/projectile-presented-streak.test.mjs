import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { clearRecycledEntityPointers } from '../src/core/coreSystem.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { createDisplaySample, applySnapshotPoseToMesh } from '../src/render/snapshotFence.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';

import { WeaponVfxPresenter, resolveWeaponRecipe } from '../src/render/weapons/index.js';
import {
  COMBAT_DRAW_ROW as ROW,
} from '../src/runtime/combatDrawPacket.js';
import { createCombatTable } from './helpers/combatTableFeed.mjs';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import {
  createProjectileDrawView,
  createProjectileDrawWriter,
  PROJECTILE_DRAW_SCOPE,
} from '../src/runtime/projectileDrawFrames.js';

function presenterHarness() {
  const scene = new THREE.Scene();
  const state = {
    simTime: 0, weaponVfxProjectiles: [],
    entities: new Map(),
    settings: { video: {}, accessibility: {} },
  };
  const presenter = new WeaponVfxPresenter({ scene, state });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, 80, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  // The presenter derives frame travel from the displayed clock, not its caller's dt.
  presenter.update(0, { state, camera, viewportHeight: 720 });
  return { scene, state, presenter, camera };
}

function committedPulse(x, { speed = 320, travel = 100 } = {}) {
  return {
    type: 'projectile', alive: true, id: 17, occupantGeneration: 1, worldEpoch: 1, team: 0,
    pos: { x, y: 0, z: 0 }, prevPos: { x: x - 2, y: 0, z: 0 }, latestPos: { x, y: 0, z: 0 },
    vel: { x: speed, y: 0, z: 0 }, radius: 0.5, travelDistance: travel,
    visualRecipe: resolveWeaponRecipe('wpn_pulse_laser_m'),
  };
}

function boltAttributes(scene) {
  const mesh = scene.getObjectByName('SF_WeaponEnergyBolts');
  assert.ok(mesh, 'energy bolt pool mesh exists');
  return {
    mesh,
    head: mesh.geometry.getAttribute('aBoltPos'),
    tail: mesh.geometry.getAttribute('aBoltPrev'),
    size: mesh.geometry.getAttribute('aBoltSize'),
  };
}

test('committed bolts use their presented position once and keep a fixed velocity streak', () => {
  const { scene, state, presenter, camera } = presenterHarness();
  const shot = committedPulse(40);
  state.weaponVfxProjectiles = [shot];
  const recipe = shot.visualRecipe;
  const expectedLength = speedLength(recipe, 320);
  // fh2-x-read-the-enemy-2: the swept segment is the travel since the last drawn frame plus a 25% tail.
  const expectedSweep = 320 / 60 * 1.25;

  for (const alpha of [0, 0.37, 1]) {
    state.simTime += 1 / 60;
    presenter.update(1 / 60, { state, camera, interpolationAlpha: alpha, viewportHeight: 720 });
    const { mesh, head, tail, size } = boltAttributes(scene);
    assert.equal(mesh.count, 1);
    assert.equal(head.getX(0), 40, 'committed head does not receive a second interpolation');
    const streak = Math.hypot(head.getX(0) - tail.getX(0), head.getZ(0) - tail.getZ(0));
    assert.ok(Math.abs(streak - expectedSweep) < 1e-5,
      `alpha ${alpha}: swept segment ${streak}, expected the frame's travel plus tail ${expectedSweep}`);
    assert.ok(Math.abs(size.getX(0) - expectedLength) < 1e-5,
      'the fixed velocity streak rides in the head size, independent of the interpolation alpha');
  }
});

test('a rising round points along its 3-D velocity and a diving motor stays at the missile tail', () => {
  const { scene, state, presenter, camera } = presenterHarness();
  const shot = committedPulse(21);
  shot.vel = { x: 240, y: 180, z: 0 };
  shot.latestPos.y = shot.pos.y = 32;
  state.weaponVfxProjectiles = [shot];
  const draw = () => {
    state.simTime += 1 / 60;
    presenter.update(1 / 60, { state, camera, viewportHeight: 720 });
  };
  draw();
  const { head, tail, mesh } = boltAttributes(scene);
  const axis = mesh.geometry.getAttribute('aBoltAxis');
  assert.ok(Math.abs(axis.getY(0) - .6) < 1e-6);
  assert.equal(head.getY(0), 32);
  assert.equal(tail.getY(0), 32 - 180 / 60 * 1.25);
  assert.equal(tail.getX(0), 21 - 240 / 60 * 1.25);
  shot.occupantGeneration++;
  shot.visualRecipe = resolveWeaponRecipe('wpn_missile_rack_m');
  shot.vel = { x: 0, y: -80, z: 0 };
  draw();
  assert.equal(axis.getY(0), -1);
  assert.equal(head.getX(0), 21);
  assert.equal(head.getY(0), 32 + shot.radius);
  assert.equal(tail.getY(0), head.getY(0));
  presenter.dispose();
});

test('a fresh bolt streak is clamped to the distance travelled since spawn', () => {
  const { scene, state, presenter, camera } = presenterHarness();
  const shot = committedPulse(1.5, { travel: 1.5 });
  state.weaponVfxProjectiles = [shot];
  state.simTime += 1 / 60;
  presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 720 });
  const { head, tail } = boltAttributes(scene);
  assert.equal(head.getX(0), 1.5);
  assert.ok(Math.abs(tail.getX(0)) < 1e-5,
    `tail clamps at the muzzle/spawn point, got ${tail.getX(0)}`);
  assert.ok(tail.getX(0) >= -1e-5, 'tail never extends behind the muzzle');

  shot.travelDistance = 0;
  shot.pos.x = shot.latestPos.x = 0;
  state.simTime += 1 / 60;
  presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 720 });
  assert.equal(tail.getX(0), head.getX(0), 'zero travel leaves a zero-length streak');
});

test('a displayed volley keeps launch sizes through reordering and retires them at life boundaries', t => {
  const { state, presenter, camera } = presenterHarness();
  t.after(() => presenter.dispose());
  state.playerId = 1;
  state.entities.set(1, { id: 1, alive: true, pos: { x: 0, z: 0 } });
  const firer = { id: 8, radius: 36, alive: true, occupantGeneration: 2 };
  state.entities.set(firer.id, firer);
  const big = { ...committedPulse(5), ownerId: firer.id, ownerGeneration: 2 };
  const small = { ...committedPulse(7), id: 18, ownerId: 99 };
  // The committed head is near the player. Interpolating it again misses the pass.
  big.prevPos.x = -40;
  const haze = [];
  const spawn = presenter.distortion.spawn.bind(presenter.distortion);
  presenter.distortion.spawn = spec => { haze.push(spec.x); return spawn(spec); };
  const present = (...shots) => {
    state.weaponVfxProjectiles = shots;
    state.simTime += 0.05;
    presenter.update(0.05, { state, camera, interpolationAlpha: 0, viewportHeight: 720 });
  };
  present(big, small);
  const sample = presenter.projectileSample;
  const [a, b] = sample.rows;
  const large = presenter.bolts.limits.getY(0), normal = presenter.bolts.limits.getY(1);
  assert.ok(large > normal);
  assert.deepEqual(haze, [5], 'one near miss follows the first displayed head');
  state.entities.delete(firer.id);
  state.entityList = [big, small];
  clearRecycledEntityPointers(state, firer.id);
  assert.equal(big.ownerId, null, 'the live round loses its retired firer reference');
  present(small, big);
  assert.strictEqual(sample.rows[0], b);
  assert.strictEqual(sample.rows[1], a);
  assert.equal(presenter.bolts.limits.getY(1), large);
  assert.deepEqual(haze, [5, 7], 'the next pass follows the new draw order');
  big.occupantGeneration++;
  big.ownerId = firer.id;
  present(big);
  assert.equal(presenter.bolts.limits.getY(0), normal, 'a reused id cannot inherit launch size');
  assert.equal(b.entity, null, 'retirement releases the old presented entity');
  state.entities.set(firer.id, firer);
  present(big);
  assert.equal(presenter.bolts.limits.getY(0), large);
  firer.occupantGeneration++;
  big.worldEpoch++;
  present(big);
  assert.equal(presenter.bolts.limits.getY(0), normal, 'a later world cannot read the recycled owner');
  present();
  assert.equal(sample.rows.length, 0);
  assert.equal(sample.byId.size, 0);
  assert.equal(a.entity, null);
});

test('a coalesced tick 10 to 13 packet plays continuous bounded projectile motion', () => {
  const view = createProjectileDrawView();
  const fill = createProjectileDrawWriter();
  const columns = { rows: new Float64Array(ROW.STRIDE), capacity: 1 };
  const shot = {
    type: 'projectile', alive: true, id: 21, occupantGeneration: 1, team: 0, radius: 0.5,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 60, y: 0, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_m', damageType: 'energy' },
  };
  const source = { tick: 10, entityList: [shot] };
  const publish = (tick, x) => {
    source.tick = tick;
    shot.pos.x = x;
    const counts = fill(source, columns);
    assert.equal(counts.rowCount, 1);
    assert.equal(view.apply({
      ...columns, ...counts, scope: PROJECTILE_DRAW_SCOPE,
      epoch: 1, sequence: tick, coverageTick: tick,
    }), true);
  };

  publish(10, 0);
  publish(13, 180);
  const entity = view.entities[0];
  assert.equal(entity.pos.x, 180, 'an unpresented view shows the newest commit');

  const positions = [];
  for (const tick of [10, 11, 12, 13]) {
    view.presentAt(tick / 60);
    positions.push(entity.pos.x);
    assert.equal(entity.prevPos.x, entity.pos.x, 'one presented position, not a sample pair');
    assert.equal(entity.latestPos.x, entity.pos.x);
  }
  for (const [i, x] of positions.entries()) {
    assert.ok(Math.abs(x - i * 60) < 1e-9, `head advances evenly through the coalesced span (${positions})`);
  }

  view.presentAt(13 / 60 + 0.2);
  assert.equal(entity.pos.x, 180, 'a late frame holds at the newest committed position');
});

test('a bolt is drawn at any presented moment inside its flight record, born and ended on its ticks', () => {
  const view = createProjectileDrawView();
  const fill = createProjectileDrawWriter();
  const columns = { rows: new Float64Array(ROW.STRIDE * 2), capacity: 2 };
  const shot = {
    type: 'projectile', alive: true, id: 21, occupantGeneration: 1, team: 0, radius: 0.5, ownerId: 9,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 60, y: 0, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_m', damageType: 'energy' },
  };
  const source = { tick: 99, entityList: [] };
  const publish = (tick) => {
    source.tick = tick;
    const counts = fill(source, columns);
    assert.equal(view.apply({
      ...columns, ...counts, scope: PROJECTILE_DRAW_SCOPE,
      epoch: 1, sequence: tick, coverageTick: tick, simTime: tick / 60,
    }), true);
  };
  publish(99);
  view.presentAt(99 / 60);
  source.entityList = [shot];
  for (let tick = 100; tick <= 106; tick++) {
    shot.pos.x = tick - 100;
    publish(tick);
  }
  assert.equal(view.entities.length, 0, 'a clock that has not reached the birth tick does not draw the bolt yet');
  view.presentAt(99.9 / 60);
  assert.equal(view.entities.length, 0);
  // Six ticks behind the newest commit, the way the snapshot fence plays: no hold, no hop.
  for (const tick of [100, 100.5, 101.25, 103, 105.75]) {
    view.presentAt(tick / 60);
    assert.equal(view.entities.length, 1);
    assert.ok(Math.abs(view.entities[0].pos.x - (tick - 100)) < 1e-9, `tick ${tick}: ${view.entities[0].pos.x}`);
    assert.ok(Math.abs(view.entities[0].travelDistance - (tick - 100)) < 1e-9,
      'travel is measured at the presented head, so a fresh streak cannot reach behind the muzzle');
  }
  // The bolt hits on tick 108, but the next packet the view reads is tick 109.
  source.entityList = [];
  view.noteImpact(21, 108);
  publish(109);
  view.presentAt(107.9 / 60);
  assert.equal(view.entities.length, 1, 'still flying until the presented clock reaches its last tick');
  assert.ok(Math.abs(view.entities[0].pos.x - 7.9) < 1e-9);
  view.presentAt(108 / 60);
  assert.equal(view.entities.length, 0, 'gone on the tick its hit cue is released');
});

test('the enemy mesh and player bolt buffer use the same render-table pair and alpha through contact', t => {
  const { scene, state, presenter, camera } = presenterHarness();
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table, { groups: { projectiles: createProjectileDrawWriter() } });
  const reader = createRenderTableReader(table);
  const world = createPresentationWorld({ capacity: 4 });
  const fence = createDisplaySample();
  const bolts = createProjectileDrawView();
  const mesh = new THREE.Group();
  t.after(() => { fence.dispose(); presenter.dispose(); });
  const enemy = { id: 2, type: 'ship', alive: true, occupantGeneration: 1, pos: { x: 10, y: 0, z: 0 } };
  const shot = { id: 3, type: 'projectile', alive: true, occupantGeneration: 1, team: 0, ownerId: 1,
    pos: { x: -5, y: 1.25, z: 0 }, vel: { x: 600, y: 0, z: 0 }, radius: 0.5,
    data: { weaponId: 'wpn_pulse_laser_s' } };
  state.entities.set(enemy.id, enemy);
  state.playerId = 1;
  state.weaponVfxProjectiles = bolts.entities;
  const publish = (tick, hullX, boltX) => {
    enemy.pos.x = hullX;
    shot.pos.x = boltX;
    state.tick = tick;
    state.entityIndex = { ready: true, projectiles: boltX == null ? [] : [shot] };
    world.updateFromEntities([enemy]);
    writer.writeTick(state, tick, tick / 60, tick);
    const { snapshot } = reader.read(tick);
    world.applySharedPoseTable(snapshot, true, reader);
    fence.publish(world, tick / 60, 1, { active: true, tableReader: reader, snapshot });
    assert.equal(bolts.applyTable(snapshot), true);
  };
  const { head } = boltAttributes(scene);
  function draw(tick) {
    const alpha = fence.sample(tick / 60);
    assert.ok(applySnapshotPoseToMesh(mesh, fence, enemy.id, null, alpha));
    bolts.presentAt(fence.presentedTimeS);
    state.simTime += 1 / 60;
    presenter.update(1 / 60, { state, camera, interpolationAlpha: 0, viewportHeight: 720 });
    assert.equal(presenter.bolts.writeCount, 1);
    assert.equal(head.getY(0), 1.25);
    return head.getX(0);
  }
  publish(10, 10, -5);
  publish(11, 8, 5);
  assert.equal(draw(10.25), -2.5);
  assert.ok(Math.abs(mesh.position.x - 9.5) < 1e-6);
  assert.equal(draw(11), 5);
  bolts.noteImpact(shot.id, 12, { x: 6, z: 0 });
  publish(12, 7, null);
  assert.equal(draw(11.5), 5.5, 'no overshoot and snap back on a short final sweep');
  assert.ok(Math.abs(mesh.position.x - 7.5) < 1e-6);
  assert.equal(draw(12), mesh.position.x - 1, 'the head stops on the hit surface');
});

test('a committed bolt reuses its projection only while the draw clocks and track stay unchanged', () => {
  const view = createProjectileDrawView();
  const fill = createProjectileDrawWriter();
  const columns = { rows: new Float64Array(ROW.STRIDE), capacity: 1 };
  const shot = {
    type: 'projectile', alive: true, id: 21, occupantGeneration: 1, team: 0, radius: 0.5, ownerId: 9,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 60, y: 0, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_m', damageType: 'energy' },
  };
  const source = { entityList: [shot] };
  const publish = (tick, x, epoch = 1) => {
    source.tick = tick;
    source.entityList = x === null ? [] : [shot];
    shot.pos.x = x;
    assert.equal(view.apply({
      ...columns, ...fill(source, columns), scope: PROJECTILE_DRAW_SCOPE,
      epoch, sequence: tick, coverageTick: tick,
    }), true);
  };

  publish(10, 0);
  view.presentAt(10 / 60);
  const bolt = view.entities[0];
  let x = bolt.pos.x;
  let writes = 0;
  Object.defineProperty(bolt.pos, 'x', {
    get: () => x,
    set(value) { x = value; writes++; },
  });

  publish(13, 180);
  assert.equal(writes, 0, 'a later endpoint leaves a held position untouched');
  view.presentAt(10 / 60);
  assert.equal(writes, 0, 'same-clock host preparation does not rewrite the drawn position');
  assert.equal(bolt.pos.x, 0);
  view.presentAt(12 / 60);
  assert.equal(writes, 1, 'advancing the clock samples the extended track once');
  assert.ok(Math.abs(bolt.pos.x - 120) < 1e-9);
  view.presentAt(11 / 60);
  assert.ok(Math.abs(bolt.pos.x - 60) < 1e-9, 'an earlier draw clock still re-seats the same packet');

  view.presentAt(14 / 60);
  publish(16, null);
  assert.equal(view.entities[0], bolt, 'the coalesced packet holds the bolt until its upper end bound');
  view.noteImpact(21, 14);
  view.presentAt(14 / 60);
  assert.equal(view.entities.length, 0, 'a late impact ends the track at the unchanged draw clock');

  shot.occupantGeneration = 2;
  publish(14, 500, 2);
  view.presentAt(14 / 60);
  assert.equal(view.entities[0].worldEpoch, 2);
  assert.equal(view.entities[0].occupantGeneration, 2);
  assert.equal(view.entities[0].pos.x, 500, 'replacement epoch projects its own life even at the same clock');
});

function speedLength(recipe, speed) {
  return speed * recipe.flight.dashLength / 320;
}

test('one swept card reaches the committed hit, then the same id starts without its old trail', () => {
  const { scene, state, presenter, camera } = presenterHarness();
  state.playerId = 9;
  state.entities.set(9, { pos: { x: 0, z: 0 } });
  const frame = createCommittedCombatFrameView();
  const view = frame.projectiles;
  state.weaponVfxProjectiles = view.entities;
  const table = createCombatTable();
  const shot = { ...committedPulse(-2000), vel: { x: 120000, y: 600, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_m', damageType: 'energy' } };
  const show = (tick, entityList) => {
    view.applyTable(table.publish({ tick, simTime: tick / 60, playerId: 9,
      entities: new Map(), entityIndex: { ready: true, projectiles: entityList } }), 1);
    view.presentAt(tick / 60);
    state.simTime += 1 / 60;
    presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 720 });
    return presenter.bolts.writeCount;
  };
  assert.equal(show(10, [shot]), 0);
  frame.noteOutcome({ kind: 'projectile:hit', tick: 11, payload: { projectileId: shot.id, pos: { x: 1800, y: 9.5, z: 0 } } });
  assert.equal(show(11, []), 1, 'the segment crosses the view even with both ends outside');
  assert.equal(presenter.projectileSample.rows[0].terminal, true);
  const { head, tail } = boltAttributes(scene);
  assert.equal(head.getX(0), 1800);
  assert.equal(tail.getX(0), -2000);
  assert.equal(head.getY(0), 9.5);
  assert.equal(tail.getY(0), 0);
  assert.equal(show(12, []), 0);
  assert.equal(presenter.projectileSample.byId.size, 0, 'the contact interval owns the last retained row');
  shot.occupantGeneration++;
  shot.pos.x = -3;
  assert.equal(show(13, [shot]), 1);
  assert.equal(tail.getX(0), -3);
  assert.equal(head.getY(0), 0, 'a reused row forgets the retirement height');
  presenter.dispose();
});
