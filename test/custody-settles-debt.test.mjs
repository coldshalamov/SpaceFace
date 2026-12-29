import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { ensureCombatState } from '../src/combat/runtime.js';
import { surrenderRecovery, SURRENDER_SECURE_REEL_WU } from '../src/systems/surrenderRecovery.js';
import { ensureMoralMemory, nextMoralDebt, rememberMoralDebt } from '../src/systems/moralMemory.js';
import { promotedPilotIdentity, promotedPilotIdFor } from '../src/data/pilotCallsigns.js';
// P5 additions: one recorded restitution traced through settlement (see end of file).
import { COMMODITIES } from '../src/data/commodities.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';

function boot({ seed = 4801 } = {}) {
  const voices = [];
  const sim = createSimulation({
    seed,
    systems: [surrenderRecovery],
    helpers: { voice: { say(payload) { voices.push(structuredClone(payload)); return true; } } },
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_tethys_junction';
  sim.spawn({
    type: 'station',
    team: 2,
    factionId: 'faction_scn',
    pos: { x: 0, z: 0 },
    radius: 90,
    data: { stationId: 'station_custody_test', factionId: 'faction_scn', sectorId: 'sector_tethys_junction', size: 'M' },
  });
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 1200, z: 0 }, hull: 200, hullMax: 200,
  });
  state.playerId = player.id;
  const hostile = sim.spawn({
    type: 'ship',
    team: 1,
    factionId: 'faction_reach',
    pos: { x: 1240, z: 0 },
    hull: 12,
    hullMax: 100,
    mass: 80,
    data: {
      name: 'Reach Cutter',
      bountyCr: 300,
      ai: {
        squadId: 'sq_custody_debt',
        archetype: 'pirate_raider',
        fsm: 'surrender',
        passive: true,
        roe: 'hold_fire',
      },
      intent: { fire: false, fireGroup: null, moveX: 0, moveZ: 0 },
      combat: { targetId: null, lockTarget: null },
    },
  });
  const events = { custody: [], escaped: [] };
  bus.on('law:custodyTransfer', (payload) => events.custody.push(structuredClone(payload)));
  bus.on('surrender:escaped', (payload) => events.escaped.push(structuredClone(payload)));
  return { sim, state, bus, player, hostile, events, voices };
}

function openRecord(t) {
  return Object.values(t.state.surrenderRecovery.records).find((r) => r && r.entityId === t.hostile.id);
}

function expireEscapeWindow(t) {
  const record = openRecord(t);
  t.state.simTime = record.escapeAt + 0.1;
  t.sim.step();
  return record;
}

function surrender(t) {
  t.bus.emit('combat:surrendered', {
    entityId: t.hostile.id,
    squadId: 'sq_custody_debt',
    reason: 'damage-critical',
    factionId: t.hostile.factionId,
    type: 'ship',
  });
}

// Mirror the aceMemory surrender contract: deterministic minted name stamped on the hull,
// pending spared debt in the ledger.
function spareDebt(t, overrides = {}) {
  const identity = promotedPilotIdentity(t.state.meta.seed >>> 0, t.hostile.id);
  const id = promotedPilotIdFor(t.hostile.id);
  t.hostile.data.sparedPilot = { id, name: identity.name, sparedAt: t.state.simTime || 0 };
  return rememberMoralDebt(t.state, {
    id,
    name: identity.name,
    cause: 'spared',
    factionId: 'faction_reach',
    archetype: 'pirate_raider',
    t: t.state.simTime || 0,
    source: 'test:spared',
    ...overrides,
  });
}

