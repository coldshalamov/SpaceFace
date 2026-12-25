// Only a native insertion or promotion can vouch for a rock life. The presentation mirror
// may also display a worker-supplied life, which never authorizes a native interaction.
const nativeFieldLives = new WeakMap();
const promotedFieldRocks = new WeakMap();

export function isPromotedFieldRock(entity) {
  return promotedFieldRocks.has(entity);
}

export function promotedFieldRockSourceLife(entity) {
  return promotedFieldRocks.get(entity) ?? 0;
}

export function nativeFieldRockLife(row) {
  return nativeFieldLives.get(row) ?? 0;
}

export function fieldRockPresentationLife(row) {
  return nativeFieldLives.get(row) ?? row?.fieldRockLife ?? 0;
}

export function recordNativeFieldLife(row, life) {
  nativeFieldLives.set(row, life);
}

export function recordFieldPromotion(entity, row) {
  promotedFieldRocks.set(entity, nativeFieldRockLife(row));
}
