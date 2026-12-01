import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createSystemWorkCounters } from '../src/core/systemWorkCounters.js';
import { instrumentCollectionLoops } from '../scripts/lib/systemWorkInstrumentation.mjs';

test('record probes preserve control flow and count executed collection iterations', () => {
  const source = `
    function update() {
      const records = [{n: 1}, {n: 2}, {n: 3}];
      let total = 0;
      for (const record of records) { if (record.n === 2) continue; total += record.n; }
      for (let i = 0; i < records.length; i++) total += records[i].n;
      const projected = records.map(record => ({n: record.n * 2}));
      const found = records.find(record => record.n === 2);
      for (let j = 0; j < 4; j++) total += j;
      const text = 'abc'; for (let k = 0; k < text.length; k++) total += text.charCodeAt(k);
      return {total, projected, found};
    }
    update();`;
  const counter = createSystemWorkCounters();
  const transformed = instrumentCollectionLoops(source, 'src/systems/test.js');
  counter.beginTick({ tick: 0, world: { currentSectorId: 'busy' } });
  const actual = counter.invoke('test', () => vm.runInNewContext(transformed.source,
    { __sfSystemWorkCounter: counter }), null, []);
  counter.endTick();
  assert.equal(JSON.stringify(actual), JSON.stringify(vm.runInNewContext(source)));
  assert.equal(counter.snapshot().systems[0].totalRecords, 11);
  assert.equal(transformed.sites.length, 4);
});

test('zero-work ticks and uninvoked registered owners remain in medians', () => {
  const counter = createSystemWorkCounters();
  counter.register(['slow', 'idle']);
  for (let tick = 0; tick < 4; tick++) {
    counter.beginTick({ tick, world: { currentSectorId: tick < 3 ? 'busy' : 'empty' } });
    counter.invoke('slow', () => { if (tick === 0) for (let i = 0; i < 10; i++) counter.visit('loop'); }, null, []);
    counter.endTick();
  }
  const report = counter.snapshot();
  assert.equal(report.ticksMeasured, 4);
  assert.equal(report.systems.find(row => row.id === 'slow').medianRecordsPerTick, 0);
  assert.equal(report.systems.find(row => row.id === 'slow').busiestSector.medianRecordsPerTick, 0);
  assert.deepEqual(report.systems.find(row => row.id === 'idle').invocations, 0);
});

test('nested invocations and thrown updates restore attribution and track catch-up separately', () => {
  const counter = createSystemWorkCounters();
  counter.beginTick({ tick: 0 });
  counter.invoke('outer', () => {
    counter.visit('first');
    assert.throws(() => counter.invoke('inner', () => { counter.visit('second'); throw new Error('expected'); }, null, [], true));
    counter.visit('third');
  }, null, []);
  counter.endTick();
  counter.visit('ignored');
  const rows = Object.fromEntries(counter.snapshot().systems.map(row => [row.id, row]));
  assert.equal(rows.outer.totalRecords, 2);
  assert.equal(rows.inner.totalRecords, 1);
  assert.equal(rows.inner.maxCatchupRecordsPerTick, 1);
});

test('prohibited files and numerical/string walks receive no probes', () => {
  const source = `for (const record of records) record.run();`;
  for (const path of ['src/render/a.js', 'src/ui/a.js', 'src/core/sg02DynamicBodyOwner.js']) {
    assert.equal(instrumentCollectionLoops(source, path).source, source);
  }
  const math = 'for (let i=0;i<20;i++) total+=i; for (const byte of bytes) total+=byte;';
  assert.equal(instrumentCollectionLoops(math, 'src/core/math.js').source, math);
});
