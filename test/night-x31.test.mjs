// X31 — Swarm kill bursts: individual + brood kills through swarmChain/swarmSupply on the
// LIVE bus route (combat's entity:killed payload shape, swarmBrood's swarm:broodKills shape,
// mining/physics' pickup:collected shape), concurrent bursts, interrupted pickups, expiry
// boundaries, and run/save reset seams. Every expected value is hand-derived from the base
// lines cited inline; no expectation is copied from observed output.
//
// Live route traced at base 6bcb89e:
//   individual kills: combat emits entity:killed (src/systems/combat.js:1017;
//     payload carries pos/type/presentation but NOT data.runCohort, so each consumer's
//     entities.get + runOwnsReward gate is load-bearing) -> swarmChain._onKilled
//     (swarmChain.js:282) and swarmSupply._onKilled (swarmSupply.js:176), each with its own
//     INF-034 death ledger (rewardEligibility.js:59) because packet boots run either alone.
//   brood kills: swarmBrood.flushKills emits one swarm:broodKills per cause batch with
//     count zeroed unless phase active + flight mode (swarmBrood.js:4201-4214)
//     -> swarmChain._onBroodKills (swarmChain.js:370) and swarmSupply._onBroodKills
//     (swarmSupply.js:191).
//   supply heal: pickup:collected (physics.js:2472 / mining scoop) -> swarmSupply._onCollected
//     stamps acceptedAmount/rejectedAmount before any gate (swarmSupply.js:305-306); cells
//     expire via core's despawnAt sweep (coreSystem.js:425 `simTime >= despawnAt`, receipt
//     queued at coreSystem.js:915) which removes the id from supply._live.
//   resets: run:ended/run:started (runSession.js:571/508), newGame() via fresh-boot census
//     (runReset.js:39-50 from newGameBoot.js:284). An active-phase load settles first:
//     saveSystem._emitRestoreStarted emits run:endRequested{aborted} BEFORE
//     save:restoring (saveSystem.js:3165-3176), runSession sync-commits run:ended, so
//     chain publishes its best exactly once there and chain/supply reset there.
//     An unsettled transition-victory load emits no settle (it arrives via
//     run:transitioned only and is excluded at saveSystem.js:3167-3168; boss-circuit
//     victory instead arrives via run:endRequested{outcome:'victory'}
//     (survivalRun.js:921) -> run:ended (runSession.js:565-571) and resets there), so
//     save:restoring (runSession._onSaveLifecycle runSession.js:1731-1735 installs the
//     inactive adventure run there) is the clearing path — chain and supply reset
//     silently there (the X31 stale-state fix). Supply ALSO keeps save:loaded: its
//     ungated _onSpawned claim (swarmSupply.js:290) can claim a cell rematerialized
//     by restore chunks between the emits, which only the loaded reset clears (pinned
//     dirty-between-emits in the victory leg). Chain needs no loaded sub: the inactive
//     run installed at restoring gates _onKilled/_onBroodKills, so nothing live-shaped
//     can dirty its latch between the emits.
//
// Duplicate-work audit (NO_CHANGE, proven in the parent report): per-kill entities.get /
// runOwnsReward / ledger.claim in each consumer, the _live prune scan in _advanceSupply
// (swarmSupply.js:221-224, covers the queued entity:destroyed window and missed receipts),
// and the shared liveSwarmRun gate (already tick-cached, runState.js:331-357) are all
// load-bearing; removing any changes observable behaviour or breaks standalone boots.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { mulberry32 } from '../src/core/rng.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmChain, swarmChainFireRateScale } from '../src/systems/swarmChain.js';
import { swarmSupply, SWARM_REPAIR_KIND } from '../src/systems/swarmSupply.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';

const DT = 1 / 60;

/** Base interval at hull fraction 0.5: t=(0.5-0.3)/(0.85-0.3)=4/11; round(5+4/11*9)=round(8.27)=8 (swarmSupply.js:66-73). */
const INTERVAL_AT_HALF = 8;
/** Base heal at hullMax 200: max(1, round(200*0.22)) = 44 (swarmSupply.js:76-80). */
const REPAIR_AT_200 = 44;

function boot({ seed = 4242, hull = 100, hullMax = 200 } = {}) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: { ...spec.pos } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      bus.emit('entity:spawned', { id, type: entity.type, entity });
      return entity;
    },
  };
  const player = {
    id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship',
    hull, hullMax,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.mode = 'flight';
  state.simTime = 0;

  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  swarmChain.init(ctx);
  swarmSupply.init(ctx);
  // Real begin route: runSession.begin commits and emits run:started (runSession.js:508).
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed, arenaId: 'helios_core' });
  state.run.phase = 'active';
  state.run.wave = 1;
  noteSwarmPilotAction(state);
  return { state, bus, emitted, player, helpers };
}

function teardown() {
  swarmChain.destroy();
  swarmSupply.destroy();
}

