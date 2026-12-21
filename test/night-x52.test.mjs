// X52 — wanted response stays local and accountable: one live incident dispatches its
// nearest responders once (nearest tie preserved), the bounty sweep replaces only its own
// tagged hulls, and a bounty warrant whose hunter is dead, culled, or gone with its sector
// keeps its sponsor without reposting — never writing on a recycled id's new occupant.
// Same hand-rolled producer harness as rc-chase-witness-run-462 (real lawSecurity + heat
// owners on the production bus contract).
import assert from 'node:assert/strict';
import test from 'node:test';
import { lawSecurity, wantedWarrantFor } from '../src/systems/lawSecurity.js';
import { heat, WANTED_TIER, wantedTierFor } from '../src/systems/heat.js';

function makeBus() {
  const listeners = new Map();
  const emitted = [];
  return {
    emitted,
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    emit(name, payload) {
      emitted.push({ name, payload });
      for (const fn of listeners.get(name) || []) fn(payload);
    },
    events(name) { return emitted.filter((e) => e.name === name).map((e) => e.payload); },
  };
}

let nextId = 1000;
function makeWorld() {
  const bus = makeBus();
  const entities = new Map();
  const entityList = [];
  const add = (e) => { entities.set(e.id, e); entityList.push(e); return e; };
  const remove = (id) => {
    entities.delete(id);
    const i = entityList.findIndex((e) => e.id === id);
    if (i >= 0) entityList.splice(i, 1);
  };
  const state = {
    entities,
    entityList,
    playerId: 1,
    player: { heat: 0, credits: 20000 },
    tick: 0,
    simTime: 0,
    mode: 'flight',
    ui: {},
    world: { currentSectorId: 'sector_test', sectors: { sector_test: { security: 0.8 } } },
    meta: { seed: 7 },
  };
  const player = add({ id: 1, type: 'ship', pos: { x: 0, z: 0 }, team: 0, data: {} });
  const station = add({
    id: 20, type: 'station', factionId: 'faction_scn', team: 1,
    pos: { x: 1000, z: 0 }, data: { stationId: 'station_test_law', name: 'Test Law Yard' },
  });
  const spawnEntity = (hull) => {
    const e = { id: ++nextId, alive: true, ...hull, pos: { ...hull.pos }, data: hull.data || {} };
    entities.set(e.id, e);
    entityList.push(e);
    return e;
  };
  const ctx = { state, bus, helpers: { spawnEntity }, registry: null };
  lawSecurity.init(ctx);
  heat.init(ctx);
  return { state, bus, add, remove, player, station, entities };
}

function bountyHeat(h) {
  h.state.player.heat = 0.3; // level 2 → WANTED_TIER.BOUNTY
  h.state.player.heatZone = { active: true, center: { x: 0, z: 0 }, radius: 1700 };
  assert.equal(wantedTierFor(h.state.player.heat), WANTED_TIER.BOUNTY);
}

// A stranger hull that now occupies a dead responder's recycled id, carrying sentinel
// fields any wrongful stand-down write would clobber.
function recycledCivilian(h, id) {
  return h.add({
    id, type: 'ship', team: 2, alive: true, pos: { x: 50, z: 50 }, hull: 100, hullMax: 100,
    data: {
      missionPinned: true, contractTargetId: 777,
      ai: { passive: false, forcePlayerTarget: true, lawful: false },
      bountyHunt: { role: 'hunter', pursuing: true, targetId: 999 },
    },
  });
}

function assertCivilianUntouched(civilian) {
  assert.equal(civilian.data.missionPinned, true, 'recycled occupant keeps its mission pin');
  assert.equal(civilian.data.contractTargetId, 777, 'recycled occupant keeps its contract target');
  assert.equal(civilian.data.ai.passive, false, 'recycled occupant is not stood down');
  assert.equal(civilian.data.ai.forcePlayerTarget, true, 'recycled occupant keeps its helm');
  assert.equal(civilian.data.bountyHunt.pursuing, true, 'recycled occupant keeps pursuing');
  assert.equal(civilian.data.bountyHunt.targetId, 999, 'recycled occupant keeps its target');
}

