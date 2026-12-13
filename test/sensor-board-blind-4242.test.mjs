// A dead or jammed sensor bank already refuses the scan pulse. The scope
// kept painting the same contacts. Seed 4242: the census is the scope.
import test from 'node:test';
import assert from 'node:assert/strict';

import { radarBoardBlind } from '../src/ui/map/contactVisibility.js';
import { censusMinimapContacts, createMinimapCensus } from '../src/ui/chart/chartMinimap.js';

const RANGE = 4000;

function ship(id, x, team) {
  return {
    id, type: 'ship', alive: true, team, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    data: { namedLaneContactId: `lane-${id}` },
  };
}
function station(id, x, gate) {
  return {
    id, type: 'station', alive: true, team: 0, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    data: gate ? { isGate: true } : {},
  };
}
function wreck(id, x) {
  return {
    id, type: 'wreck', alive: true, team: 0, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {},
  };
}

const CONTACTS = [
  ship(10, 900, 0),
  ship(11, 1200, 1),
  wreck(12, 700),
  station(50, 2200, false),
  station(51, 2800, true),
  ship(16, 5200, 1),
];

function stateFor(mode) {
  const sensor = { effectiveDisabled: mode === 'out' };
  const capabilities = mode === 'jammed' ? { sensor: false } : { sensor: true };
  return {
    playerId: 1,
    factions: {},
    meta: { seed: 4242 },
    combat: {
      entities: {
        1: { subsystems: { subsystem_sensor: sensor }, capabilities },
      },
    },
  };
}

function census(mode, retained = createMinimapCensus()) {
  const player = { id: 1, pos: { x: 0, z: 0 }, team: 0 };
  const state = stateFor(mode);
  censusMinimapContacts(retained, {
    contacts: CONTACTS,
    player,
    state,
    range: RANGE,
    targetId: 11,
    hostileOf: (entity) => entity.team === 1,
    veil: false,
  });
  const ids = (list) => list.map((row) => (row.entity || row).id);
  return {
    hostile: ids(retained.hostile),
    infra: ids(retained.infrastructure),
    neutral: ids(retained.neutral),
    ghosts: ids(retained.ghosts),
    offRange: ids(retained.offRangeHostiles),
    blind: radarBoardBlind(state, player),
  };
}

test('seed 4242 a live sensor bank still paints the scope', () => {
  const seen = census('live');
  assert.equal(seen.blind, false);
  assert.deepEqual(seen.hostile.sort(), [11]);
  assert.ok(seen.neutral.includes(10));
  assert.ok(seen.neutral.includes(12));
  assert.deepEqual(seen.infra.sort(), [50, 51]);
  assert.deepEqual(seen.offRange, [16]);
});

test('seed 4242 a dead sensor bank clears sensed marks and keeps the chart', () => {
  const dead = census('out');
  assert.equal(dead.blind, true);
  assert.deepEqual(dead.hostile, []);
  assert.deepEqual(dead.neutral, []);
  assert.deepEqual(dead.ghosts, []);
  assert.deepEqual(dead.offRange, []);
  assert.deepEqual(dead.infra.sort(), [50, 51]);
});

test('seed 4242 a jammed bank clears the same marks, and the scope returns when the bank does', () => {
  const retained = createMinimapCensus();
  const jammed = census('jammed', retained);
  assert.equal(jammed.blind, true);
  assert.deepEqual(jammed.hostile, []);
  assert.deepEqual(jammed.neutral, []);
  assert.deepEqual(jammed.infra.sort(), [50, 51]);
  const back = census('live', retained);
  assert.equal(back.blind, false);
  assert.deepEqual(back.hostile, [11]);
  assert.ok(back.neutral.includes(10));
});
