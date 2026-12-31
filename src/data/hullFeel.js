// How each hull feels in the pilot's hands. One card per hull, and the only place for these numbers.
//
// Player hulls only: an NPC flying the same frame keeps the shared drive (src/data/ships.js), and enemy
// movement is measured from its own frozen rows (flightFeelEnvelopes.js). Upgrades multiply on top.
// Every hull is light, middle or heavy, and that sets how its engine and its boost build up. The Hitch, Mule
// and Shiv also have their own cruise and helm here. The other hulls keep the frame's cruise (src/data/ships.js)
// and their helm in flightFeelEnvelopes.js. The saucer has no card: its field answers at once and owes nothing.

const LIGHT = { driveFirstShare: 0.60, driveSteps: 2, boostPushSteps: 2, boostFadeS: 0.6, kicks: 3, grip: 1, sling: 300, keep: 2.5 };
const MIDDLE = { driveFirstShare: 0.45, driveSteps: 5, boostPushSteps: 3, boostFadeS: 0.7, kicks: 3, grip: 0.9, sling: 340, keep: 2.5 };
const HEAVY = { driveFirstShare: 0.40, driveSteps: 12, boostPushSteps: 5, boostFadeS: 1.0, kicks: 3, grip: 0.55, sling: 380, keep: 2.5 };
// A torch already spools up slower than any of these, so its throttle has no second build-up.
const HEAVY_TORCH = { ...HEAVY, driveFirstShare: 1, driveSteps: 1 };

export const HULL_FEEL = Object.freeze({
  // Heavy enough to mean it, quick enough to fight. Cruise 195, boost 390, stops in 1.1 s.
  ship_kestrel: card(MIDDLE, {
    cruise: 1, boostTop: 2, boostPush: 195,
    lean: lean(28, 420, 14),
    helm: {
      translation: 1.705, strafe: 1.22, yawAccel: 1.18, yawBrake: 1.42, yawRate: 1.08, lateralKill: 1.18,
      stopHorizon: 0.72, governor: 0.66, brakeHorizon: 0.70, neutralBrake: 1.12,
      yawRiseS: 0.125, turnLeadS: 0.026, noseStopS: 0.055, slipLeadRad: 0.35, brakeFinish: 0.45,
    },
  }),
  // A loaded truck: slow to build, wide to turn, long to stop. Cruise 169, boost 304.
  ship_mule: card(HEAVY, {
    cruise: 0.80, boostTop: 1.8, boostPush: 135, kicks: 2, grip: 0.75,
    lean: lean(22, 225, 8),
    helm: {
      translation: 1.43, strafe: 0.70, yawAccel: 0.66, yawBrake: 0.98, yawRate: 0.74, lateralKill: 0.72,
      stopHorizon: 1.22, governor: 1.24, brakeHorizon: 1.16, neutralBrake: 0.86,
      yawRiseS: 0.215, turnLeadS: 0.016, noseStopS: 0.13, slipLeadRad: 0.47, brakeFinish: 0.45,
    },
  }),
  // A knife: answers at once and stops dead on its heading. Cruise 224, boost 403 with its own burner.
  ship_wasp: card(LIGHT, {
    cruise: 0.92, boostTop: 1.8 / 1.4, boostPush: 179,
    lean: lean(28, 725, 20),
    helm: {
      translation: 1.728, strafe: 1.68, yawAccel: 1.34, yawBrake: 1.58, yawRate: 1.16, lateralKill: 1.72,
      stopHorizon: 0.60, governor: 0.52, brakeHorizon: 0.58, neutralBrake: 1.18,
      yawRiseS: 0.068, turnLeadS: 0.022, slipLeadRad: 0.18, brakeFinish: 0.45,
    },
  }),
  // Each of these leans against 1.28 times the side pull of its own corner at cruise, the ratio the three
  // above settle at.
  ship_hornet: card(LIGHT, { cruise: 1, boostTop: 1.8, boostPush: 134, keep: 3, lean: lean(28, 530, 20) }),
  ship_pelican: card(MIDDLE, { cruise: 1, boostTop: 1.8, boostPush: 80, lean: lean(28, 215, 14) }),
  ship_drifter: card(MIDDLE, { cruise: 1, boostTop: 1.8, boostPush: 125, lean: lean(28, 230, 14) }),
  ship_bastion: card(HEAVY, { cruise: 1, boostTop: 1.8, boostPush: 105, lean: lean(22, 172, 8) }),
  ship_warden: card(HEAVY, { cruise: 1, boostTop: 1.8, boostPush: 90, kicks: 5, lean: lean(22, 150, 8) }), // a small tank: at 3 a press leaves too little to hold
  // The runway. A press is a shrug. Held, it builds for four and a half seconds and goes through a row of ships.
  ship_atlas: card(HEAVY, {
    cruise: 1, boostTop: 1.8, boostPush: 97, kicks: 4, lean: lean(22, 78, 8),
    runway: { rampS: 4.5, start: 1.2, top: 3.4, drain: 1.6, helm: 0.5, stiff: 0.8, burstPays: 0.05 },
  }),
  ship_hawser: card(HEAVY_TORCH, { cruise: 1, boostTop: 1.8, boostPush: 90, lean: lean(22, 193, 8) }),
  ship_colossus: card(HEAVY_TORCH, { cruise: 1, boostTop: 1.8, boostPush: 70, lean: lean(22, 78, 8) }),
  ship_leviathan: card(HEAVY_TORCH, { cruise: 1, boostTop: 1.8, boostPush: 50, lean: lean(22, 67, 8) }),
  // These two only push along the nose: a held turn spins them and pulls nothing sideways. The key has to
  // carry the lean, and the side pull is measured against their engines.
  ship_ranger: card(MIDDLE, { cruise: 1, boostTop: 1.8, boostPush: 115, lean: lean(28, 152, 14, 10) }),
  // The plate also fires as Shift comes up, so the loan starts back later and has to go quicker.
  ship_ironback: card(HEAVY, { cruise: 1, boostTop: 1.8, boostPush: 60, boostFadeS: 0.85, lean: lean(22, 70, 8, 10) }),
});
// A frame nobody has written a card for keeps its own drive and dash as they are.
const NO_CARD = card({ driveFirstShare: 1, driveSteps: 1, boostPushSteps: 1, boostFadeS: 0.7, kicks: 3, grip: 0.9, sling: 340, keep: 2.5 },
  { cruise: 1, boostTop: 1.8, boostPush: null, lean: HULL_FEEL.ship_kestrel.lean });

