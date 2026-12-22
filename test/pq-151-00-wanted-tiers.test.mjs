// PQ-151.00 — four WANTED tiers named from existing heat levels; scan slips the
// search zone; bounty posts a hunter that arrives from a reserve point (no teleport).
import assert from 'node:assert/strict';
import test from 'node:test';

import { audio } from '../src/audio/audioSystem.js';
import { physics } from '../src/core/physics.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { reserveArrivalPoint } from '../src/law/authorityResponse.js';
import { deriveBandEventKeys } from '../src/systems/bandRadio.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { bountyHunt } from '../src/systems/bountyHunt.js';
import { flightV3 } from '../src/systems/flightV3.js';
import {
  heat,
  heatLevelFor,
  wantedTierFor,
  wantedTierInfo,
  WANTED_TIER,
  WANTED_TIER_INFO,
  THRESHOLD,
} from '../src/systems/heat.js';
import { lawSecurity, wantedWarrantFor } from '../src/systems/lawSecurity.js';
import {
  authorityOffenceLadder,
  authorityResponsePolicy,
  lawResponseTierFor,
  LAW_RESPONSE_TIER,
  OFFENCE_LADDER_RUNG,
} from '../src/law/authorityResponse.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { FENCES, fenceAppearsAt, fenceDealShape, fenceForStation } from '../src/data/fences.js';
import { dockDenyReason } from '../src/data/dockDeny.js';
import { wantedDockedHead, wantedKindText, wantedReasonText } from '../src/ui/wantedReason.js';
import { economyContracts } from '../src/systems/economyContracts.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';
import { actions } from '../src/systems/actions.js';

const SEED_SCAN = 15100;
const SEED_BOUNTY = 15102;
const SECTOR = 'sector_helios_prime';

function boot(seed, systems = [heat, lawSecurity, bountyHunt, spawnBudget]) {
  const sim = createSimulation({ seed, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR;
  if (!state.world.sectors) state.world.sectors = {};
  state.world.sectors[SECTOR] = { id: SECTOR, factionId: 'faction_scn', security: 0.9, tier: 0 };
  state.player.heat = 0;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  // The Helios station body, parked far off the crime scene so it resolves public-id
  // lookups (the ladder fine desk) without opening a jurisdiction at the fight.
  sim.spawn({
    type: 'station', team: 2, factionId: 'faction_scn', pos: { x: 5000, z: 5000 }, radius: 90,
    data: { stationId: 'station_helios', name: 'Helios Station' },
  });
  const changes = [];
  bus.on('heat:changed', (p) => changes.push(p));
  const warrants = [];
  bus.on('law:wantedWarrantPosted', (p) => warrants.push(p));
  const fines = [];
  bus.on('law:fineAssessed', (p) => fines.push(p));
  const dispatches = [];
  bus.on('law:dispatchStarted', (p) => dispatches.push(p));
  const escapes = [];
  bus.on('heat:escaped', (p) => escapes.push(p));
  const radio = [];
  bus.on('comms:popup', (p) => radio.push(p));
  // What the Static is told when the search ends: only the clearing packet, or the radio's own event.
  const cleanKeys = [];
  bus.on('heat:changed', (p) => {
    if (p.wantedCrossed && !p.wanted) cleanKeys.push(...deriveBandEventKeys('heat:changed', p, state));
  });
  bus.on('band:lostWantedSearch', (p) => cleanKeys.push(...deriveBandEventKeys('band:lostWantedSearch', p, state)));
  return {
    sim, state, bus, player, changes, warrants, fines, dispatches, escapes, radio, cleanKeys,
    heat: sim.registry.get('heat'),
    law: sim.registry.get('lawSecurity'),
    hunt: sim.registry.get('bountyHunt'),
  };
}

function clearStings(changes) {
  const stings = [];
  const host = Object.create(audio);
  host.play = (recipeId) => stings.push(recipeId);
  for (const packet of changes) {
    if (packet.wantedCrossed && !packet.wanted) host._onHeatChanged(packet);
  }
  return stings;
}

function withLawfulEye(sim, state, emit) {
  const player = state.entities && state.entities.get(state.playerId);
  const pos = player && player.pos ? player.pos : { x: 0, z: 0 };
  const eye = sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_scn',
    pos: { x: pos.x + 30, z: pos.z },
    hull: 80, hullMax: 80, radius: 8,
    data: { ai: { lawful: true }, witnessEye: true },
  });
  emit();
  eye.alive = false;
  eye.hull = 0;
}

function killCivilian(sim, state, id = 404) {
  withLawfulEye(sim, state, () => sim.bus.emit('entity:killed', {
    id,
    killerId: state.playerId,
    type: 'ship',
    victimClass: 'ship',
    factionId: 'faction_free',
    factionLawful: false,
    targetHostileToPlayer: false,
  }));
}

