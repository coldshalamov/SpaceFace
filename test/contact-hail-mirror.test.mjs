import test from 'node:test';
import assert from 'node:assert/strict';

import { scanner } from '../src/systems/scanner.js';
import { snapshotSimState, canonicalStringify } from '../src/core/simSnapshot.js';
import { save } from '../src/save/saveSystem.js';
import { defaultPlayer } from '../src/core/gameState.js';

// fh2-feel-frame-32: the scanner publishes who you are hailing as
// `state.player.hailTargetId` (entity id or null) so render/UI readers never touch
// the scanner's private `_contactHail`. The mirror is presentation-only: it follows
// every hail write (request/choice/cancel/TTL/reset), is omitted from the sim
// snapshot hash, and is never saved (rebuilt null on init/load).

function entity(id, overrides = {}) {
  const base = {
    id,
    type: 'ship',
    alive: true,
    team: 2,
    pos: { x: 120, z: 0 },
    vel: { x: 0, z: 0 },
    data: {},
  };
  return {
    ...base,
    ...overrides,
    pos: { ...base.pos, ...(overrides.pos || {}) },
    data: { ...base.data, ...(overrides.data || {}) },
  };
}

function patrol(id = 'patrol-1') {
  return entity(id, {
    data: {
      trafficRole: 'patrol',
      callsign: 'CONCORD SEVEN',
      ai: { passive: true, lawful: true, spawnContext: 'patrol' },
    },
  });
}

function baseState(target) {
  const player = entity('player', { team: 1, pos: { x: 0, z: 0 }, data: {} });
  const entities = new Map([[player.id, player]]);
  if (target) entities.set(target.id, target);
  return {
    mode: 'flight',
    simTime: 10,
    tick: 600,
    meta: {},
    playerId: player.id,
    player: {
      team: 1,
      targetId: target && target.id,
      credits: 4321,
      heat: 0,
      activeShipIndex: 0,
      ownedShips: [{
        defId: 'ship_kestrel',
        fittings: [null, null, null, null, null, 'mod_cargo_scanner_s'],
      }],
      moduleInventory: [],
      cargo: { items: { cmdty_ore_common: 3 } },
    },
    entities,
    entityList: [...entities.values()],
    input: { actions: {} },
    ui: { docked: false },
    world: { currentSectorId: 'sector_test', scanPings: {} },
    factions: { faction_scn: { rep: 7 } },
    traffic: { freighters: [] },
    pirateParley: { squads: {} },
    economy: {},
    missions: {},
    scenario: {},
    story: {},
    combat: {},
    stationLife: null,
  };
}

function busHarness() {
  const listeners = new Map();
  const events = [];
  return {
    events,
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    off(name, fn) {
      const rows = listeners.get(name) || [];
      const i = rows.indexOf(fn);
      if (i >= 0) rows.splice(i, 1);
    },
    emit(name, payload) {
      events.push({ name, payload: payload === undefined ? payload : structuredClone(payload) });
      for (const fn of [...(listeners.get(name) || [])]) fn(payload);
    },
  };
}

function mount(state) {
  const bus = busHarness();
  const system = Object.create(scanner);
  system.init({ state, bus });
  return { state, bus, system };
}

function emitted(bus, name) {
  return bus.events.filter((row) => row.name === name).map((row) => row.payload);
}

function requestHail(bus, targetId = 'patrol-1') {
  bus.emit('contactHail:request', { targetId, source: 'test' });
  return emitted(bus, 'contactHail:offer').at(-1);
}

test('init publishes null, even over a stale preset mirror value', () => {
  const state = baseState(patrol());
  state.player.hailTargetId = 'stale-id';
  mount(state);
  assert.equal(state.player.hailTargetId, null);
});

test('a hail request sets the mirror to the hailed ship, matching the live offer', () => {
  const state = baseState(patrol());
  const { bus, system } = mount(state);
  assert.equal(state.player.hailTargetId, null);

  const offer = requestHail(bus);
  assert.ok(offer, 'the real request route produced an offer');
  assert.equal(state.player.hailTargetId, 'patrol-1');
  assert.equal(state.player.hailTargetId, system._contactHail.targetId,
    'the mirror is the published copy of the scanner-owned offer');
});

