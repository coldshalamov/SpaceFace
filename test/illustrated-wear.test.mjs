import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { sharedMaterialFor } from '../src/render/partsLibrary.js';
import {
  WEAR_CLASSES, WEAR_SHEET, WEAR_STREAKS, WEAR_SEAMS, WEAR_RASH_BITES, WEAR_SCORCH_U_MAX, playerWearClass,
  WEAR_RASH_EDGE_V, WEAR_RASH_NOSE_U, wearPayloadFor, wearPlanFor, wearSheetFor, wearSheetPixels,
} from '../src/render/illustratedWear.js';

const N = WEAR_SHEET;
const at = (data, u, v, ch) => data[(Math.min(N - 1, Math.floor(v * N)) * N + Math.min(N - 1, Math.floor(u * N))) * 4 + ch];

test('the three combustion layouts stain their own bells and the Saucer stays clean', () => {
  const masks = new Set();
  for (const [ship, bells] of [['kestrel',[.5]], ['wasp',[.234,.766]], ['mule',[.31,.5,.69]]]) {
    const id = playerWearClass(ship);
    const mask = wearSheetFor(id).texture;
    masks.add(mask);
    assert.deepEqual(wearPlanFor(id).scorch.map(s => s.v), bells);
    if (ship === 'wasp') assert.equal(at(mask.image.data, .05, .5, 1), 0);
  }
  assert.equal(masks.size, 3);
  assert.equal(wearSheetFor(playerWearClass('saucer')), null);
  assert.ok(N * N * WEAR_CLASSES.length < 4 * 1024 * 1024);
});

test('working hulls keep their own bell spacing and leave the gaps cold', () => {
  for (const [ship, count, clear] of [
    ['drifter', 3, .35], ['ironback', 2, .5], ['hornet', 2, .5],
    ['atlas', 2, .5], ['bastion', 3, .42], ['warden', 5, .25],
    ['leviathan', 8, .5], ['colossus', 4, .5], ['pelican', 3, .3], ['ranger', 3, .7],
  ]) {
    const id = playerWearClass(ship);
    const plan = wearPlanFor(id);
    assert.equal(plan.scorch.length, count, ship);
    const bytes = wearSheetPixels(id);
    assert.equal(at(bytes, .052, clear, 1), 0, ship);
    for (const c of plan.scorch) assert.ok(c.v >= c.rv && c.v + c.rv <= 1, ship);
  }
});

test('pooled industrial steel keeps the right hull mask when the player changes ships', () => {
  const steel = new THREE.MeshStandardMaterial();
  steel.userData.spacefaceMaterialRole = 'mechanical';
  steel.userData.spacefaceHullBounds = { center: [0, 0, 0], size: [14, 4, 8] };
  const bind = forgeShip => {
    steel.userData.forgeShip = forgeShip;
    return sharedMaterialFor(steel, {}, { wearClass: 'player', wear: 0.83 });
  };
  const hitch = bind('kestrel');
  assert.equal(hitch.userData.spacefaceHullWear.classId, 'hitch');
  assert.equal(bind('wasp').userData.spacefaceHullWear.classId, 'shiv');
  assert.equal(bind('mule').userData.spacefaceHullWear.classId, 'mule');
  assert.equal(bind('saucer').userData.spacefaceHullWear, undefined);
  assert.equal(bind('kestrel'), hitch);
});

test('the same class gives the same sheet bytes and two classes differ', () => {
  const a = wearSheetPixels('raider-medium'), b = wearSheetPixels('raider-medium');
  assert.ok(Buffer.from(a).equals(Buffer.from(b)));
  assert.ok(!Buffer.from(a).equals(Buffer.from(wearSheetPixels('hitch'))));
  assert.equal(wearSheetFor('hitch'), wearSheetFor('hitch'), 'one cached sheet per class');
});