function killLawman(sim, state, id = 505) {
  withLawfulEye(sim, state, () => sim.bus.emit('entity:killed', {
    id,
    killerId: state.playerId,
    type: 'ship',
    victimClass: 'ship',
    factionId: 'faction_scn',
    factionLawful: true,
    targetHostileToPlayer: false,
  }));
}

function liveHunters(state) {
  return (state.entityList || []).filter((e) => (
    e && e.alive !== false && e.data && e.data.bountyHunt && e.data.bountyHunt.role === 'hunter'
  ));
}

test('four WANTED tiers are named from existing heat levels', () => {
  assert.equal(wantedTierFor(0), WANTED_TIER.NONE);
  assert.equal(wantedTierFor(THRESHOLD - 0.01), WANTED_TIER.NONE);
  assert.equal(wantedTierFor(THRESHOLD), WANTED_TIER.SCAN);
  assert.equal(heatLevelFor(THRESHOLD), 1);
  assert.equal(wantedTierFor(0.20), WANTED_TIER.SCAN);
  assert.equal(wantedTierFor(0.21), WANTED_TIER.BOUNTY);
  assert.equal(heatLevelFor(0.21), 2);
  assert.equal(wantedTierFor(0.40), WANTED_TIER.BOUNTY);
  assert.equal(wantedTierFor(0.41), WANTED_TIER.NETS);
  assert.equal(wantedTierFor(0.80), WANTED_TIER.NETS);
  assert.equal(wantedTierFor(0.81), WANTED_TIER.IMPOUND);
  assert.equal(wantedTierFor(1), WANTED_TIER.IMPOUND);

  assert.equal(WANTED_TIER_INFO.scan.label, 'fine/scan');
  assert.equal(WANTED_TIER_INFO.bounty.label, 'bounty/hunters');
  assert.equal(WANTED_TIER_INFO.nets.label, 'nets/wedges');
  assert.equal(WANTED_TIER_INFO.impound.label, 'impound/heist');
  assert.equal(WANTED_TIER_INFO.scan.escape, 'leave_search_zone');
  assert.equal(WANTED_TIER_INFO.bounty.escape, 'leave_search_zone');
  assert.equal(WANTED_TIER_INFO.scan.playable, true);
  assert.equal(WANTED_TIER_INFO.bounty.playable, true);
  assert.equal(WANTED_TIER_INFO.nets.playable, true, 'nets/wedges is a posted checkpoint with a physical break');
  assert.equal(WANTED_TIER_INFO.impound.playable, true, 'impound/heist is a yard with pay, work, and steal-back');
});

test('OUTLAW-HOUR ladder policy: hail+fine, one patrol, then full — only at security >= 0.9', () => {
  assert.deepEqual(
    { rung: authorityOffenceLadder(0.98, 1).rung, cap: authorityResponsePolicy(0.98, 1).responderCap },
    { rung: OFFENCE_LADDER_RUNG.HAIL_FINE, cap: 0 });
  assert.equal(authorityOffenceLadder(0.98, 1).fineOffered, true);
  assert.equal(authorityOffenceLadder(0.98, 1).dispatchAllowed, false);
  assert.equal(authorityResponsePolicy(0.98, 2).responderCap, 1, 'second offence: one patrol');
  assert.equal(authorityResponsePolicy(0.98, 2).reserveAllowed, false, 'the one patrol is not a reserve wave');
  assert.equal(authorityResponsePolicy(0.98, 3).responderCap, 3, 'third offence: the full response');
  assert.equal(authorityResponsePolicy(0.98, 3).reserveAllowed, true);
  // the tier never climbs past hail on the first priced offence, whatever the scalar says
  assert.equal(lawResponseTierFor(0.9, { security: 0.98, offenceCount: 1 }), LAW_RESPONSE_TIER.HAIL);
  assert.equal(lawResponseTierFor(0.9, { security: 0.98, offenceCount: 2 }), LAW_RESPONSE_TIER.INTERCEPT);
  assert.equal(lawResponseTierFor(0.9, { security: 0.98, offenceCount: 3 }), LAW_RESPONSE_TIER.INTERCEPT);
  // lower security keeps today's behaviour at every count
  assert.equal(authorityOffenceLadder(0.89, 1).applies, false);
  assert.equal(authorityResponsePolicy(0.89, 1).responderCap, 3);
  assert.equal(lawResponseTierFor(0.9, { security: 0.42, offenceCount: 1 }), LAW_RESPONSE_TIER.INTERCEPT);
  // no count supplied: standing policy, byte-identical for existing callers
  assert.equal(authorityResponsePolicy(0.95).responderCap, 3);
  assert.equal(authorityResponsePolicy(0.5).responderCap, 2);
  assert.equal(authorityResponsePolicy(0.2).responderCap, 1);
  assert.equal(lawResponseTierFor(0.9), LAW_RESPONSE_TIER.INTERCEPT);
});