function towIntoCustody(t) {
  const combat = ensureCombatState(t.state);
  combat.attachments.byId.att_custody_debt = {
    id: 'att_custody_debt',
    defId: 'tether_standard',
    ownerId: t.player.id,
    targetId: t.hostile.id,
    state: 'active',
    restLength: SURRENDER_SECURE_REEL_WU,
    lastTension: 0,
    lastImpulse: 0,
    physicsHandle: null,
  };
  t.state.player.tether = {
    active: true,
    targetId: t.hostile.id,
    attachmentId: 'att_custody_debt',
    restLength: SURRENDER_SECURE_REEL_WU,
    strain: 0.1,
    phase: 'loaded',
  };
  t.bus.emit('tether:latched', { actorId: t.player.id, targetId: t.hostile.id, attachmentId: 'att_custody_debt' });
  t.bus.emit('tether:reel', {
    actorId: t.player.id,
    targetId: t.hostile.id,
    attachmentId: 'att_custody_debt',
    before: SURRENDER_SECURE_REEL_WU + 10,
    after: SURRENDER_SECURE_REEL_WU,
  });
  t.player.pos.x = 100;
  t.hostile.pos.x = 140;
  t.sim.step();
}

test('custody settles the spared debt so the prisoner has no comeback', () => {
  const t = boot();
  ensureMoralMemory(t.state);
  surrender(t);
  const debt = spareDebt(t);
  assert.equal(debt.status, 'pending');
  assert.equal(nextMoralDebt(t.state)?.id, debt.id, 'h7 would resurrect the prisoner');
  towIntoCustody(t);
  assert.equal(t.events.custody.length, 1);
  assert.equal(debt.status, 'settled');
  assert.equal(debt.settledHow, 'custody');
  assert.equal(t.events.custody[0].settledDebtId, debt.id);
  assert.match(t.events.custody[0].text, new RegExp(`${debt.name} is in chains; the ledger closes`));
  assert.equal(nextMoralDebt(t.state), null, 'settled debts never return');
});

test('custody without a debt still transfers cleanly', () => {
  const t = boot();
  surrender(t);
  towIntoCustody(t);
  assert.equal(t.events.custody.length, 1);
  assert.equal(t.events.custody[0].settledDebtId, null);
});

test('a recycled entity id never settles a stranger debt', () => {
  const t = boot();
  surrender(t);
  // Same debt id a previous hull occupant left behind, but a different pilot name.
  const id = promotedPilotIdFor(t.hostile.id);
  const stranger = rememberMoralDebt(t.state, {
    id, name: 'Rex Impossible', cause: 'spared', factionId: 'faction_reach',
    archetype: 'pirate_raider', source: 'test:recycled',
  });
  towIntoCustody(t);
  assert.equal(t.events.custody.length, 1);
  assert.equal(stranger.status, 'pending', 'name mismatch blocks the settle');
  assert.equal(t.events.custody[0].settledDebtId, null);
});

test('escape keeps the debt, escalates it, and names the threat', () => {
  const t = boot();
  surrender(t);
  const debt = spareDebt(t);
  assert.equal(debt.escalationTier, 1);
  const record = expireEscapeWindow(t);
  assert.equal(t.events.escaped.length, 1);
  assert.equal(record.phase, 'escaped');
  assert.equal(debt.status, 'pending', 'the slipped rope still answers');
  assert.equal(debt.escalationTier, 2);
  assert.equal(debt.escapes, 1);
  assert.equal(record.escapeeDebtId, debt.id);
  assert.equal(t.events.escaped[0].escapeeDebtId, debt.id);
  assert.equal(nextMoralDebt(t.state)?.id, debt.id, 'h7 can still collect');
  const threat = t.voices.find((v) => String(v.id || '').endsWith(':escape-threat'));
  assert.ok(threat, 'escapee speaks a named threat');
  assert.ok(String(threat.text).startsWith(`${debt.name}:`), 'threat wears the minted name');
});

test('an escape with no prior debt mints one with a stamped face', () => {
  const t = boot();
  surrender(t);
  const record = expireEscapeWindow(t);
  assert.equal(t.events.escaped.length, 1);
  const memory = t.state.story.moralMemory;
  const debt = memory.debts[record.escapeeDebtId];
  assert.ok(debt, 'escape mints the missing debt');
  assert.equal(debt.cause, 'escaped_custody');
  assert.equal(debt.status, 'pending');
  assert.equal(t.hostile.data.callsign, debt.name, 'hull wears the pilot name immediately');
  assert.equal(t.hostile.data.ai.name, debt.name);
  assert.equal(t.hostile.data.sparedPilot?.id, debt.id);
  assert.equal(nextMoralDebt(t.state)?.id, debt.id);
});

