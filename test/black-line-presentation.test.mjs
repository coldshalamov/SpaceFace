import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { addCargo } from '../src/systems/cargo.js';
import { missions as prototype } from '../src/systems/missions.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';

function setup() {
  const state = createGameState(471);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.settings.gameplay.tutorialHints = false;
  state.onboarding = { active: false, finished: true };
  const player = { id: state.playerId, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16, flags: {} };
  const rock = { id: 901, type: 'asteroid', alive: true, pos: { x: 160, z: 0 }, data: { fieldId: 'f_helios_starter', asteroidSlotId: 'sample-site' } };
  state.entities.set(player.id, player);
  state.entities.set(rock.id, rock);
  state.entityList.push(player, rock);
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

test('tethering 47-A brings an unarmed shadow that leaves at Helios', () => {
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
  ensureCombatState(h.state);
  const catalog = createCombatCatalog();
  const physics = {
    createAttachment(input) { return { id: input.attachmentId }; },
    cutAttachment() { return true; },
    setAttachmentReel() { return true; },
    getAttachmentTelemetry() { return null; },
  };
  const helpers = { combatPhysics: physics };
  const attachments = createAttachmentService({ state: h.state, catalog, helpers, bus: h.bus });
  const kernel = { attachments, catalog: { attachments: catalog.attachments } };
  const registry = { get: name => name === 'actions' || name === 'combat' ? { kernel } : null };
  h.state.spatialHash = { queryRadius(x, z, radius, out) {
    for (const entity of h.state.entityList) {
      if (entity.alive !== false && Math.hypot(entity.pos.x - x, entity.pos.z - z) <= radius + (entity.radius || 0)) out.push(entity);
    }
  } };
  h.state.player.targetId = sample.id;
  h.state.player.targetKind = 'object';
  h.state.input.aimWorld = { ...sample.pos };
  h.state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
  const tether = Object.create(tetherGameplay);
  tether.init({ state: h.state, bus: h.bus, helpers, registry });
  tether.update(1 / 60, h.state);
  assert.equal(h.state.player.tether.active, false, 'latch tick precedes the tether mirror');
  h.owner.update(1 / 60, h.state);
  assert.equal(h.mission.params.sampleRecovered, true, 'latch tick keeps the dock objective');
  // The mission update consumes the real latch on the flight tick.
  const escort = h.state.entityList.find(e => e.data?.scanLabel === 'UNIDENTIFIED SHIP');
  assert.ok(escort);
  assert.equal(escort.data.appearance.hullColor, '#11151c');
  assert.deepEqual(escort.data.weapons, []);
  assert.equal(escort.data.ai.passive, true);
  assert.equal(escort.data.ai.activity.targetId, h.player.id);
  assert.match(h.owner._missionWaypoint(h.mission).reason, /black ship/i);
  assert.equal(h.state.entityList.filter(e => e.data?.scanLabel === 'UNIDENTIFIED SHIP').length, 1);
  assert.equal(h.mission.objectiveProgress, 1);
  h.state.input.actions.tetherFire = false;
  tether.update(1 / 60, h.state);
  h.owner.update(1 / 60, h.state);
  assert.equal(h.state.player.tether.targetId, sample.id);
  assert.equal(h.mission.params.sampleRecovered, true, 'recovery remains while towing');
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.state.entities.has(escort.id), false);
  assert.equal(h.state.entities.has(sample.id), false);
});

