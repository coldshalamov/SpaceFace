// The saved-objective summary line the title Continue card and the Load list show.
// A zero-import leaf: the title must not pull the mission graph (missionRecap.js and the
// weighing worksite) just to say "Recover the 47-A sample".
export const INTERNAL_47A_TITLE = /Contract 47-A:\s*Mass Variance Sample/i;

/** Rewrite a saved summary line that still carries the filing title.
 *  New cards already store Recover/Deliver from playerFacingContractTitle; this is only
 *  the fallback for old cards. Pass the live mission (or true) when the sample is aboard
 *  so Load can say Deliver. */
export function playerFacingObjectiveSummary(text, mission = null) {
  const src = String(text || '');
  if (!src) return '';
  if (!INTERNAL_47A_TITLE.test(src)) return src;
  const recovered = mission === true
    || (mission && typeof mission === 'object' && mission.params && mission.params.sampleRecovered === true);
  return src.replace(INTERNAL_47A_TITLE, recovered ? 'Deliver the 47-A sample' : 'Recover the 47-A sample');
}
