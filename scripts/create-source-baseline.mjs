#!/usr/bin/env node
// Create an immutable, probe-only source overlay from one frozen git commit.
// The output belongs under .devshots/ and embeds either explicitly named runtime files or,
// with --all-runtime, index.html + both Three.js modules + the complete src/**/*.{js,json},
// scripts/lib runtime and styles trees.
// An explicit working-tree candidate can also pin asset hashes without embedding the assets.
// All unlisted working-tree files stay outside the capture.

import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, createReadStream, createWriteStream, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { streamGitCatFileBatch } from './lib/gitCatFileBatch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const {
  normalizeSourceOverlayPath, sourceOverlayDigest,
  SOURCE_OVERLAY_MAX_FILES, SOURCE_OVERLAY_MAX_FILE_BYTES, SOURCE_OVERLAY_MAX_TOTAL_BYTES,
  SOURCE_OVERLAY_MAX_JSON_BYTES, SOURCE_OVERLAY_RUNTIME_PATH_POLICY,
} = createRequire(import.meta.url)('./lib/gameServer.cjs');

// Historical performance write set. Keep this list deliberately explicit: the baseline is meant
// to pin the files owned by the performance campaign while every other source, asset, and package
// remains the current checkout. A path absent from the frozen commit is recorded and skipped.
const DEFAULT_PERFORMANCE_PATHS = Object.freeze([
  'index.html',
  'src/core/physicsAuthority.js',
  'src/core/presentationRunner.js',
  'src/core/sg02DynamicBodyOwner.js',
  'src/core/simLaneMain.js',
  'src/core/wholeSimBrowserWorker.js',
  'src/core/simulationRunner.js',
  'src/data/lookMoods.js',
  'src/render/clearanceQuery.js',
  'src/render/illustratedSurface.js',
  'src/render/look.js',
  'src/render/partsLibrary.js',
  'src/render/renderer.js',
  'src/render/rigidOpaqueBatchPolicy.js',
  'src/render/vfx.js',
  'src/render/vfx/effectsCause.js',
  'src/systems/missions.js',
  'src/systems/survivalWave.js',
  'src/ui/screenManager.js',
  'src/ui/station/screens/market.js',
  'src/world/activityRuntime.js',
]);

const SOURCE_RUNTIME_EXTENSIONS = Object.freeze(new Set(['.js', '.json']));
const SCRIPT_RUNTIME_EXTENSIONS = Object.freeze(new Set(['.js', '.mjs', '.cjs']));

