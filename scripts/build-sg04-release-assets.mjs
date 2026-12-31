import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { cachedKtx2 as ktx2 } from './lib/cachedKtx2.mjs';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import JPEG from 'jpeg-js';
import { PNG } from 'pngjs';

import {
  inspectGlbReleaseCompression,
  inspectReleaseAssetPair,
} from '../src/contracts/assetReleaseValidation.js';
import { RELEASE_MESHOPT_OPTIONS } from './lib/releaseMeshoptProfile.mjs';
import { deduplicateExactEmbeddedTextures } from './lib/deduplicateExactEmbeddedTextures.mjs';
import { EXACT_ANATOMY_PART_IDS, shadingRepair } from './lib/glbShadingRepair.mjs';
import { applyReleaseColorTextureProfile, hasReleaseColorTextureProfile } from './lib/releaseColorTextureProfiles.mjs';
import { applyReleaseCockpitRecessedTextureProfiles } from './lib/releaseCockpitRecessedTextureProfiles.mjs';
import { downsampleRgbaRgba } from './build-place-release-assets.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PART_MANIFEST = resolve(ROOT, 'assets/ships/parts/parts_manifest.json');
const RELEASE_ROOT = resolve(ROOT, 'assets/ships/release');
const RELEASE_MANIFEST = resolve(RELEASE_ROOT, 'release_manifest.json');
const STAGED_RELEASE_ROOT = resolve(ROOT, 'assets/ships/release.__building');
const PREVIOUS_RELEASE_ROOT = resolve(ROOT, 'assets/ships/release.__previous');
const RELEASE_BUILD_LOCK = resolve(ROOT, 'assets/ships/release.__lock');
const argvList = process.argv.slice(2);
const argv = new Set(argvList);
if (argv.has('--help') || argv.has('-h')) {
  console.log([
    'Usage: node scripts/build-sg04-release-assets.mjs [options]',
    '',
    '  --resume-valid       Reuse already-valid staged outputs during a full atomic build.',
    '  --no-clean           Build directly into the live release directory.',
    '  --only <id[,id...]>  Rebuild selected manifest ids; requires --no-clean.',
    '  --scratch-source=<file> --scratch-output=<file> --only=<id>  Build one scratch GLB under .devshots.',
    '  --help, -h           Print this help without acquiring the release lock.',
  ].join('\n'));
  process.exit(0);
}
const DIRECT_LIVE_BUILD = argv.has('--no-clean');
const RESUME_VALID = argv.has('--resume-valid');
const ONLY_IDS = readOnlyIds(argvList);
const scratchSourceArg = argvList.find((arg) => arg.startsWith('--scratch-source='));
const scratchOutputArg = argvList.find((arg) => arg.startsWith('--scratch-output='));
const SCRATCH = !!(scratchSourceArg || scratchOutputArg);
let scratchSource, scratchOutput;
if (SCRATCH) {
  if (!scratchSourceArg || !scratchOutputArg || ONLY_IDS.size !== 1 || DIRECT_LIVE_BUILD || RESUME_VALID
    || argvList.length !== 3 || !argvList.some((arg) => arg.startsWith('--only='))) {
    throw new Error('scratch build requires exactly --only=<id>, --scratch-source=<file>, and --scratch-output=<file>');
  }
  const scratchRoot = realpathSync(resolve(ROOT, '.devshots'));
  scratchSource = realpathSync(resolve(ROOT, scratchSourceArg.slice('--scratch-source='.length)));
  const requestedOutput = resolve(ROOT, scratchOutputArg.slice('--scratch-output='.length));
  const outputParent = realpathSync(dirname(requestedOutput));
  scratchOutput = resolve(outputParent, requestedOutput.slice(dirname(requestedOutput).length + 1));
  const inside = (path) => path.startsWith(`${scratchRoot}\\`) || path.startsWith(`${scratchRoot}/`);
  if (!inside(scratchSource) || !inside(scratchOutput) || existsSync(scratchOutput) || !scratchOutput.endsWith('.glb')) {
    throw new Error('scratch input and new .glb output must be under .devshots');
  }
}
if (ONLY_IDS.size && !DIRECT_LIVE_BUILD && !SCRATCH) {
  throw new Error('--only requires --no-clean so an incremental build preserves the existing release manifest');
}
const BUILD_RELEASE_ROOT = DIRECT_LIVE_BUILD ? RELEASE_ROOT : STAGED_RELEASE_ROOT;
const BUILD_RELEASE_MANIFEST = resolve(BUILD_RELEASE_ROOT, 'release_manifest.json');

