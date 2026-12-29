import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { collect, format } from '../scripts/lib/bench-rows/impacts.mjs';

function fixture() {
  const diag = {};
  const host = { registry: new Map([['physics', { _diag: diag }]]) };
  return { diag, row: collect({ profile: true, host }) };
}

test('impact sampling excludes warm-up and stale ticks and separates nested listener costs', () => {
  assert.equal(collect({ profile: false }), null);
  const bus = createBus(), { diag, row } = fixture();
  let ns = 0;
  bus.on('physics:impact', function collide() {
    ns += 1e6;
    bus.emit('combat:damage', {});
  });
  bus.on('combat:damage', () => { ns += 2e6; });
  function sample(fresh, emitted) {
    const listeners = emitted ? { now: () => ns, current: null, rows: new Map(), omittedCalls: 0 } : null;
    for (let i = 0; i < emitted; i++) bus.emitProfiledImpact({}, listeners);
    diag.lastImpactProfile = { fresh, emitted, listeners };
  }
  sample(90, 7);
  row.start();
  row.afterStep();
  sample(5, 2);
  row.afterStep();
  row.afterStep();
  sample(8, 0);
  row.afterStep();
  sample(1, 1);
  row.afterStep();
  const out = { impactDiag: { padAdditions: 4 } };
  row.finish(out);
  const { sourceHint } = out.impactDiag.listenersBySelfTime[0];
  assert.match(sourceHint, /ns\s*\+=\s*2e6/);
  const damage = { event: 'combat:damage', channel: 'listener', ordinal: 0, name: null,
    sourceHint, calls: 3, selfMs: 6, inclusiveMs: 6 };
  const collide = { event: 'physics:impact', channel: 'listener', ordinal: 0, name: 'collide',
    calls: 3, selfMs: 3, inclusiveMs: 9 };
  assert.deepEqual(out.impactDiag, { padAdditions: 4, sampledTicks: 3, freshTotal: 14, receiptsMaxPerTick: 8,
    emittedTotal: 3, emittedMaxPerTick: 2, listenerCalls: 6, listenerOmittedCalls: 0,
    listenersBySelfTime: [damage, collide], listenersByInclusiveTime: [collide, damage] });
  assert.match(format(out, { section: 'detail' }).lines[1], /combat:damage .*3 calls, 6 ms self/);
});

test('missing profiles stay unmeasured and listener churn cannot grow the report without bound', () => {
  const { diag, row } = fixture(), out = {};
  row.start();
  row.afterStep();
  row.finish(out);
  assert.equal(out.impactDiag, undefined);
  for (let i = 0; i < 200; i++) {
    const listener = { event: 'physics:impact', channel: 'listener', ordinal: i, name: null,
      calls: 2, inclusiveNs: 2e6, selfNs: 1e6 };
    diag.lastImpactProfile = { fresh: 2, emitted: 2, listeners: { rows: new Map([[i, listener]]), omittedCalls: 1 } };
    row.afterStep();
  }
  row.finish(out);
  const d = out.impactDiag;
  assert.equal(d.listenerCalls, 600);
  assert.equal(d.listenerOmittedCalls, 216);
  assert.equal(d.listenersBySelfTime.length, 8);
  assert.equal(d.listenersByInclusiveTime.length, 4);
});
