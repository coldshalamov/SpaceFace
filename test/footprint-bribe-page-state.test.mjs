import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { bribeCost } from '../src/systems/factions.js';
import { footprintScreen } from '../src/ui/screens/footprint.js';

test('Record quotes the traced faction from the page mirror and refreshes when standing changes', () => {
  const factionId = 'faction_scn';
  const state = createGameState(47);
  state.player.credits = 2000;
  state.factions = { [factionId]: { rep: -185, aggro: true, bribesPaid: 1 } };
  const chain = { id: 'pv:standing', nodes: [{ k: 'standing', factionId }] };
  const screen = Object.create(footprintScreen);
  screen._ctx = { state };
  screen._chains = [chain];
  screen._selectedChainId = chain.id;

  assert.equal(bribeCost(factionId), 0, 'the page has no initialized factions system');
  const quote = bribeCost(factionId, state);
  assert.equal(quote, 1872, 'the worker price includes the prior bribe surcharge');
  const hostile = screen._verbState().bribeState;
  assert.equal(hostile.enabled, true);
  assert.equal(hostile.cost, quote);
  const signature = screen._boardSignature(screen._chains, 0, state);

  state.factions[factionId].rep = -180;
  assert.notEqual(screen._boardSignature(screen._chains, 0, state), signature);
  state.factions[factionId] = { rep: -29, aggro: false, bribesPaid: 2 };
  const neutral = screen._verbState().bribeState;
  assert.equal(neutral.enabled, false);
  assert.equal(neutral.reason, 'Not hostile — nothing to clear.');
});
