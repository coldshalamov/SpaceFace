// W2-B O18 / O19 — contracts settle correctly at the edges:
//   O18  the opening story contract cannot be abandoned, in the log or through any intent
//   O19  a throw between the status flip and the row removal cannot leave a ghost mission row
import assert from 'node:assert/strict';
import test from 'node:test';

import { hash32, mulberry32 } from '../src/core/rng.js';
import { MISSION_TUNING } from '../src/data/missions.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { factions as factionsProto } from '../src/systems/factions.js';
import {
  CONTRACT_47A_B0_TAG,
  missions as missionsProto,
} from '../src/systems/missions.js';
import { core } from '../src/core/coreSystem.js';
import { economy as economyProto } from '../src/systems/economy.js';
import { abandonSlotHtml } from '../src/ui/screens/missionLog.js';
import { STORY_SPINE_KEEP_TEXT, isStorySpineContract } from '../src/data/storySpine.js';

class Bus {
  constructor() { this.handlers = new Map(); this.log = []; }
  on(name, fn) {
    const rows = this.handlers.get(name) || [];
    rows.push(fn);
    this.handlers.set(name, rows);
    return () => this.off(name, fn);
  }
  off(name, fn) {
    this.handlers.set(name, (this.handlers.get(name) || []).filter((entry) => entry !== fn));
  }
  emit(name, payload) {
    this.log.push({ name, payload });
    for (const fn of [...(this.handlers.get(name) || [])]) fn(payload);
  }
}

const count = (bus, name, predicate = () => true) => (
  bus.log.filter((entry) => entry.name === name && predicate(entry.payload || {})).length
);

const GOOD = 'cmdty_salvage_electronics';

function deathWorld() {
  const state = {
    meta: { seed: 47, playtimeS: 0 }, seed: 47, tick: 0, simTime: 100, mode: 'flight', playerId: 1,
    player: {
      credits: 5000, researchPoints: 0, stats: {},
      cargo: { items: {}, capVolume: 1000, capMass: 1000, usedVolume: 0, usedMass: 0 },
      activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel' }], insurance: {},
    },
    missions: {
      boards: {}, active: [], completedLog: [], receipts: [], nextId: 1,
      config: JSON.parse(JSON.stringify(MISSION_TUNING)),
    },
    story: { beatIndex: 0, branch: null, flags: {}, chainProgress: 0 },
    factions: { faction_mts: { rep: 500 } },
    world: { currentSectorId: 'sector_helios_prime', activeSector: { stations: [] } },
    entities: new Map(), entityList: [], ui: { docked: false, dockedStationId: null, trackedMissionId: null },
    nav: {}, settings: { gameplay: { tutorialHints: false } },
  };
  const bus = new Bus();
  const missions = { ...missionsProto };
  missions.init({ state, bus, helpers: { hash32, mulberry32, voice: { say: () => true } },
    registry: { get: () => null } });
  return { state, bus, missions };
}

// -- O18: the story spine cannot be abandoned ---------------------------------------------------

function openingWorld(seed = 47) {
  const state = createGameState(seed);
  state.world.currentSectorId = 'sector_helios_prime';
  state.mode = 'flight';
  state.simTime = 10;
  state.playerId = 1;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 200 };
  state.entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  const asteroid = { id: 2, type: 'asteroid', alive: true, pos: { x: 180, z: -60 }, data: { typeId: 'ast_common_rock' } };
  const station = { id: 3, type: 'station', alive: true, pos: { x: -420, z: 100 }, data: { stationId: 'station_helios', name: 'Helios Station' } };
  state.entities.set(2, asteroid);
  state.entities.set(3, station);
  state.entityList.push(asteroid, station);
  state.onboarding = { active: false, finished: true };
  state.settings.gameplay.tutorialHints = false;
  const bus = createBus();
  const toasts = [];
  bus.on('toast', (payload) => toasts.push(payload));
  const missions = Object.assign({}, missionsProto);
  missions.init({ state, bus, helpers: { voice: { say: () => true },
    mulberry32: (value) => { let a = value >>> 0; return () => ((a = (a + 0x6D2B79F5) >>> 0) / 4294967296); } },
  registry: { get: () => null } });
  missions.newGame();
  return { state, bus, missions, toasts };
}

const b0 = (h) => h.state.missions.active.find((m) => m.storyTag === CONTRACT_47A_B0_TAG);

test('the opening 47-A contract refuses every abandon path', () => {
  const h = openingWorld();
  const mission = b0(h);
  assert.ok(mission, 'new game receives the opening contract');
  assert.equal(isStorySpineContract(mission), true);

  assert.equal(h.missions.abandonMission(mission.id), false, 'direct call refused');
  h.bus.emit('ui:abandonMission', { missionId: mission.id });
  assert.equal(b0(h)?.status, 'active', 'the UI intent is refused too');
  assert.equal(h.state.missions.active.length, 1, 'the log is not emptied');
  assert.equal(h.state.missions.receipts.length, 0, 'no failure receipt was written');
  assert.ok(h.toasts.some((t) => t.text === STORY_SPINE_KEEP_TEXT), 'the pilot is told why');
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(h.state.story.beatIndex, 0, 'docking before recovery cannot skip the contract');
});