assertUnderAssetShips('release root', RELEASE_ROOT);
assertUnderAssetShips('staged release root', STAGED_RELEASE_ROOT);
assertUnderAssetShips('previous release root', PREVIOUS_RELEASE_ROOT);
assertUnderAssetShips('release build lock', RELEASE_BUILD_LOCK);

const releaseBuildLock = SCRATCH ? () => {} : acquireReleaseBuildLock();
process.on('exit', releaseBuildLock);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    releaseBuildLock();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  });
}

const partManifest = JSON.parse(readFileSync(PART_MANIFEST, 'utf8'));
const packageJson = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
// Authored whole-ship bodies live in assets/ships/parts/wholeships/ but are NOT in parts_manifest.json.
// They are runtime-wired (partsLibrary.js WHOLE_SHIP_FILE_BY_DEF_ID) and were previously copied into
// release/ uncompressed and unmanifested. Fold them into the standard build so they get meshopt
// compression (their SOCKET_*/LOD* nodes are preserved by inspectReleaseAssetPair's parity check) and
// a release_manifest.json entry — same release standard as the kestrel reference and every part.
// External LOD siblings are separate releases: the runtime loads only the selected distance tier.
// First-sector remasters must ship these alongside LOD0 or traffic silently remains full detail.
const WHOLE_SHIP_FILES = [
  ...['kilnback', 'kilnback_cask', 'scissorwake', 'towline_mara', 'towline_odo', 'towline_kit', 'towline_debris',
    'borrowed_voice_ring', 'borrowed_voice_a', 'borrowed_voice_b', 'borrowed_voice_c',
    'pallet_jack', 'mothlight', 'mothlight_lamp'].flatMap((family) => [
    `${family}.glb`, `${family}_lod1.glb`, `${family}_lod2.glb`,
  ]),
  'ilex_ark.glb', 'ilex_ark_lod1.glb', 'ilex_ark_lod2.glb',
  'ilex_vault.glb', 'ilex_vault_lod1.glb', 'ilex_vault_lod2.glb',
  'red_kite.glb', 'red_kite_lod1.glb', 'red_kite_lod2.glb',
  'sable_patchwork.glb', 'sable_patchwork_lod1.glb', 'sable_patchwork_lod2.glb',
  // The Iron Maw's own capital body: one file, its three LODs inside it (like the Swarm specialists).
  'iron_maw.glb',
  'kestrel.glb',
  'kestrel_lod1.glb',
  'kestrel_lod2.glb',
  'pelican.glb',
  'wasp.glb',
  'drifter_production_v1.glb',
  'drifter_production_v1_lod1.glb',
  'drifter_production_v1_lod2.glb',
  ...['wasp', 'hornet', 'bastion', 'mule', 'atlas', 'warden', 'ranger'].flatMap((name) => [
    `${name}_production_v1_lod1.glb`,
    `${name}_production_v1_lod2.glb`,
  ]),
  'massline_express_liner_v1_lod1.glb',
  'massline_express_liner_v1_lod2.glb',
];
// Place assets are owned exclusively by scripts/build-place-release-assets.mjs — the sg04
// encoder emits every texture slot UASTC while place releases require per-role profiles
// (albedo/emissive ETC1S+sRGB, ORM ETC1S+linear, normals UASTC). sg04 skips them entirely;
// their last published files and manifest entries are carried forward untouched below.
const PLACE_OWNED_CATEGORIES = new Set(['places', 'works']);
// Texture edge budget per SG-04 asset: the longest edge its maps may ship at.
// TEXTURE-DOWNSIZE (2026-11-20 asset-cost audit): the evidence/cargo pods cover ~70 px of glass
// at the closest normal gameplay framing (chase-close 58 WU) while shipping 1024 px texture
// sets. The budget is the smallest power-of-two edge at least twice that framing, so the camera
// can still resolve every texel the body can show; anything not listed keeps its authored
// resolution. The edge rides inside the ktx2 options so the shared encode cache can never serve
// one budget's output to another.
const SG04_TEXTURE_EDGE_BUDGET = Object.freeze({
  // The soot tile repeats on narrow accent rings. Its 1254px source is the only
  // image above 512 on either engine, including the dedicated geometry relief.
  engine_plasma_ring: 512,
  engine_resonator: 512,
  pod_47a_evidence_spindle: 512,
  pod_cargo_container: 512,
  // Towable Foundry equipment shares the same trim at roughly 30–80 pixels in flight.
  hazard_arc_coil: 256,
  hazard_induction_crucible: 256,
  hazard_gravity_core: 256,
  // Modular hull cores (asset pass, 2026-12-05). Each core shipped its own 1024 px albedo and three
  // own 1024 px ORM maps: about 5.3 MB of GPU texture and 1.3-3.4 MB of package for a 10-14 m body,
  // which covers 136-186 px at the closest normal framing. 512 is still 2.7x that framing. The ten
  // together held 52 MB of the fleet's 177 MB of unique texture GPU.
  hull_capital: 512,
  hull_corvette: 512,
  hull_fighter: 512,
  hull_freighter: 512,
  hull_frigate: 512,
  hull_gunship: 512,
  hull_interceptor: 512,
  hull_miner: 512,
  hull_multirole: 512,
  hull_starter: 512,
  // Modular parts under 8 m (at most 104 px at the closest framing). Their kit images are shared
  // across a whole family, so every member of a family is listed: a partly budgeted family would
  // keep both sizes resident in the shared bank. The Wedge fin and the Gatling keep 512: their
  // trim and wear sheets are the most detailed atlases in the kit.
  cockpit_slab: 256,
  engine_industrial: 256,
  engine_ion_small: 256,
  engine_ion_twin: 256,
  fin_crystalline: 256,
  fin_delta: 256,
  fin_radiator_grid: 256,
  fin_stabilator: 256,
  fin_swept_smuggler: 256,
  fin_wedge: 512,
  greeble_antennas: 256,
  greeble_armor_plates: 256,
  greeble_hatches: 256,
  greeble_nav_lights: 256,
  greeble_pipes: 256,
  greeble_rcs: 256,
  greeble_vents: 256,
  // Landing skids (4.4 m, about 35 px at the chase camera). At 256 the deck's micro-grain is a little
  // softer in a close-up several times gameplay size; nothing shows at the chase camera.
  skid_quad: 256,
  skid_trio: 256,
  weapon_gatling: 512,
  weapon_heavy_cannon: 256,
  weapon_lance: 256,
  weapon_pulse_cannon: 256,
  weapon_railgun: 256,
  weapon_turret_dual: 256,
});

