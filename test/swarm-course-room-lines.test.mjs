// fh2-content-first-hour-room-line-variants: Kiln speaks each room's own lines. The two
// space rooms replace the Foundry-only round briefs with lines about their own landmarks;
// every other round and every other room reads exactly as before.
// STRUCT-ROOM-COURSE-TABLES: the room lines live in SWARM_ROOM_COURSES
// (src/data/swarmRoomCourses.js) and are read back through
// swarmCourseFor(round, room) — the live merge path, not the table alone.
import assert from 'node:assert/strict';
import test from 'node:test';

import { SWARM_COURSE, swarmCourseFor } from '../src/data/swarmCourse.js';
import { SWARM_ROOM_COURSES } from '../src/data/swarmRoomCourses.js';

// The rounds whose authored brief names the Foundry's spilled crate, its machinery or its freight lane.
const PLACE_BOUND_ROUNDS = Object.freeze([1, 10, 12, 13, 16, 19, 20, 27, 30]);
const SPACE_ROOMS = Object.freeze(['lagrange_crucible', 'cryo_drift']);
const FOUNDRY_ONLY = /\b(crate|crusher|press|furnace|freight|lane)\b/i;

test('every place-bound round has a Lagrange and a Cryo line in SWARM_ROOM_COURSES', () => {
  assert.deepEqual(Object.keys(SWARM_ROOM_COURSES).sort(), [...SPACE_ROOMS].sort(),
    'room lines live in SWARM_ROOM_COURSES');
  for (const room of SPACE_ROOMS) {
    assert.deepEqual(
      Object.keys(SWARM_ROOM_COURSES[room]).map(Number).sort((a, b) => a - b),
      [...PLACE_BOUND_ROUNDS],
      `${room} covers exactly the place-bound rounds`,
    );
  }
});

test('space-room lines read through swarmCourseFor are non-empty, room-true, and never name Foundry machinery', () => {
  for (const room of SPACE_ROOMS) {
    for (const round of PLACE_BOUND_ROUNDS) {
      const line = swarmCourseFor(round, room)?.twist;
      assert.equal(line, SWARM_ROOM_COURSES[room][round]?.twist,
        `${room} round ${round} reads its SWARM_ROOM_COURSES line through swarmCourseFor`);
      assert.equal(typeof line, 'string', `${room} round ${round} has a twist`);
      assert.ok(line.trim().length > 0, `${room} round ${round} is not empty`);
      assert.equal(FOUNDRY_ONLY.test(line), false,
        `${room} round ${round} names Foundry machinery: "${line}"`);
      assert.notEqual(line, SWARM_COURSE[round - 1].twist,
        `${room} round ${round} is not a reskin of the shared line`);
    }
  }
});

test('the room line changes only the words; the round keeps its name, mechanic and cast', () => {
  for (const room of SPACE_ROOMS) {
    for (const round of PLACE_BOUND_ROUNDS) {
      const base = SWARM_COURSE[round - 1];
      const row = swarmCourseFor(round, room);
      assert.equal(row.twist, SWARM_ROOM_COURSES[room][round].twist);
      for (const field of ['round', 'name', 'twistId', 'answerVerb', 'room', 'cast']) {
        assert.deepEqual(row[field], base[field], `${room} round ${round} keeps ${field}`);
      }
      // Round 1's question asks for the crate; no other question names a place.
      if (round === 1) assert.doesNotMatch(row.question, FOUNDRY_ONLY);
      else assert.equal(row.question, base.question, `${room} round ${round} keeps question`);
    }
  }
});

test('the Foundry and every other room keep the shared lines', () => {
  for (const round of PLACE_BOUND_ROUNDS) {
    const base = SWARM_COURSE[round - 1];
    assert.equal(swarmCourseFor(round, 'helios_core') === base
      || swarmCourseFor(round, 'helios_core').twist === base.twist, true,
    `Foundry round ${round} keeps its line`);
    assert.equal(swarmCourseFor(round).twist, base.twist, `no arena id round ${round}`);
    assert.equal(swarmCourseFor(round, 'storm_lattice').twist, base.twist,
      `an unrelated room round ${round} keeps the shared line`);
  }
});

test('round five offers a shell return only to champions with an intake', () => {
  const foundry = swarmCourseFor(5, 'helios_core');
  const lagrange = swarmCourseFor(5, 'lagrange_crucible');
  const cryo = swarmCourseFor(5, 'cryo_drift');
  assert.equal(lagrange.twist, SWARM_COURSE[4].twist);
  assert.equal(lagrange.flourish.test({ module: { mawFed: true } }), true);
  assert.equal(cryo.flourish, null);
  assert.doesNotMatch(cryo.twist + ' ' + cryo.question, /jaw|mouth|shell/i);
  assert.match(cryo.twist, /flank/);
  assert.notEqual(lagrange.name, foundry.name, 'the local champion still renames round five');
});
