// Spine Break outcome queries resolve known containers by row id; they must
// never walk state.entityList (the whole sector) to find six known boxes.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ensureSpineBreakWorksite, spineBreakContainerIdentity, spineBreakContainers, spineBreakOutcome,
} from '../src/missions/spineBreakWorksite.js';

function makeBox(mission, worksite, index, id, data = {}) {
  return {
    id, alive: true, type: 'payload', occupantGeneration: 100 + index,
    data: {
      spineBreakContainer: true, spineBreakMissionId: String(mission.id),
      spineBreakAttempt: worksite.attempt, spineBreakIndex: index,
      spineBreakIdentity: spineBreakContainerIdentity(mission, index, worksite.attempt),
      spineBreakTugIdentity: worksite.tugIdentity, spineBreakTugId: worksite.tugId,
      spineBreakTugGeneration: worksite.tugGeneration, spineId: worksite.spineId,
      authoredLoose: index >= 1, spineLoose: index !== 1, ...data,
    },
  };
}

test('spineBreakContainers direct-gets known rows without touching entityList', () => {
  const mission = {
    id: 'direct-get', type: 'escort', storyTag: 'campaign47a:b4:operation',
    params: { bookScene: 'spine_break' },
  };
  const worksite = ensureSpineBreakWorksite(mission);
  worksite.tugId = 99;
  worksite.tugGeneration = 7;
  const boxes = [
    makeBox(mission, worksite, 0, 10, { authoredLoose: false, spineLoose: false }),
    makeBox(mission, worksite, 1, 11, { spineLoose: false }), // recoupled
    makeBox(mission, worksite, 2, 12), // available, on-spine id
    makeBox(mission, worksite, 3, 13, { spineId: 'spine_other', lostFromSpineId: worksite.spineId }), // available via lost-from
    makeBox(mission, worksite, 4, 14, { spineBreakIdentity: 'bogus' }), // identity failure
    makeBox(mission, worksite, 5, 15), // generation failure below
  ];
  worksite.containers = boxes.map((b) => ({
    index: b.data.spineBreakIndex, id: b.id, generation: b.occupantGeneration,
    attempt: worksite.attempt, spineId: worksite.spineId,
  }));
  worksite.containers[5].generation = 999; // stale generation vs live occupant
  worksite.containers.push({ ...worksite.containers[2] }); // duplicate index: seen once
  const entities = new Map(boxes.map((b) => [b.id, b]));
  entities.set(20, makeBox(mission, worksite, 0, 20)); // valid-looking decoy, no row
  const state = { entities };
  Object.defineProperty(state, 'entityList', {
    get() { throw new Error('entityList must not be walked'); },
  });

  const live = spineBreakContainers(state, mission);
  assert.deepEqual(live.map((b) => b.id), [10, 11, 12, 13]);
  const outcome = spineBreakOutcome(state, mission);
  assert.equal(outcome.liveCount, 4);
  assert.equal(outcome.recoupled, 1);
  assert.equal(outcome.possible, 3); // 1 recoupled + 2 available
  assert.equal(outcome.status, 'pending');

  entities.delete(12); // missing body: excluded, not a crash
  assert.deepEqual(spineBreakContainers(state, mission).map((b) => b.id), [10, 11, 13]);

  boxes[3].data.lostFromSpineId = 'spine_elsewhere'; // spine-instance failure
  assert.deepEqual(spineBreakContainers(state, mission).map((b) => b.id), [10, 11]);
});
