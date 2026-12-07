// The first dock opens the board for a stranger; the dock where the three offers are posted lands on
// the Concourse, with the Getting Started strip up (it names Jobs) and no auto-opened board.
import test from 'node:test';
import assert from 'node:assert/strict';

import { firstDockHandoffVisible, stationArrivalDestination } from '../src/presentation/stationBerthStage.js';

const job47a = { id: 'm47a', status: 'active', storyTag: 'campaign47a:b0:recovery' };
const deskJob = { id: 'd1', status: 'active', storyTag: null };
const stateWith = (beatDoneAt, active) => ({ onboarding: { active: true, finished: false, beatDoneAt },
  story: { beatIndex: 0 }, missions: { active } });

test('very first dock: the stranger lands on the board', () => {
  assert.equal(stationArrivalDestination(stateWith({}, [job47a]), 'station_helios'), 'contracts');
});

test('the choice dock: Concourse, strip up, board not opened, while only the installed 47-A is held', () => {
  const s = stateWith({ dock: 12 }, [job47a]);
  assert.equal(firstDockHandoffVisible(s, 'station_helios'), true, 'the strip names Jobs');
  assert.equal(stationArrivalDestination(s, 'station_helios'), 'concourse', 'Jobs is not auto-opened');
});

test('a desk job in hand, or the choice made, retires the strip', () => {
  assert.equal(firstDockHandoffVisible(stateWith({ dock: 12 }, [job47a, deskJob]), 'station_helios'), false);
  assert.equal(firstDockHandoffVisible(stateWith({ dock: 12, choice: 30 }, [job47a]), 'station_helios'), false);
});
