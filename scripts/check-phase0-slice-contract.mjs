import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative, resolve } from 'node:path';

import { drawSeeded, hash32 } from '../src/core/rng.js';
import { DEFAULT_TRACE_EVENTS } from '../src/core/eventTrace.js';
import { ALLOWED_WALL_TIME_FILES, unclassifiedWallTimeSites } from './lib/wallTimeGuard.mjs';
import {
  validateEvidenceCorpus,
  validateEvidenceDocument,
  formatEvidenceIssue,
} from '../src/contracts/evidenceSchemas.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { resolveSpeedZoomFactor } from '../src/render/tabletopPolicy.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

// A Math.random *invocation* (`Math.random(`) is the determinism-relevant act: it draws an
// uncontrolled ambient value. A bare reference or assignment — the capture/restore plumbing of a
// determinism guard (`const _MathRandom = Math.random;`, `Math.random = () => { throw }`,
// `Math.random = _MathRandom;`) — is the opposite of a draw, so we must not flag those. Matching the
// invocation, not the substring, is what keeps this guard from false-positiving on its own allies.
const MATH_RANDOM_INVOCATION = /Math\.random\s*\(/;

function read(rel) {
  return readFileSync(resolve(ROOT, rel), 'utf8');
}

function json(rel) {
  return JSON.parse(read(rel));
}

function assertReplayHash(value, message) {
  assert.match(value, /^[a-f0-9]{64}$/, message);
}

for (const rel of ['src/systems/story.js', 'src/systems/traffic.js', 'src/systems/intervention.js']) {
  assert(!read(rel).includes('Math.random'), `${rel} must not use Math.random in authoritative flow`);
}
assert(!read('src/systems/story.js').includes('setTimeout'), 'story scheduling must use sim-time, not wall-clock timers');

const allowedRandomFiles = new Map([
  ['src/main.js', 'boot seed generation before an explicit run seed exists'],
  // Same boot-seed case as src/main.js, moved by the worker-lane extraction: the boot
  // draws a fallback seed only when opts.seed is not finite — the value becomes the run's
  // explicit seed (createGameState(seed)), so the raw draw never reaches a sim stream.
  ['src/core/newGameBoot.js', 'boot seed generation before an explicit run seed exists (worker-lane extraction)'],
  ['src/audio/synth.js', 'cosmetic procedural noise buffer'],
  ['src/audio/audioSystem.js', 'cosmetic audio variation'],
  // Passes split out of audioSystem.js (FND-STRUCT-SPLIT-AUDIO), with the same cosmetic draws:
  // hull-breach groan spacing, and station murmur / radio / traffic-blip timing and pitch.
  ['src/audio/engineBedUpdates.js', 'cosmetic hull-breach groan spacing (audio presentation only)'],
  ['src/audio/musicHandoffUpdates.js', 'cosmetic station murmur, radio tick and traffic blip timing and pitch (audio presentation only)'],
  ['src/render/camera.js', 'cosmetic camera shake offset'],
  ['src/render/feel.js', 'cosmetic warp streak variation'],
  ['src/render/vfx.js', 'cosmetic particle variation'],
  // Ship propulsion accents: the draws only scatter renderer-owned exhaust particle velocity
  // and spread inside the VFX pools; no authoritative sim state reads them.
  ['src/render/vfx/shipManeuverVfx.js', 'cosmetic propulsion exhaust particle scatter (renderer-local VFX pools)'],
  // The passes split out of vfx.js. Their draws scatter sprites, sparks and trails in the same
  // renderer-owned pools. No sim state reads them.
  ['src/render/vfx/handlers/shipDeathHandlers.js', 'cosmetic survivor pod vent drift (renderer-local VFX pools)'],
  ['src/render/vfx/handlers/swarmHandlers.js', 'cosmetic swarm vent drift (renderer-local VFX pools)'],
  ['src/render/vfx/handlers/weaponHandlers.js', 'cosmetic muzzle, impact and spark scatter (renderer-local VFX pools)'],
  ['src/render/vfx/handlers/worldHandlers.js', 'cosmetic seam angle and debris scatter (renderer-local VFX pools)'],
  ['src/render/vfx/linePresentation.js', 'cosmetic rope fray sparks (renderer-local VFX pools)'],
  ['src/render/vfx/updates/trailUpdates.js', 'cosmetic trail and smoke scatter (renderer-local VFX pools)'],
  // Weapon impact/muzzle effects: the draws scatter renderer-owned beam, flash and particle
  // presentation only; combat outcomes and sim state never read them.
  ['src/render/vfx/weaponImpactVfx.js', 'cosmetic weapon impact and muzzle particle scatter (renderer-local VFX pools)'],
  // Market intent ids are browser-session uniqueness keys for a player-visible trade click;
  // the authoritative economy action is the explicit intent contents, not this entropy.
  ['src/ui/station/screens/market.js', 'UI-local market intent id entropy; authoritative trade contents stay explicit'],
  // Wreck arc-discharge retimer. Verified renderer-local: the draw lands in `rec.arcTimer` /
  // `rec.arcIntensity` inside createInfrastructureMotionTracker's module-local `infrastructureStates`
  // map, which drives mesh rotation/arc presentation only and never feeds back into sim state.
  ['src/render/infrastructureMotion.js', 'cosmetic wreck arc-discharge timing (renderer-local motion recs)'],
  // Hit-flinch recoil variation. Verified renderer-local: every draw lands in a `craftMotion`
  // module-local record (`flinchVelRoll/Pitch`, `flinchShudder`) that offsets mesh pose only and
  // never feeds back into sim state.
  ['src/render/shipMicroMotion.js', 'cosmetic hit-flinch recoil variation (renderer-local motion recs)'],
  ['src/systems/telemetry.js', 'local telemetry session id only'],
  ['src/ui/floatingText.js', 'cosmetic floating text drift'],
  // ORRERY decrypt/scramble text reveal: the draws only pick NOISE glyphs for a display
  // string written to element.textContent; nothing authoritative reads them (see the file's
  // own header: "Cosmetic randomness only (Math.random is fine here; the sim's rng is never
  // touched by presentation)").
  ['src/ui/orrery/text.js', 'cosmetic decrypt text reveal (UI string only)'],
  ['src/ui/screens/drill.js', 'cosmetic drill screen particles and rover shake'],
  // The Band's carrier beds own only cosmetic Web Audio nodes. createBandBedRuntime's RNG is an
  // injected seam (`options.random`) whose ambient default feeds a procedural noise buffer only;
  // the sim's state.rng is never read here.
  ['src/audio/bandBeds.js', 'cosmetic procedural noise buffer (injected-default RNG seam)'],
  ['src/testing/lab/runScenario.js', 'local lab run id only; lab results are non-promoting/internal-test'],
  // spawnChunks() scatters the tumbling rock debris when a mining block lets go. Verified
  // render-only before listing: `particles` is a LOCAL array inside the renderer (declared at
  // asteroidRenderer3d.js:2027) feeding instanced additive chips, and the only readers outside the
  // file are perf counters and the diagnostics overlay, which COUNT particles and never feed them
  // back into sim state. Same class as the drill screen and vfx entries above.
  ['src/ui/asteroid/asteroidRenderer3d.js', 'cosmetic mining-debris chips (renderer-local particle array)'],
  // The Combat Lab "roll" button. This is the boot-seed case from src/main.js in miniature: a human
  // presses roll, the value lands in the seed INPUT, and everything downstream runs from that
  // explicit seed — nothing authoritative reads the raw draw. The screen is additionally DEV ONLY
  // ("never ships in build/web"; IS_DEV folds false at build time and uiRoot only registers it
  // behind that flag), so it cannot reach a player build at all.
  ['src/ui/screens/sandbox.js', 'dev-only Combat Lab seed roll; the drawn value becomes an explicit seed'],
  // Crucible seed "Counter" roll animation (r2): the draws only pick transient scramble DIGITS
  // written to `seedInput.value` while the real seed tumbles into place; the interval restores
  // `freeSeed` when done. Programmatic `.value` writes fire no `input` event, so `freeSeed` — the
  // explicit seed that drives the run — never picks up an ambient draw. Cosmetic display only.
  ['src/ui/screens/crucible.js', 'cosmetic seed-counter scramble digits (display only; run seed stays explicit)'],
  // New Game "New seed" word: `randomSeedText()` draws one suggestion into the seed FIELD.
  // The src/main.js boot-seed case — the run's seed is whatever the field says when Launch is
  // pressed, so the raw draw never reaches a sim stream.
  ['src/ui/screens/newGame.js', 'seed suggestion written to the seed field; run seed stays explicit'],
]);
const randomSites = activeMathRandomSites('src');
for (const site of randomSites) {
  assert(allowedRandomFiles.has(site.rel), `Unclassified Math.random site: ${site.rel}:${site.line}`);
}
for (const [rel, rationale] of allowedRandomFiles) {
  assert(typeof rationale === 'string' && rationale.trim(), `${rel} needs a written Math.random classification`);
}

// FB-095 — wall-clock guard. performance.now()/Date.now() are the same determinism failure class
// as a Math.random draw: a host-dependent value. Simulation-owner directories must not invoke
// them directly. Diagnostics that genuinely need wall time read it through perfNow() in
// src/core/perfRuntime.js — the single classified instrumentation seam. The executable allowlist
// in scripts/lib/wallTimeGuard.mjs carries the rationale for each exception.
// The scan engine lives in scripts/lib/wallTimeGuard.mjs so the guard is unit-testable.
const wallTimeSites = unclassifiedWallTimeSites(ROOT);
for (const site of wallTimeSites) {
  assert.fail(
    `Unclassified wall-clock read in simulation owner: ${site.rel}:${site.line} — ` +
    'use dt/state.simTime, or route diagnostics through perfNow() in src/core/perfRuntime.js',
  );
}
for (const [rel, rationale] of ALLOWED_WALL_TIME_FILES) {
  assert(typeof rationale === 'string' && rationale.trim(), `${rel} needs a written wall-clock classification`);
}

const a = { rngSeed: hash32(47, 'phase0') };
const b = { rngSeed: hash32(47, 'phase0') };
const seqA = [drawSeeded(a, 'rngSeed', 1), drawSeeded(a, 'rngSeed', 1), drawSeeded(a, 'rngSeed', 1)];
const seqB = [drawSeeded(b, 'rngSeed', 1), drawSeeded(b, 'rngSeed', 1), drawSeeded(b, 'rngSeed', 1)];
assert.deepEqual(seqB, seqA, 'serializable RNG stream should replay for same seed');
assert.notEqual(a.rngSeed, hash32(47, 'phase0'), 'serializable RNG seed should advance');

const player = {
  efficiencyMods: {
    miningYieldMult: 1,
    shieldRegenMult: 1,
    energyRegenMult: 1,
    cargoCapMult: 1,
    tradeFeeMult: 1,
  },
};
assert(NEW_GAME.fittedModules.includes('wpn_pulse_laser_s'), 'new-game source loadout must explicitly fit the starter weapon');
const starterFittings = fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules || []);
assert(starterFittings.includes('wpn_pulse_laser_s'), 'starter fitting resolver must place Pulse Laser S in the weapon slot');
const spec = makeShipEntitySpec(NEW_GAME.shipId, { isPlayer: true, player, fittings: starterFittings });
assert.equal(spec.data.weapons[0].defId, 'wpn_pulse_laser_s', 'fresh Kestrel should still get starter weapon');
assert.equal(spec.data.weapons[0].name, 'Pulse Laser S', 'starter weapon must be surfaced by name');