test('ordinary contracts can still be abandoned', () => {
  const { state, bus, missions } = deathWorld();
  const offer = {
    id: 'offer_w2b_plain', type: 'cargo_delivery', stationId: 'station_helios', factionId: 'faction_mts',
    params: { cmdtyId: GOOD, qty: 2 }, reward_cr: 300, collateral_cr: 0, riskTier: 1,
    destStationId: 'station_beltout', destSectorId: 'sector_ceres_belt', distance: 1200,
    title: 'Plain haul', source: 'careerContract', preloadedCargo: true,
  };
  bus.emit('mission:offered', offer);
  bus.emit('ui:acceptMission', { missionId: offer.id });
  const mission = state.missions.active[0];
  assert.ok(mission);
  assert.equal(isStorySpineContract(mission), false);
  assert.equal(missions.abandonMission(mission.id), true);
  assert.equal(state.missions.active.length, 0);
});

test('the log shows the story note where Abandon would be, and Abandon for ordinary work', () => {
  const spine = abandonSlotHtml({ id: 'm1', storyTag: CONTRACT_47A_B0_TAG }, 'Recover the sample');
  assert.match(spine, /Part of your story/);
  assert.match(spine, /it stays on your log\./);
  assert.doesNotMatch(spine, /<button|data-act="abandon"/, 'no abandon control on the spine');
  const plain = abandonSlotHtml({ id: 'm2', storyTag: 'career:miner:1' }, 'Plain haul');
  assert.match(plain, /data-act="abandon"/);
  assert.match(plain, /aria-label="Abandon Plain haul"/);
  assert.doesNotMatch(plain, /Part of your story/);
  const bare = abandonSlotHtml({ id: 'm3' }, 'No tag');
  assert.match(bare, /data-act="abandon"/);
});

// -- O19: settlement is exception-safe ----------------------------------------------------------

function plainOffer(id, durationS) {
  return {
    id, type: 'cargo_delivery', stationId: 'station_helios', factionId: 'faction_mts',
    params: { cmdtyId: GOOD, qty: 1 }, reward_cr: 700, collateral_cr: 0, riskTier: 1,
    destStationId: 'station_beltout', destSectorId: 'sector_ceres_belt', distance: 1200,
    title: 'Plain haul ' + id, source: 'careerContract', preloadedCargo: true,
    ...(Number.isFinite(durationS) ? { duration_s: durationS } : {}),
  };
}

function accept(world, offer) {
  world.bus.emit('mission:offered', offer);
  world.bus.emit('ui:acceptMission', { missionId: offer.id });
  const mission = world.state.missions.active.find((m) => m.sourceOfferId === offer.id);
  assert.ok(mission, 'accepted ' + offer.id);
  return mission;
}

const grants = (bus, id) => bus.log.filter((e) => e.name === 'economy:grantCredits'
  && e.payload.reason === `mission:${id}`);

test('a throwing debrief cannot cost the completion: reward, reputation, announcement and slot all land once', () => {
  // Real factions system on the same bus: completion reputation rides `mission:completed`.
  const state = createGameState(4242);
  state.mode = 'flight';
  state.settings.gameplay.tutorialHints = false;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 1000, capMass: 1000 };
  const bus = createBus();
  const log = [];
  for (const name of ['mission:completed', 'economy:grantCredits', 'faction:repDelta', 'mission:updated']) {
    bus.on(name, (p) => log.push({ name, payload: p }));
  }
  const missions = Object.assign({}, missionsProto);
  const factions = Object.create(factionsProto);
  const helpers = { hash32, mulberry32, voice: { say: () => true } };
  const slots = { missions, factions };
  const ctx = { state, bus, helpers, registry: { get: (id) => slots[id] || null } };
  factions.init(ctx);
  missions.init(ctx);
  state.factions.faction_mts = { ...state.factions.faction_mts, rep: 500 };
  const offer = plainOffer('offer_w2b_o19a');
  bus.emit('mission:offered', offer);
  state.missions.boards[offer.stationId] = state.missions.boards[offer.stationId] || { refreshEpoch: 0, slots: [offer] };
  bus.emit('ui:acceptMission', { missionId: offer.id });
  const mission = state.missions.active.find((m) => m.sourceOfferId === offer.id);
  assert.ok(mission, 'accepted');
  const repBefore = state.factions.faction_mts.rep;
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => { errors.push(args.join(' ')); };
  missions._emitMissionDebrief = () => { throw new Error('debrief blew up'); };
  try {
    missions._completeMission(mission, state.missions.active.indexOf(mission));
  } finally {
    console.error = originalError;
  }
  assert.equal(state.missions.active.some((m) => m.id === mission.id), false, 'no ghost row eats a slot');
  assert.equal(mission.status, 'completed');
  assert.equal(log.filter((e) => e.name === 'economy:grantCredits' && e.payload.reason === `mission:${mission.id}`).length, 1,
    'the reward landed once');
  assert.equal(log.filter((e) => e.name === 'mission:completed' && e.payload.missionId === mission.id).length, 1,
    'the completion announcement fired despite the debrief throwing');
  assert.ok(state.factions.faction_mts.rep > repBefore, 'factions granted completion reputation from it');
  assert.ok(errors.some((line) => /completion debrief failed/.test(line)), 'the optional failure was reported, not lost');
  const receipt = state.missions.receipts.find((r) => r.missionId === mission.id);
  assert.equal(receipt.outcome, 'completed');

  // Re-settling the same instance pays and announces nothing more.
  missions._completeMission(mission, 0);
  assert.equal(log.filter((e) => e.name === 'economy:grantCredits' && e.payload.reason === `mission:${mission.id}`).length, 1);
  assert.equal(log.filter((e) => e.name === 'mission:completed').length, 1);
});