/** Longest edge this asset's maps may ship at, or 0 for "leave authored". */
function sg04TextureEdgeBudget(assetId) {
  return Number(SG04_TEXTURE_EDGE_BUDGET[assetId]) || 0;
}
// Small bolt-on parts whose release is slimmed after the encode by scripts/fleet/simplify-part.mjs
// (weld, simplify within a tight error bound, drop the unused second UV set). The step used to be run
// by hand on the release file, so the next rebuild from the untouched source silently restored full
// detail (landing skids: 1,486 and 1,202 triangles shipped, then 3,516 and 3,280 after a rebuild on
// 2026-12-05). Folded into the build so source -> release reproduces the slim file.
const SG04_POST_BUILD_SLIM = Object.freeze({
  skid_quad: { ratio: 0.4, error: 0.01 },
  skid_trio: { ratio: 0.4, error: 0.01 },
});
const manifestPartFiles = new Set((partManifest.parts || []).map((part) => part.file));
// A part's lodFamily siblings (lod1/lod2/…) are independent release files the distance selector
// loads on demand. They are not top-level part rows, so without this expansion a manifest part can
// ship a compressed lod0 while its lod1/lod2 siblings drift into release/ as raw byte-copies.
const manifestLodSiblingFiles = new Set();
for (const part of partManifest.parts || []) {
  if (part.status === 'blocked' || !part.lodFamily || PLACE_OWNED_CATEGORIES.has(part.category)) continue;
  for (const file of Object.values(part.lodFamily)) {
    if (file !== part.file && !manifestPartFiles.has(file)) manifestLodSiblingFiles.add(file);
  }
}
const allAssets = [
  {
    id: 'ship_kestrel_reference',
    kind: 'ship-reference',
    source: 'assets/ships/kestrel/kestrel_reference.glb',
    release: 'assets/ships/release/kestrel/kestrel_reference.glb',
  },
  ...(partManifest.parts || [])
    .filter((part) => part.status !== 'blocked' && !PLACE_OWNED_CATEGORIES.has(part.category))
    .map((part) => ({
      id: part.id,
      kind: `part:${part.category}`,
      source: `assets/ships/parts/${part.file}`,
      release: `assets/ships/release/parts/${part.file}`,
    })),
  ...[...manifestLodSiblingFiles].map((file) => ({
    id: `wholeship_${file.replace(/^wholeships\//, '').replace(/\.glb$/, '')}`,
    kind: 'part:wholeships',
    source: `assets/ships/parts/${file}`,
    release: `assets/ships/release/parts/${file}`,
  })),
  ...WHOLE_SHIP_FILES.filter((file) =>
    !manifestPartFiles.has(`wholeships/${file}`) && !manifestLodSiblingFiles.has(`wholeships/${file}`)).map((file) => ({
    id: `wholeship_${file.replace(/\.glb$/, '')}`,
    kind: 'part:wholeships',
    source: `assets/ships/parts/wholeships/${file}`,
    release: `assets/ships/release/parts/wholeships/${file}`,
  })),
];
const assets = ONLY_IDS.size ? allAssets.filter((asset) => ONLY_IDS.has(asset.id)) : allAssets;
if (ONLY_IDS.size) {
  const placeOwnedIds = new Set((partManifest.parts || [])
    .filter((part) => PLACE_OWNED_CATEGORIES.has(part.category)).map((part) => part.id));
  const placeOnlyIds = [...ONLY_IDS].filter((id) => placeOwnedIds.has(id));
  if (placeOnlyIds.length) {
    throw new Error(
      `place assets are owned by scripts/build-place-release-assets.mjs: ${placeOnlyIds.join(', ')}`,
    );
  }
}
if (ONLY_IDS.size && assets.length !== ONLY_IDS.size) {
  const found = new Set(assets.map((asset) => asset.id));
  const missing = [...ONLY_IDS].filter((id) => !found.has(id));
  throw new Error(`unknown --only release asset id(s): ${missing.join(', ')}`);
}
if (SCRATCH) { assets[0].source = scratchSource; assets[0].release = scratchOutput; }

