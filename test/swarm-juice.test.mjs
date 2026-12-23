// SWARM-02 — the arcade juice layer: the chain hero, kill popups with cause tags, the
// multi-kill announcer, the round slam and clear tally, the boss card/bar/down, and the
// one Arcade effects setting (SWARM_ARCADE §5, §10 step 2).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { swarmPlanBlock } from '../src/data/swarmMode.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SWARM_MOMENT_CUES,
  SWARM_TALLY_STAGGER_S,
  swarmClimbRate,
  swarmJuice,
} from '../src/systems/swarmJuice.js';
import { BAND_CUES } from '../src/data/audioCueRecipes.js';
import { SWARM_CHAIN_WARN_CUE, swarmChain } from '../src/systems/swarmChain.js';
import {
  AUDIO_RECIPE_BY_ID,
  MOMENT_CUE_GATES,
  audio,
  momentCueAllowed,
  momentCueMemory,
  momentCueRecord,
  resolveAudioCueRecipeId,
} from '../src/audio/audioSystem.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER } from '../src/runtime/authoritativeSystemManifest.js';
import {
  SWARM_CHAIN_TIERS,
  SWARM_CLOSE_CALL_HULL,
  arcadeEffectsLevel,
  swarmChainNextTier,
  swarmChainTier,
  swarmChainTierCrossed,
  swarmKillCauseWord,
  swarmMultiKillWord,
  swarmPileUp,
  swarmRoundTally,
} from '../src/data/swarmJuice.js';
import { TALLY_ROW_STAGGER_S, swarmPopupText, swarmSlamSub } from '../src/ui/swarmJuiceHud.js';

const DT = 1 / 60;

