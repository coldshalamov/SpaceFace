import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { applyWeaponVfxProjectiles, createReadModel } from '../src/sim/runtime/simReadModel.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../src/core/renderTable.js';
import { createProjectileDrawWriter, createProjectileDrawView } from '../src/runtime/projectileDrawFrames.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime, projectWeaponVfxPositions } from '../src/core/simLaneMain.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { CHASE_CAMERA_DISTANCE, WeaponVfxPresenter } from '../src/render/weapons/index.js';
import { FLIGHT_MODE, resolveWeaponRecipe, weaponDrawRecipe, listWeaponRecipes } from '../src/render/weapons/recipes.js';
import { projectileSkipsVisualFactoryMesh, WEAPON_DRAW_VARIANTS, weaponDrawKey } from '../src/data/vfxProfiles.js';
import { WEAPONS } from '../src/data/weapons.js';

// Equipped recipes add per-weapon delivery facts (46bc6ab65d); the picture itself must still match
// on both routes. A contact weapon fires no shot.
const DELIVERY_FACTS = ['primitive', 'coneRange', 'halfAngle', 'delivery', 'drawKey'];
const picture = (recipe) => Object.fromEntries(Object.entries(recipe).filter(([key]) => !DELIVERY_FACTS.includes(key)));

test('worker mesh decisions match the presenter for every mount and custom fallback', () => {
  // Recipes are looked up by variant name, so the set must match; their order does not matter.
  assert.deepEqual(Object.keys(listWeaponRecipes()).sort(), [...WEAPON_DRAW_VARIANTS].sort());
  for (const w of [...WEAPONS, { id: 'custom_mount' }, { id: 'custom_ray', continuous: true }]) {
    const projectile = { type: 'projectile', data: { ...w, weaponId: w.id } };
    const recipe = resolveWeaponRecipe(w.id, projectile.data);
    if (recipe.delivery === 'contact') continue;
    assert.deepEqual(picture(weaponDrawRecipe(weaponDrawKey(w.id, projectile.data))), picture(recipe), w.id);
    assert.equal(projectileSkipsVisualFactoryMesh(projectile), recipe.flight.mode === FLIGHT_MODE.ENERGY_CARD, w.id);
  }
});

test('full shot snapshots retire missing ids even with duplicates, and only membership invalidates the list', () => {
  const model = createReadModel();
  const a = { entityId: 7, x: 10 }, b = { entityId: 12, x: 15 };
  applyWeaponVfxProjectiles(model, [a, b]);
  const row = model.weaponVfxProjectiles.get(7);
  const version = model.weaponVfxVersion;
  applyWeaponVfxProjectiles(model, [b, { ...a, x: 22 }]);
  assert.equal(model.weaponVfxVersion, version);
  assert.equal(row.pos.x, 22);
  applyWeaponVfxProjectiles(model, [a, a]);
  assert.equal(model.weaponVfxProjectiles.size, 1);
  assert.equal(model.weaponVfxProjectiles.get(7), row);
  assert.equal(model.weaponVfxVersion, version + 1);
  applyWeaponVfxProjectiles(model, [{ ...a, alive: false }]);
  assert.equal(model.weaponVfxVersion, version + 2);
  applyWeaponVfxProjectiles(model, []);
  assert.equal(model.weaponVfxProjectiles.size, 0);
});

test('reply-fed shots keep climbing between worker packets and re-anchor on a reused id', () => {
  const model = createReadModel();
  const shot = { entityId: 7, x: 4, y: -24, z: 16, prevY: -28, vx: 96, vy: 280, vz: 88 };
  applyWeaponVfxProjectiles(model, [shot], 12);
  const bolt = model.weaponVfxProjectiles.get(7);
  projectWeaponVfxPositions(model, 12.125);
  assert.deepEqual(bolt.prevPos, { x: 4, y: -24, z: 16 });
  assert.deepEqual(bolt.pos, { x: 16, y: 11, z: 27 });
  projectWeaponVfxPositions(model, 12.125);
  assert.equal(bolt.pos.y, 11);
  projectWeaponVfxPositions(model, 15);
  assert.equal(bolt.pos.y, 116);
  applyWeaponVfxProjectiles(model, [shot, { ...shot, y: 60, vy: -96 }], 15);
  projectWeaponVfxPositions(model, 15.25);
  assert.equal(bolt.prevPos.y, 60);
  assert.equal(bolt.pos.y, 36);
  applyWeaponVfxProjectiles(model, [{ entityId: 7, x: 1, vx: 40 }], 16);
  projectWeaponVfxPositions(model, 15.9);
  assert.deepEqual(bolt.pos, { x: 1, y: 0, z: 0 });
});

test('committed bolts carry the authored bank, disc and flame wakes across reused ids', t => {
  const table = createRenderTable({ capacity: 8, shared: false });
  const writer = createRenderTableWriter(table, { groups: { projectiles: createProjectileDrawWriter() } });
  const reader = createRenderTableReader(table);
  const view = createProjectileDrawView();
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene() });
  t.after(() => presenter.dispose());
  const state = createGameState(42);
  state.playerId = 1;
  presenter.state = state;
  const shot = { type: 'projectile', id: 44, ownerId: 2, team: 1, alive: true, flags: {},
    radius: 1, rot: 0, pos: {x: 0, y: 0, z: 0}, vel: {x: 120, y: 0, z: 0} };
  state.entityList = [shot];
  state.entities.set(shot.id, shot);
  let tick = 40;
  for (const weaponId of ['wpn_bank_stream_m', 'wpn_disc_launcher_m', 'wpn_flamethrower_s', 'unknown_mount']) {
    state.tick = shot.occupantGeneration = ++tick;
    shot.data = { weaponId };
    writer.writeTick(state, tick, tick / 60, 0);
    view.applyTable(reader.latest({}).slot, 5);
    view.presentAt(tick / 60);
    presenter._syncBolts(view.entities, 1, null, 1 / 60);
    assert.ok(presenter.bolts.byEntity.has(shot.id), weaponId);
    const slot = presenter.ribbons.byEntity.get(shot.id);
    if (weaponId === 'unknown_mount') {
      assert.ok(slot == null || presenter.ribbons.lingerAge[slot] > 0, 'no new wake from an unknown mount');
      continue;
    }
    const flight = resolveWeaponRecipe(weaponId).flight;
    assert.equal(presenter.ribbons.width[slot], Math.fround(flight.ribbonWidth), weaponId);
    assert.equal(presenter.ribbons.linger[slot], Math.fround(flight.ribbonLinger), weaponId);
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
