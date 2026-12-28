import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsClearcoat, KHRMeshPrimitiveRestart } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import {
  RENDER_PACKAGE_SCHEMA,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY,
  RENDER_PACKAGE_SOURCE_SCHEMA,
  renderPackageContentIdentity,
  renderPackageRuntimeIdentity,
  validateRenderPackage,
} from '../src/contracts/renderPackage.js';
import {
  compileRenderPackage,
  omitRedundantStaticTriangles,
  normalizeSemanticManifest,
} from '../scripts/lib/renderPackageCompiler.mjs';

test('rigid face cleanup respects winding, vertex seams and blended layers', () => {
  const doc = new Document(), mesh = doc.createMesh(), buffer = doc.createBuffer();
  const build = alpha => {
    const p = doc.createPrimitive().setMaterial(doc.createMaterial().setAlphaMode(alpha));
    mesh.addPrimitive(p);
    const position = doc.createAccessor().setType('VEC3').setBuffer(buffer)
      .setArray(new Float32Array([0,0,0, 1,0,0, 0,1,0, 0,1,0]));
    const uv = doc.createAccessor().setType('VEC2').setBuffer(buffer)
      .setArray(new Float32Array([0,0, 1,0, 0,1, 1,1]));
    p.setAttribute('POSITION', position).setAttribute('TEXCOORD_0', uv);
    return p.setIndices(doc.createAccessor().setType('SCALAR').setBuffer(buffer)
      .setArray(new Uint16Array([0,1,2, 1,2,0, 2,0,1, 0,2,1, 0,1,3, 0,0,1])));
  };
  const solid = build('OPAQUE'), glass = build('BLEND'), fence = build('MASK');
  for (let round = 0; round < 2; round++) {
    omitRedundantStaticTriangles(doc);
    assert.deepEqual([...solid.getIndices().getArray()], [0,1,2, 0,2,1, 0,1,3]);
    for (const p of [glass, fence]) assert.equal(p.getIndices().getCount(), 15);
  }
});
import {
  compareRenderPackageDirectories,
  compareRenderPackageToSource,
} from '../scripts/check-render-package-equivalence.mjs';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';

const HASH = '0'.repeat(64);
const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const COMPILE_SCRIPT = fileURLToPath(new URL('../scripts/compile-render-packages.mjs', import.meta.url));

async function readCompiledGlb(path) {
  await MeshoptDecoder.ready;
  return new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(path);
}

function minimalPackage() {
  return {
    schema: RENDER_PACKAGE_SCHEMA,
    assetId: 'fixture.ship',
    kind: 'ship',
    compiler: { name: 'spaceface-render-package-compiler', version: '1.0.0' },
    contentHash: HASH,
    render: { uri: 'render.glb', sha256: HASH, bytes: 20 },
    provenance: {
      sourceGlb: { uri: 'fixture.glb', sha256: HASH, bytes: 20 },
      sourceManifest: null,
      semantics: { sha256: HASH },
    },
    nodes: [{
      id: 'fixture.body',
      nodeName: 'Hull',
      nodePath: [0],
      role: 'immutable',
      parentId: null,
      localTransform: [...IDENTITY],
      worldTransform: [...IDENTITY],
      materialPipelineKey: 'opaque:front',
      spatialClusterId: 'body',
      mergeBoundary: 'body',
    }],
    anchors: [],
    dynamicGroups: [],
    geometry: [],
    materials: [],
    lods: [],
    hlods: [],
    collisions: [],
    spatialClusters: [{ id: 'body', nodeIds: ['fixture.body'], bounds: null }],
  };
}

function semanticManifest({ reverse = false, unsafeMerge = false } = {}) {
  const semanticNodes = [
    {
      id: 'fixture.body',
      node: 'Hull',
      role: 'immutable',
      mergeBoundary: 'body',
      pipelineKey: 'opaque:front',
      transparency: 'opaque',
      cullingGroup: 'body',
      spatialClusterId: 'body',
    },
    {
      id: 'fixture.turret',
      node: 'Turret',
      role: 'dynamic',
      mergeBoundary: 'turret',
      pipelineKey: 'opaque:front',
      transparency: 'opaque',
      cullingGroup: 'turret',
      independentlyCulled: true,
      spatialClusterId: 'body',
    },
    {
      id: 'fixture.wing',
      node: 'Wing',
      role: 'immutable',
      mergeBoundary: 'body',
      pipelineKey: 'opaque:front',
      transparency: 'opaque',
      cullingGroup: 'body',
      spatialClusterId: 'body',
    },
  ];
  const anchors = [{
    id: 'fixture.trail.left',
    node: 'FX_Trail_Left',
    kind: 'trail',
    parentNodeId: 'fixture.body',
  }];
  const dynamicGroups = [{
    id: 'fixture.turret.group',
    nodeId: 'fixture.turret',
    kind: 'moving-part',
  }];
  return {
    schema: RENDER_PACKAGE_SOURCE_SCHEMA,
    assetId: 'fixture.ship',
    kind: 'ship',
    semanticNodes: reverse ? semanticNodes.toReversed() : semanticNodes,
    anchors: reverse ? anchors.toReversed() : anchors,
    dynamicGroups: reverse ? dynamicGroups.toReversed() : dynamicGroups,
    mergeGroups: [{
      id: 'fixture.merge.body',
      nodeIds: unsafeMerge
        ? ['fixture.body', 'fixture.turret']
        : ['fixture.body', 'fixture.wing'],
    }],
    lods: [],
    hlods: [],
    collisions: [],
  };
}

function createTrianglePrimitive(document, buffer, options = {}) {
  const prefix = options.prefix || 'fixture';
  const positions = document.createAccessor(`${prefix}-positions`)
    .setType('VEC3')
    .setArray(new Float32Array(options.positions || [
      0, 0, 0,
      1, 0, 0,
      0, 1, 0,
    ]))
    .setBuffer(buffer);
  if (options.positionExtras) positions.setExtras(options.positionExtras);
  const normals = document.createAccessor(`${prefix}-normals`)
    .setType('VEC3')
    .setArray(options.normalizedNormal
      ? new Int8Array([0, 0, 127, 0, 0, 127, 0, 0, 127])
      : new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]))
    .setNormalized(options.normalizedNormal === true)
    .setBuffer(buffer);
  const indices = document.createAccessor(`${prefix}-indices`)
    .setType('SCALAR')
    .setArray(new Uint16Array([0, 1, 2]))
    .setBuffer(buffer);
  const material = document.createMaterial(options.materialName || `${prefix}-material`)
    .setBaseColorFactor(options.color || [0.2, 0.4, 0.7, 1]);
  const primitive = document.createPrimitive()
    .setAttribute('POSITION', positions)
    .setAttribute('NORMAL', normals)
    .setIndices(indices)
    .setMaterial(material)
    .setMode(options.primitiveMode ?? 4);

  if (options.tangent) {
    primitive.setAttribute('TANGENT', document.createAccessor(`${prefix}-tangents`)
      .setType('VEC4')
      .setArray(options.normalizedTangent
        ? new Int8Array([
            127, 0, 0, 127,
            127, 0, 0, 127,
            127, 0, 0, 127,
          ])
        : new Float32Array([
            1, 0, 0, 1,
            1, 0, 0, 1,
            1, 0, 0, 1,
          ]))
      .setNormalized(options.normalizedTangent === true)
      .setBuffer(buffer));
  }
  if (options.morphTarget) {
    const target = document.createPrimitiveTarget(options.targetName || 'Pulse')
      .setAttribute('POSITION', document.createAccessor(`${prefix}-morph-positions`)
        .setType('VEC3')
        .setArray(new Float32Array([
          0.1, 0, 0,
          0.1, 0, 0,
          0.1, 0, 0,
        ]))
        .setBuffer(buffer));
    primitive.addTarget(target);
  }
  return primitive;
}

