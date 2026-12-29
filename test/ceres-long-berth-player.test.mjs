import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';

test('a pilot can take The Long Berth out the west side while Ceres refinery traffic works', async () => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 47 });
  try {
    const { state } = runtime;
    state.mode = 'flight';
    state.ui.screenStack = [];
    const player = runtime.spawn(makeShipEntitySpec('ship_kestrel', {
      isPlayer: true, player: state.player, team: 0, pos: { x: 0, z: 0 }
    }));
    state.playerId = player.id;
    const world = runtime.getSystem('world');
    world.enterSector('sector_ceres_belt');
    const wreck = state.entityList.find(e => e.data?.oneOffId === 'oneoff_abandoned_tug');
    assert.ok(wreck?.collides && wreck.mass === 180);
    const here = { ...wreck.pos };
    world.relocatePlayerInSector({ x: here.x - 100, z: here.z, heading: Math.PI }, { reason: 'long-berth-approach' });
    assert.ok(await runtime.getSystem('physics').prepareBackend(state));
    const send = event => runtime.getSystem('input').ingestLaneDomEvent(event);
    const step = () => runtime.step(1 / 60);
    send({ type: 'viewport', width: 1280, height: 720 });
    step();
    // Supply the flight canvas projection only. Selection still has to find
    // the real body among the other foreground hulls.
    const point = { ...wreck.pos, active: true, screenX: 840, screenY: 360 };
    send({ type: 'pointermove', clientX: point.screenX, clientY: point.screenY, overFlightCanvas: true });
    send({ type: 'cursorProjection', ...wreck.pos, tetherPointer: point });
    step();
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    step();
    assert.equal(state.player.tether.active, true);
    assert.equal(state.player.tether.targetId, wreck.id);
    send(flightKeyDownDescriptor(state, { code: 'KeyW' }));
    for (let i = 0; i < 360 && wreck.pos.x > here.x - 60; i++) step();
    send(flightKeyUpDescriptor({ code: 'KeyW' }));
    step();
    assert.strictEqual(state.entities.get(wreck.id), wreck);
    assert.equal(state.player.tether.active, true);
    assert.equal(state.player.tether.targetId, wreck.id);
    assert.ok(wreck.pos.x <= here.x - 60);
  } finally { runtime.dispose(); }
});
