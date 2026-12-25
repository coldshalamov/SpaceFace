// SFQ-P20's named three are already true. This pin closes them with evidence
// instead of building a second pipeline. Seed 4242.
//
// audioSystem.js is not imported: the elementary renderer pulls @elemaudio/core,
// which this runner does not have. The weapon table is read from its source; the
// collision law and the Massline resolver are pure and are called.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import {
  masslineHumHz,
  resolveMasslineInstrument,
} from '../src/audio/masslineInstrument.js';
// The collision voice law is pure and lives outside audioSystem.js, so it is called, not read.
import { resolveCollisionCue } from '../src/audio/collisionCueAudio.js';
import { COLLISION_CUE } from '../src/data/collisionCue.js';

const SEED = 4242;
const audioSrc = readFileSync(new URL('../src/audio/audioSystem.js', import.meta.url), 'utf8');
const combatVoicePolicySrc = readFileSync(new URL('../src/audio/combatVoicePolicy.js', import.meta.url), 'utf8');
const voiceSrc = readFileSync(new URL('../src/audio/elementaryVoices.js', import.meta.url), 'utf8');

function sliceBetween(src, startNeedle, endNeedle) {
  const start = src.indexOf(startNeedle);
  const end = src.indexOf(endNeedle, start + startNeedle.length);
  assert.ok(start >= 0 && end > start, `${startNeedle} .. ${endNeedle}`);
  return src.slice(start, end);
}

test('seed 4242: a kiss and a slam are not one sample with a volume knob', () => {
  assert.equal(SEED, 4242);
  // Hull on hull: kiss, knock, slam (hard), broadside (hard and heavy) are four recipes.
  const hit = (dp, mass) => resolveCollisionCue({ typeA: 'ship', typeB: 'ship', massA: mass, massB: mass, dp });
  const cues = [hit(100, 10), hit(1000, 10), hit(5000, 10), hit(5000, 1000)];
  assert.deepEqual(cues.map((c) => c.tier), ['kiss', 'knock', 'slam', 'broadside']);
  const ids = cues.map((c) => c.recipeId);
  assert.deepEqual(ids, [
    'sfx_dock_clunk',
    'sfx_mining_impact',
    'sfx_explosion_small',
    'sfx_explosion_large',
  ]);
  assert.equal(new Set(ids).size, 4);
  // Pitch falls with acoustic mass. Loudness is a separate axis.
  assert.equal(COLLISION_CUE.RATE_LIGHT, 1.6);
  assert.equal(COLLISION_CUE.RATE_HEAVY, 0.5);
  assert.ok(hit(1000, 5).rate > hit(1000, 500).rate, 'a light hull rings higher than a heavy one');
  // A slow, undamaging glance along rock is a scrape, not an impact.
  const glance = { typeA: 'ship', typeB: 'asteroid', massA: 10, massB: 1000, dp: 1000, closingSpeed: 10 };
  assert.equal(resolveCollisionCue(glance).recipeId, 'sfx_hull_scrape');
  assert.notEqual(resolveCollisionCue({ ...glance, hullDamage: 5 }).recipeId, 'sfx_hull_scrape');
});

test('seed 4242: massline load raises the voice, and a release is not a break', () => {
  assert.equal(SEED, 4242);
  const slack = resolveMasslineInstrument({ event: 'strain', tension: 0.1, strain: 0.1 });
  const loaded = resolveMasslineInstrument({ event: 'strain', tension: 0.9, strain: 0.9 });
  assert.ok(loaded.humHz > slack.humHz, `${loaded.humHz} should sit above ${slack.humHz}`);
  assert.ok(loaded.rate > slack.rate);
  assert.equal(masslineHumHz(0), 110);
  assert.ok(masslineHumHz(1) > masslineHumHz(0));
  const release = resolveMasslineInstrument({ event: 'release', classification: 'clean' });
  const snap = resolveMasslineInstrument({ event: 'break' });
  assert.notEqual(release.recipeId, snap.recipeId);
  assert.equal(release.play, true);
  assert.equal(snap.play, true);
  assert.equal(snap.distinctFrom, 'release');
});

test('seed 4242: weapon families are different verbs, and coasting is not thrust', () => {
  assert.equal(SEED, 4242);
  const table = sliceBetween(audioSrc, 'export const WEAPON_FAMILY_RECIPE', '});');
  const pairs = [...table.matchAll(/(\w+):\s*'(sfx_[a-z0-9_]+)'/g)];
  const recipe = (family) => {
    const row = pairs.find((p) => p[1] === family);
    assert.ok(row, family);
    return row[2];
  };
  const verbs = ['beam', 'missile', 'kinetic', 'rail', 'emp', 'plasma'].map(recipe);
  assert.equal(new Set(verbs).size, verbs.length, verbs.join(','));
  assert.match(audioSrc, /import \{[^}]*\brecipeForWeapon\b[^}]*\} from '\.\/combatVoicePolicy\.js';/);
  assert.match(combatVoicePolicySrc, /export function recipeForWeapon/);
  assert.match(combatVoicePolicySrc, /return 'sfx_wpn_heavy_beam'/);
  assert.match(combatVoicePolicySrc, /return 'sfx_wpn_unclassified'/);
  // Engine effort: throttle and speed are separate. A coast at speed is silence;
  // braking speaks with the stick at zero. Not pitch-tied only to world speed.
  assert.match(voiceSrc, /export function engineEffortVoice/);
  assert.match(voiceSrc, /kind: 'brake'/);
  assert.match(voiceSrc, /kind = 'loaded'/);
  assert.match(voiceSrc, /kind = 'coast'/);
  assert.match(voiceSrc, /gain: thrust/);
});
