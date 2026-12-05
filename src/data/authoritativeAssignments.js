// Authoritative attack-assignment vocabulary shared by doctrine writes and scanner reads.
export const AUTHORITATIVE_ATTACK_RUN_KIND = 'attack_run';

const AUTHORITATIVE_ASSIGNMENT_PREFIXES = Object.freeze([
  'ambush_snare:', 'security_response:', 'wanted_warrant:', 'heist:pressure:', 'npc_grudge:',
  'onboarding_raid:', 'swarm_fortify:', 'swarm_hunt:',
]);

export function isAuthoritativeAssignmentReason(reason) {
  const text = String(reason || '');
  for (const prefix of AUTHORITATIVE_ASSIGNMENT_PREFIXES) if (text.startsWith(prefix)) return true;
  return false;
}

/** The named target of an authoritative ATTACK_RUN assignment, else null. */
export function authoritativeAssignmentTargetId(activity) {
  if (!activity || typeof activity !== 'object') return null;
  if (activity.kind !== AUTHORITATIVE_ATTACK_RUN_KIND || activity.targetId == null) return null;
  return isAuthoritativeAssignmentReason(activity.reason) ? activity.targetId : null;
}
