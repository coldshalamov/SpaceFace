import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import * as THREE from 'three';
import { observeBootWork } from '../src/core/bootWork.js';

import { openingProgramSubjectKey } from '../src/render/openingSubmissionPlan.js';
import {
  admitOpeningUnitsAcrossSlices,
  materialHasCompiledProgram,
  openingColorCompileUnit,
  readyOpeningTouchGroup,
  touchSubjectOnExactTarget,
  uniqueAdmissionUnits,
  withOnlySubjectsDrawable,
} from '../src/render/residencyManager.js';
import {
  createPackageDetachManifest,
  detachPackageGeometry,
  detachPackageTexture,
  detachedGeometryUploadPending,
  dropPackageDetachManifest,
  isPackageTextureDetached,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';
import { openingCompileIssueKey } from '../src/render/runtime/openingAdmissionPlanning.js';
import { revealSubjectForCompile, revealSubjectWithAncestors } from '../src/render/compilePresentSlice.js';
import { beginScenePipelineReadinessBatch, compileScenePipelinesForRenderTarget } from '../src/render/pipelineReadiness.js';

test('opening draws share ready leaves only up to the first cold link or structural root', () => {
  const subjects = Array.from({ length: 15 }, () => new THREE.Mesh());
  const cold = subjects[4];
  subjects[9].add(new THREE.PointLight());
  const at = leaf => ({ status: leaf === cold ? 'linking' : 'ready', program: leaf.material });
  const group = start => readyOpeningTouchGroup(subjects, start, at(subjects[start]), at);
  assert.deepEqual(group(0).leaves, subjects.slice(0, 4));
  assert.deepEqual(group(0).programs, subjects.slice(0, 4).map(leaf => leaf.material));
  assert.equal(group(3), null);
  assert.equal(group(4), null);
  assert.deepEqual(group(5).leaves, subjects.slice(5, 9));
  assert.equal(group(9), null);
  assert.equal(group(14), null);
});

test('loading color batches share lighting setup while preserving exact leaf order and ownership', () => {
  const scene = new THREE.Scene();
  const parent = new THREE.Group();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  scene.add(parent);
  const leaf = () => new THREE.Mesh(geometry, material);
  const leaves = Array.from({ length: 29 }, leaf);
  const dormant = new THREE.InstancedMesh(geometry, material, 1);
  dormant.count = 0;
  const withLight = leaf();
  withLight.add(new THREE.PointLight());
  const hidden = leaf();
  hidden.visible = false;
  const order = [...leaves.slice(0, 25), dormant, withLight, hidden, ...leaves.slice(25)];
  parent.add(...order);
  const walked = [];
  const spans = [];
  let calls = 0;
  for (let index = 0; index < order.length;) {
    const { subject, end, reveal } = openingColorCompileUnit(order, index);
    calls += 1;
    spans.push(end - index);
    if (end === index + 1) assert.equal(subject, order[index]);
    else assert.ok(subject.parent === null && subject.children.length === 0);
    const restore = reveal ? revealSubjectForCompile(subject) : null;
    try {
      subject.traverse(object => {
        if (!object.isMesh) return;
        assert.equal(object.visible, true);
        if (object === dormant) assert.equal(object.count, 1);
        if (object === withLight) assert.equal(subject, withLight);
        walked.push(object);
      });
    } finally {
      restore?.();
    }
    index = end;
  }
  assert.equal(calls, 5, 'hidden and dormant leaves share lighting setup without including the light owner');
  assert.deepEqual(spans, [12, 12, 2, 1, 5]);
  assert.deepEqual(walked, order);
  assert.deepEqual(parent.children, order);
  assert.ok(order.every(subject => subject.parent === parent));
  assert.equal(dormant.count, 0);
  assert.equal(hidden.visible, false);
});

test('duplicate program indices coalesce progress and retain their ordered first draws', async () => {
  const renderer = {};
  const subjects = Array.from({ length: 6 }, (_, index) => ({ index, key: index < 3 ? 'a' : 'b' }));
  const progress = [];
  const started = [];
  const settle = [];
  const drawn = [];
  const stop = observeBootWork(receipt => {
    if (receipt.owner === renderer && receipt.kind === 'programs') progress.push(receipt.completed);
  });
  try {
    const result = await admitOpeningUnitsAcrossSlices({
      units: { programSubjects: subjects }, renderer, strict: true,
      issueKeyFor: subject => subject.key,
      beginReadinessBatch: () => ({
        drain() { for (const finish of settle) finish(); return { programs: 0 }; },
        close() {},
      }),
      compileOne: subject => {
        started.push(subject.index);
        return new Promise(resolve => settle.push(() => resolve({ representative: subject.index })));
      },
      touchOne: subject => { drawn.push(subject.index); return { skipped: false }; },
    });
    assert.deepEqual(started, [0, 3]);
    assert.equal(result.issueDedupeSkips, 4);
    assert.equal(result.touched, 6);
    assert.deepEqual(drawn, [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(result.results.map(row => row.compiled.representative ?? row.compiled.reason),
      [0, 'program-signature-covered', 'program-signature-covered', 3,
        'program-signature-covered', 'program-signature-covered']);
    assert.deepEqual(progress, [0, 2, 4, 5, 6]);
  } finally {
    stop();
  }
});

test('the last opening leaf joins the shared drain after its already-complete environment stamp', async () => {
  const subject = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const events = [];
  const properties = {};
  const gl = { isContextLost: () => false, isProgram: () => true };
  const program = { program: {}, isReady: () => { events.push('ready'); return true; } };
  const renderer = {
    domElement: new EventTarget(), getContext: () => gl,
    extensions: { get: () => ({}) }, properties: { get: () => properties },
    getRenderTarget: () => null, setRenderTarget() {},
    compileAsync() { assert.fail('the ordinary parallel link uses synchronous issue'); },
    compile() {
      events.push('issue');
      properties.currentProgram = program;
      return new Set([subject.material]);
    },
  };
  const stampEnvironment = async () => { events.push('stamp'); };
  try {
    const admission = await admitOpeningUnitsAcrossSlices({
      units: { programSubjects: [subject] }, renderer,
      beginReadinessBatch() {
        const batch = beginScenePipelineReadinessBatch(renderer);
        return {
          ...batch,
          async drain(options) {
            events.push('drain');
            const result = await batch.drain(options);
            events.push('drained');
            return result;
          },
        };
      },
      async compileOne(leaf, options) {
        await stampEnvironment();
        return compileScenePipelinesForRenderTarget(renderer, {}, leaf, {}, leaf, options);
      },
      touchOne() { events.push('touch'); return { skipped: false }; },
    });
    assert.equal(admission.touched, 1);
    assert.deepEqual(events, ['stamp', 'issue', 'drain', 'ready', 'drained', 'touch']);
  } finally {
    subject.geometry.dispose();
    subject.material.dispose();
  }
});

test('a timed-out readiness batch does not touch pending programs and permits a later retry', async () => {
  const subject = { material: { uuid: 'pending-material' }, geometry: { uuid: 'pending-geometry' } };
  const gl = { isContextLost: () => false };
  let ready = false;
  const program = { program: {}, isReady: () => ready };
  let touches = 0;
  let batch;
  let waiterResult;
  const run = (strict = false) => admitOpeningUnitsAcrossSlices({
    subjects: [subject], deadlineMs: 100, strict,
    beginReadinessBatch: () => {
      batch = beginScenePipelineReadinessBatch();
      return { ...batch, drain: () => batch.drain({ timeoutMs: 0 }) };
    },
    compileOne: () => new Promise((resolve) => {
      assert.equal(batch.join(gl, [program], (result) => { waiterResult = result; resolve(result); }), true);
    }),
    touchOne: () => { touches++; },
  });
  const result = await run();
  assert.equal(result.incomplete, true);
  assert.equal(waiterResult.readinessTimedOut, true);
  assert.equal(result.touched, 0);
  assert.equal(touches, 0);
  await assert.rejects(run(true), /readiness drain did not settle/);
  assert.equal(touches, 0);
  ready = true;
  const retry = await run();
  assert.equal(retry.incomplete, false);
  assert.equal(touches, 1);
});

test('compile issue key distinguishes onBeforeCompile bodies a sampled fingerprint would merge', () => {
  // Two patches with identical length and identical first/middle/last chars: three's program
  // cache reads the FULL customProgramCacheKey() (the default returns onBeforeCompile
  // source), so these link separately — a partial fingerprint would merge them and skip the
  // compile the round then pays mid-flight.
  const makePatch = (mid) => {
    // Same length, same first/last/middle char, different body content.
    const body = mid === 'a'
      ? 'shader.uniforms.uA.value += 0.0;'
      : 'shader.uniforms.uB.value += 0.0;';
    return new Function('shaderobject', 'renderer', body);
  };
  const patchA = makePatch('a');
  const patchB = makePatch('b');
  const srcA = patchA.toString();
  const srcB = patchB.toString();
  assert.equal(srcA.length, srcB.length);
  assert.equal(srcA[0], srcB[0]);
  assert.equal(srcA[srcA.length >> 1], srcB[srcB.length >> 1]);
  assert.equal(srcA[srcA.length - 1], srcB[srcB.length - 1]);

  const geo = new THREE.BoxGeometry();
  const matA = new THREE.MeshStandardMaterial();
  const matB = new THREE.MeshStandardMaterial();
  matA.onBeforeCompile = patchA;
  matB.onBeforeCompile = patchB;
  const meshA = new THREE.Mesh(geo, matA);
  const meshB = new THREE.Mesh(geo, matB);
  assert.notEqual(openingCompileIssueKey(meshA), openingCompileIssueKey(meshB));

  const matC = new THREE.MeshStandardMaterial();
  matC.onBeforeCompile = patchA;
  const meshC = new THREE.Mesh(geo, matC);
  assert.equal(openingCompileIssueKey(meshA), openingCompileIssueKey(meshC),
    'identical patch bodies share the issue signature');
});

test('compile issue key covers the r184 object/geometry program flags, not just names', () => {
  const mat = new THREE.MeshStandardMaterial();
  const box = () => new THREE.BoxGeometry();

  const geoRGB = box();
  geoRGB.setAttribute('color', new THREE.BufferAttribute(new Float32Array(72), 3));
  const geoRGBA = box();
  geoRGBA.setAttribute('color', new THREE.BufferAttribute(new Float32Array(96), 4));
  const vertexColored = new THREE.MeshStandardMaterial({ vertexColors: true });
  assert.notEqual(
    openingCompileIssueKey(new THREE.Mesh(geoRGB, vertexColored)),
    openingCompileIssueKey(new THREE.Mesh(geoRGBA, vertexColored)),
    'vertexAlphas splits on color.itemSize 4, so attribute keys carry itemSize');

  const morph1 = box();
  morph1.morphAttributes.position = [new THREE.BufferAttribute(new Float32Array(72), 3)];
  const morph2 = box();
  morph2.morphAttributes.position = [
    new THREE.BufferAttribute(new Float32Array(72), 3),
    new THREE.BufferAttribute(new Float32Array(72), 3),
  ];
  assert.notEqual(
    openingCompileIssueKey(new THREE.Mesh(morph1, mat)),
    openingCompileIssueKey(new THREE.Mesh(morph2, mat)),
    'morphTargetsCount rides the key — a 1-target and 2-target morph link separately');

  assert.notEqual(
    openingCompileIssueKey(new THREE.Mesh(box(), mat)),
    openingCompileIssueKey(new THREE.InstancedMesh(box(), mat, 4)),
    'instancing is a different program from a direct draw');

  const instPlain = new THREE.InstancedMesh(box(), mat, 4);
  const instColor = new THREE.InstancedMesh(box(), mat, 4);
  instColor.setColorAt(0, new THREE.Color(1, 0, 0));
  assert.notEqual(
    openingCompileIssueKey(instPlain), openingCompileIssueKey(instColor),
    'instancingColor is a program flag');

  const instMorph = new THREE.InstancedMesh(box(), mat, 4);
  instMorph.morphTexture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  assert.notEqual(
    openingCompileIssueKey(instPlain), openingCompileIssueKey(instMorph),
    'instancingMorph is a program flag');

  const batchedPlain = new THREE.BatchedMesh(4, 256, 256, mat);
  const batchedColor = new THREE.BatchedMesh(4, 256, 256, mat);
  batchedColor._colorsTexture = new THREE.DataTexture(new Uint8Array(16), 1, 1);
  assert.notEqual(
    openingCompileIssueKey(batchedPlain), openingCompileIssueKey(batchedColor),
    'batchingColor is a program flag');

  const twin = new THREE.Mesh(box(), mat);
  assert.equal(openingCompileIssueKey(twin), openingCompileIssueKey(new THREE.Mesh(box(), mat)),
    'genuinely identical signatures still share the issue key');
  assert.equal(openingCompileIssueKey({ isMesh: true }), null,
    'an unkeyable subject stays null and therefore never dedupes');
});

test('family customProgramCacheKey values do not collapse distinct maps into one opening program', () => {
  const family = () => 'spaceface-common-rock-pbr';
  const mapA = new THREE.Texture();
  mapA.name = 'rock-albedo-a';
  const mapB = new THREE.Texture();
  mapB.name = 'rock-albedo-b';
  const a = new THREE.MeshStandardMaterial({ map: mapA });
  const b = new THREE.MeshStandardMaterial({ map: mapB });
  a.customProgramCacheKey = family;
  b.customProgramCacheKey = family;
  assert.notEqual(openingProgramSubjectKey(a), openingProgramSubjectKey(b));
});

test('unique admission units keep one subject per material and per geometry', () => {
  const shared = new THREE.MeshStandardMaterial();
  const geo = new THREE.BoxGeometry();
  const hull = new THREE.Mesh(geo, shared);
  const wing = new THREE.Mesh(geo, shared);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const units = uniqueAdmissionUnits([hull, wing, canopy]);
  assert.equal(units.materialCount, 2);
  assert.equal(units.geometryCount, 2);
  assert.equal(units.programSubjects.length, 2);
  assert.equal(units.geometrySubjects.length, 2);

  const ready = new Set([shared]);
  const skipped = uniqueAdmissionUnits([hull, wing, canopy], {
    skipReadyMaterial: (material) => ready.has(material),
  });
  assert.equal(skipped.programSubjects.length, 1);
  assert.equal(skipped.programSubjects[0], canopy);
  assert.equal(materialHasCompiledProgram(shared, () => ({ currentProgram: { id: 1 } })), true);
  assert.equal(materialHasCompiledProgram(shared, () => ({})), false);
});

test('unique admission units preserve draw-variant siblings and check target/instancing readiness', () => {
  const shared = new THREE.MeshStandardMaterial();
  const geo = new THREE.BoxGeometry();
  const directA = new THREE.Mesh(geo, shared);
  const directB = new THREE.Mesh(geo, shared);
  const instPlain = new THREE.InstancedMesh(geo, shared, 1);
  const instColored = new THREE.InstancedMesh(geo, shared, 1);
  instColored.setColorAt(0, new THREE.Color(0xffffff));

  const units = uniqueAdmissionUnits([directA, directB, instPlain, instColored]);
  assert.equal(units.materialCount, 1);
  assert.deepEqual(units.programSubjects, [directA, instPlain, instColored]);

  const seenMaterials = new Set();
  const seenGeometries = new Set();
  const partA = uniqueAdmissionUnits([directA, instPlain], {
    start: 0, end: 2, seenMaterials, seenGeometries,
  });
  const partB = uniqueAdmissionUnits([directB, instColored], {
    start: 0, end: 2, seenMaterials, seenGeometries,
  });
  assert.equal(seenMaterials.size, 1);
  assert.deepEqual(partA.programSubjects, [directA, instPlain]);
  assert.deepEqual(partB.programSubjects, [instColored]);

  assert.equal(materialHasCompiledProgram(shared, () => ({
    currentProgram: { id: 1 },
    instancing: false,
    instancingColor: false,
    instancingMorph: false,
    outputColorSpace: 'srgb-linear',
    toneMapping: 0,
  }), instPlain, { linearTarget: true }), false);

  assert.equal(materialHasCompiledProgram(shared, () => ({
    currentProgram: { id: 1 },
    instancing: true,
    instancingColor: false,
    instancingMorph: false,
    outputColorSpace: 'srgb-linear',
    toneMapping: 0,
  }), instColored, { linearTarget: true }), false);

  assert.equal(materialHasCompiledProgram(shared, () => ({
    currentProgram: { id: 1 },
    instancing: true,
    instancingColor: true,
    instancingMorph: false,
    outputColorSpace: 'srgb',
    toneMapping: 0,
  }), instColored, { linearTarget: true }), false);

  assert.equal(materialHasCompiledProgram(shared, () => ({
    currentProgram: { id: 1 },
    instancing: true,
    instancingColor: true,
    instancingMorph: false,
    outputColorSpace: 'srgb-linear',
    toneMapping: 4,
  }), instColored, { linearTarget: true }), false);

  assert.equal(materialHasCompiledProgram(shared, () => ({
    currentProgram: { id: 1 },
    instancing: true,
    instancingColor: true,
    instancingMorph: false,
    outputColorSpace: 'srgb-linear',
    toneMapping: 0,
  }), instColored, { linearTarget: true }), true);
});

test('opening GPU admission compiles and touches one unique subject per yield', async () => {
  const order = [];
  const a = { id: 'a', material: { uuid: 'ma' }, geometry: { uuid: 'ga' } };
  const b = { id: 'b', material: { uuid: 'mb' }, geometry: { uuid: 'gb' } };
  const result = await admitOpeningUnitsAcrossSlices({
    subjects: [a, b],
    compileOne: async (subject) => { order.push(`compile:${subject.id}`); },
    touchOne: (subject) => { order.push(`touch:${subject.id}`); },
    yieldToMain: async () => { order.push('yield'); },
  });
  assert.equal(result.subjects, 2);
  assert.deepEqual(order, ['compile:a', 'touch:a', 'yield', 'compile:b', 'touch:b']);
});

test('a readiness batch issues every compile before the drain, and every touch after it', async () => {
  // `renderer.compile()` under KHR_parallel_shader_compile only STARTS the driver link, so the
  // cohort must reach the driver before the first wait. Two orderings are load-bearing here:
  // no compile may wait on the one before it (that is the 25.8 s serialization this removes), and
  // no touch may run before the drain (a draw against an unlinked program pays the same stall).
  const order = [];
  const a = { id: 'a', material: { uuid: 'ma' }, geometry: { uuid: 'ga' } };
  const b = { id: 'b', material: { uuid: 'mb' }, geometry: { uuid: 'gb' } };
  let drained = false;
  const result = await admitOpeningUnitsAcrossSlices({
    subjects: [a, b],
    beginReadinessBatch: () => ({
      async drain() { order.push('drain'); drained = true; return { contextLost: false }; },
      close() { order.push('close'); },
    }),
    compileOne: (subject) => {
      order.push(`compile:${subject.id}`);
      return Promise.resolve(`compiled:${subject.id}`);
    },
    touchOne: (subject) => {
      assert.equal(drained, true, `touch:${subject.id} ran before the batch drained`);
      order.push(`touch:${subject.id}`);
    },
    yieldToMain: async () => { order.push('yield'); },
  });
  assert.equal(result.subjects, 2);
  assert.equal(result.batched, true);
  assert.deepEqual(order, [
    'compile:a', 'yield', 'compile:b',
    'drain', 'close',
    'touch:a', 'yield', 'touch:b',
  ]);
  assert.deepEqual(result.results.map((entry) => entry.compiled), ['compiled:a', 'compiled:b']);
});

test('a batch that throws mid-issue still closes, so no compile is left suspended', async () => {
  const order = [];
  const a = { id: 'a', material: { uuid: 'ma' }, geometry: { uuid: 'ga' } };
  await assert.rejects(
    admitOpeningUnitsAcrossSlices({
      subjects: [a],
      beginReadinessBatch: () => ({
        async drain() { throw new Error('drain failed'); },
        close() { order.push('close'); },
      }),
      compileOne: () => Promise.resolve(null),
      touchOne: () => { order.push('touch'); },
    }),
    /drain failed/,
  );
  assert.deepEqual(order, ['close'], 'close must run even when the drain throws');
});

test('exact-target touch hides other drawables and restores them', () => {
  const scene = new THREE.Scene();
  const keep = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const other = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(keep, other);
  const rendered = [];
  const renderer = {
    autoClear: true,
    getRenderTarget() { return null; },
    setRenderTarget() {},
    render(targetScene) { rendered.push(targetScene); },
  };
  withOnlySubjectsDrawable(scene, [keep], () => {
    assert.equal(keep.visible, true);
    assert.equal(other.visible, false);
  });
  assert.equal(other.visible, true);
  const receipt = touchSubjectOnExactTarget(renderer, null, keep, {}, scene);
  assert.equal(receipt.skipped, false);
  assert.equal(rendered.length, 1);
  assert.equal(other.visible, true);
});

test('an exact-target touch reaches a subject parked under a hidden holder', () => {
  // The straggler sweep collects pools whose holders are visible:false at cook time. A bare
  // withOnlySubjectsDrawable re-hid a drawable ancestor mid-touch, render() skipped the whole
  // subtree, and the "touch" drew nothing — the program still linked inside the first
  // presented bloomScene. The holder is a Mesh on purpose: only a drawable ancestor exercises
  // the keep-set.
  const scene = new THREE.Scene();
  const holder = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const keep = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const other = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  holder.add(keep);
  scene.add(holder, other);
  holder.visible = false;
  const rendered = [];
  const renderer = {
    autoClear: true,
    getRenderTarget() { return null; },
    setRenderTarget() {},
    render() {
      rendered.push({ holder: holder.visible, keep: keep.visible, other: other.visible });
    },
  };
  const restore = revealSubjectWithAncestors(keep);
  let receipt;
  try {
    receipt = touchSubjectOnExactTarget(renderer, null, keep, {}, scene);
  } finally {
    restore();
  }
  assert.equal(receipt.skipped, false);
  assert.deepEqual(rendered, [{ holder: true, keep: true, other: false }],
    'the revealed chain stays drawable so the subject actually renders');
  assert.equal(holder.visible, false, 'holder hidden again after the touch');
  assert.equal(other.visible, true, 'hidden drawables restored');
});

test('an exact-target touch parks a detached subject in the lighting scene for the draw', () => {
  // Authored ships compile while their composed root is still detached (pre-commit prepare).
  // renderer.render() draws the lighting scene's graph, not the subject — a detached subject's
  // "touch" drew nothing and its bloom-target variant linked inside the first presented frame.
  const scene = new THREE.Scene();
  const other = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(other);
  const detached = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  detached.add(leaf);
  const seenParents = [];
  const renderer = {
    autoClear: true,
    getRenderTarget() { return null; },
    setRenderTarget() {},
    render() {
      seenParents.push({ parentIsScene: detached.parent === scene, leafVisible: leaf.visible });
    },
  };
  const receipt = touchSubjectOnExactTarget(renderer, null, detached, {}, scene);
  assert.equal(receipt.skipped, false);
  assert.deepEqual(seenParents, [{ parentIsScene: true, leafVisible: true }],
    'the parked subject is under the lighting scene during the render');
  assert.equal(detached.parent, null, 'the subject is detached again after the touch');
});

test('an exact-target touch restores a foreign-parented subject after parking it', () => {
  const scene = new THREE.Scene();
  const staging = new THREE.Group();
  const subject = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  staging.add(subject);
  const renderer = {
    autoClear: true,
    getRenderTarget() { return null; },
    setRenderTarget() {},
    render() { assert.equal(subject.parent, scene); },
  };
  touchSubjectOnExactTarget(renderer, null, subject, {}, scene);
  assert.equal(subject.parent, staging, 'the original parent keeps the subject');
});

test('an exact-target touch restores a foreign subject to its original child index', () => {
  // partsLibrary resolves authored nodes through index-based paths (objectPathFromRoot); a
  // park that appends on restore silently renumbers the parent's children and corrupts any
  // path captured before the touch. The restore must splice the subject back where it sat.
  const scene = new THREE.Scene();
  const staging = new THREE.Group();
  const before = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const subject = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const after = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  staging.add(before, subject, after);
  const renderer = {
    autoClear: true,
    getRenderTarget() { return null; },
    setRenderTarget() {},
    render() { assert.equal(subject.parent, scene); },
  };
  const receipt = touchSubjectOnExactTarget(renderer, null, subject, {}, scene);
  assert.equal(receipt.skipped, false);
  assert.deepEqual(staging.children, [before, subject, after],
    'the subject returns to index 1 — not appended at the end');
});

test('an exact-target touch draws a frustum-cullable subject and restores the flag', () => {
  // The touch exists to link the subject's program on the exact target — a subject outside the
  // camera frustum (a parked detached root at its pre-commit pose) would be culled and stay
  // cold. Same contract pipelineReadiness.js and compilePresentSlice.js already keep for their warm draws.
  const scene = new THREE.Scene();
  const holder = new THREE.Group();
  const subject = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  holder.add(subject);
  subject.add(leaf);
  scene.add(holder);
  const seen = [];
  const renderer = {
    autoClear: true,
    getRenderTarget() { return null; },
    setRenderTarget() {},
    render() {
      seen.push({
        holder: holder.frustumCulled,
        subject: subject.frustumCulled,
        leaf: leaf.frustumCulled,
      });
    },
  };
  const receipt = touchSubjectOnExactTarget(renderer, null, subject, {}, scene);
  assert.equal(receipt.skipped, false);
  assert.deepEqual(seen, [{ holder: false, subject: false, leaf: false }],
    'subject subtree and ancestors draw regardless of camera aim');
  assert.equal(holder.frustumCulled, true, 'ancestor culling restored');
  assert.equal(subject.frustumCulled, true, 'subject culling restored');
  assert.equal(leaf.frustumCulled, true, 'leaf culling restored');
});

test('a batched admission touches every issued unit even when the deadline lapses mid-issue', async () => {
  // The brick this removes: an issued-but-never-drawn unit pays its final link/bufferData inside
  // the first presented scene pass. The deadline gates issuing; an issued subject is always
  // drawn. Units the issue loop never reached stay budget-gated — their touch would pay a full
  // blocking link under the shell. The injected clock makes the lapse deterministic.
  const order = [];
  const subjects = ['a', 'b', 'c'].map((id) => ({
    id, material: { uuid: `m${id}` }, geometry: { uuid: `g${id}` },
  }));
  let tick = 0;
  const result = await admitOpeningUnitsAcrossSlices({
    subjects,
    deadlineMs: 5,
    now: () => (tick += 2),
    beginReadinessBatch: () => ({
      async drain() { order.push('drain'); return { contextLost: false }; },
      close() { order.push('close'); },
    }),
    compileOne: (subject) => {
      order.push(`compile:${subject.id}`);
      return Promise.resolve(`compiled:${subject.id}`);
    },
    touchOne: (subject) => { order.push(`touch:${subject.id}`); },
    yieldToMain: async () => {},
  });
  assert.equal(result.issued, 1, 'the clock ran the deadline out after one issue');
  assert.equal(result.touched, 1, 'the issued unit still drew; unissued units stayed gated');
  assert.deepEqual(order, ['compile:a', 'drain', 'close', 'touch:a']);
  assert.deepEqual(result.results.map((entry) => entry.compiled), ['compiled:a']);
});

test('a throwing touch reports the row and still draws the rest of the cohort', async () => {
  const order = [];
  const subjects = ['a', 'b', 'c'].map((id) => ({
    id, material: { uuid: `m${id}` }, geometry: { uuid: `g${id}` },
  }));
  const result = await admitOpeningUnitsAcrossSlices({
    subjects,
    beginReadinessBatch: () => ({
      async drain() { return { contextLost: false }; },
      close() {},
    }),
    compileOne: (subject) => Promise.resolve(`compiled:${subject.id}`),
    touchOne: (subject) => {
      order.push(`touch:${subject.id}`);
      if (subject.id === 'b') throw new Error('touch b failed');
    },
  });
  assert.equal(result.touched, 3, 'a bad touch must not abandon the cohort');
  assert.deepEqual(order, ['touch:a', 'touch:b', 'touch:c']);
  assert.equal(result.results[0].touchError, null);
  assert.match(String(result.results[1].touchError), /touch b failed/);
  assert.equal(result.results[2].touchError, null);
});

for (const grouped of [false, true]) {
  test('non-strict async ' + (grouped ? 'grouped' : 'single') + ' touches finish before advancing and report one rejection', async () => {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const subjects = ['a', 'b', 'c'].map(id => ({ id, material: { uuid: `m${id}` }, geometry: { uuid: `g${id}` } }));
    const order = [];
    const touch = (list) => {
      const id = list.map(subject => subject.id).join('');
      order.push('begin:' + id);
      const result = (async () => {
        if (id.startsWith('a')) await pending;
        order.push('end:' + id);
        if (id.startsWith(grouped ? 'c' : 'b')) throw new Error('injected async touch failure');
        return { skipped: false, id };
      })();
      // Keep the old broken driver from producing an unhandled rejection during the red run;
      // it must still await this original promise and record its rejection exactly once.
      result.catch(() => {});
      return result;
    };
    let settled = false;
    const running = admitOpeningUnitsAcrossSlices({
      subjects,
      beginReadinessBatch: () => ({ async drain() { return { contextLost: false }; }, close() {} }),
      compileOne: async subject => ({ id: subject.id }),
      ...(grouped ? { touchMany: touch, touchBatchSize: 2 } : { touchOne: subject => touch([subject]) }),
      yieldToMain: async () => { order.push('yield'); },
    });
    running.then(() => { settled = true; });
    await nextTurn();
    const touchStart = order.findIndex(step => step.startsWith('begin:'));
    const pendingOrder = order.slice(touchStart);
    const settledBeforeRelease = settled;
    release();
    const result = await running;
    assert.deepEqual(pendingOrder, [grouped ? 'begin:ab' : 'begin:a'],
      'no next touch or phase yield may race a still-pending native touch');
    assert.equal(settledBeforeRelease, false, 'a pending Promise is not a completed admission');
    assert.deepEqual(order.slice(touchStart), grouped
      ? ['begin:ab', 'end:ab', 'yield', 'begin:c', 'end:c']
      : ['begin:a', 'end:a', 'yield', 'begin:b', 'end:b', 'yield', 'begin:c', 'end:c']);
    assert.equal(result.touched, 3);
    const errors = result.results.filter(row => row.touchError);
    assert.equal(errors.length, 1, 'the async failure belongs to one result row');
    assert.match(errors[0].touchError.message, /injected async touch failure/);
    assert.ok(result.results.filter(row => !row.touchError).every(row => row.touched?.skipped === false),
      'successful rows contain actual resolved receipts');
  });
}

test('a grouped touch never straddles the issued boundary', async () => {
  const order = [];
  const subjects = ['a', 'b', 'c'].map((id) => ({
    id, material: { uuid: `m${id}` }, geometry: { uuid: `g${id}` },
  }));
  let tick = 0;
  const result = await admitOpeningUnitsAcrossSlices({
    subjects,
    deadlineMs: 5,
    now: () => (tick += 2),
    beginReadinessBatch: () => ({
      async drain() { return { contextLost: false }; },
      close() {},
    }),
    compileOne: (subject) => Promise.resolve(`compiled:${subject.id}`),
    touchMany: (group) => { order.push(`touch:${group.map((s) => s.id).join('')}`); return group.length; },
    touchBatchSize: 2,
    yieldToMain: async () => {},
  });
  assert.equal(result.issued, 1);
  // Without the clamp, batch [a,b] would draw the never-issued b under the shell.
  assert.deepEqual(order, ['touch:a']);
  assert.equal(result.touched, 1);
});

test('one rejected compile still draws the rest of the issued cohort', async () => {
  // Promise.all used to reject the cohort on one bad compile, skipping every later touch —
  // a single straggler error left the whole settle un-touched and linking in-flight.
  const order = [];
  const subjects = ['a', 'b', 'c'].map((id) => ({
    id, material: { uuid: `m${id}` }, geometry: { uuid: `g${id}` },
  }));
  const result = await admitOpeningUnitsAcrossSlices({
    subjects,
    beginReadinessBatch: () => ({
      async drain() { return { contextLost: false }; },
      close() {},
    }),
    compileOne: (subject) => (subject.id === 'b'
      ? Promise.reject(new Error('compile b failed'))
      : Promise.resolve(`compiled:${subject.id}`)),
    touchOne: (subject) => { order.push(`touch:${subject.id}`); },
  });
  assert.equal(result.touched, 3, 'every issued unit is drawn once');
  assert.deepEqual(order, ['touch:a', 'touch:b', 'touch:c']);
  assert.deepEqual(result.results.map((entry) => entry.compiled),
    ['compiled:a', null, 'compiled:c'], 'the rejected compile records null, not a cohort abort');
});

test('a grouped exact-target touch draws every member in one render and hides only the rest', () => {
  // The loading shell touched thousands of Crucible warm subjects one render each, and every
  // render first hid and restored the whole scene graph (~20 s of a launch). A group shares that
  // walk and the render call; each member must still be the drawable it would be alone.
  const scene = new THREE.Scene();
  const a = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const b = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const other = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(a, b, other);
  const seen = [];
  const renderer = {
    autoClear: true,
    getRenderTarget() { return null; },
    setRenderTarget() {},
    render() { seen.push({ a: a.visible, b: b.visible, other: other.visible }); },
  };
  const receipt = touchSubjectOnExactTarget(renderer, null, [a, b], {}, scene);
  assert.equal(receipt.skipped, false);
  assert.equal(receipt.subjects, 2);
  assert.deepEqual(seen, [{ a: true, b: true, other: false }], 'one render, both members drawn, the rest hidden');
  assert.equal(other.visible, true, 'hidden drawables are restored');
  assert.equal(touchSubjectOnExactTarget(renderer, null, [], {}, scene).skipped, true);
});

function makeExactTargetRenderer(render, submit = () => true) {
  const originalTarget = { name: 'original' };
  let target = originalTarget;
  const renderer = {
    isWebGLRenderer: true,
    autoClear: true,
    info: { render: { calls: 0 } },
    getRenderTarget: () => target,
    setRenderTarget(value) { target = value; },
    render(drawScene, camera) { render(this, drawScene, camera); },
    renderBufferDirect(camera, drawScene, geometry, material, object, group) {
      if (submit(object, group)) this.info.render.calls++;
    },
  };
  return { renderer, originalTarget };
}

test('a scissored color touch reuses the full-scissored live target even with no covered sample', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const target = new THREE.WebGLRenderTarget(1280, 720);
  target.viewport.set(17, 21, 960, 540);
  target.scissor.copy(target.viewport);
  target.scissorTest = true;
  const viewport = target.viewport.toArray();
  const originalScissor = target.scissor.toArray();
  scene.add(mesh);
  const rasterSample = { x: 200, y: 100 };
  let coveredSamples = 0;
  const { renderer, originalTarget } = makeExactTargetRenderer((active, drawScene, drawCamera) => {
    assert.equal(active.getRenderTarget(), target, 'bind the original scene target');
    assert.equal(drawScene, scene);
    assert.equal(drawCamera, camera);
    assert.deepEqual(target.viewport.toArray(), viewport, 'keep the original screen projection');
    assert.equal(target.scissorTest, true);
    assert.deepEqual(target.scissor.toArray(), [496, 290, 1, 1]);
    active.renderBufferDirect(drawCamera, drawScene, mesh.geometry, mesh.material, mesh, null);
  }, () => {
    const { x, y, z: w, w: h } = target.scissor;
    if (!target.scissorTest || (rasterSample.x >= x && rasterSample.x < x + w
      && rasterSample.y >= y && rasterSample.y < y + h)) coveredSamples++;
    return true; // Three counts an issued GL draw even when its scissor rejects every fragment.
  });
  const receipt = touchSubjectOnExactTarget(renderer, target, mesh, camera, scene, { scissorForWarmup: true });

  assert.equal(coveredSamples, 0);
  assert.equal(renderer.info.render.calls, 1);
  assert.equal(receipt.nativeDrawObserved, true);
  assert.equal(receipt.incomplete, false);
  assert.deepEqual(receipt.drawnLeafIds, [mesh.uuid]);
  assert.equal(target.scissorTest, true);
  assert.deepEqual(target.scissor.toArray(), originalScissor);
  assert.deepEqual(target.viewport.toArray(), viewport);
  assert.equal(renderer.getRenderTarget(), originalTarget);
});

test('exact-target touch warms an off-frustum batch and its next live draw reculls', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const batch = new THREE.BatchedMesh(2, 24, 36, material);
  const geometryId = batch.addGeometry(geometry);
  const distant = batch.addInstance(geometryId);
  batch.setMatrixAt(distant, new THREE.Matrix4().makeTranslation(100, 0, -5));
  const hidden = batch.addInstance(geometryId);
  batch.setMatrixAt(hidden, new THREE.Matrix4().makeTranslation(0, 0, -5));
  batch.setVisibleAt(hidden, false);
  batch.sortObjects = false;
  scene.add(batch);

  let failDraw = false;
  const { renderer } = makeExactTargetRenderer((active, drawScene, drawCamera) => {
    if (!batch.visible || batch.geometry == null || !material.visible) return;
    batch.onBeforeRender(active, drawScene, drawCamera, batch.geometry, material);
    if (batch._multiDrawCount > 0) {
      active.renderBufferDirect(drawCamera, drawScene, batch.geometry, material, batch, null);
    }
  }, () => {
    assert.equal(batch._multiDrawCount, 1, 'only the visible instance reaches the draw');
    if (failDraw) throw new Error('batch draw failed');
    return true;
  });

  renderer.render(scene, camera);
  assert.equal(batch._multiDrawCount, 0);
  assert.equal(batch._visibilityChanged, false, 'live culling cached an empty list');
  const receipt = touchSubjectOnExactTarget(renderer, null, batch, camera, scene);
  assert.deepEqual(receipt.drawnLeafIds, [batch.uuid]);
  assert.equal(receipt.skipped, false);
  assert.equal(batch.perObjectFrustumCulled, true);
  assert.equal(batch._visibilityChanged, true);
  renderer.render(scene, camera);
  assert.equal(batch._multiDrawCount, 0);
  assert.equal(renderer.info.render.calls, 1);

  failDraw = true;
  assert.throws(() => touchSubjectOnExactTarget(renderer, null, batch, camera, scene), /batch draw failed/);
  assert.equal(batch.perObjectFrustumCulled, true);
  assert.equal(batch._visibilityChanged, true);
  renderer.render(scene, camera);
  assert.equal(batch._multiDrawCount, 0);

  batch.setVisibleAt(distant, false);
  assert.equal(touchSubjectOnExactTarget(renderer, null, batch, camera, scene).excluded, true);
  batch.visible = false;
  assert.equal(touchSubjectOnExactTarget(renderer, null, batch, camera, scene).excluded, true);
  assert.equal(batch.visible, false);
  batch.visible = true;
  batch.setVisibleAt(distant, true);
  material.visible = false;
  assert.equal(touchSubjectOnExactTarget(renderer, null, batch, camera, scene).excluded, true);
  assert.equal(material.visible, false);

  batch.geometry = null;
  const missing = touchSubjectOnExactTarget(renderer, null, batch, camera, scene);
  assert.equal(missing.reason, 'null-geometry');
  assert.equal(batch.geometry, null);
  assert.equal(batch.visible, true);
  assert.equal(renderer.info.render.calls, 1);
});

test('exact-target touch names excluded leaves by uuid while drawing the live peer', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const live = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  live.name = 'live-peer';
  const ghostMaterial = new THREE.MeshBasicMaterial();
  ghostMaterial.visible = false;
  const ghost = new THREE.Mesh(new THREE.BoxGeometry(), ghostMaterial);
  ghost.name = 'invisible-material-leaf';
  scene.add(live, ghost);
  const { renderer } = makeExactTargetRenderer((active, drawScene, drawCamera) => {
    for (const mesh of [live, ghost]) {
      if (!mesh.visible || !mesh.material.visible) continue;
      active.renderBufferDirect(drawCamera, drawScene, mesh.geometry, mesh.material, mesh, null);
    }
  });

  const receipt = touchSubjectOnExactTarget(renderer, null, [live, ghost], camera, scene);
  assert.deepEqual(receipt.drawnLeafIds, [live.uuid], 'the live peer draws');
  assert.deepEqual(receipt.excludedLeafIds, [ghost.uuid],
    'the excluded leaf is named by uuid, not only by label — strict producers settle units on it');
  assert.equal(receipt.incomplete, false, 'a settled exclusion is not an undrawn subject');
  assert.equal(receipt.skipped, false);
  assert.equal(receipt.excluded, false, 'partial exclusion is not the all-excluded verdict');

  const alone = touchSubjectOnExactTarget(renderer, null, ghost, camera, scene);
  assert.equal(alone.excluded, true);
  assert.deepEqual(alone.excludedLeafIds, [ghost.uuid]);
  assert.deepEqual(alone.drawnLeafIds, []);
});