test('a throwing story transition still announces the completion (reputation) and frees the slot', () => {
  const world = deathWorld();
  const mission = accept(world, plainOffer('offer_w2b_o19e'));
  world.missions._advanceStoryChain = () => { throw new Error('story blew up'); };
  const index = world.state.missions.active.indexOf(mission);
  assert.throws(() => world.missions._completeMission(mission, index), /story blew up/);
  assert.equal(count(world.bus, 'mission:completed', (p) => p.missionId === mission.id), 1,
    'the core notification fires on the way out');
  assert.equal(world.state.missions.active.some((m) => m.id === mission.id), false);
  assert.equal(grants(world.bus, mission.id).length, 1);
});

/** Run `fn` with console.error muted (the contained optional failure is reported there). */
function silenced(fn) {
  const original = console.error;
  console.error = () => {};
  try { return fn(); } finally { console.error = original; }
}

test('a throwing debrief during failure or expiry cannot un-settle it; the row leaves', () => {
  const failing = deathWorld();
  const m1 = accept(failing, plainOffer('offer_w2b_o19b'));
  failing.missions._emitMissionDebrief = () => { throw new Error('boom'); };
  silenced(() => failing.missions._failMission(m1, 0, 'abandoned'));
  assert.equal(count(failing.bus, 'mission:failed', (p) => p.missionId === m1.id), 1,
    'the failure announcement (reputation penalty rides it) fires despite the debrief throwing');
  assert.equal(failing.state.missions.active.some((r) => r.id === m1.id), false);
  assert.ok(failing.state.missions.active.every((r) => r.status === 'active'));
  assert.equal(m1.status, 'failed');

  const expiring = deathWorld();
  const m2 = accept(expiring, plainOffer('offer_w2b_o19c'));
  expiring.missions._emitMissionDebrief = () => { throw new Error('boom'); };
  silenced(() => expiring.missions._expireMission(m2, 0));
  assert.equal(count(expiring.bus, 'mission:expired', (p) => p.missionId === m2.id), 1,
    'the expiry announcement fires despite the debrief throwing');
  // An expired contract may leave its refiled successor behind (live, active); the expired row
  // itself is gone.
  assert.equal(expiring.state.missions.active.some((r) => r.id === m2.id), false);
  assert.ok(expiring.state.missions.active.every((r) => r.status === 'active'));
  assert.equal(m2.status, 'expired');
});

test('a settled ghost row left by an older crash is swept on the next tick and dropped on load', () => {
  const world = deathWorld();
  const mission = accept(world, plainOffer('offer_w2b_o19d'));
  mission.status = 'completed'; // the pre-fix crash artifact: settled, still listed
  world.missions.update(1 / 60, world.state);
  assert.equal(world.state.missions.active.length, 0, 'update() sweeps the ghost');

  const saved = JSON.parse(JSON.stringify({
    ...world.missions.serialize(),
    active: [{ ...mission, status: 'completed' }, { ...mission, id: 'm_keep', status: 'active' }],
  }));
  world.missions.deserialize(saved);
  assert.deepEqual(world.state.missions.active.map((m) => m.id), ['m_keep'], 'a saved ghost is not restored');
});

// -- M2: expiry meets completion on a shared deadline boundary -----------------------------------
// Semantics under test (src/systems/missions.js): _updateStep iterates `active` in REVERSE and
// expires when `now >= deadline_s` (line 1466); a docked/paused mode returns before the loop
// (line 1421); _expireMissionBody posts the restitution mutation successor BEFORE flipping
// status and emitting `mission:expired` (lines 6469-6495), then _removeActive revalidates by
// mission id when the hint index no longer matches (lines 6508-6520).

const timedOffer = (id) => plainOffer(id, 100); // deathWorld simTime=100 -> deadline_s=200
const boardHas = (world, offerId) => Object.values(world.state.missions.boards)
  .flatMap((board) => board.slots || []).some((offer) => offer.id === offerId);