test(`seed ${SEED_SCAN}: scan-tier escape is leave the search zone so heat drops`, () => {
  const { sim, state, player, changes, fines, escapes, radio, cleanKeys } = boot(SEED_SCAN);
  killCivilian(sim, state);

  assert.ok(state.player.heat >= THRESHOLD, `civilian kill heat ${state.player.heat} must cross WANTED`);
  assert.equal(state.player.wantedTier, WANTED_TIER.SCAN);
  assert.equal(wantedTierFor(state.player.heat), WANTED_TIER.SCAN);
  assert.equal(state.player.heatZone.active, true);
  assert.ok(state.player.heatZone.radius > 0);
  assert.equal(changes.at(-1).tier, WANTED_TIER.SCAN);
  assert.equal(changes.at(-1).escape, 'leave_search_zone');
  assert.equal(liveHunters(state).length, 0, 'scan band must not post a hunter');

  // OUTLAW-HOUR ladder rung 1 (Helios security 0.98): the first priced offence offers the
  // fine on the spot and counts exactly one offence on the heat ledger.
  assert.equal(state.player.heatOffenceCount, 1);
  const fineOffer = fines.find((f) => f.offer === true);
  assert.ok(fineOffer, 'first priced offence in a >=0.9 sector offers the fine');
  assert.equal(fineOffer.amount, 150 + 100 * heatLevelFor(state.player.heat));
  // The offer is real: the law desk materialized a payable fineOffer row for it.
  const liveOffer = state.lawSecurity && state.lawSecurity.fineOffer;
  assert.ok(liveOffer, 'a payable fine row exists on the law desk');
  assert.equal(liveOffer.stationId, fineOffer.stationId);
  assert.equal(liveOffer.amount, fineOffer.amount);
  assert.equal(liveOffer.status, 'offered');
  assert.equal(
    lawResponseTierFor(state.player.heat, { security: 0.98, offenceCount: 1 }),
    LAW_RESPONSE_TIER.HAIL, 'rung 1 never climbs past hail');

  const raised = state.player.heat;
  player.pos.x = state.player.heatZone.center.x + state.player.heatZone.radius + 80;
  player.pos.z = state.player.heatZone.center.z;
  const waitS = (state.player.heatZone.clearAfterS || 5) + 1;
  for (let i = 0; i < Math.ceil(waitS / SIM_DT); i++) sim.step();

  assert.ok(state.player.heat < raised, 'leaving the search zone must drop heat');
  assert.equal(state.player.heat, 0, 'scan-tier escape clears the one-level search');
  assert.equal(state.player.wantedTier, WANTED_TIER.NONE);
  assert.equal(state.player.heatZone.active, false);

  // The only eye is dead. The fixer calls and the bell replaces the ordinary clear sting.
  assert.equal(escapes.length, 1, 'getting away is announced once');
  assert.equal(escapes[0].unseen, true);
  assert.ok(radio.some((p) => p.sender === 'Maren Vell' && p.text === 'Lost them.'), 'the fixer says Lost them. on the radio');
  assert.deepEqual(clearStings(changes), ['sfx_escape_bell']);
  assert.deepEqual(cleanKeys, ['player.lost_wanted_search'], 'the Static still hears the search was lost');
  assert.ok(state.player.heatEscapeBonus, 'the next fence job earns its tenth');
  sim.dispose();
});

test('a patrol still in sight leaves the ordinary clear sting and no fixer call', () => {
  const { sim, state, player, changes, escapes, radio } = boot(SEED_SCAN);
  try {
    killCivilian(sim, state);
    const zone = state.player.heatZone;
    player.pos.x = zone.center.x + zone.radius + 80;
    withLawfulEye(sim, state, () => sim.runTicks(Math.ceil((zone.clearAfterS + 3) / SIM_DT)));
    assert.equal(state.player.heat, 0);
    assert.deepEqual(clearStings(changes), ['sfx_wanted_clear']);
    assert.equal(escapes.length, 0);
    assert.equal(radio.some((p) => p.sender === 'Maren Vell'), false);
    assert.ok(!state.player.heatEscapeBonus);
  } finally {
    sim.dispose();
  }
});

test('OUTLAW-HOUR: eight unseen seconds inside a rock field starts the search timer', () => {
  const { sim, state, player, escapes } = boot(SEED_SCAN);
  killCivilian(sim, state);
  assert.ok(state.player.heat > 0);

  // Inside the search circle (center at the crime scene, radius 1200) but inside the
  // authored Helios starter field cluster — unseen: the witness eye is dead.
  player.pos.x = 720;
  player.pos.z = -260;
  const raised = state.player.heat;
  for (let i = 0; i < Math.ceil(7 / SIM_DT); i++) sim.step();
  assert.equal(state.player.heat, raised, 'seven hidden seconds have not started the timer yet');
  assert.equal(escapes.length, 0);
  // Past eight seconds the timer runs and the level-1 search expires.
  for (let i = 0; i < Math.ceil(9 / SIM_DT); i++) sim.step();
  assert.equal(state.player.heat, 0, 'hiding in the rocks expires the search');
  assert.equal(escapes.length, 1);
  assert.ok(state.player.heatEscapeBonus);
  sim.dispose();
});

