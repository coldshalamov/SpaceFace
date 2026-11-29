// Package 5 — Everyday Steam-Ready Polish (W4 steam-readiness pass, 2026-11-20):
//   1. the shared overlay focus trap contract, proved on a real DOM double;
//   2. Photo mode / Replay / Clips wiring the trap, first-focus and dialog ARIA;
//   3. quiet boot — no motion-preference modal, first boot lands on mainMenu;
//   4. the bank-stream weapon voice and the polished core-loop hero recipes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { installDom } from './helpers/mini-dom.mjs';
import {
  FOCUSABLE_SELECTOR, focusableIn, focusFirstControl, trapOverlayTab,
} from '../src/ui/overlayFocusTrap.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import { hasCueVariants } from '../src/audio/cueVariants.js';

const recipeById = new Map(RECIPES.map((r) => [r.id, r]));

function buildBar(doc) {
  const bar = doc.createElement('div');
  const names = ['exposure', 'look', 'fov', 'capture', 'close'];
  const controls = {};
  for (const name of names) {
    const btn = doc.createElement('button');
    btn.textContent = name;
    bar.appendChild(btn);
    controls[name] = btn;
  }
  doc.body.appendChild(bar);
  return { bar, controls };
}

function keyEv(key, shiftKey = false) {
  let prevented = false;
  return { key, shiftKey, preventDefault() { prevented = true; }, get prevented() { return prevented; } };
}

test('focus trap: forward wrap, reverse wrap, mid-list passthrough, non-Tab ignore', () => {
  const dom = installDom();
  try {
    const { bar, controls } = buildBar(dom.document);
    const items = focusableIn(bar);
    assert.equal(items.length, 5, 'all five photo controls are focusable in order');
    assert.equal(items[0], controls.exposure, 'document order: exposure first');
    assert.equal(items[4], controls.close, 'document order: close last');

    // focusFirstControl honours a valid preferred control, falls back to the first.
    assert.equal(focusFirstControl(bar, controls.capture), controls.capture);
    assert.equal(dom.document.activeElement, controls.capture);
    assert.equal(focusFirstControl(bar), controls.exposure, 'no preferred -> first control');

    // Mid-list Tab passes through untouched (native advance within the overlay).
    controls.look.focus();
    const mid = keyEv('Tab');
    assert.equal(trapOverlayTab(bar, mid), false, 'mid-list Tab is native');
    assert.equal(mid.prevented, false);

    // Forward wrap on the last control.
    controls.close.focus();
    const fwd = keyEv('Tab');
    assert.equal(trapOverlayTab(bar, fwd), true, 'last control wraps forward');
    assert.equal(fwd.prevented, true);
    assert.equal(dom.document.activeElement, controls.exposure, 'wraps to the first control');

    // Reverse wrap on the first control.
    const rev = keyEv('Tab', true);
    assert.equal(trapOverlayTab(bar, rev), true, 'first control wraps backward');
    assert.equal(rev.prevented, true);
    assert.equal(dom.document.activeElement, controls.close, 'wraps to the last control');

    // Focus outside the overlay: Tab pulls it inside (first forward, last in reverse).
    dom.document.activeElement = null;
    const pull = keyEv('Tab');
    assert.equal(trapOverlayTab(bar, pull), true);
    assert.equal(dom.document.activeElement, controls.exposure);
    dom.document.activeElement = null;
    const pullRev = keyEv('Tab', true);
    assert.equal(trapOverlayTab(bar, pullRev), true);
    assert.equal(dom.document.activeElement, controls.close);

    // Non-Tab keys are ignored entirely.
    const other = keyEv('Escape');
    assert.equal(trapOverlayTab(bar, other), false, 'Escape is not the trap business');

    // Hidden and disabled controls are skipped; an empty overlay never traps.
    controls.fov.setAttribute('disabled', '');
    controls.look.setAttribute('hidden', '');
    const slim = focusableIn(bar);
    assert.deepEqual(slim.map((el) => el.textContent), ['exposure', 'capture', 'close'], 'hidden/disabled skipped');
    const empty = dom.document.createElement('div');
    dom.document.body.appendChild(empty);
    assert.equal(focusableIn(empty).length, 0);
    assert.equal(trapOverlayTab(empty, keyEv('Tab')), false, 'nothing focusable -> no trap');
    assert.equal(focusFirstControl(empty), null);
  } finally {
    dom.restore();
  }
});

test('FOCUSABLE_SELECTOR matches the shipped contract', () => {
  assert.equal(FOCUSABLE_SELECTOR,
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])');
});

