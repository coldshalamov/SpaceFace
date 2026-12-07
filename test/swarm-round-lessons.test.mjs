// content.swarm-rounds-1-5 — rounds 1 to 5 each teach ONE verb by a situation that needs it.
// The rope card waits for a rock within the pilot's rope reach with a hostile near it, shows once,
// and never reads a clock. No assertion here is a duration: every case moves state, then asserts.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import {
  SWARM_LESSON_HOSTILE_RADIUS_WU, SWARM_ROPE_WINDOW_S, SWARM_ROUND_LESSONS, SWARM_TEACH_MECHANIC,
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

test('round 1 opens with the rope card on the first active tick: no reach or hostile needed, one offer per run', () => {
  const s = scene();
  try {
    s.tick(3);
    assert.equal(s.offers.length, 1, 'the rope card is the one round-1 offer');
    const card = s.offers[0];
    assert.equal(card.id, 'swarm:lesson:rope');
    assert.equal(card.mechanic, SWARM_TEACH_MECHANIC.ropeThrow);
    assert.equal(card.verb, 'tether', 'the lane resolves the live Line key from this verb, never a typed key');
    assert.equal(card.sticky, true, 'it stays until a real throw or the rope window closes');
    assert.match(card.line, /tap again to throw/i);
    s.tick(200);
    assert.equal(s.offers.length, 1, 'one offer for the run');
    s.bus.emit('run:started', {});
    s.tick(3);
    assert.equal(s.offers.length, 2, 'a new run may offer it again; the lane keeps one showing per page session');
  } finally { s.course.destroy(); }
});

test('round 1 holds the shoot line behind the rope card and lets go after the rope window in SIM time', () => {
  const s = scene();
  const gates = [];
  s.bus.on('swarm:teachGate', (p) => gates.push({ ...p, at: s.state.simTime }));
  try {
    s.bus.emit('run:wavePlanned', { wave: 1, plan: {} });
    assert.deepEqual(gates.map((g) => g.hold), [true], 'the wave plan opens the gate');
    s.tick(1);
    const start = s.state.simTime;
    while (s.state.simTime - start < SWARM_ROPE_WINDOW_S - 0.5) s.tick(1);
    assert.equal(gates.length, 1, 'inside the window the gate stays shut');
    for (let i = 0; i < 20; i++) s.tick(1);
    assert.deepEqual(gates.map((g) => g.hold), [true, false], 'one release once the sim window has passed');
    assert.ok(gates[1].at - start >= SWARM_ROPE_WINDOW_S, 'measured on state.simTime, not the wall clock');
    s.tick(100);
    assert.equal(gates.length, 2, 'released once');
  } finally { s.course.destroy(); }
});

test('the lesson table: no row names a time, every mechanic is a real token, one row per round 1 to 5', () => {
  assert.deepEqual(SWARM_ROUND_LESSONS.map((r) => r.round), [1, 2, 3, 4, 5]);
  const tokens = new Set(Object.values(SWARM_TEACH_MECHANIC).filter((v) => typeof v === 'string'));
  for (const row of SWARM_ROUND_LESSONS) {
    assert.ok(row.mechanic === '' || tokens.has(row.mechanic), `${row.id}: mechanic ${row.mechanic} exists in SWARM_TEACH_MECHANIC (or the row retires on its timer)`);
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
