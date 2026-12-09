// BP-12 packet CUSTOMS_MOMENT acceptance check ("The Customs Scan Moment", receipt half).
//
// Contract (src/ui/customsPrompt.js at HEAD):
//   - The pre-scan choice belongs to the patrol encounter, not this UI module.
//     ENCOUNTER_SCRIPTS.patrolScan (src/systems/encounterScripts.js) is the live owner: with contraband
//     it offers submit/bribe/dump/run (dump joined under LAW-10); a clean hold offers submit/run, and
//     bribe never appears without contraband. Submit emits `customs:submit` + `patrol:proximity`, bribe
//     routes through `contraband:bribe` (the event economy.payBribe listens for), run emits
//     `customs:breakScan`.
//   - This module is receipt-only: it binds contraband:scanned (the post-resolution fact emitted by
//     economy.runScan and lawSecurity), customs:scanAborted, customs:trustMarked and
//     customs:scanWaived, and emits result toasts. It never opens a prompt, has no choose(), writes
//     no state.ui prompt, and never writes credits — the engine/economy resolves and charges.
//   - holdRisk reads contraband via the economy registry slot's illicitCargo() and projects a fine
//     with the SAME FINE_MULT the engine uses (legal:0/restricted:0.8/illegal:1.2/contraband:1.5) —
//     but it NEVER charges; the real fine comes from contraband:scanned.fine or economy.payBribe.
import assert from 'node:assert/strict';

import {
  customsPrompt, holdRisk, FINE_MULT, BRIBE_FRAC,
} from '../src/ui/customsPrompt.js';
import { ENCOUNTER_SCRIPTS } from '../src/systems/encounterScripts.js';

assert.equal(typeof window, 'undefined', 'this check must run headless');

// Run body with Math.random / Date.now poisoned (the panel is a pure read + event emit).
function guarded(fn) {
  const r = Math.random, n = Date.now;
  Math.random = () => { throw new Error('Math.random in customs-prompt path'); };
  Date.now = () => { throw new Error('Date.now in customs-prompt path'); };
  try { return fn(); } finally { Math.random = r; Date.now = n; }
}

// A bus that records every emit (including the module's own receipt toasts) and dispatches to listeners.
function makeBus() {
  const handlers = new Map();
  const emitted = [];
  return {
    emitted,
    on(evt, fn) { if (!handlers.has(evt)) handlers.set(evt, []); handlers.get(evt).push(fn); },
    off(evt, fn) { const l = handlers.get(evt) || []; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); },
    emit(evt, p) { emitted.push({ evt, p }); for (const fn of (handlers.get(evt) || []).slice()) fn(p); },
  };
}

function bootReceipts(state) {
  const bus = makeBus();
  const sys = { ...customsPrompt };
  sys.init({ bus, state, registry: { get: () => null }, helpers: {} });
  return { bus, sys, toasts: () => bus.emitted.filter((e) => e.evt === 'toast').map((e) => e.p) };
}

testFineMultMirrorsEngine();
testHoldRiskClean();
guarded(testHoldRiskProjectsEngineFine);
guarded(testCleanHoldOpensNoReceiptOrPrompt);
guarded(testPatrolEncounterOffersShippedVerbs);
testBustReceiptNamesFactionFineAndSeizedUnits();
testEvidenceSurrenderAbortAndTrustReceipts();
testDestroyUnsubscribesAndNeverWritesCredits();

console.log('Customs-prompt checks OK');

// ── 1. the fine multiplier mirrors the engine (economy.js:48) ─────────────────────────────────
function testFineMultMirrorsEngine() {
  assert.deepStrictEqual(
    { ...FINE_MULT },
    { legal: 0, restricted: 0.8, illegal: 1.2, contraband: 1.5 },
    'FINE_MULT mirrors economy.js:48 so the panel estimate matches the engine',
  );
  assert.equal(BRIBE_FRAC, 0.30, 'BRIBE_FRAC mirrors economy.js:50');
}

// ── 2. clean hold → no risk, no fine ──────────────────────────────────────────────────────────
function testHoldRiskClean() {
  const state = { player: { cargo: { items: { cmdty_fuel_cells: 10 } } } };
  const econ = { illicitCargo() { return []; } };
  const risk = holdRisk(state, econ);
  assert.equal(risk.hasContraband, false);
  assert.equal(risk.estFine, 0);
  assert.equal(risk.estBribe, 0);
  assert.deepEqual(risk.stacks, []);
  // null economySys → still safe (no throw)
  const risk2 = holdRisk(state, null);
  assert.equal(risk2.hasContraband, false);
}

