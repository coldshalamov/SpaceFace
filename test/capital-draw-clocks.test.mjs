import test from 'node:test';
import assert from 'node:assert/strict';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import { capitalBossReadouts } from '../src/presentation/capitalBossPresentation.js';
import { ironMawShotLoad, ironMawSlack, ironMawFeedFlare } from '../src/render/ironMawFirebox.js';
import {
  capitalDrawClock, capitalDrawSample, createCapitalClockView, interpolateCapitalClocks, writeCapitalClocks,
} from '../src/runtime/capitalDrawClocks.js';

function world(clock = 40, simTime = 10, ids = [7]) {
  const fights = {}, entities = new Map();
  for (const id of ids) {
    const fightId = 'maw-' + id;
    entities.set(id, { id, alive: true, occupantGeneration: 3, hull: 300, hullMax: 400, pos: { x: 0, z: 0 } });
    fights[fightId] = {
      fightId, bossId: id, targetId: 1, mode: 'swarm', wave: 5, encounterId: IRON_MAW.id,
      started: true, clock, phase: 'tell', actIndex: 0,
      cast: { id: fightId + ':1', beatId: 'sounding_shot', startedAt: 20, locked: true },
    };
  }
  return { simTime, playerId: 1, entities, swarm: {}, capitalBossEncounters: { fights } };
}

function fight(state) { return state.capitalBossEncounters.fights['maw-7']; }

function capture(state) {
  const dest = new Float64Array(52).fill(NaN);
  const end = writeCapitalClocks(state, dest, 4);
  assert.ok(end > 4 && end <= 52);
  const reader = createCapitalClockView();
  assert.equal(reader.read(dest.subarray(0, end), 4), end);
  return reader.view;
}

test('capital clocks stay sparse, bounded and clear reused views on a broken packet', () => {
  const dest = new Float64Array(52).fill(NaN);
  const state = world(40, 10, [7, 8, 9, 10]);
  const end = writeCapitalClocks(state, dest, 4);
  const reader = createCapitalClockView();
  assert.ok(end <= 52 && dest.subarray(4, end).every(Number.isFinite));
  assert.equal(reader.read(dest, 4), end);
  assert.equal(reader.view.count, 3);
  assert.equal(reader.read(dest.subarray(0, end - 1), 4), -1);
  assert.equal(reader.view, null);
  dest[end - 1] = NaN;
  assert.equal(reader.read(dest, 4), -1);
  dest[4] = 4;
  assert.equal(reader.read(dest, 4), -1);
  const fights = state.capitalBossEncounters.fights;
  fights['maw-7'].terminal = 'won';
  fights['maw-8'].suspended = true;
  fights['maw-9'].started = false;
  state.entities.get(10).alive = false;
  assert.equal(writeCapitalClocks(state, dest, 4), 4);
  assert.equal(dest[4], 4);
  assert.equal(writeCapitalClocks({}, dest, 4), 4);
});

test('warning, readout and shot use the same interpolated score without advancing the fight', () => {
  const state = world(38), f = fight(state);
  const a = capture(world(40, 10, [7, 8])), b = capture(world(43, 10.05, [8, 7]));
  assert.equal(capitalDrawClock(state, f), 38);
  state.capitalDrawClocks = a;
  interpolateCapitalClocks(a, b, 0.5);
  const warning = { castId: f.cast.id, startedAt: f.cast.startedAt };
  const clock = capitalDrawClock(state, f, warning);
  assert.equal(clock, 41.5);
  assert.equal(capitalDrawClock(state, f, { ...warning, castId: 'other' }), 38);
  const [bar] = capitalBossReadouts(state, [], null);
  assert.equal(bar.clock, clock);
  assert.equal(bar.move.castId, warning.castId);
  assert.equal(ironMawShotLoad(f, clock), 21.5 / 150);
  assert.equal(f.clock, 38);
  assert.equal(b.rows[1].clock, 43);
  state.entities.get(7).occupantGeneration++;
  assert.equal(capitalDrawClock(state, f), 38);
});

test('no interpolation across lives, waves, phase changes, new attacks or rewinds', () => {
  for (const change of [
    s => s.entities.get(7).occupantGeneration++,
    s => fight(s).wave++,
    s => fight(s).actIndex++,
    s => { fight(s).phase = 'active'; },
    s => { fight(s).cast.id = 'maw-7:2'; },
    s => { fight(s).cast.beatId = 'port_battery'; },
    s => fight(s).cast.startedAt++,
    s => { fight(s).clock = 39; },
    s => { s.simTime = 9; },
  ]) {
    const a = capture(world()), next = world(44, 10.1);
    change(next);
    interpolateCapitalClocks(a, capture(next), 0.5);
    assert.equal(a.rows[0].clock, 40);
    assert.equal(a.rows[0].simTime, 10);
  }
});

test('a new telegraph can use its own score before slow fight details arrive', () => {
  const mirrored = world(60), recent = world(65);
  const f = fight(mirrored), latest = fight(recent);
  f.phase = 'recovery';
  f.cast = null;
  latest.cast.id = 'maw-7:2';
  latest.cast.startedAt = 63;
  mirrored.capitalDrawClocks = capture(recent);
  const warning = { castId: latest.cast.id, startedAt: latest.cast.startedAt };
  assert.equal(capitalDrawClock(mirrored, f, warning), 65);
  assert.equal(capitalDrawClock(mirrored, f), 60);
  assert.equal(f.phase, 'recovery');
  f.terminal = 'won';
  assert.equal(capitalDrawSample(mirrored, f), null);
});

test('counter slack follows the score while feed uses seconds and never borrows a future stamp', () => {
  const state = world(), f = fight(state);
  f.phase = 'recovery';
  f.cast = null;
  f.recovery = { startedAt: 35, beatId: 'sounding_shot', cancelled: true };
  const before = capture(state);
  state.swarm.mawFedAt = 10;
  const fed = capture(state);
  state.simTime = 10.25;
  f.clock = 55;
  const later = capture(state);
  interpolateCapitalClocks(before, later, 0.5);
  assert.equal(before.rows[0].fedAt, -1);
  interpolateCapitalClocks(fed, later, 0.5);
  state.capitalDrawClocks = fed;
  const sample = capitalDrawSample(state, f);
  assert.equal(sample.simTime, 10.125);
  assert.equal(sample.fedAt, 10);
  assert.ok(ironMawFeedFlare(sample.simTime, sample.fedAt) > 0);
  assert.ok(ironMawSlack(f, capitalDrawClock(state, f)) > ironMawSlack(f));
  f.recovery.cancelled = false;
  assert.equal(capitalDrawClock(state, f), 55);
  f.suspended = true;
  assert.equal(capitalDrawSample(state, f), null);
});
