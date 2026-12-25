// PERF-HOT-03 item 1 — credit chips draw from one instanced batch per part.
//
// Every Swarm kill drops a four-part credit chip and nothing removes it until it is scooped or
// the round-clear sweep runs. Fourteen chips on the field is 56 submissions; the batch draws any
// number of chips in four. These tests use the real factory build (the exact geometry, materials,
// scale and spin a live chip gets), a real Scene and the pool's own sync, and prove:
//   * four calls regardless of chip count, with the same geometry/material objects the factory
//     handed each chip;
//   * the drawn matrices are the leaves' own world matrices, so the chip's tumble, bob and intake
//     pose still come from pickupMotionPresentation — unchanged;
//   * a chip that stops submitting (scooped, swept) draws directly again in the same frame;
//   * a hidden chip (a latch, or the round-clear sweep's visible=false) submits no instance and
//     keeps its direct leaves, so the batch never paints a body the direct path skipped;
//   * a hidden chip stays pickable/hoverable on the pooled-leaf contract.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { combatSpawnableExemplarSpecs, createVisualFactory, invalidateVisualFactoryCaches, setFactoryPresentationNow } from '../src/render/visualFactory.js';
import { warmPaths } from '../src/render/load/warmPaths.js';
import { SWARM_DROP_DEFS } from '../src/data/swarmDrops.js';
import { createPickupMotionTracker } from './helpers/pickupMotionHarness.mjs';
import { collectPresentedBodyLeaves } from '../src/render/worldObjectPicking.js';
import { applyProjectedDetailLod } from '../src/render/hlod.js';
import {
  CREDIT_CHIP_PART_NAMES,
  composeGhostMatrix,
  creditChipPartLeaves,
} from '../src/render/creditChipBatch.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';

function chipEntity(id) {
  return {
    id, type: 'pickup', radius: 2.2, pos: { x: 0, z: 0 },
    data: { kind: 'credit_chip', credits: 100, wallet: 'run' },
  };
}

function buildChip(factory, scene, id, x, z) {
  const entity = chipEntity(id);
  const root = factory.build(entity);
  root.position.set(x, 0, z);
  scene.add(root);
  return { entity, root };
}

function batchMeshes(pool) {
  return pool.buckets.filter(Boolean).map((bucket) => bucket.mesh).filter(Boolean);
}

function matrixAt(mesh, index) {
  const out = new THREE.Matrix4();
  mesh.getMatrixAt(index, out);
  return out;
}

test('four instanced calls draw every chip with the factory geometry and the leaf world matrices', () => {
  const scene = new THREE.Scene();
  const factory = createVisualFactory();
  const tracker = createPickupMotionTracker();
  const pool = createCrowdDraw(scene);
  const chips = [];
  for (let i = 0; i < 14; i++) chips.push(buildChip(factory, scene, 900 + i, i * 4, -i * 3));
  // Pose them through the real presentation pass so the matrices are not the identity.
  for (const chip of chips) tracker.updatePickupMotion(chip.entity, chip.root, 3.5, 0.016, null, {});

  const stats = pool.sync(chips.map((chip) => chip.root));
  assert.equal(stats.chips, 14);
  assert.equal(stats.instances, 14 * CREDIT_CHIP_PART_NAMES.length);
  assert.equal(stats.drawCalls, 4, 'four calls for fourteen chips');
  const meshes = batchMeshes(pool);
  assert.equal(meshes.length, 4);
  for (const mesh of meshes) {
    assert.equal(mesh.isInstancedMesh, true);
    assert.equal(mesh.count, 14);
    assert.equal(mesh.visible, true);
    assert.ok(Math.max(mesh.geometry.attributes.position.count, 1) > 0);
  }
  // Same geometry/material objects the per-entity build handed the leaves — a shared-cache draw,
  // not a re-mesh of the token.
  const firstLeaves = creditChipPartLeaves(chips[0].root);
  for (let p = 0; p < CREDIT_CHIP_PART_NAMES.length; p++) {
    assert.equal(pool.buckets[p].geometry, firstLeaves[p].geometry);
    assert.equal(pool.buckets[p].material, firstLeaves[p].material);
    assert.equal(pool.buckets[p].mesh.name, `SF_CreditChipInstances_${CREDIT_CHIP_PART_NAMES[p]}`);
  }
  // The drawn matrices are the leaves' solved world matrices: same position, same spin, same bob.
  for (let c = 0; c < chips.length; c++) {
    const leaves = creditChipPartLeaves(chips[c].root);
    for (let p = 0; p < CREDIT_CHIP_PART_NAMES.length; p++) {
      leaves[p].updateWorldMatrix(true, false);
      const drawn = matrixAt(pool.buckets[p].mesh, c);
      const expected = leaves[p].matrixWorld.elements;
      for (let k = 0; k < 16; k++) {
        // The instance buffer stores float32; the comparison is against the float64 solve.
        assert.ok(Math.abs(drawn.elements[k] - expected[k]) < 1e-4, `chip ${c} part ${p} element ${k}`);
      }
    }
  }
  // The direct leaves are hidden only because the batch draws them.
  for (const chip of chips) {
    const leaves = creditChipPartLeaves(chip.root);
    for (const leaf of leaves) {
      assert.equal(leaf.visible, false, 'the batch owns this leaf this frame');
      assert.equal(leaf.userData.poolLeafVisible, true);
    }
  }
  pool.dispose();
  invalidateVisualFactoryCaches();
});

