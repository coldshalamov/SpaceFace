import test from 'node:test';
import assert from 'node:assert/strict';
import { ORDNANCE_TAG } from '../src/combat/picketSeeker.js';
import { shoveSeekers } from '../src/systems/seekerReturn.js';

test('only a successful Shove answers, once per front even across ticks', () => {
  const round = (id, x) => ({ id, alive: true, collides: true, pos: { x, z: 5 },
    vel: { x: -100, z: 0 }, team: 'red', data: { seeker: true, projSpeed: 100 } });
  const lane = new Set([round(2, 20), round(3, 70)]);
  const state = { playerId: 1, entities: new Map([[1, { id: 1, alive: true, team: 'blue' }]]),
    entityIndex: { byTag: new Map([[ORDNANCE_TAG, lane]]) } };
  const field = { center: { x: 0, z: 5 }, createdAt: 0, radius: 100 };
  const deployed = { swarmFeelPhases: { punchPressure: 1, punchS: 1 } };
  const cues = [], turns = [];
  const bus = { emit(id, p) {
    if (id === 'audio:cue') cues.push(p);
    if (id === 'seeker:turned') turns.push(p.missileId);
  } };
  shoveSeekers(state, bus, field, deployed, 0, 0.01);
  assert.deepEqual(cues, []);
  shoveSeekers(state, bus, field, deployed, 0.2, 0.01);
  assert.deepEqual(turns, [2]);
  shoveSeekers(state, bus, field, deployed, 0.7, 0.01);
  assert.deepEqual(turns, [2, 3]);
  assert.deepEqual(cues.map(c => c.id), ['sfx_seeker_turned']);
  assert.deepEqual(cues[0].position, [...lane][0].pos, 'sound follows the actual deflected round');
  lane.add(round(4, 20));
  shoveSeekers(state, bus, { ...field }, deployed, 0.2, 0.01);
  assert.deepEqual(turns, [2, 3, 4]);
  assert.equal(cues.length, 2);
});