test('exact-target touch draws a CPU-detached package mesh only on its live GPU copy', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.BoxGeometry();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  scene.add(mesh);
  const contentHash = 'd'.repeat(64);
  const manifest = createPackageDetachManifest({
    assetId: 'fixture.exact-touch-detach', contentHash, resources: [geometry],
  }, {
    redecode: async () => { throw new Error('a live GPU copy needs no decode'); },
    collectResources: () => [geometry],
  });
  const render = (renderer, drawScene, drawCamera) => {
    if (mesh.visible) renderer.renderBufferDirect(drawCamera, drawScene, geometry, mesh.material, mesh, null);
  };
  const { renderer } = makeExactTargetRenderer(render);
  const { renderer: foreign } = makeExactTargetRenderer(render);
  try {
    assert.equal(detachPackageGeometry(geometry, renderer), true);
    assert.equal(geometry.attributes.normal.array.byteLength, 0);
    assert.equal(detachedGeometryUploadPending(geometry, renderer), false);
    const resident = touchSubjectOnExactTarget(renderer, null, mesh, camera, scene);
    assert.deepEqual(resident.drawnLeafIds, [mesh.uuid]);
    assert.equal(resident.skipped, false);
    assert.equal(renderer.info.render.calls, 1);

    assert.equal(detachedGeometryUploadPending(geometry, foreign), true);
    const missing = touchSubjectOnExactTarget(foreign, null, mesh, camera, scene);
    assert.equal(missing.reason, 'exact-color-draw-missing');
    assert.equal(foreign.info.render.calls, 0, 'an unproven context cannot upload empty buffers');
    geometry.dispose();
    const retired = touchSubjectOnExactTarget(renderer, null, mesh, camera, scene);
    assert.equal(retired.reason, 'exact-color-draw-missing');
    assert.equal(renderer.info.render.calls, 1, 'disposed GPU records cannot be reused');
    assert.equal(mesh.visible, true);
  } finally {
    dropPackageDetachManifest(contentHash, manifest);
  }
});

