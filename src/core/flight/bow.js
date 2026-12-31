import { BOW_SPEED } from '../battle/battleLayout.js';

// The ship sheet describes the fit. Temporary Swarm Plating is applied only in flight.
export const BOW = Object.freeze({
  armS: 0, minClosing: BOW_SPEED, centreShare: 0.15, cheekDeg: 20, peelDeg: 48, maxMassRatio: 1,
  throwMult: 1.11, speedCost: 0.18, recoil: 0, halfWidth: 0.84,
});

/** At this closing speed, what the pilot's armed bow meets, and what his sent bodies meet, takes the whole blow and is his. */
export const BLOW_CLOSING = 120;

export function bowForFit(derived) {
  return derived?.signature?.blade || (derived?.hullBurstKind ? null : BOW);
}
