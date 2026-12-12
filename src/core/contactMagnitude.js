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
  const deltaV = Number.isFinite(context.feelDeltaV) && context.feelDeltaV > 0
    ? context.feelDeltaV : context.deltaV;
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
  const pre = Number.isFinite(context.feelDeltaV) ? context.feelDeltaV : context.preSolveClosingSpeed;
  const speed = Number.isFinite(pre) && pre > 0 ? pre
    : Number.isFinite(context.deltaV) && context.deltaV > 0 ? context.deltaV
    : Number.isFinite(context.playerDeltaV) && context.playerDeltaV > 0 ? context.playerDeltaV
    : Number.isFinite(dp) ? dp / 20 : 0;
  return magnitude(speed, context, context.mode || 'flight');
}
