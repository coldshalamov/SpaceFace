import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawCensus, classifyDrawable, isDrawCensusQueryArmed } from '../src/render/frameStats.js';

function fakeRenderer(autoReset = false) {
  return { info: { autoReset, render: { calls: 0, triangles: 0 } } };
}
function mesh(name, geo, mat, extra = {}) {
  return { isMesh: true, name, geometry: { uuid: geo, groups: [], drawRange: { count: Infinity } },
    material: { uuid: mat }, parent: null, userData: {}, castShadow: false, ...extra };
}

test('passes are lapped from the renderer counters, per preset', () => {
  const census = createDrawCensus({ getPreset: () => 'high' });
  const r = fakeRenderer();
  for (let f = 0; f < 2; f++) {
    census.beginFrame(); census.lapStart(r);
    r.info.render.calls += 100; r.info.render.triangles += 5000; census.lap(r, 'scene');
    r.info.render.calls += 6; census.lap(r, 'composite');
    census.endFrame();
  }
  const snap = census.snapshot();
  assert.equal(snap.high.frames, 2);
  assert.equal(snap.high.passes.scene.callsPerFrame, 100);
  assert.equal(snap.high.passes.composite.callsPerFrame, 6);
});

test('autoReset counters read the pass total directly', () => {
  const census = createDrawCensus({ getPreset: () => 'low' });
  const r = fakeRenderer(true);
  census.beginFrame(); census.lapStart(r);
  r.info.render.calls = 40; census.lap(r, 'scene');
  census.endFrame();
  assert.equal(census.snapshot().low.passes.scene.callsPerFrame, 40);
});

test('the scene walk reports k per category: draws over distinct geometry+material keys', () => {
  const census = createDrawCensus({ sampleEvery: 1, getPreset: () => 'high' });
  census.arm();
  const rock = (i) => mesh('asteroid' + i, 'g1', 'm1', { castShadow: true });
  const objects = [rock(1), rock(2), rock(3), rock(4), mesh('ship hull', 'g2', 'm2'), mesh('ship hull b', 'g3', 'm3')];
  const scene = { traverseVisible(fn) { objects.forEach(fn); } };
  assert.equal(census.beginFrame(), true);
  census.sampleScene(scene);
  census.endFrame();
  const snap = census.snapshot().high;
  assert.equal(snap.categories.rock.draws, 4);
  assert.equal(snap.categories.rock.distinctKeys, 1);
  assert.equal(snap.categories.rock.k, 4);
  assert.equal(snap.categories.rock.shadowCasters, 4);
  assert.equal(snap.categories.hull.k, 1);
  assert.equal(snap.sceneDraws, 6);
  assert.equal(snap.k, 2);
});

test('classifyDrawable uses name, tag and parent', () => {
  assert.equal(classifyDrawable(mesh('x', 'g', 'm', { userData: { sfCategory: 'pickup' } })), 'pickup');
  assert.equal(classifyDrawable(mesh('plasma bolt', 'g', 'm')), 'projectile');
  assert.equal(classifyDrawable(mesh('zz', 'g', 'm')), 'other');
});

test('an unarmed census never takes the scene walk but still laps passes', () => {
  const census = createDrawCensus({ sampleEvery: 1, getPreset: () => 'medium' });
  const r = fakeRenderer();
  for (let f = 0; f < 120; f++) {
    assert.equal(census.beginFrame(), false);
    census.lapStart(r);
    r.info.render.calls += 5; census.lap(r, 'scene');
    census.endFrame();
  }
  const snap = census.snapshot().medium;
  assert.equal(snap.frames, 120);
  assert.equal(snap.sampledFrames, 0);
  assert.equal(snap.passes.scene.callsPerFrame, 5);
});

test('arm() arms the walk and resets the frame counter', () => {
  const census = createDrawCensus({ sampleEvery: 3, getPreset: () => 'medium' });
  for (let f = 0; f < 5; f++) {
    assert.equal(census.beginFrame(), false);
    census.endFrame();
  }
  census.arm();
  assert.equal(census.beginFrame(), false);
  assert.equal(census.beginFrame(), false);
  assert.equal(census.beginFrame(), true);
  census.arm(false);
  for (let f = 0; f < 6; f++) assert.equal(census.beginFrame(), false);

  const armed = createDrawCensus({ sampleEvery: 1, armed: true });
  assert.equal(armed.beginFrame(), true);
  armed.reset();
  assert.equal(armed.beginFrame(), true);
});

test('isDrawCensusQueryArmed reads the drawcensus query flag', () => {
  assert.equal(isDrawCensusQueryArmed(''), false);
  assert.equal(isDrawCensusQueryArmed('?perf=1'), false);
  assert.equal(isDrawCensusQueryArmed('?drawcensus'), true);
  assert.equal(isDrawCensusQueryArmed('?drawcensus=1'), true);
  assert.equal(isDrawCensusQueryArmed('?drawcensus=true'), true);
  assert.equal(isDrawCensusQueryArmed('?drawcensus=0'), false);
  assert.equal(isDrawCensusQueryArmed('?drawcensus=false'), false);
  assert.equal(isDrawCensusQueryArmed('?foo=bar&drawcensus'), true);
});
