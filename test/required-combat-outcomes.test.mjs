import assert from 'node:assert/strict';
import test from 'node:test';
import {
  combatCueRidesLeadClock,
  createRequiredCombatOutcomeConsumer,
  createRequiredCombatOutcomeProducer,
  isRequiredCombatOutcome,
  resolveDoctrineDangerTellSource,
} from '../src/runtime/requiredCombatOutcomes.js';

function coverage(epoch, coverageTick, gameplayCommit, outcomeSequence) {
  return { epoch, coverageTick, gameplayCommit, outcomeSequence };
}

function impact(tick) {
  return {
    kind: 'physics:impact',
    tick,
    world: 'Ceres',
    run: 7,
    sourceGeneration: 5,
    targetGeneration: 9,
    payload: { idA: 21, idB: 40, pos: { x: 21.8, z: 7.2 }, impulse: 85, native: true },
  };
}

function attached(tick) {
  return {
    kind: 'tether:attached',
    tick,
    world: 'Ceres',
    run: 7,
    payload: { attachmentId: 'att_42', actorId: 21, targetId: 40, ownerGeneration: 5, targetGeneration: 9 },
  };
}

test('only the settled player-caused contact enters the required queue during a resting pile', () => {
  const report = { playerCaused: true, provenance: { actorId: 21 },
    targetId: 40, targetGeneration: 9, otherId: 58, otherGeneration: 16, damageApplied: true };
  assert.equal(isRequiredCombatOutcome('physics:impact', report, 21), false);
  assert.equal(isRequiredCombatOutcome('combat:collisionConsequence', { ...report, damageApplied: false }, 21), false);
  assert.equal(isRequiredCombatOutcome('combat:collisionConsequence', report, 99), false);
  assert.equal(isRequiredCombatOutcome('combat:collisionConsequence', report, 21), true);
  assert.equal(isRequiredCombatOutcome('tether:attached', attached(37).payload, 21), true);
  assert.equal(isRequiredCombatOutcome('tether:latchDenied', { reason: 'blocked', lineActionReceipt: { sequence: 4 } }, 21), true);
  const whip = { targetId: 40, targetGeneration: 9, impactorId: 58, impactorGeneration: 16,
    attackerId: 21, applied: 3.6, origin: { kind: 'massline_whip', id: 58 } };
  assert.equal(isRequiredCombatOutcome('combat:damage', whip, 21), true);
  assert.equal(isRequiredCombatOutcome('combat:damage', { ...whip, impactorGeneration: null }, 21), true);
  assert.equal(isRequiredCombatOutcome('combat:damage', { ...whip, applied: 0 }, 21), false);
});

test('a failed publication keeps the original outcome staged until eligible coverage is accepted', () => {
  const producer = createRequiredCombatOutcomeProducer({ capacity: 2 });
  producer.reset(4);
  const outcome = impact(37);
  assert.equal(producer.capture(outcome), true);

  const rejected = coverage(4, 37, 11, 1);
  assert.equal(producer.sequenceForCoverage(rejected), 1);
  assert.equal(producer.pending(), null);
  assert.equal(producer.getStats().sequence, 0);
  assert.equal(producer.seal(coverage(3, 40, 11, 1)), 0);
  assert.equal(producer.seal(coverage(4, 36, 11, 1)), 0);

  const acceptedRetry = coverage(4, 38, 12, 1);
  assert.equal(producer.sequenceForCoverage(acceptedRetry), 1);
  assert.equal(producer.seal(acceptedRetry), 1);
  const wire = structuredClone(producer.pending());
  assert.deepEqual(wire, {
    epoch: 4,
    records: [{ ...outcome, sequence: 1, gameplayCommit: 12 }],
  });
  assert.equal(producer.ack({ epoch: 3, sequence: 1 }), false);
  assert.deepEqual(producer.pending(), wire);
  assert.equal(producer.ack({ epoch: 4, sequence: 1 }), true);
  assert.equal(producer.pending(), null);
});

