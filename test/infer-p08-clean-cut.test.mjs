// SFQ-I010 — a clean cut must not play the tether snap. A real overload still does.
//
//   node --test test/infer-p08-clean-cut.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { vfx } from '../src/render/vfx.js';

const SEED = 4242;

function snapHarness() {
  const player = {
    id: 'player', type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 10, z: 0 }, rot: 0, radius: 9,
  };
  const target = {
    id: 'rock', type: 'asteroid', alive: true,
    pos: { x: 80, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12,
  };
  const entities = new Map([[player.id, player], [target.id, target]]);
  const cues = [];
  const harness = Object.create(vfx);
  harness._scene = {};
  harness.state = { playerId: player.id, rng: () => 0.5, simTime: 0 };
  harness.helpers = { player: () => player };
  harness._tetherCable = {
    fade: 1,
    wasActive: true,
    lastSourceId: player.id,
    lastTargetId: target.id,
    lastAttachmentId: 'att-1',
    lastRemote: false,
    endpointScratch: {},
  };
  harness._burst = 1;
  harness._c0 = { set() { return this; } };
  harness._c1 = { set() { return this; } };
  harness._emitJuiceCue = (id) => { cues.push(id); };
  harness._ent = (id) => entities.get(id) || null;
  harness._spawnParticle = () => {};
  harness._spawnSprite = () => {};
  harness._flashLight = () => {};
  return { harness, cues };
}

function present(reason, remote = false) {
  const { harness, cues } = snapHarness();
  harness._tetherCable.lastRemote = remote;
  const handled = harness._onTetherSnap({
    targetId: 'rock',
    attachmentId: 'att-1',
    reason,
  });
  return { handled, fade: harness._tetherCable.fade, cues };
}

test('a clean cut does not play the snap, and an overload does (seed 4242)', () => {
  const clean = present('cut');
  const released = present('release');
  const snap = present('overload');
  // Nobody publishes a release for a bridle, so its cut has to end the drawn line here.
  const bridle = present('tether_cut', true);
  assert.equal(present('tether_cut').handled, false, 'the pilot\'s own cut waits for its release receipt');
  for (const [name, letGo] of [['cut', clean], ['release', released], ['bridle cut', bridle]]) {
    assert.ok(!letGo.cues.includes('presentation.tether.break'), `a plain ${name} is not a snap`);
    assert.equal(letGo.fade, 0, `the line leaves with the ${name}`);
  }
  assert.equal(snap.handled, true, 'an overload still plays the snap');
  assert.equal(snap.fade, 0);
  assert.ok(snap.cues.includes('presentation.tether.break'));
});