test('OUTLAW-HOUR ladder dispatch: first assault episode hails only, second sends one patrol, third the full three', () => {
  // Hand-built world (the law-one-ladder pattern): heat + lawSecurity on one bus, a lawful
  // station, a protected hauler, and three live patrols in range. Prior offences are seeded
  // on heat's durable ledger (the receipt path's writes); each volley then prices its own
  // episode through the REAL witnessed-assault producer, so rung 1 starts from no count at
  // all — shooting first is what writes the first offence.
  function ladderBoot(offenceCount) {
    const mk = (id, x, z, extra = {}) => ({
      id, type: 'ship', alive: true, team: 2, pos: { x, z }, vel: { x: 0, z: 0 }, radius: 8,
      hull: 80, hullMax: 80, ...extra,
      data: { ai: {}, combat: {}, intent: {}, ...(extra.data || {}) },
    });
    const playerEnt = {
      id: 1, type: 'ship', alive: true, team: 0, pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 }, radius: 8,
      data: { ai: {}, combat: {}, intent: {} },
    };
    const hauler = { ...mk(2, 60, 0), factionId: 'faction_civ', data: { ai: {}, combat: {}, intent: {}, role: 'hauler' } };
    const patrols = [7, 8, 9].map((id, i) => ({
      ...mk(id, 200 + i * 40, 0), factionId: 'faction_scn',
      data: { ai: { lawful: true }, combat: {}, intent: {} },
    }));
    const station = {
      id: 3, type: 'station', alive: true, team: 2, pos: { x: 0, z: 0 }, radius: 90,
      factionId: 'faction_scn', data: { stationId: 'station_helios', dockRadius: 72 },
    };
    const entities = new Map([playerEnt, hauler, station, ...patrols].map((e) => [e.id, e]));
    const state = {
      mode: 'flight', tick: 600, simTime: 10, playerId: 1,
      player: { heat: 0, heatOffenceCount: offenceCount },
      story: { beatIndex: 5 },
      world: { currentSectorId: SECTOR, sectors: {} },
      factions: {}, entities, entityList: [...entities.values()], ui: {}, settings: { gameplay: {} },
    };
    const handlers = {};
    const bus = {
      on(name, fn) { (handlers[name] || (handlers[name] = [])).push(fn); return () => {}; },
      emit(name, payload) { for (const fn of handlers[name] || []) fn(payload); },
    };
    const dispatches = [];
    bus.on('law:dispatchStarted', (p) => dispatches.push(p));
    const heatSys = Object.create(heat);
    heatSys.init({ state, bus, registry: { get: () => null }, helpers: {} });
    lawSecurity.init({ state, bus, helpers: {} });
    const stepS = (s) => {
      for (let i = 0; i < Math.round(s * 60); i++) {
        state.simTime += 1 / 60;
        state.tick += 1;
        lawSecurity.update(1 / 60, state);
        heatSys.update(1 / 60, state);
      }
    };
    return { state, bus, dispatches, stepS };
  }
  function sustainedFire(h) {
    for (let i = 0; i < 16; i++) {
      h.bus.emit('combat:fire', { ownerId: 1, attackerId: 1, targetId: 2 });
      h.bus.emit('combat:damage', {
        targetId: 2, attackerId: 1, amount: 8, applied: 8, type: 'kinetic',
        factionId: null, factionLawful: false, targetHostileToPlayer: false,
      });
      h.stepS(0.5);
    }
  }

  const first = ladderBoot(undefined);
  sustainedFire(first);
  assert.ok(first.state.player.heat >= THRESHOLD, 'first-offence sustained fire still convicts heat');
  assert.equal(first.state.player.heatOffenceCount, 1,
    'the first witnessed-assault episode prices exactly one offence (no seeded count)');
  first.stepS(8);
  assert.equal(first.dispatches.length, 0, 'rung 1: hail and the fine, never a dispatch');
  // The spot fine is payable from the lane: the desk row exists and paying it clears heat.
  const laneOffer = first.state.lawSecurity && first.state.lawSecurity.fineOffer;
  assert.ok(laneOffer, 'rung 1 materializes a payable fine row in flight');
  assert.equal(laneOffer.stationId, 'station_helios');
  first.state.player.credits = 99999;
  first.bus.emit('law:fineChoice', { choice: 'pay', stationId: 'station_helios' });
  assert.equal(first.state.player.heat, 0, 'paying the lane fine clears the warrant');

  const second = ladderBoot(1);
  sustainedFire(second);
  assert.equal(second.state.player.heatOffenceCount, 2, 'a fresh episode after one prior offence prices the second');
  second.stepS(8);
  assert.equal(second.dispatches.length, 1, 'rung 2 dispatches');
  assert.equal(second.dispatches[0].responderCap, 1);
  assert.equal(second.dispatches[0].responderIds.length, 1, 'exactly one patrol on the second offence');

  const third = ladderBoot(2);
  sustainedFire(third);
  third.stepS(8);
  assert.equal(third.dispatches.length, 1, 'rung 3 dispatches');
  assert.equal(third.dispatches[0].responderCap, 3);
  assert.equal(third.dispatches[0].responderIds.length, 3, 'the full response on the third offence');
});

