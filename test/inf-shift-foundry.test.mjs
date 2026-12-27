import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { BoxGeometry, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';
import { FOUNDRY_FLOOR_TOP_Y, foundryHallDefinition } from '../src/data/foundryHall.js';
import { createFoundryDoorMotion, doorLeafCount, foundryDoorStroke } from '../src/render/arenaSets/foundryDoorMotion.js';
import { warningLevel } from '../src/render/arenaSets/foundrySet.js';

// --- SHIFT-27: safety stencil cell 14 reads KEEP HANDS. / CLEAR. ---

function decodePng(buf) {
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'PNG signature');
  let off = 8, width = 0, height = 0, bitDepth = 0, colorType = -1;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  assert.equal(bitDepth, 8);
  assert.equal(colorType, 6, 'atlas is RGBA');
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4, stride = width * bpp;
  const out = Buffer.alloc(width * height * bpp);
  const paeth = (a, b, c) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = y * stride, prev = (y - 1) * stride;
    for (let i = 0; i < stride; i++) {
      const v = raw[y * (stride + 1) + 1 + i];
      const a = i >= bpp ? out[row + i - bpp] : 0;
      const b = y > 0 ? out[prev + i] : 0;
      const c = i >= bpp && y > 0 ? out[prev + i - bpp] : 0;
      let x;
      if (filter === 0) x = v;
      else if (filter === 1) x = v + a;
      else if (filter === 2) x = v + b;
      else if (filter === 3) x = v + Math.floor((a + b) / 2);
      else if (filter === 4) x = v + paeth(a, b, c);
      else assert.fail(`unknown PNG filter ${filter}`);
      out[row + i] = x & 255;
    }
  }
  return { width, height, data: out };
}

test('SHIFT-27: stencil cell 14 is KEEP HANDS. / CLEAR., fitted inside the cell', () => {
  const generator = readFileSync(new URL('../tools/art/foundry_stencil_atlas.py', import.meta.url), 'utf8');
  assert.ok(generator.includes("'KEEP HANDS.'"), 'generator draws the new first line');
  assert.ok(generator.includes("'CLEAR.'"), 'generator draws CLEAR. as the second line');
  assert.ok(!generator.includes("['KEEP', 'CLEAR']"), 'the old two-word stencil is gone');

  const png = decodePng(readFileSync(new URL('../assets/background/foundry-stencils-v1.png', import.meta.url)));
  assert.equal(png.width, 1024);
  assert.equal(png.height, 1024);
  // Cell 14 (row 3, col 2): the 208 px square in the middle of its 256 x 224 cell.
  const x0 = 536, y0 = 680, size = 208;
  const alpha = (x, y) => png.data[((y0 + y) * png.width + x0 + x) * 4 + 3];
  const painted = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (alpha(x, y) > 80) painted.push([x, y]);
  assert.ok(painted.length > 2600, `cell 14 carries the stencil paint (${painted.length} px)`);
  const minX = Math.min(...painted.map(p => p[0])), maxX = Math.max(...painted.map(p => p[0]));
  const minY = Math.min(...painted.map(p => p[1])), maxY = Math.max(...painted.map(p => p[1]));
  // Never print over a hazard edge: paint keeps a clear margin from every cell edge.
  assert.ok(minX >= 12 && maxX <= size - 13 && minY >= 12 && maxY <= size - 13,
    `stencil fits inside the cell (x ${minX}..${maxX}, y ${minY}..${maxY})`);

  // Two text rows: row bands of paint separated by a clear gap.
  const rowCounts = Array.from({ length: size }, (_, y) =>
    painted.filter(([, py]) => py === y).length);
  const bands = [];
  let start = null;
  rowCounts.forEach((count, y) => {
    if (count > 0 && start === null) start = y;
    if (count === 0 && start !== null) { bands.push([start, y - 1]); start = null; }
  });
  if (start !== null) bands.push([start, size - 1]);
  assert.equal(bands.length, 2, `KEEP HANDS. / CLEAR. is two lines (bands ${JSON.stringify(bands)})`);
  assert.ok(bands[1][0] - bands[0][1] > 8, 'a clear gap separates the two lines');

  const bandWidth = ([by0, by1]) => {
    const xs = painted.filter(([, py]) => py >= by0 && py <= by1).map(([px]) => px);
    return { width: maxOf(xs) - minOf(xs) + 1, centre: (maxOf(xs) + minOf(xs)) / 2 };
  };
  const maxOf = xs => xs.reduce((m, v) => Math.max(m, v), -Infinity);
  const minOf = xs => xs.reduce((m, v) => Math.min(m, v), Infinity);
  const [first, second] = bands.map(bandWidth);
  assert.ok(first.width > 146, `the long first line spans the cell (${first.width} px)`);
  assert.ok(first.width > second.width * 1.5,
    `KEEP HANDS. is far wider than CLEAR. (${first.width} vs ${second.width} px)`);
  assert.ok(Math.abs(first.centre - size / 2) < 25 && Math.abs(second.centre - size / 2) < 25,
    'both lines are centred in the cell');
});