test('executing a prisoner darkens the debt to vengeful', () => {
  const t = boot();
  surrender(t);
  const debt = spareDebt(t);
  t.hostile.hull = 0;
  t.hostile.alive = false;
  t.sim.step();
  const record = openRecord(t);
  assert.equal(record.phase, 'lost');
  assert.equal(debt.status, 'pending', 'the debt survives the pilot');
  assert.equal(debt.disposition, 'vengeful');
  assert.equal(debt.cause, 'executed_prisoner');
  assert.equal(debt.escalationTier, 2);
  assert.equal(nextMoralDebt(t.state)?.id, debt.id, 'the crew answers it');
});

test('executing a prisoner with no prior debt mints a vengeful crew debt', () => {
  const t = boot();
  surrender(t);
  t.hostile.hull = 0;
  t.hostile.alive = false;
  t.sim.step();
  const memory = t.state.story.moralMemory;
  const ids = Object.keys(memory.debts);
  assert.equal(ids.length, 1);
  const debt = memory.debts[ids[0]];
  assert.equal(debt.cause, 'executed_prisoner');
  assert.equal(debt.disposition, 'vengeful');
  assert.equal(debt.escalationTier, 2);
  assert.equal(debt.status, 'pending');
});

test('a squatted id keeps the escape anonymous and the stranger untouched', () => {
  const t = boot();
  surrender(t);
  const id = promotedPilotIdFor(t.hostile.id);
  const stranger = rememberMoralDebt(t.state, {
    id, name: 'Rex Impossible', cause: 'spared', factionId: 'faction_reach',
    archetype: 'pirate_raider', source: 'test:squat',
  });
  const record = expireEscapeWindow(t);
  assert.equal(t.events.escaped.length, 1);
  assert.equal(record.escapeeDebtId, undefined, 'no linkage minted on a squatted id');
  assert.equal(t.events.escaped[0].escapeeDebtId, null);
  assert.equal(stranger.escalationTier, 1, 'stranger debt untouched');
  assert.equal(stranger.escapes || 0, 0);
  assert.ok(!t.voices.some((v) => String(v.id || '').endsWith(':escape-threat')), 'no threat in a stranger name');
});

test('a squatted id keeps an execution from darkening a stranger', () => {
  const t = boot();
  surrender(t);
  const id = promotedPilotIdFor(t.hostile.id);
  const stranger = rememberMoralDebt(t.state, {
    id, name: 'Rex Impossible', cause: 'spared', factionId: 'faction_reach',
    archetype: 'pirate_raider', source: 'test:squat',
  });
  t.hostile.hull = 0;
  t.hostile.alive = false;
  t.sim.step();
  assert.equal(stranger.disposition === 'vengeful' && stranger.cause === 'executed_prisoner', false);
  assert.equal(stranger.cause, 'spared');
  assert.equal(Object.keys(t.state.story.moralMemory.debts).length, 1, 'no second debt minted');
});

