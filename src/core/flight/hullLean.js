// How the pilot's hull leans: into whatever is really pushing it sideways.
//
// A corner, a boosted corner, a rope and a strafe all read the same, because the lean comes from the
// speed the hull actually gained across its own beam. The harder the pull, the deeper the lean, up to
// the hull's own limit. A turn key held with nothing pushing yet leans it a little on its own.
// Every other ship leans by its turn rate instead (updateBank in src/systems/flightV3.js).
import { finite, wrapAngle } from '../math.js';

const DAMPING = 0.7; // one spring: quick, with one small pass over level
const REST = 0.0005; // rad

// Positive leans to starboard. None of this is saved, and `bank` is dropped from a save too.
const leans = new WeakMap();

export function clearHullLean(ship) {
  if (ship) leans.delete(ship);
}

/** Once a flight step. `card` is the hull's `lean` row, `turnKey` the pilot's own -1..1. Returns the roll, rad. */
export function stepHullLean(ship, card, turnKey, dt) {
  const vx = finite(ship.vel.x), vz = finite(ship.vel.z), bank = finite(ship.bank);
  let lean = leans.get(ship);
  if (!lean) leans.set(ship, lean = { roll: NaN, rate: 0, vx, vz });
  // A tumble or the third-person helm had the hull: go on from the roll it left.
  if (lean.roll !== bank) { lean.roll = wrapAngle(bank); lean.rate = 0; }
  if (!(dt > 0)) return bank;
  const rot = finite(ship.rot);
  const sideways = ((vz - lean.vz) * Math.cos(rot) - (vx - lean.vx) * Math.sin(rot)) / dt;
  lean.vx = vx;
  lean.vz = vz;

  // The key only fills what the pull leaves, so the two never add up past the hull's limit.
  const pull = Math.tanh(sideways / card.pull);
  const target = card.max * pull + card.key * turnKey * (1 - Math.abs(pull));
  // The exact answer for a damped spring, so any step length leans alike.
  const w = card.rate, zw = DAMPING * w, wd = w * Math.sqrt(1 - DAMPING * DAMPING);
  const off = lean.roll - target, v = lean.rate;
  const e = Math.exp(-zw * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt);
  lean.roll = target + e * (off * c + (v + zw * off) / wd * s);
  lean.rate = e * (v * c - (zw * v + w * w * off) / wd * s);
  if (Math.abs(target) < REST && Math.abs(lean.roll) < REST && Math.abs(lean.rate) < REST * w) lean.roll = lean.rate = 0;
  return lean.roll;
}
