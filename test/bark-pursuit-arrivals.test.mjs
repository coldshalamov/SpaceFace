// A bounty warrant's hunter announces the chase. A high-security contract hunter and a wanted
// sweep's cutters arrive on their own messages and used to come in without a word.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { barkDirector } from '../src/systems/barkDirector.js';
import { PURSUIT_BARKS } from '../src/data/barks.js';

test('every posted pursuer says what the run costs', () => {
  const state = createGameState(47);
  state.mode = 'flight';
  state.meta = { ...state.meta, seed: 47 };
  const bus = createBus();
  const said = [];
  const helpers = { voice: { say: (request) => (said.push(request), true) } };
  core.init({ state, bus, helpers, registry: null });
  const patrol = (x) => helpers.spawnEntity({
    type: 'ship', pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 12, hull: 80, hullMax: 80,
    collides: true, team: 1, data: { ai: {}, factionId: 'faction_scn' },
  });
  const hunter = patrol(400);
  const cutter = patrol(500);
  const system = Object.assign({}, barkDirector);
  system.init({ state, bus, helpers, registry: null });

  bus.emit('law:highSecWarrantPosted', { contractId: 'highsec-warrant:47', hunterId: hunter.id });
  bus.emit('law:wantedSweepPosted', { sweepId: 'sweep:47', shipId: cutter.id });

  assert.deepEqual(said.map((r) => [r.speakerId, r.situation, r.event]), [
    [hunter.id, 'law-pursuit', 'law-pursuit:highsec-warrant:47'],
    [cutter.id, 'law-pursuit', 'law-pursuit:sweep:47'],
  ]);
  for (const request of said) assert.ok(PURSUIT_BARKS.faction_scn.includes(request.text));
  system.destroy();
});
