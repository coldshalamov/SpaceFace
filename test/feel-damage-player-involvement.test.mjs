import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { feel } from '../src/render/feel.js';

function feelHost(playerId = 1) {
  const traumas = [];
  const kicks = [];
  const holds = [];
  const player = playerId == null ? null : { id: playerId, pos: { x: 0, z: 0 } };
  const state = {
    mode: 'flight',
    playerId,
    timeScale: 1,
    settings: { video: { motionReduce: false } },
    ui: { screenStack: [], docked: false },
    entities: player ? new Map([[playerId, player]]) : new Map(),
    render: {
      cameraCtrl: {
        addTrauma: (value) => traumas.push(value),
        impactKick: (dirX, dirZ, magnitude) => kicks.push({ dirX, dirZ, magnitude }),
        hold: (seconds) => { holds.push(seconds); return true; },
      },
    },
  };
  const bus = createBus();
  const effects = createTimeEffects(state);
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => null;
  host._updateSpeedLines = () => {};
  host.init({ state, bus, timeEffects: effects });
  return { state, bus, effects, host, traumas, kicks, holds };
}

// A heavy authored shot travelling +X — under the old law a player-caused receipt resolved a
// directional camera kick from it. del-feel-zombie deleted that channel: a player-caused hit
// lands with no response at all (the target's own feel ladder is the target's, not the aim's).
const HEAVY_PLAYER_SHOT = { weaponId: 'wpn_concussion_cannon_m', approach: { x: 1, z: 0 } };

const receipts = [
  { brokeShield: true, amount: 60 },
  { amount: 60 },
  { amount: 8, killing: true },
  { hullHit: true, amount: 60 },
  { armorHit: true, amount: 60 },
];

for (const receipt of receipts) {
  test(`NPC-only damage leaves flight time and camera alone: ${JSON.stringify(receipt)}`, () => {
    const { state, bus, effects, host, traumas } = feelHost();
    // Repeated off-screen combat must not keep renewing a global time dip while UI animates.
    for (let frame = 0; frame < 60; frame += 1) {
      bus.emit('combat:damage', { attackerId: 8, targetId: 9, ...receipt });
      assert.equal(state.timeScale, 1);
      assert.deepEqual(effects.describeRequests(), {});
      host.frame(1 / 60, state);
    }
    assert.equal(host._fovPunch, 0);
    assert.deepEqual(traumas, []);
  });
}

test('a hit on the player keeps its wash and edge pulse and asks the camera for nothing', () => {
  for (const participants of [
    { attackerId: 8, targetId: 1 },
    { attackerId: 8, targetId: 9, isPlayer: true },
  ]) {
    const { state, bus, effects, host, traumas, kicks } = feelHost();
    bus.emit('combat:damage', { ...participants, brokeShield: true, amount: 60 });
    assert.equal(state.timeScale, 1, 'the shield-break beat is presentation only');
    assert.equal(host._fovPunch, 0, 'HARMONY-FIX 5: a hit on the player never punches the FOV');
    assert.deepEqual(traumas, [], 'del-feel-zombie: feel makes no trauma call at all');
    assert.deepEqual(kicks, [], 'the directional kick belongs to the own-shot path, not to getting hit');
    assert.deepEqual(effects.describeRequests(), {});
    host.frame(0.05, state);
    assert.equal(state.timeScale, 1);
    assert.deepEqual(effects.describeRequests(), {});
  }

  // The player's own shield break: NO response at all. The old directional kick + bounded hold
  // is deleted — the aim is felt on the weapon and the target, never on the view.
  const { state, bus, effects, host, traumas, kicks, holds } = feelHost();
  bus.emit('combat:damage', { attackerId: 1, targetId: 8, brokeShield: true, amount: 60, ...HEAVY_PLAYER_SHOT });
  assert.equal(state.timeScale, 1, 'the shield-break answer is presentation only');
  assert.equal(host._fovPunch, 0, 'a player-caused shield break adds no FOV punch');
  assert.deepEqual(traumas, [], 'a player-caused shield break adds no screen shake');
  assert.deepEqual(kicks, [], 'del-feel-zombie: a player-fired shot answers with nothing');
  assert.deepEqual(holds, [], 'and no camera hold');
  assert.deepEqual(effects.describeRequests(), {});
  host.frame(0.05, state);
  assert.equal(state.timeScale, 1);
  assert.deepEqual(effects.describeRequests(), {});
});

