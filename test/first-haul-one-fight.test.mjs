import assert from 'node:assert/strict';
import test from 'node:test';

import { encounterDirector } from '../src/systems/encounterDirector.js';
import {
  firstHaulBlocksEncounterShape,
  firstHaulProtectionActive,
} from '../src/systems/firstHaulProtection.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { FIRST_TRADE_CONTRACT_SOURCE } from '../src/data/economyContractTemplates.js';

function harness(shapeId) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, flags: {} };
  const state = {
    playerId: 1,
    entities: new Map([[1, player]]),
    simTime: 0,
    tick: 0,
    player: { flags: {}, credits: 0, cargo: { items: {} }, bounty: 0, heat: 0 },
    missions: { active: [{ id: 'first_trade', source: FIRST_TRADE_CONTRACT_SOURCE }] },
    onboarding: { active: false, finished: true },
    ui: {},
    world: { currentSectorId: 'sector_helios_prime' },
    meta: { seed: 8008 },
    story: { beatIndex: 3 },
  };
  const events = [];
  const director = Object.create(encounterDirector);
  director.state = state;
  director.bus = { emit(name, payload) { events.push({ name, payload }); }, on() {} };
  director.helpers = { spawnEntity: () => null };
  state.encounterDirector = {
    pending: [{
      encounterId: `test_${shapeId}`, shapeId, script: ENCOUNTERS[shapeId].script,
      tier: ENCOUNTERS[shapeId].tier, deck: ENCOUNTERS[shapeId].deck, squadId: `test_${shapeId}`,
      sectorId: state.world.currentSectorId, zoneId: 'zone_test', zoneName: 'Test lane',
      zoneCenter: { x: 0, z: 0 }, zoneRadius: 500, factionId: 'faction_reach',
      levelBand: [1, 2], delay: 0, ships: [], dueAt: 0, defers: 0,
    }],
    active: {}, live: {}, plannedKey: null,
    pressure: { combat: 200, civilian: 200 }, noise: { mining: 0 }, window: [], cooldowns: {},
    named: {}, externalNamed: {}, receipts: [],
    stats: { fired: 0, resolved: 0, fizzled: 0 },
    lastMeaningfulAt: -1e9, lastAmbientAt: -1e9, lastMajorAt: -1e9, lastEndAt: -1e9,
    escalationSeeds: [], _accum: 0, proxStarve: {},
  };
  return { state, events, director };
}

test('first-haul protection is keyed on the active contract, not a clock', () => {
  assert.equal(firstHaulProtectionActive({ missions: { active: [{ source: FIRST_TRADE_CONTRACT_SOURCE }] } }), true);
  assert.equal(firstHaulProtectionActive({ missions: { active: [{ source: 'economyContract' }] } }), false);
  assert.equal(firstHaulProtectionActive({ missions: { active: [] } }), false);
  assert.equal(firstHaulBlocksEncounterShape(ENCOUNTERS.first_haul_ambush), false,
    'the scripted teaching fight is the one fight the lane keeps');
  assert.equal(firstHaulBlocksEncounterShape(ENCOUNTERS.patrol_scan), false,
    'lawful patrol contact is not a pirate interception');
  assert.equal(firstHaulBlocksEncounterShape(ENCOUNTERS.pirate_toll), true);
  assert.equal(firstHaulBlocksEncounterShape(ENCOUNTERS.bounty_hunter), true);
});

test('the director never fires an intercept or hunter wing while the first haul is active', () => {
  for (const shapeId of ['pirate_toll', 'bounty_hunter', 'ambush_snare', 'named_hunter']) {
    const h = harness(shapeId);
    h.director._pump(h.state.encounterDirector, h.state, 0);
    assert.equal(h.state.encounterDirector.pending.length, 0, `${shapeId} leaves the schedule without firing`);
    assert.equal(h.events.filter((event) => event.name === 'encounter:telegraph').length, 0,
      `${shapeId} never telegraphs at the pilot`);
    assert.equal(Object.keys(h.state.encounterDirector.live).length, 0, `${shapeId} never goes live`);
  }
});