function boot({ ruleset = 'swarm', phase = 'active', effects = 'full' } = {}) {
  const state = createGameState(9);
  state.settings.video.arcadeEffects = effects;
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = {
    id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship',
    hull: 200, hullMax: 200,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.simTime = 0;

  const ctx = { state, bus, helpers: {}, timeEffects: createTimeEffects(state) };
  runSession.init(ctx);
  swarmJuice.init(ctx);
  state.run = createRunState({ kind: 'survival', ruleset, seed: 4242 });
  state.run.phase = phase;
  state.run.wave = 3;
  return { state, bus, emitted, player, ctx };
}

let victimN = 0;
/** Spawn a cohort body, then emit its death at the current sim time. */
function kill(h, { cause = 'direct', surface = null, killer = null, alive = false } = {}) {
  const id = h.state.nextEntityId++;
  const victim = {
    id, alive, type: 'ship', pos: { x: 10, z: 10 },
    data: { runCohort: SURVIVAL_COHORT_TAG, tag: victimN++, stuntThreat: { baseScore: 120, credits: 4 } },
  };
  h.state.entities.set(id, victim);
  h.state.entityList.push(victim);
  h.bus.emit('entity:killed', {
    id, killerId: killer != null ? killer : h.state.playerId, type: 'ship',
    pos: { x: 10, z: 10 },
    presentation: { cause, surface, playerCaused: killer == null || killer === h.state.playerId },
  });
  return victim;
}

function advance(h, seconds) {
  h.state.simTime += seconds;
  h.state.tick += Math.round(seconds * 60);
  swarmJuice.update(DT, h.state);
}

function named(h, event) {
  return h.emitted.filter((e) => e.event === event);
}

test('swarmJuice is registered beside the chain and ticks for the boss bar', () => {
  assert.ok(PRODUCTION_INIT_ORDER.includes('swarmJuice'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('swarmJuice'));
  assert.ok(PRODUCTION_UPDATE_ORDER.indexOf('swarmJuice') > PRODUCTION_UPDATE_ORDER.indexOf('swarmChain'),
    'it reads the kills this tick settled, after the chain has');
  assert.ok(PRODUCTION_INIT_ORDER.includes('swarmJuiceHud'));
});

// --- pure vocabulary ---------------------------------------------------------------

test('chain tiers: the named marks in order, and crossing is reported once', () => {
  assert.deepEqual(SWARM_CHAIN_TIERS.map((t) => t.at), [10, 25, 50, 100, 200]);
  assert.equal(swarmChainTier(9), null);
  assert.equal(swarmChainTier(10).name, 'STREAK ×10');
  assert.equal(swarmChainTier(99).name, 'STREAK ×50');
  assert.equal(swarmChainTier(500).name, 'STREAK ×200');
  assert.equal(swarmChainNextTier(0).name, 'STREAK ×10');
  assert.equal(swarmChainNextTier(200), null, 'the top has no next mark');
  assert.equal(swarmChainTierCrossed(25, 0).name, 'STREAK ×25');
  assert.equal(swarmChainTierCrossed(30, 25), null, 'between marks says nothing');
  assert.equal(swarmChainTierCrossed(120, 9).name, 'STREAK ×100', 'a burst reports the highest');
});

test('kill cause words: SLAMMED, BANKED, SLUNG, MINED, SHREDDED, FRIENDLY FIRE', () => {
  assert.equal(swarmKillCauseWord({ cause: 'terrain', surface: 'terrain' }), 'SLAMMED');
  assert.equal(swarmKillCauseWord({ cause: 'terrain', surface: 'structure' }), 'WALL HIT');
  assert.equal(swarmKillCauseWord({ cause: 'collision' }), 'SMASHED');
  assert.equal(swarmKillCauseWord({ cause: 'explosive' }), 'BLASTED');
  assert.equal(swarmKillCauseWord({ cause: 'direct' }), 'SHOT DOWN');
  assert.equal(swarmKillCauseWord({ cause: 'direct', friendlyFire: true }), 'FRIENDLY FIRE');
  assert.equal(swarmKillCauseWord({}), 'DOWN');
});

test('multi-kill words and the pile-up rule', () => {
  assert.equal(swarmMultiKillWord(1), null);
  assert.equal(swarmMultiKillWord(2), 'DOUBLE');
  assert.equal(swarmMultiKillWord(3), 'TRIPLE');
  assert.equal(swarmMultiKillWord(4), 'QUAD');
  assert.equal(swarmMultiKillWord(9), '9 DOWN');
  assert.ok(swarmPileUp(['terrain', 'collision', 'terrain']), 'all physics is a pile-up');
  assert.ok(!swarmPileUp(['terrain', 'direct']), 'a mixed burst is not');
  assert.ok(!swarmPileUp(['terrain']), 'one body is not a pile-up');
});

test('the tally lists what was earned, in order, and skips what was not', () => {
  const rows = swarmRoundTally({ flawless: true, durationS: 12, kills: 31, bestChain: 44 });
  assert.deepEqual(rows.map((r) => r.id), ['flawless', 'speed', 'kills', 'chain']);
  // Swarm stranger pass, owner demo 2026-11-23: a count reads as a count, plain words.
  assert.equal(rows[2].value, '31');
  assert.equal(rows[2].label, 'Room kills');
  assert.equal(rows[1].label, 'Cleared in');
  assert.equal(rows[3].label, 'Best chain');
  const flat = swarmRoundTally({ flawless: false, durationS: 80, kills: 3, bestChain: 0 });
  assert.deepEqual(flat.map((r) => r.id), ['kills'], 'a flat round is short, not shamed');
});

test('the Arcade effects setting: full/reduced/off, accessibility pulls it down', () => {
  assert.equal(arcadeEffectsLevel({ video: {} }), 'full');
  assert.equal(arcadeEffectsLevel({ video: { arcadeEffects: 'reduced' } }), 'reduced');
  assert.equal(arcadeEffectsLevel({ video: { arcadeEffects: 'off' } }), 'off');
  assert.equal(arcadeEffectsLevel({ video: { arcadeEffects: 'full', motionReduce: true } }), 'reduced',
    'reduced motion caps the arcade layer');
  assert.equal(arcadeEffectsLevel({ video: { arcadeEffects: 'off', motionReduce: true } }), 'off',
    'off stays off — accessibility never turns effects UP');
  assert.equal(arcadeEffectsLevel({ video: {}, accessibility: { flashReduce: true } }), 'reduced');
});

test('popup text: the figure rides the cause word', () => {
  assert.equal(swarmPopupText({ word: 'SLAMMED', score: 120 }), '+120 SLAMMED');
  assert.equal(swarmPopupText({ word: 'MINED', score: 0, credits: 4 }), '+4 CR MINED');
  assert.equal(swarmPopupText({ word: 'FRIENDLY FIRE' }), 'FRIENDLY FIRE');
  // Swarm arcade HUD, owner 2026-11-23: sentence case subtitle, no ALL-CAPS soup.
  assert.equal(swarmSlamSub({ boss: { name: 'The Anvil' } }), 'Boss · The Anvil');
  assert.equal(swarmSlamSub({ newcomer: { name: 'Detonator Dart' } }), 'New threat · Detonator Dart');
});

// --- the detector ---------------------------------------------------------------------

test('every paid kill emits a popup at the kill point with its cause word', () => {
  const h = boot();
  kill(h, { cause: 'terrain_collision', surface: 'terrain' });
  const pops = named(h, 'swarm:killPopup');
  assert.equal(pops.length, 1);
  assert.equal(pops[0].payload.word, 'SLAMMED');
  assert.equal(pops[0].payload.score, 120, 'the kill figure rides the popup');
  assert.deepEqual(pops[0].payload.pos, { x: 10, z: 10 });
  swarmJuice.destroy();
});

test('the stencil needs three kills within 1.5 s', () => {
  const h = boot();
  kill(h);
  advance(h, 0.75);
  kill(h);
  advance(h, 0.76);
  kill(h);
  advance(h, DT);
  assert.equal(named(h, 'swarm:word').length, 0);
  swarmJuice.destroy();
});

test('a pure physics burst is a Pile-up count, not a generic word', () => {
  const h = boot();
  kill(h, { cause: 'terrain_collision', surface: 'terrain' });
  kill(h, { cause: 'ship_collision', surface: 'craft' });
  kill(h, { cause: 'terrain_collision', surface: 'terrain' });
  advance(h, DT);
  assert.deepEqual(named(h, 'swarm:word').map((e) => e.payload.word), ['Pile-up 3']);
  swarmJuice.destroy();
});

test('a cohort body killed by a cohort body earns the pilot no word', () => {
  const h = boot();
  const roomKiller = { id: h.state.nextEntityId++, alive: true, type: 'ship', pos: { x: 0, z: 0 },
    data: { runCohort: SURVIVAL_COHORT_TAG } };
  h.state.entities.set(roomKiller.id, roomKiller);
  kill(h, { cause: 'ship_collision', surface: 'craft', killer: roomKiller.id });
  assert.equal(named(h, 'swarm:announce').length, 0);
  assert.equal(named(h, 'swarm:killPopup')[0].payload.word, 'FRIENDLY FIRE');
  swarmJuice.destroy();
});

test('PAID THEM BACK is for a heavy that cut your hull this round, or the ship that broke your shield, once a round', () => {
  const h = boot();
  const foe = (mass, hits, data = {}) => {
    const body = { id: h.state.nextEntityId++, alive: true, type: 'ship', mass, pos: { x: 0, z: 0 },
      data: { runCohort: SURVIVAL_COHORT_TAG, ...data } };
    h.state.entities.set(body.id, body);
    for (const hit of hits) h.bus.emit('combat:damage', { isPlayer: true, attackerId: body.id, hullDamage: 0, brokeShield: false, ...hit });
    return body;
  };
  const down = (body) => {
    const before = named(h, 'swarm:announce').filter((e) => e.payload.text === 'PAID THEM BACK').length;
    h.bus.emit('entity:killed', { id: body.id, killerId: h.state.playerId, type: 'ship', pos: { x: 0, z: 0 },
      presentation: { cause: 'kinetic' } });
    return named(h, 'swarm:announce').filter((e) => e.payload.text === 'PAID THEM BACK').length - before;
  };
  const hull = { hullDamage: 12 }, broke = { brokeShield: true, shieldDamage: 9 }, shield = { shieldDamage: 9 };
  const round = () => h.bus.emit('run:waveStarted', { wave: 3 });
  round();
  assert.equal(down(foe(16, [hull, hull])), 0, 'a Wasp that shot you is only a Wasp');
  assert.equal(down(foe(180, [shield])), 0, 'a heavy that only scratched the shield took nothing');
  assert.equal(down(foe(16, [broke])), 0, 'nor did the one that broke it and went no further');
  const old = foe(180, [hull]);
  round();
  assert.equal(down(old), 0, 'last round is forgotten');
  assert.equal(down(foe(180, [hull])), 1, 'a heavy');
  assert.equal(down(foe(180, [hull])), 0, 'once a round');
  round();
  assert.equal(down(foe(16, [broke, hull])), 1, 'the ship that broke your shield and went on into the hull');
  round();
  assert.equal(down(foe(32, [hull], { boss: { kind: 'swarm', wave: 3 } })), 1, 'a boss, whatever it weighs');
  swarmJuice.destroy();
});

test('a ship your ball breaks says so in every room, and still counts toward a pile-up as before', () => {
  for (const [tag, word] of [['haul_ball', 'WRECKING BALL'], ['haul_throw', 'THREW THE BALL']]) {
    const h = boot();
    for (let i = 0; i < 3; i++) {
      const id = h.state.nextEntityId++;
      h.state.entities.set(id, { id, alive: false, type: 'ship', pos: { x: 10, z: 10 }, data: { runCohort: SURVIVAL_COHORT_TAG } });
      h.bus.emit('entity:killed', { id, killerId: h.state.playerId, type: 'ship', pos: { x: 10, z: 10 },
        provenance: { kind: 'collision', id: 'terrain', tag, actorId: h.state.playerId },
        presentation: { cause: 'terrain_collision', surface: 'terrain', playerCaused: true } });
    }
    const pops = named(h, 'swarm:killPopup').map((e) => e.payload);
    assert.deepEqual(pops.map((p) => [p.word, p.cause, p.ball]), Array(3).fill([word, 'terrain', tag]));
    advance(h, DT);
    assert.equal(named(h, 'swarm:word').at(-1).payload.word, 'Pile-up 3');
    swarmJuice.destroy();
  }
});

test('KILL AT LOW HULL: a kill under a tenth of hull gets named', () => {
  const h = boot();
  h.player.hull = h.player.hullMax * (SWARM_CLOSE_CALL_HULL / 2);
  kill(h, { cause: 'direct' });
  const calls = named(h, 'swarm:announce').filter((e) => e.payload.kind === 'closecall');
  assert.equal(calls.length, 1);
  swarmJuice.destroy();
});

// S14 (483dff172351) moved the first champion from wave 10 to wave 5 (SWARM_BOSS_FIRST); the
// boss-round pins below retarget the same Iron Maw at the wave that now fields it.
test('the round slam fires at plan time with the boss card and the debut card', () => {
  const h = boot();
  h.state.run.phase = 'wave_intro';
  h.bus.emit('run:wavePlanned', { wave: 5, plan: {} });
  const slam = named(h, 'swarm:roundSlam');
  assert.equal(slam.length, 1);
  assert.equal(slam[0].payload.wave, 5);
  assert.ok(slam[0].payload.boss && slam[0].payload.boss.name, 'a boss round names its boss');
  const intro = named(h, 'swarm:bossIntro');
  assert.equal(intro.length, 1);
  assert.equal(intro[0].payload.name, 'Iron Maw');
  swarmJuice.destroy();
});

test('the real Dart debut carries its own counter and wave five names the cloud instead', () => {
  const h = boot();
  h.state.run.phase = 'wave_intro';
  h.bus.emit('run:wavePlanned', { wave: 3, plan: { swarm: swarmPlanBlock(3) } });
  const slam = named(h, 'swarm:roundSlam')[0];
  assert.equal(slam.payload.newcomer.enemyId, 'detonator_dart');
  assert.equal(slam.payload.newcomer.counter, 'It explodes. Throw it.');
  h.bus.emit('run:wavePlanned', { wave: 5, plan: { swarm: swarmPlanBlock(5) } });
  const cloud = named(h, 'swarm:roundSlam')[1].payload.newcomer;
  assert.equal(cloud.enemyId, 'spore_drift');
  assert.match(cloud.counter, /cloud/i);
  swarmJuice.destroy();
});

test('the clear tally: Flawless and Room kills land on the wave-cleared receipt', () => {
  const h = boot();
  h.bus.emit('run:waveStarted', { wave: 3 });
  kill(h, { cause: 'direct' });
  kill(h, { cause: 'terrain' });
  h.bus.emit('run:waveCleared', { wave: 3 });
  const clear = named(h, 'swarm:roundClear');
  assert.equal(clear.length, 1);
  const ids = clear[0].payload.tally.map((r) => r.id);
  assert.ok(ids.includes('flawless'), 'no hull damage means FLAWLESS');
  assert.ok(ids.includes('kills'));
  // CX-fh2-fix-swarm-words-one-at-a-time: the final kill's LAST ONE rides the tally line
  // (one stencil) — a separate announcer call the same tick was swallowed by the tally.
  assert.equal(clear[0].payload.lastOne, true, 'the final kill right before the clear is the LAST ONE');
  assert.equal(named(h, 'swarm:announce').filter((e) => e.payload.kind === 'lastone').length, 0,
    'no second LAST ONE stencil beside the tally');
  swarmJuice.destroy();
});

test('a hull hit inside the wave costs the FLAWLESS line', () => {
  const h = boot();
  h.bus.emit('run:waveStarted', { wave: 3 });
  h.bus.emit('combat:damage', { isPlayer: true, attackerId: 999, hullDamage: 5 });
  kill(h, { cause: 'direct' });
  h.bus.emit('run:waveCleared', { wave: 3 });
  const ids = named(h, 'swarm:roundClear')[0].payload.tally.map((r) => r.id);
  assert.ok(!ids.includes('flawless'));
  swarmJuice.destroy();
});

test('the boss bar: a champion wave reports hp, and the last champion down says BOSS DOWN', () => {
  const h = boot();
  h.state.run.wave = 5;
  h.state.run.phase = 'wave_intro';
  h.bus.emit('run:wavePlanned', { wave: 5, plan: {} });
  h.state.run.phase = 'active';
  const boss = {
    id: h.state.nextEntityId++, alive: true, type: 'ship', pos: { x: 40, z: 0 },
    hull: 500, hullMax: 1000,
    data: { runCohort: SURVIVAL_COHORT_TAG, runWave: 5, boss: { kind: 'swarm', wave: 5 }, stuntThreat: { baseScore: 900, credits: 60 } },
  };
  h.state.entities.set(boss.id, boss);
  advance(h, DT * 20); // the collector sweeps on its 15-tick cadence
  const hp = named(h, 'swarm:bossHp');
  assert.ok(hp.length >= 1, 'the bar publishes once the champion is found');
  assert.ok(Math.abs(hp[0].payload.frac - 0.5) < 0.01, `frac reads the hull (${hp[0].payload.frac})`);
  boss.alive = false;
  h.bus.emit('entity:killed', {
    id: boss.id, killerId: h.state.playerId, type: 'ship', pos: { x: 40, z: 0 },
    presentation: { cause: 'explosive' },
  });
  const down = named(h, 'swarm:bossDown');
  assert.equal(down.length, 1);
  assert.equal(down[0].payload.name, 'Iron Maw');
  assert.ok(named(h, 'swarm:announce').some((e) => e.payload.text === 'BOSS DOWN'));
  assert.equal(named(h, 'audio:cue').filter((e) => e.payload.id === 'swarm.bossDown').length, 0,
    'the horn is owned by feelVerbCues on swarm:bossDown, so this census verdict never doubles it');
  assert.equal(h.state.timeScale, 1, 'R10: champion defeat never slows simulation');
  swarmJuice.destroy();
});

test('the chain tier crossing lands its name; a broken chain shatters', () => {
  const h = boot();
  h.bus.emit('swarm:chain', { chain: 25, best: 25, cause: 'terrain', step: 2, at: 0, wave: 3 });
  const tiers = named(h, 'swarm:chainTier');
  assert.equal(tiers.length, 1);
  assert.equal(tiers[0].payload.name, 'STREAK ×25');
  h.bus.emit('swarm:chainBroken', { chain: 26, best: 26 });
  const shatter = named(h, 'swarm:chainShatter');
  assert.equal(shatter.length, 1);
  assert.equal(shatter[0].payload.chain, 26);
  swarmJuice.destroy();
});

test('a triple still gets its call without a simulation lease and without stealing the camera', () => {
  const h = boot();
  kill(h, { cause: 'direct' });
  kill(h, { cause: 'direct' });
  kill(h, { cause: 'direct' });
  advance(h, DT);
  assert.ok(named(h, 'swarm:word').some((e) => e.payload.word === 'TRIPLE'));
  // 9a276345dd9 gave camera shake to the pilot's own hull blow and the four hero beats only:
  // the announcer speaks, it does not grab the camera.
  assert.equal(named(h, 'camera:shake').length, 0, 'the call does not shake the camera');
  assert.equal(h.state.timeScale, 1, 'ordinary multi-kills never lease simulation time');
  swarmJuice.destroy();
});

test('reduced arcade effects keep the call without leasing simulation time', () => {
  const h = boot({ effects: 'reduced' });
  kill(h, { cause: 'direct' });
  kill(h, { cause: 'direct' });
  kill(h, { cause: 'direct' });
  assert.equal(h.state.timeScale, 1, 'no hit-stop under reduced effects');
  advance(h, DT);
  assert.ok(named(h, 'swarm:word').some((e) => e.payload.word === 'TRIPLE'),
    'the stencil still speaks');
  swarmJuice.destroy();
});

test('the layer is swarm-only: the scored arc and ambient traffic get silence', () => {
  const h = boot({ ruleset: 'scored' });
  kill(h, { cause: 'direct' });
  kill(h, { cause: 'direct' });
  assert.equal(named(h, 'swarm:killPopup').length, 0);
  assert.equal(named(h, 'swarm:announce').length, 0);
  const h2 = boot();
  // An ambient bystander with no cohort mark is never arcade business.
  const id = h2.state.nextEntityId++;
  h2.state.entities.set(id, { id, alive: false, type: 'ship', pos: { x: 0, z: 0 }, data: {} });
  h2.bus.emit('entity:killed', { id, killerId: h2.state.playerId, type: 'ship', pos: { x: 0, z: 0 } });
  assert.equal(named(h2, 'swarm:killPopup').length, 0);
  swarmJuice.destroy();
});

// --- the sound of the big moments -----------------------------------------------------------

function cuePayloads(h) {
  return named(h, 'audio:cue').map((e) => e.payload).filter(Boolean);
}

function cuesOf(h, id) {
  return cuePayloads(h).filter((p) => p.id === id);
}

function recipeOf(cueId) {
  if (BAND_CUES[cueId]) return `band:${BAND_CUES[cueId]}`;
  const rid = resolveAudioCueRecipeId(cueId);
  assert.ok(rid, `${cueId} must resolve to a recipe id`);
  assert.ok(AUDIO_RECIPE_BY_ID[rid], `${cueId} -> ${rid} must be a registered recipe`);
  return rid;
}

/** The real audio system on the same bus as the juice layer, with the synth stubbed out. */
function listen(h) {
  const ear = Object.create(audio);
  const plays = [];
  const ducks = [];
  ear.init({ state: h.state, bus: h.bus });
  ear.play = (recipeId, opts) => { plays.push({ recipeId, opts, at: h.state.simTime }); return { recipeId }; };
  ear._duckMusic = () => { ducks.push(h.state.simTime); };
  // What the band is asked to play is heard in the same list as every other sound.
  ear._playBandMoment = (name) => { plays.push({ recipeId: `band:${name}`, opts: {}, at: h.state.simTime }); return 1; };
  ear._applyPriorityCue = () => {};
  return { ear, plays, ducks };
}

test('swarm moment cues all resolve to real recipes; the reward cues never share the warning recipe', () => {
  const ids = [...Object.values(SWARM_MOMENT_CUES), SWARM_CHAIN_WARN_CUE];
  assert.equal(new Set(ids).size, ids.length, 'every moment has its own cue id');
  for (const id of ids) recipeOf(id);
  const warn = recipeOf(SWARM_CHAIN_WARN_CUE);
  assert.notEqual(SWARM_MOMENT_CUES.chainTier, SWARM_CHAIN_WARN_CUE, 'tier cue id differs from the lapse warning id');
  assert.notEqual(recipeOf(SWARM_MOMENT_CUES.chainTier), warn, 'a reward and a warning sound different');
  assert.notEqual(recipeOf(SWARM_MOMENT_CUES.chainShatter), warn);
  assert.notEqual(warn, resolveAudioCueRecipeId('ui_alert'), 'the warning is no longer the plain alert beep');
  assert.notEqual(recipeOf(SWARM_MOMENT_CUES.chainTier), resolveAudioCueRecipeId('ui_alert'),
    'the tier milestone is no longer the plain alert beep');
});

test('the tally stagger the ear follows is the one the HUD draws', () => {
  assert.equal(SWARM_TALLY_STAGGER_S, TALLY_ROW_STAGGER_S);
  assert.equal(swarmClimbRate(0), 1);
  assert.ok(swarmClimbRate(1) > swarmClimbRate(0) && swarmClimbRate(4) > swarmClimbRate(3));
  assert.equal(swarmClimbRate(99), 2, 'the ladder stops at the octave');
});

test('the first plate of a zone seats harder than the following round', () => {
  const gain = (wave) => {
    const h = boot();
    h.state.run.phase = 'wave_intro';
    h.bus.emit('run:wavePlanned', { wave, plan: {} });
    const thuds = cuesOf(h, SWARM_MOMENT_CUES.slamThud);
    swarmJuice.destroy();
    assert.equal(thuds.length, 1);
    return thuds[0].gain;
  };
  assert.equal(gain(1), gain(2) * 1.2);
});

test('seed 4242: a round start slams with a low impact then a stinger behind it', () => {
  const h = boot();
  h.state.run.phase = 'wave_intro';
  h.bus.emit('run:wavePlanned', { wave: 3, plan: {} });
  assert.equal(named(h, 'swarm:roundSlam')[0].payload.boss, null, 'wave 3 is a plain round');
  const thud = cuesOf(h, SWARM_MOMENT_CUES.slamThud);
  assert.equal(thud.length, 1);
  assert.equal(cuesOf(h, SWARM_MOMENT_CUES.slamStinger).length, 0, 'the stinger follows the impact, not with it');
  for (let i = 0; i < 12; i++) advance(h, DT);
  const stinger = cuesOf(h, SWARM_MOMENT_CUES.slamStinger);
  assert.equal(stinger.length, 1);
  assert.ok(!stinger[0].duck, 'plain rounds arrive back to back and must not pump the music');
  recipeOf(thud[0].id);
  recipeOf(stinger[0].id);
  swarmJuice.destroy();
});

test('seed 4242: a boss round is one heavier slam, not two', () => {
  const plain = boot();
  plain.state.run.phase = 'wave_intro';
  plain.bus.emit('run:wavePlanned', { wave: 3, plan: {} });
  for (let i = 0; i < 12; i++) advance(plain, DT);
  const plainThud = cuesOf(plain, SWARM_MOMENT_CUES.slamThud)[0];
  const h = boot();
  h.state.run.phase = 'wave_intro';
  h.bus.emit('run:wavePlanned', { wave: 5, plan: {} });
  assert.equal(named(h, 'swarm:roundSlam').length, 1);
  assert.equal(named(h, 'swarm:bossIntro').length, 1, 'the versus card fires beside the slam');
  const thud = cuesOf(h, SWARM_MOMENT_CUES.slamThud);
  assert.equal(thud.length, 1, 'roundSlam and bossIntro together make one impact');
  for (let i = 0; i < 12; i++) advance(h, DT);
  const stinger = cuesOf(h, SWARM_MOMENT_CUES.bossIntro);
  assert.equal(stinger.length, 1);
  assert.ok(thud[0].gain > plainThud.gain && thud[0].rate < plainThud.rate, 'the boss impact is louder and lower');
  assert.equal(stinger[0].duck, true, 'the boss stinger owns the ear');
  assert.ok(stinger[0].importance >= 0.9);
  swarmJuice.destroy();
});

test('a capital that arrives with no planned boss card still gets the boss slam, once', () => {
  const h = boot();
  h.state.run.wave = 7;
  const capital = {
    id: h.state.nextEntityId++, alive: true, type: 'ship', pos: { x: 40, z: 0 },
    hull: 900, hullMax: 900, data: { runCohort: SURVIVAL_COHORT_TAG, runWave: 7 },
  };
  h.state.entities.set(capital.id, capital);
  h.bus.emit('capitalBoss:start', { bossId: capital.id, encounterId: 'unknown_capital' });
  h.bus.emit('capitalBoss:start', { bossId: capital.id, encounterId: 'unknown_capital' });
  assert.equal(named(h, 'swarm:bossIntro').length, 1);
  assert.equal(cuesOf(h, SWARM_MOMENT_CUES.slamThud).length, 1);
  swarmJuice.destroy();
});

test('seed 4242: the clear ticks once per tally row on the HUD stagger, then resolves', () => {
  const h = boot();
  h.bus.emit('run:waveStarted', { wave: 3 });
  kill(h, { cause: 'direct' });
  kill(h, { cause: 'terrain' });
  h.bus.emit('run:waveCleared', { wave: 3 });
  const rows = named(h, 'swarm:roundClear')[0].payload.tally.length;
  assert.ok(rows >= 2, `a clean two-kill round earns at least two rows (${rows})`);
  assert.equal(cuesOf(h, SWARM_MOMENT_CUES.tallyTick).length, 1, 'row 0 sounds with the clear');
  const t0 = h.state.simTime;
  const times = [t0];
  let resolveAt = null;
  for (let i = 0; i < Math.ceil((rows + 2) * SWARM_TALLY_STAGGER_S / DT); i++) {
    advance(h, DT);
    while (times.length < cuesOf(h, SWARM_MOMENT_CUES.tallyTick).length) times.push(h.state.simTime);
    if (resolveAt == null && cuesOf(h, SWARM_MOMENT_CUES.clearResolve).length) resolveAt = h.state.simTime;
  }
  const ticks = cuesOf(h, SWARM_MOMENT_CUES.tallyTick);
  assert.equal(ticks.length, rows, 'one tick per tally row, no more');
  for (let i = 1; i < times.length; i++) {
    const gap = times[i] - times[i - 1];
    assert.ok(Math.abs(gap - SWARM_TALLY_STAGGER_S) <= DT * 1.01, `row ${i} lands one stagger after the last (${gap})`);
  }
  assert.deepEqual(ticks.map((t) => t.rate), ticks.map((_, i) => swarmClimbRate(i)), 'each tick a step higher');
  for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i].rate > ticks[i - 1].rate);
  assert.equal(cuesOf(h, SWARM_MOMENT_CUES.clearResolve).length, 1, 'the tally ends in one resolve chord');
  assert.ok(Math.abs(resolveAt - (t0 + rows * SWARM_TALLY_STAGGER_S)) <= DT * 1.01,
    'the chord lands one beat after the last row');
  for (const t of ticks) recipeOf(t.id);
  recipeOf(SWARM_MOMENT_CUES.clearResolve);
  swarmJuice.destroy();
});