if (!SCRATCH && !DIRECT_LIVE_BUILD && !RESUME_VALID) {
  await rm(STAGED_RELEASE_ROOT, { recursive: true, force: true });
}
if (!SCRATCH) await mkdir(BUILD_RELEASE_ROOT, { recursive: true });

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });

const existingReleaseManifest = !SCRATCH && ONLY_IDS.size && existsSync(RELEASE_MANIFEST)
  ? JSON.parse(readFileSync(RELEASE_MANIFEST, 'utf8'))
  : null;
const blockedReleaseSources = new Set((partManifest.parts || [])
  .filter((part) => part.status === 'blocked')
  .map((part) => `assets/ships/parts/${part.file}`));
const manifestAssets = existingReleaseManifest && Array.isArray(existingReleaseManifest.assets)
  ? existingReleaseManifest.assets.filter((asset) => !ONLY_IDS.has(asset.id) && !blockedReleaseSources.has(asset.source))
  : [];
for (let index = 0; index < assets.length; index++) {
  const asset = assets[index];
  const sourceAbs = resolve(ROOT, asset.source);
  const outputReleasePath = buildReleasePath(asset.release);
  const releaseAbs = resolve(ROOT, outputReleasePath);

  try {
    if (!existsSync(sourceAbs)) throw new Error(`missing SG-04 source asset: ${asset.source}`);

    if (RESUME_VALID && !hasReleaseColorTextureProfile(asset.id) && asset.id !== 'cockpit_recessed') {
      const existingPair = inspectExistingReleasePair(asset, outputReleasePath);
      if (existingPair) {
        const sourceBytes = readFileSync(sourceAbs);
        const releaseBytes = readFileSync(releaseAbs);
        appendManifestAsset(manifestAssets, asset, existingPair, sourceBytes, releaseBytes);
        console.log(`[sg04] ${index + 1}/${assets.length} ${asset.id}: skip-valid ${sourceBytes.length} -> ${releaseBytes.length} bytes`);
        continue;
      }
    }

    const sourceInspection = inspectGlbReleaseCompression(asset.source, { root: ROOT, releaseMode: false });
    if (!sourceInspection.ok) {
      throw new Error(`source asset does not parse before release build: ${asset.source}`);
    }

    console.log(`[sg04] ${index + 1}/${assets.length} ${asset.id}: build-start ${asset.source} -> ${outputReleasePath}`);
    await mkdir(dirname(releaseAbs), { recursive: true });
    const document = await io.read(sourceAbs);
    splitIncompatibleTextureSlots(document);
    const transforms = [];
    // Sources that already ship KTX2/BasisU textures (e.g. authored hull GLBs) are KTX2-native and
    // must skip the pngjs decode -> re-encode path: re-encoding would be lossy and pngjs can't read KTX2.
    // They only need meshopt geometry compression to satisfy the release contract.
    const sourceAlreadyKtx2 = sourceInspection.metrics.textureCount > 0
      && sourceInspection.metrics.ktx2TextureCount === sourceInspection.metrics.textureCount;
    if (sourceInspection.metrics.textureCount > 0 && !sourceAlreadyKtx2) {
      // Right-size this asset's maps before they are encoded. 0 leaves the authored resolution.
      const textureEdgeBudget = sg04TextureEdgeBudget(asset.id);
      const decodeForAsset = (buffer) => decodeImage(buffer, textureEdgeBudget);
      asset.textureProfiles = await applyReleaseColorTextureProfile(document, asset.id, decodeForAsset);
      const recessedProfiles = await applyReleaseCockpitRecessedTextureProfiles(document, asset.id, decodeForAsset);
      if (recessedProfiles) asset.textureProfiles = { ...asset.textureProfiles, ...recessedProfiles };
      transforms.push(
        ktx2({
          slots: /^(baseColorTexture|emissiveTexture)$/,
          imageDecoder: decodeForAsset,
          textureEdgeBudget,
          isUASTC: true,
          uastcLDRQualityLevel: 2,
          generateMipmap: true,
          needSupercompression: true,
          isPerceptual: true,
          isSetKTX2SRGBTransferFunc: true,
        }),
        ktx2({
          slots: /^(normalTexture|clearcoatNormalTexture)$/,
          imageDecoder: decodeForAsset,
          textureEdgeBudget,
          isUASTC: true,
          uastcLDRQualityLevel: 2,
          generateMipmap: true,
          needSupercompression: true,
          isNormalMap: true,
          isPerceptual: false,
          isSetKTX2SRGBTransferFunc: false,
        }),
        ktx2({
          slots: /^(occlusionTexture|metallicRoughnessTexture|roughnessTexture|metalnessTexture|clearcoatTexture|clearcoatRoughnessTexture|anisotropyTexture|transmissionTexture)$/,
          imageDecoder: decodeForAsset,
          textureEdgeBudget,
          isUASTC: true,
          uastcLDRQualityLevel: 2,
          generateMipmap: true,
          needSupercompression: true,
          isPerceptual: false,
          isSetKTX2SRGBTransferFunc: false,
        }),
      );
    }
    // Graphics bar: rebuild lost smooth-by-angle normals, fix flipped normals, drop zero-area triangles.
    // Exact-anatomy parts (frozen admission contracts, D187) skip the repair: its zero-area drop
    // rewrites the index buffer those contracts pin to the source.
    if (!EXACT_ANATOMY_PART_IDS.has(asset.id)) transforms.push(shadingRepair());
    transforms.push(meshopt({
      encoder: MeshoptEncoder,
      ...RELEASE_MESHOPT_OPTIONS,
    }));

    await document.transform(...transforms);
    deduplicateExactEmbeddedTextures(document);
    nameTransformMintedNodes(document);
    stampReleaseTextureCompression(document, sourceInspection);
    await mkdir(dirname(releaseAbs), { recursive: true });
    await writeDocumentAtomic(io, releaseAbs, document);

    // Compare the immutable source. Validation counts only slots on primitive-referenced materials,
    // so production pruning may remove unused materials without a lossy temporary source rewrite.
    const pair = inspectReleaseAssetPair(asset.source, outputReleasePath, { root: ROOT });
    if (!pair.ok) {
      throw new Error(`release asset failed SG-04 validation: ${outputReleasePath}\n${JSON.stringify(pair.issues, null, 2)}`);
    }

    const slim = SG04_POST_BUILD_SLIM[asset.id];
    if (slim && !SCRATCH) {
      const report = execFileSync(process.execPath, [resolve(ROOT, 'scripts/fleet/simplify-part.mjs'), releaseAbs,
        `--ratio=${slim.ratio}`, `--error=${slim.error}`], { cwd: ROOT, encoding: 'utf8' });
      console.log(`[sg04] ${index + 1}/${assets.length} ${asset.id}: slimmed, triangles ${report.trim().split(' ').slice(-3).join(' ')}`);
    }

    const sourceBytes = readFileSync(sourceAbs);
    const releaseBytes = readFileSync(releaseAbs);
    appendManifestAsset(manifestAssets, asset, pair, sourceBytes, releaseBytes);
    console.log(`[sg04] ${index + 1}/${assets.length} ${asset.id}: ${sourceBytes.length} -> ${releaseBytes.length} bytes`);
  } catch (error) {
    console.error(`[sg04] failed ${index + 1}/${assets.length} ${asset.id}: ${asset.source} -> ${outputReleasePath}`);
    throw error;
  }
}