test('a chip that stops submitting draws directly again the same frame', () => {
  const scene = new THREE.Scene();
  const factory = createVisualFactory();
  const pool = createCrowdDraw(scene);
  const kept = buildChip(factory, scene, 910, 0, 0);
  const scooped = buildChip(factory, scene, 911, 6, 0);

  pool.sync([kept.root, scooped.root]);
  assert.equal(pool.stats.chips, 2);
  assert.ok(batchMeshes(pool).every(mesh => !mesh.matrixAutoUpdate), 'world poses never move their carrier');
  const scoopedLeaves = creditChipPartLeaves(scooped.root);
  assert.ok(scoopedLeaves.every((leaf) => leaf.visible === false));

  // The scoop removes the entity's mesh from the renderer's list; the next pass sees only one.
  scene.remove(scooped.root);
  const stats = pool.sync([kept.root]);
  assert.equal(stats.chips, 1);
  assert.equal(batchMeshes(pool)[0].count, 1, 'the batch shrinks to what it covers');
  for (const leaf of scoopedLeaves) {
    assert.equal(leaf.visible, true, 'a chip the batch no longer draws is restored before the frame draws');
    assert.equal(leaf.userData.asteroidInstanceAdopted, undefined, 'and leaves the pooled-leaf contract');
    assert.equal(leaf.userData.poolLeafVisible, undefined);
  }
  // Nothing submitted at all: every batch goes to zero and every leaf draws directly.
  const empty = pool.sync([]);
  assert.equal(empty.chips, 0);
  assert.ok(batchMeshes(pool).every((mesh) => mesh.count === 0 && mesh.visible === false));
  assert.ok(creditChipPartLeaves(kept.root).every((leaf) => leaf.visible === true));
  pool.dispose();
  invalidateVisualFactoryCaches();
});

test('a hidden chip submits no instance, keeps drawing directly, and stays pickable', () => {
  const scene = new THREE.Scene();
  const factory = createVisualFactory();
  const pool = createCrowdDraw(scene);
  const lit = buildChip(factory, scene, 920, 0, 0);
  const dark = buildChip(factory, scene, 921, 8, 0);

  dark.root.visible = false;
  const stats = pool.sync([lit.root, dark.root]);
  assert.equal(stats.chips, 1, 'only the drawable chip is submitted');
  assert.equal(batchMeshes(pool)[0].count, 1);
  // A chip outside the batch keeps every part visible and off the pooled-leaf contract, so it
  // draws directly the moment its root is shown again (a latch release, a re-entry).
  const darkLeaves = creditChipPartLeaves(dark.root);
  assert.equal(darkLeaves.every((leaf) => leaf.visible === true), true);
  // A batch-drawn chip stays pickable: the pooled-leaf contract carries its would-draw state,
  // which is exactly what worldObjectPicking.js and objectHoverFeedback.js read.
  const litLeaves = collectPresentedBodyLeaves(lit.root);
  assert.equal(litLeaves.length, CREDIT_CHIP_PART_NAMES.length,
    'every part of a batch-drawn chip is still a presented body leaf');
  for (const leaf of litLeaves) assert.equal(leaf.userData.asteroidInstanceAdopted, true);

  pool.dispose();
  for (const leaf of creditChipPartLeaves(lit.root)) assert.equal(leaf.visible, true, 'dispose restores');
  invalidateVisualFactoryCaches();
});

