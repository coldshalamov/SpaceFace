import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeBroodFrame, createBroodFrameView } from '../src/runtime/broodDrawFrames.js';
import {
  SWARM_BROOD_MAX, BROOD_LOB_MAX, BROOD_POOL_MAX, TENDRIL_SEG_MAX,
} from '../src/data/swarmBrood.js';

const sparse = (slot, value) => { const rows = []; rows[slot] = value; return rows; };
const beam = state => ({ x: -2, z: 82, a0: -0.4, a1: 1.7, t: 0.5, total: 2, range: 101, width: 6, state });

function picture() {
  return {
    cap: SWARM_BROOD_MAX, wave: 23, victimRadius: 13, victimY: -4.25, cascade: 3,
    aliveCount: 1, alive: sparse(39, 1), px: sparse(39, 110), pz: sparse(39, -27),
    heading: sparse(39, -0.7), family: sparse(39, 21), phase: sparse(39, 4), timer: sparse(39, 0.14),
    seedPhase: sparse(39, 2.3), teleX: sparse(39, -11), teleZ: sparse(39, 71), affix: sparse(39, 2),
    lobCount: 1, lobAlive: sparse(23, 1), lobTurned: sparse(23, 1),
    lobX: sparse(23, 17), lobZ: sparse(23, -18), lobTX: sparse(23, -31), lobTZ: sparse(23, 32),
    lobT: sparse(23, 0.8), lobTotal: sparse(23, 1.6),
    poolCount: 1, poolX: sparse(11, -42), poolZ: sparse(11, 25), poolAge: sparse(11, 2), poolTtl: sparse(11, 7),
    tendril: true, segAliveCount: 1, segLeadHead: -1, segLeadFree: -2, segRadius: 7,
    segAlive: sparse(47, 1), segX: sparse(47, -51), segZ: sparse(47, 22), segHeading: sparse(47, 1.8), segLead: sparse(47, -2),
    links: [{ x1: 14, z1: 17, x2: -34, z2: 6 }], auras: [{ x: -8, z: 19, r: 27 }], beams: [beam(0), beam(1)],
  };
}

test('sparse cabinet IDs and attack data survive, including ordinals and signed chain sentinels', () => {
  const src = picture(), dest = new Float64Array(1856).fill(-99), reader = createBroodFrameView();
  assert.equal(reader.view, null);
  src.poolTtl[2] = src.poolAge[2] = 4; // expired slot
  const end = writeBroodFrame(src, dest, 5);
  assert.equal(end, 5 + 16 + 11 + 8 + 5 + 5 + 4 + 3 + 18);
  assert.equal(dest[4], -99);
  assert.equal(dest[end], -99);
  assert.equal(reader.read(dest, 5), end);
  const v = reader.view;
  dest.fill(0);
  for (const [field, value] of Object.entries(src)) {
    if (ArrayBuffer.isView(v[field])) {
      const last = value.length - 1;
      assert.equal(v[field][last], value[last], field);
      assert.equal(v[field][0], 0, field);
    } else assert.deepEqual(v[field], value, field);
  }
  assert.equal(v.poolTtl[2], 0);
  const { px, beams, links, auras } = v;
  const b = beams[1], link = links[0], aura = auras[0];
  const only = { victimY: 0, beams: [beam(1)] };
  const beamEnd = writeBroodFrame(only, dest, 5);
  assert.equal(reader.read(dest, 5), beamEnd);
  assert.equal(reader.view, v);
  assert.equal(v.px, px);
  assert.equal(v.victimY, 0);
  assert.deepEqual(v.beams, only.beams);
  assert.equal(v.links.length + v.auras.length, 0);
  assert.equal(v.aliveCount + v.lobCount + v.poolCount + v.segAliveCount, 0);
  for (const field of Object.values(v)) if (ArrayBuffer.isView(field)) assert.ok(field.every(x => x === 0));
  assert.equal(reader.read(dest, 5), beamEnd);
  assert.equal(writeBroodFrame(src, dest, 5), end);
  assert.equal(reader.read(dest, 5), end);
  assert.equal(v.beams, beams); assert.equal(v.links, links); assert.equal(v.auras, auras);
  assert.equal(v.beams[1], b); assert.equal(v.links[0], link); assert.equal(v.auras[0], aura);
});

test('maximum simultaneous rows including 40 promised arcs and eight live sweeps fit the combat picture', () => {
  const src = picture();
  for (const [field, rows] of Object.entries(src)) {
    if (Array.isArray(rows) && rows[0] === undefined) rows.fill(rows.at(-1));
  }
  src.aliveCount = SWARM_BROOD_MAX;
  src.lobCount = BROOD_LOB_MAX;
  src.poolCount = BROOD_POOL_MAX;
  src.segAliveCount = TENDRIL_SEG_MAX;
  src.links = Array(SWARM_BROOD_MAX).fill(src.links[0]);
  src.auras = Array(SWARM_BROOD_MAX).fill(src.auras[0]);
  src.beams = Array(SWARM_BROOD_MAX).fill(beam(0)).concat(Array(8).fill(beam(1)));
  const dest = new Float64Array(1856), reader = createBroodFrameView();
  const end = writeBroodFrame(src, dest, 0);
  assert.equal(end, 1660);
  assert.ok(end <= 1856);
  assert.equal(reader.read(dest, 0), end);
  assert.equal(reader.view.aliveCount, SWARM_BROOD_MAX);
  assert.equal(reader.view.segAliveCount, TENDRIL_SEG_MAX);
  assert.equal(reader.view.lobCount, BROOD_LOB_MAX);
  assert.equal(reader.view.poolCount, BROOD_POOL_MAX);
  assert.deepEqual(reader.view.beams, src.beams);
  assert.deepEqual(reader.view.links, src.links);
  assert.deepEqual(reader.view.auras, src.auras);
});

test('truncation and impossible sparse slots reject the picture and allow a clean next read', () => {
  const src = picture(), dest = new Float64Array(1856), reader = createBroodFrameView();
  const end = writeBroodFrame(src, dest, 0);
  assert.equal(reader.read(dest, 0), end);
  assert.equal(reader.read(dest.subarray(0, end - 1), 0), -1);
  assert.equal(reader.view, null);
  dest[16 + 11] = BROOD_LOB_MAX;
  assert.equal(reader.read(dest, 0), -1);
  assert.equal(reader.view, null);
  writeBroodFrame(src, dest, 0);
  assert.equal(reader.read(dest, 0), end);
  assert.equal(reader.view.lobAlive[23], 1);
});
