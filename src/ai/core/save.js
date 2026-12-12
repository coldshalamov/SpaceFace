import { packArchetypeFor } from '../../data/aiBehaviours.js';
import { SENSOR_PERIOD } from './worldView.js';

// Only decisions that outlive a turn belong here. Doctrine phases and their
// committed bearings live in combatDoctrine.byEntity. Sensors, diagrams of
// nearby bodies, and motor commands are rebuilt from the restored world.
export function captureFighterRows(brain, state, pending) {
  if (pending?.size) return [...pending.values()];
  const rows = [];
  if (!brain) return rows;
  for (const r of brain.records.values()) {
    const data = r.entity.data;
    const targetId = r.arch.useDoctrine ? r.fire.combatDoctrine?.targetId ?? null : state.playerId;
    const row = {
      entityId: r.id, occupantGeneration: r.generation,
      kind: data.lootTableId || data.enemyTypeId, doctrineId: r.arch.doctrineId,
      targetId, targetGeneration: targetId == null ? null
        : r.targetGeneration ?? state.entities.get(targetId)?.occupantGeneration,
      phase: r.phase, phaseTick: r.phaseTick, cycle: r.cycle,
      cooldownUntil: r.cooldownUntil, woundedFallbackUntil: r.woundedFallbackUntil,
    };
    if (r.arch.useDoctrine) row.thinkSlot = r.thinkSlot;
    else {
      row.strikeX = r.strikeX;
      row.strikeZ = r.strikeZ;
      row.closest = Number.isFinite(r.closest) ? r.closest : null;
      if (r.pass && (r.pass.slot >= 0 || r.pass.exitSide)) row.pass = { ...r.pass };
    }
    rows.push(row);
  }
  return rows;
}

// Bind both ends before translating numeric IDs. A recycled hull or switched
// target cannot give another pilot its turn, grudge or committed charge.
export function boundFighterRows(rows, bindings, invalid) {
  return rows.filter(row => {
    const actor = bindings.get(row?.entityId);
    const target = bindings.get(row?.targetId);
    if (actor && actor.savedGeneration === row.occupantGeneration
      && (row.targetId == null || target && target.savedGeneration === row.targetGeneration)) return true;
    if (row) invalid.add(row.entityId);
    return false;
  });
}

export function restoredFighterRows(rows, state, doctrines) {
  const pending = new Map();
  // V1 already serialized the doctrine owner. Reconstruct just its identity
  // here and let normal cast admission decide which pilots still need a row.
  if (rows == null) {
    rows = [];
    for (const [id, order] of doctrines) {
      const ship = state.entities.get(id);
      const kind = ship?.data?.lootTableId || ship?.data?.enemyTypeId;
      const arch = packArchetypeFor(kind);
      if (!arch?.useDoctrine || arch.doctrineId !== order.doctrineId) continue;
      rows.push({ entityId: id, kind, occupantGeneration: ship.occupantGeneration,
        doctrineId: order.doctrineId, targetId: order.targetId,
        targetGeneration: state.entities.get(order.targetId)?.occupantGeneration });
    }
  }
  for (const row of rows) {
    const arch = packArchetypeFor(row.kind);
    if (!arch || arch.doctrineId !== row.doctrineId) continue;
    if (row.phase != null && (!Number.isInteger(row.phase) || row.phase < 0 || row.phase > 3
      || !Number.isSafeInteger(row.phaseTick) || row.phaseTick < 0 || row.phaseTick > state.tick
      || !Number.isSafeInteger(row.cycle) || row.cycle < 0 || !Number.isSafeInteger(row.cooldownUntil)
      || !Number.isSafeInteger(row.woundedFallbackUntil))) continue;
    if (row.thinkSlot != null && (!Number.isInteger(row.thinkSlot)
      || row.thinkSlot < 0 || row.thinkSlot >= SENSOR_PERIOD)) continue;
    if (!arch.useDoctrine && (!Number.isFinite(row.strikeX) || !Number.isFinite(row.strikeZ)
      || row.closest != null && !Number.isFinite(row.closest))) continue;
    pending.set(row.entityId, row);
  }
  return pending;
}

export function resumeFighter(r, saved, state, doctrines) {
  const data = r.entity.data;
  if (!saved || saved.occupantGeneration !== r.generation || saved.kind !== (data.lootTableId || data.enemyTypeId)
    || saved.doctrineId !== r.arch.doctrineId) return;
  const target = saved.targetId == null ? null : state.entities.get(saved.targetId);
  if (saved.targetId != null && (!target?.alive || target.occupantGeneration !== saved.targetGeneration)) return;
  if (r.arch.useDoctrine) {
    if (saved.thinkSlot != null) r.thinkSlot = saved.thinkSlot;
    const order = doctrines.byEntity.get(r.id);
    if (order && order.targetId !== saved.targetId) return;
    // A fresh contact check must precede any resumed burst. Rebuild the
    // decision from the held doctrine, then resume its previous stagger.
    r.pendingThink = !!order;
  } else {
    r.strikeX = saved.strikeX;
    r.strikeZ = saved.strikeZ;
    r.closest = saved.closest ?? Infinity;
    // Pre-comb rows keep their committed strike. The next ingress
    // reserves a fresh slot through the ordinary ordered flight pass.
    const pass = saved.pass;
    if (r.pass && Number.isInteger(pass?.slot) && pass.slot >= -1 && pass.slot < 32
      && Number.isFinite(pass.axisX) && Math.abs(pass.axisX) <= 1
      && Number.isFinite(pass.axisZ) && Math.abs(pass.axisZ) <= 1
      && (pass.exitSide === -1 || pass.exitSide === 0 || pass.exitSide === 1)) {
      r.pass.slot = pass.slot;
      r.pass.axisX = pass.axisX;
      r.pass.axisZ = pass.axisZ;
      r.pass.exitSide = pass.exitSide;
    }
  }
  if (saved.phase != null) {
    r.phase = saved.phase;
    r.phaseTick = saved.phaseTick;
    r.cycle = saved.cycle;
    r.cooldownUntil = saved.cooldownUntil;
    r.woundedFallbackUntil = saved.woundedFallbackUntil;
  }
}
