/**
 * Re-init listener drain — singleton systems re-initialized on a live bus (hot reload /
 * test restore) must drop their previous bus bindings before attaching new ones. A stale
 * set would fire every intent once per past registration (e.g. economy:chargeCredits
 * charging twice). Drives the real systems on createBus + createGameState.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { economy } from '../src/systems/economy.js';
import { claims } from '../src/systems/claims.js';
import { createGamepad } from '../src/systems/gamepad.js';
import { factions } from '../src/systems/factions.js';
import { recoveryEncounter } from '../src/systems/recoveryEncounter.js';
import { salvage } from '../src/systems/salvage.js';
import { stationContacts } from '../src/systems/stationContacts.js';
import { survivorPod } from '../src/systems/survivorPod.js';
import { missions } from '../src/systems/missions.js';
import { economyContracts } from '../src/systems/economyContracts.js';
import { traffic } from '../src/systems/traffic.js';
import { world } from '../src/systems/world.js';

function boot() {
  const bus = createBus();
  const state = createGameState(4242);
  const ctx = { state, bus, helpers: {}, registry: null };
  return { bus, state, ctx };
}

function listenerCount(bus, event) {
  const set = bus._listeners && bus._listeners.get(event);
  return set ? set.size : 0;
}

test('economy re-init on a live bus fires a credit intent once, not per past registration', () => {
  const { bus, state, ctx } = boot();
  try {
    economy.init(ctx);
    economy.init(ctx); // registry re-initialization is a legal path
    economy.init(ctx);
    assert.equal(listenerCount(bus, 'economy:grantCredits'), 1, 'one grant binding after two re-inits');
    assert.equal(listenerCount(bus, 'economy:chargeCredits'), 1, 'one charge binding after two re-inits');
    assert.equal(listenerCount(bus, 'day:tick'), 1);

    const before = state.player.credits;
    bus.emit('economy:grantCredits', { amount: 100, reason: 'test' });
    assert.equal(state.player.credits, before + 100, 'grant applied exactly once');

    bus.emit('economy:chargeCredits', { amount: 30, reason: 'test' });
    assert.equal(state.player.credits, before + 100 - 30, 'charge applied exactly once');
  } finally {
    economy.destroy();
  }
});

test('economy destroy() drains its bus bindings', () => {
  const { bus, state, ctx } = boot();
  economy.init(ctx);
  economy.destroy();
  try {
    assert.equal(listenerCount(bus, 'economy:grantCredits'), 0);
    const before = state.player.credits;
    bus.emit('economy:grantCredits', { amount: 100, reason: 'test' });
    assert.equal(state.player.credits, before, 'no listener survives destroy');
  } finally {
    economy._unsubs = []; // belt: the singleton must not retain spent offs between tests
  }
});

test('claims re-init keeps each handler bound once (two sector:enter rows, never four)', () => {
  const { bus, ctx } = boot();
  try {
    claims.init(ctx);
    claims.init(ctx);
    assert.equal(listenerCount(bus, 'sector:enter'), 2, 'claims registers two sector:enter handlers per init');
    assert.equal(listenerCount(bus, 'economy:tradeCompleted'), 1);
    assert.equal(listenerCount(bus, 'claim:convoyDocked'), 1);
  } finally {
    claims.destroy();
    assert.equal(listenerCount(bus, 'claim:convoyDocked'), 0);
  }
});

test('factions: a single standing award stays single across re-init, destroy and stale-bus events (L1)', () => {
  const { bus, state, ctx } = boot();
  const rep = () => state.factions?.faction_scn?.rep || 0;
  try {
    factions.init(ctx);
    factions.init(ctx);
    factions.init(ctx);
    assert.equal(listenerCount(bus, 'faction:repDelta'), 1, 'one repDelta binding after three inits');
    let foreign = 0;
    bus.on('faction:repDelta', () => { foreign += 1; });
    bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 2, reason: 'l1-probe' });
    const afterFirst = rep();
    bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 2, reason: 'l1-probe' });
    assert.equal(rep() - afterFirst, 2, 'each +2 award lands exactly once');
    factions.destroy();
    assert.equal(listenerCount(bus, 'faction:repDelta'), 1, 'only the foreign subscriber remains');
    // A new award route (e.g. Blood's light:killed) must follow the same lifetime.
    const remaining = [...bus._listeners].filter(([, handlers]) => handlers.size).map(([name]) => name);
    assert.deepEqual(remaining, ['faction:repDelta'], 'every other faction subscription drained');
    const settled = rep();
    bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 2, reason: 'l1-probe' });
    assert.equal(rep(), settled, 'no standing moves after destroy');
    assert.equal(foreign, 3, 'the foreign subscriber was preserved through the drain');
    factions.destroy();
    assert.equal(listenerCount(bus, 'faction:repDelta'), 1, 'a second destroy is a no-op for other subscribers');
  } finally {
    factions.destroy();
  }
});

test('factions: update() after destroy does not resurrect the system (L1 adversary)', () => {
  const { bus, state, ctx } = boot();
  const foreign = boot();
  try {
    factions.init(ctx);
    bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 2, reason: 'l1' });
    factions.destroy();
    factions.update(0.016, foreign.state);
    assert.equal(foreign.state.factions?.faction_scn, undefined, 'no record minted into foreign state after destroy');
    assert.equal(state.factions?.faction_scn?.rep > 0, true, 'the destroyed binding keeps its own history');
    factions.init(ctx);
    bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 2, reason: 'l1' });
    assert.equal(state.factions.faction_scn.rep, 4, 're-init revives exactly one binding');
  } finally { factions.destroy(); }
});

test('factions: a mid-dispatch rebind keeps the stale bus event out of the new state (L1 adversary)', () => {
  const first = boot();
  const second = boot();
  try {
    factions.init(first.ctx);
    first.bus.on('faction:repDelta', () => { factions.init(second.ctx); });
    first.bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 7, reason: 'l1-mid-dispatch' });
    assert.equal(second.state.factions?.faction_scn, undefined, 'the in-flight old-bus event never lands in the new campaign');
    second.bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 7, reason: 'l1-mid-dispatch' });
    assert.equal(second.state.factions?.faction_scn?.rep, 7, 'the new bus applies the award exactly once');
  } finally { factions.destroy(); }
});

test('recoveryEncounter: re-init drains the prior generation before rebinding (L2)', () => {
  const first = boot();
  const second = boot();
  try {
    recoveryEncounter.init(first.ctx);
    recoveryEncounter.init(first.ctx);
    recoveryEncounter.init(first.ctx);
    assert.equal(listenerCount(first.bus, 'signal:investigated'), 1, 'one investigation binding after three inits');
    assert.equal(listenerCount(first.bus, 'recovery:choose'), 1, 'one choice binding after three inits');
    recoveryEncounter.init(second.ctx);
    assert.equal(listenerCount(first.bus, 'signal:investigated'), 0, 'the old bus carries no recovery handlers after the switch');
    assert.equal(listenerCount(second.bus, 'signal:investigated'), 1);
    let foreign = 0;
    first.bus.on('signal:investigated', () => { foreign += 1; });
    first.bus.emit('signal:investigated', { signalId: 'stale' });
    assert.equal(foreign, 1, 'foreign subscribers on the old bus still fire');
    assert.equal(Object.keys(second.state.recoveryEncounters?.records || {}).length, 0, 'the stale bus scanned nothing into the new campaign');
    recoveryEncounter.destroy();
    assert.equal(listenerCount(second.bus, 'signal:investigated'), 0, 'destroy drains the live generation');
    assert.equal(listenerCount(first.bus, 'signal:investigated'), 1, 'foreign subscriber survives destroy');
  } finally {
    recoveryEncounter.destroy();
  }
});

test('salvage: re-init drains tracked unsubscribes incl. sector:demoted and scan (L3)', () => {
  const first = boot();
  const second = boot();
  try {
    salvage.init(first.ctx);
    salvage.init(first.ctx);
    salvage.init(first.ctx);
    assert.equal(listenerCount(first.bus, 'scan:completed'), 1, 'one scan binding after three inits');
    assert.equal(listenerCount(first.bus, 'sector:demoted'), 1);
    assert.equal(listenerCount(first.bus, 'save:restoring'), 1);
    salvage.init(second.ctx);
    assert.equal(listenerCount(first.bus, 'scan:completed'), 0, 'old bus drained at the switch');
    assert.equal(listenerCount(second.bus, 'scan:completed'), 1);
    first.bus.emit('scan:completed', { entityId: 999 });
    assert.equal(second.state.salvage.plannedSectorId, null, 'a stale-bus scan plans nothing');
    salvage.destroy();
    assert.equal(listenerCount(second.bus, 'scan:completed'), 0, 'destroy drains the live generation');
  } finally {
    salvage.destroy();
  }
});

test('stationContacts: re-init drains _subs pairs on the old bus and one counter delta lands once (L3)', () => {
  const first = boot();
  const second = boot();
  const trust = (state) => state.player.stationContactCounters?.['yune.trust'] || 0;
  try {
    stationContacts.init(first.ctx);
    stationContacts.init(first.ctx);
    stationContacts.init(first.ctx);
    assert.equal(listenerCount(first.bus, 'stationContact:counterDelta'), 1, 'one counter binding after three inits');
    stationContacts.init(second.ctx);
    assert.equal(listenerCount(first.bus, 'stationContact:counterDelta'), 0, 'old bus pairs drained before reset');
    assert.equal(listenerCount(second.bus, 'stationContact:counterDelta'), 1);
    first.bus.emit('stationContact:counterDelta', { trackerId: 'yune.trust', delta: 1 });
    assert.equal(trust(second.state), 0, 'stale bus applies no counter');
    second.bus.emit('stationContact:counterDelta', { trackerId: 'yune.trust', delta: 1 });
    assert.equal(trust(second.state), 1, 'one counter delta after rebinding');
    stationContacts.destroy();
    assert.equal(listenerCount(second.bus, 'stationContact:counterDelta'), 0, 'destroy drains the live generation');
  } finally {
    stationContacts.destroy();
  }
});

test('survivorPod: re-init drains the prior generation incl. both New Game names (L2)', () => {
  const first = boot();
  const second = boot();
  try {
    survivorPod.init(first.ctx);
    survivorPod.init(first.ctx);
    survivorPod.init(first.ctx);
    assert.equal(listenerCount(first.bus, 'survivorPod:choose'), 1, 'one choice binding after three inits');
    assert.equal(listenerCount(first.bus, 'sector:enter'), 1, 'the sector:enter disposer matches its registration');
    assert.equal(listenerCount(first.bus, 'game:newGame'), 1);
    assert.equal(listenerCount(first.bus, 'game:new'), 1);
    survivorPod.init(second.ctx);
    assert.equal(listenerCount(first.bus, 'survivorPod:choose'), 0, 'old bus drained at the switch');
    assert.equal(listenerCount(second.bus, 'survivorPod:choose'), 1);
    let foreign = 0;
    first.bus.on('survivorPod:choose', () => { foreign += 1; });
    first.bus.emit('survivorPod:choose', {});
    assert.equal(foreign, 1, 'foreign subscriber on the old bus survives');
    survivorPod.destroy();
    assert.equal(listenerCount(second.bus, 'game:newGame'), 0, 'destroy drains game:newGame');
    assert.equal(listenerCount(second.bus, 'game:new'), 0, 'destroy drains game:new');
    assert.equal(listenerCount(second.bus, 'survivorPod:choose'), 0, 'destroy drains the live generation');
  } finally {
    survivorPod.destroy();
  }
});

test('missions.destroy drains the black-flag generation through the same teardown (L4)', () => {
  const first = boot();
  const host = Object.create(missions);
  try {
    host.init(first.ctx);
    host.init(first.ctx);
    assert.equal(listenerCount(first.bus, 'shipjack:destroyed'), 1, 'one black-flag shipjack binding after re-init');
    assert.equal(listenerCount(first.bus, 'shipjack:settled'), 1);
    let foreign = 0;
    first.bus.on('shipjack:destroyed', () => { foreign += 1; });
    host.destroy();
    assert.equal(listenerCount(first.bus, 'shipjack:destroyed'), 1, 'only the foreign subscriber remains after destroy');
    first.bus.emit('shipjack:destroyed', {});
    assert.equal(foreign, 1, 'foreign subscriber still fires; no black-flag callback touches old state');
    host.destroy();
    assert.equal(listenerCount(first.bus, 'shipjack:destroyed'), 1, 'a second destroy is a no-op for others');
  } finally { host.destroy(); }
});

test('economyContracts: re-init detaches the prior generation before handler refs change (L4)', () => {
  const first = boot();
  const second = boot();
  const host = Object.create(economyContracts);
  try {
    host.init(first.ctx);
    host.init(first.ctx);
    host.init(first.ctx);
    assert.equal(listenerCount(first.bus, 'mission:offerBoarded'), 1, 'one offerBoarded binding after three inits');
    assert.equal(listenerCount(first.bus, 'economy:freightAccepted'), 1);
    host.init(second.ctx);
    assert.equal(listenerCount(first.bus, 'mission:offerBoarded'), 0, 'old generation detached at the switch');
    assert.equal(listenerCount(second.bus, 'mission:offerBoarded'), 1);
    host.destroy();
    assert.equal(listenerCount(second.bus, 'mission:offerBoarded'), 0, 'destroy drains the live generation');
    assert.equal(listenerCount(second.bus, 'economy:tick'), 0);
  } finally { host.destroy(); }
});

test('traffic: nested child installers drain with the host generation (L5)', () => {
  const first = boot();
  const host = Object.create(traffic);
  try {
    host.init(first.ctx);
    const hitstun = listenerCount(first.bus, 'combat:hitstunImpulse');
    const spill = listenerCount(first.bus, 'freight:cargoSpilled');
    assert.ok(hitstun > 0 && spill > 0, 'fixture registers the nested owners');
    host.init(first.ctx);
    host.init(first.ctx);
    assert.equal(listenerCount(first.bus, 'combat:hitstunImpulse'), hitstun, 'no stacked hitstun handlers after re-init');
    assert.equal(listenerCount(first.bus, 'freight:cargoSpilled'), spill, 'no stacked spill handlers after re-init');
    host.destroy();
    assert.equal(listenerCount(first.bus, 'combat:hitstunImpulse'), 0, 'destroy drains nested registrations');
    assert.equal(listenerCount(first.bus, 'freight:cargoSpilled'), 0);
    assert.equal(listenerCount(first.bus, 'law:fineAssessed'), 0, 'plant registrations drain too');
  } finally { host.destroy(); }
});

test('world: the control owner stays single across re-init and destroy (L6)', () => {
  const first = boot();
  const host = Object.create(world);
  try {
    host.init(first.ctx);
    const enters = listenerCount(first.bus, 'player:death');
    assert.ok(enters > 0, 'fixture registers world listeners');
    host.init(first.ctx);
    host.init(first.ctx);
    assert.equal(listenerCount(first.bus, 'player:death'), enters, 'no stacked player:death handlers');
    let foreign = 0;
    const offForeign = first.bus.on('player:death', () => { foreign += 1; });
    host.destroy();
    assert.equal(listenerCount(first.bus, 'player:death'), 1, 'only the foreign subscriber remains');
    host.destroy();
    assert.equal(listenerCount(first.bus, 'player:death'), 1, 'a second dispose changes nothing for others');
    offForeign();
  } finally { host.destroy(); }
});

test('factions: Continue restore and New Game each apply standing once (L6 paths)', async () => {
  const first = boot();
  const resumed = boot();
  try {
    factions.init(first.ctx);
    first.bus.emit('game:started', {});
    const seeded = first.state.factions.faction_scn?.rep ?? 0;
    first.bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 5, reason: 'l6' });
    assert.equal(first.state.factions.faction_scn.rep, seeded + 5);
    // Continue path: serialize -> fresh state -> deserialize -> one binding.
    const saved = JSON.parse(JSON.stringify(factions.serialize()));
    factions.init(resumed.ctx);
    factions.deserialize(saved);
    resumed.bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 5, reason: 'l6' });
    assert.equal(resumed.state.factions.faction_scn.rep, seeded + 10, 'restored standing advances exactly once');
    // New Game path: game:started reseeds to the same default, never stacks.
    resumed.bus.emit('game:started', {});
    assert.equal(resumed.state.factions.faction_scn.rep, seeded, 'New Game reseeds once');
    resumed.bus.emit('game:started', {});
    assert.equal(resumed.state.factions.faction_scn.rep, seeded, 'a second New Game emit reseeds to the same default');
  } finally { factions.destroy(); }
});

test('gamepad.destroy() drains the bus listeners createGamepad registered', () => {
  const { bus, state } = boot();
  const gp = createGamepad({ state, bus });
  assert.ok(listenerCount(bus, 'tether:latched') >= 1, 'haptic verb listeners attached');
  assert.ok(listenerCount(bus, 'combat:collisionConsequence') >= 1);
  gp.destroy();
  assert.equal(listenerCount(bus, 'tether:latched'), 0);
  assert.equal(listenerCount(bus, 'combat:collisionConsequence'), 0);
});

// D1: interleaved campaign isolation on a reused host. A and B share the seed (boot)
// and overlapping numeric ids (mission 1, entity 7) but carry different durable
// cargo / credits / reputation / mission / rescued captain. The "next step" is one
// player-caused wrecking-ball kill of entity 7 plus one credit grant on the live bus.
function d1Campaign(variant) {
  const c = boot();
  c.state.playerId = 1;
  c.state.player.credits = variant === 'A' ? 1000 : 9000;
  c.state.player.cargo.items = variant === 'A' ? { ore: 3 } : { gem: 7 };
  c.state.factions = { faction_scn: { rep: variant === 'A' ? 10 : 99 } };
  c.state.conflicts = {};
  c.state.missions.active = [{ id: 1, defId: variant === 'A' ? 'job_a' : 'job_b' }];
  c.state.traffic.captainRoster = [{ id: `captain:${variant}`, name: `Captain ${variant}`,
    outcomes: { rescued: 1, robbed: 0, killed: 0 }, receiptIds: [`rescued:${variant}`] }];
  c.state.entities.set(7, { id: 7, type: 'ship', factionId: 'faction_scn', data: {} });
  return c;
}

function d1Kill() {
  return { id: 7, type: 'ship', factionId: 'faction_scn', killerId: 999,
    cause: 'terrain_collision', sectorId: 'sector_helios_prime',
    presentation: { playerCaused: true } };
}

function d1Durable(state) {
  const c = state.conflicts?.['faction_reach:faction_scn'];
  return JSON.parse(JSON.stringify({
    credits: state.player.credits,
    cargo: state.player.cargo.items,
    rep: state.factions?.faction_scn?.rep ?? null,
    conflict: c ? { tension: c.tension, playerLean: c.playerLean, momentum: c.momentum,
      lastCausalityKey: c.lastCausalityKey ?? null, front: c.front } : null,
    missions: state.missions.active,
    captain: state.traffic.captainRoster,
  }));
}

function d1NextStep(c) {
  c.bus.emit('entity:killed', d1Kill());
  c.bus.emit('economy:grantCredits', { amount: 100, reason: 'd1' });
}

test('D1 arm A: interleaved A->B->A on a reused host matches A alone after the next step', () => {
  // Control: A alone. The deserialize is the Continue restore boundary (clears session caches).
  const control = d1Campaign('A');
  let expected;
  try {
    factions.init(control.ctx);
    economy.init(control.ctx);
    factions.deserialize({ factions: { faction_scn: { rep: 10 } }, conflicts: {} });
    d1NextStep(control);
    expected = d1Durable(control.state);
  } finally { factions.destroy(); economy.destroy(); }

  // Reused host: A -> B (B takes the same next step) -> A, init-only switches.
  const a = d1Campaign('A');
  const b = d1Campaign('B');
  try {
    factions.init(a.ctx);
    economy.init(a.ctx);
    factions.init(b.ctx);
    economy.init(b.ctx);
    d1NextStep(b);
    factions.init(a.ctx);
    economy.init(a.ctx);
    d1NextStep(a);
    const actual = d1Durable(a.state);
    assert.equal(actual.credits, expected.credits, 'credits: A-alone vs A->B->A');
    assert.deepEqual(actual.cargo, expected.cargo, 'cargo: A-alone vs A->B->A');
    assert.equal(actual.rep, expected.rep, 'reputation: A-alone vs A->B->A');
    assert.deepEqual(actual.missions, expected.missions, 'missions: A-alone vs A->B->A');
    assert.deepEqual(actual.captain, expected.captain, 'captain: A-alone vs A->B->A');
    assert.deepEqual(actual.conflict, expected.conflict, 'conflict front: A-alone vs A->B->A');
  } finally { factions.destroy(); economy.destroy(); }
});

test('D1 arm B: a stale B notification on the old bus leaves restored A unchanged', () => {
  const a = d1Campaign('A');
  const b = d1Campaign('B');
  try {
    factions.init(a.ctx);
    economy.init(a.ctx);
    factions.init(b.ctx);
    economy.init(b.ctx);
    d1NextStep(b);
    factions.init(a.ctx);
    economy.init(a.ctx);
    const before = d1Durable(a.state);
    b.bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 50, reason: 'd1-stale' });
    b.bus.emit('economy:grantCredits', { amount: 777, reason: 'd1-stale' });
    b.bus.emit('entity:killed', d1Kill());
    assert.deepEqual(d1Durable(a.state), before, 'stale B-bus notifications must not write into restored A');
  } finally { factions.destroy(); economy.destroy(); }
});

test('D1 arm C: a corrupt restore between switches leaves the live campaign intact, then a valid restore works', () => {
  const a = d1Campaign('A');
  const b = d1Campaign('B');
  try {
    factions.init(a.ctx);
    economy.init(a.ctx);
    const savedA = JSON.parse(JSON.stringify(factions.serialize()));
    const aBefore = d1Durable(a.state);
    factions.init(b.ctx);
    economy.init(b.ctx);
    d1NextStep(b);
    const bBefore = d1Durable(b.state);
    const corrupt = JSON.parse(JSON.stringify(savedA));
    corrupt.factions.faction_scn = 'corrupt';
    assert.throws(() => factions.deserialize(corrupt), TypeError, 'corrupt faction row is rejected');
    assert.deepEqual(d1Durable(b.state), bBefore, 'failed restore leaves the live bound campaign unchanged');
    assert.deepEqual(d1Durable(a.state), aBefore, 'failed restore leaves A unchanged');
    assert.equal(savedA.factions.faction_scn.rep, 10, 'the A snapshot itself is not mutated by the corrupt copy');

    factions.init(a.ctx);
    economy.init(a.ctx);
    factions.deserialize(JSON.parse(JSON.stringify(savedA)));
    a.bus.emit('entity:killed', d1Kill());
    assert.equal(d1Durable(a.state).conflict.lastCausalityKey, 'entity:7|faction_scn|terrain_collision',
      'after a valid restore the next step applies exactly once');
    a.bus.emit('faction:repDelta', { factionId: 'faction_scn', delta: 2, reason: 'd1c' });
    assert.equal(a.state.factions.faction_scn.rep, 12, 'restored standing advances exactly once');
  } finally { factions.destroy(); economy.destroy(); }
});
