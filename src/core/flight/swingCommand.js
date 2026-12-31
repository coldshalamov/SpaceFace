// Who has the helm on the Rope: the pilot, or a swing.
//
// Slack rope is ordinary flight. A turn held on a tight rope starts a swing and thrust keeps it.
// The brake, letting go of thrust, or a rope that stays slack ends it. The orbit assist steers
// only while this says so. None of it is saved: a loaded game starts with the pilot flying.
export const SWING_COMMAND = Object.freeze({
  turnMin: 0.2,       // a stick nudged less than this is trimming a tow
  holdSteps: 14,      // .23 s: a tap on a tow stays a tow
  slackSteps: 12,     // a rope breathes under load, so a short gap is still the same swing
  nearLength: 0.8,    // share of the rope's length past which it is about to come tight
  nearClosing: 20,    // unless the two are closing faster than this
  againstTurn: 0.3,   // rad the nose may be past the tangent and still start a swing on a near-tight rope
});

const swings = new WeakMap();
const NONE = Object.freeze({ swinging: false, swept: 0, arc: 0, round: 0, rope: null });

/** `swinging`, and `swept`: radians gone round the load while this rope pulled. A cut rope keeps
 *  its sweep until the next one catches, so letting go can still read it. `arc` is the same for this
 *  swing alone: a turn key tapped over and over on one tow never adds up to a lap. `round` is how far he has
 *  gone round one way without turning back, whatever the keys did. It outlives the cut too. `rope` is the one he holds. */
export function swingOf(ship) {
  return swings.get(ship) || NONE;
}

export function clearSwing(ship) {
  if (ship) swings.delete(ship);
}

/** Once a flight step. `flown` is false while anything but the pilot has the helm. */
export function stepSwingCommand(ship, anchor, tether, input, flown, dt) {
  let swing = swings.get(ship);
  const roped = tether?.active === true && tether.targetId != null && !!anchor?.pos && !!anchor.vel;
  const x = roped ? ship.pos.x - anchor.pos.x : 0;
  const z = roped ? ship.pos.z - anchor.pos.z : 0;
  const distance = Math.hypot(x, z);
  const vx = roped ? ship.vel.x - anchor.vel.x : 0;
  const vz = roped ? ship.vel.z - anchor.vel.z : 0;
  const opening = (x * vx + z * vz) / distance;
  const turning = (x * vz - z * vx) / (distance * distance);
  if (!Number.isFinite(opening) || !Number.isFinite(turning)) {
    if (!swing) return false;
    swing.rope = null;
    return stop(swing);
  }
  if (!swing) swings.set(ship, swing = { swinging: false, swept: 0, arc: 0, round: 0, way: 0, rope: null, held: 0, side: 0, slack: 0 });
  if (!swing.swinging && !swing.held) swing.arc = 0;
  // A load that breaks leaves its wreck on the same rope, and the swing goes on round that.
  const rope = tether.attachmentId ?? tether.targetId;
  if (swing.rope !== rope) {
    swing.rope = rope;
    swing.swept = swing.round = 0;
    swing.towSeconds = 0;
    stop(swing);
  }

  const tight = tether.phase === 'loaded' || tether.phase === 'overload' || tether.phase === 'capture';
  // A little reserve for a sustained powered tow. A tap or a slack link buys none.
  swing.towSeconds = flown && !input.brake && input.throttle > 0
    && (tether.phase === 'loaded' || tether.phase === 'overload')
    ? Math.min(0.45, swing.towSeconds + dt) : 0;
  if (tight) {
    swing.swept += Math.abs(turning) * dt;
    swing.arc += Math.abs(turning) * dt;
    if (Math.sign(turning) !== swing.way) swing.round = 0;
    swing.way = Math.sign(turning);
    swing.round += Math.abs(turning) * dt;
  }
  if (!flown) return stop(swing);
  const near = !tight && distance >= SWING_COMMAND.nearLength * tether.restLength && opening > -SWING_COMMAND.nearClosing;
  const side = Math.abs(input.turn) >= SWING_COMMAND.turnMin ? Math.sign(input.turn) : 0;
  // Never swing the nose back against the key while the rope is still loose.
  const toTangent = Math.atan2(side * x, -side * z) - ship.rot;
  const ready = tight || (near && side * Math.atan2(Math.sin(toTangent), Math.cos(toTangent)) > -SWING_COMMAND.againstTurn);
  if (!side || !ready) swing.held = 0;
  else swing.held = side === swing.side ? swing.held + 1 : 1;
  swing.side = side;
  swing.slack = tight || near ? 0 : swing.slack + 1;
  if (input.brake || !(input.throttle > 0) || swing.slack > SWING_COMMAND.slackSteps) swing.swinging = false;
  else if (swing.held >= SWING_COMMAND.holdSteps) swing.swinging = true;
  return swing.swinging;
}

function stop(swing) {
  swing.swinging = false;
  swing.held = swing.side = swing.slack = 0;
  return false;
}
