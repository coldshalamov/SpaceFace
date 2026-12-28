// Cover ledger + preset budgets for the GPU particle pool
// (src/render/vfx/gpuParticlePool.js, src/core/videoSettingsDefaults.js).
//
// Driven through the real spawn path the VFX owner calls (spawnPuff/spawnStreak/
// spawnSpark/spawnEmber), with the owner's once-per-frame camera scale fed through
// setCoverFrame. The first tests run before any draw, when only the whole-view budget
// applies; the later ones place the view through the pool mesh's own draw hook.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hash32 } from '../src/core/rng.js';
import {
  ADAPTIVE_QUALITY_TIERS,
  poolCoverBudgetForPreset,
} from '../src/core/videoSettingsDefaults.js';
import {
  GPU_PARTICLE_RECORD_STRIDE,
  createGpuParticlePool,
} from '../src/render/vfx/gpuParticlePool.js';
import { COVER_CELLS, COVER_EXPIRY_BUCKETS, VFX_BUDGET } from '../src/render/vfx/vfxBudget.js';

const STRIDE = GPU_PARTICLE_RECORD_STRIDE;

test('a charge filament takes live breakup slots and survives the rest of the burst', async () => {
  const { vfx } = await import('../src/render/vfx.js');
  const scene = new THREE.Group();
  const pool = createGpuParticlePool(scene, { shardCapacity: 32 });
  const shards = pool.families.shard;
  const owner = Object.assign(Object.create(vfx), {
    _leanEffects: pool, _scene: scene, _admissionSerial: 0, _burst: 1,
    _c0: new THREE.Color(), _c1: new THREE.Color(), _spawnSprite() {},
    _toLocalXZ: (x, z) => ({ x, z }),
  });
  const burst = () => {
    for (let i = 0; i < shards.capacity; i++) {
      owner._spawnParticle(0, 0, 1, 2, 1, 2, 1, owner._c0, owner._c1, 0, 0, 0, 0, 0, 0.8);
    }
  };
  burst();
  burst();
  const buffers = scene.children.length;
  owner._spawnDoctrineTellLink({ kind: 'charge' }, { color0: 0xffffff, color1: 0xff5500, linkOp: 1 }, 0, 0, 100, 0, true);
  burst();
  assert.equal(scene.children.length, buffers);
  assert.equal(shards.priority.filter(p => p === 1).length, 9);
  pool.advance(0.21);
  for (let i = 0; i < shards.capacity; i++) {
    if (shards.priority[i] !== 1) continue;
    assert.ok(shards.death[i] > pool.clock);
    assert.equal(shards.data[i * STRIDE + 28], -10000);
  }
  assert.equal(shards.priority.filter(p => p === 1).length, 9);
  pool.dispose();
});

function close(actual, expected, tolerance = 1e-5) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
}

// The octagon a 4 -> 10 puff paints at full size: its peak, drawn 1.3 times larger.
const PUFF_AREA = 13 * 13 * 2 * (Math.SQRT2 - 1);

function makePool(coverBudget) {
  const sheet = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const pool = createGpuParticlePool(new THREE.Group(), {
    puffCapacity: 256, smokeSheet: sheet, coverBudget,
  });
  pool.setCoverFrame(10, PUFF_AREA * 250); // one puff is 0.4 view areas
  return { pool, sheet };
}

// Ordinary smoke carries the default admission priority.
function puff(pool, priority = 0.5) {
  return pool.spawnPuff(0, 0, 0, 0, 0, 1.0, 4, 10, 0.5, 0, 0.3, 0.3, 0.3, 0, 0.5, 1, priority);
}