if (SCRATCH) {
  console.log(`[sg04] scratch build complete: ${scratchOutput}`);
  process.exit(0);
}

// Carry place-owned assets forward untouched: a full sg04 build must not drop the place
// publisher's files or manifest entries, and must never re-emit them with sg04's all-UASTC
// encoder. Whatever the place publisher last shipped survives the staged swap byte-for-byte.
const priorReleaseManifest = existsSync(RELEASE_MANIFEST)
  ? JSON.parse(readFileSync(RELEASE_MANIFEST, 'utf8'))
  : null;
for (const entry of (priorReleaseManifest && priorReleaseManifest.assets) || []) {
  if (entry.kind !== 'part:places' || !entry.release) continue;
  const liveAbs = resolve(ROOT, entry.release);
  if (!existsSync(liveAbs)) continue;
  const stagedAbs = resolve(ROOT, buildReleasePath(entry.release));
  if (stagedAbs !== liveAbs) {
    await mkdir(dirname(stagedAbs), { recursive: true });
    await copyFile(liveAbs, stagedAbs);
  }
  if (!manifestAssets.some((asset) => asset.id === entry.id)) manifestAssets.push(entry);
}

const devDeps = packageJson.devDependencies || {};
const releaseManifestPayload = `${JSON.stringify({
  schemaVersion: 1,
  releaseRoot: 'assets/ships/release',
  generatedBy: 'scripts/build-sg04-release-assets.mjs',
  contract: {
    textureContainer: 'KTX2/BasisU via KHR_texture_basisu',
    meshCompression: 'EXT_meshopt_compression',
    semanticParity: 'SOCKET_*, HOOK_*, MOUNT_*, and LOD* node names preserved',
  },
  toolchain: {
    '@gltf-transform/core': devDeps['@gltf-transform/core'],
    '@gltf-transform/extensions': devDeps['@gltf-transform/extensions'],
    '@gltf-transform/functions': devDeps['@gltf-transform/functions'],
    'ktx2-encoder': devDeps['ktx2-encoder'],
    meshoptimizer: devDeps.meshoptimizer,
    pngjs: devDeps.pngjs,
  },
  textureProfiles: {
    baseColorTexture: 'UASTC KTX2, mipmapped, zstd supercompressed, sRGB transfer',
    normalTexture: 'UASTC KTX2, mipmapped, zstd supercompressed, normal-map mode, linear',
    materialTextures: 'UASTC KTX2, mipmapped, zstd supercompressed, linear ORM/material data',
  },
  assets: manifestAssets,
}, null, 2)}\n`;
await writeFileAtomic(BUILD_RELEASE_MANIFEST, releaseManifestPayload);

