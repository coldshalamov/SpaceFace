import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import {
  collectInstancePoolCompileRoots, collectInstancePoolCompileRootsSteps,
  collectInstancePoolCompileRootsAndSubjects, collectInstancePoolCompileRootsAndSubjectsSteps,
  collectLateAdmittedCompileRoots, collectUncompiledSceneDrawables,
} from '../src/render/residencyManager.js';

test('late admission collects entity roots whose drawables were not in the opening leaf set', () => {
  const openingHull = { isMesh: true, name: 'player-hull' };
  const extraPanel = { isMesh: true, name: 'npc-panel' };
  const player = {
    name: 'player',
    traverse(fn) { fn(this); fn(openingHull); },
  };
  const npc = {
    name: 'npc',
    traverse(fn) { fn(this); fn(extraPanel); },
  };
  const meshes = new Map([
    [1, player],
    [2, npc],
  ]);
  const late = collectLateAdmittedCompileRoots(meshes, [openingHull]);
  assert.deepEqual(late.map((root) => root.name), ['npc']);
});

test('a root with extra uncompiled leaves is still admitted even if some leaves were opening', () => {
  const openingHull = { isMesh: true, name: 'hull' };
  const extra = { isMesh: true, name: 'hardpoint' };
  const player = {
    name: 'player',
    traverse(fn) { fn(this); fn(openingHull); fn(extra); },
  };
  const late = collectLateAdmittedCompileRoots(new Map([[1, player]]), [openingHull]);
  assert.deepEqual(late.map((root) => root.name), ['player']);
});

test('instance pool compile roots include zero-count pending chunks', () => {
  const pending = {
    userData: { spacefaceInstancePool: true },
    name: 'pool-pending',
    count: 0,
  };
  const live = {
    userData: { spacefaceInstancePool: true },
    name: 'pool-live',
    count: 3,
  };
  const rocks = {
    userData: { asteroidInstancePool: true },
    name: 'SF_CommonRockInstances_v0',
    count: 0,
  };
  const scene = {
    traverse(fn) {
      fn(this);
      fn(pending);
      fn(live);
      fn(rocks);
    },
  };
  assert.deepEqual(collectInstancePoolCompileRoots(scene).map((item) => item.name), [
    'pool-pending',
    'pool-live',
    'SF_CommonRockInstances_v0',
  ]);
});

test('the sliced cast walk skips drawable checks in pool-only mode and matches recovery order', () => {
  let reads = 0;
  const rock = { userData: { asteroidInstancePool: true }, isInstancedMesh: true, count: 0 };
  const ship = { get isMesh() { reads++; return true; }, children: [rock] };
  const scene = { children: [ship], traverse(visit) { [this, ship, rock].forEach(visit); } };
  const finish = it => {
    let next = it.next(), slices = 0;
    while (!next.done) { slices++; next = it.next(); }
    assert.equal(slices, 3);
    return next.value;
  };
  assert.deepEqual(finish(collectInstancePoolCompileRootsSteps(scene, 1)), [rock]);
  assert.deepEqual(collectInstancePoolCompileRoots(scene), [rock]);
  assert.equal(reads, 0);
  const full = finish(collectInstancePoolCompileRootsAndSubjectsSteps(scene, 1));
  assert.deepEqual(full, { roots: [rock], subjects: [ship, rock] });
  assert.deepEqual(full, collectInstancePoolCompileRootsAndSubjects(scene));
});

test('uncompiled scene drawables are the late drawables outside the opening set, hidden ones included', () => {
  const opening = { isMesh: true, name: 'opening' };
  const late = { isMesh: true, name: 'late' };
  const hiddenLate = { isMesh: true, name: 'hidden-late', visible: false };
  const group = { name: 'group' };
  const scene = { traverse(fn) { for (const node of [this, group, opening, late, hiddenLate]) fn(node); } };
  assert.deepEqual(collectUncompiledSceneDrawables(scene, [opening]), [late, hiddenLate]);
  assert.deepEqual(collectUncompiledSceneDrawables(null), []);
});

test('admission compile path includes shadow depth and post-opening drain', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const readiness = await readFile(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');
  // c3bf02118d extracted opening GPU preparation from renderer.js into openingGpuResources.js.
  const openingGpu = await readFile(new URL('../src/render/openingGpuResources.js', import.meta.url), 'utf8');
  assert.match(renderer, /compileShadowDepthPipelines/);
  assert.match(renderer, /armAdmissionShadows/);
  assert.match(renderer, /scheduleFlightShadowDepth/);
  assert.match(renderer, /collectInstancePoolCompileRoots/);
  assert.match(renderer, /preparePostOpeningPipelines/);
  assert.match(renderer, /precompileFlightTable\(renderer, state.render\)/);
  assert.match(renderer, /admitOpeningUnitsAcrossSlices/);
  assert.match(readiness, /preparePostOpeningPipelines/);
  assert.match(openingGpu, /const programs = await flightPrograms\(\);\s*recordOpeningCookStep\(state.render, 'opening.programTable'/, 'record only the resolved flight program table');
  assert.doesNotMatch(renderer, /scheduleUpgradeFrame/, 'must not relitigate upgrade-frame scheduling');
});
