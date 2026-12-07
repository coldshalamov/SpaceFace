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
  onStart = () => {}, onEnd = () => {}, compileUnit = null,
}) {
  return async ({ yieldToMain }) => {
    onStart();
    // Done means the job ran to its end (or can never succeed): an early return, a failure or the
    // Play abort leaves the lane to be offered again.
    let completed = false;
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
        completed = true; // it can never succeed on this GPU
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
          // `compileUnit` is the host's own post-route compile (the one the opening drain calls), so the
          // program variant linked here is the variant the flight world draws.
          if (compileUnit) await compileUnit(unit.node);
          else await compileSafely(renderer, unit.node, camera, scene);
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
 * hovered. Swarm or Continue focus keeps the Adventure job from starting.
 *
 * `compileUnit(node)` links one unit through the host's post-route compile; `proofPasses()` names the
 * variant that route links, for the manifest proof.
 */
export function registerTitleWarmLanes({
  runner, now, isLive, gpu, loadModules, bootMark = () => {}, compileUnit = null,
  proofPasses = () => undefined,
}) {
  let globalDone = false;
  let adventureDone = false;
  let active = null; // 'global' | 'adventure' while that job is started and not ended
  const door = () => runner.focusedDoor();
  const adventureWanted = () => door() !== 'swarm' && door() !== 'continue';
  const adventureStartsFirst = () => door() === 'adventure' && !adventureDone;
  const job = (id, markName, launch, onDone) => createTitleWarmJob({
    isLive, isAborted: () => runner.isAborted(), gpu, loadModules, bootMark, markName, launch, compileUnit,
    onStart: () => { active = id; },
    onEnd: (completed) => { if (active === id) active = null; if (completed) onDone(); runner.wake(); },
  });
  runner.registerLane(createParkedJobLane({
    id: 'global-compile',
    priority: 10,
    run: job('global', 'title-pipeline-warm', (precompile, { preparePipelines, yieldToMain }) =>
      precompile.precompileGlobalPipelines(gpu.renderer, gpu.scene, gpu.camera, {
        incremental: true,
        preparePipelines,
        yieldToMain,
        proofPasses: proofPasses(),
        // The plume noise bake and the effects salvo fill the runner's 4 ms tick (3 ms of work, then park).
        dwellSliceMs: 3,
        retainWarmupOnEarlyExit: true,
      }), () => { globalDone = true; }),
    runner,
    now,
    shouldRun: () => isLive() && (active === 'global' || (active === null && !adventureStartsFirst())),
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
        proofPasses: proofPasses(),
      }), () => { adventureDone = true; }),
    runner,
    now,
    shouldRun: () => isLive() && !adventureDone && (active === 'adventure'
      || (active === null && adventureWanted() && (door() === 'adventure' || globalDone))),
  }));
  return {
    reoffer() { globalDone = false; adventureDone = false; },
    /** Flight began: the opening drain has linked the plan, so the kept probes can go. */
    async release() {
      try { const [precompile] = await loadModules(); precompile.releaseAdventureOpeningWarm?.(gpu.renderer); }
      catch { /* best effort */ }
    },
  };
}
