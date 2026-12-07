// AUDIO-AUDIT-1 — the show route's sound table, measured loudness, and the no-noise-wall proof.
//
// The owner plays live through room speakers; strangers play the web build after. This file pins
// the three claims the audit makes:
//   1. every moment on the ordinary route resolves to a real recipe (and, where a designed body
//      exists, the sample the runtime actually fetches);
//   2. every used asset sits near its family loudness target after the per-asset trim — the trim
//      is measured, not guessed, and it is applied by the binding, never by rewriting a WAV;
//   3. a busy Swarm second cannot stack one sound into a wall: per-recipe caps, a ±4% pitch
//      spread, and the ~3 dB music bow are all real numbers, proven headless.

import assert from 'node:assert/strict';
import test from 'node:test';

import { RECIPES, MUSIC_STEMS } from '../src/data/audioRecipes.js';
import {
  SAMPLE_MANIFEST,
  SAMPLE_LOUDNESS_GAIN,
  resolveSampleBinding,
  resolveLadderBinding,
} from '../src/audio/sampleLibrary.js';
import {
  PITCH_SPREAD_CENTS,
  PITCH_SPREAD_PERCENT,
  VOICE_CAPS,
  VOICE_POOLS,
  admitOneShot,
  countConcurrentVoices,
  pitchSpreadCents,
  takesPitchSpread,
  voiceCapFor,
} from '../src/audio/voiceBudget.js';
import {
  FAMILY_TARGET_LUFS,
  familyForFile,
  loopDiscontinuity,
  measureWav,
} from '../scripts/audio/loudness-audit.mjs';
import { MOTIF_STEPS_PER_BAR } from '../src/audio/themeMatrix.js';
import { PRESSURE_MIX } from '../src/audio/audioSystem.js';

const RECIPE_BY_ID = new Map(RECIPES.map((recipe) => [recipe.id, recipe]));

/**
 * The show route, one row per moment the owner and the strangers meet. `emitter` is where the
 * game sends it; `gain` is the call-site gain the handler passes (before the recipe's own peak);
 * `minIntervalS` is the authored floor (0 = every receipt speaks); `cap` is the per-recipe
 * concurrency cap from voiceBudget.js (0 = global ceiling only).
 */
