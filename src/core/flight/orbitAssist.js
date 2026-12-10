// Anchor-relative yaw assist.
//
// A held turn can capture an existing taut swing. The captured rate and radius belong to
// that attachment until the pilot takes the helm back. The rope still owns the constraint;
// the assist only asks the hull's thrusters to trim the orbit.

export const ORBIT_ASSIST_TUNING_V1 = Object.freeze({
  id: 'orbitAssist.tuning.v1',
  minIntent: 0.05,
  tangentAlignTimeS: 0.55,
  maxHeadingCorrectionRateFraction: 0.25,
});

export const ORBIT_ASSIST_STRENGTH = Object.freeze({
  full: 1,
  standard: 1,
  light: 0.5,
  off: 0,
});

/**
 * Direct turn and deliberate aim have their own entry dwells on a taut line. Slack and
 * Swing Drive keep the forward-plus-turn chord and its grace window. Both require actual
 * tangential motion, so towing and an idle line cannot capture. The caller owns the
 * transient engagement memory and passes it back on the next fixed step.
 */
export const ORBIT_ASSIST_ENGAGE_V1 = Object.freeze({
  id: 'orbitAssist.engage.v2',
  chordDwellS: 0.4,
  heldTurnDwellS: 0.12,
  aimTurnDwellS: 0.20,
  graceS: 0.6,
  minSwingRate: 0.05,
  continuationSwingRate: 0.025,
  minTangentiality: 0.6,
  continuationTangentiality: 0.35,
  // The assist trims and holds a swing the pilot is already flying — it must not rotate a
  // backwards-facing hull onto a tangent unbidden. Entry requires the nose inside the
  // swing's forward half (a radial-facing hull at exactly 90° still counts). A hold
  // continues beyond the entry angle while the pilot still commands it.
  captureHalfAngleRad: Math.PI / 2,
  // An aim-derived lateral is a proportional error signal, not a held key: helm deadband is
  // under a degree, so cursor noise reads as a nonzero turn direction on every orbit. Only a
  // genuinely off-nose aim counts as holding the orbit chord's turn direction.
  aimChordMin: 0.3,
  // Pull-away escape for aim steering. A parked cursor's sign flickers behind the hull every
  // half revolution, so sign alone can never mean reversal — but a cursor that is MOVING
  // against the swing can only be the pilot taking the helm back. Sustained past the yank
  // window it drops the assist and holds it out for the escape window.
  aimYankRate: 1.5,
  aimYankS: 0.15,
  aimEscapeS: 1.0,
});

/**
 * Swing/yaw coordination margin. The yaw helper below is exact only while the hull can turn as
 * fast as the line swings: past maxYawRate the nose lags the tangent while the pilot keeps
 * thrusting, which reads as uncontrolled circling (short ropes, boost, and fast ships all reach
 * it in ordinary play). The input owner answers by holding the swing at this fraction of the
 * trackable rate, so the residual yaw authority keeps trimming the nose onto the tangent and the
 * requested rate stays the exact inverse-radius feed-forward instead of a saturated peg.
 */
export const ORBIT_SWING_TRACK_MARGIN = 0.9;

/**
 * Physical line ceiling and governor margin. The controller retains the fitted hull's yaw
 * authority; a rope no longer lends its larger angular rate or acceleration to the hull.
 * The COM-aware swing governor still keeps small movable anchors trackable.
 */
export const ORBIT_LINE_YAW_LOCK = Object.freeze({
  id: 'orbitAssist.lineYawLock.v1',
  rateMargin: 1.25,
  absoluteYawCap: 6.0, // mirrors SANE_MAX_YAW_RATE (test/orbit-line-yaw-lock.test.mjs pins it)
  governorMargin: 0.95,
});

/**
 * Thrust gate for the input owner: forward throttle scales by max(0, cos(headingError)) while
 * the assist is engaged, so a nose that is still swinging onto the tangent never thrusts across
 * (or against) the orbit it is chasing. The yaw helper itself stays yaw-only.
 */
