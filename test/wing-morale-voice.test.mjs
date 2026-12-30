import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { core } from '../src/core/coreSystem.js';
import { wingMorale } from '../src/systems/wingMorale.js';

// Wing morale owns two silent tactical beats beside the authored squad-broken call: the ward
// that goes berserk when its escort dies, and the squad whose reinforcement call dies with
// its comms subsystem. In Adventure all three speak once, on the bark channel, in the
// speaker's faction voice. A sealed run (Swarm's Pit) and a morale-immune hull stay silent
// and are never scattered, enraged or blocked.

function boot(seed = 4242, withVoice = true) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.tick = 0;
  state.simTime = 0;
  const bus = createBus();
  const said = [];
  const events = [];
  bus.on('wingMorale:enraged', (p) => events.push({ kind: 'enraged', p }));
  bus.on('wingMorale:reinforcementBlocked', (p) => events.push({ kind: 'blocked', p }));
  const helpers = {
    voice: withVoice ? {
      say(payload) {
        said.push(payload);
        return true;
      },
    } : {},
  };
  core.init({ state, bus, helpers, registry: null });
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 8, mass: 12, hull: 100, hullMax: 100, collides: true, team: 0, data: {},
  });
  state.playerId = player.id;
  const system = Object.create(wingMorale);
  system.init({ state, bus, helpers, registry: null });
  return { state, helpers, bus, player, system, said, events };
}

function spawnShip(h, data) {
  return h.helpers.spawnEntity({
    type: 'ship',
    pos: { x: 500, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 10, mass: 30, hull: 60, hullMax: 60, collides: true, team: 1,
    factionId: 'faction_reach',
    data,
  });
}

test('wing morale: killing an escort voices the ward going enraged', () => {
  const h = boot();
  const ward = spawnShip(h, { ai: { squadId: 'sq_enr', preferredRole: 'leader' } });
  const escort = spawnShip(h, {
    ai: { preferredRole: 'escort', wardId: ward.id },
  });
  h.bus.emit('entity:killed', { id: escort.id, entityId: escort.id, killerId: h.player.id });
  const enraged = h.said.filter((line) => line.id === `wingMorale:${ward.id}:enraged`);
  assert.equal(enraged.length, 1, 'the enrage names itself once');
  assert.equal(enraged[0].text, "They're furious now, coming at you.");
  assert.equal(enraged[0].channel, 'bark');
  assert.equal(enraged[0].kind, 'combat');
  assert.equal(enraged[0].factionId, 'faction_reach');
  assert.ok(enraged[0].ttl > 1.5);
  assert.equal(h.events.filter((e) => e.kind === 'enraged').length, 1);
});

test('wing morale: killing the squad leader voices the broken-squad line once', () => {
  const h = boot(4242);
  const leader = spawnShip(h, { ai: { squadId: 'sq_br', preferredRole: 'leader' } });
  spawnShip(h, { ai: { squadId: 'sq_br', preferredRole: 'wing' } });
  h.bus.emit('entity:killed', { id: leader.id, entityId: leader.id, killerId: h.player.id });
  const broken = h.said.filter((line) => line.text === "Their squad's broken. They're running.");
  assert.equal(broken.length, 1, 'the break speaks once');
  assert.equal(broken[0].channel, 'bark');
  assert.equal(broken[0].id, 'wingMorale:sq_br:broken');
  assert.equal(broken[0].factionId, 'faction_reach');
  assert.ok(broken[0].ttl > 1.5);
});

test('wing morale: a dead comms subsystem voices the blocked reinforcement call', () => {
  const h = boot();
  const hull = spawnShip(h, { ai: { squadId: 'sq_com' } });
  h.bus.emit('combat:subsystemDisabled', {
    targetId: hull.id, entityId: hull.id, subsystemId: 'comms', killerId: h.player.id,
  });
  const blocked = h.said.filter((line) => line.id === 'wingMorale:sq_com:reinforcementBlocked');
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].text, "Their backup can't get through.");
  assert.equal(blocked[0].factionId, 'faction_reach');
  assert.equal(h.events.filter((e) => e.kind === 'blocked').length, 1);
});

test('wing morale: a non-comms subsystem loss stays silent', () => {
  const h = boot();
  const hull = spawnShip(h, { ai: { squadId: 'sq_eng' } });
  h.bus.emit('combat:subsystemDisabled', {
    targetId: hull.id, entityId: hull.id, subsystemId: 'engine', killerId: h.player.id,
  });
  assert.equal(h.said.length, 0);
  assert.equal(h.events.length, 0);
});

test('wing morale: events still fire when the voice surface is absent', () => {
  const h = boot(4242, false);
  const hull = spawnShip(h, { ai: { squadId: 'sq_com2' } });
  h.bus.emit('combat:subsystemDisabled', {
    targetId: hull.id, entityId: hull.id, subsystemId: 'comms_array', killerId: h.player.id,
  });
  assert.equal(h.events.filter((e) => e.kind === 'blocked').length, 1);
});

