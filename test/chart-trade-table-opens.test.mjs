// The chart's trade table stays shut until prices are known at both ends of a route, and the
// player's own choice wins after that.
import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.document ||= {};
const { chartScreen } = await import('../src/ui/chart/chartScreen.js');
const { SECTORS } = await import('../src/data/sectors.js');

function chart(open = null) {
  const attrs = {};
  return Object.assign(Object.create(chartScreen), {
    _deckOpen: open,
    _lastDeckKey: null,
    _deckEl: { hidden: true },
    _deckTableEl: { innerHTML: '' },
    _deckSortBtn: null,
    _tradeToggle: { setAttribute: (name, value) => { attrs[name] = value; } },
    attrs,
  });
}

function pilot(pricedIds) {
  const row = (buy, sell) => ({ cmdty_ore_iron: { buy, sell, stock: 100, role: 'consume' } });
  const prices = { station_helios: row(2, 1), station_depot3: row(60, 50) };
  return {
    simTime: 0,
    playerId: 1,
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 }, maxSpeed: 200 }]]),
    player: { credits: 5000, cargo: { items: {}, capVolume: 100, usedVolume: 0 } },
    world: { sectors: Object.fromEntries(SECTORS.map((s) => [s.id, s])), currentSectorId: 'sector_helios_prime' },
    economy: { marketIntel: Object.fromEntries(pricedIds.map((id) => [id, { seenAtT: 0, snapshot: prices[id] }])) },
  };
}

test('a new pilot sees no table, and opening it shows guesses marked as guesses', () => {
  const shut = chart();
  shut._updateCargoDeck(pilot([]));
  assert.equal(shut._deckEl.hidden, true);
  assert.equal(shut._deckTableEl.innerHTML, '');
  assert.equal(shut.attrs['aria-expanded'], 'false');

  const opened = chart(true);
  opened._updateCargoDeck(pilot([]));
  assert.equal(opened._deckEl.hidden, false);
  assert.equal(opened.attrs['aria-expanded'], 'true');
  assert.match(opened._deckTableEl.innerHTML, /price guess/);
});

test('prices at both ends open the table by itself unless the player shut it', () => {
  const priced = pilot(['station_helios', 'station_depot3']);
  const auto = chart();
  auto._updateCargoDeck(priced);
  assert.equal(auto._deckEl.hidden, false);

  const refused = chart(false);
  refused._updateCargoDeck(priced);
  assert.equal(refused._deckEl.hidden, true);
});

test('an open table with nothing to trade says so', () => {
  const broke = pilot([]);
  broke.player.credits = 0;
  const view = chart(true);
  view._updateCargoDeck(broke);
  assert.match(view._deckTableEl.innerHTML, /No route pays from here/);
});

test('a row for a station in this sector heads there, and a row for another sector plots a course', () => {
  const press = (destinationId) => {
    const state = pilot([]);
    const events = [];
    const view = chart(true);
    let refreshed = false;
    Object.assign(view, {
      _ctx: { state, bus: { emit: (type, payload) => events.push({ type, payload }) } },
      _deckRoutes: [{ destinationId }],
      _setCameraFraming() {},
      refresh() { refreshed = true; },
    });
    assert.equal(view._activateDeckRoute(0), true);
    const course = events.find((e) => e.type === 'ui:setCourse');
    assert.ok(course, JSON.stringify(events));
    return { course: course.payload, stayedOpen: refreshed };
  };
  const helios = SECTORS.find((s) => s.id === 'sector_helios_prime');
  const neighbour = helios.stations.find((s) => s.id !== 'station_helios');
  const near = press(neighbour.id);
  assert.deepEqual([near.course.pos.x, near.course.pos.z], [neighbour.pos.x, neighbour.pos.z]);
  assert.equal(near.stayedOpen, false);

  const far = press('station_depot3');
  assert.equal(far.course.type, 'sector');
  assert.equal(far.stayedOpen, true);
});

test('a good missing from a visited market is not offered there', async () => {
  const { buildTradeLanesModel } = await import('../src/ui/navigation/cargoDeck.js');
  const routes = buildTradeLanesModel(pilot(['station_helios']), 1e6);
  assert.ok(routes.length);
  assert.ok(routes.every((r) => r.commodityId === 'cmdty_ore_iron'));
});
