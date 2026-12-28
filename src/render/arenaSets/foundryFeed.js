import { FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';

// The deck scars, trusses and cargo share the same recessed conveyor seats.
export const BELT_LENGTH = 314;
export const CARGO_FIT = 12;
const BELT_HEIGHT = 13;
export const CONVEYORS = [-1, 1].map(side => ({
  x: side * 1525, z: -60, yaw: Math.PI / 2, fit: BELT_LENGTH, direction: -side,
  y: FOUNDRY_FLOOR_TOP_Y - BELT_HEIGHT + 1, height: BELT_HEIGHT,
}));

// On the damaged line two pallets have run up against the one in front.
// The other wing feeds smoothly with uniform spacing.
const QUEUE = [0, 16, 33, 122, 201, 225];
export const CRATES_PER_BELT = QUEUE.length;

// Index one pallet pitch in three seconds. Take up the slack, slip back
// against the pawl, then feed to the next stop. The average stays 11 WU/s.
function clutch(t) {
  const phase = t % 3;
  const base = (t - phase) * 11;
  if (phase < 0.35) return base;
  if (phase < 0.65) {
    const a = (phase - 0.35) / 0.3;
    return base + 6 * a * (1 - a);
  }
  const a = Math.min(1, (phase - 0.65) / 2.1);
  return base + 33 * a * a * (3 - 2 * a);
}

// Sample once per visible line. Every material primitive then takes the
// same positions, including the first frame after a line comes into view.
export function sampleCargoFeed(out, elapsed, visibility, motionReduce) {
  for (let b = 0; b < CONVEYORS.length; b++) {
    if (!(visibility & (1 << b))) continue;
    const line = CONVEYORS[b];
    const travel = b === 0 && !motionReduce ? clutch(elapsed) : elapsed * 11;
    for (let i = 0; i < CRATES_PER_BELT; i++) {
      const offset = b === 0 ? QUEUE[i] : i * BELT_LENGTH / CRATES_PER_BELT;
      const z = (travel + offset) % BELT_LENGTH - BELT_LENGTH / 2;
      out[b * CRATES_PER_BELT + i] = line.z + line.direction * z;
    }
  }
}
