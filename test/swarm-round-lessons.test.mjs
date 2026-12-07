// content.swarm-rounds-1-5 — rounds 1 to 5 each teach ONE verb by a situation that needs it.
// The rope card waits for a rock within the pilot's rope reach with a hostile near it, shows once,
// and never reads a clock. No assertion here is a duration: every case moves state, then asserts.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import {
  SWARM_LESSON_HOSTILE_RADIUS_WU, SWARM_ROUND_LESSONS, SWARM_TEACH_MECHANIC,
} from '../src/data/swarmTeaching.js';
import { SWARM_COURSE_CAST, swarmCastFor, swarmRoundBudget } from '../src/data/swarmCourseCast.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';

const REACH = 390; // tether_standard maxLength, no long reel

function scene({ wave = 1 } = {}) {
  const pilot = { id: 1, type: 'ship', team: 1, alive: true, radius: 14, pos: { x: 0, z: 0 } };
  const state = {
    mode: 'flight', playerId: pilot.id, simTime: 0, player: {},
    run: { kind: 'survival', ruleset: SWARM_RULESET, arenaId: FOUNDRY_ARENA_ID, wave, phase: 'active' },
    entities: new Map(), entityList: [],
  };
  const add = (e) => { state.entities.set(e.id, e); state.entityList.push(e); return e; };
  add(pilot);
  let next = 10;
  const rock = (x, z, data = { openingPocket: true }, extra = {}) => add({
    id: next++, type: 'asteroid', alive: true, radius: 12, pos: { x, z }, data: { ...data }, ...extra });
  const hostile = (x, z) => add({ id: next++, type: 'ship', team: 3, alive: true, radius: 10,
    pos: { x, z }, data: { ai: { forcePlayerTarget: true } } });
  const bus = createBus();
  const offers = [];
  bus.on('swarm:teach', (p) => offers.push(p));
  const course = Object.create(swarmCourseTwists);
  course.init({ state, bus, helpers: {} });
  const tick = (n = 1) => { for (let i = 0; i < n; i++) { state.simTime += 0.11; course.update(1 / 60); } };
  return { state, bus, offers, course, add, rock, hostile, tick, pilot };
}

test('a pilot standing still with no rock in reach never gets the rope card', () => {
  const s = scene();
  try {
    s.hostile(100, 0);
    s.rock(REACH + 200, 0);
    s.tick(500);
    assert.equal(s.offers.length, 0, 'no rock within rope reach, no card, however long they wait');
  } finally { s.course.destroy(); }
});

test('the rope card arms on reach and a hostile within 600 WU of the rock, never otherwise', () => {
  const cases = [
    ['hostile 599 WU from the rock', (s) => { s.rock(200, 0); s.hostile(200 + 599, 0); }, true],
    ['hostile 601 WU from the rock', (s) => { s.rock(200, 0); s.hostile(200 + 601, 0); }, false],
    ['rock beyond rope reach', (s) => { s.rock(REACH + 12 + 60, 0); s.hostile(REACH + 100, 0); }, false],
    ['untagged rock', (s) => { s.rock(200, 0, {}); s.hostile(300, 0); }, false],
    ['rock the rope cannot latch', (s) => { s.rock(200, 0, { openingPocket: true, masslineTetherable: false }); s.hostile(300, 0); }, false],
    ['rock in reach but no hostile alive', (s) => { s.rock(200, 0); }, false],
  ];
  for (const [name, build, expected] of cases) {
    const s = scene();
    try {
      build(s);
      s.tick(3);
      assert.equal(s.offers.length > 0, expected, name);
      if (expected) {
        assert.equal(s.offers[0].id, 'swarm:lesson:rope');
        assert.equal(s.offers[0].mechanic, SWARM_TEACH_MECHANIC.lineObject);
      }
    } finally { s.course.destroy(); }
  }
});

test('the rope card is offered once per run, however long the pilot stays in reach', () => {
  const s = scene();
  try {
    s.rock(200, 0); s.hostile(300, 0);
    s.tick(200);
    assert.equal(s.offers.length, 1, 'one offer for the run');
    s.bus.emit('run:started', {});
    s.tick(3);
    assert.equal(s.offers.length, 2, 'a new run may offer it again; the lane keeps one showing per page session');
  } finally { s.course.destroy(); }
});