test('the consumer holds a newer epoch until packet coverage and advances contiguous ACKs through retries', () => {
  const producer = createRequiredCombatOutcomeProducer();
  producer.reset(4);
  producer.capture(impact(37));
  producer.seal(coverage(4, 37, 11, 1));
  producer.capture(attached(39));
  producer.seal(coverage(4, 39, 12, 2));
  const batch = structuredClone(producer.pending());
  const dispatched = [];
  const consumer = createRequiredCombatOutcomeConsumer({ dispatch: (record) => dispatched.push(record) });

  consumer.cover(coverage(3, 200, 200, 200));
  assert.equal(consumer.accept({ epoch: 4, records: [batch.records[1]] }), true);
  assert.equal(consumer.acknowledgement(), null);
  assert.equal(consumer.accept({ ...batch, epoch: 3 }), false);
  assert.equal(consumer.cover(coverage(3, 201, 201, 201)), false);
  assert.deepEqual(dispatched, []);

  consumer.cover(coverage(4, 40, 12, 2));
  assert.deepEqual(dispatched, []);
  consumer.accept(batch);
  assert.deepEqual(dispatched, batch.records);
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 2 });
  consumer.accept(batch);
  consumer.cover(coverage(4, 40, 12, 2));
  assert.deepEqual(dispatched, batch.records);
  assert.equal(producer.ack(consumer.acknowledgement()), true);
  assert.equal(producer.pending(), null);
});

test('a covered outcome waiting for its scene blocks later dispatch and keeps its credit', () => {
  const first = { ...impact(37), sequence: 1, gameplayCommit: 11 };
  const second = { ...attached(39), sequence: 2, gameplayCommit: 12 };
  const batch = { epoch: 4, records: [first, second] };
  const picture = coverage(4, 39, 12, 2);
  const dispatched = [];
  let sceneReady = false;
  let fault = false;
  const consumer = createRequiredCombatOutcomeConsumer({ dispatch(record) {
    if (!sceneReady) return false;
    if (fault) throw new Error('draw fault');
    dispatched.push(record);
  } });

  consumer.accept(batch);
  consumer.cover(picture);
  consumer.accept(batch);
  assert.deepEqual(dispatched, []);
  assert.equal(consumer.acknowledgement(), null);
  assert.equal(consumer.getStats().dispatchDeferrals, 2);
  assert.equal(consumer.getStats().dispatchFailures, 0);

  sceneReady = true;
  fault = true;
  consumer.cover(picture);
  assert.equal(consumer.acknowledgement(), null);
  assert.equal(consumer.getStats().dispatchFailures, 1);
  fault = false;
  consumer.cover(picture);
  assert.deepEqual(dispatched, [first, second]);
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 2 });
});

test('bounded queues report overflow and cannot dispatch ahead of the advertised outcome sequence', () => {
  const producer = createRequiredCombatOutcomeProducer({ capacity: 1 });
  producer.reset(4);
  assert.equal(producer.capture(impact(37)), true);
  assert.equal(producer.capture(attached(37)), false);
  assert.equal(producer.getStats().overflow, 1);
  producer.seal(coverage(4, 37, 11, 1));
  assert.equal(producer.capture(attached(37)), false);

  const dispatched = [];
  const consumer = createRequiredCombatOutcomeConsumer({ capacity: 1, dispatch: (record) => dispatched.push(record) });
  const batch = producer.pending();
  assert.equal(consumer.accept({
    epoch: 4, records: [...batch.records, { ...attached(37), sequence: 2, gameplayCommit: 11 }],
  }), false);
  assert.equal(consumer.getStats().overflow, 1);
  assert.equal(consumer.accept(batch), true);
  consumer.cover(coverage(4, 37, 11, 0));
  assert.deepEqual(dispatched, []);
  consumer.cover(coverage(4, 37, 11, 1));
  assert.deepEqual(dispatched, batch.records);
});

