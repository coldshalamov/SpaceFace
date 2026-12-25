import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDockIntent } from '../src/core/dockIntent.js';
import { bootContract47aRecovery } from './helpers/bootHarness.mjs';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';

function setup() {
  return bootContract47aRecovery();
}

test('the Skim waits for the towed sample to reach Helios and reports recovery', () => {
  const h = setup();
  const popups = [];
  const resolved = [];
  h.bus.on('comms:popup', p => { if (p.id?.startsWith('b0_skim_')) popups.push(p); });
  h.bus.on('story:skimResolved', p => resolved.push(p));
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
  buildStepSpatialQuery(h.state);
  h.state.player.targetId = sample.id;
  h.state.player.targetKind = 'object';
  h.state.input.aimWorld = { ...sample.pos };
  h.state.input.actions = { tetherFire: true, tetherCut: false, reelDelta: 0 };
  const tether = Object.create(tetherGameplay);
  tether.init({ state: h.state, bus: h.bus, helpers, registry });
  tether.update(1 / 60, h.state);
  assert.equal(h.state.player.tether.active, true, 'the latch tick publishes the tether mirror');
  h.owner.update(1 / 60, h.state);
  assert.equal(h.mission.params.sampleRecovered, true, 'latch tick keeps the dock objective');
  assert.equal(h.mission.objectiveProgress, 1);
  h.state.input.actions.tetherFire = false;
  tether.update(1 / 60, h.state);
  h.owner.update(1 / 60, h.state);
  assert.equal(h.state.player.tether.targetId, sample.id);
  assert.equal(h.mission.params.sampleRecovered, true, 'recovery remains while towing');
  h.state.simTime += 30;
  h.owner.update(1 / 60, h.state);
  assert.equal(resolved.length, 0, 'the Skim does not fire while towing');
  assert.equal(popups.length, 0);
  h.bus.emit('dock:docked', createDockIntent(h.state, { stationId: 'station_helios' }, h.player));
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].where, 'dock');
  assert.equal(popups.length, 2);
  assert.match(popups.map(p => p.text).join(' '), /recover/i);
  assert.doesNotMatch(popups.map(p => p.text).join(' '), /took|tow empty|so is the sample/i);
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.state.entities.has(sample.id), false);
});

