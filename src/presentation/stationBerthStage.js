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

export function stationArrivalDestination(state, stationId) {
  if (!firstDockHandoffVisible(state, stationId)) return 'concourse';
  // Only the very first dock opens the board for the stranger. A later dock (the one where the three
  // offers are posted) lands on the Concourse: its strip and the Jobs door's count point the way.
  if (state.onboarding?.beatDoneAt?.dock != null) return 'concourse';
  const jobs = state.missions?.active;
  return Array.isArray(jobs) && jobs.some(activeDeskJob) ? 'concourse' : 'contracts';
}

// The Concourse has a clear window onto the bay. Work doors use the station plate.
export function stationBerthStage(stationId, destination = 'concourse') {
  return destination === 'concourse' && stationId !== 'station_helios' ? BERTH_STAGE : null;
}