test('exact-target receipt requires a native color draw for each selected drawable', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const target = { name: 'hdr' };
  const root = new THREE.Group();
  root.name = 'selected-root';
  const live = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  live.name = 'live';
  const refused = live.clone();
  refused.name = 'refused';
  root.add(live, refused);
  scene.add(root);
  let refractionOrShadow = false;
  const { renderer, originalTarget } = makeExactTargetRenderer((active, drawScene, drawCamera) => {
    // A genuine draw for the refused child on an intermediate target, and another in
    // a depth/shadow pass, must not stand in for the color draw its guard refuses.
    refractionOrShadow = true;
    active.setRenderTarget({ name: 'transmission' });
    active.renderBufferDirect(drawCamera, drawScene, refused.geometry, refused.material, refused, null);
    active.setRenderTarget(target);
    active.renderBufferDirect(drawCamera, null, refused.geometry, refused.material, refused, null);
    refractionOrShadow = false;
    active.renderBufferDirect(drawCamera, drawScene, live.geometry, live.material, live, null);
    active.renderBufferDirect(drawCamera, drawScene, refused.geometry, refused.material, refused, null);
  }, object => object === live || refractionOrShadow);
  const direct = renderer.renderBufferDirect;
  const receipt = touchSubjectOnExactTarget(renderer, target, root, camera, scene);
  assert.equal(renderer.info.render.calls, 3);
  assert.equal(receipt.skipped, true);
  assert.equal(receipt.incomplete, true);
  assert.equal(receipt.reason, 'exact-color-draw-missing');
  assert.equal(receipt.drawn, 0, 'a sibling on target cannot certify the whole root');
  assert.deepEqual(receipt.drawnLeafIds, [live.uuid]);
  assert.deepEqual(receipt.undrawnSubjects, ['selected-root']);
  assert.equal(renderer.getRenderTarget(), originalTarget);
  assert.equal(renderer.renderBufferDirect, direct);
  assert.equal(renderer.autoClear, true);
});

