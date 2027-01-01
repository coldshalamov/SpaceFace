// The train to work. Nobody can fail it, and somebody good can beat Pell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { advance, body } from '../src/features/tare/bodies.js';
import { confine } from '../src/features/tare/rock.js';
import { doors } from '../src/features/tare/rooms.js';
import { buildRide, stepRide, TURN } from '../src/features/tare/ridein.js';

const DT = 1 / 60;

function ride({ hook = true, letGo = null, steer = () => ({}), seconds = 36 } = {}) {
  const state = createGameState(612);
  state.mode = 'flight';
  const site = { state, lines: [], bursts: [], doors: doors.map(d => ({ ...d, broken: true })), damage() {} };
  const p = site.pilot = body(site, 'pilot', -11, 950, 1.9, 2.4, { hull: 20, maxHull: 20 });
  buildRide(site);
  const r = site.ride, seen = { stretch: 0, two: 0 };
  let caught = false;
  for (let i = 0; i < seconds * 60; i++) {
    state.simTime += DT;
    const input = { moveX: 0, moveZ: 0, aimWorld: { ...p.pos }, ...(p.line ? steer(p.line.s - TURN) : {}) };
    const near = r.wagons.some(w => w.hook && w.s > 0 && Math.hypot(w.pos.x - p.pos.x, w.pos.z - p.pos.z) < 9);
    if (hook && near && !caught) caught = input.rope = true;
    if (p.line && letGo !== null && p.line.s > TURN + letGo) input.rope = true;
    stepRide(site, DT, input);
    if (p.line) seen.stretch = Math.max(seen.stretch, Math.hypot(p.pos.x - p.line.pos.x, p.pos.z - p.line.pos.z));
    if (r.wick.line === p) seen.two += DT;
    for (const b of state.entities.values()) if (!b.fixed && !b.gone) { advance(b, DT); confine(site, b); }
  }
  return { site, r, p, seen };
}

test('hang on and do nothing: a good ride, and you are brushed off short', () => {
  const { r, p, seen } = ride();
  assert.ok(r.brushed);
  assert.ok(r.landed > 5 && r.landed < 25, String(r.landed));
  assert.ok(p.hull >= 14, 'it costs a few points and never the ship');
  assert.ok(seen.stretch < 20, `the wire held, ${seen.stretch.toFixed(1)}`);
});

test('swing into the turn and let go on time, and you beat Pell', () => {
  const swing = s => s > -60 ? { moveX: 1 } : {};
  assert.ok(ride({ letGo: -22, steer: swing }).r.landed > 61);
  assert.ok(ride({ letGo: 8, steer: swing }).r.landed < 30, 'half a second late and it is a poor one');
});

test('Wick takes your tail, and the third man lets go', () => {
  const { r, seen } = ride();
  assert.ok(seen.two > 5, 'he is on your line most of the way');
  assert.ok(r.shy, '577 touched it');
  assert.ok(Math.abs(r.third.pos.x - 20) < 2, 'and is in the refuge');
});

test('everybody who knows the road gets to work', () => {
  const { r } = ride({ seconds: 42 });
  assert.equal(r.riders.filter(d => d.gone).length, 9);
});

test('let it go past, and there is another', () => {
  const { r } = ride({ hook: false, seconds: 75 });
  assert.ok(!r.caught);
  assert.ok(r.leaves > 40, 'a second one was called');
});