test('answering the hail (choice) clears the mirror to null', () => {
  const state = baseState(patrol());
  const { bus } = mount(state);
  const offer = requestHail(bus);
  assert.equal(state.player.hailTargetId, 'patrol-1');

  bus.emit('contactHail:choice', { requestId: offer.requestId, targetId: offer.targetId, choice: 'status' });
  assert.ok(emitted(bus, 'contactHail:response').length > 0, 'the choice was consumed');
  assert.equal(state.player.hailTargetId, null);
});

test('cancelling the hail clears the mirror to null', () => {
  const state = baseState(patrol());
  const { bus } = mount(state);
  const offer = requestHail(bus);
  assert.equal(state.player.hailTargetId, 'patrol-1');

  bus.emit('contactHail:cancel', { requestId: offer.requestId, targetId: offer.targetId });
  assert.equal(state.player.hailTargetId, null);
});

test('expiring the hail offer (TTL) clears the mirror to null', () => {
  const state = baseState(patrol());
  const { bus, system } = mount(state);
  const offer = requestHail(bus);
  assert.equal(state.player.hailTargetId, 'patrol-1');

  state.simTime = offer.expiresAt;
  system._updateContactHail(state);
  assert.equal(state.player.hailTargetId, null);
  assert.equal(system._contactHail, null);
});

test('a save:loaded reset leaves the mirror null', () => {
  const state = baseState(patrol());
  const { bus } = mount(state);
  requestHail(bus);
  assert.equal(state.player.hailTargetId, 'patrol-1');

  bus.emit('save:loaded');
  assert.equal(state.player.hailTargetId, null);
});

test('direct clear through the scanner lifecycle clears the mirror', () => {
  const state = baseState(patrol());
  const { bus, system } = mount(state);
  requestHail(bus);
  assert.equal(state.player.hailTargetId, 'patrol-1');

  assert.equal(system._clearContactHail('closed'), true);
  assert.equal(state.player.hailTargetId, null);
});

// fh2-feel-frame-33 fix round: a live offer RETAINS when the lock drops. The retention poll
// evaluates the offer's own target (player-clone override), so the mirror — and with it the
// sigil circle and camera hail hold that read it — survives unlock far past one poll, while
// TTL, range, a different lock, cancel and choice still end it exactly as before.
function dropLockAndPoll(state, system, steps = 90) {
  state.player.targetId = null;
  for (let i = 0; i < steps; i++) {
    state.tick++;
    state.simTime += 1 / 60;
    system.update(1 / 60, state);
  }
}

test('dropping the lock retains the live hail past the poll; the choice still answers unlocked', () => {
  const state = baseState(patrol());
  const { bus, system } = mount(state);
  const offer = requestHail(bus);
  assert.equal(state.player.hailTargetId, 'patrol-1');

  dropLockAndPoll(state, system);
  assert.equal(state.player.hailTargetId, 'patrol-1',
    'the mirror survives unlock well past one retention poll');
  assert.ok(system._contactHail, 'the live offer itself is retained, not just its mirror');

  bus.emit('contactHail:choice', { requestId: offer.requestId, targetId: offer.targetId, choice: 'status' });
  assert.ok(emitted(bus, 'contactHail:response').length > 0, 'the choice answers with no lock held');
  assert.equal(state.player.hailTargetId, null, 'answering clears the mirror');
});

test('dropping the lock then cancelling clears the retained hail', () => {
  const state = baseState(patrol());
  const { bus, system } = mount(state);
  const offer = requestHail(bus);
  dropLockAndPoll(state, system, 30);
  assert.equal(state.player.hailTargetId, 'patrol-1', 'retained before cancel');

  bus.emit('contactHail:cancel', { requestId: offer.requestId, targetId: offer.targetId });
  assert.equal(state.player.hailTargetId, null);
  assert.equal(system._contactHail, null);
});

