import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { missions } from '../src/systems/missions.js';
import { economy } from '../src/systems/economy.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { SECTORS } from '../src/data/sectors.js';
import { settleContractClauses } from '../src/data/contractClauses.js';
import { abandonSlotHtml } from '../src/ui/screens/missionLog.js';

function flight(t) {
  const sim = createSimulation({ seed: 22500, systems: [missions, economy, combat, tetherGameplay],
    helpers: { combatPhysics: { createAttachment: () => 1, cutAttachment: () => true } } });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const owner = registry.get('missions');
  const station = SECTORS.find(s => s.id === 'sector_helios_prime').stations.find(s => s.id === 'station_helios');
  state.mode = 'flight';
  state.player.credits = 20000;
  state.world.currentSectorId = 'sector_helios_prime';
  state.world.activeSector = { stations: [{ stationId: station.id, pos: { x: 80, z: 40 } }] };
  state.player.insurance.lastStationId = station.id;
  state.onboarding = { active: false, finished: true };
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { x: 1500, z: 100 } }));
  state.playerId = player.id;
  const offer = owner._rollOffer('tow_recovery', { ...station, sectorId: state.world.currentSectorId },
    () => 0.25, 0, 0, { attachConditions: false });
  Object.assign(offer, { destStationId: station.id, destSectorId: state.world.currentSectorId, collateral_cr: 0 });
  state.missions.boards[station.id] = { slots: [offer] };
  assert.equal(owner.acceptMission(offer.id), true);
  const job = state.missions.active.find(m => m.type === 'tow_recovery');
  owner._ensureMissionTargets(job);
  const body = state.entities.get(job.targetEntityIds[0]);
  assert.equal(body.data.physicalRole, 'slag_core');
  owner.trackMission(job.id);
  const lines = [];
  bus.on('comms:popup', p => { if (p.id === 'tow_retry') lines.push(p.text); });
  const hook = () => {
    state.simTime += 2;
    ++state.tick;
    Object.assign(player.pos, { x: body.pos.x - 48, z: body.pos.z });
    state.input = { tetherMode: 'nearest', aimWorld: { ...body.pos }, aimAngle: 0, aimIntentActive: true,
      pointerScreen: { x: 0, y: 0, active: true }, actions: { tetherFire: true, tetherCut: false, reelDelta: 0, massline: null } };
    registry.get('tetherGameplay').update(1 / 60, state);
    state.input.actions.tetherFire = false;
    assert.equal(job.params.latchedTargetId, body.id);
    return registry.get('tetherGameplay')._active.attachmentId;
  };
  const drop = () => {
    const id = hook();
    assert.equal(registry.get('combat').kernel.attachments.breakAttachment(id, 'physics_break', player.id).ok, true);
    assert.equal(job.params.towRetry.phase, 'retryable');
  };
  return { sim, state, owner, job, body, player, bus, registry, lines, hook, drop };
}

// H5 helpers (w2b-mission-settle idiom): a plain board offer + board-membership probe,
// reused by the capacity/abandonment arms below without duplicating w2b's M2 arms.
const plainOffer = (id) => ({
  id, type: 'cargo_delivery', stationId: 'station_helios', factionId: 'faction_mts',
  params: { cmdtyId: 'cmdty_salvage_electronics', qty: 1 }, reward_cr: 700, collateral_cr: 0, riskTier: 1,
  destStationId: 'station_beltout', destSectorId: 'sector_ceres_belt', distance: 1200,
  title: 'Plain haul ' + id, source: 'careerContract', preloadedCargo: true,
});
const boardHas = (state, offerId) => Object.values(state.missions.boards)
  .flatMap((board) => board.slots || []).some((offer) => offer.id === offerId);

