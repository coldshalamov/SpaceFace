// Recipe/registry integrity for the audio identity tables (infer-audio-01, go-beyond pass).
//
// These are the defects found while auditing the module INST-33/INST-34 changed. Each one is a
// silent-failure class: the table looks correct to every reader and to every existing audit gate,
// while the thing the gate exists to catch walks straight through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { RECIPES, SAMPLE_BINDINGS } from '../src/data/audioRecipes.js';
import { SAMPLE_MANIFEST, resolveSampleBinding } from '../src/audio/sampleLibrary.js';
import { AUDIO_CUE_TO_RECIPE } from '../src/data/audioCueRecipes.js';
import {
  AUDIO_RECIPE_BY_ID,
  SUSTAINED_BEAM_RECIPE_IDS,
  resolveAudioCueRecipeId,
} from '../src/audio/audioSystem.js';

import { MIX_BUS_LEVELS } from '../src/audio/outputMix.js';
import { resolveMasslineInstrument } from '../src/audio/masslineInstrument.js';
import { combatVerbRecipe } from '../src/audio/combatVerbCues.js';

const recipeById = new Map(RECIPES.map((r) => [r.id, r]));

test('the clamp closes quickly, the creak climbs with load and only a launch rings out', () => {
  const latch = resolveMasslineInstrument({ event: 'attach' });
  const creak = resolveMasslineInstrument({ event: 'strain', load: 0.55 });
  const high = resolveMasslineInstrument({ event: 'strain', load: 0.95 });
  const launch = recipeById.get(combatVerbRecipe('tether:cut', { launchDv: 30 }));
  const drop = recipeById.get(combatVerbRecipe('tether:cut', { launchDv: 0, slackDrop: true }));
  assert.ok(high.rate > creak.rate);
  assert.equal(high.recipeId, creak.recipeId);
  assert.ok(recipeById.get(creak.recipeId).freqSweep, 'synth creak follows instrument pitch');
  const lock = recipeById.get(combatVerbRecipe('latch'));
  assert.ok(recipeById.get(latch.recipeId).layers.includes(lock.id));
  assert.ok(lock.gainEnvelope.attack <= 0.002 && lock.gainEnvelope.release < 0.08);
  assert.equal(new Set([latch.recipeId, creak.recipeId, launch.id, drop.id]).size, 4);
  assert.ok(launch.gainEnvelope.release > 3 * drop.gainEnvelope.release);
  assert.ok(launch.freqSweep[1] > drop.freqSweep[0]);
});

test('every recipe names a real mix bus', () => {
  const offenders = RECIPES.filter((r) => !Object.hasOwn(MIX_BUS_LEVELS, r.bus)).map((r) => r.id);
  assert.deepEqual(offenders, []);
});

// ---------------------------------------------------------------------------------------
// Defect 1 — the distortion law the module's own header states
// ---------------------------------------------------------------------------------------

test('a recipe that sets distortionAmount names the curve it was authored against', () => {
  // audioRecipes.js header: "a recipe that sets distortionAmount must also set distortionCurve"
  // and "Amounts are not interchangeable across curves." An untagged amount silently rides the
  // synth's softclip default, so the authored number stops describing the sound it claims to.
  const offenders = RECIPES
    .filter((r) => r.distortionAmount != null && !r.distortionCurve)
    .map((r) => r.id);
  assert.deepEqual(offenders, [],
    `these recipes set distortionAmount with no distortionCurve: ${offenders.join(', ')}`);
});

test('the two recipes grandfathered onto softclip stay on it', () => {
  // The one intentional exception, pinned so a future "fix" does not silently re-map a voice.
  for (const id of ['sfx_wpn_beam_laser', 'sfx_squelch_danger']) {
    assert.equal(recipeById.get(id).distortionCurve, 'softclip', `${id} must keep softclip`);
  }
});

test('the massline threat growl and the plasma cannon name their curve', () => {
  // These two were the offenders: sfx_massline_threat_growl carried a bare amount, and
  // sfx_wpn_plasma sat on softclip without being grandfathered. Both are red without the fix.
  assert.equal(recipeById.get('sfx_massline_threat_growl').distortionCurve, 'tanh');
  assert.equal(recipeById.get('sfx_wpn_plasma').distortionCurve, 'tanh');
});

// ---------------------------------------------------------------------------------------
// Defect 2 — prototype-chain leakage made two audit gates pass falsely
// ---------------------------------------------------------------------------------------

test('a cue id that is an Object.prototype member resolves to nothing, not to a function', () => {
  // Before the fix, resolveAudioCueRecipeId('toString') returned Function.prototype.toString,
  // and AUDIO_RECIPE_BY_ID['constructor'] returned Object. Every audit gate of the shape
  // `assert(AUDIO_RECIPE_BY_ID[rid])` therefore PASSED on a missing recipe.
  for (const probe of ['toString', 'constructor', 'hasOwnProperty', 'valueOf', 'isPrototypeOf',
    'propertyIsEnumerable', 'toLocaleString']) {
    assert.equal(resolveAudioCueRecipeId(probe), null,
      `cue id "${probe}" must not resolve to an inherited member`);
    assert.equal(AUDIO_RECIPE_BY_ID[probe], undefined,
      `recipe id "${probe}" must not resolve to an inherited member`);
  }
});

