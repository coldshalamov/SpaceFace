// The one reader of "what job does the player have": live (status active or unset) contracts in
// state.missions.active, and the one pinned in state.ui.trackedMissionId. The pause brief, the station
// Jobs door, the Getting Started strip and the departure readout all read these, so an installed 47-A
// counts as the player's job everywhere. View-only: reads state, writes nothing.

export function missionKey(m) {
  return m && (m.id != null ? m.id : m.missionId);
}

/** Live jobs: installed at start (47-A) or taken from a desk, the same to every surface. */
export function activeJobs(state) {
  const list = state && state.missions && Array.isArray(state.missions.active) ? state.missions.active : [];
  return list.filter((m) => m && (m.status == null || m.status === 'active'));
}

/** The pinned job, or null. */
export function trackedJob(state) {
  const id = state && state.ui && state.ui.trackedMissionId;
  if (!id) return null;
  return activeJobs(state).find((m) => missionKey(m) === id) || null;
}

/**
 * The one job a surface may point at when nothing is pinned: the tracked job, else the first
 * live job, else null. The mission log's empty state and the next-action derivation both read
 * this, so an untracked installed job (47-A on a fresh save) still names the next step.
 */
export function nextJob(state) {
  const jobs = activeJobs(state);
  const pinned = state?.ui?.trackedMissionId;
  return (pinned != null && jobs.find(m => missionKey(m) === pinned)) || jobs[0] || null;
}
