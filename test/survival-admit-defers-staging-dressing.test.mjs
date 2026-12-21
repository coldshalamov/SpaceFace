import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import * as partsLibrary from '../src/render/partsLibrary.js';

// Staging-sector dressing queued before the camera composed passes the enqueue gate. Once the
// frame proves it beyond the arena band, admission must cancel it instead of spending a
// decode/compose slot the survival drain and boundary settle would then wait out.
test('survival admission cancels off-arena dressing that queued before the first composed frame', async () => {
  const scheduledFrames = [];
  const previousRaf = globalThis.requestAnimationFrame;
  const previousWindow = globalThis.window;
  const previousScheduler = globalThis.scheduler;
  globalThis.requestAnimationFrame = (callback) => { scheduledFrames.push(callback); return scheduledFrames.length; };
  globalThis.scheduler = { postTask: (callback) => { scheduledFrames.push(callback); return scheduledFrames.length; } };
  try {
    const scene = new THREE.Scene();
    const starts = [];
    const player = { id: 'player', team: 0, pos: { x: 0, z: 0 } };
    const runtimeState = {
      mode: 'flight',
      playerId: player.id,
      player: { targetId: null },
      entities: new Map([[player.id, player]]),
      entityList: [player],
      settings: { video: {} },
      run: { kind: 'survival', phase: 'wave' },
      world: { currentSectorId: 'sector_helios_prime', frameOrigin: { x: 0, z: 0 } },
      // No liveZoom/composedZoom yet: nothing is provably off the glass at enqueue.
      camera: { fov: 50, aspect: 16 / 9, tilt: 60, focus: { x: 0, z: 0 } },
    };
    globalThis.window = { SF: { state: runtimeState } };
    const enqueue = ({ id, type, pos, options = {} }) => {
      const boundary = new THREE.Group();
      boundary.userData.authoredAssetState = 'loading';
      scene.add(boundary);
      const entity = { id, type, team: 0, alive: true, pos, mesh: boundary, data: {} };
      runtimeState.entities.set(id, entity);
      return partsLibrary.enqueueBoundaryUpgrade(scene, {
        boundary, entity, assetUrls: [`assets/${id}.glb`], options,
        run: () => { starts.push(id); boundary.userData.authoredAssetState = 'authored'; return Promise.resolve(); },
      });
    };
    const far = enqueue({ id: 'station-far', type: 'station', pos: { x: 900, z: 0 } });
    const visibleFar = enqueue({ id: 'fx-far-visible', type: 'fx', pos: { x: 905, z: 0 }, options: { admissionVisible: true } });
    assert.equal(partsLibrary.getAuthoredUpgradeQueueStats(scene).pending, 2,
      'before the first composed frame both bodies queue');

    runtimeState.camera.liveZoom = 380;
    for (let turn = 0; turn < 20 && scheduledFrames.length; turn++) {
      scheduledFrames.shift()(0);
      await new Promise((resolve) => setImmediate(resolve));
    }
    const farResult = await far;
    assert.equal(farResult.status, 'cancelled-before-load',
      'the off-arena station is cancelled at admission, re-armed for a later approach');
    assert.ok(!starts.includes('station-far'), 'the cancelled station never ran its decode/compose');
    await visibleFar;
    assert.ok(starts.includes('fx-far-visible'), 'an explicit opening-picture admission still runs');
    assert.deepEqual(partsLibrary.getAuthoredUpgradeQueueStats(scene), { pending: 0, running: false },
      'the queue reaches idle without the deferred body, so the drain stops waiting on it');
  } finally {
    if (previousRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = previousRaf;
    if (previousScheduler === undefined) delete globalThis.scheduler; else globalThis.scheduler = previousScheduler;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});
