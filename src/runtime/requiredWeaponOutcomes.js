const exactGeneration = (value) => Number.isSafeInteger(value) && value > 0;
const finitePoint = (value) => Number.isFinite(value?.x) && Number.isFinite(value?.z);

export function isRequiredWeaponOutcome(kind, receipt, playerId) {
  if (playerId == null || receipt?.ownerId !== playerId || !exactGeneration(receipt.ownerGeneration)
      || !Number.isSafeInteger(receipt.tick) || receipt.tick < 0
      || typeof receipt.weaponId !== 'string' || !receipt.weaponId) return false;
  const beam = receipt.continuous === true && typeof receipt.beamKey === 'string' && receipt.beamKey.length > 0;
  if (kind === 'combat:beamStop') return beam && receipt.phase === 'end';
  if (kind !== 'combat:fire' || !finitePoint(receipt.origin) || !Number.isFinite(receipt.dir)) return false;
  if (receipt.continuous === true) return beam && receipt.phase === 'begin' && finitePoint(receipt.to);
  return receipt.deploy !== true || (receipt.deployId != null && exactGeneration(receipt.deployGeneration));
}

// Fire envelopes can be reused during the next emission. Own the world-space
// geometry too, preserving the source alias that existing beam listeners use.
export function snapshotWeaponOutcome(receipt) {
  const copy = { ...receipt };
  if (receipt.origin) copy.origin = { ...receipt.origin };
  if (receipt.from) copy.from = receipt.from === receipt.origin ? copy.origin : { ...receipt.from };
  if (receipt.to) copy.to = { ...receipt.to };
  return copy;
}

export function weaponOwnerForLife(state, ownerId, generation) {
  const structural = state?.entities?.get?.(ownerId);
  if (!exactGeneration(generation)) return structural;
  const actors = state?.render?.combatActors;
  const actor = actors?.active && actors.entities.get(ownerId);
  if (actor && actor.occupantGeneration === generation && actors.owns?.(actor.id, generation)) return actor;
  return structural?.alive !== false && structural?.occupantGeneration === generation
    ? structural : null;
}

export function weaponReceiptOwner(state, receipt) {
  return weaponOwnerForLife(state, receipt.ownerId, receipt.ownerGeneration);
}