test('puffs are charged at full growth and drop past budget; sparks and embers never cover-drop', () => {
  const { pool, sheet } = makePool(poolCoverBudgetForPreset('integrated')); // 1.5
  assert.equal(pool.coverBudget, 1.5);
  assert.equal(puff(pool), 0);
  assert.equal(puff(pool), 1);
  assert.equal(puff(pool), 2);
  close(pool.coverTotal(), 1.2);
  // The fourth would reach 1.6. Shrinking its first instant would not shrink the cloud it grows
  // into, so it drops without a slot and the admitted ones keep their authored size.
  assert.equal(puff(pool), -1);
  assert.equal(pool.stats.coverClamped, 0);
  assert.equal(pool.stats.coverDropped, 1);
  assert.equal(pool.liveCount('puff'), 3, 'the drop consumed no slot');
  close(pool.families.puff.data[2 * STRIDE + 12], 4);
  close(pool.coverTotal(), 1.2);

  // Sparks and embers charge the ledger but are never dropped by it.
  for (let i = 0; i < 20; i++) assert.notEqual(pool.spawnSpark(0, 1, 0, 5, 2, 1, hash32('cover', i)), -1);
  for (let i = 0; i < 10; i++) assert.notEqual(pool.spawnEmber(0, 1, 0, 5, 2, 1, hash32('cover-ember', i)), -1);
  const coverDropsBefore = pool.stats.coverDropped;
  let spawned = 0;
  for (let round = 0; round < 1 + Math.ceil(4000 / (pool.families.spark.capacity - 1)) && spawned < 4000; round++) {
    pool.advance(0.8); // retire the previous batch (spark life <= 0.7 s)
    let slot;
    do {
      slot = pool.spawnSpark(0, 1, 0, 5, 2, 1, hash32('cover-rain', spawned));
      if (slot >= 0) spawned++;
    } while (slot >= 0);
  }
  assert.ok(spawned >= 4000, `4000 cumulative spark spawns admitted past budget, got ${spawned}`);
  assert.equal(pool.stats.coverDropped, coverDropsBefore, 'no spark was ever dropped by cover');
  pool.dispose();
  sheet.dispose();
});

test('hero priorities may exceed the budget by at most 40%; preset constants match the brief', () => {
  assert.equal(ADAPTIVE_QUALITY_TIERS.high.poolCoverBudget, 6.0);
  assert.equal(ADAPTIVE_QUALITY_TIERS.medium.poolCoverBudget, 3.5);
  assert.equal(ADAPTIVE_QUALITY_TIERS.low.poolCoverBudget, 2.5);
  assert.equal(ADAPTIVE_QUALITY_TIERS.igpu60.poolCoverBudget, 2.5);
  assert.equal(ADAPTIVE_QUALITY_TIERS.phone.poolCoverBudget, 1.5);
  assert.equal(ADAPTIVE_QUALITY_TIERS.integrated.poolCoverBudget, 1.5);
  assert.equal(poolCoverBudgetForPreset('integrated'), 1.5);
  assert.equal(poolCoverBudgetForPreset('not-a-preset'), 3.5, 'unknown ids fall back to Balanced');

  const { pool, sheet } = makePool(1.5);
  puff(pool); puff(pool); puff(pool);
  close(pool.coverTotal(), 1.2);
  assert.equal(puff(pool), -1, 'ordinary spawns stop at the budget');
  // Above-default admission priority (a player kill / boss hit) may reach 1.5 * 1.4 = 2.1.
  const heroFirst = puff(pool, 1);
  assert.notEqual(heroFirst, -1, 'a hero puff is admitted past the nominal budget');
  assert.equal(pool.families.puff.priority[heroFirst], 1);
  const heroSecond = puff(pool, 1);
  assert.notEqual(heroSecond, -1, 'a second hero puff fits under the 40% slack');
  assert.equal(puff(pool, 1), -1, 'past +40% even hero smoke drops');
  assert.ok(pool.coverTotal() > 1.5, 'hero spawns really did exceed the nominal budget');
  assert.ok(pool.coverTotal() <= 1.5 * 1.4 + 1e-6, `cover never passes +40%, got ${pool.coverTotal()}`);
  pool.dispose();
  sheet.dispose();
});

