import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { save } from '../src/save/saveSystem.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { slotRowSubLine } from '../src/ui/screens/saveLoad.js';
import { saveErrorText } from '../src/ui/saveFeedback.js';

test('newer autosave stays visible and both Continue and named load refuse it without recovery or writes', async () => {
  const original = globalThis.localStorage;
  const future = JSON.stringify({ fmt: 'spaceface-save', version: CURRENT_VERSION + 1, savedAt: '2030-01-01T00:00:00Z', data: { future: true } });
  const older = JSON.stringify({ fmt: 'spaceface-save', version: CURRENT_VERSION, savedAt: '2029-01-01T00:00:00Z', data: {} });
  const map = new Map([['sf.save.auto', future], ['sf.recovery.auto', older]]);
  globalThis.localStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k,v) => map.set(k,String(v)), removeItem: (k) => map.delete(k), key: (i) => [...map.keys()][i] ?? null, get length() { return map.size; } };
  try {
    const bus = createBus(); const errors = []; bus.on('save:error', (event) => errors.push(event));
    save.init({ state: createGameState(1), bus, helpers: {}, registry: { get: () => null } });
    const card = save.listSlots().auto;
    assert.equal(card.reason, 'newer_version');
    assert.equal(slotRowSubLine(card), 'This save is from a newer version of SpaceFace');
    assert.equal(save.load('latest'), false);
    assert.equal(await save.loadAsync('latest'), false);
    assert.equal(await save.loadAsync('auto'), false);
    assert.deepEqual(errors.map((event) => event.reason), ['newer_version', 'newer_version', 'newer_version']);
    assert.equal(saveErrorText(errors[0]), 'This save is from a newer version of SpaceFace');
    assert.equal(map.get('sf.save.auto'), future);
    assert.equal(map.get('sf.recovery.auto'), older);
  } finally { if (original === undefined) delete globalThis.localStorage; else globalThis.localStorage = original; }
});
