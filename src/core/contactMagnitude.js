// Body-side signal for sparks, audio and impact receipts. The physics hot path
// only needs a number. The visual adapter also classifies the same contact.
export const COLLISION_DELTA_V_FLOOR = 8;
export const COLLISION_DELTA_V_REF = 150;

function magnitude(speed, ctx, mode) {
  if (mode !== 'flight' || ctx.playerContact === true || ctx.state?.render?.photoMode?.active
    || !Number.isFinite(speed) || speed < COLLISION_DELTA_V_FLOOR) return 0;
  return 0.35 * Math.sqrt(Math.min(1, speed / COLLISION_DELTA_V_REF));
}

export function resolveCollisionFeel(impact, context = {}, out = null) {
  if (!impact || context.motionReduce || context.photoMode) return null;
  // One read per context field: the emit context is immutable for the synchronous
  // call, so the local carries the identical value the re-reads used to fetch.
  const feelDeltaV = context.feelDeltaV;
  const deltaV = Number.isFinite(feelDeltaV) && feelDeltaV > 0
    ? feelDeltaV : context.deltaV;
  const trauma = magnitude(deltaV, context, context.mode);
  if (!trauma) return null;
  const id = deltaV < 40 ? 'impact.scrape' : deltaV < 100 ? 'impact.knock' : 'impact.slam';
  if (!out) return Object.freeze({ id, deltaV, trauma });
  out.id = id;
  out.deltaV = deltaV;
  out.trauma = trauma;
  return out;
}

// Prefer the pre-solve speed. A solver clamp must never shrink a real slam.
export function traumaFromContact(dp, context = {}) {
  if (context.motionReduce === true || context.photoMode === true) return 0;
  // Same candidate chain, one read per field (the reused emit context does not
  // change between the synchronous reads in one call).
  const feelDeltaV = context.feelDeltaV;
  const pre = Number.isFinite(feelDeltaV) ? feelDeltaV : context.preSolveClosingSpeed;
  let speed;
  if (Number.isFinite(pre) && pre > 0) {
    speed = pre;
  } else {
    const deltaV = context.deltaV;
    if (Number.isFinite(deltaV) && deltaV > 0) {
      speed = deltaV;
    } else {
      const playerDeltaV = context.playerDeltaV;
      speed = Number.isFinite(playerDeltaV) && playerDeltaV > 0 ? playerDeltaV
        : Number.isFinite(dp) ? dp / 20 : 0;
    }
  }
  return magnitude(speed, context, context.mode || 'flight');
}
