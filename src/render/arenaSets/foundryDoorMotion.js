import { Color, Object3D } from 'three';
import { createRowPublisher } from '../dynamicBufferRanges.js';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_GATE_GRIND_S, FOUNDRY_GATE_LAMP_S } from '../../data/foundryHall.js';

export function foundryDoorStroke(open, opening) {
  const o = Math.max(0, Math.min(1, open));
  if (o === 0) return 0;
  if (o === 1) return 1;
  if (opening) {
    const k = Math.min(2, Math.floor(o * 3));
    const f = Math.min(1, (o * 3 - k) / 0.6);
    return o >= 1 ? 1 : (k + (1 - (1 - f) ** 3)) / 3;
  }
  const c = 1 - o;
  if (c < 2 / 3) {
    const k = Math.floor(c * 3);
    const f = Math.min(1, (c * 3 - k) / 0.6);
    return 1 - (k + (1 - (1 - f) ** 3)) / 3;
  }
  if (c < 0.8) return 1 / 3;
  const u = (c - 0.8) / 0.2;
  return (1 / 3) * (1 - u * u);
}
// The lift's 18 WU pockets each take four nested panels of its 72 WU
// shutter. Their extra rows follow the regular doors' leading edges.
export const LIFT_PANELS = 4;
export const doorLeafCount = doors => doors.length * 4 + (LIFT_PANELS - 1) * 4;

/** Keep each blast door's leaf, rail and lamp rows until their inputs change. */
export function createFoundryDoorMotion({ doors, leaves, doorLamps, leafColor, hazardColor }) {
  const pose = new Object3D();
  const leaf = new Color(leafColor);
  const band = new Color(hazardColor);
  const published = doors.map(() => ({ open: undefined, lit: undefined }));
  const leafRows = createRowPublisher(leaves.instanceMatrix);
  const lampRows = createRowPublisher(doorLamps.instanceMatrix);
  let firstFrame = true;
  return (dt, elapsed, flashReduce = false) => {
    for (let index = 0; index < doors.length; index++) {
      const state = doors[index];
      const prior = published[index];
      if (state.target === 1 && elapsed > state.closeAt) state.target = 0;
      const motionDt = state.target === 1
        ? Math.max(0, Math.min(dt, elapsed - state.lampsAt - FOUNDRY_GATE_LAMP_S))
        : dt;
      const openBefore = state.open;
      const step = motionDt / FOUNDRY_GATE_GRIND_S;
      if (state.open < state.target) state.open = Math.min(state.target, state.open + step);
      if (state.open > state.target) state.open = Math.max(state.target, state.open - step);
      // Step sums can leave float dust just short of the target; snap the last
      // epsilon so the door reaches its seat on this frame, not one frame late.
      if (Math.abs(state.open - state.target) < 1e-9) state.open = state.target;
      // The render owns the close tick locally (closeAt flips target above): the
      // frame open reaches 0 is the seat. Publish the leaf+bands on that frame
      // regardless of the prior-open bookkeeping, so the last visible safety
      // tooth lands seated with the existing close phase (no delayed tick).
      const settled = state.target === 0 && state.open === 0 && openBefore > 0;

      const door = state.door;
      const w = door.halfWidth;
      // Each door is axis-aligned in the hall, independent of the loose
      // plates. Publish the physical stroke once for doors, lights and fog.
      const eased = state.aperture = foundryDoorStroke(state.open, state.target === 1);
      if (eased !== prior.open || settled) {
        prior.open = eased;
        const h = state.top - FOUNDRY_FLOOR_TOP_Y - 8;
        const alongX = Math.abs(door.along.x) > 0.5;
        const lift = door.opening === true;
        const n = lift ? LIFT_PANELS : 1;
        const pitch = w / n;
        for (let panel = 0; panel < n; panel++) {
          let slot = panel === 0 ? index * 4 : (doors.length + panel - 1) * 4;
          // Each panel owns two shutters and two rails. The lift's nested
          // panels sit after the ordinary doors, separate from its first row.
          leafRows.mark(slot, 4);
          const depth = lift ? 5.4 - 1.5 * panel : 3;
          const width = lift ? pitch + (panel === 0 ? -.12 : .34) : w + 1;
          const thick = lift ? .94 : 5;
          const seat = Math.min(w + .48, pitch * panel + eased * (w + .48));
          for (let side = -1; side <= 1; side += 2) {
            const slide = side * (pitch / 2 + (lift ? seat : eased * (w + 2)));
            const px = door.local.x + door.along.x * slide + door.normal.x * depth;
            const pz = door.local.z + door.along.z * slide + door.normal.z * depth;
            pose.position.set(px, FOUNDRY_FLOOR_TOP_Y + h / 2, pz);
            pose.scale.set(alongX ? width : thick, h, alongX ? thick : width);
            pose.updateMatrix();
            leaves.setMatrixAt(slot, pose.matrix);
            if (firstFrame) leaves.setColorAt(slot, leaf);
            slot++;
            const stepOut = lift ? .59 : 2.6, rail = lift ? .34 : 1;
            pose.position.set(px + door.normal.x * stepOut, FOUNDRY_FLOOR_TOP_Y + h * 0.42, pz + door.normal.z * stepOut);
            pose.scale.set(alongX ? width : rail, 7, alongX ? rail : width);
            pose.updateMatrix();
            leaves.setMatrixAt(slot, pose.matrix);
            if (firstFrame) leaves.setColorAt(slot, band);
            slot++;
          }
        }
      }

      // The lamps blink on their existing absolute clock through warning, motion and hold.
      const warning = state.target === 1 && state.open < 0.001;
      const lit = (state.open > 0.001 || warning) && (flashReduce || Math.floor(elapsed * (warning ? 6 : 3)) % 2 === 0);
      if (lit !== prior.lit) {
        prior.lit = lit;
        let slot = index * 2;
        lampRows.mark(slot, 2);
        for (let side = -1; side <= 1; side += 2) {
          pose.position.set(door.local.x + door.along.x * side * (w + 12) + door.normal.x * 6, state.top + 2,
            door.local.z + door.along.z * side * (w + 12) + door.normal.z * 6);
          pose.scale.set(lit ? 6 : 0.0001, lit ? 3 : 0.0001, lit ? 6 : 0.0001);
          pose.updateMatrix();
          doorLamps.setMatrixAt(slot++, pose.matrix);
        }
      }
    }
    leafRows.flush();
    lampRows.flush();
    if (firstFrame && leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    firstFrame = false;
  };
}
