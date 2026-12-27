import test from 'node:test';
import assert from 'node:assert/strict';
import { HULL_ROCK, createHullRock, hullRockAtRest, stepHullRock } from '../src/render/hullRock.js';
import { sideJetDemand } from '../src/render/vfx/sideJets.js';

const fly = (hz, seconds, input) => {
  const rock = createHullRock(), trace = [];
  for (let i = 0; i < hz * seconds; i++) {
    input(rock, 1 / hz, i / hz);
    trace.push(rock.outPitch);
  }
  return { rock, trace };
};

test('a rope snatch throws the nose down, swings it back past level, and it comes to rest', () => {
  const { rock, trace } = fly(60, 8, (r, dt, t) => stepHullRock(r, dt, t < 0.5 ? -300 * dt : 0, 0, 0, 0, 0));
  assert.ok(Math.min(...trace) < -0.09, `nose down ${Math.min(...trace)}`);
  assert.ok(Math.max(...trace) > 0.03, `and back past level ${Math.max(...trace)}`);
  assert.ok(hullRockAtRest(rock), 'then dead still, so a resting ship can sleep');
});

test('a hull rocks away from a shove in the side and never rolls past its limit', () => {
  const rock = createHullRock();
  stepHullRock(rock, 1 / 60, 0, 900, 0, 0, 0);
  let peak = 0;
  for (let i = 0; i < 120; i++) { stepHullRock(rock, 1 / 60, 0, 0, 0, 0, 0); peak = Math.min(peak, rock.outRoll); }
  assert.ok(peak < -0.05 && peak > -HULL_ROCK.rollMax);
});

test('its own drive rocks a hull less than the same push from outside', () => {
  const peak = own => Math.max(...fly(60, 1, (r, dt) => stepHullRock(r, dt, 195 * dt, 0, own ? 195 * dt : 0, 0, 0)).trace);
  assert.ok(peak(true) < peak(false) * 0.6);
});

test('the sway reads the same at 30, 60 and 144 Hz', () => {
  const at = hz => {
    const rock = createHullRock();
    stepHullRock(rock, 0, 40, 0, 0, 0, 0);
    for (let i = 0; i < hz; i++) stepHullRock(rock, 1 / hz, 0, 0, 0, 0, 0.5);
    return [rock.pitch, rock.roll];
  };
  for (const hz of [30, 144]) at(hz).forEach((v, i) => assert.ok(Math.abs(v - at(60)[i]) < 1e-9));
});

test('a held strafe keeps its jet lit at top speed, and letting go lights the other flank', () => {
  assert.ok(sideJetDemand({ lateral: 60 }, 60, 1) >= 1, 'pushing off');
  assert.ok(sideJetDemand({ lateral: 0 }, 60, 1) > 0.5, 'still burning once the ship stops gaining');
  assert.ok(sideJetDemand({ lateral: 0 }, 60, -1) < -0.5, 'the other key burns the other flank');
  assert.ok(sideJetDemand({ lateral: -60, assist: { lateral: -60 } }, 60, 0) <= -1, 'the catch is loud');
  assert.equal(sideJetDemand({ lateral: 2 }, 60, 0), 0, 'trim stays dark');
  assert.equal(sideJetDemand(null, 60, 1), 0);
});