test('broken tow holds position for 120 seconds and returns the same body, first retry free, later charge capped', t => {
  const { state, owner, job, body, bus, lines, drop } = flight(t);
  const quoted = job.reward_cr;
  const origin = { x: body.pos.x, z: body.pos.z };
  body.pos.x += 900;
  drop();
  assert.equal(job.reward_cr, quoted);
  assert.match(lines[0], /Line lost.*120 s.*Try again/);
  state.simTime += 119;
  owner.update(1 / 60, state);
  assert.equal(body.pos.x, origin.x + 900);
  state.simTime += 1;
  owner.update(1 / 60, state);
  assert.equal(body.pos.x, origin.x);
  assert.equal(body.pos.z, origin.z);
  assert.deepEqual(job.targetEntityIds, [body.id]);
  bus.emit('ui:trackMission', { missionId: job.id });
  assert.equal(job.params.towRetry.phase, 'running');
  drop();
  drop();
  const payout = Math.floor(quoted * 0.9);
  assert.equal(job.reward_cr, payout);
  const before = state.player.credits;
  bus.emit('ui:trackMission', { missionId: job.id });
  const dock = { x: 80, z: 40 };
  Object.assign(body.pos, dock);
  bus.emit('massline:throw', { payloadId: body.id, aimTargetId: null });
  assert.equal(job.status, 'completed');
  assert.equal(state.player.credits, before + settleContractClauses(job).rewardCr, 'clause bonuses apply to the discounted ticket');
});

test('berth recovery and Leave tow keep the ticket, Abandon still cancels permanently', t => {
  const { state, job, bus, registry, player, lines } = flight(t);
  const value = job.reward_cr;
  registry.get('combat').kill(player, 9);
  bus.emit('player:recoveryRequested', { source: 'after_action' });
  assert.ok(player.alive);
  assert.equal(job.status, 'active');
  assert.equal(job.params.retryState, undefined, 'the tow arm owns this ticket; the generic arm must not double-rest it');
  assert.match(lines[0], /Ship lost/);
  assert.equal(job.reward_cr, value);
  bus.emit('ui:trackMission', { missionId: job.id });
  assert.match(abandonSlotHtml(job, job.title), /Leave tow.*Abandon/);
  bus.emit('ui:abandonMission', { missionId: job.id, keepTow: true });
  assert.equal(job.params.towRetry.phase, 'retryable');
  assert.equal(job.reward_cr, Math.floor(value * 0.9));
  assert.doesNotMatch(abandonSlotHtml(job, job.title), /Leave tow/);
  bus.emit('ui:abandonMission', { missionId: job.id });
  assert.equal(state.missions.active.includes(job), false);
  assert.equal(job.status, 'failed');
});

// H5-A: the authored 120 s fallback boundary on contract state only. returnAt is stamped
// at drop time (missionObjectiveOps _offerTowRetry: now + 120) and _returnDroppedTow
// fires when simTime >= returnAt: just under, the ticket is recoverable and unsettled;
// at the boundary the body comes back but the ticket stays retryable — not resumed,
// not settled — until the pilot tracks it again.
test('H5-A: just under 120 s the ticket is recoverable and unsettled; at 120 s the fallback returns the body once and leaves it retryable', t => {
  const { state, owner, job, body, bus, lines, drop } = flight(t);
  const terminal = [];
  bus.on('mission:failed', (p) => terminal.push(['failed', p.missionId]));
  bus.on('mission:expired', (p) => terminal.push(['expired', p.missionId]));
  const origin = { x: body.pos.x, z: body.pos.z };
  body.pos.x += 900;
  drop();
  const returnAt = job.params.towRetry.returnAt;
  assert.equal(returnAt - state.simTime, 120, 'returnAt is stamped exactly 120 s past the break');
  assert.equal(job.status, 'active');
  assert.equal(job.params.towRetry.phase, 'retryable');
  assert.equal(job.deadline_s, null, 'the deadline rests while retryable');
  assert.equal(state.ui.trackedMissionId, job.id);

  state.simTime = returnAt - 1;
  owner.update(1 / 60, state);
  assert.equal(body.pos.x, origin.x + 900, 'fallback has not fired just under the boundary');
  assert.equal(job.params.towRetry.returnAt, returnAt);
  assert.equal(job.status, 'active', 'recoverable, not settled');
  assert.equal(state.missions.receipts.length, 0);
  assert.deepEqual(terminal, []);

  state.simTime = returnAt;
  owner.update(1 / 60, state);
  assert.equal(body.pos.x, origin.x, 'fallback fires at exactly returnAt (>= boundary)');
  assert.equal(body.pos.z, origin.z);
  assert.equal(job.params.towRetry.returnAt, null, 'the return clock is spent');
  assert.equal(job.params.towRetry.phase, 'retryable', 'still recoverable: fallback does not resume the attempt');
  assert.equal(job.deadline_s, null, 'still resting until tracked again');
  assert.equal(job.status, 'active', 'fallback does not settle the ticket');
  assert.deepEqual(job.targetEntityIds, [body.id]);
  assert.equal(state.missions.receipts.length, 0);
  assert.deepEqual(terminal, []);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /brought your tow back to pickup/);

  owner.update(1 / 60, state);
  assert.equal(body.pos.x, origin.x, 'a second tick at the boundary does not re-fire the fallback');
  assert.equal(lines.length, 2, 'no second fallback popup');
  assert.equal(state.missions.receipts.length, 0);
});