export function orbitHeadingThrustGate(telemetry) {
  const t = telemetry || {};
  if (!Number.isFinite(Number(t.headingError))) return 1;
  return Math.max(0, Math.cos(Number(t.headingError)));
}

/**
 * Throttle scale that keeps a tethered orbit trackable. Pure: 1 whenever the swing the pilot
 * demands (or already flies) fits inside yaw authority at this radius, falling toward 0 as it
 * outruns the nose. The yaw helper itself stays yaw-only; the input owner multiplies forward
 * throttle by this, which slows both thrust and the governed cap until the nose can track again.
 */
export function orbitSwingThrottleScale(telemetry, commandedSpeed) {
  const t = telemetry || {};
  const ceiling = positive(t.yawCeiling, 0);
  if (ceiling > 0) {
    // Compare the swing against the hull's bounded yaw ceiling, including the physical limit,
    // in the pair's centre-of-mass frame (the ship's own speed is only armShare of it on a
    // movable anchor) against that ceiling, held a margin under it.
    // A light target gives the ship a genuinely tiny COM arm. Flooring that share invents
    // turning radius and allows a swing faster than the nose can follow, eventually sending
    // thrust back across the line. Preserve the actual share, however small.
    const share = Math.min(positive(t.armShare, 1), 1);
    const trackableL = ceiling * positive(t.radius, 0) * ORBIT_LINE_YAW_LOCK.governorMargin * share;
    const demandL = Math.max(Math.abs(finite(t.tangentialSpeed)) * share, Math.max(0, finite(commandedSpeed)));
    if (!(trackableL > 0) || !(demandL > trackableL)) return 1;
    return clamp(trackableL / demandL, 0, 1);
  }
  const trackable = positive(t.maxYawRate, 0) * positive(t.radius, 0) * ORBIT_SWING_TRACK_MARGIN;
  const demand = Math.max(
    Math.abs(finite(t.tangentialSpeed)),
    Math.max(0, finite(commandedSpeed)),
  );
  if (!(trackable > 1e-6) || !(demand > trackable)) return 1;
  return clamp(trackable / demand, 0, 1);
}

