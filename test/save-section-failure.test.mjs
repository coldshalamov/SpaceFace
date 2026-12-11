import test from 'node:test';
import assert from 'node:assert/strict';
import { save } from '../src/save/saveSystem.js';

test('failed live serializer aborts a save and reports its section', () => {
  const events = [];
  const sys = { ...save, state: { meta: {}, save: {}, entities: new Map([['p', {}]]), playerId: 'p', mode: 'flight' },
    registry: { get: name => name === 'morrow' ? { serialize() { throw Error('broken'); } } : null },
    bus: { emit: (name, payload) => events.push({ name, payload }) },
    _captureSaveSnapshotBoundary: () => null, _refuseSaveBoundary: () => false,
    _noteWritePending() {}, _recordSaveTiming() {}, _emitSaveTimingError() {},
    _serializeMeta: () => ({}), _serializePlayer: () => ({}), _serializeCargo: () => ({}) };
  const previous = globalThis.localStorage;
  const values = new Map([['sf.save.quick', 'last good bytes']]);
  globalThis.localStorage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) };
  const log = console.error; console.error = () => {};
  try {
    assert.deepEqual(sys.capture(), { ok: false, failedSections: ['morrow'] });
    assert.equal(sys.save('quick'), false);
    assert.equal(values.get('sf.save.quick'), 'last good bytes');
    const failure = events.find(e => e.name === 'save:failed')?.payload;
    assert.equal(failure.section, 'morrow');
    assert.equal(failure.textKey, 'save.sectionFailed');
  } finally { console.error = log; if (previous === undefined) delete globalThis.localStorage; else globalThis.localStorage = previous; }
});
