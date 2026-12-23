// The title's shader-program warm, shared by both of its dwell lanes (the global set and the
// Adventure opening sector). One job shape: split the staged subject into one-material units, link
// each through the host's safe compile, and park on the dwell runner's 4 ms tick between units.
import { createParkedJobLane } from './titleDwellLanes.js';

// Presentation only; the DOM-free pieces are injected so a test can drive it with a fake renderer.

// One material per unit: compileAsync always covers a node's whole subtree, so any wider unit is an
// unsliceable synchronous compile issue (the multi-second door-screen frames lane 1 profiled).
export const MAX_WARM_UNIT_MATERIALS = 1;

/** The compile units of a staged subject: one material-owning node each, densest families first. */
export function titleWarmUnits(subject) {
  const units = [];
  const push = (node) => {
    let materials = 0;
    node.traverse((o) => { if (o.material) materials++; });
    if (!materials) return;
    if (materials <= MAX_WARM_UNIT_MATERIALS || node.material) {
      units.push({ node, materials });
      return;
    }
    for (const child of node.children) push(child);
  };
  // A material-owning subject compiles its whole subtree as one unit: compileAsync always covers
  // descendants, so queuing children beside it would link the same programs twice.
  if (subject.material) return [{ node: subject, materials: Infinity }];
  for (const child of subject.children) push(child);
  // Densest first: the authored canopy/opaque/rock cohorts are what the cook's required-first-picture
  // links, so they get the earliest dwell share.
  return units.sort((a, b) => b.materials - a.materials);
}

/**
 * Build one dwell-lane job. `isLive()` is "still on the title with the same renderer"; `isAborted()`
 * is the runner's Play abort; `launch(precompile, { preparePipelines, yieldToMain })` starts the
 * precompile entry this lane owns and returns its promise. Without KHR_parallel_shader_compile the
 * job stands down (every link would be a synchronous main-thread stretch) and the veil pays.
 */
export function createTitleWarmJob({
  isLive, isAborted, gpu, loadPrecompile, launch, bootMark = () => {}, markName = 'title-pipeline-warm',
  onStart = () => {}, onEnd = () => {}, compileUnit,
}) {
  return async ({ yieldToMain }) => {
    onStart();
    // Done means the job ran to its end (or can never succeed): an early return, a failure or the
    // Play abort leaves the lane to be offered again.
    let completed = false;
    try {
      if (!isLive()) return;
      let precompile;
      try {
        precompile = await loadPrecompile();
      } catch (error) { console.warn(`[boot] ${markName} failed`, error); return; }
      if (!precompile || !isLive()) return;
      const { renderer } = gpu;
      if (!renderer.extensions?.get?.('KHR_parallel_shader_compile')) {
        bootMark(`${markName}-done`, 'no-parallel-compile');
        completed = true; // it can never succeed on this GPU
        return;
      }
      const preparePipelines = async (subject) => {
        for (const unit of titleWarmUnits(subject)) {
          // A New Game press stops the queue cold: the warm must not burn CPU inside the cook's gate
          // (measured +7-11 s on the swarm armory leg when it ran through). The programs already
          // linked stay linked (retainWarmupOnEarlyExit / the opening probe keep-alive).
          if (!isLive() || isAborted()) {
            const err = new Error('title dwell ended'); err.name = 'AbortError'; throw err;
          }
          // `compileUnit` is the host's own post-route compile (the one the opening drain calls), so the
          // program variant linked here is the variant the flight world draws.
          await compileUnit(unit.node);
          await yieldToMain();
        }
      };
      bootMark(`${markName}-start`);
      try {
        const result = await launch(precompile, { preparePipelines, yieldToMain });
        bootMark(`${markName}-done`, result && (result.reason || `${result.programs ?? '?'} programs`));
        completed = true;
      } catch (error) {
        if (error && error.name === 'AbortError') bootMark(`${markName}-done`, 'aborted');
        else console.warn(`[boot] ${markName} failed`, error);
      }
    } finally { onEnd(completed); }
  };
}