test('eligible color groups can settle alongside empty and unselected drawables', async () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const root = new THREE.Group();
  const shape = new THREE.BoxGeometry();
  shape.clearGroups();
  shape.addGroup(0, 6, 0);
  shape.addGroup(6, 6, 1);
  shape.setDrawRange(0, 6);
  const live = new THREE.Mesh(shape, [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()]);
  const offLayer = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  offLayer.layers.set(2);
  const empty = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  root.add(live, offLayer, empty);
  scene.add(root);
  const pending = { program: {}, isReady: () => false };
  const { renderer } = makeExactTargetRenderer((active, drawScene, drawCamera) => {
    if (!live.visible) return;
    for (const group of shape.groups) {
      active.renderBufferDirect(drawCamera, drawScene, shape, live.material[group.materialIndex], live, group);
    }
  }, (object, group) => group.count > 0 && (group.start === 0 || !renderer.__sfDeferSelectedProgram(pending, object)));
  const receipt = touchSubjectOnExactTarget(renderer, null, root, camera, scene);
  assert.equal(receipt.skipped, false);
  assert.deepEqual(receipt.drawnLeafIds, [live.uuid]);
  assert.deepEqual(receipt.pendingPrograms, [], 'the empty group cannot require a program retry');
  const omitted = touchSubjectOnExactTarget(renderer, null, [offLayer, empty], camera, scene);
  assert.equal(omitted.skipped, true);
  assert.equal(omitted.excluded, true);
  assert.equal(omitted.drawn, 0);
  assert.equal(omitted.incomplete, false);
  const admitted = await admitOpeningUnitsAcrossSlices({
    renderer,
    units: { programSubjects: [empty] },
    strict: true,
    beginReadinessBatch: () => ({ async drain() { return { contextLost: false }; }, close() {} }),
    touchOne: (subject) => touchSubjectOnExactTarget(renderer, null, subject, camera, scene),
  });
  assert.equal(admitted.incomplete, false, 'a strict cohort can finish when a warm-up leaf has no selected draw');
  assert.equal(admitted.results[0].touched.excluded, true);
});

