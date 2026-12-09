import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {
  WEAR_CLASSES, WEAR_SHEET, WEAR_STREAKS, WEAR_SEAMS, WEAR_RASH_BITES, WEAR_SCORCH_U_MAX, WEAR_SCORCH_V,
  WEAR_RASH_EDGE_V, WEAR_RASH_NOSE_U, wearClassFor, wearPayloadFor, wearPlanFor, wearSheetFor, wearSheetPixels,
} from '../src/render/illustratedWear.js';

const N = WEAR_SHEET;
const at = (data, u, v, ch) => data[(Math.min(N - 1, Math.floor(v * N)) * N + Math.min(N - 1, Math.floor(u * N))) * 4 + ch];

test('the same class gives the same sheet bytes and two classes differ', () => {
  const a = wearSheetPixels('raider-medium'), b = wearSheetPixels('raider-medium');
  assert.ok(Buffer.from(a).equals(Buffer.from(b)));
  assert.ok(!Buffer.from(a).equals(Buffer.from(wearSheetPixels('hitch'))));
  assert.equal(wearSheetFor('hitch'), wearSheetFor('hitch'), 'one cached sheet per class');
});

test('only the Hitch and raiders wear; civil and friendly hulls have no class and no payload', () => {
  assert.equal(wearClassFor({}), null);
  assert.equal(wearClassFor({ hitch: true }), 'hitch');
  assert.equal(wearClassFor({ hostile: true, hostileWeight: 'heavy' }), 'raider-heavy');
  assert.equal(wearClassFor({ hostile: true }), 'raider-medium');
  assert.equal(wearSheetFor(null), null);
  assert.equal(wearPayloadFor(null, { center: [0, 0, 0], size: [1, 1, 1] }), null);
  const p = wearPayloadFor('hitch', { center: [1, 2, 3], size: [4, 5, 6] });
  assert.ok(p.strength > 0 && p.texture);
});

test('strength 0 samples nothing: the hook gates the fetch on the strength uniform', () => {
  const surface = fs.readFileSync(new URL('../src/render/illustratedSurface.js', import.meta.url), 'utf8');
  assert.match(surface, /if \(sfWearStrength > 0\.0\) \{ \$\{WEAR_GLSL\} \}/);
  assert.match(surface, /wear\?\.strength \|\| 0/);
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
    for (const v of WEAR_SCORCH_V) assert.ok(at(d, 0.04, v, 1) > 20, `scorch at v ${v}`);
    let maxScorch = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      if (d[i + 1] > 0) { assert.ok(x / N < WEAR_SCORCH_U_MAX, 'scorch stays behind the nozzles'); maxScorch = Math.max(maxScorch, d[i + 1]); }
      if (d[i + 2] > 0) {
        const u = x / N, v = y / N;
        assert.ok(v < WEAR_RASH_EDGE_V || v > 1 - WEAR_RASH_EDGE_V || u > WEAR_RASH_NOSE_U, 'rash only on edges');
      }
    }
    assert.ok(maxScorch <= Math.round(0.55 * 255));
    // Rash: bright and in the flank and nose bands; every bite is on the sheet.
    for (const b of plan.rash) assert.ok(at(d, b.u + 0.002, b.v + 0.002, 2) > 100);
    // Seams: full-height hairlines.
    for (const u of plan.seams) { const x = Math.round(u * N); assert.ok(d[(512 * N + x) * 4 + 3] > 0); assert.ok(d[(10 * N + x) * 4 + 3] > 0); }
    // Not noise: soot exists only on rows a planned streak covers, and most of the sheet is untouched.
    const rows = new Uint8Array(N);
    for (const s of plan.streaks) for (let y = Math.floor((s.v - 0.02 + Math.min(0, s.drift)) * N); y <= Math.ceil((s.v + 0.02 + Math.max(0, s.drift)) * N); y++) rows[y] = 1;
    let touched = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      if (d[i] > 0) assert.ok(rows[y], `soot at row ${y} outside every streak`);
      if (d[i] | d[i + 1] | d[i + 2] | d[i + 3]) touched++;
    }
    assert.ok(touched / (N * N) < 0.35, 'wear is sparse');
  });
}
