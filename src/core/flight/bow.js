import { BOW_SPEED } from '../battle/battleLayout.js';

// The ship sheet describes the fit. Temporary Swarm Plating is applied only in flight.
export const BOW = Object.freeze({
  armS: 0, minClosing: BOW_SPEED, centreShare: 0.15, cheekDeg: 20, peelDeg: 48, maxMassRatio: 1,
  throwMult: 1.11, speedCost: 0.18, recoil: 0, halfWidth: 0.84,
});

/** A ship the bow does not throw. Hulls are soft, so the two would leave as one lump with the engine pushing both. */
export const GLANCE = Object.freeze({
  minClosing: 60, // a slower touch is a nudge
  back: 0.4,      // share of the closing speed they part with along the blow
  aside: 0.25,    // and across it, so he goes past
  slip: 60,       // WU/s: still pushing on it, he slides off it sideways this fast
  slipStep: 15,   // and no more of that than this in a step
});

/** At this closing speed, what the pilot's armed bow meets, and what his sent bodies meet, takes the whole blow and is his. */
export const BLOW_CLOSING = 120;

export function bowForFit(derived) {
  return derived?.signature?.blade || (derived?.hullBurstKind ? null : BOW);
}