test('streaks clamp too, the ledger returns to zero, and 600 spawn ticks allocate no buckets', () => {
  const { pool, sheet } = makePool(1.5);
  puff(pool); puff(pool); // 0.8
  const streak = (base) => pool.spawnStreak(0, 0.4, 0, 1, 0, 1.0, base, 4, 0, 1, 1, 1, 0.5, 0);
  // A 5-wide streak paints 2.1 x 20 wu, or 0.12 view areas. Trails may reach 1.5 * 1.4 = 2.1.
  for (let i = 0; i < 10; i++) {
    const slot = streak(5);
    assert.notEqual(slot, -1);
    close(pool.families.streak.data[slot * STRIDE + 12], 5);
  }
  const clamped = streak(5); // full size would pass 2.1; at 60% it charges 0.0432
  assert.notEqual(clamped, -1, 'the overflowing streak is clamped in, not dropped');
  close(pool.families.streak.data[clamped * STRIDE + 12], 3);
  assert.equal(pool.stats.coverClamped, 1);
  assert.ok(pool.coverTotal() <= 2.1 + 1e-9);

  const heads = pool.cover.heads;
  const stats = pool.stats;
  for (let i = 0; i < 600; i++) {
    puff(pool);
    pool.spawnSpark(0, 1, 0, 5, 2, 1, hash32('cover-ticks', i));
    pool.spawnEmber(0, 1, 0, 5, 2, 1, hash32('cover-ticks-ember', i));
    if (i % 10 === 9) pool.advance(1 / 60);
  }
  assert.equal(pool.cover.heads, heads, 'the expiry ring is preallocated once');
  assert.equal(heads.length, COVER_EXPIRY_BUCKETS);
  assert.equal(pool.stats, stats, 'stats stay one preallocated object');

  pool.advance(2.6);
  close(pool.coverTotal(), 0, 1e-6);
  assert.ok(heads.every((id) => id === -1), 'every bucket released once the longest ember life has expired');
  assertEmpty(pool);
  pool.dispose();
  sheet.dispose();
});

test('a 3 s puff stays charged for its full life, not freed at the first bucket boundary', () => {
  const { pool, sheet } = makePool(poolCoverBudgetForPreset('high')); // 6.0, admits unclamped
  pool.advance(0.025);
  const slot = pool.spawnPuff(0, 0, 0, 0, 0, 3.0, 4, 10, 0.5, 0, 0.3, 0.3, 0.3, 0, 0.5, 1, 0);
  assert.notEqual(slot, -1);
  close(pool.coverTotal(), 0.4);
  pool.advance(0.11); // clock 0.135: past the 0.1 s boundary the old 16-bucket wheel freed it on
  close(pool.coverTotal(), 0.4);
  pool.advance(2.7); // clock 2.835, puff still drawn
  close(pool.coverTotal(), 0.4);
  pool.advance(0.4); // clock 3.235, past the end of its expiry bucket (3.1)
  close(pool.coverTotal(), 0, 1e-6);
  pool.dispose();
  sheet.dispose();
});

// ---------------------------------------------------------------------------------------------
// A placed view: a lens 100 wu above the deck, seeing 400 x 200 wu. One grid cell is 50 x 50 wu.
// ---------------------------------------------------------------------------------------------

function assertEmpty(pool) {
  assert.equal(pool.cover.count, 0, 'no reservation outlives its record');
  assert.equal(pool.cover.total, 0);
  assert.equal(pool.ledger.heldTotal, 0);
  assert.ok(pool.ledger.held.every((amount) => amount === 0), 'no cell keeps a leaked reserve');
}

