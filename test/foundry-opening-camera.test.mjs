// The first picture is the flight picture: close, the ship and a crate on its right,
// on every screen shape, with no establishing shot between the pilot and the stick.
// (b15776ec63 removed the establishing shot; the opening court carries no flywheel load,
// so only the spill crate is checked here.)
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createGameState } from '../src/core/gameState.js';
import { planFoundryHall, foundryHallFieldSpot } from '../src/data/foundryHall.js';
import { FOUNDRY_SPILL_CRATE } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { createChaseCamera, SWARM_CHASE_ZOOM } from '../src/render/camera.js';

const center = { x: -1900, z: -2460 }, frameOrigin = { x: -2048, z: -2048 };
const hall = planFoundryHall({ at: center });

for (const [name, innerWidth, innerHeight] of [['wide', 1920, 1080], ['ultrawide', 2560, 1080], ['tablet', 1024, 768], ['phone', 844, 390]]) {
  test(`the opening court on a ${name} screen`, () => {
    const state = createGameState(4242);
    const player = { id: 1, type: 'ship', alive: true, pos: { ...hall.start }, prevPos: { ...hall.start },
      vel: { x: 0, z: 0 }, rot: 0, radius: 14, data: {}, flags: {} };
    state.mode = 'loading';
    state.playerId = player.id;
    state.entities.set(player.id, player);
    state.entityList.push(player);
    state.run = { kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, wave: 1, phase: 'active', retireToken: 1 };
    state.world.frameOrigin = frameOrigin;
    state.input = { moveX: 0, moveZ: 0, actions: {} };
    state.render = {};
    state.settings.video.fov = 50;
    const camera = createChaseCamera(state, { innerWidth, innerHeight }, null, null);
    camera.follow({ gameDt: 0, steerDt: 0, wallDt: 0, wallNowMs: 5000 }, 1);
    assert.equal(state.camera.displayedZoom, SWARM_CHASE_ZOOM);
    camera.obj.updateMatrixWorld(true);
    const at = (x, z) => new Vector3(x - frameOrigin.x, 0, z - frameOrigin.z).project(camera.obj);
    const ship = at(player.pos.x, player.pos.z);
    assert.ok(Math.abs(ship.x) < 0.2 && Math.abs(ship.y) < 0.4, 'the ship is the middle of it');
    for (const load of [FOUNDRY_SPILL_CRATE]) {
      // A squarer screen cuts the outer half of the crate until the first Wasp is near and the camera steps back.
      for (const side of innerWidth / innerHeight > 1.5 ? [-1, 1] : [0]) {
        const p = at(center.x + load.x + side * load.radius, center.z + load.z);
        assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 0.8, `${load.id} is in the picture (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
      }
      assert.ok(foundryHallFieldSpot(hall, center.x + load.x, center.z + load.z, load.radius), `${load.id} is on open floor`);
    }
    assert.ok(at(center.x + FOUNDRY_SPILL_CRATE.x, center.z).x > 0, 'the crate is on the right, where the pack comes from');
  });
}
