import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { tab, clearSelection } from './helpers/tabSelect.mjs';
import { createAutoTargetRuntime, tickAutoTarget } from '../src/combat/autoTargetMode.js';

function scene() {
  const state = createGameState(0x7ab);
  const player = { id: 1, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const near = { id: 2, type: 'ship', alive: true, team: 1,
    pos: { x: 120, z: 0 }, vel: { x: 0, z: 24 }, data: { ai: { huntPlayer: true } } };
  const far = { id: 3, type: 'ship', alive: true, team: 1,
    pos: { x: 180, z: 30 }, vel: { x: 0, z: 0 }, data: { ai: { huntPlayer: true } } };
  state.mode = 'flight';
  state.playerId = player.id;
  state.entities = new Map([[player.id, player], [near.id, near], [far.id, far]]);
  state.entityList = [player, near, far];
  state.input.aimWorld = { x: 35, z: -20 };
  const messages = [];
  const bus = { emit(name, payload) { messages.push({ name, payload }); } };
  return { state, player, near, far, bus, messages };
}

test('sel.targeting S3 (owner 2026-12-07): a Tab-locked hostile leads the guns for the mouse too, and the pointer stays physical', () => {
  const { state, near, bus } = scene();
  tab(state);
  assert.equal(state.player.targetId, near.id);
  const raw = state.input.aimAngle;
  tickAutoTarget(state, 1 / 60, bus, createAutoTargetRuntime());
  assert.equal(state.input.autoAim?.targetId, near.id, 'the guns lead the locked hostile');
  assert.notEqual(state.input.aimAngle, raw, 'mouse aim is corrected onto the lead point');
  assert.deepEqual(state.input.aimWorld, { x: 35, z: -20 }, 'the pointer itself is never overwritten');
});

test('W-1 2026-12-06: a pad or touch pilot with the aim stick idle keeps the gun lead with G off', () => {
  const { state, near, bus } = scene();
  tab(state);
  state.input.aimFromIdleStick = true;
  tickAutoTarget(state, 1 / 60, bus, createAutoTargetRuntime());
  assert.equal(state.input.autoFire, false);
  assert.equal(state.input.autoAim?.targetId, near.id, 'no cursor to point with: the guns lead the target');
  assert(state.input.aimAngle > 0, 'guns lead the moving target');
});

test('in G mode the combat target leads the guns', () => {
  const { state, near, bus } = scene();
  tab(state);
  state.input.autoFire = true;
  tickAutoTarget(state, 1 / 60, bus, createAutoTargetRuntime());
  assert.equal(state.input.autoAim?.targetId, near.id);
  assert(state.input.aimAngle > 0, 'guns lead the moving target');
});

test('Tab takes the body nearest the pointer, Tab again walks the list and wraps, clear releases', () => {
  const { state, near, far } = scene();
  tab(state);
  assert.equal(state.player.targetId, near.id);
  tab(state);
  assert.equal(state.player.targetId, far.id);
  tab(state);
  assert.equal(state.player.targetId, near.id, 'the list wraps');
  assert.equal(state.input.targetAssistDisabled, false);
  clearSelection(state);
  assert.equal(state.player.targetId, null);
  assert.equal(state.input.targetAssistDisabled, true);
});
