import test from 'node:test';
import assert from 'node:assert/strict';
import { taughtVerbLine } from '../src/systems/onboarding.js';
import { CONTRACT_47A_B0_TAG } from '../src/systems/missionShared.js';

const LINE = 'Helios. Dock when close.';
test('dock rail line names the 47-A errand only when the sample is aboard', () => {
  const aboard = { missions: { active: [{ storyTag: CONTRACT_47A_B0_TAG, params: { sampleRecovered: true } }] } };
  assert.equal(taughtVerbLine(aboard, 'dock', LINE), 'Bring the 47-A sample to Helios. Dock when close.');
  assert.equal(taughtVerbLine({ missions: { active: [] } }, 'dock', LINE), LINE);
  assert.equal(taughtVerbLine({}, 'dock', LINE), LINE);
});