test('an exact-target draw failure restores the wrapper, target, masks and parked subject', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const staging = new THREE.Group();
  const target = new THREE.WebGLRenderTarget(1280, 720);
  target.scissor.set(7, 11, 253, 319);
  const originalScissor = target.scissor.toArray();
  const subject = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const sibling = subject.clone();
  staging.add(subject);
  scene.add(sibling);
  const { renderer, originalTarget } = makeExactTargetRenderer((active, drawScene, drawCamera) => {
    assert.equal(subject.parent, scene);
    assert.equal(sibling.visible, false);
    assert.equal(target.scissorTest, true);
    active.renderBufferDirect(drawCamera, drawScene, subject.geometry, subject.material, subject, null);
  }, () => { throw new Error('native draw failed'); });
  const direct = renderer.renderBufferDirect;
  assert.throws(() => touchSubjectOnExactTarget(renderer, target, subject, camera, scene,
    { scissorForWarmup: true }), /native draw failed/);
  assert.equal(renderer.renderBufferDirect, direct);
  assert.equal(renderer.getRenderTarget(), originalTarget);
  assert.equal(target.scissorTest, false);
  assert.deepEqual(target.scissor.toArray(), originalScissor);
  assert.equal(renderer.autoClear, true);
  assert.equal(Object.hasOwn(renderer, '__sfExactTargetTouch'), false);
  assert.equal(subject.parent, staging);
  assert.equal(subject.frustumCulled, true);
  assert.equal(sibling.visible, true);
});

