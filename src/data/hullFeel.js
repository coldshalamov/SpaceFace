// How each hull feels in the pilot's hands. One card per hull, and the only place for these numbers.
//
// Player hulls only: an NPC flying the same frame keeps the shared drive (src/data/ships.js), and enemy
// movement is measured from its own frozen rows (flightFeelEnvelopes.js). Upgrades multiply on top.
// The Hitch, Mule and Shiv have their own cards. Every other hull borrows OTHER_HULLS, which changes
// what boost can reach and how it fades, and nothing else.

export const HULL_FEEL = Object.freeze({
  // Heavy enough to mean it, quick enough to fight. Cruise 195, boost 390, stops in 1.1 s.
  ship_kestrel: card({
    cruise: 1,
    boostTop: 2, boostPush: 130, boostPushSteps: 8, boostFadeS: 0.7,
    helm: {
      translation: 1.705, strafe: 1.22, yawAccel: 1.18, yawBrake: 1.42, yawRate: 1.08, lateralKill: 1.18,
      stopHorizon: 0.72, governor: 0.66, brakeHorizon: 0.70, neutralBrake: 1.12,
      yawRiseS: 0.125, turnLeadS: 0.026, noseStopS: 0.055,
      driveFirstShare: 0.45, driveSteps: 5, slipLeadRad: 0.35, brakeFinish: 0.45,
    },
  }),
  // A loaded truck: slow to build, wide to turn, long to stop. Cruise 169, boost 304.
  ship_mule: card({
    cruise: 0.80,
    boostTop: 1.8, boostPush: 120, boostPushSteps: 14, boostFadeS: 1.0,
    helm: {
      translation: 1.43, strafe: 0.70, yawAccel: 0.66, yawBrake: 0.98, yawRate: 0.74, lateralKill: 0.72,
      stopHorizon: 1.22, governor: 1.24, brakeHorizon: 1.16, neutralBrake: 0.86,
      yawRiseS: 0.215, turnLeadS: 0.016, noseStopS: 0.13,
      driveFirstShare: 0.40, driveSteps: 12, slipLeadRad: 0.47, brakeFinish: 0.45,
    },
  }),
  // A knife: answers at once and stops dead on its heading. Cruise 224, boost 403 with its own burner.
  ship_wasp: card({
    cruise: 0.92,
    boostTop: 1.8 / 1.4, boostPush: 110, boostPushSteps: 5, boostFadeS: 0.6,
    helm: {
      translation: 1.728, strafe: 1.68, yawAccel: 1.34, yawBrake: 1.58, yawRate: 1.16, lateralKill: 1.72,
      stopHorizon: 0.60, governor: 0.52, brakeHorizon: 0.58, neutralBrake: 1.18,
      yawRiseS: 0.068, turnLeadS: 0.022,
      driveFirstShare: 0.60, driveSteps: 2, slipLeadRad: 0.18, brakeFinish: 0.45,
    },
  }),
});

// These keep their cruise, helm and drive, and their own dash (src/data/ships.js) in one step.
const OTHER_HULLS = card({ cruise: 1, boostTop: 1.8, boostPush: null, boostPushSteps: 1, boostFadeS: 0.7, helm: null });

/** The card for a hull, or null for the saucer, which flies by its own field. */
export function hullFeelOf(hullId) {
  if (hullId === 'ship_saucer') return null;
  return HULL_FEEL[hullId] || OTHER_HULLS;
}

/*
 * cruise          share of the frame's drive speed a pilot cruises at
 * boostTop        boost ceiling over cruise, before a burner or an upgrade multiplies it
 * boostPush       WU/s the Shift press adds, delivered over boostPushSteps physics steps
 * boostFadeS      how fast speed on loan from boost goes back once Shift is up
 * helm            multipliers on the shared drive (flightFeelEnvelopes.js), plus:
 *   noseStopS        time to stop the nose from full turn; longer carries it past the key
 *   driveFirstShare  engine push on the first step of a held throttle, full after driveSteps
 *   slipLeadRad      how far the nose may lead the ship's path at cruise
 *   brakeFinish      share of the brake kept to the very end, so a stop ends instead of creeping
 */
function card(row) {
  if (row.helm) Object.freeze(row.helm);
  return Object.freeze(row);
}