let bodyN = 0;
/** One cohort kill on the combat producer's payload shape (combat.js:1017). */
function kill(h, { cause = 'kinetic', killerId = null, pos = { x: 10, z: 10 }, vel = { x: 0, z: 0 }, victim = null } = {}) {
  const v = victim || {
    id: h.state.nextEntityId++, alive: true, type: 'ship',
    pos: { ...pos }, vel: { ...vel },
    data: { runCohort: SURVIVAL_COHORT_TAG, tag: bodyN++ },
  };
  if (!victim) {
    h.state.entities.set(v.id, v);
    h.state.entityList.push(v);
  }
  h.bus.emit('entity:killed', {
    id: v.id, killerId: killerId ?? h.state.playerId, type: 'ship',
    pos: { ...v.pos }, presentation: { cause },
  });
  return v;
}

/** One brood receipt on the swarmBrood producer's shape (swarmBrood.js:4209-4214). */
function brood(h, { count, cause = 'kinetic', pos = { x: 50, z: 50 }, removedCount = count } = {}) {
  const payload = {
    count, removedCount, environmentalCount: removedCount - count,
    cause, pos: { ...pos }, credits: 0, score: 0, wave: h.state.run.wave,
  };
  h.bus.emit('swarm:broodKills', payload);
  return payload;
}

/** Scoop on the collector producer's shape; returns the (possibly stamped) payload. */
function scoop(h, cell, { collectorId = null } = {}) {
  const payload = {
    pickupId: cell.id, collectorId: collectorId ?? h.state.playerId,
    kind: cell.data.kind, amount: cell.data.amount, pos: { ...cell.pos },
  };
  h.bus.emit('pickup:collected', payload);
  return payload;
}

function cells(h) {
  return h.state.entityList.filter(
    (e) => e.alive !== false && e.type === 'pickup' && e.data && e.data.kind === SWARM_REPAIR_KIND,
  );
}

function named(h, event) {
  return h.emitted.filter((e) => e.event === event);
}

function chainAwards(h) {
  return named(h, 'run:awardRequested').filter((e) => e.payload.reason === 'chain');
}

