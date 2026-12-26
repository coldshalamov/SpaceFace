import { occupantLifeOf } from '../core/entity.js';
import { isDispatchedSecurityResponse, isLivePatrolPursuit } from './lawResponseReadModel.js';

// A current NPC chase can continue. Never replay the distress call, reserve
// budget, player warrants, job leases or cargo-witness choices that produced it.
export function capturePatrolPursuits(law) {
  const { state } = law;
  const rows = [];
  for (const incident of Object.values(state.lawSecurity.incidents)) {
    if (incident.status !== 'responding' || incident.playerLadder
      || (incident.rankFromVictim && incident.cause !== 'pursuit_intervention')
      || incident.victimAnchor || incident.spawnBudgetDeferred) continue;
    const offender = state.entities.get(incident.attackerId);
    if (!offender?.alive || offender.type !== 'ship' || offender.id === state.playerId) continue;
    const responders = [];
    for (const id of incident.responderIds) {
      const ship = state.entities.get(id);
      if (ship?.alive && isLivePatrolPursuit(state, ship, offender)
        && law._jobResponderBinding(ship, incident) === undefined) {
        responders.push({ id, generation: occupantLifeOf(ship) });
      }
    }
    if (!responders.length) continue;
    const { id, stationId, factionId, radius, cause, startedAt, lastDamageAt, dispatchedAt,
      attackerId, attackerGeneration, victimId, victimGeneration } = incident;
    rows.push({ id, stationId, factionId, radius, cause, startedAt, lastDamageAt, dispatchedAt,
      attackerId, attackerGeneration, victimId, victimGeneration, responders });
  }
  if (rows.length) return { tick: state.tick, nextIncidentTick: state.lawSecurity.nextIncidentTick, rows };
}

export function restorePatrolPursuits(state, payload, stationByPublicId, disengaged) {
  const saved = payload?.patrolPursuits;
  if (!saved || saved.tick !== state.tick || !Array.isArray(saved.rows)
    || !Array.isArray(payload.tacticalAIEntityBindings)) return;
  // Only the canonical restore bridge may translate a saved life to a new one.
  const bindings = new Map(payload.tacticalAIEntityBindings.map(b => [b.saveId, b]));
  const resolve = (id, generation) => {
    const receipt = bindings.get(id);
    if (!receipt || generation == null || receipt.savedGeneration !== generation) return null;
    const ship = state.entities.get(receipt.entityId);
    return ship?.alive && ship.type === 'ship' && receipt.generation != null
      && receipt.generation === occupantLifeOf(ship) ? ship : null;
  };
  for (const row of saved.rows) {
    if (!Array.isArray(row?.responders) || typeof row.id !== 'string' || !row.id
      || !Number.isFinite(row.radius) || row.radius <= 0
      || ![row.startedAt, row.lastDamageAt, row.dispatchedAt].every(t => Number.isFinite(t) && t >= 0 && t <= state.simTime)) continue;
    const attacker = resolve(row.attackerId, row.attackerGeneration);
    const intervention = row.cause === 'pursuit_intervention';
    const station = intervention ? null : stationByPublicId(state, row.stationId);
    const victim = intervention ? state.entities.get(state.playerId) : resolve(row.victimId, row.victimGeneration);
    const anchor = intervention ? victim : station;
    if (!attacker || attacker.id === state.playerId || !anchor?.alive
      || disengaged(row, attacker, anchor.pos, state.simTime)) continue;
    const key = `${intervention ? 'pursuit' : row.stationId}:${attacker.id}`;
    if (state.lawSecurity.incidents[key]) continue;
    const responderIds = [], responderGenerations = {};
    for (const ref of row.responders) {
      const patrol = resolve(ref?.id, ref?.generation);
      const ai = patrol?.data?.ai;
      if (!isDispatchedSecurityResponse(ai, { id: row.attackerId }) || ai.witnessRole !== 'chase'
        || ai.witnessIncidentId !== row.id || responderGenerations[patrol.id] != null) continue;
      responderIds.push(patrol.id);
      responderGenerations[patrol.id] = occupantLifeOf(patrol);
      ai.securityTargetId = attacker.id;
      if (ai.targetId === row.attackerId) ai.targetId = attacker.id;
      if (ai.activity?.targetId === row.attackerId) ai.activity.targetId = attacker.id;
      const combat = patrol.data.combat;
      if (combat?.targetId === row.attackerId) combat.targetId = attacker.id;
      if (combat?.lockTarget === row.attackerId) combat.lockTarget = attacker.id;
    }
    if (!responderIds.length) continue;
    state.lawSecurity.incidents[key] = {
      id: row.id, stationId: row.stationId, stationEntityId: station?.id, stationGeneration: occupantLifeOf(station),
      rankFromVictim: intervention, ringPos: { x: anchor.pos.x, z: anchor.pos.z }, radius: row.radius, factionId: row.factionId,
      cause: row.cause, status: 'responding', startedAt: row.startedAt, lastDamageAt: row.lastDamageAt,
      dispatchedAt: row.dispatchedAt, attackerId: attacker.id, attackerGeneration: occupantLifeOf(attacker),
      victimId: victim?.id ?? null, victimGeneration: occupantLifeOf(victim), responderIds, responderGenerations,
    };
    if (Number.isInteger(saved.nextIncidentTick) && saved.nextIncidentTick >= state.tick
      && saved.nextIncidentTick <= state.tick + 15) state.lawSecurity.nextIncidentTick = saved.nextIncidentTick;
  }
}
