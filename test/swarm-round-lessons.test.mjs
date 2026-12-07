// SWARM-ROUND-CARDS-1 — rounds 1 to 5 each show ONE verb card, owned by the teaching lane.
import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { readFileSync } from 'node:fs';

import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_LADDER_VERB_BY_ROUND, SWARM_TEACH_MECHANIC, SWARM_TEACHING_LADDER_ROUNDS } from '../src/data/swarmTeaching.js';
import { SWARM_COURSE_CAST, swarmCastFor, swarmRoundBudget } from '../src/data/swarmCourseCast.js';
import { buildSwarmRoundCard, swarmRoundVerbFor } from '../src/ui/swarmTeaching.js';
import { setPromptDevice } from '../src/ui/bindings.js';

function stateFor(wave) {
  return {
    playerId: 1,
    run: { kind: 'survival', ruleset: SWARM_RULESET, arenaId: FOUNDRY_ARENA_ID, wave, phase: 'active' },
    settings: { controls: { bindings: null }, gameplay: { controlScheme: 'pilot' } },
    entities: new Map(),
    player: {},
  };
}

afterEach(() => setPromptDevice('kbm'));

test('round 1 is still ten Wasps, but its cast answer is empty: no Shoot-the-Wasps card remains', () => {
  const row = SWARM_COURSE_CAST[0];
  const kinds = new Set(row.packages.map((p) => p.enemyId));
  assert.deepEqual([...kinds], ['wasp_swarmer']);
  assert.equal(row.packages.reduce((n, p) => n + (p.count || 0), 0), swarmRoundBudget(1));
  assert.equal(swarmRoundBudget(1), 10);
  assert.equal(row.answer, null, 'round one has no Shoot-the-Wasps answer card');
  assert.equal(swarmCastFor(1, FOUNDRY_ARENA_ID).answer, null);
});

test('swarmCourseTwists no longer owns the retired round-lesson emitter or rope gate', () => {
  const src = readFileSync(new URL('../src/systems/swarmCourseTwists.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /swarm:teachGate|swarm:lesson:rope|SWARM_ROUND_LESSONS|SWARM_ROPE_WINDOW_S/);
  assert.match(src, /_offerRoundFourShoveLesson/, 'the Round 4 shove lesson remains intact');
});

test('the five-round ladder table names telekinesis, lock, rope, throw, lock', () => {
  assert.equal(SWARM_TEACHING_LADDER_ROUNDS, 5);
  assert.deepEqual(Object.keys(SWARM_LADDER_VERB_BY_ROUND).map(Number), [1, 2, 3, 4, 5]);
  assert.deepEqual(Object.values(SWARM_LADDER_VERB_BY_ROUND), ['telekinesis', 'lock', 'rope', 'throw', 'lock']);
  assert.equal(swarmRoundVerbFor(0), null);
  assert.equal(swarmRoundVerbFor(6), null);
});

test('buildSwarmRoundCard returns one live card per round 1-5 with real mechanic tokens', () => {
  const expected = {
    1: SWARM_TEACH_MECHANIC.telekinesis,
    2: SWARM_TEACH_MECHANIC.lock,
    3: SWARM_TEACH_MECHANIC.rope,
    4: SWARM_TEACH_MECHANIC.throwHit,
    5: SWARM_TEACH_MECHANIC.lock,
  };
  for (let wave = 1; wave <= 5; wave++) {
    const card = buildSwarmRoundCard(stateFor(wave), wave);
    assert.ok(card, `round ${wave} builds a card`);
    assert.equal(card.id, `swarm:round:${wave}`);
    assert.equal(card.mechanic, expected[wave]);
    assert.equal(card.sticky, true);
    assert.equal(card.repeat, wave > 1);
    assert.ok(card.kicker.length > 0 && card.line.length > 0, `round ${wave} has a live device glyph and sentence`);
  }
  assert.equal(buildSwarmRoundCard(stateFor(6), 6), null);
});

test('round cards use live device phrasing on keyboard, gamepad and touch', () => {
  const state = stateFor(1);
  setPromptDevice('kbm');
  assert.equal(buildSwarmRoundCard(state, 1).line,
    'Time almost stops. RIGHT-drag a box over what you want to throw. LEFT-drag the way it goes, and let go.');
  setPromptDevice('gamepad');
  const pad = buildSwarmRoundCard(state, 1);
  assert.match(pad.line, /^Time almost stops\./);
  assert.ok(pad.kicker.includes('Telekinesis'));
  setPromptDevice('touch');
  const touch = buildSwarmRoundCard(state, 1);
  assert.match(touch.line, /Tap Telekinesis/);
});
