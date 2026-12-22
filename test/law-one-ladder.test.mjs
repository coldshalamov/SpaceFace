// ONE LAW LADDER (lane 2 build, 2026-12-06): an incident is priced in heat and never runs as a
// second state. Pins the design call end to end:
//   - one stray shot at a protected hauler -> warning tier: heat rises, no dispatch, no card;
//   - sustained fire climbs hail, then intercept; only intercept sets a dispatch countdown and
//     spawns the patrol with weapons authorized;
//   - the presenter text at each tier, with whole-second ETAs.
import assert from 'node:assert/strict';
import test from 'node:test';

import { heat } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { lawResponseTierFor, LAW_RESPONSE_TIER } from '../src/law/authorityResponse.js';
import { authorityIncidentReadout } from '../src/ui/sectorLawPresenter.js';

function makeBus() {
  const handlers = {};
  return {
    on(name, fn) { (handlers[name] || (handlers[name] = [])).push(fn); return () => {}; },
    emit(name, payload) { for (const fn of handlers[name] || []) fn(payload); },
    handlerCount(name) { return (handlers[name] || []).length; },
  };
}

function boot() {
  const player = {
    id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 },
    data: { ai: {}, combat: {}, intent: {} },
  };
  const hauler = {
    id: 2, type: 'ship', alive: true, team: 2,
    pos: { x: 60, z: 0 }, vel: { x: 0, z: 0 },
    factionId: 'faction_civ',
    data: { ai: {}, combat: {}, intent: {}, role: 'hauler' },
  };
  const patrol = {
    id: 7, type: 'ship', alive: true, team: 2,
    pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 },
    factionId: 'faction_scn',
    data: { ai: { lawful: true }, combat: {}, intent: {} },
  };
  const station = {
    id: 3, type: 'station', alive: true, team: 2,
    pos: { x: 0, z: 0 }, factionId: 'faction_scn',
    data: { stationId: 'station_helios', dockRadius: 72 },
  };
  const entities = new Map([player, hauler, patrol, station].map((e) => [e.id, e]));
  const state = {
    mode: 'flight',
    tick: 600,
    simTime: 10,
    playerId: 1,
    player: { heat: 0 },
    story: { beatIndex: 5 },
    world: { currentSectorId: 'sector_helios_prime', sectors: {} },
    factions: {},
    entities,
    entityList: [...entities.values()],
    ui: {},
  };
  const bus = makeBus();
  const heatSys = Object.create(heat);
  heatSys.init({ state, bus, registry: { get: () => null } });
  lawSecurity.init({ state, bus, helpers: {} });
  return { state, bus };
}

function firePayload(extra = {}) {
  return { ownerId: 1, attackerId: 1, targetId: 2, ...extra };
}
function hitPayload(extra = {}) {
  return {
    targetId: 2, attackerId: 1, amount: 8, applied: 8, type: 'kinetic',
    factionId: null, factionLawful: false, targetHostileToPlayer: false, ...extra,
  };
}
function step(state, seconds) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 60;
    state.tick += 1;
    lawSecurity.update(1 / 60, state);
  }
}
function ladderIncident(state) {
  const own = lawSecurity.state ? null : null;
  // incidents live in the system's own state bag — read through the ensureState shape: the
  // system's `ensureState` stores them on state.lawSecurity-ish internals; reach via events instead.
  return own;
}

test('one stray shot: heat rises, tier is warning, no dispatch countdown ever starts', () => {
  const { state, bus } = boot();
  const distress = [];
  bus.on('law:distressRaised', (p) => distress.push(p));
  bus.on('law:dispatchStarted', (p) => distress.push({ dispatch: true, ...p }));
  bus.emit('combat:fire', firePayload());
  bus.emit('combat:damage', hitPayload());
  assert.ok(state.player.heat > 0, 'a witnessed in-ring hit prices heat');
  assert.ok(state.player.heat < 0.08, `one shot stays in the warning band, got ${state.player.heat}`);
  assert.equal(lawResponseTierFor(state.player.heat), LAW_RESPONSE_TIER.WARNING);
  // simulate 12 seconds with no further crime: nothing may dispatch
  step(state, 12);
  assert.equal(distress.filter((d) => d.dispatch).length, 0, 'no patrol may dispatch at warning');
  // the incident payload presented at warning tier yields no authority card
  const opened = distress.find((d) => d.cause === 'player_assault' || d.cause === 'player_piracy');
  assert.ok(opened, 'an incident record opens for the assault');
  assert.equal(opened.playerLadder, true, 'player incidents ride the heat ladder');
  assert.equal(opened.dispatchAt, null, 'no countdown exists below intercept');
  assert.equal(authorityIncidentReadout(opened, state, state.simTime), null,
    'warning tier has no authority card — the amber line owns it');
});

