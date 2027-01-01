import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseBonusLine, pauseResumeRound, pauseExitConfirmNote, pauseExitSaveFact, swarmRetireBody } from '../src/ui/screens/pause.js';
import { useCrucibleMetaStorage, writeSwarmResume } from '../src/systems/survivalRecords.js';

test('the pause brief shows only live Swarm bonuses and rounds up the final second', () => {
  const clocks = { heldAt: 10, heavy_hands: 10.2, double_scrap: 20, magnet: 12 };
  const state = { run: { ruleset: 'swarm' }, simTime: 13, fields: { swarmDropClocks: clocks } };
  assert.equal(pauseBonusLine(state), 'Heavy Hands\u00a01s · Double Scrap\u00a010s');
  assert.equal(pauseBonusLine({ ...state, run: null }), '');
  assert.equal(pauseBonusLine({ ...state, fields: {} }), '');
});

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
    const run = { phase: 'active', kind: 'survival', ruleset: 'swarm', seed: 7, credits: 12, telemetry: { scrapEarned: 1550, swarmPurse: 8 } };
    assert.equal(swarmRetireBody({ run }), 'Keep 1550 Scrap. This run will be unranked.');
    assert.equal(pauseResumeRound({ run }), null);
    assert.equal(pauseExitSaveFact({ run }), 'Clear a round to save a checkpoint.');
    assert.equal(pauseExitSaveFact({ run: { ...run, kind: 'lab' } }), 'This run ends when you leave.');
    assert.equal(writeSwarmResume({
      wave: 3, seed: 7, arenaId: 'arena_foundry', ruleset: 'swarm', ship: { defId: 'ship_mule', loadout: [] },
      run: { wave: 2, credits: 0, telemetry: { scrapEarned: 1240, swarmPurse: 8 } },
    }), true);
    assert.equal(pauseResumeRound({ run }), 3);
    assert.equal(pauseResumeRound({ run: { ...run, telemetry: { swarmPurse: 9 } } }), null);
    assert.equal(pauseExitSaveFact({ run: { ...run, telemetry: { scrapEarned: 1240 } } }),
      'Leave to resume at round 3 with 1240 Scrap earned.');
    assert.equal(pauseExitSaveFact({ run }), 'Leave to restart round 3 with 1240 Scrap earned. Lose 310 Scrap.');
    assert.equal(pauseExitConfirmNote({ run }), pauseExitSaveFact({ run }));
    assert.equal(swarmRetireBody({ run }), 'Keep 1550 Scrap. This run will be unranked.');
    assert.equal(swarmRetireBody({ run: { ...run, seed: 8 } }), 'Keep 1550 Scrap. This run will be unranked.');
  } finally { useCrucibleMetaStorage(null); }
});

test('End run counts earned Scrap and Threats but never pays practice', () => {
  const run = { kind: 'survival', phase: 'active', ruleset: 'swarm', credits: 2,
    telemetry: { scrapEarned: 100, threats: ['thick_pack'] } };
  assert.equal(swarmRetireBody({ run }), 'Keep 112 Scrap. This run will be unranked.');
  assert.equal(swarmRetireBody({ run: { ...run, practice: true } }), 'This run earns no Scrap.');
  assert.equal(swarmRetireBody({ run: { ...run, recordRules: { mode: 'practice' } } }), 'This run earns no Scrap.');
});
