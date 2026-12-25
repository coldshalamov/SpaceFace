// Both the rock recipe and beam targeting need the Maw's lineage before mission startup.
export const MAW_WORKSITE_VERSION = 1;
export const MAW_OWNER = 'missionMawWorksite';
export const MAW_TAG = 'campaign47a:b3:maw';

export function isMawWorksiteBody(e) {
  // Fragments keep their lineage but cannot count as an intact objective.
  const data = e?.type === 'asteroid' ? e.data : null;
  return data?.persistenceOwner === MAW_OWNER
    && data.mawWorksiteVersion === MAW_WORKSITE_VERSION && data.mawSlot === 0
    && data.missionStoryTag === MAW_TAG && typeof data.mawMissionId === 'string'
    && data.mawMissionId.length > 0 && data.furnaceMaw === true;
}
export function isIntactMawWorksiteBody(e) {
  return isMawWorksiteBody(e) && e.data.materialFragment !== true;
}
