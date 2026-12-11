import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { addCargo } from '../src/systems/cargo.js';
import { missions as prototype } from '../src/systems/missions.js';

function setup() {
  const state = createGameState(471);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.settings.gameplay.tutorialHints = false;
  state.onboarding = { active: false, finished: true };
  const player = { id: state.playerId, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const rock = { id: 901, type: 'asteroid', alive: true, pos: { x: 160, z: 0 }, data: { fieldId: 'f_helios_starter', asteroidSlotId: 'sample-site' } };
  state.entities.set(player.id, player);
  state.entities.set(rock.id, rock);
  state.entityList.push(rock);
  const bus = createBus();
  let next = 1000;
  const helpers = {
    spawnEntity(spec) { const body = { ...spec, id: next++, alive: true }; state.entities.set(body.id, body); state.entityList.push(body); return body; },
    removeEntity(id) { const body = state.entities.get(id); if (body) body.alive = false; state.entities.delete(id); },
  };
  const owner = Object.create(prototype);
  owner.init({ state, bus, helpers, registry: { get: () => null } });
  owner._installContract47aColdStart();
  return { state, bus, owner, player, rock, mission: state.missions.active.find(m => m.storyTag === 'campaign47a:b0:recovery') };
}

test('47-A spawns a heavy tow body; mining does not deliver it, docking on the line does', () => {
  const h = setup();
  const sample = h.owner._resolveContract47aSampleSource(h.mission);
  assert.equal(sample.type, 'wreck');
  assert.equal(sample.data.tetherable, true);
  assert.equal(sample.mass, h.mission.params.massAcceptT * 1.8);
  h.bus.emit('mining:yield', { minerId: h.state.playerId, commodityId: 'cmdty_ore_iron', qty: 1, pos: h.rock.pos });
  assert.equal(h.mission.params.sampleRecovered, false);
  assert.equal(h.state.player.cargo.items.cmdty_47a_assay_sample || 0, 0);
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(h.mission.status, 'active');
  h.state.player.tether = { active: true, targetId: sample.id };
  h.bus.emit('tether:latched', { sourceId: h.state.playerId, targetId: sample.id, type: 'tether_standard' });
  assert.equal(h.mission.params.sampleRecovered, true);
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.state.entities.has(sample.id), false);
});

test('a loaded old save with the mined sample can still deliver at Helios', () => {
  const h = setup();
  addCargo(h.state, 'cmdty_47a_assay_sample', 1);
  h.mission.params.sampleRecovered = true;
  const data = h.owner.serialize();
  h.owner.deserialize(data);
  const loaded = h.state.missions.active.find(m => m.storyTag === 'campaign47a:b0:recovery');
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(loaded.status, 'completed');
  assert.equal(h.state.player.cargo.items.cmdty_47a_assay_sample || 0, 0);
});