// ── 3. holdRisk projects the engine fine (SAME mult), never charges ───────────────────────────
function testHoldRiskProjectsEngineFine() {
  // 4u narcotics (contraband, basePrice 220, fineMult 1.2/1.5) + 2u weapons (restricted, 280, 0.8/1.2)
  const state = { player: { cargo: { items: { cmdty_narcotics: 4, cmdty_weapons: 2 } } } };
  const econ = {
    illicitCargo() {
      return [
        { commodityId: 'cmdty_narcotics', qty: 4, def: { name: 'Narcotics', basePrice: 220, legality: 'contraband', fineMult: 1.2 } },
        { commodityId: 'cmdty_weapons', qty: 2, def: { name: 'Weapon Systems', basePrice: 280, legality: 'restricted', fineMult: 1.2 } },
      ];
    },
  };
  const risk = holdRisk(state, econ);
  assert.equal(risk.hasContraband, true);
  // narcotics: 220*4*1.5 = 1320 (FINE_MULT legality key wins over def.fineMult, like economy.js:866)
  assert.equal(risk.stacks[0].estFine, 1320, 'contraband uses FINE_MULT.legality = 1.5 (engine parity)');
  // weapons: 280*2*0.8 = 448
  assert.equal(risk.stacks[1].estFine, 448, 'restricted uses FINE_MULT.legality = 0.8');
  assert.equal(risk.estFine, 1768);
  assert.equal(risk.estBribe, Math.round(1768 * 0.30), 'bribe estimate = round(fine * BRIBE_FRAC)');
}

// ── 4. clean hold → this module opens no decision and no receipt ─────────────────────────────
function testCleanHoldOpensNoReceiptOrPrompt() {
  const state = { playerId: 1, player: { cargo: { items: {} } }, world: { currentSectorId: 'sector_x' } };
  const econ = { illicitCargo() { return []; }, scanningFaction() { return 'faction_scn'; } };
  assert.equal(holdRisk(state, econ).hasContraband, false, 'clean hold reads no contraband risk');
  assert.equal(typeof customsPrompt.choose, 'undefined',
    'the module owns no choice: the pre-scan prompt now belongs to the patrol encounter, not this UI module');
  const { bus, sys, toasts } = bootReceipts(state);
  bus.emit('contraband:scanned', { found: false });
  assert.equal(toasts().length, 0,
    'a clean scan fact opens no customs receipt — the pre-scan prompt now belongs to the patrol encounter, not this UI module');
  assert.equal(state.ui && state.ui.customsPrompt, undefined, 'the receipt module never writes a UI prompt');
  sys.destroy();
}

// ── 5. contraband → the live patrol encounter offers the shipped verbs ────────────────────────
// Today's rule is the patrol encounter's four verbs (dump joined under LAW-10), not the retired
// three-action UI deck this script was written against.
function testPatrolEncounterOffersShippedVerbs() {
  const dirty = drivePatrolFire(true);
  assert.deepEqual(dirty.opts, ['submit', 'bribe', 'dump', 'run'],
    "today's rule is the patrol encounter's four verbs (dump joined under LAW-10), not the retired three-action UI deck");
  assert.equal(dirty.timeoutChoice, 'submit', 'a silent timer submits, matching the live patrol_scan shape');
  const clean = drivePatrolFire(false);
  assert.deepEqual(clean.opts, ['submit', 'run'],
    'a clean hold is offered only submit/run — bribe is a dead button without contraband');
}

// Drive the live owner (ENCOUNTER_SCRIPTS.patrolScan.fire) with a small fake director and capture the
// deck it offers. The director's needs: gates are its own code; this asserts the script's verb shapes.
function drivePatrolFire(hasContraband) {
  const offers = [];
  const player = { pos: { x: 0, z: 0 } };
  const live = {
    id: 'patrol-scan:check', phase: 'new', vars: {}, data: {},
    plan: { ships: [{ archetype: 'patrol_lawman' }] }, factionId: 'faction_scn', shape: {},
  };
  const state = {
    simTime: 10,
    player: { credits: 5000, cargo: { items: hasContraband ? { cmdty_narcotics: 4 } : {} } },
    world: {},
  };
  const d = {
    player: () => player,
    stream: () => () => 0.5,
    spawnShips: () => [1],
    entsOf: () => [{ id: 1, pos: { x: 300, z: 0 } }],
    now: () => 10,
    say: () => true,
    fineEstimate: () => 1320,
    hasContraband: () => hasContraband,
    offerChoices: (_live, opts, timeoutChoice) => offers.push({ opts, timeoutChoice }),
  };
  ENCOUNTER_SCRIPTS.patrolScan.fire(d, live, state);
  return offers[0] || { opts: [], timeoutChoice: null };
}

