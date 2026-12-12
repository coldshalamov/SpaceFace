import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createStorageHealth } from '../src/save/storageHealth.js';
import { saveHeaderLine } from '../src/ui/screens/saveLoad.js';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));

test('the first committed save asks once, updates the Save header and warns once at 80%', async t => {
  const { save } = checkpointFlight(t);
  const { bus } = save;
  let usage = 64;
  let prompts = 0;
  const storage = {
    persisted: async () => false,
    persist: async () => { prompts++; return false; },
    estimate: async () => ({ usage, quota: 100 }),
  };
  const headers = [];
  const warnings = [];
  bus.on('storage:health', status => headers.push(saveHeaderLine({}, status)));
  bus.on('toast', value => { if (value.text.includes('Browser storage')) warnings.push(value); });
  const health = createStorageHealth({ nav: { storage }, bus });
  t.after(() => health.dispose());
  bus.emit('save:started', { slot: 'quick' });
  bus.emit('save:error', { slot: 'quick', reason: 'quota' });
  assert.equal(prompts, 0);
  assert.equal(await save.saveAsync('quick'), true);
  await settle();
  assert.match(headers[0], /Storage unprotected. Export a backup/);
  assert.doesNotMatch(headers[0], /% full/);
  assert.equal(warnings.length, 0);
  for (usage of [80, 80, 98]) {
    bus.emit('save:completed', { slot: 'quick' });
    await settle();
  }
  assert.equal(prompts, 1);
  assert.equal(warnings.length, 1);
  assert.equal(headers.length, 3);
  assert.match(headers[2], /98% full/);
});

test('a grant or existing protection reads correctly, and a disposed session stays quiet', async () => {
  for (const existing of [false, true]) {
    const bus = createBus();
    let prompts = 0;
    let estimates = 0;
    const storage = {
      persisted: async () => existing, persist: async () => { prompts++; return true; },
      estimate: async () => { estimates++; return { usage: 90, quota: 100 }; },
    };
    const health = createStorageHealth({ nav: { storage }, bus });
    bus.emit('save:completed', { slot: 'auto' });
    await settle();
    assert.match(saveHeaderLine({}, health.status), /Storage protected.*90% full/);
    health.dispose();
    bus.emit('save:completed', { slot: 'auto' });
    await settle();
    assert.equal(prompts, existing ? 0 : 1);
    assert.equal(estimates, 1);
  }
});

test('desktop, missing and throwing browser APIs make no durability claim', async () => {
  const bus = createBus();
  const reject = async () => { throw Error('storage blocked'); };
  const normal = { persisted: async () => false, persist: async () => false,
    estimate: async () => ({ usage: 1, quota: 2 }) };
  assert.equal(createStorageHealth({ bus, nav: { storage: normal }, shell: {} }), null);
  assert.equal(createStorageHealth({ bus, nav: {} }), null);
  for (const method of Object.keys(normal)) {
    const nav = { storage: { ...normal, [method]: reject } };
    const health = createStorageHealth({ nav, bus });
    bus.emit('save:completed', { slot: 'auto' });
    await settle();
    assert.equal(health.status, null);
    assert.doesNotMatch(saveHeaderLine({}, health.status), /Storage/);
    health.dispose();
  }
});