function makeView(coverBudget) {
  const sheet = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const pool = createGpuParticlePool(new THREE.Group(), { smokeSheet: sheet, coverBudget });
  const camera = new THREE.PerspectiveCamera(90, 2, 0.1, 2000);
  camera.up.set(0, 0, -1);
  const size = { width: 1600, height: 800 };
  const renderer = { getCurrentViewport: (out) => out.set(0, 0, size.width, size.height) };
  // One displayed frame: the renderer draws with this camera, then the owner opens the next one.
  const frame = (height = 100, x = 0, z = 0) => {
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
    camera.position.set(x, height, z);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld(true);
    pool.families.shard.mesh.onBeforeRender(renderer, pool.scene, camera);
    pool.setCoverFrame(size.height / (2 * height), size.width * size.height);
  };
  frame();
  // A cloud 30 wu across at its widest, which fits inside one cell.
  const smoke = (x, z, { priority = 0.5, life = 1, size = 30 / 1.3 } = {}) => pool.spawnPuff(
    x, 0, z, 0, 0, life, size, size, 0.5, 0, 0.3, 0.3, 0.3, 0, 0.5, 1, priority);
  const peakLayers = () => {
    let peak = 0;
    for (let cell = 0; cell < COVER_CELLS; cell++) peak = Math.max(peak, pool.ledger.cellLayers(cell));
    return peak;
  };
  const dispose = () => { pool.dispose(); sheet.dispose(); };
  return { pool, camera, renderer, size, frame, smoke, peakLayers, dispose };
}

test('stacked smoke stops at the local limit while the same clouds spread out all draw', () => {
  const spread = makeView(1.5);
  const stacked = makeView(1.5);
  let spreadDrawn = 0, stackedDrawn = 0;
  for (let i = 0; i < 32; i++) {
    const x = -175 + (i % 8) * 50, z = -75 + Math.floor(i / 8) * 50;
    if (spread.smoke(x, z) >= 0) spreadDrawn++;
    if (stacked.smoke(25, 25) >= 0) stackedDrawn++;
  }
  assert.equal(spreadDrawn, 32, 'spread smoke keeps its full designed picture');
  assert.ok(stackedDrawn >= 8 && stackedDrawn < 20, `the pile is trimmed, not emptied: ${stackedDrawn}`);
  assert.ok(stacked.peakLayers() <= VFX_BUDGET.coverLocalFloorLayers + 1e-6, 'no decorative overflow');
  assert.ok(stacked.pool.coverTotal() < 1.5, 'the cell refused it, not the whole-view budget');

  // The refused smoke must not take the danger line, the thrown-body cue or the contact with it.
  const { pool } = stacked;
  assert.notEqual(pool.spawnShard(25, 0, 25, 0, 0, 0, 1, 4, 4, 1, 1, 1, 1, 1, 1, 0, 0, 30, 0.5, 1), -1);
  assert.notEqual(pool.spawnStreak(25, 0, 25, 1, 0, 0.5, 8, 4, 0, 1, 1, 1, 1, 0.94), -1);
  assert.notEqual(pool.spawnSpark(25, 0, 25, 80, 0, 0, hash32('contact', 1)), -1);
  assert.equal(stacked.smoke(25, 25), -1, 'and they leave no room for more smoke');
  spread.dispose();
  stacked.dispose();
});

test('distant decoration gives way first and a hero cloud last, all short of burying the view', () => {
  const view = makeView(1.5);
  while (view.smoke(25, 25, { priority: 0.1 }) >= 0);
  const distant = view.pool.liveCount('puff');
  while (view.smoke(25, 25) >= 0);
  const residual = view.pool.liveCount('puff');
  while (view.smoke(25, 25, { priority: 1 }) >= 0);
  const hero = view.pool.liveCount('puff');
  assert.ok(distant > 0 && distant < residual && residual < hero, `${distant} < ${residual} < ${hero}`);
  assert.ok(view.peakLayers() <= VFX_BUDGET.coverLocalFloorLayers * 1.4 + 1e-6, 'even hero smoke has a ceiling');
  view.dispose();
});

