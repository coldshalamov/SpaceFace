// One safe entry point for "compile this subject and wait for its programs to link".
//
// Three's own compileAsync() poll assumes every material outlives the wait: dispose a material while
// it is still linking and `materialProperties.currentProgram` is undefined when the 10 ms timer
// fires. The throw is uncaught AND the returned promise is stranded forever — observed twice in a
// New Game run as "Cannot read properties of undefined (reading 'isReady')", plus a storm of
// glGetProgramiv calls against released programs. The exposed paths are ordinary player actions:
// leaving the title stage for New Game (uiStage), hovering a ship row away mid-compile
// (shipPreviewMount), and the loading/fallback cooks that precede them.
//
// pipelineReadiness.js owns the hardened wait used by the live renderer: it polls with gl.isProgram() guards,
// retires its timer on context loss, and joins the shared readiness batch. This wrapper is the thin
// adapter the rest of the render layer calls; renderers without a render-target API (test/lab
// doubles) keep the plain compileAsync contract.
//
// Each call snapshots a mutable scene immediately, before a caller can drain
// the current readiness batch or add another mesh. Only the pipeline owner
// can safely share waits for programs it has actually seen.
import { createAsyncAdmission } from './asyncAdmission.js';
import {
  beginScenePipelineReadinessBatch,
  compileScenePipelinesForRenderTarget,
  scenePipelineReadinessBatchOpen,
} from './pipelineReadiness.js';

function closeBatch(entry) {
  if (!entry.batch || entry.batchClosed) return;
  entry.batchClosed = true;
  try { entry.batch.close(); } catch (_) { /* teardown must not strand the joiners */ }
}

async function runAsyncRoute(renderer, entry, subject, camera, lightingScene) {
  if (typeof renderer.setRenderTarget !== 'function') {
    await renderer.compileAsync(subject, camera, lightingScene);
    return { skipped: false, method: 'compileAsync' };
  }
  const routeOptions = { isActive: () => entry.tornDown !== true };
  let batch = null;
  if (!scenePipelineReadinessBatchOpen()) {
    let parallel = null;
    try {
      parallel = renderer.extensions?.get?.('KHR_parallel_shader_compile');
    } catch (_) {
      parallel = null;
    }
    if (parallel) {
      batch = beginScenePipelineReadinessBatch(renderer, { independent: true });
      entry.batch = batch;
      routeOptions.readinessBatch = batch;
    }
  }
  const pending = compileScenePipelinesForRenderTarget(
    renderer, null, subject, camera, lightingScene, routeOptions,
  );
  // A poll throw (e.g. isReady() on a disposed handle) rejects drain without
  // settling the batch waiters, so pending would hang forever. Preserve the
  // failure and close the owned batch here: close settles the wait via
  // settleAll, and the runner rethrows the original error below.
  if (batch) {
    batch.drain().then(() => {}, (error) => {
      entry.drainError = error;
      closeBatch(entry);
    });
  }
  const result = await pending;
  closeBatch(entry);
  if (entry.drainError) throw entry.drainError;
  if (result && result.skipped === true) return result;
  return {
    skipped: false,
    method: 'compile-pipelines-safe',
    programCount: result && result.programCount,
  };
}

export async function compileScenePipelinesSafely(
  renderer, subject, camera, lightingScene = subject, options = {},
) {
  if (!renderer) return { skipped: true, reason: 'no-renderer' };
  if (typeof renderer.compileAsync !== 'function') {
    if (typeof renderer.compile === 'function') {
      renderer.compile(subject, camera, lightingScene);
      return { skipped: false, method: 'compile' };
    }
    return { skipped: true, reason: 'compile unusable' };
  }
  const signal = options?.signal;
  const admission = signal ? createAsyncAdmission({ signal, label: 'scene-compile' }) : null;
  const entry = { batch: null, tornDown: false, batchClosed: false, drainError: null };
  try {
    admission?.assertActive();
    const work = runAsyncRoute(renderer, entry, subject, camera, lightingScene);
    return await (admission ? admission.wait(work) : work);
  } finally {
    entry.tornDown = true;
    closeBatch(entry);
    admission?.finish();
  }
}
