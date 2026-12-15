#!/usr/bin/env node
// Generates the measured world-site asset pins (source/release SHA-256 and byte counts, and
// socket transforms) in src/data/worldSiteAssetBindings.js from the release manifest and the
// bound source/release GLBs. Hand-authored design (part ids, socket roles, visual centers,
// comments) stays in the bindings file; this script owns only the generated block.
//
//   node scripts/gen-world-site-bindings.mjs          rewrite the generated block
//   node scripts/gen-world-site-bindings.mjs --check  fail when the block is stale

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = 'src/data/worldSiteAssetBindings.js';
const RELEASE_MANIFEST = 'assets/ships/release/release_manifest.json';
const BEGIN = '// <generated:world-site-bindings>';
const END = '// </generated:world-site-bindings>';
const JSON_CHUNK = 0x4e4f534a;

const HEADER = [
  '// Generated from assets/ships/release/release_manifest.json and the bound source/release GLBs',
  '// by scripts/gen-world-site-bindings.mjs. Do not hand-edit; run `node scripts/gen-world-site-bindings.mjs`.',
];

function parseGlb(root, relPath) {
  const bytes = readFileSync(join(root, relPath));
  if (bytes.length < 12 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2) {
    throw new Error(`${relPath}: not a GLB v2 file`);
  }
  if (bytes.readUInt32LE(8) !== bytes.length) throw new Error(`${relPath}: declared length does not match file size`);
  let json = null;
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) throw new Error(`${relPath}: truncated chunk header`);
    const length = bytes.readUInt32LE(offset);
    const type = bytes.readUInt32LE(offset + 4);
    if (offset + 8 + length > bytes.length) throw new Error(`${relPath}: chunk exceeds file size`);
    if (type === JSON_CHUNK) json = JSON.parse(bytes.subarray(offset + 8, offset + 8 + length).toString('utf8').trim());
    offset += 8 + length;
  }
  if (!json) throw new Error(`${relPath}: no JSON chunk`);
  return {
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    json,
  };
}

function nodeTransform(node) {
  return {
    translation: node.translation || [0, 0, 0],
    rotation: node.rotation || [0, 0, 0, 1],
    scale: node.scale || [1, 1, 1],
  };
}

function nodeSemanticRole(node = {}) {
  // assetLoader reads extras.spaceface.role (the Second Measure sockets). Older
  // places still stamp semanticRole / spaceface.socketRole.
  const spaceface = node.extras?.spaceface;
  return node.extras?.['spaceface.socketRole']
    || spaceface?.role
    || spaceface?.semanticRole
    || node.extras?.['spaceface.semanticRole']
    || null;
}

function assetMetadata(json) {
  const extras = json.asset?.extras || {};
  return extras.spacefaceAsset && typeof extras.spacefaceAsset === 'object'
    ? extras.spacefaceAsset
    : extras;
}

