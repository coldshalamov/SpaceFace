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

/**
 * The tracked job that just stopped being tracked because it settled failed/expired, or null.
 * Evidence is live state only: the pin is stale (names a job no longer live) or cleared
 * (_clearMissionNav in systems/missions.js), and missions.receipts — newest first, written by
 * the mission owner — names that job's failed/expired settlement and its reason. A live pin, a
 * completed settlement, or no matching receipt derives nothing. Pure read; never writes a pin.
 */
export function settledUntrackedJob(state) {
  const pinned = state?.ui?.trackedMissionId;
  if (pinned != null && pinned !== '' && trackedJob(state)) return null;
  const receipts = state?.missions?.receipts;
  if (!Array.isArray(receipts) || !receipts.length) return null;
  const settled = (receipt) => receipt && (receipt.outcome === 'failed' || receipt.outcome === 'expired');
  // Stale pin: the receipt naming the pinned job is the why, wherever it sits in the ring.
  // Cleared pin: only the newest receipt counts — the settle that cleared the pin is the last one.
  const receipt = (pinned != null && pinned !== '')
    ? receipts.find((r) => settled(r) && String(r.missionId) === String(pinned)) || null
    : (settled(receipts[0]) ? receipts[0] : null);
  if (!receipt) return null;
  return {
    missionId: receipt.missionId != null ? String(receipt.missionId) : String(pinned),
    title: receipt.title != null && receipt.title !== '' ? String(receipt.title) : 'That contract',
    outcome: receipt.outcome,
    reason: receipt.reason != null ? String(receipt.reason) : null,
  };
}
