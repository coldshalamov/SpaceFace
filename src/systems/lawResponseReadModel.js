import { occupantLifeOf } from '../core/entity.js';

// Incidents are keyed by station and offender. Orders carry the incident ID.
export function liveLawIncident(state, id) {
  const incidents = state?.lawSecurity?.incidents;
  if (id == null || !incidents) return null;
  for (const key in incidents) {
    if (!Object.hasOwn(incidents, key)) continue;
    const row = incidents[key];
    if (row?.id === id && (row.status === 'distress' || row.status === 'responding'
      || row.status === 'monitoring')) return row;
  }
  return null;
}

// Tactical orders also cover authored patrols outside station incidents.
export function isDispatchedSecurityResponse(ai, target) {
  return ai?.lawful === true && ai.engagementTrigger === 'security_response'
    && ai.securityTargetId != null && ai.securityTargetId === target?.id;
}

// A weapon crossing the NPC team boundary needs more than a tactical order.
// The chaser and offender must both be the original occupants at impact.
export function isLivePatrolPursuit(state, patrol, offender, sourceLife) {
  const ai = patrol.data?.ai;
  if (!isDispatchedSecurityResponse(ai, offender) || ai.witnessRole !== 'chase') return false;
  const incident = liveLawIncident(state, ai.witnessIncidentId);
  if (incident?.status !== 'responding' || incident.attackerId !== offender.id) return false;
  const patrolLife = occupantLifeOf(patrol);
  return patrolLife != null && (sourceLife === undefined || sourceLife === patrolLife)
    && incident.responderGenerations?.[patrol.id] === patrolLife
    && incident.responderIds.includes(patrol.id)
    && incident.attackerGeneration != null && incident.attackerGeneration === occupantLifeOf(offender);
}
