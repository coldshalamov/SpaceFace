// Who runs this place: every berth names its faction, one standing line and one thing to do.
// Run: node --test test/faction-desk.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { MAIN_TO_SIM_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { fenceBarContact, fenceBarReply } from '../src/ui/station/fenceContact.js';
import { FENCES } from '../src/data/fences.js';
import { resetFreshRunSystems } from '../src/core/runReset.js';
import { economy } from '../src/systems/economy.js';
import { factionPresence } from '../src/systems/factionPresence.js';
import { readFactionDesk } from '../src/systems/factionDesk.js';
import { ensureMeridianState, factionMeridian } from '../src/systems/faction_meridian.js';
import { ensureVergeState, vergeCourt } from '../src/systems/faction_verge.js';
import { pitbornCull } from '../src/systems/faction_pitborn.js';
import { understoryGardens, ensureUnderstoryState } from '../src/systems/faction_understory.js';

function boot(t) {
  const bus = createBus();
  const sim = createSimulation({ seed: 4242, bus, systems: [economy, pitbornCull, understoryGardens, factionPresence] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.world.currentSectorId = 'sector_vesta_forge';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, mass: 24, hull: 100, hullMax: 100 });
  state.playerId = player.id;
  const dock = (stationId) => {
    state.mode = 'docked';
    state.ui = { ...state.ui, docked: true, dockedStationId: stationId };
    bus.emit('dock:docked', { stationId });
    return state.factionPresence.desk;
  };
  const charges = [];
  bus.on('economy:chargeCredits', (p) => charges.push(p.amount));
  return { sim, state, bus, dock, charges };
}

test('the desk names the owner, and a press reaches the system that owns the choice', (t) => {
  assert.ok(MAIN_TO_SIM_BUS_EVENTS.has('factionDesk:act'), 'the press crosses into the simulation');
  const { sim, state, bus, dock } = boot(t);
  const desk = dock('station_forge');
  assert.equal(desk.name, 'The Pitborn');
  assert.equal(desk.action.id, 'ballast');
  bus.emit('factionDesk:act', { stationId: 'station_helios', actionId: 'ballast' });
  assert.equal(state.pitborn.match, null, 'a desk you are not standing at answers nothing');
  bus.emit('factionDesk:act', { stationId: 'station_forge', actionId: 'ballast' });
  assert.ok(state.pitborn.match.armed);
  assert.equal(state.factionPresence.desk.action, null, 'the block follows at once');
  assert.equal('desk' in sim.registry.get('factionPresence').serialize(), false);
  bus.emit('dock:undocked', {});
  assert.equal(state.factionPresence.desk, null);
});

test('a berth with no business of its own still says where you stand', (t) => {
  const { state, dock } = boot(t);
  const desk = dock('station_helios');
  assert.equal(desk.name, 'Solar Concord Navy');
  assert.match(desk.line, /Cleared.*climbs/);
  assert.equal(desk.action.id, 'board');
  state.factions = { ...state.factions, faction_scn: { rep: -200 } };
  assert.match(readFactionDesk(state, null, 'station_helios').line, /Suspect/);
});

test('a price you could not pay opens the moment the money is in your purse', (t) => {
  const { state, bus, dock } = boot(t);
  ensureUnderstoryState(state).debtCr = 300;
  state.player.credits = 120;
  assert.ok(dock('station_expanse').action.reason);
  bus.emit('economy:grantCredits', { amount: 500, reason: 'sold_cargo' });
  assert.equal(state.factionPresence.desk.action.reason, null);
});

test('any fence sells the network its toll and a new name, and says so when you are short', (t) => {
  const { state, bus, dock, charges } = boot(t);
  const fence = FENCES.find((f) => !f.quirk.appearsAfter47A);
  const u = ensureUnderstoryState(state);
  u.debtCr = 300;
  u.favors = 1;
  state.player.credits = 120;
  dock(fence.stationId);
  const say = (choiceId) => {
    const contact = fenceBarContact(fence.stationId, state);
    bus.emit('ui:talkContact', { contactId: contact.id, choiceId, stationId: fence.stationId });
    const { text } = fenceBarReply(contact, choiceId, state, fence.stationId);
    return text;
  };
  assert.match(say('fence_toll'), /180 cr short/);
  assert.equal(u.debtCr, 300);
  state.player.credits = 5000;
  assert.match(say('fence_toll'), /squares it/);
  assert.equal(u.debtCr, 0);

  state.player.heat = 3; // wanted: a pilot with nothing owed still finds this fence
  const { coverCr, debtCr } = state.factionPresence.desk.quiet;
  assert.equal(debtCr, 0, 'the desk follows the bar while time stands still');
  assert.ok(coverCr > 0);
  assert.match(say('fence_cover'), /New name/);
  assert.equal(u.covers.length, 1);
  assert.deepEqual(charges, [300, coverCr]);
});

test('a name you bought and a toll you owe are still there after a reload', (t) => {
  const { sim, state, bus } = boot(t);
  const u = ensureUnderstoryState(state);
  Object.assign(u, { favors: 4, debtCr: 300 });
  state.player.credits = 5000;
  bus.emit('ui:talkContact', { choiceId: 'fence_cover' });
  assert.equal(u.covers.length, 1);
  const { name } = u.covers[0];
  const owner = sim.registry.get('understoryGardens');
  const saved = JSON.parse(JSON.stringify(owner.serialize()));
  owner.deserialize(saved);
  bus.emit('save:loaded', {});
  const back = ensureUnderstoryState(state);
  assert.deepEqual([back.covers[0].name, back.debtCr, back.favors], [name, 300, 4]);
  owner.deserialize(undefined);
  bus.emit('save:loaded', {});
  assert.equal(ensureUnderstoryState(state).covers.length, 0, 'an older save starts unknown');
});

test('a new pilot does not inherit the last one\'s debts', (t) => {
  const sim = createSimulation({ seed: 7, systems: [understoryGardens, factionMeridian, vergeCourt] });
  t.after(() => sim.dispose());
  const { state } = sim;
  ensureUnderstoryState(state).debtCr = 300;
  ensureMeridianState(state).accountOwed = 900;
  ensureVergeState(state).violations.push({ machineId: 1, at: 0 });
  resetFreshRunSystems(sim.registry);
  assert.deepEqual([state.understory.debtCr, state.meridian.accountOwed, state.verge.violations], [0, 0, []]);
});