const idleZoom = resolveSpeedZoomFactor(0, 120);
const cruiseZoom = resolveSpeedZoomFactor(120, 120);
assert(Number.isFinite(idleZoom) && idleZoom > 0 && Number.isFinite(cruiseZoom)
  && cruiseZoom >= idleZoom, 'cruise framing must stay finite and preserve the wider travel view');

const packageJson = json('package.json');
assert.equal(packageJson.scripts['check:47a:tactics'], 'node scripts/check-47a-tactics.mjs',
  'package scripts should expose the 47-A tactic acceptance gate');
assert(packageJson.scripts.check.includes('npm run check:47a:tactics'),
  'full check should include the 47-A tactic acceptance gate');
assert.equal(packageJson.scripts['check:47a:live-branch'], 'node scripts/check-47a-live-branch-predicate.mjs',
  'package scripts should expose the 47-A no-branch live predicate gate');
assert(packageJson.scripts.check.includes('npm run check:47a:live-branch'),
  'full check should include the 47-A no-branch live predicate gate');
assert.equal(packageJson.scripts['check:47a:counterplay'], 'node scripts/check-47a-counter-tether-live.mjs',
  'package scripts should expose the 47-A live counterplay acceptance gate');
assert(packageJson.scripts.check.includes('npm run check:47a:counterplay'),
  'full check should include the 47-A live counterplay acceptance gate');
