import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { STORY_BEATS } from '../src/data/missions.js';
import { missionNavReason } from '../src/systems/missionShared.js';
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

async function contest() {
  const h = setup();
  const sample = h.owner._resolveContract47aSampleSource(h.mission);
  h.bus.emit('mining:yield', { minerId: h.state.playerId, commodityId: 'cmdty_ore_iron', qty: 1, pos: h.rock.pos });
  ensureCombatState(h.state);
  const physics = { createAttachment(input) { return { id: input.attachmentId }; }, cutAttachment() { return true; }, setAttachmentReel() { return true; }, getAttachmentTelemetry() { return null; } };
  h.owner.helpers.combatPhysics = physics;
  const catalog = createCombatCatalog();
  const attachments = createAttachmentService({ state: h.state, catalog, helpers: h.owner.helpers, bus: h.bus });
  const kernel = { attachments, catalog: { attachments: catalog.attachments } };
  const registry = { get: name => name === 'actions' || name === 'combat' ? { kernel } : null };
  h.state.spatialHash = { queryRadius(x, z, radius, out) { for (const e of h.state.entityList) if (e.alive !== false && Math.hypot(e.pos.x-x,e.pos.z-z) <= radius+(e.radius||0)) out.push(e); } };
  h.state.player.targetId = sample.id;
  h.state.player.targetKind = 'object';
  h.state.input.aimWorld = { ...sample.pos };
  h.state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
  const tether = Object.create(tetherGameplay);
  tether.init({ state: h.state, bus: h.bus, helpers: h.owner.helpers, registry });
  tether.update(1/60, h.state);
  h.owner.update(1/60, h.state);
  h.state.input.actions.tetherFire = false;
  tether.update(1/60, h.state);
  const escort = h.state.entityList.find(e => e.data?.scanLabel === 'UNIDENTIFIED SHIP');
  escort.pos = { x: sample.pos.x + 100, z: sample.pos.z };
  h.player.pos = { x: sample.pos.x - 100, z: sample.pos.z };
  h.state.simTime = 4;
  h.owner.update(1/60, h.state);
  return { ...h, sample, escort };
}

test('winning the physical tug retains the sample and settles full pay at Helios', async () => {
  const h = await contest();
  const credits = []; h.bus.on('economy:grantCredits', p => credits.push(p));
  h.player.rot = Math.PI; h.escort.rot = Math.PI;
  h.state.simTime = 24; h.owner.update(1/60, h.state);
  assert.equal(h.mission.params.blackLineTug.phase, 'won');
  assert.equal(h.state.entities.has(h.sample.id), true);
  assert.match(missionNavReason(h.mission), /secured/);
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.state.story.beatIndex, 1);
  assert.equal(credits.find(p => p.reason === 'story:cold_start')?.amount, STORY_BEATS[0].reward.credits);
});

test('losing the physical tug takes the sample and settles 60 percent while opening the lead', async () => {
  const h = await contest();
  const credits = []; h.bus.on('economy:grantCredits', p => credits.push(p));
  h.player.rot = 0; h.escort.rot = 0;
  h.state.simTime = 24; h.owner.update(1/60, h.state);
  assert.equal(h.mission.params.blackLineTug.phase, 'lost');
  assert.equal(h.state.entities.has(h.sample.id), false);
  assert.match(missionNavReason(h.mission), /trail/);
  h.owner.update(1/60, h.state);
  assert.match(h.state.nav.waypoint.reason, /trail/);
  assert.equal(h.owner._resolveContract47aSampleSource(h.mission), null);
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.state.story.beatIndex, 1);
  assert.equal(credits.find(p => p.reason === 'story:cold_start')?.amount, Math.round(STORY_BEATS[0].reward.credits * 0.6));
});


test('docking with the sample during a live tug wins and releases the black ship', async () => {
  const h = await contest();
  const tug = h.mission.params.blackLineTug;
  assert.equal(tug.phase, 'pulling');
  const line = h.state.combat.attachments.byId[tug.lineId];
  assert.equal(line.state, 'active');
  const wins = [], credits = [];
  h.bus.on('tug:won', p => wins.push(p));
  h.bus.on('economy:grantCredits', p => credits.push(p));
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(tug.phase, 'won');
  assert.notEqual(line.state, 'active');
  assert.deepEqual(wins, [{ missionId: h.mission.id, playerId: h.player.id, escortId: h.escort.id, targetId: h.sample.id }]);
  assert.equal(h.state.story.flags.contract_47a_tug_outcome, 'won');
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.state.story.beatIndex, 1);
  assert.equal(credits.find(p => p.reason === 'story:cold_start')?.amount, STORY_BEATS[0].reward.credits);
  assert.equal(h.state.entities.has(h.escort.id), false);
});
