import { Color, Matrix4 } from 'three';
import { CRUSHER_CYCLE, crusherPhase } from '../../data/arenaModuleLibrary.js';

const TRAVEL_WU = 30;
const DROP_S = 0.12;
const RISE_S = 0.6;
const WARNING_TOGGLES_PER_S = 6;

/**
 * Read the installed toy's simulation clock. Reuse `out` for the life of the visual slot.
 * `clock` (optional, R13-6) is the trap-restarted cycle clock the sim announced on
 * `foundry:machineClock` — `{ originS, tellS, surgeS }` in the same elapsed units — so the
 * visible tell is the trap's short one the damage verdict is already reading. A new trap
 * hands down a new clock object, which resamples the phase at once.
 */
export function sampleFoundryStartPressMotion(toy, elapsedS, options, out = {}, clock = null) {
  out.dropWu = 0;
  out.returnGlint = 0;
  out.lamp = 'off';
  // How hot the die bed under the ram runs, 0..1: cold at rest, climbing through the warning, full on the stroke,
  // cooling as the ram lifts off it. A colour, not a motion, so it reads the same under reduced motion.
  out.heat = 0;
  if (toy?.kind !== 'crusher' || !Number.isFinite(elapsedS) || elapsedS < 0) {
    out.toy = null;
    out.phase = 'inactive';
    out.clock = clock;
    return out;
  }

  // Reuse the authoritative boundary within one phase. A new install, seek, trap or phase asks
  // crusherPhase again; the frame loop has no independently advancing countdown.
  if (out.toy !== toy || out.clock !== clock || elapsedS < out.sampledAtS || elapsedS >= out.phaseEndsAtS) {
    const phase = crusherPhase(toy, elapsedS, clock);
    out.toy = toy;
    out.clock = clock;
    out.phase = phase.phase;
    out.trap = phase.trap === true;
    out.sampledAtS = elapsedS;
    out.phaseEndsAtS = elapsedS + phase.remainingS;
  }

  const remainingS = Math.max(0, out.phaseEndsAtS - elapsedS);
  if (out.phase === 'warning') {
    const warningS = out.trap && Number.isFinite(clock?.tellS) ? clock.tellS
      : toy.cycle?.warningS ?? CRUSHER_CYCLE.warningS;
    const ageS = Math.max(0, warningS - remainingS);
    out.heat = warningS > 0 ? Math.min(1, ageS / warningS) : 1;
    const steady = options?.motionReduce || options?.flashReduce;
    out.lamp = steady || Math.floor(ageS * WARNING_TOGGLES_PER_S) % 2 === 0 ? 'red' : 'off';
    out.dropWu = options?.motionReduce ? 0 : 1.5 * (1 - Math.cos(ageS * Math.PI * WARNING_TOGGLES_PER_S));
  } else if (out.phase === 'surge') {
    const surgeS = out.trap && Number.isFinite(clock?.surgeS) ? clock.surgeS
      : toy.cycle?.surgeS ?? CRUSHER_CYCLE.surgeS;
    const ageS = Math.max(0, surgeS - remainingS);
    // stepCrusher still crushes until the LAST tick of surge. Keep the die down.
    out.lamp = 'red';
    out.heat = 1;
    out.dropWu = options?.motionReduce ? TRAVEL_WU : TRAVEL_WU * Math.min(1, ageS / DROP_S);
  } else {
    out.lamp = 'amber';
    const start = clock?.originS ?? (toy.ram ? (toy.firstWarningDelayS || 0) : 0);
    // The initial delay is also labelled calm. There is no preceding blow to lift from.
    if (elapsedS >= start) {
      const calmS = toy.cycle?.calmS ?? CRUSHER_CYCLE.calmS;
      const age = Math.max(0, calmS - remainingS);
      if (age < RISE_S) {
        out.heat = 1 - age / RISE_S;
        if (!options?.motionReduce) {
          out.lamp = 'off';
          out.dropWu = TRAVEL_WU * (1 - age / RISE_S);
          const travel = out.dropWu / TRAVEL_WU;
          out.returnGlint = options?.flashReduce ? 0 : 4 * travel * (1 - travel);
        }
      }
    }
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
    update(toy, elapsedS, options, clock = null) {
      sampleFoundryStartPressMotion(toy, elapsedS, options, frame, clock);
      // Close the center in the last part of the warning, before the lethal stroke starts.
      const fullFace = !rim || frame.phase === 'surge'
        || (frame.phase === 'calm' && frame.dropWu > 0)
        || (frame.phase === 'warning' && frame.phaseEndsAtS - elapsedS <= DROP_S);
      frame.fullFace = fullFace;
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
