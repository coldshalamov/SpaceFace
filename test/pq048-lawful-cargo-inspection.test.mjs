import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { cargo, addCargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { customsPrompt } from '../src/ui/customsPrompt.js';
import { createLawfulInspectionPrompt } from '../src/ui/lawfulInspectionPrompt.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';
import { lawfulInspectionStatusText } from '../src/ui/targetPanel.js';
import { HELIOS_CUSTOMS_WEIR } from '../src/world/customsWeir.js';

const HELIOS = 'sector_helios_prime';
const SCN = 'faction_scn';

function boot({
  sectorId = HELIOS,
  playerPos = { x: 0, z: 0 },
  patrolPos = { x: 180, z: 0 },
  cargoItems = {},
  customsHotUntil = null,
  patrolWorldRecordId = 'world:convoy:helios:patrol:01',
  patrolFactionId = SCN,
  patrolLawful = true,
  patrolRole = 'patrol',
  patrolHomeSectorId = HELIOS,
} = {}) {
  const sim = createSimulation({
    seed: 4806,
    systems: [lawSecurity, cargo, economy, factions, heat, customsPrompt],
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  state.world.sectors[sectorId] = {
    id: sectorId,
    factionId: sectorId === HELIOS ? SCN : 'faction_reach',
    security: sectorId === HELIOS ? 0.98 : 0.35,
    tier: 0,
  };
  state.player.credits = 5000;
  state.player.heat = 0;
  state.player.cargo.capVolume = 80;
  state.player.cargo.capMass = 80;
  // Load the fixture through cargo's own writer so the slot list (the hold's truth) and the
  // items mirror agree; a direct items write left the slots empty, so scans saw no contraband.
  for (const [commodityId, qty] of Object.entries(cargoItems)) addCargo(state, commodityId, qty);
  if (customsHotUntil) state.player.customsHotUntil = { ...customsHotUntil };

  const player = sim.spawn({
    type: 'ship', team: 0, factionId: null, pos: { ...playerPos },
    hull: 200, hullMax: 200, radius: 8,
    data: { intent: {}, combat: {} },
  });
  state.playerId = player.id;
  const station = sim.spawn({
    type: 'station', team: 2, factionId: SCN, pos: { x: 0, z: 0 }, radius: 42,
    data: { stationId: 'station_helios', factionId: SCN, dockRadius: 72 },
  });
  const patrol = sim.spawn({
    type: 'ship', team: 2, factionId: patrolFactionId, pos: { ...patrolPos },
    hull: 140, hullMax: 140, radius: 7,
    data: {
      trafficRole: patrolRole,
      worldRecordId: patrolWorldRecordId,
      homeSectorId: patrolHomeSectorId,
      sectorId: patrolHomeSectorId,
      durable: true,
      ai: { lawful: patrolLawful, spawnContext: 'patrol', passive: false },
      intent: {}, combat: {},
    },
  });
  return { sim, state, bus, player, station, patrol };
}

function eventLog(bus, names) {
  const log = Object.fromEntries(names.map((name) => [name, []]));
  for (const name of names) bus.on(name, (payload) => log[name].push(clone(payload)));
  return log;
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function offer(sim) {
  sim.step();
  return (sim.state.player.lawfulInspection && sim.state.player.lawfulInspection.active) || null;
}

function choose(bus, active, source = 'test') {
  bus.emit('lawfulInspection:choose', { caseId: active.id, choice: 'comply', source });
}

function removeFixtureEntity(state, entity) {
  state.entities.delete(entity.id);
  const index = state.entityList.indexOf(entity);
  if (index >= 0) state.entityList.splice(index, 1);
}

function spawnHeliosPatrol(sim, worldRecordId, pos) {
  return sim.spawn({
    type: 'ship', team: 2, factionId: SCN, pos: { ...pos }, hull: 140, hullMax: 140, radius: 7,
    data: {
      trafficRole: 'patrol', worldRecordId, homeSectorId: HELIOS, sectorId: HELIOS, durable: true,
      ai: { lawful: true, spawnContext: 'patrol', passive: false }, intent: {}, combat: {},
    },
  });
}

test('PQ-048.06 offers only a durable SCN Helios traffic patrol inside the lawful ring', () => {
  const valid = boot({ cargoItems: { cmdty_narcotics: 2 } });
  const log = eventLog(valid.bus, ['lawfulInspection:offered']);
  const active = offer(valid.sim);
  assert.ok(active);
  assert.equal(active.stationId, 'station_helios');
  assert.equal(active.factionId, SCN);
  assert.equal(active.patrolWorldRecordId, valid.patrol.data.worldRecordId);
  assert.match(active.id, /^lawful-inspection:world:convoy:helios:patrol:01:1$/);
  assert.equal(Object.hasOwn(active, 'patrolId'), false, 'runtime numeric ids never enter durable case state');
  assert.equal(Object.hasOwn(active, 'entityId'), false, 'runtime numeric ids never enter durable case state');
  assert.equal(log['lawfulInspection:offered'].length, 1);

  const offRing = boot({
    playerPos: { x: 1450, z: 0 },
    cargoItems: { cmdty_narcotics: 2 },
  });
  assert.equal(offer(offRing.sim), null, 'the player must be in Helios lawful jurisdiction');
  assert.equal(offRing.state.player.lawfulInspection, undefined);

  const numericOnly = boot({
    cargoItems: { cmdty_narcotics: 2 },
    patrolWorldRecordId: null,
  });
  assert.equal(offer(numericOnly.sim), null, 'a numeric runtime actor is never a durable inspection target');

  const ceres = boot({ sectorId: 'sector_ceres_belt', cargoItems: { cmdty_narcotics: 2 } });
  assert.equal(offer(ceres.sim), null, 'the Ceres NPC patrol chain is not this player route');
});

test('compliance uses the economy scan seam, suppresses only the legacy customs overlay, and clears by stable case id', () => {
  const fixture = boot({ customsHotUntil: { [SCN]: 80 } });
  const log = eventLog(fixture.bus, [
    'player:scannedByPatrol', 'patrol:proximity', 'lawfulInspection:resolved', 'faction:repDelta',
  ]);
  const active = offer(fixture.sim);
  assert.ok(active);
  choose(fixture.bus, active);

  assert.equal(fixture.state.player.lawfulInspection.active, null);
  assert.equal(fixture.state.player.lawfulInspection.last.outcome, 'cleared');
  assert.equal(log['patrol:proximity'].length, 1);
  assert.equal(log['patrol:proximity'][0].lawfulInspectionCaseId, active.id);
  assert.equal(log['player:scannedByPatrol'][0].lawfulInspectionCaseId, active.id);
  assert.equal(fixture.state.ui.customsPrompt, undefined, 'correlated scan does not expose the inert legacy choices');
  assert.deepEqual(log['faction:repDelta'].at(-1), {
    factionId: SCN, delta: 1, reason: 'lawful_inspection_clear',
  });
  assert.equal(lawfulInspectionStatusText(fixture.patrol, fixture.state), 'LAW · HOLD CLEAR');
});

test('a spoof the patrol sees through is said out loud', () => {
  const fixture = boot({ cargoItems: { cmdty_narcotics: 2 } });
  const toasts = [];
  fixture.bus.on('toast', (payload) => toasts.push(payload));
  const prompt = createLawfulInspectionPrompt({ state: fixture.state, bus: fixture.bus });
  const active = offer(fixture.sim);
  assert.ok(active);
  fixture.state.player.lawfulInspection.active.spoofChance = 1e-9;
  fixture.bus.emit('lawfulInspection:choose', { caseId: active.id, choice: 'spoof', source: 'test' });
  assert.deepEqual(toasts.filter((t) => /forged manifest detected/.test(t.text)).map((t) => t.kind), ['warn']);
  // A weir read is reported by the scan's own clear, waived or seizure notice.
  fixture.bus.emit('law:voice', { id: 'law:weir-read:helios_weir', text: 'CUSTOMS CORRIDOR: manifest read.' });
  assert.equal(toasts.some((t) => /CUSTOMS CORRIDOR/.test(t.text)), false);
  // Lines a card already shows stay on the card.
  fixture.bus.emit('law:voice', { id: 'lawful-inspection:bribed:x', text: 'Move along.' });
  assert.equal(toasts.some((t) => t.text === 'Move along.'), false);
  prompt.destroy();
});

// Drive the real reader: a slow hull held inside the Helios gate until the read completes.
function readAtHeliosWeir(detectionChance) {
  const center = HELIOS_CUSTOMS_WEIR.center;
  const fixture = boot({ playerPos: center, patrolPos: { x: center.x + 9000, z: center.z },
    patrolLawful: false, cargoItems: { cmdty_narcotics: 2 } });
  const toasts = [];
  fixture.bus.on('toast', (payload) => toasts.push(payload.text));
  const prompt = createLawfulInspectionPrompt({ state: fixture.state, bus: fixture.bus });
  const economySystem = fixture.sim.registry.get('economy');
  economySystem.auditorScanChance = () => detectionChance;
  economySystem._rng = () => 0.5;
  const scans = eventLog(fixture.bus, ['player:scannedByPatrol']);
  const law = fixture.sim.registry.get('lawSecurity');
  for (let i = 0; i < 8; i++) law._updateCustomsWeir(0.5, fixture.state);
  delete economySystem.auditorScanChance;
  delete economySystem._rng;
  prompt.destroy();
  assert.equal(scans['player:scannedByPatrol'].length, 1, 'the weir read the hold once');
  return toasts.filter((text) => text.startsWith('CUSTOMS CORRIDOR'));
}

test('a weir read the smuggler slips still says it happened, and a caught one says it once', () => {
  assert.deepEqual(readAtHeliosWeir(0), [HELIOS_CUSTOMS_WEIR.readText]);
  assert.deepEqual(readAtHeliosWeir(1), [], 'the seizure notice reports a caught read');
});

test('contraband discovery is correlated but confiscated, fined, struck, and heated only by existing owners', () => {
  const fixture = boot({ cargoItems: { cmdty_narcotics: 3 } });
  const log = eventLog(fixture.bus, ['contraband:scanned', 'lawfulInspection:resolved']);
  const active = offer(fixture.sim);
  assert.ok(active);
  const economySystem = fixture.sim.registry.get('economy');
  economySystem._rng = () => 0; // deterministic caught branch; the system still owns all effects.
  const creditsBefore = fixture.state.player.credits;
  choose(fixture.bus, active);

  const [scan] = log['contraband:scanned'];
  assert.ok(scan && scan.found);
  assert.equal(scan.lawfulInspectionCaseId, active.id);
  assert.equal(fixture.state.player.lawfulInspection.last.outcome, 'contraband_discovered');
  assert.equal(fixture.state.player.cargo.items.cmdty_narcotics, undefined);
  assert.ok(fixture.state.player.credits < creditsBefore);
  assert.equal(fixture.state.factions[SCN].knownContrabandStrikes, 1);
  assert.ok(fixture.state.player.heat > 0, 'heat consumed the existing contraband:scanned receipt');
  assert.equal(lawfulInspectionStatusText(fixture.patrol, fixture.state), 'LAW · CONTRABAND SEIZED');
});

test('escape is actual range separation, not a synthetic flee action', () => {
  const fixture = boot({ cargoItems: { cmdty_narcotics: 2 } });
  const log = eventLog(fixture.bus, ['contraband:scanned', 'patrol:proximity', 'faction:repDelta']);
  const active = offer(fixture.sim);
  assert.ok(active);
  fixture.player.pos.x = 1000;
  fixture.sim.runTicks(Math.ceil(2.1 / SIM_DT));

  assert.equal(fixture.state.player.lawfulInspection.last.outcome, 'escaped');
  assert.deepEqual(log['faction:repDelta'].at(-1), {
    factionId: SCN, delta: -3, reason: 'lawful_inspection_escape',
  });
  assert.equal(log['patrol:proximity'].length, 0);
  assert.equal(log['contraband:scanned'].length, 0);
  assert.equal(fixture.state.player.cargo.items.cmdty_narcotics, 2);
  assert.equal(fixture.state.player.heat, 0);
  assert.equal(lawfulInspectionStatusText(fixture.patrol, fixture.state), 'LAW · ESCAPED');
});

test('settled durable patrol history filters every prior patrol before nearest selection', () => {
  const fixture = boot({ customsHotUntil: { [SCN]: 2000 } });
  const patrolA = fixture.patrol;
  const patrolB = spawnHeliosPatrol(fixture.sim, 'world:convoy:helios:patrol:02', { x: 260, z: 0 });
  const log = eventLog(fixture.bus, ['lawfulInspection:offered']);

  const first = offer(fixture.sim);
  assert.equal(first.patrolWorldRecordId, patrolA.data.worldRecordId);
  choose(fixture.bus, first, 'settle-a');

  // A remains physically nearest, but its durable record is settled, so the next valid patrol wins.
  // LAW-12 waives a second clean inspection today; exercise history on the following day.
  fixture.state.simTime += 600;
  fixture.sim.runTicks(30);
  const second = fixture.state.player.lawfulInspection.active;
  assert.ok(second);
  assert.equal(second.patrolWorldRecordId, patrolB.data.worldRecordId);
  choose(fixture.bus, second, 'settle-b');
  assert.deepEqual(fixture.state.player.lawfulInspection.settledPatrolIds, [
    patrolA.data.worldRecordId,
    patrolB.data.worldRecordId,
  ]);

  fixture.sim.runTicks(30);
  assert.equal(fixture.state.player.lawfulInspection.active, null, 'neither settled patrol reoffers');
  assert.deepEqual(log['lawfulInspection:offered'].map((entry) => entry.patrolWorldRecordId), [
    patrolA.data.worldRecordId,
    patrolB.data.worldRecordId,
  ]);

  const patrolC = spawnHeliosPatrol(fixture.sim, 'world:convoy:helios:patrol:03', { x: 340, z: 0 });
  fixture.state.simTime += 600;
  fixture.sim.runTicks(30);
  assert.equal(fixture.state.player.lawfulInspection.active.patrolWorldRecordId, patrolC.data.worldRecordId,
    'a new durable patrol remains eligible after A and B settle');
});

test('Continue normalizes legacy settled identity and fails closed on a malformed history container', () => {
  const legacy = boot({ customsHotUntil: { [SCN]: 80 } });
  legacy.state.player.lawfulInspection = {
    sequence: 1,
    active: null,
    last: { patrolWorldRecordId: legacy.patrol.data.worldRecordId, outcome: 'cleared' },
  };
  legacy.bus.emit('save:loaded', { slot: 'continue' });
  legacy.sim.step();
  assert.deepEqual(legacy.state.player.lawfulInspection.settledPatrolIds, [legacy.patrol.data.worldRecordId]);
  assert.equal(legacy.state.player.lawfulInspection.active, null, 'legacy last receipt blocks the same patrol');

  const malformed = boot({ customsHotUntil: { [SCN]: 80 } });
  malformed.state.player.lawfulInspection = {
    sequence: 1,
    active: null,
    last: null,
    settledPatrolIds: { numericRuntimeId: malformed.patrol.id },
  };
  malformed.bus.emit('save:loaded', { slot: 'continue' });
  malformed.sim.step();
  assert.equal(malformed.state.player.lawfulInspection.active, null,
    'an unreadable persisted history never authorizes a new inspection');
});

test('opening contact spares a civilian and an active inspection, while gunfire and later throws still count', t => {
  for (const docked of [false, true]) {
    const { sim, state, bus, player, patrol } = boot({ cargoItems: { cmdty_narcotics: 1 } });
    t.after(() => sim.dispose());
    state.onboarding = { active: true, finished: false, beatDoneAt: {} };
    const civilian = sim.spawn({
      type: 'ship', team: 2, factionId: 'faction_free', pos: { x: 80, z: 0 }, hull: 40, radius: 8,
      data: { trafficRole: 'hauler', ai: { archetype: 'fleeing_trader' } },
    });
    const cases = eventLog(bus, ['law:incidentOpened'])['law:incidentOpened'];
    const contact = (target, kind) => bus.emit('combat:damage', {
      attackerId: player.id, targetId: target.id, applied: 12, amount: 12, origin: { kind },
      targetHostileToPlayer: false,
    });
    const inspection = offer(sim);
    assert.ok(inspection);
    contact(civilian, 'throw');
    state.onboarding.beatDoneAt.raider = state.simTime;
    contact(patrol, 'thrown_mass');
    assert.equal(cases.length, 0);
    assert.equal(state.player.heat, 0);
    assert.equal(state.player.lawfulInspection.active, inspection, 'the swing is not an assault');
    if (docked) state.onboarding.beatDoneAt.dock = state.simTime;
    contact(patrol, docked ? 'thrown_mass' : 'projectile');
    assert.equal(state.player.lawfulInspection.last.outcome, 'collateral_assault');
    assert.equal(cases.length, 1);
    assert.ok(state.player.heat > 0);
  }
});

test('collateral and lifecycle interruptions settle the case without a second law report', () => {
  const collateral = boot({ cargoItems: { cmdty_narcotics: 1 } });
  const log = eventLog(collateral.bus, ['law:incidentOpened', 'law:reportIncident', 'lawfulInspection:resolved']);
  assert.ok(offer(collateral.sim));
  collateral.bus.emit('combat:damage', {
    attackerId: collateral.player.id, targetId: collateral.patrol.id, applied: 12, amount: 12,
  });
  assert.equal(collateral.state.player.lawfulInspection.last.outcome, 'collateral_assault');
  assert.equal(log['law:incidentOpened'].length, 1, 'existing jurisdiction enforcement remains authoritative');
  assert.equal(log['law:reportIncident'].length, 0, 'inspection never duplicates a witness incident');
  assert.ok(collateral.state.player.heat > 0, 'existing combat/heat listener observed the assault');

  const lifecycle = boot({ cargoItems: { cmdty_narcotics: 1 } });
  assert.ok(offer(lifecycle.sim));
  lifecycle.bus.emit('sector:exit', { sectorId: HELIOS, continuous: true, noTeleport: true });
  assert.ok(lifecycle.state.player.lawfulInspection.active, 'continuous membership preserves the durable case');
  lifecycle.bus.emit('sector:exit', { sectorId: HELIOS, continuous: false, noTeleport: false });
  assert.equal(lifecycle.state.player.lawfulInspection.last.outcome, 'interrupted_sector_exit');

  const death = boot({ cargoItems: { cmdty_narcotics: 1 } });
  assert.ok(offer(death.sim));
  death.bus.emit('player:death', { recoverable: true });
  assert.equal(death.state.player.lawfulInspection.last.outcome, 'interrupted_player_death');
});

test('Continue rebinds the active case by worldRecordId after a numeric patrol replacement', () => {
  const fixture = boot({ customsHotUntil: { [SCN]: 80 } });
  const active = offer(fixture.sim);
  assert.ok(active);
  const savedCase = clone(fixture.state.player.lawfulInspection);
  const oldNumericId = fixture.patrol.id;
  removeFixtureEntity(fixture.state, fixture.patrol);
  const rematerialized = fixture.sim.spawn({
    type: 'ship', team: 2, factionId: SCN, pos: { x: 180, z: 0 }, hull: 140, hullMax: 140, radius: 7,
    data: {
      trafficRole: 'patrol', worldRecordId: active.patrolWorldRecordId,
      homeSectorId: HELIOS, sectorId: HELIOS, durable: true,
      ai: { lawful: true, spawnContext: 'patrol', passive: false }, intent: {}, combat: {},
    },
  });
  assert.notEqual(rematerialized.id, oldNumericId);
  fixture.state.player.lawfulInspection = savedCase;
  fixture.bus.emit('save:restoring', {});
  fixture.bus.emit('save:loaded', {});
  fixture.sim.step();
  assert.equal(fixture.state.player.lawfulInspection.active.patrolWorldRecordId, active.patrolWorldRecordId);
  assert.equal(Object.hasOwn(fixture.state.player.lawfulInspection.active, 'patrolId'), false);
  choose(fixture.bus, fixture.state.player.lawfulInspection.active, 'continue');
  assert.equal(fixture.state.player.lawfulInspection.last.outcome, 'cleared');
});

test('the inspection adapter offers exactly one COMPLY decision and resolves into a receipt line', () => {
  const bus = createBus();
  const chosen = [];
  const toasts = [];
  bus.on('lawfulInspection:choose', (payload) => chosen.push(payload));
  bus.on('toast', (payload) => toasts.push(payload));
  const deck = fakeDeck();
  setPromptDeck(deck);
  const prompt = createLawfulInspectionPrompt({ state: { mode: 'flight', simTime: 10, ui: {} }, bus });

  const offerPayload = {
    id: 'lawful-inspection:world:patrol:1', patrolWorldRecordId: 'world:patrol',
    deadlineAt: 20, phase: 'offered', stationId: 'station_helios', factionId: SCN,
  };
  bus.emit('lawfulInspection:offered', offerPayload);
  assert.equal(deck.offers.length, 1);
  const spec = deck.offers[0].spec;
  assert.equal(spec.id, 'lawfulInspection');
  assert.equal(spec.kind, 'warn');
  assert.match(spec.headline, /inspection/i);
  assert.equal(spec.choices.length, 1, 'the offer is a single COMPLY verb');
  assert.equal(spec.choices[0].id, 'comply');
  assert.doesNotMatch(spec.choices.map((c) => c.label).join(' '), /flee/i,
    'no fake flee action — breaking range is a flight act, not a button');

  spec.onChoose('comply', 'keyboard');
  assert.deepEqual(chosen, [{ caseId: offerPayload.id, choice: 'comply', source: 'keyboard' }]);
  const transmit = deck.updates.filter((u) => u.id === 'lawfulInspection');
  assert.ok(transmit.length && /TRANSMITTING/.test(transmit[transmit.length - 1].patch.statusFlag || ''),
    'a submitted compliance switches the decision to the transmitting status');

  bus.emit('lawfulInspection:scanning', offerPayload);
  const scan = deck.updates[deck.updates.length - 1];
  assert.match(scan.patch.statusFlag, /SCAN AUTHORIZED/);
  assert.deepEqual(scan.patch.choices, [], 'no escape action after the player has submitted');

  bus.emit('lawfulInspection:resolved', { ...offerPayload, outcome: 'cleared', resolvedAt: 10 });
  assert.ok(deck.resolved.includes('lawfulInspection'), 'the decision frame comes down on resolve');
  assert.ok(toasts.some((t) => /HOLD CLEAR/.test(t.text)), 'the result is a receipt line, not a card');
  prompt.destroy();
});

function fakeDeck() {
  const deck = { offers: [], updates: [], resolved: [] };
  const byId = new Map();
  deck.offerDecision = (spec) => { deck.offers.push({ spec }); byId.set(spec.id, spec); return true; };
  deck.updateDecision = (id, patch) => {
    deck.updates.push({ id, patch });
    const spec = byId.get(id);
    if (spec) Object.assign(spec, patch);
    return !!spec;
  };
  deck.resolveDecision = (id) => {
    if (!byId.has(id)) return false;
    byId.delete(id);
    deck.resolved.push(id);
    return true;
  };
  deck.hasDecision = (id) => byId.has(id);
  return deck;
}
