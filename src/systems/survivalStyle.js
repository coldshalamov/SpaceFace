// Survival kill-cause classification.
//
// One job: name the style family a kill belongs to, from the receipt the combat owner
// already stamped. The multiplier board that used to consume this (variety raises,
// repeats decay, force-table physics pay) had no live caller and is deleted.

import { isThrownMassTag, killCauseFamily, killCauseFromPayload } from '../combat/killCausality.js';

export const PULSE_WEAPON_ID = 'wpn_pulse_laser_s';
export const SHOVE_WEAPON_ID = 'wpn_concussion_cannon_m';

const STYLE_CAUSES = new Set(['explosive', 'terrain', 'collision', 'direct']);

function normalizeCause(cause) {
  if (STYLE_CAUSES.has(cause)) return cause;
  return killCauseFamily(cause);
}

export function styleCauseFromKill(payload) {
  if (payload && typeof payload.styleCause === 'string') return normalizeCause(payload.styleCause);
  if (payload && typeof payload.cause === 'string' && STYLE_CAUSES.has(payload.cause)) {
    return payload.cause;
  }
  if (payload && isThrownMassTag(payload.cause)) return 'collision';
  return killCauseFamily(killCauseFromPayload(payload));
}
