// LAW-08 — an incident nobody saw is recorded as unwitnessed in your footprint. lawSecurity
// already adjudicates every player kill and broadcasts `law:killedAdjudicated` with the
// evidence class, but only factions' rep gate consumed it — the provenance record the player
// reads wrote every kill as a bare `destroyed` act, so a silent murder and a witnessed one
// were indistinguishable where the fiction promises they differ. The ledger now caches the
// law's verdict (consume-once, tick-fresh — entity ids recycle), stamps the act row, and the
// footprint prints the mark. No witness invented, no radius changed.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { heat } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { provenanceLedger } from '../src/systems/provenanceLedger.js';
import { factions } from '../src/systems/factions.js';
import { nodeWhy, actEvidenceLabel } from '../src/ui/screens/footprint.js';

const SEED = 4242;
const SECTOR = 'sector_tethys_junction';

function boot() {
  const sim = createSimulation({ seed: SEED, systems: [lawSecurity, provenanceLedger, heat] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR;
  if (!state.world.sectors) state.world.sectors = {};
  state.world.sectors[SECTOR] = { id: SECTOR, factionId: 'faction_scn', security: 0.9, tier: 0 };
  state.player.heat = 0;
  state.player.credits = 5000;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 250, z: 10 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  const emitted = [];
  bus.on('law:killedAdjudicated', (p) => emitted.push({ evt: 'law:killedAdjudicated', payload: p }));
  bus.on('law:reportIncidentReceipt', (p) => emitted.push({ evt: 'law:reportIncidentReceipt', payload: p }));
  return { sim, state, bus, player, emitted };
}

function civilianVictim(sim, pos = { x: 80, z: 0 }) {
  return sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_free',
    pos: { x: pos.x, z: pos.z }, hull: 40, hullMax: 40, radius: 8,
    data: { shipClass: 'hauler', ai: { archetype: 'fleeing_trader' } },
  });
}

function lawfulWitness(sim, pos = { x: 120, z: 0 }) {
  return sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_scn',
    pos: { x: pos.x, z: pos.z }, hull: 80, hullMax: 80, radius: 8,
    data: { shipClass: 'patrol', ai: { archetype: 'patrol' }, lawfulAuthority: true },
  });
}

function killPayload(state, victim, overrides = {}) {
  return {
    id: victim ? victim.id : 99999,
    killerId: state.playerId,
    type: 'ship',
    pos: victim ? { x: victim.pos.x, z: victim.pos.z } : { x: 80, z: 0 },
    victimClass: (victim && victim.data && victim.data.shipClass) || 'hauler',
    factionId: (victim && victim.factionId) || 'faction_free',
    factionLawful: false,
    targetHostileToPlayer: false,
    ...overrides,
  };
}

function actNodeFor(state, victimId) {
  // The act row is keyed by the law's stable victim id ('entity:N' for plain
  // hulls, generation-suffixed when the occupant carries one — P4).
  const keys = new Set([String(victimId), `entity:${victimId}`]);
  const live = state.entities && typeof state.entities.get === 'function' ? state.entities.get(victimId) : null;
  if (live && live.occupantGeneration != null) keys.add(`entity:${victimId}:g${live.occupantGeneration}`);
  const chains = (state.provenance && state.provenance.chains) || [];
  for (const chain of chains) {
    const node = chain.nodes.find((n) => n.k === 'act' && keys.has(String(n.targetId)));
    if (node) return node;
  }
  // After a save round-trip the live entity (and its generation) may be
  // gone; accept any generation-suffixed form for this numeric id.
  for (const chain of chains) {
    const node = chain.nodes.find((n) => n.k === 'act'
      && String(n.targetId).startsWith(`entity:${victimId}:g`));
    if (node) return node;
  }
  return null;
}

test('a kill with no witness inside 450 WU stamps the act row unwitnessed and mints no warrant', () => {
  const run = boot();
  const victim = civilianVictim(run.sim);
  run.bus.emit('entity:killed', killPayload(run.state, victim));

  const verdict = run.emitted.find((e) => e.evt === 'law:killedAdjudicated');
  assert.ok(verdict, 'the law adjudicates the kill');
  assert.equal(verdict.payload.evidenceClass, 'unwitnessed');
  assert.equal(verdict.payload.outcome, 'unwitnessed');
  assert.equal(run.emitted.filter((e) => e.evt === 'law:reportIncidentReceipt').length, 0,
    'no signed receipt — an unseen crime cannot be charged');
  assert.equal(run.state.player.heat, 0, 'no warrant: unwitnessed kills mint no heat');

  const node = actNodeFor(run.state, victim.id);
  assert.ok(node, 'the act lands on the provenance record');
  assert.equal(node.evidenceClass, 'unwitnessed', 'the record keeps the law\'s verdict');
  assert.equal(actEvidenceLabel(node), 'unwitnessed');
  assert.ok(nodeWhy(node).includes('unwitnessed'), 'the footprint row reads unwitnessed');
  run.sim.dispose();
});

