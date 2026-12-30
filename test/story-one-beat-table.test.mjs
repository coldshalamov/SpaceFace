// The story spine keeps one table of beat titles and objectives and one row per side. The HUD
// marker, the spoken hint, the campaign record and the endings must all say the same thing.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { STORY_BEATS, STORY_BRANCH_INTROS } from '../src/data/missions.js';
import { missions as missionsProto } from '../src/systems/missions.js';
import {
  BEAT_HINT, BRANCH_CHAIN_COUNT, BRANCH_CHAIN_TYPE, storyBeatTitle,
} from '../src/systems/missionShared.js';
import {
  BRANCH_CHAIN, beatDefAt, branchFactionId, describeBranchRepDeltas,
} from '../src/story/campaign47a/index.js';
import { BRANCH_FACTION as ENDING_BRANCH_FACTION } from '../src/story/endings/index.js';

function harness() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.settings.gameplay.tutorialHints = false;
  state.onboarding = { active: false, finished: true };
  const bus = createBus();
  const reps = [];
  const said = [];
  bus.on('faction:repDelta', (p) => reps.push(p));
  const missions = Object.assign({}, missionsProto);
  missions.init({ state, bus, helpers: { voice: { say: (row) => { said.push(row.text); return true; } } },
    registry: { get: () => null } });
  missions.newGame();
  return { state, missions, reps, said };
}

test('every beat says the same title and objective wherever the story is read', () => {
  assert.equal(STORY_BEATS.length, 8);
  for (const beat of STORY_BEATS) {
    const record = beatDefAt(beat.beat);
    assert.equal(record.id, beat.id);
    assert.equal(record.title, beat.title, `beat ${beat.beat} title`);
    assert.equal(record.objective, beat.objective, `beat ${beat.beat} objective`);
    assert.equal(storyBeatTitle(beat), beat.title);
    assert.equal(BEAT_HINT[beat.beat], `${beat.title}: ${beat.objective}`, `beat ${beat.beat} spoken hint`);
  }
});

test('advancing a beat speaks the new beat\'s own objective', () => {
  for (const from of STORY_BEATS.slice(0, -1)) {
    const h = harness();
    h.state.story.beatIndex = from.beat;
    h.said.length = 0;
    h.missions._advanceStory(from);
    const next = STORY_BEATS[from.next];
    assert.ok(h.said.some((line) => line.endsWith(`${next.title}: ${next.objective}`)), `into beat ${next.beat}`);
  }
});

test('picking a side moves the same two factions the choice screen promised', () => {
  for (const row of STORY_BRANCH_INTROS) {
    const h = harness();
    h.state.story.beatIndex = 4;
    h.state.story.flags.pick_a_side_pending = row.branch;
    h.reps.length = 0;
    assert.equal(h.missions._settleContract47aB4Branch({ factionId: row.factionId, params: {} }, row.branch, false), true);
    const promised = describeBranchRepDeltas(row.branch);
    assert.deepEqual(h.reps.map((r) => [r.factionId, r.delta]), [
      [promised.chosen.factionId, promised.chosen.delta],
      [promised.opposing.factionId, promised.opposing.delta],
    ], row.branch);
    assert.equal(new Set(h.reps.map((r) => r.factionId)).size, 2);
  }
});

test('missions, the campaign record and the endings agree on each side\'s faction and chain', () => {
  for (const { branch, factionId } of STORY_BRANCH_INTROS) {
    assert.equal(branchFactionId(branch), factionId);
    assert.equal(ENDING_BRANCH_FACTION[branch], factionId);
    assert.equal(BRANCH_CHAIN[branch].missionType, BRANCH_CHAIN_TYPE[branch]);
    assert.equal(BRANCH_CHAIN[branch].count, BRANCH_CHAIN_COUNT[branch]);
    assert.ok(BRANCH_CHAIN[branch].count > 0);
  }
});
