import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { DynamicLightPool } from '../src/render/dynamicLightPool.js';
import { LOOK_COST_BUDGET, BASE_POST_PASS_COUNT, reservedAdditions } from '../scripts/lib/lookCostLedger.mjs';
import { createDockingCradleGeometry } from '../src/render/dockingCradle.js';
import { createApronFloodGeometry } from '../src/render/apronFloodlights.js';
import { countScene } from './helpers/sceneCost.mjs';

const overMessage = (sceneId, what, got, max) => `${sceneId} ${what} ${got} exceeds the ledger ${max}; declared look additions: `
  + JSON.stringify(reservedAdditions(sceneId)) + '. Add a LOOK_RESERVED row (and re-measure LOOK_COST_BASE only for non-look changes) in the commit that adds the cost.';

function check(sceneId, measured) {
  const budget = LOOK_COST_BUDGET[sceneId];
  assert.ok(measured.drawCalls <= budget.maxDrawCalls, overMessage(sceneId, 'draw calls', measured.drawCalls, budget.maxDrawCalls));
  assert.ok(measured.pointLights <= budget.maxPooledLights, overMessage(sceneId, 'pooled lights', measured.pointLights, budget.maxPooledLights));
  assert.ok(measured.instancedMeshes <= budget.maxExtraInstancedMeshes,
    overMessage(sceneId, 'instanced meshes', measured.instancedMeshes, budget.maxExtraInstancedMeshes));
  assert.ok(measuredPostPasses().length <= budget.maxPostPasses,
    overMessage(sceneId, 'post passes (' + measuredPostPasses().join(',') + ')', measuredPostPasses().length, budget.maxPostPasses));
}

// The compositor's real pass list: every draw-census lap name in the render graph.
function measuredPostPasses() {
  const src = readFileSync(new URL('../src/render/post/spaceRenderGraph.js', import.meta.url), 'utf8');
  return [...new Set([...src.matchAll(/\.lap\([^,]+,\s*'([A-Za-z]+)'\)/g)].map(m => m[1]))];
}

async function mountFoundry(t) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    const file = { '/assets/background/foundry-light-bake.json': 'foundry-light-bake.json',
      '/assets/background/foundry-light-bake.bin': 'foundry-light-bake.bin' }[url];
    if (!file) return new Response('', { status: 404 });
    return new Response(readFileSync(new URL(`../assets/background/${file}`, import.meta.url)));
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const scene = new THREE.Scene();
  const geo = new THREE.BoxGeometry(1, 0.6, 0.5);
  const mat = new THREE.MeshStandardMaterial();
  t.after(() => { geo.dispose(); mat.dispose(); });
  const prop = { primitives: [{ name: 'LOD0_Hull', tags: { lod: 'lod0' }, geometry: geo, material: mat }] };
  const set = createFoundrySet(scene, { renderer: { initTexture() {} }, loadPart: async () => prop, loadDeckTexture: async () => new THREE.Texture() });
  t.after(() => set.dispose());
  await set.ready;
  return scene;
}

function mountHelios(t) {
  const scene = new THREE.Scene();
  const pool = new DynamicLightPool(scene);
  t.after(() => { for (const l of pool.lights) scene.remove(l); });
  // The two shared additive station dressings vfx.js mounts for a Helios sector: one mesh, one draw each.
  for (const make of [createDockingCradleGeometry, createApronFloodGeometry]) {
    const s = make();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.positions, 3));
    g.setIndex(new THREE.BufferAttribute(s.indices, 1));
    g.setDrawRange(0, 12);
    scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial()));
  }
  return scene;
}

test('the Foundry hall stays inside the look-cost ledger', async t => {
  const m = countScene(await mountFoundry(t));
  check('foundry', m);
});

test('a Helios station sector stays inside the look-cost ledger', t => {
  const m = countScene(mountHelios(t));
  check('helios', m);
});

test('the post-pass count in the ledger matches the render graph', () => {
  assert.equal(measuredPostPasses().length, BASE_POST_PASS_COUNT, 'laps in spaceRenderGraph.js: ' + measuredPostPasses().join(','));
});