/**
 * Register the title's two warm lanes on the dwell runner and return `{ reoffer, release }`.
 *
 * - `global-compile` (no door, priority 10): the global program set.
 * - `adventure-compile` (door 'adventure', priority 20): the opening sector's ship, station and gate
 *   probes, for every profile (a profile with saves included).
 *
 * One job runs at a time: a job that has started runs to the end before the other starts (they share
 * the scene's point-light stand-ins, which a second precompile would release under the first). The
 * door only picks who starts next: global by default, Adventure first when its door is focused or
 * hovered. Swarm or Continue focus keeps the Adventure job from starting, and so does a Swarm warm
 * that is still running while no door is pointed at.
 *
 * The registered renderer owns the graph. The public GPU handles supply its camera and scene.
 */
export function registerTitleWarmLanes({
  runner, now, isLive, gpu, registry, loadPrecompile, bootMark = () => {},
}) {
  const render = registry.get('render');
  const compileUnit = node => render._compilePostRoute('renderGraph', node, gpu.camera, gpu.scene);
  // Both lanes and release() load the same precompile module: share one in-flight/completed
  // load instead of issuing a fresh import per job run. A failed load evicts so the next
  // offered lane retries it (the job's own failure path then re-offers as before).
  let precompilePromise = null;
  const loadPrecompileShared = () => {
    if (!precompilePromise) {
      const pending = Promise.resolve().then(() => loadPrecompile());
      precompilePromise = pending;
      pending.catch(() => { if (precompilePromise === pending) precompilePromise = null; });
    }
    return precompilePromise;
  };
  let globalDone = false;
  let adventureDone = false;
  // The device scope each lane completed under: the public GPU handles, the renderer's
  // resource generation, and the context-restore sequence (mirroring warmRequestScope in
  // load/warmShared.js, whose owner.state is this same render.state). Completion only counts
  // for that exact scope — a replaced renderer/scene/camera, a bumped resource generation, or
  // a WebGL context restore (same identities, bumped contextRestoreSeq, precompile state
  // invalidated in place) re-offers the lane.
  let globalScope = null;
  let adventureScope = null;
  // Bumped on every Adventure completion; release() captures it so a completion that lands
  // while release is awaiting the precompile load supersedes the release (the new completion's
  // kept probes are not the ones the release set out to free).
  let adventureCompletionSeq = 0;
  let releaseInFlight = null;
  const laneScope = () => ({
    renderer: gpu.renderer || null,
    scene: gpu.scene || null,
    camera: gpu.camera || null,
    generation: render && render._rendererGeneration != null ? render._rendererGeneration : null,
    contextRestoreSeq: render && render.state && render.state.contextRestoreSeq != null
      ? render.state.contextRestoreSeq : null,
  });
  // Field-by-field against the live handles: validateDone runs on the runner's poll path, so
  // the comparison allocates nothing.
  const scopeMatches = (scope) => !!scope
    && scope.renderer === (gpu.renderer || null)
    && scope.scene === (gpu.scene || null)
    && scope.camera === (gpu.camera || null)
    && scope.generation === (render && render._rendererGeneration != null ? render._rendererGeneration : null)
    && scope.contextRestoreSeq === (render && render.state && render.state.contextRestoreSeq != null
      ? render.state.contextRestoreSeq : null);
  const validateDone = () => {
    if (globalDone && !scopeMatches(globalScope)) { globalDone = false; globalScope = null; }
    if (adventureDone && !scopeMatches(adventureScope)) { adventureDone = false; adventureScope = null; }
  };
  let active = null; // 'global' | 'adventure' while that job is started and not ended
  const door = () => runner.focusedDoor();
  const adventureWanted = () => door() !== 'swarm' && door() !== 'continue';
  // The same rule as the Adventure ship loading (renderer.js): Swarm is the first door, so this
  // waits while Swarm's warm is running, unless the player is pointing at Adventure.
  const adventureTurn = () => door() === 'adventure' || gpu.titleSwarmWarm?.outcome !== 'running';
  const adventureStartsFirst = () => { validateDone(); return door() === 'adventure' && !adventureDone; };
  // Per-run identity: a runner reset can supersede a parked run while its promise is still
  // settling. Only the lane's latest run may clear the active slot or credit completion —
  // a stale run ending late must not free the slot under its replacement (which would let
  // the other lane interleave) nor mark the lane done for work it never ran.
  let jobRunSeq = 0;
  const latestRunByLane = { global: 0, adventure: 0 };
  let activeRun = 0;
  const job = (id, markName, launch, onDone) => (options) => {
    // A context loss while a compile is parked can leave the old job resolving
    // successfully after its programs were discarded. Credit only its own device.
    const startedScope = laneScope();
    const token = ++jobRunSeq;
    latestRunByLane[id] = token;
    return createTitleWarmJob({
      isLive, isAborted: () => runner.isAborted(), gpu, loadPrecompile: loadPrecompileShared,
      bootMark, markName, launch, compileUnit,
      onStart: () => { active = id; activeRun = token; },
      onEnd: (completed) => {
        if (activeRun === token) { active = null; activeRun = 0; }
        if (completed && latestRunByLane[id] === token && scopeMatches(startedScope)) onDone(startedScope);
        runner.wake();
      },
    })(options);
  };
  runner.registerLane(createParkedJobLane({
    id: 'global-compile',
    priority: 10,
    run: job('global', 'title-pipeline-warm', (precompile, { preparePipelines, yieldToMain }) =>
      precompile.precompileGlobalPipelines(gpu.renderer, gpu.scene, gpu.camera, {
        incremental: true,
        preparePipelines,
        yieldToMain,
        proofPasses: ['offscreen'],
        // The plume noise bake and the effects salvo fill the runner's 4 ms tick (3 ms of work, then park).
        dwellSliceMs: 3,
        retainWarmupOnEarlyExit: true,
      }), (scope) => { globalDone = true; globalScope = scope; }),
    runner,
    now,
    shouldRun: () => { validateDone(); return isLive() && (active === 'global' || (active === null && !globalDone && !adventureStartsFirst())); },
  }));
  runner.registerLane(createParkedJobLane({
    id: 'adventure-compile',
    door: 'adventure',
    priority: 20,
    run: job('adventure', 'title-adventure-warm', (precompile, { preparePipelines, yieldToMain }) =>
      precompile.precompileAdventureOpeningPipelines(gpu.renderer, gpu.scene, gpu.camera, {
        incremental: true,
        preparePipelines,
        yieldToMain,
        proofPasses: ['offscreen'],
      }), (scope) => { adventureDone = true; adventureScope = scope; adventureCompletionSeq++; }),
    runner,
    now,
    shouldRun: () => { validateDone(); return isLive() && !adventureDone && (active === 'adventure'
      || (active === null && adventureWanted() && adventureTurn() && (door() === 'adventure' || globalDone))); },
  }));
  return {
    /**
     * A menu re-entry (or a failed start) re-offers both lanes — but only the work that is
     * actually outstanding: a lane that completed for the current device scope stays done
     * (its programs are linked on this renderer; the precompile module's own per-renderer
     * already-compiled contract is the same scope), while a lane that aborted, failed or
     * returned early was never marked done and is offered again by the runner as before.
     */
    reoffer() { validateDone(); },
    /** Flight began: the opening drain has linked the plan, so the kept probes can go. */
    release() {
      // Concurrent releases (Start, then Again before the first load settles) join the one
      // in-flight release instead of freeing the same keep-alive twice.
      if (releaseInFlight) return releaseInFlight.promise;
      // The kept probes are released below, so the Adventure lane's completion no longer
      // holds on the next title visit — clear it here. The global lane's linked programs stay
      // with the renderer, so its completion stands for this scope.
      adventureDone = false;
      adventureScope = null;
      const startedScope = laneScope();
      const startedRenderer = gpu.renderer;
      const startedSeq = adventureCompletionSeq;
      const flight = { promise: null };
      releaseInFlight = flight;
      flight.promise = (async () => {
        try {
          const precompile = await loadPrecompileShared();
          // Generation/identity guard: if the device was replaced or a newer Adventure warm
          // completed while the load was in flight, this release is stale — freeing now would
          // release the replacement device's (or the new warm's) kept probes. Publish nothing.
          if (adventureCompletionSeq === startedSeq && scopeMatches(startedScope)) {
            precompile.releaseAdventureOpeningWarm?.(startedRenderer);
          }
        } catch { /* best effort */ }
        finally { if (releaseInFlight === flight) releaseInFlight = null; }
      })();
      return flight.promise;
    },
  };
}
