// HITCH-HUNT-2: the first sector entry's star field is prepared at the title in idle time.
//
// Measured (door route, launch round 1, .devshots/director/marathon/hitch-hunt-2/before-door):
// the launch press ran one 386 ms main-thread task; swarm:arenaEntered took 273 ms of it and
// spaceBg.onSectorEnter 249 ms, of which _createStars was 149 ms. The session's first sector entry
// is the only one that builds a star field from a sector, and everything that field depends on is
// known at the title. These tests pin the contract that makes preparing it safe:
//   1. the arrays are byte-identical to the shipped one-step build (pinned hashes per tier);
//   2. a prepared field is adopted by the real first entry (same key as onSectorEnter computes);
//   3. a field prepared for another look is never adopted (the entry builds its own);
//   4. the prepare runs in bounded slices and stops once a sector has been entered.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { SECTORS } from '../src/data/sectors.js';
import { resolveSectorVisualProfile } from '../src/data/sectorVisualProfiles.js';
import { foundryLookProfile } from '../src/render/look.js';
import { FOUNDRY_ARENA_ID, survivalArenaById } from '../src/data/survivalArenas.js';
import { prepareOpeningSkyFields } from '../src/render/openingSkyPrepare.js';

const STAR_ATTRS = ['position', 'aColor', 'aSize', 'aPar', 'aBase', 'aTwinklePhase', 'aTwinkleSpeed'];

function starHash(stars) {
  const h = createHash('sha256');
  const geo = stars.pts.geometry;
  for (const name of STAR_ATTRS) h.update(Buffer.from(geo.getAttribute(name).array.buffer));
  return h.digest('hex').slice(0, 16);
}

// The constructor-time shape _createStars reads, without a WebGL context.
function bareBackground(tier) {
  return Object.assign(Object.create(SpaceBackground.prototype), {
    backgroundStructure: null, starCount: tier === 'low' ? 6000 : tier === 'mid' ? 10000 : 16000,
    lowTier: tier === 'low', tierName: tier, starCell: 5900, skySeed: 0xC0FFEE ^ 0x1234567, deepFieldRecipe: null,
    H: 330, starPxToWorld: 1.37, camera: null, bgY: -400, windowBiasZ: 12, _starTint: new THREE.Color(1, 1, 1),
    bgIntensity: 0.4, perspScale: 1, group: { add() {}, remove() {} },
  });
}

// A real SpaceBackground whose GPU-touching entry points are stubbed; the star field, the sector
// entry bookkeeping and the prepare run for real.
function liveBackground() {
  class ProbeBackground extends SpaceBackground {
    _measureGeometry() {
      this.heroDist = 400; this.heroSizeK = 4; this.quadSize = 800;
      this.starCell = 1800; this.windowBiasZ = 0; this.perspScale = 973; this.starPxToWorld = 0.4;
    }
    _bakeFlareAtlas() { return null; }
    _warmPlanetBakePipeline() { return true; }
    bakeAll() {}
    _ensureNebulaBake() {}
    _createFlares() {}
    _createComet() {}
    _refreshHeroes() {}
    _spawnStructureCard() {}
    _requestSkyPlate() {}
    _publishOpeningSubmissionPackage() { return null; }
  }
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 5000);
  camera.position.set(0, 120, 90);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const state = { meta: { seed: 4242 }, render: { gpu: { renderer: 'NVIDIA GeForce RTX 4080', vendor: 'NVIDIA', software: false, tier: 'discrete' } },
    settings: { video: { particleQuality: 'medium' } } };
  return new ProbeBackground(scene, state, { camera });
}

function pumpToDone(bg) {
  let slices = 0;
  while (bg.pumpStarPrep(2)) {
    slices += 1;
    assert.ok(slices < 10_000, 'the prepare always finishes');
  }
  return slices;
}

const foundrySector = SECTORS.find((s) => s.id === survivalArenaById(FOUNDRY_ARENA_ID).sectorId);

test('the star field is byte-identical to the shipped one-step build on every tier', () => {
  const pinned = { high: '12fd640e24427f2d', mid: '84ff709cdba23dc7', low: '5ad61d7ec015dc5e' };
  for (const tier of Object.keys(pinned)) {
    const bg = bareBackground(tier);
    bg._createStars();
    assert.equal(starHash(bg.stars), pinned[tier], `${tier}: star attributes match the shipped field`);
    assert.equal(bg.starFieldSource, 'built');
  }
});

test('a field prepared at the title is adopted by the real first sector entry, unchanged', () => {
  assert.ok(foundrySector, 'the Foundry arena names a real sector');
  const profile = foundryLookProfile(resolveSectorVisualProfile(foundrySector));

  // Reference: the same entry with nothing prepared builds the field inside the entry.
  const cold = liveBackground();
  cold.onSectorEnter(foundrySector, profile);
  assert.equal(cold.starFieldSource, 'built');

  const warm = liveBackground();
  assert.equal(warm.prepareSectorStars(foundrySector.id, profile), true);
  const slices = pumpToDone(warm);
  assert.ok(slices > 1, `the prepare is sliced (${slices} slices)`);
  warm.onSectorEnter(foundrySector, profile);
  assert.equal(warm.starFieldSource, 'prepared', 'the entry adopts the prepared field');
  assert.equal(starHash(warm.stars), starHash(cold.stars), 'adopted and built fields are identical');
  assert.equal(warm._starPrepJobs.size, 0, 'prepared fields are released at the entry');
});

test('the renderer seed prepares the Swarm door and the plain home look; each entry adopts its own', () => {
  const base = resolveSectorVisualProfile(foundrySector);
  for (const profile of [foundryLookProfile(base), base]) {
    const bg = liveBackground();
    assert.ok(prepareOpeningSkyFields(bg) >= 1);
    pumpToDone(bg);
    bg.onSectorEnter(foundrySector, profile);
    assert.equal(bg.starFieldSource, 'prepared');
  }
});

test('a field prepared for a different sky is never adopted', () => {
  const other = SECTORS.find((s) => s.id !== foundrySector.id);
  const bg = liveBackground();
  bg.prepareSectorStars(other.id, resolveSectorVisualProfile(other));
  pumpToDone(bg);
  bg.onSectorEnter(foundrySector, resolveSectorVisualProfile(foundrySector));
  assert.equal(bg.starFieldSource, 'built', 'the entry builds its own field');
});

test('an unfinished prepare is completed by the entry, and nothing is prepared after it', () => {
  const profile = resolveSectorVisualProfile(foundrySector);
  const bg = liveBackground();
  bg.prepareSectorStars(foundrySector.id, profile);
  assert.equal(bg.pumpStarPrep(0), true, 'a zero budget advances one step and leaves work');
  bg.onSectorEnter(foundrySector, profile);
  assert.equal(bg.starFieldSource, 'prepared', 'the half-built field is finished, not thrown away');
  assert.equal(bg.prepareSectorStars(foundrySector.id, profile), false, 'after the first entry nothing is prepared');
  assert.equal(bg.pumpStarPrep(4), false);
});