assert.equal(packageJson.scripts['check:47a:death-retry'], 'node scripts/check-47a-death-retry.mjs',
  'package scripts should expose the 47-A death-to-retry acceptance gate');
assert(packageJson.scripts.check.includes('npm run check:47a:death-retry'),
  'full check should include the 47-A death-to-retry acceptance gate');
assert.equal(packageJson.scripts['check:slice-scope'], 'node scripts/check-slice-scope.mjs',
  'package scripts should expose the 47-A slice-scope guardrail');
assert(packageJson.scripts.check.includes('npm run check:slice-scope'),
  'full check should include the 47-A slice-scope guardrail');
const tape = json('test/47a.inputs.json');
const envelope = json('test/47a.telemetry.save-v27.expected.json');
const scenarioContract = json('src/data/scenarios/47a.scenario.json');
const expectedScenarioActorCount = scenarioContract.actors.length;
const evidenceReport = validateEvidenceCorpus([
  { path: 'test/47a.inputs.json', data: tape },
  { path: 'test/47a.telemetry.save-v27.expected.json', data: envelope },
  { path: 'src/data/scenarios/47a.scenario.json', data: scenarioContract },
]);
assert(evidenceReport.ok, evidenceReport.issues.map(formatEvidenceIssue).join('\n'));
assertRejectsMalformedEvidence();