// H5-B (recovery arm): after the fallback, tracking resumes the same ticket and it
// settles on its own terms — one miss is free, so the full quoted reward pays.
test('H5-B recovery: after the fallback the resumed ticket completes on its own first-miss terms', t => {
  const { state, job, body, bus, drop, owner } = flight(t);
  const quoted = job.reward_cr;
  body.pos.x += 900;
  drop();
  state.simTime = job.params.towRetry.returnAt;
  owner.update(1 / 60, state);
  bus.emit('ui:trackMission', { missionId: job.id });
  assert.equal(job.params.towRetry.phase, 'running', 'tracking resumes the rested attempt');
  assert.equal(job.reward_cr, quoted, 'first miss carries no discount');
  const before = state.player.credits;
  Object.assign(body.pos, { x: 80, z: 40 });
  bus.emit('massline:throw', { payloadId: body.id, aimTargetId: null });
  assert.equal(job.status, 'completed');
  assert.equal(state.player.credits, before + settleContractClauses(job).rewardCr);
  assert.equal(state.missions.receipts.filter((r) => r.missionId === job.id).length, 1);
  assert.equal(state.missions.receipts.find((r) => r.missionId === job.id).outcome, 'completed');
});

// H5-B (abandonment arm): the same break + fallback prefix, settled by explicit
// abandonment instead. The old ticket fails plainly once (no mutation successor for
// 'abandoned'), its body is swept once, and the boarded replacement is left intact
// to take the vacated slot as the chosen (tracked) mission.
test('H5-B abandonment: explicit abandon after fallback fails the old ticket once and leaves the boarded replacement intact in the vacated slot', t => {
  const { state, owner, job, body, bus, drop } = flight(t);
  body.pos.x += 900;
  drop();
  state.simTime = job.params.towRetry.returnAt;
  owner.update(1 / 60, state);
  bus.emit('ui:trackMission', { missionId: job.id });
  bus.emit('mission:offered', plainOffer('offer_h5_abandon_repl'));

  bus.emit('ui:abandonMission', { missionId: job.id });
  assert.equal(job.status, 'failed');
  assert.equal(state.missions.active.includes(job), false);
  assert.equal(body.alive, false, 'the old marker body is swept on settlement');
  assert.deepEqual(job.targetEntityIds, []);
  const receipts = state.missions.receipts.filter((r) => r.missionId === job.id);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].outcome, 'failed');
  assert.equal(receipts[0].reason, 'abandoned');
  assert.equal(state.missions.active.some((m) => m.mutatedFromMissionId === job.id), false,
    'abandonment mints no mutation successor');

  assert.equal(owner.acceptMission('offer_h5_abandon_repl'), true, 'the vacated slot takes the kept replacement');
  const replacement = state.missions.active.find((m) => m.sourceOfferId === 'offer_h5_abandon_repl');
  assert.ok(replacement);
  owner.trackMission(replacement.id);
  const credits = state.player.credits;
  owner.update(1 / 60, state);
  owner.update(1 / 60, state);
  assert.equal(state.missions.active.includes(replacement), true, 'replacement intact after extra ticks');
  assert.equal(state.ui.trackedMissionId, replacement.id, 'chosen mission unchanged');
  assert.equal(state.missions.receipts.filter((r) => r.missionId === job.id).length, 1, 'no double release of the old ticket');
  assert.equal(body.alive, false);
  assert.equal(state.player.credits, credits);
});

