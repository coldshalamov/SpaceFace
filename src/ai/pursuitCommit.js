// A hostile that shadows a pilot who will not fight is ordered in close for a while, then flies
// its own way again. This is the only writer of that order. The held record is plain data on the
// hull's pursuit watch, so a save or a streamed-out hull keeps the way back.
import {
  ActivityKind, RulesOfEngagement, hasFleeOrder, isPirateDisengaged, setEntityDoctrine, stampRosterRevision,
} from './doctrine.js';

/** Long enough to cross the 1600 WU watch radius and make a few passes. */
export const GRAB_COMMIT_S = 45;
export const GRAB_RANGE_WU = 60;

const DOCTRINE = 'brawler_commit';
const REASON = 'pursuit_resolve:grabbing_range';

/** Named aces and authored bosses settle their own fights. */
export function isAuthoredDuel(entity) {
  const data = entity.data || {};
  return !!(data.ai?.namedAceId || data.encounterBoss || data.boss?.kind === 'sector');
}

/** An authored duel, or a capital, whose doctrine is its whole choreography. */
export function refusesGrabCommit(entity) {
  return isAuthoredDuel(entity) || String(entity.data?.ai?.combatDoctrineId || '').startsWith('capital_');
}

/** Something else has already told this hull to leave the pilot alone. */
export function isStandingDown(entity) {
  const ai = entity.data?.ai;
  return ai?.passive === true || hasFleeOrder(ai) || isPirateDisengaged(entity);
}

/** Orders the hull in close. Returns the record `releaseGrabCommit` needs, or null with no pilot AI. */
export function commitToGrabbingRange(entity, targetId, tick, now) {
  const ai = entity.data?.ai;
  if (!ai) return null;
  const { combatDoctrineId = null, factionPresenceDoctrine = null, activity = null, roe = null } = ai;
  setEntityDoctrine(entity, {
    activity: {
      kind: ActivityKind.ATTACK_RUN, reason: REASON, targetId,
      anchor: entity.pos, preferredRange: GRAB_RANGE_WU, startedTick: tick,
    },
    roe: RulesOfEngagement.WEAPONS_FREE,
    combatDoctrineId: DOCTRINE,
    ...(factionPresenceDoctrine ? {
      factionBehavior: {
        ...factionPresenceDoctrine,
        preferredRange: GRAB_RANGE_WU, pursuitCommitment: 1, combatDoctrineId: DOCTRINE,
      },
    } : {}),
  });
  return { until: now + GRAB_COMMIT_S, combatDoctrineId, factionPresenceDoctrine, activity, roe };
}

/** Gives the hull its own orders back. Anything another owner has rewritten since stays theirs. */
export function releaseGrabCommit(entity, held) {
  const ai = entity.data?.ai;
  if (!ai) return;
  const restore = (field) => {
    if (held[field] == null) delete ai[field];
    else ai[field] = held[field];
  };
  if (ai.activity?.reason === REASON) { restore('activity'); restore('roe'); }
  if (ai.combatDoctrineId === DOCTRINE) restore('combatDoctrineId');
  if (ai.factionPresenceDoctrine?.combatDoctrineId === DOCTRINE) restore('factionPresenceDoctrine');
  stampRosterRevision(entity);
}