function sameTransform(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export async function measureWorldSiteAssetPins(root = ROOT, { allowMetadataOnly = false } = {}) {
  const bindingsModule = await import(pathToFileURL(join(root, TARGET)).href);
  const worldSiteBindings = bindingsModule.WORLD_SITE_ASSET_BINDINGS;
  const releaseManifest = JSON.parse(readFileSync(join(root, RELEASE_MANIFEST), 'utf8'));
  const releaseById = new Map((releaseManifest.assets || []).map((entry) => [entry.id, entry]));
  const pins = {};

  for (const [placeId, binding] of Object.entries(worldSiteBindings)) {
    const partId = binding.partId;
    const row = releaseById.get(partId);
    if (!row) throw new Error(`${placeId}: no '${partId}' row in ${RELEASE_MANIFEST}`);
    if (row.source !== binding.source.path || row.release !== binding.release.path) {
      throw new Error(`${placeId}: release manifest paths ${row.source} / ${row.release} do not match the canonical binding paths`);
    }
    const hasSource = existsSync(join(root, row.source));
    const hasRelease = existsSync(join(root, row.release));
    if (!hasSource || !hasRelease) {
      // The landing gate exports package metadata, never the large GLBs. Its products stage
      // still checks the generated pins against the release manifest; a rebuilt GLB changes the
      // manifest hashes/bytes, so stale pins fail there before landing.
      if (!allowMetadataOnly || hasSource !== hasRelease) {
        throw new Error(`${placeId}: missing ${!hasSource ? row.source : row.release}`);
      }
      const sourceSha256 = String(row.sourceSha256 || '').toLowerCase();
      const releaseSha256 = String(row.releaseSha256 || '').toLowerCase();
      if (!sourceSha256 || !releaseSha256 || !Number.isFinite(row.sourceBytes) || !Number.isFinite(row.releaseBytes)) {
        throw new Error(`${placeId}: release manifest row is missing source/release hashes or byte counts`);
      }
      const sockets = {};
      for (const [socketName, authored] of Object.entries(binding.sockets)) {
        if (!authored.transform) {
          throw new Error(`${placeId}/${socketName}: no generated socket transform and the bound GLBs are not in this tree`);
        }
        sockets[socketName] = {
          translation: [...authored.transform.translation],
          rotation: [...authored.transform.rotation],
          scale: [...authored.transform.scale],
        };
      }
      pins[placeId] = {
        sourceSha256,
        releaseSha256,
        sourceBytes: row.sourceBytes,
        releaseBytes: row.releaseBytes,
        sockets,
      };
      continue;
    }
    const source = parseGlb(root, row.source);
    const release = parseGlb(root, row.release);
    if (source.sha256 !== String(row.sourceSha256 || '').toLowerCase() || source.bytes !== row.sourceBytes) {
      throw new Error(`${placeId}: source GLB (${source.sha256}, ${source.bytes} bytes) does not match the release manifest row`);
    }
    if (release.sha256 !== String(row.releaseSha256 || '').toLowerCase() || release.bytes !== row.releaseBytes) {
      throw new Error(`${placeId}: release GLB (${release.sha256}, ${release.bytes} bytes) does not match the release manifest row`);
    }
    for (const [kind, glb] of [['source', source], ['release', release]]) {
      const metadata = assetMetadata(glb.json);
      if (metadata.assetId !== binding.assetId || metadata.partId !== binding.partId) {
        throw new Error(`${placeId}/${kind}: GLB metadata (${metadata.assetId}, ${metadata.partId}) does not match the authored binding`);
      }
    }

    const sourceNodes = new Map((source.json.nodes || []).map((node) => [node.name, node]));
    const releaseNodes = new Map((release.json.nodes || []).map((node) => [node.name, node]));
    const sockets = {};
    for (const [socketName, authored] of Object.entries(binding.sockets)) {
      const sourceNode = sourceNodes.get(socketName);
      const releaseNode = releaseNodes.get(socketName);
      if (!sourceNode || !releaseNode) {
        throw new Error(`${placeId}: socket node '${socketName}' missing from ${!sourceNode ? 'source' : 'release'} GLB`);
      }
      const sourceTransform = nodeTransform(sourceNode);
      const releaseTransform = nodeTransform(releaseNode);
      if (!sameTransform(sourceTransform, releaseTransform)) {
        throw new Error(`${placeId}/${socketName}: source and release GLB socket transforms differ`);
      }
      for (const [kind, node] of [['source', sourceNode], ['release', releaseNode]]) {
        const actualRole = nodeSemanticRole(node);
        if (actualRole !== authored.role) {
          throw new Error(`${placeId}/${socketName}/${kind}: GLB semantic role '${actualRole}' does not match authored role '${authored.role}'`);
        }
      }
      sockets[socketName] = sourceTransform;
    }

    pins[placeId] = {
      sourceSha256: source.sha256,
      releaseSha256: release.sha256,
      sourceBytes: source.bytes,
      releaseBytes: release.bytes,
      sockets,
    };
  }
  return pins;
}

const frozenArray = (values) => `Object.freeze([${values.join(', ')}])`;
const renderTransform = (transform) => 'Object.freeze({ '
  + `translation: ${frozenArray(transform.translation)}, `
  + `rotation: ${frozenArray(transform.rotation)}, `
  + `scale: ${frozenArray(transform.scale)} })`;

export function renderWorldSiteAssetPins(pins) {
  const lines = [...HEADER, 'const WORLD_SITE_ASSET_PINS = Object.freeze({'];
  for (const [placeId, pin] of Object.entries(pins)) {
    lines.push(`  ${placeId}: Object.freeze({`);
    lines.push(`    sourceSha256: '${pin.sourceSha256}',`);
    lines.push(`    releaseSha256: '${pin.releaseSha256}',`);
    lines.push(`    sourceBytes: ${pin.sourceBytes},`);
    lines.push(`    releaseBytes: ${pin.releaseBytes},`);
    lines.push('    sockets: Object.freeze({');
    for (const [socketName, transform] of Object.entries(pin.sockets)) {
      lines.push(`      ${socketName}: ${renderTransform(transform)},`);
    }
    lines.push('    }),');
    lines.push('  }),');
  }
  lines.push('});');
  return lines.join('\n');
}

export async function generateWorldSiteBindings({ check = false, root = ROOT } = {}) {
  const targetPath = join(root, TARGET);
  const source = readFileSync(targetPath, 'utf8');
  const start = source.indexOf(BEGIN);
  const stop = source.indexOf(END);
  if (start < 0 || stop < start) throw new Error(`Missing generated markers in ${TARGET}`);
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const pins = await measureWorldSiteAssetPins(root, { allowMetadataOnly: true });
  const block = [BEGIN, renderWorldSiteAssetPins(pins), END].join('\n').replaceAll('\n', newline);
  const next = source.slice(0, start) + block + source.slice(stop + END.length);
  if (next === source) return { changed: false };
  if (check) throw new Error(`${TARGET} is stale. Run node scripts/gen-world-site-bindings.mjs`);
  writeFileSync(targetPath, next);
  return { changed: true };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--check')) {
    console.error('Usage: node scripts/gen-world-site-bindings.mjs [--check]');
    process.exitCode = 2;
  } else {
    generateWorldSiteBindings({ check: args.includes('--check') }).catch((error) => {
      console.error('[world-site-bindings] ' + error.message);
      process.exitCode = 1;
    });
  }
}
