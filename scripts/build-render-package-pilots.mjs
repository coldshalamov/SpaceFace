import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

import { inspectGlbReleaseCompression } from '../src/contracts/assetReleaseValidation.js';
import {
  computeRenderPackageContentHash,
  computeRenderPackageRuntimeHash,
  RENDER_PACKAGE_SOURCE_SCHEMA,
  stableJsonStringify,
} from '../src/contracts/renderPackage.js';
import { compileRenderPackage, normalizeSemanticManifest, writeFileWithRetry } from './lib/renderPackageCompiler.mjs';
import { ASSET_INDEX_RELATIVE_PATH, assetIndexRow, serializeAssetIndex } from './build-asset-index.mjs';
import { createPilotInputDescriptor, pilotInputDescriptorBytes, pilotInputDescriptorUri, readPilotMotionInput } from './lib/renderPackageInputs.mjs';
import { collectRepeatedKtx2PayloadHashes } from './lib/renderPackageStorage.mjs';
import { configureCockpitDomeStaticMerge } from './lib/cockpitDomeStaticMerge.mjs';
import { configureCockpitRecessedStaticMerge } from './lib/cockpitRecessedStaticMerge.mjs';
import { configureModularTrimStaticMerge } from './lib/rootPartDetailMerge.mjs';
import { configureHullMultiroleStaticMerge } from './lib/hullMultiroleStaticMerge.mjs';
import { configureWorksRoverStaticMerge } from './lib/worksRoverStaticMerge.mjs';
import {
  buildRuntimeTableForRenderGlb,
  sealMotionBankRef,
} from './lib/renderPackageRuntimeTable.mjs';

const REPO_ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const DEFAULT_MANIFEST = 'assets/ships/render-packages/pilots.json';
const DEFAULT_FLIGHT_STATIC_MANIFEST = 'assets/ships/render-packages/flight-static-v3.json';
const PACKAGE_FILES = Object.freeze(['render.glb', 'render-package.json']);
const REQUIRED_PILOT_KEYS = Object.freeze(['kestrel', 'helios-span', 'debris-chunk']);
let ioPromise = null;

