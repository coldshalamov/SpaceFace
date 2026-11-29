// FRAME-LOOP-1: one frame loop. The presentation runner owns requestAnimationFrame; every per-frame
// UI job rides the one UI frame clock (src/ui/uiFrameClock.js), which uiRoot.frame pumps inside the
// presented frame. A screen that is not open has nothing on the clock, so nothing ticks.
//
// This scan fails on any requestAnimationFrame / setInterval call in src/** that is not in the
// allow-list below. Each entry names why that clock cannot ride the presented frame. Counts are
// exact: a new call in a listed file needs its own reason (or should use the UI frame clock).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');

const BOOT = 'boot/loading surface: runs before the presentation runner starts or while it is not presenting (loading veil, restore), so it cannot ride the UI frame clock';
const RENDER = 'render-owned, pending: src/render/** is outside the UI lane (listed, not changed here)';

const ALLOW = new Map([
  // Audio keeps mixing while the runner is not presenting (loading veil, restores); its body
  // already rides a bounded background task.
  ['src/audio/audioSystem.js', [2, 'audio mix driver: must keep running while the presentation runner is not presenting (loading veil, restore); the body posts to a bounded background task']],
  // Boot and loading.
  ['src/main.js', [5, 'boot/load frame waits (nextFrame/nextPaint and their starvation probe) await a real browser paint with a timer fallback, plus the loading-gate detail heartbeat (500 ms, only while a load gate is pending)']],
  ['src/core/bootScheduler.js', [1, BOOT]],
  ['src/core/bootShellPacing.js', [2, BOOT]],
  ['src/save/saveSystem.js', [2, 'restore boundary: one-shot waits for a real paint while the runner is restoring (not presenting)']],
  ['src/ui/bootVisualizer.js', [1, BOOT]],
  ['src/ui/introSignalRemix.js', [1, BOOT]],
  ['src/ui/introSignalRemixBoot.js', [1, BOOT]],
  ['src/ui/loadingProgressDriver.js', [1, BOOT]],
  ['src/ui/loadingTerminalArt.js', [2, BOOT]],
  ['src/ui/orrery/bootRing.js', [1, BOOT]],
  ['src/ui/orrery/bootRingWorker.js', [1, 'boot ring worker: its own thread and OffscreenCanvas, off the main thread']],
  ['src/ui/asteroid/asteroidRenderer3d.js', [1, 'watchdog worker source string: beats from a worker so a stalled main thread can be detected']],
  // Diagnostics and capture tools.
  ['src/core/runtimeWitness.js', [1, 'runtime liveness witness: must keep beating when frames stop, to report the stall']],
  ['src/testing/playerTruth/reader.js', [2, 'player-truth harness reader: measures the browser frame itself (test harness, not shipped play)']],
  ['src/ui/agentFeedback.js', [2, 'agent feedback capture: waits on its own capture window, outside the game frame']],
  ['src/ui/screens/flightFootageCapture.js', [1, 'flight footage recorder: 10 Hz metadata sampling that must not stall with the frame cap or a hidden frame']],
  ['src/ui/screens/crucibleLabTelemetry.js', [1, 'lab-only telemetry panel: fixed-rate repaint, alive only while the lab panel is open']],
  // Fixed-rate polls with no event to ride.
  ['src/ui/watchlistHud.js', [1, 'watchlist pins: 1 Hz fixed-rate read of live prices (no price-change event exists); writes only on change']],
  ['src/ui/swarmTeaching.js', [1, 'veil recheck: 250 ms only while the loading veil covers a held teaching card (reads computed style, so never per frame)']],
  ['src/systems/stationBroadcast.js', [1, 'station broadcast ticker: fixed-rate presentation tick of the station news loop']],
  // Mobile control surface (src/systems/mobile is the phone deck's presentation).
  ['src/systems/mobile/laneTouchSurface.js', [2, 'touch stick surface: samples the finger every browser frame for input latency (pending move onto the UI frame clock)']],
  ['src/systems/mobile/view.js', [1, 'phone deck view: coalesces its repaint to one frame (pending move onto the UI frame clock)']],
  // Render-owned.
  ['src/render/asteroidInteriorPreview.js', [1, RENDER]],
  ['src/render/decodeTaskBudget.js', [3, RENDER]],
  ['src/render/graphicsLab.js', [1, RENDER]],
  ['src/render/npuLab.js', [2, RENDER]],
  ['src/render/npuLiveLab.js', [4, RENDER]],
  ['src/render/npuPlayground.js', [2, RENDER]],
  ['src/render/ordinaryFlightPicture.js', [2, RENDER]],
  ['src/render/partsLibrary.js', [1, RENDER]],
  ['src/render/pipelineReadiness.js', [1, RENDER]],
  ['src/render/poseAgeRecorder.js', [1, RENDER]],
  ['src/render/renderer.js', [2, RENDER]],
]);

