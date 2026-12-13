// Again opens the same room a second time. Both openings run the renderer's own capture
// (state.render.captureOpeningSubmissionPlanSteps, sliced from renderer.js) into the strict gate the
// keep-GPU recook calls (prepareMobileOpeningFirstPicture). Only the GPU drain and residency owners
// are stand-ins: this proves the readiness owner's contract for a second opening, not a live scene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { getLoadSession } from '../src/core/loadSession.js';
import { prepareMobileOpeningFirstPicture } from '../src/render/pipelineReadiness.js';
import {
  combineOpeningProducerCensuses,
  createOpeningProducerCensus,
  createOpeningSubmissionPlan,
} from '../src/render/openingSubmissionPlan.js';

// The renderer slice reads the load session through this global, as the renderer module scope does.
globalThis.getLoadSession = getLoadSession;
const require = createRequire(import.meta.url);
const { parse } = require(require.resolve('@babel/parser', { paths: [process.env.SPACEFACE_DEPS_ROOT || process.cwd()] }));
const source = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

function findCapture(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'AssignmentExpression' && node.left?.property?.name === 'captureOpeningSubmissionPlanSteps') {
    return node.right;
  }
  for (const value of Object.values(node)) {
    const found = Array.isArray(value) ? value.map(findCapture).find(Boolean)
      : value?.type ? findCapture(value) : null;
    if (found) return found;
  }
  return null;
}
const captureNode = findCapture(parse(source, { sourceType: 'module' }));
assert.ok(captureNode, 'expected the renderer\'s captureOpeningSubmissionPlanSteps owner');
const captureCode = source.slice(captureNode.start, captureNode.end);

function evaluate(code, owner, values) {
  const env = new Proxy(values, {
    has: (target, key) => key in target || key in globalThis,
    get: (target, key) => (key === Symbol.unscopables ? undefined : key in target ? target[key] : globalThis[key]),
  });
  return new Function('env', 'with (env) { return (' + code + '); }').call(owner, env);
}

function againOpeningFixture() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 10_000);
  const render = {};
  const state = { mode: 'loading', contextRestoreSeq: 0, render, entities: new Map(),
    world: { enterSerial: 4, currentSectorId: 'sector_helios_prime' } };
  const owner = { state, _meshes: new Map(), _liveSectorCookGeneration: 7 };
  Object.assign(render, {
    renderer: { info: { programs: [] } }, admissionRunGeneration: 1,
    prepareOpeningFirstPicture: async () => true,
    drainOpeningSubmissionPlan: async (plan, options) => {
      assert.equal(options.strict, true);
      return { ok: true, materials: plan.materials.length };
    },
    prepareOpeningGpuResources: async () => ({ ok: true, openingSubmissionPlan: getLoadSession(render).picture.plan }),
  });
  let hash = 0;
  const place = (id, type, defId, name, { hidden = false } = {}) => {
    const root = new THREE.Group(); root.name = name;
    root.userData.flightRenderPackage = { schema: 'spaceface.flightRenderPackage.v1', assetId: `again-${defId}`,
      contentHash: (++hash).toString(16).padStart(64, '0'), contentHashVerified: true };
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    leaf.name = `${name}-hull`; leaf.visible = !hidden;
    root.add(leaf); scene.add(root);
    owner._meshes.set(id, root);
    state.entities.set(id, { id, type, alive: true, data: { defId } });
    return root;
  };
  const retire = (id) => { owner._meshes.get(id)?.removeFromParent(); owner._meshes.delete(id); state.entities.delete(id); };
  render.captureOpeningSubmissionPlanSteps = evaluate(captureCode, owner, {
    state, scene, cam: { obj: camera },
    captureLiveSectorCookStale: () => () => false,
    rendererGenerationIsActive: () => true, isRetiredRigidOpaqueBatch: () => false,
    stampProducerReceipt: () => {}, openingSubjectIdentity: (subject) => subject.uuid,
    openingCohort: { capture() {}, snapshot: () => ({}) },
    // The candidate census the renderer runs: every entity root in the room, then its producer census.
    *buildOpeningSubmissionPlanSteps(onCandidate) {
      const candidates = [...owner._meshes].map(([entityId, root]) => (
        { root, role: 'opening-entity-root', entityId, includeOffscreen: true }));
      for (const candidate of candidates) onCandidate(candidate.root, candidate, camera);
      yield;
      const combined = combineOpeningProducerCensuses(candidates.map(({ root }) => (
        createOpeningProducerCensus(root, { includeOffscreen: true }))));
      return createOpeningSubmissionPlan({
        candidates, scene, camera, includeOffscreen: true,
        globalProgramKeys: combined.globalProgramKeys, openingProgramKeys: combined.openingProgramKeys,
        requiredContentHashes: combined.requiredContentHashes, producerCensus: combined,
        producerResourceIdentitySets: combined.resourceIdentitySets,
      });
    },
  });
  // Again: the next run enters the same sector under a new world serial and admission generation.
  const again = () => { state.world.enterSerial++; render.admissionRunGeneration++; };
  const open = () => prepareMobileOpeningFirstPicture(render, { state, strict: true, yieldToMain: async () => {} });
  return { state, render, place, retire, again, open };
}