test('a witnessed kill stamps direct evidence and keeps the unwitnessed mark off the row', () => {
  const run = boot();
  const victim = civilianVictim(run.sim);
  lawfulWitness(run.sim, { x: 140, z: 0 });
  run.bus.emit('entity:killed', killPayload(run.state, victim));

  const verdict = run.emitted.find((e) => e.evt === 'law:killedAdjudicated');
  assert.ok(verdict);
  assert.equal(verdict.payload.evidenceClass, 'direct', 'eyes on the kill is direct evidence');
  const node = actNodeFor(run.state, victim.id);
  assert.ok(node);
  assert.equal(node.evidenceClass, 'direct');
  assert.ok(!nodeWhy(node).includes('unwitnessed'), 'a witnessed kill is not mislabeled');
  run.sim.dispose();
});

test('the evidence class survives the save round-trip', () => {
  const run = boot();
  const victim = civilianVictim(run.sim);
  run.bus.emit('entity:killed', killPayload(run.state, victim));

  const ledger = run.sim.registry.get('provenanceLedger');
  const saved = ledger.serialize();
  const state2 = {
    meta: { seed: SEED }, simTime: 0, tick: 0,
    playerId: 'player', player: {}, entities: new Map(),
    world: { currentSectorId: SECTOR },
  };
  const ledger2 = Object.create(provenanceLedger);
  ledger2.state = state2;
  ledger2.deserialize(saved);
  const node = actNodeFor(state2, victim.id);
  assert.ok(node, 'the chain deserializes');
  assert.equal(node.evidenceClass, 'unwitnessed', 'the mark crosses the save boundary');
  run.sim.dispose();
});

// Unit harness — the ledger alone, events in any order.

function makeBus() {
  const handlers = new Map();
  const log = [];
  return {
    emitLog: log,
    on(evt, fn) {
      if (!handlers.has(evt)) handlers.set(evt, []);
      handlers.get(evt).push(fn);
    },
    off(evt, fn) {
      handlers.set(evt, (handlers.get(evt) || []).filter((h) => h !== fn));
    },
    emit(evt, payload) {
      log.push({ evt, payload });
      for (const fn of handlers.get(evt) || []) fn(payload);
      return true;
    },
  };
}

function makeLedgerState() {
  return {
    meta: { seed: SEED },
    simTime: 50,
    tick: 100,
    mode: 'flight',
    playerId: 'player',
    player: {},
    entities: new Map(),
    world: { currentSectorId: SECTOR },
  };
}

function killTruth(victimId, extra = {}) {
  return {
    outcome: 'unwitnessed', victimEntityId: victimId, factionId: 'faction_free',
    witnessed: false, witnessCount: 0, evidenceClass: 'unwitnessed', kind: null, tick: 100,
    ...extra,
  };
}

test('a verdict arriving after the act row still stamps it', () => {
  const state = makeLedgerState();
  const bus = makeBus();
  const ledger = Object.create(provenanceLedger);
  ledger.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  bus.emit('entity:killed', killPayload(state, { id: 42, pos: { x: 1, z: 1 }, factionId: 'faction_free' }));
  assert.equal(actNodeFor(state, 42).evidenceClass, null, 'no verdict yet — bare row');
  bus.emit('law:killedAdjudicated', killTruth(42));
  assert.equal(actNodeFor(state, 42).evidenceClass, 'unwitnessed', 'late truth retro-stamps');
  ledger.destroy();
});

test('a stale-tick verdict never blesses a stranger\'s corpse', () => {
  const state = makeLedgerState();
  const bus = makeBus();
  const ledger = Object.create(provenanceLedger);
  ledger.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  bus.emit('law:killedAdjudicated', killTruth(43, { tick: 999 }));
  bus.emit('entity:killed', killPayload(state, { id: 43, pos: { x: 1, z: 1 }, factionId: 'faction_free' }));
  assert.equal(actNodeFor(state, 43).evidenceClass, null,
    'entity ids recycle — a verdict from another tick is not this kill\'s');
  ledger.destroy();
});

