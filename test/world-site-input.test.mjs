import assert from 'node:assert/strict';
import test from 'node:test';

import { input } from '../src/systems/input.js';
import { DEFAULTS } from '../src/data/inputBindingLabels.js';
import { selectedWorldSiteTarget } from '../src/core/inputCapture.js';
import { mining } from '../src/systems/mining.js';
import { tab, shiftTab, clearSelection } from './helpers/tabSelect.mjs';

function entitiesFixture() {
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, flags: {} };
  const hostile = { id: 2, type: 'ship', alive: true, team: 1, pos: { x: 80, z: 0 }, radius: 10, data: {} };
  const site = {
    // Same team as the player: a selected relay proxy is not a combat target, or the context
    // gate would take the site-beam slice away while it is being aimed at.
    id: 3, type: 'wreck', alive: true, team: 0, pos: { x: 100, z: 20 }, radius: 2, flags: {},
    data: { worldSiteTargetable: true, worldSiteId: 'world_site_helios_relay', worldSiteComponentId: 'relay_core' },
  };
  const asteroid = { id: 4, type: 'asteroid', alive: true, pos: { x: 40, z: 0 }, radius: 8, data: {} };
  return { player, hostile, site, asteroid };
}

function inputHarness(gamepad = null, touch = null) {
  const host = Object.create(input);
  host._keys = Object.create(null);
  host._ndc = { x: 0, y: 0 };
  host._screen = { x: 0, y: 0, active: false };
  host._m0 = host._m1 = host._keys.KeyF = false;
  host._lastKbmMs = 0;
  host.helpers = { raycastToPlane: () => ({ x: 100, z: 0 }) };
  host.bus = { emit() {} };
  host.gamepad = gamepad;
  host.touch = touch;
  return host;
}

function stateFixture() {
  const e = entitiesFixture();
  const entities = new Map(Object.values(e).map((entity) => [entity.id, entity]));
  return {
    ...e,
    state: {
      mode: 'flight', tick: 1, simTime: 0, playerId: 1, entities, entityList: [...entities.values()],
      settings: {}, nav: {}, ui: { screenStack: [] },
      player: { targetId: e.site.id, tether: { active: false, targetId: null } },
      input: { actions: {}, aimWorld: { x: 0, z: 0 }, mouseNdc: { x: 0, y: 0 }, pointerScreen: { x: 0, y: 0, active: false } },
    },
  };
}

test('Tab/X target cycle explicitly includes non-hostile World Site proxies', () => {
  const { state, site } = stateFixture();
  const events = [];
  const bus = { emit(name, payload) { events.push({ name, payload }); } };
  state.player.targetId = null;
  shiftTab(state);
  assert.equal(state.player.targetId, site.id);
});

test('browser target cycling excludes a proxy until its presentation owner is admitted', () => {
  const { state, site } = stateFixture();
  const rootId = 'world_site_helios_relay/root';
  site.data.presentationOwnerWorldRecordId = rootId;
  const root = {
    id: 5, type: 'fx', alive: true, presentationAdmission: 'pending', pos: { x: 100, z: 20 },
    data: { worldRecordId: rootId, placeId: 'place_claim_outpost_relay' },
  };
  state.render = { scene: {} };
  state.entities.set(root.id, root);
  state.entityList.push(root);
  state.player.targetId = null;
  shiftTab(state);
  assert.notEqual(state.player.targetId, site.id);
  root.presentationAdmission = 'ready';
  shiftTab(state);
  assert.equal(state.player.targetId, site.id);
});

test('selected site precedence is explicit and aimed mining still follows the cursor', () => {
  const { state, site, asteroid } = stateFixture();
  const player = state.entities.get(state.playerId);
  const host = Object.create(mining);
  host._mineableScratch = [];
  host._diag = {};
  host.state = state;
  state.input.actions.siteBeam = false;
  assert.equal(host._acquireTarget(player, 500, state), asteroid,
    'ordinary aimed mining ignores a merely selected site');
  state.input.actions.siteBeam = true;
  assert.equal(host._acquireTarget(player, 500, state), site,
    'explicit contextual site action selects the site');
  assert.equal(host._acquireTarget(player, 60, state), null,
    'an out-of-range site cannot turn the site beam on the nearer rock');
  host._beaming = true;
  // Two-field lock contract: _setLockTargetId mirrors _lockTargetId onto
  // player.miningTargetId; a disagreement reads as the locked body already gone.
  host._setLockTargetId(asteroid.id);
  assert.equal(host._acquireTarget(player, 500, state), asteroid);
  host._beaming = false;
  state.player.tether = { active: true, targetId: asteroid.id };
  assert.equal(host._acquireTarget(player, 500, state), asteroid);
});