test('the recipe registry has no prototype, so a missing recipe reads as missing', () => {
  assert.equal(Object.getPrototypeOf(AUDIO_RECIPE_BY_ID), null,
    'AUDIO_RECIPE_BY_ID must be built prototype-less');
  // The audit-gate expression the whole audio identity sweep relies on must now be honest.
  for (const probe of ['sfx_not_a_real_recipe', 'toString', 'constructor']) {
    assert.equal(!!AUDIO_RECIPE_BY_ID[probe], false,
      `"${probe}" must fail an AUDIO_RECIPE_BY_ID truthiness gate`);
  }
  // A real recipe still resolves, so the guard did not over-correct into "nothing resolves".
  assert.equal(AUDIO_RECIPE_BY_ID.sfx_wpn_flak.id, 'sfx_wpn_flak');
});

test('resolveAudioCueRecipeId still resolves every real cue row to a registered recipe', () => {
  for (const [cueId, recipeId] of Object.entries(AUDIO_CUE_TO_RECIPE)) {
    assert.equal(resolveAudioCueRecipeId(cueId), recipeId, `${cueId} must resolve to ${recipeId}`);
    assert.ok(AUDIO_RECIPE_BY_ID[recipeId],
      `${cueId} names ${recipeId}, which must be a registered recipe`);
  }
  assert.equal(resolveAudioCueRecipeId('sfx_ui_click'), 'sfx_ui_click',
    'a literal recipe id still resolves through the recipe table');
  assert.equal(resolveAudioCueRecipeId('definitely:not:a:cue'), null);
});

// ---------------------------------------------------------------------------------------
// Defect 3 — the sustained-beam loop path was pinned to one hardcoded recipe id
// ---------------------------------------------------------------------------------------

test('every sustained-beam voice is authored, continuous, and any recording under it loops', () => {
  // _startBeam starts a loop voice and the runtime sets loop = type.startsWith('continuous').
  // A finite recipe in that set would leave a silent gap where the drone belongs, and a
  // non-loop sample would click once and stop.
  for (const id of SUSTAINED_BEAM_RECIPE_IDS) {
    const recipe = recipeById.get(id);
    assert.ok(recipe, `${id} must be authored`);
    assert.equal(String(recipe.type).startsWith('continuous'), true, `${id} must be a continuous type`);
    assert.ok(Number.isFinite(recipe.baseFreq), `${id} must author a fundamental`);
    assert.ok(Number.isFinite(recipe.filterFreq), `${id} must author a band`);
    const binding = resolveSampleBinding(id);
    // The saucer's ray is synth alone; a voice that has a recording needs one that loops.
    assert.ok(!binding || binding.loop, `${id} must bind a LOOP sample for a sustained drone`);
  }
});

test('the beam recipes share one loop body, so a second beam voice costs no new asset', () => {
  // Both beam voices deliberately reuse the authored beam loop; the catalog forbids authoring a
  // new sample bank. This pins that "two voices" stays two READINGS of one recording.
  const laser = resolveSampleBinding('sfx_wpn_beam_laser');
  const heavy = resolveSampleBinding('sfx_wpn_heavy_beam');
  assert.equal(heavy.sampleId, laser.sampleId);
  assert.ok(SAMPLE_MANIFEST.has(heavy.sampleId));
});

test('no sample binding names a sample that is not in the manifest', () => {
  // The hybrid path degrades to the pre-158 sound when a sample is absent, so a typo here is
  // silent: the cue still plays, just as the wrong thing. Pin it at the table.
  const missing = Object.values(SAMPLE_BINDINGS)
    .filter((b) => !SAMPLE_MANIFEST.has(b.id))
    .map((b) => b.id);
  assert.deepEqual(missing, [], `bindings name absent samples: ${missing.join(', ')}`);
});

test('every recipe is played by something', () => {
  // A sound nobody asks for is weight in the catalog and a lie to whoever reads it. Families whose ids
  // are built at run time are named by the string that builds them.
  const built = [/^ambient_(machine|fauna)_/, /^sfx_(morrow_bell|vesper_resonator|arrival|bracket|ruckus)_/, /^bolus_/];
  const root = new URL('../src/', import.meta.url);
  const quoted = new Set();
  for (const file of readdirSync(root, { recursive: true })) {
    if (!/\.m?js$/.test(file) || file.includes('generated')) continue;
    const text = readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8')
      // Neither its own definition nor a sample or caption row filed under its name is a caller.
      .replace(/\bid: '[\w.]+',(?=\s*(\/\/.*\s*)*(category|type|twin|share)\b)/g, '');
    for (const [, id] of text.matchAll(/['"`]([\w.]{4,})['"`]/g)) quoted.add(id);
  }
  const silent = RECIPES.map((recipe) => recipe.id)
    .filter((id) => !quoted.has(id) && !built.some((family) => family.test(id)));
  assert.deepEqual(silent, []);
});