if (!DIRECT_LIVE_BUILD) {
  await publishStagedRelease();
}

console.log(`[sg04] release manifest wrote ${relativeToRoot(RELEASE_MANIFEST)} (${manifestAssets.length} assets)`);
process.exit(0);

function readOnlyIds(args) {
  const ids = new Set();
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--only' && args[index + 1]) {
      for (const id of args[++index].split(',')) if (id.trim()) ids.add(id.trim());
    } else if (arg.startsWith('--only=')) {
      for (const id of arg.slice('--only='.length).split(',')) if (id.trim()) ids.add(id.trim());
    }
  }
  return ids;
}

function appendManifestAsset(manifest, asset, pair, sourceBytes, releaseBytes) {
  manifest.push({
    id: asset.id,
    kind: asset.kind,
    source: asset.source,
    release: asset.release,
    sourceSha256: sha256(sourceBytes),
    releaseSha256: sha256(releaseBytes),
    sourceBytes: sourceBytes.length,
    releaseBytes: releaseBytes.length,
    textures: pair.release.metrics.textureCount,
    ktx2Textures: pair.release.metrics.ktx2TextureCount,
    meshoptBufferViews: pair.release.metrics.meshoptBufferViewCount,
    contractNodeCount: pair.release.metrics.contractNodeNames.length,
    ...(asset.textureProfiles ? { textureProfiles: asset.textureProfiles } : {}),
  });
}

