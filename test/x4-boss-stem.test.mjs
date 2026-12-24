import test from 'node:test';
import assert from 'node:assert/strict';

import { audio, isBossBody } from '../src/audio/audioSystem.js';
import { CUE_VARIANTS, VARIANT_CUE_IDS, hasCueVariants, nextCueVariant } from '../src/audio/cueVariants.js';

test('X4 P0: the boss latch reads the canonical boss marks', () => {
  assert.equal(isBossBody({ data: { boss: { kind: 'swarm' } } }), true);
  assert.equal(isBossBody({ data: { boss: { kind: 'sector' } } }), true);
  assert.equal(isBossBody({ data: { encounterBoss: 'x' } }), true);
  // The old private marks no longer make a boss: the hull carries the one record or it is not one.
  assert.equal(isBossBody({ data: { bossDressing: 'arena' } }), false);
  assert.equal(isBossBody({ data: { missionTag: 'capital_boss' } }), false);
  assert.equal(isBossBody({ data: { lootTableId: 'enemy_lancer' } }), false);
  assert.equal(isBossBody({ data: null }), false);
  assert.equal(isBossBody(null), false);
  // The mid-session clear + save seed are both wired to a fresh Set, never a stale one.
  const prev = audio.rt;
  const prevState = audio.state;
  audio.rt = { _bossIds: new Set([7]), _bossActive: true };
  audio.state = { entities: { values: () => [{ id: 3, data: { boss: { kind: 'swarm' } } }, { id: 4, data: {} }][Symbol.iterator]() } };
  try {
    assert.equal(audio._seedBossLatchFromState(), 1);
    assert.equal(audio.rt._bossActive, true);
    assert.equal(audio._replaceSession('game:new'), true);
    assert.equal(audio.rt._bossIds.size, 0);
    assert.equal(audio.rt._bossActive, false);
  } finally {
    audio.rt = prev;
    audio.state = prevState;
  }
});

test('X4 #4: heard cues shuffle three takes without repetition; unlisted emitters keep their body', () => {
  assert.equal(CUE_VARIANTS.length, 3);
  assert.ok(VARIANT_CUE_IDS.includes('combat.action.reject'));
  assert.ok(VARIANT_CUE_IDS.includes('sfx_ui_click'));
  assert.equal(hasCueVariants('ship:rcsPulse'), false, 'an emitter is not a cue body');
  const bag = {};
  let seed = 4242;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const takes = Array.from({ length: 9 }, () => nextCueVariant(bag, 'combat.action.reject', random));
  for (let bagStart = 0; bagStart < 9; bagStart += 3) {
    assert.deepEqual(new Set(takes.slice(bagStart, bagStart + 3).map((t) => t.index)).size, 3,
      'each shuffled container pass plays every take once');
  }
  for (let i = 1; i < takes.length; i++) {
    assert.notEqual(takes[i].index, takes[i - 1].index, 'the same take never repeats back-to-back');
  }
  assert.deepEqual([...new Set(CUE_VARIANTS.map((v) => v.rate))].length, 3,
    'the takes carry per-play pitch variation');
  assert.deepEqual([...new Set(CUE_VARIANTS.map((v) => v.gain))].length, 3,
    'the takes carry per-play volume variation');
  assert.equal(nextCueVariant(bag, 'ship:rcsPulse', random), null);
  assert.equal(nextCueVariant(null, 'sfx_ui_click', random), null);
});