function singleNodeManifest({ node = 'Hull', anchors = [] } = {}) {
  return {
    schema: RENDER_PACKAGE_SOURCE_SCHEMA,
    assetId: 'fixture.ship',
    kind: 'ship',
    semanticNodes: [{
      id: 'fixture.body',
      node,
      role: 'immutable',
      parentId: null,
      mergeBoundary: 'body',
      pipelineKey: 'opaque:front',
      transparency: 'opaque',
      cullingGroup: 'body',
      independentlyCulled: false,
      spatialClusterId: 'body',
    }],
    anchors,
    dynamicGroups: [],
    mergeGroups: [],
    lods: [],
    hlods: [],
    collisions: [],
  };
}

async function createTinyIndexedFixture(path, { primitiveMode = 4 } = {}) {
  const document = new Document();
  const buffer = document.createBuffer('fixture-buffer');
  const positions = document.createAccessor('fixture-positions')
    .setType('VEC3')
    .setArray(new Float32Array([
      0, 0, 0,
      1, 0, 0,
      0, 1, 0,
    ]))
    .setBuffer(buffer);
  const normals = document.createAccessor('fixture-normals')
    .setType('VEC3')
    .setArray(new Float32Array([
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
    ]))
    .setBuffer(buffer);
  const indices = document.createAccessor('fixture-indices')
    .setType('SCALAR')
    .setArray(new Uint16Array([0, 1, 2]))
    .setBuffer(buffer);
  const material = document.createMaterial('HullMaterial')
    .setBaseColorFactor([0.2, 0.4, 0.7, 1])
    .setMetallicFactor(0.6)
    .setRoughnessFactor(0.35);
  const primitive = document.createPrimitive()
    .setAttribute('POSITION', positions)
    .setAttribute('NORMAL', normals)
    .setIndices(indices)
    .setMaterial(material)
    .setMode(primitiveMode);
  const mesh = document.createMesh('FixtureMesh').addPrimitive(primitive);

  const hull = document.createNode('Hull').setMesh(mesh).setTranslation([2, 0, 0]);
  const trailAnchor = document.createNode('FX_Trail_Left').setTranslation([-0.5, 0, -1]);
  hull.addChild(trailAnchor);
  const wing = document.createNode('Wing').setMesh(mesh).setTranslation([4, 0, 0]);
  const turret = document.createNode('Turret').setMesh(mesh).setTranslation([0, 0.25, 0]);
  document.createScene('FixtureScene').addChild(hull).addChild(wing).addChild(turret);

  await new NodeIO().write(path, document);
}

async function createUnsupportedBakeFixture(path, options = {}) {
  const document = new Document();
  const buffer = document.createBuffer('fixture-buffer');
  const primitive = createTrianglePrimitive(document, buffer, {
    prefix: 'unsupported',
    normalizedNormal: options.normalizedNormal,
    tangent: options.tangent,
    normalizedTangent: options.normalizedTangent,
    morphTarget: options.morphTarget,
    positionExtras: options.positionExtras,
  });
  const mesh = document.createMesh('UnsupportedMesh').addPrimitive(primitive);
  const hull = document.createNode('Hull').setMesh(mesh);
  if (options.negativeScale) hull.setScale([-1, 1, 1]);
  else hull.setTranslation([2, 0, 0]);
  if (options.reservedExtras) {
    hull.setExtras({ spacefaceRenderPackageSemantic: { forged: true } });
  }
  const scene = document.createScene('FixtureScene').addChild(hull);

  if (options.primitiveRestart) {
    document.createExtension(KHRMeshPrimitiveRestart).setRequired(true);
  }

  if (options.skinJoint) {
    const inverseBind = document.createAccessor('inverse-bind')
      .setType('MAT4')
      .setArray(new Float32Array(IDENTITY))
      .setBuffer(buffer);
    const skin = document.createSkin('FixtureSkin')
      .addJoint(hull)
      .setSkeleton(hull)
      .setInverseBindMatrices(inverseBind);
    scene.addChild(document.createNode('Skinned').setMesh(mesh).setSkin(skin));
  }

  const io = new NodeIO();
  if (options.primitiveRestart) io.registerExtensions([KHRMeshPrimitiveRestart]);
  await io.write(path, document);
}

async function createCarrierFixture(path) {
  const document = new Document();
  const buffer = document.createBuffer('fixture-buffer');
  const mesh = document.createMesh('CarrierMesh')
    .addPrimitive(createTrianglePrimitive(document, buffer, { prefix: 'carrier' }));
  const hull = document.createNode('Hull').setMesh(mesh).setScale([2, 1, 1]);
  const anchor = document.createNode('FX_Trail_Left')
    .setTranslation([0.25, 0.5, -1])
    .setRotation([0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)]);
  const turret = document.createNode('Turret')
    .setMesh(mesh)
    .setTranslation([0.5, 0.25, 0])
    .setRotation([0, 0, Math.sin(Math.PI / 12), Math.cos(Math.PI / 12)]);
  hull.addChild(anchor).addChild(turret);
  document.createScene('FixtureScene').addChild(hull);
  await new NodeIO().write(path, document);
}

function carrierManifest() {
  const manifest = singleNodeManifest();
  manifest.semanticNodes.push({
    id: 'fixture.turret',
    node: 'Turret',
    role: 'dynamic',
    parentId: 'fixture.body',
    mergeBoundary: 'turret',
    pipelineKey: 'opaque:front',
    transparency: 'opaque',
    cullingGroup: 'turret',
    independentlyCulled: true,
    spatialClusterId: 'body',
  });
  manifest.anchors.push({
    id: 'fixture.trail.left',
    node: 'FX_Trail_Left',
    kind: 'trail',
    parentNodeId: 'fixture.body',
  });
  manifest.dynamicGroups.push({
    id: 'fixture.turret.group',
    nodeId: 'fixture.turret',
    kind: 'moving-part',
  });
  return manifest;
}

async function createMorphIdentityFixture(path) {
  const document = new Document();
  const buffer = document.createBuffer('fixture-buffer');
  const primitive = createTrianglePrimitive(document, buffer, {
    prefix: 'morph',
    morphTarget: true,
    targetName: 'Pulse',
  });
  const mesh = document.createMesh('MorphMesh')
    .setExtras({ targetNames: ['Pulse'] })
    .addPrimitive(primitive);
  document.createScene('FixtureScene').addChild(document.createNode('Hull').setMesh(mesh));
  await new NodeIO().write(path, document);
}

async function createMultiPrimitiveSlashFixture(path) {
  const document = new Document();
  const buffer = document.createBuffer('fixture-buffer');
  const mesh = document.createMesh('SlashMesh')
    .addPrimitive(createTrianglePrimitive(document, buffer, {
      prefix: 'slash-a',
      materialName: 'SlashMaterialA',
    }))
    .addPrimitive(createTrianglePrimitive(document, buffer, {
      prefix: 'slash-b',
      materialName: 'SlashMaterialB',
      positions: [0, 0, 1, 1, 0, 1, 0, 1, 1],
      color: [0.7, 0.3, 0.2, 1],
    }));
  const hull = document.createNode('Hull/Primary').setMesh(mesh).setTranslation([1, 0, 0]);
  hull.addChild(document.createNode('FX/Trail_Left').setTranslation([-0.5, 0, -1]));
  document.createScene('FixtureScene').addChild(hull);
  await new NodeIO().write(path, document);
}

function slashManifest() {
  const manifest = singleNodeManifest({ node: 'Hull/Primary' });
  manifest.anchors.push({
    id: 'fixture.trail.left',
    node: 'FX/Trail_Left',
    kind: 'trail',
    parentNodeId: 'fixture.body',
  });
  return manifest;
}

