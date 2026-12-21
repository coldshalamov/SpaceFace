// Deterministic New Game readiness sequence. World/player preparation is synchronous and happens
// before any authored-asset await so the loading route always represents a real canonical run.
// Async completions remain generation-owned: a repeated Launch invalidates the older sequence and
// only the latest issued token may publish flight.

export class GameStartReadinessError extends Error {
  constructor(code, stage, message) {
    super(message);
    this.name = 'GameStartReadinessError';
    this.code = code;
    this.stage = stage;
    this.retryable = true;
  }
}

// Called only after the correlated newGameBoot RPC. Lean applies structural
// births and domain changes before acknowledging that turn. A missing pilot at
// this boundary is a broken publication, never a reason to poll a paused world.
export function requireLaunchPublication(state, token, result) {
  const stamp = result?.publication;
  const player = state.entities.get(state.playerId);
  if (result?.ok !== true || result.aborted || !stamp || stamp.launchGeneration !== token.generation
      || !player?.alive || player.id !== stamp.playerId
      || !Number.isSafeInteger(stamp.playerGeneration) || player.occupantGeneration !== stamp.playerGeneration
      || !stamp.sectorId || state.world?.currentSectorId !== stamp.sectorId) {
    throw new GameStartReadinessError('LAUNCH_PILOT_MISSING', 'preparing-run',
      'The simulation did not publish the requested pilot in the opening sector.');
  }
}

function refusalDetailText(detail) {
  if (detail == null) return '';
  try { return ` ${JSON.stringify(detail).slice(0, 600)}`; } catch { return ''; }
}

// A current launch whose bound attempt refused hand-over at commit. The refusal
// (SimWorkerHost.launchRefusal) names the clause; only a pilot or world clause
// is a missing pilot. An unprepared opening picture is a materials failure.
export function launchHandOverError(refusal) {
  const clause = typeof refusal?.clause === 'string' ? refusal.clause : null;
  const detail = refusalDetailText(refusal?.detail);
  if (clause === 'picture') {
    return new GameStartReadinessError('GPU_RESIDENCY_UNAVAILABLE', 'first-picture',
      `The opening picture was not prepared for this launch at hand-over (picture:${refusal.detail?.reason ?? 'unknown'}).${detail}`);
  }
  if (clause === null || clause === 'pilot' || clause === 'world-mismatch' || clause === 'launch-generation') {
    return new GameStartReadinessError('LAUNCH_PILOT_MISSING', 'first-picture',
      `The opening flight no longer matches its prepared picture${clause ? ` (${clause})` : ''}.${detail}`);
  }
  return new GameStartReadinessError('LAUNCH_WORKER_UNSETTLED', 'first-picture',
    `The simulation was not ready to hand over the opening flight (${clause}).${detail}`);
}

