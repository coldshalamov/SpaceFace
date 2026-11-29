import assert from 'node:assert/strict';
import test from 'node:test';

import {
  COMBAT_DRAW_PACKET_SCHEMA,
  createCombatDrawPacketWriter,
} from '../src/runtime/combatDrawPacket.js';
import { createCommittedCombatFrameView } from '../src/runtime/committedCombatFrame.js';
import { createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { REPRESENTATIVE_COMBAT_SCOPE } from '../src/runtime/representativeCombatActors.js';

test('combat actors and projectiles use the injected snapshot-fence presented time', () => {
  const projectile = {
    id: 24, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 2, radius: 0.5, team: 1,
    pos: { x: 0, y: 0, z: 8 }, vel: { x: 60, y: 0, z: 0 }, data: { weaponId: 'wpn_pulse_laser_m' },
  };
  const state = { tick: 10, entityIndex: { ready: true, projectiles: [projectile] } };
  const writer = createCombatDrawPacketWriter(null, { capacity: 4 });
  const fill = createProjectileDrawWriter();
  const view = createCommittedCombatFrameView();
  const reader = view.createReader(() => 2, () => 0);

  function commit(tick, x) {
    state.tick = tick;
    projectile.pos.x = x;
    assert.ok(writer.write({
      schema: COMBAT_DRAW_PACKET_SCHEMA, epoch: 1, contentVersion: 1,
      scope: REPRESENTATIVE_COMBAT_SCOPE, admissionGeneration: 2, lifecycleGeneration: 0,
      adventureSceneRevision: 0,
      coverageTick: tick, gameplayCommit: tick, physicsCommit: tick, simTime: tick / 60,
      timeOrigin: 10000, monotonicMs: tick * 1000 / 60,
      resolvedInputSequence: tick, outcomeSequence: tick, playerId: 2,
    }, columns => fill(state, columns)));
    assert.ok(writer.returnCredit(reader.acceptTransfer(writer.takeTransfer())));
    assert.equal(view.applyAccepted(reader.read(), 2), true);
  }

  commit(10, 0);
  commit(11, 60);
  let actorSample = null;
  view.actors.presentSample = (blend, coast) => { actorSample = { blend, coast }; };

  const sharedTime = 10.5 / 60;
  view.present(10000 + 11 * 1000 / 60, 1, true, sharedTime);
  assert.equal(view.presentedTimeS, sharedTime);
  assert.deepEqual(actorSample, { blend: 0.5, coast: 0 });
  assert.equal(view.projectiles.entities[0].pos.x, 30,
    'bolt spawn/head and ship actors resolve at the same presented instant');

  view.present(10000 + 11 * 1000 / 60, 1, true, sharedTime - 1 / 60);
  assert.equal(view.presentedTimeS, sharedTime, 'the shared clock never runs backward');
  assert.equal(view.projectiles.entities[0].pos.x, 30);
});