export async function buildRenderPackagePilots(options = {}) {
  const check = options.check === true;
  const onlyKeys = options.onlyKeys ? new Set(options.onlyKeys) : null;
  const repoRoot = resolve(options.repoRoot || REPO_ROOT);
  const outputRoot = options.outputRoot ? resolve(repoRoot, options.outputRoot) : repoRoot;
  const externalizeKtx2 = options.externalizeKtx2 === true;
  const stagedSource = options.stagedSource;
  const stagedAuthoringSource = options.stagedAuthoringSource;
  if (stagedAuthoringSource || options.stagedAuthoringSha256) {
    if (!stagedSource || !stagedAuthoringSource || !/^[a-f0-9]{64}$/.test(options.stagedAuthoringSha256 || '')) {
      throw new Error('Staged authoring source requires --staged-source and both --staged-authoring-source and --staged-authoring-sha256.');
    }
  }
  if (stagedSource) {
    if (check || !options.outputRoot || !options.scopedInputs || onlyKeys?.size !== 1
        || options.manifestPath || externalizeKtx2 || !/^[a-f0-9]{64}$/.test(options.stagedSha256 || '')) {
      throw new Error('Staged source requires one --only key, --scoped-inputs, explicit --output-root under .devshots, and --staged-sha256; it cannot use --check, a custom manifest, or externalization.');
    }
    const ignoredRoot = await realpath(resolve(repoRoot, '.devshots'));
    if (!outputRoot.startsWith(resolve(repoRoot, '.devshots') + sep)) throw new Error('Staged output root must be under .devshots.');
    let existing = outputRoot;
    while (true) {
      try { existing = await realpath(existing); break; }
      catch (error) { if (error.code !== 'ENOENT') throw error; existing = dirname(existing); }
    }
    if (existing !== ignoredRoot && !existing.startsWith(ignoredRoot + sep)) throw new Error('Staged output root must resolve under .devshots.');
    await mkdir(outputRoot, { recursive: true });
  } else if (options.stagedSha256) {
    throw new Error('--staged-sha256 requires --staged-source.');
  }
  if (externalizeKtx2) {
    const ignoredRoot = resolve(repoRoot, '.devshots') + sep;
    if (options.check || !options.outputRoot || !outputRoot.startsWith(ignoredRoot)) {
      throw new Error('External KTX2 pilot builds require an explicit ignored --output-root under .devshots and cannot run with --check.');
    }
  }
  const manifestPath = resolve(repoRoot, options.manifestPath || DEFAULT_MANIFEST);
  const manifestBytes = await readFile(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  assertPilotManifest(manifest);
  if (externalizeKtx2 && manifest.pilots.some((pilot) => pilot.sharedKtx2Hashes !== undefined)) {
    throw new Error('The --externalize-ktx2 prototype cannot be combined with manifest-declared sharedKtx2Hashes.');
  }
  const flightStaticManifestPath = resolve(
    repoRoot,
    options.flightStaticManifestPath || DEFAULT_FLIGHT_STATIC_MANIFEST,
  );
  const flightStaticManifest = JSON.parse(await readFile(flightStaticManifestPath, 'utf8'));
  const flightStaticKeys = assertFlightStaticManifest(flightStaticManifest, manifest);

  const releaseManifestPath = resolve(repoRoot, manifest.releaseManifest);
  const releaseManifest = JSON.parse(await readFile(releaseManifestPath, 'utf8'));
  const releaseRows = new Map((releaseManifest.assets || []).map((row) => [row.id, row]));
  if (stagedSource) {
    const pilot = manifest.pilots.find((entry) => onlyKeys.has(entry.key));
    if (!pilot) throw new Error('Unknown staged pilot key.');
    assertReleaseBinding(pilot, releaseRows.get(pilot.releaseAssetId));
    const bytes = await readFile(resolve(repoRoot, stagedSource));
    if (sha256(bytes) !== options.stagedSha256) throw new Error(`${pilot.key}: staged source SHA-256 does not match the supplied digest.`);
    const inspection = inspectGlbReleaseCompression(stagedSource, { root: repoRoot, assetBytes: bytes });
    if (!inspection.ok) throw new Error(`${pilot.key}: staged source is not a valid GLB.`);
    const { textureCount, ktx2TextureCount, meshoptBufferViewCount, contractNodeNames } = inspection.metrics;
    pilot.releaseSha256 = options.stagedSha256;
    pilot.releaseBytes = bytes.length;
    let authoringBinding = {};
    if (stagedAuthoringSource) {
      const authoringBytes = await readFile(resolve(repoRoot, stagedAuthoringSource));
      if (sha256(authoringBytes) !== options.stagedAuthoringSha256) throw new Error(`${pilot.key}: staged authoring source SHA-256 does not match the supplied digest.`);
      authoringBinding = { sourceSha256: options.stagedAuthoringSha256, sourceBytes: authoringBytes.length };
    }
    releaseRows.set(pilot.releaseAssetId, {
      ...releaseRows.get(pilot.releaseAssetId), ...authoringBinding,
      releaseSha256: pilot.releaseSha256, releaseBytes: pilot.releaseBytes,
      textures: textureCount, ktx2Textures: ktx2TextureCount,
      meshoptBufferViews: meshoptBufferViewCount, contractNodeCount: contractNodeNames.length,
    });
    // Resolve every possible write through existing ancestors before compilation; a symlink
    // inside the scratch tree must not redirect a staged build into live files.
    const sharedImages = pilot.sharedKtx2Hashes?.length
      ? [join(dirname(pilot.outputDir), '_shared', 'images'),
        ...pilot.sharedKtx2Hashes.map((hash) => join(dirname(pilot.outputDir), '_shared', 'images', `${hash}.ktx2`))]
      : [];
    for (const relative of [pilot.outputDir, ...PACKAGE_FILES.map((file) => join(pilot.outputDir, file)), ...sharedImages, pilotInputDescriptorUri(pilot.key), manifest.runtimeManifest]) {
      const target = resolve(outputRoot, relative);
      if (!target.startsWith(outputRoot + sep)) throw new Error('Staged output path escapes output root.');
      let ancestor = target;
      while (true) {
        try { ancestor = await realpath(ancestor); break; }
        catch (error) { if (error.code !== 'ENOENT') throw error; ancestor = dirname(ancestor); }
      }
      const actualOutput = await realpath(outputRoot);
      if (ancestor !== actualOutput && !ancestor.startsWith(actualOutput + sep)) throw new Error('Staged output path resolves outside output root.');
    }
  }
  if (onlyKeys) {
    const available = new Set(manifest.pilots.map((pilot) => pilot.key));
    for (const key of onlyKeys) {
      if (!available.has(key)) throw new Error(`Unknown render-package pilot key ${key}.`);
    }
  }
  const selectedPilots = manifest.pilots.filter((pilot) => !onlyKeys || onlyKeys.has(pilot.key));
  const scopedKeys = new Set();
  for (const pilot of selectedPilots) {
    let metadata;
    try { metadata = JSON.parse(await readFile(resolve(outputRoot, pilot.metadataUrl), 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (outputRoot !== repoRoot) {
        try { metadata = JSON.parse(await readFile(resolve(repoRoot, pilot.metadataUrl), 'utf8')); }
        catch (fallbackError) { if (fallbackError.code !== 'ENOENT') throw fallbackError; }
      }
    }
    if (options.scopedInputs === true || metadata?.provenance?.sourceManifest?.uri === pilotInputDescriptorUri(pilot.key)) scopedKeys.add(pilot.key);
  }
  // Legacy provenance migration changes content/runtime identities. Stage it explicitly;
  // never silently rewrite accepted packages in the source checkout.
  if (!check && outputRoot === repoRoot) {
    for (const pilot of selectedPilots) {
      if (!scopedKeys.has(pilot.key)) continue;
      let metadata;
      try { metadata = JSON.parse(await readFile(resolve(repoRoot, pilot.metadataUrl), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      if (metadata.provenance?.sourceManifest?.uri !== pilotInputDescriptorUri(pilot.key)) {
        throw new Error(`${pilot.key}: legacy package provenance requires a reviewed migration staged with --output-root; no packages were written.`);
      }
    }
  }
  const repeatedKtx2Hashes = externalizeKtx2
    ? await collectRepeatedKtx2PayloadHashes(selectedPilots.map((pilot) => resolve(repoRoot, pilot.outputDir, 'render.glb')))
    : null;
  let bindings = [];
  const indexRows = [];
  const scratch = await mkdtemp(join(tmpdir(), 'spaceface-render-pilots-'));

  try {
    // Legacy callers retain the exact raw full-manifest binding. Snapshot it so
    // concurrent edits cannot make the compiler hash a different catalog read.
    const legacyInputPath = join(scratch, 'legacy-pilots.json');
    await writeFile(legacyInputPath, manifestBytes);
    for (const manifestPilot of manifest.pilots) {
      if (onlyKeys && !onlyKeys.has(manifestPilot.key)) continue;
      const pilot = flightStaticKeys.has(manifestPilot.key)
        ? { ...manifestPilot, flightStaticV3: true }
        : manifestPilot;
      const sourcePath = resolve(repoRoot, stagedSource || pilot.sourceUrl);
      const releaseRow = releaseRows.get(pilot.releaseAssetId);
      assertReleaseBinding(pilot, releaseRow);
      const sourceBytes = await readFile(sourcePath);
      const sourceSha256 = sha256(sourceBytes);
      if (sourceBytes.length !== pilot.releaseBytes || sourceSha256 !== pilot.releaseSha256) {
        throw new Error(
          `${pilot.key}: release bytes drifted from the accepted binding `
          + `${pilot.releaseSha256}/${pilot.releaseBytes} to ${sourceSha256}/${sourceBytes.length}.`,
        );
      }

      const semanticManifest = normalizeSemanticManifest(await derivePilotSemanticManifest(pilot, sourcePath, { sourceBytes }));
      const outputDir = check
        ? join(scratch, pilot.key)
        : resolve(outputRoot, pilot.outputDir);
      const declaredKtx2Hashes = manifestPilot.sharedKtx2Hashes;
      const compilerOptions = {
        sourceAssetId: pilot.releaseAssetId,
        positionPrecisionPolicy: pilot.positionPrecisionPolicy || 'standard',
        externalizeKtx2: externalizeKtx2 || declaredKtx2Hashes !== undefined,
        externalizeKtx2Hashes: externalizeKtx2 ? [...repeatedKtx2Hashes].sort() : declaredKtx2Hashes || null,
      };
      const motionInput = await readPilotMotionInput(pilot, semanticManifest, repoRoot);
      const scopedInputs = scopedKeys.has(pilot.key);
      const inputUri = pilotInputDescriptorUri(pilot.key);
      const inputBytes = pilotInputDescriptorBytes(createPilotInputDescriptor({
        manifest, flightStaticManifest, pilot: manifestPilot, releaseRow, semanticManifest,
        sourceGlb: { uri: pilot.sourceUrl, sha256: sourceSha256, bytes: sourceBytes.length },
        motionBank: motionInput, compilerOptions,
      }));
      const inputPath = resolve(scratch, inputUri);
      await mkdir(dirname(inputPath), { recursive: true });
      await writeFile(inputPath, inputBytes);
      const result = await compileRenderPackage({
        assetId: pilot.assetId,
        sourceGlbPath: sourcePath,
        ...(stagedSource ? { sourceUri: basename(pilot.sourceUrl) } : {}),
        sourceGlbBytes: sourceBytes,
        sourceManifestPath: scopedInputs ? inputPath : legacyInputPath,
        sourceManifestUri: scopedInputs ? inputUri : basename(manifestPath),
        semanticManifest,
        sourceAssetId: pilot.releaseAssetId,
        positionPrecisionPolicy: pilot.positionPrecisionPolicy || 'standard',
        ...(externalizeKtx2
          ? { externalizeKtx2: true, externalizeKtx2Hashes: repeatedKtx2Hashes }
          : declaredKtx2Hashes !== undefined
            ? { externalizeKtx2: true, externalizeKtx2Hashes: new Set(declaredKtx2Hashes) }
            : {}),
        outputDir,
      });
      if (declaredKtx2Hashes !== undefined) {
        const compiledHashes = new Set((result.package.render.resources || []).map((resource) => resource.sha256));
        for (const hash of declaredKtx2Hashes) {
          if (!compiledHashes.has(hash)) {
            throw new Error(`${pilot.key}: declared sharedKtx2Hashes entry ${hash} was not externalized from this package.`);
          }
        }
      }
      const sealedMotionInput = await attachRuntimeTable(outputDir, pilot, result.package, repoRoot, result.shipTiers);
      if (stableJsonStringify(sealedMotionInput) !== stableJsonStringify(motionInput)) {
        throw new Error(`${pilot.key}: motion bank changed during compilation; discard this candidate and rebuild.`);
      }
      if (check) {
        const expectedRoot = options.outputRoot ? outputRoot : repoRoot;
        await assertPackageMatches(outputDir, resolve(expectedRoot, pilot.outputDir), pilot.key);
        if (scopedInputs && !(await readFile(resolve(expectedRoot, inputUri))).equals(inputBytes)) {
          throw new Error(`${pilot.key}: input descriptor is stale; rebuild render-package pilots.`);
        }
      } else if (scopedInputs) {
        await mkdir(dirname(resolve(outputRoot, inputUri)), { recursive: true });
        await writeFileWithRetry(resolve(outputRoot, inputUri), inputBytes);
      }

    }

    // Reconstruct the complete generated manifest even for a one-package rebuild. This makes a
    // bounded canary practical on Windows, where rewriting 100+ immutable package files needlessly
    // increases antivirus/file-indexer lock exposure. Unselected bindings come from their already
    // content-addressed metadata; the selected package was just rebuilt above.
    bindings = await Promise.all(manifest.pilots.map(async (pilot) => {
      const metadataRoot = selectedPilots.some((selected) => selected.key === pilot.key) ? outputRoot : repoRoot;
      const metadata = JSON.parse(await readFile(resolve(metadataRoot, pilot.metadataUrl), 'utf8'));
      if (metadata.assetId !== pilot.assetId) {
        throw new Error(`${pilot.key}: compiled package assetId ${metadata.assetId} does not match ${pilot.assetId}.`);
      }
      const computedContentHash = await computeRenderPackageContentHash(metadata, { digest: sha256 });
      if (computedContentHash !== metadata.contentHash) {
        throw new Error(`${pilot.key}: compiled package content hash is stale.`);
      }
      if (metadata.provenance?.sourceGlb?.sha256 !== pilot.releaseSha256
        || metadata.provenance?.sourceGlb?.bytes !== pilot.releaseBytes) {
        throw new Error(`${pilot.key}: compiled package source binding is stale.`);
      }
      const flightStaticV3 = flightStaticKeys.has(pilot.key);
      let expectedRuntimeHash = null;
      if (flightStaticV3) {
        if (!metadata.runtimeHash) throw new Error(`${pilot.key}: flight-static runtime hash is missing.`);
        expectedRuntimeHash = await computeRenderPackageRuntimeHash(metadata, { digest: sha256 });
        if (expectedRuntimeHash !== metadata.runtimeHash) {
          throw new Error(`${pilot.key}: flight-static runtime hash is stale.`);
        }
      }
      indexRows.push(assetIndexRow(pilot, metadata, { flightStaticV3 }));
      return {
        key: pilot.key,
        assetId: pilot.assetId,
        runtimeAssetId: pilot.runtimeAssetId,
        slot: pilot.slot,
        ...(flightStaticV3 ? { flightStaticV3: true } : {}),
        sourceUrl: pilot.sourceUrl,
        sourceSha256: pilot.releaseSha256,
        metadataUrl: pilot.metadataUrl,
        expectedContentHash: metadata.contentHash,
        ...(expectedRuntimeHash ? { expectedRuntimeHash } : {}),
      };
    }));

    const assetIndexPath = resolve(outputRoot, ASSET_INDEX_RELATIVE_PATH);
    const indexSource = serializeAssetIndex(indexRows);
    if (check) {
      const current = await readFile(assetIndexPath, 'utf8');
      if (current !== indexSource) throw new Error(`${ASSET_INDEX_RELATIVE_PATH} is stale; rebuild render-package pilots.`);
    } else {
      // The dev server may be serving this module while packages publish. Replace a complete
      // sibling file instead of truncating the live module (also avoids Windows reader locks).
      await mkdir(dirname(assetIndexPath), { recursive: true });
      const temporary = `${assetIndexPath}.${process.pid}.tmp`;
      try {
        await writeFile(temporary, indexSource, { flag: 'wx' });
        await rename(temporary, assetIndexPath);
      } finally {
        await rm(temporary, { force: true });
      }
    }
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true });
  }

  return Object.freeze(bindings.map((binding) => Object.freeze({ ...binding })));
}

export async function derivePilotSemanticManifest(pilot, sourcePath, { sourceBytes } = {}) {
  const io = await renderPackageIo();
  const document = sourceBytes === undefined ? await io.read(sourcePath) : await io.readBinary(new Uint8Array(sourceBytes));
  const documentRoot = document.getRoot();
  const scene = documentRoot.getDefaultScene() || documentRoot.listScenes()[0];
  if (!scene) throw new Error(`${pilot.key}: package source contains no scene.`);
  assertRuntimeAssetIdentity(pilot, documentRoot, scene);
  const nodes = documentRoot.listNodes();
  const names = new Map();
  for (const node of nodes) {
    const name = String(node.getName() || '');
    if (!name) continue;
    if (!names.has(name)) names.set(name, []);
    names.get(name).push(node);
  }
  if (pilot.sceneRoot === true) {
    return deriveSceneRootSemanticManifest(pilot, scene, nodes, names);
  }
  const rootMatches = names.get(pilot.rootNode) || [];
  if (rootMatches.length !== 1) throw new Error(`${pilot.key}: expected one root node ${pilot.rootNode}.`);
  const rootNode = rootMatches[0];
  const descendants = nodes.filter((node) => isDescendantOrSelf(node, rootNode));
  const meshNodes = descendants.filter((node) => node.getMesh());
  if (meshNodes.length === 0) throw new Error(`${pilot.key}: package source contains no mesh nodes.`);
  for (const node of meshNodes) assertUniqueNodeName(pilot, node, names);

  const clusterId = `${pilot.assetId}.body`;
  const rootId = `${pilot.assetId}.root`;
  const allocId = makeIdAllocator();
  const meshRecords = meshNodes.map((node) => {
    const nodeName = node.getName();
    const dynamic = (pilot.dynamicNameIncludes || []).some((token) => nodeName.includes(token));
    const blend = /glass|canopy/i.test(nodeName);
    return {
      id: allocId(`${pilot.assetId}.mesh.${idToken(nodeName)}`),
      node: nodeName,
      role: dynamic ? 'dynamic' : 'immutable',
      parentId: rootId,
      mergeBoundary: nodeName,
      pipelineKey: isNonRenderHelper(node) ? 'non-render' : (blend ? 'blend' : 'opaque'),
      transparency: blend ? 'blend' : 'opaque',
      cullingGroup: 'asset',
      independentlyCulled: false,
      spatialClusterId: clusterId,
    };
  });
  // MOTION_* pivots are dynamic even with no mesh of their own — they carry the authored
  // transform their welded children ride (ANI-00 rigid motion groups). List them as semantic
  // nodes so the compiled package can seal a motion bank (sceneRoot pilots do the same).
  const pivotRecords = [];
  const pivotByNode = new Map();
  for (const node of descendants) {
    const nodeName = node.getName();
    if (node.getMesh() || !nodeName.startsWith('MOTION_')) continue;
    assertUniqueNodeName(pilot, node, names);
    const dynamic = (pilot.dynamicNameIncludes || []).some((token) => nodeName.includes(token));
    pivotRecords.push({
      id: allocId(`${pilot.assetId}.mesh.${idToken(nodeName)}`),
      node: nodeName,
      role: dynamic ? 'dynamic' : 'immutable',
      parentId: rootId,
      mergeBoundary: nodeName,
      pipelineKey: 'root',
      transparency: 'opaque',
      cullingGroup: 'asset',
      independentlyCulled: false,
      spatialClusterId: clusterId,
    });
    pivotByNode.set(node, pivotRecords[pivotRecords.length - 1]);
  }
  const semanticByNode = new Map();
  for (const node of meshNodes) {
    const record = meshRecords.find((entry) => entry.node === node.getName());
    if (record && !semanticByNode.has(node)) semanticByNode.set(node, record);
  }
  for (const [node, record] of pivotByNode) semanticByNode.set(node, record);
  for (const [node, record] of pivotByNode) {
    let parent = node.getParentNode();
    while (parent && parent !== rootNode && !semanticByNode.has(parent)) parent = parent.getParentNode();
    if (parent && parent !== rootNode) record.parentId = semanticByNode.get(parent).id;
  }
  const byNodeName = new Map([...meshRecords, ...pivotRecords].map((record) => [record.node, record]));
  const anchors = descendants
    .filter((node) => !node.getMesh() && String(node.getName() || '').startsWith('SOCKET_'))
    .map((node) => {
      assertUniqueNodeName(pilot, node, names);
      return {
        id: allocId(`${pilot.assetId}.anchor.${idToken(node.getName())}`),
        node: node.getName(),
        kind: 'socket',
        parentNodeId: rootId,
      };
    });
  const dynamicGroups = meshRecords
    .filter((record) => record.role === 'dynamic')
    .map((record) => ({
      id: `${record.id}.dynamic`,
      nodeId: record.id,
      kind: 'dynamic-surface',
    }));
  const collisions = deriveCollisionRecords(pilot, meshNodes, byNodeName);
  const mergeGroups = [];
  configureHullMultiroleStaticMerge(pilot, meshRecords, meshNodes, mergeGroups);
  deriveStaticOpaqueMergeGroups(
    pilot,
    meshNodes.map((node, index) => ({ record: meshRecords[index], node })),
    mergeGroups,
    // The rootNode manifest is flat (every mesh record hangs off the semantic root), so one
    // cross-parent group per asset is boundary-safe here; the compiler bakes the pivots.
    { crossParent: true },
  );

  return {
    schema: RENDER_PACKAGE_SOURCE_SCHEMA,
    assetId: pilot.assetId,
    kind: pilot.kind,
    semanticNodes: [{
      id: rootId,
      node: pilot.rootNode,
      role: 'immutable',
      mergeBoundary: 'asset-root',
      pipelineKey: 'root',
      transparency: 'opaque',
      cullingGroup: 'asset',
      independentlyCulled: false,
      spatialClusterId: clusterId,
    }, ...meshRecords, ...pivotRecords],
    anchors,
    dynamicGroups,
    mergeGroups,
    lods: [],
    hlods: [],
    collisions,
  };
}

function assertRuntimeAssetIdentity(pilot, documentRoot, scene) {
  const sceneExtras = scene.getExtras() || {};
  const assetExtras = documentRoot.getAsset()?.extras || {};
  const metadata = [
    sceneExtras.spacefaceAsset,
    sceneExtras.spaceface,
    assetExtras.spacefaceAsset,
    assetExtras.spaceface,
    assetExtras,
  ].find((value) => value && typeof value === 'object');
  const declaredAssetId = metadata?.assetId;
  if (typeof declaredAssetId !== 'string' || !declaredAssetId) {
    throw new Error(`${pilot.key}: package source declares no runtime assetId.`);
  }
  if (declaredAssetId !== pilot.runtimeAssetId) {
    throw new Error(
      `${pilot.key}: runtime assetId ${pilot.runtimeAssetId} does not match source ${declaredAssetId}.`,
    );
  }
}

function deriveSceneRootSemanticManifest(pilot, scene, nodes, names) {
  const roots = scene.listChildren();
  if (roots.length === 0) throw new Error(`${pilot.key}: scene-root package contains no nodes.`);
  const descendants = nodes.filter((node) => roots.some((root) => isDescendantOrSelf(node, root)));
  const meshNodes = descendants.filter((node) => node.getMesh());
  if (meshNodes.length === 0) throw new Error(`${pilot.key}: package source contains no mesh nodes.`);

  const semanticIds = new Map();
  const allocId = makeIdAllocator();
  for (const node of descendants) {
    assertUniqueNodeName(pilot, node, names);
    semanticIds.set(node, allocId(`${pilot.assetId}.node.${idToken(node.getName())}`));
  }

  const clusterId = `${pilot.assetId}.body`;
  const semanticNodes = descendants.map((node) => {
    const nodeName = node.getName();
    const mesh = node.getMesh();
    // MOTION_* pivots are dynamic even with no mesh of their own — they carry the authored
    // transform their welded children ride (ANI-00 rigid motion groups).
    const motionGroup = nodeName.includes('MOTION_')
      && (pilot.dynamicNameIncludes || []).some((token) => nodeName.includes(token));
    const dynamic = (!!mesh || motionGroup)
      && (pilot.dynamicNameIncludes || []).some((token) => nodeName.includes(token));
    const blend = !!mesh && /glass|canopy/i.test(nodeName);
    const parent = node.getParentNode();
    const lane = pilot.flightStaticV3 === true && mesh
      ? flightStaticLaneForNode(nodeName)
      : null;
    return {
      id: semanticIds.get(node),
      node: nodeName,
      role: dynamic ? 'dynamic' : 'immutable',
      parentId: parent ? semanticIds.get(parent) : null,
      mergeBoundary: lane?.key || nodeName,
      pipelineKey: !mesh ? 'root' : isNonRenderHelper(node)
        ? 'non-render'
        : (lane?.key || (blend ? 'blend' : 'opaque')),
      transparency: blend ? 'blend' : 'opaque',
      cullingGroup: 'asset',
      independentlyCulled: false,
      spatialClusterId: clusterId,
    };
  });
  const byNodeName = new Map(semanticNodes.map((record) => [record.node, record]));
  const anchors = descendants
    .filter((node) => !node.getMesh() && String(node.getName() || '').startsWith('SOCKET_'))
    .map((node) => ({
      id: allocId(`${pilot.assetId}.anchor.${idToken(node.getName())}`),
      node: node.getName(),
      kind: 'socket',
      parentNodeId: semanticIds.get(node.getParentNode()) || semanticIds.get(node),
    }));
  const dynamicGroups = semanticNodes
    .filter((record) => record.role === 'dynamic')
    .map((record) => ({
      id: `${record.id}.dynamic`,
      nodeId: record.id,
      // A MOTION_* semantic node is a moving-part pivot, not a sheddable surface; the runtime
      // binds the motion bank onto it rather than treating it as damage geometry.
      kind: record.node.includes('MOTION_') ? 'moving-part' : 'dynamic-surface',
    }));
  const collisions = deriveCollisionRecords(pilot, meshNodes, byNodeName);
  const mergeGroups = pilot.flightStaticV3 === true
    ? deriveFlightStaticMergeGroups(pilot, semanticNodes, meshNodes)
    : [];
  configureCockpitDomeStaticMerge(pilot, semanticNodes, meshNodes, mergeGroups);
  configureCockpitRecessedStaticMerge(pilot, semanticNodes, meshNodes, mergeGroups);
  configureModularTrimStaticMerge(pilot, semanticNodes, meshNodes, mergeGroups);
  configureWorksRoverStaticMerge(pilot, semanticNodes, meshNodes, mergeGroups);
  deriveStaticOpaqueMergeGroups(
    pilot,
    meshNodes.map((node) => ({ record: byNodeName.get(node.getName()), node })),
    mergeGroups,
  );

  return {
    schema: RENDER_PACKAGE_SOURCE_SCHEMA,
    assetId: pilot.assetId,
    kind: pilot.kind,
    semanticNodes,
    anchors,
    dynamicGroups,
    mergeGroups,
    lods: [],
    hlods: [],
    collisions,
  };
}

// Match the runtime loader's strict helper contract. A COLLISION_* prefix alone is not
// permission to hide authored geometry, and string/number metadata is not a boolean opt-in.
function isNonRenderHelper(node) {
  const extras = node.getExtras();
  return node.getName() === 'COLLISION_HULL'
    || extras.nonRender === true || extras.spaceface?.nonRender === true;
}

function deriveCollisionRecords(pilot, meshNodes, byNodeName) {
  // Keep the established single-hull reference (including an empty scene-root marker).
  const legacy = byNodeName.get('COLLISION_HULL');
  const collisions = legacy ? [{
    id: `${pilot.assetId}.collision`, nodeId: legacy.id, reference: 'COLLISION_HULL',
  }] : [];
  return collisions.concat(meshNodes.filter((node) => node.getName() !== 'COLLISION_HULL'
    && isNonRenderHelper(node) && node.getExtras().collision === true).map((node) => ({
    id: `${byNodeName.get(node.getName()).id}.collision`,
    nodeId: byNodeName.get(node.getName()).id,
    reference: node.getName(),
  })));
}

function assertPilotManifest(manifest) {
  if (manifest?.schema !== 'spaceface.renderPackagePilots.v1') {
    throw new Error('Render-package pilot manifest has an unsupported schema.');
  }
  if (!manifest.releaseManifest || !manifest.runtimeManifest || !Array.isArray(manifest.pilots)) {
    throw new Error('Render-package pilot manifest is incomplete.');
  }
  if (manifest.pilots.length < REQUIRED_PILOT_KEYS.length) {
    throw new Error('Production manifest must retain the original three-asset pilot.');
  }
  const keys = new Set();
  const sourceUrls = new Set();
  for (const pilot of manifest.pilots) {
    if (!pilot?.key || keys.has(pilot.key)) throw new Error(`Duplicate or missing pilot key ${pilot?.key}.`);
    if (!pilot.sourceUrl || sourceUrls.has(pilot.sourceUrl)) throw new Error(`${pilot.key}: duplicate or missing source URL.`);
    validateSharedKtx2Hashes(pilot);
    const hasNamedRoot = typeof pilot.rootNode === 'string' && pilot.rootNode.length > 0;
    const hasSceneRoot = pilot.sceneRoot === true;
    if (hasNamedRoot === hasSceneRoot) {
      throw new Error(`${pilot.key}: choose exactly one of rootNode or sceneRoot.`);
    }
    if (pilot.flightStaticV3 === true) {
      if (pilot.kind !== 'place' || pilot.sceneRoot !== true) {
        throw new Error(`${pilot.key}: flightStaticV3 currently requires a scene-root place package.`);
      }
      if ((pilot.dynamicNameIncludes || []).length > 0) {
        throw new Error(`${pilot.key}: flightStaticV3 cannot contain dynamic-name groups.`);
      }
    }
    keys.add(pilot.key);
    sourceUrls.add(pilot.sourceUrl);
  }
  for (const key of REQUIRED_PILOT_KEYS) {
    if (!keys.has(key)) throw new Error(`Production manifest is missing required pilot ${key}.`);
  }
}

export function validateSharedKtx2Hashes(pilot) {
  if (pilot?.sharedKtx2Hashes === undefined) return null;
  const hashes = pilot.sharedKtx2Hashes;
  if (!Array.isArray(hashes) || hashes.length === 0) {
    throw new Error(`${pilot?.key || '(unknown pilot)'}: sharedKtx2Hashes must be a non-empty sorted array.`);
  }
  let prior = '';
  for (const hash of hashes) {
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) {
      throw new Error(`${pilot.key}: sharedKtx2Hashes entries must be lowercase SHA-256 digests.`);
    }
    if (hash <= prior) {
      throw new Error(`${pilot.key}: sharedKtx2Hashes must be sorted and unique.`);
    }
    prior = hash;
  }
  return hashes;
}

function assertFlightStaticManifest(manifest, pilotManifest) {
  if (manifest?.schema !== 'spaceface.flightRenderPackagePilots.v1'
    || !Array.isArray(manifest.packages)) {
    throw new Error('Flight-static render-package manifest is incomplete or unsupported.');
  }
  const available = new Map(pilotManifest.pilots.map((pilot) => [pilot.key, pilot]));
  const keys = new Set();
  for (const key of manifest.packages) {
    const pilot = typeof key === 'string' ? available.get(key) : null;
    if (!pilot) {
      throw new Error(`Flight-static render package ${String(key)} has no production pilot.`);
    }
    if (keys.has(key)) throw new Error(`Duplicate flight-static render package ${key}.`);
    if (pilot.kind !== 'place' || pilot.sceneRoot !== true) {
      throw new Error(`${key}: flightStaticV3 currently requires a scene-root place package.`);
    }
    if ((pilot.dynamicNameIncludes || []).length > 0) {
      throw new Error(`${key}: flightStaticV3 cannot contain dynamic-name groups.`);
    }
    keys.add(key);
  }
  return keys;
}

function flightStaticLaneForNode(nodeName) {
  const name = String(nodeName || '');
  if (name === 'COLLISION_HULL') return { key: 'flight-static:non-render' };
  const lod = /^LOD(\d+)_/i.exec(name)?.[1] ?? 'always';
  const transparency = /glass|canopy/i.test(name) ? 'blend' : 'opaque';
  return { key: `flight-static:${transparency}:lod${lod}` };
}

// A flight-static lane mesh is one carrier node with one tag record. Driven parts and moving
// pivots keep their own primitives and tags, as do canopy, decal, tinted and direct-only
// surfaces whose runtime route is selected per node; static fixed geometry joins the lane.
function flightStaticStaysIndependent(node) {
  if (!node) return false;
  for (let current = node; current; current = current.getParentNode ? current.getParentNode() : null) {
    const name = String(current.getName() || '').toUpperCase().replace(/[\s-]+/g, '_');
    const data = current.getExtras() || {};
    const sf = data.spaceface && typeof data.spaceface === 'object' ? data.spaceface : {};
    if (/(?:^|_)HOOK_DRIVE_(?:FAN|CORE|PLUME)/.test(name)
      || /(?:^|_)MOTION_/.test(name)
      || name.includes('CANOPY') || name.includes('COCKPIT_GLASS')
      || name.includes('WINDSCREEN') || name.includes('DECAL')) return true;
    if (sf.drive || sf.hook || data.spacefaceHook || sf.motionGroup
      || sf.socket === true || data.spacefaceSocket === true
      || sf.mount || data.spacefaceMount || sf.canopy === true || sf.decal === true
      || sf.tint || data.spacefaceTint || sf.instance === false
      || data.spacefaceInstance === false) return true;
  }
  return false;
}

function deriveFlightStaticMergeGroups(pilot, semanticNodes, meshNodes) {
  const meshByName = new Map(meshNodes.map((node) => [node.getName(), node]));
  const buckets = new Map();
  for (const node of semanticNodes) {
    if (!meshByName.has(node.node) || node.role !== 'immutable' || node.pipelineKey === 'non-render') continue;
    if (flightStaticStaysIndependent(meshByName.get(node.node))) continue;
    const key = `${node.parentId || '<scene>'}|${node.mergeBoundary}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(node.id);
  }
  return [...buckets.values()]
    .filter((nodeIds) => nodeIds.length > 1)
    .map((nodeIds, index) => ({
      id: `${pilot.assetId}.flight-static-lane.${index + 1}`,
      nodeIds,
    }));
}

// Compile-time static merging for plain (non-flight-static) packages: same-parent immutable
// opaque meshes join into one mesh per material bucket, so a wreck's hundred-odd hull plates
// submit a handful of merged draws instead of one draw per plate (the asset-cost audit's
// mergeable-draws rows: 50 packages, ~4,000 draws/frame across the wreck and crowd families,
// none of them on the flight-static lane). With { crossParent: true } the group may span
// siblings' pivots: the compiler then bakes each member's ancestor chain to the lowest common
// ancestor and refuses any chain that crosses a motion pivot, a dynamic-named node, a node
// extension, transform animation or a skin joint. Dynamics, blends (canopy and glass draw in
// their own transparent order), non-render helpers (collision hulls), LOD-named nodes and
// morph targets keep their own draws; assertSafeMergeBoundaries re-checks every rule at
// compile time.
function deriveStaticOpaqueMergeGroups(pilot, entries, mergeGroups, { crossParent = false } = {}) {
  const claimed = new Set();
  for (const group of mergeGroups) for (const nodeId of group.nodeIds) claimed.add(nodeId);
  const candidates = [];
  const buckets = new Map();
  for (const { record, node } of entries) {
    if (!record || claimed.has(record.id)) continue;
    if (record.role !== 'immutable' || record.pipelineKey !== 'opaque' || record.transparency !== 'opaque') continue;
    // Some runtime-controlled meshes are animated by the consumer rather than a motion
    // bank. Preserve their names and geometry without generating a dynamic-surface wrapper.
    if ((pilot.preserveNameIncludes || []).some((token) => record.node.includes(token))) continue;
    if (/^LOD\d+_/i.test(record.node)) continue;
    if (pilot.flightStaticV3 === true && flightStaticStaysIndependent(node)) continue;
    const mesh = node.getMesh();
    if (!mesh || mesh.getWeights().length > 0) continue;
    if (Object.keys(mesh.getExtras()).length > 0 || mesh.listExtensions().length > 0) continue;
    const parent = node.getParentNode();
    if (!parent) continue;
    if (crossParent) {
      // A pivot that moves or instances its subtree must keep its children unmerged.
      let blocked = false;
      for (let ancestor = parent; ancestor && !blocked; ancestor = ancestor.getParentNode()) {
        const name = String(ancestor.getName() || '');
        if (name.startsWith('MOTION_')) blocked = true;
        else if ((pilot.dynamicNameIncludes || []).some((token) => name.includes(token))) blocked = true;
        else if (typeof ancestor.listExtensions === 'function' && ancestor.listExtensions().length > 0) blocked = true;
      }
      if (blocked) continue;
      candidates.push(record);
    } else {
      if (!buckets.has(parent)) buckets.set(parent, []);
      buckets.get(parent).push(record);
    }
  }
  if (crossParent) {
    if (candidates.length < 2) return;
    for (const record of candidates) record.mergeBoundary = 'static:opaque';
    mergeGroups.push({
      id: `${pilot.assetId}.static-opaque-lane.${mergeGroups.length + 1}`,
      nodeIds: candidates.map((record) => record.id),
    });
    return;
  }
  let index = 0;
  for (const records of buckets.values()) {
    if (records.length < 2) continue;
    for (const record of records) record.mergeBoundary = 'static:opaque';
    mergeGroups.push({
      id: `${pilot.assetId}.static-opaque-lane.${++index}`,
      nodeIds: records.map((record) => record.id),
    });
  }
}

function assertReleaseBinding(pilot, row) {
  if (!row) throw new Error(`${pilot.key}: release manifest row ${pilot.releaseAssetId} is missing.`);
  if (row.release !== pilot.sourceUrl) throw new Error(`${pilot.key}: release manifest path does not match ${pilot.sourceUrl}.`);
  if (row.releaseSha256 !== pilot.releaseSha256 || row.releaseBytes !== pilot.releaseBytes) {
    throw new Error(`${pilot.key}: accepted release hash/byte binding is stale.`);
  }
}

/**
 * Name a pure transform wrapper, rather than refusing the whole asset over it.
 *
 * The release optimiser sometimes moves a mesh off its authored node onto an anonymous child that
 * exists only to carry a transform -- `place_cold_locker` ships one: `locker_drum` is a named,
 * mesh-less group whose sole unnamed child holds the drum mesh at a 1.025 scale. It is the only
 * unnamed mesh node in that file. The authored source has no such node; the wrapper is created
 * downstream, so no artist can fix it and re-running the release export would rewrite every asset's
 * hash to correct one prop.
 *
 * Refusing it also cost more than it protected: the loader fails closed on a released part with no
 * package, so one anonymous wrapper kept `place_cold_locker` -- wired to the `poi_helios_locker`
 * anchor on the seeded route -- permanently unpackaged, and with it the whole live-assets gate.
 *
 * The rule's purpose is that every addressable node has a unique, stable semantic id. A wrapper
 * like this has an unambiguous identity: its named parent's. Deriving one preserves exactly what
 * the rule protects. This is deliberately narrow -- it fires only where the old code threw, so any
 * asset that already compiled is untouched, byte for byte -- and it still refuses an unnamed node
 * that is NOT a lone transform wrapper under a named parent, because that is a real authoring
 * defect with no unambiguous name to give it.
 */
function deriveTransformWrapperName(pilot, node, names) {
  const parent = node.getParentNode ? node.getParentNode() : null;
  const parentName = parent ? String(parent.getName() || '') : '';
  if (!parentName || (names.get(parentName) || []).length !== 1) return null;
  if (parent.getMesh && parent.getMesh()) return null;
  const anonymousMeshSiblings = parent.listChildren()
    .filter((child) => child.getMesh() && !String(child.getName() || ''));
  if (anonymousMeshSiblings.length !== 1 || anonymousMeshSiblings[0] !== node) return null;
  let candidate = `${parentName}__mesh`;
  for (let suffix = 2; names.has(candidate); suffix++) candidate = `${parentName}__mesh_${suffix}`;
  return candidate;
}

function assertUniqueNodeName(pilot, node, names) {
  let name = String(node.getName() || '');
  if (!name) {
    const derived = deriveTransformWrapperName(pilot, node, names);
    if (derived) {
      node.setName(derived);
      names.set(derived, [node]);
      name = derived;
    }
  }
  if (!name || (names.get(name) || []).length !== 1) {
    throw new Error(`${pilot.key}: semantic node names must be non-empty and unique (${name || 'unnamed'}).`);
  }
}

function isDescendantOrSelf(node, ancestor) {
  for (let current = node; current; current = current.getParentNode()) {
    if (current === ancestor) return true;
  }
  return false;
}

/**
 * Allocate collision-free semantic IDs.
 *
 * Node names are asserted unique before any ID is minted, so a collision here only ever means two
 * distinct names slugged to the same token — "Dome_Frame_1.18" and "Dome-Frame-1-18" differ in
 * punctuation alone. That is an authoring style difference, not a genuine ambiguity, so disambiguate
 * instead of rejecting an otherwise valid asset. Allocation follows a stable traversal order, so the
 * suffix is deterministic, and an asset with no collisions receives no suffix at all — which is what
 * keeps already-compiled packages byte-identical.
 */
function makeIdAllocator() {
  const used = new Set();
  return (base) => {
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
}

function idToken(value) {
  const token = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!token) throw new Error(`Cannot derive semantic ID from ${JSON.stringify(value)}.`);
  return token;
}

async function renderPackageIo() {
  ioPromise ||= Promise.resolve(MeshoptDecoder.ready).then(() => (
    new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  ));
  return ioPromise;
}

async function assertPackageMatches(candidateDir, committedDir, key) {
  const [candidateRender, committedRender] = await Promise.all([
    readFile(resolve(candidateDir, 'render.glb')),
    readFile(resolve(committedDir, 'render.glb')),
  ]);
  if (!candidateRender.equals(committedRender)) {
    throw new Error(`${key}: render.glb is stale; rebuild render-package pilots.`);
  }
  let candidateMetadataBytes = await readFile(resolve(candidateDir, 'render-package.json'));
  const committedMetadataBytes = await readFile(resolve(committedDir, 'render-package.json'));
  if (!candidateMetadataBytes.equals(committedMetadataBytes)) {
    // Previously cooked packages predate the explicit runtime tier contract. The shipping loader
    // derives the same contract from their existing metadata records; keep their check byte-stable
    // instead of demanding a rewrite, while newly built packages carry the sealed contract.
    const candidateMetadata = JSON.parse(candidateMetadataBytes.toString('utf8'));
    const committedMetadata = JSON.parse(committedMetadataBytes.toString('utf8'));
    if (candidateMetadata.runtime && Object.hasOwn(candidateMetadata.runtime, 'shipTiers')
        && committedMetadata.runtime && !Object.hasOwn(committedMetadata.runtime, 'shipTiers')) {
      candidateMetadata.runtime = { ...candidateMetadata.runtime };
      delete candidateMetadata.runtime.shipTiers;
      if (Object.hasOwn(committedMetadata, 'runtimeHash')) {
        candidateMetadata.runtimeHash = await computeRenderPackageRuntimeHash(candidateMetadata, {
          digest: (bytes) => sha256(Buffer.from(bytes)),
        });
      } else {
        delete candidateMetadata.runtimeHash;
      }
      candidateMetadataBytes = Buffer.from(`${stableJsonStringify(candidateMetadata, 2)}\n`);
    }
  }
  if (!candidateMetadataBytes.equals(committedMetadataBytes)) {
    throw new Error(`${key}: render-package.json is stale; rebuild render-package pilots.`);
  }
  const metadata = JSON.parse(await readFile(resolve(candidateDir, 'render-package.json'), 'utf8'));
  for (const resource of metadata.render.resources || []) {
    const candidatePath = resolve(candidateDir, '..', '_shared', 'images', `${resource.sha256}.ktx2`);
    const committedPath = resolve(committedDir, '..', '_shared', 'images', `${resource.sha256}.ktx2`);
    const [candidate, committed] = await Promise.all([readFile(candidatePath), readFile(committedPath)]);
    if (candidate.length !== resource.bytes || sha256(candidate) !== resource.sha256
        || !candidate.equals(committed)) {
      throw new Error(`${key}: shared KTX2 resource ${resource.sha256} is stale or differs from its package.`);
    }
  }
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Append the v2 runtime table to a freshly compiled package.
 *
 * This is what lets the shipping loader stop calling `compileBlueprint`: every per-node tag, contract
 * marker, canopy classification and root-relative transform is resolved here, once, and written as
 * data addressed by flat-plan index.
 *
 * It is appended after compilation rather than emitted by `compileRenderPackage` because the table is
 * derived from the *compiled* render.glb — merge groups have already rewritten the node graph by then,
 * so deriving earlier would describe a graph that never ships. `runtime` is deliberately outside
 * `renderPackageContentIdentity`, so adding it leaves the long-lived v2 `contentHash` untouched.
 * A separate runtime hash binds the exact table to that content hash, render payload, and generated
 * runtime manifest so flight-static packages fail closed on stale matrices or tags.
 *
 * Bounds come from the compiler's accessor-derived per-primitive bounds, not from the derivation pass:
 * the offline graph rebuild carries placeholder geometry with no vertices, so its own bounds are
 * meaningless. Deriving them from real accessors is the only correct source.
 */
async function attachRuntimeTable(outputDir, pilot, compiledPackage, repoRoot = REPO_ROOT, shipTiers = null) {
  const metadataPath = join(outputDir, 'render-package.json');
  const metadata = JSON.parse(await readFile(metadataPath, 'utf8'));
  const table = await buildRuntimeTableForRenderGlb(join(outputDir, 'render.glb'), {
    url: pilot.sourceUrl,
    slot: pilot.slot,
    assetId: pilot.runtimeAssetId,
    boundsOverride: unionGeometryBounds(compiledPackage.geometry),
  });
  const motionBank = await sealMotionBankRef(pilot, metadata, { repoRoot });
  if (motionBank) table.motionBank = motionBank;
  if (shipTiers) table.shipTiers = shipTiers;
  metadata.runtime = table;
  metadata.runtimeHash = await computeRenderPackageRuntimeHash(metadata, { digest: sha256 });
  await writeFileWithRetry(metadataPath, `${stableJsonStringify(metadata, 2)}\n`);
  return motionBank;
}

function unionGeometryBounds(geometry) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const entry of geometry || []) {
    const bounds = entry && entry.bounds;
    if (!bounds || !Array.isArray(bounds.min) || !Array.isArray(bounds.max)) continue;
    for (let axis = 0; axis < 3; axis++) {
      if (bounds.min[axis] < min[axis]) min[axis] = bounds.min[axis];
      if (bounds.max[axis] > max[axis]) max[axis] = bounds.max[axis];
    }
  }
  if (!min.every(Number.isFinite) || !max.every(Number.isFinite)) {
    throw new Error('render package geometry carries no finite bounds; cannot derive scene bounds');
  }
  return {
    min,
    max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    center: [(max[0] + min[0]) / 2, (max[1] + min[1]) / 2, (max[2] + min[2]) / 2],
  };
}

export function parseRenderPackagePilotArgs(argv) {
  const onlyArgs = argv.filter((arg) => arg.startsWith('--only='));
  const onlyKeys = onlyArgs.flatMap((arg) => arg.slice('--only='.length).split(',')).filter(Boolean);
  const outputRootArg = argv.find((arg) => arg.startsWith('--output-root='));
  const manifestArg = argv.find((arg) => arg.startsWith('--manifest='));
  const stagedSourceArg = argv.find((arg) => arg.startsWith('--staged-source='));
  const stagedShaArg = argv.find((arg) => arg.startsWith('--staged-sha256='));
  const stagedAuthoringSourceArg = argv.find((arg) => arg.startsWith('--staged-authoring-source='));
  const stagedAuthoringShaArg = argv.find((arg) => arg.startsWith('--staged-authoring-sha256='));
  const unknown = argv.filter((arg) => arg !== '--check' && arg !== '--externalize-ktx2' && arg !== '--scoped-inputs'
    && !arg.startsWith('--only=') && !arg.startsWith('--output-root=') && !arg.startsWith('--manifest=')
    && !arg.startsWith('--staged-source=') && !arg.startsWith('--staged-sha256=')
    && !arg.startsWith('--staged-authoring-source=') && !arg.startsWith('--staged-authoring-sha256='));
  if (unknown.length) throw new Error(`Unknown render-package pilot option: ${unknown.join(', ')}`);
  return {
    check: argv.includes('--check'),
    externalizeKtx2: argv.includes('--externalize-ktx2'),
    ...(argv.includes('--scoped-inputs') ? { scopedInputs: true } : {}),
    ...(outputRootArg ? { outputRoot: outputRootArg.slice('--output-root='.length) } : {}),
    ...(manifestArg ? { manifestPath: manifestArg.slice('--manifest='.length) } : {}),
    ...(stagedSourceArg ? { stagedSource: stagedSourceArg.slice('--staged-source='.length) } : {}),
    ...(stagedShaArg ? { stagedSha256: stagedShaArg.slice('--staged-sha256='.length) } : {}),
    ...(stagedAuthoringSourceArg ? { stagedAuthoringSource: stagedAuthoringSourceArg.slice('--staged-authoring-source='.length) } : {}),
    ...(stagedAuthoringShaArg ? { stagedAuthoringSha256: stagedAuthoringShaArg.slice('--staged-authoring-sha256='.length) } : {}),
    ...(onlyKeys.length ? { onlyKeys } : {}),
  };
}

async function main() {
  const options = parseRenderPackagePilotArgs(process.argv.slice(2));
  const bindings = await buildRenderPackagePilots(options);
  console.log(`render-package-pilots: ${options.check ? 'fresh' : 'built'} ${bindings.length} production packages`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error?.stack || error);
    process.exitCode = 1;
  });
}
