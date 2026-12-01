import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { SpatialHash } from '../src/core/spatialHash.js';
import { runHotpathPair } from './helpers/hotpathReference.mjs';

const REFERENCE_ROWS = [
  { path: 'src/core/spatialHash.js', fixture: 'test/fixtures/pro-hotpath/spatialHash-before.js.gz',
    sha256: '7749e461d820b108567fd0716812053e00fcfe19381538b83efc934e02df60ce' },
  { path: 'src/core/physics.js', fixture: 'test/fixtures/pro-hotpath/physics-spatial-before.js.gz',
    sha256: '8c467265a5215a741e770c81ce6fe314b95024618cd99d8bc64e3397fd499fe0' },
];
const referenceBytes = gunzipSync(readFileSync(new URL('./fixtures/pro-hotpath/spatialHash-before.js.gz', import.meta.url)));
assert.equal(createHash('sha256').update(referenceBytes).digest('hex'), REFERENCE_ROWS[0].sha256);
const { SpatialHash: OriginalHash } = await import(`data:text/javascript;base64,${referenceBytes.toString('base64')}`);

let bodySerial = 0;
function body(id, x, z, radius = 6) {
  return { id, serial: ++bodySerial, alive: true, collides: true, radius, pos: { x, z } };
}
const identity = entity => [entity.id, entity.serial];
const identities = entities => entities.map(identity);

function stateOf(hash) {
  const members = records => [...records.values()].map(rec => ({
    entity: identity(rec.entity), x0: rec.x0, x1: rec.x1, z0: rec.z0, z1: rec.z1,
    r: rec.r, stamp: rec.stamp, lastX: rec.lastX, lastZ: rec.lastZ, lastR: rec.lastR,
  }));
  const layer = (buckets, xs, zs) => buckets.map((bucket, i) => [xs[i], zs[i], identities(bucket)]);
  return {
    dynamic: members(hash._dynamicMembers), static: members(hash._staticMembers),
    dynamicCells: layer(hash._activeBuckets, hash._activeCellX, hash._activeCellZ),
    staticCells: layer(hash._staticActiveBuckets, hash._staticActiveCellX, hash._staticActiveCellZ),
    dynamicRows: hash.buckets.size, staticRows: hash._staticBuckets.size,
    diagnostics: { ...hash.diagnostics }, pending: { ...hash._pending },
    dynamicVersion: hash._dynamicQueryVersion,
  };
}

function compareQueries(actual, expected, tick, phase) {
  const x = ((tick * 17) % 1000) - 500;
  const z = ((tick * 29) % 800) - 400;
  for (const radius of [0, 27, 130, 2000]) {
    assert.deepStrictEqual(identities(actual.queryRadius(x, z, radius, [])),
      identities(expected.queryRadius(x, z, radius, [])), `${phase} radius ${radius}, tick ${tick}`);
  }
  assert.deepStrictEqual(identities(actual.queryRadiusCoherent(tick % 5, x, z, 160, [])),
    identities(expected.queryRadiusCoherent(tick % 5, x, z, 160, [])), `${phase} coherent, tick ${tick}`);
  const requests = () => [
    { x, z, r: 60, out: [] }, { x, z, r: 60, out: [] },
    { x: x + 40, z: z - 50, r: 1600, out: [] },
  ];
  const a = requests(), b = requests();
  const options = { shareResults: true, shareSupersetResults: tick % 2 === 0 };
  actual.queryRadiusBatch(a, options); expected.queryRadiusBatch(b, options);
  assert.deepStrictEqual(a.map(row => identities(row.out)), b.map(row => identities(row.out)),
    `${phase} batch, tick ${tick}`);
  assert.equal(a[0].out === a[1].out, b[0].out === b[1].out);
}

function coordinateCount(hash) {
  let total = 0;
  for (const layer of [hash._activeBuckets, hash._staticActiveBuckets]) {
    for (const bucket of layer) if (bucket.length > 0) total++;
  }
  return total;
}

