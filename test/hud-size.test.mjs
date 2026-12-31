import test from 'node:test';
import assert from 'node:assert/strict';

import { applyHudPresentationFromSettings } from '../src/ui/hudLayout.js';
import { HUD_SIZE_STEPS, VISOR_HUD_CSS, effectiveHudSize } from '../src/ui/orrery/visorHudSkin.js';
import { flightHudSize } from '../src/ui/hudSize.js';
import { flightMessageSeats } from '../src/ui/flightMessageSeats.js';
import { SWARM_HUD_LAYER_CSS, createSwarmHudLayer } from '../src/ui/swarmHudLayer.js';
import { installDom } from './helpers/mini-dom.mjs';
import { layoutThreatHaloZones } from '../src/ui/threatHalo.js';

test('the flight HUD is drawn at UI scale x HUD scale, held to what the window has room for', () => {
  // untouched settings leave the HUD exactly as authored at every window size
  for (const [w, h] of [[960, 540], [1280, 720], [1440, 900], [1920, 969], [1920, 1080], [3440, 1440]]) {
    assert.equal(effectiveHudSize(1, 1, w, h), 1, `${w}x${h}`);
  }
  // the caps are the measured largest sizes that keep the instruments clear of the chart
  assert.equal(effectiveHudSize(1, 1.5, 1920, 1080), 1.5);
  assert.equal(effectiveHudSize(1, 1.5, 1440, 900), 1.2);
  assert.equal(effectiveHudSize(2, 1.5, 1440, 900), 1.2, 'both sliders at their top still stop at the cap');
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

test('Swarm draws its whole HUD at the same size, and what seats below its purse moves with it', () => {
  const sized = SWARM_HUD_LAYER_CSS.match(/:root\[data-sf-hud-sized="1"\]:not\(\[data-sf-mobile-flight="1"\]\) \.sf-swhud \{([^}]*)\}/);
  assert.ok(sized, 'a sized HUD sizes the Swarm layer, and phone flight stays out of it');
  assert.match(sized[1], /scale: var\(--sf-hud-size, 1\)/);
  for (const side of ['width', 'height']) {
    assert.match(sized[1], new RegExp(`${side}: calc\\(100% / var\\(--sf-hud-size, 1\\)\\)`), `the scaled ${side} is the window's`);
  }
  // The warnings under the purse are seated from the same number (flightMessageSeats.js).
  const seat = (size) => flightMessageSeats({ width: 1920, height: 1080, swarm: true, size }).alert.y;
  assert.equal(seat(1), 102);
  assert.equal(seat(1.25), 128);
  assert.match(VISOR_HUD_CSS, /:is\(#hud, #alerts, #sf-prompt-deck\) \{\s*--sf-hud-size:clamp/, 'the alerts and the prompt deck can read the size');
});

test('a new HUD size or window republishes where the Swarm top lane ends', () => {
  const dom = installDom();
  const before = globalThis.ResizeObserver;
  const watched = [];
  globalThis.ResizeObserver = class {
    constructor(notify) { this.notify = notify; }
    observe(el) { watched.push({ el, notify: this.notify }); }
    disconnect() {}
  };
  try {
    const layer = createSwarmHudLayer();
    layer.update({ simTime: 0 }, { visible: true });
    assert.ok(layer.dom, 'the layer is mounted');
    layer.dom.root.hidden = false;
    layer.dom.centre.getBoundingClientRect = () => ({ height: 60, bottom: 120 });
    watched.find(({ el }) => el === layer.dom.root).notify();
    assert.equal(layer.dom.notes.style.getPropertyValue('--sf-swhud-centre-foot'), '120px');
    layer.destroy();
  } finally {
    if (before === undefined) delete globalThis.ResizeObserver; else globalThis.ResizeObserver = before;
    dom.restore();
  }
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

test('the live size comes from the saved settings, clamped as they are applied, and phones stay at 1', () => {
  assert.equal(flightHudSize({ uiScale: 1, video: { hudScale: 1.5 } }, 1920, 1080), 1.5);
  assert.equal(flightHudSize({ uiScale: 1.35, video: { hudScale: 1.25 } }, 1920, 1080), 1.5, 'held to the window cap');
  assert.equal(flightHudSize({ uiScale: 1, video: { hudScale: 9 } }, 1280, 720), 1.2, 'HUD scale clamps to 1.5, then the 1599 cap (the widened power bar would reach the minimap above 1.2)');
  assert.equal(flightHudSize({ uiScale: 1.35, video: { hudScale: 1.25 } }, 390, 844, true), 1, 'phone flight keeps its own geometry');
  assert.equal(flightHudSize(null, 1920, 1080), 1);
});

test('the off-screen arrows keep clear of the HUD at the size it is drawn', () => {
  const zones = (w, h, size) => {
    const rects = Array.from({ length: 8 }, () => ({ x: 0, y: 0, width: 0, height: 0 }));
    layoutThreatHaloZones(w, h, size, rects, {});
    return rects;
  };
  // at size 1 the zones are the ones the arrows always used (measured against the live HUD 2026-12-05)
  const one = zones(1920, 1080, 1);
  assert.deepEqual([Math.round(one[0].width), Math.round(one[0].y), Math.round(one[1].x), Math.round(one[1].y)], [842, 767, 1412, 552]);
  // at 1.5 the live instruments reach 1164 px right and 692 px down, the dock 1282 px left and 647 px up,
  // the top-left column 498 px right
  const big = zones(1920, 1080, 1.5);
  assert.ok(big[0].width >= 1164 && big[0].y <= 692, 'the cluster zone holds the grown instruments');
  assert.ok(big[1].x <= 1282 && big[1].y <= 647, 'the dock zone holds the grown chart');
  assert.ok(big[3].width >= 498, 'the left column zone holds the grown column');
  // the flight skin draws the top-left column full size in small windows (306 px wide from 22 px in)
  assert.ok(zones(960, 540, 1)[3].width >= 328, 'no small-window shrink on the left column');
});
