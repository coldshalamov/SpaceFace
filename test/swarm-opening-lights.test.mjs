import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Matrix4, Vector3 } from 'three';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { spaceLevelFor } from '../src/data/swarmSpaceLevels.js';
import { createCryoSet } from '../src/render/arenaSets/cryoSet.js';
import { createLagrangeSet } from '../src/render/arenaSets/lagrangeSet.js';
import { createChaseCamera } from '../src/render/camera.js';

// A floating arrow above the Chase camera can be prominent overhead yet vanish
// over the pilot's shoulder. Use the finished mount and both actual lenses.
for (const [arenaId, build, firstArm] of [
  ['lagrange_crucible', createLagrangeSet, 16], // after the west gate branches
  ['cryo_drift', createCryoSet, 12], // after the three shelter pairs
]) {
  test(arenaId + ' shows the first supply lamp from the starting helm in both views', t => {
    const stage = build(new Group());
    t.after(() => stage.dispose());
    const lamps = stage.root.getObjectByName('space-arena-buoy-pips');
    const matrix = new Matrix4();
    lamps.getMatrixAt(stage.diagnostics().buoys + firstArm, matrix);
    const tip = lamps.localToWorld(new Vector3(.5, 0, 0).applyMatrix4(matrix));
    const tail = lamps.localToWorld(new Vector3(-.5, 0, 0).applyMatrix4(matrix));
    const { start } = spaceLevelFor(arenaId);
    for (const steeringView of ['overhead', 'racing']) {
      const state = createGameState(SWARM_ARCADE_SEEDS[arenaId]);
      const hull = { id: 1, type: 'ship', alive: true, pos: { ...start }, prevPos: { ...start },
        vel: { x: 0, z: 0 }, rot: 0, radius: 14, flags: {}, data: {} };
      state.playerId = hull.id;
      state.entities.set(hull.id, hull);
      state.entityList.push(hull);
      state.run = { kind: 'survival', ruleset: 'swarm', arenaId, wave: 1, phase: 'active' };
      state.mode = 'flight';
      state.render = {};
      state.settings.video.fov = 50;
      Object.assign(state.settings.gameplay, { steeringView, steeringViewChosen: true });
      const rig = createChaseCamera(state, { innerWidth: 1280, innerHeight: 720 }, null, null);
      for (let i = 0; i < 65; i++) {
        state.simTime = i / 30;
        rig.follow({ gameDt: 1 / 30, steerDt: 1 / 30, wallDt: 1 / 30, wallNowMs: 5000 + i * 1000 / 30 }, 1);
      }
      rig.obj.updateMatrixWorld(true);
      const head = tip.clone().project(rig.obj);
      const end = tail.clone().project(rig.obj);
      assert.ok(Math.abs(head.x) < .92 && Math.abs(head.y) < .80 && Math.abs(head.z) < 1, steeringView);
      assert.ok(Math.hypot((head.x - end.x) * 640, (head.y - end.y) * 360) > 12, 'legible arm in ' + steeringView);
      const pilot = new Vector3(start.x, 0, start.z).project(rig.obj);
      assert.ok(Math.hypot((head.x - pilot.x) * 640, (head.y - pilot.y) * 360) > 100, 'clear of the pilot');
    }
  });
}
