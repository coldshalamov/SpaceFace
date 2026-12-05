import test from 'node:test';
import assert from 'node:assert/strict';

import { applyHudPresentationFromSettings } from '../src/ui/hudLayout.js';
import { HUD_SIZE_STEPS, VISOR_HUD_CSS, effectiveHudSize } from '../src/ui/orrery/visorHudSkin.js';

test('the flight HUD is drawn at UI scale x HUD scale, held to what the window has room for', () => {
  // untouched settings leave the HUD exactly as authored at every window size
  for (const [w, h] of [[960, 540], [1280, 720], [1440, 900], [1920, 969], [1920, 1080], [3440, 1440]]) {
    assert.equal(effectiveHudSize(1, 1, w, h), 1, `${w}x${h}`);
  }
  // the caps are the measured largest sizes that keep the instruments clear of the chart
  assert.equal(effectiveHudSize(1, 1.5, 1920, 1080), 1.5);
  assert.equal(effectiveHudSize(1, 1.5, 1440, 900), 1.3);
  assert.equal(effectiveHudSize(2, 1.5, 1440, 900), 1.3, 'both sliders at their top still stop at the cap');
  assert.equal(effectiveHudSize(1, 1.5, 1920, 969), 1.28, 'a browser window wider than 16:9 is capped by its height');
  assert.equal(effectiveHudSize(1, 1.5, 2560, 720), 1.1);
  assert.equal(effectiveHudSize(1, 1.5, 960, 540), 1.12);
  // smaller is allowed until the small-window fit has already shrunk the type
  assert.equal(effectiveHudSize(1, 0.75, 1440, 900), 0.75);
  assert.equal(effectiveHudSize(0.75, 0.75, 1440, 900), 0.75, 'never below legible');
  assert.equal(effectiveHudSize(1, 0.75, 960, 540), 1);
});

test('the flight CSS carries every step the preview reads, so the two agree', () => {
  for (const step of HUD_SIZE_STEPS) {
    if (step.cap != null) assert.match(VISOR_HUD_CSS, new RegExp(`--sf-hud-size-cap:${step.cap};`));
    if (step.maxWidth != null) assert.match(VISOR_HUD_CSS, new RegExp(`\\(max-width:${step.maxWidth}px\\)`));
    if (step.maxHeight != null) assert.match(VISOR_HUD_CSS, new RegExp(`\\(max-height:${step.maxHeight}px\\)`));
  }
  assert.match(VISOR_HUD_CSS, /:root\[data-sf-hud-sized="1"\]:not\(\[data-sf-mobile-flight="1"\]\)[^{]*\.sf-rightdock \{ scale:var\(--sf-hud-size, 1\); transform-origin:100% 100%; \}/);
});

test('the root is marked sized only while UI scale x HUD scale is away from 1', () => {
  const attrs = new Map();
  const props = new Map();
  const root = {
    style: { setProperty: (k, v) => props.set(k, v) },
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
  applyHudPresentationFromSettings({ uiScale: 1, video: { hudScale: 1.25, hudOpacity: 0.8 } }, root);
  assert.equal(attrs.get('data-sf-hud-sized'), '1');
  assert.equal(props.get('--sf-hud-scale'), '1.25');
  assert.equal(props.get('--sf-hud-opacity'), '0.8');
  applyHudPresentationFromSettings({ uiScale: 1, video: { hudScale: 1 } }, root);
  assert.equal(attrs.has('data-sf-hud-sized'), false);
  applyHudPresentationFromSettings({ uiScale: 1.2, video: {} }, root);
  assert.equal(attrs.get('data-sf-hud-sized'), '1', 'UI scale alone sizes the HUD too');
});
