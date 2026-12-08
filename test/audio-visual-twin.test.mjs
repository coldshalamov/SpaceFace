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
import { AUDIO_CUE_TO_RECIPE, MOMENT_CUE_GATES } from '../src/audio/audioSystem.js';
import { PLAYER_ACTION_CUES, COMBAT_VERB_CUES, VERB_CUE_OWNED_BY, combatVerbCueRow, throwImpactRecipe } from '../src/audio/combatVerbCues.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const HERO_IDS = [
  'sfx_hero_wallop', 'sfx_throw_impact_light', 'sfx_throw_impact_medium', 'sfx_throw_impact_heavy',
  'sfx_rope_release_snap', 'sfx_rope_throw_whoosh', 'sfx_tumble_whoosh',
  'sfx_champion_arrive', 'sfx_boss_down', 'sfx_round_clear', 'sfx_death_sting',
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
    const binding = SAMPLE_BINDINGS[id];
    assert.ok(binding && SAMPLE_MANIFEST.has(binding.id), `${id} is bound to a manifest sample`);
    const file = path.join(ROOT, SAMPLE_MANIFEST.get(binding.id).file);
    assert.ok(existsSync(file), `${file} exists`);
    assert.ok(statSync(file).size < 60 * 1024, `${id} wav stays under 60 KB`);
  });
}

test('throw impacts step up by mass class: longer and lower each step', () => {
  const [l, m, h] = ['light', 'medium', 'heavy'].map((k) => byId.get(`sfx_throw_impact_${k}`));
  assert.ok(l.baseFreq > m.baseFreq && m.baseFreq > h.baseFreq);
  const dur = (id) => SAMPLE_MANIFEST.get(id).seconds;
  assert.ok(dur('sfx_throw_impact_light') < dur('sfx_throw_impact_medium'));
  assert.ok(dur('sfx_throw_impact_medium') < dur('sfx_throw_impact_heavy'));
});
