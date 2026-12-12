import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { missions as prototype } from '../../src/systems/missions.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { createAttachmentService } from '../../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../../src/combat/runtime.js';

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

export function contest(beforeLatch) {
  const h = setup();
  beforeLatch?.(h);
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
  return { ...h, sample, escort, tether };
}
