// fh2-feel-verbs-silent-verbs-wiring — every verb beat has exactly one voice.
// Hero beats are driven through the real heroBeat system (its production receipts:
// tether:releaseRated / combat:ploughKill / combat:throwKillHeavy / swarm:bossDown),
// audio through the real installCombatVerbCueDispatch subscriber list. A razor release
// never wallops, a boss break stays silent here (boss-kill-moment owns the fall), and no
// hero beat ever plays the kill-confirm voice beside its own.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import {
  BOSS_DOWN_DUCK_GAIN,
  BOSS_DOWN_DUCK_S,
  BOSS_DOWN_DUCK_SOURCE,
  BOSS_DOWN_GAIN,
  BOSS_DOWN_RECIPE,
  HERO_BOSS_BREAK_SILENT_REASON,
  HERO_IMPACT_GAIN,
  HERO_PRIORITY_CLASS,
  HERO_RAZOR_RELEASE_SILENT_REASON,
  HERO_THROW_IMPACT_BY_CLASS,
  HERO_WALLOP_DUCK_GAIN,
  HERO_WALLOP_DUCK_S,
  HERO_WALLOP_GAIN,
  HERO_WALLOP_RECIPE,
  WRECK_SPLIT_RECIPE,
  heroBeatVoice,
} from '../src/audio/feelVerbCues.js';
import {
  combatVerbRecipe,
  installCombatVerbCueDispatch,
  verbCueCoverage,
  verbCueDispatchIds,
} from '../src/audio/combatVerbCues.js';
import { heroBeat } from '../src/systems/heroBeat.js';

const RECIPE_IDS = new Set(RECIPES.map((recipe) => recipe && recipe.id).filter(Boolean));

function harness() {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, mass: 24, data: {} };
  const target = { id: 2, type: 'ship', alive: true, pos: { x: 100, z: 0 }, mass: 500, data: {} };
  const boss = {
    id: 3, type: 'ship', alive: true, pos: { x: 70, z: 9 }, mass: 200,
    data: { boss: { kind: 'swarm', wave: 5 } },
  };
  const state = {
    playerId: 1,
    simTime: 1,
    tick: 60,
    entities: new Map([[1, player], [2, target], [3, boss]]),
  };
  const bus = createBus();
  const played = [];
  const ducks = [];
  const host = {
    rt: {},
    state,
    nowMs: 1000,
    _wallClockMs() { return this.nowMs; },
    play(recipe, opts) { played.push({ recipe, opts }); return { recipe }; },
    _duckMusic(seconds, opts) { ducks.push({ seconds, opts }); },
    _emitPresentationCaption() {},
  };
  installCombatVerbCueDispatch(host, bus);
  heroBeat.init({ state, bus });
  return { state, bus, host, played, ducks, player, target };
}

const recipesOf = (h) => h.played.map((play) => play.recipe);

test('razor release is silent here: the graded instrument owns its voice', () => {
  const h = harness();
  const beats = [];
  h.bus.on('hero:beat', (p) => beats.push(p));
  // The production receipt carries the target's site (tetherGameplay targetX/targetZ).
  h.bus.emit('tether:releaseRated', { classification: 'razor', deliberate: true, targetId: 2, sourceId: 1, targetX: 100, targetZ: 0 });
  assert.deepEqual(h.played, [], 'no hero-beat snap doubles the instrument release');
  assert.deepEqual(h.ducks, [], 'a silent razor beat ducks nothing');
  assert.equal(beats.length, 1, 'the beat still fires for the visual stop');
  assert.equal(beats[0].cause, 'razorRelease');
  assert.deepEqual(beats[0].pos, { x: 100, z: 0 });
  assert.equal(heroBeatVoice({ cause: 'razorRelease', pos: { x: 0, z: 0 }, massClass: 'heavy' }).silentReason,
    HERO_RAZOR_RELEASE_SILENT_REASON);
  assert.match(HERO_RAZOR_RELEASE_SILENT_REASON, /masslineInstrument release/);
  heroBeat.destroy();
});

