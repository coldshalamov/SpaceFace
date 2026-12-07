// Test seam: a fake renderer, state or render object written with a literal of per-load fields is
// moved onto its LoadSession (the one home of those fields), so a unit test can still stage one
// literal. Keys are the field names the LoadSession groups use, written as `group.field`.
import { getLoadSession } from '../src/render/loadSession.js';

const FIELD = {
  _openingLoadingAdmission: ['opening', 'loadingAdmission'],
  _openingLoadingMeshesReady: ['opening', 'loadingMeshesReady'],
  _sessionRecookKeepGpu: [null, 'keepGpu'],
  _pendingPostOpeningSector: ['opening', 'pendingPostOpeningSector'],
  _firstPlayablePaintTask: ['paint', 'task'],
  _firstPlayablePaintScheduled: ['paint', 'scheduled'],
  _firstPlayablePaintScheduledAtMs: ['paint', 'scheduledAtMs'],
  _firstPlayablePaintRearms: ['paint', 'rearms'],
  _firstFlightDeferredHold: ['holds', 'firstFlightDeferred'],
  _arrivalRosterIds: ['roster', 'arrivalIds'],
  _arrivalRosterIter: ['roster', 'arrivalIter'],
  _openingEnvFrozen: ['picture', 'envFrozen'],
  _openingGraphPublicationGate: ['holds', 'graphPublicationGate'],
  _openingFirstPicturePrepared: ['picture', 'prepared'],
  _openingShadowAdmission: ['picture', 'shadowAdmission'],
  _openingPreSubmitRefusals: ['picture', 'preSubmitRefusals'],
  _openingFirstDrawDiagnosticsDeferred: ['picture', 'diagnosticsDeferred'],
  _deferNoncriticalMeshStreaming: ['holds', 'deferMeshStreaming'],
  _openingPreSubmitDrain: ['opening', 'preSubmitDrain'],
  _openingAdmissionWatch: ['opening', 'admissionWatch'],
  _openingPreparedLeaves: ['picture', 'preparedLeaves'],
  openingFirstPictureReady: ['picture', 'ready'],
  openingFirstPictureOwner: ['picture', 'owner'],
  openingLiveSectorReady: ['promises', 'openingLiveSector'],
  openingSubmissionPlan: ['picture', 'plan'],
  openingSubmissionReceipt: ['picture', 'receipt'],
  openingSubmissionReady: ['promises', 'openingSubmission'],
  openingSubmissionFirstDrawSubmittedAt: ['picture', 'firstDrawSubmittedAt'],
  openingSubmissionPreSubmitValidation: ['picture', 'preSubmitValidation'],
  openingSubmissionValidation: ['picture', 'validation'],
  openingFirstVisibleGpuCounts: ['picture', 'firstVisibleGpuCounts'],
  openingFirstDrawIdentityCensus: ['picture', 'firstDrawIdentity'],
  openingFirstDrawObservation: ['picture', 'firstDrawObservation'],
  openingAdmission: ['picture', 'admission'],
  openingAdmissionCohort: ['picture', 'admissionCohort'],
  firstPlayableContentHashes: ['picture', 'hashes'],
  firstPlayableContentHashesVerified: ['picture', 'hashesVerified'],
  firstPlayableGlobalProgramKeys: ['picture', 'globalProgramKeys'],
  firstPlayableOpeningProgramKeys: ['picture', 'openingProgramKeys'],
  firstPlayableResourceIdentitySets: ['picture', 'resourceIdentitySets'],
  firstFlightDeferredHoldUntil: ['holds', 'firstFlightDeferredUntil'],
  firstFlightResidencyHoldUntil: ['holds', 'firstFlightResidencyUntil'],
  liveSectorFirstFlightIds: ['roster', 'liveSectorFirstFlightIds'],
  exactPipelineWarmupReady: ['promises', 'exactPipelineWarmup'],
  postOpeningPipelinesReady: ['promises', 'postOpeningPipelines'],
  liveSceneCookReady: ['promises', 'liveSceneCook'],
  authoredGpuAdmissionReady: ['promises', 'authoredGpuAdmission'],
  openingGpuResidencyReady: ['promises', 'openingGpuResidency'],
  liveScenePresentReady: ['promises', 'liveScenePresent'],
};

/**
 * Move the per-load keys of `target` (a renderer facade, a state, or a render object) onto its
 * session and drop them from the literal. Returns `target`. Keys in the bridged set
 * (firstPlayableFrameAt, sectorShellAdmission, ...) stay on `target` as ordinary render keys.
 */
export function seedLoadSession(target) {
  const owners = [target];
  if (target && typeof target === 'object' && target.render && typeof target.render === 'object') owners.push(target.render);
  if (target && target.state && target.state.render) owners.push(target.state.render);
  const session = getLoadSession(target);
  for (const source of owners) {
    for (const key of Object.keys(source)) {
      const path = FIELD[key];
      if (!path) continue;
      const [group, field] = path;
      (group ? session[group] : session)[field] = source[key];
      delete source[key];
    }
  }
  return target;
}