test('the next round retires the unplayed tally, and a finished run drops it', () => {
  const h = boot();
  h.bus.emit('run:waveStarted', { wave: 3 });
  kill(h, { cause: 'direct' });
  kill(h, { cause: 'terrain' });
  h.bus.emit('run:waveCleared', { wave: 3 });
  const rows = named(h, 'swarm:roundClear')[0].payload.tally.length;
  assert.ok(rows >= 2);
  advance(h, 0.1);
  h.state.run.phase = 'wave_intro';
  h.bus.emit('run:wavePlanned', { wave: 4, plan: {} });
  for (let i = 0; i < 80; i++) advance(h, DT);
  assert.equal(cuesOf(h, SWARM_MOMENT_CUES.tallyTick).length, 1,
    'the card the ticks belong to is gone, so only the tick already sounded remains');
  assert.equal(cuesOf(h, SWARM_MOMENT_CUES.clearResolve).length, 0, 'no resolve for a card nobody can see');
  swarmJuice.destroy();

  const h2 = boot();
  h2.bus.emit('run:waveStarted', { wave: 3 });
  kill(h2, { cause: 'direct' });
  kill(h2, { cause: 'terrain' });
  h2.bus.emit('run:waveCleared', { wave: 3 });
  const before = cuesOf(h2, SWARM_MOMENT_CUES.tallyTick).length;
  h2.state.run.phase = 'ended';
  for (let i = 0; i < 80; i++) advance(h2, DT);
  assert.equal(cuesOf(h2, SWARM_MOMENT_CUES.tallyTick).length, before, 'a dead run makes no more sound');
  assert.equal(cuesOf(h2, SWARM_MOMENT_CUES.clearResolve).length, 0);
  swarmJuice.destroy();
});

