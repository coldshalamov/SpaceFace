// Three places remember what they read last step instead of reading it all again. Each must answer
// exactly as a fresh read would.
import test from 'node:test';
import assert from 'node:assert/strict';
import { latestPlayerImpactFromTrace } from '../src/combat/presentationImpact.js';
import { createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { createRenderVitalEvents } from '../src/runtime/entityVitals.js';
import { isTumbling } from '../src/combat/tumbleStatus.js';
import { readAssistChain, stampAssistChain, ASSIST_CHAIN_WINDOW_S, ASSIST_CHAIN_TUMBLE_BONUS_S } from '../src/combat/impulseKernel.js';

function random(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

test('the remembered impact search agrees with a full search as the ring grows and drops', () => {
  const rnd = random(11);
  const memo = new WeakMap();
  let trace = { events: [] }, seq = 1, player = 1, hits = 0;
  for (let step = 0; step < 4000; step++) {
    for (let n = rnd() * 4 | 0; n > 0; n--) {
      const gun = rnd() < 0.08;
      trace.events.push({ seq: seq++, tick: step, kind: gun ? 'damage' : 'heat', targetId: rnd() * 5 | 0,
        origin: { kind: 'weapon' } });
    }
    while (trace.events.length > 40) trace.events.shift();
    if (rnd() < 0.01) trace.events.splice(0, trace.events.length - (rnd() * 3 | 0));
    if (rnd() < 0.005) trace = { events: trace.events.slice() };
    if (rnd() < 0.01) player = rnd() * 5 | 0;
    if (rnd() < 0.5) continue; // the reader does not ask every step
    const fresh = latestPlayerImpactFromTrace(trace, player);
    assert.deepEqual(latestPlayerImpactFromTrace(trace, player, memo), fresh, `step ${step}`);
    if (fresh) hits++;
  }
  assert.ok(hits > 100);
});

test('a leaf that sat still still ships when it changes in place', () => {
  const state = { aceMemory: { phase: 'idle', n: 0, list: [{ a: 1 }] } };
  const differ = createDomainDiffer({ probe: false });
  let tick = 0;
  // Long enough for the leaf to come due on any cadence, several times over.
  const shipped = () => Array.from({ length: 200 }, () => differ.diff(state, tick++).updates).flat()
    .filter((u) => u.segs[0] === 'aceMemory').map((u) => u.v);
  assert.equal(shipped().length, 1);
  assert.equal(shipped().length, 0);
  for (const change of [
    () => { state.aceMemory.list[0].a = 2; },
    () => { state.aceMemory.n = -0; },
    () => { state.aceMemory.list.push({ a: 3 }); },
    () => { state.aceMemory.extra = NaN; },
    () => { delete state.aceMemory.phase; },
  ]) {
    change();
    assert.deepEqual(shipped(), [state.aceMemory]);
    assert.equal(shipped().length, 0);
  }
});

test('a data bag that gains a fact after it has been walked still sends it', () => {
  const vitals = createRenderVitalEvents();
  const body = { id: 3, type: 'asteroid', occupantGeneration: 1, alive: true, data: { ore: 1 } };
  const state = { playerId: 1, entities: new Map([[3, body]]) };
  vitals.visit(state, body);
  vitals.visit(state, body);
  assert.deepEqual(vitals.drain(state), []);
  body.data.scanLabel = 'Ore';
  vitals.visit(state, body);
  assert.equal(vitals.drain(state)[0][1].dataScanLabel, 'Ore');
  delete body.data.ore;
  body.data.scanned = true;
  vitals.visit(state, body);
  assert.equal(vitals.drain(state)[0][1].dataScanned, true);
});

test('a chain past the base window lives on only while its body tumbles', () => {
  for (const tumbling of [false, true]) {
    for (const age of [1, ASSIST_CHAIN_WINDOW_S, ASSIST_CHAIN_WINDOW_S + 1,
      ASSIST_CHAIN_WINDOW_S + ASSIST_CHAIN_TUMBLE_BONUS_S + 1]) {
      const body = { id: 7 };
      const statuses = tumbling ? { status_tumbling: { id: 'status_tumbling' } } : {};
      const state = { tick: 0, simTime: 0, combat: { entities: { 7: { statuses } } } };
      stampAssistChain(body, { rootActorId: 1, rootVerb: 'bump', startedAt: 0, startedTick: 0, hops: 0 });
      assert.equal(isTumbling(state, body), tumbling);
      state.simTime = age;
      state.tick = age * 60;
      const limit = ASSIST_CHAIN_WINDOW_S + (tumbling ? ASSIST_CHAIN_TUMBLE_BONUS_S : 0);
      assert.equal(readAssistChain(body, state, { observeOnly: true }) !== null, age <= limit, `${tumbling} ${age}`);
    }
  }
});