test('wreck testimony upgrades the mark, and destroy removes both listeners', () => {
  const state = makeLedgerState();
  const bus = makeBus();
  const ledger = Object.create(provenanceLedger);
  ledger.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  bus.emit('entity:killed', killPayload(state, { id: 44, pos: { x: 1, z: 1 }, factionId: 'faction_free' }));
  bus.emit('law:killedAdjudicated', killTruth(44));
  assert.equal(actNodeFor(state, 44).evidenceClass, 'unwitnessed');
  // The wreck talks later — the provenance relay republishes the same victim as discovered.
  bus.emit('law:killedAdjudicated', killTruth(44, { outcome: 'discovered', evidenceClass: 'discovered', tick: 101 }));
  state.tick = 101;
  assert.equal(actNodeFor(state, 44).evidenceClass, 'discovered', 'late evidence upgrades the mark');
  assert.equal(actEvidenceLabel(actNodeFor(state, 44)), 'wreck testified');
  ledger.destroy();
  bus.emit('law:killedAdjudicated', killTruth(45, { tick: 101 }));
  bus.emit('entity:killed', killPayload(state, { id: 45, pos: { x: 1, z: 1 }, factionId: 'faction_free' }));
  assert.equal(actNodeFor(state, 45), null, 'no listener survives destroy');
});

// ── P4: late law verdicts attach to the right act ──────────────────────────────
//
// Cause identity, as found in the owners (not assumed):
//   * lawSecurity keys a kill charge by reportId `kill:<victimStableId>` where
//     victimStableIdOf is worldRecordId || stationId || `entity:N`
//     (lawSecurity.js victimStableIdOf, ~L8794; reportId ~L3381). The priced receipt
//     is stored in reportedIncidents under that reportId; incidentReceiptId hashes
//     (reportId, kind, victimStableId, causalTick) (~L3480). A replay republishes
//     the stored receipt instead of minting a second one (~L3386-3416).
//   * provenanceLedger keys the act row by the same stable victim id
//     (killVictimStableId, provenanceLedger.js ~L606) and caches the verdict by the
//     numeric victimEntityId, consume-once and tick-fresh (~L856-865).
//   * heat prices a reportId exactly once (player.heatReportsApplied, heat.js
//     ~L601); factions standing dedupes by victimStableId plus the durable
//     causeLoss row keyed by reportId (factions.js ~L517-538, L1334+).
// The P4 arms below feed observed / unobserved / defensive kills through the real
// law + ledger + heat + factions stack, reverse arrival and init order, save
// between act and verdict, and reuse a runtime slot for a second victim.

function bootP4({ reversed = false } = {}) {
  const systems = reversed
    ? [provenanceLedger, lawSecurity, heat, factions]
    : [lawSecurity, provenanceLedger, heat, factions];
  const sim = createSimulation({ seed: SEED, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR;
  if (!state.world.sectors) state.world.sectors = {};
  state.world.sectors[SECTOR] = { id: SECTOR, factionId: 'faction_scn', security: 0.9, tier: 0 };
  state.player.heat = 0;
  state.player.credits = 5000;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 250, z: 10 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  const emitted = [];
  bus.on('law:killedAdjudicated', (p) => emitted.push({ evt: 'law:killedAdjudicated', payload: p }));
  bus.on('law:reportIncidentReceipt', (p) => emitted.push({ evt: 'law:reportIncidentReceipt', payload: p }));
  bus.on('law:incidentReceipt', (p) => emitted.push({ evt: 'law:incidentReceipt', payload: p }));
  bus.on('law:response', (p) => emitted.push({ evt: 'law:response', payload: p }));
  return { sim, state, bus, player, emitted };
}

function stableVictim(run, recId, pos = { x: 80, z: 0 }) {
  return run.sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_free',
    pos: { x: pos.x, z: pos.z }, hull: 40, hullMax: 40, radius: 8,
    data: { shipClass: 'hauler', ai: { archetype: 'fleeing_trader' }, worldRecordId: recId },
  });
}

