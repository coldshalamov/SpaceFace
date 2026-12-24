// Refresh the owner's material-pass work list without treating inventory as visual review.
// Per-package decisions live in separate event files; a changed package makes a decision stale.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = resolve(root, 'design/program/fleet/graphics-asset-review/material-pass');
const events = resolve(out, 'events');
const fileEvents = resolve(out, 'file-events');
const history = resolve(out, 'file-events.jsonl');
const reviews = new Map();
function indexReview(row, source) {
  reviews.set(row.path, { row, source: slash(relative(root, source)) });
}
const extensions = new Set([
  '.glb', '.gltf', '.fbx', '.obj', '.mtl', '.dae', '.stl', '.blend',
  '.png', '.jpg', '.jpeg', '.webp', '.ktx2', '.ktx', '.basis', '.hdr', '.exr',
  '.svg', '.tga', '.tif', '.tiff', '.bmp', '.avif', '.gif',
  '.mp4', '.webm', '.woff2',
]);
const slash = (path) => path.split(sep).join('/');

async function walk(dir, result = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) await walk(path, result);
    else if (entry.isFile() && extensions.has(extname(entry.name).toLowerCase())) result.push(path);
  }
  return result;
}

function glbJson(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'glTF') throw new Error('not a GLB');
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
}

await mkdir(events, { recursive: true });
await mkdir(fileEvents, { recursive: true });
// Read the archive once, then overlay individual edits. An unreviewed file
// no longer costs a hash, filesystem lookup and rejected promise.
for (const line of (await readFile(history, 'utf8')).split('\n')) {
  if (line) indexReview(JSON.parse(line), history);
}
for (const name of await readdir(fileEvents)) {
  if (!name.endsWith('.json')) continue;
  const path = resolve(fileEvents, name);
  const row = JSON.parse(await readFile(path, 'utf8'));
  if (name !== createHash('sha256').update(row.path).digest('hex') + '.json') throw new Error('Wrong review key: ' + name);
  indexReview(row, path);
}
const pilots = JSON.parse(await readFile(resolve(root, 'assets/ships/render-packages/pilots.json'), 'utf8')).pilots;
const packageRows = [];
for (const pilot of pilots) {
  const path = resolve(root, pilot.outputDir, 'render.glb');
  try {
    const bytes = await readFile(path);
    const gltf = glbJson(bytes);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    let review = null;
    try { review = JSON.parse(await readFile(resolve(events, `${pilot.key}.json`), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const status = !review ? 'pending' : review.packageSha256 === sha256 ? review.status : 'stale';
    const missingBaseColorUv = [];
    for (const mesh of gltf.meshes || []) for (const primitive of mesh.primitives || []) {
      const material = gltf.materials?.[primitive.material];
      const texture = material?.pbrMetallicRoughness?.baseColorTexture;
      if (!texture) continue;
      const uvSet = texture.extensions?.KHR_texture_transform?.texCoord ?? texture.texCoord ?? 0;
      if (primitive.attributes?.[`TEXCOORD_${uvSet}`] === undefined) {
        missingBaseColorUv.push({ material: material.name || '', texCoord: uvSet });
      }
    }
    packageRows.push({ key: pilot.key, runtimeAssetId: pilot.runtimeAssetId, slot: pilot.slot,
      package: slash(relative(root, path)), source: pilot.sourceUrl, sha256, status,
      ...(missingBaseColorUv.length ? { missingBaseColorUv } : {}),
      materials: (gltf.materials || []).map((m) => ({ name: m.name || '',
        baseColorMap: !!m.pbrMetallicRoughness?.baseColorTexture,
        normalMap: !!m.normalTexture, emissive: !!m.emissiveTexture || (m.emissiveFactor || []).some((v) => v > 0) })),
      ...(review ? { reviewEvent: slash(relative(root, resolve(events, `${pilot.key}.json`))) } : {}) });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    packageRows.push({ key: pilot.key, runtimeAssetId: pilot.runtimeAssetId, slot: pilot.slot,
      package: slash(relative(root, path)), source: pilot.sourceUrl, status: 'missing' });
  }
}
packageRows.sort((a, b) => a.key.localeCompare(b.key));

const packageByPath = new Map(packageRows.map((row) => [row.package, row]));
const packageBySourcePath = new Map(packageRows.map((row) => [row.source, row]));
const visualRows = [];
const visualFiles = await walk(resolve(root, 'assets'));
await walk(resolve(root, 'styles/fonts'), visualFiles);
for (const path of visualFiles.sort()) {
  const rel = slash(relative(root, path));
  // Temporary previews are not game assets and do not enter the work list.
  if (rel.startsWith('assets/ships/forge/preview/')
    || rel.split('/').some((part) => part.startsWith('__codex_'))) continue;
  const info = await stat(path);
  let scope = 'source-or-runtime-unresolved';
  if (rel.startsWith('assets/third_party/')) scope = 'third-party-reference';
  else if (rel.startsWith('assets/ships/release/')) scope = 'release';
  else if (rel.startsWith('styles/fonts/')) scope = 'font';
  const packageRow = packageByPath.get(rel);
  const packageInput = packageBySourcePath.get(rel);
  if (packageInput) scope = 'render-package-input';
  const review = reviews.get(rel);
  const fileReview = review?.row;
  let status = packageRow?.status || (packageInput ? 'package-input' : 'unreviewed-file');
  if (fileReview) {
    const sha256 = createHash('sha256').update(await readFile(path)).digest('hex');
    status = fileReview.path === rel && fileReview.sha256 === sha256 ? fileReview.status : 'stale';
  }
  visualRows.push({ path: rel, scope, bytes: info.size, status,
    ...(packageInput ? { renderPackage: packageInput.package } : {}),
    ...(fileReview ? { reviewEvent: review.source } :
      packageRow?.reviewEvent ? { reviewEvent: packageRow.reviewEvent } : {}) });
}
await writeFile(resolve(out, 'packages.jsonl'), packageRows.map((row) => JSON.stringify(row)).join('\n') + '\n');
await writeFile(resolve(out, 'visual-files.jsonl'), visualRows.map((row) => JSON.stringify(row)).join('\n') + '\n');
const counts = {};
for (const row of packageRows) counts[row.status] = (counts[row.status] || 0) + 1;
console.log(JSON.stringify({ packages: packageRows.length, packageStatus: counts,
  visualFiles: visualRows.length, output: slash(relative(root, out)) }, null, 2));