/** Hand-derived drop velocity oracle from swarmSupply.js:240-252 (local mulberry32, no state.rng). */
function expectedDropVel(seed, index, vel = null) {
  const rng = mulberry32((((seed >>> 0) ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0) || 1);
  const angle = rng() * Math.PI * 2;
  const eject = 12 + rng() * 14;
  return {
    x: (vel ? vel.x * 0.25 : 0) + Math.cos(angle) * eject,
    z: (vel ? vel.z * 0.25 : 0) + Math.sin(angle) * eject,
  };
}

test('concurrent same-tick kills: exact chain steps, awards, supply tally and emit order', () => {
  const h = boot({ hull: 100 });
  h.emitted.length = 0;
  h.state.simTime = 1;
  // Canonical presentation causes -> style families (killCausality.js:44-51,120-122):
  // kinetic->direct, terrain_collision->terrain, explosive->explosive.
  // Hand steps (swarmChain.js:303-314): first=1; varied +2; same +1:
  //   kinetic(direct) 1 -> 1; terrain 2 -> 3; direct 2 -> 5; direct 1 -> 6;
  //   explosive 2 -> 8; explosive 1 -> 9; terrain 2 -> 11; direct 2 -> 13.
  const causes = ['kinetic', 'terrain_collision', 'kinetic', 'kinetic', 'explosive', 'explosive', 'terrain_collision', 'kinetic'];
  const families = ['direct', 'terrain', 'direct', 'direct', 'explosive', 'explosive', 'terrain', 'direct'];
  const steps = [1, 2, 2, 1, 2, 1, 2, 2];
  const chains = [1, 3, 5, 6, 8, 9, 11, 13];
  causes.forEach((cause, i) => {
    const last = i === causes.length - 1;
    kill(h, {
      cause,
      pos: last ? { x: 80, z: 80 } : { x: 10, z: 10 },
      vel: last ? { x: 4, z: 2 } : { x: 0, z: 0 },
    });
    if (i === 6) {
      // 7 kills at interval 8 (swarmSupply.js:214-218): tally 7, no drop yet.
      assert.equal(swarmSupply.killsSinceDrop(), 7);
      assert.equal(cells(h).length, 0);
    }
  });
  assert.equal(swarmChain.chainState().chain, 13);
  assert.equal(swarmSupply.killsSinceDrop(), 0, 'tally 8 % interval 8 (swarmSupply.js:217)');
  const dropped = cells(h);
  assert.equal(dropped.length, 1, 'exactly one earned cell on the 8th kill (swarmSupply.js:216-218)');
  assert.equal(dropped[0].data.swarmDropIndex, 0);
  assert.equal(dropped[0].data.despawnAt, 1 + 16, 'drop clock starts at drop simTime (swarmSupply.js:266)');
  assert.deepEqual(dropped[0].vel, expectedDropVel(4242, 0, { x: 4, z: 2 }));

  // Exact emitted sequence: chain speaks before supply on each kill (init order
  // chain<supply, listeners run in subscription order per kill). Award precedes the
  // chain receipt (swarmChain.js:318 before :334); the variety lesson follows it
  // (:335,353-354); the drop trio is supplyDropped/toast/audio (swarmSupply.js:272,279,280).
  const relevant = h.emitted.filter((e) => [
    'run:awardRequested', 'swarm:chain', 'swarm:chainLesson', 'swarm:supplyDropped', 'audio:cue', 'toast',
  ].includes(e.event)).filter((e) => e.event !== 'run:awardRequested' || e.payload.reason === 'chain');
  const compact = relevant.map((e) => {
    if (e.event === 'run:awardRequested') return `award:${e.payload.score}`;
    if (e.event === 'swarm:chain') return `chain:${e.payload.chain}/${e.payload.step}/${e.payload.cause}`;
    if (e.event === 'swarm:chainLesson') return `lesson:${e.payload.cause}/${e.payload.chain}`;
    if (e.event === 'swarm:supplyDropped') return `dropped:${e.payload.id}`;
    if (e.event === 'audio:cue') return `cue:${e.payload.id}`;
    return `toast:${e.payload.text}`;
  });
  assert.deepEqual(compact, [
    'award:1', 'chain:1/1/direct',
    'award:3', 'chain:3/2/terrain', 'lesson:terrain/3', 'toast:Different kill — the chain climbs faster.',
    'award:5', 'chain:5/2/direct',
    'award:6', 'chain:6/1/direct',
    'award:8', 'chain:8/2/explosive',
    'award:9', 'chain:9/1/explosive',
    'award:11', 'chain:11/2/terrain',
    'award:13', 'chain:13/2/direct',
    `dropped:${dropped[0].id}`, 'toast:Repair cell on the field', 'cue:sfx_vent_chime',
  ]);
  assert.deepEqual(
    named(h, 'swarm:chain').map((e) => [e.payload.chain, e.payload.step, e.payload.cause]),
    chains.map((c, i) => [c, steps[i], families[i]]),
  );

  // Milestone 10 crossed at kill 7 (chain 11) is QUEUED, spoken once by update (swarmChain.js:321-328,209).
  assert.equal(named(h, 'toast').filter((e) => e.payload.text === 'CHAIN 10').length, 0);
  swarmChain.update(DT, h.state);
  const milestoneToasts = named(h, 'toast').filter((e) => e.payload.text === 'CHAIN 10');
  assert.equal(milestoneToasts.length, 1);
  assert.deepEqual(milestoneToasts[0].payload, { text: 'CHAIN 10', kind: 'good', ttl: 1.8, audio: false, channel: 'receipt' });
  teardown();
});

test('duplicate observation of one body pays once per owner; a new body under the reused id pays again', () => {
  const h = boot({ hull: 100 });
  const v = kill(h, {});
  assert.equal(swarmChain.chainState().chain, 1);
  assert.equal(swarmSupply.killsSinceDrop(), 1);
  // Second terminal observation of the SAME body object (producer double-route, INF-034):
  // each owner's ledger claims it (swarmChain.js:296, swarmSupply.js:186; rewardEligibility.js:69-79).
  kill(h, { victim: v });
  assert.equal(swarmChain.chainState().chain, 1, 'no second step for the same body');
  assert.equal(swarmSupply.killsSinceDrop(), 1, 'no second tally for the same body');
  assert.equal(chainAwards(h).length, 1);
  // A NEW body object under the same entity id is a new life (swarmChain.js:293-295).
  const reborn = {
    id: v.id, alive: true, type: 'ship', pos: { x: 12, z: 12 }, vel: { x: 0, z: 0 },
    data: { runCohort: SURVIVAL_COHORT_TAG, tag: bodyN++ },
  };
  h.state.entities.set(v.id, reborn);
  h.state.entityList.push(reborn);
  kill(h, { victim: reborn });
  assert.equal(swarmChain.chainState().chain, 2, 'the new body pays independently');
  assert.equal(swarmSupply.killsSinceDrop(), 2);
  assert.equal(chainAwards(h).length, 2);
  teardown();
});

test('brood batch routes like individual kills for chain/supply totals, with batch emit shape', () => {
  // Route A — one brood receipt, count 10, same cause (swarmChain.js:378-386 per-body steps
  // with _lastKillAt stamped per body; swarmSupply.js:199 single tally advance):
  // chain 1,2,...,10; ONE award at final chain (swarmChain.js:390-392); ONE chain receipt (:401).
  // Supply: tally 10, interval 8 -> earned 1, since 2 (swarmSupply.js:215-218), drop idx0 at payload pos.
  const a = boot({ hull: 100 });
  a.state.simTime = 2;
  brood(a, { count: 10, cause: 'kinetic', pos: { x: 50, z: 50 } });
  assert.equal(swarmChain.chainState().chain, 10);
  assert.deepEqual(chainAwards(a).map((e) => e.payload.score), [10]);
  assert.deepEqual(named(a, 'swarm:chain').map((e) => e.payload), [
    { chain: 10, best: 10, cause: 'kinetic', step: 1, at: 2, wave: 1 },
  ]);
  assert.equal(swarmSupply.killsSinceDrop(), 2);
  const aCells = cells(a);
  assert.equal(aCells.length, 1);
  assert.deepEqual(aCells[0].pos, { x: 50, z: 50 });
  assert.deepEqual(aCells[0].vel, expectedDropVel(4242, 0, null));
  teardown();

  // Route B — 10 individual same-cause kills at the same pos/vel: same chain total (10),
  // same supply drop count/vel/since, but per-kill emits (awards 1..10, chain receipts x10).
  const b = boot({ hull: 100 });
  b.state.simTime = 2;
  for (let i = 0; i < 10; i++) kill(b, { pos: { x: 50, z: 50 }, vel: { x: 0, z: 0 } });
  assert.equal(swarmChain.chainState().chain, 10);
  assert.deepEqual(chainAwards(b).map((e) => e.payload.score), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(named(b, 'swarm:chain').length, 10);
  assert.equal(swarmSupply.killsSinceDrop(), 2);
  const bCells = cells(b);
  assert.equal(bCells.length, 1);
  assert.deepEqual(bCells[0].pos, { x: 50, z: 50 });
  assert.deepEqual(bCells[0].vel, aCells[0].vel, 'victim vel 0*0.25 equals the brood null-victim branch (swarmSupply.js:248-251)');
  teardown();

  // Varied opener into a brood batch: terrain kill (chain1,lastCause terrain), then brood
  // cause kinetic differs -> +2,+1,+1 = 5 (swarmChain.js:381-382); one batch award of 5 (:390).
  const c = boot({ hull: 100 });
  kill(c, { cause: 'terrain_collision' });
  brood(c, { count: 3, cause: 'kinetic' });
  assert.equal(swarmChain.chainState().chain, 5);
  assert.deepEqual(chainAwards(c).map((e) => e.payload.score), [1, 5]);
  assert.equal(swarmSupply.killsSinceDrop(), 4, '1 individual + 3 brood toward interval 8, no drop yet');

  // Zero-count receipt is the producer's !canPay shape (swarmBrood.js:4210): both owners ignore it.
  brood(c, { count: 0, cause: 'kinetic', removedCount: 3 });
  assert.equal(swarmChain.chainState().chain, 5);
  assert.equal(swarmSupply.killsSinceDrop(), 4);
  teardown();
});

test('interrupted pickups: foreign claim, dead claimant, and destroyed-before-scoop never double-credit', () => {
  const h = boot({ hull: 100 });
  for (let i = 0; i < INTERVAL_AT_HALF; i++) kill(h, {});
  const cell1 = cells(h)[0];
  assert.ok(cell1);

  // (a) Foreign collector: supply stamps rejection FIRST (swarmSupply.js:305-306) before the
  // collector gate (:309) — payload reads 0/1, hull untouched, cell stays claimable.
  const foreign = scoop(h, cell1, { collectorId: 9999 });
  assert.equal(foreign.acceptedAmount, 0);
  assert.equal(foreign.rejectedAmount, 1);
  assert.equal(h.player.hull, 100);
  assert.equal(named(h, 'swarm:supplyCollected').length, 0);
  const paid = scoop(h, cell1);
  assert.equal(paid.acceptedAmount, 1);
  assert.equal(paid.rejectedAmount, 0);
  assert.equal(h.player.hull, 100 + REPAIR_AT_200);
  assert.deepEqual(named(h, 'swarm:supplyCollected').map((e) => e.payload), [
    { id: cell1.id, wave: 1, restored: REPAIR_AT_200, hull: 144, hullMax: 200 },
  ]);

  // (b) Claimant dies mid-flight: dead-player scoop stamps 0/1 (stamp precedes the alive
  // gate :311), heals nothing, and does NOT spend the cell; after revive it heals exactly once.
  h.player.hull = 100;
  for (let i = 0; i < INTERVAL_AT_HALF; i++) kill(h, {});
  const cell2 = cells(h).find((e) => e.id !== cell1.id);
  assert.ok(cell2, 'second cell within the per-round budget of 2 (swarmSupply.js:226)');
  h.player.alive = false;
  const deadTry = scoop(h, cell2);
  assert.equal(deadTry.acceptedAmount, 0);
  assert.equal(deadTry.rejectedAmount, 1);
  assert.equal(h.player.hull, 100);
  assert.equal(named(h, 'swarm:supplyCollected').length, 1);
  h.player.alive = true;
  scoop(h, cell2);
  assert.equal(h.player.hull, 144);
  assert.equal(named(h, 'swarm:supplyCollected').length, 2);
  // Third receipt: _live already deleted (:320) so supply returns unstamped at :303 —
  // no second heal and no second supplyCollected from this owner.
  const again = scoop(h, cell2);
  assert.equal(h.player.hull, 144);
  assert.equal(named(h, 'swarm:supplyCollected').length, 2);
  assert.equal('acceptedAmount' in again, false);

  // (c) Claim dies before the scoop: the sweep's entity:destroyed receipt removes the id
  // from _live (swarmSupply.js:341-345); a late scoop heals nothing. Chain state is sane
  // and untouched by every pickup receipt above.
  h.player.hull = 100;
  h.state.run.wave = 2;
  for (let i = 0; i < INTERVAL_AT_HALF; i++) kill(h, {});
  const cell3 = cells(h).find((e) => e.id !== cell1.id && e.id !== cell2.id);
  assert.ok(cell3);
  const chainBefore = swarmChain.chainState().chain;
  h.bus.emit('entity:destroyed', { id: cell3.id, type: 'pickup', pos: { ...cell3.pos } });
  scoop(h, cell3);
  assert.equal(h.player.hull, 100);
  assert.equal(named(h, 'swarm:supplyCollected').length, 2);
  assert.equal(swarmChain.chainState().chain, chainBefore);
  teardown();
});

test('chain expiry boundary: lapse at elapsed>=window in update, continue at elapsed<=window on a kill', () => {
  // Base asymmetry, hand-derived: update lapses when remaining<=0 i.e. elapsed>=4
  // (swarmChain.js:230-231), while a kill continues when elapsed<=4 (swarmChain.js:303).
  const h = boot({ hull: 100 });
  h.state.simTime = 10;
  kill(h, {});
  assert.equal(swarmChain.chainState().chain, 1);
  h.state.simTime = 12.5;
  swarmChain.update(DT, h.state);
  assert.equal(named(h, 'audio:cue').filter((e) => e.payload.id === 'swarm.chainWarn').length, 0,
    'remaining 1.5 > warn window 1 (swarmChain.js:233)');
  h.state.simTime = 13;
  swarmChain.update(DT, h.state);
  const warns = named(h, 'audio:cue').filter((e) => e.payload.id === 'swarm.chainWarn');
  assert.equal(warns.length, 1, 'remaining exactly 1 warns once (swarmChain.js:49,233-235)');
  assert.deepEqual(warns[0].payload, { id: 'swarm.chainWarn', gain: 0.45 });
  swarmChain.update(DT, h.state);
  assert.equal(named(h, 'audio:cue').filter((e) => e.payload.id === 'swarm.chainWarn').length, 1, 'warn latch (:234)');
  h.state.simTime = 14;
  swarmChain.update(DT, h.state);
  assert.equal(swarmChain.chainState().chain, 0, 'elapsed exactly 4 lapses in update (:231)');
  assert.deepEqual(named(h, 'swarm:chainBroken').map((e) => e.payload), [
    { chain: 1, best: 1, reason: 'lapsed' },
  ]);
  teardown();

  // Same instant, kill FIRST (no update between): elapsed exactly 4 continues the chain.
  const k = boot({ hull: 100 });
  k.state.simTime = 10;
  kill(k, {});
  k.state.simTime = 14;
  kill(k, {});
  assert.equal(swarmChain.chainState().chain, 2, 'elapsed exactly 4 continues on the kill path (:303)');
  assert.equal(named(k, 'swarm:chainBroken').length, 0);
  k.state.simTime = 18;
  swarmChain.update(DT, k.state);
  assert.equal(swarmChain.chainState().chain, 0);
  assert.deepEqual(named(k, 'swarm:chainBroken').map((e) => e.payload), [
    { chain: 2, best: 2, reason: 'lapsed' },
  ]);
  teardown();
});

test('supply cell expiry boundary: despawnAt is drop+16, the sweep receipt at >=despawnAt ends the claim', () => {
  // Pre-boundary scoop heals: supply itself never reads despawnAt; its clock truth is _live
  // membership, ended by core's sweep receipt (coreSystem.js:425 `>=`, :915 queued emit;
  // swarmSupply.js:341-345 removes the id).
  const a = boot({ hull: 100 });
  a.state.simTime = 20;
  for (let i = 0; i < INTERVAL_AT_HALF; i++) kill(a, {});
  const cellA = cells(a)[0];
  assert.equal(cellA.data.despawnAt, 36, '20 + SWARM_REPAIR_TTL_S 16 (swarmSupply.js:47,266)');
  a.state.simTime = 35.999;
  scoop(a, cellA);
  assert.equal(a.player.hull, 144);
  teardown();

  // At the boundary tick the sweep has retired the cell: destroyed receipt first, scoop after.
  const b = boot({ hull: 100 });
  b.state.simTime = 20;
  for (let i = 0; i < INTERVAL_AT_HALF; i++) kill(b, {});
  const cellB = cells(b)[0];
  assert.equal(cellB.data.despawnAt, 36);
  b.state.simTime = 36;
  b.bus.emit('entity:destroyed', { id: cellB.id, type: 'pickup', pos: { ...cellB.pos } });
  const late = scoop(b, cellB);
  assert.equal(b.player.hull, 100, 'expired cell heals nothing');
  assert.equal(named(b, 'swarm:supplyCollected').length, 0);
  assert.equal('acceptedAmount' in late, false, 'ownership left to the generic pipeline (:303 early return)');
  teardown();
});

test('new run reset via real run:ended/run:started emits: no combo, tally, or best leaks into run 2', () => {
  const h = boot({ hull: 100, seed: 4242 });
  for (let i = 0; i < 11; i++) kill(h, {});
  assert.equal(swarmChain.chainState().chain, 11);
  assert.equal(swarmChain.chainState().best, 11);
  assert.equal(swarmSupply.killsSinceDrop(), 3, '11 kills: one drop at 8, tally 3 (swarmSupply.js:217)');
  const cell = cells(h)[0];
  scoop(h, cell);
  assert.equal(h.player.hull, 144);

  // Real owner route: runSession.end commits and emits run:ended (runSession.js:297,571).
  h.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'night-x31', tick: 0 });
  assert.deepEqual(named(h, 'swarm:chainBest').map((e) => e.payload), [{ best: 11 }],
    'best published once on the way out (swarmChain.js:405-410)');
  assert.equal(swarmChain.chainState().chain, 0);
  assert.equal(swarmChain.chainState().best, 0);
  assert.equal(swarmSupply.killsSinceDrop(), 0);

  // Run 2 envelope (fresh seed), started through the real reset emit both owners subscribe.
  h.state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 777 });
  h.state.run.phase = 'active';
  h.state.run.wave = 1;
  h.bus.emit('run:started', {});
  assert.equal(named(h, 'swarm:chainBest').length, 1, 'no second/stale best at run 2 start');
  h.player.hull = 100;
  const awardsBefore = chainAwards(h).length;
  kill(h, {});
  assert.equal(swarmChain.chainState().chain, 1, 'first run-2 kill starts a fresh chain, not a continuation');
  assert.equal(chainAwards(h)[awardsBefore].payload.score, 1);
  for (let i = 0; i < INTERVAL_AT_HALF - 1; i++) kill(h, {});
  const run2Cells = cells(h).filter((e) => e.data.swarmDropIndex === 0 && e.id !== cell.id);
  assert.equal(run2Cells.length, 1, 'run-2 cell only after a full interval-8 tally, not at 5 (3 stale + 5)');
  assert.deepEqual(run2Cells[0].vel, expectedDropVel(777, 0, { x: 0, z: 0 }),
    'dropIndex restarts at 0 under the run-2 seed (swarmSupply.js:239-242)');
  teardown();
});