test('the lesson table: no row names a time, every mechanic is a real token, one row per round 1 to 5', () => {
  assert.deepEqual(SWARM_ROUND_LESSONS.map((r) => r.round), [1, 2, 3, 4, 5]);
  const tokens = new Set(Object.values(SWARM_TEACH_MECHANIC).filter((v) => typeof v === 'string'));
  for (const row of SWARM_ROUND_LESSONS) {
    assert.ok(tokens.has(row.mechanic), `${row.id}: mechanic ${row.mechanic} exists in SWARM_TEACH_MECHANIC`);
    assert.doesNotMatch(row.line, /\d|\bseconds\b|\bsecs?\b/i, `${row.id}: a lesson line never names a time`);
    assert.ok(row.line.length <= 48, `${row.id}: one short line`);
  }
  assert.equal(SWARM_LESSON_HOSTILE_RADIUS_WU, 600);
});

test('round 1 is a few slow Wasps of one kind and still ten bodies, answered by shooting first', () => {
  const row = SWARM_COURSE_CAST[0];
  const kinds = new Set(row.packages.map((p) => p.enemyId));
  assert.ok(kinds.size <= 3, 'round 1 fields at most three kinds');
  assert.equal([...kinds].join(), 'wasp_swarmer');
  assert.equal(row.packages.reduce((n, p) => n + (p.count || 0), 0), swarmRoundBudget(1));
  assert.equal(swarmRoundBudget(1), 10);
  assert.match(swarmCastFor(1, FOUNDRY_ARENA_ID).answer, /^shoot/i, 'the brief asks for the first verb first');
});

test('rounds 2 to 5 arm only in their own round and on their own object, once each', () => {
  // Round 2: a hostile hull within rope reach.
  let s = scene({ wave: 2 });
  try {
    s.hostile(REACH + 300, 0); s.tick(3);
    assert.equal(s.offers.length, 0, 'out of reach');
    s.hostile(150, 0); s.tick(3);
    assert.deepEqual(s.offers.map((o) => o.id), ['swarm:lesson:tether']);
    s.tick(50);
    assert.equal(s.offers.length, 1);
  } finally { s.course.destroy(); }
  // Round 3 and 4: the round-placed rock tagged for the row.
  for (const [wave, object] of [[3, 'heavy'], [4, 'wall']]) {
    s = scene({ wave });
    try {
      s.rock(200, 0); s.hostile(300, 0); s.tick(3);
      assert.equal(s.offers.length, 0, `round ${wave}: a pocket rock is not the ${object} object`);
      s.rock(150, 40, { lessonObject: object === 'heavy' ? 'wall' : 'heavy' }); s.tick(3);
      assert.equal(s.offers.length, 0, `round ${wave}: the other round's object does not arm it`);
      s.rock(150, -40, { lessonObject: object }); s.tick(3);
      assert.deepEqual(s.offers.map((o) => o.id), [`swarm:lesson:${wave === 3 ? 'swing' : 'throw'}`]);
    } finally { s.course.destroy(); }
  }
  // Round 5: one hull held, a second within reach.
  s = scene({ wave: 5 });
  try {
    const a = s.hostile(100, 0);
    s.tick(3);
    assert.equal(s.offers.length, 0, 'nothing held yet');
    s.state.player.tether = { active: true, targetId: a.id };
    s.tick(3);
    assert.equal(s.offers.length, 0, 'the held hull is not the second one');
    s.hostile(-120, 0); s.tick(3);
    assert.deepEqual(s.offers.map((o) => o.id), ['swarm:lesson:chain']);
  } finally { s.course.destroy(); }
  // Wrong round: a round-2 situation in round 6 offers nothing.
  s = scene({ wave: 6 });
  try { s.hostile(100, 0); s.tick(5); assert.equal(s.offers.length, 0); } finally { s.course.destroy(); }
});
