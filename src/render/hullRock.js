// How a heavy hull takes a shove: it sways on its own inertia, past level and back, and dies out.
//
// Everything else in the hull pose is critically damped, which is right for a gun kick and wrong for
// tonnes on the end of a rope. This one spring is left loose on purpose. It is fed the jolts the
// hull really took, read off its own velocity, so a rope snatch, a ram, a blast or a slammed
// throttle all rock the ship by what they did to it. Drawn pose only.
import { clamp } from '../core/math.js';

export const HULL_ROCK = Object.freeze({
  rate: 7.2,           // rad/s for a starter: about one sway a second. Heavier hulls run slower
  damping: 0.22,       // two or three visible swings
  kick: 0.017,         // rad/s of sway per WU/s of jolt
  ownDrive: 0.4,       // a hull braced on its own engines feels this share of what they do
  maxJolt: 45,         // WU/s one frame can feed in, so a teleport or a wall is a rock, not a flip
  rollMax: 0.36,       // rad, approached softly
  pitchMax: 0.2,
  strafeLean: 0.2,     // rad, over the way the side jets push
  rest: 1e-4,
});

export function createHullRock() {
  return { roll: 0, rollV: 0, pitch: 0, pitchV: 0, outRoll: 0, outPitch: 0 };
}

export function resetHullRock(rock) {
  rock.roll = rock.rollV = rock.pitch = rock.pitchV = rock.outRoll = rock.outPitch = 0;
}

export function hullRockAtRest(rock) {
  return rock.roll === 0 && rock.rollV === 0 && rock.pitch === 0 && rock.pitchV === 0;
}

let nextV = 0;
// The exact answer for a loose spring over any step, so 30 Hz and 144 Hz sway alike.
function sway(x, v, rest, dt) {
  const w = HULL_ROCK.rate, z = HULL_ROCK.damping;
  const wd = w * Math.sqrt(1 - z * z);
  const a = x - rest, e = Math.exp(-z * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt);
  nextV = e * (v * c - (z * w * v + w * w * a) / wd * s);
  return rest + e * (a * c + (v + z * w * a) / wd * s);
}

const soft = (x, max) => max * Math.tanh(x / max);

/**
 * @param {object} rock from createHullRock
 * @param {number} dt seconds, already slowed for the hull's weight
 * @param {number} joltF velocity the hull gained along its nose this frame, WU/s
 * @param {number} joltL the same toward starboard
 * @param {number} driveF how much of joltF its own engines made
 * @param {number} driveL how much of joltL its own flying made. The bank already answers that
 * @param {number} strafe -1..1 side-jet command. The hull leans over the way it is being pushed
 */
export function stepHullRock(rock, dt, joltF, joltL, driveF, driveL, strafe) {
  const m = HULL_ROCK.maxJolt;
  // The deck goes out from under the hull: pushed ahead it sits back on its tail, pushed to
  // starboard it heels to port.
  rock.pitchV += clamp(joltF - driveF * (1 - HULL_ROCK.ownDrive), -m, m) * HULL_ROCK.kick;
  rock.rollV -= clamp(joltL - driveL, -m, m) * HULL_ROCK.kick;
  const lean = strafe * HULL_ROCK.strafeLean;
  rock.roll = sway(rock.roll, rock.rollV, lean, dt);
  rock.rollV = nextV;
  rock.pitch = sway(rock.pitch, rock.pitchV, 0, dt);
  rock.pitchV = nextV;
  if (lean === 0 && Math.abs(rock.roll) < HULL_ROCK.rest && Math.abs(rock.rollV) < HULL_ROCK.rest * 8) rock.roll = rock.rollV = 0;
  if (Math.abs(rock.pitch) < HULL_ROCK.rest && Math.abs(rock.pitchV) < HULL_ROCK.rest * 8) rock.pitch = rock.pitchV = 0;
  rock.outRoll = soft(rock.roll, HULL_ROCK.rollMax);
  rock.outPitch = soft(rock.pitch, HULL_ROCK.pitchMax);
}