assert.equal(tape.seed, 47, 'golden input tape should pin seed 47');
assert(Array.isArray(tape.frames) && tape.frames.length >= 4, 'golden input tape should contain frames');
for (let i = 1; i < tape.frames.length; i++) {
  assert(tape.frames[i].tick > tape.frames[i - 1].tick, 'golden input tape ticks should increase');
}

for (const family of ['flight', 'combat', 'economy', 'story', 'ai', 'camera', 'tether']) {
  assert(envelope.requiredEventFamilies.includes(family), `telemetry envelope missing ${family}`);
}
assert(envelope.requiredEventFamilies.includes('scenario'), 'telemetry envelope missing scenario');
assert(envelope.requiredEventFamilies.includes('presentation'), 'telemetry envelope missing presentation');
assert.equal(envelope.sourceScenarioContract, 'src/data/scenarios/47a.scenario.json',
  'telemetry envelope should point at the canonical scenario contract');
for (const type of new Set([...envelope.phase0ExpectedTraceTypes, ...Object.keys(envelope.phase0ObservedTraceCounts)])) {
  if (type === 'camera:shake') {
    assert.equal(envelope.phase0ObservedTraceCounts[type], 0);
    assert.ok(!DEFAULT_TRACE_EVENTS.includes(type), 'shake was retired in favor of camera composition');
  } else {
    assert(DEFAULT_TRACE_EVENTS.includes(type), `event trace does not subscribe to ${type}`);
  }
}
const lock = json('design/program/engine/replays/adv-47a.expected.json');
const recorded = lock.reloadRun;
assert.equal(recorded.final.sha256, envelope.acceptanceCriteria.authoritativeHash);
for (const [event, count] of Object.entries(envelope.phase0ObservedTraceCounts)) {
  assert.equal(recorded.eventsByName[event] ?? 0, count, event);
}
for (const event of ['combat:fire', 'combat:damage', 'projectile:hit', 'presentation:cue', 'entity:killed', 'tether:attached']) {
  assert.ok(recorded.eventsByName[event] > 0, event);
}
assert.equal(recorded.eventsByName['ship:boostStart'], 1);
assert.equal(recorded.eventsByName['ship:boostStop'], 1);
assert.equal(envelope.phase0ObservedTraceCounts['economy:tick'], 2);
assert.equal(envelope.phase0ObservedTraceCounts['scenario:loaded'], 1, 'expected telemetry should pin scenario load count');
assert.equal(envelope.phase0ObservedTraceCounts['scenario:factsInitialized'], 1, 'expected telemetry should pin scenario fact initialization count');
assert.equal(envelope.phase0ObservedTraceCounts['scenario:actorBindings'], 1, 'expected telemetry should pin scenario actor-binding audit count');
assert.equal(envelope.phase0ObservedTraceCounts['scenario:beatEntered'], 1, 'expected telemetry should pin scenario beat entry count');
assert.equal(envelope.phase0ObservedTraceCounts['scenario:dialogueLine'] || 0, 0,
  'fair start: 47-A lines speak on undock, first rope and first tow, never the clock; the 47-A tape never undocks, so it records no line');
