// The player-truth route must read the terminal startup pane, not wait out its timeout over it.
// The captured Swarm active failure presented "The first world picture could not be presented.
// Try again." while routes.mjs polled for 600 s and reported a generic "flight did not become
// active" timeout, hiding the cause the running game had already shown. No browser is started here:
// the pane's recorded fields and the reader's decision are exercised directly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { bootToMenu, readStartupFailure, startupFailureQuote, waitBootOverlayGone, waitForLaunchCondition, waitUntilFlight } from '../scripts/player-truth/routes.mjs';
import { quoteLoadError } from '../scripts/player-truth/environment.mjs';

function recoveryPage({ hidden = false, reconnecting = false } = {}) {
  const fields = {
    '.sf-state__word': { getAttribute: key => key === 'data-sf-code' ? 'GRAPHICS_RECOVERY_FAILED' : null },
    '.sf-state__head': { textContent: 'Graphics interrupted' },
    '.sf-state__fills': { textContent: 'The flight picture could not recover safely.' },
    '.sf-state__detail': { textContent: 'Restart from the main menu to recover. Progress since your last save may be lost.' },
  };
  const pane = {
    getClientRects: () => [{}],
    querySelector: key => fields[key],
    getAttribute: key => key === 'data-failure-message' ? 'Canvas allocation failed' : null,
  };
  const overlay = {
    querySelector: key => !reconnecting && key === '.sf-launch-failed[role="alertdialog"][aria-labelledby="runtime-failure-headline"]' ? pane : null,
    getAttribute: () => null,
  };
  const document = {
    getElementById: key => key === 'boot-overlay' ? overlay : null,
    body: { innerText: reconnecting ? 'Reconnecting the ship' : 'GRAPHICS INTERRUPTED\nRestart to main menu\nCopy details' },
  };
  const getComputedStyle = node => ({ opacity: 1, display: node === overlay && hidden ? 'none' : 'flex' });
  const window = { SF: { state: { mode: 'flight', run: { phase: 'active' }, render: { contextLost: true } } } };
  return {
    async evaluate(fn, arg) { return runInNewContext(`(${fn})(arg)`, { document, getComputedStyle, window, arg }); },
    async waitForTimeout() { assert.fail('terminal failure or active flight must settle on the first check'); },
  };
}

test('a visible runtime failure wins even if the frozen state already says active flight', async () => {
  for (const active of [true, false]) {
    await assert.rejects(waitUntilFlight(recoveryPage(), { active }), error => {
      assert.equal(error.startupFailure, error.message);
      assert.match(error.message, /^Graphics interrupted \(GRAPHICS_RECOVERY_FAILED\): The flight picture could not recover safely\. Restart from the main menu.*Canvas allocation failed$/);
      return true;
    });
  }
});

test('a temporary reconnect or hidden error does not qualify as terminal', async () => {
  await waitUntilFlight(recoveryPage({ reconnecting: true }));
  await waitUntilFlight(recoveryPage({ hidden: true }));
});

test('a terminal pane that takes over the loading overlay cuts its wait short', async () => {
  const page = recoveryPage();
  let calls = 0;
  page.waitForFunction = async (_fn, _arg, { timeout }) => {
    assert.ok(timeout <= 2000);
    calls++;
    throw Object.assign(new Error('overlay still up'), { name: 'TimeoutError' });
  };
  await assert.rejects(waitBootOverlayGone(page), /Graphics interrupted.*Canvas allocation failed/);
  assert.equal(calls, 1);
});

test('a reconnect can settle inside the launch budget without resetting it', async () => {
  const page = recoveryPage({ reconnecting: true });
  const slices = [];
  page.waitForFunction = async (_fn, _arg, { timeout }) => {
    slices.push(timeout);
    if (slices.length === 2) return 'ready';
    throw Object.assign(new Error('still waiting'), { name: 'TimeoutError' });
  };
  assert.equal(await waitForLaunchCondition(page, () => true, null, { timeout: 2500 }), 'ready');
  assert.equal(slices.length, 2);
  assert.ok(slices[1] > 0 && slices[0] + slices[1] <= 2500);
  await assert.rejects(waitForLaunchCondition(page, () => false, null, { timeout: 2500 }),
    { name: 'TimeoutError', message: /2500ms.*still waiting/ });
});

// Fields exactly as the frozen capture presented them (loadingPresenter.showStartupFailure).
const capturedPane = () => ({
  found: true,
  overlayVisible: true,
  paneVisible: true,
  stage: 'opening-flight-paint',
  code: 'OPENING_PAINT_DEADLINE',
  headline: 'Startup could not finish',
  detail: 'The first world picture could not be presented. Try again.',
  text: 'STOPPED DURING OPENING FLIGHT PAINT Startup could not finish The launch stopped during opening-flight-paint. The first world picture could not be presented. Try again. Try again Back to menu',
});

