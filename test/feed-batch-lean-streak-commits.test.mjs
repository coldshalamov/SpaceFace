// Engine trails publish once per frame instead of per spawn: _spawnLeanStreak must not commit,
// and the frame's _commitLeanEffects publishes every streak spawned that frame exactly once.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';

const H = 1 / 60;

function makeOwner() {
  const tex = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 180, z: 40 }, rot: 0.2,
    radius: 6, maxSpeed: 200, hull: 20, hullMax: 100, flags: {},
  };
  const state = {
    playerId: 1, entities: new Map([[1, player]]), entityList: [player], mode: 'flight', simTime: 3.2,
    settings: { video: { particleQuality: 'high', motionReduce: false, engineTrails: true }, accessibility: {} },
    render: { scene, sectorPalette: { dust: 0x8a7a66, windDir: 0.3, windSpeed: 4 } },
  };
  const system = Object.create(vfx);
  system.init({
    state, bus: createBus(), helpers: { player: () => player },
    vfxTextures: { flipbookTextures: { fire: tex(), smoke: tex(), ring: tex(), spark: tex(), rupture: tex(), motion: tex() }, owns: () => true },
  });
  return { system, state };
}

function spawnStreak(system, x) {
  const receipt = system._spawnProjectileTrailStreak(x, 0.2, 0, 0.5, 0.2, 3, 0.8, '#88aaff', 6, 0, 1, 0);
  assert.ok(receipt, 'streak spawn admitted');
  return receipt.slot;
}

test('twenty engine-trail spawns cause exactly one streak upload in that frame commit', () => {
  const { system } = makeOwner();
  try {
    const pool = system._leanEffects;
    const uploads0 = pool.stats.uploads;
    const slots = [];
    for (let k = 0; k < 20; k++) slots.push(spawnStreak(system, k * 2));
    assert.equal(pool.stats.uploads, uploads0, 'no per-spawn commit');
    assert.equal(pool.liveCount('streak'), 20);

    system._commitLeanEffects(false);
    assert.equal(pool.stats.uploads, uploads0 + 1, 'one streak-family upload for the whole frame');
    assert.equal(pool.families.streak.mesh.count, 20, 'first frame draws every spawn');
    assert.equal(pool.families.streak.material.visible, true);
    const atSpawn = pool.evaluate('streak', slots[0]);
    assert.ok(atSpawn, 'first streak reads on its first frame');

    pool.advance(H);
    system._commitLeanEffects(false);
    assert.equal(pool.stats.uploads, uploads0 + 1, 'aging streaks upload nothing');
    const aged = pool.evaluate('streak', slots[0]);
    assert.ok(aged.x > atSpawn.x + 0.05, `streak still moves with its velocity (${atSpawn.x} -> ${aged.x})`);
  } finally {
    system.destroy();
  }
});

test('a post-commit tail spawn publishes next frame; resize and final clear still publish', () => {
  const { system } = makeOwner();
  try {
    const pool = system._leanEffects;
    for (let k = 0; k < 3; k++) spawnStreak(system, k * 2);
    system._commitLeanEffects(false);
    const uploads1 = pool.stats.uploads;
    assert.equal(pool.families.streak.mesh.count, 3);

    spawnStreak(system, 40);
    spawnStreak(system, 42);
    assert.equal(pool.stats.uploads, uploads1, 'tail spawns never commit mid-frame');
    assert.equal(pool.families.streak.mesh.count, 3, 'tail spawns wait for the next frame');

    system._commitLeanEffects(false);
    assert.equal(pool.stats.uploads, uploads1 + 1);
    assert.equal(pool.families.streak.mesh.count, 5);
    assert.equal(pool.liveCount('streak'), 5);

    assert.equal(pool.resize('streak', 48), true);
    system._commitLeanEffects(false);
    assert.equal(pool.families.streak.mesh.count, 5, 'records survive a generation resize');
    assert.ok(pool.evaluate('streak', 0), 'resized records still draw');

    system._clearTrailStreaks();
    assert.equal(pool.liveCount('streak'), 0);
    assert.equal(pool.families.streak.mesh.count, 0, 'final clear publishes an empty draw');
    assert.equal(pool.families.streak.material.visible, false);
  } finally {
    system.destroy();
  }
});
