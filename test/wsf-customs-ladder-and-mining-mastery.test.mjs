// Workstream F: the full customs choice ladder (comply / bribe / spoof / dump) on the lawful
// inspection route, and mining mastery — readable asteroid signatures plus volatile pockets.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import * as cargoApi from '../src/systems/cargo.js';
import { customsPrompt } from '../src/ui/customsPrompt.js';
import { createLawfulInspectionPrompt } from '../src/ui/lawfulInspectionPrompt.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';
import { lawfulInspectionStatusText, targetInteractionClass } from '../src/ui/targetPanel.js';
import { ASTEROIDS, BEAMS, asteroidSignatureFor, hasVolatilePocket } from '../src/data/mining.js';
import { mining as miningBase } from '../src/systems/mining.js';

const HELIOS = 'sector_helios_prime';
const SCN = 'faction_scn';

// ── lawSecurity harness (mirrors test/pq048-lawful-cargo-inspection) ────────

function boot({
  cargoItems = {},
  customsHotUntil = null,
  credits = 5000,
} = {}) {
  const sim = createSimulation({
    seed: 4806,
    systems: [lawSecurity, cargo, economy, factions, heat, customsPrompt],
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = HELIOS;
  state.world.sectors[HELIOS] = { id: HELIOS, factionId: SCN, security: 0.98, tier: 0 };
  state.player.credits = credits;
  state.player.heat = 0;
  state.player.cargo.usedVolume = 0;
  state.player.cargo.usedMass = 0;
  state.player.cargo.capVolume = 80;
  state.player.cargo.capMass = 80;
  if (customsHotUntil) state.player.customsHotUntil = { ...customsHotUntil };

  const player = sim.spawn({
    type: 'ship', team: 0, factionId: null, pos: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 8,
    data: { intent: {}, combat: {} },
  });
  state.playerId = player.id;
  sim.spawn({
    type: 'station', team: 2, factionId: SCN, pos: { x: 0, z: 0 }, radius: 42,
    data: { stationId: 'station_helios', factionId: SCN, dockRadius: 72 },
  });
  const patrol = sim.spawn({
    type: 'ship', team: 2, factionId: SCN, pos: { x: 180, z: 0 },
    hull: 140, hullMax: 140, radius: 7,
    data: {
      trafficRole: 'patrol',
      worldRecordId: 'world:convoy:helios:patrol:01',
      homeSectorId: HELIOS,
      sectorId: HELIOS,
      durable: true,
      ai: { lawful: true, spawnContext: 'patrol', passive: false },
      intent: {}, combat: {},
    },
  });
  // The hull hold is a slot bag: feed contraband through the canonical writer so the
  // derived items mirror (which the customs scan reads) reflects the slots.
  const { addCargo } = cargoApi;
  for (const [id, qty] of Object.entries(cargoItems)) addCargo(state, id, qty);
  return { sim, state, bus, player, patrol };
}

function offer(sim) {
  sim.step();
  return (sim.state.player.lawfulInspection && sim.state.player.lawfulInspection.active) || null;
}

function log(bus, names) {
  const out = Object.fromEntries(names.map((n) => [n, []]));
  for (const n of names) bus.on(n, (p) => out[n].push(p && typeof p === 'object' ? { ...p } : p));
  return out;
}

// ── 1. offer fields ─────────────────────────────────────────────────────────

test('the offer carries the ladder fields and never a numeric patrolId', () => {
  const fixture = boot({ cargoItems: { cmdty_narcotics: 4 } });
  const events = log(fixture.bus, ['lawfulInspection:offered']);
  const active = offer(fixture.sim);
  assert.ok(active, 'illicit cargo produces the inspection offer');
  assert.equal(active.hasIllicit, true);
  assert.ok(active.estFine > 0, `estimated fine reads positive, got ${active.estFine}`);
  assert.ok(active.bribeCost >= 50, 'bribe floor holds');
  assert.ok(active.bribeCost <= active.estFine, 'a bribe is cheaper than the fine');
  assert.equal(active.spoofChance, 0.35, 'no gear, no training: the base spoof chance');
  assert.equal(Object.hasOwn(active, 'patrolId'), false);
  const published = events['lawfulInspection:offered'][0];
  assert.equal(published.hasIllicit, true);
  assert.ok(published.estFine > 0);
  assert.equal(published.spoofChance, 0.35);
  assert.equal(Object.hasOwn(published, 'patrolId'), false);
});

test('stealth training or intrusion gear raises the spoof chance to 0.75', () => {
  const skilled = boot({ cargoItems: { cmdty_narcotics: 2 } });
  skilled.state.player.pilot = { nodes: ['ghost_cloak'], points: {} };
  const active = offer(skilled.sim);
  assert.equal(active.spoofChance, 0.75, 'ghost cloak training forges better papers');

  const geared = boot({ cargoItems: { cmdty_narcotics: 2 } });
  geared.state.player.ownedShips = [{ fittings: ['mod_quiet_intrusion_s'] }];
  geared.state.player.activeShipIndex = 0;
  const active2 = offer(geared.sim);
  assert.equal(active2.spoofChance, 0.75, 'the quiet intrusion rig forges better papers');
});

// ── 2. bribe ────────────────────────────────────────────────────────────────

test('bribe pays through contraband:bribe and resolves bribed when affordable', () => {
  const fixture = boot({ cargoItems: { cmdty_narcotics: 4 }, credits: 100000 });
  const events = log(fixture.bus, ['contraband:bribe', 'lawfulInspection:resolved', 'faction:repDelta']);
  const active = offer(fixture.sim);
  const creditsBefore = fixture.state.player.credits;
  fixture.bus.emit('lawfulInspection:choose', { caseId: active.id, choice: 'bribe', source: 'test' });
  assert.equal(events['contraband:bribe'].length, 1, 'the payment request went out');
  const resolved = events['lawfulInspection:resolved'][0];
  assert.equal(resolved.outcome, 'bribed');
  assert.ok(fixture.state.player.credits < creditsBefore, 'the bribe cost real credits');
  assert.equal(fixture.state.player.lawfulInspection.active, null);
  assert.equal(
    events['faction:repDelta'].filter((r) => r.reason === 'lawful_inspection_bribe_failed').length,
    0, 'a paid bribe carries no rep hit',
  );
});

test('a bribe the pilot cannot afford escalates to the scan with a rep hit', () => {
  const fixture = boot({ cargoItems: { cmdty_narcotics: 30 }, credits: 0 });
  const events = log(fixture.bus, ['lawfulInspection:resolved', 'faction:repDelta', 'lawfulInspection:scanning']);
  const active = offer(fixture.sim);
  fixture.bus.emit('lawfulInspection:choose', { caseId: active.id, choice: 'bribe', source: 'test' });
  assert.ok(
    events['faction:repDelta'].some((r) => r.reason === 'lawful_inspection_bribe_failed' && r.delta === -2),
    'the failed grease is noted',
  );
  // The scan began; the case resolves through the ordinary scan path rather than as 'bribed'.
  const outcomes = events['lawfulInspection:resolved'].map((r) => r.outcome);
  assert.ok(!outcomes.includes('bribed'), 'no free wave-through');
});

// ── 3. spoof ────────────────────────────────────────────────────────────────

function spoofRoll(seed, caseId) {
  return (hash32(seed, caseId, 'customs_spoof') >>> 0) / 4294967296;
}

test('spoof resolves spoofed or escalates deterministically by seed and case id', () => {
  const probe = boot({ cargoItems: { cmdty_narcotics: 2 } });
  const probeCase = offer(probe.sim);
  const caseId = probeCase.id;
  // Find one passing and one failing seed for this exact case id at the 0.35 base chance.
  let passSeed = null;
  let failSeed = null;
  for (let seed = 1; seed < 4000 && (passSeed == null || failSeed == null); seed++) {
    const roll = spoofRoll(seed, caseId);
    if (roll < 0.35 && passSeed == null) passSeed = seed;
    if (roll >= 0.35 && failSeed == null) failSeed = seed;
  }
  assert.ok(passSeed != null && failSeed != null, 'both branches exist across seeds');

  for (const [seed, expected] of [[passSeed, 'spoofed'], [failSeed, null]]) {
    const fixture = boot({ cargoItems: { cmdty_narcotics: 2 } });
    const events = log(fixture.bus, ['lawfulInspection:resolved', 'faction:repDelta']);
    const active = offer(fixture.sim);
    fixture.state.meta.seed = seed;
    fixture.bus.emit('lawfulInspection:choose', { caseId: active.id, choice: 'spoof', source: 'test' });
    const outcomes = events['lawfulInspection:resolved'].map((r) => r.outcome);
    if (expected) {
      assert.deepEqual(outcomes, ['spoofed'], `passing seed ${seed} walks clear`);
      assert.equal(events['faction:repDelta'].length, 0, 'a clean spoof draws no attention');
    } else {
      assert.ok(!outcomes.includes('spoofed'), `failing seed ${seed} never walks clear`);
      assert.ok(
        events['faction:repDelta'].some((r) => r.reason === 'lawful_inspection_spoof_failed' && r.delta === -2),
        'the forged manifest failure is a rep hit',
      );
    }
  }
});

// ── 4. dump ─────────────────────────────────────────────────────────────────

test('dump jettisons the illicit hold, emits scanAborted and resolves dumped', () => {
  const fixture = boot({ cargoItems: { cmdty_narcotics: 5 } });
  const events = log(fixture.bus, ['customs:scanAborted', 'lawfulInspection:resolved', 'faction:repDelta']);
  const active = offer(fixture.sim);
  assert.equal(fixture.state.player.cargo.items.cmdty_narcotics, 5);
  fixture.bus.emit('lawfulInspection:choose', { caseId: active.id, choice: 'dump', source: 'test' });
  assert.equal(fixture.state.player.cargo.items.cmdty_narcotics || 0, 0, 'the contraband is gone');
  const aborted = events['customs:scanAborted'][0];
  assert.ok(aborted, 'scanAborted emitted');
  assert.equal(aborted.reason, 'dumped_before_scan');
  assert.equal(aborted.suspicion, true);
  assert.deepEqual(aborted.dumped, [{ commodityId: 'cmdty_narcotics', amount: 5 }]);
  const resolved = events['lawfulInspection:resolved'][0];
  assert.equal(resolved.outcome, 'dumped');
  assert.ok(
    events['faction:repDelta'].some((r) => r.reason === 'lawful_inspection_dump' && r.delta === -1),
    'the jettison is a small suspicion note',
  );
});

// ── 5. prompt deck verbs + receipts ─────────────────────────────────────────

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

test('the prompt offers comply only for a clean hold and the full ladder for contraband', () => {
  const bus = createBus();
  const chosen = [];
  const toasts = [];
  bus.on('lawfulInspection:choose', (p) => chosen.push(p));
  bus.on('toast', (p) => toasts.push(p));
  const deck = fakeDeck();
  setPromptDeck(deck);
  const prompt = createLawfulInspectionPrompt({ state: { mode: 'flight', simTime: 10, ui: {} }, bus });

  const cleanPayload = {
    id: 'lawful-inspection:world:patrol:1', patrolWorldRecordId: 'world:patrol',
    deadlineAt: 20, phase: 'offered', stationId: 'station_helios', factionId: SCN,
    hasIllicit: false, estFine: 0, bribeCost: 0, spoofChance: 0.35,
  };
  bus.emit('lawfulInspection:offered', cleanPayload);
  let spec = deck.offers[deck.offers.length - 1].spec;
  assert.deepEqual(spec.choices.map((c) => c.id), ['comply'], 'a clean hold only complies');

  const dirtyPayload = {
    ...cleanPayload, id: 'lawful-inspection:world:patrol:2',
    hasIllicit: true, estFine: 1200, bribeCost: 360, spoofChance: 0.75,
  };
  bus.emit('lawfulInspection:offered', dirtyPayload);
  spec = deck.offers[deck.offers.length - 1].spec;
  assert.deepEqual(spec.choices.map((c) => c.id), ['comply', 'bribe', 'spoof', 'dump']);
  assert.match(spec.choices[1].label, /bribe \(360 cr\)/i, 'choice keys read in sentence case: "Bribe (360 cr)"');
  assert.match(spec.choices[2].label, /spoof manifest \(75%\)/i);
  assert.match(spec.detail, /bribe, spoof, dump, or burn out of range/);

  spec.onChoose('dump', 'keyboard');
  assert.deepEqual(chosen[chosen.length - 1], { caseId: dirtyPayload.id, choice: 'dump', source: 'keyboard' });
  const transmit = deck.updates[deck.updates.length - 1];
  assert.ok(transmit.patch.choices.every((c) => c.disabled), 'all verbs lock while transmitting');

  for (const [outcome, pattern] of [
    ['bribed', /WAVED THROUGH/],
    ['spoofed', /PAPERS ACCEPTED/],
    ['dumped', /CONTRABAND DUMPED/],
  ]) {
    toasts.length = 0;
    bus.emit('lawfulInspection:resolved', { ...dirtyPayload, outcome, resolvedAt: 10 });
    assert.ok(toasts.some((t) => pattern.test(t.text)), `${outcome} receipt speaks`);
  }
  prompt.destroy();
});

test('the patrol target panel reads the new outcomes in plain law language', () => {
  const target = { type: 'ship', data: { worldRecordId: 'world:patrol' } };
  for (const [outcome, expected] of [
    ['bribed', 'LAW · WAVED THROUGH'],
    ['spoofed', 'LAW · PAPERS ACCEPTED'],
    ['dumped', 'LAW · DUMP LOGGED'],
  ]) {
    const state = {
      player: {
        lawfulInspection: {
          active: null,
          last: { patrolWorldRecordId: 'world:patrol', outcome },
        },
      },
    };
    assert.equal(lawfulInspectionStatusText(target, state), expected);
  }
});

// ── 6. asteroid signatures + volatile pocket data ───────────────────────────

test('every asteroid type carries a distinct readable signature', () => {
  assert.equal(ASTEROIDS.length, 6);
  const labels = new Set();
  for (const def of ASTEROIDS) {
    assert.ok(def.signature, `${def.id} carries a signature`);
    assert.ok(def.signature.label.length > 3);
    assert.ok(def.signature.hint.length > 10);
    labels.add(def.signature.label);
    assert.equal(asteroidSignatureFor(def.id), def.signature);
  }
  assert.equal(labels.size, 6, 'every rock reads as its own signature');
  assert.equal(asteroidSignatureFor('not_a_rock'), null);
});

test('hasVolatilePocket is deterministic, type-gated and never fires on common rock', () => {
  for (let id = 1; id < 40; id++) {
    assert.equal(hasVolatilePocket(99, id, 'ast_common_rock'), false, 'common rock is never volatile');
  }
  for (const typeId of ['ast_metallic', 'ast_icy', 'ast_crystalline', 'ast_gas_cloud', 'ast_rare_exotic']) {
    let seen = 0;
    for (let id = 1; id < 200; id++) if (hasVolatilePocket(7, id, typeId)) seen++;
    assert.ok(seen > 0, `${typeId} produces some pocketed rocks`);
    assert.ok(seen < 200, `${typeId} leaves some plain rocks`);
    // Determinism: same inputs, same answer.
    for (let id = 1; id < 30; id++) {
      assert.equal(hasVolatilePocket(7, id, typeId), hasVolatilePocket(7, id, typeId));
    }
  }
  assert.equal(hasVolatilePocket(7, null, 'ast_metallic'), false, 'no rock id, no pocket');
});

// ── 7. mining runtime: cooling, rupture, crack ──────────────────────────────

function pocketedAsteroidId(typeId, seed) {
  for (let id = 100; id < 100000; id++) {
    if (hasVolatilePocket(seed, id, typeId)) return id;
  }
  throw new Error('no pocketed id found');
}

function bootMining({ typeId = 'ast_common_rock', asteroidId = 2, seed = 4242, oreHP = 900, tierId = 'beam_mk1' } = {}) {
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6,
    flags: { docked: false },
    data: { miningBeam: { tierId, directToCargo: false } },
  };
  const asteroid = {
    id: asteroidId, type: 'asteroid', alive: true,
    pos: { x: 60, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 400,
    hull: oreHP, hullMax: oreHP,
    data: { typeId, oreHP, oreHPMax: oreHP, commodityId: null },
  };
  const state = {
    mode: 'flight',
    playerId: player.id,
    simTime: 0,
    tick: 0,
    meta: { seed },
    rng: mulberry32(seed),
    player: { cargo: { items: {}, capVolume: 500, capMass: 1000, usedVolume: 0, usedMass: 0 } },
    input: { aimAngle: 0, fireGroup: 0, actions: {} },
    entities: new Map([[player.id, player], [asteroid.id, asteroid]]),
    entityList: [player, asteroid],
    world: { currentSectorId: 'sector_test' },
  };
  const bus = createBus();
  const events = { ruptured: [], cracked: [], alerts: [], ventBonus: [] };
  bus.on('mining:volatileRuptured', (p) => events.ruptured.push(p));
  bus.on('mining:volatileCracked', (p) => events.cracked.push(p));
  bus.on('alert', (p) => events.alerts.push(p));
  bus.on('mining:ventBonus', (p) => events.ventBonus.push(p));
  let nextId = 100000;
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: nextId++, alive: true, ...spec, data: spec.data || {} };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const mining = { ...miningBase };
  mining.init({ state, bus, helpers, registry: { get: () => null } });
  return { state, bus, mining, player, asteroid, events };
}

test('cryo crust cools the beam faster while common rock is unchanged', () => {
  const cryo = bootMining({ typeId: 'ast_icy' });
  const plain = bootMining({ typeId: 'ast_common_rock' });
  for (const fixture of [cryo, plain]) {
    fixture.mining._lockTargetId = fixture.asteroid.id;
    fixture.player.data.miningBeam.heat = 80;
  }
  const beam = { heatRate: 22, coolRate: 55, heatMax: 100, heat: 80 };
  const heatBefore = beam.heat;
  // Direct heat-step probe: cooling branch only, one tick each.
  cryo.mining._updateBeamHeat(beam, false, SIM_DT, cryo.state);
  const cryoDrop = heatBefore - beam.heat;
  beam.heat = heatBefore;
  plain.mining._updateBeamHeat(beam, false, SIM_DT, plain.state);
  const plainDrop = heatBefore - beam.heat;
  const baseCool = 55 * SIM_DT;
  assert.ok(Math.abs(plainDrop - baseCool) < 1e-9, `common rock cools at the plain radiator rate (${plainDrop} vs ${baseCool})`);
  assert.ok(Math.abs(cryoDrop - baseCool * 1.25) < 1e-9, `cryo crust cools a quarter faster (${cryoDrop})`);
});

test('a held overheated peg ruptures a volatile pocket: loose ore, vented beam, one time only', () => {
  const seed = 4242;
  const asteroidId = pocketedAsteroidId('ast_crystalline', seed);
  const fixture = bootMining({ typeId: 'ast_crystalline', asteroidId, seed, oreHP: 4000 });
  const { state, mining, asteroid, player, events } = fixture;
  const beam = player.data.miningBeam;
  state.input.fireGroup = 2;
  let ruptured = false;
  for (let tick = 0; tick < 60 * 30 && !ruptured; tick++) {
    state.input.fireGroup = 2;
    mining.update(SIM_DT, state);
    state.simTime += SIM_DT;
    state.tick += 1;
    if (events.ruptured.length) ruptured = true;
  }
  assert.equal(events.ruptured.length, 1, 'the pocket ruptured exactly once');
  assert.equal(asteroid.data._volatileResolved, 'ruptured');
  assert.equal(events.ruptured[0].asteroidId, asteroidId);
  assert.ok(events.alerts.some((a) => /VOLATILE POCKET RUPTURED/.test(a.text)), 'the alert names the rupture');
  assert.ok(beam.heat <= beam.heatMax * 0.5 + 1, `blowback vented the beam (heat ${beam.heat})`);
  const pickups = state.entityList.filter((e) => e.type === 'pickup');
  assert.ok(pickups.length >= 1, 'loose ore scattered for scooping');
  // Once resolved it never ruptures again.
  const countBefore = events.ruptured.length;
  for (let tick = 0; tick < 60 * 8; tick++) {
    state.input.fireGroup = 2;
    mining.update(SIM_DT, state);
    state.simTime += SIM_DT;
    state.tick += 1;
  }
  assert.equal(events.ruptured.length, countBefore, 'a spent pocket stays spent');
});

test('a clean vent cracks the pocket for bonus ore and never repeats', () => {
  const seed = 777;
  const asteroidId = pocketedAsteroidId('ast_gas_cloud', seed);
  const fixture = bootMining({ typeId: 'ast_gas_cloud', asteroidId, seed, oreHP: 4000, tierId: 'beam_industrial' });
  const { state, mining, asteroid, player, events } = fixture;
  const beam = player.data.miningBeam;
  // Hold until deep in the vent band but short of the peg, then release cleanly.
  // The runtime heat ceiling lands on the beam after the first tick, so read it live.
  let released = false;
  for (let tick = 0; tick < 60 * 30 && !released; tick++) {
    const pct = (beam.heat || 0) / (beam.heatMax || 100);
    if (pct >= 0.97 && pct < 1) {
      state.input.fireGroup = 0;
      released = true;
    } else {
      state.input.fireGroup = 2;
    }
    mining.update(SIM_DT, state);
    state.simTime += SIM_DT;
    state.tick += 1;
  }
  assert.ok(released, 'the beam released inside the clean band');
  assert.equal(events.cracked.length, 1, 'the pocket cracked on the clean vent');
  assert.equal(asteroid.data._volatileResolved, 'cracked');
  assert.equal(events.cracked[0].asteroidId, asteroidId);
  assert.ok(events.cracked[0].bonusU >= 2, 'the crack pays real bonus ore');
  const vent = events.ventBonus[events.ventBonus.length - 1];
  assert.ok(vent && vent.clean === true, 'the vent itself read clean');
});

// ── 8. target panel surface ─────────────────────────────────────────────────

test('the lock class line names the signature and a live volatile pocket', () => {
  const seed = 4242;
  const asteroidId = pocketedAsteroidId('ast_crystalline', seed);
  const rock = {
    id: asteroidId,
    type: 'asteroid',
    data: { typeId: 'ast_crystalline' },
  };
  const state = { meta: { seed }, world: {}, player: {} };
  const line = targetInteractionClass(rock, state);
  assert.match(line, /^Mineable · /, 'the yield mix still leads');
  assert.match(line, /Resonant Lattice/, 'the signature reads in the class line');
  assert.match(line, /Volatile Pocket/, 'the pocket is visible before it resolves');
  rock.data._volatileResolved = 'cracked';
  const after = targetInteractionClass(rock, state);
  assert.match(after, /Resonant Lattice/);
  assert.doesNotMatch(after, /Volatile Pocket/, 'a spent pocket stops advertising');
  // Plain common rock: signature but never a pocket.
  const plain = targetInteractionClass({ id: 5, type: 'asteroid', data: { typeId: 'ast_common_rock' } }, state);
  assert.match(plain, /Fractured Shell/);
  assert.doesNotMatch(plain, /Volatile Pocket/);
});