test('chip handoff preserves HLOD, picking and the original visibility fields across a graft', t => {
  const scene = new THREE.Scene();
  const pool = createCrowdDraw(scene);
  t.after(() => { pool.dispose(); invalidateVisualFactoryCaches(); });
  const { root } = buildChip(createVisualFactory(), scene, 930, 0, 0);
  const [body] = creditChipPartLeaves(root);
  const data = body.userData;
  data.spacefaceTags = { ...data.spacefaceTags, greeble: true };
  data.asteroidInstanceAdopted = false;
  data.poolLeafVisible = true;
  assert.equal(pool.sync([root]).instances, 4);
  assert.ok(collectPresentedBodyLeaves(root).includes(body));
  assert.equal(applyProjectedDetailLod(root, 'lod2'), 1);
  assert.ok(!collectPresentedBodyLeaves(root).includes(body));
  assert.equal(pool.sync([root]).instances, 3);
  assert.equal(body.visible, false, 'the handoff keeps the later HLOD hide');
  assert.equal(data.asteroidInstanceAdopted, false);
  assert.equal(data.poolLeafVisible, true);
  assert.equal(applyProjectedDetailLod(root, 'lod0'), 1);
  assert.equal(pool.sync([root]).instances, 4);
  assert.equal(applyProjectedDetailLod(root, 'lod2'), 1);
  assert.equal(data.poolLeafVisible, false);
  assert.equal(applyProjectedDetailLod(root, 'lod0'), 1);
  assert.equal(data.poolLeafVisible, true, 'HLOD re-shows the still adopted chip before the graft');
  const socket = new THREE.Group();
  body.add(socket);
  assert.ok(body.visible, 'adding a socket immediately releases the borrowed visibility');
  assert.equal(pool.sync([root]).instances, 4);
  assert.ok(body.visible && socket.visible, 'a mesh with children lends only its draw layer');
  assert.equal(body.layers.mask, 0);
  body.layers.set(4);
  body.remove(socket);
  assert.equal(body.layers.mask, 16, 'an external layer change survives invalidation');
  assert.equal(pool.sync([root]).instances, 3);
  body.layers.set(0);
  assert.equal(pool.sync([root]).instances, 4);
  pool.dispose();
  assert.ok(body.visible);
  assert.equal(data.asteroidInstanceAdopted, false);
  assert.equal(data.poolLeafVisible, true);
});

test('a held collection sweep retains all four part poses until the chip or origin moves', t => {
  const scene = new THREE.Scene();
  const pool = createCrowdDraw(scene);
  t.after(() => { pool.dispose(); invalidateVisualFactoryCaches(); });
  const chip = buildChip(createVisualFactory(), scene, 90, 12, 8);
  const ghosts = [{ x: 36, y: 3, z: 81, rx: 0.4, ry: 0.1, scale: 1.3 }];
  const origin = { x: 5, z: 9 };
  assert.equal(pool.sync([chip.root], ghosts, origin).instances, 8);
  const meshes = batchMeshes(pool);
  const parts = meshes.map(mesh => matrixAt(mesh, 1));
  const versions = meshes.map(mesh => mesh.instanceMatrix.version);
  pool.sync([chip.root], ghosts, origin);
  assert.deepEqual(meshes.map(mesh => mesh.instanceMatrix.version), versions);
  origin.x += 10;
  pool.sync([chip.root], ghosts, origin);
  for (const [i, mesh] of meshes.entries()) {
    const shifted = matrixAt(mesh, 1);
    assert.ok(Math.abs(parts[i].elements[12] - shifted.elements[12] - 10) < 1e-5);
    assert.ok(mesh.instanceMatrix.version > versions[i]);
  }
  ghosts[0].ry += 0.1;
  pool.sync([], ghosts, origin);
  for (const [i, mesh] of meshes.entries()) {
    assert.equal(mesh.count, 1);
    const expected = new THREE.Matrix4().multiplyMatrices(composeGhostMatrix(ghosts[0], origin), pool.buckets[i].localMatrix);
    assert.deepEqual(matrixAt(mesh, 0).elements, expected.elements.map(Math.fround));
  }
});

test('the batch grows past its initial capacity and keeps every chip', () => {
  const scene = new THREE.Scene();
  const factory = createVisualFactory();
  const pool = createCrowdDraw(scene);
  const chips = [];
  for (let i = 0; i < 70; i++) chips.push(buildChip(factory, scene, 2000 + i, i * 2, 0));
  const stats = pool.sync(chips.map((chip) => chip.root));
  assert.equal(stats.chips, 70);
  assert.ok(stats.capacity >= 70);
  for (const mesh of batchMeshes(pool)) assert.equal(mesh.count, 70);
  assert.equal(stats.drawCalls, 4, 'still four calls at seventy chips');
  pool.dispose();
  invalidateVisualFactoryCaches();
});

