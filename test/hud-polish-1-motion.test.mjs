// HUD-POLISH-1 Step 5 & 6 regression tests — finish discipline + motion polish contracts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { HUD_CSS } from '../src/ui/views/hudStyles.js';
import { SWARM_HUD_LAYER_CSS, createSwarmHudLayer } from '../src/ui/swarmHudLayer.js';
import { createFlightMinimap } from '../src/ui/map/flightMinimap.js';
import { fakeDom } from './helpers/fake-dom.mjs';

const VISOR_HUD_SKIN_CSS = readFileSync(new URL('../src/ui/orrery/visorHudSkin.js', import.meta.url), 'utf8');

test('HUD-POLISH-1: generated hud-flight stylesheet stays synced with HUD_CSS and slides alerts in', () => {
  const generated = readFileSync(new URL('../styles/hud-flight.generated.css', import.meta.url), 'utf8');
  assert.equal(generated, HUD_CSS, 'styles/hud-flight.generated.css must match HUD_CSS');
  assert.match(HUD_CSS, /@keyframes sf-alert-in\s*\{\s*from\s*\{\s*opacity:0;\s*transform:translateY\(-8px\);/);
  assert.match(VISOR_HUD_SKIN_CSS, /@keyframes sf-visor-alert-in\s*\{\s*from\s*\{\s*opacity:0;\s*transform:translateY\(-8px\);/);
  assert.match(VISOR_HUD_SKIN_CSS, /@keyframes sf-visor-alert-bar\s*\{\s*from\s*\{\s*transform:scaleY\(0\);\s*\}\s*to\s*\{\s*transform:scaleY\(1\);\s*\}/);
  assert.match(VISOR_HUD_SKIN_CSS, /@keyframes sf-visor-swap-a/);
  assert.match(VISOR_HUD_SKIN_CSS, /html\.sf-reduce-motion[\s\S]*\[data-swap\]/);
  assert.doesNotMatch(VISOR_HUD_SKIN_CSS, /prefers-reduced-motion/, 'owner rule (advisor call 3): the Motion setting decides, no stylesheet reads the OS media query');
});

test('HUD-POLISH-1: no backdrop-filter and no animated box-shadow/filter on HUD finish sheets', () => {
  for (const [name, css] of [
    ['visorHudSkin', VISOR_HUD_SKIN_CSS],
    ['swarmHudLayer', SWARM_HUD_LAYER_CSS],
  ]) {
    assert.doesNotMatch(css, /backdrop-filter\s*:/i, `${name} must never use backdrop-filter`);
    assert.doesNotMatch(css, /transition\s*:[^;]*(?:box-shadow|filter)\b/i, `${name} must never animate box-shadow or filter`);
  }
});

test('HUD-POLISH-1: swarmHudLayer crossfades changed round/chain text only after initial mount and honours reduced motion', () => {
  const prevDoc = globalThis.document;
  const doc = fakeDom();
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  const hud = doc.createElement('div');
  hud.id = 'hud';
  hud.removeChild = (child) => { hud.children = (hud.children || []).filter((c) => c !== child); };
  doc.body.appendChild(hud);
  const origGetById = doc.getElementById;
  doc.getElementById = (id) => (id === 'hud' ? hud : origGetById(id));
  globalThis.document = doc;

  const layer = createSwarmHudLayer();
  const state = {};
  const baseView = {
    visible: true,
    reduced: false,
    level: 2,
    xpFracQ: 0.4,
    xpFlashAt: -1,
    xpFlashing: false,
    levelRideText: '',
    banked: 0,
    pickText: '',
    pickPulsing: false,
    pickPulseAt: -1,
    bannerOwnsTop: false,
    subCallActive: false,
    bossVisible: false,
    bossKicker: '',
    bossName: '',
    bossPctText: '',
    bossFracQ: 1,
    bossAria: '',
    bossInst: '',
    roundKicker: 'ROUND 1',
    roundName: 'Warm Up',
    roundNum: '6',
    roundUnit: 'left',
    roundMode: 'fight',
    chainVisible: true,
    chainMult: '×2',
    chainCount: 10,
    chainLine: 'Clean shot.',
    chainTier: 2,
    chainOverdrive: false,
    chainUrgency: '',
    chainDepleteQ: 0.8,
    chainAria: 'Chain ×2',
    scrapVal: 120,
    scoreVal: 800,
    scrapText: '120',
    scoreText: '800',
    roomMultText: '',
    roomFlashAt: -1,
    castSig: '',
    guidanceText: '',
    guidanceWarn: false,
    twistText: '',
    heroCueText: '',
    heroCueState: '',
    modsText: '',
    deathText: '',
  };

  try {
    // First mount: no swap animation, immediate exact counters
    layer.update(state, { ...baseView });
    assert.equal(layer.dom.roundName.textContent, 'Warm Up');
    assert.equal(layer.dom.roundName.dataset.swap, undefined, 'initial mount must not trigger text swap');
    assert.equal(layer.dom.scrapNum.textContent, '120');
    assert.equal(layer.dom.scoreNum.textContent, '800');

    // Subsequent text change: flips data-swap to trigger crossfade+slide
    layer.update(state, { ...baseView, roundName: 'Mind the Gap', chainLine: 'Off the wall!', scrapVal: 240, scrapText: '240', scoreVal: 1860, scoreText: '1,860' });
    assert.equal(layer.dom.roundName.textContent, 'Mind the Gap');
    assert.equal(layer.dom.roundName.dataset.swap, 'a');
    assert.equal(layer.dom.chainLine.dataset.swap, 'a');
    assert.equal(layer.dom.scrapNum.textContent, '240');
    assert.equal(layer.dom.scoreNum.textContent, '1,860');

    // Second change flips a -> b cleanly without reflow
    layer.update(state, { ...baseView, roundName: 'Iron Maw', chainLine: 'Boom!', scrapVal: 300, scrapText: '300', scoreVal: 2100, scoreText: '2,100' });
    assert.equal(layer.dom.roundName.dataset.swap, 'b');
    assert.equal(layer.dom.chainLine.dataset.swap, 'b');

    // Reduced motion clears data-swap while still updating text immediately
    layer.update(state, { ...baseView, reduced: true, roundName: 'Deep Water', chainLine: 'Keep it moving.' });
    assert.equal(layer.dom.roundName.textContent, 'Deep Water');
    assert.equal(layer.dom.roundName.dataset.swap, undefined);
    assert.equal(layer.dom.chainLine.dataset.swap, undefined);
  } finally {
    layer.destroy();
    globalThis.document = prevDoc;
  }
});

test('HUD-POLISH-1: flightMinimap seeds initial contacts at full size and fades/scales new contacts in', () => {
  const ops = [];
  function makeCtx() {
    let alpha = 1;
    let lastScale = 1;
    const stack = [];
    const ctx = {
      ops,
      set globalAlpha(v) { alpha = v; },
      get globalAlpha() { return alpha; },
      save() { stack.push({ alpha, lastScale }); },
      restore() { const s = stack.pop(); if (s) { alpha = s.alpha; lastScale = s.lastScale; } },
      clearRect() {},
      fillRect() {},
      drawImage() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      quadraticCurveTo() {},
      rect() {},
      strokeRect() {},
      clip() {},
      fill() { ops.push({ ctx, op: 'fill', alpha, scale: lastScale }); },
      stroke() {},
      translate() {},
      rotate() {},
      scale(sx) { lastScale = sx; },
      setTransform() {},
      setLineDash() {},
      fillText() {},
      strokeText() {},
      measureText(t) { return { width: String(t || '').length * 6 }; },
      createRadialGradient() { return { addColorStop() {} }; },
      createLinearGradient() { return { addColorStop() {} }; },
    };
    return ctx;
  }
  const noop = () => {};
  let mainCtx = null;
  const makeCanvas = () => {
    const c = {
      width: 320,
      height: 190,
      className: '',
      style: {},
      setAttribute: noop,
      addEventListener: noop,
      removeEventListener: noop,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 190 }),
      getContext: () => {
        const ctx = makeCtx();
        if (!mainCtx) mainCtx = ctx;
        return ctx;
      },
    };
    return c;
  };
  const doc = { createElement: () => makeCanvas() };
  const minimap = createFlightMinimap(doc, 1, noop);
  const player = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  const initialHostile = { entity: { id: 101, pos: { x: 80, z: 40 }, vel: { x: 0, z: 0 }, rot: 0, alive: true, data: { enemyTypeId: 'raider' } }, distanceSq: 8000 };
  const arrivingHostile = { entity: { id: 202, pos: { x: -90, z: -30 }, vel: { x: 0, z: 0 }, rot: 0, alive: true, data: { enemyTypeId: 'raider' } }, distanceSq: 9000 };

  // Frame 1: seeds initial contact at full scale/alpha (no fade on initial paint)
  ops.length = 0;
  minimap.paint({ player, range: 600, hostile: [initialHostile], nowMs: 1000, reducedMotion: false });
  const frame1Fills = ops.filter((o) => o.ctx === mainCtx);
  const frame1MinScale = Math.min(...frame1Fills.map((o) => o.scale));
  assert.ok(frame1MinScale >= 0.9, `initial contact must seed at full scale (saw ${frame1MinScale})`);

  // Frame 2: new contact enters with lower scale and alpha
  ops.length = 0;
  minimap.paint({ player, range: 600, hostile: [initialHostile, arrivingHostile], nowMs: 1020, reducedMotion: false });
  const frame2Fills = ops.filter((o) => o.ctx === mainCtx);
  const enteringFills = frame2Fills.filter((o) => o.scale < frame1MinScale * 0.85);
  assert.ok(enteringFills.length > 0, 'newly appearing contact must scale in from below full size');
  assert.ok(enteringFills.some((o) => o.alpha < 0.45), 'newly appearing contact must fade in');

  // Frame 3 (after 240 ms): settled back to full scale
  ops.length = 0;
  minimap.paint({ player, range: 600, hostile: [initialHostile, arrivingHostile], nowMs: 1260, reducedMotion: false });
  const settledFills = ops.filter((o) => o.ctx === mainCtx && o.scale < frame1MinScale * 0.95);
  assert.equal(settledFills.length, 0, 'contact must reach full scale after entrance duration');

  // Reduced motion: brand-new contact renders immediately at full scale
  const thirdHostile = { entity: { id: 303, pos: { x: 50, z: -70 }, vel: { x: 0, z: 0 }, rot: 0, alive: true, data: { enemyTypeId: 'raider' } }, distanceSq: 7400 };
  ops.length = 0;
  minimap.paint({ player, range: 600, hostile: [initialHostile, arrivingHostile, thirdHostile], nowMs: 1300, reducedMotion: true });
  assert.equal(ops.filter((o) => o.ctx === mainCtx && o.scale < frame1MinScale * 0.95).length, 0, 'reduced motion must skip contact entrance scale');

  minimap.dispose();
});
