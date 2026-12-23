// The Swarm door's trick loop is heard: the Rope takes the load, lets go and hits, in step with the picture.
import assert from 'node:assert/strict';
import test from 'node:test';

import { AUDIO_RECIPE_BY_ID } from '../src/audio/audioSystem.js';
import { doorSounds } from '../src/ui/orrery/swarmDoorDemo.js';
import { DOOR_MOVES } from '../src/ui/orrery/swarmDoorMoves.js';

test('every hull on the door is heard hitting something, and a roped one is heard straining and letting go first', () => {
  for (const [hull, move] of Object.entries(DOOR_MOVES)) {
    const rows = doorSounds(move);
    const times = (id) => rows.filter((row) => row[1] === id).map((row) => row[0]);
    const hits = times('sfx_throw_impact_medium');
    assert.equal(hits.length, new Set(move.wasps.map((w) => w[2]).filter(Boolean)).size, hull);
    assert.ok(hits.length, `${hull} hits something`);
    assert.equal(times('sfx_rope_release_snap').length, move.rope ? 1 : 0, hull);
    if (move.rope) assert.ok(times('sfx_tether_strain_creak')[0] < times('sfx_rope_release_snap')[0], hull);
    for (const [at, id, gain] of rows) {
      assert.ok(AUDIO_RECIPE_BY_ID[id], id);
      assert.ok(at > 0 && at < 4.3, `${hull} ${id} inside the move`);
      assert.ok(gain > 0 && gain <= 0.4, 'under the door music');
    }
  }
});

test('a hit held by the picture is held by the sound: the third contact waits for the first two stops', () => {
  const rows = doorSounds({ wasps: [[0, 0, 1], [0, 0, 2], [0, 0, 3]] });
  assert.deepEqual(rows.map((row) => Math.round(row[0] * 1000)), [1000, 2085, 3170]);
});