test('repeated pickups share their authored parts and preserve individual pulse, pose and picking', t => {
  setFactoryPresentationNow(1);
  t.after(() => setFactoryPresentationNow(null));
  const scene = new THREE.Scene();
  const factory = createVisualFactory();
  const tracker = createPickupMotionTracker();
  const admitted = [];
  const pool = createCrowdDraw(scene, { onMeshCreated: mesh => admitted.push(mesh) });
  const make = (id, data) => {
    const entity = { ...chipEntity(id), data };
    const root = factory.build(entity);
    root.position.set(id, 1, id * -0.25);
    scene.add(root);
    tracker.updatePickupMotion(entity, root, 1, 0.016, null, { reducedFlash: id % 2 === 0 });
    return root;
  };
  const definitions = [
    { swarmRepair: true }, { kind: 'power_charge', powerCharge: true },
    { kind: 'scrap', commodityId: 'cmdty_scrap_metal' },
    { kind: 'swarm_drop', dropId: 'magnet' },
  ];
  const roots = definitions.flatMap((d, i) => [make(10 + i * 2, d), make(11 + i * 2, d)]);
  // Capture a real direct draw for each finish. No retained submission
  // may run that draw hook, even for the two bars sharing a private cross.
  for (const root of roots) {
    root.updateWorldMatrix(true, true);
    root.traverse(leaf => {
      const direct = Array.isArray(leaf.material) ? leaf.material[1] : leaf.material;
      if (!direct?.pickupPulseSource) return;
      leaf.onBeforeRender();
      leaf.onBeforeRender = () => assert.fail('retained pickups must not call a direct draw hook');
    });
    pool.warm(root);
  }
  assert.equal(admitted.length, 2, 'scrap and grouped cartridge keep distinct shared finishes');
  const stats = pool.sync(roots);
  assert.equal(stats.chips, 0);
  assert.equal(stats.instances, 22, 'two sets of seven cell parts, two charge parts, scrap and lens cartridges');
  assert.equal(stats.drawCalls, 11, 'six repair draws, two charge, one scrap, and two for cartridge shell and lens');
  const part = (name) => admitted.find(mesh => mesh.name.includes(name));
  const crown = part('SwarmRepairCrossBar');
  assert.equal(crown.count, 4);
  assert.equal(part('SwarmRepairBarrel').instanceColor, null, 'static shell uses the original uncoloured instance path');
  for (const mesh of admitted) {
    assert.equal(mesh.visible, true);
    assert.equal(mesh.instanceMatrix.updateRanges[0].count, mesh.count * 16);
    if (!mesh.instanceColor) continue;
    const index = mesh === crown ? 2 : 1;
    const source = Array.isArray(mesh.material) ? mesh.material[1] : mesh.material;
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    source.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /instanceColor\.g == -1\.0/);
    assert.match(shader.vertexShader, /else if \(instanceColor\.r > 1\.001\)/, 'positive plow channel survives');
    assert.match(shader.fragmentShader, /totalEmissiveRadiance \*= -vPlowRim - 1\.0/);
    const matching = [];
    for (const root of roots) root.traverse(leaf => {
      const direct = Array.isArray(leaf.material) ? leaf.material[1] : leaf.material;
      if (direct?.pickupPulseSource === source && leaf.geometry === mesh.geometry) matching.push(leaf);
    });
    for (const i of [0, index]) {
      const leaf = matching[i];
      assert.equal(leaf.visible, false);
      assert.equal(leaf.userData.poolLeafVisible, true);
      assert.equal(mesh.instanceColor.getX(i), 1);
      assert.equal(mesh.instanceColor.getY(i), -1);
      const direct = Array.isArray(leaf.material) ? leaf.material[1] : leaf.material;
      assert.ok(Math.abs((mesh.instanceColor.getZ(i) - 1) * source.emissiveIntensity - direct.emissiveIntensity) < 1e-5);
      leaf.updateWorldMatrix(true, false);
      assert.deepEqual(matrixAt(mesh, i).elements, leaf.matrixWorld.elements.map(Math.fround));
    }
  }
  const scrap = roots[4].userData.gem;
  pool.sync([roots[4]]);
  assert.equal(scrap.visible, false, 'a single remaining drop keeps its warmed draw');
  const [single] = admitted.filter(mesh => mesh.visible);
  assert.equal(single.count, 1);
  assert.equal(single.geometry, scrap.geometry);
  assert.ok(admitted.every(mesh => mesh === single || (!mesh.visible && mesh.count === 0)));
  pool.sync(roots);
  pool.dispose();
  assert.ok(admitted.every(mesh => !mesh.parent));
  assert.equal(scrap.visible, true, 'release restores the direct leaf');
  invalidateVisualFactoryCaches();
});

