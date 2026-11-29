const revisions = new WeakMap();

// Visual state is derived from the live ship and stays outside gameplay and saves.
export function readPlayerVisualRevision(entity) {
  const stamp = revisions.get(entity);
  return stamp && stamp.generation === entity.occupantGeneration ? stamp.revision : 0;
}

export function markPlayerVisualRevision(entity) {
  if (entity?.isPlayer !== true) return;
  revisions.set(entity, { generation: entity.occupantGeneration, revision: readPlayerVisualRevision(entity) + 1 });
}