// ── 6. bust receipt: ONE toast naming the faction, fine and seized units ──────────────────────
function testBustReceiptNamesFactionFineAndSeizedUnits() {
  const state = { playerId: 1, player: {}, world: {} };
  const { bus, sys, toasts } = bootReceipts(state);
  bus.emit('contraband:scanned', {
    found: true,
    fine: 1320,
    confiscated: [{ commodityId: 'cmdty_narcotics', qty: 4 }],
    factionId: 'faction_scn',
  });
  const receipts = toasts();
  assert.equal(receipts.length, 1, 'one resolved scan → exactly one customs receipt');
  assert.equal(receipts[0].kind, 'warn', 'a bust reads as a warning');
  assert.equal(receipts[0].text, 'CUSTOMS BUST — Concord fined 1,320 cr · 4 units seized; standing damaged.',
    'the receipt names the law faction, the fine and the seized units in one line');
  sys.destroy();
}

// ── 7. foreign evidence / surrendered / aborted / trust receipts ──────────────────────────────
function testEvidenceSurrenderAbortAndTrustReceipts() {
  const state = { playerId: 1, player: {}, world: {} };
  const { bus, sys, toasts } = bootReceipts(state);

  bus.emit('contraband:scanned', { found: true, evidenceOwnerId: 99, factionId: 'faction_scn' });
  assert.equal(toasts().at(-1).text, 'CUSTOMS GATE — cargo seized from a third-party line.',
    "cargo owned by another pilot reads as a third-party seizure, not the player's bust");

  bus.emit('contraband:scanned', {
    found: true, surrendered: true, factionId: 'faction_scn',
    confiscated: [{ commodityId: 'cmdty_narcotics', qty: 3 }],
  });
  assert.equal(toasts().at(-1).text, 'CUSTOMS GATE — 3 units surrendered cargo impounded. No charge filed.',
    'surrendered cargo is impounded without a charge');

  bus.emit('customs:scanAborted', {
    reason: 'dumped_mid_scan', suspicion: true,
    dumped: [{ commodityId: 'cmdty_narcotics', amount: 4 }],
  });
  assert.equal(toasts().at(-1).text, 'CUSTOMS SCAN ABORTED — Narcotics ×4 jettisoned mid-scan; suspicion noted.',
    'a mid-scan dump receipt names what went out the airlock');

  bus.emit('customs:trustMarked', { stationId: 'station_helios', stationName: 'Helios Prime', day: 2 });
  assert.equal(toasts().at(-1).text, 'CUSTOMS CLEAR — trust mark recorded at Helios Prime for today.',
    'a trust mark is recorded as a clear receipt');

  bus.emit('customs:scanWaived', { stationId: 'station_helios', stationName: 'Helios Prime', day: 2 });
  assert.equal(toasts().at(-1).text, 'CUSTOMS WAIVED — Helios Prime remembers today\'s clean pass.',
    'a same-day clean return is waived');

  const before = toasts().length;
  bus.emit('contraband:scanned', { found: true, lawfulInspectionCaseId: 'case_1', fine: 500 });
  assert.equal(toasts().length, before,
    'a durable lawful-inspection case owns its own receipt — this module stays silent');
  sys.destroy();
}

// ── 8. destroy() unsubscribes every receipt; the module never writes credits ──────────────────
function testDestroyUnsubscribesAndNeverWritesCredits() {
  const state = { playerId: 1, player: {}, world: {} };
  const { bus, sys, toasts } = bootReceipts(state);
  bus.emit('contraband:scanned', { found: true, fine: 200, factionId: 'faction_scn' });
  bus.emit('customs:scanWaived', { stationId: 'station_x', stationName: 'X' });
  assert.equal(toasts().length, 2, 'both receipts fired while wired');
  const creditWrites = bus.emitted.filter((e) => e.evt === 'economy:chargeCredits' || e.evt === 'economy:grantCredits');
  assert.equal(creditWrites.length, 0, 'the module NEVER writes credits — economy owns fines and bribes');

  sys.destroy();
  bus.emit('contraband:scanned', { found: true, fine: 200 });
  bus.emit('customs:scanAborted', { dumped: [] });
  bus.emit('customs:trustMarked', { stationId: 'station_x', stationName: 'X' });
  bus.emit('customs:scanWaived', { stationId: 'station_x', stationName: 'X' });
  assert.equal(toasts().length, 2, 'destroy() unsubscribes all four receipt listeners');
}