test('save lifecycle reset (X31 fix): active-phase load settles via run:ended (best exactly once), then save:restoring/save:loaded clear silently', () => {
  // Live settle leg (_emitRestoreStarted, saveSystem.js:3165-3176): an active-phase
  // load emits run:endRequested{aborted} BEFORE save:restoring, runSession.end
  // sync-commits run:ended (runSession.js:556-579), swarmChain._onRunEnded publishes
  // the best exactly once then resets, and swarmSupply resets on run:ended too. The
  // save:restoring subs (and supply's save:loaded sub) then reset silently — no
  // second publish. Bare save:* emits bypassing the settle leg (the old shape)
  // proved nothing about the live route and hid the false "a load-discarded run
  // publishes no best" claim.
  const h = boot({ hull: 100, seed: 4242 });
  for (let i = 0; i < 60; i++) kill(h, {});
  assert.equal(swarmChain.chainState().chain, 60);
  assert.equal(swarmChain.chainState().best, 60);
  assert.equal(swarmChain.chainState().overdrive, true);
  assert.equal(swarmChainFireRateScale(), 3, 'overdrive opens at chain 60');
  assert.equal(swarmSupply.killsSinceDrop(), 4, '60 kills at interval 8: tally 60 % 8 = 4 (swarmSupply.js:219-222)');
  assert.equal(named(h, 'swarm:overdrive').length, 1);
  assert.equal(named(h, 'swarm:chainBest').length, 0);

  // The real _emitRestoreStarted order/payload for an active-phase load.
  h.bus.emit('run:endRequested', { outcome: 'aborted', reason: 'load_during_run', tick: 0 });
  assert.deepEqual(named(h, 'swarm:chainBest').map((e) => e.payload), [{ best: 60 }],
    'best published exactly once on the settle leg, before save:restoring');
  assert.equal(swarmChain.chainState().chain, 0, 'reset on run:ended, before save:restoring');
  assert.equal(swarmChain.chainState().best, 0);
  assert.equal(swarmChain.chainState().overdrive, false);
  assert.equal(swarmChainFireRateScale(), 1);
  assert.equal(swarmSupply.killsSinceDrop(), 0);

  h.bus.emit('save:restoring', {});
  assert.equal(named(h, 'swarm:chainBest').length, 1, 'silent restoring reset publishes no second best');
  assert.equal(swarmChain.chainState().chain, 0);
  assert.equal(swarmChain.chainState().best, 0);
  assert.equal(swarmChain.chainState().overdrive, false);
  assert.equal(swarmChainFireRateScale(), 1);
  assert.equal(swarmSupply.killsSinceDrop(), 0);

  h.bus.emit('save:loaded', {});
  // The run owner's own seam fired too: the live swarm run is gone (runSession.js:1734).
  assert.equal(h.state.run.kind, 'adventure');
  assert.equal(h.state.run.phase, 'inactive');
  assert.equal(swarmChain.chainState().chain, 0);
  assert.equal(named(h, 'swarm:chainBest').length, 1, 'loaded reset publishes no second best');

  swarmChain.update(DT, h.state);
  assert.equal(named(h, 'swarm:chainBroken').length, 0, 'no stale run_over break after the reset');

  // Next run through the real begin route: run:started must NOT publish a stale/second best.
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: 999, arenaId: 'helios_core' });
  assert.equal(named(h, 'swarm:chainBest').length, 1, 'no stale best 60 reaches run 2');
  h.state.run.phase = 'active';
  h.state.run.wave = 1;
  kill(h, {});
  assert.equal(swarmChain.chainState().chain, 1);
  teardown();
});