test('one live incident dispatches the nearest responders once, tie preserved', () => {
  const h = makeWorld();
  // Equidistant lawful patrols either side of the anchor station: the tie breaks by
  // stable id (41 before 42), exactly as rankLawfulResponders orders them.
  h.add({ id: 41, type: 'ship', team: 1, alive: true, pos: { x: 700, z: 0 }, data: { ai: { lawful: true, passive: true } } });
  h.add({ id: 42, type: 'ship', team: 1, alive: true, pos: { x: 1300, z: 0 }, data: { ai: { lawful: true, passive: true } } });
  h.add({ id: 60, type: 'ship', team: 2, alive: true, pos: { x: 1050, z: 0 }, data: { trafficRole: 'hauler', ai: { passive: true } } });
  h.add({ id: 50, type: 'ship', team: 2, alive: true, pos: { x: 1200, z: 0 }, data: { ai: { lawful: false, passive: false } } });
  // Real producer: applied NPC damage on a protected civilian inside the station ring
  // opens the incident through the combat:damage door.
  h.bus.emit('combat:damage', { attackerId: 50, targetId: 60, applied: 10 });
  const incidents = h.state.lawSecurity.incidents;
  const keys = Object.keys(incidents);
  assert.equal(keys.length, 1, 'one live incident opened');
  const incident = incidents[keys[0]];
  assert.equal(incident.attackerId, 50);
  assert.deepEqual(incident.responderIds, [], 'nobody dispatched during the distress phase');
  // The incident poll (the loop update() runs) at the dispatch instant.
  h.state.simTime = incident.dispatchAt;
  h.state.tick = 100;
  lawSecurity._updateIncident(keys[0], incident);
  const dispatches = h.bus.events('law:dispatchStarted');
  assert.equal(dispatches.length, 1, 'dispatch starts once');
  assert.deepEqual(dispatches[0].responderIds, [41, 42], 'nearest tie preserved in dispatch order');
  assert.deepEqual(incident.responderIds, [41, 42]);
  // A later poll must not re-dispatch the same responders for the same incident.
  h.state.simTime += 2;
  h.state.tick += 120;
  lawSecurity._updateIncident(keys[0], incident);
  assert.equal(h.bus.events('law:dispatchStarted').length, 1, 'no repeated dispatch for the same incident');
  assert.deepEqual(incident.responderIds, [41, 42], 'responder set unchanged, no duplicates');
});

test('a dead hunter leaves a payable warrant without an immediate replacement', () => {
  const h = makeWorld();
  bountyHeat(h);
  lawSecurity._syncWantedWarrant(h.state);
  const first = wantedWarrantFor(h.state);
  assert.ok(first, 'warrant posted');
  assert.ok(first.sponsor, 'sponsor rides the warrant');
  const firstHunter = h.entities.get(first.hunterId);
  assert.equal(firstHunter.data.missionTag, 'wanted_warrant', 'the hunter carries the warrant tag');
  // Death then cull: the hull leaves the world entirely.
  firstHunter.alive = false;
  h.remove(first.hunterId);
  lawSecurity._syncWantedWarrant(h.state);
  lawSecurity._syncWantedWarrant(h.state);
  assert.equal(h.bus.events('law:wantedWarrantPosted').length, 1);
  const pending = wantedWarrantFor(h.state);
  assert.equal(pending.hunterId, null);
  assert.deepEqual(pending.sponsor, first.sponsor);
});

test('warrant id recycled by a stranger hull: never pinned, never stood down', () => {
  const h = makeWorld();
  bountyHeat(h);
  lawSecurity._syncWantedWarrant(h.state);
  const first = wantedWarrantFor(h.state);
  assert.ok(first);
  // Departure shape: the hunter is gone with its sector and its id is reused here.
  h.remove(first.hunterId);
  const civilian = recycledCivilian(h, first.hunterId);
  lawSecurity._syncWantedWarrant(h.state);
  assertCivilianUntouched(civilian);
  const second = wantedWarrantFor(h.state);
  assert.equal(second.hunterId, null);
  assert.deepEqual(second.sponsor, first.sponsor);
  h.state.player.heat = 0;
  lawSecurity._syncWantedWarrant(h.state);
  assert.equal(wantedWarrantFor(h.state), null, 'warrant ends with the band');
  assertCivilianUntouched(civilian);
  bountyHeat(h);
  lawSecurity._syncWantedWarrant(h.state);
  const realHunter = h.entities.get(wantedWarrantFor(h.state).hunterId);
  h.state.player.heat = 0;
  lawSecurity._syncWantedWarrant(h.state);
  assert.equal(realHunter.data.ai.passive, true, 'the tagged hunter is stood down');
});

