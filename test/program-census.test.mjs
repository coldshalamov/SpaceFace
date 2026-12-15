// The program census: programs linked after the load completes must stay zero (R27). The renderer
// is a fake whose info.programs grows; the test pins the counter and the staged log.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createProgramCensus } from '../src/render/precompile.js';

function fakeRenderer() {
  const renderer = { info: { programs: [] } };
  renderer.link = (n = 1) => { for (let i = 0; i < n; i += 1) renderer.info.programs.push({}); };
  return renderer;
}

test('no program is created after the load completes: the census counts only late links', () => {
  const renderer = fakeRenderer();
  const census = createProgramCensus(renderer);
  census.note('title-cache-begin');
  renderer.link(12);
  census.note('launch-cache-begin');
  renderer.link(9);
  assert.equal(census.afterLoad(), 0, 'before the load completes nothing is late');
  assert.equal(census.loadComplete(), 21);
  assert.equal(census.isLoadComplete(), true);
  assert.equal(census.afterLoad(), 0, 'a complete load with no later link reports zero');
  renderer.link(2);
  assert.equal(census.afterLoad(), 2, 'a link after the load is counted');
  const snapshot = census.snapshot();
  assert.deepEqual(snapshot.stages.map((row) => [row.label, row.programs]),
    [['title-cache-begin', 0], ['launch-cache-begin', 12], ['load-complete', 21]]);
  assert.equal(snapshot.afterLoad, 2);
});

test('the load-complete stamp is taken once, and a renderer with no program list reads zero', () => {
  const renderer = fakeRenderer();
  const census = createProgramCensus(renderer);
  renderer.link(3);
  census.loadComplete();
  renderer.link(4);
  assert.equal(census.loadComplete(), 3, 'a second stamp does not move the baseline');
  assert.equal(census.afterLoad(), 4);
  assert.equal(createProgramCensus({}).note('x').programs, 0);
});

import { readFileSync } from 'node:fs';
const warmSource = readFileSync(new URL('../src/render/load/warmPaths.js', import.meta.url), 'utf8');
const rendererSource = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

test('the program cache is staged on the title dwell and at launch, and the census is read at first paint and run end', () => {
  const menu = warmSource.slice(warmSource.indexOf('_beginMenuCrucibleRosterWarm() {'));
  assert.match(menu.slice(0, 1800), /_stageSwarmProgramCache\([\s\S]{0,160}_dwellYield\('roster'\)[\s\S]{0,40}menu: true/,
    'the title lane links the cast on the dwell runner, one slice per tick');
  const launch = warmSource.slice(warmSource.indexOf('_beginEarlyCrucibleRosterWarm() {'));
  assert.match(launch.slice(0, 7000), /this\._stageSwarmProgramCache\(yieldToBrowser\)/,
    'a launch with no staged cache stages one before the cook');
  assert.match(rendererSource, /_programCensusNote\?\.\('first-playable'\)[\s\S]{0,80}loadComplete\(\)/);
  assert.match(rendererSource, /bootMark\('programs-after-load'/);
});
