import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { scenarioBranchBlockers, scenarioRuntime } from '../src/systems/scenarioRuntime.js';

const contract = JSON.parse(await readFile(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));

function entity(id, type, pos, data = {}) {
  return { id, type, alive: true, team: 0, factionId: 'faction_free', pos: { ...pos }, data };
}

function harness() {
  const state = createGameState(47);
  const bus = createBus();
  state.mode = 'flight';
  state.simTime = 100;
  state.world.currentSectorId = 'sector_helios_prime';
  state.story.beatIndex = 0;
  const player = entity(1, 'ship', { x: 0, z: 0 }, { scenarioActorId: 'player_kestrel' });
  const station = entity(2, 'station', { x: 0, z: 0 }, { stationId: 'station_helios' });
  const spindle = entity(3, 'payload', { x: 92, z: 0 }, { scenarioActorId: 'evidence_spindle_47a' });
  const scavenger = entity(4, 'ship', { x: 1900, z: 760 }, {
    scenarioActorId: 'scavenger_harasser',
    combat: { targetId: null },
    ai: {
      liveColdStartSafe: true, dormantUntilBeat: 'scavenger_arrival',
      activationTeam: 1, activationFactionId: 'faction_reavers', passive: true,
    },
  });
  state.playerId = player.id;
  state.entities = new Map([[1, player], [2, station], [3, spindle], [4, scavenger]]);
  state.entityList = [player, station, spindle, scavenger];
  const demands = [];
  bus.on('scenario:safeOpeningDemand', (payload) => demands.push(payload));
  scenarioRuntime.init({
    state, bus,
    helpers: { scenarioContract: contract, scenarioContractPath: 'src/data/scenarios/47a.scenario.json', scenarioContractHash: 'fixture' },
  });
  return { state, bus, player, spindle, scavenger, demands };
}

function assertDormant(h, message) {
  assert.equal(h.scavenger.team, 0, message);
  assert.equal(h.scavenger.factionId, 'faction_free', message);
  assert.equal(h.scavenger.data.ai.passive, true, message);
  assert.equal(h.scavenger.data.combat.targetId, null, message);
}

const h = harness();
scenarioRuntime.update();
assertDormant(h, 'time-based beat entry cannot arm the starter scavengers');
const canonicalScenario = h.state.scenario;

h.bus.emit('tether:attached', { actorId: h.player.id, targetId: h.spindle.id, attachmentId: 'a1' });
h.state.simTime = 1000;
scenarioRuntime.update();
assert.strictEqual(h.state.scenario, canonicalScenario,
  'ordinary updates retain the scenario record after its canonical normalization');
assertDormant(h, 'tether-only remains safe indefinitely while story progress is B0');
assert.equal(h.demands.length, 0);

h.state.story.beatIndex = 1;
h.state.simTime = 2000;
scenarioRuntime.update();
assertDormant(h, 'authored progress plus tether remains safe inside Helios protection');
assert.equal(h.demands.length, 0);

h.player.pos.x = 1300;
scenarioRuntime.update();
assert.equal(h.demands.length, 1, 'leaving protection after authored progress surfaces one motive and demand');
assertDormant(h, 'demand and ignored response remain no-fire');
h.state.simTime += 600;
scenarioRuntime.update();
assertDormant(h, 'ignoring the demand never becomes an elapsed-time hostility trigger');

h.bus.emit('scenario:scavengerResponse', { choice: 'refuse' });
scenarioRuntime.update();
assertDormant(h, 'explicit refusal preserves the twelve-second escape window');
h.state.simTime += 13;
scenarioRuntime.update();
assert.equal(h.scavenger.team, 1, 'explicit refusal outside protection authorizes the encounter after warning');
assert.equal(h.scavenger.data.ai.passive, false);
assert.equal(h.scavenger.data.combat.targetId, h.player.id);
assert.equal(h.scavenger.data.ai.engagementTrigger, 'explicit_refusal');
assert.equal(h.scavenger.data.ai.motive, 'screen_recovery_claim');
assert.equal(h.scavenger.data.ai.zoneId, 'zone_47a_wreck_field');
assert.equal(h.scavenger.data.ai.combatDoctrineId, 'ranged_disengager');
assert.equal(h.scavenger.data.ai.roe, 'weapons_free');
assert.equal(h.scavenger.data.ai.activity.targetId, h.player.id);

