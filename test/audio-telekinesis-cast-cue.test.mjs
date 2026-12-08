// The telekinesis throw has a voice: a cast that actually flung bodies (thrown > 0) plays the
// massline throw recipe through the semantic cue path; a whiff (thrown 0 — nothing caught, no
// charge spent) stays silent. Pure routing characterization: the AudioContext is never created.
import assert from 'node:assert/strict';
import test from 'node:test';

import { audio } from '../src/audio/audioSystem.js';

function hostWith(played = []) {
  const host = Object.create(audio);
  host.state = { simTime: 10, tick: 600 };
  host.play = (recipeId, opts) => { played.push({ recipeId, opts }); return null; };
  return host;
}

test('a cast that threw bodies plays the massline throw recipe', () => {
  const played = [];
  const host = hostWith(played);
  host._onTelekinesisCast({ thrown: 2, tick: 600, dir: { x: 1, z: 0 } });
  assert.equal(played.length, 1);
  assert.equal(played[0].recipeId, 'sfx_massline_throw');
});

test('a whiffed cast (thrown 0 or missing) stays silent', () => {
  const played = [];
  const host = hostWith(played);
  host._onTelekinesisCast({ thrown: 0, tick: 600, dir: { x: 1, z: 0 } });
  host._onTelekinesisCast({ tick: 600 });
  host._onTelekinesisCast(null);
  host._onTelekinesisCast(undefined);
  assert.equal(played.length, 0);
});
