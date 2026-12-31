// Speed on loan from boost.
//
// Shift lends speed above whatever the pilot already had: cruise, or a faster speed earned from a sling,
// a fall or a hit. The loan is capped at the hull's allowance, so Shift never ratchets, and only the loan
// goes back when Shift is up. A real swing turns it into the pilot's own: none for a touch, all of it from half
// a lap on, up to `keep`. The save carries only how much is out, or a load would forgive it.
import { swingShare } from './kick.js';

const FADE_FLOOR = 0.25; // the last of the loan goes at this share of the allowance a second, so it ends

const loans = new WeakMap();

export function clearLentSpeed(ship) {
  if (ship) loans.delete(ship);
}

/** What this ship still owes, for the save. */
export function lentSpeedOf(ship) {
  return loans.get(ship)?.lent || 0;
}

/** A load puts the loan back as it was. */
export function oweSpeed(ship, lent) {
  if (lent > 0) loans.set(ship, { lent, gained: 0, held: 0, swinging: false, swung: false, brought: 0 });
}

/** What the engine or the push added along the path while boosting. It counts from the next step. */
export function lendSpeed(ship, gained) {
  const loan = loans.get(ship);
  if (loan) loan.gained += gained;
}

/** A hit has just taken speed that the next solve gives back, leaving the ship at `speed`: no loss to the loan. */
export function holdLentSpeed(ship, speed) {
  const loan = loans.get(ship);
  if (loan) loan.held = speed;
}

const _answer = { earned: 0, fade: 0 }; // read at once, so a step makes no garbage
/**
 * Once a flight step, before any push or thrust. Returns { earned, fade }: `earned` is the ship's speed
 * without the loan, which is what boost builds on, and `fade` is the speed to take off along the path now.
 * While a kick lands it says what is the pilot's `own` (kick.js), and all the rest is lent: worked out from
 * the speed itself, so no rhythm of presses can leak any.
 * A ship first seen already boosting (`wasBoosting`) came out of an older save with its loan out: everything
 * it has over cruise, up to the allowance. `arc`: radians the swing that has just ended went round.
 * `keep`: the most a let-go leaves him with for good. `roped`: he holds a rope, swinging on it or not.
 * `burnerOut`: Shift is held on past the end of a burner's burn. What the burner lent goes back; ordinary boost stays.
 */
export function stepLentSpeed(ship, { cruise, allowance, fadeS, boosting, wasBoosting, swinging, roped = false, arc = 0, own = null, keep = Infinity, burnerOut = false, dt }) {
  let loan = loans.get(ship);
  if (!loan) loans.set(ship, loan = { lent: wasBoosting ? allowance : 0, gained: 0, held: 0, swinging, swung: false, brought: 0 });
  const { held } = loan, speed = held || Math.hypot(ship.vel.x, ship.vel.z);
  // A swing keeps the count while it lasts, or a boosted swing with the assist off would climb for ever.
  loan.lent = clamp(loan.lent + loan.gained, 0, Math.max(0, speed - cruise));
  if (loan.swinging && !swinging) {
    loan.lent -= Math.min(loan.lent * swingShare(arc), Math.max(0, keep - (speed - loan.lent)));
  }
  if (!roped) {
    // Round a load that is flying too, a swing goes past that by itself. He keeps that much, or what he came with.
    if (loan.swung) loan.lent = Math.max(loan.lent, speed - Math.max(keep, loan.brought));
    loan.brought = speed - loan.lent;
  }
  loan.swung = roped && (loan.swung || swinging);
  if (own !== null) loan.lent = Math.max(0, speed - Math.max(own, cruise));
  loan.gained = loan.held = 0;
  loan.swinging = swinging;
  let fade = 0;
  const back = boosting && burnerOut ? loan.lent - allowance : boosting ? 0 : loan.lent;
  if (!held && !swinging && own === null && back > 0) {
    fade = Math.min(back, (back / fadeS + allowance * FADE_FLOOR) * dt);
    loan.lent -= fade;
  }
  _answer.earned = speed - loan.lent - fade;
  _answer.fade = fade;
  return _answer;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}