const terminalEvents = (world) => world.bus.log
  .filter((e) => e.name === 'mission:expired' || e.name === 'mission:failed')
  .map((e) => ({ name: e.name, missionId: e.payload.missionId, reason: e.payload.reason,
    mutatedToMissionId: e.payload.mutatedToMissionId }));
const receiptsFor = (world, missionId) => world.state.missions.receipts
  .filter((r) => r.missionId === missionId);

test('M2-A: two jobs sharing a deadline expire once at the tick; successors refill capacity, replacement refused but kept, later ticks stable', () => {
  const world = deathWorld();
  world.state.missions.config.maxActive = 2;
  const a = accept(world, timedOffer('offer_m2a_a'));
  const b = accept(world, timedOffer('offer_m2a_b'));
  assert.equal(a.deadline_s, 200);
  assert.equal(b.deadline_s, 200);
  assert.equal(world.state.missions.active.length, 2, 'log at maxActive capacity');
  const replacement = timedOffer('offer_m2a_r');
  world.bus.emit('mission:offered', replacement);
  assert.equal(world.missions.acceptMission(replacement.id), false, 'replacement refused at capacity before the deadline');

  // Just before: nothing settles.
  world.state.simTime = 199;
  world.missions.update(1 / 60, world.state);
  assert.equal(a.status, 'active');
  assert.equal(b.status, 'active');
  assert.equal(world.state.missions.receipts.length, 0);
  assert.equal(count(world.bus, 'mission:expired'), 0);
  assert.equal(world.missions.acceptMission(replacement.id), false, 'still refused at 199');

  // At the deadline (now >= deadline_s): both expire in the same tick, reverse order (b, then a).
  world.state.simTime = 200;
  world.missions.update(1 / 60, world.state);
  assert.equal(a.status, 'expired');
  assert.equal(b.status, 'expired');
  assert.deepEqual(terminalEvents(world).map((e) => e.missionId), [b.id, a.id],
    'reverse iteration settles the later row first');
  assert.equal(receiptsFor(world, a.id).length, 1);
  assert.equal(receiptsFor(world, a.id)[0].outcome, 'expired');
  assert.equal(receiptsFor(world, b.id).length, 1);
  assert.equal(receiptsFor(world, b.id)[0].outcome, 'expired');
  assert.equal(world.state.player.credits, 5000, 'expiry pays no reward and collateral was 0');
  assert.equal(grants(world.bus, a.id).length, 0);
  assert.equal(grants(world.bus, b.id).length, 0);
  assert.equal(world.state.player.cargo.items[GOOD] || 0, 0, 'preloaded contract cargo removed');
  // Each expiry mutated into a restitution successor (PQ-138.04) which refills the freed slot.
  const successors = world.state.missions.active.filter((m) => m.mutatedFromMissionId);
  assert.deepEqual(successors.map((m) => m.mutatedFromMissionId), [b.id, a.id]);
  assert.deepEqual(terminalEvents(world).map((e) => e.mutatedToMissionId),
    successors.map((m) => m.id), 'expiry payload names its successor');
  assert.equal(world.state.missions.active.length, 2, 'successors refill maxActive');
  assert.ok(world.state.missions.active.every((m) => m.status === 'active'), 'no lingering closed row');
  assert.equal(world.state.missions.active.some((m) => m.id === a.id || m.id === b.id), false);
  // Documented refusal AFTER the tick: capacity is full again (successors), offer stays boarded.
  assert.equal(world.missions.acceptMission(replacement.id), false,
    'replacement still refused: restitution successors took both slots');
  assert.ok(world.bus.log.some((e) => e.name === 'toast' && /enough jobs/.test(e.payload.text || '')));
  assert.ok(boardHas(world, replacement.id), 'the replacement offer is not lost by the refusal');

  // Past the deadline: no double-settle; balances, receipts and active list are stable.
  const activeIds = world.state.missions.active.map((m) => m.id);
  world.state.simTime = 500;
  const from = world.bus.log.length;
  world.missions.update(1 / 60, world.state);
  assert.deepEqual(world.bus.log.slice(from)
    .filter((e) => ['mission:expired', 'mission:failed', 'mission:accepted'].includes(e.name)), [],
    'later ticks emit no further settlement');
  assert.equal(world.state.missions.receipts.length, 2);
  assert.equal(world.state.player.credits, 5000);
  assert.deepEqual(world.state.missions.active.map((m) => m.id), activeIds);

  // Freeing a slot lets the kept replacement in (it was refused, never dropped).
  assert.equal(world.missions.abandonMission(successors[0].id), true);
  assert.equal(world.missions.acceptMission(replacement.id), true, 'kept replacement accepts once a slot frees');
  assert.ok(world.state.missions.active.some((m) => m.sourceOfferId === replacement.id));
});