test('SHIFT-27: the rest of the atlas is intact (hazard triangle cell still painted)', () => {
  const png = decodePng(readFileSync(new URL('../assets/background/foundry-stencils-v1.png', import.meta.url)));
  // Cell 13 (row 3, col 1): hazard triangle.
  let count = 0;
  for (let y = 672; y < 896; y++) for (let x = 256; x < 512; x++) {
    if (png.data[(y * png.width + x) * 4 + 3] > 80) count++;
  }
  assert.ok(count > 2600, `cell 13 still carries paint (${count} px)`);
});

test('foundry doors ratchet: three teeth open, two teeth and a drop shut', () => {
  const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: got ${actual}, want ${expected}`);
  close(foundryDoorStroke(0, true), 0, 'opening 0');
  close(foundryDoorStroke(0.2, true), 1 / 3, 'opening 0.2');
  close(foundryDoorStroke(1 / 3, true), 1 / 3, 'opening 1/3');
  close(foundryDoorStroke(0.55, true), 2 / 3, 'opening 0.55');
  close(foundryDoorStroke(0.9, true), 1, 'opening 0.9');
  close(foundryDoorStroke(1, true), 1, 'opening 1');
  assert.ok(foundryDoorStroke(0.1, true) > 0.25, 'ease-out tooth rises fast');
  close(foundryDoorStroke(1, false), 1, 'closing 1');
  close(foundryDoorStroke(0.8, false), 2 / 3, 'closing 0.8');
  close(foundryDoorStroke(0.4, false), 1 / 3, 'closing 0.4');
  close(foundryDoorStroke(0.25, false), 1 / 3, 'closing 0.25');
  close(foundryDoorStroke(0.1, false), (1 / 3) * (1 - 0.25), 'closing 0.1');
  close(foundryDoorStroke(0, false), 0, 'closing 0');
});
test('Foundry door uploads retain skipped shutters, lift panels and warning lamps until drawn', () => {
  const doors = foundryHallDefinition().doors.map(door => ({
    door, open: 0, target: 0, closeAt: 20, lampsAt: 0, top: FOUNDRY_FLOOR_TOP_Y + 48,
  }));
  const geometry = new BoxGeometry(), material = new MeshBasicMaterial();
  const leaves = new InstancedMesh(geometry, material, doorLeafCount(doors));
  const doorLamps = new InstancedMesh(geometry, material, doors.length * 2);
  const motion = createFoundryDoorMotion({ doors, leaves, doorLamps, leafColor: 0x222222, hazardColor: 0xffaa00 });
  const panels = leaves.instanceMatrix, lamps = doorLamps.instanceMatrix;
  motion(0, 0, true);
  const drawn = [panels, lamps].map(attr => {
    attr.onUploadCallback();
    return attr.array.slice();
  });
  const versions = () => [panels.version, lamps.version];
  const seated = versions();
  motion(0, 1, true);
  assert.deepEqual(versions(), seated);
  doors[2].target = 1;
  motion(.03, 1.03, true);
  assert.deepEqual(panels.updateRanges, [{ start: 8 * 16, count: 4 * 16 }]);
  assert.deepEqual(lamps.updateRanges, [{ start: 4 * 16, count: 2 * 16 }]);
  // Skip the draw. The lift starts before the previous door reaches its stop.
  doors.find(d => d.door.opening).target = 1;
  motion(.03, 1.06, true);
  motion(1, 2.06, true);
  for (const [i, attr] of [panels, lamps].entries()) {
    let sent = 0;
    for (const { start, count } of attr.updateRanges) {
      drawn[i].set(attr.array.subarray(start, start + count), start);
      sent += count;
    }
    assert.equal(sent, (i ? 4 : 20) * 16);
    assert.deepEqual(drawn[i], attr.array);
    attr.onUploadCallback();
  }
  const open = versions();
  motion(.03, 2.09, true);
  assert.deepEqual(versions(), open);
  assert.deepEqual(panels.updateRanges, []);
  assert.deepEqual(lamps.updateRanges, []);
});

// --- SHIFT-29: last safety tooth settles on the frame open hits 0 ---

test('SHIFT-29: tooth bands publish seated on the close frame open reaches 0', () => {
  const geometry = new BoxGeometry(1, 1, 1);
  const material = new MeshBasicMaterial();
  const leaves = new InstancedMesh(geometry, material, 4);
  const lamps = new InstancedMesh(geometry, material, 2);
  const writes = [];
  const write = leaves.setMatrixAt.bind(leaves);
  leaves.setMatrixAt = (index, matrix) => { writes.push(index); return write(index, matrix); };

  const state = {
    door: { halfWidth: 40, local: { x: 100, z: 200 }, along: { x: 1, z: 0 }, normal: { x: 0, z: 1 } },
    open: 1, target: 1, closeAt: 0.5, lampsAt: 0, top: FOUNDRY_FLOOR_TOP_Y + 48,
  };
  const motion = createFoundryDoorMotion({
    doors: [state], leaves, doorLamps: lamps, leafColor: 0x222222, hazardColor: 0xffaa00,
  });
  const matrix = new Matrix4();
  const bandX = slot => { leaves.getMatrixAt(slot, matrix); return matrix.elements[12]; };

  // closeAt passes on the first call: target flips to 0 and the grind begins.
  writes.length = 0;
  motion(0.3, 0.6, 0);
  assert.equal(state.target, 0, 'closeAt flips the door to closing in render motion');
  assert.ok(state.open > 0.6 && state.open < 0.7, `grinding down (open ${state.open})`);
  motion(0.3, 0.9, 0);
  assert.ok(state.open > 0.3 && state.open < 0.4, `still closing (open ${state.open})`);
  assert.notEqual(bandX(1), 80, 'tooth band is not seated while the door is still closing');

  // The frame open hits 0: every leaf slot, both tooth bands included, publishes.
  writes.length = 0;
  motion(0.3, 1.2, 0);
  assert.equal(state.open, 0, 'open reaches 0 on this frame');
  assert.deepEqual(writes, [0, 1, 2, 3], 'leaf and tooth-band slots publish on the settle frame');
  // Seated bands: side slides at halfWidth/2 around the door local seat.
  assert.ok(Math.abs(bandX(1) - 80) < 1e-6, `left tooth seated at x=80 (got ${bandX(1)})`);
  assert.ok(Math.abs(bandX(3) - 120) < 1e-6, `right tooth seated at x=120 (got ${bandX(3)})`);
  leaves.getMatrixAt(1, matrix);
  assert.ok(Math.abs(matrix.elements[13] - (FOUNDRY_FLOOR_TOP_Y + 40 * 0.42)) < 1e-4, 'tooth band at its seat height');
  assert.ok(Math.abs(matrix.elements[14] - 205.6) < 1e-4, 'tooth band on the door face');

  // Settled: later frames publish nothing for the leaves.
  writes.length = 0;
  motion(0.3, 1.5, 0);
  assert.deepEqual(writes, [], 'a seated door does not republish');
});

// --- SHIFT-30: work-lights go dark between scheduled pulses ---

test('SHIFT-30: warningLevel returns to 0 between pulses, peaks unchanged', () => {
  // Peak ages of the existing sine pulse train (period 2*pi/18), after the 0.25 s ramp.
  for (let k = 1; k <= 3; k++) {
    const peakAge = (Math.PI / 2 + 2 * Math.PI * k) / 18;
    assert.ok(Math.abs(warningLevel(peakAge, false) - 1) < 1e-9,
      `pulse ${k} peak unchanged at 1.0 (age ${peakAge})`);
    const darkAge = peakAge + Math.PI / 18; // half a period later: the old trough.
    assert.equal(warningLevel(darkAge, false), 0, `level is dark between pulses (age ${darkAge})`);
  }
  // A distinct dark gap, not a momentary dip: a run of sampled ages at exactly 0
  // sits between the first two peaks.
  let longestDarkRun = 0, run = 0;
  for (let age = 0.3; age <= 1.2; age += 0.001) {
    run = warningLevel(age, false) === 0 ? run + 1 : 0;
    longestDarkRun = Math.max(longestDarkRun, run);
  }
  assert.ok(longestDarkRun >= 100, `dark gap lasts ~0.1 s or more (${longestDarkRun} ms sampled)`);
  // Peaks over a warning still reach the old full level, never above it.
  let peak = 0;
  for (let age = 0.25; age <= 2; age += 0.001) peak = Math.max(peak, warningLevel(age, false));
  assert.ok(peak > 0.999 && peak <= 1, `sampled peak is the old 1.0 (got ${peak})`);
  // Ramp and reduced-flashing behaviour kept: ramp at 0.125 s is half, steady 0.85 after.
  assert.equal(warningLevel(0, false), 0);
  assert.ok(Math.abs(warningLevel(0.125, true) - 0.425) < 1e-9, 'ramp unchanged under reduced flashing');
  for (const age of [0.3, 0.5, 1, 1.7]) {
    assert.ok(Math.abs(warningLevel(age, true) - 0.85) < 1e-9, `steady 0.85 under reduced flashing (age ${age})`);
  }
});
