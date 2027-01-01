// Check the weigh-in scale meshes against their triangle budgets.
//
// node tools/art/weigh/count.mjs [weigh-dir]
//
// weigh-dir defaults to assets/opening/weigh. It holds near.bin and
// far.bin (8 float32 LE per vertex: xyz, normal xyz, uv; nonindexed
// triangles) plus near.json and far.json mapping each part name to
// [startVertex, vertexCount]. Budgets: near < 60000 triangles,
// far < 8000 triangles.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const STRIDE = 8;
const VERTEX_BYTES = STRIDE * 4;
const NORMAL_TOLERANCE = 1e-3;
const LIMITS = { near: 60000, far: 8000 };
const dir = process.argv[2] ?? join('assets', 'opening', 'weigh');

function fail(message) {
  throw new Error(message);
}

async function loadJson(label, file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    fail(`${label}.json: cannot read ${file}`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    fail(`${label}.json: not valid JSON`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    fail(`${label}.json: expected an object mapping part names to [startVertex, vertexCount]`);
  }
  return data;
}

function checkRanges(label, parts, totalVertices) {
  const ranges = [];
  for (const [name, range] of Object.entries(parts)) {
    if (!Array.isArray(range) || range.length !== 2
      || !range.every((value) => Number.isInteger(value) && value >= 0)) {
      fail(`${label}.json part "${name}": expected [startVertex, vertexCount] of nonnegative integers`);
    }
    const [start, count] = range;
    if (count === 0) fail(`${label}.json part "${name}": vertexCount is 0`);
    if (count % 3 !== 0) fail(`${label}.json part "${name}": vertexCount ${count} is not a whole number of triangles`);
    if (start + count > totalVertices) {
      fail(`${label}.json part "${name}": range [${start}, ${start + count}) runs past ${totalVertices} vertices`);
    }
    ranges.push([start, count, name]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  let cursor = 0;
  for (const [start, count, name] of ranges) {
    if (start !== cursor) {
      fail(`${label}.json part "${name}": starts at ${start}, expected ${cursor} (gap or overlap)`);
    }
    cursor += count;
  }
  if (cursor !== totalVertices) {
    fail(`${label}.json: parts cover ${cursor} of ${totalVertices} vertices`);
  }
}

function checkVertices(label, view, vertexCount) {
  const at = (vertex, component) => view.getFloat32((vertex * STRIDE + component) * 4, true);
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    for (let component = 0; component < STRIDE; component++) {
      if (!Number.isFinite(at(vertex, component))) {
        fail(`${label}.bin vertex ${vertex} component ${component} is not finite`);
      }
    }
    const nx = at(vertex, 3);
    const ny = at(vertex, 4);
    const nz = at(vertex, 5);
    const length = Math.hypot(nx, ny, nz);
    if (Math.abs(length - 1) > NORMAL_TOLERANCE) {
      fail(`${label}.bin vertex ${vertex} normal length ${length} is not unit`);
    }
  }
}

function checkTriangles(label, view, vertexCount) {
  const at = (vertex, component) => view.getFloat32((vertex * STRIDE + component) * 4, true);
  for (let first = 0; first < vertexCount; first += 3) {
    const ux = at(first + 1, 0) - at(first, 0);
    const uy = at(first + 1, 1) - at(first, 1);
    const uz = at(first + 1, 2) - at(first, 2);
    const vx = at(first + 2, 0) - at(first, 0);
    const vy = at(first + 2, 1) - at(first, 1);
    const vz = at(first + 2, 2) - at(first, 2);
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz === 0) {
      fail(`${label}.bin triangle ${first / 3} (vertices ${first}..${first + 2}) is degenerate`);
    }
  }
}

async function checkMesh(label) {
  const bytes = await readFile(join(dir, `${label}.bin`)).catch(() => {
    fail(`${label}.bin: cannot read ${join(dir, `${label}.bin`)}`);
  });
  if (bytes.byteLength % VERTEX_BYTES !== 0) {
    fail(`${label}.bin: ${bytes.byteLength} bytes is not a whole number of ${VERTEX_BYTES}-byte vertices`);
  }
  const vertexCount = bytes.byteLength / VERTEX_BYTES;
  if (vertexCount % 3 !== 0) {
    fail(`${label}.bin: ${vertexCount} vertices is not a whole number of triangles`);
  }
  const triangles = vertexCount / 3;
  if (triangles >= LIMITS[label]) {
    fail(`${label}: ${triangles} triangles is not under the ${LIMITS[label]} budget`);
  }
  const parts = await loadJson(label, join(dir, `${label}.json`));
  checkRanges(label, parts, vertexCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  checkVertices(label, view, vertexCount);
  checkTriangles(label, view, vertexCount);
  return { parts, vertexCount, triangles };
}

const near = await checkMesh('near');
const far = await checkMesh('far');
const nearNames = Object.keys(near.parts).sort();
const farNames = Object.keys(far.parts).sort();
if (nearNames.join('\n') !== farNames.join('\n')) {
  const onlyNear = nearNames.filter((name) => !(name in far.parts));
  const onlyFar = farNames.filter((name) => !(name in near.parts));
  fail(`part names differ: only in near.json [${onlyNear.join(', ')}], only in far.json [${onlyFar.join(', ')}]`);
}
console.log(`near: ${near.triangles} triangles, ${near.vertexCount} vertices, ${nearNames.length} parts (budget < ${LIMITS.near})`);
console.log(`far: ${far.triangles} triangles, ${far.vertexCount} vertices, ${farNames.length} parts (budget < ${LIMITS.far})`);
console.log('ok');