test('M2-B: dock-frozen update neither fires nor loses the deadline expiry; unfreeze settles exactly once', () => {
  const world = deathWorld();
  world.state.missions.config.maxActive = 2;
  const a = accept(world, timedOffer('offer_m2b_a'));
  const b = accept(world, timedOffer('offer_m2b_b'));
  assert.equal(a.deadline_s, 200);
  assert.equal(b.deadline_s, 200);

  // Dock-frozen across the boundary: simTime runs past the deadline but update() is frozen.
  world.state.mode = 'docked';
  world.state.simTime = 199;
  world.missions.update(1 / 60, world.state);
  world.state.simTime = 250;
  const frozenFrom = world.bus.log.length;
  world.missions.update(1 / 60, world.state);
  assert.equal(a.status, 'active', 'frozen update does not expire early');
  assert.equal(b.status, 'active');
  assert.equal(world.state.missions.receipts.length, 0, 'no receipt while frozen');
  assert.deepEqual(world.bus.log.slice(frozenFrom).filter((e) => e.name.startsWith('mission:')), [],
    'no mission settlement events while dock-frozen');
  assert.equal((world.state.player.cargo.items[GOOD] || 0), 2, 'contract cargo intact while frozen');

  // Unfreeze: the owed expiry lands in this tick, exactly once per job.
  world.state.mode = 'flight';
  world.missions.update(1 / 60, world.state);
  assert.equal(a.status, 'expired', 'unfrozen tick settles the lapsed deadline');
  assert.equal(b.status, 'expired');
  assert.equal(count(world.bus, 'mission:expired', (p) => p.missionId === a.id), 1);
  assert.equal(count(world.bus, 'mission:expired', (p) => p.missionId === b.id), 1);
  assert.equal(receiptsFor(world, a.id).length, 1);
  assert.equal(receiptsFor(world, b.id).length, 1);
  assert.equal(world.state.missions.active.length, 2, 'two restitution successors refilled the slots');
  assert.ok(world.state.missions.active.every((m) => m.status === 'active'), 'no lingering closed row');

  // A further tick does not re-settle.
  world.missions.update(1 / 60, world.state);
  assert.equal(count(world.bus, 'mission:expired'), 2, 'still exactly two expiries after another tick');
  assert.equal(world.state.missions.receipts.length, 2);
  assert.equal(world.state.player.credits, 5000);
});

test('M2-C: observer abandoning the sibling during expiry emission settles both exactly once (index shift)', () => {
  function run(observerOn) {
    const world = deathWorld();
    world.state.missions.config.maxActive = 2;
    const a = accept(world, timedOffer('offer_m2c_a'));
    const b = accept(world, timedOffer('offer_m2c_b'));
    const replacement = timedOffer('offer_m2c_r');
    world.bus.emit('mission:offered', replacement);
    let abandoned = null;
    if (observerOn) {
      world.bus.on('mission:expired', (p) => {
        // Index-shift attack: b (later row) is settling; abandon its sibling a mid-emission.
        if (p.missionId === b.id && abandoned === null) abandoned = world.missions.abandonMission(a.id);
      });
    }
    world.state.simTime = 200;
    world.missions.update(1 / 60, world.state);
    // Second tick at the same instant: nothing left to settle in either arm.
    world.missions.update(1 / 60, world.state);
    return { world, a, b, replacement, abandoned };
  }

  const control = run(false);
  const attacked = run(true);

  // Control arm: both expire, both mutate, log refills to capacity.
  assert.equal(control.a.status, 'expired');
  assert.equal(control.b.status, 'expired');
  assert.deepEqual(terminalEvents(control.world).map((e) => [e.name, e.missionId]),
    [['mission:expired', control.b.id], ['mission:expired', control.a.id]]);
  assert.deepEqual(control.world.state.missions.active.map((m) => m.mutatedFromMissionId),
    [control.b.id, control.a.id]);
  assert.equal(control.world.missions.acceptMission(control.replacement.id), false,
    'control: replacement refused, successors hold both slots');
  assert.ok(boardHas(control.world, control.replacement.id), 'control: replacement kept on the board');

  // Attacked arm: the observer's abandon lands nested inside b's emission, exactly once.
  assert.equal(attacked.abandoned, true, 'observer abandon found and settled the sibling');
  assert.equal(attacked.b.status, 'expired');
  assert.equal(attacked.a.status, 'failed', 'sibling settled as abandoned, not skipped or expired twice');
  assert.deepEqual(terminalEvents(attacked.world).map((e) => [e.name, e.missionId, e.reason]),
    [['mission:expired', attacked.b.id, 'deadline'], ['mission:failed', attacked.a.id, 'abandoned']],
    'observed order: b expiry emission, then nested a failure; no second a expiry');
  assert.equal(count(attacked.world.bus, 'mission:expired', (p) => p.missionId === attacked.a.id), 0);
  assert.equal(receiptsFor(attacked.world, attacked.a.id).length, 1);
  assert.equal(receiptsFor(attacked.world, attacked.a.id)[0].outcome, 'failed');
  assert.equal(receiptsFor(attacked.world, attacked.b.id).length, 1);
  assert.equal(receiptsFor(attacked.world, attacked.b.id)[0].outcome, 'expired');
  assert.ok(attacked.world.state.missions.active.every((m) => m.status === 'active'),
    'no lingering closed row after the shift');
  assert.equal(attacked.world.state.missions.active.some((m) => m.id === attacked.a.id || m.id === attacked.b.id), false);
  // b's restitution successor survived the shift; a (abandoned: no mutation descriptor) left a slot.
  assert.deepEqual(attacked.world.state.missions.active.map((m) => m.mutatedFromMissionId), [attacked.b.id]);
  assert.equal(attacked.world.missions.acceptMission(attacked.replacement.id), true,
    'replacement not lost: the slot a vacated takes it');
  assert.ok(attacked.world.state.missions.active.some((m) => m.sourceOfferId === attacked.replacement.id));

  // Balances compared across arms: wallet identical (no rewards, collateral 0), cargo diverges
  // only because the control refusal kept the replacement (and its preload) off the ship.
  assert.equal(control.world.state.player.credits, 5000);
  assert.equal(attacked.world.state.player.credits, 5000);
  assert.equal(grants(control.world.bus, control.a.id).length, 0);
  assert.equal(grants(attacked.world.bus, attacked.a.id).length, 0);
  assert.equal(count(control.world.bus, 'faction:repDelta'), 2, 'control: two expired penalties');
  assert.equal(count(attacked.world.bus, 'faction:repDelta'), 2, 'attacked: one expired + one failed penalty');
  assert.equal(control.world.state.player.cargo.items[GOOD] || 0, 0);
  assert.equal(attacked.world.state.player.cargo.items[GOOD] || 0, 1, 'attacked: replacement preload aboard');
});

