import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';

import { contextUiAllowed } from '../src/data/inputContexts.js';
import { createChaseCamera } from '../src/render/camera.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { beginWorldFrame } from '../src/render/worldFrame.js';

async function checkRestore(speed) {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', seed: 2013, nodeSafeOnly: true });
  try {
    const { state, bus } = runtime;
    const save = runtime.getSystem('save');
    state.mode = 'flight';
    state.settings.gameplay.tutorialHints = false;
    const player = runtime.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 120, z: -80 },
      vel: { x: -speed, z: 0 }, hull: 100, hullMax: 100, radius: 6, data: { defId: 'ship_kestrel' } });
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
    const savedSectorId = envelope.data.world.currentSectorId;
    const savedLife = player.occupantGeneration;
    camera.snapToPlayer();
    camera.setFieldBuildMode(true);
    camera.panFieldBuild(1000, 0);
    const moving = { gameDt: 1 / 60, steerDt: 1 / 60, wallDt: 1 / 60 };
    for (let frame = 0; frame < 30; frame++) camera.follow(moving);
    const liveBlend = camera.getFieldBuildState().blend;
    camera.setFieldBuildMode(false);
    camera.follow(moving);
    const closingBlend = camera.getFieldBuildState().blend;
    assert(closingBlend > 0 && closingBlend < liveBlend, 'ordinary Field Build closes with its existing ease');
    assert(Math.abs(projectedPlayer().x) > 1, 'the departing camera still has its Field Build pan');
    assert(contextUiAllowed(state, 'load'));

    bus.on('save:loaded', () => camera.snapToRestoredPlayer());
    assert.equal(save.loadEnvelope(envelope, 'quick'), true, 'the public load route restores the prepared envelope');
    // The fixture saves before any sector entry (null sector); both routes repair that to the
    // starting sector. The protected behaviour is reacquiring that promoted sector unchanged.
    assert.equal(state.world.currentSectorId, savedSectorId ?? 'sector_helios_prime', 'restored sector matches the saved sector (null repaired to the starting sector)');
    const restored = state.entities.get(state.playerId);
    assert.equal(restored.occupantGeneration, savedLife, 'the same ship, not a stranger wearing its number');
    camera.follow(beginWorldFrame({ presentedS: state.simTime, jumped: true }));
    const opening = projectedPlayer();
    if (speed === 0) assert(Math.abs(opening.x) < .05, 'the held opening centers a stopped ship');
    else assert(opening.x < -.2, 'the held opening already leads the coasting ship');
    assert.equal(camera.getFieldBuildState().panX, 0);
    const zoom = state.camera.displayedZoom;
    for (let i = 1; i <= 120; i++) {
      restored.pos.x += restored.vel.x / 60;
      const frame = beginWorldFrame({ presentedS: state.simTime + i / 60, wallDt: 1 / 60 });
      camera.follow(frame, 1);
      assert.ok(projectedPlayer().distanceTo(opening) < 1e-5, `no camera travel after reveal, frame ${i}`);
      assert.ok(Math.abs(state.camera.displayedZoom - zoom) < 1e-5, 'zoom starts settled');
    }
  } finally {
    runtime.dispose();
  }
}

test('the public load route refuses a checksum-tampered envelope and keeps the live world', async () => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', seed: 2013, nodeSafeOnly: true });
  try {
    const { state, bus } = runtime;
    const save = runtime.getSystem('save');
    state.mode = 'flight';
    const player = runtime.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 120, z: -80 },
      vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 6, data: { defId: 'ship_kestrel' } });
    state.playerId = player.id;
    runtime.getSystem('world').newGame();
    bus.emit('game:started', {});
    assert(await runtime.getSystem('physics').prepareBackend(state, { reset: true }));
    const envelope = JSON.parse(JSON.stringify(save.serialize('quick')));
    envelope.data.player.credits += 9999; // checksum intentionally left stale
    const errors = [];
    bus.on('save:error', (p) => errors.push(p));
    const beforeId = state.playerId, beforePos = { ...player.pos };
    assert.equal(save.loadEnvelope(envelope, 'quick'), false, 'the public route refuses loudly instead of restoring tampered bytes');
    assert.equal(errors.at(-1)?.reason, 'checksum');
    assert.equal(state.playerId, beforeId);
    assert.deepEqual({ ...state.entities.get(beforeId).pos }, beforePos, 'a refused load leaves the live ship where it was');
  } finally {
    runtime.dispose();
  }
});

test('Adventure quick load centers the stopped ship on the held opening picture', () => checkRestore(0));
test('Adventure quick load opens with the coasting ship already at settled framing', () => checkRestore(570));
