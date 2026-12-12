import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { CHASE_CAMERA_DISTANCE, WeaponVfxPresenter } from '../src/render/weapons/index.js';
import { FLIGHT_MODE, resolveWeaponRecipe, weaponDrawRecipe, listWeaponRecipes } from '../src/render/weapons/recipes.js';
import { projectileSkipsVisualFactoryMesh, WEAPON_DRAW_VARIANTS, weaponDrawKey } from '../src/data/vfxProfiles.js';
import { WEAPONS } from '../src/data/weapons.js';

test('worker mesh decisions match the presenter for every mount and custom fallback', () => {
  assert.deepEqual(Object.keys(listWeaponRecipes()), WEAPON_DRAW_VARIANTS);
  for (const w of [...WEAPONS, { id: 'custom_mount' }, { id: 'custom_ray', continuous: true }]) {
    const projectile = { type: 'projectile', data: { ...w, weaponId: w.id } };
    const recipe = resolveWeaponRecipe(w.id, projectile.data);
    assert.equal(weaponDrawRecipe(weaponDrawKey(w.id, projectile.data)), recipe, w.id);
    assert.equal(projectileSkipsVisualFactoryMesh(projectile), recipe.flight.mode === FLIGHT_MODE.ENERGY_CARD, w.id);
  }
});

function chaseCamera() {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 4000);
  camera.position.set(0, 54.9, -CHASE_CAMERA_DISTANCE);
  camera.lookAt(0, 0, 0);
  return camera;
}

test('worker pulse projectiles reach the weapon presenter and retire through the lane', async () => {
  const scenarioContract = JSON.parse(readFileSync(
    new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8',
  ));
  const stepHook = { fn: null };
  const worker = createSimHost({ onStep: (state) => stepHook.fn?.(state) });
  let leanH = null;
  let lane = null;
  let deliver;
  let resolveTick;
  let rejectTick;
  const channelFactory = () => ({
    post(message) {
      if (message.kind === 'shutdown') return;
      const msg = structuredClone(message);
      const isInit = msg.kind === 'init';
      if (isInit) { leanH = createLeanWorkerHarness({ init: msg, host: worker.host }); stepHook.fn = leanH.onStep; }
      const operation = isInit
        ? worker.init({ ...msg, scenarioContract })
        : worker.tick({ ...msg, kind: 'tick' });
      Promise.resolve(operation).then((reply) => {
        if (isInit) {
          deliver({ kind: 'ready', seq: msg.seq, ...structuredClone(reply), leanTransport: leanH.ready });
          return;
        }
        // The lean worker answers a clock command with ring records plus one durable message.
        reply.commandSequence = Number.isSafeInteger(msg.commandSequence) ? msg.commandSequence : 0;
        leanH.publish(reply, { deliver: (m) => deliver(structuredClone(m)) });
        pumpLane(lane);
        if (msg.steps > 0 && resolveTick) {
          const resolve = resolveTick;
          resolveTick = null;
          rejectTick = null;
          resolve(reply);
        }
      }, (error) => {
        deliver({ kind: 'error', seq: msg.seq, message: String(error?.message || error),
          stack: error?.stack || null });
        if (rejectTick) {
          const reject = rejectTick;
          resolveTick = null;
          rejectTick = null;
          reject(error);
        }
      });
    },
    onMessage(callback) { deliver = callback; },
    terminate() { worker.shutdown(); },
  });

  const state = createGameState(4242);
  lane = createSimLaneRuntime({
    state,
    registry: {},
    bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory,
  });
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene() });
  const camera = chaseCamera();
  const tick = () => new Promise((resolve, reject) => {
    resolveTick = resolve;
    rejectTick = reject;
    lane.runner.stepOnce();
  });

  try {
    await lane.readyPromise;
    const shot = worker.host.runtime.spawn({
      type: 'projectile',
      team: 0,
      ownerId: 1,
      radius: 0.7,
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 320, z: 0 },
      data: { weaponId: 'wpn_pulse_laser_s', damageType: 'energy' },
    });
    assert.equal(projectileSkipsVisualFactoryMesh(shot), true,
      'the starter pulse shot is deliberately excluded from generic projectile meshes');

    const firstReply = await tick();
    assert.ok(firstReply.weaponVfxProjectiles.some((row) => row.entityId === shot.id),
      'the worker ships the mesh-skipped pulse pose on its dedicated VFX channel');
    assert.ok(!firstReply.entityVitals.some(([id]) => id === shot.id),
      'the worker does not also ship vitals that the journal cannot consume');
    assert.equal(state.entities.has(shot.id), false,
      'the VFX row stays outside the authoritative entity map');
    assert.equal(state.weaponVfxProjectiles.length, 1,
      'the main lane reconciles the dedicated row into the presenter feed');

    presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 1000 });
    assert.equal(presenter.bolts.live, 1, 'the main-thread presenter creates the visible bolt');
    assert.equal(presenter.bolts.pos.getX(0), 0);

    shot.prevPos.x = 0;
    shot.pos.x = 20;
    await tick();
    presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 1000 });
    assert.equal(presenter.bolts.pos.getX(0), 20,
      'the presented bolt follows the current worker pose');

    worker.host.runtime.getSystem('core').helpers.removeEntity(shot.id, { immediate: true });
    await tick();
    presenter.update(1 / 60, { state, camera, interpolationAlpha: 1, viewportHeight: 1000 });
    assert.equal(state.weaponVfxProjectiles.length, 0,
      'the per-tick replacement channel removes retired projectiles');
    assert.equal(presenter.bolts.live, 0, 'the presenter releases a retired bolt');
  } finally {
    presenter.dispose();
    lane.close();
    worker.shutdown();
  }
});