test('throw kill heavy and plough kill wallop with their impact, ducking the music 4 dB for 250 ms', () => {
  const h = harness();
  h.state.simTime = 2;
  h.bus.emit('combat:throwKillHeavy', { pos: { x: 70, z: 9 }, impactNormal: { x: 0, z: 1 }, mass: 200 });
  assert.deepEqual(recipesOf(h), [HERO_WALLOP_RECIPE, HERO_THROW_IMPACT_BY_CLASS.heavy]);
  assert.equal(h.played[0].opts.gain, HERO_WALLOP_GAIN);
  assert.equal(h.played[1].opts.gain, HERO_IMPACT_GAIN);
  assert.equal(h.played[0].opts.priorityClass, HERO_PRIORITY_CLASS);
  assert.deepEqual(h.ducks, [{ seconds: HERO_WALLOP_DUCK_S, opts: { source: 'heroWallop', gain: HERO_WALLOP_DUCK_GAIN } }]);

  h.played.length = 0;
  h.ducks.length = 0;
  h.state.simTime = 4;
  h.bus.emit('combat:ploughKill', { pos: { x: 50, z: 5 }, impactNormal: { x: 1, z: 0 }, mass: 120 });
  assert.deepEqual(recipesOf(h), [HERO_WALLOP_RECIPE, HERO_THROW_IMPACT_BY_CLASS.heavy],
    'a plough kill always lands the heavy impact under the wallop');
  assert.equal(h.ducks.length, 1, 'one duck request per wallop beat');
  heroBeat.destroy();
});

test('the hero beat stays silent for a boss break; the boss fall speaks once on swarm:bossDown', () => {
  const h = harness();
  h.state.simTime = 4;
  h.bus.emit('swarm:bossDown', { name: 'THE ANVIL', wave: 5 });
  // heroBeat answers swarm:bossDown with a bossBreak hero:beat — silent in the hero
  // voice table — and this module's own swarm:bossDown row plays the fall once.
  assert.deepEqual(recipesOf(h), [BOSS_DOWN_RECIPE],
    'one horn on the bossDown event, none on the bossBreak beat beside it');
  assert.equal(h.played[0].opts.gain, BOSS_DOWN_GAIN);
  assert.deepEqual(h.ducks, [{ seconds: BOSS_DOWN_DUCK_S, opts: { source: BOSS_DOWN_DUCK_SOURCE, gain: BOSS_DOWN_DUCK_GAIN } }]);
  assert.equal(heroBeatVoice({ cause: 'bossBreak', pos: { x: 0, z: 0 }, massClass: 'heavy' }).silentReason,
    HERO_BOSS_BREAK_SILENT_REASON);
  assert.match(HERO_BOSS_BREAK_SILENT_REASON, /boss-kill-moment.*sfx_boss_down/);

  h.state.simTime = 8;
  h.bus.emit('tether:releaseRated', { classification: 'razor', targetId: 2, sourceId: 1, targetX: 100, targetZ: 0 });
  h.state.simTime = 10;
  h.bus.emit('combat:ploughKill', { pos: { x: 1, z: 1 }, impactNormal: { x: 1, z: 0 }, mass: 90 });
  const killVoices = recipesOf(h).filter((recipe) => recipe.includes('killConfirmed') || recipe.includes('KillConfirmed'));
  assert.deepEqual(killVoices, [], 'nothing double-fires with sfx.killConfirmed on a hero beat');
  heroBeat.destroy();
});

test('throw impact grades by the beat massClass', () => {
  const beat = (massClass) => ({ cause: 'throwKillHeavy', pos: { x: 3, z: 4 }, impactNormal: { x: 0, z: 1 }, massClass });
  assert.equal(heroBeatVoice(beat('light')).layers[1].recipe, 'sfx_throw_impact_light');
  assert.equal(heroBeatVoice(beat('medium')).layers[1].recipe, 'sfx_throw_impact_medium');
  assert.equal(heroBeatVoice(beat('heavy')).layers[1].recipe, 'sfx_throw_impact_heavy');
  assert.equal(heroBeatVoice(null), null);
  assert.equal(heroBeatVoice({ cause: 'somethingElse' }), null, 'an unknown cause plays nothing');
});

