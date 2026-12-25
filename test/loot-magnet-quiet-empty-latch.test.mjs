// Quiet latch for empty pickups+payloads loot-magnet residual under prepareFrame.
// Soft-GPU fps not claimed. Picture unchanged while no magnet trails are live.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { entityIndexLaneVersion } from '../src/world/livingWorldViews.js';

const PLAYER_ID = 1;
const LANES = ['pickups', 'payloads'];

function makeHarness() {
  const scene = new THREE.Scene();
  const player = {
    id: PLAYER_ID,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 6,
  };
  const state = {
    playerId: PLAYER_ID,
    mode: 'flight',
    entities: new Map([[PLAYER_ID, player]]),
    entityList: [player],
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      ready: true,
      version: 1,
      laneVersions: { pickups: 1, payloads: 1 },
      laneEpoch: 0,
      pickups: [],
      payloads: [],
      ships: [player],
    },
    simTime: 0,
    tick: 0,
    camera: { focus: { x: 0, z: 0 } },
    world: { frameOrigin: { x: 0, z: 0 } },
    settings: {
      video: { particleQuality: 'low', motionReduce: false, engineTrails: false },
      accessibility: { flashReduce: false },
    },
    render: { scene, camera: new THREE.PerspectiveCamera(), viewport: { height: 720 } },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({
    state,
    bus,
    helpers: {
      player: () => player,
    },
  });
  return { system, state, bus, player };
}

test('loot-magnet quiet-latches on empty pickups+payloads buckets', () => {
  const { system, state } = makeHarness();
  assert.equal(system._updateLootMagnet(1 / 60), 0);
  assert.equal(system._lootMagnetQuietEmpty, true, 'empty buckets must latch');
  assert.equal(system._lootMagnetQuietIndexVersion, entityIndexLaneVersion(state, LANES));

  // Latched ticks skip player + dual scan.
  for (let i = 0; i < 40; i++) {
    assert.equal(system._updateLootMagnet(1 / 60), 0);
  }
  assert.equal(system._lootMagnetQuietEmpty, true);
  assert.equal(system._lootMagnetQuietIndexVersion, entityIndexLaneVersion(state, LANES));
});

test('lane-version dirty-wake resumes then re-latches when empty', () => {
  const { system, state, player } = makeHarness();
  assert.equal(system._updateLootMagnet(1 / 60), 0);
  assert.equal(system._lootMagnetQuietEmpty, true);

  // Dirty wake: membership bump + homing pickup inside table.
  const pickup = {
    id: 99,
    type: 'pickup',
    alive: true,
    pos: { x: 20, z: 0 },
    vel: { x: -40, z: 0 }, // speed 40 >= LOOT_MAGNET_MIN_SPEED 26
    data: { kind: 'ore', commodityId: 'ice' },
  };
  state.entityIndex.version = 2;
  state.entityIndex.laneVersions.pickups = 2;
  state.entityIndex.pickups = [pickup];
  state.entityList = [player, pickup];

  assert.equal(system._updateLootMagnet(1 / 60), 1, 'must wake and see homing pickup');
  assert.equal(system._lootMagnetQuietEmpty, false);

  // Speed can wake and sleep the same pickup without a membership revision.
  pickup.vel.x = 0;
  assert.equal(system._updateLootMagnet(1 / 60), 0);
  assert.equal(system._lootMagnetLive, 0);
  pickup.vel.x = -40;
  assert.equal(system._updateLootMagnet(1 / 60), 1);

  // Drain buckets → re-latch.
  state.entityIndex.version = 3;
  state.entityIndex.laneVersions.pickups = 3;
  state.entityIndex.pickups = [];
  state.entityList = [player];
  assert.equal(system._updateLootMagnet(1 / 60), 0);
  assert.equal(system._lootMagnetQuietEmpty, true);
  assert.equal(system._lootMagnetQuietIndexVersion, entityIndexLaneVersion(state, LANES));

  for (let i = 0; i < 10; i++) assert.equal(system._updateLootMagnet(1 / 60), 0);
  assert.equal(system._lootMagnetQuietEmpty, true);
});

test('no entityIndex version refuses latch (entityList fallback stays live)', () => {
  const { system, state } = makeHarness();
  delete state.entityIndex;
  state.entityList = [state.entities.get(PLAYER_ID)];
  assert.equal(system._updateLootMagnet(1 / 60), 0);
  assert.equal(system._lootMagnetQuietEmpty, false, 'must refuse latch without version');
});

test('boundary resets clear loot-magnet quiet latch', () => {
  const { system, bus } = makeHarness();
  assert.equal(system._updateLootMagnet(1 / 60), 0);
  assert.equal(system._lootMagnetQuietEmpty, true);
  bus.emit('sector:enter', {});
  assert.equal(system._lootMagnetQuietEmpty, false);
  assert.equal(system._lootMagnetQuietIndexVersion, -1);
});