test('seed 4242: each chain mark chimes higher than the last, and none is the old alert beep', () => {
  const h = boot();
  const marks = [10, 25, 50, 100, 200];
  for (const chain of marks) h.bus.emit('swarm:chain', { chain, best: chain, cause: 'terrain', step: 2, at: 0, wave: 3 });
  const tiers = cuesOf(h, SWARM_MOMENT_CUES.chainTier);
  assert.equal(tiers.length, marks.length, 'one cue per mark crossed');
  for (let i = 1; i < tiers.length; i++) {
    assert.ok(tiers[i].rate > tiers[i - 1].rate, `mark ${marks[i]} steps up in pitch`);
    assert.ok(tiers[i].gain >= tiers[i - 1].gain, `mark ${marks[i]} is at least as strong`);
  }
  assert.equal(cuePayloads(h).filter((p) => p.id === 'ui_alert').length, 0, 'the milestone is not the warning beep');
  assert.equal(cuesOf(h, SWARM_CHAIN_WARN_CUE).length, 0, 'and not the warning cue either');
  swarmJuice.destroy();
});

test('seed 4242: a chain of five or more that breaks shatters out loud; a flicker stays quiet', () => {
  const h = boot();
  h.bus.emit('swarm:chainBroken', { chain: 2, best: 2 });
  assert.equal(cuesOf(h, SWARM_MOMENT_CUES.chainShatter).length, 0, 'a two-kill flicker was never a chain');
  h.bus.emit('swarm:chainBroken', { chain: 6, best: 6 });
  assert.equal(cuesOf(h, SWARM_MOMENT_CUES.chainShatter).length, 1);
  assert.equal(named(h, 'swarm:chainShatter').length, 1, 'the cue rides the visual shatter');
  h.bus.emit('swarm:chainBroken', { chain: 60, best: 60 });
  const shatters = cuesOf(h, SWARM_MOMENT_CUES.chainShatter);
  assert.ok(shatters[1].gain > shatters[0].gain, 'a longer chain breaks louder');
  recipeOf(shatters[0].id);
  swarmJuice.destroy();
});