test('a batched admission can touch in groups: same order, one yield per group', async () => {
  const order = [];
  const subjects = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
    id, material: { uuid: `m${id}` }, geometry: { uuid: `g${id}` },
  }));
  const result = await admitOpeningUnitsAcrossSlices({
    subjects,
    beginReadinessBatch: () => ({
      async drain() { order.push('drain'); return { contextLost: false }; },
      close() {},
    }),
    compileOne: (subject) => Promise.resolve(`compiled:${subject.id}`),
    touchOne: () => { throw new Error('touchOne must not run when touchMany is grouping'); },
    touchMany: (group) => { order.push(`touch:${group.map((s) => s.id).join('')}`); return group.length; },
    touchBatchSize: 2,
    yieldToMain: async () => { order.push('yield'); },
  });
  const touches = order.slice(order.indexOf('drain') + 1);
  assert.deepEqual(touches, ['touch:ab', 'yield', 'touch:cd', 'yield', 'touch:e']);
  assert.equal(result.touched, 5, 'every subject still gets a result row');
  assert.deepEqual(result.results.map((entry) => entry.compiled),
    ['compiled:a', 'compiled:b', 'compiled:c', 'compiled:d', 'compiled:e']);
  assert.ok(result.timing && Number.isFinite(result.timing.touchMs), 'the step reports where its time went');
});