test(`seed ${SEED_BOUNTY}: bounty-tier posts a hunter that arrives from a reserve point`, () => {
  const { sim, state, player, changes, warrants } = boot(SEED_BOUNTY);
  // Two prior priced offences on the ledger: this kill is the third, so the full rung posts
  // the standing bounty hunter (rungs 1-2 hold the spawned hunters — see the ladder case).
  state.player.heatOffenceCount = 2;
  killLawman(sim, state);
  sim.step();
  if (sim.registry.get('bountyHunt')) sim.registry.get('bountyHunt').update(SIM_DT, state);

  assert.equal(state.player.wantedTier, WANTED_TIER.BOUNTY);
  assert.equal(wantedTierInfo(state.player.heat).label, 'bounty/hunters');
  assert.equal(changes.at(-1).tier, WANTED_TIER.BOUNTY);

  const warrant = wantedWarrantFor(state);
  assert.ok(warrant, 'lawSecurity posts a player warrant in the bounty band');
  assert.equal(warrant.targetId, state.playerId);
  assert.equal(warrant.tier, WANTED_TIER.BOUNTY);
  assert.equal(warrants.length, 1);

  const hunters = liveHunters(state);
  assert.equal(hunters.length, 1, 'exactly one warrant hunter');
  const hunter = hunters[0];
  assert.equal(hunter.id, warrant.hunterId);
  assert.equal(hunter.data.contractTargetId, state.playerId);
  assert.equal(hunter.data.wantedWarrant, true);
  assert.equal(hunter.data.missionPinned, true);
  assert.equal(hunter.data.bountyHunt.pursuing, true);

  const expected = reserveArrivalPoint({
    anchor: state.player.heatZone.center,
    aggressorPos: player.pos,
    jurisdictionRadius: state.player.heatZone.radius,
    seed: SEED_BOUNTY,
    incidentId: warrant.contractId,
  });
  assert.deepEqual({ x: hunter.pos.x, z: hunter.pos.z }, expected);
  const dist = Math.hypot(hunter.pos.x - player.pos.x, hunter.pos.z - player.pos.z);
  assert.ok(dist >= 900, `hunter must fly from somewhere (dist ${dist}), not spawn on the player`);
  assert.ok(hunter.maxSpeed > 0 && hunter.thrust > 0, 'warrant hunter is a flyable hull');
  assert.equal(hunter.vel.x, 0);
  assert.equal(hunter.vel.z, 0);
  sim.dispose();
});

test(`seed ${SEED_BOUNTY}: warrant hunter flies inward from the reserve point`, async () => {
  const sim = createSimulation({
    seed: SEED_BOUNTY,
    systems: [
      heat, lawSecurity, bountyHunt, spawnBudget,
      createTacticalAISystem({ seed: SEED_BOUNTY }),
      actions, flightV3, aiPorts, physics,
    ],
  });
  const { state } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.settings.gameplay.aiBackend = 'sg06-tactical';
  if (!state.input.actions) state.input.actions = { brake: false, autopursuit: false };
  state.world.currentSectorId = SECTOR;
  if (!state.world.sectors) state.world.sectors = {};
  state.world.sectors[SECTOR] = { id: SECTOR, factionId: 'faction_scn', security: 0.9, tier: 0 };
  state.player.heat = 0;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 8, mass: 28,
    thrust: 40, turnRate: 2.2, maxSpeed: 80, drag: 1.25,
  });
  state.playerId = player.id;
  const physicsSys = sim.registry.get('physics');
  assert.equal(await physicsSys.prepareBackend(state), true, 'rapier-dynamic should initialize');

  state.player.heatOffenceCount = 2; // third offence: the full rung posts the hunter
  killLawman(sim, state);
  sim.step();
  const hunter = liveHunters(state)[0];
  assert.ok(hunter, 'bounty band must post the hunter before we measure the flight');
  const warrantArrival = { x: hunter.pos.x, z: hunter.pos.z };
  const startDist = Math.hypot(hunter.pos.x - player.pos.x, hunter.pos.z - player.pos.z);
  assert.ok(startDist >= 900, `start dist ${startDist} must be a reserve arrival, not a teleport`);

  for (let i = 0; i < 480; i++) sim.step();
  const endDist = Math.hypot(hunter.pos.x - player.pos.x, hunter.pos.z - player.pos.z);
  const moved = Math.hypot(hunter.pos.x - warrantArrival.x, hunter.pos.z - warrantArrival.z);
  assert.ok(moved > 40, `hunter must leave the reserve point (moved ${moved.toFixed(1)})`);
  assert.ok(endDist >= 900, `hunter must not teleport onto the player (end ${endDist.toFixed(1)})`);
  assert.ok(endDist < startDist - 20, `hunter must close from ${startDist.toFixed(1)} to ${endDist.toFixed(1)}`);
  if (typeof physicsSys._disableSg02DynamicAuthority === 'function') {
    physicsSys._disableSg02DynamicAuthority();
  }
  sim.dispose();
});

