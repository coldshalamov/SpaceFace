// PQ-019C Phase H1 — static readiness for the broker-authorized headed Browser cell.
//
// These tests do not launch the broker or a browser. They pin the one-use manifest, its complete
// invalidation surface, the fixed-seed New Game route, the real station/Mission Log DOM controls,
// and the production seams used for compressed physical outcomes. The actual product route remains
// one broker attempt after this file is green.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import manifest, {
  classifyPq019CapsuleWaitHarnessGuard,
  classifyPq019CapsuleWaitSnapshot,
  PQ019_CAPSULE_WAIT_HARD_WALL_MS,
  PQ019_CAPSULE_WAIT_NO_PROGRESS_MS,
  createPq019SurfaceHeistManifest,
  PQ019_CAPSULE_LAUNCH_GRACE_S,
  PQ019_SURFACE_HEIST_FIXED_SEED,
} from '../scripts/validation-manifests/pq019-surface-heist.mjs';
import { loadValidationManifestById } from '../scripts/lib/validationManifestRegistry.mjs';

const ROOT = new URL('../', import.meta.url);
const read = (relative) => readFileSync(new URL(relative, ROOT), 'utf8');
const abs = (relative) => fileURLToPath(new URL(relative, ROOT));
const probe = () => read('scripts/probe-pq019-surface-heist.mjs');

test('the pq019-surface-heist manifest is a one-use headed Browser acceptance cell', () => {
  assert.equal(manifest.id, 'pq019-surface-heist');
  assert.equal(manifest.runtimeKind, 'browser');
  assert.equal(manifest.mode, 'acceptance');
  assert.deepEqual(manifest.commandArgs, [
    'scripts/probe-pq019-surface-heist.mjs',
    '--continuation-only',
  ]);
  assert.equal(manifest.requireBrokerClaim, true);
  assert.equal(manifest.maxLaunchesPerCandidate, 1,
    'the H1 one-attempt rule must be structural at the broker boundary');
  assert.equal(manifest.fixedSeed, PQ019_SURFACE_HEIST_FIXED_SEED);
  assert.equal(PQ019_SURFACE_HEIST_FIXED_SEED, 19019);
  assert.match(manifest.artifactRoot.replace(/\\/g, '/'), /^\.devshots\/pq019-surface-heist$/);
  assert.ok(manifest.timeoutMs >= 300_000, 'six sequential fixed-seed contexts need a non-toy timeout');
  assert.equal(createPq019SurfaceHeistManifest({ timeoutMs: 1234 }).timeoutMs, 1234,
    'manifest overrides must not be dropped');
});

test('every source path declared by the manifest exists', () => {
  const groups = ['regressionSourcePaths', 'productionSourcePaths', 'harnessSourcePaths'];
  const missing = [];
  for (const group of groups) {
    assert.ok(manifest[group].length > 0, `${group} must not be empty`);
    for (const relative of manifest[group]) {
      if (!existsSync(abs(relative))) missing.push(`${group}: ${relative}`);
    }
  }
  assert.deepEqual(missing, [], `manifest declares missing paths: ${missing.join(', ')}`);
});

test('receipt invalidation includes the real DOM, voice, law, combat, and cleanup owners', () => {
  for (const required of [
    'src/ai/engagementAuthority.js',
    'src/combat/damage.js',
    'src/core/coreSystem.js',
    'src/law/authorityResponse.js',
    'src/missions/heistArbiter.js',
    'src/missions/heistMissionRuntime.js',
    'src/systems/heistFacilities.js',
    'src/systems/lawSecurity.js',
    'src/systems/npcJobsRuntime.js',
    'src/systems/tetherGameplay.js',
    'src/ui/alerts.js',
    'src/ui/confirm.js',
    'src/ui/screens/missionLog.js',
    'src/ui/station/screens/contracts.js',
    'src/ui/toasts.js',
    'src/ui/voiceArbiter.js',
  ]) {
    assert.ok(manifest.productionSourcePaths.includes(required),
      `${required} must invalidate a stale PQ-019C Browser receipt`);
  }
  assert.ok(manifest.harnessSourcePaths.includes('scripts/lib/visualProbeServer.mjs'),
    'the probe must bind the shared fresh-server owner');
});

test('the deterministic mission, seam, facility, and sim gates run before claim issue', () => {
  assert.deepEqual(manifest.fastGateCommands, [
    'npm run check:pq019c:mission',
    'npm run check:pq019b:seams',
    'npm run check:pq019a:facility-embodiment',
    'npm run check:sim:compare',
  ]);
});