async function createMergeMorphFixture(path, { animateWeights = false, nodeWeights = false } = {}) {
  const document = new Document();
  const buffer = document.createBuffer('fixture-buffer');
  const meshA = document.createMesh('MeshA')
    .addPrimitive(createTrianglePrimitive(document, buffer, { prefix: 'merge-a' }));
  const meshB = document.createMesh('MeshB')
    .addPrimitive(createTrianglePrimitive(document, buffer, {
      prefix: 'merge-b',
      morphTarget: true,
    }));
  const nodeA = document.createNode('A').setMesh(meshA);
  const nodeB = document.createNode('B').setMesh(meshB);
  if (nodeWeights) nodeB.setWeights([0.25]);
  document.createScene('FixtureScene').addChild(nodeA).addChild(nodeB);

  if (animateWeights) {
    const input = document.createAccessor('weight-times')
      .setType('SCALAR')
      .setArray(new Float32Array([0, 1]))
      .setBuffer(buffer);
    const output = document.createAccessor('weight-values')
      .setType('SCALAR')
      .setArray(new Float32Array([0, 1]))
      .setBuffer(buffer);
    const sampler = document.createAnimationSampler('weight-sampler')
      .setInput(input)
      .setOutput(output)
      .setInterpolation('LINEAR');
    const channel = document.createAnimationChannel('weight-channel')
      .setTargetNode(nodeB)
      .setTargetPath('weights')
      .setSampler(sampler);
    document.createAnimation('WeightAnimation').addSampler(sampler).addChannel(channel);
  }
  await new NodeIO().write(path, document);
}

function mergeMorphManifest() {
  const node = (id, name) => ({
    id,
    node: name,
    role: 'immutable',
    parentId: null,
    mergeBoundary: 'body',
    pipelineKey: 'opaque:front',
    transparency: 'opaque',
    cullingGroup: 'body',
    independentlyCulled: false,
    spatialClusterId: 'body',
  });
  return {
    schema: RENDER_PACKAGE_SOURCE_SCHEMA,
    assetId: 'fixture.ship',
    kind: 'ship',
    semanticNodes: [node('fixture.a', 'A'), node('fixture.b', 'B')],
    anchors: [],
    dynamicGroups: [],
    mergeGroups: [{ id: 'fixture.merge', nodeIds: ['fixture.a', 'fixture.b'] }],
    lods: [],
    hlods: [],
    collisions: [],
  };
}

async function parseGlb(path) {
  const bytes = await readFile(path);
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  await MeshoptDecoder.ready;
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(arrayBuffer, '');
}

function findRawNode(root, rawName) {
  let match = null;
  root.traverse((object) => {
    if (!match && (object.userData?.name === rawName || object.name === rawName)) match = object;
  });
  return match;
}

function assertMatrixClose(actual, expected, message) {
  assert.equal(actual.length, expected.length, message);
  for (let index = 0; index < actual.length; index++) {
    assert.ok(
      Math.abs(actual[index] - expected[index]) <= 1e-5,
      `${message}: matrix[${index}] ${actual[index]} != ${expected[index]}`,
    );
  }
}

function meshNodeFor(node) {
  if (node.getMesh()) return node;
  const matches = node.listChildren().filter((child) => child.getMesh());
  assert.equal(matches.length, 1, 'semantic node has one decoded mesh child');
  return matches[0];
}

function positionAxisRange(node, axis) {
  const position = node.getMesh().listPrimitives()[0].getAttribute('POSITION');
  const matrix = node.getWorldMatrix();
  const values = [];
  const point = [0, 0, 0];
  for (let index = 0; index < position.getCount(); index++) {
    position.getElement(index, point);
    values.push(matrix[axis] * point[0] + matrix[4 + axis] * point[1] + matrix[8 + axis] * point[2] + matrix[12 + axis]);
  }
  return [Math.min(...values), Math.max(...values)];
}