test('end to end: the real audio system voices every moment with its own recipe, none stacking', () => {
  const h = boot();
  const { ear, plays, ducks } = listen(h);
  const heard = () => plays.map((p) => p.recipeId);

  h.state.run.phase = 'wave_intro';
  h.bus.emit('run:wavePlanned', { wave: 5, plan: {} });
  for (let i = 0; i < 12; i++) advance(h, DT);
  assert.deepEqual(heard(), ['sfx_swarm_slam_thud', 'band:boss'], 'boss round: impact, then the band plays its figure');
  assert.equal(ducks.length, 0, 'the band stops itself for a boss; nothing needs to duck it');

  plays.length = 0;
  advance(h, 1); // out of the stinger window
  h.state.run.phase = 'active';
  h.bus.emit('run:waveStarted', { wave: 5 });
  kill(h, { cause: 'direct' });
  kill(h, { cause: 'direct' });
  // A champion round clears after its down cue. Let that horn finish first.
  h.bus.emit('swarm:bossDown', { wave: 5 });
  advance(h, 1);
  h.bus.emit('run:waveCleared', { wave: 5 });
  const rows = named(h, 'swarm:roundClear')[0].payload.tally.length;
  for (let i = 0; i < Math.ceil((rows + 2) * SWARM_TALLY_STAGGER_S / DT); i++) advance(h, DT);
  const ticks = plays.filter((p) => p.recipeId === 'sfx_ui_confirm');
  assert.equal(ticks.length, rows, 'every tick sounds, 0.16 s apart — the stinger gate never thins them');
  assert.deepEqual(ticks.map((t) => t.opts.rate), ticks.map((_, i) => swarmClimbRate(i)));
  assert.equal(plays.filter((p) => p.recipeId === 'band:won').length, 1, 'then the round is played out');

  plays.length = 0;
  advance(h, 1);
  h.bus.emit('swarm:chain', { chain: 25, best: 25, cause: 'terrain', step: 2, at: 0, wave: 10 });
  assert.deepEqual(heard(), ['sfx_promotion_chord'], 'the tier chord');
  advance(h, 1);
  h.bus.emit('audio:cue', { id: SWARM_CHAIN_WARN_CUE, gain: 0.45 });
  assert.deepEqual(heard(), ['sfx_promotion_chord', 'sfx_swarm_alert_tick'], 'the warning is a different sound');
  advance(h, 1);
  h.bus.emit('swarm:chainBroken', { chain: 26, best: 26 });
  assert.equal(heard()[2], 'sfx_swarm_chain_shatter');
  ear.destroy();
  swarmJuice.destroy();
});

