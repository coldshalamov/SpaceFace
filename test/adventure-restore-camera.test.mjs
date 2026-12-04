import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';

import { contextUiAllowed } from '../src/data/inputContexts.js';
import { createChaseCamera } from '../src/render/camera.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';

test('Adventure quick load centers the restored player while the opening picture holds', async () => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', seed: 2013, nodeSafeOnly: true });
  try {
    const { state, bus } = runtime;
    const save = runtime.getSystem('save');
    state.mode = 'flight';
    state.settings.gameplay.tutorialHints = false;
    const player = runtime.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 120, z: -80 },
      vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 6, data: { defId: 'ship_kestrel' } });
    state.playerId = player.id;
    runtime.getSystem('world').newGame();
    runtime.getSystem('economy').newGame();
    bus.emit('game:started', {});
    assert(await runtime.getSystem('physics').prepareBackend(state, { reset: true }));

    const camera = createChaseCamera(state, { innerWidth: 1280, innerHeight: 720 });
    const projectedPlayer = () => {
      const { x, z } = state.entities.get(state.playerId).pos;
      const origin = state.world.frameOrigin ?? { x: 0, z: 0 };
      camera.obj.updateMatrixWorld(true);
      return new Vector3(x - origin.x, 0, z - origin.z).project(camera.obj);
    };
    const envelope = JSON.parse(JSON.stringify(save.serialize('quick')));
    const prepared = save._prepareEnvelope(envelope);
    assert.equal(prepared.ok, true, prepared.reason);
    const savedLife = player.occupantGeneration;
    camera.snapToPlayer();
    camera.setFieldBuildMode(true);
    camera.panFieldBuild(1000, 0);
    for (let frame = 0; frame < 30; frame++) camera.follow(1 / 60);
    const liveBlend = camera.getFieldBuildState().blend;
    camera.setFieldBuildMode(false);
    camera.follow(1 / 60);
    const closingBlend = camera.getFieldBuildState().blend;
    assert(closingBlend > 0 && closingBlend < liveBlend, 'ordinary Field Build closes with its existing ease');
    assert(Math.abs(projectedPlayer().x) > 1, 'the departing camera still has its Field Build pan');
    assert(contextUiAllowed(state, 'load'));

    bus.on('save:loaded', () => camera.snapToRestoredPlayer());
    save._restoreFrameYield = async () => {};
    assert(await save._restorePreparedEnvelopeAsync(prepared, 'quick'));
    assert.notEqual(state.entities.get(state.playerId).occupantGeneration, savedLife);
    camera.follow(0);
    assert(Math.abs(projectedPlayer().x) < .05, 'the held opening camera keeps the restored player centered');
    assert.equal(camera.getFieldBuildState().panX, 0);
  } finally {
    runtime.dispose();
  }
});