test('save lifecycle reset (X31 fix): unsettled transition-victory load clears silently at save:restoring; supply save:loaded pins the dirty-between-emits claim', () => {
  // An unsettled transition-victory arrives via run:transitioned only
  // (runSession.transition runSession.js:521-544; edges active->cleanup->victory
  // runState.js:60-69) and _emitRestoreStarted's settle excludes it
  // (saveSystem.js:3167-3168), so no run:endRequested/run:ended ever fires on this
  // load: _onRunEnded never publishes and never resets. (Not all victory:
  // boss-circuit victory arrives via run:endRequested{outcome:'victory'}
  // (survivalRun.js:921) -> run:ended (runSession.js:565-571), which resets
  // chain/supply there.) Construction: boot() hand-sets phase='active' bypassing
  // the loadout ladder, so the closest live-shaped victory is the real
  // run:transitionRequested route from that active phase — not a direct phase
  // assignment, which would skip run:transitioned entirely.
  // Mutant map (each deletion kills a distinct assert below):
  //   * both save subs deleted (restoring+loaded, both owners): the
  //     post-restoring asserts fail — best 60 / overdrive true / tally 4 survive
  //     the restoring emit, leaking the stale latch/tally into the loaded run.
  //   * restoring-only deleted (loaded kept, either owner): the same
  //     post-restoring asserts fail for that owner — this leg emits
  //     save:restoring before any loaded, so a loaded-only owner still holds its
  //     stale best/overdrive (chain) or tally (supply) at those asserts.
  //   * supply loaded-only deleted: the dirty-between-emits leg below fails —
  //     the cell claimed between restoring and loaded keeps its _live claim, so
  //     the post-loaded adventure scoop is stamp-rejected (0/1) instead of
  //     unstamped.
  //   * chain loaded-only: no mutant — chain ships NO save:loaded sub
  //     (swarmChain.js:182ff): restoring installs the inactive adventure run
  //     (runSession.js:1731-1735) gating _onKilled/_onBroodKills, so nothing
  //     live-shaped can dirty the latch between the emits to pin against.
  const h = boot({ hull: 100, seed: 4242 });
  for (let i = 0; i < 60; i++) kill(h, {});
  assert.equal(swarmChain.chainState().chain, 60);
  assert.equal(swarmChain.chainState().best, 60);
  assert.equal(swarmChain.chainState().overdrive, true);
  assert.equal(swarmChainFireRateScale(), 3);
  assert.equal(swarmSupply.killsSinceDrop(), 4, '60 kills at interval 8: tally 4 (swarmSupply.js:219-222)');

  h.bus.emit('run:transitionRequested', { expectedPhase: 'active', nextPhase: 'cleanup', reason: 'night-x31', tick: 0 });
  assert.equal(h.state.run.phase, 'cleanup');
  h.bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'victory', reason: 'night-x31', tick: 0 });
  assert.equal(h.state.run.phase, 'victory');
  // Entering victory publishes/resets nothing: the latch is still live...
  assert.equal(swarmChain.chainState().best, 60);
  assert.equal(swarmChainFireRateScale(), 3);
  assert.equal(swarmSupply.killsSinceDrop(), 4);
  assert.equal(named(h, 'swarm:chainBest').length, 0);

  // ...and the settle leg excludes victory, so no settle fires before save:restoring.
  h.bus.emit('save:restoring', {});
  assert.equal(named(h, 'swarm:chainBest').length, 0, 'silent clear: an unsettled transition-victory load publishes no best');
  assert.equal(swarmChain.chainState().chain, 0);
  assert.equal(swarmChain.chainState().best, 0);
  assert.equal(swarmChain.chainState().overdrive, false);
  assert.equal(swarmChainFireRateScale(), 1, 'ungated fire-rate read drops with the latch');
  assert.equal(swarmSupply.killsSinceDrop(), 0);
  // runSession's own save seam replaced the envelope (runSession.js:1731-1735).
  assert.equal(h.state.run.kind, 'adventure');
  assert.equal(h.state.run.phase, 'inactive');

  // Dirty-between-emits pin for supply's save:loaded sub: restore chunks
  // rematerialize entities between save:restoring and save:loaded, and supply's
  // _onSpawned claim is ungated (swarmSupply.js:290-298) — the fixture's
  // helpers.spawnEntity fires the same entity:spawned emit the production spawn
  // path fires, in the _drop pickup shape (kind/amount/swarmRepair/swarmDropIndex,
  // swarmSupply.js:262-272). The claim is observable before loaded without
  // consuming the cell: a scoop now stamps 0/1 from the _live claim
  // (swarmSupply.js:308-311) then stops at the inactive-run gate (:312-313),
  // leaving _live intact. Only save:loaded clears it; chain, already zeroed at
  // restoring and gated off by the inactive run, needs no loaded clear.
  const stranded = h.helpers.spawnEntity({
    type: 'pickup', pos: { x: 60, z: 60 },
    data: { kind: SWARM_REPAIR_KIND, amount: 1, swarmRepair: true, swarmDropIndex: 77 },
  });
  const probe = scoop(h, stranded);
  assert.equal(probe.acceptedAmount, 0, 'claimed between emits: scoop stamp-rejects from the _live claim (swarmSupply.js:310)');
  assert.equal(probe.rejectedAmount, 1);
  assert.equal(h.player.hull, 100, 'inactive adventure run heals nothing (swarmSupply.js:312-313), claim unconsumed');

  h.bus.emit('save:loaded', {});
  assert.equal(h.state.run.kind, 'adventure');
  assert.equal(h.state.run.phase, 'inactive');
  assert.equal(swarmChain.chainState().chain, 0);
  assert.equal(swarmChain.chainState().best, 0, 'chain stays zeroed with no loaded sub to rely on: restoring already cleared it');
  assert.equal(swarmChainFireRateScale(), 1);
  assert.equal(swarmSupply.killsSinceDrop(), 0);
  assert.equal(named(h, 'swarm:chainBest').length, 0, 'loaded clear publishes no best');
  const adventureScoop = scoop(h, stranded);
  assert.equal('acceptedAmount' in adventureScoop, false,
    'loaded cleared the between-emits claim: adventure scoop is unstamped, not stamp-rejected (swarmSupply.js:308 early return)');
  assert.equal(h.player.hull, 100);
  assert.equal(named(h, 'swarm:supplyCollected').length, 0);
  teardown();
});