const CALL = /(?:^|[^\w$])(?:[\w$]+\??\.)*(?:requestAnimationFrame|setInterval)\s*\(/g;

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1'))
    .join('\n');
}

function countCalls(source) {
  return (stripComments(source).match(CALL) || []).length;
}

function* sourceFiles(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (/\.m?js$/.test(name) && !name.endsWith('.test.mjs') && !name.endsWith('.generated.js')) yield path;
  }
}

test('no requestAnimationFrame or setInterval outside the allow-listed clocks (one frame loop)', () => {
  const found = new Map();
  for (const file of sourceFiles(SRC)) {
    const n = countCalls(readFileSync(file, 'utf8'));
    if (n) found.set(relative(ROOT, file).split(sep).join('/'), n);
  }
  const problems = [];
  for (const [file, n] of found) {
    const entry = ALLOW.get(file);
    if (!entry) problems.push(`${file}: ${n} raw frame/interval clock(s); use the UI frame clock (src/ui/uiFrameClock.js) or add an allow-list entry with a reason`);
    else if (entry[0] !== n) problems.push(`${file}: allow-list says ${entry[0]}, found ${n}; a new clock needs its own reason, a removed one updates the entry`);
  }
  for (const [file] of ALLOW) if (!found.has(file)) problems.push(`${file}: allow-listed but has no clock any more; delete the entry`);
  assert.deepEqual(problems, []);
  for (const [file, [, reason]] of ALLOW) assert.ok(reason && reason.length > 20, `${file} needs a reason`);
});

test('uiRoot.frame pumps the UI frame clock and the ORRERY scheduler has no private rAF', () => {
  const runner = readFileSync(join(SRC, 'core', 'presentationRunner.js'), 'utf8');
  assert.match(runner, /requestAnimationFrame/, 'the presentation runner owns THE frame loop');
  const uiRoot = readFileSync(join(SRC, 'ui', 'uiRoot.js'), 'utf8');
  assert.match(uiRoot, /pumpUiFrame\(\)/, 'uiRoot.frame must pump the one UI frame clock');
  const motion = stripComments(readFileSync(join(SRC, 'ui', 'orrery', 'motion.js'), 'utf8'));
  assert.doesNotMatch(motion, /requestAnimationFrame\s*\(/, 'ORRERY springs ride the UI frame clock');
  assert.match(motion, /onUiFrame/);
});

test('the UI frame clock runs listeners until they return false and one-shots once', async () => {
  const clock = await import('../src/ui/uiFrameClock.js');
  clock.resetUiFrameClockForTests();
  const seen = [];
  let left = 2;
  clock.onUiFrame((now) => { seen.push(['loop', now]); return --left > 0; });
  const id = clock.requestUiFrame((now) => seen.push(['once', now]));
  const dropped = clock.requestUiFrame(() => seen.push(['dropped']));
  clock.cancelUiFrame(dropped);
  assert.equal(clock.uiFrameClockBusy(), true);
  clock.pumpUiFrame(10);
  clock.pumpUiFrame(20);
  clock.pumpUiFrame(30);
  assert.ok(id > 0);
  assert.deepEqual(seen, [['once', 10], ['loop', 10], ['loop', 20]]);
  assert.equal(clock.uiFrameClockBusy(), false, 'an empty clock costs nothing: nothing ticks');
  // A one-shot scheduled from inside a pump waits for the next frame, like requestAnimationFrame.
  clock.requestUiFrame(() => { seen.push(['outer']); clock.requestUiFrame(() => seen.push(['inner'])); });
  clock.pumpUiFrame(40);
  assert.deepEqual(seen.slice(-1), [['outer']]);
  clock.pumpUiFrame(50);
  assert.deepEqual(seen.slice(-1), [['inner']]);
});
