import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState } from '../src/core/runState.js';
import {
  applyDomainPathUpdate,
  configureDomainMirroring,
  createDomainDiffer,
  createDomainMirroringProfile,
} from '../src/sim/runtime/simReadModel.js';

function runAtShop() {
  const run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  run.phase = 'draft';
  run.wave = 1;
  run.arenaId = 'helios_core';
  run.credits = 350;
  run.arenaMutators = [];
  run.modifiers = [];
  run.telemetry = { ...(run.telemetry || {}), swarmStake: 'contender', threats: [] };
  return run;
}

test('domain wire publishes the merged Bench purchase snapshot', async () => {
  configureDomainMirroring(createDomainMirroringProfile('station'));
  const sourceRun = runAtShop();
  sourceRun.phase = 'refit';
  sourceRun.wave = 10;
  const sourceState = {
    run: sourceRun,
    survivalDraftPublic: {
      offers: [], wave: sourceRun.wave, notice: null,
      reroll: { open: true, credits: sourceRun.credits },
      preparation: null, generation: 0, refitRows: [],
    },
  };
  const differ = createDomainDiffer();
  const roots = new Map();
  const applyWire = (updates) => {
    for (const update of structuredClone(updates)) applyDomainPathUpdate(roots, update);
  };
  applyWire(differ.diff(sourceState, 0).updates);

    // Worker-side result publication replaces the detached public snapshot. Mirror the
    // production host hook by invoking the same differ API here: only existing run descendants
    // are invalidated, so changed canonical planner inputs can accompany this result pass.
    sourceRun.credits = 214;
    sourceRun.telemetry.swarmStake = 'exhibition';
    sourceRun.modifiers = [{ kind: 'weapon', offerId: 'throw', verb: 'Throw', defId: 'wpn_concussion_cannon_m', wave: 1 }];
    sourceState.survivalDraftPublic = {
      ...sourceState.survivalDraftPublic,
      notice: 'Patched +20 hull.',
      reroll: { open: true, credits: 214 },
      offers: [], refitRows: [],
    };
    assert.ok(differ.invalidateSubtree('run') > 0, 'shop result invalidates existing run descendants only');
    const resultPass = differ.diff(sourceState, 1);
    const resultUpdates = structuredClone(resultPass.updates);
    const resultPaths = new Set(resultUpdates.map((update) => update.segs.join('.')));
    for (const path of ['survivalDraftPublic', 'run.credits', 'run.telemetry', 'run.modifiers']) {
      assert.ok(resultPaths.has(path), `${path} accompanies the same component result pass`);
    }
    applyWire(resultUpdates);

    const mirroredRun = roots.get('run');
    const mirroredDraft = roots.get('survivalDraftPublic');
    assert.equal(mirroredRun.credits, 214);
    assert.equal(mirroredRun.telemetry.swarmStake, 'exhibition');
    assert.equal(mirroredRun.modifiers[0].defId, 'wpn_concussion_cannon_m');
    assert.equal(mirroredDraft.reroll.credits, 214);

});