test('an authored Fuse crosses real flight commit coverage without the compatibility reply or source life', async () => {
  const { createSimHost } = await import('../src/runtime/laneSimulationService.js');
  const { makeShipEntitySpec } = await import('../src/systems/ships.js');
  const { PowerFx } = await import('../src/render/vfx/kit/powerFx.js');
  const { createDoctrineTellMethods } = await import('../src/render/vfx/doctrineTellVfx.js');
  const producer = createRequiredCombatOutcomeProducer();
  producer.reset(4);
  const host = createSimHost({
    onFlightCommit: () => true,
    onFlightOutcome(state, event) {
      return isRequiredCombatOutcome(event.t, event.p, state.playerId)
        && producer.capture({ kind: event.t, tick: state.tick, payload: event.p });
    },
  });
  try {
    const { readFileSync } = await import('node:fs');
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
    await host.init({ profile: 'production', seed: 10, scenarioContract, bridgeAll: true, combatDrawTransport: 'transfer' });
    const { state, runtime, bus } = host.host;
    state.mode = 'flight';
    const player = runtime.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, pos: { x: 0, z: 0 } }));
    state.playerId = player.id;
    const source = runtime.spawn(makeShipEntitySpec('ship_wasp', { pos: { x: 68, z: 19 } }));
    source.data.combatJob = 'burst';
    const start = { entityId: source.id, targetId: player.id, doctrineId: 'detonator_run',
      kind: 'detonator_fuse', phase: 'fuse_cue', tick: state.tick, durationTicks: 60 };
    bus.emit('ai:telegraph', start);
    const commit = coverage(4, state.tick, 1, 1);
    assert.equal(producer.seal(commit), 1, 'the production bridge captured the authored event');
    const pending = structuredClone(producer.pending());
    const event = pending.records[0].payload;
    assert.equal(event.sourceGeneration, source.occupantGeneration);
    assert.equal(event.targetGeneration, player.occupantGeneration);
    assert.equal(event.sourceCombatJob, 'burst');
    assert.equal(isRequiredCombatOutcome('ai:telegraph', { ...event, phase: 'commit' }, player.id), false);
    assert.equal(isRequiredCombatOutcome('ai:telegraph', { ...event, sourceGeneration: null }, player.id), false);
    assert.equal(isRequiredCombatOutcome('ai:telegraph', { ...event, kind: 'incoming_mass' }, player.id), false);
    const compatibility = await host.tick({ tick: 1, steps: 0, commands: [] });
    assert(!compatibility.events.some((row) => row.t === 'ai:telegraph' && row.p.entityId === source.id));

    const actors = { active: true, epoch: 4, coverageTick: event.tick, entities: new Map() };
    const main = { playerId: player.id, tick: event.tick, entities: new Map([[player.id, player]]),
      render: { combatActors: actors } };
    const sparks = [];
    const lanes = [];
    const fx = { _toLocal: (x, z) => ({ x, z }), _spark: (...row) => sparks.push(row),
      _lane: (...row) => lanes.push(row), time: 0 };
    const rendered = [];
    const methods = createDoctrineTellMethods({});
    const cue = { state: main, _scene: {}, _emitJuiceCue(id) { rendered.push(id); },
      _beginDoctrineTell(payload) { rendered.push(payload.kind); } };
    const consumer = createRequiredCombatOutcomeConsumer({
      dispatch(record, applied) {
        const payload = { ...record.payload, presentationCoverageTick: applied.coverageTick, presentationEpoch: applied.epoch };
        PowerFx.prototype.telegraph.call(fx, payload, main);
        methods._onAiTelegraph.call(cue, payload);
      },
    });
    consumer.accept(pending);
    assert.deepEqual(sparks, [], 'uncommitted outcomes cannot start cues');
    consumer.cover(commit);
    assert.deepEqual(rendered, ['ai.telegraph', 'detonator_fuse']);
    assert.equal(sparks.length, 7, 'captured geometry starts the original glint and streaks without a facade birth');
    const replacement = { ...source, occupantGeneration: source.occupantGeneration + 1, pos: { x: 1700, z: 1900 } };
    main.entities.set(source.id, replacement);
    const cueSource = resolveDoctrineDangerTellSource(main, event);
    assert.equal(cueSource.occupantGeneration, event.sourceGeneration);
    assert.deepEqual(cueSource.pos, { x: 68, z: 19 });
    consumer.accept(pending);
    assert.equal(sparks.length, 7, 'the retained retry is never a second presentation');
    assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 1 });
    actors.coverageTick += 1;
    PowerFx.prototype._sustainTells.call(fx, main);
    assert.equal(lanes.length, 1, 'the authored burst style is kept without the source life');
    assert.deepEqual(lanes[0].slice(0, 2), [68, 19], 'a reused id cannot redirect the fuse lane');
    actors.coverageTick = event.tick + event.durationTicks + 1;
    PowerFx.prototype._sustainTells.call(fx, main);
    assert.equal(lanes.length, 1, 'accepted held-reply coverage ends the fuse');
    assert.equal(main.tick, event.tick, 'the compatibility tick never advanced');

    bus.emit('ai:doctrinePhase', { entityId: source.id, targetId: player.id, doctrineId: 'detonator_run',
      phase: 'breakaway', tick: state.tick });
    assert.equal(producer.seal(coverage(4, state.tick, 2, 2)), 1);
    const ending = producer.pending().records.at(-1);
    assert.equal(ending.kind, 'ai:doctrinePhase');
    assert.equal(ending.payload.sourceGeneration, event.sourceGeneration);
    assert.equal(ending.payload.targetGeneration, event.targetGeneration);
    assert.deepEqual([ending.payload.sourceX, ending.payload.sourceZ], [event.sourceX, event.sourceZ]);
    const laterCompatibility = await host.tick({ tick: 2, steps: 0, commands: [] });
    assert(!laterCompatibility.events.some((row) => row.t === 'ai:doctrinePhase' && row.p.entityId === source.id));
  } finally {
    host.shutdown();
  }
});

