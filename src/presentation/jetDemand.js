import { clamp, finite, positive } from '../core/math.js';
import { COAST_HELM_YAW_MULT } from '../core/flight/propulsionKernel.js';
import { PROPULSION_PROFILES } from '../core/flight/propulsionCatalog.js';

/**
 * Per-family denominators that turn raw accelerations into 0..1 authority fractions.
 *
 * The family branching mirrors `estimateBrakingSolution` (flightTelemetry.js:83-102) because the
 * catalogue genuinely stores different fields per family: reaction/torch carry
 * main/reverse/strafeAccel, pulse-plate carries rcs*Accel, gravimetric carries a single maxAccel,
 * and the sail carries none of them. Falling back to a shared default rather than to zero matters:
 * a zero denominator would make the sail's jets either invisible or permanently saturated.
 */
export function resolveActuatorScale(profile) {
  const p = profile || {};
  const family = String(p.family || 'reaction');
  let main;
  let reverse;
  let strafe;
  if (family === 'gravimetric') {
    const cap = positive(p.maxAccel, positive(p.maxBrakeAccel, 60));
    main = cap; reverse = cap; strafe = cap;
  } else if (family === 'pulse_plate') {
    main = positive(p.rcsForwardAccel, 10);
    reverse = positive(p.rcsReverseAccel, 8);
    strafe = positive(p.rcsStrafeAccel, 6);
  } else {
    main = positive(p.mainAccel, 40);
    reverse = positive(p.reverseAccel, main * 0.55);
    strafe = positive(p.strafeAccel, main * 0.45);
  }
  return { main, reverse, strafe, yaw: yawAuthority(p) };
}

/**
 * Peak yaw authority the kernel can actually command, which is NOT `yawAccel`.
 *
 * Measured against the shipped kernel rather than assumed: the yaw controller is bang-bang, so a
 * turn command saturates its own axis at any stick deflection. Normalising by `yawAccel` alone
 * therefore pinned every yaw jet at intensity 1 and threw away the one distinction that is real —
 * ARRESTING a spin costs more torque than entering one (`yawBrake`, and both are scaled by the
 * coast-helm bonus). Normalising by the true ceiling makes swinging into a turn read at roughly
 * 0.6 and snapping out of it read at 1.0, which is honest continuous data rather than a blink.
 * `drive_reaction_m`: max(8.8, 14) * 1.2 = 16.8, exactly the peak the kernel emits.
 */
function yawAuthority(p) {
  const accel = positive(p.yawAccel, 8);
  const brake = positive(p.yawBrake, accel * 1.4);
  return Math.max(accel, brake) * COAST_HELM_YAW_MULT;
}


const HELD = 0.62;          // drive while the key is down and the ship is already at strafe speed
const CARVE = 0.45;         // share shown for the side push of a banked turn, which nobody asked for by hand
const FLOOR = 0.1;          // below this it is trim, and the puffs have it

/** Signed side-jet drive, positive when the hull is pushed to starboard. 0 leaves the flank dark. */
export function sideJetDemand(actuators, strafeScale, moveX) {
  if (!actuators || actuators.disabled || actuators.limitReason === 'drive-unavailable') return 0;
  const push = clamp(finite(actuators.lateral) / positive(strafeScale, 18), -1.2, 1.2);
  // A pose-coupled command supersedes page input, which may be several steps newer.
  // A governor that eliminated the side force must not invent a second burn.
  if (actuators.manual) {
    const assisted = actuators.assist?.lateral * push > 0 || actuators.pilotBrake;
    const drive = actuators.manual.lateral * push > 0 || assisted ? push : push * CARVE;
    return Math.abs(drive) > FLOOR ? drive : 0;
  }
  const held = clamp(finite(moveX), -1, 1);
  if (Math.abs(held) < 0.1) {
    // Letting go: the assist brakes the drift with the other flank at full voice. A carve is quieter.
    const drift = push * (finite(actuators.assist?.lateral) * push > 0 ? 1 : CARVE);
    return Math.abs(drift) > FLOOR ? drift : 0;
  }
  return push * held > 0 ? Math.sign(held) * Math.max(Math.abs(push), HELD * Math.abs(held)) : held * HELD;
}


const scales = new Map(Object.entries(PROPULSION_PROFILES).map(([id, profile]) => [id, resolveActuatorScale(profile)]));
export function sideJetPressure(command) {
  return Math.min(1, Math.abs(sideJetDemand(command, scales.get(command?.driveId)?.strafe, 0)));
}