test('sponsor pays once after the hunter is gone; a recycled id is never released', () => {
  const h = makeWorld();
  bountyHeat(h);
  lawSecurity._syncWantedWarrant(h.state);
  const warrant = wantedWarrantFor(h.state);
  assert.ok(warrant && warrant.sponsor);
  const feeCr = warrant.sponsor.feeCr;
  h.remove(warrant.hunterId);
  const civilian = recycledCivilian(h, warrant.hunterId);
  h.state.ui.docked = true;
  h.state.ui.dockedStationId = warrant.sponsor.stationId;
  lawSecurity._payWantedSponsor(h.state, {});
  assert.equal(h.bus.events('law:sponsorSettled').length, 1, 'sponsor settles once');
  const charged = h.bus.events('economy:chargeCredits');
  assert.equal(charged.length, 1, 'charged once, never double-paid');
  assert.equal(charged[0].amount, feeCr, 'fee preserved exactly');
  assert.equal(wantedWarrantFor(h.state), null, 'warrant resolved by the payment');
  assertCivilianUntouched(civilian);
  // The same payment verb again resolves nothing and charges nothing.
  lawSecurity._payWantedSponsor(h.state, {});
  assert.equal(h.bus.events('economy:chargeCredits').length, 1, 'second pay does not charge again');
  assert.equal(h.bus.events('law:sponsorSettled').length, 1, 'second pay does not settle again');
  assertCivilianUntouched(civilian);
});

test('sweep replaces only its own tagged hulls; release never writes on a recycled id', () => {
  const h = makeWorld();
  bountyHeat(h);
  lawSecurity._syncWantedSweep(h.state);
  lawSecurity._syncWantedSweep(h.state);
  const sweep = h.state.lawSecurity.wantedSweep;
  assert.ok(sweep, 'sweep record exists');
  assert.equal(sweep.ships.length, 2, 'two sweepers posted');
  const [firstId, secondId] = sweep.ships;
  assert.equal(h.entities.get(firstId).data.missionTag, 'wanted_sweep');
  // First sweeper culled, its id recycled: the sweep compacts it out and posts a
  // tagged replacement instead of counting the stranger as eyes.
  h.remove(firstId);
  const civilian = recycledCivilian(h, firstId);
  lawSecurity._syncWantedSweep(h.state);
  assert.equal(sweep.ships.length, 2, 'sweep strength restored');
  assert.ok(!sweep.ships.includes(firstId), 'recycled id is not counted as a sweeper');
  assert.ok(sweep.ships.includes(secondId), 'surviving sweeper kept, order preserved');
  const replacementId = sweep.ships.find((id) => id !== secondId);
  assert.equal(h.entities.get(replacementId).data.missionTag, 'wanted_sweep', 'replacement is a tagged sweeper');
  assertCivilianUntouched(civilian);
  // Second sweeper gone the same way, then the band drops: release stands down only
  // the tagged hulls on the list.
  h.remove(secondId);
  const civilian2 = recycledCivilian(h, secondId);
  h.state.player.heat = 0;
  lawSecurity._syncWantedSweep(h.state);
  assert.equal(h.state.lawSecurity.wantedSweep, null, 'sweep dissolved with the band');
  assertCivilianUntouched(civilian2);
  const replacement = h.entities.get(replacementId);
  assert.equal(replacement.data.missionTag, null, 'tagged sweeper released');
  assert.equal(replacement.data.ai.passive, true, 'tagged sweeper stood down');
});