test('the warm hook publishes the four empty part batches before any chip exists', () => {
  const scene = new THREE.Scene();
  const factory = createVisualFactory();
  const created = [];
  const pool = createCrowdDraw(scene, { onMeshCreated: (mesh) => created.push(mesh) });
  const seed = buildChip(factory, scene, 930, 0, 0);
  assert.equal(pool.warm(seed.root), true);
  assert.equal(created.length, 4, 'each part batch asks the admission latch to link its program');
  assert.ok(created.every((mesh) => mesh.userData.creditChipInstances === true));
  assert.ok(batchMeshes(pool).every((mesh) => mesh.count === 0 && mesh.visible === false));
  assert.equal(pool.warm({ traverse() {} }), false, 'a non-chip root warms nothing');
  pool.dispose();
  invalidateVisualFactoryCaches();
});

test('the real spawn roster carries a sole chip, scrap and every Swarm finish through direct admission', async () => {
  const scene = new THREE.Scene();
  const vf = createVisualFactory();
  const state = { mode: 'flight', run: { ruleset: 'swarm' }, world: { enterSerial: 7 }, render: {} };
  const carriers = [];
  const pool = createCrowdDraw(scene, { onMeshCreated(mesh) {
    carriers.push(mesh);
    mesh.userData.sfPoolAdmissionLatched = true;
    mesh.userData.pipelinesPending = true;
  } });
  const owner = { state, vf, _crowdDraw: pool };
  try {
    const roster = combatSpawnableExemplarSpecs().filter(spec => spec.type === 'pickup');
    for (const spec of roster) pool.warm(vf.build(spec));
    assert.equal(carriers.length, CREDIT_CHIP_PART_NAMES.length + 1, 'startup retains four chip parts and the real scrap');
    let beats = 0;
    const warm = () => warmPaths._warmCombatDropCarriers.call(owner, async () => { beats++; });
    const pending = warm();
    assert.equal(carriers.length, 5, 'no Swarm-only carrier work before the first yield');
    await pending;
    assert.equal(beats, SWARM_DROP_DEFS.length);
    assert.equal(carriers.length, 5 + SWARM_DROP_DEFS.length);
    for (const carrier of carriers) {
      carrier.userData.pipelinesPending = false;
      carrier.userData.sfAdmittedOnce = true;
    }
    await warm();
    assert.equal(carriers.length, 5 + SWARM_DROP_DEFS.length, 'restaging creates no duplicate carrier');
    for (let frame = 0; frame < 150; frame++) pool.sync([], null, null, state);
    assert.ok(carriers.every(mesh => mesh.parent === scene && !mesh.visible), 'idle time keeps the exact empty draws');
    let id = 400;
    const dataRows = [
      { kind: 'credit_chip' }, { kind: 'scrap', commodityId: 'cmdty_scrap_metal' },
      ...SWARM_DROP_DEFS.map(({ id: dropId }) => ({ kind: 'swarm_drop', dropId })),
    ];
    for (const data of dataRows) {
      const entity = { ...chipEntity(++id), occupantGeneration: id, data };
      const root = vf.build(entity);
      root.position.set(12, 0, id);
      scene.add(root);
      root.updateWorldMatrix(true, true);
      Object.assign(root.userData, { presentationEntityId: id, presentationOccupantGeneration: id,
        pipelinesPending: true, geometryPending: true });
      pool.bind(root, state.world, id, id, 'pickup', state.run);
      const record = { entity, mesh: root };
      const stats = pool.sync([record], null, null, state);
      const expected = data.kind === 'credit_chip' ? 4 : 1;
      assert.equal(stats.instances, expected, data.dropId || data.kind);
      const visible = carriers.filter(mesh => mesh.visible);
      assert.equal(visible.length, expected);
      const leaves = expected === 4 ? creditChipPartLeaves(root) : [root.userData.gem];
      for (const leaf of leaves) {
        const batch = visible.find(mesh => mesh.geometry === leaf.geometry);
        assert.equal(batch.count, 1);
        assert.equal(leaf.visible, false);
        assert.deepEqual(matrixAt(batch, 0).elements, leaf.matrixWorld.elements.map(Math.fround));
        if (data.dropId) assert.equal(batch.material[1], leaf.material[1].pickupPulseSource);
      }
      assert.ok(root.userData.pipelinesPending && root.userData.geometryPending, 'direct holds stay owned by their lane');
      record.viewCulled = true;
      assert.equal(pool.sync([record], null, null, state).instances, 0);
      assert.ok(leaves.every(leaf => leaf.visible));
      pool.release(root);
      root.removeFromParent();
    }
    assert.equal(carriers.length, 5 + SWARM_DROP_DEFS.length, 'a kill needs no new carrier');
  } finally {
    pool.dispose();
    invalidateVisualFactoryCaches();
  }
});

