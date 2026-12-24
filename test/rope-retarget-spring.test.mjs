import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { actions } from '../src/systems/actions.js';
import { combat } from '../src/systems/combat.js';
import { fields } from '../src/systems/fields.js';
import { input } from '../src/systems/input.js';
import { installReactiveEntity, reactiveMatter } from '../src/systems/reactiveMatter.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const DT = 1 / 60;

test('holding the reel key keeps reeling the same spring when a cryo spar fractures', async (t) => {
  const sim = createSimulation({ seed: 47, systems: [input, actions, fields, physics, reactiveMatter, combat, tetherGameplay] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'adventure' };
  state.world.currentSectorId = 'sector_reactive_fixture';
  const player = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    isPlayer: true, team: 0, pos: { x: -155, z: 0 },
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules),
  }));
  state.playerId = player.id;
  const spar = installReactiveEntity(state, { key: 'spar', modelId: 'cryo_spar', x: 0, z: 0 }, sim.helpers);
  const physicsSystem = sim.registry.get('physics');
  assert.equal(await physicsSystem.prepareBackend(state), true);
  const owner = physicsSystem._sg02;

  const controls = sim.registry.get('input');
  controls.ingestLaneDomEvent({ type: 'viewport', width: 1280, height: 720 });
  controls.ingestLaneDomEvent({ type: 'mousemove', clientX: 640, clientY: 360, movementX: 1, movementY: 0 });
  controls.ingestLaneDomEvent({ type: 'cursorProjection', x: spar.pos.x, z: spar.pos.z });
  let denial;
  sim.bus.on('tether:latchDenied', (row) => { denial = row.reason; });
  controls.ingestLaneDomEvent({ type: 'keydown', code: 'KeyF', pressed: true });
  for (let i = 0; i < 20; i++) sim.step(DT);
  assert.equal(state.player.tether.targetId, spar.id, denial);
  const id = state.player.tether.attachmentId;
  const initialSpring = { ...owner.attachments.get(id).spring };
  assert.equal(initialSpring.mode, 'spring');
  // F latches and then does nothing (owner ruling 2026-12-13); the reel key winds.
  controls.ingestLaneDomEvent({ type: 'keydown', code: 'BracketLeft', pressed: true });
  sim.step(DT);
  assert.ok(state.input.actions.reelDelta < 0, 'the held reel key winds in');
  assert.equal(state.player.tether.reeling, true);

  assert.ok(sim.registry.get('fields').registerThermal({
    id: 'frost-break', kind: 'well', center: { x: spar.pos.x, z: spar.pos.z },
    radius: 115, durationS: 2, thermal: {
      family: 'kilnback', kind: 'burn', sourceKey: 'rope-test', heatPerSecond: 80, damagePerSecond: 0,
    },
  }));
  let rebound;
  let previousLength;
  sim.bus.on('tether:rebound', (row) => { if (row.attachmentId === id) rebound = { ...row }; });
  for (let i = 0; i < 100 && !rebound; i++) {
    previousLength = owner.attachments.get(id).restLength;
    sim.step(DT);
  }
  const world = state.reactiveMatterWorld;
  assert.ok(rebound, JSON.stringify({
    heat: spar.heat, phase: spar.data.reactiveMatter.phase, x: spar.pos.x,
    hitch: world.hitches.get(id), reactions: world.reactionLog, last: state.reactiveMatterLast.retargets,
  }));
  assert.equal(rebound.restLength, previousLength);
  sim.step(DT);
  const shard = state.entities.get(rebound.targetId);
  const line = owner.attachments.get(id);
  assert.equal(shard.data.reactiveMatter.parentId, 'spar');
  assert.equal(state.player.tether.attachmentId, id);
  assert.equal(state.player.tether.targetId, shard.id);
  assert.equal(line.targetId, shard.id);
  assert.deepEqual(line.spring, initialSpring);
  assert.ok(state.input.actions.reelDelta < 0, 'the reel key is still held after the retarget');
  assert.equal(state.player.tether.reeling, true);
  assert.ok(line.restLength < rebound.restLength, 'the held key continues reeling the rebound Line');
  assert.equal(owner.world.impulseJoints.len(), 0);
});
