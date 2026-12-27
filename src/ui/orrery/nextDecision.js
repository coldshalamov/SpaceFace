// SFQ-B202 — one sentence for the next flight decision. Empty when the picture is quiet,
// so a healthy cluster does not grow a caption. Danger tier: each line is short enough for one
// row under the instruments (a second row clips off the bottom of a 720-high screen). Reads a cluster model; writes nothing.

const HULL_BREAK = 'Hull critical — disengage';
// An arena has nowhere to disengage to: say the state, not an order that cannot be followed.
const HULL_BREAK_SWARM = 'Hull critical';
const SHIELD_DOWN = 'Shield down — protect the hull';

export const NEXT_DECISION_CLASS = 'orr-cluster__next';

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * @param {object} model cluster update payload (hull, shield)
 * @param {{swarm?: boolean}} [opts] Swarm has no disengage destination
 * @returns {string} the next decision, or '' when nothing needs saying
 */
export function nextFlightDecision(model, opts = {}) {
  if (!model || typeof model !== 'object') return '';
  const hullMax = num(model.hullMax);
  const hull = num(model.hull);
  if (hullMax > 0 && hull / hullMax < 0.3) return opts.swarm ? HULL_BREAK_SWARM : HULL_BREAK;
  const shieldMax = num(model.shieldMax);
  const shield = num(model.shield);
  if (shieldMax > 0 && shield <= 0) return SHIELD_DOWN;
  // This danger line hides power captions. Leave depletion to the socket and its press response.
  return '';
}
