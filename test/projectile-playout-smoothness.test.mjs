import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { WeaponVfxPresenter, resolveWeaponRecipe } from '../src/render/weapons/index.js';
import { COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketWriter } from '../src/runtime/combatDrawPacket.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';
import { feedCombatTable } from './helpers/combatTableFeed.mjs';

for (const hz of [60, 90, 144]) {
  test(`constant-velocity bolt playout is even at ${hz} Hz despite jittered 60 Hz commits`, () => {
    const speed = 60;
    const projectile = {
      id: 24, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
      pos: { x: 0, y: 0, z: 8 }, vel: { x: speed, y: 0, z: 0 }, data: { weaponId: 'wpn_pulse_laser_m' },
    };
    const source = { tick: 10, entityIndex: { ready: true, projectiles: [projectile] } };
    const writer = createCombatDrawPacketWriter(null, { capacity: 4 });
    const fill = createProjectileDrawWriter();
    const view = createCommittedCombatFrameView();
    const reader = view.createReader(() => 2, () => 0);
    const commit = (tick) => {
      source.tick = tick;
      projectile.pos.x = (tick - 10) * speed / 60;
      assert.ok(writer.write({
        schema: COMBAT_DRAW_PACKET_SCHEMA, epoch: 1, contentVersion: 1,
        scope: REPRESENTATIVE_COMBAT_SCOPE, admissionGeneration: 2, lifecycleGeneration: 0,
        adventureSceneRevision: 0, coverageTick: tick, gameplayCommit: tick, physicsCommit: tick,
        simTime: tick / 60, timeOrigin: 10000, monotonicMs: tick * 1000 / 60,
        resolvedInputSequence: tick, outcomeSequence: tick, playerId: 2,
      }, columns => fill(source, columns)));
      assert.ok(writer.returnCredit(reader.acceptTransfer(writer.takeTransfer())));
      const accepted = reader.read();
      assert.equal(view.applyAccepted(accepted, 2), true);
      feedCombatTable(view, accepted);
    };
    for (let tick = 10; tick <= 20; tick++) commit(tick);

    const scene = new THREE.Scene();
    const state = { weaponVfxProjectiles: view.projectiles.entities, entities: new Map(), settings: { video: {}, accessibility: {} } };
    const presenter = new WeaponVfxPresenter({ scene, state });
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
    camera.position.set(0, 80, 80);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const bolts = scene.getObjectByName('SF_WeaponEnergyBolts');
    const headAttr = bolts.geometry.getAttribute('aBoltPos');
    const tailAttr = bolts.geometry.getAttribute('aBoltPrev');
    const sizeAttr = bolts.geometry.getAttribute('aBoltSize');
    const recipe = resolveWeaponRecipe('wpn_pulse_laser_m');
    // fh2-x-read-the-enemy-2: the authored velocity streak rides in the head size, and the swept
    // segment (prev -> curr) covers the travel since the last drawn frame plus a 25% tail, so a fast
    // round at a low frame rate draws one continuous line. Both stay constant at constant speed.
    const expectedStreak = speed * recipe.flight.dashLength / 320;
    const dt = 1 / hz;
    const expectedSweep = speed * Math.min(dt, 1 / 15) * 1.25;
    // The drawing surface's clock trails the newest commit, as the snapshot fence's does.
    let clock = 17 / 60;
    state.simTime = clock;
    view.presentOnClock(clock);
    presenter.update(0, { state, camera, viewportHeight: 720 });
    let nextTick = 21;
    const positions = [];
    const streaks = [];
    const heads = [];
    const frames = Math.floor(hz / 3);
    for (let frame = 0; frame < frames; frame++) {
      const t = frame * dt;
      while (nextTick < 40 && (nextTick - 20) / 60 + ((nextTick * 7) % 3 - 1) * 0.004 <= t) {
        commit(nextTick++);
      }
      clock += dt;
      state.simTime = clock;
      assert.equal(view.presentOnClock(clock), true);
      presenter.update(dt, { state, camera, interpolationAlpha: (frame % 5) / 4, viewportHeight: 720 });
      positions.push(view.projectiles.entities[0].pos.x);
      streaks.push(Math.hypot(headAttr.getX(0) - tailAttr.getX(0), headAttr.getZ(0) - tailAttr.getZ(0)));
      heads.push(sizeAttr.getX(0));
    }
    for (const [i, streak] of streaks.entries()) {
      assert.ok(Math.abs(streak - expectedSweep) < 1e-4,
        `${hz} Hz frame ${i}: swept segment ${streak}, expected the frame's travel plus tail ${expectedSweep}`);
      assert.ok(Math.abs(heads[i] - expectedStreak) < 1e-4,
        `${hz} Hz frame ${i}: head streak ${heads[i]}, expected ${expectedStreak}`);
    }
    const expectedStep = speed * dt;
    const steps = positions.slice(1).map((x, i) => x - positions[i]);
    const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
    const variance = steps.reduce((a, b) => a + (b - mean) ** 2, 0) / steps.length;
    assert.ok(Math.abs(mean - expectedStep) < 1e-5, `${hz} Hz mean step ${mean}, expected ${expectedStep}`);
    assert.ok(variance < 1e-8, `${hz} Hz head-step variance ${variance}`);
    presenter.dispose();
  });
}