test('accepted packet coverage skips expired Fuses and exact disarms before the first paint', () => {
  const payload = {
    entityId: 8, sourceGeneration: 3, sourceX: 10, sourceZ: 20,
    targetId: 1, targetGeneration: 5, targetX: 4, targetZ: 6,
    kind: 'detonator_fuse', doctrineId: 'detonator_run', phase: 'fuse_cue', tick: 10, durationTicks: 60,
  };
  const start = { kind: 'ai:telegraph', tick: 10, sequence: 1, gameplayCommit: 1, payload };
  const end = { kind: 'ai:doctrinePhase', tick: 40, sequence: 2, gameplayCommit: 2,
    payload: { ...payload, tick: 40, phase: 'breakaway' } };
  assert.equal(isRequiredCombatOutcome(end.kind, end.payload, 1), true);
  assert.equal(isRequiredCombatOutcome(end.kind, { ...end.payload, phase: 'commit' }, 1), false);
  assert.equal(isRequiredCombatOutcome(end.kind, { ...end.payload, targetGeneration: null }, 1), false);
  for (const [tick, later, expected] of [
    [71, null, []],
    [40, end, [end]],
    [40, { ...end, payload: { ...end.payload, sourceGeneration: 2 } }, ['both']],
  ]) {
    const seen = [];
    const consumer = createRequiredCombatOutcomeConsumer({ dispatch(record, applied) {
      seen.push(record);
      assert.equal(applied.coverageTick, tick);
    } });
    consumer.cover(coverage(3, tick, 2, later ? 2 : 1));
    consumer.accept({ epoch: 3, records: [start] });
    assert.deepEqual(seen, []);
    if (later) consumer.accept({ epoch: 3, records: [later] });
    assert.deepEqual(seen, expected[0] === 'both' ? [start, later] : expected);
    assert.deepEqual(consumer.acknowledgement(), { epoch: 3, sequence: later ? 2 : 1 });
  }
});

