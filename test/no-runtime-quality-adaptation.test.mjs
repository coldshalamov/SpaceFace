// Owner rule 2026-11-29: quality is chosen once (a named preset, or Auto's one-time pick from the
// detected GPU) and nothing changes resolution, the frame cap or post effects from frame time during
// play. "Things should just be made to run correctly" — runtime governors whipsawed the CPU and
// blurred fights. This file replaces the governor suites (adaptive-quality-controller,
// gpu-budget-governor) that pinned the deleted behaviour.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import * as quality from '../src/core/videoSettingsDefaults.js';
import { render } from '../src/render/renderer.js';
import { getLoadSession } from '../src/render/loadSession.js';
// Source-slice tests evaluate renderer code with `new Function`; the slice reads this global.
globalThis.getLoadSession = getLoadSession;

const { applyQualityPreset, autoPresentationCapFor, qualityModeForVideo, AUTO_PRESENT_LOW_CAP } = quality;
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('no runtime governor exists: the quality module exports none and the renderer builds none', () => {
  for (const name of ['createAdaptiveResolution', 'createGpuBudgetResolution', 'createSmoothDrsGovernor',
    'createAutoPresentationGovernor', 'adaptiveResolutionEnabledForSettings']) {
    assert.equal(name in quality, false, `${name} is gone`);
  }
  const renderer = read('../src/render/renderer.js');
  assert.doesNotMatch(renderer, /_updateHitchRelief|_setHitchReliefLevel|_presentGovernor|_smoothDrs|_gpuBudget\b/,
    'the renderer has no hitch ladder, presentation governor or resolution governor');
  const runner = read('../src/core/presentationRunner.js');
  assert.doesNotMatch(runner, /autoPresentCap/, 'the presentation cap is not read from a live governor');
});

test('the Auto cap on an integrated GPU is a fixed 30 whatever the frames do; explicit choices win', () => {
  const auto = { qualityMode: 'auto' };
  assert.equal(AUTO_PRESENT_LOW_CAP, 30);
  assert.equal(autoPresentationCapFor({ tier: 'integrated' }, auto), 30);
  // The old governor read state.render.autoPresentCap and climbed to 60; a stale field changes nothing.
  assert.equal(autoPresentationCapFor({ tier: 'integrated' }, auto, { autoPresentCap: 60 }), 30);
  assert.equal(autoPresentationCapFor({ tier: 'discrete' }, auto), 0, 'a discrete GPU on Auto is uncapped');
  assert.equal(autoPresentationCapFor({ tier: 'integrated' }, { qualityMode: 'manual' }), 0,
    'a Manual preset carries its own cap');
  assert.equal(autoPresentationCapFor(null, auto), 0);
});

test('Auto never sheds post or resolution however slow the presents are', () => {
  const state = createGameState(46);
  state.render.gpu = { tier: 'integrated' };
  state.render.frameCap = 30;
  state.render.lastPresentDtMs = 100;
  state.mode = 'flight';
  getLoadSession(state).picture.ready = true;
  getLoadSession(state.render).paint.firstPlayableFrameAt = 1;
  state.timeScale = 1;
  const renderer = Object.assign(Object.create(render), { state });
  const frame = { sequence: 0, lifecycleGeneration: 1 };
  for (let i = 0; i < 40; i++) { frame.sequence++; renderer._notePicturePresent(frame); }
  assert.equal(state.render.hitchReliefLevel ?? 0, 0, 'no post rung was shed');
  assert.equal(state.render.hitchReliefScale ?? 1, 1, 'no raster rung was taken');
});

test('fresh settings have a fixed Balanced preset and named pictures preserve resolution', () => {
  const state = createGameState(41);
  const video = state.settings.video;
  const before = { bloom: video.bloom, trails: video.engineTrails };
  assert.equal(video.qualityMode, 'manual');
  assert.equal(qualityModeForVideo(video), 'manual');
  assert.equal(video.qualityPreset, 'medium');
  assert.equal(video.resolution, 720);
  assert.equal(video.frameCap, 60);

  const applied = applyQualityPreset(state.settings, 'high');
  assert.equal(video.qualityMode, 'manual');
  assert.ok(applied.changed.includes('qualityPreset'));
  assert.equal(video.resolution, 720);
  assert.deepEqual({ bloom: video.bloom, trails: video.engineTrails }, before,
    'named preset keeps authored bloom and engine trails enabled');
  assert.equal(video.particleQuality, 'high', 'manual preset selects its authored particle-quality tier');

  assert.equal(qualityModeForVideo({ ...video, qualityMode: undefined, qualityPreset: 'high' }), 'manual',
    'legacy saves with a named non-default profile retain their manual choice');
  assert.equal(qualityModeForVideo({ ...createGameState(42).settings.video, qualityMode: undefined }), 'auto',
    'the legacy classifier still identifies a Balanced profile from before the policy key');
  assert.equal(qualityModeForVideo({ qualityPreset: 'medium', renderScale: 0.85, bloom: true }), 'manual',
    'a customized older profile remains Manual');
});

test('a legacy automatic cap moves to 60 fps and an explicit 30 fps is kept', async () => {
  const { mergeProfileSettings } = await import('../src/core/graphicsProfileBootstrap.js');
  const base = { video: { frameCap: 0, qualityMode: 'auto', qualityPreset: 'medium' } };
  const old = mergeProfileSettings(base, { video: { frameCap: 30, qualityMode: 'auto', qualityPreset: 'low' } });
  assert.equal(old.video.frameCap, 60);
  assert.equal(old.video.qualityMode, 'manual');
  assert.equal(old.video.resolution, 720);
  assert.equal(old.video.autoFrameCapVersion, 1);
  old.video.frameCap = 30; // the player picks 30 afterwards and saves
  const again = mergeProfileSettings(base, JSON.parse(JSON.stringify({ video: old.video })));
  assert.equal(again.video.frameCap, 30, "a 30 stored after the stamp is the player's own");
  const manual = mergeProfileSettings(base, { video: { frameCap: 30, qualityMode: 'manual', qualityPreset: 'low' } });
  assert.equal(manual.video.frameCap, 30, 'a Manual High performance preset keeps its documented 30');
});

test('Settings exposes only the three fixed resolution choices', () => {
  const source = read('../src/ui/screens/settings.js');
  assert.match(source, /\[\['720', '720p'\], \['1080', '1080p'\], \['native', 'Native'\]\]/);
  assert.doesNotMatch(source, /row(?:Toggle|Slider)\('(?:Adaptive resolution|Render scale|Pixel ratio cap)'/);
});