test('large hits on the player stay presentation-only; player-fired hits answer with nothing', () => {
  for (const receipt of receipts.slice(1)) {
    // Getting hit: the vignette ladder (pinned in feel-live-channels); the camera gets nothing.
    {
      const { state, bus, host, kicks, traumas } = feelHost();
      bus.emit('combat:damage', { attackerId: 8, targetId: 1, ...receipt });
      assert.equal(state.timeScale, 1, 'no damage beat may ever write the clock');
      assert.equal(host._fovPunch, 0, 'HARMONY-FIX 5: a hit on the player never punches the FOV');
      assert.deepEqual(kicks, [], 'getting hit never takes the player-shot kick');
      assert.deepEqual(traumas, [], 'del-feel-zombie: no trauma call on a hit');
      host.frame(0.1, state);
      assert.equal(state.timeScale, 1);
    }

    // Dealing it: the player's own shot is silent on FOV / trauma / kick / hold.
    {
      const { state, bus, host, traumas, kicks, holds } = feelHost();
      bus.emit('combat:damage', { attackerId: 1, targetId: 8, ...receipt, ...HEAVY_PLAYER_SHOT });
      assert.equal(state.timeScale, 1, 'no damage beat may ever write the clock');
      assert.equal(host._fovPunch, 0, 'a player-fired shot adds no FOV punch');
      assert.deepEqual(traumas, [], 'a player-fired shot adds no screen shake');
      assert.deepEqual(kicks, [], 'del-feel-zombie: a player-fired shot answers with nothing');
      assert.deepEqual(holds, [], 'and no camera hold');
      host.frame(0.1, state);
      assert.equal(state.timeScale, 1);
    }
  }
});

test('missing player and receipt IDs cannot accidentally identify a player hit', () => {
  const { state, bus, host } = feelHost(null);
  delete state.playerId;
  bus.emit('combat:damage', { brokeShield: true, amount: 60 });
  assert.equal(state.timeScale, 1);
  assert.equal(host._fovPunch, 0);
});

test('kills — near, far, player-caused — ask the camera for nothing at all', () => {
  const far = feelHost();
  far.bus.emit('entity:killed', {
    id: 9,
    killerId: 8,
    pos: { x: 10000, z: 10000 },
    victimClass: 'interceptor',
  });
  assert.equal(far.state.timeScale, 1);
  assert.deepEqual(far.effects.describeRequests(), {});
  assert.equal(far.host._fovPunch, 0);

  const nearby = feelHost();
  nearby.bus.emit('entity:killed', {
    id: 10,
    killerId: 8,
    pos: { x: 120, z: 0 },
    victimClass: 'interceptor',
  });
  assert.equal(nearby.state.timeScale, 1, 'nearby NPC feedback is wreckage and audio, not a freeze');
  assert.equal(nearby.host._fovPunch, 0, 'HARMONY-FIX 5: nearby NPC action never punches the FOV');

  const mine = feelHost();
  mine.bus.emit('entity:killed', {
    id: 9,
    killerId: mine.state.playerId,
    pos: { x: 10000, z: 10000 },
    victimClass: 'interceptor',
  });
  assert.equal(mine.state.timeScale, 1, 'the kill beat never writes the clock');
  assert.equal(mine.host._fovPunch, 0, 'HARMONY-FIX 5: a kill never punches the FOV');
  assert.deepEqual(mine.traumas, [], 'del-feel-zombie: no trauma call on a kill');
  assert.deepEqual(mine.kicks, [], 'and no kill kick');
  assert.deepEqual(mine.effects.describeRequests(), {});
});

test('player death keeps its wash and cam — presentation only, clock untouched', () => {
  const { state, bus, host } = feelHost();
  bus.emit('player:death');
  assert.equal(host._fovPunch, 0, 'HARMONY-FIX 5: death keeps its wash but no FOV punch');
  host.frame(0.3, state);
  assert.equal(state.timeScale, 1, 'the death beat is presentation only — the clock stays put');
});
