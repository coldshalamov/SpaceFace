// fh2-mix-self-hit-layer-read — tell shield, armor and hull hits apart by ear.
//
// When damage lands on your ship only the dominant layer's recipe speaks (layer truth over a
// louder hit/material), repeat hits inside the admission gap stay silent in ANY layer, your
// engine/weapon loops bow briefly, and a shield break uses its collapse voice alone.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { audio } from '../src/audio/audioSystem.js';
import {
  admitSelfHitVoice,
  damageLayer,
  LAYER_GAP_MS,
  layerRecipeId,
} from '../src/audio/hitVoice.js';
import {
  priorityDuckEnvelopeForCue,
  selfHitPriorityCue,
} from '../src/audio/cuePriorityBus.js';

function makeHarness() {
  const state = createGameState(4242);
  state.mode = 'flight';
  const bus = createBus();
  const player = {
    id: state.playerId, type: 'ship', alive: true, team: 0, mass: 16,
    hull: 160, hullMax: 200, shield: 30, shieldMax: 40, armorHp: 40, armorMax: 40,
    radius: 6, pos: { x: 0, z: 0 }, rot: 0,
  };
  state.entities.set(player.id, player);
  audio.init({ state, bus, helpers: {} });
  const played = [];
  const originalPlay = audio.play;
  const oldClock = audio._wallClockMs;
  let now = 1000;
  audio._wallClockMs = () => now;
  audio.play = (recipeId, opts) => { played.push({ recipeId, opts }); return { id: recipeId }; };
  const cleanup = () => {
    audio.play = originalPlay;
    audio._wallClockMs = oldClock;
    audio.state = null;
    audio.rt = null;
    audio.bus = null;
  };
  const expireSelfGate = () => { now += LAYER_GAP_MS + 1; };
  return { state, bus, player, played, cleanup, expireSelfGate };
}

const selfHit = (player, over) => ({
  targetId: player.id, isPlayer: true, amount: 5, attackerId: 999,
  pos: { x: 4, z: 0 }, ...over,
});

test('dominant layer is the truth, even over a louder packet', () => {
  assert.equal(damageLayer({ dominantLayer: 'hull', hullDamage: 50, shieldDamage: 2 }), 'hull');
  assert.equal(damageLayer({ dominantLayer: 'armor', armorDamage: 9, shieldDamage: 3 }), 'armor');
  assert.equal(damageLayer({ dominantLayer: 'shield', shieldDamage: 4 }), 'shield');
  assert.equal(damageLayer({ brokeShield: true, dominantLayer: 'hull', hullDamage: 10 }), null);
  assert.equal(damageLayer({ shieldBroke: true, shieldDamage: 4 }), null);
  // No dominant layer on the receipt: the old fallbacks still answer.
  assert.equal(damageLayer({ shieldAbsorbed: true, shieldDamage: 4 }), 'shield');
  assert.equal(damageLayer({ hullHit: true }), 'hull');
});

test('self-hit admission is per target across layers, not per layer', () => {
  const book = Object.create(null);
  assert.equal(admitSelfHitVoice(book, 7, 1000), true);
  assert.equal(admitSelfHitVoice(book, 7, 1000 + LAYER_GAP_MS - 1), false, 'any layer inside the gap is silent');
  assert.equal(admitSelfHitVoice(book, 8, 1000), true, 'another ship is unaffected');
  assert.equal(admitSelfHitVoice(book, 7, 1000 + LAYER_GAP_MS), true, 'the gap expiring admits again');
});

test('the self-hit priority cue ducks engine and weapon loops only', () => {
  const envelope = priorityDuckEnvelopeForCue(selfHitPriorityCue('hull'), 1000);
  assert.ok(envelope, 'cue clears the existing priority threshold');
  assert.deepEqual([...envelope.targets].sort(), ['engineLoop', 'weaponLoop']);
  assert.ok(envelope.duckGain < 1 && envelope.duckGain > 0);
  assert.equal(selfHitPriorityCue('bogus'), null);
  assert.equal(priorityDuckEnvelopeForCue(selfHitPriorityCue('bogus'), 1000), null);
});

test('live combat:damage on the player plays only the dominant layer recipe, then ducks', () => {
  const h = makeHarness();
  try {
    h.bus.emit('combat:damage', selfHit(h.player, {
      dominantLayer: 'hull', hullDamage: 50, shieldDamage: 2, shieldAbsorbed: true, amount: 52,
    }));
    assert.deepEqual(h.played.map((p) => p.recipeId), [layerRecipeId('hull')],
      'one voice: the dominant hull recipe, never the shield tick riding the same packet');

    const now = audio._wallClockMs();
    const mix = audio.rt._priorityBus.mixSnapshot(now);
    assert.ok(mix.weaponLoop < 1, 'weapon loop bows under the hit');
    assert.ok(mix.engineLoop < 1, 'engine loop bows under the hit');
    assert.equal(mix.music, 1, 'music is untouched');
    assert.equal(mix.criticalCue, 1, 'critical voices are untouched');

    // A repeat hit in a different layer inside the gap stays silent — and does not re-duck.
    h.bus.emit('combat:damage', selfHit(h.player, {
      dominantLayer: 'shield', shieldDamage: 6, shieldAbsorbed: true, amount: 6,
    }));
    assert.equal(h.played.length, 1, 'repeat inside the admission gap is silent');

    // Past the gap the next layer earns its own distinct voice.
    h.expireSelfGate();
    h.bus.emit('combat:damage', selfHit(h.player, {
      dominantLayer: 'armor', armorDamage: 7, shieldDamage: 1, amount: 8,
    }));
    assert.equal(h.played.length, 2);
    assert.equal(h.played[1].recipeId, layerRecipeId('armor'));
  } finally { h.cleanup(); }
});

test('a shield break speaks its collapse voice alone — no tick masks it', () => {
  const h = makeHarness();
  try {
    h.bus.emit('combat:damage', selfHit(h.player, {
      dominantLayer: 'hull', hullDamage: 20, shieldDamage: 8, brokeShield: true, amount: 28,
    }));
    assert.equal(h.played.length, 0, 'a break packet never answers with a layer tick');

    h.bus.emit('shieldDown', { combatantId: h.player.id, pos: { x: 0, z: 0 } });
    const collapse = h.played.map((p) => p.recipeId);
    assert.ok(collapse.includes('sfx.shieldBreak'), `collapse voice plays — got ${collapse.join(', ')}`);
    assert.ok(!collapse.includes(layerRecipeId('shield')), 'no shield tick stacked on the collapse');
    assert.ok(!collapse.includes(layerRecipeId('hull')), 'no hull tick stacked on the collapse');

    const before = h.played.length;
    h.bus.emit('combat:damage', selfHit(h.player, {
      dominantLayer: 'hull', hullDamage: 12, amount: 12,
    }));
    assert.equal(h.played.length, before, 'a tick right after the collapse stays silent under it');
  } finally { h.cleanup(); }
});