assert(!Object.prototype.hasOwnProperty.call(envelope, 'acceptancePlaceholders'),
  'telemetry envelope must use acceptanceCriteria, not placeholder acceptance fields');
assert(envelope.acceptanceCriteria && typeof envelope.acceptanceCriteria === 'object' && !Array.isArray(envelope.acceptanceCriteria),
  'telemetry envelope must declare concrete acceptanceCriteria');
assert.equal(envelope.acceptanceCriteria.firstTetherAttachTickMax, 3600,
  'expected telemetry should require first Massline attach within 60s');
assert.equal(envelope.acceptanceCriteria.policyCompletionCountMin, scenarioContract.branches.length,
  'expected telemetry should require every authored branch policy/tactic outcome');
assert.equal(envelope.acceptanceCriteria.enemyCounterTetherBehaviorCountMin, 2,
  'expected telemetry should require both enemy counter-tether behaviors');
assert.equal(envelope.acceptanceCriteria.deathToRetryTickMax, 360,
  'expected telemetry should require failure-to-retry within 6s at 60Hz');
assertReplayHash(envelope.acceptanceCriteria.authoritativeHash,
  'expected telemetry envelope should carry a canonical Phase 0 replay hash witness');
assert.equal(envelope.acceptanceCriteria.canonicalLongBranchId, 'escape_with_evidence',
  'expected telemetry should pin the canonical long-run branch outcome');
assert.equal(envelope.acceptanceCriteria.canonicalLongBranchFactChanges, 3,
  'expected telemetry should pin the canonical long-run branch fact-change count');

const canonicalLongBranch = scenarioContract.branches.find((branch) =>
  branch.id === envelope.acceptanceCriteria.canonicalLongBranchId);