// -- D3: observer fault injection on the real bus -------------------------------------------------
// Real-bus semantics (src/core/eventBus.js): invokeBusListener (lines 112-118) catches a throwing
// handler, logs it, and dispatchRange (lines 207-214) continues with the snapshot's next listener —
// a throw neither propagates nor skips later listeners. Settlement commits before its terminal
// announcement: _completeMissionBody flips status, pays via economy:grantCredits, records the
// receipt and removes the row before emitting mission:completed (in a finally, so even a story
// transition throw cannot swallow it). The attacker is registered BEFORE the economy/factions
// owners init, so it sits first in the snapshot and the committed owners prove dispatch continued.
function d3MissionWorld(variant) {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.simTime = 100;
  state.settings.gameplay.tutorialHints = false;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 1000, capMass: 1000 };
  state.player.credits = 5000;
  const bus = createBus();
  const helpers = { hash32, mulberry32, voice: { say: () => true } };
  const useCore = variant === 'retire-body';
  if (useCore) { core.init({ state, bus, helpers }); core.preStep(1 / 60, state); }
  const missions = Object.assign({}, missionsProto);
  const factions = Object.create(factionsProto);
  const economy = Object.create(economyProto);
  const offer2 = plainOffer('offer_d3_second');
  const obs = { calls: 0, notes: [] };
  let missionRef = null;
  let decoy = null;
  let replacement = null;
  if (variant === 'control') bus.on('mission:completed', () => { obs.calls++; });
  if (variant === 'throw-completed') bus.on('mission:completed', () => { obs.calls++; throw new Error('D3 throw completed'); });
  if (variant === 'throw-grant') bus.on('economy:grantCredits', () => { obs.calls++; throw new Error('D3 throw grant'); });
  if (variant === 'throw-rep-on-fail') bus.on('faction:repDelta', () => { obs.calls++; throw new Error('D3 throw rep'); });
  if (variant === 'unsub-self') { let off; off = bus.on('mission:completed', () => { obs.calls++; off(); }); }
  if (variant === 'reenter-grant') bus.on('economy:grantCredits', (p) => {
    obs.calls++;
    if (String(p.reason || '').startsWith('mission:')) {
      obs.notes.push('grantAccept=' + missions.acceptMission(offer2.id)
        + ' activeDuring=' + state.missions.active.map((m) => m.id + ':' + m.status).join(','));
    }
  });
  if (variant === 'reenter-completed') bus.on('mission:completed', () => {
    obs.calls++;
    obs.notes.push('completedAccept=' + missions.acceptMission(offer2.id)
      + ' activeDuring=' + state.missions.active.map((m) => m.id + ':' + m.status).join(','));
    missions._completeMission(missionRef, 0); // re-settle attempt on the committed row
    obs.notes.push('afterRecomplete=' + state.missions.active.length + ':' + state.missions.receipts.length);
  });
  if (variant === 'retire-body') bus.on('mission:completed', () => {
    obs.calls++;
    const removed = helpers.removeEntity(decoy.id, { immediate: true, reason: 'd3-observer-retire' });
    replacement = helpers.spawnEntity({ type: 'payload', pos: { x: 80, z: 0 }, hull: 40, data: { payloadType: 'cargo_pod', amount: 2 } });
    obs.notes.push('removed=' + removed + ' replId=' + replacement.id + ' decoyId=' + decoy.id);
  });
  const slots = { missions, factions, economy };
  const ctx = { state, bus, helpers, registry: { get: (id) => slots[id] || null } };
  economy.init(ctx);
  factions.init(ctx);
  missions.init(ctx);
  state.missions.config.maxActive = 1;
  state.factions.faction_mts = { ...state.factions.faction_mts, rep: 500 };
  if (useCore) decoy = helpers.spawnEntity({ type: 'payload', pos: { x: 5, z: 5 }, hull: 40, data: { payloadType: 'cargo_pod', amount: 1 } });
  const offer = plainOffer('offer_d3_main');
  bus.emit('mission:offered', offer);
  state.missions.boards[offer.stationId] = state.missions.boards[offer.stationId] || { refreshEpoch: 0, slots: [offer] };
  bus.emit('mission:offered', offer2);
  state.missions.boards[offer2.stationId].slots.push(offer2);
  bus.emit('ui:acceptMission', { missionId: offer.id });
  const mission = state.missions.active.find((m) => m.sourceOfferId === offer.id);
  assert.ok(mission, 'accepted ' + offer.id);
  missionRef = mission;
  const tail = [];
  bus.on('mission:completed', (p) => tail.push('completed:' + p.missionId));
  bus.on('economy:grantCredits', (p) => tail.push('grant:' + p.reason + ':' + p.amount));
  bus.on('toast', (p) => { if (/enough jobs/.test(p.text || '')) tail.push('toast:enough-jobs'); });
  bus.on('mission:failed', (p) => tail.push('failed:' + p.missionId + ':' + p.reason));
  bus.on('faction:repDelta', (p) => tail.push('rep:' + p.delta + ':' + p.reason));
  const capture = (fn) => {
    const errs = [];
    const original = console.error;
    console.error = (...args) => { errs.push(args.map((x) => x?.message || String(x)).join(' ')); };
    let thrown = null;
    try { fn(); } catch (err) { thrown = err.message; } finally { console.error = original; }
    return { thrown, errs };
  };
  const snapshot = () => ({
    credits: state.player.credits, rep: state.factions.faction_mts.rep, status: mission.status,
    active: state.missions.active.map((m) => m.id + ':' + m.status),
    receipts: state.missions.receipts.map((r) => r.missionId + ':' + r.outcome + ':' + r.rewardCr + ':' + r.repDelta),
    boardedSecond: (state.missions.boards[offer2.stationId]?.slots || []).some((s) => s.id === offer2.id),
    decoyAlive: decoy?.alive ?? null, replacementAlive: replacement?.alive ?? null,
    replacementResident: replacement ? state.entities.get(replacement.id) === replacement : null,
    replacementInIndex: replacement ? state.entityIndex?.payloads?.includes(replacement) : null,
    decoyInIndex: decoy ? state.entityIndex?.payloads?.includes(decoy) : null,
    tail: [...tail],
  });
  const settle = (mode = 'complete') => {
    const { thrown, errs } = capture(() => {
      if (mode === 'fail') missions._failMission(mission, 0, 'abandoned');
      else missions._completeMission(mission, state.missions.active.indexOf(mission));
    });
    const mid = snapshot();
    const nextAction = state.missions.active.some((m) => m.sourceOfferId === offer2.id)
      ? 'already-active' : missions.acceptMission(offer2.id);
    return { thrown, errs, mid, nextAction, obs, finalActive: state.missions.active.map((m) => m.id) };
  };
  return { state, bus, missions, mission, offer2, obs, tail, capture, snapshot, settle };
}

