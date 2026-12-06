// The presentation loop reschedules its next frame after any thrown frame unless destroyed.

/** Presentation must always reschedule rAF after a thrown frame. */
export function mustRescheduleAfterFrame(flags = {}) {
  if (flags.destroyed === true) return false;
  return true;
}
