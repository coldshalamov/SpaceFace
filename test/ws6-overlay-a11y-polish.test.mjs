// WS6 — overlay focus/Escape/Tab accessibility polish. The repo has no DOM harness in node
// tests, so these pin the behavioral contracts at the wiring seams (the established pattern in
// contact-hail-contract.test.mjs): every assertion names the behavior the source must carry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hail = readFileSync(new URL('../src/ui/contactHailPrompt.js', import.meta.url), 'utf8');
const find = readFileSync(new URL('../src/ui/globalFind.js', import.meta.url), 'utf8');
const pause = readFileSync(new URL('../src/ui/screens/pause.js', import.meta.url), 'utf8');
const trap = readFileSync(new URL('../src/ui/overlayFocusTrap.js', import.meta.url), 'utf8');

test('contactHailPrompt owns Escape while the details panel is open', () => {
  const keydown = hail.slice(hail.indexOf('function onKeyDown'), hail.indexOf('function onKeyDown') + 1500);
  assert.ok(keydown.includes("event.key === 'Escape'"), 'Escape handled');
  assert.ok(keydown.includes('hidePanel()'), 'Escape closes the panel');
  assert.ok(keydown.includes('preventDefault()') && keydown.includes('stopPropagation()'), 'Escape never pops Pause underneath');
  assert.ok(keydown.includes('openerEl') && keydown.includes('.focus()'), 'focus restores to the opener');
  assert.ok(keydown.includes('isConnected'), 'stale opener guard');
});

test('contactHailPrompt traps Tab inside the panel via the shared trap', () => {
  assert.ok(hail.includes("import { trapOverlayTab, focusFirstControl } from './overlayFocusTrap.js'"), 'shared trap imported');
  const keydown = hail.slice(hail.indexOf('function onKeyDown'), hail.indexOf('function onKeyDown') + 1500);
  assert.ok(keydown.includes("event.key === 'Tab'") && keydown.includes('trapOverlayTab(panel'), 'Tab cycles inside the panel');
  // focus lands inside the panel when it opens
  assert.ok(hail.includes('focusFirstControl(panel)'), 'first control focused on open');
  assert.ok(hail.includes('openerEl = document.activeElement'), 'opener captured on open');
});

test('globalFind Tab runs the full ring through trapOverlayTab', () => {
  assert.ok(find.includes("import { trapOverlayTab } from './overlayFocusTrap.js'"), 'trap imported');
  const onKey = find.slice(find.indexOf('function onKey'), find.indexOf('function onKey') + 1200);
  assert.ok(onKey.includes('trapOverlayTab(pane'), 'full-ring trap wired');
  assert.ok(!onKey.includes('sf-find__dismiss\') : input)'), 'hardcoded two-element bounce retired');
  assert.ok(onKey.includes("ev.key === 'Escape'") && onKey.includes('close()'), 'Escape still closes cleanly');
});

test('pause Photo mode restores focus to the opener element', () => {
  const enter = pause.slice(pause.indexOf('function enterPhoto('), pause.indexOf('function enterPhoto(') + 400);
  assert.ok(enter.includes('photoOpener = document.activeElement'), 'opener captured entering Photo');
  const exit = pause.slice(pause.indexOf('function exitPhoto('), pause.indexOf('function exitPhoto(') + 1500);
  assert.ok(exit.includes('photoOpener') && exit.includes('isConnected'), 'exit prefers the opener when connected');
  assert.ok(exit.includes('els.bResume') || exit.includes('els && els.bResume'), 'falls back to resume');
  assert.ok(exit.includes('photoOpener = null'), 'opener reference released');
});

test('trapOverlayTab is a genuine wrap-around trap', () => {
  assert.ok(trap.includes('export function trapOverlayTab'), 'exported');
  assert.ok(trap.includes('export function focusFirstControl'), 'focus helper exported');
  // the trap must handle both directions and wrap at both ends
  assert.ok(/shiftKey/.test(trap), 'shift+tab reverse direction');
  assert.ok(/preventDefault/.test(trap), 'trap owns the keypress');
});

test('accessibility radar comment no longer claims color-only squares', () => {
  const a11y = readFileSync(new URL('../src/ui/accessibility.js', import.meta.url), 'utf8');
  const radarBlock = a11y.slice(a11y.indexOf('RADAR BLIPS'), a11y.indexOf('RADAR BLIPS') + 700);
  assert.ok(!radarBlock.includes('identical 3.2px SQUARES'), 'stale color-only claim gone');
  assert.ok(radarBlock.includes('semanticShape'), 'notes the glyph silhouette resolution');
});
