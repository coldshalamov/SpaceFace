// TITLE-ATTRACT-1 uses the bundled quantized production cabinet tape, not a
// fetched sidecar. This file keeps the tape's production contract pinned.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SWARM_CABINET_ATTRACT_TAPE } from '../src/ui/swarmCabinetAttractTape.js';

test('the production cabinet tape is bundled and complete', () => {
  assert.equal(SWARM_CABINET_ATTRACT_TAPE.version, 1);
  assert.equal(SWARM_CABINET_ATTRACT_TAPE.seed, 4242);
  assert.equal(SWARM_CABINET_ATTRACT_TAPE.ruleset, 'swarm');
  assert.equal(SWARM_CABINET_ATTRACT_TAPE.arenaId, 'helios_core');
  assert.equal(SWARM_CABINET_ATTRACT_TAPE.sampleHz, 10);
  // A complete twelve-second entrance and counterattack at 10 Hz.
  assert.equal(SWARM_CABINET_ATTRACT_TAPE.frames.length, 120);
  assert.ok(SWARM_CABINET_ATTRACT_TAPE.frames.every((frame) => frame.player && Array.isArray(frame.ships)
    && Array.isArray(frame.projectiles) && Array.isArray(frame.props) && Array.isArray(frame.brood)));
});
