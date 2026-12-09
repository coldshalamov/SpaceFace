// The one table that caps what the first-hour look jobs may add to a frame. Numbers are the real
// mounted scene (measured by test/look-cost-ledger.test.mjs) plus every declared addition below.
// A budget changes only in the commit that adds the cost: add a LOOK_ADDITIONS row and raise the
// scene's ceiling by the same amount in that commit, or the test goes red.

// Passes the compositor makes today (names are the draw-census laps in post/spaceRenderGraph.js).
export const BASE_POST_PASSES = Object.freeze(['scene', 'normal', 'ao', 'atmosphere', 'bloom', 'distortion', 'composite']);

// Declared look additions. draws/lights/passes/instancedMeshes are the extra cost in that scene.
// Only shipped costs belong here; a job that has not landed yet declares its row when it does.
export const LOOK_ADDITIONS = Object.freeze({
  'foundry-light-splat-skirt': Object.freeze({ scene: 'foundry', draws: 3, lights: 0, passes: 0, instancedMeshes: 0 }),
  'foundry-shafts': Object.freeze({ scene: 'foundry', draws: 0, lights: 0, passes: 1, instancedMeshes: 0 }),
  'helios-harbour-underlay': Object.freeze({ scene: 'helios', draws: 4, lights: 0, passes: 0, instancedMeshes: 0 }),
  'helios-berth-lights': Object.freeze({ scene: 'helios', draws: 0, lights: 4, passes: 0, instancedMeshes: 0 }),
});

// Measured at the time of writing by the headless mounts in the test (real Foundry set; Helios
// dynamic-light pool plus its two shared additive station meshes).
export const LOOK_COST_BASE = Object.freeze({
  foundry: Object.freeze({ drawCalls: 16, pooledLights: 0, postPasses: BASE_POST_PASSES.length, extraInstancedMeshes: 12 }),
  helios: Object.freeze({ drawCalls: 2, pooledLights: 2, postPasses: BASE_POST_PASSES.length, extraInstancedMeshes: 0 }),
});

export function declaredAdditions(sceneId) {
  const sum = { draws: 0, lights: 0, passes: 0, instancedMeshes: 0, jobs: [] };
  for (const [job, row] of Object.entries(LOOK_ADDITIONS)) {
    if (row.scene !== sceneId) continue;
    sum.draws += row.draws; sum.lights += row.lights; sum.passes += row.passes;
    sum.instancedMeshes += row.instancedMeshes; sum.jobs.push(job);
  }
  return sum;
}

function budgetFor(sceneId) {
  const base = LOOK_COST_BASE[sceneId];
  const add = declaredAdditions(sceneId);
  return Object.freeze({
    maxDrawCalls: base.drawCalls + add.draws,
    maxPooledLights: base.pooledLights + add.lights,
    maxPostPasses: base.postPasses + add.passes,
    maxExtraInstancedMeshes: base.extraInstancedMeshes + add.instancedMeshes,
  });
}

export const LOOK_COST_BUDGET = Object.freeze({ foundry: budgetFor('foundry'), helios: budgetFor('helios') });