test('the shared stinger never stacks: a boss-down stinger holds off the resolve chord that follows it', () => {
  const h = boot();
  const { ear, plays } = listen(h);
  h.bus.emit('audio:cue', { id: SWARM_MOMENT_CUES.bossDown, gain: 0.9, duck: true }); // the boss-down stinger
  advance(h, 0.2);
  h.bus.emit('audio:cue', { id: SWARM_MOMENT_CUES.clearResolve, gain: 0.55 });
  h.bus.emit('audio:cue', { id: SWARM_MOMENT_CUES.chainTier, gain: 0.5, rate: 1 });
  assert.deepEqual(plays.map((p) => p.recipeId), ['sfx_boss_down'],
    'inside the stinger window the lower stinger-class cues wait');
  advance(h, 0.6);
  h.bus.emit('audio:cue', { id: SWARM_MOMENT_CUES.clearResolve, gain: 0.55 });
  // The resolve voices its chord with an authored link grace note (sfx_stunt_link rides the
  // same cue on the stunt grid) — count the stinger-family chords, not every voice: the boss
  // stinger plus exactly one resolve, and the two held cues stayed dropped.
  assert.deepEqual(
    plays.map((p) => p.recipeId).filter((r) => r === 'sfx_boss_down' || r === 'band:won'),
    ['sfx_boss_down', 'band:won'],
    'once the swell has rung out the chord plays — and never twice');
  ear.destroy();
  swarmJuice.destroy();
});