test('a cohort rehydrates a cpu-detached texture its touch would force-upload, before the draw', async () => {
  // D150: packageCpuDetach empties a resident texture's mipmaps after the residency stamp; a
  // later bind whose properties record lacks the upload stamp (a dedupe-shared Source bound
  // under a different upload-cache key, or a record recreated after dispose) re-enters three's
  // uploadTexture and reads mipmaps[0] on the empty array. The admission driver re-attaches
  // just those payloads once per cohort — every touch must bind real bytes.
  resetPackageDetachManifestsForTests();
  const freshTexture = () => {
    const texture = new THREE.CompressedTexture(
      [{ data: new Uint8Array(2048), width: 4, height: 4 }],
      4, 4, THREE.RGBAFormat,
    );
    texture.name = 'forge_panel_albedo';
    texture.needsUpdate = true; // a decoded texture reaches the uploader with version > 0
    return texture;
  };
  const texture = freshTexture();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: texture }));

  let decodes = 0;
  createPackageDetachManifest(
    {
      assetId: 'fixture.admission-detach',
      contentHash: 'a'.repeat(64),
      renderUrl: 'https://fixtures.test/render.glb',
      resources: [texture],
    },
    {
      redecode: async () => {
        decodes += 1;
        const root = new THREE.Group();
        root.add(new THREE.Mesh(
          new THREE.BoxGeometry(),
          new THREE.MeshStandardMaterial({ map: freshTexture() }),
        ));
        return { scene: root };
      },
      collectResources: (root) => {
        const found = [];
        root.traverse((object) => {
          for (const material of [object.material].flat().filter(Boolean)) {
            for (const value of Object.values(material)) {
              if (value && value.isTexture) found.push(value);
            }
          }
        });
        return found;
      },
    },
  );
  assert.equal(detachPackageTexture(texture), true, 'payload released after the proven upload');
  assert.equal(texture.mipmaps.length, 0);

  // The renderer's texture-properties map: no record for this texture, so its next bind
  // re-enters the uploader (three's setTexture2D gate).
  const renderer = { properties: new Map() };
  const touchSeesBytes = () => {
    assert.ok(texture.mipmaps.length > 0,
      'the touch must bind real bytes — the detach mirror was re-attached first');
    return { skipped: false };
  };

  // Unbatched route: census runs before the compile+touch interleave.
  const unbatched = await admitOpeningUnitsAcrossSlices({
    subjects: [mesh],
    renderer,
    compileOne: () => Promise.resolve(null),
    touchOne: touchSeesBytes,
    yieldToMain: async () => {},
  });
  assert.equal(unbatched.results.length, 1);
  assert.equal(decodes, 1, 'one re-decode refilled the manifest');
  assert.equal(isPackageTextureDetached(texture), false, 'rehydrate cleared the detached entry');

  // Batched route: the census runs after the readiness drain, still before the touch loop.
  assert.equal(detachPackageTexture(texture), true, 're-detached for the batched pass');
  const batched = await admitOpeningUnitsAcrossSlices({
    subjects: [mesh],
    renderer,
    beginReadinessBatch: () => ({
      async drain() { return { contextLost: false }; },
      close() {},
    }),
    compileOne: () => Promise.resolve('compiled'),
    touchOne: touchSeesBytes,
    yieldToMain: async () => {},
  });
  assert.equal(batched.touched, 1);
  assert.equal(decodes, 2, 'the batched path rehydrates before touching too');

  // A still-stamped detached texture binds its live GPU copy — no re-decode, no refill.
  assert.equal(detachPackageTexture(texture), true);
  renderer.properties.set(texture, { __version: texture.version });
  const stamped = await admitOpeningUnitsAcrossSlices({
    subjects: [mesh],
    renderer,
    compileOne: () => Promise.resolve(null),
    touchOne: () => ({ skipped: false }),
    yieldToMain: async () => {},
  });
  assert.equal(stamped.results.length, 1);
  assert.equal(decodes, 2, 'no rehydrate when the upload stamp still holds');
  assert.equal(isPackageTextureDetached(texture), true, 'stayed released');
  resetPackageDetachManifestsForTests();
});