export function stepAnchorRelativeOrbitAssist(options = {}) {
  const input = { ...(options.input || {}) };
  const strength = normalizeStrength(options.strength);
  const strengthScale = ORBIT_ASSIST_STRENGTH[strength];
  const dt = positive(options.dt, 0);
  const memory = normalizeEngageMemory(options.engage);
  const inactive = (reason, engage) => ({
    active: false,
    input,
    telemetry: inactiveTelemetry(strength, reason, engage),
  });

  if (!(strengthScale > 0)) return inactive('assist-off');
  if (!(dt > 0) || !finiteBody(options.host) || !finiteBody(options.anchor)
      || options.anchor.alive === false) return inactive('invalid-body');
  if (!options.tether || options.tether.active !== true || options.tether.targetId == null) {
    return inactive('not-tethered');
  }
  if (input.brake || options.controlsBlocked) return inactive('manual-override');

  const forward = finite(options.flightIntent && options.flightIntent.forward);
  const linePhase = options.tether.phase;
  const lineLoaded = linePhase === 'capture' || linePhase === 'loaded' || linePhase === 'overload';
  const fromAim = !!(options.flightIntent && options.flightIntent.lateralFromAim);
  const lateral = finite(options.flightIntent && options.flightIntent.lateral);
  const lateralMag = Math.abs(lateral);
  const aimAngle = Number.isFinite(options.flightIntent?.aimAngle) ? options.flightIntent.aimAngle : null;
  const aimRate = aimAngle != null && memory.aim != null
    ? wrapAngle(aimAngle - memory.aim) / dt : 0;
  const manualDirection = Math.abs(lateral) > ORBIT_ASSIST_TUNING_V1.minIntent ? Math.sign(lateral) : 0;
  let selectedDirection = lineLoaded && !fromAim ? manualDirection : Math.sign(lateral);
  // Swing Drive's commitment is a turn sign, not a force. It fills a stick that is not
  // already steering so forward thrust can be yawed onto the tangent the dash just bought,
  // even while the line is still slack and carrySwing has nothing taut to follow.
  const commitDirection = Math.sign(finite(options.commitDirection));
  let intentFromCommit = false;
  if (selectedDirection === 0 && commitDirection !== 0
      && forward > ORBIT_ASSIST_TUNING_V1.minIntent) {
    selectedDirection = commitDirection;
    intentFromCommit = true;
  }

  const minIntent = ORBIT_ASSIST_TUNING_V1.minIntent;
  const strafe = finite(input.strafe);
  const manualTranslation = forward < -minIntent || Math.abs(strafe) > minIntent;
  const aimedTurn = fromAim && lateralMag >= ORBIT_ASSIST_ENGAGE_V1.aimChordMin;
  const canHold = lineLoaded && !input.boost && !options.tether.reeling && !options.tether.payingOut;
  const held = canHold && memory.hold?.targetId === options.tether.targetId
    && memory.hold.attachmentId === options.tether.attachmentId ? memory.hold : null;
  // A new translation command takes the thrusters back immediately. Reverse and strafe
  // also prevent re-arming while the pilot is still applying them.
  if (canHold && (manualTranslation || (held && Math.abs(forward - held.forward) > minIntent))) {
    return inactive('manual-override', decayedEngage(memory, dt, 0, { aim: aimAngle }));
  }
  const sameControl = held && (held.fromAim ? fromAim
    : !fromAim && manualDirection === Math.sign(held.rate));
  // Aim lateral is heading error. A parked bearing reads zero as the nose crosses it,
  // even on a slow swing. Use active aim ownership and the pull-away below to end that hold.
  const maintaining = sameControl;
  const heldIntent = canHold && !intentFromCommit && (fromAim
    ? aimedTurn && (forward > minIntent || Math.abs(aimRate) > minIntent)
    : manualDirection !== 0);
  const steeringChord = (!canHold || intentFromCommit) && forward > minIntent && selectedDirection !== 0;
  const deliberateChord = intentFromCommit || !fromAim || aimedTurn;
  const arming = (heldIntent || (steeringChord && deliberateChord)) && !(memory.escapeT > 0);
  const armingDirection = heldIntent && !fromAim ? manualDirection : 0;
  const chordT = arming ? (memory.armingDirection == null || memory.armingDirection === armingDirection
    ? memory.chordT : 0) + dt : 0;
  if (!heldIntent && !maintaining && !steeringChord) {
    return carrySwing(options, input, strength, dt, memory, inactive, aimAngle);
  }

  const host = options.host;
  const anchor = options.anchor;
  const rx = finite(host.pos.x) - finite(anchor.pos.x);
  const rz = finite(host.pos.z) - finite(anchor.pos.z);
  const radius = Math.hypot(rx, rz);
  if (!(radius > 1e-6)) return inactive('degenerate-radius', decayedEngage(memory, dt, chordT, { aim: aimAngle }));

  const relVx = finite(host.vel.x) - finite(anchor.vel.x);
  const relVz = finite(host.vel.z) - finite(anchor.vel.z);
  const relSpeed = Math.hypot(relVx, relVz);
  const rHatX = rx / radius;
  const rHatZ = rz / radius;

  // d(theta)/dt = cross(radius, relativeVelocity) / |radius|^2. This is the
  // rate carried by an unsteered swing and the starting rate for a new hold.
  const orbitalYawRate = (rx * relVz - rz * relVx) / (radius * radius);
  const swingRate = Math.abs(orbitalYawRate);
  // |relV . t̂| / |relV|: 1 reads as the hull travelling around the anchor, 0 as the hull
  // dragging it — the physical orbit/tow discriminator no input signal can fake.
  const tangentiality = relSpeed > 0.5
    ? Math.abs(relVx * -rHatZ + relVz * rHatX) / relSpeed
    : 0;
  const swingLive = swingRate > ORBIT_ASSIST_ENGAGE_V1.minSwingRate
    && tangentiality > ORBIT_ASSIST_ENGAGE_V1.minTangentiality;
  const swingAlive = swingRate > ORBIT_ASSIST_ENGAGE_V1.continuationSwingRate
    && tangentiality > ORBIT_ASSIST_ENGAGE_V1.continuationTangentiality;
  // Direction comes from the line itself: the swing owns the tangent while it is rotating, and
  // the remembered direction bridges a stall inside the grace window. The held key never picks
  // the tangent sign against a live swing, so aim sweeps and commit echoes cannot misfire it.
  const swingDirection = swingRate > ORBIT_ASSIST_ENGAGE_V1.continuationSwingRate
    ? Math.sign(orbitalYawRate)
    : memory.direction;
  const tracked = maintaining ? Math.sign(held.rate) : swingDirection || selectedDirection;

  const tangentX = -rHatZ * tracked;
  const tangentZ = rHatX * tracked;
  const radialSpeed = relVx * rHatX + relVz * rHatZ;
  const tangentialSpeed = relVx * tangentX + relVz * tangentZ;
  const desiredHeading = Math.atan2(tangentZ, tangentX);
  const headingError = wrapAngle(desiredHeading - finite(host.rot));
  const hullMaxYawRate = positive(options.profile && options.profile.maxYawRate, 1);
  const maxYawRate = hullMaxYawRate;
  const sharedTelemetry = {
    tuning: ORBIT_ASSIST_TUNING_V1.id,
    strength,
    direction: tracked,
    selectedDirection,
    radius,
    restLength: positive(options.tether.restLength, radius),
    radialSpeed,
    tangentialSpeed,
    desiredHeading,
    shortestHeadingError: headingError,
    headingError,
    headingDirectionCommitted: false,
    orbitalYawRate,
    tangentiality,
    swingLive,
    swingAlive,
    maxYawRate,
    hullMaxYawRate,
    lentYawRate: null,
  };

  // Aim pull-away: a parked cursor sweeps behind the hull every half revolution, so its sign
  // can never mean reversal — but a cursor MOVING against the swing is unambiguously the
  // pilot taking the helm back. Sustained past the yank window it drops the assist and holds
  // it out for the escape window; the chord dwell cannot refill while the escape runs.
  const yank = fromAim && tracked !== 0 && Math.abs(aimRate) >= ORBIT_ASSIST_ENGAGE_V1.aimYankRate
    && Math.sign(aimRate) === -tracked;
  const counterT = yank ? finite(memory.counterT, 0) + dt : 0;
  const escaped = !intentFromCommit
    && (counterT >= ORBIT_ASSIST_ENGAGE_V1.aimYankS || memory.escapeT > 0);
  const engageMemory = (graceT, escapeT) => ({
    chordT,
    graceT,
    direction: swingDirection,
    aim: aimAngle != null ? aimAngle : memory.aim,
    counterT,
    escapeT,
    armingDirection,
  });

  // Entry requires the nose inside the swing's forward half: the assist trims and holds a
  // swing the pilot is already flying. Once captured, the stored intent owns the
  // recovery even if the nose is knocked past the entry angle.
  const counterTurn = !fromAim && manualDirection !== 0 && swingDirection !== 0
    && manualDirection !== swingDirection;
  const dwell = heldIntent
    ? fromAim ? ORBIT_ASSIST_ENGAGE_V1.aimTurnDwellS : ORBIT_ASSIST_ENGAGE_V1.heldTurnDwellS
    : ORBIT_ASSIST_ENGAGE_V1.chordDwellS;
  const freshEngage = swingLive
    && (chordT >= dwell || intentFromCommit)
    && (intentFromCommit || Math.abs(headingError) <= ORBIT_ASSIST_ENGAGE_V1.captureHalfAngleRad)
    && !escaped;
  const steeringContinuation = steeringChord && memory.graceT > 0;
  if (counterTurn || escaped || (!freshEngage && !maintaining && !steeringContinuation)) {
    const out = inactive(
      counterTurn ? 'manual-override' : escaped ? 'pilot-escape'
        : swingLive && Math.abs(headingError) > ORBIT_ASSIST_ENGAGE_V1.captureHalfAngleRad
          ? 'off-tangent'
          : swingLive ? 'arming' : 'swing-absent',
      engageMemory(
        Math.max(0, memory.graceT - dt),
        counterT >= ORBIT_ASSIST_ENGAGE_V1.aimYankS
          ? ORBIT_ASSIST_ENGAGE_V1.aimEscapeS
          : Math.max(0, finite(memory.escapeT, 0) - dt),
      ));
    Object.assign(out.telemetry, sharedTelemetry, {
      alignmentYawRate: 0,
      desiredYawRate: finite(input.turn) * hullMaxYawRate,
    });
    return out;
  }

  const trimLimit = hullMaxYawRate * ORBIT_ASSIST_TUNING_V1.maxHeadingCorrectionRateFraction;
  const restLength = sharedTelemetry.restLength;
  const sameLength = maintaining && Math.abs(restLength - held.restLength) < 1e-3;
  const settledSwing = Math.abs(radialSpeed) <= Math.max(2, radius * 0.02);
  const hold = canHold && !intentFromCommit ? {
    targetId: options.tether.targetId,
    attachmentId: options.tether.attachmentId,
    fromAim,
    forward: maintaining ? held.forward : forward,
    restLength,
    radius: sameLength ? held.radius : settledSwing && linePhase !== 'capture' ? radius : null,
    radiusSettleS: sameLength ? held.radiusSettleS : 0,
    rate: sameLength ? held.rate : tracked * Math.min(swingRate,
      hullMaxYawRate * ORBIT_SWING_TRACK_MARGIN, ORBIT_LINE_YAW_LOCK.absoluteYawCap * ORBIT_SWING_TRACK_MARGIN),
    yawTrim: sameLength ? held.yawTrim : 0,
    radialTrim: sameLength ? held.radialTrim : 0,
    speedTrim: sameLength ? held.speedTrim : 0,
  } : null;
  let acceleration = null;
  if (hold) {
    // Carry the chosen rate through the rope's first catch. Radial damping lets the
    // spring settle at that rate before recording a radius, so the assist does not
    // ask the thrusters to sustain a temporary peak in rope stretch.
    if (hold.radius == null) {
      hold.radiusSettleS = settledSwing ? hold.radiusSettleS + dt : 0;
      if (hold.radiusSettleS >= ORBIT_ASSIST_ENGAGE_V1.heldTurnDwellS) hold.radius = radius;
    }
    const radiusError = hold.radius == null ? 0 : hold.radius - radius;
    const speedError = Math.abs(hold.rate) * radius - tangentialSpeed;
    hold.yawTrim = clamp(hold.yawTrim + headingError * dt * 0.7 * strengthScale, -trimLimit, trimLimit);
    hold.radialTrim = clamp(hold.radialTrim + radiusError * dt * 0.7, -25, 25);
    hold.speedTrim = clamp(hold.speedTrim + speedError * dt * 1.2, -25, 25);
    const radialAccel = radiusError * 2 - radialSpeed * 2.8 + hold.radialTrim;
    const tangentAccel = speedError * 3 + Math.abs(hold.rate) * radialSpeed + hold.speedTrim;
    acceleration = {
      x: rHatX * radialAccel + tangentX * tangentAccel,
      z: rHatZ * radialAccel + tangentZ * tangentAccel,
    };
  }
  const alignmentYawRate = clamp(headingError
    / (ORBIT_ASSIST_TUNING_V1.tangentAlignTimeS / strengthScale) + (hold?.yawTrim ?? 0), -trimLimit, trimLimit);
  // Use the captured rate as the base yaw command. During a speed disturbance, add only a
  // bounded correction for the difference in tangent motion so angular and translational
  // recovery do not pull the nose away from the line.
  const rateError = hold ? clamp((orbitalYawRate - hold.rate) * 0.5, -trimLimit * 0.5, trimLimit * 0.5) : 0;
  const rawDesiredYawRate = (hold?.rate ?? orbitalYawRate) + alignmentYawRate + rateError;
  const desiredYawRate = clamp(rawDesiredYawRate, -maxYawRate, maxYawRate);
  const turn = desiredYawRate / maxYawRate;
  const anchorMass = positive(anchor.mass, positive(anchor.physicsBody && anchor.physicsBody.mass, 0));
  const hostMass = positive(host.mass, 1);
  const armShare = anchorMass > 0 ? anchorMass / (anchorMass + hostMass) : 1;

  return {
    active: true,
    input: { ...input, turn, ...(acceleration && { orbitAcceleration: acceleration }) },
    telemetry: {
      ...sharedTelemetry,
      intentSource: intentFromCommit ? 'swing-drive' : 'flight',
      alignmentYawRate,
      ...(hold && { targetAngularRate: hold.rate, rateError }),
      ...(hold?.radius != null && { targetRadius: hold.radius }),
      desiredYawRate,
      turnIntent: turn,
      saturated: desiredYawRate !== rawDesiredYawRate,
      yawCeiling: lineLoaded ? Math.min(hullMaxYawRate, ORBIT_LINE_YAW_LOCK.absoluteYawCap) : null,
      armShare,
      engage: {
        chordT,
        graceT: swingAlive ? ORBIT_ASSIST_ENGAGE_V1.graceS : Math.max(0, memory.graceT - dt),
        direction: tracked,
        aim: aimAngle != null ? aimAngle : memory.aim,
        counterT,
        escapeT: 0,
        armingDirection,
        hold,
      },
      reason: lineLoaded ? 'engaged' : 'line-slack',
    },
  };
}

