// The wake does not lie about the path. Live measurement (Crucible seed 4242, pilot
// sweeping aim while firing, `.devshots/aplan/ribbon-truth.json`) put every ribbon
// vertex within 0 WU of the sim path while the sim paths themselves curved 300-2300
// WU — banked rounds are real curves. This test pins the OTHER half: a straight
// round's wake must stay on the straight world path when the floating frame origin
// re-anchors mid-flight (INF-047: hist re-expressed, never retracted).
import assert from 'node:assert/strict';
import test from 'node:test';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';
import { WeaponRibbonPool } from '../src/render/weapons/ribbonPool.js';

function straightWorldLine(n, from, step) {
  const pts = [];
  for (let i = 0; i < n; i++) pts.push({ x: from.x + step.x * i, z: from.z + step.z * i });
  return pts;
}

function perpToChord(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const L = Math.hypot(dx, dz) || 1;
  return Math.abs((p.x - a.x) * dz - (p.z - a.z) * dx) / L;
}

test("a straight round's wake stays within 1 WU of the straight path while the frame origin moves", () => {
  // The presenter is fed LOCAL coordinates (pos minus world.frameOrigin); on a rebase
  // every laid point must be re-expressed, exactly like vfx.reprojectFrame drives it.
  const frameOrigin = { x: 1000, z: -2000 };
  const presenter = new WeaponVfxPresenter({
    scene: null,
    state: {},
    helpers: {},
    toLocalXZ: (x, z, out) => {
      const t = out || { x: 0, z: 0 };
      t.x = x - frameOrigin.x;
      t.z = z - frameOrigin.z;
      return t;
    },
  });
  const ribbons = presenter.ribbons;
  const entityId = 7;
  const world = straightWorldLine(24, { x: 1200, z: -1900 }, { x: 12, z: 4 });

  // Spawn + push the first dozen heads under the original frame.
  const l0 = presenter.toLocalXZ(world[0].x, world[0].z, { x: 0, z: 0 });
  ribbons.spawn({ entityId, x: l0.x, y: 0.32, z: l0.z, width: 0.2, linger: 0.1 });
  for (let i = 1; i < 12; i++) {
    const l = presenter.toLocalXZ(world[i].x, world[i].z, { x: 0, z: 0 });
    ribbons.pushHead(entityId, l.x, 0.32, l.z);
  }

  // The frame re-anchors: the player crossed an origin cell. world.js bumps
  // frameOriginSeq and render reprojects local anchors by (oldOrigin - newOrigin).
  const old = { x: frameOrigin.x, z: frameOrigin.z };
  frameOrigin.x += 512;
  frameOrigin.z -= 256;
  presenter.reproject(old.x - frameOrigin.x, old.z - frameOrigin.z);

  // More heads land, now under the NEW frame — the live loop keeps pushing local.
  for (let i = 12; i < world.length; i++) {
    const l = presenter.toLocalXZ(world[i].x, world[i].z, { x: 0, z: 0 });
    ribbons.pushHead(entityId, l.x, 0.32, l.z);
  }

  // Every stored point, converted back to world under the current origin, must lie
  // on the straight sim path — the wake bends only where the path bent.
  const slot = ribbons.byEntity.get(entityId);
  assert.notEqual(slot, undefined, 'the round owns a ribbon slot');
  const hb = slot * ribbons.segments * 3;
  assert.equal(ribbons.histLen[slot], ribbons.segments, 'the distance grid is full');
  const a = world[0], b = world[world.length - 1];
  for (let i = 0; i < world.length; i++) {
    const wx = ribbons.hist[hb + i * 3] + frameOrigin.x;
    const wz = ribbons.hist[hb + i * 3 + 2] + frameOrigin.z;
    const dev = perpToChord({ x: wx, z: wz }, a, b);
    assert.ok(dev <= 1, `point ${i} deviates ${dev.toFixed(3)} WU from the straight path`);
    if (!i) assert.ok(Math.hypot(wx-b.x,wz-b.z) < .001);
    if (i > 1) assert.ok(Math.abs(Math.hypot(wx-frameOrigin.x-ribbons.hist[hb+i*3-3],
      wz-frameOrigin.z-ribbons.hist[hb+i*3-1]) - 42/(ribbons.segments-1)) < .001);
  }
});