// H5-C: max-active replacement. At capacity the tow break and its 120 s fallback
// neither free nor lose the slot — the ticket rests retryable in its slot and the
// boarded replacement stays refused but kept. When the resumed ticket then expires
// on its restored deadline, _expireMissionBody's mutation successor is preserved
// in the vacated slot (retiringMissionId path), the old body is released once, and
// the chosen successor stays tracked and intact.
test('H5-C: at max active capacity the tow fallback neither frees nor loses the slot; expiry after resume preserves the successor in the vacated slot', t => {
  const { state, owner, job, body, bus, drop } = flight(t);
  const expired = [];
  bus.on('mission:expired', (p) => expired.push(p.missionId));
  state.missions.config.maxActive = 2;
  bus.emit('mission:offered', plainOffer('offer_h5_filler'));
  assert.equal(owner.acceptMission('offer_h5_filler'), true);
  bus.emit('mission:offered', plainOffer('offer_h5_repl'));
  assert.equal(owner.acceptMission('offer_h5_repl'), false, 'replacement refused at capacity');
  assert.equal(boardHas(state, 'offer_h5_repl'), true, 'refused replacement stays boarded');
  job.deadline_s = state.simTime + 5; // short rested deadline: remaining is read at the break

  body.pos.x += 900;
  drop();
  const trackedBeforeFallback = state.ui.trackedMissionId;
  state.simTime = job.params.towRetry.returnAt - 1;
  owner.update(1 / 60, state);
  assert.equal(owner.acceptMission('offer_h5_repl'), false, 'still refused just under the fallback');
  state.simTime = job.params.towRetry.returnAt;
  owner.update(1 / 60, state);
  assert.equal(job.status, 'active', 'fallback leaves the ticket resting in its slot');
  assert.equal(job.params.towRetry.phase, 'retryable');
  assert.equal(state.missions.active.length, 2, 'capacity unchanged by the fallback');
  assert.equal(state.ui.trackedMissionId, trackedBeforeFallback, 'chosen mission untouched by the fallback');
  assert.equal(owner.acceptMission('offer_h5_repl'), false, 'fallback frees no slot for the replacement');
  assert.equal(boardHas(state, 'offer_h5_repl'), true);

  bus.emit('ui:trackMission', { missionId: job.id });
  assert.equal(job.deadline_s, state.simTime + job.params.towRetry.remaining, 'resume restores the rested deadline');
  state.simTime = job.deadline_s;
  owner.update(1 / 60, state);
  assert.equal(job.status, 'expired');
  assert.deepEqual(expired, [job.id], 'old ticket expires exactly once');
  const successor = state.missions.active.find((m) => m.mutatedFromMissionId === job.id);
  assert.ok(successor, 'restitution successor preserved in the vacated slot at capacity');
  assert.equal(successor.mutationTag, 'restitution');
  assert.equal(state.missions.active.length, 2, 'log refills to maxActive, never over');
  assert.equal(body.alive, false, 'old marker body released on settlement');
  assert.deepEqual(job.targetEntityIds, []);
  assert.equal(state.missions.receipts.filter((r) => r.missionId === job.id).length, 1);
  assert.equal(owner.acceptMission('offer_h5_repl'), false, 'successor holds the slot; replacement still refused');
  assert.equal(boardHas(state, 'offer_h5_repl'), true, 'replacement still kept on the board');

  owner.trackMission(successor.id);
  owner.update(1 / 60, state);
  owner.update(1 / 60, state);
  assert.equal(state.missions.active.includes(successor), true, 'successor intact after extra ticks');
  assert.equal(state.ui.trackedMissionId, successor.id, 'chosen mission intact');
  assert.deepEqual(expired, [job.id], 'no double release of the old ticket');
  assert.equal(body.alive, false);
});