test('a simultaneous volley coalesces by kind/target/generation on each clock and a batch retry never replays it', () => {
  const P = 21, E = 99;
  const dmg = (targetId, targetGeneration, attackerId, applied, x, z) => ({ kind: 'combat:damage', tick: 50,
    payload: { targetId, targetGeneration, attackerId, applied, pos: { x, z } } });
  const hit = (targetId, targetGeneration, ownerId, amount, x, z) => ({ kind: 'projectile:hit', tick: 50,
    payload: { targetId, targetGeneration, ownerId, amount, pos: { x, z } } });
  const volley = [
    hit(1, 3, E, 4, 0, 0), // enemy on the player: held by the presented clock
    hit(40, 9, P, 2, 0, 0), hit(40, 9, P, 6, 10, 20), // coalesce: amount 8, weighted pos (5, 10)
    dmg(40, 9, P, 10, 0, 0), dmg(40, 9, P, 30, 20, 40), // coalesce: applied 40, weighted pos (10, 20)
    dmg(40, 10, P, 7, 80, 0), // same id, new generation: never coalesces into seq 4
    dmg(1, 3, E, 5, 0, 0), // enemy on the player: held
    hit(41, 2, P, 3, 30, 0), // other target: never coalesces
  ];
  const producer = createRequiredCombatOutcomeProducer();
  producer.reset(4);
  for (const event of volley) assert.equal(producer.capture(event), true);
  assert.equal(producer.seal(coverage(4, 50, 1, 8)), 8);
  const batch = structuredClone(producer.pending());
  const seen = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    ridesLeadClock: (r) => combatCueRidesLeadClock(r.kind, r.payload, P),
    dispatch: (r) => seen.push({ s: r.sequence, k: r.kind, t: r.payload.targetId, g: r.payload.targetGeneration,
      n: r.payload.coalescedCount ?? 1, v: r.payload.applied ?? r.payload.amount, x: r.payload.pos.x, z: r.payload.pos.z }),
  });
  assert.equal(consumer.accept(batch), true);
  consumer.cover({ ...coverage(4, 50, 1, 8), presentedTick: 40, leadTick: 50 });
  assert.deepEqual(seen.map((r) => r.s), [2, 4, 6, 8], 'player lead cues paint before the held presented records');
  assert.equal(consumer.acknowledgement(), null, 'the acknowledged prefix waits for seq 1');
  consumer.accept(batch);
  assert.deepEqual(seen.map((r) => r.s), [2, 4, 6, 8], 'retrying the batch replays nothing');
  consumer.cover({ ...coverage(4, 50, 1, 8), presentedTick: 50, leadTick: 50 });
  assert.deepEqual(seen.map((r) => r.s), [2, 4, 6, 8, 1, 7]);
  const bySeq = Object.fromEntries(seen.map((r) => [r.s, r]));
  assert.deepEqual([bySeq[2].n, bySeq[2].v, bySeq[2].x, bySeq[2].z], [2, 8, 5, 10]);
  assert.deepEqual([bySeq[4].n, bySeq[4].v, bySeq[4].x, bySeq[4].z], [2, 40, 10, 20]);
  assert.deepEqual([bySeq[6].g, bySeq[6].n, bySeq[6].v], [10, 1, 7]);
  assert.deepEqual([bySeq[8].t, bySeq[8].n], [41, 1]);
  assert.deepEqual(consumer.acknowledgement(), { epoch: 4, sequence: 8 });
  consumer.accept(batch);
  assert.equal(seen.length, 6, 'a late whole-batch retry after completion replays nothing');
});
