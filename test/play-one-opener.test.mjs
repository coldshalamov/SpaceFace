// PLAY-ONE-OPENER — one opening, one voice, one job at the first dock.
//   1. The rail lines carry the live Rope glyph: '[F] again — let go.' (touch: 'Rope again — let go.').
//   (The two radio voices are pinned in infer-story-rows and b0-one-verb.)
import test from 'node:test';
import assert from 'node:assert/strict';

import { BEATS, taughtVerbLine } from '../src/systems/onboarding.js';

function followup(beatKey, on) {
  return BEATS.find((b) => b.key === beatKey).followups.find((f) => f.on === on).line;
}

test('the let-go line is the live Rope glyph and the verb, on every device', () => {
  const kbm = { input: { promptDevice: 'kbm' }, settings: {} };
  const touch = { input: { promptDevice: 'touch' }, settings: {} };
  const ropeLetGo = followup('rope', 'tether:latched');
  assert.equal(ropeLetGo, 'Rope again — let go.');
  assert.equal(taughtVerbLine(kbm, 'rope:tether:latched', ropeLetGo), '[F] again — let go.');
  assert.equal(taughtVerbLine(touch, 'rope:tether:latched', ropeLetGo), 'Rope again — let go.');
  const raiderLetGo = followup('raider', 'raid:latched');
  assert.equal(taughtVerbLine(kbm, 'raider:raid:latched', raiderLetGo), 'Swing it at the rock. [F] again — let go.');
  assert.equal(taughtVerbLine(touch, 'raider:raid:latched', raiderLetGo), 'Swing it at the rock. Rope again — let go.');
  // A rebind is honoured on the next line.
  const rebound = { input: { promptDevice: 'kbm' }, settings: { controls: { bindings: { tether: ['KeyG'] } } } };
  const line = taughtVerbLine(rebound, 'rope:tether:latched', ropeLetGo);
  assert.match(line, /^\[[^\]]+\] again — let go\.$/);
  for (const beat of BEATS) {
    for (const text of [beat.line, ...(beat.followups || []).map((f) => f.line)]) {
      assert.doesNotMatch(text, /Press the Rope key/, `${beat.key}: the typed key name is gone`);
    }
  }
});
