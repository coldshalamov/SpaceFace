// Speed on loan from boost.
//
// Shift lends speed above whatever the pilot already had: cruise, or a faster speed earned from a sling,
// a fall or a hit. The loan is capped at the hull's allowance, so Shift never ratchets, and only the loan
// goes back when Shift is up. A swing that starts while the loan is out keeps it: the Rope has the speed now.
// None of this is saved. A game loaded mid-boost works the loan out again from its speed.
const FADE_FLOOR = 0.25; // the last of the loan goes at this share of the allowance a second, so it ends

const loans = new WeakMap();

export function clearLentSpeed(ship) {
  if (ship) loans.delete(ship);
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

/**
 * Once a flight step, before any push or thrust. Returns { earned, fade }: `earned` is the ship's speed
 * without the loan, which is what boost builds on, and `fade` is the speed to take off along the path now.
 * While a kick lands it says what is the pilot's `own` (kick.js), and all the rest is lent: worked out from
 * the speed itself, so no rhythm of presses can leak any.
 * A ship first seen already boosting (`wasBoosting`) came out of a save with its loan out: everything it
 * has over cruise, up to the allowance.
 * `burnerOut`: Shift is held on past the end of a burner's burn. What the burner lent goes back; ordinary boost stays.
 */
export function stepLentSpeed(ship, { cruise, allowance, fadeS, boosting, wasBoosting, swinging, own = null, burnerOut = false, dt }) {
  let loan = loans.get(ship);
  if (!loan) loans.set(ship, loan = { lent: wasBoosting ? allowance : 0, gained: 0, held: 0, swinging });
  const { held } = loan, speed = held || Math.hypot(ship.vel.x, ship.vel.z);
  // A swing keeps the count while it lasts, or a boosted swing with the assist off would climb for ever.
  loan.lent = loan.swinging && !swinging ? 0 : clamp(loan.lent + loan.gained, 0, Math.max(0, speed - cruise));
  if (own !== null) loan.lent = Math.max(0, speed - Math.max(own, cruise));
  loan.gained = loan.held = 0;
  loan.swinging = swinging;
  let fade = 0;
  const back = boosting && burnerOut ? loan.lent - allowance : boosting ? 0 : loan.lent;
  if (!held && !swinging && own === null && back > 0) {
    fade = Math.min(back, (back / fadeS + allowance * FADE_FLOOR) * dt);
    loan.lent -= fade;
  }
  return { earned: speed - loan.lent - fade, fade };
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}
