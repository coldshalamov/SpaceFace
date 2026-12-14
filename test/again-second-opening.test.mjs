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
import { createFloorMarksSystem, FLOOR_MARK_KIND } from '../src/render/floorMarks.js';
import { prepareMobileOpeningFirstPicture } from '../src/render/pipelineReadiness.js';
import {
  collectOpeningSubmissionLeaves,
  combineOpeningProducerCensuses,
  createOpeningProducerCensus,
  createOpeningSubmissionPlan,
  openingProgramSubjectKey,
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

function againOpeningFixture({ floor = false } = {}) {
  const scene = new THREE.Scene();
  const marks = floor ? createFloorMarksSystem(scene) : null;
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
    captureLiveSectorCookStale: () => {
      const serial = state.world.enterSerial;
      return () => serial !== state.world.enterSerial;
    },
    rendererGenerationIsActive: () => true, isRetiredRigidOpaqueBatch: () => false,
    stampProducerReceipt: () => {}, openingSubjectIdentity: (subject) => subject.uuid,
    openingCohort: { capture() {}, snapshot: () => ({}) },
    // The candidate census the renderer runs: every entity root in the room, then its producer census.
    *buildOpeningSubmissionPlanSteps(onCandidate) {
      const candidates = [...owner._meshes].map(([entityId, root]) => (
        { root, role: entityId === 1 ? 'player' : 'opening-entity-root', entityId, includeOffscreen: true }));
      for (const root of marks?.getCompileSubjects() || []) {
        if (collectOpeningSubmissionLeaves(root, { camera }).length) {
          candidates.push({ root, role: 'firstFrameDerivedPool', blocking: true });
        }
      }
      for (const candidate of candidates) onCandidate(candidate.root, candidate, camera);
      const combined = combineOpeningProducerCensuses(candidates.map(({ root }) => (
        createOpeningProducerCensus(root, { includeOffscreen: true }))));
      yield; // As in the sliced producer walk, an earlier root can change before the final capture.
      return createOpeningSubmissionPlan({
        candidates, scene, camera, includeOffscreen: true,
        pooledResourceSubjects: marks?.getCompileSubjects(),
        globalProgramKeys: combined.globalProgramKeys, openingProgramKeys: combined.openingProgramKeys,
        requiredContentHashes: combined.requiredContentHashes, producerCensus: combined,
        producerResourceIdentitySets: combined.resourceIdentitySets,
      });
    },
  });
  // Again: the next run enters the same sector under a new world serial and admission generation.
  const again = () => { state.world.enterSerial++; render.admissionRunGeneration++; };
  const open = (yieldToMain = async () => {}) => prepareMobileOpeningFirstPicture(render, { state, strict: true, yieldToMain });
  return { state, render, place, retire, again, open, marks };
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

test('Again drops a retired buffer and its two maps between the producer walk and capture', async () => {
  const f = againOpeningFixture();
  const player = f.place(1, 'player', 'kestrel', 'player');
  const retired = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({
    map: new THREE.Texture(), normalMap: new THREE.Texture(),
  }));
  player.add(retired);
  const first = await f.open();
  assert.equal(first.plan.textureRefs.length, 2);
  f.again();
  const second = await f.open(() => retired.removeFromParent());
  assert.ok(second.exactOpeningReceipt);
  const { plan } = second;
  assert.equal(plan.resourceIdentityCensusMatches, true);
  assert.deepEqual(plan.producerCensus.resourceIdentitySets, plan.resourceIdentitySets);
  assert.deepEqual(plan.producerCensus.drawLeafIds, [`uuid:${player.children[0].uuid}`]);
  assert.deepEqual(plan.producerCensus.resourceIdentitySets.blockingTextureIds, []);
  assert.deepEqual(plan.residencySubjects, [player.children[0]]);
  assert.equal(first.plan.producerCensus.resourceIdentitySets.blockingTextureIds.length, 2);
});