async function withFixture(run, fixtureOptions = {}) {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-'));
  try {
    const sourcePath = join(root, 'fixture.glb');
    await createTinyIndexedFixture(sourcePath, fixtureOptions);
    await run({ root, sourcePath });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function createFlightStaticPlaceFixture(path, { dynamic = false } = {}) {
  const document = new Document();
  const buffer = document.createBuffer('place-buffer');
  const primitive = (prefix, material) => createTrianglePrimitive(document, buffer, { prefix, materialName: `${prefix}-material` })
    .setMaterial(material);
  const hull = document.createMaterial('Material_Hull').setBaseColorFactor([0.35, 0.38, 0.42, 1]);
  const glass = document.createMaterial('Material_Glass').setBaseColorFactor([0.2, 0.5, 0.6, 0.6]).setAlphaMode('BLEND');
  const metal = document.createMaterial('Material_Metal').setBaseColorFactor([0.5, 0.48, 0.44, 1]);
  const meshNode = (name, material, translation) => document.createNode(name)
    .setMesh(document.createMesh(`${name}-mesh`).addPrimitive(primitive(name, material)))
    .setTranslation(translation);

  const root = document.createNode('place_root').setTranslation([1, 0, 0]);
  const armor = meshNode('LOD0_Armor', hull, [2, 0, 0]);
  const hullSkin = meshNode('LOD0_Hull', hull, [4, 0, 0]);
  const canopy = meshNode('LOD0_CANOPY', glass, [0, 0, 1]);
  const pivot = document.createNode('MOTION_FLAP').setTranslation([3, 1, 0]);
  const panel = meshNode('LOD0_MOTION_FLAP_Panel', metal, [0.5, 0, 0]);
  const socket = document.createNode('SOCKET_Dock')
    .setTranslation([1, 2, 3])
    .setExtras({ socket: true, spaceface: { socket: true, role: 'dock', forward: [0, 0, 1] } });
  pivot.addChild(panel);
  root.addChild(armor).addChild(hullSkin).addChild(canopy).addChild(pivot).addChild(socket);
  let navPort = null;
  if (dynamic) {
    navPort = meshNode('LOD0_HOOK_NAV_PORT', metal, [7, 0, 0]);
    root.addChild(navPort);
  }
  document.createScene('FixtureScene').addChild(root);
  await new NodeIO().write(path, document);
}

function flightStaticPlaceManifest({ dynamic = false } = {}) {
  const clusterId = 'fixture.place.body';
  const node = (id, name, options = {}) => ({
    id,
    node: name,
    role: options.role || 'immutable',
    parentId: options.parentId ?? null,
    mergeBoundary: options.mergeBoundary || name,
    pipelineKey: options.pipelineKey || 'root',
    transparency: options.transparency || 'opaque',
    cullingGroup: 'asset',
    independentlyCulled: false,
    spatialClusterId: clusterId,
  });
  const lane = 'flight-static:opaque:lod0';
  const semanticNodes = [
    node('fixture.place.root', 'place_root'),
    node('fixture.place.armor', 'LOD0_Armor', {
      parentId: 'fixture.place.root', mergeBoundary: lane, pipelineKey: lane,
    }),
    node('fixture.place.hull', 'LOD0_Hull', {
      parentId: 'fixture.place.root', mergeBoundary: lane, pipelineKey: lane,
    }),
    node('fixture.place.canopy', 'LOD0_CANOPY', {
      parentId: 'fixture.place.root',
      mergeBoundary: 'flight-static:blend:lod0',
      pipelineKey: 'flight-static:blend:lod0',
      transparency: 'blend',
    }),
    node('fixture.place.pivot', 'MOTION_FLAP', { parentId: 'fixture.place.root' }),
    node('fixture.place.panel', 'LOD0_MOTION_FLAP_Panel', {
      parentId: 'fixture.place.pivot', mergeBoundary: lane, pipelineKey: lane,
    }),
    node('fixture.place.socket', 'SOCKET_Dock', { parentId: 'fixture.place.root' }),
  ];
  const dynamicGroups = [];
  if (dynamic) {
    semanticNodes.push(node('fixture.place.nav', 'LOD0_HOOK_NAV_PORT', {
      role: 'dynamic', parentId: 'fixture.place.root', mergeBoundary: 'nav', pipelineKey: 'opaque',
    }));
    dynamicGroups.push({ id: 'fixture.place.nav.dynamic', nodeId: 'fixture.place.nav', kind: 'dynamic-surface' });
  }
  return {
    schema: RENDER_PACKAGE_SOURCE_SCHEMA,
    assetId: 'fixture.place',
    kind: 'place',
    semanticNodes,
    anchors: [{
      id: 'fixture.place.anchor.dock',
      node: 'SOCKET_Dock',
      kind: 'socket',
      parentNodeId: 'fixture.place.root',
    }],
    dynamicGroups,
    mergeGroups: [{ id: 'fixture.place.lane.1', nodeIds: ['fixture.place.armor', 'fixture.place.hull'] }],
    lods: [],
    hlods: [],
    collisions: [],
  };
}

test('compiler bakes a flat flight-static place lane and keeps driven pivots, sockets and canopy separate', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-flight-static-'));
  try {
    const sourcePath = join(root, 'place.glb');
    const outputDir = join(root, 'output');
    await createFlightStaticPlaceFixture(sourcePath);
    const build = await compileRenderPackage({
      assetId: 'fixture.place',
      sourceGlbPath: sourcePath,
      semanticManifest: flightStaticPlaceManifest(),
      outputDir,
    });
    const { package: metadata } = build;
    assert.equal(metadata.kind, 'place');
    assert.deepEqual(metadata.dynamicGroups, []);
    assert.equal(metadata.anchors[0].id, 'fixture.place.anchor.dock');
    assert.deepEqual(metadata.anchors[0].localTransform.slice(12, 15), [1, 2, 3]);
    assert.deepEqual(metadata.anchors[0].worldTransform.slice(12, 15), [2, 2, 3]);

    const armorGeometry = metadata.geometry.filter((entry) => entry.nodeId === 'fixture.place.armor');
    assert.equal(armorGeometry.length, 1);
    assert.equal(armorGeometry[0].vertexCount, 6, 'the shared-material static lane joins both triangles');
    assert.ok(Math.abs(armorGeometry[0].bounds.min[0] - 3) < 0.01
      && Math.abs(armorGeometry[0].bounds.max[0] - 6) < 0.01,
      'transformed static lane bounds retain the authored offsets and root transform');
    assert.equal(metadata.geometry.some((entry) => entry.nodeId === 'fixture.place.hull'), false,
      'the merged sibling geometry lives on the carrier node only');

    const panelGeometry = metadata.geometry.find((entry) => entry.nodeId === 'fixture.place.panel');
    assert.ok(panelGeometry, 'the moving part keeps its own geometry record');
    const panelMin = panelGeometry.bounds.min;
    const panelMax = panelGeometry.bounds.max;
    assert.ok(Math.abs(panelMin[0] - 4.5) < 0.02 && Math.abs(panelMin[1] - 1) < 0.02
      && Math.abs(panelMin[2]) < 0.02, `moving part min bounds ${panelMin}`);
    assert.ok(Math.abs(panelMax[0] - 5.5) < 0.02 && Math.abs(panelMax[1] - 2) < 0.02
      && Math.abs(panelMax[2]) < 0.02, `moving part max bounds ${panelMax}`);
    const pivotRecord = metadata.nodes.find((entry) => entry.id === 'fixture.place.pivot');
    assert.deepEqual(pivotRecord.localTransform.slice(12, 15), [3, 1, 0]);
    assert.deepEqual(pivotRecord.worldTransform.slice(12, 15), [4, 1, 0]);

    const parsed = await parseGlb(join(outputDir, 'render.glb'));
    const armor = findRawNode(parsed.scene, 'LOD0_Armor');
    const hull = findRawNode(parsed.scene, 'LOD0_Hull');
    const canopy = findRawNode(parsed.scene, 'LOD0_CANOPY');
    const pivot = findRawNode(parsed.scene, 'MOTION_FLAP');
    const panel = findRawNode(parsed.scene, 'LOD0_MOTION_FLAP_Panel');
    const socket = findRawNode(parsed.scene, 'SOCKET_Dock');
    assert.ok(armor?.isMesh && canopy?.isMesh && pivot && panel?.isMesh && socket);
    assert.ok(hull && hull.isMesh !== true,
      'merged sibling keeps its empty contract carrier, not the shared mesh');
    assert.equal(panel.parent, pivot, 'the moving child remains parented to its MOTION_* pivot');
    assert.deepEqual(
      socket.userData[RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY].recordIds,
      ['fixture.place.anchor.dock', 'fixture.place.socket'],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('compiler keeps an ineligible dynamic place geometry and dynamic group off the static merge', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-dynamic-place-'));
  try {
    const sourcePath = join(root, 'place.glb');
    const outputDir = join(root, 'output');
    await createFlightStaticPlaceFixture(sourcePath, { dynamic: true });
    const build = await compileRenderPackage({
      assetId: 'fixture.place',
      sourceGlbPath: sourcePath,
      semanticManifest: flightStaticPlaceManifest({ dynamic: true }),
      outputDir,
    });
    const { package: metadata } = build;
    assert.deepEqual(metadata.dynamicGroups, [{
      id: 'fixture.place.nav.dynamic', nodeId: 'fixture.place.nav', kind: 'dynamic-surface',
    }]);
    const nav = metadata.nodes.find((entry) => entry.id === 'fixture.place.nav');
    assert.equal(nav.role, 'dynamic');
    const navGeometry = metadata.geometry.find((entry) => entry.nodeId === 'fixture.place.nav');
    assert.ok(navGeometry, 'the dynamic owner keeps its own geometry record');
    assert.equal(navGeometry.vertexCount, 3);
    assert.ok(Math.abs(navGeometry.bounds.min[0] - 8) < 0.01
      && Math.abs(navGeometry.bounds.max[0] - 9) < 0.01);
    const armor = metadata.geometry.find((entry) => entry.nodeId === 'fixture.place.armor');
    assert.equal(armor.vertexCount, 6, 'the static lane still joins independently of the dynamic node');

    const parsed = await parseGlb(join(outputDir, 'render.glb'));
    const navNode = findRawNode(parsed.scene, 'LOD0_HOOK_NAV_PORT');
    let navMesh = navNode?.isMesh === true ? navNode : null;
    if (!navMesh) navNode?.traverse((object) => { if (object.isMesh === true) navMesh = object; });
    assert.ok(navNode && navMesh, 'the dynamic geometry survives compilation as its own mesh');
    assert.equal(findRawNode(parsed.scene, 'LOD0_Armor')?.isMesh, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('render-package schema rejects unknown fields, duplicate IDs, and broken semantic references', () => {
  const valid = minimalPackage();
  assert.deepEqual(validateRenderPackage(valid), {
    schema: 'spaceface.renderPackageValidationResult.v1',
    ok: true,
    issues: [],
  });

  const invalid = structuredClone(valid);
  invalid.undeclared = true;
  invalid.nodes.push({ ...structuredClone(invalid.nodes[0]) });
  invalid.anchors.push({
    id: 'fixture.anchor',
    nodeName: 'Missing',
    nodePath: [9],
    kind: 'trail',
    parentNodeId: 'fixture.missing',
    localTransform: [...IDENTITY],
    worldTransform: [...IDENTITY],
  });
  invalid.contentHash = 'not-a-sha256';

  const result = validateRenderPackage(invalid);
  assert.equal(result.ok, false);
  assert.deepEqual(
    new Set(result.issues.map((issue) => issue.rule)),
    new Set(['unknown-key', 'duplicate-id', 'reference', 'sha256']),
  );

  const unsupported = minimalPackage();
  unsupported.schema = 'spaceface.renderPackage.v2';
  assert.deepEqual(
    new Set(validateRenderPackage(unsupported).issues.map((issue) => issue.rule)),
    new Set(['schema']),
  );
});

test('optional shared KTX2 resource descriptors are strict and legacy package identity stays unchanged', () => {
  const legacy = minimalPackage();
  assert.deepEqual(renderPackageContentIdentity(legacy).render, {
    sha256: legacy.render.sha256,
    bytes: legacy.render.bytes,
  });

  const valid = minimalPackage();
  valid.render.resources = [{ uri: `../_shared/images/${'a'.repeat(64)}.ktx2`, mimeType: 'image/ktx2', sha256: 'a'.repeat(64), bytes: 12 }];
  assert.equal(validateRenderPackage(valid).ok, true);
  assert.notDeepEqual(renderPackageContentIdentity(valid).render, renderPackageContentIdentity(legacy).render);
  legacy.runtime = { schema: 'spaceface.renderPackageRuntime.v1' };
  valid.runtime = structuredClone(legacy.runtime);
  assert.notDeepEqual(renderPackageRuntimeIdentity(valid).render, renderPackageRuntimeIdentity(legacy).render);
  const invalid = structuredClone(valid);
  invalid.render.resources[0].uri = '../../outside/image.ktx2';
  assert.ok(validateRenderPackage(invalid).issues.some((issue) => issue.rule === 'resource-uri'));
  const stale = structuredClone(valid);
  stale.render.resources[0].uri = `../_shared/images/${'b'.repeat(64)}.ktx2`;
  assert.ok(validateRenderPackage(stale).issues.some((issue) => issue.rule === 'resource-hash'));
});

test('semantic IDs, anchors, and dynamic groups are canonical across source declaration order', async () => {
  await withFixture(async ({ root, sourcePath }) => {
    const buildA = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      sourceUri: 'fixture.glb',
      semanticManifest: semanticManifest(),
      outputDir: join(root, 'build-a'),
    });
    const buildB = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      sourceUri: 'fixture.glb',
      semanticManifest: semanticManifest({ reverse: true }),
      outputDir: join(root, 'build-b'),
    });

    assert.deepEqual(
      buildA.package.nodes.map((entry) => entry.id),
      ['fixture.body', 'fixture.turret', 'fixture.wing'],
    );
    assert.deepEqual(buildA.package.anchors.map((entry) => entry.id), ['fixture.trail.left']);
    assert.deepEqual(buildA.package.dynamicGroups.map((entry) => entry.id), ['fixture.turret.group']);
    assert.deepEqual(buildA.package, buildB.package);
    assert.deepEqual(
      normalizeSemanticManifest(semanticManifest()),
      normalizeSemanticManifest(semanticManifest({ reverse: true })),
    );
  });
});

test('compiler removes orphan textures while retaining regular, extension, and extras-owned images', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-unused-textures-'));
  try {
    const sourcePath = join(root, 'source.glb');
    await createTinyIndexedFixture(sourcePath);
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const document = await io.read(sourcePath);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64');
    const texture = (name) => document.createTexture(name).setMimeType('image/png').setImage(png);
    const base = texture('used-base');
    const coat = texture('used-clearcoat');
    texture('unused-lod-atlas');
    texture('extras-owned').setExtras({ owner: 'custom-contract' });
    const material = document.getRoot().listMaterials()[0];
    material.setBaseColorTexture(base);
    const extension = document.createExtension(KHRMaterialsClearcoat);
    material.setExtension('KHR_materials_clearcoat', extension.createClearcoat().setClearcoatTexture(coat));
    await io.write(sourcePath, document);

    const outputDir = join(root, 'output');
    await compileRenderPackage({
      assetId: 'fixture.ship', sourceGlbPath: sourcePath,
      semanticManifest: semanticManifest(), outputDir,
    });
    const compiled = await readCompiledGlb(join(outputDir, 'render.glb'));
    const textures = compiled.getRoot().listTextures();
    assert.deepEqual(textures.map((item) => item.getName()).sort(),
      ['extras-owned', 'used-base', 'used-clearcoat']);
    assert.ok(textures.every((item) => Buffer.from(item.getImage()).equals(png)));
    const compiledMaterial = compiled.getRoot().listMaterials()[0];
    assert.equal(compiledMaterial.getBaseColorTexture().getName(), 'used-base');
    assert.equal(compiledMaterial.getExtension('KHR_materials_clearcoat').getClearcoatTexture().getName(), 'used-clearcoat');
    assert.ok(compiled.getRoot().listMeshes().some((mesh) => mesh.listPrimitives().length > 0));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('compiler records deterministic source, semantic, render, and package content hashes', async () => {
  await withFixture(async ({ root, sourcePath }) => {
    const sourceBytes = await readFile(sourcePath);
    const sourceManifestPath = join(root, 'release-source.json');
    const sourceManifestBytes = Buffer.from('{"asset":"fixture.ship","version":1}\n');
    await writeFile(sourceManifestPath, sourceManifestBytes);
    const first = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      sourceUri: 'fixture.glb',
      sourceManifestPath,
      sourceManifestUri: 'release-source.json',
      semanticManifest: semanticManifest(),
      outputDir: join(root, 'hash-a'),
    });
    const second = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      sourceUri: 'fixture.glb',
      sourceManifestPath,
      sourceManifestUri: 'release-source.json',
      semanticManifest: semanticManifest(),
      outputDir: join(root, 'hash-b'),
    });
    const changed = semanticManifest();
    changed.anchors[0].kind = 'effect';
    const third = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      sourceUri: 'fixture.glb',
      sourceManifestPath,
      sourceManifestUri: 'release-source.json',
      semanticManifest: changed,
      outputDir: join(root, 'hash-c'),
    });

    assert.equal(
      first.package.provenance.sourceGlb.sha256,
      createHash('sha256').update(sourceBytes).digest('hex'),
    );
    assert.equal(
      first.package.provenance.sourceManifest.sha256,
      createHash('sha256').update(sourceManifestBytes).digest('hex'),
    );
    for (const value of [
      first.package.provenance.semantics.sha256,
      first.package.render.sha256,
      first.package.contentHash,
    ]) assert.match(value, /^[a-f0-9]{64}$/);
    assert.equal(first.package.contentHash, second.package.contentHash);
    assert.notEqual(first.package.contentHash, third.package.contentHash);
  });
});

