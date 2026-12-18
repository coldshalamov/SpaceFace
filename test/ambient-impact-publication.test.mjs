import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSimTestHost } from '../src/testing/simTestHost.js';

// TX11: ambient physics impacts crossing to main are capped at the strongest
// four per 100 ms sim window, but reservoir replacement may only touch
// records that are still pending. Once drainEvents has published a record in
// a reply, a stronger same-window contact on a later directive must be
// accounted as a drop -- never as a replacement that mutates the delivered
// reply object. Player-involved / player-caused / player-causal impacts sit
// entirely outside the ambient budget and are never suppressed by it.

// Deep snapshot that keeps undefined-valued keys (the bridge stamps m/es/s
// even when a value is absent), so a later deepEqual compares the delivered
// reply to its original content exactly.
function snapshotValue(value) {
  if (Array.isArray(value)) return value.map(snapshotValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, row]) => [key, snapshotValue(row)]));
  }
  return value;
}

test('delivered ambient impacts stay immutable; pending impacts replace in place; player impacts bypass the ambient budget', async () => {
  const host = await createSimTestHost({ seed: 47, boot: null, initExtra: {
    // bridgeAll is the production init shape (buildSimInitPayload): without
    // it physics:impact is not captured onto the reply FIFO at all.
    bridgeAll: true,
    scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')),
  } });
  try {
    const state = host.state;
    const playerId = state.playerId;
    assert.ok(playerId != null, 'the test host exposes a player id for the causal carve-out');
    // Drain whatever init queued so every phase below sees only its own burst.
    await host.send(0);

    let nextId = 991000;
    const emitImpact = ({ marker, dp, aId, playerInvolved = false, playerCaused = false, causalActorId = null }) => {
      const id = ++nextId;
      // The live producer's pooled receipt shape (core/physics.js
      // _impactPayload), with fictional non-entity ids for ambient contacts.
      host.bus.emit('physics:impact', {
        consequenceKernelVersion: 1,
        backend: 'custom',
        tick: state.tick | 0,
        aId: aId ?? id,
        bId: id + 500000,
        pairKey: marker,
        dp,
        trauma: 0,
        impulse: dp,
        playerInvolved,
        playerCaused,
        playerDeltaV: 0,
        causalActorId,
        pos: { x: id, z: 0 },
        normal: { x: 1, z: 0 },
        preSolveClosingSpeed: 1,
      });
    };
    const impactsOf = (reply) => (reply.events || []).filter((event) => event.t === 'physics:impact');
    const keysOf = (reply) => impactsOf(reply).map((event) => [event.p.pairKey, event.p.dp]);
    const counters = () => ({
      dropped: host.host.ambientImpactBridgeDropped || 0,
      replaced: host.host.ambientImpactBridgeReplaced || 0,
    });

    // Phase 1 -- a full ambient window is delivered, then a stronger contact
    // arrives in the SAME window on a later directive. The delivered reply
    // must not change; the stronger contact is a counted drop (no pending
    // victim exists), not a fake replacement.
    state.simTime = 4.02; // window floor(4.02 * 10) = 40
    emitImpact({ marker: 'tx11:a1', dp: 10 });
    emitImpact({ marker: 'tx11:a2', dp: 20 });
    emitImpact({ marker: 'tx11:a3', dp: 30 });
    emitImpact({ marker: 'tx11:a4', dp: 40 });
    const firstReply = await host.send(0);
    assert.deepEqual(keysOf(firstReply), [
      ['tx11:a1', 10], ['tx11:a2', 20], ['tx11:a3', 30], ['tx11:a4', 40],
    ], 'the ambient burst publishes through send(0) in FIFO order');
    const firstImpact = impactsOf(firstReply)[0];
    assert.equal(firstImpact.t, 'physics:impact', 'wire shape is unchanged');
    assert.equal(firstImpact.p.playerInvolved, false);
    assert.equal(host.host.ambientImpactQos.delivered, 4,
      'drain moved the delivered reservoir into the window counter');
    assert.equal(host.host.ambientImpactQos.entries.length, 0,
      'drain released the delivered entry references');
    const deliveredSnapshot = snapshotValue(firstReply.events);
    const afterFirst = counters();

    emitImpact({ marker: 'tx11:a-strong', dp: 999 }); // same window, still simTime 4.02
    const secondReply = await host.send(0);
    assert.deepEqual(firstReply.events, deliveredSnapshot,
      'a delivered reply cannot change after the fact');
    assert.equal(impactsOf(firstReply)[0].p.pairKey, 'tx11:a1',
      'the weakest delivered record was not retroactively replaced');
    assert.deepEqual(keysOf(secondReply), [],
      'with no pending victim the stronger contact is not published');
    assert.equal(counters().dropped, afterFirst.dropped + 1,
      'the stronger contact is accounted as a drop');
    assert.equal(counters().replaced, afterFirst.replaced,
      'no replacement is counted when nothing pending was replaced');

    // Phase 2 -- pending (unpublished) replacement still works, keeps the
    // replaced record's FIFO position, and equal strength is stable.
    state.simTime = 4.12; // window 41
    emitImpact({ marker: 'tx11:b1', dp: 10 });
    emitImpact({ marker: 'tx11:b2', dp: 20 });
    emitImpact({ marker: 'tx11:b3', dp: 30 });
    emitImpact({ marker: 'tx11:b4', dp: 40 });
    const beforePending = counters();
    emitImpact({ marker: 'tx11:b-strong', dp: 25 }); // beats weakest pending (b1, dp 10)
    emitImpact({ marker: 'tx11:b-equal', dp: 20 }); // equal to the new weakest pending (b2): stable drop
    const pendingReply = await host.send(0);
    assert.deepEqual(keysOf(pendingReply), [
      ['tx11:b-strong', 25], ['tx11:b2', 20], ['tx11:b3', 30], ['tx11:b4', 40],
    ], 'the stronger pending contact replaces the weakest pending record in its position');
    assert.equal(counters().replaced, beforePending.replaced + 1,
      'a replacement is counted only when its payload reaches the pending FIFO');
    assert.equal(counters().dropped, beforePending.dropped + 1,
      'the equal-strength contact is dropped without swapping');
    assert.deepEqual(firstReply.events, deliveredSnapshot,
      'the earlier delivered reply is still untouched in a later window');

    // Phase 3 -- across the window boundary both the reservoir and the
    // delivered counter reset, so a new ambient contact is admitted again.
    state.simTime = 4.22; // window 42
    emitImpact({ marker: 'tx11:c1', dp: 5 });
    const nextWindowReply = await host.send(0);
    assert.deepEqual(keysOf(nextWindowReply), [['tx11:c1', 5]],
      'ambient admission resumes in the next 100 ms window');
    assert.equal(host.host.ambientImpactQos.windowIndex, 42);
    assert.equal(host.host.ambientImpactQos.delivered, 1);

    // Phase 4 -- player impacts sit outside the ambient budget entirely: a
    // player contact with trivial strength is admitted after the ambient
    // window is full of pending records, and a player-causal contact is
    // admitted after the window is full of delivered seats too. An ambient
    // contact in that same delivered-full window is still dropped.
    emitImpact({ marker: 'tx11:c2', dp: 10 });
    emitImpact({ marker: 'tx11:c3', dp: 20 });
    emitImpact({ marker: 'tx11:c4', dp: 30 });
    emitImpact({ marker: 'tx11:p1', dp: 1, aId: playerId, playerInvolved: true });
    const playerPendingReply = await host.send(0);
    assert.deepEqual(keysOf(playerPendingReply), [
      ['tx11:c2', 10], ['tx11:c3', 20], ['tx11:c4', 30], ['tx11:p1', 1],
    ], 'a player impact is never suppressed by a full pending ambient window');

    const beforePlayerFull = counters();
    emitImpact({ marker: 'tx11:p2', dp: 1, playerCaused: false, causalActorId: playerId });
    emitImpact({ marker: 'tx11:late', dp: 999 });
    const playerDeliveredReply = await host.send(0);
    assert.deepEqual(keysOf(playerDeliveredReply), [['tx11:p2', 1]],
      'a player-causal impact is admitted even when the ambient window is delivered-full');
    assert.equal(counters().dropped, beforePlayerFull.dropped + 1,
      'the ambient contact in the delivered-full window is accounted as dropped');
    assert.equal(counters().replaced, beforePlayerFull.replaced,
      'and still never counted as a replacement');
  } finally {
    host.dispose();
  }
});
