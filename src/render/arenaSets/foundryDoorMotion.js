import { Color, Object3D } from 'three';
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
/** Keep each blast door's four leaf rows and two lamp rows until their inputs change. */
export function createFoundryDoorMotion({ doors, leaves, doorLamps, leafColor, hazardColor }) {
  const pose = new Object3D();
  const leaf = new Color(leafColor);
  const band = new Color(hazardColor);
  const published = doors.map(() => ({ open: undefined, lit: undefined }));
  let firstFrame = true;
  let lastBankYaw;

  return (dt, elapsed, bankYaw) => {
    const yawChanged = !Object.is(bankYaw, lastBankYaw);
    if (yawChanged) {
      // The hall's bank pose also supplies the door rotation. Retain that existing input.
      pose.rotation.y = bankYaw;
      lastBankYaw = bankYaw;
    }
    let leavesChanged = false;
    let lampsChanged = false;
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
      if (yawChanged || state.open !== prior.open || settled) {
        prior.open = state.open;
        leavesChanged = true;
        const eased = foundryDoorStroke(state.open, state.target === 1);
        const h = state.top - FOUNDRY_FLOOR_TOP_Y - 8;
        const alongX = Math.abs(door.along.x) > 0.5;
        let slot = index * 4;
        for (let side = -1; side <= 1; side += 2) {
          const slide = side * (w / 2 + eased * (w + 2));
          const px = door.local.x + door.along.x * slide + door.normal.x * 3;
          const pz = door.local.z + door.along.z * slide + door.normal.z * 3;
          pose.position.set(px, FOUNDRY_FLOOR_TOP_Y + h / 2, pz);
          pose.scale.set(alongX ? w + 1 : 5, h, alongX ? 5 : w + 1);
          pose.updateMatrix();
          leaves.setMatrixAt(slot, pose.matrix);
          if (firstFrame) leaves.setColorAt(slot, leaf);
          slot++;
          pose.position.set(px + door.normal.x * 2.6, FOUNDRY_FLOOR_TOP_Y + h * 0.42, pz + door.normal.z * 2.6);
          pose.scale.set(alongX ? w + 1 : 1, 7, alongX ? 1 : w + 1);
          pose.updateMatrix();
          leaves.setMatrixAt(slot, pose.matrix);
          if (firstFrame) leaves.setColorAt(slot, band);
          slot++;
        }
      }

      // The lamps blink on their existing absolute clock through warning, motion and hold.
      const warning = state.target === 1 && state.open < 0.001;
      const lit = (state.open > 0.001 || warning) && Math.floor(elapsed * (warning ? 6 : 3)) % 2 === 0;
      if (yawChanged || lit !== prior.lit) {
        prior.lit = lit;
        lampsChanged = true;
        let slot = index * 2;
        for (let side = -1; side <= 1; side += 2) {
          pose.position.set(door.local.x + door.along.x * side * (w + 12) + door.normal.x * 6, state.top + 2,
            door.local.z + door.along.z * side * (w + 12) + door.normal.z * 6);
          pose.scale.set(lit ? 6 : 0.0001, lit ? 3 : 0.0001, lit ? 6 : 0.0001);
          pose.updateMatrix();
          doorLamps.setMatrixAt(slot++, pose.matrix);
        }
      }
    }
    if (leavesChanged) leaves.instanceMatrix.needsUpdate = true;
    if (lampsChanged) doorLamps.instanceMatrix.needsUpdate = true;
    if (firstFrame && leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    firstFrame = false;
  };
}