test('compiler rejects merge groups crossing dynamic or independently culled boundaries', async () => {
  await withFixture(async ({ root, sourcePath }) => {
    await assert.rejects(
      compileRenderPackage({
        assetId: 'fixture.ship',
        sourceGlbPath: sourcePath,
        semanticManifest: semanticManifest({ unsafeMerge: true }),
        outputDir: join(root, 'unsafe-dynamic'),
      }),
      /unsafe merge group .*dynamic/i,
    );

    const independentlyCulled = semanticManifest({ unsafeMerge: true });
    independentlyCulled.semanticNodes.find((entry) => entry.id === 'fixture.turret').role = 'immutable';
    await assert.rejects(
      compileRenderPackage({
        assetId: 'fixture.ship',
        sourceGlbPath: sourcePath,
        semanticManifest: independentlyCulled,
        outputDir: join(root, 'unsafe-culling'),
      }),
      /unsafe merge group .*independently culled/i,
    );

    const transparencyBoundary = semanticManifest();
    transparencyBoundary.semanticNodes.find((entry) => entry.id === 'fixture.wing').transparency = 'blend';
    await assert.rejects(
      compileRenderPackage({
        assetId: 'fixture.ship',
        sourceGlbPath: sourcePath,
        semanticManifest: transparencyBoundary,
        outputDir: join(root, 'unsafe-transparency'),
      }),
      /unsafe merge group .*transparency boundary/i,
    );
  });
});

test('compiler keeps strip primitives separate so merge groups cannot bridge topology', async () => {
  await withFixture(async ({ root, sourcePath }) => {
    const outputDir = join(root, 'strip-safe');
    await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      semanticManifest: semanticManifest(),
      outputDir,
    });

    const compiled = await readCompiledGlb(join(outputDir, 'render.glb'));
    const hull = compiled.getRoot().listNodes().find((node) => node.getName() === 'Hull');
    const wing = compiled.getRoot().listNodes().find((node) => node.getName() === 'Wing');
    assert.equal(wing.getMesh(), null);
    assert.deepEqual(
      meshNodeFor(hull).getMesh().listPrimitives().map((primitive) => ({
        mode: primitive.getMode(),
        vertices: primitive.getAttribute('POSITION').getCount(),
        indices: primitive.getIndices().getCount(),
      })),
      [
        { mode: 5, vertices: 3, indices: 3 },
        { mode: 5, vertices: 3, indices: 3 },
      ],
      'triangle strips remain distinct primitives instead of creating cross-strip triangles',
    );
  }, { primitiveMode: 5 });
});

