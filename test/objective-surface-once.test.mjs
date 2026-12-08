import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameInstruction, paintTutorialTrackerCaption } from '../src/ui/hud.js';

function stateWith(text) {
  return {
    mode: 'flight', simTime: 5, settings: {},
    onboarding: { active: true, finished: false, trackerCaptions: [{ startAtS: 0, endAtS: 99, text }] },
  };
}

test('same instruction ignores case, trailing punctuation and spacing', () => {
  assert.equal(isSameInstruction('Rope the loose rock.', 'rope  the loose rock'), true);
  assert.equal(isSameInstruction('Rope the loose rock.', 'Throw the rock'), false);
  assert.equal(isSameInstruction('', ''), false);
});

test('a caption that repeats the objective steps aside; a different one stays', () => {
  const el = { style: {}, classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } }, textContent: '' };
  assert.equal(paintTutorialTrackerCaption(el, stateWith('Rope the loose rock.'), 'Rope the loose rock'), false);
  assert.equal(paintTutorialTrackerCaption(el, stateWith('Hold F to tether.'), 'Rope the loose rock'), true);
});