test('sustained fire climbs hail then intercept; only intercept dispatches, weapons authorized', () => {
  const { state, bus } = boot();
  // OUTLAW-HOUR: Helios (security >= 0.9) answers a FIRST offence with a hail and a fine only
  // (pq-151-00-wanted-tiers covers that rung). This pilot already has two priced offences on
  // the record, so this episode is the third and the full intercept ladder applies.
  state.player.heatOffenceCount = 2;
  const events = [];
  bus.on('law:distressRaised', (p) => events.push({ kind: 'distress', ...p }));
  bus.on('law:dispatchStarted', (p) => events.push({ kind: 'dispatch', ...p }));
  // sustained fire: a shot + hit every half second for ~8 sim-seconds, stepping the sim between
  for (let i = 0; i < 16; i++) {
    bus.emit('combat:fire', firePayload());
    bus.emit('combat:damage', hitPayload());
    step(state, 0.5);
  }
  assert.ok(state.player.heat >= 0.15, `sustained witnessed fire convicts, got ${state.player.heat}`);
  assert.equal(lawResponseTierFor(state.player.heat), LAW_RESPONSE_TIER.INTERCEPT);
  // hail was announced on the way up
  const hail = events.find((e) => e.kind === 'distress' && e.responseTier === 'hail');
  assert.ok(hail, 'the hail rung is announced on the climb');
  const hailView = authorityIncidentReadout(hail, state, state.simTime);
  assert.ok(hailView, 'hail tier presents a card');
  assert.match(hailView.headline, /HAILING/);
  assert.equal(hailView.statusText, 'WEAPONS HOLD', 'hail never authorizes weapons');
  // intercept tier sets a countdown, then the patrol dispatches with weapons authorized
  step(state, 8);
  const dispatched = events.find((e) => e.kind === 'dispatch');
  assert.ok(dispatched, 'intercept tier dispatches the patrol');
  const view = authorityIncidentReadout({ ...dispatched, status: 'responding' }, state, state.simTime);
  assert.equal(view.flag, 'INTERCEPT ACTIVE');
  assert.equal(view.statusText, 'WEAPONS AUTHORIZED');
});

test('the pre-dispatch intercept card counts down in whole seconds', () => {
  const { state } = boot();
  const payload = {
    id: 'law:test', stationId: 'station_helios', factionId: 'faction_scn',
    attackerId: 1, victimId: 2, cause: 'player_assault', status: 'distress',
    responseTier: 'intercept', playerLadder: true,
    responderIds: [], startedAt: 10, dispatchAt: state.simTime + 3.4,
  };
  const view = authorityIncidentReadout(payload, state, state.simTime);
  assert.equal(view.statusText, 'ETA 4 S', 'the countdown ceilings to whole seconds');
  const payload2 = { ...payload, dispatchAt: state.simTime + 0.2 };
  const view2 = authorityIncidentReadout(payload2, state, state.simTime);
  assert.equal(view2.statusText, 'ETA 1 S');
  assert.doesNotMatch(view2.statusText, /\.\d/, 'no decimal whiskers on the ladder');
});

test('heat falling back below intercept withdraws the countdown', () => {
  const { state, bus } = boot();
  // open the incident with one shot, then jump the ledger straight to intercept as a continued
  // assault would — but cool it before the countdown can elapse.
  bus.emit('combat:fire', firePayload());
  bus.emit('combat:damage', hitPayload());
  step(state, 0.5);
  state.player.heat = 0.16;
  step(state, 0.5); // intercept tier latched, countdown started
  state.player.heat = 0.04;
  const distress = [];
  const dispatches = [];
  bus.on('law:distressRaised', (p) => distress.push(p));
  bus.on('law:dispatchStarted', (p) => dispatches.push(p));
  step(state, 10);
  assert.equal(dispatches.length, 0, 'no dispatch after the ledger cools below intercept');
  const dropped = distress.find((d) => d.responseTier === 'warning');
  assert.ok(dropped, 'the tier drop re-emits the incident at warning');
  assert.equal(dropped.dispatchAt, null, 'the countdown is withdrawn below intercept');
  const patrol = state.entities.get(7);
  assert.notEqual(patrol.data.combat.targetId, 1, 'the patrol never got a weapons-free target');
});