test('compiler promotes quantized normal and tangent streams before baking production transforms', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-quantized-'));
  try {
    const sourcePath = join(root, 'quantized.glb');
    const outputDir = join(root, 'output');
    await createUnsupportedBakeFixture(sourcePath, {
      normalizedNormal: true,
      tangent: true,
      normalizedTangent: true,
    });

    await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      semanticManifest: singleNodeManifest(),
      outputDir,
    });

    const compiled = await readCompiledGlb(join(outputDir, 'render.glb'));
    const primitive = compiled.getRoot().listMeshes()[0].listPrimitives()[0];
    const normal = primitive.getAttribute('NORMAL');
    const tangent = primitive.getAttribute('TANGENT');
    for (let i = 0; i < 3; i++) {
      assert.deepEqual(normal.getElement(i, []), [0, 0, 1]);
      assert.deepEqual(tangent.getElement(i, []), [1, 0, 0, 1]);
    }
    assert.ok(primitive.getIndices(), 'offline promotion must preserve indexed geometry');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('compiler fails closed on unsafe immutable streams, joint ownership, and reserved metadata', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-reject-'));
  try {
    const cases = [
      [{ morphTarget: true }, /morph target streams/i],
      [{ negativeScale: true }, /negative-determinant transform/i],
      [{ skinJoint: true }, /skin joint/i],
      [{ positionExtras: { authored: true } }, /accessor metadata/i],
      [{ reservedExtras: true }, /reserved extras key/i],
      [{ primitiveRestart: true }, /does not support KHR_mesh_primitive_restart/i],
    ];
    for (const [index, [fixtureOptions, expected]] of cases.entries()) {
      const sourcePath = join(root, `unsafe-${index}.glb`);
      const outputDir = join(root, `unsafe-${index}-output`);
      await createUnsupportedBakeFixture(sourcePath, fixtureOptions);
      await assert.rejects(
        compileRenderPackage({
          assetId: 'fixture.ship',
          sourceGlbPath: sourcePath,
          semanticManifest: singleNodeManifest(),
          outputDir,
        }),
        expected,
      );
      await assert.rejects(readFile(join(outputDir, 'render.glb')), /ENOENT/);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('compiler rejects morph-bearing and weight-animated merge groups before graph mutation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-merge-reject-'));
  try {
    const morphSource = join(root, 'morph.glb');
    await createMergeMorphFixture(morphSource);
    await assert.rejects(
      compileRenderPackage({
        assetId: 'fixture.ship',
        sourceGlbPath: morphSource,
        semanticManifest: mergeMorphManifest(),
        outputDir: join(root, 'morph-output'),
      }),
      /cannot combine morph targets/i,
    );

    const weightedSource = join(root, 'weighted.glb');
    await createMergeMorphFixture(weightedSource, { nodeWeights: true });
    await assert.rejects(
      compileRenderPackage({
        assetId: 'fixture.ship',
        sourceGlbPath: weightedSource,
        semanticManifest: mergeMorphManifest(),
        outputDir: join(root, 'weighted-output'),
      }),
      /cannot combine node or mesh weights/i,
    );

    const animatedSource = join(root, 'animated.glb');
    await createMergeMorphFixture(animatedSource, { animateWeights: true });
    await assert.rejects(
      compileRenderPackage({
        assetId: 'fixture.ship',
        sourceGlbPath: animatedSource,
        semanticManifest: mergeMorphManifest(),
        outputDir: join(root, 'animated-output'),
      }),
      /cannot move a weights animation target/i,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('meshless transform carriers preserve anchors and runtime moving-group composition', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-carrier-'));
  try {
    const sourcePath = join(root, 'source.glb');
    const outputDir = join(root, 'output');
    await createCarrierFixture(sourcePath);
    const build = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      semanticManifest: carrierManifest(),
      outputDir,
    });
    assert.ok(build.package.geometry.some((entry) => entry.nodeId === 'fixture.turret'),
      'the decode child retains geometry metadata under the dynamic semantic owner');

    const [source, compiled] = await Promise.all([
      parseGlb(sourcePath),
      parseGlb(join(outputDir, 'render.glb')),
    ]);
    const sourceAnchor = findRawNode(source.scene, 'FX_Trail_Left');
    const compiledAnchor = findRawNode(compiled.scene, 'FX_Trail_Left');
    const sourceTurret = findRawNode(source.scene, 'Turret');
    const compiledTurret = findRawNode(compiled.scene, 'Turret');
    assert.ok(sourceAnchor && compiledAnchor && sourceTurret && compiledTurret);

    source.scene.updateMatrixWorld(true);
    compiled.scene.updateMatrixWorld(true);
    assertMatrixClose(
      compiledAnchor.matrixWorld.elements,
      sourceAnchor.matrixWorld.elements,
      'anchor neutral world transform',
    );
    assertMatrixClose(
      compiledTurret.matrixWorld.elements,
      sourceTurret.matrixWorld.elements,
      'moving group neutral world transform',
    );

    for (const turret of [sourceTurret, compiledTurret]) {
      turret.position.set(0.9, -0.2, 0.4);
      turret.rotation.set(0.15, -0.35, 0.8);
      turret.scale.set(1.2, 0.8, 1.1);
    }
    source.scene.updateMatrixWorld(true);
    compiled.scene.updateMatrixWorld(true);
    assertMatrixClose(
      compiledTurret.matrixWorld.elements,
      sourceTurret.matrixWorld.elements,
      'moving group runtime world transform',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('geometry prune removes detached pre-bake meshes while preserving live morph names', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-prune-'));
  try {
    const sourcePath = join(root, 'source.glb');
    const outputDir = join(root, 'output');
    await createMorphIdentityFixture(sourcePath);
    await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      semanticManifest: singleNodeManifest(),
      outputDir,
    });

    const compiled = await readCompiledGlb(join(outputDir, 'render.glb'));
    assert.equal(compiled.getRoot().listMeshes().length, 1, 'detached source mesh is not serialized');
    assert.equal(compiled.getRoot().listAccessors().length, 4, 'only live position, normal, index, and morph streams remain');
    const mesh = compiled.getRoot().listMeshes()[0];
    assert.deepEqual(mesh.getExtras().targetNames, ['Pulse']);
    assert.equal(mesh.listPrimitives()[0].listTargets().length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('compiler semantic IDs resolve through the real GLTFLoader object graph', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-semantic-id-'));
  try {
    const sourcePath = join(root, 'source.glb');
    const outputDir = join(root, 'output');
    await createMultiPrimitiveSlashFixture(sourcePath);
    const build = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      semanticManifest: slashManifest(),
      outputDir,
    });
    const renderBytes = new Uint8Array(await readFile(build.renderPath));
    const loader = createRenderPackageLoader({
      fetchImpl: async (url) => {
        assert.equal(url, 'https://assets.example/packages/fixture/render.glb');
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => renderBytes.buffer.slice(
            renderBytes.byteOffset,
            renderBytes.byteOffset + renderBytes.byteLength,
          ),
        };
      },
    });
    const loaded = await loader.load(build.package, {
      baseUrl: 'https://assets.example/packages/fixture/',
      expectedContentHash: build.package.contentHash,
    });
    const instance = loaded.createInstance();
    const body = instance.nodes.get('fixture.body');
    const anchor = instance.anchors.get('fixture.trail.left');
    assert.ok(body && anchor);
    assert.notStrictEqual(anchor, body.children[0], 'primitive expansion cannot redirect anchor identity');
    assert.equal(body.userData.name, 'Hull/Primary');
    assert.equal(anchor.userData.name, 'FX/Trail_Left');
    assert.strictEqual(instance.dynamicGroups.size, 0);
    instance.dispose();
    loaded.release();
    loader.dispose();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('two builds are byte-identical and preserve indexed geometry by default', async () => {
  await withFixture(async ({ root, sourcePath }) => {
    const outputA = join(root, 'identity-a');
    const outputB = join(root, 'identity-b');
    const buildA = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      sourceUri: 'fixture.glb',
      semanticManifest: semanticManifest(),
      outputDir: outputA,
    });
    await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      sourceUri: 'fixture.glb',
      semanticManifest: semanticManifest(),
      outputDir: outputB,
    });

    assert.deepEqual(await readFile(join(outputA, 'render.glb')), await readFile(join(outputB, 'render.glb')));
    assert.deepEqual(
      await readFile(join(outputA, 'render-package.json')),
      await readFile(join(outputB, 'render-package.json')),
    );

    const report = await compareRenderPackageDirectories(outputA, outputB);
    assert.equal(report.ok, true);
    assert.equal(report.byteIdentical, true);

    const compiled = await readCompiledGlb(join(outputA, 'render.glb'));
    const primitives = compiled.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives());
    assert.ok(primitives.length > 0);
    assert.ok(primitives.every((primitive) => primitive.getIndices()), 'indexed source geometry stays indexed');
    assert.deepEqual(
      primitives.map((primitive) => primitive.getAttribute('POSITION').getCount()).sort((a, b) => a - b),
      [3, 6],
      'the two compatible immutable primitives are joined while the dynamic primitive remains separate',
    );

    const hull = compiled.getRoot().listNodes().find((node) => node.getName() === 'Hull');
    const wing = compiled.getRoot().listNodes().find((node) => node.getName() === 'Wing');
    const turret = compiled.getRoot().listNodes().find((node) => node.getName() === 'Turret');
    const trail = compiled.getRoot().listNodes().find((node) => node.getName() === 'FX_Trail_Left');
    assert.deepEqual(Array.from(hull.getMatrix()), [...IDENTITY], 'immutable hull transform is baked into geometry');
    assert.deepEqual(Array.from(trail.getTranslation()), [-0.5, 0, -1], 'anchor keeps its authored local transform');
    assert.deepEqual(Array.from(trail.getWorldTranslation()), [1.5, 0, -1], 'carrier preserves the anchor world pose');
    assert.deepEqual(Array.from(turret.getTranslation()), [0, 0.25, 0], 'dynamic group transform remains separate');
    assert.equal(wing.getMesh(), null, 'merged semantic nodes retain identity without a duplicate draw');
    assert.deepEqual(positionAxisRange(meshNodeFor(hull), 0), [2, 5]);
    assert.deepEqual(positionAxisRange(meshNodeFor(turret), 0), [0, 1]);
    assert.deepEqual(
      buildA.package.nodes.find((entry) => entry.id === 'fixture.body').localTransform,
      [...IDENTITY],
    );
    assert.deepEqual(
      buildA.package.anchors.find((entry) => entry.id === 'fixture.trail.left').worldTransform.slice(12, 15),
      [1.5, 0, -1],
    );

    const sourceEquivalence = await compareRenderPackageToSource(outputA, {
      sourceGlbPath: sourcePath,
      semanticManifest: semanticManifest(),
    });
    assert.equal(sourceEquivalence.ok, true, JSON.stringify(sourceEquivalence.issues));
    assert.equal(sourceEquivalence.rebuild.byteIdentical, true);
    const changedSemantics = semanticManifest();
    changedSemantics.anchors[0].kind = 'effect';
    const semanticMismatch = await compareRenderPackageToSource(outputA, {
      sourceGlbPath: sourcePath,
      semanticManifest: changedSemantics,
    });
    assert.equal(semanticMismatch.ok, false);
    assert.ok(semanticMismatch.issues.some((issue) => issue.code === 'semantic-provenance'));
    assert.ok(semanticMismatch.issues.some((issue) => issue.code === 'source-rebuild'));

    const changedMetadata = JSON.parse(await readFile(join(outputB, 'render-package.json'), 'utf8'));
    changedMetadata.contentHash = '9'.repeat(64);
    await writeFile(join(outputB, 'render-package.json'), `${JSON.stringify(changedMetadata, null, 2)}\n`);
    const mismatch = await compareRenderPackageDirectories(outputA, outputB);
    assert.equal(mismatch.ok, false);
    assert.ok(mismatch.issues.some((issue) => issue.code === 'metadata-bytes'));
    assert.ok(mismatch.issues.some((issue) => issue.code === 'content-hash'));

    const originalRender = await readFile(join(outputA, 'render.glb'));
    await writeFile(join(outputA, 'render.glb'), Buffer.concat([originalRender, Buffer.from([0])]));
    const corrupt = await compareRenderPackageDirectories(outputA, outputA);
    assert.equal(corrupt.ok, false);
    assert.ok(corrupt.issues.some((issue) => issue.code === 'left-render-integrity'));
    assert.ok(corrupt.issues.some((issue) => issue.code === 'right-render-integrity'));
  });
});