test('a material signature change with no resource change recaptures its exact program before sealing', async () => {
  const f = againOpeningFixture();
  const leaf = f.place(42, 'wreck', 'wreck_fixture', 'billet').children[0];
  const before = openingProgramSubjectKey(leaf.material);
  const { plan, exactOpeningReceipt } = await f.open(() => { leaf.material.fog = false; });
  assert.ok(exactOpeningReceipt);
  const key = openingProgramSubjectKey(leaf.material);
  assert.notEqual(key, before);
  assert.deepEqual(plan.producerCensus.openingProgramKeys.map(row => row.key), [key]);
  assert.equal(plan.uncoveredProgramLeaf, null);
  assert.equal(f.render.openingPlanCaptureFailure, null);
});

test('a late texture and geometry swap enters the opening warm-up together', async () => {
  const f = againOpeningFixture();
  const leaf = f.place(42, 'wreck', 'wreck_fixture', 'billet').children[0];
  const map = new THREE.Texture();
  const { plan, exactOpeningReceipt } = await f.open(() => {
    leaf.material.map = map;
    leaf.geometry = new THREE.BoxGeometry();
  });
  assert.ok(exactOpeningReceipt);
  assert.equal(plan.resourceIdentityCensusMatches, true);
  assert.deepEqual(plan.textureRefs, [map]);
  assert.equal(plan.residencySubjects[0], leaf);
  assert.deepEqual(plan.producerResourceIdentitySets.geometryBufferIds, [`uuid:${leaf.geometry.uuid}`]);
  assert.deepEqual(plan.producerResourceIdentitySets.blockingTextureIds, [`uuid:${map.uuid}`]);
});

test('a superseded material capture cannot stamp the departed owner', () => {
  const f = againOpeningFixture();
  const leaf = f.place(42, 'wreck', 'wreck_fixture', 'billet').children[0];
  const steps = f.render.captureOpeningSubmissionPlanSteps();
  assert.equal(steps.next().done, false);
  leaf.material.fog = false;
  f.again();
  assert.deepEqual(steps.next(), { done: true, value: null });
  assert.equal(f.render.openingPlanCaptureFailure.reason, 'stale-capture');
  assert.ok(!getLoadSession(f.render).picture.plan);
});

test('second Continue warms the now-visible floor batch with its own verified recipe and atlas', async t => {
  const f = againOpeningFixture({ floor: true });
  const fm = f.marks;
  t.after(() => fm.dispose());
  f.place(1, 'player', 'kestrel', 'player');
  f.place(2, 'wreck', 'wreck_fixture', 'billet');
  const first = await f.open();
  assert.ok(!first.plan.compileSubjects.includes(fm.marksMesh));
  fm.ensureAtlas();
  fm.setActive(true);
  fm.add(FLOOR_MARK_KIND.scrape, 100, 220, 40, 0, 0, 8);
  fm.update(1 / 60, { active: true, lamps: [] });
  f.again();
  const { plan, exactOpeningReceipt } = await f.open();
  assert.ok(exactOpeningReceipt);
  assert.ok(plan.compileSubjects.includes(fm.marksMesh));
  assert.ok(plan.textureRefs.includes(fm.marksMaterial.uniforms.uAtlas.value));
  const boundary = plan.roots.find(root => root.name === 'SF_FloorMarks_Batch').productionBoundary;
  assert.equal(boundary.contentHashVerified, true);
  const key = openingProgramSubjectKey(fm.marksMaterial);
  assert.equal(fm.marksMesh.userData.openingSubmissionPackage.manifest.program, key);
  assert.ok(plan.firstPlayablePipelineSet.admittedProgramKeys.some(row => (
    row.key === key && row.contentHash === boundary.contentHash
  )));
  assert.equal(plan.uncoveredProgramLeaf, null);
  assert.equal(f.render.openingPlanCaptureFailure, null);
});