function value(name) {
  const prefix = `${name}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : null;
}

function allValues(name) {
  const prefix = `${name}=`;
  return process.argv.filter((arg) => arg.startsWith(prefix)).map((arg) => arg.slice(prefix.length));
}

function usage(message) {
  if (message) console.error(`create-source-baseline: ${message}`);
  console.error('Usage: node scripts/create-source-baseline.mjs [--working-tree] [--all-runtime | --path=index.html --path=src/main.js] [--paths-file=owned.txt] [--candidate-assets-file=assets.txt] [--commit=HEAD] [--out=.devshots/source-baselines/name.json.gz]');
  process.exitCode = 2;
  return null;
}

function repoRelative(valueToNormalize) {
  const raw = String(valueToNormalize || '').trim().replace(/\\/g, '/');
  if (!raw || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return null;
  const normalized = path.posix.normalize(raw);
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) return null;
  return normalizeSourceOverlayPath(normalized);
}

function frozenCommit(ref) {
  const result = execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], {
    cwd: ROOT, encoding: 'utf8', windowsHide: true,
  }).trim().toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(result)) throw new Error(`git did not return a full commit for ${ref}`);
  return result;
}

function listTrackedPathsAtCommit(commit, prefix, include = () => true) {
  const listing = execFileSync('git', ['ls-tree', '-r', '-z', '--name-only', commit, '--', prefix], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  return String(listing || '').split('\0')
    .map((relativePath) => relativePath.replace(/\\/g, '/'))
    .filter((relativePath) => relativePath.startsWith(`${prefix}/`) && include(relativePath))
    .sort();
}

function listSrcRuntimePathsAtCommit(commit) {
  return listTrackedPathsAtCommit(commit, 'src', (relativePath) =>
    SOURCE_RUNTIME_EXTENSIONS.has(path.extname(relativePath).toLowerCase()));
}

function listScriptRuntimePathsAtCommit(commit) {
  return listTrackedPathsAtCommit(commit, 'scripts/lib', (relativePath) =>
    SCRIPT_RUNTIME_EXTENSIONS.has(path.extname(relativePath).toLowerCase()));
}

function listStylesPathsAtCommit(commit) {
  return listTrackedPathsAtCommit(commit, 'styles');
}

async function listWorkingTreePaths(prefix, include = () => true) {
  const trackedListing = execFileSync('git', ['ls-files', '-z', '--', prefix], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  const paths = new Set(String(trackedListing || '').split('\0')
    .map((relativePath) => relativePath.replace(/\\/g, '/'))
    .filter((relativePath) => relativePath.startsWith(`${prefix}/`) && include(relativePath)));
  const walk = async (relativeDirectory) => {
    let entries;
    try {
      entries = await readdir(path.join(ROOT, relativeDirectory), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const relativePath = path.posix.join(relativeDirectory.replace(/\\/g, '/'), entry.name);
      if (entry.isDirectory()) {
        await walk(relativePath);
      } else if (entry.isFile() && include(relativePath)) {
        paths.add(relativePath);
      }
    }
  };
  await walk(prefix);
  return [...paths].sort();
}

async function listScriptRuntimePathsAtWorkingTree() {
  return listWorkingTreePaths('scripts/lib', (relativePath) =>
    SCRIPT_RUNTIME_EXTENSIONS.has(path.extname(relativePath).toLowerCase()));
}

async function listStylesPathsAtWorkingTree() {
  return listWorkingTreePaths('styles');
}

function bytesAtWorkingTree(relativePath, budget) {
  const file = path.join(ROOT, relativePath);
  const info = statSync(file);
  if (!info.isFile() || info.size > SOURCE_OVERLAY_MAX_FILE_BYTES) {
    throw new Error(`source overlay file is not a supported file size: ${relativePath}`);
  }
  if (info.size > budget) throw new Error('source overlay manifest exceeds the total byte limit');
  return readFileSync(file);
}

async function captureCandidateAssetPins(listPath, embeddedPaths) {
  if (listPath === null) return [];
  if (!listPath) throw new Error('--candidate-assets-file requires a path list');
  const input = await readFile(path.resolve(ROOT, listPath), 'utf8');
  const paths = input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map(repoRelative);
  if (!paths.length || paths.some((file) => !file?.startsWith('assets/'))) {
    throw new Error('candidate asset pins must name files under assets/');
  }
  if (new Set(paths).size !== paths.length || paths.some((file) => embeddedPaths.has(file))) {
    throw new Error('a candidate asset path must appear only once');
  }
  // A pin is {path, bytes, sha256}: the asset body is hashed and discarded, never embedded in the
  // manifest. So there is no reason to hold it in memory or to cap its size — a 40 MB wholesale ship
  // hashes exactly as reliably as a 40 KB prop. This used to read whole bodies and refuse anything
  // over SOURCE_OVERLAY_MAX_FILE_BYTES, which rejected real shipped assets (a 9.2 MB place GLB) from
  // a path whose only job is hashing it. Streaming keeps memory flat regardless of asset size.
  const pins = [];
  for (const file of paths.sort()) {
    const absolute = path.join(ROOT, file);
    const info = await stat(absolute);
    if (!info.isFile() || info.size < 1) {
      throw new Error(`invalid candidate asset size or type: ${file}`);
    }
    const hash = createHash('sha256');
    let bytes = 0;
    await new Promise((resolve, reject) => {
      const stream = createReadStream(absolute, { highWaterMark: 1 << 20 });
      stream.on('data', (chunk) => { bytes += chunk.length; hash.update(chunk); });
      stream.once('error', reject);
      stream.once('end', resolve);
    });
    if (bytes !== info.size) throw new Error(`candidate asset changed while reading: ${file}`);
    pins.push({ path: file, bytes, sha256: hash.digest('hex') });
  }
  return pins;
}

// Keep the metadata for the final digest, stream each encoded body once.
// This lets a full runtime fit without materializing a second copy in JSON.
async function writeBaseline(output, paths, usingDefaultPaths, sourceCommit) {
  if (paths.length > SOURCE_OVERLAY_MAX_FILES) {
    throw new Error(`source overlay capture exceeds ${SOURCE_OVERLAY_MAX_FILES} files`);
  }
  const inventory = [];
  const omittedPaths = [];
  let budget = SOURCE_OVERLAY_MAX_TOTAL_BYTES;
  const assetPins = await captureCandidateAssetPins(candidateAssetsFile, new Set(paths));
  const sourceMode = (workingTree ? 'working-tree' : 'git-commit') + (allRuntime ? '-all-runtime' : '');
  const captureScope = allRuntime ? 'all-runtime' : 'performance-paths';
  let digest;

  function* workingFiles() {
    for (const file of paths) {
      yield existsSync(path.join(ROOT, file)) ? bytesAtWorkingTree(file, budget) : null;
    }
  }

  async function* encode() {
    const bodies = workingTree ? workingFiles() : streamGitCatFileBatch(sourceCommit, paths, {
      cwd: ROOT,
      maxBlobBytes: SOURCE_OVERLAY_MAX_FILE_BYTES,
      // A missing object echoes its entire requested path in the frame header.
      maxOutputBytes: paths.reduce((sum, file) => sum + Buffer.byteLength(file) + 96, budget),
    });
    yield '{"files":[';
    let index = 0;
    for await (const body of bodies) {
      const file = paths[index++];
      if (body === null) {
        if (!usingDefaultPaths && !(workingTree && allRuntime)) {
          throw new Error(`source path is absent ${workingTree ? 'in the working tree' : 'at ' + sourceCommit}: ${file}`);
        }
        omittedPaths.push(file);
        continue;
      }
      if (body.length > SOURCE_OVERLAY_MAX_FILE_BYTES) throw new Error(`source overlay file is too large: ${file}`);
      budget -= body.length;
      if (budget < 0) throw new Error('source overlay manifest exceeds the total byte limit');
      const entry = { path: file, bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') };
      const comma = inventory.length ? ',' : '';
      inventory.push(entry);
      yield comma + JSON.stringify({ ...entry, contentBase64: body.toString('base64') });
    }
    if (!inventory.length) throw new Error('none of the requested source paths exist at the frozen commit');
    inventory.push(...assetPins);
    digest = sourceOverlayDigest(inventory);
    yield '],' + JSON.stringify({
      schema: 'spaceface.sourceBaseline.v1', sourceCommit, sourceMode, workingTree, captureScope,
      runtimePathPolicy: allRuntime ? SOURCE_OVERLAY_RUNTIME_PATH_POLICY : 'explicit performance path set',
      sourceOverlayDigest: digest, requestedPaths: paths, omittedPaths, createdAt: new Date().toISOString(),
      ...(assetPins.length ? { assetPins } : {}),
    }).slice(1) + '\n';
  }

  async function* boundedJson() {
    let bytes = 0;
    for await (const chunk of encode()) {
      bytes += Buffer.byteLength(chunk);
      if (bytes > SOURCE_OVERLAY_MAX_JSON_BYTES) throw new Error('source overlay manifest exceeds the JSON byte limit');
      yield chunk;
    }
  }

  await mkdir(path.dirname(output), { recursive: true });
  const temporary = `${output}.tmp-${randomUUID()}`;
  const compression = path.extname(output).toLowerCase() === '.gz' ? [createGzip({ level: 2 })] : [];
  try {
    await pipeline(boundedJson(), ...compression, createWriteStream(temporary));
    await rename(temporary, output);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
  return {
    manifest: output, sourceCommit, sourceMode, captureScope, sourceOverlayDigest: digest,
    fileCount: inventory.length,
    totalBytes: inventory.reduce((sum, file) => sum + file.bytes, 0),
    ...(assetPins.length ? { assetPinCount: assetPins.length } : {}),
  };
}

const commitRef = value('--commit') || 'HEAD';
const workingTree = process.argv.includes('--working-tree');
const allRuntime = process.argv.includes('--all-runtime');
const candidateAssetsFile = value('--candidate-assets-file');
const outputArg = value('--out');
const name = value('--name') || `baseline-${commitRef.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase().slice(0, 32)}`;
const output = path.resolve(ROOT, outputArg || path.join('.devshots', 'source-baselines', `${name}.json.gz`));
const outputRel = path.relative(ROOT, output).replace(/\\/g, '/');
if (!outputRel.startsWith('.devshots/') || outputRel.includes('/../') || outputRel === '.devshots') {
  usage('--out must remain inside the ignored .devshots directory');
} else if (workingTree && value('--commit') && value('--commit') !== 'HEAD') {
  usage('--working-tree requires --commit=HEAD when a commit is supplied');
} else if (candidateAssetsFile !== null && !workingTree) {
  usage('--candidate-assets-file requires --working-tree');
} else {
  const direct = allValues('--path');
  const fromFile = value('--paths-file');
  if (allRuntime && (direct.length > 0 || fromFile)) {
    usage('--all-runtime cannot be combined with --path or --paths-file');
  } else {
    try {
      const sourceCommit = frozenCommit(commitRef);
      let fileList = [...direct];
      if (fromFile) {
        const file = path.resolve(ROOT, fromFile);
        const text = await readFile(file, 'utf8');
        fileList.push(...text.split(/\r?\n/).map((line) => line.replace(/#.*/, '').trim()).filter(Boolean));
      }
      const usingDefaultPaths = fileList.length === 0 && !allRuntime;
      if (allRuntime) {
        fileList = [
          'index.html',
          'vendor/three.module.js',
          'vendor/three.core.js',
          ...(workingTree
            ? await listWorkingTreePaths('src', (relativePath) =>
              SOURCE_RUNTIME_EXTENSIONS.has(path.extname(relativePath).toLowerCase()))
            : listSrcRuntimePathsAtCommit(sourceCommit)),
          ...(workingTree ? await listScriptRuntimePathsAtWorkingTree() : listScriptRuntimePathsAtCommit(sourceCommit)),
          ...(workingTree ? await listStylesPathsAtWorkingTree() : listStylesPathsAtCommit(sourceCommit)),
        ];
      } else if (usingDefaultPaths) {
        fileList = [...DEFAULT_PERFORMANCE_PATHS];
      }
      const normalizedPaths = fileList.map(repoRelative);
      if (!normalizedPaths.length || normalizedPaths.some((entry) => !entry)) {
        usage('at least one allowed source path is required');
      } else {
        const uniquePaths = [...new Set(normalizedPaths)].sort();
        if (uniquePaths.length !== normalizedPaths.length) {
          usage('duplicate source paths are not allowed');
        } else {
          const receipt = await writeBaseline(output, uniquePaths, usingDefaultPaths, sourceCommit);
          console.log(JSON.stringify(receipt, null, 2));
        }
      }
    } catch (error) {
      console.error(`create-source-baseline: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
