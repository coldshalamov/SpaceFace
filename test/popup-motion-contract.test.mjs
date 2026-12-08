// Popup motion contract — every transient surface enters cleanly and honours the in-game
// Motion setting (html.sf-reduce-motion), the one reduced-motion switch: no stylesheet
// reads the OS prefers-reduced-motion media query.
// Style: static source pins like test/j07-hud-contract.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

const hudStyles = read('../src/ui/views/hudStyles.js');
const hudSrc = read('../src/ui/hud.js');
const toastsSrc = read('../src/ui/toasts.js');
const floatSrc = read('../src/ui/floatingText.js');
const lawSrc = read('../src/ui/sectorLawPresenter.js');
// G16-02: contactHailPrompt's and stuntCallout's injected sheets retired to styles/ui.css —
// their motion and its Motion setting guard live in the same canonical sheet now.
const uiCss = read('../styles/ui.css');
const hailSrc = uiCss;
const stuntSrc = uiCss;
const wingmanSrc = read('../src/ui/wingmanRadial.js');
const deckCss = read('../styles/prompt-deck.css');
const commsCss = read('../styles/commsradial.css');

const MEDIA = 'prefers-reduced-motion';
const CLASS_SWITCH = 'html.sf-reduce-motion';

function assertMotionSettingGuard(name, src) {
  assert.ok(!src.includes(MEDIA), `${name} must not read the OS reduced-motion media query (${'owner rule (advisor call 3): the Motion setting decides, no stylesheet reads the OS media query'})`);
  assert.ok(src.includes(CLASS_SWITCH), `${name} must honour the in-game html.sf-reduce-motion switch`);
}

test('every popup motion surface carries the Motion setting guard', () => {
  assertMotionSettingGuard('prompt-deck.css', deckCss);
  assertMotionSettingGuard('hudStyles (alerts/toasts/discovery)', hudStyles);
  assertMotionSettingGuard('floatingText', floatSrc);
  assertMotionSettingGuard('contactHailPrompt', hailSrc);
  assertMotionSettingGuard('commsradial.css', commsCss);
  assertMotionSettingGuard('hud.js travel tape', hudSrc);
  assertMotionSettingGuard('sectorLawPresenter', lawSrc);
  assertMotionSettingGuard('stuntCallout', stuntSrc);
  assertMotionSettingGuard('wingmanRadial', wingmanSrc);
});

test('no popup entrance snaps in', () => {
  assert.match(hudStyles, /@keyframes sf-alert-in/, 'alert pills fade in');
  assert.match(hailSrc, /@keyframes sf-contact-hail-in/, 'hail panel slides in');
  assert.match(deckCss, /@keyframes sf-prompt-in/, 'decisions slide in');
  assert.match(stuntSrc, /@keyframes sf-stuntcall-rise/, 'stunt callouts rise');
  // floatingText rises in JS, not CSS — the per-frame transform owns motion outright (a spawn
  // carries an upward vy in px/s that integrates into translate3d every frame; popScale owns
  // the entrance and stills under the Motion setting). Pin the live mechanism:
  // a dead @keyframes pin would pass while the rise itself was gone.
  assert.match(floatSrc, /n\.vy = -/, 'damage numbers spawn with an upward velocity');
  // The rise integrates vy·age every frame; world-anchored receipts ride their own fixed offset.
  assert.match(floatSrc, /rise = n\.worldReceipt \? -45 : n\.vy \* n\.age/, 'damage numbers rise — vy integrates into the transform');
  assert.match(floatSrc, /reduced \? 1 : popScale/, 'the snap-pop entrance stills under reduced motion');
});

test('the alert danger pulse and entrances cut under reduced motion', () => {
  assert.match(hudStyles, /sf-alertpulse/, 'danger pulse exists');
  const guardCount = (hudStyles.match(/\.sf-alert \{ animation:none; \}/g) || []).length;
  assert.ok(guardCount >= 2, `the Motion setting guard must still the .sf-alert pulse (found ${guardCount})`);
});

test('toast dismiss plays the exit fade before removal', () => {
  const dismissStart = toastsSrc.indexOf('function dismiss(');
  assert.ok(dismissStart > 0, 'dismiss body locateable');
  const body = toastsSrc.slice(dismissStart, toastsSrc.indexOf('function tick()', dismissStart));
  assert.match(body, /sf-toast--out/, 'dismiss arms the exit class');
  const armAt = body.indexOf('sf-toast--out');
  const timerAt = body.indexOf('setTimeout', armAt);
  const removeAt = body.indexOf('removeChild', armAt);
  assert.ok(timerAt > 0 && removeAt > timerAt, 'removal waits a transition beat after the exit class');
  assert.match(body, /_dismissing/, 're-entrant dismiss is guarded');
  assert.match(body, /opts\.instant/, 'session-boundary teardown skips the exit beat');
  assert.match(toastsSrc, /dismiss\(live\[live\.length - 1\], \{ instant: true \}\)/,
    'save:loaded / game:new clear the lane synchronously');
});

test('toast cards show hover and keyboard focus affordances', () => {
  assert.match(hudStyles, /\.sf-toast:hover/, 'pointer hover reads as interactive');
  assert.match(hudStyles, /\.sf-toast:focus-visible/, 'keyboard focus ring exists');
});

test('wingman radial keeps one copy of its a11y tail', () => {
  const mediaCount = (wingmanSrc.match(/@media ?\(prefers-reduced-motion/g) || []).length;
  assert.equal(mediaCount, 0, `no OS reduced-motion media block (found ${mediaCount})`);
  const forcedCount = (wingmanSrc.match(/@media \(forced-colors:active\)/g) || []).length;
  assert.equal(forcedCount, 1, `forced-colors block must appear once (found ${forcedCount})`);
});
