import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

import { Accessor, Logger, NodeIO, Primitive, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  compactPrimitive,
  joinPrimitives,
  meshopt,
  prune,
  quantize,
  reorder,
  transformPrimitive,
  weld,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { encodeRenderPackageGlb, externalizeRenderPackageKtx2 } from './renderPackageStorage.mjs';
import { restoreRefineryBands } from './refineryBands.mjs';
import { fitShipDistancePanels } from './shipDistancePanels.mjs';
import { bakePlacePanels, refitPlacePanels } from './refitPlacePanels.mjs';
import { RELEASE_MESHOPT_OPTIONS } from './releaseMeshoptProfile.mjs';
import { releasePlaceGeometryCompression } from './releaseStrictClearancePrecision.mjs';
import { SINGLE_SIDE_REPORT_SCHEMA, singleSideWatertightOpaque } from './singleSideWatertightOpaque.mjs';
import { repairPartWinding, needsPartWindingRepair } from './repairPartWinding.mjs';
import { compactUniformNormalTextures } from './compactUniformNormal.mjs';
import { compactUniformOrmTextures } from './compactUniformOrm.mjs';
import { compactUniformWhiteAlbedoTextures } from './compactUniformWhiteAlbedo.mjs';
import {
  deriveShipTierContract,
  shipTierLevelForNodeName,
} from '../../src/render/wholeShipLodPolicy.js';
import {
  RENDER_PACKAGE_COMPILER_NAME,
  RENDER_PACKAGE_COMPILER_VERSION,
  RENDER_PACKAGE_SCHEMA,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA,
  assertValidRenderPackage,
  assertValidRenderPackageSource,
  computeRenderPackageContentHash,
  stableJsonStringify,
  stableJsonValue,
} from '../../src/contracts/renderPackage.js';
import { shipDefinitionForPackageFile } from '../../src/data/ships.js';

const REQUIRED_SOCKET_PREFIXES_BY_SLOT_TYPE = Object.freeze({
  weapon: 'SOCKET_Weapon_',
  engine: 'SOCKET_Engine_',
});

function declaredRuntimeAssetId(document) {
  const root = document.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];
  const extrasOf = (value) => {
    if (!value) return {};
    if (typeof value.getExtras === 'function') return value.getExtras() || {};
    return value.extras && typeof value.extras === 'object' ? value.extras : {};
  };
  const sceneExtras = extrasOf(scene);
  const assetExtras = extrasOf(typeof root.getAsset === 'function' ? root.getAsset() : null);
  const metadata = [
    sceneExtras.spacefaceAsset,
    sceneExtras.spaceface,
    assetExtras.spacefaceAsset,
    assetExtras.spaceface,
    assetExtras,
  ].find((value) => value && typeof value === 'object');
  return metadata && typeof metadata.assetId === 'string' ? metadata.assetId : null;
}

/**
 * Validate one compiled player-hull package against its single ship definition. A hull's slots
 * require their socket anchors, every anchor/group/geometry record must point at a compiled node,
 * and the source's runtime asset identity must be the definition's (not a second catalogue).
 */
export function validateShipPackageAgainstDefinition(metadata, definition) {
  if (!definition || typeof definition !== 'object') throw new Error('Missing ship definition for package');
  const errors = [];
  const nodes = Array.isArray(metadata?.nodes) ? metadata.nodes : [];
  const nodeIds = new Set(nodes.map((node) => node && node.id).filter(Boolean));
  const anchors = Array.isArray(metadata?.anchors) ? metadata.anchors : [];
  for (const [index, node] of nodes.entries()) {
    if (node && node.parentId != null && !nodeIds.has(node.parentId)) {
      errors.push(`node ${node.id || index} references missing parent ${node.parentId}`);
    }
  }
  for (const [index, anchor] of anchors.entries()) {
    if (!anchor || !nodeIds.has(anchor.parentNodeId)) {
      errors.push(`anchor ${anchor?.id || index} references missing node ${anchor?.parentNodeId}`);
    }
  }
  for (const [collection, records] of [
    ['dynamicGroup', metadata?.dynamicGroups],
    ['geometry', metadata?.geometry],
    ['lod', metadata?.lods],
    ['hlod', metadata?.hlods],
    ['collision', metadata?.collisions],
  ]) {
    if (!Array.isArray(records)) continue;
    for (const [index, record] of records.entries()) {
      if (!record || !nodeIds.has(record.nodeId)) {
        errors.push(`${collection} ${record?.id || index} references missing node ${record?.nodeId}`);
      }
    }
  }
  const socketNames = anchors
    .map((anchor) => (anchor && typeof anchor.nodeName === 'string' ? anchor.nodeName : ''))
    .filter(Boolean);
  const slots = definition.slots || {};
  for (const [slotType, prefix] of Object.entries(REQUIRED_SOCKET_PREFIXES_BY_SLOT_TYPE)) {
    if (!(Array.isArray(slots[slotType]) && slots[slotType].length > 0)) continue;
    if (!socketNames.some((name) => name.startsWith(prefix))) {
      errors.push(`${definition.id} has ${slotType} slots but package is missing a ${prefix}* socket`);
    }
  }
  if (errors.length > 0) {
    throw new Error(
      `Ship package ${metadata?.assetId || '(unnamed)'} does not match ship definition ${definition.id}: ${errors.join('; ')}`,
    );
  }
  return true;
}

export function omitRedundantStaticTriangles(document) {
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMode() !== Primitive.Mode.TRIANGLES || primitive.listTargets().length
        || primitive.getAttribute('JOINTS_0')) continue;
      const indices = primitive.getIndices();
      const source = indices?.getArray();
      const positions = primitive.getAttribute('POSITION')?.getArray();
      if (!source || !positions) continue;

      const kept = new source.constructor(source.length);
      // At this point a shared index means *every* attribute agrees. Compare
      // cyclic permutations within one opaque primitive only, never mirror
      // faces, neighbouring components, independently moving parts or layers.
      const material = primitive.getMaterial();
      const stride = positions.length / 3;
      const seen = (!material || (material.getAlphaMode() === 'OPAQUE'
        && !material.getExtension('KHR_materials_transmission')))
        && stride <= 208063 ? new Set() : null; // exact integer key below 2^53
      let count = 0;
      for (let i = 0; i < source.length; i += 3) {
        const a = source[i] * 3;
        const b = source[i + 1] * 3;
        const c = source[i + 2] * 3;
        const abX = positions[b] - positions[a];
        const abY = positions[b + 1] - positions[a + 1];
        const abZ = positions[b + 2] - positions[a + 2];
        const acX = positions[c] - positions[a];
        const acY = positions[c + 1] - positions[a + 1];
        const acZ = positions[c + 2] - positions[a + 2];
        if (abY * acZ === abZ * acY && abZ * acX === abX * acZ && abX * acY === abY * acX) continue;
        if (seen) {
          const x = source[i], y = source[i + 1], z = source[i + 2];
          const key = x < y && x < z ? (x * stride + y) * stride + z
            : y < z ? (y * stride + z) * stride + x : (z * stride + x) * stride + y;
          if (seen.has(key)) continue;
          seen.add(key);
        }
        kept[count++] = source[i];
        kept[count++] = source[i + 1];
        kept[count++] = source[i + 2];
      }
      if (!count || count === source.length) continue;
      primitive.setIndices(indices.clone().setArray(kept.slice(0, count)));
      if (indices.listParents().length <= 1) indices.dispose();
      compactPrimitive(primitive);
    }
  }
}

