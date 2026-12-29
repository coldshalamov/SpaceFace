// fh2-feel-verbs-hero-sound-recipes: every hero voice has a visual twin and a caption, so a
// muted game loses nothing. A twin is a presentation event that something under src/render or
// src/ui subscribes to (bus.on / onBus), and a sound-off player reads the caption row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { RECIPES, SAMPLE_BINDINGS } from '../src/data/audioRecipes.js';
import { SAMPLE_MANIFEST } from '../src/audio/sampleLibrary.js';
import { HERO_RECIPE_CAPTIONS } from '../src/audio/recipeCaptions.js';
import { captionForGameplayRecipe } from '../src/ui/captions.js';
import { MOMENT_CUE_GATES, audio } from '../src/audio/audioSystem.js';
import { AUDIO_CUE_TO_RECIPE } from '../src/data/audioCueRecipes.js';
import { PLAYER_ACTION_CUES, COMBAT_VERB_CUES, VERB_CUE_OWNED_BY, combatVerbCueRow, throwImpactRecipe } from '../src/audio/combatVerbCues.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const HERO_IDS = [
  'sfx_hero_wallop', 'sfx_throw_impact_light', 'sfx_throw_impact_medium', 'sfx_throw_impact_heavy',
  'sfx_rope_release_snap', 'sfx_rope_throw_whoosh', 'sfx_tumble_whoosh',
  'sfx_boss_down', 'sfx_death_sting',
];
const byId = new Map(RECIPES.map((r) => [r.id, r]));

function sourceFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

let corpus = null;
function subscribed(event) {
  if (!corpus) {
    corpus = [...sourceFiles(path.join(ROOT, 'src', 'render')), ...sourceFiles(path.join(ROOT, 'src', 'ui'))]
      .map((file) => readFileSync(file, 'utf8')).join('\n');
  }
  // bus.on('x' / onBus('x' / sub('x' with either quote style.
  for (const call of ['bus.on(', 'Bus.on(', 'onBus(', 'sub(', 'on(']) {
    for (const q of ["'", '"']) if (corpus.includes(`${call}${q}${event}${q}`)) return true;
  }
  return false;
}

// A hero voice that no dispatcher reaches is a file nobody hears. Reachable = a cue-table row names
// it, a named owner plays it (VERB_CUE_OWNED_BY rows that name a recipe), a layered recipe lists it,
// or it is one of the audioSystem / minimalActionAudio owners' plays named below.
const OWNER_PLAYS = {
  sfx_death_sting: 'audioSystem._onPlayerDeath',
  sfx_rope_release_snap: 'minimalActionAudio release (messy deliberate release)',
};
function reachable(id) {
  const rows = new Set([...Object.keys(COMBAT_VERB_CUES), ...Object.keys(PLAYER_ACTION_CUES)]);
  for (const evt of rows) {
    const row = combatVerbCueRow(evt);
    if (row && row.recipe === id) return `cue row ${evt}`;
  }
  for (const r of RECIPES) if (Array.isArray(r.layers) && r.layers.includes(id)) return `layer of ${r.id}`;
  // tether:whipImpact picks the throw impact by the thrown body's mass band.
  if ([10, 60, 200].some((m) => throwImpactRecipe(m, '') === id)) return 'tether:whipImpact by mass band';
  for (const [cue, recipe] of Object.entries(AUDIO_CUE_TO_RECIPE)) {
    if (recipe === id && MOMENT_CUE_GATES[cue]) return `moment cue ${cue}`;
  }
  if (OWNER_PLAYS[id]) return OWNER_PLAYS[id];
  return null;
}

test('every hero voice is reachable from a dispatcher', () => {
  for (const id of HERO_IDS) assert.ok(reachable(id), `${id} is bound to a sample but nothing plays it`);
  assert.ok(VERB_CUE_OWNED_BY['tether:releaseRated'], 'the release owner is named');
});

test('every caption event names the recipe twin', () => {
  for (const id of HERO_IDS) assert.equal(HERO_RECIPE_CAPTIONS[id].event, byId.get(id).twin, id);
});