test('shared geometry preserves both ordered spatial views over 3,600 ticks', t => {
  let expectedMain = new OriginalHash(64);
  const expectedSweep = new OriginalHash(64);
  let main = new SpatialHash(64);
  const sweep = main.createView();
  const alternate = new SpatialHash(64);
  const moving = Array.from({ length: 64 }, (_, i) => body(i + 1,
    (i % 8) * 87 - 350, Math.trunc(i / 8) * 97 - 350, 2 + (i % 13)));
  const statics = Array.from({ length: 24 }, (_, i) => body(5000 + i,
    (i % 6) * 132 - 360, Math.trunc(i / 6) * 153 - 280, 12 + i % 7));
  const zeroRadius = body(6000, 0, 0, 0);
  statics.push(zeroRadius);
  const dressing = [body('dressing-a', -64, 64, 13), body('dressing-b', 128, -128, 25)];
  let nextSpawn = null;
  let staticVersion = 1;
  let dynamicVersion = 1;
  let floorArm = 0;
  const floorCounts = [0, 0, 0];
  const originalFloor = Math.floor;
  Math.floor = function countedFloor(value) {
    if (floorArm) floorCounts[floorArm]++;
    return originalFloor(value);
  };
  let referenceCells = 0;
  let sharedCells = 0;
  try {
    for (let tick = 1; tick <= 3600; tick++) {
      for (let i = 0; i < moving.length; i++) {
        const e = moving[i];
        e.pos.x += ((i + tick) % 7 - 3) * 0.75;
        e.pos.z += ((i * 3 + tick) % 9 - 4) * 0.5;
      }
      if (tick % 29 === 0) moving[2].radius += 1 / 8192;
      if (tick % 43 === 0) moving[4].radius = moving[4].radius === 7 ? 31 : 7;
      if (tick % 71 === 0) { moving[5].collides = !moving[5].collides; dynamicVersion++; }
      if (tick % 89 === 0) { moving[6].alive = !moving[6].alive; dynamicVersion++; }
      if (tick % 101 === 0) { moving[7] = body(moving[7].id, -64, 0, 6); dynamicVersion++; }
      if (tick % 131 === 0) { moving.push(moving.shift()); dynamicVersion++; }
      // A changed static pose deliberately stays unpublished until its original version gate opens.
      if (tick % 19 === 0) statics[0].pos.x += 65;
      zeroRadius.pos.x = tick % 2 ? -0 : 0;
      if (tick % 23 === 0) staticVersion++;
      if (tick % 113 === 0) { statics[1].alive = !statics[1].alive; staticVersion++; }
      if (tick % 127 === 0) { statics[2] = body(statics[2].id, -128, 64, 16); staticVersion++; }
      if (tick % 137 === 0) { dressing[0].pos.z -= 65; staticVersion++; }
      if (tick % 300 === 0) {
        expectedMain = new OriginalHash(64);
        main = new SpatialHash(64);
        // Query/cache references retained by the sweep survive replacing the main hash.
        sweep.shareStorage(main);
      }
      if (tick % 47 === 0) {
        // Repeated round trips must reuse layer slots, even while caches hold bucket results.
        const saved = sweep.queryRadius(0, 0, 2000, []);
        const savedExpected = expectedSweep.queryRadius(0, 0, 2000, []);
        sweep.shareStorage(alternate);
        sweep.shareStorage(main);
        assert.deepStrictEqual(identities(saved), identities(savedExpected));
        assert.ok(alternate._storage._nextSlot <= 4);
        assert.ok(main._storage._nextSlot <= 4);
      }
      compareQueries(main, expectedMain, tick, 'before main publication');
      compareQueries(sweep, expectedSweep, tick, 'before projectile publication');
      const ordinary = moving.filter((_, i) => i < 48);
      if (nextSpawn) ordinary.push(nextSpawn);
      const ordinaryStatics = statics.slice(0, 16);
      floorArm = 1;
      expectedMain.rebuildLayers(ordinaryStatics, ordinary, staticVersion, dynamicVersion);
      floorArm = 2;
      main.rebuildLayers(ordinaryStatics, ordinary, staticVersion, dynamicVersion);
      floorArm = 0;
      compareQueries(main, expectedMain, tick, 'main publication');
      // A pickup callback can publish a new collider between the two physics publications.
      if (tick % 37 === 0) { nextSpawn = body(9000, -32 + tick % 64, 32, 8); dynamicVersion++; }
      const full = nextSpawn ? moving.concat(nextSpawn) : moving;
      const fullStatics = statics.concat(dressing);
      floorArm = 1;
      expectedSweep.rebuildLayers(fullStatics, full, staticVersion, dynamicVersion);
      floorArm = 2;
      sweep.rebuildLayers(fullStatics, full, staticVersion, dynamicVersion);
      floorArm = 0;
      if (tick % 173 === 0) { expectedMain.clear(); main.clear(); }
      if (tick % 181 === 0) { expectedSweep.clear(); sweep.clear(); }
      if (tick % 331 === 0) {
        if (tick % 662 === 0) {
          expectedSweep.clear(); sweep.clear(); expectedMain.clear(); main.clear();
        } else {
          expectedMain.clear(); main.clear(); expectedSweep.clear(); sweep.clear();
        }
        assert.equal(main._storage.rows.size, 0);
      }
      if (tick % 347 === 0) { expectedMain.deactivate(); main.deactivate(); }
      if (tick % 359 === 0) {
        floorArm = 1; expectedMain.rebuild(ordinary.concat(ordinaryStatics));
        floorArm = 2; main.rebuild(ordinary.concat(ordinaryStatics));
        floorArm = 0;
      }
      compareQueries(main, expectedMain, tick, 'after projectile publication');
      compareQueries(sweep, expectedSweep, tick, 'projectile publication');
      assert.deepStrictEqual(stateOf(main), stateOf(expectedMain), `main owned state at tick ${tick}`);
      assert.deepStrictEqual(stateOf(sweep), stateOf(expectedSweep), `projectile owned state at tick ${tick}`);
      assert.equal(main._storage, sweep._storage);
      referenceCells += coordinateCount(expectedMain) + coordinateCount(expectedSweep);
      for (const row of main._storage.rows.values()) sharedCells += row.cells.size;
    }
  } finally { Math.floor = originalFloor; }
  assert.ok(floorCounts[2] < floorCounts[1] * 0.65, 'shared exact-pose spans remove repeated geometry work');
  assert.ok(sharedCells < referenceCells, 'one coordinate table removes duplicated coordinate cells');
  t.diagnostic(JSON.stringify({ ticks: 3600, gridMaintenanceFloorCalls: {
    before: floorCounts[1], after: floorCounts[2],
  }, summedCoordinateCellOccupancy: { before: referenceCells, after: sharedCells } }));
});

for (const backend of ['custom', 'rapier-dynamic']) {
  test(`physics ${backend}: 3,600 exact owned-state and ordered-query frames`, () => {
    runHotpathPair({
      child: 'test/helpers/hotpathSpatialOwner.mjs', rows: REFERENCE_ROWS,
      ticks: 3600, label: `physics spatial ${backend}`, args: [backend],
    });
  });
}