const RENDER_FILE_NAME = 'render.glb';
const METADATA_FILE_NAME = 'render-package.json';
const IDENTITY_MATRIX = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const JOIN_SAFE_PRIMITIVE_MODES = new Set([0, 1, 4]);
const BAKE_POSITION_COMPONENT_TYPES = new Set([
  Accessor.ComponentType.BYTE,
  Accessor.ComponentType.UNSIGNED_BYTE,
  Accessor.ComponentType.SHORT,
  Accessor.ComponentType.UNSIGNED_SHORT,
  Accessor.ComponentType.FLOAT,
]);

let toolchainReady = null;

export async function compileRenderPackage(options = {}) {
  const assetId = String(options.assetId || '');
  const sourceGlbPath = resolveRequiredPath(options.sourceGlbPath, 'sourceGlbPath');
  const outputDir = resolveRequiredPath(options.outputDir, 'outputDir');
  const sourceManifestPath = options.sourceManifestPath ? resolve(options.sourceManifestPath) : null;
  const semanticManifest = normalizeSemanticManifest(options.semanticManifest);

  if (assetId !== semanticManifest.assetId) {
    throw new Error(`Render package assetId mismatch: ${assetId || '(missing)'} != ${semanticManifest.assetId}`);
  }
  assertSafeMergeBoundaries(semanticManifest);

  const renderPath = resolve(outputDir, RENDER_FILE_NAME);
  const metadataPath = resolve(outputDir, METADATA_FILE_NAME);
  if (renderPath === sourceGlbPath || metadataPath === sourceGlbPath) {
    throw new Error('Render package output must not overwrite the authored source GLB.');
  }

  const [sourceBytes, sourceManifestBytes] = await Promise.all([
    // Pilot builds derive semantics and compile from the same verified source snapshot.
    options.sourceGlbBytes !== undefined ? Promise.resolve(Buffer.from(options.sourceGlbBytes)) : readFile(sourceGlbPath),
    sourceManifestPath ? readFile(sourceManifestPath) : Promise.resolve(null),
  ]);
  const io = await createIo();
  const document = await io.readBinary(new Uint8Array(sourceBytes));
  document.setLogger(new Logger(Logger.Verbosity.SILENT));
  const sourceRuntimeAssetId = declaredRuntimeAssetId(document);
  await fitShipDistancePanels(document, sourceRuntimeAssetId);
  restoreRefineryBands(document, sourceRuntimeAssetId);
  refitPlacePanels(document, sourceRuntimeAssetId);
  normalizeFinWedgeRuntimeDefaults(document, assetId);
  compactUniformNormalTextures(document, { preserveKtx2Hashes: options.externalizeKtx2Hashes });
  compactUniformOrmTextures(document, { preserveKtx2Hashes: options.externalizeKtx2Hashes });
  compactUniformWhiteAlbedoTextures(document, { preserveKtx2Hashes: options.externalizeKtx2Hashes });
  const resolvedNodes = resolveSourceNodes(document, semanticManifest);
  await prepareRenderDocument(document, semanticManifest, resolvedNodes);
  // Quantization otherwise folds its position decode transform into a leaf mesh node.
  // Runtime-controlled semantic groups need their authored transform as their pivot.
  const dynamicMeshCarriers = new Map();
  for (const group of semanticManifest.dynamicGroups) {
    const node = resolvedNodes.semanticNodes.get(group.nodeId).node;
    if (!node.getMesh() || node.listChildren().length || dynamicMeshCarriers.has(node)) continue;
    const marker = document.createNode();
    dynamicMeshCarriers.set(node, { marker, mesh: node.getMesh() });
    node.addChild(marker);
  }
  // Establish the same shared corners as the original build before correcting
  // the shading frame. Repairing split corners first would inflate the vertex
  // count at almost every cylinder cap. Unrelated assets retain their pipeline.
  const repairWinding = needsPartWindingRepair(options.sourceAssetId);
  if (repairWinding) {
    await document.transform(weld({ overwrite: true }));
    repairPartWinding(document, options.sourceAssetId);
  }
  const singleSide = singleSideWatertightOpaque({ sourceAssetId: options.sourceAssetId })(document);
  if (singleSide.flipped.length) {
    document.getRoot().setExtras({
      ...(document.getRoot().getExtras() || {}),
      [SINGLE_SIDE_REPORT_SCHEMA]: {
        materials: singleSide.flipped.map((row) => row.name).sort(),
        triangles: singleSide.flippedTriangles,
      },
    });
  }

  // The authored release GLBs ship quantized and meshopt-compressed. Reading one here decodes it
  // to float, and baking immutable node transforms + welding then wrote it back lossless - so every
  // render package came out ~2x the size of the source it replaces (retail: 439 MB of packages
  // standing in for the 269 MB of parts it omits). Re-apply the same release geometry profile the
  // source used, in glTF-Transform's documented optimize order (quantize -> reorder -> meshopt):
  // identical triangles, identical materials, identical pixels, roughly half the bytes to fetch,
  // parse and keep resident.
  if (options.positionPrecisionPolicy === 'strict-clearance') {
    if (options.sourceAssetId !== 'place_ceres_second_measure') {
      throw new Error('strict-clearance position precision is reserved for place_ceres_second_measure');
    }
    const certificate = document.getRoot().getAsset().extras?.ceresSecondMeasure;
    await document.transform(
      weld({ overwrite: true }),
      releasePlaceGeometryCompression({
        assetId: options.sourceAssetId,
        certificate,
        encoder: MeshoptEncoder,
      }),
    );
  } else {
    if (options.positionPrecisionPolicy !== undefined && options.positionPrecisionPolicy !== 'standard') {
      throw new Error(`Unknown render package position precision policy ${options.positionPrecisionPolicy}`);
    }
    await document.transform(
      ...(repairWinding ? [] : [weld({ overwrite: true })]),
      quantize({
        quantizePosition: RELEASE_MESHOPT_OPTIONS.quantizePosition,
        quantizeNormal: RELEASE_MESHOPT_OPTIONS.quantizeNormal,
        quantizeTexcoord: RELEASE_MESHOPT_OPTIONS.quantizeTexcoord,
        quantizeColor: RELEASE_MESHOPT_OPTIONS.quantizeColor,
        quantizeWeight: RELEASE_MESHOPT_OPTIONS.quantizeWeight,
        quantizeGeneric: RELEASE_MESHOPT_OPTIONS.quantizeGeneric,
      }),
      reorder({ encoder: MeshoptEncoder, target: 'performance', cleanup: true }),
      meshopt({ encoder: MeshoptEncoder, ...RELEASE_MESHOPT_OPTIONS }),
    );
  }
  // Welding and quantization can collapse faces on any rigid part. Run after
  // both to catch collapsed faces and repeated same-winding indices.
  omitRedundantStaticTriangles(document);
  for (const [node, { marker }] of dynamicMeshCarriers) {
    node.removeChild(marker);
    marker.dispose();
  }
  stampSemanticLocators(semanticManifest, resolvedNodes);

  // Some authored sources retain texture atlases for LODs whose meshes were removed from the
  // compiled package. The GLB pre-pass copies every embedded image, even when no material or
  // extension can reach it. Remove only unreferenced textures: keep authored extras and solid
  // textures, and leave every material, geometry stream, and live texture untouched.
  await document.transform(prune({
    propertyTypes: [PropertyType.TEXTURE],
    keepExtras: true,
    keepSolidTextures: true,
  }));

  await bakePlacePanels(document, sourceRuntimeAssetId);
  const encodedRenderBytes = await encodeRenderPackageGlb(io, document);
  const externalized = options.externalizeKtx2 === true
    ? externalizeRenderPackageKtx2(encodedRenderBytes, options.externalizeKtx2Hashes || null)
    : { bytes: encodedRenderBytes, resources: [] };
  const renderResources = externalized.resources;
  const renderBytes = externalized.bytes;
  const renderHash = sha256(renderBytes);
  const sourceHash = sha256(sourceBytes);
  const semanticsHash = sha256(Buffer.from(stableJsonStringify(semanticManifest)));
  const sourceManifestHash = sourceManifestBytes ? sha256(sourceManifestBytes) : null;
  const compiled = compileMetadataRecords(semanticManifest, resolvedNodes, dynamicMeshCarriers);

  const metadataWithoutHash = stableJsonValue({
    schema: RENDER_PACKAGE_SCHEMA,
    assetId,
    kind: semanticManifest.kind,
    compiler: {
      name: RENDER_PACKAGE_COMPILER_NAME,
      version: RENDER_PACKAGE_COMPILER_VERSION,
    },
    render: {
      uri: RENDER_FILE_NAME,
      sha256: renderHash,
      bytes: renderBytes.length,
      ...(renderResources.length ? {
        resources: renderResources.map(({ uri, mimeType, sha256, bytes }) => ({
          uri,
          mimeType,
          sha256,
          bytes: bytes.length,
        })),
      } : {}),
    },
    provenance: {
      sourceGlb: {
        uri: normalizeUri(options.sourceUri || basename(sourceGlbPath)),
        sha256: sourceHash,
        bytes: sourceBytes.length,
      },
      sourceManifest: sourceManifestBytes ? {
        uri: normalizeUri(options.sourceManifestUri || basename(sourceManifestPath)),
        sha256: sourceManifestHash,
        bytes: sourceManifestBytes.length,
      } : null,
      semantics: { sha256: semanticsHash },
    },
    ...compiled,
  });
  const contentHash = await computeRenderPackageContentHash(metadataWithoutHash, {
    digest: (bytes) => sha256(Buffer.from(bytes)),
  });
  const metadata = stableJsonValue({
    ...metadataWithoutHash,
    contentHash,
  });
  if (metadata.kind === 'ship') {
    const definition = shipDefinitionForPackageFile(options.sourceUri || metadata.provenance.sourceGlb.uri)
      || shipDefinitionForPackageFile(sourceGlbPath);
    if (definition) {
      if (sourceRuntimeAssetId && sourceRuntimeAssetId !== definition.package.runtimeAssetId) {
        throw new Error(
          `Ship package ${assetId} declares runtime asset ${sourceRuntimeAssetId}, `
          + `but ship definition ${definition.id} names ${definition.package.runtimeAssetId}.`,
        );
      }
      validateShipPackageAgainstDefinition(metadata, definition);
    }
  }
  assertValidRenderPackage(metadata, { file: metadataPath });

  const metadataBytes = Buffer.from(`${stableJsonStringify(metadata, 2)}\n`);
  await mkdir(outputDir, { recursive: true });
  if (renderResources.length) {
    const sharedImageDir = resolve(outputDir, '..', '_shared', 'images');
    await mkdir(sharedImageDir, { recursive: true });
    await Promise.all(renderResources.map((resource) => writeFileWithRetry(
      resolve(sharedImageDir, `${resource.sha256}.ktx2`),
      resource.bytes,
    )));
  }
  await Promise.all([
    writeFileWithRetry(renderPath, renderBytes),
    writeFileWithRetry(metadataPath, metadataBytes),
  ]);

  const shipTiers = metadata.kind === 'ship' ? deriveShipTierContract(metadata) : null;
  return Object.freeze({
    package: metadata,
    renderPath,
    metadataPath,
    renderBytes: renderBytes.length,
    metadataBytes: metadataBytes.length,
    renderResourceBytes: renderResources.reduce((sum, resource) => sum + resource.bytes.length, 0),
    renderResources: renderResources.length,
    shipTiers,
  });
}