// H5-D: repeat after a sector return (suite idiom: flip currentSectorId and emit
// sector:enter, synthetic payloads carry no enterEpoch). The rested clock and the
// fallback outcome must be identical after leaving and returning, with no
// double-release when the ticket is then abandoned.
test('H5-D: leave-and-return sector between break and fallback repeats the same outcome with no double release', t => {
  const { state, owner, job, body, bus, drop } = flight(t);
  const origin = { x: body.pos.x, z: body.pos.z };
  body.pos.x += 900;
  drop();
  const returnAt = job.params.towRetry.returnAt;

  state.world.currentSectorId = 'sector_ceres_belt';
  bus.emit('sector:enter', { sectorId: 'sector_ceres_belt' });
  state.world.currentSectorId = 'sector_helios_prime';
  bus.emit('sector:enter', { sectorId: 'sector_helios_prime' });
  assert.equal(job.params.towRetry.returnAt, returnAt, 'rested clock survives the sector return');
  assert.equal(job.params.towRetry.phase, 'retryable');
  assert.equal(job.status, 'active');
  assert.equal(body.alive, true);
  assert.equal(body.pos.x, origin.x + 900, 'sector return alone does not fire the fallback early');

  state.simTime = returnAt - 1;
  owner.update(1 / 60, state);
  assert.equal(body.pos.x, origin.x + 900, 'still holding just under the boundary after return');
  state.simTime = returnAt;
  owner.update(1 / 60, state);
  assert.equal(body.pos.x, origin.x, 'same fallback outcome after sector return');
  assert.equal(body.pos.z, origin.z);
  assert.equal(job.params.towRetry.phase, 'retryable');
  assert.equal(state.missions.receipts.length, 0, 'still unsettled after the fallback');

  bus.emit('ui:trackMission', { missionId: job.id });
  assert.equal(owner.abandonMission(job.id), true);
  assert.equal(job.status, 'failed');
  assert.equal(body.alive, false, 'old marker released on settlement');
  bus.emit('mission:offered', plainOffer('offer_h5_sector_repl'));
  assert.equal(owner.acceptMission('offer_h5_sector_repl'), true, 'vacated slot takes the replacement after return');
  const replacement = state.missions.active.find((m) => m.sourceOfferId === 'offer_h5_sector_repl');
  assert.ok(replacement);
  owner.trackMission(replacement.id);
  owner.update(1 / 60, state);
  owner.update(1 / 60, state);
  assert.equal(state.missions.active.includes(replacement), true);
  assert.equal(state.ui.trackedMissionId, replacement.id, 'chosen mission intact');
  assert.equal(state.missions.receipts.filter((r) => r.missionId === job.id).length, 1, 'no double release after sector return');
  assert.equal(state.missions.receipts.find((r) => r.missionId === job.id).outcome, 'failed');
  assert.equal(body.alive, false);
});

// Generic arm (gap-mission-fail-retry, every-mission scope): a plain board job rests on
// death the way a tow does — progress reset, deadline banked, first miss free, −10% after —
// instead of riding on untouched. The tow and cargo-loss arms above keep their own paths.
function genericFlight(t) {
  const sim = createSimulation({ seed: 22500, systems: [missions, economy, combat, tetherGameplay],
    helpers: { combatPhysics: { createAttachment: () => 1, cutAttachment: () => true } } });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const owner = registry.get('missions');
  const station = SECTORS.find(s => s.id === 'sector_helios_prime').stations.find(s => s.id === 'station_helios');
  state.mode = 'flight';
  state.player.credits = 20000;
  state.world.currentSectorId = 'sector_helios_prime';
  state.world.activeSector = { stations: [{ stationId: station.id, pos: { x: 80, z: 40 } }] };
  state.player.insurance.lastStationId = station.id;
  state.onboarding = { active: false, finished: true };
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { x: 300, z: 100 } }));
  state.playerId = player.id;
  const lines = [];
  bus.on('comms:popup', p => { if (p.id === 'mission_retry') lines.push(p.text); });
  const die = () => {
    registry.get('combat').kill(player, 9);
    bus.emit('player:recoveryRequested', { source: 'after_action' });
    assert.equal(player.alive, true, 'the pilot wakes at the berth');
  };
  return { sim, state, owner, player, bus, lines, die };
}

