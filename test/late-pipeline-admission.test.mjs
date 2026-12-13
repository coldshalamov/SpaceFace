import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

import {
  collectInstancePoolCompileRoots, collectInstancePoolCompileRootsSteps,
  collectInstancePoolCompileRootsAndSubjects, collectInstancePoolCompileRootsAndSubjectsSteps,
  collectLateAdmittedCompileRoots,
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

test('admission compile path includes shadow depth and post-opening drain', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const readiness = await readFile(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');
  assert.match(renderer, /compileShadowDepthPipelines/);
  assert.match(renderer, /armAdmissionShadows/);
  assert.match(renderer, /collectLateAdmittedCompileRoots/);
  assert.match(renderer, /collectInstancePoolCompileRoots/);
  assert.match(renderer, /preparePostOpeningPipelines/);
  assert.match(renderer, /compilePipelineSubject\(\s*pipelineAdmissions,\s*subject,/);
  assert.match(renderer, /tracker\.compile\(subject/);
  assert.match(renderer, /admitOpeningUnitsAcrossSlices/);
  assert.match(renderer, /collectUncompiledSceneDrawables/);
  assert.match(readiness, /preparePostOpeningPipelines/);
  assert.match(
    renderer,
    /state\.mode === 'loading'[\s\S]{0,700}?opening-submission-plan-owns-first-picture/,
    'loading still bypasses the broad authored-root watermark',
  );
  assert.doesNotMatch(renderer, /scheduleUpgradeFrame/, 'must not relitigate upgrade-frame scheduling');
});