test(`seed ${SEED_BOUNTY}: leaving the search zone drops bounty to scan and the hunter breaks off`, () => {
  const { sim, state, player } = boot(SEED_BOUNTY);
  state.player.heatOffenceCount = 2; // third offence: the full rung posts the hunter
  killLawman(sim, state);
  sim.step();
  if (sim.registry.get('bountyHunt')) sim.registry.get('bountyHunt').update(SIM_DT, state);

  assert.equal(state.player.wantedTier, WANTED_TIER.BOUNTY);
  const hunter = liveHunters(state)[0];
  assert.ok(hunter, 'bounty band posts a hunter before the slip');
  assert.equal(hunter.data.bountyHunt.pursuing, true);

  const zone = state.player.heatZone;
  player.pos.x = zone.center.x + zone.radius + 80;
  player.pos.z = zone.center.z;
  const waitS = (zone.clearAfterS || 6) + 1;
  for (let i = 0; i < Math.ceil(waitS / SIM_DT) + 2; i++) sim.step();

  assert.equal(state.player.wantedTier, WANTED_TIER.SCAN, 'one zone-leave drops the bounty band, not a purchase');
  assert.equal(wantedWarrantFor(state), null, 'the warrant ends when the band drops');
  const slipped = state.entities.get(hunter.id);
  assert.ok(slipped && slipped.alive !== false, 'the hunter does not teleport away');
  assert.equal(slipped.data.bountyHunt.pursuing, false, 'the hunter breaks off after the slip');
  sim.dispose();
});

test('OUTLAW-HOUR ladder holds the spawned hunters: first and second offences post no warrant, sweep or coverage hunter', () => {
  const spawnedTags = (state) => (state.entityList || [])
    .filter((e) => e && e.alive !== false && e.data
      && ['wanted_warrant', 'wanted_sweep', 'highsec_warrant'].includes(e.data.missionTag))
    .map((e) => e.data.missionTag);

  const first = boot(SEED_BOUNTY);
  try {
    killLawman(first.sim, first.state); // first priced offence, bounty-band heat
    assert.equal(first.state.player.heatOffenceCount, 1);
    assert.equal(wantedTierFor(first.state.player.heat), WANTED_TIER.BOUNTY,
      'the heat band is unchanged — only the response is held');
    for (let i = 0; i < 120; i++) first.sim.step();
    assert.equal(wantedWarrantFor(first.state), null, 'rung 1 posts no warrant hunter');
    assert.deepEqual(spawnedTags(first.state), [], 'rung 1 posts no sweep or coverage hunter either');
    assert.equal(first.state.lawSecurity.highSecWantedS || 0, 0, 'the coverage clock never starts on rung 1');
  } finally { first.sim.dispose(); }

  const second = boot(SEED_BOUNTY);
  try {
    second.state.player.heatOffenceCount = 1; // one prior offence; this kill prices the second
    killLawman(second.sim, second.state);
    assert.equal(second.state.player.heatOffenceCount, 2);
    assert.equal(wantedTierFor(second.state.player.heat), WANTED_TIER.BOUNTY);
    for (let i = 0; i < 120; i++) second.sim.step();
    assert.equal(wantedWarrantFor(second.state), null, 'rung 2 posts no warrant hunter — the one patrol is all');
    assert.deepEqual(spawnedTags(second.state), [], 'rung 2 posts no sweep or coverage hunter either');
  } finally { second.sim.dispose(); }
});

test('OUTLAW-HOUR: a first offence below the WANTED gate offers no fine anywhere', () => {
  const { sim, state, fines } = boot(SEED_SCAN);
  try {
    const heatSys = sim.registry.get('heat');
    const applied = heatSys.applyIncidentReceipt({
      accepted: true, source: 'lawSecurity', offenderStableId: 'player',
      validatedCrime: true, incidentReceiptId: 'law:outlaw-hour-small',
      kind: 'reckless_kill', victimClass: 'fighter', stationId: 'station_helios',
    });
    assert.equal(applied.applied, true);
    assert.equal(state.player.heatOffenceCount, 1, 'the priced offence still counts');
    assert.ok(state.player.heat < THRESHOLD, 'a fighter reckless kill stays suspicion');
    assert.equal(fines.filter((f) => f.offer === true).length, 0,
      'no warrant, no "fine on a none warrant" toast');
    assert.ok(!(state.lawSecurity && state.lawSecurity.fineOffer), 'no payable row is written');
  } finally { sim.dispose(); }
});