// The authored fin source must carry complete texture roles, while its previous runtime Accent
// intentionally used the procedural fallback and none of its materials used AO. Its authoring
// tool marks only the neutral contract placeholders so the render package can retain that
// established runtime policy. Never strip a live map based on a material name alone.
export function normalizeFinWedgeRuntimeDefaults(document, assetId) {
  if (assetId !== 'sf.render.fin-wedge') return;
  const materials = document.getRoot().listMaterials();
  const hasMarker = materials.some((material) => Object.hasOwn(material.getExtras() || {}, 'spacefaceFinWedgeSourceDefaults'));
  if (!hasMarker) return;
  const marked = materials.filter((material) => Array.isArray(material.getExtras()?.spacefaceFinWedgeSourceDefaults));
  if (marked.length !== materials.length || marked.length !== 3) {
    throw new Error('fin-wedge: incomplete source-default material markers');
  }
  const names = new Set(marked.map((material) => material.getName()));
  if (names.size !== 3 || !['Material_Hull', 'Material_Mechanical', 'Material_Accent'].every((name) => names.has(name))) {
    throw new Error('fin-wedge: unexpected marked material set');
  }
  for (const material of marked) {
    const accent = material.getName() === 'Material_Accent';
    const defaults = material.getExtras().spacefaceFinWedgeSourceDefaults;
    // `normal` is only a source default while the slot still holds the neutral placeholder. Once the
    // authored source carries real relief (fin_wedge now binds the shared Forge machinery normal), the
    // slot is a live map and must be preserved, so it is no longer listed as a default.
    const expectNormalDefault = defaults.includes('normal');
    const expected = accent ? ['metallicRoughness', 'occlusion'] : ['occlusion'];
    const required = expectNormalDefault ? [...expected, 'normal'] : expected;
    if (required.length !== defaults.length || required.some((name) => !defaults.includes(name))
      || !material.getBaseColorTexture()
      || !material.getMetallicRoughnessTexture() || !material.getOcclusionTexture()
      || (expectNormalDefault && !material.getNormalTexture())
      || (expectNormalDefault && material.getNormalScale() !== 0)
      || material.getOcclusionStrength() !== 0
      || material.getOcclusionTexture() !== material.getMetallicRoughnessTexture()) {
      throw new Error(`fin-wedge: unexpected source defaults on ${material.getName()}`);
    }
  }
  // The fin's authored maps are its trim sheet and wear mask; for relief it bound a 4x4 neutral
  // normal at scale 0, which is a constant - it perturbed nothing, yet still occupied a texture unit
  // and a KTX2 decode. Dropping it alone would leave a large painted surface with albedo and no
  // relief, which reads as plastic beside detailed hulls. The source now binds the shared Forge
  // machinery normal every sibling fin uses, so relief is real and the family's surface language
  // matches; only a slot that is still a scale-0 placeholder is removed here.
  for (const material of marked) {
    material.setOcclusionTexture(null);
    if (material.getName() === 'Material_Accent') {
      // The accent keeps the documented procedural fallback: its neutral maps are source defaults,
      // not authored relief, so both the placeholder normal and the placeholder ORM are dropped.
      if (material.getNormalScale() === 0) material.setNormalTexture(null);
      material.setMetallicRoughnessTexture(null);
    } else if (material.getNormalScale() === 0) {
      // Any remaining scale-0 normal is a constant in a relief slot rather than relief.
      material.setNormalTexture(null);
    }
  }
}