function lawfulEye(run, pos = { x: 140, z: 0 }) {
  return run.sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_scn',
    pos: { x: pos.x, z: pos.z }, hull: 80, hullMax: 80, radius: 8,
    data: { ai: { lawful: true } },
  });
}

function allRows(state, kind) {
  const out = [];
  for (const chain of (state.provenance && state.provenance.chains) || []) {
    for (const node of chain.nodes) if (node.k === kind) out.push({ chainId: chain.id, node, chain });
  }
  return out;
}

function actRows(state, targetId) {
  return allRows(state, 'act').filter((r) => String(r.node.targetId) === String(targetId));
}

function repsSnapshot(state) {
  const out = {};
  for (const [fid, rec] of Object.entries(state.factions || {})) out[fid] = rec.rep;
  return out;
}

function verdictsOf(run) {
  return run.emitted.filter((e) => e.evt === 'law:killedAdjudicated').map((e) => e.payload);
}

function receiptsOf(run) {
  return run.emitted.filter((e) => e.evt === 'law:reportIncidentReceipt').map((e) => e.payload);
}

function chargedReceipt(run) {
  const receipts = receiptsOf(run);
  assert.equal(receipts.length, 1, 'exactly one priced receipt on the first pass');
  return receipts[0];
}

test('P4-A observed unlawful kill charges once and replays move no heat, standing or bounty', () => {
  const run = bootP4();
  const victim = stableVictim(run, 'rec_victim_a');
  const eye = lawfulEye(run);
  const p = killPayload(run.state, victim);
  run.bus.emit('entity:killed', p);

  const verdict = verdictsOf(run).at(-1);
  assert.equal(verdict.outcome, 'charged');
  assert.equal(verdict.evidenceClass, 'direct');
  assert.equal(verdict.witnessed, true);
  assert.equal(verdict.witnessCount, 1);
  assert.deepEqual(verdict.witnessStableIds, [`entity:${eye.id}`], 'the one lawful eye is the witness');
  assert.equal(verdict.kind, 'unlawful_kill');
  assert.equal(verdict.reportId, 'kill:rec_victim_a');
  assert.equal(verdict.victimStableId, 'rec_victim_a');

  const receipt = chargedReceipt(run);
  assert.equal(receipt.reportId, 'kill:rec_victim_a');
  assert.equal(receipt.kind, 'unlawful_kill');
  assert.equal(receipt.evidenceClass, 'direct');
  assert.equal(receipt.witnessCount, 1);
  assert.equal(receipt.validatedCrime, true);

  const heatAfter = run.state.player.heat;
  assert.ok(heatAfter > 0, `the validated receipt prices heat (heat=${heatAfter})`);
  const repsAfter = repsSnapshot(run.state);
  assert.equal(repsAfter.faction_free, 14, 'charged standing loss landed once');
  assert.deepEqual(run.state.factions.faction_free.causeLosses,
    [{ causeId: 'kill:rec_victim_a', applied: -25, settled: false }]);
  const bountyAfter = run.state.player.bounty ?? 0;
  assert.equal(bountyAfter, 0);

  // Replay the same verdict twice over: the act again, the verdict payload alone,
  // then the act a third time. Publication may repeat; pricing must not.
  run.bus.emit('entity:killed', p);
  run.bus.emit('law:killedAdjudicated', verdict);
  run.bus.emit('entity:killed', p);
  const allReceipts = receiptsOf(run);
  assert.equal(new Set(allReceipts.map((r) => r.incidentReceiptId)).size, 1,
    `one distinct incident across replays: ${allReceipts.map((r) => r.incidentReceiptId).join(',')}`);
  assert.equal(run.state.player.heat, heatAfter, 'no extra heat on replay');
  assert.deepEqual(repsSnapshot(run.state), repsAfter, 'no extra standing on replay');
  assert.equal(run.state.player.bounty ?? 0, bountyAfter, 'no extra bounty on replay');
  assert.equal(run.state.factions.faction_free.causeLosses.length, 1, 'still one durable cause loss');

  const acts = actRows(run.state, 'rec_victim_a');
  assert.equal(acts.length, 1);
  assert.equal(acts[0].node.evidenceClass, 'direct');
  const incidents = allRows(run.state, 'incident');
  assert.equal(incidents.length, 1, 'one incident node for the one charge');
  assert.equal(incidents[0].node.incidentId, receipt.incidentReceiptId);
  assert.equal(incidents[0].node.cause, 'unlawful_kill');
  assert.equal(incidents[0].chainId, acts[0].chainId,
    'the charge lands on the act chain (act -> incident), so the footprint reads one cause');
  run.sim.dispose();
});