test('Again admits its second opening through the same capture and gate as the first', async () => {
  const f = againOpeningFixture();
  f.place(1, 'player', 'kestrel', 'player');
  f.place(42, 'wreck', 'wreck_fixture', 'billet');
  const first = await f.open();
  assert.equal(first.plan.complete, true);
  assert.ok(first.exactOpeningReceipt, 'the first opening mints its exact receipt');

  // The run retires; the next run opens the same room with the player kept and new hulls in it.
  f.retire(42);
  f.again();
  const wasps = [f.place(43, 'ship', 'wasp', 'wasp-a'), f.place(44, 'ship', 'wasp', 'wasp-b')];
  const second = await f.open();
  assert.equal(second.plan.complete, true, 'the second opening plan is complete exactly as the first');
  assert.equal(second.plan.firstPlayablePipelineSet.complete, true);
  assert.notStrictEqual(second.plan, first.plan);
  assert.strictEqual(getLoadSession(f.render).picture.plan, second.plan);
  assert.ok(second.exactOpeningReceipt && second.exactOpeningReceipt !== first.exactOpeningReceipt);
  const drawn = new Set(second.plan.compileSubjects);
  for (const root of wasps) assert.ok(drawn.has(root.children[0]), `${root.name} is admitted before the reveal`);
  assert.equal(second.plan.compileSubjects.some((leaf) => leaf.name === 'billet-hull'), false,
    'the retired run leaves nothing in the second plan');
  assert.equal(f.render.openingPlanCaptureFailure, null);
});

test('an Again whose room holds a root the plan cannot cover is refused naming it, and nothing retries it', async () => {
  const f = againOpeningFixture();
  f.place(1, 'player', 'kestrel', 'player');
  assert.equal((await f.open()).plan.complete, true);
  f.again();
  f.place(45, 'ship', 'wasp', 'wasp-carrier', { hidden: true });
  let captures = 0;
  const capture = f.render.captureOpeningSubmissionPlanSteps;
  f.render.captureOpeningSubmissionPlanSteps = () => { captures++; return capture(); };
  await assert.rejects(f.open(), (error) => {
    assert.match(error.message,
      /^mobile opening submission plan is incomplete \(incomplete-plan emptyRoots=1\[wasp-carrier\{ship\/wasp\}:hidden\]/);
    assert.equal(error.code, undefined, 'the Again gate carries no recapture code');
    return true;
  });
  assert.equal(captures, 1, 'one whole capture: the gate itself never loops');
  assert.equal(f.render.openingFirstPicturePlanFailure.reason, 'incomplete-plan');
  assert.equal(f.render.openingFirstPicturePlanFailure.emptyBlockingRoots[0].entityId, 45);
});