test('without the re-express pass the same move would bend the wake — the guard is doing work', () => {
  const presenter = new WeaponVfxPresenter({ scene: null, state: {}, helpers: {} });
  const ribbons = presenter.ribbons;
  const entityId = 3;
  ribbons.spawn({ entityId, x: 0, y: 0.32, z: 0, width: 0.2, linger: 0.1 });
  ribbons.pushHead(entityId, 10, 0.32, 0);
  ribbons.pushHead(entityId, 20, 0.32, 0);
  const slot = ribbons.byEntity.get(entityId);
  const hb = slot * ribbons.segments * 3;
  const before = ribbons.hist[hb];
  presenter.reproject(-512, -256);
  assert.equal(ribbons.hist[hb], before - 512, 'reproject shifts every laid point, head included');
  assert.equal(ribbons.hist[hb + 2], -256);
});

test('rebasing shifts live and fading wakes, leaving empty slots ready for reuse', () => {
  const presenter = new WeaponVfxPresenter({ scene: null, state: {}, helpers: {} });
  const ribbons = presenter.ribbons, stride = ribbons.segments * 3;
  try {
    presenter.reproject(-10, 20);
    assert.ok(ribbons.hist.every(value => value === 0), 'an empty pool has no history to shift');
    const fading = ribbons.spawn({ entityId: 3, x: 4, y: 2, z: 5 });
    ribbons.release(3); ribbons.detachReleased(3);
    const active = ribbons.spawn({ entityId: 4, x: 20, y: 3, z: 30 });
    const before = ribbons.hist.slice();
    presenter.reproject(-512, 256);
    for (const slot of [fading, active]) {
      for (let i = slot * stride; i < (slot + 1) * stride; i += 3) {
        assert.equal(ribbons.hist[i], before[i] - 512);
        assert.equal(ribbons.hist[i + 1], before[i + 1]);
        assert.equal(ribbons.hist[i + 2], before[i + 2] + 256);
      }
    }
    assert.equal(ribbons.hist[2 * stride], 0, 'dead slot was not rewritten');
    const reused = ribbons.spawn({ entityId: 5, x: 11, y: 4, z: 12 });
    for (let i = reused * stride; i < (reused + 1) * stride; i += 3) {
      assert.deepEqual(Array.from(ribbons.hist.slice(i, i + 3)), [11, 4, 12]);
    }
  } finally { presenter.dispose(); }
});

test('a cut rejects subsequent samples and stationary heads stop publishing after the time tail', () => {
  const presenter = new WeaponVfxPresenter({state:{}});
  const pool = presenter.ribbons;
  try {
    const slot = pool.spawn({entityId:1,x:0,y:0,z:0,linger:.12});
    pool.pushHead(1,8,0,0);
    const length = pool.histLen[slot];
    pool.pushHead(1,8,0,0);
    assert.equal(pool.histLen[slot],length);
    pool.update(.08,null);
    pool.update(.08,null);
    assert.equal(pool.histLen[slot],1);
    pool.stream.clearUpdateRanges();
    pool.stream.onUploadCallback();
    pool.update(.016,null);
    assert.equal(pool.uploadedBytesLastFrame,0);
    pool.pushHead(1,10,0,0);
    pool.release(1);
    pool.pushHead(1,70,0,0);
    assert.equal(pool.hist[slot*pool.segments*3],10);
    pool.update(.2,null);
    assert.equal(pool.byEntity.has(1),false);
  } finally { presenter.dispose(); }
});

test('a short wake clears the previous silhouette even across a missed draw and a pool reset', () => {
  const pool = new WeaponRibbonPool(null, { capacity: 2 });
  const stream = pool.stream;
  const gpu = stream.array.slice();
  const ring = pool.sectionVertices * stream.stride;
  const draw = () => {
    for (const { start, count } of stream.updateRanges) {
      gpu.set(stream.array.subarray(start, start + count), start);
    }
    stream.clearUpdateRanges();
    stream.onUploadCallback();
  };
  try {
    pool.spawn({ entityId: 1, x: 0, y: 0, z: 0 });
    pool.pushHead(1, 42, 0, 0);
    pool.update(.016, null);
    draw();
    assert.ok(gpu[12 * ring + 6] > 0, 'the original long wake reaches the far rings');
    pool.clear();
    pool.spawn({ entityId: 2, x: 1, y: 0, z: 0 });
    pool.update(.016, null);
    // Skip one draw, then move the same wake. Its pending erasure must survive.
    pool.pushHead(2, 1.5, 0, 0);
    pool.update(.016, null);
    draw();
    for (let i = 6; i < pool.segments * ring; i += stream.stride) {
      assert.equal(gpu[i], stream.array[i], 'no stale visible vertices');
    }
    pool.pushHead(2, 2, 0, 0);
    pool.update(.016, null);
    assert.deepEqual(stream.updateRanges, [{ start: 0, count: 3 * ring }],
      'only two open rings and their endcap need to move');
    draw();
    assert.equal(gpu[2 * ring], stream.array[2 * ring], 'endcap follows the last ring');
  } finally { pool.dispose(); }
});