const SHOW_ROUTE = Object.freeze([
  // --- Title and menus -----------------------------------------------------------------------
  { leg: 'title', event: 'UI hover', emitter: 'ui/input.js focus move → audio:cue hover', recipe: 'sfx_ui_hover', sample: 'ui_hover', gain: 0.8, minIntervalS: 0, cap: 0 },
  { leg: 'title', event: 'UI click', emitter: 'ui/hud.js / ui/input.js → audio:cue click', recipe: 'sfx_ui_click', sample: 'ui_click', gain: 0.8, minIntervalS: 0, cap: 0 },
  { leg: 'title', event: 'UI confirm', emitter: 'ui/kit cue(confirm) → audio:cue confirm', recipe: 'sfx_ui_confirm', sample: 'ui_confirm', gain: 0.6, minIntervalS: 0, cap: 0 },
  { leg: 'title', event: 'UI back', emitter: 'ui/kit cue(close) → audio:cue ui_back', recipe: 'sfx_ui_back', sample: 'ui_open', gain: 0.6, minIntervalS: 0, cap: 0 },

  // --- Swarm door and rounds -----------------------------------------------------------------
  { leg: 'swarm', event: 'Round start (plain)', emitter: 'swarmJuice._slamCues → audio:cue swarm.slamThud', recipe: 'sfx_swarm_slam_thud', sample: null, gain: 0.5, minIntervalS: 0.5, cap: 0 },
  { leg: 'swarm', event: 'Round start (boss)', emitter: 'swarmJuice._slamCues → audio:cue swarm.slamThud (rate 0.72)', recipe: 'sfx_swarm_slam_thud', sample: null, gain: 0.85, minIntervalS: 0.5, cap: 0 },
  { leg: 'swarm', event: 'Round slam stinger', emitter: 'swarmJuice._slamCues → audio:cue swarm.slamStinger', recipe: 'sfx_moment_stinger', sample: 'ui_mission', gain: 0.85, minIntervalS: 0.5, cap: 0 },
  { leg: 'swarm', event: 'Round clear tally row', emitter: 'swarmJuice._tallyCues → audio:cue swarm.tallyTick', recipe: 'sfx_ui_confirm', sample: 'ui_confirm', gain: 0.5, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Round clear resolve', emitter: 'swarmJuice._tallyCues → audio:cue swarm.clearResolve', recipe: 'sfx_promotion_chord', sample: null, gain: 0.55, minIntervalS: 0.5, cap: 0 },
  { leg: 'swarm', event: 'Level-up card opens', emitter: 'ui/screens/crucibleDraft.js onShow → cue(open)', recipe: 'sfx_ui_open', sample: 'ui_open', gain: 0.6, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Level-up card pick', emitter: 'ui/screens/crucibleDraft.js → cue(confirm)', recipe: 'sfx_ui_confirm', sample: 'ui_confirm', gain: 0.6, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Fire: pulse laser', emitter: 'combat:fire → audioSystem._onFire → recipeForWeapon', recipe: 'sfx_wpn_pulse_laser', sample: 'wpn_pulse', gain: 0.85, minIntervalS: 0, cap: VOICE_CAPS.fire },
  { leg: 'swarm', event: 'Fire: autocannon', emitter: 'combat:fire → audioSystem._onFire → recipeForWeapon', recipe: 'sfx_wpn_autocannon', sample: 'wpn_cannon', gain: 0.85, minIntervalS: 0, cap: VOICE_CAPS.fire },
  { leg: 'swarm', event: 'Hit on hull', emitter: 'combat:damage → audioSystem._onDamage', recipe: 'sfx.hullHit', sample: 'impact_hull', gain: 0.9, minIntervalS: 0.04, cap: VOICE_CAPS.hit },
  { leg: 'swarm', event: 'Hit on shield', emitter: 'combat:damage → audioSystem._onDamage (synth tick)', recipe: 'sfx.shieldHit', sample: null, gain: 0.7, minIntervalS: 0.04, cap: VOICE_CAPS.hit },
  { leg: 'swarm', event: 'Shield break', emitter: 'combat:shieldBreak → audioSystem priority signature', recipe: 'sfx.shieldBreak', sample: 'shield_break', gain: 0.64, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Kill: light hull', emitter: 'entity:killed → audioSystem._onKilled → resolveKillMassVoice', recipe: 'sfx.killLight', sample: null, gain: 0.9, minIntervalS: 0, cap: VOICE_CAPS.kill },
  { leg: 'swarm', event: 'Kill: medium hull', emitter: 'entity:killed → audioSystem._onKilled → resolveKillMassVoice', recipe: 'sfx.killMedium', sample: null, gain: 0.9, minIntervalS: 0, cap: VOICE_CAPS.kill },
  { leg: 'swarm', event: 'Kill: heavy hull', emitter: 'entity:killed → audioSystem._onKilled → resolveKillMassVoice', recipe: 'sfx.killHeavy', sample: null, gain: 0.9, minIntervalS: 0, cap: VOICE_CAPS.kill },
  { leg: 'swarm', event: 'Kill: capital hull', emitter: 'entity:killed → audioSystem._onKilled', recipe: 'sfx.killCapital', sample: 'exp_capital', gain: 1, minIntervalS: 0, cap: VOICE_CAPS.kill },
  { leg: 'swarm', event: 'Power Pull (well)', emitter: 'fields:deployed kind well → audio:cue fields:deployed:well', recipe: 'sfx_field_deploy_well', sample: null, gain: 0.55, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Power Shove (repulsor)', emitter: 'fields:deployed kind repulsor → audio:cue', recipe: 'sfx_field_deploy_repulsor', sample: null, gain: 0.55, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Power Pin (mass seed)', emitter: 'massSeed:deployed → audioSystem handler', recipe: 'sfx_massseed_deploy', sample: null, gain: 0.55, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Power Bomb (charge/drift)', emitter: 'bombs.* semantic ids → AUDIO_CUE_TO_RECIPE', recipe: 'sfx_bomb_frag_burst', sample: null, gain: 0.8, minIntervalS: 0, cap: VOICE_CAPS.explosion },
  { leg: 'swarm', event: 'Power Plow (clearing cone)', emitter: 'fields:deployed kind cone → audio:cue', recipe: 'sfx_field_deploy_cone', sample: null, gain: 0.55, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Line latch', emitter: 'tether:latched → masslineInstrument attach', recipe: 'sfx.tetherLatch', sample: 'tether_latch', gain: 0.78, minIntervalS: 0.08, cap: 0 },
  { leg: 'swarm', event: 'Line throw', emitter: 'massline:throw → audio:cue massline.throw', recipe: 'sfx_massline_throw', sample: 'massline_throw', gain: 0.7, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Line reel', emitter: 'tether:reel → masslineInstrument reel', recipe: 'sfx_massline_reel_whine', sample: 'massline_reel', gain: 0.55, minIntervalS: 0.2, cap: 0 },
  { leg: 'swarm', event: 'Line snap', emitter: 'tether:break → masslineInstrument break', recipe: 'sfx.tetherSnap', sample: 'tether_snap', gain: 0.92, minIntervalS: 0.12, cap: 0 },
  { leg: 'swarm', event: 'Boost', emitter: 'ship:boostStart → audioSystem handler', recipe: 'sfx_boost_whoosh', sample: 'boost_whoosh', gain: 0.35, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Alert: shield down', emitter: 'combat:shieldBreak (player) → audioSystem', recipe: 'sfx_shield_blowout_alarm', sample: 'ui_alert', gain: 0.8, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Alert: incoming mass', emitter: 'tacticalAI.emitIncomingMassCue → ai:telegraph {phase: incoming_mass}', recipe: 'sfx_ui_alert', sample: 'ui_alert', gain: 0.32, minIntervalS: 0.8, cap: 0 },
  { leg: 'swarm', event: 'Boss arrival', emitter: 'swarmJuice._slamCues heavy → swarm.slamStinger', recipe: 'sfx_moment_stinger', sample: 'ui_mission', gain: 0.85, minIntervalS: 0.5, cap: 0 },
  { leg: 'swarm', event: 'Boss death', emitter: 'swarmJuice._publishBossHp → audio:cue moment.stinger', recipe: 'sfx_moment_stinger', sample: 'ui_mission', gain: 0.9, minIntervalS: 0.5, cap: 0 },
  { leg: 'swarm', event: 'Run Over plate', emitter: 'ui/screens/crucible.js onShow → cue(open)', recipe: 'sfx_ui_open', sample: 'ui_open', gain: 0.6, minIntervalS: 0, cap: 0 },
  { leg: 'swarm', event: 'Again', emitter: 'ui/screens/crucible.js startRunOverAgain → cue(confirm)', recipe: 'sfx_ui_confirm', sample: 'ui_confirm', gain: 0.6, minIntervalS: 0, cap: 0 },

  // --- Adventure -----------------------------------------------------------------------------
  { leg: 'adventure', event: 'Objective complete', emitter: 'mission:completed → audioSystem handler', recipe: 'sfx_mission_complete', sample: 'ui_mission', gain: 0.8, minIntervalS: 0, cap: 0 },
  { leg: 'adventure', event: 'Dock', emitter: 'dock:docked → audioSystem._onDocked', recipe: 'sfx_dock_clunk', sample: 'ui_dock', gain: 0.9, minIntervalS: 0, cap: 0 },
  { leg: 'adventure', event: 'Undock', emitter: 'dock:undocked → audioSystem._onUndocked', recipe: 'sfx_undock_release', sample: 'ui_undock', gain: 0.55, minIntervalS: 0, cap: 0 },
  { leg: 'adventure', event: 'Job accepted', emitter: 'mission:accepted → audioSystem handler', recipe: 'sfx_mission_accept', sample: 'ui_mission', gain: 0.7, minIntervalS: 0, cap: 0 },
  { leg: 'adventure', event: 'First-haul ambush', emitter: 'encounter:telegraph (first_haul_ambush) → audioSystem', recipe: 'sfx_encounter_escalation', sample: 'escalation_sub', gain: 0.5, minIntervalS: 0, cap: 0 },
]);

test('show-route coverage: every moment resolves to a real recipe and its designed body', () => {
  for (const row of SHOW_ROUTE) {
    const recipe = RECIPE_BY_ID.get(row.recipe);
    assert.ok(recipe, `${row.leg}/${row.event}: recipe ${row.recipe} must exist`);
    assert.ok(row.emitter && row.emitter.length > 4, `${row.event}: emitter trace must be named`);
    assert.ok(Number.isFinite(row.gain) && row.gain > 0 && row.gain <= 1,
      `${row.event}: call-site gain ${row.gain} must be a real gain`);
    assert.ok(Number.isFinite(row.minIntervalS) && row.minIntervalS >= 0,
      `${row.event}: rate limit must be a finite floor`);
    const binding = resolveSampleBinding(row.recipe);
    if (row.sample) {
      const entry = SAMPLE_MANIFEST.get(row.sample);
      assert.ok(entry, `${row.event}: sample ${row.sample} must be in the runtime manifest`);
      assert.ok(binding, `${row.event}: ${row.recipe} must bind its designed body`);
      assert.equal(binding.sampleId, row.sample,
        `${row.event}: ${row.recipe} must play ${row.sample}, got ${binding.sampleId}`);
    }
    const cap = voiceCapFor(row.recipe, recipe);
    if (row.cap > 0) {
      assert.equal(cap, row.cap, `${row.event}: ${row.recipe} must carry its ${row.cap}-voice cap`);
    }
  }
});

test('the route offers both starter guns and the five powers, and no row is a duplicate', () => {
  const recipes = new Set(SHOW_ROUTE.map((row) => row.recipe));
  for (const gun of ['sfx_wpn_pulse_laser', 'sfx_wpn_autocannon']) assert.ok(recipes.has(gun), `${gun} must be on the route`);
  for (const power of ['sfx_field_deploy_well', 'sfx_field_deploy_repulsor', 'sfx_massseed_deploy', 'sfx_bomb_frag_burst', 'sfx_field_deploy_cone']) {
    assert.ok(recipes.has(power), `${power} must be on the route`);
  }
  const seen = new Set();
  for (const row of SHOW_ROUTE) {
    const key = `${row.leg}|${row.event}|${row.recipe}`;
    assert.ok(!seen.has(key), `duplicate route row ${key}`);
    seen.add(key);
  }
});

// ---------------------------------------------------------------------------------------------
// Loudness
// ---------------------------------------------------------------------------------------------

const MEASURED = JSON.parse(
  await import('node:fs/promises').then((fs) => fs.readFile(
    new URL('./fixtures/audio-loudness.json', import.meta.url), 'utf8',
  )),
);

test('every measured asset more than 4 LU from its target carries a trim; every trim is in range', () => {
  assert.equal(MEASURED.length, SAMPLE_MANIFEST.size,
    'the fixture must cover every used asset');
  const expected = new Set();
  for (const row of MEASURED) {
    const target = FAMILY_TARGET_LUFS[row.family];
    assert.equal(row.target, target, `${row.id}: fixture target must match the family table`);
    assert.equal(row.family, familyForFile(row.file), `${row.id}: family must follow its folder`);
    if (Math.abs(row.delta) > 4) expected.add(row.id);
  }
  for (const id of expected) {
    assert.ok(SAMPLE_LOUDNESS_GAIN[id] != null, `${id} is a >4 LU outlier and needs a trim`);
  }
  for (const [id, gain] of Object.entries(SAMPLE_LOUDNESS_GAIN)) {
    assert.ok(gain >= 0.25 && gain <= 2.0, `${id}: trim ${gain} must stay inside the -12..+6 dB clamp`);
    assert.ok(SAMPLE_MANIFEST.has(id), `${id}: trim must name a real manifest asset`);
  }
});

test('the trim lands every outlier inside 4 LU, or as close as the clamp allows', () => {
  let stillOut = 0;
  for (const row of MEASURED) {
    const trim = SAMPLE_LOUDNESS_GAIN[row.id] || 1;
    const after = row.lufs + 20 * Math.log10(trim);
    const delta = Math.abs(after - row.target);
    if (delta > 4) {
      stillOut++;
      // Only a clamped edge may remain: a body quieter than +6 dB can lift, or hotter than
      // -12 dB can cut. Anything else is an unmeasured asset.
      const atClamp = trim >= 1.99 || trim <= 0.252;
      assert.ok(atClamp, `${row.id}: ${row.lufs} LUFS + trim ${trim} is still ${delta.toFixed(1)} LU out`);
    }
  }
  assert.ok(stillOut <= 12, `at most the clamp-edge assets may remain out, got ${stillOut}`);
});

test('the binding applies the trim to the designed body, not to the file', () => {
  const binding = resolveSampleBinding('sfx.shieldBreak');
  assert.ok(binding.gain > 1.5, 'shield_break is a quiet body and must be lifted by its trim');
  const ladder = resolveLadderBinding('ladder_rock_light');
  assert.ok(ladder.gain > 1.5, 'the collision ladder must use the same per-asset trim');
  const unity = resolveSampleBinding('sfx_wpn_pulse_laser');
  assert.equal(unity.gain, 1, 'an asset inside the 4 LU window stays at unity');
});

test('a representative live measurement agrees with the fixture and the trim', () => {
  const samples = ['wpn_pulse', 'impact_armor', 'ui_alert', 'bark_scn', 'rock_groan', 'theme_combat'];
  for (const id of samples) {
    const entry = SAMPLE_MANIFEST.get(id);
    const measured = measureWav(new URL(`../${entry.file}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    const fixture = MEASURED.find((row) => row.id === id);
    assert.ok(Math.abs(measured.lufs - fixture.lufs) <= 1.5,
      `${id}: live ${measured.lufs} LUFS must match fixture ${fixture.lufs}`);
    const trim = SAMPLE_LOUDNESS_GAIN[id] || 1;
    const after = measured.lufs + 20 * Math.log10(trim);
    assert.ok(Math.abs(after - fixture.target) <= 4.5,
      `${id}: ${after.toFixed(1)} LUFS after trim must sit near ${fixture.target}`);
  }
});

// ---------------------------------------------------------------------------------------------
// No noise wall
// ---------------------------------------------------------------------------------------------

/** Deterministic 0..1 draw for the busy-second simulation. */
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * One busy Swarm second: thirty Wasps firing 2.2 rounds/s, a third of the rounds finding hull,
 * four kills, their reactor tells and blasts, and a little UI on top. Before = the old 12-voice
 * ceiling only. After = the Balanced one-shot pool plus the class shares.
 */
function busySwarmSecond({ perRecipeCaps }) {
  const GLOBAL_CAP = perRecipeCaps ? VOICE_POOLS.medium.oneShot : 12;
  const LIFE = { fire: 0.16, hit: 0.25, kill: 1.2, explosion: 1.5, overload: 0.45, ui: 0.1 };
  const RECIPE = { fire: 'sfx_wpn_autocannon', hit: 'sfx.hullHit', kill: 'sfx.killSmall', explosion: 'sfx_explosion_small', overload: 'sfx_reactor_overload', ui: 'sfx_ui_confirm' };
  const RECIPE_DEF = { fire: { category: 'weapon' }, hit: { category: 'impact' }, kill: { category: 'explosion' }, explosion: { category: 'explosion' }, overload: { category: 'explosion' }, ui: { category: 'ui' } };
  const random = lcg(20261201);
  const events = [];
  const add = (at, kind) => events.push({ at, kind });
  for (let w = 0; w < 30; w++) {
    let at = random() * 0.45;
    while (at < 1) { add(at, 'fire'); at += 1 / 2.2 * (0.85 + random() * 0.3); }
  }
  for (const e of events.filter((row) => row.kind === 'fire')) {
    if (random() < 0.35) add(e.at + 0.06, 'hit');
  }
  for (let k = 0; k < 4; k++) {
    const at = 0.1 + k * 0.24 + random() * 0.05;
    add(at, 'kill');
    add(at + 0.02, 'overload');
    add(at + 0.42, 'explosion');
  }
  for (let i = 0; i < 2; i++) add(0.3 + i * 0.4, 'ui');
  events.sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind));

  let voices = [];
  const peak = Object.create(null);
  let peakTotal = 0;
  for (const event of events) {
    voices = voices.filter((v) => event.at - v.at <= LIFE[v.kind]);
    const recipeId = RECIPE[event.kind];
    const recipe = RECIPE_DEF[event.kind];
    if (perRecipeCaps) {
      const verdict = admitOneShot(voices, recipeId, recipe, {});
      if (!verdict.admit) continue;
    }
    while (voices.length >= GLOBAL_CAP) voices.shift();
    voices.push({ at: event.at, kind: event.kind, recipeId, loop: false });
    peak[event.kind] = Math.max(peak[event.kind] || 0, voices.filter((v) => v.kind === event.kind).length);
    peakTotal = Math.max(peakTotal, voices.length);
  }
  return { peak, peakTotal, events: events.length };
}

test('a 30-Wasp second cannot stack one sound into a wall', () => {
  const before = busySwarmSecond({ perRecipeCaps: false });
  const after = busySwarmSecond({ perRecipeCaps: true });
  assert.ok(before.peak.fire >= 9, `the old mix must show the wall: ${before.peak.fire} fire voices`);
  assert.ok(after.peak.fire <= VOICE_CAPS.fire, `fire must cap at ${VOICE_CAPS.fire}, got ${after.peak.fire}`);
  assert.ok(after.peak.hit <= VOICE_CAPS.hit, `hits must cap at ${VOICE_CAPS.hit}, got ${after.peak.hit}`);
  assert.ok(after.peak.kill <= VOICE_CAPS.kill, `kills must cap at ${VOICE_CAPS.kill}, got ${after.peak.kill}`);
  assert.ok(after.peak.explosion <= VOICE_CAPS.explosion, `blasts must cap at ${VOICE_CAPS.explosion}, got ${after.peak.explosion}`);
  assert.ok(after.peakTotal <= VOICE_POOLS.medium.oneShot,
    `the Balanced one-shot pool still holds, got ${after.peakTotal}`);
  // The point is distribution, not silence: after the caps every class still speaks.
  for (const kind of ['fire', 'hit', 'kill']) assert.ok(after.peak[kind] > 0, `${kind} must still be heard`);
});

test('a kill chain and a blast chain each stay singular', () => {
  // The busy second's fire load evicts kills at the global ceiling, so the kill cap needs its
  // own burst to be proven: eight hulls coming apart inside one second.
  const burst = (kind, count, caps) => {
    const recipeId = kind === 'kill' ? 'sfx.killSmall' : 'sfx_explosion_small';
    const recipe = { category: 'explosion' };
    const voices = [];
    let peak = 0;
    for (let i = 0; i < count; i++) {
      const at = i * 0.08;
      voices.splice(0, voices.length, ...voices.filter((v) => at - v.at <= 1.2));
      if (caps) {
        const verdict = admitOneShot(voices, recipeId, recipe, {});
        if (!verdict.admit) continue;
      } else if (voices.length >= 12) voices.shift();
      voices.push({ at, recipeId, loop: false });
      peak = Math.max(peak, voices.length);
    }
    return peak;
  };
  assert.equal(burst('kill', 8, false), 8, 'without a cap eight kills stack');
  assert.equal(burst('kill', 8, true), VOICE_CAPS.kill, `kills must settle at ${VOICE_CAPS.kill}`);
  assert.equal(burst('explosion', 8, false), 8, 'without a cap eight blasts stack');
  assert.equal(burst('explosion', 8, true), VOICE_CAPS.explosion, `blasts must settle at ${VOICE_CAPS.explosion}`);
});

test('repeated SFX take a ±4% detune; UI, voice, loops and authored pitch do not', () => {  const pct = Math.pow(2, PITCH_SPREAD_CENTS / 1200) - 1;
  assert.ok(Math.abs(pct - PITCH_SPREAD_PERCENT / 100) < 1e-9, '±68 cents must be exactly ±4%');
  assert.equal(pitchSpreadCents(() => 0), -PITCH_SPREAD_CENTS);
  assert.equal(pitchSpreadCents(() => 1), PITCH_SPREAD_CENTS);
  assert.equal(pitchSpreadCents(() => 0.5), 0);

  const hit = RECIPE_BY_ID.get('sfx.hullHit');
  assert.equal(takesPitchSpread('sfx.hullHit', hit, { busName: 'combat' }, false), true);
  assert.equal(takesPitchSpread('sfx_ui_click', RECIPE_BY_ID.get('sfx_ui_click'), { busName: 'ui' }, false), false);
  assert.equal(takesPitchSpread('sfx.hullHit', hit, { busName: 'combat' }, true), false);
  assert.equal(takesPitchSpread('sfx_wpn_pulse_laser', RECIPE_BY_ID.get('sfx_wpn_pulse_laser'), { busName: 'combat', lockRate: true }, false), false);
  assert.equal(takesPitchSpread('sfx_wpn_pulse_laser', RECIPE_BY_ID.get('sfx_wpn_pulse_laser'), { busName: 'combat', detune: 3 }, false), false);
  assert.equal(takesPitchSpread('sfx_wpn_flak', RECIPE_BY_ID.get('sfx_wpn_flak'), { busName: 'combat' }, false), false,
    'a recipe with its own pitchRange must not double the spread');
});

test('the music bow under full combat is the authored ~3 dB, not a guess', () => {
  const db = 20 * Math.log10(1 - PRESSURE_MIX.musicDuck);
  assert.ok(db <= -2.5 && db >= -4, `full-threat music bow must be about -3 dB, got ${db.toFixed(2)} dB`);
});

test('countConcurrentVoices ignores loops and other recipes', () => {
  const voices = [
    { recipeId: 'sfx_wpn_autocannon', loop: false },
    { recipeId: 'sfx_wpn_autocannon', loop: false },
    { recipeId: 'sfx_wpn_autocannon', loop: true },
    { recipeId: 'sfx.hullHit', loop: false },
  ];
  assert.equal(countConcurrentVoices(voices, 'sfx_wpn_autocannon'), 2);
  assert.equal(countConcurrentVoices(voices, 'sfx.hullHit'), 1);
});

// ---------------------------------------------------------------------------------------------
// Music: loops and crossfades
// ---------------------------------------------------------------------------------------------

test('every music state loops on a whole-bar grid and crossfades rather than cutting', () => {
  assert.equal(MOTIF_STEPS_PER_BAR * 4, 64, 'the sequencer wraps on four bars (64 sixteenths)');
  for (const row of MUSIC_STEMS) {
    assert.ok(row.loopBars > 0, `${row.id} must declare a loop length`);
    assert.ok(row.crossfadeS > 0, `${row.id} must crossfade, got ${row.crossfadeS}s`);
  }
  // A cut would be 0 s, which no row may declare. The host also stretches combat to its own
  // one-second fade (XFADE_COMBAT_S) and every other state to 2.5 s, so the authored floor is
  // never the whole transition — but it must still be a fade rather than a hard replace.
  assert.ok(Math.min(...MUSIC_STEMS.map((row) => row.crossfadeS)) > 0,
    'the shortest authored crossfade must still be a real fade');
});

test('the authored sector beds meet their own loop point without a click', () => {
  const beds = [...SAMPLE_MANIFEST.entries()].filter(([id, entry]) => id.startsWith('bed_') && entry.loop);
  assert.ok(beds.length >= 10, 'the sector beds must still be in the manifest');
  for (const [id, entry] of beds) {
    const seam = loopDiscontinuity(new URL(`../${entry.file}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    assert.ok(seam.jump < 0.01, `${id}: loop seam jumps ${seam.jump.toFixed(3)} (a click)`);
    // A 2 s bed can breathe across its own loop; the click test is the sample-to-sample jump.
    assert.ok(Math.abs(seam.firstDb - seam.lastDb) < 12,
      `${id}: head ${seam.firstDb.toFixed(1)} dB vs tail ${seam.lastDb.toFixed(1)} dB is a level cliff`);
  }
});