test('opening compile primes shadows, bakes env cardinality, and slices exact-target touches', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const compileStart = renderer.indexOf('const compileOpeningSubmissionPlan = async');
  const compileEnd = renderer.indexOf('state.render.captureOpeningSubmissionPlan', compileStart);
  const postStart = renderer.indexOf('state.render.preparePostOpeningPipelines');
  const postEnd = renderer.indexOf('state.render.prepareOpeningGpuResources', postStart);
  assert.ok(compileStart >= 0 && compileEnd > compileStart);
  assert.ok(postStart >= 0 && postEnd > postStart);
  const compile = renderer.slice(compileStart, compileEnd);
  const post = renderer.slice(postStart, postEnd);
  assert.match(renderer, /this\._bakeEnv\(\);\s*(?:assertOwnerCurrent\(\);\s*)?getLoadSession\(this\)\.picture\.envFrozen = true/);
  assert.match(compile, /syncVisiblePointLightBudget/);
  assert.match(compile, /warmOpeningShadowPipelines/);
  assert.match(compile, /admitOpeningUnitsAcrossSlices/);
  assert.match(compile, /touchExactTargetSubject/);
  assert.doesNotMatch(post, /now - started >= 0/);
});

test('batched compile rejections across yieldToMain never surface as unhandled rejections', async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const a = { id: 'a', material: { uuid: 'ma-u' }, geometry: { uuid: 'ga-u' } };
    const b = { id: 'b', material: { uuid: 'mb-u' }, geometry: { uuid: 'gb-u' } };
    const renderer = {};
    const abort = () => Object.assign(new Error('post-route compile owner became inactive'), { name: 'AbortError' });
    const res = await admitOpeningUnitsAcrossSlices({
      subjects: [a, b],
      renderer,
      beginReadinessBatch: () => ({
        async drain() { return { programs: 0 }; },
        close() {},
      }),
      compileOne: async (subject) => {
        if (subject === a) throw abort();
        return { ok: true };
      },
      touchOne: () => ({ skipped: false }),
      yieldToMain: () => new Promise((resolve) => setTimeout(resolve, 10)),
    });
    assert.equal(res.skipped, false);
    assert.equal(unhandled.length, 0, 'non-strict batched path must observe rejections before yielding');

    await assert.rejects(
      admitOpeningUnitsAcrossSlices({
        subjects: [a, b],
        renderer,
        strict: true,
        beginReadinessBatch: () => ({
          async drain() { return { programs: 0 }; },
          close() {},
        }),
        compileOne: async (subject) => {
          if (subject === a) throw abort();
          return { ok: true };
        },
        touchOne: () => ({ skipped: false }),
        yieldToMain: () => new Promise((resolve) => setTimeout(resolve, 10)),
      }),
      /post-route compile owner became inactive/,
    );
    assert.equal(unhandled.length, 0, 'strict path still rejects without leaking an unhandledRejection');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('hidden roster leaves keep shader coverage without splitting visible draws or claiming a first touch', async () => {
  const meshes = Array.from({ length: 32 }, (_, i) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.name = String(i);
    return mesh;
  });
  for (const strict of [false, true]) {
    const compiled = [], touches = [];
    const result = await admitOpeningUnitsAcrossSlices({
      units: { programSubjects: meshes }, strict,
      beginReadinessBatch: () => ({ drain: () => ({ programs: 0 }), close() {} }),
      prepareLeaf: mesh => Number(mesh.name) % 4 === 0,
      compileLeaves: group => { compiled.push(group); return { linked: true }; },
      touchEligible: mesh => Number(mesh.name) % 5 === 0,
      touchBatchSize: 8,
      touchMany: group => { touches.push(group); return { skipped: false }; },
    });
    assert.deepEqual(compiled.flat(), strict ? meshes : meshes.filter((_, i) => i % 4 === 0));
    assert.equal(compiled.length, strict ? 4 : 1);
    assert.deepEqual(touches.flat(), strict ? meshes : meshes.filter((_, i) => i % 5 === 0));
    assert.equal(touches.length, strict ? 4 : 1);
    assert.equal(result.incomplete, false);
    assert.equal(result.touched, strict ? 32 : 7);
    assert.equal(result.results.length, meshes.length);
    assert.equal(result.results[4].compiled.linked, true);
    assert.equal(result.results[4].touched.skipped, !strict);
    assert.equal(result.results[5].touched.skipped, false);
    assert.equal(result.results[5].compiled.reason, strict ? undefined : 'programs-ready');
  }
});

test('opening colour groups share a compile walk without combining geometry touches or light owners', async () => {
  const scene = new THREE.Scene();
  const meshes = Array.from({ length: 23 }, (_, i) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.name = String(i);
    scene.add(mesh);
    return mesh;
  });
  meshes[12].add(new THREE.PointLight());
  const groups = [], submitted = [], touched = [];
  const result = await admitOpeningUnitsAcrossSlices({
    renderer: {}, units: { programSubjects: meshes }, strict: true,
    issueKeyFor: mesh => mesh.name === '5' ? '2' : mesh.name,
    beginReadinessBatch: () => ({ drain: () => ({ programs: 0 }), close() {} }),
    compileOne(mesh) { assert.equal(mesh, meshes[12]); submitted.push(mesh); },
    compileLeaves(leaves) {
      const { subject, end } = openingColorCompileUnit(leaves, 0, leaves.length);
      assert.equal(end, leaves.length);
      groups.push(leaves.length);
      subject.traverse(node => { if (node.isMesh) submitted.push(node); });
      return { linked: true };
    },
    touchOne(mesh) { touched.push(mesh); return { skipped: false }; },
  });
  assert.deepEqual(groups, [8, 3, 8, 2]);
  assert.deepEqual(submitted, meshes.filter(m => m !== meshes[5]));
  assert.equal(result.results[5].compiled.reason, 'program-signature-covered');
  assert.equal(result.results[6].compiled.linked, true);
  assert.deepEqual(touched, meshes);
  assert.ok(meshes.every(m => m.parent === scene));
});

test('exact submission shares one light walk per visible group and isolates hidden lamp parents', async () => {
  const scene = new THREE.Scene(), hidden = new THREE.Group();
  hidden.visible = false;
  scene.add(hidden);
  hidden.add(new THREE.PointLight());
  const leaves = Array.from({ length: 19 }, () => new THREE.Mesh());
  for (const [i, leaf] of leaves.entries()) (i === 9 ? hidden : scene).add(leaf);
  const groups = [], linked = [], drawn = [];
  let drains = 0;
  await admitOpeningUnitsAcrossSlices({
    renderer: {}, units: { programSubjects: leaves }, strict: true,
    requireVisibleParents: true,
    beginReadinessBatch: () => ({ drain() { drains++; return { programs: 0 }; }, close() {} }),
    compileOne(leaf) { assert.equal(leaf, leaves[9]); linked.push(leaf); },
    compileLeaves(group) {
      const { subject } = openingColorCompileUnit(group, 0, group.length);
      groups.push(group.length);
      subject.traverse(node => { if (node.isMesh) linked.push(node); });
    },
    touchOne(leaf) { assert.equal(drains, 1); drawn.push(leaf); return { skipped: false }; },
  });
  assert.deepEqual(groups, [8, 1, 8, 1]);
  assert.deepEqual(linked, leaves);
  assert.deepEqual(drawn, leaves);
  assert.equal(hidden.visible, false);
});

test('a failed opening colour group rejects strict readiness before the first touch', async () => {
  const leaves = [new THREE.Mesh(), new THREE.Mesh()];
  let touched = false;
  await assert.rejects(admitOpeningUnitsAcrossSlices({
    renderer: {}, units: { programSubjects: leaves }, strict: true,
    beginReadinessBatch: () => ({ drain: () => ({ programs: 0 }), close() {} }),
    compileLeaves: async () => { throw new Error('lost colour group'); },
    touchOne: () => { touched = true; },
  }), /lost colour group/);
  assert.equal(touched, false);
});