test('dropping the lock then TTL expiry clears the retained hail', () => {
  const state = baseState(patrol());
  const { bus, system } = mount(state);
  const offer = requestHail(bus);
  dropLockAndPoll(state, system, 30);
  assert.equal(state.player.hailTargetId, 'patrol-1', 'retained before expiry');

  state.simTime = offer.expiresAt;
  system._updateContactHail(state);
  assert.equal(state.player.hailTargetId, null, 'TTL still expires a retained hail');
  assert.equal(system._contactHail, null);
});

test('dropping the lock does not retain past hail range', () => {
  const target = patrol();
  const state = baseState(target);
  const { bus, system } = mount(state);
  requestHail(bus);
  state.player.targetId = null;
  target.pos.x = 9000; // beyond CONTACT_HAIL_RANGE from the player hull at the origin
  for (let i = 0; i < 30; i++) {
    state.tick++;
    state.simTime += 1 / 60;
    system.update(1 / 60, state);
  }
  assert.equal(state.player.hailTargetId, null, 'range still retires the retained hail');
  assert.equal(system._contactHail, null);
});

test('retention does not override a different lock', () => {
  const state = baseState(patrol());
  const { bus, system } = mount(state);
  requestHail(bus);
  const other = patrol('other-1');
  state.entities.set(other.id, other);
  state.entityList.push(other);
  state.player.targetId = 'other-1';
  for (let i = 0; i < 30; i++) {
    state.tick++;
    state.simTime += 1 / 60;
    system.update(1 / 60, state);
  }
  assert.equal(state.player.hailTargetId, null, 'locking something else still ends the hail');
  assert.equal(system._contactHail, null);
});

test('the mirror is omitted from the sim snapshot hash surface', () => {
  const state = baseState(patrol());
  const { bus } = mount(state);
  requestHail(bus);
  assert.equal(state.player.hailTargetId, 'patrol-1');

  // The omission is a pure function of the key's presence: pin it with a numeric id too.
  state.player.hailTargetId = 7;
  const snapshot = snapshotSimState(state);
  assert.equal(Object.hasOwn(snapshot.player, 'hailTargetId'), false);
  assert.equal(canonicalStringify(snapshot).includes('hailTargetId'), false);

  // And an otherwise identical state without the mirror hashes identically.
  const bare = baseState(patrol());
  bare.player.hailTargetId = 7;
  delete bare.player.hailTargetId;
  bare.player.hailTargetId = undefined;
  const bareSnapshot = snapshotSimState(bare);
  assert.equal(canonicalStringify(snapshot.player), canonicalStringify(bareSnapshot.player));
});

test('the fresh player record (New Game seam) starts the mirror at strict null', () => {
  const fresh = defaultPlayer();
  assert.equal(Object.hasOwn(fresh, 'hailTargetId'), true);
  assert.equal(fresh.hailTargetId, null);
});

test('serialize -> restore with no live offer rebuilds the mirror at strict null', () => {
  const state = baseState(patrol());
  const { bus } = mount(state);
  requestHail(bus);
  assert.equal(state.player.hailTargetId, 'patrol-1');

  const saveSystem = Object.create(save);
  saveSystem.state = state;
  const saved = saveSystem._serializePlayer();
  assert.equal(Object.hasOwn(saved, 'hailTargetId'), false, 'the saved record never carries the mirror');

  // The restore rebuilds the player record in place over the fresh defaults; a key
  // absent from both the defaults and the save would be deleted outright (undefined,
  // not null). The mirror must survive the rebuild as strict null.
  saveSystem._restorePlayer(saved);
  assert.equal(Object.hasOwn(state.player, 'hailTargetId'), true);
  assert.equal(state.player.hailTargetId, null);
});

test('the mirror is not saved: the player save record drops it (live producer)', () => {
  const state = baseState(patrol());
  const { bus } = mount(state);
  requestHail(bus);
  assert.equal(state.player.hailTargetId, 'patrol-1');

  const saveSystem = Object.create(save);
  saveSystem.state = state;
  const record = saveSystem._serializePlayer();
  assert.equal(Object.hasOwn(record, 'hailTargetId'), false,
    'hailTargetId must never enter a save envelope; it rebuilds null on load');
  assert.equal(record.credits, 4321, 'the rest of the player record still serializes');
});
