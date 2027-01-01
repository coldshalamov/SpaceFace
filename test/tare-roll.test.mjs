// The roll is the first thing that happens to the player. It has to stop at them, wait, and be answered twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRoll, stepRoll, hushed } from '../src/features/tare/roll.js';
import { body, damageService } from '../src/features/tare/bodies.js';
import { createGameState } from '../src/core/gameState.js';
import { buildCabinet, cabinetDone, place, stepCabinet, CARRY, YOU } from '../src/features/tare/cabinet.js';

const DT = 1 / 60;

function call(travel, seconds = 12) {
  const order = Array.from({ length: 54 }, (_, i) => 559 + i);
  const roll = makeRoll({ order, hand: YOU, last: CARRY, swaps: { 571: 572 } });
  const seen = [];
  let now = 0;
  for (; now < seconds && !roll.done; now += DT) {
    const before = new Map(roll.nods);
    stepRoll(roll, now, DT, travel(roll, now));
    for (const [id, at] of roll.nods) if (before.get(id) !== at) seen.push({ id, at });
  }
  return { roll, seen, now };
}

test('the roll reaches the player last, stops, and the empty place nods after them', () => {
  const { seen } = call((roll, now) => roll.waited !== null && now - roll.waited > 1 ? 40 : 0);
  assert.deepEqual(seen.slice(-2).map(n => n.id), [YOU, CARRY]);
  assert.ok(Math.abs(seen.at(-1).at - seen.at(-2).at - 0.35) < 0.03, 'a third of a second later');
  assert.ok(seen.at(-2).at > 4.6, 'it waited for the hand');
  assert.ok(!seen.some(n => n.id === 571), 'she is asleep');
  assert.equal(seen.filter(n => n.id === 572).length, 2, 'and her neighbour covers for her');
});

test('a hand that never stops moving still gets its silence', () => {
  let quiet = 0;
  const { seen } = call(roll => { if (hushed(roll)) quiet += DT; return 20; });
  assert.ok(quiet > 0.45, String(quiet));
  assert.equal(seen.at(-1).id, CARRY);
});

test('if nobody answers, the empty place answers for you, and then for itself', () => {
  const { seen, roll } = call(() => 0);
  assert.ok(Math.abs(seen.at(-2).at - roll.waited - 4) < 0.02);
  assert.deepEqual(seen.slice(-2).map(n => n.at > 0 && n.id), [CARRY, CARRY]);
  assert.ok(!seen.some(n => n.id === YOU));
});

function cabinet(hand) {
  const state = createGameState(612);
  state.mode = 'flight';
  const site = { state, lines: [], bursts: [], damage: damageService(state) };
  site.pilot = body(site, 'pilot', 0, 0, 1.9, 2.4, { hull: 20, maxHull: 20 });
  buildCabinet(site);
  state.playerId = site.pilot.id;
  const log = [], c = site.cabinet;
  for (let i = 0; i < 60 * 70 && !cabinetDone(site); i++) {
    const now = state.simTime += DT;
    const h = hand(site, now) || {}, home = place(YOU);
    const x = h.x || 0, y = h.y || 0;
    stepCabinet(site, DT, { moveX: h.moveX || 0, moveZ: h.moveZ || 0, pointer: { x: x * 19, y: y * 19 },
      aimWorld: { x: home.x + x, z: -(home.y + y) } });
    for (const b of state.entities.values()) { b.pos.x += b.vel.x * DT; b.pos.z += b.vel.z * DT; }
    if (log.at(-1)?.phase !== c.phase) log.push({ phase: c.phase, at: now });
  }
  return { site, c, log };
}

const nodding = (site, now) => site.cabinet.phase === 'roll' && hushed(site.cabinet.roll) ? { x: Math.sin(now * 9) } : {};

test('an ordinary morning: kissed three times, two points lighter, and off with the file', () => {
  const { site, c } = cabinet((s, now) => ({ ...nodding(s, now),
    ...(s.cabinet.phase === 'file' && now - s.cabinet.at > 5.4
      ? { moveX: Math.sign(-s.pilot.pos.x) * (Math.abs(s.pilot.pos.x) > 2 ? 1 : 0), moveZ: s.pilot.pos.z < -1085 || Math.abs(s.pilot.pos.x) < 6 ? 1 : 0 } : {}) }));
  assert.equal(c.kissed, 3);
  assert.equal(site.pilot.hull, 18);
  assert.ok(cabinetDone(site), 'through the arch');
});

test('fly for the light and the Bus brings you home', () => {
  let high = 0;
  const { c } = cabinet((s, now) => {
    high = Math.max(high, -s.pilot.pos.z);
    return { ...nodding(s, now), moveZ: s.cabinet.phase === 'lid' && !s.cabinet.bus?.carries ? -1 : 0 };
  });
  assert.ok(high > 1150, `got ${high.toFixed(0)} up`);
  assert.equal(c.bus.carries, 'done');
  assert.ok(c.washer, 'and somebody puts a bet on you');
});

test('do nothing at all and you are still pushed to work', () => {
  const { site, c } = cabinet(() => null);
  assert.equal(c.roll.covered, 'twice');
  assert.ok(-site.pilot.pos.z < 1090, `moved off, at ${(-site.pilot.pos.z).toFixed(0)}`);
  assert.equal(c.kissed, 3, 'and was still in his place to be kissed');
});

test('only travel beyond thirty screen pixels after the call counts', () => {
  const { roll } = call(r => !hushed(r) ? 100 : r.moved < 30 ? 5 : 0);
  assert.equal(roll.covered, 'twice');
  assert.equal(call(r => hushed(r) && r.moved < 31 ? 1 : 0).roll.covered, false);
});