/**
 * Swing carry. On a loaded line the hull turns with the swing: the orbital yaw rate
 * (cross(radius, relative velocity) / radius^2) carries the unsteered nose, so the nose
 * keeps its bearing to the anchor and forward thrust stays tangent instead of rotating onto the
 * radius and diving the ship in. A manual turn takes ownership instead: adding the swing rate
 * to countersteering could turn the hull the opposite way to the held key on a fast line.
 */
function carrySwing(options, input, strength, dt, memory, inactive, aimAngle = null) {
  const decayed = decayedEngage(memory, dt, 0, { aim: aimAngle });
  if (Math.abs(finite(input.turn)) > ORBIT_ASSIST_TUNING_V1.minIntent
      || Math.abs(finite(options.flightIntent && options.flightIntent.lateral)) > ORBIT_ASSIST_TUNING_V1.minIntent) {
    return inactive('manual-override', decayed);
  }
  const phase = String((options.tether && options.tether.phase) || 'slack');
  if (!(phase === 'capture' || phase === 'loaded' || phase === 'overload')) {
    return inactive('line-slack', decayed);
  }
  const host = options.host;
  const anchor = options.anchor;
  const rx = finite(host.pos.x) - finite(anchor.pos.x);
  const rz = finite(host.pos.z) - finite(anchor.pos.z);
  const radius = Math.hypot(rx, rz);
  if (!(radius > 1e-6)) return inactive('degenerate-radius', decayed);
  const relVx = finite(host.vel.x) - finite(anchor.vel.x);
  const relVz = finite(host.vel.z) - finite(anchor.vel.z);
  const relSpeed = Math.hypot(relVx, relVz);
  const rHatX = rx / radius;
  const rHatZ = rz / radius;
  // A tow or a radial drift is not a swing: the unsteered hull keeps its heading rather than
  // being rotated by a line whose relative motion runs along the rope instead of around it.
  const tangentiality = relSpeed > 0.5 ? Math.abs(relVx * -rHatZ + relVz * rHatX) / relSpeed : 0;
  if (!(tangentiality > ORBIT_ASSIST_ENGAGE_V1.continuationTangentiality)) {
    return inactive('not-orbiting', decayed);
  }
  const orbitalYawRate = (rx * relVz - rz * relVx) / (radius * radius);
  const direction = Math.sign(orbitalYawRate) || 1;
  const tangentialSpeed = (relVx * -rz + relVz * rx) / radius * direction;
  const hullMaxYawRate = positive(options.profile && options.profile.maxYawRate, 1);
  const maxYawRate = hullMaxYawRate;
  const lentYawRate = null;
  const desiredYawRate = clamp(orbitalYawRate, -maxYawRate, maxYawRate);
  const anchorMass = positive(anchor.mass, positive(anchor.physicsBody && anchor.physicsBody.mass, 0));
  const hostMass = positive(host.mass, 1);
  return {
    active: true,
    input: { ...input, turn: desiredYawRate / maxYawRate },
    telemetry: {
      tuning: ORBIT_ASSIST_TUNING_V1.id,
      strength,
      direction,
      selectedDirection: direction,
      intentSource: 'swing-carry',
      carry: true,
      radius,
      radialSpeed: (relVx * rx + relVz * rz) / radius,
      tangentialSpeed,
      tangentiality,
      orbitalYawRate,
      maxYawRate,
      hullMaxYawRate,
      lentYawRate,
      desiredYawRate,
      turnIntent: desiredYawRate / maxYawRate,
      saturated: false,
      yawCeiling: Math.min(hullMaxYawRate, ORBIT_LINE_YAW_LOCK.absoluteYawCap),
      armShare: anchorMass > 0 ? anchorMass / (anchorMass + hostMass) : 1,
      engage: { ...decayed, direction },
      reason: 'swing-carry',
    },
  };
}