test('P4-B unobserved kill stays a pending case, not a charge, with no fabricated witness', () => {
  const run = bootP4();
  const victim = stableVictim(run, 'rec_unseen');
  run.bus.emit('entity:killed', killPayload(run.state, victim));

  const verdict = verdictsOf(run).at(-1);
  assert.equal(verdict.outcome, 'unwitnessed');
  assert.equal(verdict.evidenceClass, 'unwitnessed');
  assert.equal(verdict.witnessed, false);
  assert.equal(verdict.witnessCount, 0);
  assert.deepEqual(verdict.witnessStableIds, [], 'no eye is invented to fill the list');
  assert.equal(verdict.kind, null, 'no charge kind on an unproven act');
  assert.equal(verdict.reportId, null, 'the verdict itself files no report');

  const noCharge = run.emitted.find((e) => e.evt === 'law:response'
    && e.payload.action === 'kill_unwitnessed');
  assert.ok(noCharge, 'the law records the no-charge outcome');
  assert.equal(noCharge.payload.outcome, 'no_charge');
  assert.equal(receiptsOf(run).length, 0, 'no priced receipt without eyes');
  assert.equal(run.state.player.heat, 0);
  assert.equal(run.state.player.bounty ?? 0, 0);
  assert.equal(run.state.lawSecurity.reportedIncidents?.['kill:rec_unseen'], undefined,
    'nothing is stored as charged');

  const pending = run.state.lawSecurity.unreportedKills['rec_unseen'];
  assert.ok(pending, 'the act is kept as a distinct pending case');
  assert.equal(pending.kind, 'unlawful_kill', 'the pending case remembers what it would charge');
  assert.equal(pending.reportId, 'kill:rec_unseen', 'under the same reportId a witnessed filing would mint');
  assert.equal(pending.victimEntityId, victim.id);
  assert.equal(run.state.player.heat, 0, 'pending is not priced');

  assert.equal(run.state.factions.faction_free.rep, 39, 'victim standing untouched by an unseen kill');
  assert.equal((run.state.factions.faction_free.causeLosses || []).length, 0);

  const acts = actRows(run.state, 'rec_unseen');
  assert.equal(acts.length, 1);
  assert.equal(acts[0].node.evidenceClass, 'unwitnessed');
  assert.equal(allRows(run.state, 'incident').length, 0, 'no incident node without a charge');
  run.sim.dispose();
});

test('P4-C lawful defensive kill is cleared with no charge, witnessed or not', () => {
  const seen = bootP4();
  const v1 = stableVictim(seen, 'rec_def_seen');
  lawfulEye(seen);
  seen.bus.emit('entity:killed',
    killPayload(seen.state, v1, { targetHostileToPlayer: true }));
  const vSeen = verdictsOf(seen).at(-1);
  assert.equal(vSeen.outcome, 'lawful');
  assert.equal(vSeen.evidenceClass, 'direct');
  assert.equal(vSeen.witnessed, true);
  assert.equal(vSeen.witnessCount, 1);
  assert.equal(vSeen.kind, null, 'a clear carries no charge kind');
  assert.equal(vSeen.reportId, null);
  const cleared = seen.emitted.find((e) => e.evt === 'law:response'
    && e.payload.action === 'kill_adjudicated');
  assert.ok(cleared, 'the law clears the shooter on the record');
  assert.equal(cleared.payload.outcome, 'lawful');
  assert.equal(receiptsOf(seen).length, 0, 'legal force signs no crime receipt');
  assert.equal(seen.state.player.heat, 0);
  assert.deepEqual(seen.state.lawSecurity.unreportedKills, {}, 'a seen clear leaves no pending case');
  assert.equal(seen.state.factions.faction_free.rep, 39);
  assert.equal(actRows(seen.state, 'rec_def_seen')[0].node.evidenceClass, 'direct');
  assert.equal(allRows(seen.state, 'incident').length, 0);
  seen.sim.dispose();

  const unseen = bootP4();
  const v2 = stableVictim(unseen, 'rec_def_unseen');
  unseen.bus.emit('entity:killed',
    killPayload(unseen.state, v2, { targetHostileToPlayer: true }));
  const vUnseen = verdictsOf(unseen).at(-1);
  assert.equal(vUnseen.outcome, 'unwitnessed', 'actual: an unseen defensive kill reads unwitnessed, not lawful');
  assert.equal(vUnseen.evidenceClass, 'unwitnessed');
  assert.equal(vUnseen.kind, null);
  assert.equal(unseen.emitted.filter((e) => e.evt === 'law:response'
    && e.payload.action === 'kill_adjudicated').length, 0,
    'no clear is recorded where nobody saw the act');
  assert.equal(receiptsOf(unseen).length, 0);
  assert.equal(unseen.state.player.heat, 0);
  assert.deepEqual(unseen.state.lawSecurity.unreportedKills, {},
    'an unseen defensive kill that was declared hostile leaves no pending murder case');
  assert.equal(actRows(unseen.state, 'rec_def_unseen')[0].node.evidenceClass, 'unwitnessed');
  unseen.sim.dispose();
});