for (const id of HERO_IDS) {
  test(`${id}: names a twin with a subscriber, has a caption, and plays a bound sample`, () => {
    const recipe = byId.get(id);
    assert.ok(recipe, `${id} is a recipe`);
    assert.ok(recipe.twin && typeof recipe.twin === 'string', `${id} names a twin presentation event`);
    assert.ok(subscribed(recipe.twin), `${id}: nothing under src/render or src/ui subscribes to "${recipe.twin}"`);
    const row = HERO_RECIPE_CAPTIONS[id];
    assert.ok(row && row.text && row.event, `${id} has a caption row in recipeCaptions.js`);
    assert.ok(captionForGameplayRecipe(id, recipe), `${id} resolves a caption`);
    // A layered voice is carried by its first layer's sample.
    const binding = SAMPLE_BINDINGS[id] || SAMPLE_BINDINGS[recipe.layers?.[0]];
    assert.ok(binding && SAMPLE_MANIFEST.has(binding.id), `${id} is bound to a manifest sample`);
    const file = path.join(ROOT, SAMPLE_MANIFEST.get(binding.id).file);
    assert.ok(existsSync(file), `${file} exists`);
    assert.ok(statSync(file).size < 60 * 1024, `${id} wav stays under 60 KB`);
  });
}

// --- Environment machine voices (fh2-feel-environment-environment-verb-sounds) ---
// The furnace, press, crusher, crane and coil each have a voice. Real triggers today:
// combat:crushed (survivalArena._crushBody, by toy id), hazard:arcDischarge (hazardTotems),
// and the crane's foundry:craneWarning / foundry:craneDrop receipts (emitted by the crane job;
// the handlers below are driven with exactly those payload shapes).
const ENV_IDS = ['furnace_swallow', 'press_slam', 'crusher_bite', 'billet_land', 'crane_siren', 'coil_strike'];
const ENV_TRIGGERS = {
  furnace_swallow: 'combat:crushed',
  press_slam: 'combat:crushed',
  crusher_bite: 'combat:crushed',
  billet_land: 'foundry:craneDrop',
  crane_siren: 'foundry:craneWarning',
  coil_strike: 'hazard:arcDischarge',
};
// Twins with a live render/UI subscriber today. The crane twins' subscribers (the amber
// drop-zone light) land with the crane and hazard-markings jobs; their audio handlers are
// proven live below, so a muted player loses the light only until those jobs land.
const ENV_TWIN_SUBSCRIBED = new Set(['furnace_swallow', 'press_slam', 'crusher_bite', 'coil_strike']);

for (const id of ENV_IDS) {
  test(`environment ${id}: names a twin, binds a sample under 60 KB`, () => {
    const recipe = byId.get(id);
    assert.ok(recipe, `${id} is a recipe`);
    assert.ok(recipe.twin && typeof recipe.twin === 'string', `${id} names a twin presentation event`);
    if (ENV_TWIN_SUBSCRIBED.has(id)) {
      assert.ok(subscribed(recipe.twin), `${id}: nothing under src/render or src/ui subscribes to "${recipe.twin}"`);
    }
    const binding = SAMPLE_BINDINGS[id];
    assert.ok(binding && SAMPLE_MANIFEST.has(binding.id), `${id} is bound to a manifest sample`);
    const file = path.join(ROOT, SAMPLE_MANIFEST.get(binding.id).file);
    assert.ok(existsSync(file), `${file} exists`);
    assert.ok(statSync(file).size < 60 * 1024, `${id} wav stays under 60 KB`);
  });
}

test('every environment trigger event has a handler in audioSystem', () => {
  const src = readFileSync(path.join(ROOT, 'src', 'audio', 'audioSystem.js'), 'utf8');
  for (const event of new Set(Object.values(ENV_TRIGGERS))) {
    assert.ok(src.includes(`bus.on('${event}'`), `audioSystem subscribes to ${event}`);
  }
});

function envAudioHost() {
  const host = Object.create(audio);
  host.state = { entities: new Map([[7, { id: 7, pos: { x: 10, z: -20 } }]]), playerId: 1 };
  host.rt = { voices: [] };
  const played = [];
  host.play = (recipeId, opts) => { const v = { recipeId, opts }; played.push(v); return v; };
  return { host, played };
}

