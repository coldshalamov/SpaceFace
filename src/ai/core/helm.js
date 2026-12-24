import { driveAuthorityUnavailable } from '../../core/flight/driveAuthority.js';
import { capitalBossOrder } from '../capitalBossOrders.js';
import { playerGripsFighter } from '../engagementAuthority.js';
import { isCounterplayOwned } from '../counterplay/ownership.js';
import { isTumbling } from '../../combat/tumbleStatus.js';

const TRANSFERRED = Object.freeze({ ok: false, reason: 'helm_transferred' });
const ROUTE = Object.freeze({ ok: true, helm: 'intent' });
const PACK = Object.freeze({ ok: true, helm: 'ai', owner: 'pack' });
const SQUAD = Object.freeze({ ok: true, helm: 'ai', owner: 'squad' });

// The job runtime steers its own dispatches, rescues and tows. Traffic can
// borrow a job hull only under its service or reaction lease.
function routeOwnerMatches(entity, state, jobs, producer, claimId) {
  const id = entity.data?.jobId;
  if (!id) return producer === 'traffic';
  const entry = state.npcJobs?.byId?.[id];
  if (entry?.entityId != null && entry.entityId !== entity.id) return false;
  const claim = jobs?.controlClaim ? jobs.controlClaim(id) : entry?.control;
  if (!claim) return producer === 'job' && claimId == null;
  if (claim.claimedEntityId != null && claim.claimedEntityId !== entity.id) return false;
  if (producer === 'traffic') return claim.holder?.startsWith('traffic:') === true;
  if (claimId != null) return claimId === claim.claimId;
  return claim.holder === 'crewResponse' || claim.holder === 'yardDispatch'
    || claim.holder === 'yardOncallReturn' || (entry?.towAssist && entry.towAssist.claimId === claim.claimId);
}

// Resolve the live occupant and its controller at submission time, including
// routes submitted before the first tactical update or just after Continue.
export function resolvePilotHelm(cast, entity, state, producer, jobs = cast?.jobs, claimId) {
  if (!entity || entity.alive === false) return { ok: false, reason: 'entity_unavailable' };
  const entities = state && state.entities;
  if (entities && typeof entities.get === 'function' && entities.get(entity.id) !== entity) {
    return { ok: false, reason: 'entity_unavailable' };
  }
  const fresh = cast?.world === state && state && cast.tick === state.tick;
  const row = fresh ? cast.rowFor(entity) : null;
  // One owner read per decision: nothing below receives the cast or the row
  // (the predicates take state/entity only), so the snapshot cannot drift
  // between branches. Row rebinding happens in cast bind(), before decisions.
  const rowOwner = row ? row.owner : undefined;
  // An itinerary is retained even when the drive is disabled. Flight applies drive
  // limits when it consumes the command. A route needs no tactical roster row.
  if (producer === 'job' || producer === 'traffic') {
    if (row && rowOwner !== 'traffic' && rowOwner !== 'job'
      || !row && entity.data?.ai?.coreOwned
      || playerGripsFighter(state, entity) || isCounterplayOwned(entity, state)
      || capitalBossOrder(state, entity.id)?.scoreOwnsAttacks) return TRANSFERRED;
    return routeOwnerMatches(entity, state, jobs, producer, claimId) ? ROUTE : TRANSFERRED;
  }
  const jobId = entity.data && entity.data.jobId;
  if (jobs && jobId) {
    const crew = cast.crew;
    const crewScoped = crew === undefined
      || (crew && (crew.jobId === jobId || crew.casualtyJobId === jobId));
    if (crewScoped && jobs.crewResponseOwnsFlight?.(entity)) {
      return { ok: false, reason: 'crew_response_owned' };
    }
    if (jobs.ceresTenderOwnsFlight?.(entity)) return { ok: false, reason: 'ceres_tender_owned' };
  }
  const gripped = producer === 'request' || !fresh || !row
    ? playerGripsFighter(state, entity)
    : rowOwner === 'grip';
  if (gripped || (producer !== 'request' && rowOwner === 'grip')) {
    return { ok: false, reason: 'helm_transferred' };
  }
  if (producer !== 'request' && rowOwner === 'dead') {
    return { ok: false, reason: 'entity_unavailable' };
  }
  const counterplay = isCounterplayOwned(entity, state);
  if (counterplay) {
    if (producer !== 'counterplay' && producer !== 'request' && producer !== 'fire') {
      return { ok: false, reason: 'helm_transferred' };
    }
  } else if (producer === 'counterplay') {
    return { ok: false, reason: 'helm_transferred' };
  } else if (producer === 'pack') {
    if (entity.data?.ai?.coreOwned !== true || (row && rowOwner !== 'pack')) {
      return { ok: false, reason: 'helm_transferred' };
    }
  } else if (producer === 'squad' && row && rowOwner !== 'squad') {
    return { ok: false, reason: 'helm_transferred' };
  } else if (producer === 'request' && rowOwner === 'pack'
    && entity.data?.ai?.coreOwned === true) {
    return { ok: false, reason: 'helm_transferred' };
  } else if (producer === 'fire' && row
    && rowOwner !== 'pack' && rowOwner !== 'squad' && rowOwner !== 'counterplay'
    && rowOwner !== 'traffic') {
    return { ok: false, reason: 'helm_transferred' };
  }
  const order = capitalBossOrder(state, entity.id);
  if (order?.scoreOwnsAttacks) {
    if (producer === 'fire') return { ok: false, reason: 'capital_score' };
    return { ok: true, helm: 'score', owner: rowOwner || producer, order };
  }
  if (order?.suppressStockFire && producer === 'fire') {
    return { ok: false, reason: 'capital_score' };
  }
  if (isTumbling(state, entity)) {
    if (producer === 'fire') {
      return { ok: false, reason: 'helm_unavailable', phase: 'tumbling' };
    }
    return { ok: true, helm: 'held', owner: rowOwner || producer, phase: 'tumbling' };
  }
  if (producer !== 'fire' && driveAuthorityUnavailable(entity, state)) {
    return { ok: false, reason: 'drive_unavailable', phase: 'drive_unavailable' };
  }
  const owner = counterplay ? 'counterplay' : rowOwner || producer;
  if (owner === 'pack') return PACK;
  if (owner === 'squad') return SQUAD;
  return { ok: true, helm: 'ai', owner };
}