export async function runNewGameStartTransition(options = {}) {
  const {
    guard,
    token,
    prepareRun,
    discardRun,
    waitForLibrary,
    waitForVisuals,
    waitForWarmup,
    waitForGpuResources,
    waitForPhysics,
    enterFlight,
    reportProgress,
    yieldForPresentation,
    readPackageAdmission,
    awaitSettledPackageAdmission,
  } = options;
  requireTransitionDependencies({ guard, prepareRun, waitForLibrary, waitForVisuals, enterFlight });

  const current = () => guard.isCurrent(token);
  const stale = () => ({ stale: true, enteredFlight: false });
  if (!current()) return stale();

  let preparationStarted = false;
  let activeStage = 'preparing-run';
  const reportStage = (stage) => {
    activeStage = stage.id;
    if (typeof reportProgress === 'function') reportProgress(stage);
  };
  try {
    publishProgress(reportStage, current, 'preparing-run', 0.08, 'Preparing flight systems');
    // A progress listener can abandon this attempt synchronously (Back/Again):
    // disconnect before invoking the next host gate for a superseded intent.
    if (!current()) return stale();
    if (typeof yieldForPresentation === 'function') await yieldForPresentation();
    if (!current()) return stale();
    preparationStarted = true;
    await prepareRun();
    if (!current()) return stale();

    publishProgress(reportStage, current, 'authored-library', 0.25, 'Loading the ships');
    if (!current()) return stale();
    const libraryReady = await waitForLibrary();
    if (!current()) return stale();
    if (!libraryReady) {
      throw new GameStartReadinessError(
        'AUTHORED_LIBRARY_UNAVAILABLE',
        'authored-library',
        'Authored ship asset library did not preload; refusing to start flight with procedural fallback ships.',
      );
    }

    publishProgress(reportStage, current, 'authored-visuals', 0.5, 'Building the opening scene');
    if (!current()) return stale();
    const visualsReady = await waitForVisuals();
    if (!current()) return stale();
    if (!visualsReady) {
      throw new GameStartReadinessError(
        'AUTHORED_VISUALS_UNAVAILABLE',
        'authored-visuals',
        'Initial authored ship visuals did not become ready; refusing to enter flight with procedural fallback ships.',
      );
    }

    // New Game supplies one joined picture gate. Independent GPU gates still run when provided.
    if (typeof waitForWarmup === 'function') {
      publishProgress(reportStage, current, 'render-pipelines', 0.78, 'Preparing the visuals');
        if (!current()) return stale();
      const warmupReady = await waitForWarmup();
      if (!current()) return stale();
      if (warmupReady === false) {
        throw new GameStartReadinessError(
          'RENDER_PIPELINE_UNAVAILABLE',
          'render-pipeline',
          'Authored render pipelines did not finish preparing; refusing to enter flight with first-use shader stalls.',
        );
      }
    }
    if (!current()) return stale();
    if (typeof waitForGpuResources === 'function' || typeof waitForWarmup === 'function') {
      publishProgress(reportStage, current, 'gpu-resources', 0.9, 'Preparing the opening route');
      if (!current()) return stale();
      let gpuReady = typeof waitForGpuResources === 'function'
        ? await waitForGpuResources()
        : true;
      if (!current()) return stale();
      let admission = typeof readPackageAdmission === 'function' ? readPackageAdmission() : null;
      if (gpuReady !== true && admission && admission.status === 'pending') {
        const detail = admission.packageId
          ? `Still preparing ${admission.packageId}`
          : 'The opening package is still preparing';
        publishProgress(reportStage, current, 'gpu-resources', 0.9, 'Preparing the opening route', detail);
        if (!current()) return stale();
        if (typeof awaitSettledPackageAdmission === 'function') {
          admission = await awaitSettledPackageAdmission();
        }
        if (!current()) return stale();
        gpuReady = !!(admission && (
          (admission.status === 'accepted' && admission.ready === true)
          || admission.continueOpening === true
        ));
      }
      if (!current()) return stale();
      if (gpuReady !== true) {
        const packageId = admission && admission.packageId;
        const reason = admission && typeof admission.reason === 'string' ? admission.reason : '';
        let detail = 'Required opening package was not accepted.';
        if (packageId && reason) detail = `Required package ${packageId} was not accepted: ${reason}`;
        else if (packageId) detail = `Required package ${packageId} was not accepted.`;
        else if (reason) detail = reason;
        throw new GameStartReadinessError('GPU_RESIDENCY_UNAVAILABLE', 'gpu-resources', detail);
      }
    }
    if (!current()) return stale();
    if (typeof waitForPhysics === 'function') {
      // The loading route runs at timeScale 0, so no live tick ever initializes the
      // dynamic physics owner: the first unfrozen flight tick would start the async
      // Rapier/SG-02 bring-up and early-return until it resolved — thrust demanded,
      // speed and displacement exactly 0 (D26). Hand over flight only with the
      // authority already stepped-ready.
      publishProgress(reportStage, current, 'physics-authority', 0.94, 'Preparing flight dynamics');
        if (!current()) return stale();
      const physicsReady = await waitForPhysics();
      if (!current()) return stale();
      if (physicsReady === false) {
        throw new GameStartReadinessError(
          'PHYSICS_BACKEND_UNAVAILABLE',
          'physics-authority',
          'The dynamic physics backend did not initialize; refusing to enter flight frozen in place.',
        );
      }
    }
    if (!current()) return stale();
    publishProgress(reportStage, current, 'entering-flight', 0.96, 'Handing over flight control');
    if (!current()) return stale();
    if (typeof yieldForPresentation === 'function') await yieldForPresentation();
    if (!current()) return stale();
    const enteredFlight = guard.commit(token, enterFlight);
    return enteredFlight ? { stale: false, enteredFlight: true } : stale();
  } catch (error) {
    if (!current()) return stale();
    if (preparationStarted && current() && typeof discardRun === 'function') {
      try { await discardRun(); }
      catch (cleanupError) { error.cleanupError = cleanupError; }
    }
    if (!current()) return stale();
    if (error instanceof GameStartReadinessError) throw error;
    const failure = new GameStartReadinessError(
      typeof error?.code === 'string' ? error.code : 'GAME_START_FAILED',
      typeof error?.stage === 'string' ? error.stage : activeStage,
      error?.message || String(error),
    );
    failure.cause = error;
    failure.retryable = error?.retryable !== false;
    throw failure;
  }
}