// Windows file locks (antivirus/indexer scans of freshly written package files) surface as
// UNKNOWN/EPERM/EBUSY on a following write and fail full-pilot rebuilds at random files. Bounded
// retry keeps package writes deterministic; non-transient codes still throw immediately.
const RETRYABLE_WRITE_CODES = new Set(['UNKNOWN', 'EPERM', 'EBUSY']);
let packageWriteSequence = 0;

export async function writeFileWithRetry(path, bytes, attempts = 15) {
  // Content-addressed assets already served by the game need no publication when identical.
  try { if ((await readFile(path)).equals(Buffer.from(bytes))) return; }
  catch (error) { if (error?.code !== 'ENOENT') throw error; }
  // Readers serving the live game must see a complete old or complete new file.
  // A sibling publication also avoids opening their current file for truncation,
  // which Windows can refuse while an indexer or asset request holds it open.
  const temporary = `${path}.${process.pid}.${packageWriteSequence++}.tmp`;
  try {
    await writeFile(temporary, bytes, { flag: 'wx' });
    for (let i = 0; ; i++) {
      try {
        await rename(temporary, path);
        return;
      } catch (error) {
        if (i >= attempts - 1 || !RETRYABLE_WRITE_CODES.has(error?.code)) throw error;
        await new Promise((resolveRetry) => setTimeout(resolveRetry, 120 * (i + 1)));
      }
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

export function normalizeSemanticManifest(value) {
  assertValidRenderPackageSource(value);
  const normalized = {
    schema: value.schema,
    assetId: value.assetId,
    kind: value.kind,
    semanticNodes: value.semanticNodes.map((entry) => ({
      id: entry.id,
      node: entry.node,
      role: entry.role,
      parentId: entry.parentId ?? null,
      mergeBoundary: entry.mergeBoundary,
      pipelineKey: entry.pipelineKey,
      transparency: entry.transparency,
      cullingGroup: entry.cullingGroup,
      independentlyCulled: entry.independentlyCulled === true,
      spatialClusterId: entry.spatialClusterId,
    })).sort(compareId),
    anchors: value.anchors.map((entry) => ({ ...entry })).sort(compareId),
    dynamicGroups: value.dynamicGroups.map((entry) => ({ ...entry })).sort(compareId),
    mergeGroups: value.mergeGroups.map((entry) => ({
      id: entry.id,
      nodeIds: [...entry.nodeIds].sort(compareString),
    })).sort(compareId),
    lods: value.lods.map((entry) => ({ ...entry })).sort(compareId),
    hlods: value.hlods.map((entry) => ({ ...entry })).sort(compareId),
    collisions: value.collisions.map((entry) => ({ ...entry })).sort(compareId),
  };
  return stableJsonValue(normalized);
}

export function assertSafeMergeBoundaries(semanticManifest) {
  const byId = new Map(semanticManifest.semanticNodes.map((entry) => [entry.id, entry]));
  const mergedNodeIds = new Set();
  for (const group of semanticManifest.mergeGroups) {
    const uniqueNodeIds = new Set(group.nodeIds);
    if (uniqueNodeIds.size !== group.nodeIds.length) {
      throw new Error(`Unsafe merge group ${group.id}: duplicate node IDs are not allowed.`);
    }
    if (group.nodeIds.length < 2) continue;
    const nodes = group.nodeIds.map((id) => byId.get(id));
    if (nodes.some((node) => node.role === 'dynamic')) {
      throw new Error(`Unsafe merge group ${group.id}: dynamic nodes must remain separate.`);
    }
    if (nodes.some((node) => node.independentlyCulled)) {
      throw new Error(`Unsafe merge group ${group.id}: independently culled nodes must remain separate.`);
    }
    // Each LOD tier keeps its own material grouping and per-tier range; joining geometry across
    // tiers would erase the tier boundary the in-file tier contract records.
    const lodTiers = new Set(nodes.map((node) => shipTierLevelForNodeName(node.node) || 'shared'));
    if (lodTiers.size > 1) {
      throw new Error(`Unsafe merge group ${group.id}: crosses LOD tier boundary.`);
    }
    for (const node of nodes) {
      if (mergedNodeIds.has(node.id)) {
        throw new Error(`Unsafe merge group ${group.id}: node ${node.id} belongs to multiple merge groups.`);
      }
      mergedNodeIds.add(node.id);
    }
    for (const property of ['parentId', 'mergeBoundary', 'pipelineKey', 'transparency', 'cullingGroup', 'spatialClusterId']) {
      const values = new Set(nodes.map((node) => node[property]));
      if (values.size > 1) {
        throw new Error(`Unsafe merge group ${group.id}: crosses ${property} boundary.`);
      }
    }
  }
  return true;
}

async function prepareRenderDocument(document, semanticManifest, resolved) {
  const { immutableNodes, animatedTransformNodes, skinJointNodes } = preflightRenderDocument(document, semanticManifest, resolved);

  for (const { entry, node } of immutableNodes) {
    const sourceMesh = node.getMesh();
    if (!sourceMesh) continue;

    const localMatrix = Array.from(node.getMatrix());
    const originalChildren = [...node.listChildren()];
    const isolatedMesh = isolateMesh(sourceMesh);
    node.setMesh(isolatedMesh);

    if (!isIdentityMatrix(localMatrix)) {
      for (const primitive of isolatedMesh.listPrimitives()) {
        promoteDirectionalBakeStreams(primitive);
        transformPrimitive(primitive, localMatrix);
      }
      if (originalChildren.length > 0) {
        const carrier = document.createNode(`render:${entry.id}:transform`)
          .setTranslation([...node.getTranslation()])
          .setRotation([...node.getRotation()])
          .setScale([...node.getScale()]);
        node.addChild(carrier);
        for (const child of originalChildren) carrier.addChild(child);
      }
      node
        .setTranslation([0, 0, 0])
        .setRotation([0, 0, 0, 1])
        .setScale([1, 1, 1]);
    }
  }

  applyMergeGroups(document, semanticManifest, resolved, { animatedTransformNodes, skinJointNodes });
  await document.transform(prune({
    propertyTypes: [
      PropertyType.MESH,
      PropertyType.PRIMITIVE,
      PropertyType.PRIMITIVE_TARGET,
      PropertyType.ACCESSOR,
      PropertyType.BUFFER,
    ],
    keepAttributes: true,
    keepIndices: true,
    keepExtras: false,
  }));
}

function preflightRenderDocument(document, semanticManifest, resolved) {
  if (document.hasExtension('KHR_mesh_primitive_restart')) {
    throw new Error('Render package compiler does not support KHR_mesh_primitive_restart.');
  }

  const root = document.getRoot();
  const animatedTransformNodes = new Set();
  const weightAnimatedNodes = new Set();
  for (const animation of root.listAnimations()) {
    for (const channel of animation.listChannels()) {
      const targetNode = channel.getTargetNode();
      if (!targetNode) continue;
      if (channel.getTargetPath() === 'weights') weightAnimatedNodes.add(targetNode);
      else animatedTransformNodes.add(targetNode);
    }
  }

  const skinJointNodes = new Set();
  for (const skin of root.listSkins()) {
    for (const joint of skin.listJoints()) skinJointNodes.add(joint);
    if (skin.getSkeleton()) skinJointNodes.add(skin.getSkeleton());
  }

  for (const node of root.listNodes()) {
    if (Object.prototype.hasOwnProperty.call(node.getExtras(), RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY)) {
      throw new Error(
        `Source node ${node.getName() || '(unnamed)'} uses reserved extras key ${RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY}.`,
      );
    }
  }
  assertGeometryAccessorMetadataSupported(root);

  const immutableNodes = semanticManifest.semanticNodes
    .filter((entry) => entry.role === 'immutable')
    .map((entry) => ({ entry, node: resolved.semanticNodes.get(entry.id).node }))
    .sort((left, right) => nodeDepth(left.node) - nodeDepth(right.node) || compareString(left.entry.id, right.entry.id));

  for (const { entry, node } of immutableNodes) {
    const sourceMesh = node.getMesh();
    if (!sourceMesh) continue;
    if ((typeof node.getSkin === 'function' && node.getSkin()) || skinJointNodes.has(node)) {
      throw new Error(`Immutable semantic node ${entry.id} cannot bake a skinned mesh or skin joint.`);
    }
    if (typeof node.getCamera === 'function' && node.getCamera()) {
      throw new Error(`Immutable semantic node ${entry.id} cannot bake a camera attachment.`);
    }
    if (typeof node.listExtensions === 'function' && node.listExtensions().length > 0) {
      throw new Error(`Immutable semantic node ${entry.id} cannot bake node extensions.`);
    }
    for (const animatedNode of animatedTransformNodes) {
      if (isDescendantOrSelf(animatedNode, node)) {
        throw new Error(`Immutable semantic node ${entry.id} cannot bake across transform animation.`);
      }
    }

    const localMatrix = Array.from(node.getMatrix());
    if (!isIdentityMatrix(localMatrix)) {
      assertBakeStreamsSupported(entry, sourceMesh, localMatrix);
    }
  }

  assertMergeInputsSupported(semanticManifest, resolved, weightAnimatedNodes);
  return { immutableNodes, animatedTransformNodes, skinJointNodes };
}

function assertGeometryAccessorMetadataSupported(root) {
  for (const mesh of root.listMeshes()) {
    for (const [primitiveIndex, primitive] of mesh.listPrimitives().entries()) {
      const accessors = [
        ...primitive.listSemantics().map((semantic) => [semantic, primitive.getAttribute(semantic)]),
        ...(primitive.getIndices() ? [['INDICES', primitive.getIndices()]] : []),
      ];
      for (const [targetIndex, target] of primitive.listTargets().entries()) {
        for (const semantic of target.listSemantics()) {
          accessors.push([`TARGET_${targetIndex}_${semantic}`, target.getAttribute(semantic)]);
        }
      }
      for (const [semantic, accessor] of accessors) {
        if (!accessor) continue;
        const hasExtras = Object.keys(accessor.getExtras()).length > 0;
        const hasExtensions = accessor.listExtensions().length > 0;
        if (hasExtras || hasExtensions) {
          throw new Error(
            `Render package compiler cannot rewrite accessor metadata on ${mesh.getName() || '(unnamed mesh)'} primitive ${primitiveIndex} ${semantic}.`,
          );
        }
      }
    }
  }
}

function assertBakeStreamsSupported(entry, mesh, localMatrix) {
  const determinant = linearDeterminant(localMatrix);
  if (Math.abs(determinant) <= 1e-12) {
    throw new Error(`Immutable semantic node ${entry.id} cannot bake a non-invertible transform.`);
  }
  if (determinant < 0) {
    throw new Error(`Immutable semantic node ${entry.id} cannot bake a negative-determinant transform.`);
  }

  for (const primitive of mesh.listPrimitives()) {
    if (primitive.listTargets().length > 0) {
      throw new Error(`Immutable semantic node ${entry.id} cannot bake morph target streams.`);
    }
    const position = primitive.getAttribute('POSITION');
    if (position && !BAKE_POSITION_COMPONENT_TYPES.has(position.getComponentType())) {
      throw new Error(`Immutable semantic node ${entry.id} cannot bake this POSITION component type.`);
    }
    const normal = primitive.getAttribute('NORMAL');
    if (normal && normal.getType() !== Accessor.Type.VEC3) {
      throw new Error(`Immutable semantic node ${entry.id} cannot bake non-VEC3 NORMAL streams.`);
    }
    if (normal && normal.getComponentType() !== Accessor.ComponentType.FLOAT && !normal.getNormalized()) {
      throw new Error(`Immutable semantic node ${entry.id} cannot bake non-FLOAT NORMAL streams.`);
    }
    const tangent = primitive.getAttribute('TANGENT');
    if (tangent && tangent.getType() !== Accessor.Type.VEC4) {
      throw new Error(`Immutable semantic node ${entry.id} cannot bake non-VEC4 TANGENT streams.`);
    }
    if (tangent && tangent.getComponentType() !== Accessor.ComponentType.FLOAT && !tangent.getNormalized()) {
      throw new Error(`Immutable semantic node ${entry.id} cannot bake non-FLOAT TANGENT streams.`);
    }
  }
}

function promoteDirectionalBakeStreams(primitive) {
  for (const semantic of ['NORMAL', 'TANGENT']) {
    const accessor = primitive.getAttribute(semantic);
    if (!accessor || accessor.getComponentType() === Accessor.ComponentType.FLOAT) continue;

    const element = [];
    const values = new Float32Array(accessor.getCount() * accessor.getElementSize());
    for (let index = 0; index < accessor.getCount(); index++) {
      accessor.getElement(index, element);
      values.set(element, index * accessor.getElementSize());
    }
    primitive.setAttribute(semantic, accessor.clone()
      .setArray(values)
      .setNormalized(false));
  }
}

function assertMergeInputsSupported(semanticManifest, resolved, weightAnimatedNodes) {
  const distanceNodeIds = new Set([
    ...semanticManifest.lods.map((entry) => entry.nodeId),
    ...semanticManifest.hlods.map((entry) => entry.nodeId),
  ]);

  for (const group of semanticManifest.mergeGroups) {
    if (group.nodeIds.length < 2) continue;
    const nodes = group.nodeIds.map((nodeId) => resolved.semanticNodes.get(nodeId).node);
    // Cross-parent groups are legal: applyMergeGroups bakes every member's ancestor chain to
    // the lowest common ancestor and refuses chains that cross animation, skins, motion pivots
    // or node extensions.
    for (const [index, node] of nodes.entries()) {
      const nodeId = group.nodeIds[index];
      const mesh = node.getMesh();
      if (!mesh) throw new Error(`Merge group ${group.id} node ${nodeId} has no immutable mesh.`);
      if (node.getWeights().length > 0 || mesh.getWeights().length > 0) {
        throw new Error(`Merge group ${group.id} cannot combine node or mesh weights.`);
      }
      if (weightAnimatedNodes.has(node)) {
        throw new Error(`Merge group ${group.id} cannot move a weights animation target.`);
      }
      if (distanceNodeIds.has(nodeId)) {
        throw new Error(`Merge group ${group.id} cannot combine node-scoped LOD or HLOD records.`);
      }
      for (const primitive of mesh.listPrimitives()) {
        if (primitive.listTargets().length > 0) {
          throw new Error(`Merge group ${group.id} cannot combine morph targets.`);
        }
      }
      if (Object.keys(mesh.getExtras()).length > 0 || mesh.listExtensions().length > 0) {
        throw new Error(`Merge group ${group.id} cannot combine mesh extras or extensions.`);
      }
      for (const primitive of mesh.listPrimitives()) {
        if (Object.keys(primitive.getExtras()).length > 0 || primitive.listExtensions().length > 0) {
          throw new Error(`Merge group ${group.id} cannot combine primitive extras or extensions.`);
        }
      }
    }
  }
}

function isolateMesh(sourceMesh) {
  const isolatedMesh = sourceMesh.clone();
  for (const sourcePrimitive of [...isolatedMesh.listPrimitives()]) {
    const isolatedPrimitive = sourcePrimitive.clone();
    for (const sourceTarget of [...isolatedPrimitive.listTargets()]) {
      isolatedPrimitive.removeTarget(sourceTarget).addTarget(sourceTarget.clone());
    }
    isolatedMesh.removePrimitive(sourcePrimitive).addPrimitive(isolatedPrimitive);
    compactPrimitive(isolatedPrimitive);
  }
  return isolatedMesh;
}

function stampSemanticLocators(semanticManifest, resolved) {
  const recordIdsByNode = new Map();
  const addRecord = (node, recordId) => {
    if (!recordIdsByNode.has(node)) recordIdsByNode.set(node, []);
    recordIdsByNode.get(node).push(recordId);
  };
  for (const entry of semanticManifest.semanticNodes) {
    addRecord(resolved.semanticNodes.get(entry.id).node, entry.id);
  }
  for (const entry of semanticManifest.anchors) {
    addRecord(resolved.anchors.get(entry.id).node, entry.id);
  }

  for (const [node, recordIds] of recordIdsByNode) {
    node.setExtras(stableJsonValue({
      ...node.getExtras(),
      [RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY]: {
        schema: RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA,
        recordIds: [...new Set(recordIds)].sort(compareString),
        rawNodeName: node.getName(),
      },
    }));
  }
}

function applyMergeGroups(document, semanticManifest, resolved, guards = {}) {
  for (const group of semanticManifest.mergeGroups) {
    if (group.nodeIds.length < 2) continue;
    const nodes = group.nodeIds.map((nodeId) => resolved.semanticNodes.get(nodeId).node);
    const parents = new Set(nodes.map((node) => node.getParentNode()));
    let carrierNode = null;
    if (parents.size === 1) {
      // Same-parent group: geometry already sits in the shared parent's space after the
      // per-node bake, so the merged mesh can ride nodes[0] exactly as before.
      carrierNode = nodes[0];
    } else {
      // Cross-parent group: bake every member's ancestor chain down to (excluding) the lowest
      // common ancestor, so each member's geometry lands in one shared space. The first member
      // is a baked identity leaf after prepare; move it under that ancestor so it can carry the
      // merged mesh the same way a same-parent group does (the geometry report and runtime
      // table read meshes off semantic nodes). Refuses any chain that crosses a transform
      // animation, a skin joint, a motion pivot or a node extension — those move or instance
      // their subtree at runtime and must keep their own draws.
      const host = bakeMembersToCommonAncestor(group, nodes, guards);
      host.addChild(nodes[0]);
      carrierNode = nodes[0];
    }
    const meshes = nodes.map((node, index) => {
      const mesh = node.getMesh();
      if (!mesh) throw new Error(`Merge group ${group.id} node ${group.nodeIds[index]} has no immutable mesh.`);
      if (mesh.getWeights().length > 0) {
        throw new Error(`Merge group ${group.id} cannot combine mesh-weighted primitives.`);
      }
      return mesh;
    });

    const materialIds = new WeakMap();
    let nextMaterialId = 0;
    let uniquePrimitive = 0;
    const buckets = new Map();
    for (const mesh of meshes) {
      for (const primitive of mesh.listPrimitives()) {
        const key = primitiveCompatibilityKey(primitive, materialIds, () => ++nextMaterialId, () => ++uniquePrimitive);
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(primitive);
      }
    }

    const mergedMesh = document.createMesh(`render:${group.id}`);
    for (const primitives of buckets.values()) {
      mergedMesh.addPrimitive(primitives.length > 1 ? joinPrimitives(primitives) : primitives[0]);
    }
    for (const node of nodes) node.setMesh(null);
    carrierNode.setMesh(mergedMesh);
    for (const mesh of meshes) mesh.dispose();
  }
}

// Column-major 4x4 product a·b, matching glTF's matrix layout.
function multiplyMatrices(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r]
        = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

// Bake each member's ancestor chain (member-exclusive up to the lowest common ancestor,
// also exclusive) into its primitives, and return that ancestor as the merged carrier's host.
function bakeMembersToCommonAncestor(group, nodes, guards) {
  const chains = nodes.map((node) => {
    const chain = [];
    for (let ancestor = node.getParentNode(); ancestor; ancestor = ancestor.getParentNode()) chain.push(ancestor);
    return chain;
  });
  let host = null;
  for (const candidate of chains[0]) {
    if (chains.every((chain) => chain.includes(candidate))) { host = candidate; break; }
  }
  if (!host) throw new Error(`Unsafe merge group ${group.id}: nodes share no common scene ancestor.`);
  for (const [index, node] of nodes.entries()) {
    const chain = chains[index];
    const stop = chain.indexOf(host);
    let composed = null;
    for (let k = 0; k < stop; k++) {
      const ancestor = chain[k];
      const name = String(ancestor.getName() || '');
      if ((guards.animatedTransformNodes && guards.animatedTransformNodes.has(ancestor))
          || (guards.skinJointNodes && guards.skinJointNodes.has(ancestor))) {
        throw new Error(`Unsafe merge group ${group.id}: cannot bake across an animated or skinned ancestor (${name || 'unnamed'}).`);
      }
      if (name.startsWith('MOTION_')) {
        throw new Error(`Unsafe merge group ${group.id}: cannot bake across a motion pivot (${name}).`);
      }
      if (typeof ancestor.listExtensions === 'function' && ancestor.listExtensions().length > 0) {
        throw new Error(`Unsafe merge group ${group.id}: cannot bake across a node extension (${name || 'unnamed'}).`);
      }
      const local = Array.from(ancestor.getMatrix());
      if (isIdentityMatrix(local)) continue;
      composed = composed ? multiplyMatrices(local, composed) : local;
    }
    if (!composed) continue;
    const mesh = node.getMesh();
    for (const primitive of mesh.listPrimitives()) {
      promoteDirectionalBakeStreams(primitive);
      transformPrimitive(primitive, composed);
    }
  }
  return host;
}

function primitiveCompatibilityKey(primitive, materialIds, allocateMaterialId, allocateUniqueId) {
  if (
    primitive.listTargets().length > 0
    || !JOIN_SAFE_PRIMITIVE_MODES.has(primitive.getMode())
  ) return `unique:${allocateUniqueId()}`;
  const position = primitive.getAttribute('POSITION');
  if (!position) return `unique:${allocateUniqueId()}`;
  const material = primitive.getMaterial();
  let materialId = 'none';
  if (material) {
    materialId = materialIds.get(material);
    if (!materialId) {
      materialId = `material:${allocateMaterialId()}`;
      materialIds.set(material, materialId);
    }
  }
  const attributes = primitive.listSemantics().map((semantic) => {
    const accessor = primitive.getAttribute(semantic);
    return `${semantic}:${accessor.getType()}:${accessor.getComponentType()}:${accessor.getNormalized() ? 1 : 0}`;
  }).sort(compareString);
  const indices = primitive.getIndices();
  return stableJsonStringify({
    materialId,
    mode: primitive.getMode(),
    attributes,
    indices: indices ? `${indices.getComponentType()}:${indices.getNormalized() ? 1 : 0}` : 'none',
  });
}

function nodeDepth(node) {
  let depth = 0;
  let current = node;
  while (current && current.getParentNode()) {
    depth++;
    current = current.getParentNode();
  }
  return depth;
}

function isIdentityMatrix(matrix) {
  return matrix.every((value, index) => Math.abs(value - IDENTITY_MATRIX[index]) <= 1e-12);
}

function linearDeterminant(matrix) {
  return matrix[0] * (matrix[5] * matrix[10] - matrix[6] * matrix[9])
    - matrix[4] * (matrix[1] * matrix[10] - matrix[2] * matrix[9])
    + matrix[8] * (matrix[1] * matrix[6] - matrix[2] * matrix[5]);
}

async function createIo() {
  if (!toolchainReady) {
    toolchainReady = Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  }
  await toolchainReady;
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
      'meshopt.decoder': MeshoptDecoder,
    });
}

/**
 * Give anonymous transform wrappers the same derived name the semantic manifest gave them.
 *
 * The manifest pass (build-render-package-pilots.mjs) names a mesh-carrying node the release
 * optimiser left anonymous, deriving <parent>__mesh from its named, mesh-less parent. This pass
 * re-reads the source GLB from disk, so without repeating the derivation it looks for a name that
 * exists only in the other pass's memory and fails with 'references missing source node'.
 *
 * The two rules must stay identical, which is why the conditions are spelled out the same way in
 * both: a named, unique, mesh-less parent, and exactly one anonymous mesh child.
 */
function nameAnonymousTransformWrappers(document) {
  const nodes = document.getRoot().listNodes();
  const names = new Map();
  for (const node of nodes) {
    const name = String(node.getName() || '');
    if (!name) continue;
    if (!names.has(name)) names.set(name, []);
    names.get(name).push(node);
  }
  for (const node of nodes) {
    if (String(node.getName() || '') || !node.getMesh()) continue;
    const parent = node.getParentNode ? node.getParentNode() : null;
    const parentName = parent ? String(parent.getName() || '') : '';
    if (!parentName || (names.get(parentName) || []).length !== 1) continue;
    if (parent.getMesh && parent.getMesh()) continue;
    const anonymousMeshSiblings = parent.listChildren()
      .filter((child) => child.getMesh() && !String(child.getName() || ''));
    if (anonymousMeshSiblings.length !== 1 || anonymousMeshSiblings[0] !== node) continue;
    let candidate = `${parentName}__mesh`;
    for (let suffix = 2; names.has(candidate); suffix++) candidate = `${parentName}__mesh_${suffix}`;
    node.setName(candidate);
    names.set(candidate, [node]);
  }
}

function resolveSourceNodes(document, semanticManifest) {
  const scene = document.getRoot().getDefaultScene() || document.getRoot().listScenes()[0];
  if (!scene) throw new Error('Source GLB must contain a scene.');
  nameAnonymousTransformWrappers(document);
  const paths = indexScenePaths(scene);
  const byName = new Map();
  for (const [node, path] of paths.entries()) {
    const name = node.getName();
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push({ node, path });
  }

  const resolveUnique = (name, label) => {
    const matches = byName.get(name) || [];
    if (matches.length === 0) throw new Error(`${label} references missing source node ${name}.`);
    if (matches.length > 1) throw new Error(`${label} references non-unique source node ${name}.`);
    return matches[0];
  };

  const semanticNodes = new Map();
  for (const entry of semanticManifest.semanticNodes) {
    semanticNodes.set(entry.id, resolveUnique(entry.node, `semantic node ${entry.id}`));
  }
  const anchors = new Map();
  for (const entry of semanticManifest.anchors) {
    const resolved = resolveUnique(entry.node, `anchor ${entry.id}`);
    const parent = semanticNodes.get(entry.parentNodeId).node;
    if (!isDescendantOrSelf(resolved.node, parent)) {
      throw new Error(`Anchor ${entry.id} must be attached below semantic parent ${entry.parentNodeId}.`);
    }
    anchors.set(entry.id, resolved);
  }
  return { scene, semanticNodes, anchors };
}

function compileMetadataRecords(semanticManifest, resolved, dynamicMeshCarriers = new Map()) {
  const currentPaths = indexScenePaths(resolved.scene);
  const nodes = semanticManifest.semanticNodes.map((entry) => {
    const source = resolved.semanticNodes.get(entry.id);
    return {
      id: entry.id,
      nodeName: source.node.getName(),
      nodePath: [...currentPaths.get(source.node)],
      role: entry.role,
      parentId: entry.parentId,
      localTransform: matrixArray(source.node.getMatrix()),
      worldTransform: matrixArray(source.node.getWorldMatrix()),
      materialPipelineKey: entry.pipelineKey,
      spatialClusterId: entry.spatialClusterId,
      mergeBoundary: entry.mergeBoundary,
    };
  }).sort(compareId);

  const anchors = semanticManifest.anchors.map((entry) => {
    const source = resolved.anchors.get(entry.id);
    return {
      id: entry.id,
      nodeName: source.node.getName(),
      nodePath: [...currentPaths.get(source.node)],
      kind: entry.kind,
      parentNodeId: entry.parentNodeId,
      localTransform: matrixArray(source.node.getMatrix()),
      worldTransform: matrixArray(source.node.getWorldMatrix()),
    };
  }).sort(compareId);

  const dynamicGroups = semanticManifest.dynamicGroups.map((entry) => ({
    id: entry.id,
    nodeId: entry.nodeId,
    kind: entry.kind,
  })).sort(compareId);

  const materialsByHash = new Map();
  const geometry = [];
  for (const semanticNode of semanticManifest.semanticNodes) {
    const sourceNode = resolved.semanticNodes.get(semanticNode.id).node;
    const carriedMesh = dynamicMeshCarriers.get(sourceNode)?.mesh;
    const meshNode = sourceNode.getMesh() ? sourceNode : sourceNode.listChildren().find((node) => node.getMesh() === carriedMesh);
    const mesh = meshNode?.getMesh();
    if (!mesh) continue;
    const primitives = mesh.listPrimitives();
    for (const [primitiveIndex, primitive] of primitives.entries()) {
      const material = primitive.getMaterial();
      const materialRecord = material ? createMaterialRecord(material) : null;
      if (materialRecord) materialsByHash.set(materialRecord.hash, materialRecord);
      const position = primitive.getAttribute('POSITION');
      const indices = primitive.getIndices();
      geometry.push({
        id: `${semanticNode.id}.primitive.${primitiveIndex}`,
        nodeId: semanticNode.id,
        meshName: mesh.getName() || semanticNode.node,
        primitiveIndex,
        indexed: !!indices,
        vertexCount: position ? position.getCount() : 0,
        indexCount: indices ? indices.getCount() : 0,
        drawMode: primitive.getMode(),
        geometryHash: hashPrimitive(primitive),
        materialHash: materialRecord ? materialRecord.hash : null,
        materialPipelineKey: semanticNode.pipelineKey,
        bounds: primitiveBounds(primitive, meshNode.getWorldMatrix()),
      });
    }
  }
  geometry.sort(compareId);
  const materials = [...materialsByHash.values()].sort(compareId);

  const lods = semanticManifest.lods.map((entry) => ({ ...entry })).sort(compareId);
  const hlods = semanticManifest.hlods.map((entry) => ({ ...entry })).sort(compareId);
  const collisions = semanticManifest.collisions.map((entry) => ({ ...entry })).sort(compareId);
  const geometryByNode = groupBy(geometry, (entry) => entry.nodeId);
  const spatialClusters = [...groupBy(nodes, (entry) => entry.spatialClusterId).entries()]
    .map(([id, clusterNodes]) => ({
      id,
      nodeIds: clusterNodes.map((entry) => entry.id).sort(compareString),
      bounds: unionBounds(clusterNodes.flatMap((entry) => geometryByNode.get(entry.id) || []).map((entry) => entry.bounds)),
    }))
    .sort(compareId);

  return { nodes, anchors, dynamicGroups, geometry, materials, lods, hlods, collisions, spatialClusters };
}

function createMaterialRecord(material) {
  const textureSlots = [
    ['baseColor', 'getBaseColorTexture'],
    ['metallicRoughness', 'getMetallicRoughnessTexture'],
    ['normal', 'getNormalTexture'],
    ['occlusion', 'getOcclusionTexture'],
    ['emissive', 'getEmissiveTexture'],
  ];
  const textures = [];
  const textureDigest = [];
  for (const [slot, getter] of textureSlots) {
    const texture = typeof material[getter] === 'function' ? material[getter]() : null;
    if (!texture) continue;
    const image = typeof texture.getImage === 'function' ? texture.getImage() : null;
    const imageHash = image && ArrayBuffer.isView(image) ? sha256(typedArrayBytes(image)) : null;
    const record = {
      slot,
      name: texture.getName ? texture.getName() : '',
      uri: texture.getURI ? texture.getURI() || null : null,
      colorSpace: slot === 'baseColor' || slot === 'emissive' ? 'srgb' : 'linear',
    };
    textures.push(record);
    textureDigest.push({ ...record, imageHash, mimeType: texture.getMimeType ? texture.getMimeType() || null : null });
  }
  textures.sort((a, b) => compareString(a.slot, b.slot));
  textureDigest.sort((a, b) => compareString(a.slot, b.slot));
  const descriptor = {
    name: material.getName ? material.getName() : '',
    alphaMode: call(material, 'getAlphaMode', 'OPAQUE'),
    alphaCutoff: call(material, 'getAlphaCutoff', 0.5),
    doubleSided: call(material, 'getDoubleSided', false),
    baseColorFactor: call(material, 'getBaseColorFactor', [1, 1, 1, 1]),
    metallicFactor: call(material, 'getMetallicFactor', 1),
    roughnessFactor: call(material, 'getRoughnessFactor', 1),
    emissiveFactor: call(material, 'getEmissiveFactor', [0, 0, 0]),
    normalScale: call(material, 'getNormalScale', 1),
    occlusionStrength: call(material, 'getOcclusionStrength', 1),
    textures: textureDigest,
  };
  const hash = sha256(Buffer.from(stableJsonStringify(descriptor)));
  const pipelineKey = `${String(descriptor.alphaMode).toLowerCase()}:${descriptor.doubleSided ? 'double' : 'front'}`;
  return {
    id: `material:${hash.slice(0, 24)}`,
    name: descriptor.name,
    hash,
    pipelineKey,
    textures,
  };
}

function hashPrimitive(primitive) {
  const hash = createHash('sha256');
  hash.update(`mode:${primitive.getMode()}\n`);
  const semantics = primitive.listSemantics();
  const attributes = primitive.listAttributes();
  const pairs = semantics.map((semantic, index) => [semantic, attributes[index]])
    .sort((a, b) => compareString(a[0], b[0]));
  for (const [semantic, accessor] of pairs) hashAccessor(hash, semantic, accessor);
  const indices = primitive.getIndices();
  if (indices) hashAccessor(hash, 'INDICES', indices);
  for (const [targetIndex, target] of primitive.listTargets().entries()) {
    const targetPairs = target.listSemantics().map((semantic, index) => [semantic, target.listAttributes()[index]])
      .sort((a, b) => compareString(a[0], b[0]));
    for (const [semantic, accessor] of targetPairs) hashAccessor(hash, `TARGET_${targetIndex}_${semantic}`, accessor);
  }
  return hash.digest('hex');
}

function hashAccessor(hash, semantic, accessor) {
  hash.update(`${semantic}:${accessor.getType()}:${accessor.getComponentType()}:${accessor.getNormalized() ? 1 : 0}:${accessor.getCount()}\n`);
  const array = accessor.getArray();
  if (array) hash.update(typedArrayBytes(array));
}

function primitiveBounds(primitive, worldMatrix) {
  const position = primitive.getAttribute('POSITION');
  if (!position || position.getCount() === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const value = [0, 0, 0];
  for (let index = 0; index < position.getCount(); index++) {
    position.getElement(index, value);
    const point = transformPoint(value, worldMatrix);
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], point[axis]);
      max[axis] = Math.max(max[axis], point[axis]);
    }
  }
  return { min: min.map(normalizeNumber), max: max.map(normalizeNumber) };
}

