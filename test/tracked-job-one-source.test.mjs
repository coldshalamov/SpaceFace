// The installed 47-A is the player's job on every surface: the pause brief, the Getting Started strip,
// the departure readout and the station Jobs door all read the one job reader (src/ui/trackedJob.js).
import test from 'node:test';
import assert from 'node:assert/strict';

import { activeJobs, trackedJob } from '../src/ui/trackedJob.js';
import { objectiveLines } from '../src/ui/kit/objectiveLines.js';
import { departureReadinessChips, firstDockHandoffSteps } from '../src/ui/station/stationDepartureModel.js';
import { activeMissionCount } from '../src/ui/station/stationMissionModel.js';

const job47a = () => ({ id: 'm47a', status: 'active', type: 'delivery', storyTag: 'campaign47a:b0:recovery',
  title: 'Bring back the 47-A sample', objectiveProgress: 0, objectiveTarget: 1 });
const fresh = (ui = {}) => ({
  meta: { seed: 4242 }, playerId: 1,
  player: { heat: 0, cargo: { capVolume: 20, usedVolume: 0, items: {} } },
  entities: new Map([[1, { id: 1, hull: 100, hullMax: 100 }]]),
  fuel: { current: 20, max: 20 },
  missions: { active: [job47a()] },
  onboarding: { beatDoneAt: {} },
  ui,
});

test('one reader: an installed 47-A is an active job, and the pinned one is the tracked job', () => {
  assert.equal(activeJobs(fresh()).length, 1);
  assert.equal(trackedJob(fresh()), null, 'unpinned');
  assert.equal(trackedJob(fresh({ trackedMissionId: 'm47a' })).id, 'm47a');
  assert.equal(activeMissionCount(fresh()), 1);
});

test('the pause brief never says there is no contract while 47-A is installed', () => {
  assert.doesNotMatch(objectiveLines(fresh()).objective, /NO ACTIVE CONTRACT/);
  assert.match(objectiveLines(fresh({ trackedMissionId: 'm47a' })).objective, /^TRACKED · /);
});

test('the departure readout counts 47-A as a job, not as an empty board', () => {
  const chip = departureReadinessChips(fresh()).find((row) => row.label === 'Track');
  assert.ok(chip, 'a Track chip is shown');
  assert.match(chip.text, /untracked job/);
  const tracked = departureReadinessChips(fresh({ trackedMissionId: 'm47a' })).find((row) => row.label === 'Track');
  assert.match(tracked.text, /47-A/);
});

test('the Getting Started jobs step still asks for a desk job while only the installed 47-A is held', () => {
  const step = firstDockHandoffSteps(fresh()).find((s) => s.key === 'missions');
  assert.equal(step.done, false, 'the installed 47-A is not a job taken from the board');
  assert.match(step.text, /Accept a/);
  const taken = fresh();
  taken.missions.active.push({ id: 'desk1', status: 'active', type: 'cargo_delivery', title: 'Haul', objectiveProgress: 0, objectiveTarget: 1 });
  assert.equal(firstDockHandoffSteps(taken).find((s) => s.key === 'missions').done, true);
});

test('during the tutorial rail Pause names the lesson step first and 47-A as background work', () => {
  const state = fresh({ trackedMissionId: 'm47a' });
  state.onboarding = { active: true, finished: false, beatDoneAt: {} };
  state.nav = { waypoint: { kind: 'nav', onboarding: true, label: 'Rope the loose rock.', pos: { x: 10, z: 10 } } };
  const lines = objectiveLines(state);
  assert.match(lines.objective, /Rope the loose rock/, 'the HUD shows this step, so Pause leads with it');
  assert.equal(lines.next, 'Background contract: Bring back the 47-A sample');
  assert.equal(activeMissionCount(state), 0, 'the unassigned opening contract is not counted as chosen work');

  state.onboarding.finished = true;
  state.onboarding.active = false;
  assert.match(objectiveLines(state).objective, /^TRACKED · /);
  assert.equal(activeMissionCount(state), 1, 'once the rail finishes, 47-A is the job');

  state.onboarding.finished = false;
  state.onboarding.active = true;
  state.nav.waypoint.onboarding = false;
  const offLesson = objectiveLines(state);
  assert.equal(offLesson.next, 'Background contract: Bring back the 47-A sample');
  assert.doesNotMatch(offLesson.objective, /^TRACKED · /);
  state.missions.active.push({ id: 'desk1', status: 'active', type: 'cargo_delivery', title: 'Haul', objectiveProgress: 0, objectiveTarget: 1 });
  state.ui.trackedMissionId = 'desk1';
  assert.match(objectiveLines(state).objective, /^TRACKED · Haul/, 'a real desk job still owns the tracked line');
});