test('cover is clipped to the view: edge births cost less and offscreen births cost nothing', () => {
  const view = makeView(1.5);
  const charge = (x, z) => {
    const before = view.pool.coverTotal();
    assert.notEqual(view.smoke(x, z), -1);
    return view.pool.coverTotal() - before;
  };
  const inside = charge(25, 25);
  const clipped = charge(200, 25);
  assert.ok(inside > 0);
  assert.ok(clipped > inside * 0.35 && clipped < inside * 0.65, `half a cloud is on screen: ${clipped / inside}`);
  assert.equal(charge(400, 25), 0);
  assert.equal(charge(0, -400), 0);
  view.dispose();
});

test('held cover follows a same-range overhead to chase cut but ignores small orbit jitter', () => {
  const view = makeView(6);
  const { pool, camera, renderer } = view;
  view.smoke(75, 75, { life: 5, size: 4 });
  const before = pool.ledger.viewSerial;
  assert.ok(pool.coverTotal() > 0);
  const orbit = (angle) => {
    camera.position.set(0, 100 * Math.cos(angle), 100 * Math.sin(angle));
    camera.up.set(0, Math.sin(angle), -Math.cos(angle));
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    pool.families.shard.mesh.onBeforeRender(renderer, pool.scene, camera);
    pool.setCoverFrame(4, 1600 * 800);
  };
  for (const angle of [0.01, -0.01, 0.02]) orbit(angle);
  assert.equal(pool.ledger.viewSerial, before);
  orbit(Math.PI / 2);
  assert.equal(pool.ledger.viewSerial, before + 1);
  close(pool.coverTotal(), 0, 1e-12); // now outside the right edge
  orbit(Math.PI / 2 - 0.01);
  assert.equal(pool.ledger.viewSerial, before + 1);
  view.frame();
  assert.ok(pool.coverTotal() > 0);
  assert.equal(pool.cover.count, 1);
  view.dispose();
});

test('a same-aspect raster change refreshes pixel-width cover once', () => {
  const view = makeView(6);
  const { ledger } = view.pool;
  const before = ledger.viewSerial, pixel = ledger.pixelSize(0, 0, 0);
  view.size.width /= 2;
  view.size.height /= 2;
  view.frame();
  close(ledger.pixelSize(0, 0, 0), 2 * pixel, 1e-12);
  assert.equal(ledger.viewSerial, before + 1);
  view.frame();
  assert.equal(ledger.viewSerial, before + 1);
  view.dispose();
});

test('held cover follows zoom, pan, resize and rebase once, and only when the view moved', () => {
  const view = makeView(6);
  const { pool } = view;
  view.smoke(25, 25, { life: 5 });
  const near = pool.coverTotal();
  const serial = pool.ledger.viewSerial;
  for (let i = 0; i < 5; i++) view.frame();
  assert.equal(pool.ledger.viewSerial, serial, 'a still view re-places nothing');
  assert.equal(pool.coverTotal(), near);

  view.frame(200);
  close(pool.coverTotal(), near / 4, 1e-9);
  view.size.width = 800; // a square window sees half the width, so the cloud fills twice the share
  view.frame(200);
  close(pool.coverTotal(), near / 2, 1e-9);
  view.size.width = 1600;
  view.frame(100);
  close(pool.coverTotal(), near, 1e-9);
  view.frame(100, 600, 0);
  close(pool.coverTotal(), 0, 1e-12);
  view.frame(100);
  close(pool.coverTotal(), near, 1e-9);

  // Records and camera jump together, so the same cells stay charged without another pass.
  const cells = Array.from(pool.ledger.held), before = pool.ledger.viewSerial;
  pool.reproject(-5000, 3000);
  view.frame(100, -5000, 3000);
  assert.equal(pool.ledger.viewSerial, before, 'a rebase is not a view change');
  assert.deepEqual(Array.from(pool.ledger.held), cells);
  assert.equal(pool.cover.count, 1, 'every refresh replaced the one reservation');
  view.dispose();
});

