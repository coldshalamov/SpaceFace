import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { SpatialHash } from '../src/core/spatialHash.js';
import { SpatialGridStorage, spatialMembershipGeometryMix } from '../src/core/spatialGridStorage.js';
import { runHotpathPair } from './helpers/hotpathReference.mjs';

// Exact pre-H5 modules from b0c6513cd027832813975ad14e2837ccce1be6de.
const REFERENCE_ROWS = JSON.parse(readFileSync(new URL('./fixtures/pro-hotpath/physics-geometry-reference.json', import.meta.url)));
function original(path) {
  const row = REFERENCE_ROWS.find(row => row.path === path);
  assert.ok(row);
  const bytes = gunzipSync(readFileSync(new URL(`../${row.fixture}`, import.meta.url)));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256);
  return bytes.toString('utf8');
}
const originalPhysics = original('src/core/physics.js');
const originalStorage = original('src/core/spatialGridStorage.js');
const { SpatialGridStorage: ReferenceStorage } = await import(`data:text/javascript;base64,${Buffer.from(originalStorage).toString('base64')}`);
function checksumFrom(source) {
  const start = source.indexOf('function dynamicMembershipMix(hash, dynamics) {');
  const end = source.indexOf('\nconst _spatialGateVerdictScratch', start);
  assert.ok(start >= 0 && end > start, 'production checksum boundary must exist');
  return new Function('spatialMembershipGeometryMix', 'SpatialHash', 'SpatialGridStorage',
    `${source.slice(start, end)}\nreturn dynamicMembershipMix;`)(spatialMembershipGeometryMix, SpatialHash, SpatialGridStorage);
}
const expectedMix = checksumFrom(originalPhysics);
const actualMix = checksumFrom(readFileSync(new URL('../src/core/physics.js', import.meta.url), 'utf8'));
function body(id, x, z, radius = 6) {
  return { id, alive: true, collides: true, radius, pos: { x, z } };
}

test('physics membership checksum preserves 3,600 changing ordered rosters and shared publications', t => {
  let main = new SpatialHash(64);
  let reference = new SpatialHash(64, new ReferenceStorage(64));
  const sweep = main.createView();
  const referenceSweep = reference.createView();
  const rows = Array.from({ length: 32 }, (_, i) => body(i + 1, i % 8 * 47 - 180,
    Math.trunc(i / 8) * 59 - 120, 2 + i % 7));
  const counts = { reference: 0, candidate: 0 };
  let counting = null;
  const imul = Math.imul;
  Math.imul = function countedImul(a, b) {
    if (counting && [73856093, 19349663, 83492791, -1640531527, -1028477387].includes(b)) counts[counting]++;
    return imul(a, b);
  };
  function compare(actual, expected, tick, phase) {
    counting = 'reference'; const before = expectedMix(expected, rows);
    counting = 'candidate'; const after = actualMix(actual, rows);
    counting = null;
    assert.equal(after, before, `${phase}, tick ${tick}`);
  }
  try {
    for (let tick = 1; tick <= 3600; tick++) {
      for (let i = 0; i < rows.length; i++) {
        rows[i].pos.x += ((tick + i) % 5 - 2) / 32;
        rows[i].pos.z += ((tick + i * 3) % 7 - 3) / 64;
      }
      rows[0].pos.x = tick % 2 ? -0 : 0;
      if (tick % 17 === 0) rows[1].radius += 1 / 8192;
      if (tick % 19 === 0) rows[2].radius += 1 / 1024;
      if (tick % 23 === 0) rows[3].radius = rows[3].radius === 4 ? 61 : 4;
      if (tick % 37 === 0) rows[4].pos.z += 65;
      if (tick % 43 === 0) rows[5].id += 10000;
      if (tick % 53 === 0) rows[6] = body(rows[6].id, -64, 64, 9);
      if (tick % 59 === 0) rows[7].alive = !rows[7].alive;
      if (tick % 61 === 0) rows[8].collides = !rows[8].collides;
      if (tick % 67 === 0) rows.push(rows.shift());
      if (tick % 300 === 0) {
        const cell = tick % 600 === 0 ? 50 : 64;
        main = new SpatialHash(cell); reference = new SpatialHash(cell, new ReferenceStorage(cell));
        if (sweep.cell === cell) { sweep.shareStorage(main); referenceSweep.shareStorage(reference); }
      }
      compare(main, reference, tick, 'main publication');
      rows[9].pos.x += tick % 7 === 0 ? 65 : 1 / 128;
      if (tick % 11 === 0) rows[9].radius += 1 / 1024;
      compare(sweep, referenceSweep, tick, 'later projectile publication');
      compare(main, reference, tick, 'next gate after another view changed its span');
    }
  } finally { Math.imul = imul; }
  assert.ok(counts.candidate < counts.reference / 4, 'repeated unchanged geometry must reuse its integer token');
  t.diagnostic(JSON.stringify({ ticks: 3600, fixtureGeometryImulCalls: counts,
    scope: 'checksum fixture only; normal-route work is recorded separately' }));
});

