import { Color, Matrix4, Vector3 } from 'three';
import { CRUSHER_CYCLE, crusherPhase } from '../../data/arenaModuleLibrary.js';

const TRAVEL_WU = 30;
const DROP_S = 0.05;
const RISE_S = 0.6;
const WARNING_TOGGLES_PER_S = 6;
// The ram is clockwork: teeth up through the warning, a drop, one bounce off the die, teeth back up.
const COCK_TEETH = 3;
const COCK_WU = 1;
const COCK_TOOTH_S = 0.04;
const BOUNCE_S = 0.06;
const BOUNCE_WU = 1.2;
const RISE_TEETH = 4;
// The open frame closes its strike face this long before the stroke.
const FACE_CLOSE_S = 0.12;

const NOTHING = new Vector3(0, 0, 0);
const PARKED_WU = 60;

const easeOutCubic = (u) => 1 - (1 - u) ** 3;

/**
 * Read the installed toy's simulation clock. Reuse `out` for the life of the visual slot.
 * `clock` (optional, R13-6) is the trap-restarted cycle clock the sim announced on
 * `foundry:machineClock` — `{ originS, tellS, surgeS }` in the same elapsed units — so the
 * visible tell is the trap's short one the damage verdict is already reading. A new trap
 * hands down a new clock object, which resamples the phase at once.
 */
export function sampleFoundryStartPressMotion(toy, elapsedS, options, out = {}, clock = null) {
  // Where this slot last drew the ram, in case a new trap finds it still climbing.
  const drawnDropWu = out.toy === toy ? out.dropWu : 0;
  out.dropWu = 0;
  out.returnGlint = 0;
  out.lamp = 'off';
  out.warningLight = 0;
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
    // Only a new clock cuts a climb short; an ordinary phase boundary finds the ram already up.
    out.liftFromWu = out.clock !== clock && drawnDropWu > 0 ? drawnDropWu : 0;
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
    // The pool below the jaw belongs to the lamp. A skipped frame or a
    // mid-warning install must not restart it while the fixture is dark.
    if (out.lamp === 'red') {
      const pulse = steady ? .85 : Math.max(0, Math.sin(ageS * WARNING_TOGGLES_PER_S * Math.PI));
      out.warningLight = Math.min(1, (ageS + .05) / .25) * pulse;
    }
    // Cock up a tooth at 0, 1/3 and 2/3 of the warning, and hold between them.
    if (options?.motionReduce) out.dropWu = 0;
    else {
      const toothS = warningS / COCK_TEETH;
      const k = Math.min(COCK_TEETH - 1, Math.floor(ageS / toothS));
      const f = Math.min(1, (ageS - k * toothS) / COCK_TOOTH_S);
      out.dropWu = -COCK_WU * (k + easeOutCubic(f));
      // Tripped mid-climb: the first tooth hauls the ram the rest of the way up instead of jumping there.
      if (k === 0 && out.liftFromWu > 0) {
        out.dropWu = out.liftFromWu - (out.liftFromWu + COCK_WU) * easeOutCubic(ageS / toothS);
      }
    }
  } else if (out.phase === 'surge') {
    const surgeS = out.trap && Number.isFinite(clock?.surgeS) ? clock.surgeS
      : toy.cycle?.surgeS ?? CRUSHER_CYCLE.surgeS;
    const ageS = Math.max(0, surgeS - remainingS);
    // stepCrusher still crushes until the LAST tick of surge. Keep the die down.
    out.lamp = 'red';
    out.heat = 1;
    if (options?.motionReduce) out.dropWu = TRAVEL_WU;
    else if (ageS < DROP_S) {
      // Gravity, from the top tooth onto the die.
      const u = ageS / DROP_S;
      out.dropWu = -COCK_WU * COCK_TEETH + (TRAVEL_WU + COCK_WU * COCK_TEETH) * u * u;
    } else if (ageS < DROP_S + BOUNCE_S) {
      out.dropWu = TRAVEL_WU - BOUNCE_WU * Math.sin(Math.PI * (ageS - DROP_S) / BOUNCE_S);
    } else out.dropWu = TRAVEL_WU;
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
          // Back up in equal teeth: each moves for its first 60 % and holds for the rest.
          const toothS = RISE_S / RISE_TEETH;
          const k = Math.floor(age / toothS);
          const f = Math.min(1, (age - k * toothS) / (toothS * 0.6));
          out.dropWu = TRAVEL_WU * (1 - (k + easeOutCubic(f)) / RISE_TEETH);
          const travel = out.dropWu / TRAVEL_WU;
          out.returnGlint = options?.flashReduce ? 0 : 4 * travel * (1 - travel);
        }
      }
    }
  }
  return out;
}

/** Bind a seated ram, its optional open rim (four boxes from `openFrameIndex`), and two lamp instances. */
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

  // Every row owns its slot. The face and the open rim trade places: whichever is out waits below the deck at zero size.
  function place(index, pose, dropWu, shown) {
    posed.copy(pose);
    if (!shown) posed.scale(NOTHING);
    posed.elements[13] -= shown ? dropWu : PARKED_WU;
    ramMesh.setMatrixAt(index, posed);
  }

  function seatRam(dropWu, fullFace) {
    place(ramIndex, raised, dropWu, fullFace);
    rim?.forEach((pose, i) => place(openFrameIndex + i, pose, dropWu, !fullFace));
    ramMesh.instanceMatrix.needsUpdate = true;
  }

  if (rim) seatRam(0, false);

  return {
    update(toy, elapsedS, options, clock = null) {
      sampleFoundryStartPressMotion(toy, elapsedS, options, frame, clock);
      // Close the center in the last part of the warning, before the lethal stroke starts.
      const fullFace = !rim || frame.phase === 'surge' || frame.dropWu > 0
        || (frame.phase === 'warning' && frame.phaseEndsAtS - elapsedS <= FACE_CLOSE_S);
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