test('the terminal startup pane quotes its own stage and cause', () => {
  assert.equal(startupFailureQuote(capturedPane()),
    'startup failed during opening-flight-paint (OPENING_PAINT_DEADLINE): The first world picture could not be presented. Try again.');
});

test('a terminal pane is quoted even when its detail alone would read as a known load sentence', () => {
  // This is why the thrown error carries a marker: run.mjs must not whitelist a pane the game
  // itself presented as terminal. The reader still names the stage.
  const sentence = 'The game could not start. Try again. Your saves are unchanged.';
  assert.notEqual(quoteLoadError(sentence), null, 'fixture: the sentence is on the environment whitelist');
  assert.equal(startupFailureQuote({ ...capturedPane(), detail: sentence }),
    `startup failed during opening-flight-paint (OPENING_PAINT_DEADLINE): ${sentence}`);
});

test('an empty detail falls back to the pane text and then the headline', () => {
  assert.match(startupFailureQuote({ ...capturedPane(), detail: '', text: 'STOPPED DURING ARMORY' }), /STOPPED DURING ARMORY$/);
  assert.match(startupFailureQuote({ ...capturedPane(), detail: '', text: '' }), /Startup could not finish$/);
});

test('a pane left behind by a retry or a hidden overlay is not a live failure', () => {
  assert.equal(startupFailureQuote({ ...capturedPane(), paneVisible: false }), null);
  assert.equal(startupFailureQuote({ ...capturedPane(), overlayVisible: false }), null);
  assert.equal(startupFailureQuote({ found: false }), null);
  assert.equal(startupFailureQuote(), null);
});

test('readStartupFailure reads the pane facts and survives a page that cannot answer', async () => {
  const page = { evaluate: async () => capturedPane() };
  assert.match(await readStartupFailure(page), /^startup failed during opening-flight-paint/);
  const gone = { evaluate: async () => { throw new Error('page closed'); } };
  assert.equal(await readStartupFailure(gone), null);
});

test('ordinary active flight with no pane reports no startup failure', async () => {
  const page = { evaluate: async () => ({ found: false }) };
  assert.equal(await readStartupFailure(page), null);
});

test("the boot shell's failed import is quoted with the module cause, and a scheduled retry is not", async () => {
  // Captured on 2026-10-27 from a published-master candidate that could not boot: the shell
  // marked the overlay "failed" and put the missing-export error in the loading detail, while the
  // route only recognised the loadingPresenter pane and reported "main menu did not appear".
  const shell = {
    found: true, overlayVisible: true, paneVisible: true,
    stage: 'boot import', code: 'BOOT_IMPORT',
    headline: 'Startup could not finish',
    detail: 'Reload to try again. Your saved games have not been changed. (The requested module '
      + "'./masslinePresentation.js' does not provide an export named 'resolveMasslineCableRadiance')",
    text: '',
  };
  assert.equal(startupFailureQuote(shell),
    'startup failed during boot import (BOOT_IMPORT): Reload to try again. Your saved games have not been changed. '
    + "(The requested module './masslinePresentation.js' does not provide an export named 'resolveMasslineCableRadiance')");
  // A hidden shell (already reloading/back) is not a live failure.
  assert.equal(startupFailureQuote({ ...shell, overlayVisible: false }), null);
  // The presenter's own reader must accept the shell shape too, not only the pane shape.
  const page = { evaluate: async () => shell };
  assert.match(await readStartupFailure(page), /^startup failed during boot import/);
});

test('the menu route starts readiness polling at document commit while game modules initialize', async () => {
  let navigation = null;
  let evaluations = 0;
  const page = {
    async goto(_url, options) {
      navigation = options;
      assert.equal(options.waitUntil, 'commit', 'boot polling must not wait for slow module evaluation');
    },
    async evaluate() {
      evaluations += 1;
      if (evaluations === 1) return '';
      if (evaluations === 2) return { found: false };
      return true;
    },
    async waitForTimeout() {},
    locator() {
      return { first() { return this; }, async isVisible() { return false; } };
    },
  };
  const steps = [];

  await bootToMenu(page, 'http://127.0.0.1:8123/', (...step) => steps.push(step));

  assert.deepEqual(navigation, { waitUntil: 'commit' });
  // Readiness reporting now settles the cinematic first: the dismissed/not-shown verdict is a
  // real step before 'main menu' (2026-10-31 route work), not an unobserved gap in the report.
  assert.deepEqual(steps, [
    ['intro-not-shown', true, 'fresh route reached the menu without a visible cinematic'],
    ['main menu', true, 'menu visible'],
  ]);
});