function unionBounds(boundsList) {
  if (boundsList.length === 0) return null;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const bounds of boundsList) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], bounds.min[axis]);
      max[axis] = Math.max(max[axis], bounds.max[axis]);
    }
  }
  return { min: min.map(normalizeNumber), max: max.map(normalizeNumber) };
}

function indexScenePaths(scene) {
  const paths = new Map();
  const visit = (node, path) => {
    paths.set(node, path);
    for (const [index, child] of node.listChildren().entries()) visit(child, [...path, index]);
  };
  for (const [index, child] of scene.listChildren().entries()) visit(child, [index]);
  return paths;
}

function isDescendantOrSelf(node, ancestor) {
  let current = node;
  while (current) {
    if (current === ancestor) return true;
    current = current.getParentNode ? current.getParentNode() : null;
  }
  return false;
}

function transformPoint(point, matrix) {
  const [x, y, z] = point;
  const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
  const inverseW = w && w !== 1 ? 1 / w : 1;
  return [
    (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) * inverseW,
    (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) * inverseW,
    (matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]) * inverseW,
  ];
}

function matrixArray(matrix) {
  return Array.from(matrix, normalizeNumber);
}

function normalizeNumber(value) {
  return Object.is(value, -0) ? 0 : value;
}

function typedArrayBytes(array) {
  return Buffer.from(array.buffer, array.byteOffset, array.byteLength);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function normalizeUri(value) {
  return String(value).replace(/\\/g, '/');
}

function resolveRequiredPath(value, name) {
  if (typeof value !== 'string' || !value) throw new Error(`compileRenderPackage requires ${name}.`);
  return resolve(value);
}

function compareId(a, b) {
  return compareString(a.id, b.id);
}

function compareString(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function groupBy(values, keyOf) {
  const groups = new Map();
  for (const value of values) {
    const key = keyOf(value);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(value);
  }
  return groups;
}

function call(target, method, fallback) {
  return target && typeof target[method] === 'function' ? target[method]() : fallback;
}
