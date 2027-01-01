import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';
import { CAGE } from '../src/features/tare/scale.js';

function advance(site, until, input = {}, limit = 12) {
  for (let i = 0; i < limit * 60 && !until(); i++) {
    tickTare(site, { ...site.state.input, ...input });
  }
  assert.ok(until(), site.beat.id + ' at ' + site.state.simTime);
}

test('Ines and Sump can take an idle pilot from the first 54 spots through both shutters', () => {
  const site = enterTare();
  const pilot = site.pilot;
  assert.equal(site.beat.id, 'cabinet');
  assert.equal([...site.cabinet.people.values()].filter(p => p.drone).length, 53);
  advance(site, () => !!site.scale, {}, 65);
  assert.equal(site.cabinet.roll.covered, 'twice');
  assert.equal(pilot.hull, 18);
  assert.equal(site.scale.count, 613);
  advance(site, () => site.scale.phase === 'pilot');
  assert.equal(site.scale.count, 612);
  advance(site, () => !!site.scale.stamped, {}, 20);
  const s = site.scale;
  assert.deepEqual([s.gross, s.tare, s.net], [1.9, 1.9, 0]);
  advance(site, () => s.ghost);
  assert.deepEqual([s.gross, s.tare, s.net], [0.3, null, 0.3]);
  advance(site, () => !s.ghost);
  assert.ok(Math.abs(site.state.simTime - s.ghostAt - 2) < 0.02);
  assert.deepEqual([s.gross, s.tare, s.net], [0, null, 0]);
  advance(site, () => pilot.pos.z > -1005, {}, 16);
  assert.equal(site.pilot, pilot);
  assert.equal(site.pilot.mass, 1.9);
});

test('full thrust hits the bar, then waits for the empty count before the lane opens', () => {
  const site = enterTare('scale'), s = site.scale;
  let frames = 0;
  for (let i = 0; i < 60 * 30 && site.beat.id === 'scale'; i++) {
    tickTare(site, { ...site.state.input, moveZ: 1 });
    if (s.ghost) frames++;
    if (!s.exitOpen) assert.ok(site.pilot.pos.z < -1005);
  }
  assert.ok(s.bent && s.stamped > s.bent);
  assert.ok(frames >= 120 && frames <= 121);
  assert.ok(site.pilot.pos.z > -1005);
});

test('Amsel gives the wire figure two seconds of darkness on Wick’s turn', () => {
  const site = enterTare('scale'), s = site.scale;
  advance(site, () => s.phase === 'wick');
  tickTare(site, { ...site.state.input, rope: true, aimWorld: { x: CAGE.x, z: -CAGE.y } });
  assert.ok(s.figure && s.lampOut);
  advance(site, () => !s.lampOut);
  assert.ok(Math.abs(site.state.simTime - s.figure - 2) < 0.02);
});
