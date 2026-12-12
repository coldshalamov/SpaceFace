// Borrow the sensor owner's ephemeral batch. It carries ship, tether,
// objective and hazard contacts together. No contact object may escape this
// pack step: the next squad batch overwrites those records in place.
const EPHEMERAL = Object.freeze({ ephemeral: true });
export const SENSOR_PERIOD = 6;
const THINKS_PER_TICK = 12;

export function sampleDoctrineRows(rows, ids, records, ctx, tick) {
  ids.length = 0;
  // Admission slots never depend on recycled entity IDs. Service carried
  // work before new requests in the same stable row order.
  for (const r of rows) {
    r.frame = null;
    if (r.pendingThink && ids.length < THINKS_PER_TICK) ids.push(r.id);
  }
  for (const r of rows) {
    const e = r.entity;
    const hurt = e.hull < r.hull || e.shield < r.shield;
    r.hull = e.hull;
    r.shield = e.shield;
    if (r.pendingThink || (!hurt && tick % SENSOR_PERIOD !== r.thinkSlot)) continue;
    r.pendingThink = true;
    if (ids.length < THINKS_PER_TICK) ids.push(r.id);
  }
  if (!ids.length) return;
  const frames = ctx.sensors.liveFramesFor(ids, tick, EPHEMERAL);
  for (const id of ids) {
    const r = records.get(id);
    r.pendingThink = false;
    r.frame = frames.get(id);
  }
}

// The same doctrine runtime and event publisher serve both the squad
// planner and these rows. Only steering moves to the shared flight motor.
export function stepDoctrineRow(rec, ctx, state, tick) {
  const fire = rec.fire;
  const target = ctx.sensors.disabledNonlethalTargetFor?.(rec.id);
  const doctrine = ctx.doctrines.update({
    tick, entityId: rec.id, doctrineId: rec.arch.doctrineId,
    perception: rec.frame, directive: fire.directive, disabledNonlethalTargetId: target && target.id,
  });
  const ai = rec.entity.data.ai;
  if (doctrine?.fallbackSpent) ai.woundedFallbackSpent = true;
  else if (doctrine?.fallbackRearmed) ai.woundedFallbackSpent = false;
  fire.combatDoctrine = doctrine;
  fire.action.actionId = doctrine?.allowedActionId ?? 'hold';
  const objective = fire.directive.objective;
  objective.targetId = doctrine?.targetId ?? null;
  objective.reason = doctrine ? `combat_doctrine:${doctrine.doctrineId}:${doctrine.phase}` : '';
  ctx.publishDoctrine(fire, rec.entity, state, tick);
  return doctrine;
}

export function cancelDoctrineRow(rec, ctx, state, tick) {
  ctx.doctrines.forget(rec.id);
  if (!rec.fire.combatDoctrine) return;
  rec.fire.combatDoctrine = null;
  rec.fire.directive.objective.targetId = null;
  ctx.publishDoctrine(rec.fire, rec.entity, state, tick);
}