test('OUTLAW-HOUR: shooting a ship and then killing it is one offence, not two', () => {
  const { sim, state } = boot(SEED_SCAN);
  try {
    const heatSys = sim.registry.get('heat');
    sim.bus.emit('law:witnessedAssault', { victimId: 2, stationId: 'station_helios' });
    assert.equal(state.player.heatOffenceCount, 1, 'the opening volley prices the offence');
    state.simTime += 2; // the killing shot lands inside the same episode
    heatSys.applyIncidentReceipt({
      accepted: true, source: 'lawSecurity', offenderStableId: 'player',
      validatedCrime: true, incidentReceiptId: 'law:outlaw-hour-same-act',
      kind: 'unlawful_kill', victimClass: 'hauler', stationId: 'station_helios',
    });
    assert.equal(state.player.heatOffenceCount, 1, 'the kill closes the same act: still the first rung');
    state.simTime += 60; // a later, separate killing is a new offence
    heatSys.applyIncidentReceipt({
      accepted: true, source: 'lawSecurity', offenderStableId: 'player',
      validatedCrime: true, incidentReceiptId: 'law:outlaw-hour-new-act',
      kind: 'unlawful_kill', victimClass: 'hauler', stationId: 'station_helios',
    });
    assert.equal(state.player.heatOffenceCount, 2);
  } finally { sim.dispose(); }
});

test('OUTLAW-HOUR: caught with contraband on a Helios scan is a first offence: hail and fine', () => {
  const { sim, state, fines } = boot(SEED_SCAN);
  try {
    sim.bus.emit('contraband:scanned', { found: true, stationId: 'station_helios' });
    assert.equal(state.player.heatOffenceCount, 1, 'the bust prices an offence on the ladder');
    assert.ok(state.player.heat >= THRESHOLD, 'a bust is a live warrant');
    assert.ok(fines.some((f) => f.offer === true), 'the fine is offered on the spot');
  } finally { sim.dispose(); }
});