test('a destroyed freighter under rescue mints no crew debt', () => {
  const t = boot();
  const freighter = t.sim.spawn({
    type: 'ship',
    team: 2,
    factionId: 'faction_mts',
    pos: { x: 1300, z: 0 },
    hull: 40,
    hullMax: 100,
    data: {
      name: 'MTS Relief Mule',
      role: 'hauler',
      trafficRole: 'hauler',
      cargoManifest: {
        manifestId: 'fm_custody_debt_1',
        freighterKey: 'custody-debt:hauler:0',
        role: 'hauler',
        lines: [{ commodityId: 'cmdty_food', qty: 5 }],
        totalQty: 5,
      },
      ai: { archetype: 'mule_trader', encounterRole: 'hauler', fsm: 'travel', passive: true },
    },
  });
  if (!t.state.combat || typeof t.state.combat !== 'object') t.state.combat = {};
  t.state.combat.entities = {
    ...(t.state.combat.entities || {}),
    [String(freighter.id)]: {
      entityId: freighter.id,
      capabilities: { drive: false, weapon: true },
      subsystems: { subsystem_drive: { id: 'subsystem_drive', destroyed: true, effectiveDisabled: true } },
    },
  };
  t.bus.emit('combat:subsystemDisabled', {
    attackerId: t.hostile.id,
    targetId: freighter.id,
    subsystemId: 'subsystem_drive',
  });
  const record = Object.values(t.state.surrenderRecovery.records).find((r) => r && r.entityId === freighter.id);
  assert.equal(record?.recoveryKind, 'civilian_disabled');
  freighter.hull = 0;
  freighter.alive = false;
  t.sim.step();
  assert.deepEqual(Object.keys(t.state.story.moralMemory?.debts || {}), [], 'victims mint no debts');
});

test('debts from other causes are not custody business', () => {
  const t = boot();
  surrender(t);
  const identity = promotedPilotIdentity(t.state.meta.seed >>> 0, t.hostile.id);
  const id = promotedPilotIdFor(t.hostile.id);
  t.hostile.data.sparedPilot = { id, name: identity.name, sparedAt: t.state.simTime || 0 };
  const other = rememberMoralDebt(t.state, {
    id, name: identity.name, cause: 'mercy', factionId: 'faction_reach',
    archetype: 'pirate_raider', source: 'test:other-cause',
  });
  towIntoCustody(t);
  assert.equal(t.events.custody.length, 1);
  assert.equal(other.status, 'pending');
});

// ---------------------------------------------------------------------------
// P5 — Settlement and return to lawful status. One recorded restitution
// obligation is traced through payment, a replayed paid notification, a
// reload, and a second obligation. Standing (faction rep) is counted
// separately from the cash/debt ledger at every step: paying moves credits
// and the obligation row, and settleRestitutionStanding (factions.js:1361,
// wired at factions.js:485 on law:obligationPaid) moves rep by exactly the
// stored cause delta. Seed 29420 harness mirrors sfq-b120-restitution-standing.
// Verbatim ledger (probed on this seed): rep -140 -> -166 (Ivo kill: -25
// stored, -1 rival spill) -> -192 (Nia kill: -25, -1 spill); pay Ivo +25 ->
// -167, credits 5000 -> 4860; pay Nia +25 -> -142, credits 4860 -> 4790;
// heat 0.27 -> 0.34 and never moves on payment.

const P5_IRON_UNIT = Math.max(1, Math.round(Number(COMMODITIES.find((row) => row.id === 'cmdty_ore_iron')?.basePrice) || 0));

function bootRestitution() {
  const sim = createSimulation({ seed: 29420, systems: [lawSecurity, factions, economy, heat] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_tethys_junction';
  if (!state.world.sectors) state.world.sectors = {};
  state.world.sectors.sector_tethys_junction = { id: 'sector_tethys_junction', factionId: 'faction_scn', security: 0.9, tier: 0 };
  state.player.heat = 0;
  state.player.credits = 5000;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 250, z: 10 }, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_scn', pos: { x: 140, z: 0 }, hull: 80, hullMax: 80, radius: 8,
    data: { ai: { lawful: true } },
  });
  const fac = sim.registry.get('factions');
  const law = sim.registry.get('lawSecurity');
  fac.applyRep('faction_free', 1, 'seed_record');
  const rec = state.factions.faction_free;
  rec.rep = -140;
  rec.aggro = true;
  fac.applyRep('faction_choir', 1, 'seed_record');
  const paidPayloads = [];
  bus.on('law:obligationPaid', (payload) => paidPayloads.push(structuredClone(payload)));
  return { sim, state, bus, player, law, fac, paidPayloads };
}

function restitutionHauler(run, name, pos, qty) {
  return run.sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_free', pos, hull: 40, hullMax: 40, radius: 8,
    data: { name, shipClass: 'fighter', cargo: { cmdty_ore_iron: qty }, ai: { archetype: 'fleeing_trader' } },
  });
}

