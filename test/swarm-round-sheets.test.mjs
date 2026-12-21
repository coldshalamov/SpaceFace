// STRUCT-ROOM-COURSE-TABLES — every round sheet in every Swarm room obeys
// the sheet law, read through the live path swarmCourseFor(round, room):
// Kiln lines eight words or fewer, flourish lines six or fewer with a real
// test function, turnOn a known moment, music layers from the known four,
// and no banned word in any line. The sixteen pre-existing room lines
// (eight Lagrange, eight Cryo) must still read back exactly.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as swarmCourseModule from '../src/data/swarmCourse.js';
import {
  SWARM_ROOM_COURSES,
  SWARM_ROUND_TURN_ON,
  SWARM_MUSIC_LAYERS,
} from '../src/data/swarmRoomCourses.js';

const { SWARM_COURSE, swarmCourseFor } = swarmCourseModule;

const ROOMS = Object.freeze(['helios_core', 'lagrange_crucible', 'cryo_drift']);
const BANNED = /\b(waves?|lines?|massline|well|gyre|repulsor|arena|level)\b/i;

function wordCount(text) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function assertLine(label, text, maxWords) {
  assert.equal(typeof text, 'string', `${label} is a spoken line`);
  assert.ok(wordCount(text) <= maxWords,
    `${label} has ${wordCount(text)} words, over the ${maxWords}-word limit: "${text}"`);
  assert.equal(BANNED.test(text), false, `${label} carries a banned word: "${text}"`);
  if (/tether/i.test(text)) {
    assert.ok(text.includes('Tether Raider'),
      `${label} says tether without naming the Tether Raider: "${text}"`);
  }
}

test('the old room-lines table is gone — room lines live in SWARM_ROOM_COURSES', () => {
  assert.equal('SWARM_COURSE_ROOM_LINES' in swarmCourseModule, false,
    'SWARM_COURSE_ROOM_LINES was deleted in favour of SWARM_ROOM_COURSES');
  assert.deepEqual(Object.keys(SWARM_ROOM_COURSES).sort(), ['cryo_drift', 'lagrange_crucible']);
  assert.ok(Object.isFrozen(SWARM_ROOM_COURSES), 'the room table is frozen');
  assert.ok(Object.isFrozen(SWARM_ROUND_TURN_ON), 'the turn-on list is frozen');
  assert.ok(Object.isFrozen(SWARM_MUSIC_LAYERS), 'the music layer list is frozen');
});

test('every round in every room obeys the sheet law through swarmCourseFor', () => {
  for (const room of ROOMS) {
    for (let round = 1; round <= 30; round++) {
      const row = swarmCourseFor(round, room);
      assert.ok(row, `${room} round ${round} has a row`);
      assertLine(`${room} round ${round} twist`, row.twist, 8);
      if (row.kiln != null) {
        if (Object.hasOwn(row.kiln, 'turn')) {
          assertLine(`${room} round ${round} kiln.turn`, row.kiln.turn, 8);
        }
        if (Object.hasOwn(row.kiln, 'clear')) {
          assertLine(`${room} round ${round} kiln.clear`, row.kiln.clear, 8);
        }
      }
      if (row.flourish != null) {
        assertLine(`${room} round ${round} flourish.line`, row.flourish.line, 6);
        assert.equal(typeof row.flourish.test, 'function',
          `${room} round ${round} flourish.test is a function`);
      }
      if (Object.hasOwn(row, 'turnOn') && row.turnOn != null) {
        assert.ok(SWARM_ROUND_TURN_ON.includes(row.turnOn),
          `${room} round ${round} turnOn ${row.turnOn} is a known turn moment`);
      }
      if (row.music != null) {
        for (const key of ['open', 'turn', 'mute']) {
          if (!Object.hasOwn(row.music, key)) continue;
          assert.ok(Array.isArray(row.music[key]),
            `${room} round ${round} music.${key} is a layer list`);
          for (const layer of row.music[key]) {
            assert.ok(SWARM_MUSIC_LAYERS.includes(layer),
              `${room} round ${round} music.${key} names known layer ${layer}`);
          }
        }
        if (Object.hasOwn(row.music, 'cut')) {
          assert.ok(row.music.cut === null || SWARM_MUSIC_LAYERS.includes(row.music.cut),
            `${room} round ${round} music.cut is a layer or null`);
        }
      }
    }
  }
});

