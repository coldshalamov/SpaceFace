import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { WeaponVfxPresenter, resolveWeaponRecipe } from '../src/render/weapons/index.js';
import {
  COMBAT_DRAW_ROW as ROW,
  COMBAT_DRAW_PACKET_SCHEMA,
  createCombatDrawPacketWriter,
} from '../src/runtime/combatDrawPacket.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';
import {
  createProjectileDrawView,
  createProjectileDrawWriter,
  PROJECTILE_DRAW_SCOPE,
} from '../src/runtime/projectileDrawFrames.js';

function presenterHarness() {
  const scene = new THREE.Scene();
  const state = {
    weaponVfxProjectiles: [],
    entities: new Map(),
    settings: { video: {}, accessibility: {} },
  };
  const presenter = new WeaponVfxPresenter({ scene, state });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, 80, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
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

test('a fresh bolt streak is clamped to the distance travelled since spawn', () => {
  const { scene, state, presenter, camera } = presenterHarness();
  const shot = committedPulse(1.5, { travel: 1.5 });
  state.weaponVfxProjectiles = [shot];
  presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 720 });
  const { head, tail } = boltAttributes(scene);
  assert.equal(head.getX(0), 1.5);
  assert.ok(Math.abs(tail.getX(0)) < 1e-5,
    `tail clamps at the muzzle/spawn point, got ${tail.getX(0)}`);
  assert.ok(tail.getX(0) >= -1e-5, 'tail never extends behind the muzzle');

  shot.travelDistance = 0;
  shot.pos.x = shot.latestPos.x = 0;
  presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 720 });
  assert.equal(tail.getX(0), head.getX(0), 'zero travel leaves a zero-length streak');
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
  assert.ok(Math.abs(entity.pos.x - 181) < 1e-9,
    'extrapolation uses the last velocity but is bounded to one tick');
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

test("the lead owner's bolts are drawn at the lead moment and everyone else's at the presented moment", () => {
  const view = createProjectileDrawView();
  const fill = createProjectileDrawWriter();
  const columns = { rows: new Float64Array(ROW.STRIDE * 2), capacity: 2 };
  const make = (id, ownerId) => ({
    type: 'projectile', alive: true, id, occupantGeneration: 1, team: 0, radius: 0.5, ownerId,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 60, y: 0, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_m', damageType: 'energy' },
  });
  const mine = make(31, 1);
  const theirs = make(32, 2);
  const source = { tick: 10, entityList: [mine, theirs] };
  for (let tick = 10; tick <= 20; tick++) {
    source.tick = tick;
    mine.pos.x = theirs.pos.x = tick - 10;
    const counts = fill(source, columns);
    assert.equal(view.apply({
      ...columns, ...counts, scope: PROJECTILE_DRAW_SCOPE,
      epoch: 1, sequence: tick, coverageTick: tick, simTime: tick / 60,
    }), true);
  }
  view.presentAt(15 / 60, 19.5 / 60, 1);
  const byId = new Map(view.entities.map(entity => [entity.id, entity]));
  assert.ok(Math.abs(byId.get(31).pos.x - 9.5) < 1e-9);
  assert.ok(Math.abs(byId.get(32).pos.x - 5) < 1e-9);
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
  view.presentAt(10 / 60, 10 / 60, 9, true);
  const bolt = view.entities[0];
  let x = bolt.pos.x;
  let writes = 0;
  Object.defineProperty(bolt.pos, 'x', {
    get: () => x,
    set(value) { x = value; writes++; },
  });

  publish(13, 180);
  assert.equal(writes, 1, 'a new packet projects its updated track at the held draw clock');
  view.presentAt(10 / 60, 10 / 60, 9, true);
  assert.equal(writes, 1, 'same-clock host preparation does not rewrite the drawn position');
  assert.equal(bolt.pos.x, 0);
  view.presentAt(10 / 60, 12 / 60, 9, true);
  assert.ok(Math.abs(bolt.pos.x - 120) < 1e-9, 'the new player lead changes this same packet’s draw');
  view.presentAt(10 / 60, 12 / 60, 7, true);
  assert.equal(bolt.pos.x, 0, 'changing the lead owner changes the clock used for the bolt');

  view.presentAt(14 / 60, 14 / 60, 9, true);
  const eased = bolt.pos.x;
  view.presentAt(14 / 60, 14 / 60, 9, false);
  assert.ok(eased < bolt.pos.x, 'a different coast mode projects even on matching clock values');
  view.presentAt(11 / 60, 11 / 60, 9, true);
  assert.ok(Math.abs(bolt.pos.x - 60) < 1e-9, 'an earlier draw clock still re-seats the same packet');

  view.presentAt(14 / 60, 14 / 60, 9, true);
  publish(16, null);
  assert.equal(view.entities[0], bolt, 'the coalesced packet holds the bolt until its upper end bound');
  view.noteImpact(21, 14);
  view.presentAt(14 / 60, 14 / 60, 9, true);
  assert.equal(view.entities.length, 0, 'a late impact ends the track at the unchanged draw clock');

  shot.occupantGeneration = 2;
  publish(14, 500, 2);
  view.presentAt(14 / 60, 14 / 60, 9, true);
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
  const fill = createProjectileDrawWriter();
  const columns = { rows: new Float64Array(ROW.STRIDE), capacity: 1 };
  const shot = { ...committedPulse(-2000), vel: { x: 120000, y: 0, z: 0 },
    data: { weaponId: 'wpn_pulse_laser_m', damageType: 'energy' } };
  const show = (tick, entityList) => {
    const counts = fill({ tick, entityList }, columns);
    view.apply({ ...columns, ...counts, scope: REPRESENTATIVE_COMBAT_SCOPE,
      epoch: 1, sequence: tick, coverageTick: tick, simTime: tick / 60 });
    view.presentAt(tick / 60);
    presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 720 });
    return presenter.bolts.writeCount;
  };
  assert.equal(show(10, [shot]), 0);
  frame.noteOutcome({ kind: 'projectile:hit', tick: 11, payload: { projectileId: shot.id, pos: { x: 1800, z: 0 } } });
  assert.equal(show(11, []), 1, 'the segment crosses the view even with both ends outside');
  const { head, tail } = boltAttributes(scene);
  assert.equal(head.getX(0), 1800);
  assert.equal(tail.getX(0), -2000);
  assert.equal(show(12, []), 0);
  shot.occupantGeneration++;
  shot.pos.x = -3;
  assert.equal(show(13, [shot]), 1);
  assert.equal(tail.getX(0), -3);
  presenter.dispose();
});