test('compile-render-packages CLI compiles an explicit source without mutating release manifests', async () => {
  await withFixture(async ({ root, sourcePath }) => {
    const semanticPath = join(root, 'fixture.render-source.json');
    const outputDir = join(root, 'cli-output');
    await writeFile(semanticPath, `${JSON.stringify(semanticManifest(), null, 2)}\n`);

    const result = spawnSync(process.execPath, [
      COMPILE_SCRIPT,
      '--asset-id', 'fixture.ship',
      '--source', sourcePath,
      '--semantic', semanticPath,
      '--output', outputDir,
      '--source-uri', 'fixture.glb',
      '--json',
    ], { encoding: 'utf8' });

    assert.equal(result.status, 0, result.stderr || result.stdout);
    const receipt = JSON.parse(result.stdout);
    assert.equal(receipt.assetId, 'fixture.ship');
    assert.equal(receipt.contentHash.length, 64);
    assert.equal((await readFile(join(outputDir, 'render.glb'))).length, receipt.renderBytes);
    assert.equal(JSON.parse(await readFile(join(outputDir, 'render-package.json'), 'utf8')).contentHash, receipt.contentHash);
  });
});

// ---------------------------------------------------------------------------------------------
// Package-carried ship tiers: complete and partial hull packages round-trip through the compiler
// and the shipping loader with per-tier ranges, material grouping, driven parts, socket transforms
// and conservative motion bounds intact.
// ---------------------------------------------------------------------------------------------
const LAYERED_IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 50, 0, 0, 1]);

function hullSemanticManifest(tiers = [0, 1, 2]) {
  const semanticNodes = [
    {
      id: 'fixture.root', node: 'SHIP_ROOT', role: 'immutable', parentId: null,
      mergeBoundary: 'root', pipelineKey: 'root', transparency: 'opaque',
      cullingGroup: 'asset', independentlyCulled: false, spatialClusterId: 'body',
    },
    {
      id: 'fixture.pivot', node: 'MOTION_HULL_CORE', role: 'immutable', parentId: 'fixture.root',
      mergeBoundary: 'pivot', pipelineKey: 'root', transparency: 'opaque',
      cullingGroup: 'asset', independentlyCulled: false, spatialClusterId: 'body',
    },
    {
      id: 'fixture.collision', node: 'COLLISION_HULL', role: 'immutable', parentId: 'fixture.root',
      mergeBoundary: 'collision', pipelineKey: 'non-render', transparency: 'opaque',
      cullingGroup: 'asset', independentlyCulled: false, spatialClusterId: 'body',
    },
    {
      id: 'fixture.socket.weapon', node: 'SOCKET_Weapon_Front', role: 'immutable', parentId: 'fixture.root',
      mergeBoundary: 'socket', pipelineKey: 'root', transparency: 'opaque',
      cullingGroup: 'asset', independentlyCulled: false, spatialClusterId: 'body',
    },
  ];
  const anchors = [{
    id: 'fixture.anchor.weapon',
    node: 'SOCKET_Weapon_Front',
    kind: 'socket',
    parentNodeId: 'fixture.root',
  }];
  const dynamicGroups = [];
  for (const tier of tiers) {
    for (const [suffix, name, role] of [
      ['hull', `LOD${tier}_MOTION_HULL_CORE_Hull`, 'immutable'],
      ['mech', `LOD${tier}_MOTION_HULL_CORE_Mechanical`, 'immutable'],
      ['hook', `LOD${tier}_MOTION_HULL_CORE_HOOK_DRIVE_CORE`, 'dynamic'],
    ]) {
      const id = `fixture.tier${tier}.${suffix}`;
      semanticNodes.push({
        id, node: name, role, parentId: 'fixture.pivot',
        mergeBoundary: name, pipelineKey: 'opaque', transparency: 'opaque',
        cullingGroup: 'asset', independentlyCulled: false, spatialClusterId: 'body',
      });
      if (role === 'dynamic') dynamicGroups.push({ id: `${id}.dynamic`, nodeId: id, kind: 'moving-part' });
    }
  }
  return {
    schema: RENDER_PACKAGE_SOURCE_SCHEMA,
    assetId: 'fixture.ship',
    kind: 'ship',
    semanticNodes,
    anchors,
    dynamicGroups,
    mergeGroups: [],
    lods: [],
    hlods: [],
    collisions: [],
  };
}

