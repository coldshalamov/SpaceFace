// Save cards, the title screen and the live mission log share this small
// formatter. Keep it independent of the campaign, station and UI registries.
export const CONTRACT_47A_B0_TAG = 'campaign47a:b0:recovery';
export const INTERNAL_47A_TITLE = /Contract 47-A:\s*Mass Variance Sample/i;
export const SAMPLE_JOB_TITLE = 'Bring back the 47-A sample';

export function titleCaseWords(value) {
  return String(value || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function prettyType(type) {
  return type ? titleCaseWords(type) : 'Contract';
}

export function playerFacingContractTitle(mission) {
  const title = mission && (mission.title || mission.name);
  if (mission && (mission.storyTag === CONTRACT_47A_B0_TAG
    || mission.params?.contractId === '47-A' || INTERNAL_47A_TITLE.test(title || ''))) {
    return SAMPLE_JOB_TITLE;
  }
  return title || prettyType(mission?.type) || 'Contract';
}
