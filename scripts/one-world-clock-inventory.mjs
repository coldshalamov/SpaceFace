// Inventory for scripts/check-one-world-clock.mjs. Keep it SHORT and honest.
//
// ALLOW: a file may read a clock other than the WorldFrame, with the reason. `max` pins the count
//        where the file also holds world motion, so a new read there still fails the gate.
// DEBT:  world-space layers that still read the old clocks. Counts may only go down. Every entry
//        here is a layer that can still freeze with worker replies or drift from the hulls.
// EXCLUDED: loading, GPU admission, residency, shader and worker-picture plumbing; dev labs.
//        None of it animates the flight picture.

export const EXCLUDED = /(pipelineReadiness|openingGpuAdmission|graphicsLab|statusLab|^npu|shader|^package|residency|texture|^asset|pictureWorker|^worker\/|^worldFrame\.js$)/i;

const TELEMETRY = 'cost telemetry or a work budget, not animation';
const THROTTLE = 'retry or admission throttle, not animation';

export const ALLOW = {
  // --- camera, screen-space feel, UI: wall time by design ---
  'camera.js': {
    sim: 'camera smoothing and cinematic gates; the camera runs on wall time by design',
    wall: { max: 1, reason: 'the Foundry opening camera blend is camera work on wall time by design' },
  },
  'cameraDirector.js': { scale: 'camera direction reads the time-effects scale to frame slow motion' },
  'cameraWitness.js': { sim: 'camera diagnostics witness' },
  'feel.js': { sim: 'screen-space feel (shake, vignette, FOV punch, speed lines) is camera/UI', scale: 'screen-space feel owns the hit-stop scale' },
  'slowFrameOffer.js': { scale: 'UI offer logic; no motion' },
  'uiStage.js': { wall: 'admission milestone clock, not animation' },
  'veilSettle.js': { wall: 'loading-veil settle timing (UI), not world animation' },
  // --- the two large mixed files: wall reads are budgets/telemetry; other clocks are count-pinned ---
  'renderer.js': {
    wall: 'load, compile, residency and retry budgets plus telemetry; world motion in this file takes the WorldFrame',
    sim: { max: 33, reason: 'decode-runway, retry, first-flight release and shake-admission GATES, the glass-discovery drift-age pad (sim-stamped age vs sim time), the pack stamp, and the WorldFrame fallback; none integrates motion' },
    scale: { max: 1, reason: 'the single place the time-effects scale enters: the wall step fed to the fence' },
    rawdt: { max: 8, reason: 'the frame-entry bookkeeping that feeds the fence its wall step' },
  },
  'vfx.js': { wall: 'opening warm-up budget clock, not animation' },
  'deepFieldStars.js': { wall: { max: 2, reason: 'star-refill retry timer, not motion; the field is drawn from the WorldFrame' } },
  'opticCellPresentation.js': { wall: { max: 1, reason: 'optic-cell pulse phase fallback when no performance clock; no world motion' } },
  'renderPackageLoader.js': { wall: { max: 2, reason: 'asset decode start/end cost telemetry, not animation' } },
  // --- diagnostics ---
  'poseAgeRecorder.js': { wall: 'pose age telemetry', sim: 'pose age telemetry', scale: 'pose age telemetry' },
  'snapshotFence.js': { sim: 'the pack-stamp accessor inside the fence, the clock owner itself' },
  // --- gates and tools that read the sim clock without animating ---
  'authoredAdmissionPolicy.js': { sim: 'admission gate on the sim clock, not animation' },
  'partsLibrary.js': { wall: 'admission escalation throttles and load-cost measurement', sim: 'admission gate on the sim clock' },
  'saveEnvelopeSectorWarm.js': { sim: 'save-envelope warm bookkeeping' },
  'trailerStaging.js': { sim: 'trailer capture staging tool' },
  // --- budgets, telemetry, throttles ---
  'asteroidInstancePool.js': { wall: TELEMETRY },
  'asteroidInteriorPreview.js': { wall: 'dev-only asteroid interior lab, never on the player route' },
  'authoredMotion.js': { wall: 'warn-storm heartbeat; the clip clock is the WorldFrame' },
  'bloom.js': { wall: 'frame-cost telemetry; film grain index is a screen-space post effect' },
  'characters/ruckusModel.js': { wall: TELEMETRY },
  'compilePresentSlice.js': { wall: TELEMETRY },
  'decodeTaskBudget.js': { wall: TELEMETRY },
  'deepSkyPlates.js': { wall: 'sky-plate bake timing' },
  'fleetLook.js': { wall: 'dev cost harness with an injectable clock' },
  'gpuTimers.js': { wall: TELEMETRY },
  'imageSourceDedupe.js': { wall: TELEMETRY },
  'lineHardware.js': { wall: 'headless fallback when no world frame and no sim exist' },
  'liveGeometryAdmission.js': { wall: THROTTLE },
  'nocturne/director.js': { wall: TELEMETRY },
  'pipelineAutoFlushPolicy.js': { wall: THROTTLE },
  'precompile.js': { wall: TELEMETRY },
  'presentationPublisher.js': { wall: '4 ms frame-budget slice pacing during the apply pass' },
  'presentPhaseTimers.js': { wall: TELEMETRY },
  'programBinaryCache.js': { wall: 'cache entry timestamp' },
  'runtime/hiddenSubtreeLifecycle.js': { wall: THROTTLE },
  'runtime/openingAdmissionPlanning.js': { wall: TELEMETRY },
  'runtime/shadowDepthStage.js': { wall: 'shadow warm-up timing and retry throttle' },
  'shadowReceiverTally.js': { wall: TELEMETRY },
  'shipMicroMotion.js': { wall: 'lastFiredTime is a write-only record, never read' },
  'ships/kestrelDamage.js': { wall: 'headless fallback; the live renderer passes the frame clock' },
  'ships/shipDamage.js': { wall: 'headless fallback; the live renderer passes the frame clock' },
  'ships/shipKit.js': { wall: 'headless fallback; the live renderer passes the frame clock' },
  'shipShot.js': { wall: 'dev screenshot tool' },
  'spaceBackground.js': { wall: 'background bake/promote cost telemetry' },
  'surveyorSurfaceLibrary.js': { wall: THROTTLE },
  'thruster/volume/plumeNoiseVolume.js': { wall: 'noise-volume bake timing' },
  'visualCullRadius.js': { wall: THROTTLE },
  'visualFactory.js': { wall: 'build cost telemetry' },
  'visualOverrides.js': { wall: THROTTLE },
  'worldObjectPicking.js': { wall: TELEMETRY },
};

// NOT YET ON THE WORLD CLOCK. These read the main mirror's simTime, which only moves when a worker
// reply lands, so they can still hold and then jump. Most compare against sim-stamped frames by
// equality or expiry and need a per-site rewrite, not a rename. Lower a count when you move a read.
export const DEBT = {
  'borrowedVoiceVisuals.js': { sim: 1 },
  'lastArgumentVisuals.js': { sim: 1 },
  'latchNineVisuals.js': { sim: 1 },
  'mothlightVisuals.js': { sim: 6 },
  'palletJackVisuals.js': { sim: 5 },
  'racingCourseView.js': { sim: 1 },
  'racingDraftView.js': { sim: 2 },
  'racingGhostView.js': { sim: 1 },
  'secondRinseVisuals.js': { sim: 1 },
  'thimbleDoorVisuals.js': { sim: 6 },
  'towlineTableVisuals.js': { sim: 1 },
  'vfx/damagedPortVfx.js': { sim: 1 },
};
