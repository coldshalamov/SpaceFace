// From the mouth of the hearth through to close combat, on the pilot's bearing.
// The same real pose has to drive the reticle, the field and the worker.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { evaluateFoundryFirstScreen, foundryFirstScreenLandmarks, readFoundryFirstScreenProjection } from '../scripts/lib/foundryFirstScreenEvidence.mjs';
import { FOUNDRY_OPENING_CRUCIBLE, INDUCTION_CRUCIBLE } from '../src/data/hazardTotems.js';
import { createFoundryArrival } from '../src/render/foundryArrival.js';
import { SWARM_ZOOM } from '../src/render/tabletopPolicy.js';
import { createGameState } from '../src/core/gameState.js';
import { planFoundryHall, foundryHallFieldSpot } from '../src/data/foundryHall.js';
import { FOUNDRY_SPILL_CRATE } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { createChaseCamera, SWARM_CHASE_ZOOM } from '../src/render/camera.js';

const center = { x: -1900, z: -2460 }, frameOrigin = { x: -2048, z: -2048 };
const hall = planFoundryHall({ at: center });

for (const [name, innerWidth, innerHeight] of [['laptop', 1280, 720], ['wide', 1920, 1080], ['ultrawide', 2560, 1080], ['tablet', 1024, 768], ['phone', 844, 390]]) {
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
    const at = (x, z, y = 0) => new Vector3(x - frameOrigin.x, y, z - frameOrigin.z).project(camera.obj);
    let ship = at(player.pos.x, player.pos.z);
    assert.ok(Math.abs(ship.x) < .22 && Math.abs(ship.y) < .4, 'pilot inboard even with the press in view');
    state.mode = 'flight';
    let framing;
    if (name === 'laptop') {
      state.render.readWorldRaster = () => ({ width: innerWidth, height: innerHeight });
      state.entityList.push(...hall.openingRocks.map((pos, i) => ({
        id: i + 2, type: 'asteroid', alive: true, pos, data: { openingPocket: true }, mass: 120,
      })));
      const scene = {};
      const owner = { scene, _foundrySet: { root: { parent: scene }, center },
        worldToScreen({ x, y, z }) {
          const p = at(x, z, y);
          return { x: (1 + p.x) * innerWidth * .5, y: (1 - p.y) * innerHeight * .5,
            onScreen: Math.abs(p.x) < 1 && Math.abs(p.y) < 1, behind: p.z > 1 };
        } };
      framing = () => evaluateFoundryFirstScreen(readFoundryFirstScreenProjection(foundryFirstScreenLandmarks(),
        { innerWidth, innerHeight, SF: { state, registry: new Map([['render', owner]]) }, performance }));
      const receipt = framing();
      assert.deepEqual(receipt.checks, { gatehouse: true, pressThroat: true, throwables: true, hearthRim: true });
      assert.ok(receipt.throwablesInClear >= 6);
    }
    let last = camera.obj.position.y;
    const active = name === 'tablet';
    for (let i = 1; i <= (active ? 26 : 56); i++) {
      state.simTime = i / 30;
      state.input.moveX = active && i === 1 ? 1 : 0;
      camera.follow({ gameDt: 1/30, steerDt: 1/30, wallDt: 1/30, wallNowMs: 5000 + i * 1000/30 }, 1);
      assert.ok(camera.obj.position.y <= last + 1, 'easing descends continuously');
      if (active && i === 1) assert.ok(camera.obj.position.y < last, 'manual input starts the dive on that very frame');
      last = camera.obj.position.y;
      if (framing && i === 18) {
        camera.obj.updateMatrixWorld(true);
        assert.deepEqual(framing().checks, { gatehouse: true, pressThroat: true, throwables: true, hearthRim: true },
          'the pilot sees the whole court even when the first unobscured frame arrives late');
      }
    }
    camera.obj.updateMatrixWorld(true);
    assert.ok(last < SWARM_CHASE_ZOOM + 5, 'settled at flight distance');
    ship = at(player.pos.x, player.pos.z);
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

    // Before any input, keep both real choices in the flight frame. A catch should
    // then keep the dial visible above the contact plane, on the metal crown.
    const { radius, mass, look } = INDUCTION_CRUCIBLE;
    const pos = { x: center.x + FOUNDRY_OPENING_CRUCIBLE.x, z: center.z + FOUNDRY_OPENING_CRUCIBLE.z };
    const pot = { id: 31, type: 'prop', alive: true, radius, mass, pos, prevPos: { ...pos }, vel: { x: 0, z: 0 },
      data: { hazardTotem: 'fire' }, flags: {} };
    state.entities.set(pot.id, pot);
    state.entityList.push(pot);
    for (let i = 1; i <= 60; i++) {
      state.simTime += 1/30;
      camera.follow({ gameDt: 1/30, steerDt: 1/30, wallDt: 1/30, wallNowMs: 7000 + i * 1000/30 }, 1);
    }
    camera.obj.updateMatrixWorld(true);
    const crown = at(pos.x, pos.z, look.crownY);
    assert.ok(Math.max(Math.abs(crown.x), Math.abs(crown.y)) < .92,
      `the uncovered crown is an aimable target before F (${crown.x.toFixed(2)}, ${crown.y.toFixed(2)})`);
    const crate = at(center.x + FOUNDRY_SPILL_CRATE.x, center.z + FOUNDRY_SPILL_CRATE.z);
    assert.ok(Math.max(Math.abs(crate.x), Math.abs(crate.y)) < .85);
    assert.ok(Math.hypot((crate.x - crown.x) * innerWidth, (crate.y - crown.y) * innerHeight) / 2 > 58,
      'the pointer can address the crate and the crown separately');
    state.player.tether = { active: true, targetId: pot.id, restLength: Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z) };
    for (let i = 1; i <= 60; i++) {
      state.simTime += 1/30;
      camera.follow({ gameDt: 1/30, steerDt: 1/30, wallDt: 1/30, wallNowMs: 9000 + i * 1000/30 }, 1);
      camera.obj.updateMatrixWorld(true);
      const p = at(player.pos.x, player.pos.z);
      assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y)) < .70, 'pilot stays inside the central frame while opening');
    }
    assert.ok(state.camera.displayedZoom <= SWARM_ZOOM.rope + 0.01);
    const dial = at(pos.x, pos.z, look.crownY);
    assert.ok(Math.abs(dial.x) < 0.97 && Math.abs(dial.y) < 0.91, 'can see the state of the load');
    assert.ok(at(pos.x, pos.z + look.crownTickR, look.crownY).y < 1, 'the far edge of the dial stays in view');

  });
}

