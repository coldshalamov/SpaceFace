// Before depth boxes, entity poses were planar. Foundry floor motion lives
// separately in the native physics section and is restored by its own owner.
export function migrateV35ToV36(data) {
  const entities = data?.entities;
  seedHeight(entities?.player);
  if (Array.isArray(entities?.persistent)) {
    for (const entity of entities.persistent) seedHeight(entity);
  }
}

function seedHeight(entity) {
  for (const vector of [entity?.pos, entity?.vel]) {
    if (vector && typeof vector === 'object' && !Object.hasOwn(vector, 'y')) vector.y = 0;
  }
}
