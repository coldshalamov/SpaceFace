// FB-042 — a declared war is one cited headline. A skirmish under the threshold is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createMarketNews } from '../src/ui/marketNews.js';
import { declaredWarHeadline } from '../src/ui/worldNewsBeats.js';

test('war at the threshold is news and a lower tension is not', () => {
  assert.equal(declaredWarHeadline({ pairKey: 'a:b', sides: ['A', 'B'], tension: 10 }), null);
  const headline = declaredWarHeadline({ pairKey: 'faction_scn:faction_dmc', sides: ['Concord', 'Drift'] });
  assert.match(headline.text, /war/);
  assert.ok(headline.sourceRef.includes('faction_scn:faction_dmc'));
  const state = { simTime: 0, meta: { seed: 4242 }, ui: {} };
  const bus = createBus();
  createMarketNews({ state, bus, helpers: { voice: { say: () => false } } });
  bus.emit('conflict:warDeclared', { pairKey: 'faction_scn:faction_dmc', sides: ['Concord', 'Drift'], tension: 40 });
  assert.equal(state.ui.marketNews.log.length, 0);
  bus.emit('conflict:warDeclared', { pairKey: 'faction_scn:faction_dmc', sides: ['Concord', 'Drift'] });
  assert.equal(state.ui.marketNews.log.length, 1);
  assert.ok(state.ui.marketNews.log[0].sourceRef);
});

// SHIFT-19 — the live producer (factions._refreshConflictState) sends `sides` as the pair key's
// raw ids and `sideNames` as the authored names. The headline must read the names, in order.
test('SHIFT-19: a declaration from the live factions owner names both houses, never their ids', async () => {
  const { factions } = await import('../src/systems/factions.js');
  const state = { simTime: 0, meta: { seed: 4242 }, ui: {} };
  const bus = createBus();
  createMarketNews({ state, bus, helpers: { voice: { say: () => false } } });
  const priorBus = factions.bus;
  factions.bus = bus;
  try {
    factions._refreshConflictState('faction_scn:faction_dmc', { tension: 90, state: 'cold' });
  } finally {
    factions.bus = priorBus;
  }
  assert.equal(state.ui.marketNews.log.length, 1);
  const line = state.ui.marketNews.log[0].text;
  assert.equal(line, 'Concord and Drift are at war.');
  assert.doesNotMatch(line, /faction_|_/, 'no raw id reaches the headline');
});

test('SHIFT-19: the headline reads names in payload order and falls back without printing an id', () => {
  const named = declaredWarHeadline({
    pairKey: 'faction_scn:faction_dmc',
    sides: ['faction_scn', 'faction_dmc'],
    sideNames: ['Concord', 'Drift'],
  });
  assert.equal(named.text, 'Concord and Drift are at war.');
  const reversed = declaredWarHeadline({
    pairKey: 'faction_scn:faction_dmc',
    sides: ['faction_dmc', 'faction_scn'],
    sideNames: ['Drift', 'Concord'],
  });
  assert.equal(reversed.text, 'Drift and Concord are at war.', 'source and target order are kept');
  // No authored names on the packet: a known id resolves to its faction, an unknown one is not a name.
  assert.equal(declaredWarHeadline({ pairKey: 'faction_scn:faction_dmc', sides: ['faction_scn', 'faction_dmc'] }).text,
    'Concord and Drift are at war.');
  assert.equal(declaredWarHeadline({ pairKey: 'x:y', sides: ['faction_nowhere', 'faction_dmc'] }).text,
    'Two houses are at war.');
  assert.doesNotMatch(declaredWarHeadline({ pairKey: 'x:y', sides: ['a_b', 'c_d'] }).text, /_/);
});
