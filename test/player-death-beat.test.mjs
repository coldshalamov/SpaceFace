// fh2-feel-verbs-death-beat: your death is a vanquish, not a cut. The live producer is
// combat.kill's player branch, which emits player:death ({...buildDefeatReceipt,
// recoverable, victimVel}) and never entity:killed for the player; the damage fallback
// still names a player kill entity:killed. timeBeats answers the player's own death
// with one source: scale 0.3 held 400 ms wall, easing back over 100 ms (500 ms total).
// Run Over still opens on sim seconds (RESULTS_DEATH_DELAY_S) — presentation only here.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import {
  applyRemoteTimeEffectsSnapshot, createTimeEffects,
  readLocalTimeEffectsSnapshot, readTimeEffectScale,
} from '../src/core/timeEffects.js';
import { workerRateAt } from './helpers/workerRateAt.mjs';
import { TELEKINESIS_SCALE, TELEKINESIS_TIME_SOURCE } from '../src/data/telekinesis.js';
import { DEATH_TIME_BEAT_SOURCE, registerTimeBeats } from '../src/render/timeBeats.js';

function rig(t, video = {}) {
  const state = { settings: { video }, playerId: 1 };
  const bus = createBus();
  const effects = createTimeEffects(state);
  const offBeats = registerTimeBeats({ state, bus, timeEffects: effects });
  let disposed = false;
  const unregister = () => {
    if (disposed) return;
    disposed = true;
    offBeats();
  };
  t.after(unregister);
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  return {
    state,
    bus,
    effects,
    unregister,
    at(elapsed) { now = 1000 + elapsed; return workerRateAt(state, now); },
    setNow(ms) { now = ms; },
    // The payload combat.js really sends (systems/combat.js beginPlayerDefeat).
    playerDeath() {
      bus.emit('player:death', {
        schemaVersion: 1, tick: 60, simTime: 1, killerId: 7,
        pos: { x: 3, z: -2 }, recoverable: true, victimVel: { x: 4, z: -1 },
      });
    },
  };
}

test('the player death requests one 0.3 beat that expires at 500 ms on the wall clock', (t) => {
  const h = rig(t);

  // An NPC kill is not your vanquish: no request.
  h.bus.emit('entity:killed', { id: 2, killerId: 1, type: 'ship', pos: { x: 0, z: 0 } });
  assert.deepEqual(h.effects.describeRequests(), {}, 'NPC kills never ask for the death beat');

  h.playerDeath();
  h.playerDeath();
  assert.deepEqual(h.effects.describeRequests(), {
    [DEATH_TIME_BEAT_SOURCE]: { scale: 0.3, releaseEaseMs: 100, holdUntilMs: 1400 },
  }, 'one death source, asked once — a second death receipt never stacks a second beat');
  assert.equal(h.at(0), 0.3);
  assert.equal(h.at(399), 0.3, 'held at the dip for 400 ms wall');
  const easing = h.at(450);
  assert.ok(easing > 0.3 && easing < 1, `easing back over the next 100 ms (saw ${easing})`);
  assert.equal(h.at(500), 1, 'fully back 500 ms after the hit');
  assert.deepEqual(h.effects.describeRequests(), {}, 'the beat released itself');

  // The damage fallback names the same player kill entity:killed: that door asks too.
  h.setNow(2000);
  h.bus.emit('entity:killed', { id: 1, killerId: 7, type: 'ship', pos: { x: 3, z: -2 } });
  assert.deepEqual(h.effects.describeRequests(), {
    [DEATH_TIME_BEAT_SOURCE]: { scale: 0.3, releaseEaseMs: 100, holdUntilMs: 2400 },
  }, "the player's own entity:killed asks for the same one beat");

  // Unregistering drops the held beat and unsubscribes both doors.
  h.unregister();
  assert.deepEqual(h.effects.describeRequests(), {}, 'dispose clears the death beat');
  h.setNow(3000);
  h.playerDeath();
  assert.deepEqual(h.effects.describeRequests(), {}, 'no beat after dispose');
});

test('death never stacks deeper than telekinesis: the lowest scale wins and telekinesis survives', (t) => {
  const h = rig(t);
  // Telekinesis is worker-owned; its snapshot crosses to presentation like the live game.
  const simState = {};
  createTimeEffects(simState).set(TELEKINESIS_TIME_SOURCE, { scale: TELEKINESIS_SCALE });
  applyRemoteTimeEffectsSnapshot(h.state, 'worker', readLocalTimeEffectsSnapshot(simState));
  assert.equal(h.at(0), TELEKINESIS_SCALE);

  h.playerDeath();
  assert.equal(readTimeEffectScale(h.state, DEATH_TIME_BEAT_SOURCE), 0.3,
    'the death beat is held at its own 0.3');
  assert.equal(h.at(10), TELEKINESIS_SCALE,
    'min composition: 0.03 telekinesis still wins — never 0.3 x 0.03');
  assert.equal(h.at(500), TELEKINESIS_SCALE,
    'after 500 ms the death beat is gone and telekinesis still holds the clock');
  assert.equal(readTimeEffectScale(h.state, DEATH_TIME_BEAT_SOURCE), 1);
});

test('motion reduction and non-full arcade effects request no death beat', (t) => {
  for (const video of [{ motionReduce: true }, { arcadeEffects: 'reduced' }, { arcadeEffects: 'off' }]) {
    const h = rig(t, video);
    h.playerDeath();
    h.bus.emit('entity:killed', { id: 1, killerId: 7, type: 'ship', pos: { x: 3, z: -2 } });
    assert.deepEqual(h.effects.describeRequests(), {},
      `reduced effects (${JSON.stringify(video)}) keep the death a plain stop`);
    assert.equal(h.at(500), 1);
  }
});
