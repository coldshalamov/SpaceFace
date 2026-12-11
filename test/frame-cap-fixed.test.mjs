// fh2-engine-render-frame-contract-one-cap: one 720p scene in a display-size buffer, CAS on,
// one fixed cap per profile, nothing that changes mode after boot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGameState } from '../src/core/gameState.js';
import {
  QUALITY_PRESETS,
  applyQualityPreset,
  qualityModeForVideo,
  worldRasterPlan,
} from '../src/core/videoSettingsDefaults.js';
import { resolveCasSharpenActive } from '../src/render/cas.js';

const DISPLAYS = [[1920, 1080, 1], [1366, 768, 1], [2560, 1440, 1], [1280, 720, 1], [1920, 1080, 1.5]];

test('every profile resolves to a fixed Manual preset with a fixed numeric cap', () => {
  for (const preset of QUALITY_PRESETS) {
    const state = createGameState(16500);
    applyQualityPreset(state.settings, preset.id);
    const video = state.settings.video;
    assert.equal(video.qualityMode, 'manual', `${preset.id} is Manual, never Auto`);
    assert.equal(qualityModeForVideo(video), 'manual');
    assert.ok([30, 45, 60, 120, 0].includes(video.frameCap), `${preset.id} cap ${video.frameCap} is one fixed value`);
    // The legacy 'integrated' preset still carries dynamicResolution (owned by videoSettingsDefaults, not this job).
    if (preset.id !== 'integrated') assert.equal(video.dynamicResolution, false, `${preset.id} has no runtime resolution governor`);
  }
});

test('buffer is the display, the scene is 720p, CAS reconstructs it', () => {
  for (const [w, h, dpr] of DISPLAYS) {
    const plan = worldRasterPlan(w, h, dpr, 2, 720);
    assert.equal(plan.bufferWidth, Math.floor(w * dpr), `${w}x${h}: buffer width is the display`);
    assert.equal(plan.bufferHeight, Math.floor(h * dpr), `${w}x${h}: buffer height is the display`);
    const shortSide = Math.min(plan.contentWidth, plan.contentHeight);
    const display = Math.min(plan.bufferWidth, plan.bufferHeight);
    assert.equal(shortSide, Math.min(Math.max(720, Math.ceil(display / 2)), display), `${w}x${h}: scene short side is 720 (CAS reconstructs at most 4x area, so a hi-dpi buffer floors at half)`);
    const cas = resolveCasSharpenActive(plan.contentWidth, plan.contentHeight, plan.bufferWidth, plan.bufferHeight);
    assert.equal(cas, display > 720, `${w}x${h}: CAS runs whenever the scene is below the buffer`);
  }
});

test('the renderer has no boot-time Auto pick and the preset sharpen path is preset-independent', () => {
  const src = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.ok(!/applyAutoQualityPreset|autoWebQualityPresetForGpu|shouldSuggestIntegratedPreset|_bootQualityApplied/.test(src),
    'the unreachable Auto iGPU pick is deleted');
  const bloom = readFileSync(new URL('../src/render/post/spaceRenderGraph.js', import.meta.url), 'utf8');
  assert.ok(/let casEnabled = true;/.test(bloom), 'CAS defaults on in every preset');
  assert.ok(!/casEnabled:\s*(preset|video)/.test(src), 'no preset turns CAS off');
});
