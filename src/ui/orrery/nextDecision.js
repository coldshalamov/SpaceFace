// SFQ-B202 — one sentence for the next flight decision. Empty when the picture is quiet,
// so a healthy cluster does not grow a caption. Danger tier: each line is short enough for one
// row under the instruments (a second row clips off the bottom of a 720-high screen). Reads a cluster model; writes nothing.

const HULL_BREAK = 'Hull critical — disengage';
// An arena has nowhere to disengage to: say the state, not an order that cannot be followed.
const HULL_BREAK_SWARM = 'Hull critical';
const SHIELD_DOWN = 'Shield down — protect the hull';
const ORDNANCE_EMPTY = 'Out of ordnance — restock';

export const NEXT_DECISION_CLASS = 'orr-cluster__next';

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * @param {object} model cluster update payload (hull, shield, ordnance, speed)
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
  // No gun-hot line: player heat is deleted (Wave B), so there is no hot gun to ease off.
  const ordnance = model.ordnance && typeof model.ordnance === 'object' ? model.ordnance : null;
  if (ordnance) {
    // Empty command sockets mean there is nothing deployed to command. Only
    // actual stocked tools can need rearming; one dry tool does not empty the bay.
    let dry = false;
    for (const id in ordnance) {
      if (!Object.hasOwn(ordnance, id)) continue;
      const entry = ordnance[id];
      if (entry?.consumable !== true) continue;
      if (entry.state !== 'empty') return '';
      dry = true;
    }
    if (dry) return ORDNANCE_EMPTY;
  }
  // Boost, travel burn and earned momentum intentionally exceed the reference
  // mark. Speed alone is not a hazard and must never tell the pilot to brake.
  return '';
}
