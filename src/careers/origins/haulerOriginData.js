// Hauler origin-chain content (isolated M3 candidate).
// Pure data + copy. No Math.random, no wall clock, no shared registry writes.
// Taste: terse working-space freight voice (spec2/00 MASTER_TASTE §5).

export const HAULER_CAREER_ID = 'hauler';
export const HAULER_ORIGIN_ID = 'origin.hauler.v1';
export const HAULER_SCHEMA_VERSION = 2;

/**
 * The first freight decision with an actual operational consequence.
 *
 * Bonded Express pays more, but stakes collateral and runs on a short clock.
 * Open Manifest pays less in exchange for no bond and a forgiving window.
 * Both use the same physical cargo/destination so the choice cannot bypass play.
 */
export const HAULER_ROUTE_RISK_CHOICE_ORDER = Object.freeze([
  'bonded_express',
  'open_manifest',
]);

export const HAULER_ROUTE_RISK_CHOICES = Object.freeze({
  bonded_express: Object.freeze({
    id: 'bonded_express',
    label: 'Bonded Express',
    summary: '1,100 cr payout · 80 cr bond · 3 min',
    title: 'Fuel cells by express',
    rewardCr: 1100,
    collateralCr: 80,
    deadlineSlackS: 180,
    riskTier: 1,
    acceptLine: 'Six fuel cells to Ceres Refinery. Three minutes. Late costs you the bond.',
    mapLabel: '6 fuel cells to Ceres Refinery · bond at risk',
    teach: 'More pay. Miss the clock and I keep the bond.',
  }),
  open_manifest: Object.freeze({
    id: 'open_manifest',
    label: 'Open Manifest',
    summary: '920 cr payout · no bond · 5 min',
    title: 'Fuel cells on the slow run',
    rewardCr: 920,
    collateralCr: 0,
    deadlineSlackS: 300,
    riskTier: 0,
    acceptLine: 'Six fuel cells to Ceres Refinery. Five minutes. No bond on this one.',
    mapLabel: '6 fuel cells to Ceres Refinery · no bond',
    teach: 'Two extra minutes. Smaller cut.',
  }),
});

export const HAULER_DEFAULT_ROUTE_RISK_CHOICE_ID = 'bonded_express';

export function haulerChoicesForStep(stepId) {
  if (stepId !== 'route_risk') return [];
  return HAULER_ROUTE_RISK_CHOICE_ORDER.map((id) => HAULER_ROUTE_RISK_CHOICES[id]);
}

export function haulerChoiceForStep(stepId, choiceId) {
  if (stepId !== 'route_risk') return null;
  return HAULER_ROUTE_RISK_CHOICES[String(choiceId || '')] || null;
}

export function applyHaulerStepChoice(step, choiceId) {
  const choice = step && haulerChoiceForStep(step.id, choiceId);
  if (!choice) return step;
  return Object.freeze({
    ...step,
    title: choice.title,
    baseRewardCr: choice.rewardCr,
    collateralCr: choice.collateralCr,
    deadlineSlackS: choice.deadlineSlackS,
    riskTier: choice.riskTier,
    acceptLine: choice.acceptLine,
    mapLabel: choice.mapLabel,
    teach: choice.teach,
    choiceId: choice.id,
    choiceLabel: choice.label,
    choiceSummary: choice.summary,
  });
}

/** Non-binding: completing or declining never locks other origin careers. */
export const HAULER_EXCLUSIVITY = Object.freeze({
  exclusive: false,
  blocksOtherOrigins: false,
  allowsParallel: true,
  peerCareers: Object.freeze(['hunter', 'prospector']),
});

/** Reward is modest and career-flavored; does not dominate combat or mining paths. */
export const HAULER_COMPLETION_REWARD = Object.freeze({
  careerId: HAULER_CAREER_ID,
  credits: 800,
  reason: 'career:hauler:origin_complete',
  rep: Object.freeze([
    Object.freeze({ factionId: 'faction_mts', delta: 5, reason: 'hauler_origin_complete' }),
  ]),
  // Integration seam: ships/outfitting may surface this as a purchase hint — never auto-fit here.
  unlockHints: Object.freeze(['mod_cargo_hold_s', 'mod_engine_ion_m']),
  exclusivity: HAULER_EXCLUSIVITY,
});