test('standing fire can steady one opening burst, never hold the Foundry wide indefinitely', () => {
  const flight = { eyeX: 0, eyeY: 150, eyeZ: -100, lookX: 0, lookZ: 0 };
  const pilot = { x: 0, z: 0 };
  const run = { arenaId: FOUNDRY_ARENA_ID, ruleset: 'swarm', wave: 1 };
  const state = { mode: 'flight', meta: {}, input: { fire: true }, run };
  for (const hz of [15, 30, 60, 120]) {
    const seat = createFoundryArrival();
    const frame = i => ({ steerDt: 1 / hz, gameT: i / hz });
    const sample = (i, moving = false, blocked = false) => {
      const pose = { ...flight };
      seat(pose, state, frame(i), pilot, moving, blocked);
      return pose;
    };
    const start = sample(0);
    assert.ok(start.eyeY > flight.eyeY);
    for (let i = 1; i <= 3 * hz; i++) {
      const pose = sample(i);
      if (i / hz < .8) assert.deepEqual(pose, start, 'a late frame cannot skip the held view');
      if (i === 3 * hz) assert.deepEqual(pose, flight, 'even sustained fire returns to ordinary flight');
    }
    state.meta = {};
    assert.deepEqual(sample(0), start);
    assert.ok(sample(1, true).eyeY < start.eyeY, 'steering takes the camera straight into the dive');
    assert.deepEqual(sample(2, false, true), flight, 'a manual view wins immediately');
    assert.deepEqual(sample(3), flight, 'no second arrival');
    state.meta = {};
    assert.deepEqual(sample(hz), flight, 'rejoining an existing round starts in ordinary flight');
  }
});