test('wing morale: a sealed run never scatters, enrages, blocks or speaks', () => {
  const h = boot();
  const run = createRunState({ kind: 'survival' });
  run.phase = 'active';
  h.state.run = run;
  const leader = spawnShip(h, { ai: { squadId: 'sq_seal', preferredRole: 'leader' } });
  const wing = spawnShip(h, { ai: { squadId: 'sq_seal', preferredRole: 'wing' } });
  const ward = spawnShip(h, { ai: { squadId: 'sq_ward', preferredRole: 'leader' } });
  const escort = spawnShip(h, { ai: { preferredRole: 'escort', wardId: ward.id } });
  h.bus.emit('entity:killed', { id: leader.id, killerId: h.player.id });
  h.bus.emit('entity:killed', { id: escort.id, killerId: h.player.id });
  h.bus.emit('combat:subsystemDisabled', {
    targetId: wing.id, entityId: wing.id, subsystemId: 'comms', killerId: h.player.id,
  });
  assert.equal(wing.data.ai.forceFlee, undefined, 'a sealed run never scatters a survivor');
  assert.notEqual(ward.data.ai.enraged, true, 'a sealed run never enrages a ward');
  assert.notEqual(wing.data.ai.reinforcementBlocked, true, 'a sealed run never blocks a call');
  assert.equal(h.said.length, 0, 'the Pit never speaks the Adventure morale lines');
  assert.equal(h.events.length, 0);
});

test('wing morale: a morale-immune hull is exempt while its squadmates still feel the shock', () => {
  const h = boot();
  const leader = spawnShip(h, { ai: { squadId: 'sq_imm', preferredRole: 'leader' } });
  const immuneWing = spawnShip(h, {
    ai: { squadId: 'sq_imm', preferredRole: 'wing', moraleImmune: true },
  });
  const openWing = spawnShip(h, { ai: { squadId: 'sq_imm', preferredRole: 'wing' } });
  h.bus.emit('entity:killed', { id: leader.id, killerId: h.player.id });
  assert.notEqual(immuneWing.data.ai.forceFlee, true, 'the immune wingmate never scatters');
  assert.equal(immuneWing.data.ai.wingMorale, undefined, 'no morale stamp lands on the immune hull');
  assert.equal(openWing.data.ai.forceFlee, true, 'a non-immune wingmate still scatters');
});

test('wing morale: an immune heavy keeps the fallback leader seat in a mixed squad', () => {
  const h = boot();
  const heavy = spawnShip(h, {
    ai: { squadId: 'sq_mix', moraleImmune: true },
  });
  heavy.mass = 90; // heaviest member: the fallback leader
  const wingA = spawnShip(h, { ai: { squadId: 'sq_mix', preferredRole: 'wing' } });
  wingA.mass = 20;
  const wingB = spawnShip(h, { ai: { squadId: 'sq_mix', preferredRole: 'wing' } });
  wingB.mass = 20;
  h.bus.emit('entity:killed', { id: wingA.id, killerId: h.player.id });
  assert.notEqual(wingB.data.ai.forceFlee, true, 'the living heavy still leads — no break');
  assert.equal(h.events.length, 0, 'a wingmate death is not a leader death');
  // The immune leader dying still breaks the non-immune survivor.
  h.bus.emit('entity:killed', { id: heavy.id, killerId: h.player.id });
  assert.equal(wingB.data.ai.forceFlee, true, 'a non-immune wingmate still scatters');
  assert.notEqual(heavy.data.ai.forceFlee, true, 'the immune leader never flees');
});

test('wing morale: an immune comms hull still blocks its non-immune squadmates', () => {
  const h = boot();
  const immune = spawnShip(h, { ai: { squadId: 'sq_mixc', moraleImmune: true } });
  const wing = spawnShip(h, { ai: { squadId: 'sq_mixc' } });
  wing.data.reinforcements = { type: 'wasp_swarmer', count: [1, 2] };
  h.bus.emit('combat:subsystemDisabled', {
    targetId: immune.id, entityId: immune.id, subsystemId: 'sensors', killerId: h.player.id,
  });
  assert.notEqual(immune.data.ai.reinforcementBlocked, true, 'the immune hull is skipped');
  assert.equal(wing.data.ai.reinforcementBlocked, true, 'its non-immune squadmate is blocked');
  assert.equal(wing.data.reinforcements, null, 'the non-immune call is cancelled');
  assert.equal(h.events.filter((e) => e.kind === 'blocked').length, 1);
});

test('wing morale: a morale-immune ward or squad ignores the Adventure call too', () => {
  const h = boot();
  const ward = spawnShip(h, {
    ai: { squadId: 'sq_wi', preferredRole: 'leader', moraleImmune: true },
  });
  const escort = spawnShip(h, { ai: { preferredRole: 'escort', wardId: ward.id } });
  const hull = spawnShip(h, {
    ai: { squadId: 'sq_ci', moraleImmune: true },
  });
  h.bus.emit('entity:killed', { id: escort.id, killerId: h.player.id });
  h.bus.emit('combat:subsystemDisabled', {
    targetId: hull.id, entityId: hull.id, subsystemId: 'comms', killerId: h.player.id,
  });
  assert.notEqual(ward.data.ai.enraged, true);
  assert.notEqual(hull.data.ai.reinforcementBlocked, true);
  assert.equal(h.events.length, 0);
  assert.equal(h.said.length, 0);
});
