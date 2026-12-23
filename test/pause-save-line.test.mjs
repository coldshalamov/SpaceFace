import test from 'node:test';
import assert from 'node:assert/strict';
import { saveLine } from '../src/ui/screens/pause.js';
import { useCrucibleMetaStorage, writeSwarmResume } from '../src/systems/survivalRecords.js';

test('the pause brief names the save slot in words, not as a bare key', () => {
  const now = new Date().toISOString();
  assert.equal(saveLine({ save: { currentSlot: 'quick' }, meta: { lastSavedAt: now } }), 'Saved just now to the quick slot.');
  assert.equal(saveLine({ save: { currentSlot: 'auto' }, meta: { lastSavedAt: now } }), 'Saved just now to autosave.');
  assert.equal(saveLine({ save: { currentSlot: '2' }, meta: { lastSavedAt: now } }), 'Saved just now to slot 2.');
  assert.match(saveLine({ save: { currentSlot: 'quick' }, meta: {} }), /^Loaded the quick slot\. /);
});

const withAutosave = (intervalS, extra = {}) => ({
  settings: { gameplay: { autosaveIntervalS: intervalS } },
  save: {},
  meta: {},
  ...extra,
});

test('the unsaved-run line reads the Autosave setting instead of a fixed list', () => {
  assert.equal(
    saveLine(withAutosave(120)),
    'Unsaved run. Use Save or F5 before quitting. Autosave runs about every 120 s and when you dock, jump or finish a contract.',
  );
  assert.equal(
    saveLine(withAutosave(300)),
    'Unsaved run. Use Save or F5 before quitting. Autosave runs about every 300 s and when you dock, jump or finish a contract.',
  );
  assert.equal(
    saveLine(withAutosave(0)),
    'Unsaved run. Timed autosave is off. It still saves when you dock, jump or finish a contract — use Save or F5 before quitting.',
    'an Off player is warned, and told the truth: Off stops the timer, not the dock/jump/contract saves',
  );
});

test('the loaded-but-nothing-saved line says the same thing about autosave', () => {
  assert.equal(
    saveLine(withAutosave(60, { save: { currentSlot: 'quick' } })),
    'Loaded the quick slot. Nothing saved this session. Use Save or F5 before quitting. Autosave runs about every 60 s and when you dock, jump or finish a contract.',
  );
  assert.equal(
    saveLine(withAutosave(0, { save: { currentSlot: 'auto' } })),
    'Loaded autosave. Nothing saved this session. Timed autosave is off. It still saves when you dock, jump or finish a contract — use Save or F5 before quitting.',
  );
});

test('missing or corrupt settings read as the shipped 300 s default, never a raw value', () => {
  const shipped = 'Unsaved run. Use Save or F5 before quitting. Autosave runs about every 300 s and when you dock, jump or finish a contract.';
  assert.equal(saveLine({ save: {}, meta: {} }), shipped);
  assert.equal(saveLine(withAutosave(undefined)), shipped);
  assert.equal(saveLine(withAutosave(-5)), shipped);
  assert.equal(saveLine(withAutosave('soon')), shipped);
});

test('a saved run and an arena run keep their own lines whatever Autosave says', () => {
  const now = new Date().toISOString();
  assert.equal(saveLine(withAutosave(0, { save: { currentSlot: 'quick' }, meta: { lastSavedAt: now } })), 'Saved just now to the quick slot.');
  assert.equal(saveLine(withAutosave(0, { run: { phase: 'active', kind: 'survival', seed: 7 } })), 'Nothing is kept until you clear this round.');
});

test('a Swarm run says which round a closed window comes back to', () => {
  useCrucibleMetaStorage({ values: new Map(), getItem(k) { return this.values.get(k) ?? null; }, setItem(k, v) { this.values.set(k, v); }, removeItem(k) { this.values.delete(k); } });
  try {
    const run = { phase: 'active', kind: 'survival', seed: 7 };
    assert.equal(writeSwarmResume({
      wave: 3, seed: 7, arenaId: 'arena_foundry', ruleset: 'swarm', ship: { defId: 'ship_mule', loadout: [] },
      run: { wave: 2, credits: 0, telemetry: {} },
    }), true);
    assert.equal(saveLine({ run }), 'Close the game and this run waits at Round 3. End run finishes it.');
    assert.equal(saveLine({ run: { ...run, seed: 8 } }), 'Nothing is kept until you clear this round.', "another run's slot is not this one's");
  } finally { useCrucibleMetaStorage(null); }
});
