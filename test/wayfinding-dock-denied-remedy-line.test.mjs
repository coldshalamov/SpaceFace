// fh2-wayfinding-dock-denied-remedy-line — a denied dock names what must change to berth.
// Driven through the live route: bus 'dock:attempt' -> resolveDockDeny -> banner state/event.
import test from 'node:test';
import assert from 'node:assert/strict';

import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { createBus } from '../src/core/eventBus.js';
import { dockDenyBanner, dockDenyRemedyLine, resolveDockDeny } from '../src/ui/dockDenyBanner.js';

function harness({ data, factionId = 'faction_quiet', rep = 0, debt = 0, conditions = null } = {}) {
  const stationId = data.stationId;
  const station = { id: 9, alive: true, type: 'station', factionId, data: { name: 'Test Berth', ...data } };
  const state = {
    simTime: 10,
    player: { debt },
    factions: { [factionId]: { rep } },
    entityList: [station],
    economy: conditions ? { stationConditions: conditions } : {},
  };
  const bus = createBus();
  const arbiter = { ...voiceArbiter };
  arbiter.init({ bus, state });
  const denied = [];
  bus.on('dock:denied', (p) => denied.push(p));
  const banner = Object.assign({}, dockDenyBanner);
  banner.init({ bus, state });
  return { state, bus, get voice() { return arbiter.queue.pending; }, denied, banner, stationId };
}

test('hostile standing names the live floor and where the player stands', () => {
  const h = harness({ data: { stationId: 'station_gate', minRep: 3 }, rep: 0 });
  assert.equal(resolveDockDeny(h.state, h.stationId).reason, 'hostile_rep');
  h.bus.emit('dock:attempt', { stationId: h.stationId });
  assert.match(h.state.ui.dockDeny.remedy, /Raise .+ standing to 3 \(you are at 0\)\./);
  assert.equal(h.denied[0].remedy, h.state.ui.dockDeny.remedy);
  assert.equal(h.voice[0].text, h.state.ui.dockDeny.text, 'voice stays the bare refusal');
  assert.doesNotMatch(h.voice[0].text, /To berth here/);
  h.banner.destroy();
});

test('a slam-note grudge names the credits still owed, from the live note', () => {
  const h = harness({
    data: { stationId: 'station_ceres' },
    debt: 250,
    conditions: { station_ceres: { grudge: { untilPaidCr: 100 } } },
  });
  assert.equal(resolveDockDeny(h.state, h.stationId).reason, 'grudge');
  h.bus.emit('dock:attempt', { stationId: h.stationId });
  assert.equal(h.state.ui.dockDeny.remedy, 'Settle the remaining 150 cr on your slam note.');
  h.banner.destroy();
});

test('structural refusals name the condition that must change', () => {
  const h = harness({ data: { stationId: 'station_sealed', quarantine: true } });
  h.bus.emit('dock:attempt', { stationId: h.stationId });
  assert.match(h.state.ui.dockDeny.remedy, /quarantine seal to lift/);
  h.banner.destroy();
});

test('no derivable condition means no remedy line is invented', () => {
  const h = harness({ data: { stationId: 'station_marked', hostile: true, minRep: 3 } });
  assert.equal(resolveDockDeny(h.state, h.stationId).reason, 'hostile_rep');
  h.bus.emit('dock:attempt', { stationId: h.stationId });
  assert.equal(h.state.ui.dockDeny.remedy, null);
  assert.equal(h.denied[0].remedy, null);
  h.banner.destroy();
});

test('a dockable station stays silent, and a producer remedy field wins verbatim', () => {
  const h = harness({ data: { stationId: 'station_open' } });
  h.bus.emit('dock:attempt', { stationId: h.stationId });
  assert.equal(h.state.ui?.dockDeny, undefined);
  assert.equal(h.denied.length, 0);
  h.banner.destroy();
  assert.equal(dockDenyRemedyLine({}, { reason: 'private', remedy: '  Custom   remedy. ' }), 'Custom remedy.');
  assert.equal(dockDenyRemedyLine({}, null), null);
  assert.equal(dockDenyRemedyLine({}, { reason: 'mystery_code' }), null);
});