function stampReleaseTextureCompression(document, sourceInspection) {
  const textureCount = sourceInspection && sourceInspection.metrics
    ? Number(sourceInspection.metrics.textureCount) || 0
    : 0;
  if (textureCount <= 0) return;
  const root = document.getRoot();
  const asset = root.getAsset();
  const assetContractVersion = Number(asset.extras?.spacefaceAsset?.contractVersion) || 1;
  const compression = assetContractVersion >= 2 ? 'KTX2/BasisU+mips' : 'KTX2/BasisU';
  if (asset.extras && asset.extras.spacefaceAsset) {
    asset.extras = {
      ...asset.extras,
      spacefaceAsset: {
        ...asset.extras.spacefaceAsset,
        textureCompression: compression,
      },
    };
  }
  for (const scene of root.listScenes()) {
    const extras = scene.getExtras() || {};
    if (!extras.spacefaceAsset) continue;
    scene.setExtras({
      ...extras,
      spacefaceAsset: {
        ...extras.spacefaceAsset,
        textureCompression: compression,
      },
    });
  }
}

function inspectExistingReleasePair(asset, outputReleasePath) {
  if (!existsSync(resolve(ROOT, outputReleasePath))) return null;
  const pair = inspectReleaseAssetPair(asset.source, outputReleasePath, { root: ROOT });
  return pair.ok ? pair : null;
}