test('the eight Lagrange and eight Cryo room lines still play through swarmCourseFor', () => {
  const expected = {
    lagrange_crucible: {
      10: 'Break the wing. Then mind the core.',
      12: 'Cut it loose before the core pulls.',
      13: 'Follow the rim lights. Fear the dark.',
      16: 'Traffic rounds the core. Let it work.',
      19: 'They stop at the rim. Bait them.',
      20: "Watch the rim. They'll turn mid-fight.",
      27: 'It rides the core. Hit from the rim.',
      30: 'Feed the core. Dodge. Kill Regent.',
    },
    cryo_drift: {
      10: 'Break the wing. Then mind the cold front.',
      12: 'Cut it loose before the front takes it.',
      13: 'Follow the warm wreck. Fear the dark.',
      16: 'Traffic rides the cold front. Let it.',
      19: 'They stop at the warm wreck. Bait them.',
      20: "Watch the cold front. They'll turn mid-fight.",
      27: 'It rides the front. Hit from the wreck.',
      30: 'Feed the cold. Dodge. Kill Regent.',
    },
  };
  for (const [room, lines] of Object.entries(expected)) {
    for (const [roundKey, twist] of Object.entries(lines)) {
      const round = Number(roundKey);
      assert.equal(SWARM_ROOM_COURSES[room][round]?.twist, twist,
        `${room} round ${round} override in SWARM_ROOM_COURSES`);
      assert.equal(swarmCourseFor(round, room)?.twist, twist,
        `${room} round ${round} twist through swarmCourseFor`);
      assert.equal(swarmCourseFor(round, 'helios_core')?.twist, SWARM_COURSE[round - 1].twist,
        `Foundry round ${round} keeps its own twist`);
    }
  }
});

test('the proving Foundry sheets (rounds 1, 16, 23, 29) carry their full kiln, flourish and music', () => {
  const proving = {
    1: {
      turnOn: 'half',
      kiln: { turn: 'Five left. Make it look easy.', clear: 'Ten. The house has seen worse.' },
      flourishLine: 'Opened with a throw.',
      music: { open: ['pulse'], turn: ['bass'] },
    },
    16: {
      turnOn: 'twist',
      kiln: { turn: "Mind the gap. Or don't.", clear: "Traffic's moving. You're not under it." },
      flourishLine: 'Clean through traffic.',
      music: { open: ['pulse'], turn: ['bass'] },
    },
    23: {
      turnOn: 'twist',
      kiln: { turn: 'Silence. Finally. Carry on.', clear: 'No encore.' },
      flourishLine: 'Shot the conductor.',
      music: { open: ['pulse', 'harmony'], cut: 'harmony' },
    },
    29: {
      turnOn: 'twist',
      kiln: { turn: 'Now.', clear: 'Peace was nice while it lasted.' },
      flourishLine: 'Dropped ten in ten seconds.',
      music: { open: [], turn: ['pulse', 'bass', 'lead'] },
    },
  };
  for (const [roundKey, sheet] of Object.entries(proving)) {
    const round = Number(roundKey);
    const row = swarmCourseFor(round, 'helios_core');
    assert.equal(row.turnOn, sheet.turnOn, `round ${round} turnOn`);
    assert.deepEqual(row.kiln, sheet.kiln, `round ${round} kiln lines`);
    assert.equal(row.flourish.line, sheet.flourishLine, `round ${round} flourish line`);
    assert.equal(typeof row.flourish.test, 'function', `round ${round} flourish test`);
    assert.deepEqual(row.music, sheet.music, `round ${round} music plan`);
  }
  // The flourish tests judge real round facts, not placeholders.
  const round1 = swarmCourseFor(1, 'helios_core');
  assert.equal(round1.flourish.test({ killOrder: [{ cls: 'room' }] }), true);
  assert.equal(round1.flourish.test({ killOrder: [{ cls: 'gun' }] }), false);
  const round16 = swarmCourseFor(16, 'helios_core');
  assert.equal(round16.flourish.test({ module: { strings: 1 }, freightStruck: 0 }), true);
  assert.equal(round16.flourish.test({ module: { strings: 1 }, freightStruck: 1 }), false);
  const round23 = swarmCourseFor(23, 'helios_core');
  assert.equal(round23.flourish.test({
    killOrder: [{ loot: 'choir_zealot', singer: true }],
  }), true);
});