/** The committed facts every non-reentrant arm must match exactly (control-verbatim). */
function assertD3CommittedCompletion(result) {
  assert.equal(result.thrown, null, 'nothing propagates out of the settlement');
  assert.equal(result.mid.credits, 5700, 'wallet: 5000 + 700 reward, paid once');
  assert.equal(result.mid.rep, 503, 'standing: 500 + 3 completion rep, applied once');
  assert.equal(result.mid.status, 'completed');
  assert.deepEqual(result.mid.active, [], 'the settled row left the log');
  assert.deepEqual(result.mid.receipts, ['m_1:completed:700:4'],
    'one completed receipt (receipt repDelta is specRep round(3 * 1.4) = 4; factions applies it scaled to the observed +3)');
  assert.equal(result.nextAction, true, 'the next ordinary acceptance succeeds');
  assert.deepEqual(result.finalActive, ['m_2']);
}

test('D3 control: an unrelated observer sees the committed completion exactly once', () => {
  const world = d3MissionWorld('control');
  const result = world.settle();
  assert.equal(result.obs.calls, 1);
  assert.deepEqual(result.errs, []);
  assertD3CommittedCompletion(result);
  assert.deepEqual(result.mid.tail, ['grant:mission:m_1:700', 'completed:m_1']);
});

