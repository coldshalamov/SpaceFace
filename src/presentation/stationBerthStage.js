const BERTH_STAGE = Object.freeze({ scene: 'berth' });

function activeJob(mission) {
  return mission && (mission.status == null || mission.status === 'active');
}

function activeDeskJob(mission) {
  // The opening story contract is already aboard when the Jobs desk teaches its first paid job.
  return activeJob(mission)
    && !(typeof mission.storyTag === 'string' && mission.storyTag.startsWith('campaign47a:'));
}

export function firstDockHandoffVisible(state, stationId) {
  if (!state || !stationId) return false;
  const ob = state.onboarding;
  const story = state.story;
  const storyIndex = Number(story?.beatIndex ?? story?.currentBeatIndex ?? story?.beat);
  const firstLoopOpen = ob?.active === true && ob.finished !== true;
  if (ob?.finished === true || ob?.beatDoneAt?.choice != null) return false;
  if (!firstLoopOpen && !(Number.isFinite(storyIndex) && storyIndex <= 1)) return false;
  const jobs = state.missions?.active;
  // The installed 47-A is not a job taken from the board: until a desk job is held the strip stays up,
  // so the dock where the three offers are posted still names Jobs as the next step.
  return ob?.beatDoneAt?.dock == null || !Array.isArray(jobs) || !jobs.some(activeDeskJob);
}

export function isChoiceDock(state, stationId) {
  const ob = state && state.onboarding;
  if (!ob || ob.active !== true || ob.finished === true || ob.beatDoneAt?.choice != null) return false;
  if (Array.isArray(ob.choiceOfferIds) && ob.choiceOfferIds.length > 0
    && (!ob.choiceStationId || ob.choiceStationId === stationId)) {
    return true;
  }
  const slots = stationId && state.missions?.boards?.[stationId]?.slots;
  if (Array.isArray(slots) && slots.some((o) => o && o.source === 'onboardingChoice')) return true;
  return ob.beatDoneAt?.dock != null && (!ob.choiceStationId || ob.choiceStationId === stationId);
}

export function stationArrivalDestination(state, stationId) {
  if (isChoiceDock(state, stationId)) return 'contracts';
  if (!firstDockHandoffVisible(state, stationId)) return 'concourse';
  const jobs = state.missions?.active;
  return Array.isArray(jobs) && jobs.some(activeDeskJob) ? 'concourse' : 'contracts';
}

// The Concourse has a clear window onto the bay. Work doors use the station plate.
export function stationBerthStage(stationId, destination = 'concourse') {
  return destination === 'concourse' && stationId !== 'station_helios' ? BERTH_STAGE : null;
}