test('P4-D reversed system init order reaches the same end state as the normal order', () => {
  function chargedSnapshot(reversed) {
    const run = bootP4({ reversed });
    const victim = stableVictim(run, 'rec_victim_a');
    lawfulEye(run);
    run.bus.emit('entity:killed', killPayload(run.state, victim));
    const verdict = verdictsOf(run).at(-1);
    const receipt = chargedReceipt(run);
    const snap = {
      verdict: {
        outcome: verdict.outcome, evidenceClass: verdict.evidenceClass,
        witnessed: verdict.witnessed, witnessCount: verdict.witnessCount,
        witnessStableIds: verdict.witnessStableIds, kind: verdict.kind,
        reportId: verdict.reportId, victimStableId: verdict.victimStableId,
      },
      receipt: {
        incidentReceiptId: receipt.incidentReceiptId, reportId: receipt.reportId,
        kind: receipt.kind, evidenceClass: receipt.evidenceClass,
        witnessCount: receipt.witnessCount, victimStableId: receipt.victimStableId,
      },
      heat: run.state.player.heat,
      bounty: run.state.player.bounty ?? 0,
      reps: repsSnapshot(run.state),
      acts: actRows(run.state, 'rec_victim_a')
        .map((r) => ({ targetId: r.node.targetId, evidenceClass: r.node.evidenceClass, tick: r.node.tick })),
      incidents: allRows(run.state, 'incident')
        .map((r) => ({ incidentId: r.node.incidentId, cause: r.node.cause, targetId: r.node.targetId })),
    };
    run.sim.dispose();
    return snap;
  }
  const normal = chargedSnapshot(false);
  const reversed = chargedSnapshot(true);
  assert.deepEqual(reversed, normal,
    'verdict-before-act (ledger init first) and act-before-verdict end at the same facts');
});

function initUnitLedger() {
  const state = makeLedgerState();
  const bus = makeBus();
  const ledger = Object.create(provenanceLedger);
  ledger.init({ state, bus, helpers: {}, registry: { get() { return null; } } });
  return { state, bus, ledger };
}

function chargedTruth(victimId, extra = {}) {
  return killTruth(victimId, {
    outcome: 'charged', witnessed: true, witnessCount: 1,
    witnessStableIds: ['entity:9'], evidenceClass: 'direct',
    kind: 'unlawful_kill', reportId: `kill:entity:${victimId}`,
    victimStableId: `entity:${victimId}`, tick: 100, ...extra,
  });
}

test('P4-D verdict arriving before the act row stamps it once (same tick)', () => {
  const { state, bus, ledger } = initUnitLedger();
  bus.emit('law:killedAdjudicated', chargedTruth(42));
  bus.emit('entity:killed', killPayload(state, { id: 42, pos: { x: 1, z: 1 }, factionId: 'faction_free' }));
  const acts = actRows(state, 'entity:42');
  assert.equal(acts.length, 1);
  assert.equal(acts[0].node.evidenceClass, 'direct', 'the cached verdict is consumed by its own tick\u2019s act');
  ledger.destroy();
});

