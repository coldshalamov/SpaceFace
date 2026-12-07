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
  isLive, isAborted, gpu, loadModules, launch, bootMark = () => {}, markName = 'title-pipeline-warm',
  onEnd = () => {},
}) {
  return async ({ yieldToMain }) => {
    try {
      if (!isLive()) return;
      let precompile; let compileModule;
      try {
        [precompile, compileModule] = await loadModules();
      } catch (error) { console.warn(`[boot] ${markName} failed`, error); return; }
      if (!precompile || !compileModule || !isLive()) return;
      const { renderer, scene, camera } = gpu;
      if (!renderer.extensions?.get?.('KHR_parallel_shader_compile')) {
        bootMark(`${markName}-done`, 'no-parallel-compile');
        return;
      }
      const compileSafely = compileModule.compileScenePipelinesSafely;
      const preparePipelines = async (subject) => {
        for (const unit of titleWarmUnits(subject)) {
          // A New Game press stops the queue cold: the warm must not burn CPU inside the cook's gate
          // (measured +7-11 s on the swarm armory leg when it ran through). The programs already
          // linked stay linked (retainWarmupOnEarlyExit / the opening probe keep-alive).
          if (!isLive() || isAborted()) {
            const err = new Error('title dwell ended'); err.name = 'AbortError'; throw err;
          }
          await compileSafely(renderer, unit.node, camera, scene);
          await yieldToMain();
        }
      };
      bootMark(`${markName}-start`);
      try {
        const result = await launch(precompile, { preparePipelines, yieldToMain });
        bootMark(`${markName}-done`, result && (result.reason || `${result.programs ?? '?'} programs`));
      } catch (error) {
        if (error && error.name === 'AbortError') bootMark(`${markName}-done`, 'aborted');
        else console.warn(`[boot] ${markName} failed`, error);
      }
    } finally { onEnd(); }
  };
}

/**
 * Register the title's two warm lanes on the dwell runner and return `{ reoffer }` (call it when the
 * title is entered again: both jobs run afresh, the precompile module dedupes what linked).
 *
 * - `global-compile` (no door, priority 10): the global program set, as before.
 * - `adventure-compile` (door 'adventure', priority 20): the opening sector's ship and station probes.
 *   Wanted when the Adventure door is focused or hovered, or (no door focused yet) when the profile
 *   has no save. The two jobs never run at once (they share the scene's light staging): the Adventure
 *   lane waits for the global one, unless the player points at the Adventure door, which puts it
 *   first and parks the global job until it ends. Swarm or Continue focus demotes it to nothing.
 */
export function registerTitleWarmLanes({
  runner, now, isLive, gpu, loadModules, bootMark = () => {}, hasSave = () => false,
}) {
  let globalDone = false;
  let adventureDone = false;
  const wanted = () => {
    const door = runner.focusedDoor();
    return door === 'adventure' || (door == null && !hasSave());
  };
  const adventureFirst = () => runner.focusedDoor() === 'adventure' && !adventureDone;
  const job = (markName, launch, onEnd) => createTitleWarmJob({
    isLive, isAborted: () => runner.isAborted(), gpu, loadModules, bootMark, markName, launch, onEnd,
  });
  runner.registerLane(createParkedJobLane({
    id: 'global-compile',
    priority: 10,
    run: job('title-pipeline-warm', (precompile, { preparePipelines, yieldToMain }) =>
      precompile.precompileGlobalPipelines(gpu.renderer, gpu.scene, gpu.camera, {
        incremental: true,
        preparePipelines,
        yieldToMain,
        // The plume noise bake and the effects salvo fill the runner's 4 ms tick (3 ms of work, then park).
        dwellSliceMs: 3,
        retainWarmupOnEarlyExit: true,
      }), () => { globalDone = true; runner.wake(); }),
    runner,
    now,
    shouldRun: () => isLive() && !adventureFirst(),
  }));
  runner.registerLane(createParkedJobLane({
    id: 'adventure-compile',
    door: 'adventure',
    priority: 20,
    run: job('title-adventure-warm', (precompile, { preparePipelines, yieldToMain }) =>
      precompile.precompileAdventureOpeningPipelines(gpu.renderer, gpu.scene, gpu.camera, {
        incremental: true,
        preparePipelines,
        yieldToMain,
      }), () => { adventureDone = true; runner.wake(); }),
    runner,
    now,
    shouldRun: () => isLive() && !adventureDone && wanted() && (adventureFirst() || globalDone),
  }));
  return { reoffer() { globalDone = false; adventureDone = false; } };
}
