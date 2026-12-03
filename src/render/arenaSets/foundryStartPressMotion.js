import { Color, Matrix4 } from 'three';
import { CRUSHER_CYCLE, crusherPhase } from '../../data/arenaModuleLibrary.js';

const TRAVEL_WU = 30;
const DROP_S = 0.12;
const RISE_S = 0.6;
const WARNING_TOGGLES_PER_S = 6;

/** Read the installed toy's simulation clock. Reuse `out` for the life of the visual slot. */
export function sampleFoundryStartPressMotion(toy, elapsedS, options, out = {}) {
  out.dropWu = 0;
  out.lamp = 'off';
  if (toy?.kind !== 'crusher' || !Number.isFinite(elapsedS) || elapsedS < 0) {
    out.toy = null;
    out.phase = 'inactive';
    return out;
  }

  // Reuse the authoritative boundary within one phase. A new install, seek or phase asks
  // crusherPhase again; the frame loop has no independently advancing countdown.
  if (out.toy !== toy || elapsedS < out.sampledAtS || elapsedS >= out.phaseEndsAtS) {
    const phase = crusherPhase(toy, elapsedS);
    out.toy = toy;
    out.phase = phase.phase;
    out.sampledAtS = elapsedS;
    out.phaseEndsAtS = elapsedS + phase.remainingS;
  }

  const remainingS = Math.max(0, out.phaseEndsAtS - elapsedS);
  if (out.phase === 'warning') {
    const warningS = toy.cycle?.warningS ?? CRUSHER_CYCLE.warningS;
    const ageS = Math.max(0, warningS - remainingS);
    const steady = options?.motionReduce || options?.flashReduce;
    out.lamp = steady || Math.floor(ageS * WARNING_TOGGLES_PER_S) % 2 === 0 ? 'red' : 'off';
    out.dropWu = options?.motionReduce ? 0 : 1.5 * (1 - Math.cos(ageS * Math.PI * WARNING_TOGGLES_PER_S));
  } else if (out.phase === 'surge') {
    const surgeS = toy.cycle?.surgeS ?? CRUSHER_CYCLE.surgeS;
    const ageS = Math.max(0, surgeS - remainingS);
    out.lamp = 'red';
    out.dropWu = options?.motionReduce ? TRAVEL_WU : TRAVEL_WU * Math.min(1, ageS / DROP_S, remainingS / RISE_S);
  } else {
    out.lamp = 'amber';
  }
  return out;
}

/** Bind a seated ram, its optional four trailing frame boxes, and two lamp instances. */
export function createFoundryStartPressMotion({
  ramMesh, ramIndex = 0, lampMesh, firstLampIndex = 0, openFrameIndex = null,
}) {
  const raised = new Matrix4();
  ramMesh.getMatrixAt(ramIndex, raised);
  const rim = openFrameIndex == null ? null : Array.from({ length: 4 }, (_, index) => {
    const part = new Matrix4();
    ramMesh.getMatrixAt(openFrameIndex + index, part);
    return part;
  });
  const posed = new Matrix4();
  const colors = { off: new Color(0x000000), amber: new Color(0xffa13b), red: new Color(0xff3025) };
  const frame = {};
  let lastDropWu = 0;
  let lastFullFace = !rim;
  let lastLamp = 'off';
  lampMesh.setColorAt(firstLampIndex, colors.off);
  lampMesh.setColorAt(firstLampIndex + 1, colors.off);
  lampMesh.instanceColor.needsUpdate = true;

  function place(index, pose, dropWu) {
    posed.copy(pose);
    posed.elements[13] -= dropWu;
    ramMesh.setMatrixAt(index, posed);
  }

  function seatRam(dropWu, fullFace) {
    if (fullFace) {
      place(ramIndex, raised, dropWu);
      if (rim) ramMesh.count = openFrameIndex;
    } else {
      // The first rail takes the face's slot. The adjacent crusher keeps its slot in both poses.
      place(ramIndex, rim[0], dropWu);
      for (let i = 1; i < rim.length; i++) place(openFrameIndex + i - 1, rim[i], dropWu);
      ramMesh.count = openFrameIndex + rim.length - 1;
    }
    ramMesh.instanceMatrix.needsUpdate = true;
  }

  if (rim) seatRam(0, false);

  return {
    update(toy, elapsedS, options) {
      sampleFoundryStartPressMotion(toy, elapsedS, options, frame);
      // Close the center in the last part of the warning, before the lethal stroke starts.
      const fullFace = !rim || frame.phase === 'surge'
        || (frame.phase === 'warning' && frame.phaseEndsAtS - elapsedS <= DROP_S);
      if (frame.dropWu !== lastDropWu || fullFace !== lastFullFace) {
        seatRam(frame.dropWu, fullFace);
        lastDropWu = frame.dropWu;
        lastFullFace = fullFace;
      }
      if (frame.lamp !== lastLamp) {
        lampMesh.setColorAt(firstLampIndex, colors[frame.lamp]);
        lampMesh.setColorAt(firstLampIndex + 1, colors[frame.lamp]);
        lampMesh.instanceColor.needsUpdate = true;
        lastLamp = frame.lamp;
      }
      return frame;
    },
  };
}