async function createHullTierFixture(path, { tiers = [0, 1, 2] } = {}) {
  const document = new Document();
  const buffer = document.createBuffer('fixture-buffer');
  const makeMesh = (prefix, materialName) => {
    const primitive = createTrianglePrimitive(document, buffer, { prefix, materialName });
    return document.createMesh(`${prefix}-mesh`).addPrimitive(primitive);
  };
  const root = document.createNode('SHIP_ROOT');
  const pivot = document.createNode('MOTION_HULL_CORE');
  root.addChild(pivot);
  for (const tier of tiers) {
    const hull = document.createNode(`LOD${tier}_MOTION_HULL_CORE_Hull`)
      .setMesh(makeMesh(`tier${tier}-hull`, 'HullMaterial'))
      .setTranslation([tier * 10, 0, 0]);
    const mech = document.createNode(`LOD${tier}_MOTION_HULL_CORE_Mechanical`)
      .setMesh(makeMesh(`tier${tier}-mech`, 'MechanicalMaterial'))
      .setTranslation([tier * 10, -2, 0]);
    const hook = document.createNode(`LOD${tier}_MOTION_HULL_CORE_HOOK_DRIVE_CORE`)
      .setMesh(makeMesh(`tier${tier}-hook`, 'HookMaterial'))
      .setTranslation([100 + tier, 0, 0]);
    pivot.addChild(hull).addChild(mech).addChild(hook);
  }
  const socket = document.createNode('SOCKET_Weapon_Front').setTranslation([50, 0, 0]);
  const collision = document.createNode('COLLISION_HULL')
    .setMesh(makeMesh('collision', 'CollisionMaterial'))
    .setExtras({ nonRender: true });
  root.addChild(socket).addChild(collision);
  document.createScene('FixtureScene').addChild(root);
  await new NodeIO().write(path, document);
}

function assertShipTierContract(contract, { complete, tiers }) {
  assert.equal(contract.schema, 'spaceface.shipTierContract.v1');
  assert.equal(contract.complete, complete);
  assert.deepEqual(contract.levels, ['lod0', 'lod1', 'lod2']);
  for (const tier of [0, 1, 2]) {
    const record = contract.tiers[`lod${tier}`];
    assert.equal(record.level, `lod${tier}`);
    if (!tiers.includes(tier)) {
      assert.equal(record.range, null);
      assert.equal(record.primitiveCount, 0);
      continue;
    }
    assert.deepEqual(record.range, {
      min: [tier * 10, -2, 0],
      max: [101 + tier, 1, 0],
    });
    assert.deepEqual(record.materials.map((group) => group.name).sort(),
      ['HookMaterial', 'HullMaterial', 'MechanicalMaterial']);
    assert.ok(record.materials.every((group) => group.primitives === 1));
    assert.deepEqual(record.drivenParts.map((part) => part.nodeName),
      [`LOD${tier}_MOTION_HULL_CORE_HOOK_DRIVE_CORE`]);
  }
  assert.deepEqual(contract.sockets.map((socket) => socket.nodeName), ['SOCKET_Weapon_Front']);
  assert.deepEqual(contract.sockets[0].localTransform, [...LAYERED_IDENTITY]);
  assert.deepEqual(contract.sockets[0].worldTransform, [...LAYERED_IDENTITY]);
  assert.deepEqual(contract.motionBounds, {
    min: [0, -2, 0],
    max: [tiers.length ? 101 + Math.max(...tiers) : 50, 1, 0],
  });
}

test('complete hull packages carry and round-trip the full ship tier contract', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-tiers-'));
  try {
    const sourcePath = join(root, 'hull-complete.glb');
    const outputDir = join(root, 'complete');
    await createHullTierFixture(sourcePath);
    const build = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      semanticManifest: hullSemanticManifest(),
      outputDir,
    });
    assertShipTierContract(build.shipTiers, { complete: true, tiers: [0, 1, 2] });
    assert.equal(build.shipTiers.tiers.lod0.range.min[0], 0);
    assert.equal(build.shipTiers.tiers.lod2.range.max[0], 103);
    assert.equal(build.package.nodes.filter((node) => node.role === 'dynamic').length, 3);
    assert.equal(build.package.anchors.length, 1);
    assert.ok(build.package.geometry.some((entry) => (
      entry.bounds.min[0] === 100 && entry.bounds.max[0] === 101
    )), 'driven parts keep their own per-tier bounds');

    const renderBytes = new Uint8Array(await readFile(join(outputDir, 'render.glb')));
    const loader = createRenderPackageLoader({
      fetchImpl: async (url) => {
        assert.equal(url, 'https://assets.example/packages/hull/render.glb');
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => renderBytes.buffer.slice(
            renderBytes.byteOffset, renderBytes.byteOffset + renderBytes.byteLength,
          ),
        };
      },
    });
    const loaded = await loader.load(build.package, {
      baseUrl: 'https://assets.example/packages/hull/',
      expectedContentHash: build.package.contentHash,
    });
    assert.deepEqual(loaded.shipTiers, build.shipTiers,
      'previously cooked metadata (no runtime table) derives the same verified contract at load');
    const instance = loaded.createInstance();
    assert.ok(instance.anchors.get('fixture.anchor.weapon'));
    assert.equal(instance.dynamicGroups.size, 3);
    assert.equal(instance.anchors.get('fixture.anchor.weapon').position.x, 50);
    instance.dispose();
    loaded.release();
    loader.dispose();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('partial hull packages keep the contract incomplete and retain external fallback eligibility', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-partial-'));
  try {
    const sourcePath = join(root, 'hull-partial.glb');
    const outputDir = join(root, 'partial');
    await createHullTierFixture(sourcePath, { tiers: [0, 1] });
    const build = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      semanticManifest: hullSemanticManifest([0, 1]),
      outputDir,
    });
    assertShipTierContract(build.shipTiers, { complete: false, tiers: [0, 1] });
    assert.equal(build.shipTiers.tiers.lod2.range, null);
    assert.equal(build.shipTiers.tiers.lod2.primitiveCount, 0);

    const renderBytes = new Uint8Array(await readFile(join(outputDir, 'render.glb')));
    const loader = createRenderPackageLoader({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => renderBytes.buffer.slice(
          renderBytes.byteOffset, renderBytes.byteOffset + renderBytes.byteLength,
        ),
      }),
    });
    const loaded = await loader.load(build.package, {
      baseUrl: 'https://assets.example/packages/hull/',
      expectedContentHash: build.package.contentHash,
    });
    assert.equal(loaded.shipTiers.complete, false);
    assert.deepEqual(loaded.shipTiers.tiers.lod2.nodeIds, []);
    loaded.release();
    loader.dispose();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('loader rejects a tampered package ship tier contract instead of trusting it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'spaceface-render-package-tampered-'));
  try {
    const sourcePath = join(root, 'hull-complete.glb');
    const outputDir = join(root, 'complete');
    await createHullTierFixture(sourcePath);
    const build = await compileRenderPackage({
      assetId: 'fixture.ship',
      sourceGlbPath: sourcePath,
      semanticManifest: hullSemanticManifest(),
      outputDir,
    });
    const tampered = structuredClone(build.package);
    tampered.runtime = {
      shipTiers: {
        ...structuredClone(build.shipTiers),
        tiers: {
          ...structuredClone(build.shipTiers.tiers),
          lod2: { ...structuredClone(build.shipTiers.tiers.lod2), range: { min: [0, 0, 0], max: [1, 1, 1] } },
        },
      },
    };
    const renderBytes = new Uint8Array(await readFile(join(outputDir, 'render.glb')));
    const loader = createRenderPackageLoader({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => renderBytes.buffer.slice(
          renderBytes.byteOffset, renderBytes.byteOffset + renderBytes.byteLength,
        ),
      }),
    });
    await assert.rejects(
      loader.load(tampered, { baseUrl: 'https://assets.example/packages/hull/' }),
      /ship tier contract does not match its metadata/,
    );
    loader.dispose();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