test('generic: death rests a plain job — progress reset, deadline banked, first miss free, second −10%', t => {
  const { state, owner, bus, lines, die } = genericFlight(t);
  bus.emit('mission:offered', plainOffer('offer_generic_retry'));
  assert.equal(owner.acceptMission('offer_generic_retry'), true);
  const job = state.missions.active.find(m => m.sourceOfferId === 'offer_generic_retry');
  assert.ok(job);
  job.objectiveTarget = 3;
  job.objectiveProgress = 2;
  job.deadline_s = state.simTime + 300;
  owner.trackMission(job.id);
  const banked = job.deadline_s - state.simTime;

  die();
  assert.equal(job.status, 'active', 'the job stays open');
  assert.equal(job.params.retryState.phase, 'retryable');
  assert.equal(job.params.retryState.misses, 1);
  assert.equal(job.objectiveProgress, 0, 'progress resets on the lost attempt');
  assert.equal(job.deadline_s, null, 'the deadline rests while retryable');
  assert.equal(job.params.retryState.remaining, banked, 'the remaining window is banked');
  assert.equal(job.reward_cr, 700, 'the first miss is free');
  assert.match(lines[0], /Ship lost.*Job kept open/);

  bus.emit('ui:trackMission', { missionId: job.id });
  assert.equal(job.params.retryState.phase, 'running', 'tracking resumes the rested attempt');
  assert.equal(job.deadline_s, state.simTime + banked, 'resume restores the banked deadline');

  die();
  assert.equal(job.params.retryState.misses, 2);
  assert.equal(job.reward_cr, 630, 'the second miss takes 10% off, once');
  bus.emit('ui:trackMission', { missionId: job.id });
  die();
  assert.equal(job.reward_cr, 630, 'the discount does not compound');
});

test('generic: cargo lost to the wreck fails with its recovery successor; the plain sibling rests instead', t => {
  const { state, owner, bus, lines } = genericFlight(t);
  const heavy = { ...plainOffer('offer_generic_heavy'), params: { cmdtyId: 'cmdty_salvage_electronics', qty: 2 } };
  bus.emit('mission:offered', heavy);
  assert.equal(owner.acceptMission('offer_generic_heavy'), true);
  const heavyJob = state.missions.active.find(m => m.sourceOfferId === 'offer_generic_heavy');
  bus.emit('mission:offered', plainOffer('offer_generic_sibling'));
  assert.equal(owner.acceptMission('offer_generic_sibling'), true);
  const sibling = state.missions.active.find(m => m.sourceOfferId === 'offer_generic_sibling');

  // The recovery plan's cargo-loss roll is credits-dependent (a rich hold loses nothing), so
  // stage the loss through the death handler's own payload contract: the wreck took 2 of the
  // 3 sealed units, which covers the sibling's 1 but not the heavy manifest's 2.
  owner._onPlayerDeathMissions({
    recoverable: true, pos: { x: 300, z: 100 },
    recovery: { cargoLosses: [{ commodityId: 'cmdty_salvage_electronics', qty: 2 }] },
  });
  assert.equal(heavyJob.status, 'failed', 'freight the wreck took settles ship_lost, not rested');
  assert.equal(heavyJob.params.retryState, undefined, 'the settled job carries no generic retry');
  const successor = state.missions.active.find(m => m.mutatedFromMissionId === heavyJob.id);
  assert.ok(successor, 'the BP-01.1 recovery successor is posted at the wreck marker');
  assert.equal(successor.params.retryState, undefined,
    'the just-minted successor is not rested by the same death that created it');
  assert.equal(sibling.params.retryState.phase, 'retryable', 'the surviving sibling rests generically');
  assert.equal(lines.length, 1, 'exactly one generic retry line sounds');
});

test('generic: story, wreck-claim and complete-ready missions are not rested by a death', t => {
  const { state, owner, bus, die } = genericFlight(t);
  bus.emit('mission:offered', plainOffer('offer_generic_skip'));
  assert.equal(owner.acceptMission('offer_generic_skip'), true);
  const job = state.missions.active.find(m => m.sourceOfferId === 'offer_generic_skip');
  job.storyTag = 'campaign47a:probe';
  job.deadline_s = state.simTime + 300;
  die();
  assert.equal(job.params.retryState, undefined, 'story missions keep their own owner');
  assert.equal(job.deadline_s, state.simTime + 300, 'the story deadline is untouched');

  job.storyTag = null;
  job.type = 'wreck_recovery';
  die();
  assert.equal(job.params.retryState, undefined, 'wreck claims keep their own race');

  job.type = 'cargo_delivery';
  job.objectiveTarget = 1;
  job.objectiveProgress = 1;
  die();
  assert.equal(job.params.retryState, undefined, 'a complete-ready job is not rested back to zero');
  assert.equal(job.objectiveProgress, 1);
});
