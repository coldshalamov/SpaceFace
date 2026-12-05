// Read-only Mass Seed eligibility shared by the owner and interaction presentation.
export function isMassSeedTetherEligible(entity) {
  if (!entity || entity.type !== 'massSeed' || entity.alive === false) return false;
  const seedState = entity.data && entity.data.massSeedState;
  return !!(seedState && seedState.tetherEligible === true);
}