test('photo mode, replay and clips wire the trap, first focus and dialog ARIA', () => {
  const pause = readFileSync(new URL('../src/ui/screens/pause.js', import.meta.url), 'utf8');
  assert.match(pause, /import \{ focusFirstControl, trapOverlayTab \} from '\.\.\/overlayFocusTrap\.js'/, 'pause imports the trap');
  assert.match(pause, /trapOverlayTab\(bar, ev\)/, 'photo bar traps Tab');
  assert.match(pause, /focusFirstControl\(bar, captureBtn\)/, 'photo focus lands on Capture');
  assert.match(pause, /bar\.setAttribute\('role', 'dialog'\)/, 'photo bar is a dialog');
  assert.match(pause, /bar\.setAttribute\('aria-modal', 'true'\)/, 'photo bar is modal');
  assert.match(pause, /bar\.setAttribute\('aria-label', 'Photo mode controls'\)/, 'photo bar labelled');

  const replay = readFileSync(new URL('../src/ui/screens/replay.js', import.meta.url), 'utf8');
  assert.match(replay, /import \{ focusFirstControl, trapOverlayTab \} from '\.\.\/overlayFocusTrap\.js'/, 'replay imports the trap');
  assert.match(replay, /trapOverlayTab\(container, ev\)/, 'replay traps Tab');
  assert.match(replay, /focusFirstControl\(this\._view\.container\)/, 'replay onShow focuses first control');

  const clips = readFileSync(new URL('../src/ui/screens/clips.js', import.meta.url), 'utf8');
  assert.match(clips, /import \{ focusFirstControl, trapOverlayTab \} from '\.\.\/overlayFocusTrap\.js'/, 'clips imports the trap');
  assert.match(clips, /trapOverlayTab\(container, ev\)/, 'clips traps Tab');
  assert.match(clips, /focusFirstControl\(this\._view\.container\)/, 'clips onShow focuses first control');
});

test('quiet boot: no motion-preference modal even when the OS asks for reduced motion', () => {
  // The ask is retired outright (DEAD-PATHS-1): the boot path must simply not ask, and the
  // first screen is the main menu pushed by name. No ask gate may exist to call.
  const uiRootSource = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
  assert.doesNotMatch(uiRootSource, /shouldAskMotionPreference|firstBootScreenId|motionAsk/,
    'OS reduce-motion must not interrupt boot — no ask gate is wired anywhere');
  assert.match(uiRootSource, /pushScreen\('mainMenu'\)/, 'first boot lands on the main menu directly');
  const accessSource = readFileSync(new URL('../src/ui/accessibility.js', import.meta.url), 'utf8');
  assert.doesNotMatch(accessSource,
    /export\s+(?:async\s+)?(?:function|const|let|var)\s+(?:shouldAskMotionPreference|firstBootScreenId|FIRST_BOOT_MOTION_ASK_ID|MOTION_ASK_CHOICES)\b/,
    'the ask helpers are deleted, not merely switched off — nothing is exported to call');
});

test('sfx_wpn_bank_stream recipe: the ricochet-stream ping, variant-eligible', () => {
  const r = recipeById.get('sfx_wpn_bank_stream');
  assert.ok(r, 'bank stream recipe exists');
  assert.equal(r.category, 'weapon');
  assert.equal(r.type, 'oscillator');
  assert.equal(r.wave, 'triangle');
  assert.equal(r.baseFreq, 1180);
  assert.deepEqual(r.freqSweep, [1180, 640]);
  assert.equal(r.filterType, 'bandpass');
  assert.equal(r.filterFreq, 1650);
  assert.equal(r.distortionCurve, 'tanh', 'distortion obeys the tanh contract');
  assert.equal(r.distortionAmount, 0.18);
  assert.equal(r.transientClick?.gain, 0.35);
  assert.deepEqual(r.pitchRange, [0.95, 1.07]);
  assert.equal(hasCueVariants('sfx_wpn_bank_stream'), true, 'bank stream joins the varied weapon cues');
});

test('core-loop hero recipes carry their tactile polish with tanh parity', () => {
  const release = recipeById.get('sfx_massline_release');
  assert.equal(release.distortionAmount, 0.22, 'massline release distortion');
  assert.equal(release.distortionCurve, 'tanh');
  assert.equal(release.transientClick?.gain, 0.45);
  assert.deepEqual(release.pitchRange, [0.95, 1.06]);

  const creak = recipeById.get('sfx_tether_strain_creak');
  assert.equal(creak.filterQ, 6.0, 'strain creak bites under tension');
  assert.equal(creak.distortionAmount, 0.28);
  assert.equal(creak.distortionCurve, 'tanh');

  const det = recipeById.get('sfx.chargeDetonate');
  assert.equal(det.distortionAmount, 0.45, 'bomb detonation distortion');
  assert.equal(det.distortionCurve, 'tanh');
  assert.deepEqual(det.subBass, { startFreq: 95, endFreq: 28, dur: 0.38, gain: 0.9 }, 'detonation low-end weight');
  assert.equal(det.transientClick?.gain, 0.7);

  const chord = recipeById.get('sfx_promotion_chord');
  assert.deepEqual(chord.subBass, { startFreq: 196, endFreq: 294, dur: 0.34, gain: 0.42 }, 'promotion warmth');
});
