import test from 'node:test';
import assert from 'node:assert/strict';
import { engineBedUpdates } from '../src/audio/engineBedUpdates.js';
import { readPublishedThrottle } from '../src/audio/elementaryVoices.js';

function host() {
  const log = [];
  const player = { alive: true, flags: {} };
  return { log, player, ...engineBedUpdates,
    rt: { loops: {}, ctx: { currentTime: 0 } },
    state: { mode: 'flight', playerId: 1, entities: new Map([[1, player]]), input: { moveX: 0 } },
    play: (id) => log.push(`play ${id}`),
    _startLoopVoice: (id) => { log.push(`start ${id}`); return { gain: { gain: {} } }; },
    _endLoopVoice: () => log.push('end'),
    _setParam: (param, value) => { param.value = value; } };
}

test('a held key cannot hiss through a disabled drive, coast, or the Saucer field', () => {
  const h = host();
  h.state.input.moveX = 1;
  const a = h.player._nozzleControl = { driveId: 'drive_reaction_m', lateral: 68, manual: { lateral: 68 }, disabled: true };
  h._updateSideJets();
  assert.equal(readPublishedThrottle(h.state.input, h.player), 0);
  a.disabled = false;
  a.lateral = 0;
  h._updateSideJets();
  assert.equal(readPublishedThrottle(h.state.input, h.player), 0);
  a.lateral = 68;
  h.player.data = { defId: 'ship_saucer' };
  h._updateSideJets();
  assert.deepEqual(h.log, []);
  h.player.data.defId = 'ship_kestrel';
  h.state.input.moveX = 0;
  a.lateral = -8;
  a.manual.lateral = 0;
  a.assist = { lateral: -8 };
  h._updateSideJets();
  assert.deepEqual(h.log, ['start sfx_rcs_hiss'], 'real correction, no second manual bite');
  a.lateral = 0;
  h._updateSideJets();
  assert.deepEqual(h.log, ['start sfx_rcs_hiss', 'end']);
});

test('a held slide hisses either way, follows how hard it is pushed, and stops with the key', () => {
  const h = host();
  h._updateSideJets();
  assert.deepEqual(h.log, [], 'straight flight has no side jets');
  h.state.input.moveX = -1;
  for (let i = 0; i < 30; i++) h._updateSideJets();
  assert.deepEqual(h.log, ['start sfx_rcs_hiss', 'play sfx_brake_bite'], 'one voice and one bite per slide');
  const full = h.rt.loops.sideJets.gain.gain.value;
  h.state.input.moveX = 0.4;
  h._updateSideJets();
  assert.ok(h.rt.loops.sideJets.gain.gain.value < full, 'a part push is quieter');
  h.state.input.moveX = 0;
  h._updateSideJets();
  assert.equal(h.rt.loops.sideJets, undefined);
  assert.equal(h.log.at(-1), 'end');
});

test('a paused, docked or destroyed ship has no side jets', () => {
  for (const stop of [(h) => { h.rt._paused = true; }, (h) => { h.player.flags.docked = true; }, (h) => { h.player.alive = false; }]) {
    const h = host();
    h.state.input.moveX = 1;
    h._updateSideJets();
    stop(h);
    h._updateSideJets();
    assert.equal(h.rt.loops.sideJets, undefined);
  }
});
