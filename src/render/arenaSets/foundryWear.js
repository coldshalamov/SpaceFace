// The four prints share the old reverse-logo slot of the stencil atlas.
// They are cut at the edges of the floor bays, so a runner dragged across
// a grate leaves a matching score on either side and nothing over the void.
import { FOUNDRY_ESCAPEMENT } from '../../data/environmentalMachinery.js';
import { FOUNDRY_CRANE, FOUNDRY_SHOP_PRESS_IDS } from '../../data/foundryArenaPlan.js';
import { FOUNDRY_GATE_FACE_X, FOUNDRY_GATEHOUSE, FOUNDRY_START_PRESS_ID } from '../../data/foundryHall.js';
import { CONVEYORS } from './foundryFeed.js';
import { foundryFloorPlan, foundryOverChannel } from './foundryUnderfloor.js';

export const WEAR = Object.freeze({ race: 20, pan: 21, score: 22, tally: 23 });

export function foundryWearRows(plan) {
  const rows = [];
  const floor = foundryFloorPlan();
  // +u goes from the faint end of the track to the pile of sheared tin.
  // Record UV fractions relative to the complete print, even when a channel
  // divides it into two pieces of unequal length.
  function track(cell, x, z, dx, dz, length, depth, k, hex = 0xffffff) {
    const hx = (Math.abs(dx) * length + Math.abs(dz) * depth) * 0.5;
    const hz = (Math.abs(dz) * length + Math.abs(dx) * depth) * 0.5;
    for (const bay of floor.bays) {
      const x0 = Math.max(x - hx, bay.x0), x1 = Math.min(x + hx, bay.x1);
      const z0 = Math.max(z - hz, bay.z0), z1 = Math.min(z + hz, bay.z1);
      if (x1 - x0 < 3 || z1 - z0 < 3) continue;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const width = dx ? x1 - x0 : z1 - z0;
      const height = dx ? z1 - z0 : x1 - x0;
      const u = 0.5 + ((cx - x) * dx + (cz - z) * dz) / length;
      const v = 0.5 + ((cx - x) * dz - (cz - z) * dx) / depth;
      rows.push({ cell, x: cx, z: cz, ux: dz, uz: -dx, size: width, height, hex, k,
        crop: [u - width / length / 2, v - height / depth / 2, width / length, height / depth] });
    }
  }
  function pan(x, z, size, angle, hex = 0xffe2c5) {
    const ux = Math.sin(angle), uz = Math.cos(angle);
    const h = (Math.abs(ux) + Math.abs(uz)) * size / 2;
    if (!foundryOverChannel(x, z, h, h, floor)) {
      rows.push({ cell: WEAR.pan, x, z, size, ux, uz, k: 0.39, hex });
    }
  }

  // First court. A missing shoe has let the Escapement's twelve teeth
  // score a race. The clamp has dragged a billet towards the shear, and
  // someone has shoved a mangled red pan up against the first ingot stack.
  const wheel = FOUNDRY_ESCAPEMENT;
  const diameter = wheel.radius * 120 / 46;
  track(WEAR.race, wheel.x, wheel.z, -1, 0, diameter, diameter, 0.34);
  const crane = FOUNDRY_CRANE;
  track(WEAR.score, crane.x + 3, crane.z + 78, 0, -1, 222, 43, 0.31);
  track(WEAR.score, crane.x - 14, crane.z - 48, 0, -1, 108, 19, 0.22, 0xffdeb6);
  const stack = plan.solids.find(s => s.id === 'foundry_start_ingots_5');
  if (stack) {
    const { x, z } = stack.local;
    track(WEAR.score, x + 6, z + 60, 0, -1, 86, 31, 0.3);
    pan(x + stack.halfX + 13, z + 19, 38, -0.47);
  }
  const gate = FOUNDRY_GATEHOUSE;
  // Old runner tracks meet the two lower door shoes. One rail was dragged
  // much further into the bay before the freight broke loose.
  for (const side of [-1, 1]) {
    const reach = side < 0 ? 195 : 94;
    track(WEAR.score, FOUNDRY_GATE_FACE_X + reach / 2, gate.z + side * (gate.doorHalfWidth - 29),
      -1, 0, reach, side < 0 ? 22 : 15, 0.29);
  }

  for (const press of plan.presses) {
    const { x, z } = press.local;
    if (press.id === FOUNDRY_START_PRESS_ID) {
      // The centre here is a live billet channel. The score runs under
      // the right guide, with the reject pushed against the opposite foot.
      track(WEAR.score, x - 42, z - 90, 0, 1, 115, 18, 0.31);
      track(WEAR.score, x + 55, z - 121, 0, 1, 169, 26, 0.26);
      pan(x + 76, z - 51, 51, 0.32);
      pan(x + 97, z - 36, 25, -0.75, 0x9cabbd);
      // A single old injury tally at the operator's side of the intake.
      track(WEAR.tally, x - 90, z - 60, -1, 0, 87, 11.25, 0.48);
    } else if (FOUNDRY_SHOP_PRESS_IDS.includes(press.id)) {
      // The paired shop presses share an aisle. The lead-in sits on the
      // outside of the pair. Stagger the left and right guide by bay.
      const entry = z > plan.start.z ? -1 : 1;
      const side = x > 0 ? -1 : 1;
      track(WEAR.score, x + side * 38, z + entry * 102, 0, -entry, 117, 23, 0.26);
    }
  }

  // Damaged wing line discharges to a short jam. The opposite, clean line
  // has only a narrow polished streak. Both use the cargo's actual travel.
  for (const belt of CONVEYORS) {
    const { x, z, direction } = belt;
    const end = z + direction * belt.fit / 2;
    track(WEAR.score, x + 27, end - direction * 59, 0, direction, 123, 18, 0.23);
    if (direction < 0) continue;
    track(WEAR.score, x, end + 29, 0, direction, 41, 21, 0.32);
    pan(x + 17, end + 27, 29, 0.73);
    pan(x - 14, end + 32, 22, -0.31, 0xc5d4dc);
  }
  return rows;
}
