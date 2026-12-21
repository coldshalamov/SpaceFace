// v33 -> v34 (FND-LIFE-64): pirate outcomes persist across Continue. A v33 slot
// never wrote the pirate bags, so seed each one empty exactly as its owner seeds
// a fresh run — no squads, no crew memory, no rumour receipts to replay. Pure and
// re-runnable: only absent keys are seeded, present bags are never touched.
export function migrateV33ToV34(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (!Object.hasOwn(data, 'pirateParley')) data.pirateParley = { squads: {}, crews: {} };
  if (!Object.hasOwn(data, 'pirateDisengage')) data.pirateDisengage = { squads: {}, baselines: {} };
  if (!Object.hasOwn(data, 'pirateRumor')) {
    data.pirateRumor = {
      schemaVersion: 1,
      zones: {},
      lastRouteFeedbackPlanKey: null,
      counterIntelReceipts: [],
      counterIntelProfileZones: {},
    };
  }
}