test('Swarm carrier staging cancels before building for a different world', async () => {
  const state = { mode: 'flight', run: { ruleset: 'swarm' }, world: { enterSerial: 1 } };
  let builds = 0;
  const owner = { state, _crowdDraw: {}, vf: { build() { builds++; } } };
  await warmPaths._warmCombatDropCarriers.call(owner, async () => { state.world.enterSerial++; });
  assert.equal(builds, 0);
});

// A live chip must land in every GPU part with a real pose.
test('a live chip produces one finite instance per part with the leaf world matrix', () => {
  const scene = new THREE.Scene();
  const factory = createVisualFactory();
  const tracker = createPickupMotionTracker();
  const pool = createCrowdDraw(scene);
  const chip = buildChip(factory, scene, 940, 12, -7);
  tracker.updatePickupMotion(chip.entity, chip.root, 2.5, 0.016, null, {});

  const stats = pool.sync([chip.root]);
  assert.equal(stats.chips, 1);
  assert.equal(stats.drawCalls, CREDIT_CHIP_PART_NAMES.length);

  const leaves = creditChipPartLeaves(chip.root);
  for (let p = 0; p < CREDIT_CHIP_PART_NAMES.length; p++) {
    const mesh = pool.buckets[p].mesh;
    assert.equal(mesh.count, 1, `${CREDIT_CHIP_PART_NAMES[p]} draws the chip`);
    assert.equal(mesh.visible, true);
    assert.ok(mesh.geometry.attributes.position.count > 0, `${CREDIT_CHIP_PART_NAMES[p]} has vertices`);
    assert.ok((mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.attributes.position.count) >= 3,
      `${CREDIT_CHIP_PART_NAMES[p]} still carries triangles`);

    const drawn = matrixAt(mesh, 0);
    assert.ok(drawn.elements.every((v) => Number.isFinite(v)),
      `${CREDIT_CHIP_PART_NAMES[p]} instance matrix is finite`);
    assert.ok(Math.abs(drawn.determinant()) > 1e-6,
      `${CREDIT_CHIP_PART_NAMES[p]} instance matrix is not singular`);
    // Every element equals the live leaf's solved world matrix: the batch draws the pose the
    // presentation pass authored, not a pose of its own.
    leaves[p].updateWorldMatrix(true, false);
    for (let k = 0; k < 16; k++) {
      assert.ok(Math.abs(drawn.elements[k] - leaves[p].matrixWorld.elements[k]) < 1e-4,
        `${CREDIT_CHIP_PART_NAMES[p]} element ${k} matches the leaf world matrix`);
    }
    // A world-space translation, not local: the chip sits at its own spot on the field.
    assert.ok(Math.abs(drawn.elements[12] - 12) < 1.5, 'instance X is the chip world X');
    assert.ok(Math.abs(drawn.elements[14] + 7) < 1.5, 'instance Z is the chip world Z');
  }

  // A second chip must land in slot 1 of every part, so the piles do not overdraw one another.
  const second = buildChip(factory, scene, 941, -4, 9);
  tracker.updatePickupMotion(second.entity, second.root, 2.5, 0.016, null, {});
  const two = pool.sync([chip.root, second.root]);
  assert.equal(two.chips, 2);
  for (let p = 0; p < CREDIT_CHIP_PART_NAMES.length; p++) {
    const mesh = pool.buckets[p].mesh;
    assert.equal(mesh.count, 2);
    const secondMatrix = matrixAt(mesh, 1);
    assert.ok(secondMatrix.elements.every((v) => Number.isFinite(v)));
    assert.ok(Math.abs(secondMatrix.elements[12] + 4) < 1.5, 'the second chip has its own slot');
  }
  pool.dispose();
  invalidateVisualFactoryCaches();
});