test('capsule readiness is decided by simulation state while wall time only guards harness liveness', () => {
  const oldWallTimeoutFingerprint = {
    startedAtSimT: 100,
    simTime: 102,
    tick: 6_120,
    timeScale: 0.1,
    mode: 'flight',
    schedule: { scheduleId: 'heist:mission-1', status: 'scheduled', launchAtSimT: 104 },
    mission: {
      found: true,
      status: 'active',
      heist: {
        scheduleId: 'heist:mission-1',
        scheduleRequested: true,
        launchAtSimT: 104,
        launchTick: null,
        capsuleEntityId: null,
        capsuleSeen: false,
        settled: false,
        settledOutcome: null,
        terminalReceipt: null,
      },
    },
    capsule: null,
  };

  assert.deepEqual(classifyPq019CapsuleWaitSnapshot(oldWallTimeoutFingerprint), {
    status: 'pending',
    reason: 'launch_not_due',
    simElapsedS: 2,
    launchLagS: -2,
  }, 'twenty wall seconds at 0.1x is not a missing capsule when only two sim seconds elapsed');

  const scheduleNotYetObserved = structuredClone(oldWallTimeoutFingerprint);
  scheduleNotYetObserved.schedule = null;
  scheduleNotYetObserved.mission.heist.launchAtSimT = null;
  assert.equal(
    classifyPq019CapsuleWaitSnapshot(scheduleNotYetObserved).reason,
    'launch_schedule_unobserved',
    'a null launch timestamp must not be coerced into simulation time zero',
  );

  const afterLaunchGrace = {
    ...oldWallTimeoutFingerprint,
    simTime: 104 + PQ019_CAPSULE_LAUNCH_GRACE_S,
    tick: 6_300,
  };
  assert.equal(classifyPq019CapsuleWaitSnapshot(afterLaunchGrace).status, 'launch_missed');

  const terminalRace = structuredClone(oldWallTimeoutFingerprint);
  terminalRace.mission.heist.terminalReceipt = {
    receiptId: 'heist-terminal-1',
    outcome: 'unresolved_absent',
  };
  assert.equal(classifyPq019CapsuleWaitSnapshot(terminalRace).status, 'terminal_race');

  const liveCapsule = {
    ...oldWallTimeoutFingerprint,
    simTime: 104,
    capsule: { id: 77, role: 'cargo_capsule', hull: 160 },
  };
  assert.equal(classifyPq019CapsuleWaitSnapshot(liveCapsule).status, 'ready');

  const wallStart = 1_000;
  assert.deepEqual(classifyPq019CapsuleWaitHarnessGuard({
    startedAtWallMs: wallStart,
    lastProgressAtWallMs: wallStart + 44_900,
    nowWallMs: wallStart + 45_000,
  }), {
    status: 'continue',
    reason: 'simulation_progress_within_guard',
    wallElapsedMs: 45_000,
    noProgressElapsedMs: 100,
  }, 'the reproduced 45-second wall fingerprint must continue while simulation time advances');

  assert.deepEqual(classifyPq019CapsuleWaitHarnessGuard({
    startedAtWallMs: wallStart,
    lastProgressAtWallMs: wallStart,
    nowWallMs: wallStart + PQ019_CAPSULE_WAIT_NO_PROGRESS_MS,
  }), {
    status: 'stalled',
    reason: 'simulation_progress_stalled',
    wallElapsedMs: PQ019_CAPSULE_WAIT_NO_PROGRESS_MS,
    noProgressElapsedMs: PQ019_CAPSULE_WAIT_NO_PROGRESS_MS,
  }, 'a genuinely frozen simulation must release the Browser lease with an exact harness reason');

  assert.equal(classifyPq019CapsuleWaitHarnessGuard({
    startedAtWallMs: wallStart,
    lastProgressAtWallMs: wallStart + PQ019_CAPSULE_WAIT_HARD_WALL_MS - 1,
    nowWallMs: wallStart + PQ019_CAPSULE_WAIT_HARD_WALL_MS,
  }).reason, 'hard_wall_limit_without_simulation_verdict',
  'continued but pathologically slow simulation must still respect the bounded cell');
});

test('the tracked registry resolves pq019-surface-heist', async () => {
  const registered = await loadValidationManifestById({
    root: fileURLToPath(ROOT),
    id: 'pq019-surface-heist',
  });
  assert.equal(registered.id, manifest.id);
  assert.match(registered.__trackedManifest.relativePath, /pq019-surface-heist\.mjs$/);
});
