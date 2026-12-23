// The round's title card: two strings, in every room, and only the run plate steps aside for it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SWARM_JUICE_CSS, swarmEpisodeTitle } from '../src/ui/swarmJuiceHud.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';

test('a round is billed by its course name in its room, and its number', () => {
  for (const arenaId of ['helios_core', 'lagrange_crucible', 'cryo_drift']) {
    for (const wave of [1, 6, 11, 21, 30]) {
      assert.deepEqual({ ...swarmEpisodeTitle(wave, arenaId) },
        { name: swarmCourseFor(wave, arenaId).name, kicker: `Round ${wave}` });
    }
  }
  assert.ok(swarmEpisodeTitle(37, 'helios_core', 4242).name, 'past the course a round still has a name');
});

test('each room cuts the card in its own colour, and the run plate yields to it', () => {
  for (const arenaId of ['lagrange_crucible', 'cryo_drift']) {
    assert.ok(SWARM_JUICE_CSS.includes(`.sf-sj[data-arena="${arenaId}"]`), arenaId);
  }
  assert.match(SWARM_JUICE_CSS, /\.sf-swhud__round\.is-titled \{ visibility:hidden; \}/);
});
