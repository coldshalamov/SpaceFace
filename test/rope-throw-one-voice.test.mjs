// tidy8: one rope throw of a hull speaks with one lead voice. The release whoosh is the player's
// verb and owns the beat; a tumble of that same body inside 0.5 s is the same motion arriving, so
// it must not stack a second whoosh. After the beat the tumble whoosh works as it always did.
import assert from 'node:assert/strict';
import test from 'node:test';

import { playAuthoredVerbCue, THROW_TUMBLE_QUIET_S } from '../src/audio/combatVerbCues.js';

function makeHost() {
  const played = [];
  const host = {
    rt: {},
    state: {
      playerId: 1,
      simTime: 0,
      entities: new Map([
        [1, { id: 1, pos: { x: 0, z: 0 } }],
        [2, { id: 2, pos: { x: 20, z: 0 } }],
        [3, { id: 3, pos: { x: 30, z: 0 } }],
      ]),
    },
    play(recipe, opts) { played.push({ recipe, opts }); return { recipe }; },
  };
  return { host, played };
}

// The real emitters: masslineThrow.js ships the release with payloadId + time (sim seconds);
// tumbleStates.js ships the tumble with victimId/attackerId/source + time.
function throwBody(host, payloadId, time) {
  return playAuthoredVerbCue(host, 'massline:throw', {
    payloadId, source: 'massline', time, tick: Math.round(time * 60),
  });
}

function tumbleBody(host, victimId, time, source = 'collision') {
  return playAuthoredVerbCue(host, 'combat:tumbled', {
    victimId, attackerId: 1, source, time, tick: Math.round(time * 60),
  });
}

test('a throw then that body\'s tumble inside the release beat gives one whoosh', () => {
  assert.equal(THROW_TUMBLE_QUIET_S, 0.5, 'the release beat is half a second');
  const { host, played } = makeHost();
  throwBody(host, 2, 0);
  const inBeat = THROW_TUMBLE_QUIET_S - 0.1;
  assert.equal(tumbleBody(host, 2, inBeat), null, 'the tumble inside the window is silent');
  assert.deepEqual(played.map((row) => row.recipe), ['sfx_rope_throw_whoosh']);
});

test('a tumble at 0.6 s still whooshes', () => {
  const { host, played } = makeHost();
  throwBody(host, 2, 0);
  assert.ok(tumbleBody(host, 2, 0.6));
  assert.deepEqual(played.map((row) => row.recipe), ['sfx_rope_throw_whoosh', 'sfx_tumble_whoosh']);
});

test('a tumble of a different body inside the window still whooshes', () => {
  const { host, played } = makeHost();
  throwBody(host, 2, 0);
  assert.ok(tumbleBody(host, 3, 0.2));
  assert.deepEqual(played.map((row) => row.recipe), ['sfx_rope_throw_whoosh', 'sfx_tumble_whoosh']);
});

test('the release beat stays one voice when the nested tumble lands before the throw', () => {
  const { host, played } = makeHost();
  // tumbleStates begins the thrown body's tumble synchronously from its own massline:throw
  // listener; a bus that dispatches that listener before audio's delivers combat:tumbled first.
  assert.equal(tumbleBody(host, 2, 0, 'rope_throw'), null, 'the release owns its own helm loss');
  throwBody(host, 2, 0);
  assert.deepEqual(played.map((row) => row.recipe), ['sfx_rope_throw_whoosh']);
});

test('a window left by the outgoing run cannot silence a new run\'s tumble', () => {
  const { host, played } = makeHost();
  throwBody(host, 2, 100);
  assert.ok(tumbleBody(host, 2, 0.1), 'the clock reset retires the outgoing window');
  assert.deepEqual(played.map((row) => row.recipe), ['sfx_rope_throw_whoosh', 'sfx_tumble_whoosh']);
});