test('physics checksum preserves invalid cells, nonfinite geometry, live ID conversion and radius quantization', () => {
  for (const cell of [64, 50, 1.5, 0, -2, NaN, Infinity]) {
    const actual = new SpatialHash(cell);
    const expected = new SpatialHash(cell, new ReferenceStorage(cell));
    const e = body(1, -0, 0, 0);
    for (const value of [0, -0, NaN, Infinity, -Infinity, -1, 1 / 2048, 1 / 1024, 64, 1e30]) {
      e.pos.x = value; e.pos.z = -value;
      for (const radius of [0, -0, NaN, Infinity, -Infinity, -1, 6 + 1 / 8192, 6 + 1 / 1024]) {
        e.radius = radius;
        assert.equal(actualMix(actual, [null, e, { alive: false }]), expectedMix(expected, [null, e, { alive: false }]));
        e.id++;
        assert.equal(actualMix(actual, [e]), expectedMix(expected, [e]));
      }
    }
  }
});

function coercionTrace(checksum, Storage, mode) {
  const events = [];
  const storage = new Storage(64);
  const hash = new SpatialHash(64, storage);
  let radiusReads = 0;
  let coordinateReads = 0;
  const e = body(9, 20, 30);
  const radius = { [Symbol.toPrimitive](hint) {
    events.push(['radius', hint, ++radiusReads]);
    if (mode === 'throw' && radiusReads === 3) throw new TypeError('radius conversion probe');
    return mode === 'string' && hint === 'default' ? '6' : 6;
  } };
  e.radius = mode === 'numeric' ? 6 : radius;
  e.id = { valueOf() { events.push(['id']); return 9; } };
  for (const key of ['x', 'z']) Object.defineProperty(e.pos, key, {
    configurable: true, get() { events.push([key, ++coordinateReads]); return key === 'x' ? 20 : 30; },
  });
  const results = [];
  for (let i = 0; i < 4; i++) {
    try { results.push(checksum(hash, [e])); }
    catch (error) { results.push([error.name, error.message]); }
  }
  return { events, results };
}

test('physics checksum keeps accessor order and unusual radius coercion including partial throws', () => {
  for (const mode of ['numeric', 'object', 'string', 'throw']) {
    assert.deepStrictEqual(coercionTrace(actualMix, SpatialGridStorage, mode),
      coercionTrace(expectedMix, ReferenceStorage, mode), mode);
  }
});

test('foreign and proxy-wrapped spans retain their original property-read fallback', () => {
  function run(checksum, wrapOwned) {
    const events = [];
    const e = body(3, 5, -5, 6);
    const own = new SpatialHash(64);
    const raw = wrapOwned ? own._geometrySpan(e) : { r: 6, x0: -1, x1: 0, z0: -1, z1: 0 };
    const proxy = new Proxy(raw, { get(target, key) { events.push(String(key)); return Reflect.get(target, key); } });
    const hash = { cell: 64, _geometrySpan() { return proxy; } };
    return { result: checksum(hash, [e]), events };
  }
  for (const wrapOwned of [false, true]) assert.deepStrictEqual(run(actualMix, wrapOwned), run(expectedMix, wrapOwned));
});

for (const backend of ['custom', 'rapier-dynamic']) {
  test(`physics geometry ${backend}: 3,600 exact owned-state and ordered-query frames`, () => {
    runHotpathPair({ child: 'test/helpers/hotpathSpatialOwner.mjs', rows: REFERENCE_ROWS,
      ticks: 3600, label: `physics geometry ${backend}`, args: [backend] });
  });
}