function buildReleasePath(releasePath) {
  const rel = releasePath.replace(/\\/g, '/');
  if (SCRATCH) return rel;
  if (DIRECT_LIVE_BUILD) return rel;
  return rel.replace(/^assets\/ships\/release\//, 'assets/ships/release.__building/');
}

function acquireReleaseBuildLock() {
  const token = `${process.pid}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  for (;;) {
    try {
      mkdirSync(RELEASE_BUILD_LOCK);
      writeFileSync(resolve(RELEASE_BUILD_LOCK, 'owner.json'), `${JSON.stringify({
        token,
        pid: process.pid,
        argv: process.argv.slice(2),
        cwd: process.cwd(),
        startedAt: new Date().toISOString(),
      }, null, 2)}\n`);
      console.log(`[sg04] acquired release build lock: ${relativeToRoot(RELEASE_BUILD_LOCK)}`);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const owner = readReleaseBuildLockInfo();
        if (owner && owner.token && owner.token !== token) return;
        try { rmSync(RELEASE_BUILD_LOCK, { recursive: true, force: true }); } catch (_) {}
      };
    } catch (error) {
      if (error && error.code === 'EEXIST') {
        const owner = readReleaseBuildLockInfo();
        if (owner && Number.isInteger(owner.pid) && owner.pid > 0 && !isProcessRunning(owner.pid)) {
          console.warn(`[sg04] removing stale release build lock from pid ${owner.pid}`);
          rmSync(RELEASE_BUILD_LOCK, { recursive: true, force: true });
          continue;
        }
        throw new Error(`another SG-04 release asset build is already running (${relativeToRoot(RELEASE_BUILD_LOCK)}); owner=${JSON.stringify(owner || null)}`);
      }
      throw error;
    }
  }
}

function readReleaseBuildLockInfo() {
  try {
    return JSON.parse(readFileSync(resolve(RELEASE_BUILD_LOCK, 'owner.json'), 'utf8'));
  } catch (_) {
    return null;
  }
}

function isProcessRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error && error.code === 'EPERM';
  }
}

async function publishStagedRelease() {
  // Whole-ship bodies are now first-class manifest assets (built with meshopt into the staged tree by
  // the main loop), so the previous uncompressed preserve-copy is gone: copying the raw source over
  // the compressed staged output would defeat the release compression + node-parity validation.
  await rm(PREVIOUS_RELEASE_ROOT, { recursive: true, force: true });
  let movedLiveRelease = false;
  try {
    if (existsSync(RELEASE_ROOT)) {
      await rename(RELEASE_ROOT, PREVIOUS_RELEASE_ROOT);
      movedLiveRelease = true;
    }
    await rename(STAGED_RELEASE_ROOT, RELEASE_ROOT);
    await rm(PREVIOUS_RELEASE_ROOT, { recursive: true, force: true });
  } catch (error) {
    if (movedLiveRelease && !existsSync(RELEASE_ROOT) && existsSync(PREVIOUS_RELEASE_ROOT)) {
      try {
        await rename(PREVIOUS_RELEASE_ROOT, RELEASE_ROOT);
      } catch (restoreError) {
        console.error(`[sg04] failed to restore previous release assets: ${errorMessage(restoreError)}`);
      }
    }
    throw error;
  }
}

function assertUnderAssetShips(label, path) {
  const assetRoot = resolve(ROOT, 'assets/ships');
  const target = resolve(path);
  if (target !== assetRoot && !target.startsWith(`${assetRoot}\\`) && !target.startsWith(`${assetRoot}/`)) {
    throw new Error(`refusing to write ${label} outside assets/ships: ${path}`);
  }
}

function errorMessage(error) {
  return error && error.stack ? error.stack : String(error);
}

// The meshopt transform's weld/join pass can attach merged primitives as NEW child nodes and
// leaves them unnamed (measured 2026-09-20: place_cold_locker gained one under locker_drum with
// its content intact), and a source asset can itself carry two nodes sharing one name
// (fin_crystalline shipped '..._Material_Accent_Merged' twice). The render-package packager
// rejects a file unless every semantic node name is non-empty and unique, so name transform-
// minted nodes from their parent and suffix later duplicates during a deterministic scene
// walk — content and transforms are untouched, and fully-named assets are a no-op.
function nameTransformMintedNodes(document) {
  const used = new Set();
  for (const node of document.getRoot().listNodes()) {
    const name = node.getName();
    if (name) used.add(name);
  }
  const seen = new Set();
  const claim = (node, base) => {
    let name = base;
    for (let i = 2; used.has(name); i += 1) name = `${base}_${i}`;
    node.setName(name);
    used.add(name);
    seen.add(name);
  };
  for (const scene of document.getRoot().listScenes()) {
    const stack = scene.listChildren().map((node) => ({ node, parentName: '' }));
    while (stack.length) {
      const { node, parentName } = stack.pop();
      const name = node.getName();
      if (!name) {
        claim(node, `${parentName || 'sg04'}_joined`);
      } else if (seen.has(name)) {
        claim(node, name);
      } else {
        seen.add(name);
      }
      const childParentName = node.getName();
      for (const child of node.listChildren()) stack.push({ node: child, parentName: childParentName });
    }
  }
}

function splitIncompatibleTextureSlots(document) {
  const root = document.getRoot();
  for (const material of root.listMaterials()) {
    const baseTexture = material.getBaseColorTexture();
    const normalTexture = material.getNormalTexture();
    if (!baseTexture || !normalTexture || baseTexture !== normalTexture) continue;
    const image = normalTexture.getImage();
    if (!image) continue;
    const clone = document.createTexture(normalTexture.getName()
      ? `${normalTexture.getName()}_normal_slot`
      : 'normal_slot_clone')
      .setImage(image)
      .setMimeType(normalTexture.getMimeType());
    material.setNormalTexture(clone);
  }
}

async function writeDocumentAtomic(ioInstance, target, document) {
  const temp = `${target}.sg04-${process.pid}-${Date.now()}.tmp.glb`;
  try {
    await ioInstance.write(temp, document);
    await replaceFileWithRetry(temp, target);
  } finally {
    await rm(temp, { force: true }).catch(() => {});
  }
}

async function writeFileAtomic(target, contents) {
  const temp = `${target}.sg04-${process.pid}-${Date.now()}.tmp`;
  try {
    await writeFile(temp, contents);
    await replaceFileWithRetry(temp, target);
  } finally {
    await rm(temp, { force: true }).catch(() => {});
  }
}

async function replaceFileWithRetry(temp, target) {
  try {
    await rename(temp, target);
    return;
  } catch (error) {
    if (!isTransientWindowsReplaceError(error)) throw error;
  }
  let lastError = null;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await copyFile(temp, target);
      await rm(temp, { force: true });
      return;
    } catch (error) {
      if (!isTransientWindowsReplaceError(error)) throw error;
      lastError = error;
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    }
  }
  throw lastError || new Error(`unable to replace ${target}`);
}

function isTransientWindowsReplaceError(error) {
  return ['EPERM', 'EACCES', 'EBUSY', 'EEXIST', 'UNKNOWN'].includes(error?.code);
}

function decodePng(buffer) {
  const png = PNG.sync.read(Buffer.from(buffer));
  return {
    width: png.width,
    height: png.height,
    data: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.byteLength),
  };
}

function decodeImage(buffer, maxEdge = 0) {
  try {
    return downsampleRgbaRgba(decodePng(buffer), maxEdge);
  } catch {
    const decoded = JPEG.decode(Buffer.from(buffer), { useTArray: true });
    return downsampleRgbaRgba({
      width: decoded.width,
      height: decoded.height,
      data: new Uint8Array(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength),
    }, maxEdge);
  }
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function relativeToRoot(path) {
  return path.replace(ROOT, '').replace(/^[/\\]/, '').replace(/\\/g, '/');
}
