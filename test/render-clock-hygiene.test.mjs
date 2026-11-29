// INFERENCE_CLASSES render-clock-hygiene class — decor that advances on the wall clock while the
// drawn world is held reads as "frozen world, live decor", then jumps. The sanctioned pattern
// (EC-G11, src/render/presentedClock.js) scales any wall-clock animation by presentedAdvanceRatio;
// the sanctioned clock is state.simTime / frame dt. This scan fails on any wall-clock use in
// src/render that is neither (a) on a presentedAdvanceRatio line, nor (b) pinned in the inventory
// below as telemetry / throttle / tooling with a one-line reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RENDER = path.join(ROOT, 'src', 'render');

// Class-spec infra exclusions: loading/telemetry/pipeline plumbing, dev labs, workers.
const EXCLUDED_FILE = /(^renderer\.js|pipelineReadiness|openingGpuAdmission|graphicsLab|^npu|shader|^package|residency|texture|^asset|pictureWorker)/i;

// Per-file inventory of approved wall-clock use. Every entry needs a reason; a file that stops
// using the wall clock must leave the list (stale entries fail).
const INVENTORY = new Map(Object.entries({
  'asteroidInstancePool.js': 'instance-admission cost measurement, not animation',
  'asteroidInteriorPreview.js': 'dev-only asteroid interior preview lab harness (astlab), never in the player route',
  'authoredMotion.js': 'warn-storm heartbeat clock; the clip clock itself is sim-first with a presented-ratio-scaled wall fallback',
  'bloom.js': 'frame-cost telemetry; the film-grain frame index is a screen-space post effect, not world animation',
  'characters/ruckusModel.js': 'decode time-slice budgeting, not animation',
  'compilePresentSlice.js': 'present-slice compile cost telemetry',
  'decodeTaskBudget.js': 'decode pacing budget clock, not animation',
  'deepSkyPlates.js': 'sky-plate bake timing, not animation',
  'fleetLook.js': 'dev cost-measurement harness with an injectable clock; not on the player animation path',
  'gpuTimers.js': 'GPU timer telemetry',
  'imageSourceDedupe.js': 'image decode dedupe timing, not animation',
  'infrastructureMotion.js': 'decor scaled by presentedAdvanceRatio',
  'lawArenaDressing.js': 'decor scaled by presentedAdvanceRatio',
  'lineHardware.js': 'prefers state.simTime; wall fallback only for headless tools with no sim',
  'liveGeometryAdmission.js': 'geometry admission timing, not animation',
  'nocturne/director.js': 'CPU profile telemetry, not animation',
  'ordinaryFlightPicture.js': 'host-side worker-picture staging budgets, receipt-age, and first-playable telemetry — not world animation',
  'ordnanceMotionPresentation.js': 'decor scaled by presentedAdvanceRatio',
  'partsLibrary.js': 'admission escalation throttles and load-cost measurement, not animation',
  'pickupMotionPresentation.js': 'decor scaled by presentedAdvanceRatio',
  'pipelineAutoFlushPolicy.js': 'pipeline flush timing, not animation',
  'poseAgeRecorder.js': 'pose age telemetry',
  'precompile.js': 'precompile budget clock, not animation',
  'presentationPublisher.js': '4 ms frame-budget slice pacing during the apply pass, not animation',
  'presentPhaseTimers.js': 'present-phase telemetry clock',
  'programBinaryCache.js': 'cache entry timestamp, not animation',
  'runtime/hiddenSubtreeLifecycle.js': 'subtree lifecycle timing, not animation',
  'runtime/openingAdmissionPlanning.js': 'opening census timing, not animation',
  'runtime/shadowDepthStage.js': 'shadow warm-up timing and retry throttle, not animation',
  'scenarioProps47a.js': 'fixed: the emissive pulse integrates wall dt scaled by presentedAdvanceRatio; the raw clock read only measures the frame delta',
  'shadowReceiverTally.js': 'tally timing, not animation',
  'shipMicroMotion.js': 'decor scaled by presentedAdvanceRatio; lastFiredTime is a write-only record, never read',
  'ships/kestrelDamage.js': 'now is a caller-supplied parameter; the live renderer passes simNow — wall read is the headless fallback',
  'ships/shipDamage.js': 'now is a caller-supplied parameter; the live renderer passes simNow — wall read is the headless fallback',
  'ships/shipKit.js': 'now is a caller-supplied parameter; the live renderer passes simNow — wall read is the headless fallback',
  'shipShot.js': 'dev screenshot capture tool, never on the player route',
  'spaceBackground.js': 'background bake/promote cost telemetry, not animation',
  'surveyorSurfaceLibrary.js': 'texture load retry throttle, not animation',
  'thruster/volume/plumeNoiseVolume.js': 'noise-volume bake timing, not animation',
  'uiStage.js': 'admission milestone clock, not animation',
  'veilSettle.js': 'loading-veil settle timing, not animation',
  'velocityLanguage.js': 'a purity comment mentioning the ban, not a clock read',
  'vfx.js': 'decor scaled by presentedAdvanceRatio; the remaining clock times the opening warmup budget',
  'visualCullRadius.js': 'cull-radius drain throttle, not animation',
  'visualFactory.js': 'build cost telemetry, not animation',
  'visualOverrides.js': 'stand-in retry throttle, not animation',
  'weapons/distortionField.js': 'decor scaled by presentedAdvanceRatio',
  'worldObjectPicking.js': 'picking cost telemetry, not animation',
}));

function jsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'worker') continue; // worker plumbing is class-excluded
      out.push(...jsFiles(full));
    } else if (entry.endsWith('.js')) out.push(full);
  }
  return out;
}

const HIT = /(?:performance\.now|Date\.now)\s*\(/;

test('no unapproved wall-clock use in src/render animation modules', () => {
  const offenders = [];
  const filesWithHits = new Set();
  for (const file of jsFiles(RENDER)) {
    const rel = file.slice(RENDER.length + 1).split(path.sep).join('/');
    if (EXCLUDED_FILE.test(rel) || EXCLUDED_FILE.test(path.basename(file))) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    let fileHasHit = false;
    lines.forEach((line, i) => {
      if (!HIT.test(line)) return;
      fileHasHit = true;
      if (line.includes('presentedAdvanceRatio(')) return; // sanctioned EC-G11 decor discipline
      if (line.trimStart().startsWith('//') || line.trimStart().startsWith('*')) return; // comments
      if (!INVENTORY.has(rel)) offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 110)}`);
    });
    if (fileHasHit) filesWithHits.add(rel);
  }
  assert.deepEqual(offenders, [],
    'wall-clock animation in render must advance on simTime/dt or scale by presentedAdvanceRatio (see src/render/presentedClock.js)');
  for (const rel of INVENTORY.keys()) {
    assert.ok(filesWithHits.has(rel) || rel === 'velocityLanguage.js',
      `stale inventory entry: ${rel} no longer reads the wall clock — remove it`);
  }
});

test('the scenario prop pulse advances on the presented-world clock', () => {
  const text = readFileSync(path.join(RENDER, 'scenarioProps47a.js'), 'utf8');
  assert.ok(text.includes('presentedAdvanceRatio'), 'attachPulse must scale wall dt by the presented-world ratio');
  assert.ok(/phase \+= \(wallS - lastWallS\) \* presentedAdvanceRatio/.test(text), 'attachPulse integrates scaled dt, not raw wall time');
});