const untrustedScenario = {
  schemaVersion: 99,
  active: { id: 'external', nested: { retained: true } },
  facts: { evidence: { value: 3 } },
};
h.state.scenario = untrustedScenario;
const detachedSnapshot = scenarioRuntime.serialize();
assert.notStrictEqual(h.state.scenario, untrustedScenario,
  'externally supplied scenario data is normalized before it becomes canonical state');
assert.equal(h.state.scenario.schemaVersion, 1);
assert.equal(detachedSnapshot.active.nested.retained, true);
assert.notStrictEqual(detachedSnapshot, h.state.scenario,
  'serialization still returns a detached snapshot');
const normalizedScenario = h.state.scenario;
scenarioRuntime.serialize();
assert.strictEqual(h.state.scenario, normalizedScenario,
  'repeated canonical serialization does not re-normalize the same state');

// Real handoff predicates must distinguish a broken evidence line from
// an unrelated job releasing its tow, including pre-fix save records.
for (const broken of [false, true]) {
  const { state, bus, player, spindle } = harness();
  const tug = entity(5, 'ship', { x: 120, z: 0 }, { scenarioActorId: 'official_recovery_tug' });
  state.entities.set(tug.id, tug);
  state.entityList.push(tug);
  scenarioRuntime.update();
  state.combat.attachments = { byId: { a1: {
    id: 'a1', ownerId: player.id, targetId: spindle.id, state: 'active',
  } } };
  bus.emit('combat:actionStarted', { actorId: player.id, actionId: 'action_reel',
    target: { kind: 'attachment', attachmentId: 'a1' } });
  bus.emit('combat:actionStarted', { actorId: 77, actionId: 'action_dash' });
  assert.equal(state.scenario.evidence.events.length, 1);
  for (let i = 0; i < 520; i++) {
    bus.emit('tether:broken', { actorId: 77, targetId: 88, reason: 'npc_tow_assist_timeout' });
  }
  if (broken) bus.emit('tether:broken', { actorId: 77, ownerId: player.id, targetId: spindle.id });
  const saved = scenarioRuntime.serialize();
  saved.evidence.events[1] = { type: 'tether:broken', tick: 60, reason: 'npc_tow_assist_timeout' };
  // The ledger has remapped the live tow. The old numeric ID now refers
  // to another hull and a legacy re-save has a stale ID for the tug.
  const restored = { ...spindle, id: 13 };
  state.entities.set(spindle.id, entity(spindle.id, 'ship', { x: 3600, z: 900 }));
  state.entities.set(restored.id, restored);
  state.entityList = [...state.entities.values()];
  state.combat.attachments.byId.a1.targetId = restored.id;
  state.sessionEntityIdRemap = new Map([['1', 1], ['3', 13], ['4', 4]]);
  state.entities.get(4).alive = false;
  saved.actorBindings.official_recovery_tug.entityId = 900;
  scenarioRuntime.deserialize(saved);
  assert.equal(state.scenario.actorBindings.evidence_spindle_47a.entityId, restored.id);
  assert.equal(state.scenario.actorBindings.official_recovery_tug.entityId, tug.id);
  assert.equal(state.scenario.actorBindings.scavenger_harasser.status, 'unresolved');
  assert.equal(state.scenario.actorBindings.contact_kessler.status, 'bound');
  assert.equal(saved.actorBindings.evidence_spindle_47a.entityId, spindle.id);
  state.simTime = 601;
  scenarioRuntime.update();
  assert.equal(state.scenario.resolution?.branchId, broken ? undefined : 'surrender_evidence');
  if (broken) assert.equal(state.scenario.evidence.events.at(-1).ownerActorId, 'player_kestrel');
  else assert.equal(state.scenario.resolution.source, 'live-state');
}

