// A new body gets a new life, even if its numeric ID is unchanged. Only a
// saved carrier and the restore owner's remap can join those two lives.
export function restoredTacticalBindings(state, data, entityIdRemap) {
  const saved = new Map();
  const { player, persistent, ceresWorkfleetRefs } = data.entities || {};
  if (player) saved.set(player.id, player.occupantGeneration);
  for (const row of persistent || []) if (row) saved.set(row.id, row.occupantGeneration);
  for (const row of ceresWorkfleetRefs || []) if (row) saved.set(row.saveEntityId, row.occupantGeneration);
  const confirmed = [];
  const bind = (saveId, generation) => {
    if ((typeof saveId !== 'number' && typeof saveId !== 'string')
      || generation == null || saved.get(saveId) !== generation) return;
    const id = entityIdRemap.get(String(saveId));
    const entity = id == null ? null : state.entities.get(id);
    if (!entity) return;
    saved.delete(saveId);
    confirmed.push({ saveId, savedGeneration: generation, entityId: id, generation: entity.occupantGeneration ?? null });
  };
  if (Array.isArray(data.tacticalAI?.bindings)) {
    for (const ref of data.tacticalAI.bindings) bind(ref?.id, ref?.generation);
  }
  // A patrol can arrive immediately before save, before its first AI turn.
  const pursuits = data.lawSecurity?.patrolPursuits?.rows;
  if (Array.isArray(pursuits)) for (const row of pursuits) {
    if (!Array.isArray(row?.responders)) continue;
    bind(row.attackerId, row.attackerGeneration);
    bind(row.victimId, row.victimGeneration);
    for (const ref of row.responders) bind(ref?.id, ref?.generation);
  }
  return confirmed;
}