assert(canonicalLongBranch, 'canonical long-run branch must exist in the scenario contract');
const balanceSim = read('scripts/balance-sim.mjs');
for (const helper of [
  'economySpotPriceForRole',
  'droneGrossCrPerMin',
  'outpostGrossCrPerMin',
  'passiveCapPerMinForTier',
  'traderProfitPerCycle',
]) {
  assert(balanceSim.includes(helper), `balance-sim must import/use production helper: ${helper}`);
}
for (const forbidden of [
  'ROLE_PRODUCE',
  'ROLE_CONSUME',
  'MULT_LO',
  'MULT_HI',
  'SPREAD = 0.08',
  'BASE_EQ_DEFAULT = 1000',
  're-implemented inline',
  'reimplemented inline',
  'active * bal.passiveCapFrac',
]) {
  assert(!balanceSim.includes(forbidden), `balance-sim must not carry shadow formula marker: ${forbidden}`);
}
assert(!/\b(?:economy|automation)\.js:\d+\b/.test(balanceSim), 'balance-sim should cite production helper names, not stale line numbers');

const inspect = JSON.parse(execFileSync(process.execPath, [
  'scripts/sf-sim.mjs',
  'inspect',
  '47a',
  '--seed',
  '47',
  '--tick',
  '360',
  '--inputs',
  'test/47a.inputs.json',
  '--physics-backend',
  'rapier-dynamic',
], { cwd: ROOT, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }));
assert.equal(inspect.schema, 'spaceface.sfSimInspectResult.v1', 'sf-sim inspect should emit a versioned inspect result');
assert.equal(inspect.command, 'inspect', 'sf-sim inspect command should round-trip in JSON');
assert.equal(inspect.tick, 360, 'sf-sim inspect should report the requested tick');
assert.equal(inspect.snapshot && inspect.snapshot.schema, 'spaceface.simSnapshot.v1', 'sf-sim inspect should include a canonical snapshot');
assert.equal(inspect.snapshot.tick, 360, 'sf-sim inspect snapshot should be from the requested tick');
assert(inspect.sha256 && /^[a-f0-9]{64}$/.test(inspect.sha256), 'sf-sim inspect should include a snapshot hash');
assert((inspect.traceSummary.types['combat:fire'] || 0) > 0, 'sf-sim inspect should expose trace evidence up to the inspected tick');
for (const systemName of ['actions', 'missions', 'story']) {
  assert(inspect.metrics.systems.includes(systemName), `sf-sim should run the real ${systemName} system`);
}
assert(inspect.snapshot.missions && inspect.snapshot.missions.nextId === 2
  && Array.isArray(inspect.snapshot.missions.active)
  && inspect.snapshot.missions.active.some((m) => m && m.storyTag === 'campaign47a:b0:recovery'),
  'sf-sim snapshot should include mission state with the pre-loaded Contract 47-A recovery mission');
assert(inspect.snapshot.story && inspect.snapshot.story.beatIndex === 0, 'sf-sim snapshot should include story state');
assert.equal(inspect.snapshot.scenario.active.id, 'scenario.47a.mass-discrepancy',
  'sf-sim snapshot should include scenario runtime state');
assert.equal(inspect.snapshot.scenario.active.activeBeatId, 'drop_wreck_field',
  'sf-sim snapshot should include the active 47-A beat');
assert.deepEqual(inspect.snapshot.scenario.enteredBeatIds, ['drop_wreck_field'],
  'sf-sim snapshot should not claim later 47-A beats');
assert.equal(inspect.scenarioContract.status, 'phase0-live', 'sf-sim inspect should load the live Phase 0 scenario timing contract');
assert.equal(inspect.scenarioContract.boundActorCount, expectedScenarioActorCount, 'sf-sim inspect should bind the complete 47-A actor cast');
assert.deepEqual(inspect.scenarioContract.unresolvedActorIds, [],
  'sf-sim inspect should not leave required 47-A actors unresolved');
assert.equal(inspect.snapshot.scenario.actorBindings.contact_kessler.entityId, null,
  'Kessler should bind as a narrative contact, not a physics entity');
assert.equal(inspect.snapshot.scenario.actorBindings.contact_kessler.source.kind, 'narrativeFigure',
  'Kessler should bind through canonical narrative figure data');
