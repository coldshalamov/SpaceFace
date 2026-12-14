// W2-F regression: auto-target's quiet refresh keeps doing its job without stealing a deliberate
// pick or the guns' reconciliation with the line. (The Rope's throw destination these tests once
// pinned is gone: the Rope only lets go, owner ruling 2026-12-13.)
//
// These are behavioural assertions: they drive the real uiRoot scan against real state and assert
// the outcome. No source-string scanning.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { tab } from './helpers/tabSelect.mjs';
import { tickSelection } from '../src/combat/targetSelect.js';
import { resolvePlayerGunTarget } from '../src/combat/autoTargetMode.js';
import { SCANNER_CONTACT_RANGE } from '../src/systems/scanner.js';

const PLAYER_ID = 8;

test('the guns stay reconciled with the tether even while the selection is elsewhere', () => {
  // Lane 3s reconciliation must NOT be undone by the fix above: the gun target is derived from the
  // tether, not from state.player.targetId, so preserving the selection costs the guns nothing.
  const h = createHarness();
  const near = makeHostile(100, { x: 60, z: 0 }, { x: 0, z: 0 });        // a nearer third ship
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });
  const freighter = makeTrader(300, { x: 900, z: 0 }, { x: -12, z: 0 });
  h.add(near, held, freighter);
  h.latch(held.id);
  h.state.player.targetId = freighter.id;

  tickSelection(h.state);

  assert.equal(h.state.player.targetId, freighter.id, 'the selection is the players');
  assert.equal(resolvePlayerGunTarget(h.state).id, held.id,
    'the guns must still be on the ship on the line, not the nearer third ship');
});

test('a stale hostile lock is still replaced — the refresh keeps doing its actual job', () => {
  const h = createHarness();
  const fled = makeHostile(100, { x: SCANNER_CONTACT_RANGE + 800, z: 0 }, { x: 400, z: 0 });
  const inRange = makeHostile(200, { x: 300, z: 0 }, { x: 0, z: 0 });
  h.add(fled, inRange);
  h.state.player.targetId = fled.id;   // hostile lock that has left scanner range

  tickSelection(h.state);

  assert.equal(h.state.player.targetId, inRange.id,
    'an out-of-range HOSTILE lock must still be re-acquired; only non-hostile picks are held');
});

test('a dead non-hostile pick is released rather than held forever', () => {
  const h = createHarness();
  const wreckedTrader = makeTrader(300, { x: 900, z: 0 }, { x: 0, z: 0 });
  const hostile = makeHostile(200, { x: 300, z: 0 }, { x: 0, z: 0 });
  h.add(wreckedTrader, hostile);
  h.state.player.targetId = wreckedTrader.id;
  wreckedTrader.alive = false;

  tickSelection(h.state);

  assert.equal(h.state.player.targetId, null,
    'a destroyed object selection is released and never auto-advances to a hostile');
});

test('an explicit Tab takes the body nearest the pointer, whatever is on the line', () => {
  const h = createHarness();
  const near = makeHostile(100, { x: 60, z: 0 }, { x: 0, z: 0 });
  const held = makeHostile(200, { x: 0, z: 140 }, { x: 90, z: 0 });
  const freighter = makeTrader(300, { x: 900, z: 0 }, { x: 0, z: 0 });
  h.add(near, held, freighter);
  h.latch(held.id);
  h.state.player.targetId = freighter.id;

  tab(h.state);   // a deliberate Tab / auto-target toggle

  assert.equal(h.state.player.targetId, near.id,
    'an explicit Tab is the player asking: the nearest hostile to the pointer');
});

// ---- harness ----------------------------------------------------------------------------------

function createHarness() {
  const state = createGameState(0x5a);
  state.mode = 'flight';
  state.tick = 100;
  state.simTime = 100 / 60;
  state.playerId = PLAYER_ID;
  state.entities.clear();
  state.entityList = state.entityList || [];
  state.entityList.length = 0;

  const player = {
    id: PLAYER_ID, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, maxSpeed: 120, radius: 8, mass: 200,
    flags: {}, cap: 100,
    data: { weapons: [], combat: {}, derived: { cap: 100 } },
  };
  state.entities.set(PLAYER_ID, player);
  state.entityList.push(player);

  state.player.tether = { active: false, targetId: null, phase: 'slack', restLength: 0 };
  state.player.targetId = null;
  state.input.autoFire = true;
  state.input.actions = state.input.actions || {};
  // Cursor parked on the ship: no entity is inside CURSOR_AIM_GRACE, so the aim resolver falls
  // through to the SELECTION branch — the one this regression is about.
  state.input.aimWorld = { x: 0, z: 0 };

  const harness = { state };
  harness.add = (...entities) => {
    for (const e of entities) {
      state.entities.set(e.id, e);
      state.entityList.push(e);
    }
  };
  harness.latch = (targetId, extra = {}) => {
    state.player.tether = {
      active: true, targetId, phase: 'slack', restLength: 0, strain: 0, attachmentId: null, ...extra,
    };
  };
  return harness;
}

// scanner.isHostileToPlayer flags hostility via ai.huntPlayer / forcePlayerTarget / encounter.
function makeHostile(id, pos, vel) {
  return {
    id, type: 'ship', alive: true, team: 1,
    pos: { ...pos }, vel: { ...vel }, rot: 0, angVel: 0, maxSpeed: 120, radius: 10, mass: 500,
    data: { combat: {}, ai: { huntPlayer: true } },
  };
}

// A neutral hauler: the classic throw destination, and something the hostile scan will never pick.
function makeTrader(id, pos, vel) {
  return {
    id, type: 'ship', alive: true, team: 3,
    pos: { ...pos }, vel: { ...vel }, rot: 0, angVel: 0, maxSpeed: 60, radius: 16, mass: 4200,
    data: { combat: {}, ai: { archetype: 'trader', passive: true } },
  };
}
