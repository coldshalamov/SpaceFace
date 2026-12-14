import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createCareerLaddersSystem } from '../src/careers/ladders/careerLadders.js';
import { createLiveCareerLadderBranchesSystem } from '../src/careers/ladders/liveCareerLadderBranches.js';
import { HUNTER_LADDER_STEP_IDS } from '../src/careers/ladders/hunterLadderDefs.js';

for (const [stepId, choiceId, text] of [
  ['capture_window', 'capture', 'Disable the mark first, then take them in.'],
  ['ledger_choice', 'file_law', 'File with law at a military dock.'],
  ['ledger_choice', 'sell_dark', 'Sell dark at a black-market dock.'],
]) {
  test(`mission log explains a refused ${choiceId} without committing the choice`, () => {
    const state = createGameState(7219);
    const bus = createBus();
    const ladders = createCareerLaddersSystem();
    const ctx = { state, bus, ladders };
    ladders.init(ctx);
    createLiveCareerLadderBranchesSystem().init(ctx);
    const stepIndex = HUNTER_LADDER_STEP_IDS.indexOf(stepId);
    assert.ok(ladders.accept('hunter', { stepIndex, ignorePrereqs: true }).ok);
    state.ui.docked = true;
    state.ui.dockedStationId = 'station_helios';
    const warnings = [];
    bus.on('toast', p => warnings.push(p));
    bus.emit('career:ladder:choose', { careerId: 'hunter', choiceId });

    assert.deepEqual(warnings, [{ text, kind: 'warn', ttl: 3.5, channel: 'missionLog' }]);
    const hunter = state.careers.ladders.hunter;
    assert.equal(hunter.stepId, stepId);
    assert.equal(hunter.steps[stepId].choiceId, null);
  });
}