test('P4-D an incident receipt before the act row joins the act chain', () => {
  const { state, bus, ledger } = initUnitLedger();
  // The production shape (P4): lawSecurity._recordReceipt stamps targetId
  // with the stable victim id, as emitted inside the charged-kill cascade.
  // This entity-less unit fixture resolves the bare 'entity:42' form.
  bus.emit('law:incidentReceipt', {
    incidentId: 'law:kill:x1', cause: 'unlawful_kill', outcome: 'kill_validated',
    attackerId: 'player', targetId: 'entity:42', stationId: null, text: 'KILL ADJUDICATED',
  });
  bus.emit('law:killedAdjudicated', chargedTruth(42));
  bus.emit('entity:killed', killPayload(state, { id: 42, pos: { x: 1, z: 1 }, factionId: 'faction_free' }));
  const acts = actRows(state, 'entity:42');
  assert.equal(acts.length, 1);
  assert.equal(acts[0].node.evidenceClass, 'direct');
  const incidents = allRows(state, 'incident');
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].chainId, acts[0].chainId,
    'receipt-first arrival still attaches the charge to the act it prices');
  ledger.destroy();
});

test('P4-D control: a receipt carrying the stable victim id joins the act chain', () => {
  const { state, bus, ledger } = initUnitLedger();
  bus.emit('law:incidentReceipt', {
    incidentId: 'law:kill:x1', cause: 'unlawful_kill', outcome: 'kill_validated',
    attackerId: 'player', targetId: 'entity:42', stationId: null, text: 'KILL ADJUDICATED',
  });
  bus.emit('law:killedAdjudicated', chargedTruth(42));
  bus.emit('entity:killed', killPayload(state, { id: 42, pos: { x: 1, z: 1 }, factionId: 'faction_free' }));
  const acts = actRows(state, 'entity:42');
  const incidents = allRows(state, 'incident');
  assert.equal(acts.length, 1);
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].chainId, acts[0].chainId,
    'the consumer joins act -> incident when the receipt names the stable victim');
  ledger.destroy();
});

test('P4-E act saved before its verdict is stamped after reload, exactly once', () => {
  const first = initUnitLedger();
  first.bus.emit('entity:killed',
    killPayload(first.state, { id: 42, pos: { x: 1, z: 1 }, factionId: 'faction_free' }));
  const before = actRows(first.state, 'entity:42');
  assert.equal(before.length, 1);
  assert.equal(before[0].node.evidenceClass, null, 'no verdict yet — bare row before the save');
  const saved = JSON.parse(JSON.stringify(first.ledger.serialize()));
  first.ledger.destroy();

  const state2 = makeLedgerState();
  const bus2 = makeBus();
  const ledger2 = Object.create(provenanceLedger);
  ledger2.init({ state: state2, bus: bus2, helpers: {}, registry: { get() { return null; } } });
  ledger2.deserialize(saved);
  const restored = actRows(state2, 'entity:42');
  assert.equal(restored.length, 1, 'the bare act row crosses the save boundary');
  assert.equal(restored[0].node.evidenceClass, null);

  bus2.emit('law:killedAdjudicated', chargedTruth(42));
  const stamped = actRows(state2, 'entity:42');
  assert.equal(stamped.length, 1, 'the late verdict lands on the restored row, not a new act');
  assert.equal(stamped[0].node.evidenceClass, 'direct');
  assert.equal(stamped[0].chainId, restored[0].chainId, 'same cause identity after reload');

  bus2.emit('entity:killed',
    killPayload(state2, { id: 42, pos: { x: 1, z: 1 }, factionId: 'faction_free' }));
  assert.equal(actRows(state2, 'entity:42').length, 1, 'replaying the act after reload adds no second row');
  assert.equal(actRows(state2, 'entity:42')[0].node.evidenceClass, 'direct');
  ledger2.destroy();
});