test('moment gates: rank decides who yields, cooldowns floor repeats, ticks are never gated', () => {
  const mem = momentCueMemory();
  assert.ok(momentCueAllowed(mem, 'swarm.chainTier', 1, 5));
  momentCueRecord(mem, 'swarm.chainTier', 1, 5);
  assert.ok(!momentCueAllowed(mem, 'swarm.chainTier', 1, 5.1), 'same id inside its cooldown');
  assert.ok(!momentCueAllowed(mem, 'swarm.slamStinger', 1, 5.2), 'an equal-rank stinger waits for the ring-out');
  assert.ok(momentCueAllowed(mem, 'swarm.clearResolve', 2, 5.2), 'a higher rank always plays');
  assert.ok(momentCueAllowed(mem, 'swarm.slamStinger', 3, 5.2), 'a ducking boss stinger outranks everything swarm');
  assert.ok(momentCueAllowed(mem, 'swarm.chainTier', 1, 5.7), 'and after the window it is free again');
  assert.ok(momentCueAllowed(mem, 'swarm.chainTier', 1, 1), 'a clock that ran backwards (new run) is stale, not recent');
  assert.ok(!Object.hasOwn(MOMENT_CUE_GATES, SWARM_MOMENT_CUES.tallyTick), 'the tally tick repeats by design');
  for (let i = 0; i < 6; i++) {
    assert.ok(momentCueAllowed(mem, SWARM_MOMENT_CUES.tallyTick, 0, 9 + i * 0.16));
    momentCueRecord(mem, SWARM_MOMENT_CUES.tallyTick, 0, 9 + i * 0.16);
  }
  assert.ok(momentCueAllowed(mem, 'moment.stinger', 3, 5.2), 'the shared stinger joins the family but is never dropped by it');
});