test('the site-beam wheel slice is contextual to a selected site while LT remains the site beam', () => {
  // G18-02: siteBeam has no default key — it is a wheel latch slice, still rebindable.
  for (const scheme of Object.values(DEFAULTS.SCHEMES)) assert.deepEqual(scheme.siteBeam, []);
  const fixture = stateFixture();
  const host = inputHarness();
  host.state = fixture.state;
  host.applyWheelVerb({ action: 'siteBeam', phase: 'toggle' });
  host.update(1 / 60, fixture.state);
  assert.equal(fixture.state.input.fireGroup, 2);
  assert.equal(fixture.state.input.actions.siteBeam, true);
  assert.equal(fixture.state.input.actions.aimedMine, false);
  assert.equal(selectedWorldSiteTarget(fixture.state), fixture.site);

  fixture.state.player.targetId = fixture.asteroid.id;
  host.update(1 / 60, fixture.state);
  assert.equal(fixture.state.input.fireGroup, null, 'the site latch claims nothing without a selected site');
  assert.equal(fixture.state.input.actions.siteBeam, false);
  host.applyWheelVerb({ action: 'siteBeam', phase: 'toggle' });

  // A saved KeyB binding restores the dedicated-key route through the same selected-site lane.
  fixture.state.settings = { controls: { bindings: { siteBeam: ['KeyB'] } } };
  host._keys.KeyB = true;
  fixture.state.player.targetId = fixture.site.id;
  host.update(1 / 60, fixture.state);
  assert.equal(fixture.state.input.fireGroup, 2, 'a rebound siteBeam key drives the same lane');
  assert.equal(fixture.state.input.actions.siteBeam, true);
  host._keys.KeyB = false;

  const gp = {
    lastActiveMs: 1,
    tick() {}, isConnected: () => true,
    axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0 },
    actions: { mine: { held: true } },
  };
  const padHost = inputHarness(gp);
  fixture.state.player.targetId = fixture.site.id;
  padHost.update(1 / 60, fixture.state);
  assert.equal(fixture.state.input.fireGroup, 2, 'gamepad LT drives the same selected-site beam');
  assert.equal(fixture.state.input.actions.siteBeam, true);
  assert.equal(fixture.state.input.actions.aimedMine, false);
});

test('wheel aimed-mine and touch Mine retain aimed-rock semantics even while a World Site is selected', () => {
  const fixture = stateFixture();
  const player = fixture.state.entities.get(fixture.state.playerId);
  const miningHost = Object.assign(Object.create(mining), { _mineableScratch: [], _diag: {}, state: fixture.state });

  // RMB is the Line now, however long it is held — it can never become a mining beam.
  const mouseHost = inputHarness();
  mouseHost._keys.KeyF = true;
  for (let i = 0; i < 19; i++) mouseHost.update(1 / 60, fixture.state);
  assert.equal(fixture.state.input.actions.siteBeam, false);
  assert.equal(fixture.state.input.actions.aimedMine, false, 'RMB is the Line — never the beam');
  assert.equal(fixture.state.input.fireGroup, null, 'a selected site cannot inherit the Line hold');
  mouseHost._keys.KeyF = false;

  // The wheel MINE BEAM latch is the cursor-aimed route: it ignores the selected site, which
  // only the explicit site-beam slice or the pad LT claims.
  const wheelHost = inputHarness();
  wheelHost.state = fixture.state;
  wheelHost.applyWheelVerb({ action: 'aimedMine', phase: 'toggle' });
  wheelHost.update(1 / 60, fixture.state);
  assert.equal(fixture.state.input.actions.siteBeam, false);
  assert.equal(fixture.state.input.actions.aimedMine, true);
  assert.equal(miningHost._acquireTarget(player, 500, fixture.state), fixture.asteroid);
  wheelHost.applyWheelVerb({ action: 'aimedMine', phase: 'toggle' });

  const touch = {
    lastActiveMs: 2,
    tick() {}, isConnected: () => true,
    axes: { leftX: 0, leftY: 0, rightX: 1, rightY: 0 },
    actions: { mine: { held: true } },
  };
  const touchHost = inputHarness(null, touch);
  touchHost.update(1 / 60, fixture.state);
  assert.equal(fixture.state.input.actions.siteBeam, false);
  assert.equal(fixture.state.input.actions.aimedMine, true);
  assert.equal(miningHost._acquireTarget(player, 500, fixture.state), fixture.asteroid);
});