test('P4-E charged kill survives a segment save/reload with one charge on the same cause', () => {
  const run = bootP4();
  const victim = stableVictim(run, 'rec_victim_a');
  lawfulEye(run);
  run.bus.emit('entity:killed', killPayload(run.state, victim));
  const receipt = chargedReceipt(run);
  const heatAfter = run.state.player.heat;
  const repsAfter = repsSnapshot(run.state);

  const lawSnap = JSON.parse(JSON.stringify(run.sim.registry.get('lawSecurity').serialize()));
  assert.ok(lawSnap.reportedIncidents?.['kill:rec_victim_a'], 'the priced receipt is in the save slice');
  const provSnap = JSON.parse(JSON.stringify(run.sim.registry.get('provenanceLedger').serialize()));
  const playerSnap = JSON.parse(JSON.stringify({
    heat: run.state.player.heat, bounty: run.state.player.bounty ?? 0,
    credits: run.state.player.credits,
    heatIncidentsApplied: run.state.player.heatIncidentsApplied,
    heatReportsApplied: run.state.player.heatReportsApplied,
  }));
  const factionsSnap = JSON.parse(JSON.stringify(run.state.factions));
  run.sim.dispose();

  const run2 = bootP4();
  run2.sim.registry.get('lawSecurity').deserialize(lawSnap);
  run2.sim.registry.get('provenanceLedger').deserialize(provSnap);
  Object.assign(run2.state.player, playerSnap);
  run2.state.factions = factionsSnap;
  const victim2 = stableVictim(run2, 'rec_victim_a');
  lawfulEye(run2);
  run2.bus.emit('entity:killed', killPayload(run2.state, victim2));

  const verdict2 = verdictsOf(run2).at(-1);
  assert.equal(verdict2.outcome, 'charged', 'the restored receipt republishes as the historical fact');
  assert.equal(verdict2.reportId, 'kill:rec_victim_a');
  const receipts2 = receiptsOf(run2);
  assert.equal(receipts2.length, 1);
  assert.equal(receipts2[0].incidentReceiptId, receipt.incidentReceiptId,
    'same cause identity (reportId + causalTick hash) after reload');
  assert.equal(run2.state.player.heat, heatAfter, 'heat is not repriced after reload');
  assert.deepEqual(repsSnapshot(run2.state), repsAfter, 'standing is not re-taken after reload');
  assert.equal(run2.state.player.bounty ?? 0, 0);
  assert.equal(Object.keys(run2.state.lawSecurity.reportedIncidents).length, 1);

  const acts = actRows(run2.state, 'rec_victim_a');
  assert.equal(acts.length, 1, 'the restored act row is not duplicated by the replay');
  assert.equal(acts[0].node.evidenceClass, 'direct');
  const incidents = allRows(run2.state, 'incident');
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].chainId, acts[0].chainId,
    'after reload the charge still sits on the act chain it prices');
  run2.sim.dispose();
});

test('P4-F a second victim on a recycled slot with its own stable id charges separately', () => {
  const run = bootP4();
  lawfulEye(run);
  const v1 = stableVictim(run, 'rec_victim_1');
  run.bus.emit('entity:killed', killPayload(run.state, v1));
  const receipt1 = chargedReceipt(run);
  const heat1 = run.state.player.heat;
  assert.ok(heat1 > 0);
  const act1Before = actRows(run.state, 'rec_victim_1')
    .map((r) => ({ chainId: r.chainId, targetId: r.node.targetId, evidenceClass: r.node.evidenceClass, tick: r.node.tick }));

  // Recycle v1's runtime slot: a distinct hull, a distinct stable identity, the same id.
  const v2 = stableVictim(run, 'rec_victim_2', { x: 85, z: 0 });
  const slot = v1.id;
  run.state.entities.delete(v2.id);
  v2.id = slot;
  run.state.entities.set(slot, v2);
  run.bus.emit('entity:killed', killPayload(run.state, v2));

  const verdicts = verdictsOf(run);
  assert.equal(verdicts.length, 2);
  assert.equal(verdicts[1].victimStableId, 'rec_victim_2');
  assert.equal(verdicts[1].reportId, 'kill:rec_victim_2');
  const receipts = receiptsOf(run);
  assert.equal(receipts.length, 2);
  assert.equal(receipts[0].incidentReceiptId, receipt1.incidentReceiptId, 'the first charge is unchanged');
  assert.notEqual(receipts[1].incidentReceiptId, receipts[0].incidentReceiptId);
  assert.equal(receipts[1].reportId, 'kill:rec_victim_2');
  assert.equal(run.state.player.heat - heat1, heat1, 'the second murder prices the same heat again');
  assert.ok(run.state.factions.faction_free.rep < 14, 'the second charge takes standing again');

  const act1After = actRows(run.state, 'rec_victim_1')
    .map((r) => ({ chainId: r.chainId, targetId: r.node.targetId, evidenceClass: r.node.evidenceClass, tick: r.node.tick }));
  assert.deepEqual(act1After, act1Before, 'slot reuse does not rewrite the first incident\u2019s evidence');
  const acts2 = actRows(run.state, 'rec_victim_2');
  assert.equal(acts2.length, 1);
  assert.equal(acts2[0].node.evidenceClass, 'direct');
  assert.notEqual(acts2[0].chainId, act1Before[0].chainId, 'separate causes, separate chains');
  run.sim.dispose();
});
