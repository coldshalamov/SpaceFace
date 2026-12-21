// v34 -> v35 (FND-LIFE-65): authored derelict-field salvage gains its durable
// remainder ledger. A v34 slot never wrote it, so seed the salvage section's
// `points` bag empty exactly as the salvage owner seeds a fresh run — no
// changed quantities and no settled/lost core claims to replay, so every
// authored point re-rolls its authored pool on the next sector entry, exactly
// as v34 play left it. Pure and re-runnable: only an absent key is seeded, a
// present bag is never touched.
export function migrateV34ToV35(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const salvage = data.salvage;
  if (salvage && typeof salvage === 'object' && !Array.isArray(salvage)
    && !Object.hasOwn(salvage, 'points')) {
    salvage.points = {};
  }
}