export const HAULER_REOFFER_COOLDOWN_S = 45;
export const HAULER_FAIL_RETRY_COOLDOWN_S = 12;
export const HAULER_MAX_FAILURES_PER_STEP = 3;

/**
 * Three meaningful freight steps:
 * 1) Manifest truth — posted mid vs real bid/ask, short legal haul.
 * 2) Route risk — timer + collateral; loss is recoverable, not career-ending.
 * 3) Market spread — buy cheap at producer role, sell dear at consumer role.
 */
export const HAULER_STEPS = Object.freeze([
  Object.freeze({
    index: 0,
    id: 'manifest_truth',
    title: 'Supper for Coalition HQ',
    missionType: 'cargo_delivery',
    riskTier: 0,
    commodityId: 'cmdty_food',
    qty: 8,
    originStationId: 'station_helios',
    originSectorId: 'sector_helios_prime',
    destStationId: 'station_coalition',
    destSectorId: 'sector_helios_prime',
    baseRewardCr: 1120,
    collateralCr: 0,
    deadlineSlackS: 240,
    teach: 'Check what they’ll pay at the other end.',
    acceptLine: 'Eight loads of food to Coalition HQ. Four minutes. They’re already at the tables.',
    successLine: 'Eight in. We’re square.',
    failLine: 'Didn’t get the load. Clear your hold and try again.',
    recoveryLine: 'Same run. Less money this time.',
  }),
  Object.freeze({
    index: 1,
    id: 'route_risk',
    title: 'Fuel cells for Ceres',
    missionType: 'cargo_delivery',
    riskTier: 1,
    commodityId: 'cmdty_fuel_cells',
    qty: 6,
    originStationId: 'station_helios',
    originSectorId: 'sector_helios_prime',
    destStationId: 'station_ceres',
    destSectorId: 'sector_ceres_belt',
    baseRewardCr: 1100,
    collateralCr: 80,
    deadlineSlackS: 180,
    teach: 'Put money down and the clock matters.',
    acceptLine: 'Six fuel cells to Ceres Refinery. Mind the clock.',
    successLine: 'Cells in. Just in time.',
    failLine: 'Missed the run. There’ll be another.',
    recoveryLine: 'Same haul. Smaller cut.',
  }),
  Object.freeze({
    index: 2,
    id: 'market_spread',
    title: 'Iron for the refinery',
    missionType: 'bulk_trade',
    riskTier: 1,
    commodityId: 'cmdty_ore_iron',
    qty: 10,
    // Buy where mining produces (cheap), sell where refinery consumes (dear).
    originStationId: 'station_beltout',
    originSectorId: 'sector_ceres_belt',
    destStationId: 'station_ceres',
    destSectorId: 'sector_ceres_belt',
    baseRewardCr: 950,
    collateralCr: 0,
    deadlineSlackS: 360,
    teach: 'Count what you paid. Then count what you got.',
    acceptLine: 'Buy 10 iron at Belt Outpost. Sell at Ceres Refinery before the price turns.',
    successLine: 'You made money on iron. You’ll do.',
    failLine: 'No deal. Try again when they’ve got iron.',
    recoveryLine: 'Same two stops. Watch the prices.',
  }),
]);

/** Board-facing copy for the first-dock non-binding offer. */
export const HAULER_ORIGIN_OFFER_COPY = Object.freeze({
  title: 'Freight work',
  subtitle: 'Three runs',
  body: 'Food first. Fuel next. Then you trade on your own money.',
  acceptLabel: 'Take the run',
  declineLabel: 'Not now',
  toastOffer: 'I’ve got three runs. First one’s a short hop.',
  toastDecline: 'I’ll be here.',
  toastComplete: 'Three loads in. You’re on my list.',
});

/**
 * Per-failure reward decay (deterministic). Attempt 0 = full, then 0.85, 0.7 floor.
 * Keeps recovery meaningful without invalidating hunter/prospector payout bands.
 */
export function haulerRewardMultiplier(attempt) {
  const a = Math.max(0, Math.floor(Number(attempt) || 0));
  if (a <= 0) return 1;
  if (a === 1) return 0.85;
  return 0.7;
}

export function haulerCollateralMultiplier(attempt) {
  const a = Math.max(0, Math.floor(Number(attempt) || 0));
  if (a <= 0) return 1;
  if (a === 1) return 0.75;
  return 0.5;
}
