// gate24: only a tumble the player caused or suffered whooshes, and it whooshes from the hull.
import assert from 'node:assert/strict';
import test from 'node:test';

import { playAuthoredVerbCue } from '../src/audio/combatVerbCues.js';
import { audio } from '../src/audio/audioSystem.js';
import { TABLE_HEARING_FAR_WU } from '../src/render/tabletopPolicy.js';

function makeHost(victimPos = { x: 40, z: 0 }) {
  const played = [];
  const host = {
    rt: {},
    state: {
      playerId: 1,
      entities: new Map([
        [1, { id: 1, pos: { x: 0, z: 0 } }],
        [2, { id: 2, pos: victimPos }],
        [3, { id: 3, pos: { x: 10, z: 10 } }],
      ]),
    },
    _wallClockMs: () => 1000,
    play(recipe, opts) { played.push({ recipe, opts }); return { recipe }; },
  };
  return { host, played };
}

test('an NPC-on-NPC tumble plays nothing', () => {
  const { host, played } = makeHost();
  playAuthoredVerbCue(host, 'combat:tumbled', { attackerId: 3, victimId: 2 });
  assert.equal(played.length, 0);
});

test('a player-caused tumble whooshes at the victim, not at the centre', () => {
  const { host, played } = makeHost({ x: 40, z: -7 });
  playAuthoredVerbCue(host, 'combat:tumbled', { attackerId: 1, victimId: 2 });
  assert.equal(played.length, 1);
  assert.equal(played[0].recipe, 'sfx_tumble_whoosh');
  assert.deepEqual(played[0].opts.position, { x: 40, z: -7 });
});

test('a tumble the player suffers also whooshes', () => {
  const { host, played } = makeHost();
  playAuthoredVerbCue(host, 'combat:tumbled', { attackerId: 2, victimId: 1 });
  assert.equal(played.length, 1);
});

test('a player-caused tumble past the hearing edge is culled by the positional play', () => {
  const far = { x: TABLE_HEARING_FAR_WU + 50, z: 0 };
  const { host } = makeHost(far);
  const real = Object.create(audio);
  real.state = host.state;
  real.rt = { loops: {}, ctx: { currentTime: 0 } };
  let reached = null;
  real.play = function play(recipe, opts) { reached = audio.play.call(this, recipe, opts); return reached; };
  real._wallClockMs = host._wallClockMs;
  const result = playAuthoredVerbCue(real, 'combat:tumbled', { attackerId: 1, victimId: 2 });
  assert.ok(!result, 'a far hull is culled, not played at full gain');
  // Control: the same hull near the player gets past the cull stage (play proceeds past it).
  real.state.entities.get(2).pos = { x: 40, z: 0 };
  let nearReachedCull = false;
  const nearHost = Object.create(real);
  nearHost.play = function play(recipe, opts) { nearReachedCull = true; return { recipe, opts }; };
  playAuthoredVerbCue(nearHost, 'combat:tumbled', { attackerId: 1, victimId: 2 });
  assert.ok(nearReachedCull);
});