test('every way a record ends releases its exact charge', () => {
  const view = makeView(6);
  const { pool } = view;
  // Pause: the clock holds, so nothing expires and nothing is charged again.
  view.smoke(25, 25);
  const held = pool.coverTotal();
  for (let i = 0; i < 20; i++) { pool.advance(0); view.frame(); pool.commit(); }
  assert.equal(pool.coverTotal(), held);
  // Expiry.
  pool.advance(1.2);
  assert.equal(pool.coverTotal(), 0);
  assertEmpty(pool);

  // Replacement: danger lines reclaim the slots of live trails in a full family.
  const trail = (priority) => pool.spawnStreak(25, 0, 25, 1, 0, 1, 1, 2, 0, 1, 1, 1, 1, priority);
  const capacity = pool.families.streak.capacity;
  for (let i = 0; i < capacity; i++) assert.notEqual(trail(0.2), -1);
  const full = pool.coverTotal();
  for (let i = 0; i < 4; i++) assert.notEqual(trail(1), -1);
  assert.equal(pool.cover.count, capacity, 'a reused slot never holds two charges');
  close(pool.coverTotal(), full, 1e-9);

  // Family clear, quality resize, full clear.
  view.smoke(25, 25);
  pool.clear(['streak']);
  assert.equal(pool.cover.count, 1, 'only the cleared family lets go');
  close(pool.coverTotal(), held, 1e-9);
  trail(0.2); trail(0.2);
  const beforeResize = pool.coverTotal();
  assert.equal(pool.resize('streak', 8), true);
  close(pool.coverTotal(), beforeResize, 1e-9);
  assert.equal(pool.cover.count, 3);
  pool.clear();
  assertEmpty(pool);

  // Context loss invalidates the upload owner: it will never draw, so it may not hold budget.
  view.smoke(25, 25);
  const owner = pool.families.puff.owner;
  pool.families.puff.owner = { invalid: true };
  pool.commit();
  assertEmpty(pool);
  assert.equal(pool.families.puff.mesh.count, 0);
  pool.families.puff.owner = owner;

  view.smoke(25, 25);
  const ledger = pool.ledger;
  view.dispose();
  assert.equal(ledger.heldTotal, 0);
  assert.equal(ledger.placed, false, 'a rebuilt owner waits for its own first draw');
});

test('a refused birth draws nothing, and an empty pool submits no draw', () => {
  const view = makeView(1.5);
  const { pool } = view;
  while (view.smoke(25, 25) >= 0);
  const spawns = pool.stats.spawns, live = pool.liveCount('puff');
  for (let i = 0; i < 10; i++) assert.equal(view.smoke(25, 25), -1);
  pool.commit();
  assert.equal(pool.stats.spawns, spawns);
  assert.equal(pool.families.puff.highWater, live);
  pool.advance(1.2);
  pool.commit();
  for (const family of pool.familyList()) {
    assert.equal(family.highWater, 0);
    assert.equal(family.material.visible, false, `${family.id} leaves the render list when empty`);
  }
  view.dispose();
});

test('once a view is placed a puff is admitted at birth only, never hidden later', () => {
  const view = makeView(1.5);
  const { pool } = view;
  while (view.smoke(25, 25) >= 0);
  const live = pool.liveCount('puff'), held = pool.coverTotal();
  pool.advance(0.1);
  const out = pool.applyPuffDrawBudget({
    cam: { x: 0, y: 100, z: 0, k: 0.5 }, cap: 1, maxArea: 0, maxSmokeScale: 26, index: 0, area: 0.25,
  });
  assert.equal(out.hidden, 0);
  assert.equal(out.area, 0.25, 'the sprite total passes through without a second smoke charge');
  assert.equal(pool.coverTotal(), held);
  for (let slot = 0; slot < live; slot++) assert.ok(pool.evaluate('puff', slot), 'shown smoke stays shown');
  view.dispose();
});