function restitutionKill(run, victim) {
  run.bus.emit('entity:killed', {
    id: victim.id, killerId: run.state.playerId, type: 'ship',
    pos: { x: victim.pos.x, z: victim.pos.z }, victimClass: 'fighter',
    factionId: victim.factionId, factionLawful: false, targetHostileToPlayer: false,
    presentation: { cause: 'kinetic', surface: null, playerCaused: true },
  });
}

function restitutionBill(run, person) {
  const rows = run.law.composedDisposition().filter((row) => row.kind === 'restitution' && row.forPerson === person);
  assert.equal(rows.length, 1, `one restitution bill for ${person}`);
  return rows[0];
}

function causeLoss(run, causeId) {
  return (run.state.factions.faction_free.causeLosses || []).find((row) => row.causeId === causeId);
}

test('P5: one recorded obligation settles exactly its cause through payment, replayed notification, reload, and a second obligation', () => {
  const run = bootRestitution();
  try {
    const rec = () => run.state.factions.faction_free;

    // Recorded: two witnessed kills, two open obligations, two stored losses.
    restitutionKill(run, restitutionHauler(run, 'Ivo Pell', { x: 80, z: 0 }, 10));
    const ivo = restitutionBill(run, 'Ivo Pell');
    assert.equal(ivo.amountCr, P5_IRON_UNIT * 10);
    assert.equal(ivo.amountCr, 140);
    assert.equal(ivo.status, 'open');
    assert.equal(ivo.remainingCr, 140);
    assert.equal(run.law.restitutionFor(ivo.causeId).globalExoneration, false);
    assert.deepEqual({ ...causeLoss(run, ivo.causeId) }, { causeId: ivo.causeId, applied: -25, settled: false });
    assert.equal(rec().rep, -166, 'standing ledger: -140 -25 stored -1 rival spill');
    assert.equal(rec().aggro, true);
    assert.equal(run.state.player.credits, 5000, 'cash ledger untouched by recording');
    assert.equal(run.state.player.heat, 0.27);

    restitutionKill(run, restitutionHauler(run, 'Nia Voss', { x: 90, z: 30 }, 5));
    const nia = restitutionBill(run, 'Nia Voss');
    assert.equal(nia.amountCr, 70);
    assert.equal(nia.status, 'open');
    assert.equal(nia.remainingCr, 70);
    assert.deepEqual({ ...causeLoss(run, nia.causeId) }, { causeId: nia.causeId, applied: -25, settled: false });
    assert.equal(rec().rep, -192);
    assert.equal(run.state.player.credits, 5000);
    assert.equal(run.state.player.heat, 0.34);

    // A. Payment settles exactly its cause, both ledgers counted separately.
    const paid = run.law.payComposedObligation({ kind: 'restitution', causeId: ivo.causeId });
    assert.equal(paid.accepted, true);
    assert.equal(paid.appliedCr, 140);
    assert.equal(paid.obligation.status, 'paid');
    assert.equal(paid.obligation.remainingCr, 0);
    assert.equal(rec().rep, -167, 'standing restored by exactly the stored +25 delta');
    assert.equal(run.state.player.credits, 4860, 'cash ledger: 5000 - 140');
    assert.equal(run.state.player.heat, 0.34, 'payment does not move heat');
    assert.equal(causeLoss(run, ivo.causeId).settled, true);
    // D (seam): the closed cause cannot clear the unrelated live one.
    assert.equal(causeLoss(run, nia.causeId).settled, false, 'Nia cause stays live after Ivo settles');
    assert.equal(run.law.restitutionFor(nia.causeId).status, 'open');
    assert.equal(run.law.restitutionFor(nia.causeId).remainingCr, 70);
    assert.equal(run.paidPayloads.length, 1);
    const ivoPaidPayload = run.paidPayloads[0];
    assert.equal(ivoPaidPayload.causeId, ivo.causeId);
    assert.equal(ivoPaidPayload.status, 'paid');
    assert.equal(ivoPaidPayload.remainingCr, 0);

    // B. Repeat notification: same paid payload replayed on the bus, then
    // through the seam directly, then through the payment door again.
    run.bus.emit('law:obligationPaid', structuredClone(ivoPaidPayload));
    assert.equal(rec().rep, -167, 'replayed notification restores no standing');
    assert.equal(run.state.player.credits, 4860, 'replayed notification moves no cash');
    assert.equal(causeLoss(run, nia.causeId).settled, false);
    assert.equal(run.fac.settleRestitutionStanding(structuredClone(ivoPaidPayload)), 0);
    assert.equal(rec().rep, -167);
    assert.equal(run.state.player.credits, 4860);
    const again = run.law.payComposedObligation({ kind: 'restitution', causeId: ivo.causeId });
    assert.equal(again.accepted, false);
    assert.equal(again.reason, 'already_paid');
    assert.equal(rec().rep, -167);
    assert.equal(run.state.player.credits, 4860);
    assert.equal(run.paidPayloads.length, 2, 'only the bus replay re-emitted; the refused payment emitted nothing');

    // C. Reload after settlement: settled stays settled, pending untouched.
    const savedFactions = JSON.parse(JSON.stringify(run.fac.serialize()));
    const savedLaw = JSON.parse(JSON.stringify(run.law.serialize()));
    run.fac.deserialize(structuredClone(savedFactions));
    run.law.deserialize(structuredClone(savedLaw));
    assert.equal(rec().rep, -167, 'reload restores the settled rep verbatim');
    assert.equal(run.state.player.credits, 4860);
    assert.equal(run.state.player.heat, 0.34);
    assert.deepEqual(rec().causeLosses.map((row) => ({ ...row })), [
      { causeId: ivo.causeId, applied: -25, settled: true },
      { causeId: nia.causeId, applied: -25, settled: false },
    ]);
    assert.equal(run.law.restitutionFor(ivo.causeId).status, 'paid');
    assert.equal(run.law.restitutionFor(ivo.causeId).remainingCr, 0);
    assert.equal(run.law.restitutionFor(nia.causeId).status, 'open');
    assert.equal(run.law.restitutionFor(nia.causeId).remainingCr, 70);

    run.bus.emit('law:obligationPaid', structuredClone(ivoPaidPayload));
    assert.equal(rec().rep, -167, 'post-reload replay does not re-restore the closed cause');
    assert.equal(run.state.player.credits, 4860);
    assert.equal(run.fac.settleRestitutionStanding(structuredClone(ivoPaidPayload)), 0);
    assert.equal(causeLoss(run, nia.causeId).settled, false, 'pending second obligation untouched by reload + replay');

    // D. Second obligation settles independently; #1 row is not re-marked.
    const firstRowBefore = { ...causeLoss(run, ivo.causeId) };
    const paid2 = run.law.payComposedObligation({ kind: 'restitution', causeId: nia.causeId });
    assert.equal(paid2.accepted, true);
    assert.equal(paid2.appliedCr, 70);
    assert.equal(paid2.obligation.status, 'paid');
    assert.equal(rec().rep, -142, 'second settlement restores exactly its own +25, not +50');
    assert.equal(run.state.player.credits, 4790, 'cash ledger: 4860 - 70');
    assert.equal(run.state.player.heat, 0.34, 'heat still untouched by either settlement');
    assert.equal(rec().aggro, false);
    assert.deepEqual({ ...causeLoss(run, nia.causeId) }, { causeId: nia.causeId, applied: -25, settled: true });
    assert.deepEqual({ ...causeLoss(run, ivo.causeId) }, firstRowBefore,
      'settling obligation #2 does not clear or re-mark the #1 cause row');
    assert.equal(run.law.restitutionFor(ivo.causeId).status, 'paid');
    assert.equal(run.law.restitutionFor(ivo.causeId).remainingCr, 0);
  } finally {
    run.sim.dispose();
  }
});