/** The card for a hull, or null for the saucer, which flies by its own field. */
export function hullFeelOf(hullId) {
  if (hullId === 'ship_saucer') return null;
  return HULL_FEEL[hullId] || NO_CARD;
}

/** Kicks in a full boost tank. None on the saucer, whose Shift is its field. */
export function kicksInTank(hullId) {
  return hullFeelOf(hullId)?.kicks ?? 0;
}

/*
 * cruise          share of the frame's drive speed a pilot cruises at
 * driveFirstShare engine push on the first step of a held throttle, full after driveSteps
 * boostTop        boost ceiling over cruise, before a burner or an upgrade multiplies it
 * boostPush       WU/s a Shift press adds (src/core/flight/kick.js), delivered over boostPushSteps physics steps. It is
 *                 a slap: few steps, and never spread out to look smooth
 * grip            share of the speed the ship already has that a kick turns to the way the keys point
 * kicks           kicks in a full tank
 * sling           WU/s the ship and the load share, by weight, for Shift and F together at the end of a full swing
 * keep            times cruise: the most a let-go leaves him with for good
 * runway          a boost that builds (src/core/flight/runway.js), for a hull that is aimed and not dodged with:
 *   rampS            s of holding Shift from the first ceiling to the last
 *   start, top       those two ceilings, times cruise. boostTop is then only what the flight computer uses
 *   drain            times the hull's own drain
 *   helm             share of full turn rate its path answers with at cruise
 *   stiff            how much of that, and of a kick's turn, is gone at the top
 *   burstPays        share of the tank back for each ship its plow breaks
 * boostFadeS      how fast speed on loan from boost goes back once Shift is up
 * lean            how the hull rolls into what pushes it sideways (src/core/flight/hullLean.js):
 *   max, key         rad at full pull, and from the turn key with nothing pushing
 *   pull             side pull in WU/s2 that brings three quarters of max
 *   rate             rad/s, how fast it gets there
 * helm            multipliers on the shared drive (flightFeelEnvelopes.js), plus:
 *   noseStopS        time to stop the nose from full turn; longer carries it past the key
 *   slipLeadRad      how far the nose may lead the ship's path at cruise
 *   brakeFinish      share of the brake kept to the very end, so a stop ends instead of creeping
 */
function card(build, row) {
  if (row.helm) Object.freeze(row.helm);
  if (row.runway) Object.freeze(row.runway);
  return Object.freeze({ ...build, ...row });
}

function lean(maxDeg, pull, rate, keyDeg = 6) {
  return Object.freeze({ max: maxDeg * Math.PI / 180, key: keyDeg * Math.PI / 180, pull, rate });
}