assert(inspect.snapshot.scenario.actorBindings.kessler_handoff_beacon.entityId != null,
  'Kessler handoff beacon should bind as a physical scenario handoff zone');
const inspectPayload = inspect.snapshot.entities.find((entity) => entity.data && entity.data.scenarioActorId === 'evidence_spindle_47a');
assert(inspectPayload, 'sf-sim inspect snapshot should include the 47-A evidence spindle payload');
assert.equal(inspectPayload.type, 'payload', 'evidence spindle should use the payload entity primitive');
assert(inspect.snapshot.physics.ready, 'sf-sim inspect should report the dynamic physics backend ready');
assert(inspect.snapshot.physics.bodies.some((body) => body.id === inspectPayload.id),
  'evidence spindle should have an SG-02 dynamic physics body');
// Note: cold-start graffiti/comms popup events no longer fire in the deterministic 47-A replay (the
// scenario's cold-open presentation was reworked to scenario.comms.* presentation cues), so we no
// longer pin them here. scenario:* and presentation:cue evidence is pinned elsewhere in this gate.
assert.ok(inspect.traceSummary.types['tether:attached'] > 0, 'the native input must attach the Massline');

console.log('Phase 0 slice contract checks OK');

function assertRejectsMalformedEvidence() {
  const badTape = {
    schema: 'spaceface.goldenInputTape.v1',
    id: 'bad',
    scenario: '47-A: The Mass Discrepancy',
    seed: 47,
    tickRate: 60,
    frames: [
      { tick: 0, input: { moveZ: 1, fire: false, boost: false, aimAngle: 0 } },
      { tick: 0, input: { moveZ: 2, surprise: true } },
    ],
  };
  const badEnvelope = {
    schema: 'spaceface.telemetryEnvelope.v1',
    id: 'bad-envelope',
    scenario: 'wrong',
    seed: 48,
    sourceInputTape: 'test/bad.inputs.json',
    requiredEventFamilies: ['flight'],
    phase0ExpectedTraceTypes: ['bad'],
    phase0ObservedTraceCounts: { 'bad': -1 },
    acceptanceCriteria: { cleanRunCountRequired: 0 },
  };
  const tapeResult = validateEvidenceDocument(badTape, { file: 'bad.inputs.json' });
  const corpusResult = validateEvidenceCorpus([
    { path: 'test/bad.inputs.json', data: badTape },
    { path: 'test/bad.telemetry.expected.json', data: badEnvelope },
  ]);
  assert(!tapeResult.ok, 'malformed golden input tape should fail schema validation');
  assert(tapeResult.issues.some((issue) => issue.rule === 'order'), 'schema validation should catch duplicate/non-increasing ticks');
  assert(tapeResult.issues.some((issue) => issue.rule === 'unknownKey'), 'schema validation should catch unknown input fields');
  assert(!corpusResult.ok, 'malformed evidence corpus should fail schema validation');
  assert(corpusResult.issues.some((issue) => issue.rule === 'crossRef'), 'schema validation should catch envelope/tape cross-reference mismatches');
  assert(corpusResult.issues.some((issue) => issue.rule === 'count'), 'schema validation should catch invalid observed trace counts');
}

function activeMathRandomSites(relDir) {
  return activePatternSites(relDir, MATH_RANDOM_INVOCATION);
}

function activePatternSites(relDir, pattern) {
  const root = resolve(ROOT, relDir);
  const out = [];
  walk(root, (abs) => {
    if (!/\.(js|mjs)$/.test(abs)) return;
    const rel = relative(ROOT, abs).replace(/\\/g, '/');
    const lines = read(rel).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue;
      const code = lines[i].replace(/\/\/.*$/, '');
      if (pattern.test(code)) out.push({ rel, line: i + 1 });
    }
  });
  return out;
}

function walk(dir, visit) {
  for (const ent of readdirSync(dir)) {
    const abs = join(dir, ent);
    const st = statSync(abs);
    if (st.isDirectory()) walk(abs, visit);
    else visit(abs);
  }
}
