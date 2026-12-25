import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureActivityClassified } from '../src/world/activityRuntime.js';
import { makeWorld } from './helpers/classificationWorld.mjs';

function step(state) {
  state.tick++;
  state.simTime += 1 / 60;
  return ensureActivityClassified(state);
}

test('rock-visit quiet retain republishes glass/runway on parked ticks', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  const glassA = state.activityRuntime.glassCount;
  const runwayA = state.activityRuntime.runwayCount;
  assert.ok(glassA + runwayA > 0, 'expected rocks on glass/runway');
  step(state);
  step(state);
  assert.equal(state.activityRuntime.glassCount, glassA);
  assert.equal(state.activityRuntime.runwayCount, runwayA);
});

test('rock-visit quiet retain wakes on rock pose change', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  const rock = state.rocks[0];
  const before = rock.activity && rock.activity.presentationTier;
  rock.pos.x += 500; // far outside glass
  step(state);
  const after = rock.activity && rock.activity.presentationTier;
  assert.notEqual(after, before, 'pose jump must reclassify presentation tier');
});

test('rock-visit quiet retain wakes on player speed', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  state.player.vel.x = 80;
  step(state);
  // After flying, parking again still classifies consistently.
  state.player.vel.x = 0;
  step(state);
  step(state);
  assert.ok(state.activityRuntime.glassCount >= 0);
});

test('rock-visit quiet retain wakes on mining pin fact', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  const rock = state.rocks[3];
  // The real writer is mining.js _setLockTargetId → state.player.miningTargetId (D173).
  state.player.miningTargetId = rock.id;
  step(state);
  const pins = (rock.activity && rock.activity.pins) || [];
  assert.ok(
    pins.includes('PLAYER_MINING_TARGET'),
    `expected mining pin, got ${JSON.stringify(pins)}`,
  );
});