test('a null class has no sheet and no payload', () => {
  assert.equal(wearSheetFor(null), null);
  assert.equal(wearPayloadFor(null, { center: [0, 0, 0], size: [1, 1, 1] }), null);
  const p = wearPayloadFor('hitch', { center: [1, 2, 3], size: [4, 5, 6] });
  assert.ok(p.texture, 'strength is the palette wear number, set by the caller');
});

for (const classId of WEAR_CLASSES) {
  test(`${classId}: every mark is a placed shape at its brief position, no noise`, () => {
    const plan = wearPlanFor(classId);
    const d = wearSheetPixels(classId);
    assert.equal(plan.streaks.length, WEAR_STREAKS);
    assert.equal(plan.seams.length, WEAR_SEAMS);
    assert.equal(plan.rash.length, WEAR_RASH_BITES);
    // Streaks: tapered, 0.15-0.45 long, 0.004-0.012 wide, present at the seam head and gone past the tail.
    for (const s of plan.streaks) {
      assert.ok(s.width >= 0.004 && s.width <= 0.012);
      assert.ok(s.length <= 0.45 + 1e-9 && (s.length >= 0.15 || s.length === s.head));
      assert.ok(at(d, s.head - 0.004, s.v, 0) > 60, 'soot at the seam');
      assert.ok(at(d, s.head - s.length * 0.95, s.v, 0) < at(d, s.head - 0.004, s.v, 0), 'fades toward the tail');
    }
    // Scorch: behind the nozzles only, capped at 0.55 alpha.
    for (const {u, v} of plan.scorch) assert.ok(at(d, u, v, 1) > 120, `scorch at v ${v}`);
    const runners = new Uint8Array(N * N);
    for (const [start, end, beam, width, drift] of plan.runs) {
      let rub = 0, oil = 0;
      for (let x = Math.round(start * N); x < Math.round(end * N); x++) {
        const t = (x - Math.round(start * N)) / (Math.round(end * N) - Math.round(start * N));
        const y = Math.round(N * (beam + t * drift));
        for (let j = -width - 2; j <= width + 2; j++) {
          const i = (y + j) * N + x;
          runners[i] = 1;
          rub += Number(d[i*4+2] > 150);
          oil += Number(d[i*4] > 150);
        }
      }
      assert.ok(rub > 0 && oil > 0, 'rubbed lip sits beside a dark oil line');
    }
    let maxScorch = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      if (d[i + 1] > 0) { assert.ok(x / N < WEAR_SCORCH_U_MAX, 'scorch stays behind the nozzles'); maxScorch = Math.max(maxScorch, d[i + 1]); }
      if (d[i + 2] > 0) {
        const u = x / N, v = y / N;
        assert.ok(runners[i / 4] || v < WEAR_RASH_EDGE_V || v > 1 - WEAR_RASH_EDGE_V || u > WEAR_RASH_NOSE_U, 'rash only on runners and edges');
      }
    }
    assert.ok(maxScorch <= Math.round(0.55 * 255));
    // Rash: bright and in the flank and nose bands; every bite is on the sheet.
    for (const b of plan.rash) assert.ok(at(d, b.u + 0.002, b.v + 0.002, 2) > 100);
    // Seams: full-height hairlines.
    for (const u of plan.seams) { const x = Math.round(u * N); assert.ok(d[(N/2 * N + x) * 4 + 3] > 0); assert.ok(d[(10 * N + x) * 4 + 3] > 0); }
    // Not noise: soot exists only on rows a planned streak covers, and most of the sheet is untouched.
    const rows = new Uint8Array(N);
    for (const s of plan.streaks) for (let y = Math.floor((s.v - 0.02 + Math.min(0, s.drift)) * N); y <= Math.ceil((s.v + 0.02 + Math.max(0, s.drift)) * N); y++) rows[y] = 1;
    let touched = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      if (d[i] > 0) assert.ok(rows[y] || runners[i / 4], `soot at row ${y} outside every streak or runner`);
      if (d[i] | d[i + 1] | d[i + 2] | d[i + 3]) touched++;
    }
    assert.ok(touched / (N * N) < 0.35, 'wear is sparse');
  });
}