function decayedEngage(memory, dt, chordT = 0, extras = {}) {
  return {
    chordT,
    graceT: Math.max(0, memory.graceT - dt),
    direction: memory.direction,
    aim: extras.aim != null ? extras.aim : memory.aim,
    counterT: finite(extras.counterT, 0),
    escapeT: Math.max(0, finite(extras.escapeT, memory.escapeT) - dt),
  };
}

function normalizeEngageMemory(value) {
  const m = value && typeof value === 'object' ? value : {};
  return {
    chordT: Math.max(0, finite(m.chordT, 0)),
    armingDirection: m.armingDirection ?? null,
    hold: m.hold || null,
    graceT: Math.max(0, finite(m.graceT, 0)),
    direction: Math.sign(finite(m.direction, 0)),
    aim: Number.isFinite(m.aim) ? m.aim : null,
    counterT: Math.max(0, finite(m.counterT, 0)),
    escapeT: Math.max(0, finite(m.escapeT, 0)),
  };
}

function inactiveTelemetry(strength, reason, engage) {
  return {
    tuning: ORBIT_ASSIST_TUNING_V1.id,
    strength,
    direction: 0,
    saturated: false,
    reason,
    engage: engage || { chordT: 0, graceT: 0, direction: 0 },
  };
}

function normalizeStrength(value) {
  const key = String(value || 'standard').toLowerCase();
  return Object.prototype.hasOwnProperty.call(ORBIT_ASSIST_STRENGTH, key) ? key : 'standard';
}

function finiteBody(body) {
  return !!(body && body.pos && body.vel
    && Number.isFinite(Number(body.pos.x)) && Number.isFinite(Number(body.pos.z))
    && Number.isFinite(Number(body.vel.x)) && Number.isFinite(Number(body.vel.z)));
}

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function positive(value, fallback = 0) {
  const n = finite(value, fallback);
  return n > 0 ? n : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, finite(value)));
}

function wrapAngle(value) {
  let angle = finite(value) % (Math.PI * 2);
  if (angle <= -Math.PI) angle += Math.PI * 2;
  if (angle > Math.PI) angle -= Math.PI * 2;
  return angle;
}
