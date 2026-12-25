// The one table that caps what the first-hour look jobs may add to a frame. Numbers are the real
// mounted scene (measured by test/look-cost-ledger.test.mjs) plus every reserved row below.
// A budget changes only in the commit that adds the cost: add a LOOK_RESERVED row and raise the
// scene's ceiling by the same amount in that commit, or the test goes red.

// Post passes the compositor makes today. Measured, not typed: the test reads every draw-census lap name
// in post/spaceRenderGraph.js and fails when the distinct count passes this number plus reserved passes.
export const BASE_POST_PASS_COUNT = 7; // atmosphere scene ao bloom composite distortion cas

// Reserved headroom for look jobs, not shipped cost. A job that lands a draw, light or pass raises the
// ceiling by adding a row here in the same commit, so the ceilings sit above the measured base only by
// what is reserved. Helios is mounted as a stand-in (light pool plus two station meshes), so its draw and
// light ceilings are advisory; the Foundry numbers measure the real hall.
export const LOOK_RESERVED = Object.freeze({
  'foundry-light-splat-skirt': Object.freeze({ scene: 'foundry', draws: 3, lights: 0, passes: 0, instancedMeshes: 0 }),
  'foundry-shafts': Object.freeze({ scene: 'foundry', draws: 0, lights: 0, passes: 1, instancedMeshes: 0 }),
  // The slatted die beds and smelter grates (one static draw) and the rams' toothed rack faces (one draw).
  'fh2-x-art-foundry-press': Object.freeze({ scene: 'foundry', draws: 2, lights: 0, passes: 0, instancedMeshes: 0 }),
  // Landed without a row, declared 2026-12-25. The bridge crane, its hoist house and trolley
  // (d23a4b76d2, 4ba8b6318f), the escapement wheel and pit (ef29bba5c0), and the press shops'
  // frames, jaws and tell bars less the furnace cores folded away the same day (d4ed58c186, de8b43f1e4).
  'foundry-bridge-crane': Object.freeze({ scene: 'foundry', draws: 3, lights: 0, passes: 0, instancedMeshes: 3 }),
  'foundry-escapement': Object.freeze({ scene: 'foundry', draws: 2, lights: 0, passes: 0, instancedMeshes: 2 }),
  'foundry-press-shops': Object.freeze({ scene: 'foundry', draws: 2, lights: 0, passes: 0, instancedMeshes: 2 }),
  'helios-harbour-underlay': Object.freeze({ scene: 'helios', draws: 4, lights: 0, passes: 0, instancedMeshes: 0 }),
  'helios-berth-lights': Object.freeze({ scene: 'helios', draws: 0, lights: 4, passes: 0, instancedMeshes: 0 }),
});

// Measured at the time of writing by the headless mounts in the test (real Foundry set; Helios
// dynamic-light pool plus its two shared additive station meshes).
export const LOOK_COST_BASE = Object.freeze({
  foundry: Object.freeze({ drawCalls: 16, pooledLights: 0, postPasses: BASE_POST_PASS_COUNT, extraInstancedMeshes: 12 }),
  helios: Object.freeze({ drawCalls: 2, pooledLights: 2, postPasses: BASE_POST_PASS_COUNT, extraInstancedMeshes: 0 }),
});

export function reservedAdditions(sceneId) {
  const sum = { draws: 0, lights: 0, passes: 0, instancedMeshes: 0, jobs: [] };
  for (const [job, row] of Object.entries(LOOK_RESERVED)) {
    if (row.scene !== sceneId) continue;
    sum.draws += row.draws; sum.lights += row.lights; sum.passes += row.passes;
    sum.instancedMeshes += row.instancedMeshes; sum.jobs.push(job);
  }
  return sum;
}

function budgetFor(sceneId) {
  const base = LOOK_COST_BASE[sceneId];
  const add = reservedAdditions(sceneId);
  return Object.freeze({
    maxDrawCalls: base.drawCalls + add.draws,
    maxPooledLights: base.pooledLights + add.lights,
    maxPostPasses: base.postPasses + add.passes,
    maxExtraInstancedMeshes: base.extraInstancedMeshes + add.instancedMeshes,
  });
}

export const LOOK_COST_BUDGET = Object.freeze({ foundry: budgetFor('foundry'), helios: budgetFor('helios') });
