import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureActivityClassified,
} from '../src/world/activityRuntime.js';
import { makeWorld } from './helpers/classificationWorld.mjs';

function step(state) {
  state.tick++;
  state.simTime += 1 / 60;
  return ensureActivityClassified(state);
}

test('frame quiet retain keeps glass/runway under the incremental owner', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state); // arm
  step(state); // first retain opportunity
  const rt = step(state);
  assert.equal(rt.classifyMode, 'incremental',
    `expected incremental owner, got ${rt.classifyMode}`);
  const glassA = state.activityRuntime.glassCount;
  const runwayA = state.activityRuntime.runwayCount;
  assert.ok(glassA + runwayA > 0, 'expected rocks on glass/runway');
  step(state);
  step(state);
  assert.equal(state.activityRuntime.glassCount, glassA);
  assert.equal(state.activityRuntime.runwayCount, runwayA);
});

test('frame quiet retain wakes on rock pose change', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  step(state);
  assert.equal(state.activityRuntime && ensureActivityClassified(state), ensureActivityClassified(state));
  // force a fresh tick then pose-wake
  const rock = state.rocks[0];
  rock.pos.x += 12;
  const rt = step(state);
  assert.ok(rt.classifyMode !== 'frame-retain' && rt.classifyMode !== 'early-quiet-latch',
    `pose jump must leave quiet retain, got ${rt.classifyMode}`);
});

test('frame quiet retain wakes on player speed', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  step(state);
  state.player.vel.x = 3;
  const rt = step(state);
  assert.notEqual(rt.classifyMode, 'frame-retain');
});

test('frame quiet retain wakes on mining pinFacts', () => {
  const state = makeWorld();
  ensureActivityClassified(state);
  step(state);
  step(state);
  step(state);
  // The real writer is mining.js _setLockTargetId → state.player.miningTargetId (D173).
  state.player.miningTargetId = state.rocks[0].id;
  const rt = step(state);
  assert.notEqual(rt.classifyMode, 'frame-retain');
});
