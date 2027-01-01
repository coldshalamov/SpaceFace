// The Vug. It takes the roll, it stops at you, and there is no way of not answering.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { advance, body } from '../src/features/tare/bodies.js';
import { ANSWER, buildVug, stepVug, VUG } from '../src/features/tare/vug.js';

const DT = 1 / 60;
function visit(hand, seconds = 120) {
  const state = createGameState(612);
  state.mode = 'flight';
  const site = { state, lines: [], bursts: [] };
  const p = site.pilot = body(site, 'pilot', 0, 0, 1.9, 2.4);
  buildVug(site);
  const v = site.vug, log = {};
  let old = { x: 0, y: 0 };
  for (let i = 0; i < seconds * 60 && !v.done; i++) {
    state.simTime += DT;
    const h = { moveX: 0, moveZ: 0, aim: old, ...hand(v, p, state.simTime) };
    old = h.aim;
    stepVug(site, DT, { ...h, aimWorld: { x: h.aim.x, z: -h.aim.y }, pointer: { x: h.aim.x * 19, y: h.aim.y * 19 } });
    log[v.phase] ??= state.simTime;
    for (const b of state.entities.values()) if (!b.fixed && !b.gone) advance(b, DT);
  }
  return { v, p, log, t: state.simTime };
}
const sweep = now => ({ x: VUG.x + 30 * Math.cos(now * 1.3) * Math.abs(Math.sin(now * 0.31)), y: VUG.y + 22 * Math.sin(now * 1.3) });
function curious(v, p, now) {
  if (v.phase === 'dark') return { aim: sweep(now) };
  if (v.phase === 'pell') {
    const b = v.pell.pos, d = Math.hypot(b.x - p.pos.x, b.z - p.pos.z), aim = { x: b.x, y: -b.z };
    if (!v.line) return { aim, moveX: d > 8 ? (b.x - p.pos.x) / d : 0, moveZ: d > 8 ? (b.z - p.pos.z) / d : 0, rope: d < 10 };
    const pull = now % 1.6 < 1.1;
    return { aim, moveX: pull ? (p.pos.x - b.x) / d : 0, moveZ: pull ? (p.pos.z - b.z) / d : 0 };
  }
  if (v.phase === 'roll' && v.roll.waited !== null) return now - v.roll.waited > 2 ? { aim: { x: 9, y: -38 } } : {};
  return v.phase === 'answer' && now - v.at > ANSWER.ready + 1 ? { moveZ: -1 } : {};
}

test('sweep, pull him three times, and it takes the roll of three hundred and stops at you', () => {
  const { v, log, t } = visit(curious);
  assert.equal(v.pulls, 3);
  assert.equal(v.roll.nods.size, 290, 'every lamp, Pell, and you');
  const took = v.roll.waited - log.roll;
  assert.ok(took > 9.9 && took < 10.1, `${took.toFixed(1)} s of roll`);
  assert.ok(v.done, `and up through the rock by ${t.toFixed(0)}`);
});

test('the lamps look where your light was a moment ago, and never quite right', () => {
  let worst = 0, wrong = 0;
  visit((v, p, now) => {
    if (now > 12 && now < 14) for (const l of v.lamps.filter(q => q.woke !== null)) {
      const off = Math.atan2(-37 - l.y, 3 - l.x) - l.yaw, a = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
      if (now > 13.5) { worst = Math.max(worst, a); wrong += a > 0.02; }
    }
    return { aim: now < 12 ? sweep(now) : { x: 3, y: -37 } };
  }, 14);
  assert.ok(worst < 0.1, String(worst));
  assert.ok(wrong > 100);
});

test('hold quite still, and your own lamp grows out of the floor and nods for you', () => {
  const { v } = visit(() => ({}), 150);
  assert.ok(v.copy, 'it came');
  assert.ok(v.answer);
  assert.ok(v.done && v.alone, 'and in the end it went without you');
});

test('just lean on the key and he still comes', () => {
  const { v } = visit((w, p, now) => {
    const h = curious(w, p, now);
    if (!w.line) return h;
    const b = w.pell.pos, d = Math.hypot(b.x - p.pos.x, b.z - p.pos.z);
    return { ...h, moveX: (p.pos.x - b.x) / d, moveZ: (p.pos.z - b.z) / d };
  });
  assert.equal(v.pulls, 3);
});