test('live-cap prune is load-bearing: a silently retired cell frees its slot on the next earned kill', () => {
  // The _live prune (swarmSupply.js:221-224) is NOT dead work: entity:destroyed is queued
  // (coreSystem.js:915) and a retirement receipt can be missed entirely (comment :219-220).
  // Removing the prune would keep _live.size at the cap and suppress the drop below.
  const h = boot({ hull: 100 });
  for (let i = 0; i < INTERVAL_AT_HALF; i++) kill(h, {});
  const cellA = cells(h)[0];
  assert.ok(cellA);
  const fakes = [90, 91].map((index) => h.helpers.spawnEntity({
    type: 'pickup', pos: { x: 60, z: 60 },
    data: { kind: SWARM_REPAIR_KIND, amount: 1, swarmDropIndex: index },
  }));
  assert.equal(cells(h).length, 3, 'spawn-claimed cells fill _live to SWARM_REPAIR_MAX_LIVE=3 (swarmSupply.js:49,285-294)');

  h.state.run.wave = 2;
  for (let i = 0; i < INTERVAL_AT_HALF; i++) kill(h, {});
  assert.equal(cells(h).length, 3, 'cap reached: earned drop suppressed (swarmSupply.js:227)');
  assert.equal(swarmSupply.killsSinceDrop(), 0, 'the earned tally is still consumed (:217)');

  // Sweep-style removal WITHOUT the destroyed receipt ever arriving.
  for (const gone of [cellA, ...fakes]) {
    h.state.entities.delete(gone.id);
    const at = h.state.entityList.indexOf(gone);
    if (at >= 0) h.state.entityList.splice(at, 1);
  }
  assert.equal(cells(h).length, 0);

  h.state.run.wave = 3;
  for (let i = 0; i < INTERVAL_AT_HALF; i++) kill(h, {});
  const fresh = cells(h);
  assert.equal(fresh.length, 1, 'prune freed the stale ids and the earned cell dropped');
  assert.equal(fresh[0].data.swarmDropIndex, 1, 'fake claims never consumed a drop index (:239)');
  teardown();
});