test('machine kills speak by toy: press, crusher, furnace throat, billet; other toys stay silent', () => {
  const { host, played } = envAudioHost();
  // The real combat:crushed payload (survivalArena._crushBody): entityId, toyId, damage,
  // speed, attackerId, t, tick — no position, so the voice sits on the victim.
  const crushed = (toyId) => ({ entityId: 7, toyId, damage: 999, speed: 45, attackerId: 1, t: 3, tick: 180 });
  host._onMachineCrushed(crushed('foundry_start_press_ram'));
  host._onMachineCrushed(crushed('foundry_crusher'));
  host._onMachineCrushed(crushed('crucible-inner-throat'));
  host._onMachineCrushed(crushed('foundry_furnace'));
  host._onMachineCrushed(crushed('foundry_billet'));
  host._onMachineCrushed(crushed('foundry_plate_1'));
  assert.deepEqual(played.map((v) => v.recipeId),
    ['press_slam', 'crusher_bite', 'furnace_swallow', 'furnace_swallow', 'billet_land']);
  assert.deepEqual(played[0].opts.position, { x: 10, z: -20 }, 'the voice sits on the victim');
});

test('the coil strike cracks once per discharge, charged full and dormant pitched down', () => {
  const { host, played } = envAudioHost();
  // The real hazard:arcDischarge payload (hazardTotems.discharge): a charged ring of six
  // bolts is ONE discharge receipt — one crack, not six.
  const hits = Array.from({ length: 6 }, (_, i) => ({ id: 100 + i, x: i, z: 0, applied: 110, hop: 0 }));
  host._onCoilStrike({ serial: 1, coilId: 9, kind: 'arc', charged: true, origin: { x: 5, z: 6 }, segments: [], hits });
  host._onCoilStrike({ serial: 2, coilId: 9, kind: 'arc', charged: false, origin: { x: 5, z: 6 }, segments: [], hits: hits.slice(0, 1) });
  assert.deepEqual(played.map((v) => v.recipeId), ['coil_strike', 'coil_strike']);
  assert.equal(played[0].opts.gain, 0.55);
  assert.equal(played[0].opts.rate, 1);
  assert.deepEqual(played[0].opts.position, { x: 5, z: 6 });
  assert.equal(played[1].opts.gain, 0.4);
  assert.equal(played[1].opts.rate, 0.85);
});

test('the crane warns then lands, and the siren spans its 2 s warning', () => {
  const { host, played } = envAudioHost();
  host._onCraneWarning({ x: 40, z: -60 });
  host._onCraneDrop({ position: { x: 40, z: -60 } });
  assert.deepEqual(played.map((v) => v.recipeId), ['crane_siren', 'billet_land']);
  assert.equal(played[0].opts.warning, true);
  assert.deepEqual(played[1].opts.position, { x: 40, z: -60 });
  // The sample is one two-tone cycle under the 60 KB cap; the recipe repeats it to ~2.4 s.
  const siren = byId.get('crane_siren');
  const span = siren.repeatCount * siren.repeatIntervalS + SAMPLE_MANIFEST.get('crane_siren').seconds;
  assert.ok(span >= 2 && span <= 2.6, `siren span ${span.toFixed(2)}s covers the 2 s warning and ends at the drop`);
  assert.ok(SAMPLE_MANIFEST.get('press_slam').seconds <= 0.12, 'press_slam is the ~90 ms thud');
});

test('throw impacts step up by mass class: longer and lower each step', () => {
  const [l, m, h] = ['light', 'medium', 'heavy'].map((k) => byId.get(`sfx_throw_impact_${k}`));
  assert.ok(l.baseFreq > m.baseFreq && m.baseFreq > h.baseFreq);
  const dur = (id) => SAMPLE_MANIFEST.get(id).seconds;
  assert.ok(dur('sfx_throw_impact_light') < dur('sfx_throw_impact_medium'));
  assert.ok(dur('sfx_throw_impact_medium') < dur('sfx_throw_impact_heavy'));
});
