import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseResumeRound, pauseExitConfirmNote, pauseExitSaveFact, swarmRetireBody } from '../src/ui/screens/pause.js';
import { useCrucibleMetaStorage, writeSwarmResume } from '../src/systems/survivalRecords.js';

test('leaving names the save slot in words, not as a bare key', () => {
  const lastSavedAt = new Date().toISOString();
  for (const [currentSlot, words] of [['quick', 'the quick slot'], ['auto', 'autosave'], ['2', 'slot 2']]) {
    assert.equal(pauseExitSaveFact({ save: { currentSlot }, meta: { lastSavedAt } }), `Saved just now to ${words}.`);
  }
  assert.equal(pauseExitSaveFact({ save: { currentSlot: 'quick' }, meta: {} }), 'Loaded the quick slot. Nothing saved this session.');
  assert.equal(pauseExitSaveFact({}), 'Nothing saved this session.');
});

test('leaving keeps a cleared Swarm round for this seed only, retiring discards it', () => {
  useCrucibleMetaStorage({ values: new Map(), getItem(k) { return this.values.get(k) ?? null; }, setItem(k, v) { this.values.set(k, v); }, removeItem(k) { this.values.delete(k); } });
  try {
    const run = { phase: 'active', kind: 'survival', ruleset: 'swarm', seed: 7 };
    assert.equal(swarmRetireBody({ run }), 'Only cleared rounds count.');
    assert.equal(pauseResumeRound({ run }), null);
    assert.equal(pauseExitSaveFact({ run }), 'Leave now and this run is over. Runs keep from round 2.');
    assert.equal(pauseExitSaveFact({ run: { ...run, kind: 'lab' } }), 'This run ends when you leave.');
    assert.equal(writeSwarmResume({
      wave: 3, seed: 7, arenaId: 'arena_foundry', ruleset: 'swarm', ship: { defId: 'ship_mule', loadout: [] },
      run: { wave: 2, credits: 0, telemetry: {} },
    }), true);
    assert.equal(pauseResumeRound({ run }), 3);
    assert.equal(pauseExitSaveFact({ run }), 'Leave now and round 3 starts again when you come back.');
    assert.equal(pauseExitConfirmNote({ run }), pauseExitSaveFact({ run }));
    assert.equal(swarmRetireBody({ run }), 'Retire and see your charges. You cannot come back to this run.');
    assert.equal(swarmRetireBody({ run: { ...run, seed: 8 } }), 'Only cleared rounds count.');
  } finally { useCrucibleMetaStorage(null); }
});