test('the rope throw whooshes once and pile-up tumbles cap at three whooshes per 200 ms', () => {
  const h = harness();
  h.bus.emit('massline:throw', { payloadId: 42, time: 6 });
  assert.deepEqual(recipesOf(h), ['sfx_rope_throw_whoosh']);
  const at = [40, 170, 300].map((payloadSpeed, i) => {
    h.played.length = 0;
    h.bus.emit('massline:throw', { payloadId: 43 + i, payloadSpeed, time: 7 + i });
    return h.played[0].opts;
  });
  assert.ok(at[0].gain < at[1].gain && at[1].gain < at[2].gain, 'a faster throw is louder');
  assert.ok(at[0].rate > at[1].rate && at[1].rate > at[2].rate, 'and longer and heavier');

  h.played.length = 0;
  for (let i = 0; i < 5; i++) {
    h.bus.emit('combat:tumbled', {
      victimId: 2, attackerId: 1, source: 'shove', time: 20 + i,
    });
  }
  assert.deepEqual(recipesOf(h), ['sfx_tumble_whoosh', 'sfx_tumble_whoosh', 'sfx_tumble_whoosh'],
    'at most three tumble whooshes inside the window');
  heroBeat.destroy();
});

test('the pull out of a jump groans from the side its bearing gives', () => {
  const h = harness();
  const me = h.state.entities.get(h.state.playerId).pos;
  h.bus.emit('jump:interdictionWarning', { bearing: Math.PI, pull: 0.5 });
  assert.deepEqual(recipesOf(h), ['sfx_interdiction_groan']);
  assert.ok(h.played[0].opts.position.x < me.x - 200);
  assert.ok(Math.abs(h.played[0].opts.position.z - me.z) < 1e-6);
  heroBeat.destroy();
});

test('a wreck split plays exactly one layer through the one subscriber list', () => {
  const h = harness();
  h.bus.emit('wreck:split', { pos: { x: 80, z: -40 }, massClass: 'medium', pieces: 2 });
  assert.deepEqual(recipesOf(h), [WRECK_SPLIT_RECIPE]);
  assert.equal(combatVerbRecipe('wreck:split'), WRECK_SPLIT_RECIPE, 'the table names the same voice');
  heroBeat.destroy();
});

test('every silent verb names its voice or its reason, dispatched exactly once', () => {
  const coverage = new Map(verbCueCoverage().map((row) => [row.id, row]));
  const dispatch = verbCueDispatchIds();

  assert.equal(coverage.get('hero:beat').dispatcher, 'owner');
  assert.equal(coverage.get('hero:beat').owner, 'feelVerbCues');
  assert.equal(coverage.get('wreck:split').dispatcher, 'owner');
  assert.equal(coverage.get('wreck:split').owner, 'feelVerbCues');

  for (const id of ['swarm:roundClear', 'swarm:bossIntro', 'run:waveStarted']) {
    assert.equal(coverage.get(id).recipe, 'SILENT', `${id} names its silence`);
    assert.ok(coverage.get(id).owner, `${id} gives its reason`);
  }
  assert.match(coverage.get('swarm:roundClear').owner, /sfx_round_clear/);
  assert.match(coverage.get('swarm:bossIntro').owner, /sfx_champion_arrive/);

  assert.equal(combatVerbRecipe('player:death'), 'sfx_death_sting');
  assert.equal(coverage.get('player:death').owner, 'audioSystem._onPlayerDeath');
  assert.equal(combatVerbRecipe('entity:killed'), 'sfx.killConfirmed');
  assert.equal(coverage.get('entity:killed').owner, 'audioSystem._onKilled');

  for (const id of ['hero:beat', 'wreck:split', 'swarm:roundClear', 'swarm:bossIntro', 'player:death', 'entity:killed']) {
    assert.ok(!dispatch.includes(id), `${id} is never table-dispatched a second time`);
  }
});

test('every named recipe exists in the catalog', () => {
  for (const recipe of [
    HERO_WALLOP_RECIPE, ...Object.values(HERO_THROW_IMPACT_BY_CLASS),
    WRECK_SPLIT_RECIPE, 'sfx_rope_throw_whoosh', 'sfx_tumble_whoosh',
    'sfx_round_clear', 'sfx_champion_arrive', 'sfx_death_sting', 'sfx_boss_down', 'sfx.killConfirmed',
  ]) {
    assert.ok(RECIPE_IDS.has(recipe), `${recipe} must exist`);
  }
});
