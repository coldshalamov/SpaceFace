import test from 'node:test';
import assert from 'node:assert/strict';
import { taughtVerbLine } from '../src/systems/onboarding.js';
import { CONTRACT_47A_B0_TAG } from '../src/systems/missionShared.js';
import { defaultSettings } from '../src/core/defaultSettings.js';
import { verbBindingLabel } from '../src/onboarding/verbSpeech.js';

const LINE = 'Dock at Helios Station.';
test('dock rail line names the 47-A errand only when the sample is aboard', () => {
  const aboard = { missions: { active: [{ storyTag: CONTRACT_47A_B0_TAG, params: { sampleRecovered: true } }] } };
  assert.equal(taughtVerbLine(aboard, 'dock', LINE), 'Bring the 47-A sample to Helios Station.');
  assert.equal(taughtVerbLine({ missions: { active: [] } }, 'dock', LINE), LINE);
  assert.equal(taughtVerbLine({}, 'dock', LINE), LINE);
});

test('a secured sample is still the errand, a lost one is not', () => {
  const tug = (phase) => ({ missions: { active: [{ storyTag: CONTRACT_47A_B0_TAG,
    params: { sampleRecovered: true, blackLineTug: { phase } } }] } });
  assert.equal(taughtVerbLine(tug('won'), 'dock', LINE), 'Bring the 47-A sample to Helios Station.');
  assert.equal(taughtVerbLine(tug('lost'), 'dock', LINE), LINE);
});

// A pad is where the line finds a live dock control; the keyboard has no 'dock' input action.
test('both dock lines name the live pad control', () => {
  const state = { settings: defaultSettings(), input: { promptDevice: 'gamepad' }, missions: { active: [] } };
  const key = verbBindingLabel(state, 'dock');
  assert.ok(key, 'the pad binds dock on a fresh profile');
  assert.equal(taughtVerbLine(state, 'dock', LINE), `${LINE} Press ${key} to fly to Helios Station.`);
  state.missions.active.push({ storyTag: CONTRACT_47A_B0_TAG, params: { sampleRecovered: true } });
  assert.equal(taughtVerbLine(state, 'dock', LINE),
    `Bring the 47-A sample to Helios Station. Press ${key} to fly there.`);
});