test('D3(a): a throwing mission:completed observer (registered before factions) cannot corrupt receipt, wallet or standing', () => {
  const result = d3MissionWorld('throw-completed').settle();
  assert.equal(result.obs.calls, 1);
  assert.match(result.errs.join('\n'), /\[bus\] handler error for "mission:completed": D3 throw completed/,
    'the bus logs the fault instead of propagating it');
  assertD3CommittedCompletion(result);
  assert.deepEqual(result.mid.tail, ['grant:mission:m_1:700', 'completed:m_1'],
    'later listeners in the same dispatch still ran');
});

test('D3(a): a throwing economy:grantCredits observer (registered before economy) still lets the wallet be paid once', () => {
  const result = d3MissionWorld('throw-grant').settle();
  assert.equal(result.obs.calls, 1);
  assert.match(result.errs.join('\n'), /\[bus\] handler error for "economy:grantCredits": D3 throw grant/);
  assertD3CommittedCompletion(result);
});

test('D3(c): an observer that unsubscribes itself mid-dispatch keeps the first settlement and never fires again', () => {
  const world = d3MissionWorld('unsub-self');
  const result = world.settle();
  assert.equal(result.obs.calls, 1);
  assertD3CommittedCompletion(result);
  const second = world.state.missions.active.find((m) => m.sourceOfferId === world.offer2.id);
  assert.ok(second, 'second contract accepted as the next action');
  const { thrown } = world.capture(() => world.missions._completeMission(second, 0));
  assert.equal(thrown, null);
  assert.equal(world.obs.calls, 1, 'self-unsubscribe persisted across the next settlement');
  assert.equal(world.state.player.credits, 6400, 'second settlement still pays, once');
  assert.equal(world.state.factions.faction_mts.rep, 506);
  assert.equal(world.state.missions.receipts.length, 2);
  assert.equal(world.tail.filter((t) => t.startsWith('completed:')).length, 2, 'unrelated observers still fire');
});

test('D3(b): reentrant accept during economy:grantCredits is refused at the capacity preflight, stays boarded, and succeeds on retry', () => {
  const result = d3MissionWorld('reenter-grant').settle();
  assert.equal(result.obs.calls, 1);
  assert.deepEqual(result.obs.notes, ['grantAccept=false activeDuring=m_1:completed'],
    'mid-settlement the completing row still holds the only slot (maxActive=1), so the preflight refuses before any mutation');
  assert.equal(result.mid.boardedSecond, true, 'the refused offer was not consumed');
  assertD3CommittedCompletion(result);
  assert.deepEqual(result.mid.tail, ['toast:enough-jobs', 'grant:mission:m_1:700', 'completed:m_1']);
});

test('D3(b): reentrant accept during mission:completed succeeds after commitment, and re-settling the row pays nothing twice', () => {
  const result = d3MissionWorld('reenter-completed').settle();
  assert.equal(result.obs.calls, 1);
  assert.deepEqual(result.obs.notes, ['completedAccept=true activeDuring=m_2:active', 'afterRecomplete=1:1'],
    'by announcement time the row is already removed, so the slot is free; a second _completeMission no-ops on status');
  assert.equal(result.thrown, null);
  assert.equal(result.mid.credits, 5700, 'no double payment from the reentrant re-settle');
  assert.equal(result.mid.rep, 503);
  assert.deepEqual(result.mid.receipts, ['m_1:completed:700:4']);
  assert.deepEqual(result.mid.active, ['m_2:active']);
  assert.equal(result.nextAction, 'already-active');
});

test('D3(d): an observer that retires a body during mission:completed leaves the replacement resident and the settlement intact', () => {
  const result = d3MissionWorld('retire-body').settle();
  assert.equal(result.obs.calls, 1);
  assert.deepEqual(result.obs.notes, ['removed=true replId=1 decoyId=1'], 'the observer retired the decoy and the allocator reused its id');
  assert.equal(result.mid.decoyAlive, false);
  assert.equal(result.mid.replacementAlive, true);
  assert.equal(result.mid.replacementResident, true, 'the replacement body is the resident for the reused id');
  assert.equal(result.mid.replacementInIndex, true);
  assert.equal(result.mid.decoyInIndex, false);
  assertD3CommittedCompletion(result);
});

test('D3(a): a throwing faction:repDelta observer during failure settlement cannot un-receipt or un-penalise it', () => {
  const result = d3MissionWorld('throw-rep-on-fail').settle('fail');
  assert.equal(result.obs.calls, 1);
  assert.match(result.errs.join('\n'), /\[bus\] handler error for "faction:repDelta": D3 throw rep/);
  assert.equal(result.thrown, null);
  assert.equal(result.mid.credits, 5000, 'failure pays nothing');
  assert.equal(result.mid.rep, 497, 'standing: 500 - 3 failure penalty, applied once despite the thrower ahead of factions');
  assert.equal(result.mid.status, 'failed');
  assert.deepEqual(result.mid.active, []);
  assert.deepEqual(result.mid.receipts, ['m_1:failed:0:-3']);
  assert.deepEqual(result.mid.tail, ['rep:-3:mission_failed:cargo_delivery', 'failed:m_1:abandoned']);
  assert.equal(result.nextAction, true, 'the freed slot accepts the next contract');
});