// A long fight can fill the history with actions by the cast itself. Keep
// the opening manoeuvre and any invalidation, even if the line is live again.
for (const outcome of ['deliver', 'surrender', 'cut', 'broken', 'no-sling']) {
  const { state, bus, player, spindle, scavenger } = harness();
  const surrender = outcome === 'surrender';
  const beacon = entity(5, 'beacon', { x: 780, z: 320 }, { scenarioActorId: 'kessler_handoff_beacon' });
  const tug = entity(6, 'ship', { x: 2140, z: -640 }, { scenarioActorId: 'official_recovery_tug' });
  const wreck = entity(7, 'wreck', { x: 300, z: 900 }, { scenarioActorId: 'carrier_wreck_bourse' });
  for (const target of [beacon, tug, wreck]) {
    state.entities.set(target.id, target);
    state.entityList.push(target);
  }
  spindle.pos = surrender ? { ...tug.pos } : { x: 813, z: 324 };
  scenarioRuntime.update();
  state.combat.attachments = { byId: { a1: {
    id: 'a1', ownerId: player.id, targetId: spindle.id, state: 'active',
  } } };
  const action = actionId => bus.emit('combat:actionStarted', { actorId: player.id, actionId,
    target: { kind: 'attachment', attachmentId: 'a1' } });
  action('action_reel');
  if (outcome === 'cut') action('action_cut');
  if (outcome === 'broken') bus.emit('tether:broken', { actorId: player.id, targetId: spindle.id });
  if (!surrender && outcome !== 'no-sling') action('action_sling');
  // An NPC's line to the carrier is a real cast event. It must neither invalidate
  // delivery nor displace proof of an earlier spindle break in a full history.
  const breakWreckLine = attachmentId => bus.emit('tether:broken', {
    actorId: 77, ownerId: 77, targetId: wreck.id, attachmentId, reason: 'entity_destroyed',
  });
  breakWreckLine('att_000053');
  for (let i = 0; i < 520; i++) {
    bus.emit('combat:actionStarted', { actorId: scavenger.id, actionId: 'action_burst',
      target: { kind: 'entity', entityId: player.id } });
  }
  breakWreckLine('att_000054');
  const saved = scenarioRuntime.serialize();
  assert.equal(saved.evidence.events.length, 512);
  assert.equal(saved.evidence.events.at(-1).targetActorId, 'carrier_wreck_bourse');
  const expected = surrender ? 'surrender_evidence' : outcome === 'deliver' ? 'deliver_to_contact' : undefined;
  state.simTime = 601.8;
  for (const route of ['straight', 'restore']) {
    if (route === 'restore') scenarioRuntime.deserialize(saved);
    scenarioRuntime.update();
    assert.equal(state.scenario.resolution?.branchId, expected, `${route} ${outcome}`);
    const branch = contract.branches.find(b => b.id === (expected ?? 'deliver_to_contact'));
    const blockers = scenarioBranchBlockers(state, branch);
    assert.equal(blockers.length, expected ? 0 : 1, `${route} ${outcome} blockers`);
    if (expected) {
      const terms = state.scenario.resolution.predicateEvidence.conditions;
      assert.equal(terms.find(term => term.eventType === 'tether:broken').targetActorId, 'evidence_spindle_47a');
      const allLines = { ...branch, resolutionPredicate: { id: 'predicate.test.all_lines',
        all: [{ kind: 'eventCount', eventType: 'tether:broken', maxCount: 0 }] } };
      const [other] = scenarioBranchBlockers(state, allLines);
      assert.equal(other.witness.targetActorId, 'carrier_wreck_bourse', 'an unrestricted rule still counts every cast line');
    }
    if (outcome === 'no-sling') assert.equal(blockers[0].actionId, 'action_sling');
    if (outcome === 'broken' || outcome === 'cut') {
      const witness = blockers[0].witness;
      assert.equal(witness.type, outcome === 'broken' ? 'tether:broken' : 'combat:actionStarted');
      assert.equal(witness.actorId, 'player_kestrel');
      assert.equal(witness.targetActorId, 'evidence_spindle_47a');
    }
  }
}

console.log('story-safe-opening: deterministic action/radius/response gate passed');
