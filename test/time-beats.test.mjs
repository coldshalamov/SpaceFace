import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import {
  applyRemoteTimeEffectsSnapshot, createTimeEffects, easedPacingScale, expireTimeEffectHolds,
  isTimedPacing, nextTimeEffectDeadline, readLocalTimeEffectsSnapshot, readTimeEaseMs,
} from '../src/core/timeEffects.js';
import { TELEKINESIS_SCALE, TELEKINESIS_TIME_SOURCE } from '../src/data/telekinesis.js';
import { HERO_TIME_BEAT_SOURCE, registerTimeBeats } from '../src/render/timeBeats.js';
import { HERO_BEAT_EVENT, heroBeat } from '../src/systems/heroBeat.js';
import {
  combatCueRidesLeadClock, createRequiredCombatOutcomeConsumer, createRequiredCombatOutcomeProducer,
  isRequiredCombatOutcome,
} from '../src/runtime/requiredCombatOutcomes.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';

function rig(t, video = {}) {
  const state = { settings: { video } };
  const bus = createBus();
  const simBus = createBus();
  const source = Object.create(heroBeat);
  const simState = { simTime: 1, playerId: 1, tick: 60 };
  source.init({ state: simState, bus: simBus });
  const effects = createTimeEffects(state);
  const unregister = registerTimeBeats({ state, bus, timeEffects: effects });
  t.after(unregister);
  t.after(() => source.destroy());
  const seen = [];
  const picture = createRequiredCombatOutcomeProducer();
  picture.reset(1);
  const view = createRequiredCombatOutcomeConsumer({
    ridesLeadClock: ({ kind, payload }) => combatCueRidesLeadClock(kind, payload, simState.playerId),
    dispatch({ kind, payload }) {
      seen.push(payload);
      bus.emit(kind, payload);
    },
  });
  simBus.on(HERO_BEAT_EVENT, (payload) => {
    const event = projectBridgeEvent(HERO_BEAT_EVENT, payload);
    assert.equal(event.dropped, false);
    assert.equal(isRequiredCombatOutcome(HERO_BEAT_EVENT, event.flat, simState.playerId), true);
    assert.equal(picture.capture({ kind: HERO_BEAT_EVENT, payload: event.flat, tick: simState.tick }), true);
  });
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  return {
    state,
    effects,
    seen,
    release() { simBus.emit('tether:releaseRated', { classification: 'razor', tonnageU: 200 }); },
    draw(tick = simState.tick) {
      const coverage = { epoch: 1, coverageTick: 60, gameplayCommit: 1, outcomeSequence: 1 };
      picture.seal(coverage);
      view.accept(picture.pending());
      view.cover({ ...coverage, presentedTick: tick, leadTick: tick });
    },
    at(elapsed) { now = 1000 + elapsed; return easedPacingScale(state, now); },
  };
}

test('a rated razor release requests one hero stop and pacing returns by 60 ms', (t) => {
  const h = rig(t);
  h.release();
  h.release();
  h.draw(59);
  assert.deepEqual(h.effects.describeRequests(), {});
  h.draw();
  assert.deepEqual(h.seen.map((beat) => beat.cause), ['razorRelease']);
  assert.deepEqual(h.effects.describeRequests(), {
    [HERO_TIME_BEAT_SOURCE]: { scale: 0.001, releaseEaseMs: 15, holdUntilMs: 1045 },
  });
  assert.equal(h.at(44), 0.001);
  // This frame missed the 45 ms deadline, but the release still ends on time.
  assert.ok(h.at(55) > 0.001 && h.at(55) < 1);
  assert.equal(isTimedPacing(h.state), true, 'the chase shares the ease-out');
  assert.deepEqual(h.effects.describeRequests(), {});
  assert.equal(h.at(60), 1);
  assert.equal(isTimedPacing(h.state), false);
});

test('the hero stop takes the lower scale and releases back to worker-owned telekinesis', (t) => {
  const h = rig(t);
  const simState = {};
  createTimeEffects(simState).set(TELEKINESIS_TIME_SOURCE, { scale: TELEKINESIS_SCALE });
  applyRemoteTimeEffectsSnapshot(h.state, 'worker', readLocalTimeEffectsSnapshot(simState));
  assert.equal(h.at(0), TELEKINESIS_SCALE);
  h.release();
  h.draw();
  applyRemoteTimeEffectsSnapshot(simState, 'presentation', readLocalTimeEffectsSnapshot(h.state));
  assert.equal(simState.timeScale, 0.001);
  assert.equal(nextTimeEffectDeadline(simState), 1045);
  // The worker clock can release independently before presentation samples again.
  const releases = [];
  expireTimeEffectHolds(simState, 1050, (deadline) => releases.push([deadline, readTimeEaseMs(simState)]));
  assert.deepEqual(releases, [[1045, 15]]);
  assert.equal(simState.timeScale, TELEKINESIS_SCALE);
  assert.equal(h.at(60), TELEKINESIS_SCALE);
  applyRemoteTimeEffectsSnapshot(simState, 'presentation', readLocalTimeEffectsSnapshot(h.state));
  assert.equal(simState.timeScale, TELEKINESIS_SCALE);
});

test('motion reduction and non-full arcade effects skip the hero stop', (t) => {
  for (const video of [{ motionReduce: true }, { arcadeEffects: 'reduced' }, { arcadeEffects: 'off' }]) {
    const h = rig(t, video);
    h.release();
    h.draw();
    assert.equal(h.seen.length, 1);
    assert.deepEqual(h.effects.describeRequests(), {});
    assert.equal(h.at(60), 1);
  }
});
