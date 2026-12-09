// tidy8: one rope throw of a hull speaks with one lead voice. The release whoosh is the player's
// verb and owns the beat; a tumble of that same body inside 0.5 s is the same motion arriving, so
// it must not stack a second whoosh. After the beat the tumble whoosh works as it always did.
//
// These cases emit on the real bus with the real table dispatch installed, so the subscription
// path is the one the game uses, not a hand call into the cue function.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  installCombatVerbCueDispatch, THROW_TUMBLE_QUIET_S,
} from '../src/audio/combatVerbCues.js';
import { createBus } from '../src/core/eventBus.js';

function makeHost({ nestedTumble = false } = {}) {
  const played = [];
  const bus = createBus();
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
  if (nestedTumble) {
    // tumbleStates subscribes to massline:throw before audio does and raises the thrown body's
    // own helm loss synchronously from that listener. Register the same shape first.
    bus.on('massline:throw', (payload) => {
      bus.emit('combat:tumbled', {
        victimId: payload.payloadId, attackerId: host.state.playerId,
        source: 'rope_throw', time: payload.time, tick: payload.tick,
      });
    });
  }
  installCombatVerbCueDispatch(host, bus);
  return { host, bus, played };
}

// The real emitters: masslineThrow.js ships the release with payloadId + time (sim seconds);
// tumbleStates.js ships the tumble with victimId/attackerId/source + time.
function throwBody(bus, payloadId, time) {
  bus.emit('massline:throw', {
    payloadId, source: 'massline', time, tick: Math.round(time * 60),
  });
}

function tumbleBody(bus, victimId, time, source = 'collision') {
  bus.emit('combat:tumbled', {
    victimId, attackerId: 1, source, time, tick: Math.round(time * 60),
  });
}

function recipes(played) {
  return played.map((row) => row.recipe);
}

test('a throw then that body\'s tumble inside the release beat gives one whoosh', () => {
  assert.equal(THROW_TUMBLE_QUIET_S, 0.5, 'the release beat is half a second');
  const { bus, played } = makeHost();
  throwBody(bus, 2, 0);
  assert.equal(played.length, 1, 'the release whoosh speaks first');
  tumbleBody(bus, 2, THROW_TUMBLE_QUIET_S - 0.1);
  assert.deepEqual(recipes(played), ['sfx_rope_throw_whoosh'], 'the tumble inside the beat is silent');
});

test('a tumble at 0.6 s still whooshes', () => {
  const { bus, played } = makeHost();
  throwBody(bus, 2, 0);
  tumbleBody(bus, 2, 0.6);
  assert.deepEqual(recipes(played), ['sfx_rope_throw_whoosh', 'sfx_tumble_whoosh']);
});

test('a tumble of a different body inside the window still whooshes', () => {
  const { bus, played } = makeHost();
  throwBody(bus, 2, 0);
  tumbleBody(bus, 3, 0.2);
  assert.deepEqual(recipes(played), ['sfx_rope_throw_whoosh', 'sfx_tumble_whoosh']);
});

test('the release beat stays one voice when the tumble is raised before the throw lands', () => {
  const { bus, played } = makeHost({ nestedTumble: true });
  // One massline:throw emit: the nested listener raises combat:tumbled first, then audio's own
  // massline:throw listener runs. The release must still be the only whoosh.
  throwBody(bus, 2, 0);
  assert.deepEqual(recipes(played), ['sfx_rope_throw_whoosh']);
});

test('a window left by the outgoing run cannot silence a new run\'s tumble', () => {
  const { bus, played } = makeHost();
  throwBody(bus, 2, 100);
  tumbleBody(bus, 2, 0.1);
  assert.deepEqual(recipes(played), ['sfx_rope_throw_whoosh', 'sfx_tumble_whoosh'],
    'the clock reset retires the outgoing window');
});