function publishProgress(reportProgress, current, id, progress, label, detail) {
  if (typeof reportProgress !== 'function' || !current()) return;
  try {
    const stage = { id, progress, label };
    if (typeof detail === 'string' && detail) stage.detail = detail;
    reportProgress(stage);
  }
  catch (error) { console.warn('[startup] loading progress reporter failed', error); }
}

export function describeGameStartFailure(error) {
  const code = typeof error?.code === 'string' ? error.code : 'GAME_START_FAILED';
  const stage = typeof error?.stage === 'string' ? error.stage : 'startup';
  const retryable = error?.retryable !== false;
  let text = 'The game could not start. Retry Launch; saved games are unchanged.';
  if (code === 'LAUNCH_PILOT_MISSING') {
    text = 'Your ship did not reach the launch bay. Retry Launch or go back. Your saves are unchanged.';
  } else if (code === 'AUTHORED_LIBRARY_UNAVAILABLE') {
    text = 'The authored starter ship could not be loaded. Retry Launch; saved games are unchanged.';
  } else if (code === 'AUTHORED_VISUALS_UNAVAILABLE') {
    text = 'The starter ship did not finish preparing. Retry Launch; saved games are unchanged.';
  } else if (code === 'RENDER_PIPELINE_UNAVAILABLE') {
    text = 'The flight renderer did not finish preparing. Retry Launch; saved games are unchanged.';
  } else if (code === 'GPU_RESIDENCY_UNAVAILABLE') {
    text = 'The opening flight materials did not finish preparing. Retry Launch; saved games are unchanged.';
    // The package id and machine reason are for the console, never the retry sentence on the pane.
    const reason = typeof error?.message === 'string' ? error.message.trim() : '';
    if (reason) console.warn('[startup] opening flight materials failed:', reason);
  } else if (code === 'PHYSICS_BACKEND_UNAVAILABLE') {
    text = 'The flight physics systems did not finish preparing. Retry Launch; saved games are unchanged.';
  } else if (code === 'NEW_GAME_PLUS_UNAVAILABLE') {
    text = 'That New Run+ legacy could not be restored. Choose it again or launch a fresh run; saved games are unchanged.';
  }
  const causes = [];
  const seen = new Set();
  let bytes = null;
  for (let cause = error; cause != null && causes.length < 4 && !seen.has(cause); cause = cause?.cause) {
    seen.add(cause);
    if (bytes == null && cause?.bytes && typeof cause.bytes === 'object') bytes = cause.bytes;
    const message = String(cause?.message || cause).slice(0, 2000);
    if (!causes.includes(message)) causes.push(message);
  }
  return { code, stage, retryable, text, error: causes[0] || text, causes, bytes };
}

function requireTransitionDependencies({ guard, prepareRun, waitForLibrary, waitForVisuals, enterFlight }) {
  if (!guard || typeof guard.isCurrent !== 'function' || typeof guard.commit !== 'function') {
    throw new TypeError('New Game transition requires an issued-token guard');
  }
  for (const [name, value] of Object.entries({ prepareRun, waitForLibrary, waitForVisuals, enterFlight })) {
    if (typeof value !== 'function') throw new TypeError(`New Game transition requires ${name}()`);
  }
}