test('RNG: kills/brood/drops draw zero from state.rng, and a repeated burst is byte-identical', () => {
  // Neither owner draws state.rng: chain has no rng call; supply seeds a local mulberry32
  // per drop from run.seed+dropIndex (swarmSupply.js:240-242). Counting wrapper proves it.
  const runScenario = () => {
    const h = boot({ hull: 40, seed: 4242 });
    let draws = 0;
    const original = h.state.rng;
    h.state.rng = (...args) => { draws += 1; return original(...args); };
    h.emitted.length = 0;
    h.state.simTime = 5;
    brood(h, { count: 10, cause: 'kinetic', pos: { x: 50, z: 50 } });
    // hull 40/200 = 0.2 <= HURT_AT -> interval 5 (swarmSupply.js:68): tally 10 earns 2,
    // per-round budget 2 (swarmSupply.js:51,226), live cap 3 not binding.
    const dropped = cells(h);
    assert.equal(dropped.length, 2);
    assert.equal(dropped[0].data.swarmDropIndex, 0);
    assert.equal(dropped[1].data.swarmDropIndex, 1);
    assert.equal(dropped[0].data.despawnAt, 21, '5 + 16 (swarmSupply.js:266)');
    assert.deepEqual(dropped[0].vel, expectedDropVel(4242, 0, null));
    assert.deepEqual(dropped[1].vel, expectedDropVel(4242, 1, null));
    scoop(h, dropped[0]);
    const events = h.emitted
      .filter((e) => ['run:awardRequested', 'swarm:chain', 'swarm:supplyDropped', 'swarm:supplyCollected'].includes(e.event))
      .map((e) => [e.event, e.payload]);
    const result = { draws, hull: h.player.hull, events };
    teardown();
    return result;
  };
  const first = runScenario();
  assert.equal(first.draws, 0, 'no state.rng draws across brood kills, drops and scoop');
  assert.equal(first.hull, 40 + REPAIR_AT_200);
  const second = runScenario();
  assert.deepEqual(second, first, 'identical seed + identical burst = identical emits, vels and hull');
});
