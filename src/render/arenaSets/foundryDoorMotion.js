import { Color, Object3D } from 'three';
import { createRowPublisher } from '../dynamicBufferRanges.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';
import { advanceDoor, liftDepth, liftSlide, liftWidth, LIFT_PANELS, LIFT_THICKNESS } from '../../data/foundryDoor.js';
export { foundryDoorStroke, LIFT_PANELS } from '../../data/foundryDoor.js';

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
  const update = (dt, elapsed, flashReduce = false) => {
    for (let index = 0; index < doors.length; index++) {
      const state = doors[index];
      const prior = published[index];
      const settled = advanceDoor(state, dt, elapsed);

      const door = state.door;
      const w = door.halfWidth;
      // Each door is axis-aligned in the hall, independent of the loose
      // plates. Publish the physical stroke once for doors, lights and fog.
      const eased = state.aperture;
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
          const depth = lift ? liftDepth(panel) : 3;
          const width = lift ? liftWidth(panel, pitch) : w + 1;
          const thick = lift ? LIFT_THICKNESS : 5;
          const offset = lift ? liftSlide(panel, w, eased) : pitch / 2 + eased * (w + 2);
          for (let side = -1; side <= 1; side += 2) {
            const slide = side * offset;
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
      const lit = state.lampHeld === true || (state.open > 0.001 || warning) && (flashReduce || Math.floor(elapsed * (warning ? 6 : 3)) % 2 === 0);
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
  update.lampsLit = index => published[index].lit === true;
  return update;
}