test('end to end with the live chain: a milestone is one voice, the tier chord, not a chord plus a toast click', () => {
  const h = boot();
  swarmChain.init(h.ctx);
  const { ear, plays } = listen(h);
  for (let i = 0; i < 8; i++) kill(h, { cause: i % 2 ? 'explosive' : 'direct' });
  swarmChain.update(DT, h.state);
  assert.equal(named(h, 'toast').length, 0, 'the chain prints no card; the run plate shows it');
  const tierPlays = plays.filter((p) => p.recipeId === 'sfx_promotion_chord');
  assert.equal(tierPlays.length, 1, 'the first tier chords once');
  assert.equal(plays.filter((p) => p.recipeId === 'sfx_ui_click').length, 0, 'no click under the chord');
  assert.equal(plays.filter((p) => p.recipeId === 'sfx_ui_alert').length, 0, 'and no alert beep');
  ear.destroy();
  swarmChain.destroy();
  swarmJuice.destroy();
});

test('one stinger-class voice per Swarm moment: the hero recipe replaces the old stinger, never stacks on it', () => {
  const STINGER_CLASS = new Set(['sfx_moment_stinger', 'sfx_promotion_chord', 'band:won',
    'band:boss', 'sfx_boss_down']);
  const h = boot();
  const { ear, plays } = listen(h);
  const stingers = () => plays.filter((p) => STINGER_CLASS.has(p.recipeId)).map((p) => p.recipeId);

  // Boss intro: the slam thud plus the boss's figure only (no slam stinger on top).
  h.state.run.phase = 'wave_intro';
  h.bus.emit('run:wavePlanned', { wave: 5, plan: {} });
  for (let i = 0; i < 12; i++) advance(h, DT);
  assert.deepEqual(stingers(), ['band:boss'], 'boss intro');

  // Round clear: tally ticks then one tune from the band.
  plays.length = 0;
  advance(h, 1);
  h.state.run.phase = 'active';
  h.bus.emit('run:waveStarted', { wave: 5 });
  kill(h, { cause: 'direct' });
  // A champion round clears after its down cue. Let that horn finish first.
  h.bus.emit('swarm:bossDown', { wave: 5 });
  assert.deepEqual(stingers(), ['sfx_boss_down'], 'one boss down horn from the real event');
  advance(h, 1);
  plays.length = 0;
  h.bus.emit('run:waveCleared', { wave: 5 });
  const rows = named(h, 'swarm:roundClear')[0].payload.tally.length;
  for (let i = 0; i < Math.ceil((rows + 2) * SWARM_TALLY_STAGGER_S / DT); i++) advance(h, DT);
  assert.deepEqual(stingers(), ['band:won'], 'round clear');

  ear.destroy();
  swarmJuice.destroy();
});
