// GATE9: the cold-boot loading card keeps teaching Telekinesis.
//
// index.html ships the boot card at parse time with a Telekinesis row (line 451). At mount,
// loadingPresenter repaints the card from flightCardRows(state). The real boot state is
// createGameState(), which carries createRunState() — a truthy envelope with phase 'inactive' —
// and no pilot record; the ownership query has nothing to read there, so the row used to vanish.
// The card now teaches it there, while a launch still hides it until the pilot owns it.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { flightCardRows } from '../src/ui/loadingFlightCard.js';

const COLD_BOOT = { settings: {} };
// An Adventure launch is the real boot state plus the adventure scene the presenter knows about.
const ADVENTURE = (pilot) => {
  const state = createGameState(7);
  if (pilot) state.player.pilot = pilot;
  return state;
};
const ADVENTURE_SCENE = { scene: 'adventure' };

test('the real boot state keeps the Telekinesis row index.html ships', () => {
  // The boot state is not empty: createGameState carries an inactive Adventure envelope, so the
  // row must survive that shape or it vanishes on the real cold boot.
  const tk = flightCardRows(createGameState(7)).find((row) => row.verb === 'Telekinesis');
  assert.ok(tk, 'a fresh createGameState teaches Telekinesis');
  assert.equal(tk.keys, 'Right mouse');

  const pilotNoNode = createGameState(7);
  pilotNoNode.player.pilot = { nodes: [] };
  assert.ok(!flightCardRows(pilotNoNode).some((row) => row.verb === 'Telekinesis'),
    'a loaded pilot record with no node hides the row even on an inactive run');

  assert.ok(!flightCardRows(createGameState(7), ADVENTURE_SCENE).some((row) => row.verb === 'Telekinesis'),
    'an Adventure launch (stranger state, adventure scene) is not taught the locked verb');
  assert.ok(!flightCardRows(createGameState(7), { scene: 'restore' }).some((row) => row.verb === 'Telekinesis'),
    'a restore launch is not taught the locked verb');
  assert.ok(flightCardRows(createGameState(7), { scene: 'swarm' }).some((row) => row.verb === 'Telekinesis'),
    'a Swarm launch still teaches it');
});

test('a cold boot keeps Telekinesis in its seat after Target, before Powers', () => {
  const rows = flightCardRows(COLD_BOOT);
  const tk = rows.find((row) => row.verb === 'Telekinesis');
  assert.ok(tk, 'the cold-boot card still teaches Telekinesis');
  assert.equal(tk.keys, 'Right mouse');
  assert.deepEqual(rows.filter((row) => !row.lead).map((row) => row.verb),
    ['Fly', 'Steer and aim', 'Fire', 'Target', 'Telekinesis', 'Powers', 'Boost', 'Pause'],
    'the row keeps its seat under the lead Rope row');
});

test('an Adventure launch teaches Telekinesis only after the pilot takes the Powers node', () => {
  assert.ok(!flightCardRows(ADVENTURE(), ADVENTURE_SCENE).some((row) => row.verb === 'Telekinesis'),
    'an Adventure launch without the node is not taught what it has not unlocked');
  assert.ok(!flightCardRows({ settings: {}, player: { pilot: { nodes: [] } } }).some((row) => row.verb === 'Telekinesis'),
    'a loaded pilot record with no node hides the row even before a run starts');
  assert.ok(flightCardRows(ADVENTURE({ nodes: ['conjurer_telekinesis'] }), ADVENTURE_SCENE).some((row) => row.verb === 'Telekinesis'),
    'an Adventure pilot holding conjurer_telekinesis is taught it');
  for (const phase of ['inactive', 'active']) {
    assert.ok(flightCardRows({ settings: {}, run: { ruleset: 'swarm', phase } }).some((row) => row.verb === 'Telekinesis'),
      `a Swarm run teaches it at phase ${phase}`);
  }
});

test('the card paints with no state at all', () => {
  assert.doesNotThrow(() => flightCardRows(undefined), 'the presenter may paint before state exists');
  assert.ok(flightCardRows(undefined).some((row) => row.verb === 'Telekinesis'),
    'no state is a cold boot and still teaches the verb');
});