test('OUTLAW-HOUR: a seventh fence at Helios, gated on the 47-A turn-in, posting one sealed crate to Ceres', () => {
  assert.equal(FENCES.length, 7);
  const maren = fenceForStation('station_helios');
  assert.ok(maren, 'Helios Station bar has a fence');
  assert.equal(maren.factionId, 'faction_quiet');
  assert.equal(maren.quirk.fixer, true);

  const bare = { economyContracts: {} };
  assert.equal(fenceAppearsAt(bare, maren), false, 'no 47-A turn-in, no Maren');
  const turnedIn = {
    economyContracts: {
      massScale: { completed: { eco_mass_scale_weight_audit_station_helios: true }, slips: {} },
    },
  };
  assert.equal(fenceAppearsAt(turnedIn, maren), true, 'the completed 47-A job brings her out');
  const filed = {
    economyContracts: {
      massScale: {
        completed: {},
        slips: { s1: { kind: 'weight_audit', filedAtStations: { station_helios: { outcome: 'mass_discrepancy_filed' } } } },
      },
    },
  };
  assert.equal(fenceAppearsAt(filed, maren), true, 'or the filed Helios slip does');
  // every other fence simply exists
  assert.equal(fenceAppearsAt(bare, fenceForStation('station_smuggler')), true);

  const shape = fenceDealShape(maren, 0);
  assert.equal(shape.sealedCrate, true);
  assert.equal(shape.destStationId, 'station_ceres');
  assert.match(maren.lines.first, /Twenty tonnes on the papers, forty on the rope/,
    'her first line states the papers weight and the measured weight, not a bare twenty');
  // Trust 1 must not silence her: the sealed pin beats the trusted two-hop leg.
  const trusted = fenceDealShape(maren, 1);
  assert.equal(trusted.longLeg, false, 'a sealed-crate pin never goes two hops');
  assert.equal(trusted.destStationId, 'station_ceres');

  // Through the live producer: before the turn-in Helios hosts no fence job; after it, the
  // deniable plan is one sealed unit to Ceres at a lawful hub that never hosted one before.
  const sim = createSimulation({ seed: 4242, systems: [economyContracts] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    state.player.heat = 0.4;
    Object.assign(state.player.cargo, { capVolume: 100, capMass: 100 });
    state.world.currentSectorId = SECTOR;
    const info = { id: 'station_helios', name: 'Helios Station', sectorId: SECTOR, factionId: 'faction_scn', type: 'trade_hub', tier: 0 };
    const desk = sim.registry.get('economyContracts');
    assert.equal(desk._pressureContext(info).hostsFence, false);
    assert.equal(desk.planDeniableOffer(info, 3), null, 'pre-47-A: Maren posts nothing at Helios');
    state.economyContracts = { massScale: { completed: { eco_mass_scale_weight_audit_station_helios: true }, slips: {} } };
    assert.equal(desk._pressureContext(info).hostsFence, true, 'a fence berth is outlaw-friendly berth');
    const offer = desk.planDeniableOffer(info, 3);
    assert.ok(offer, 'post-47-A: the sealed crate posts at Helios');
    assert.equal(offer.destStationId, 'station_ceres');
    assert.equal(offer.params.cmdtyId, 'cmdty_narcotics');
    assert.equal(offer.params.qty, 1, 'one sealed crate');
    assert.equal(offer.cause.deniable.fenceId, 'fence_maren_vell');
    // Her first crate is the door into the outlaw hour: the clean scale-liar pilot gets it too.
    state.player.heat = 0;
    assert.equal(desk._fenceOffersCleanDoor(maren), true, 'a clean pilot is offered her first crate');
    const cleanOffer = desk.planDeniableOffer(info, 5);
    assert.ok(cleanOffer, 'clean pilot: the sealed crate still posts');
    assert.equal(cleanOffer.destStationId, 'station_ceres');
    assert.equal(cleanOffer.params.qty, 1);
    state.player.heat = 0.4;
    // After one clean job for her (trust 1) she still posts — to Ceres, one sealed unit.
    state.encounterDirector = {
      stats: { fences: { byId: { fence_maren_vell: { met: true, trust: 1, jobsDone: 1 } } } },
    };
    const trustedOffer = desk.planDeniableOffer(info, 4);
    assert.ok(trustedOffer, 'at trust 1 Maren still posts');
    assert.equal(trustedOffer.destStationId, 'station_ceres');
    assert.equal(trustedOffer.params.qty, 1);
    // ...but past that first job she wants the pilot hot, like every other fence.
    assert.equal(desk._fenceOffersCleanDoor(maren), false, 'trusted: no more clean crates');
  } finally {
    sim.dispose();
  }
});

test('OUTLAW-HOUR dock: level>=2 at a lawful berth takes the fine or refuses; a fence berth never bars', () => {
  const station = { id: 'station_helios', factionId: 'faction_scn' };
  const meta = { factionId: 'faction_scn', lawfulBerth: true, hostsFence: false, wantedLevel: 2, fineDueCr: 350, playerCredits: 100 };
  const refused = dockDenyReason(station, meta);
  assert.equal(refused.reason, 'wanted_fine');
  assert.match(refused.text, /350 cr/, 'the refusal says why, with the amount');
  assert.equal(dockDenyReason(station, { ...meta, playerCredits: 350 }), null,
    'can cover the fine: the berth admits and the desk takes it at the door');
  assert.equal(dockDenyReason(station, { ...meta, wantedLevel: 3, playerCredits: 99999 }).reason, 'wanted_fine',
    'nets-hot is past the desk: refused whatever the account holds');
  assert.equal(dockDenyReason(station, { ...meta, wantedLevel: 5, hostsFence: true }), null,
    'a fence berth is always open, at any level');
  assert.equal(dockDenyReason(station, { factionId: 'faction_scn' }), null,
    'no warrant stamp (every other caller): unchanged');
  assert.equal(dockDenyReason(station, { ...meta, lawfulBerth: false }), null,
    'lawless berths do not collect the fine');
});

test('OUTLAW-HOUR labels: LAW KILL reads as killed a patrol', () => {
  const packet = { incident: { kind: 'lawful_kill', incidentReceiptId: 'law:x', witnessCount: 1 } };
  assert.match(wantedReasonText(packet, null), /Killed a patrol/);
  assert.equal(wantedDockedHead(' · KILLED A PATROL'), 'Wanted for killing a patrol');
  // Through the real producer: no readable victim name, so wantedKindText returns the
  // sentence-case label and the docked head must still read 'Wanted for killing a patrol'.
  assert.equal(wantedKindText(packet, null), ' · Killed a patrol');
  assert.equal(wantedDockedHead(wantedKindText(packet, null)), 'Wanted for killing a patrol');
});

test('OUTLAW-HOUR: a clean fence job cools one heat level; an unappeared fence cools nothing', () => {
  const { sim, state } = boot(SEED_SCAN);
  try {
    state.player.heat = 0.4; // level 2, bounty
    sim.bus.emit('deniable:fenceThanked', { stationId: 'station_helios' });
    assert.equal(heatLevelFor(state.player.heat), 2, 'Maren has not appeared: no cool');
    sim.bus.emit('deniable:fenceThanked', { stationId: 'station_smuggler' });
    assert.equal(heatLevelFor(state.player.heat), 1, 'one job done for a fence cools one level');
    state.player.heat = 0.9; // impound band: never papered over
    sim.bus.emit('deniable:fenceThanked', { stationId: 'station_smuggler' });
    assert.equal(wantedTierFor(state.player.heat), WANTED_TIER.IMPOUND);
  } finally {
    sim.dispose();
  }
});

test('impound band is a playable yard world', () => {
  assert.equal(WANTED_TIER_INFO.impound.playable, true);
  assert.equal(WANTED_TIER_INFO.impound.escape, 'steal_ship_back');
  assert.equal(wantedTierFor(0.5), WANTED_TIER.NETS);
  assert.equal(wantedTierFor(0.9), WANTED_TIER.IMPOUND);
});
