// LOAD-NO-SYNC-ENCODE-2 — Three.js deep-clones userData with JSON.parse(JSON.stringify(...)).
// A canvas texture parked in that graph used to run a full PNG encode on the main thread for every
// clone; the Adventure New Game trace measured 4,846 ms of it. These tests clone the way the renderer
// does (material clone, Object3D subtree clone, ready-body capture) and assert toDataURL never runs
// while the clone still shares the live texture/material/geometry references.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  cloneMaterialPreservingShaderHooks,
} from '../src/render/materialClone.js';
import {
  cloneObjectPreservingUserData,
  clonePlainUserData,
} from '../src/render/userDataClone.js';
import { makeHullNormalMap } from '../src/render/canvasTextures.js';
import { makeCanopyMaterial } from '../src/render/assetLoader.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';

// Three's ImageUtils.getDataURL only calls canvas.toDataURL when the source image is an
// HTMLCanvasElement. Stand one up so a JSON round-trip reaches the real encode trap.
class EncodeCountingCanvas {
  constructor() {
    this.width = 8;
    this.height = 8;
    this.toDataURLCalls = 0;
  }
  toDataURL() {
    this.toDataURLCalls += 1;
    return 'data:image/png;base64,AAAA';
  }
}

function withCanvasElement(fn) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'HTMLCanvasElement');
  Object.defineProperty(globalThis, 'HTMLCanvasElement', {
    configurable: true, writable: true, value: EncodeCountingCanvas,
  });
  try { return fn(); } finally {
    if (previous) Object.defineProperty(globalThis, 'HTMLCanvasElement', previous);
    else delete globalThis.HTMLCanvasElement;
  }
}

function canvasBackedTexture() {
  const canvas = new EncodeCountingCanvas();
  const texture = new THREE.Texture(canvas);
  texture.needsUpdate = true;
  return { canvas, texture };
}

test('the plain Three clone really serializes a canvas texture parked in userData (the trap)', () => {
  withCanvasElement(() => {
    const { canvas, texture } = canvasBackedTexture();
    const material = new THREE.MeshStandardMaterial({ map: texture });
    material.userData = { stencil: { texture } };
    material.clone();
    assert.ok(canvas.toDataURLCalls > 0, 'control: Material.copy serializes the texture graph');
  });
});

test('material clone keeps a canvas texture in userData shared without any toDataURL', () => {
  withCanvasElement(() => {
    const { canvas, texture } = canvasBackedTexture();
    const material = new THREE.MeshStandardMaterial({ map: texture });
    material.userData = {
      spacefaceHullStencils: {
        decalId: 'concord', texture, strength: 0.6, center: [1, 2, 3], size: [4, 5, 6],
      },
      nested: { label: 'forge-finish', texture, list: [texture] },
    };
    const clone = cloneMaterialPreservingShaderHooks(material);
    assert.equal(canvas.toDataURLCalls, 0, 'no canvas encode on the clone path');
    assert.equal(clone.map, texture, 'the albedo slot still shares the live texture');
    assert.equal(clone.userData.spacefaceHullStencils.texture, texture, 'the stencil payload shares it');
    assert.equal(clone.userData.nested.texture, texture, 'nested references are restored');
    assert.equal(clone.userData.nested.list[0], texture, 'array references are restored');
    assert.notEqual(clone.userData.spacefaceHullStencils, material.userData.spacefaceHullStencils,
      'plain data around the reference remains clone-owned');
    clone.userData.spacefaceHullStencils.center[0] = 99;
    assert.equal(material.userData.spacefaceHullStencils.center[0], 1);
  });
});

test('Object3D subtree clone never serializes depth-mark/planet/retro resources in node userData', () => {
  withCanvasElement(() => {
    const { canvas, texture } = canvasBackedTexture();
    const hullMaterial = new THREE.MeshStandardMaterial({ map: texture });
    const depthMaterial = new THREE.MeshDepthMaterial({ map: texture });
    const root = new THREE.Group();
    const planetVisual = { bodyMat: hullMaterial, timeMats: [hullMaterial], detail: 2 };
    root.userData = { kind: 'place', planetVisual };
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), hullMaterial);
    const depthMark = { c: depthMaterial, a: ['variant'], ly: 1, k: 'me' };
    mesh.userData = {
      sfDepthMark: depthMark,
      sfPrivateRetroMat: hullMaterial,
      spacefaceQualityTierGeometries: [mesh.geometry],
      plain: { nested: true },
    };
    root.add(mesh);

    const clone = cloneObjectPreservingUserData(root, true);

    assert.equal(canvas.toDataURLCalls, 0, 'no canvas encode while cloning the tree');
    assert.equal(root.userData.planetVisual, planetVisual, 'the source keeps its own userData');
    assert.equal(root.userData.planetVisual.bodyMat, hullMaterial);
    assert.equal(clone.userData.planetVisual.bodyMat, hullMaterial, 'planet materials stay shared');
    assert.equal(clone.userData.planetVisual.timeMats[0], hullMaterial);
    assert.notEqual(clone.userData.planetVisual, planetVisual, 'plain data is clone-owned');
    const clonedMesh = clone.children[0];
    assert.equal(clonedMesh.userData.sfDepthMark.c, depthMaterial, 'the depth material stays shared');
    assert.equal(clonedMesh.userData.sfPrivateRetroMat, hullMaterial, 'retro materials stay shared');
    assert.equal(clonedMesh.userData.spacefaceQualityTierGeometries[0], mesh.geometry,
      'quality-tier geometries stay shared');
    assert.notEqual(clonedMesh.userData.plain, mesh.userData.plain, 'plain data is clone-owned');
  });
});

test('template copies drop owner graphs and keep independent plain metadata, even on clone failure', () => {
  const root = new THREE.Group();
  const child = new THREE.Group();
  const texture = new THREE.Texture();
  const tags = { role: 'wing' };
  const owner = { root, user: child };
  owner.cycle = owner;
  const data = { owner, entries: [tags, texture, child, tags], values: [Infinity, undefined, -0] };
  root.userData = data;
  child.userData = { depth: texture };
  root.add(child);

  const template = cloneObjectPreservingUserData(root, true, { template: true, omit: new Set(['owner']) });
  assert.deepEqual(template.userData, { entries: [tags, tags], values: [null, null, 0] });
  assert.deepEqual(template.children[0].userData, {});
  template.userData.entries[0].role = 'nose';
  assert.equal(template.userData.entries[1].role, 'wing');
  assert.equal(tags.role, 'wing');

  assert.throws(() => cloneObjectPreservingUserData(root), /Circular/);
  child.clone = () => { throw new Error('child failed'); };
  assert.throws(() => cloneObjectPreservingUserData(root), /child failed/);
  assert.equal(root.userData, data);
  assert.equal(child.userData.depth, texture);
});

test('ready-body capture stores plain node data without serializing a depth mark material', () => {
  withCanvasElement(() => {
    const { canvas, texture } = canvasBackedTexture();
    const hullMaterial = new THREE.MeshStandardMaterial({ map: texture });
    const depthMaterial = new THREE.MeshDepthMaterial({ map: texture });
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), hullMaterial);
    mesh.userData = {
      spacefaceTags: { role: 'hull' },
      spacefaceSharedAsset: true,
      sfDepthMark: { c: depthMaterial, a: ['variant'], ly: 1, k: 'me' },
    };
    root.add(mesh);
    const residency = { retain: () => true, releaseOwner() {} };
    const cache = createReadyPackagedBodyCache({ residency });
    const record = { residency: { key: 'materials/load-trace.glb' }, renderPackage: {} };
    const captured = cache.capture('load-trace', root, {
      record, fitRadius: 1, gpuAdmitted: true, admissionGeneration: 0,
    });
    assert.equal(captured, true, 'the template captures');
    assert.equal(canvas.toDataURLCalls, 0, 'capture dropped the live depth material before JSON');

    const acquired = cache.acquire('load-trace', { fitRadius: 1 });
    assert.ok(acquired && acquired.root, 'the template instantiates');
    const acquiredMesh = acquired.root.children[0];
    assert.deepEqual(acquiredMesh.userData.spacefaceTags, { role: 'hull' }, 'authored metadata survives');
    assert.equal(acquiredMesh.userData.spacefaceSharedAsset, undefined, 'the shared-asset tag is cleared');
    assert.equal(acquiredMesh.userData.sfDepthMark.c, undefined, 'the live depth material is not copied');
    assert.equal(canvas.toDataURLCalls, 0, 'instantiation does not encode either');
  });
});

test('the legacy canopy physical copy also projects userData before copying', () => {
  withCanvasElement(() => {
    const { canvas, texture } = canvasBackedTexture();
    const input = new THREE.MeshStandardMaterial({ map: texture });
    input.userData = { spacefaceHullStencils: { texture } };
    const canopy = makeCanopyMaterial(input);
    assert.equal(canvas.toDataURLCalls, 0, 'no canvas encode in the direct copy path');
    assert.equal(canopy.userData.spacefaceHullStencils.texture, texture, 'the stencil texture survives');
    assert.equal(canopy.userData.spacefaceCanopy, true);
  });
});

test('makeHullNormalMap bakes once per distinct key and reuses the same bytes', () => {
  const previousDocument = globalThis.document;
  let canvases = 0;
  globalThis.document = {
    createElement: () => {
      canvases += 1;
      return {
        width: 0,
        height: 0,
        getContext: () => ({
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData() {},
        }),
      };
    },
  };
  try {
    const key = { size: 8, seed: 0x51f2, panelCount: 4, bevel: 0.5 };
    const first = makeHullNormalMap(key);
    const second = makeHullNormalMap({ ...key });
    assert.equal(second, first, 'the same key returns the baked texture');
    assert.equal(canvases, 1, 'the field bake ran once');
    const other = makeHullNormalMap({ ...key, seed: key.seed + 1 });
    assert.notEqual(other, first, 'a distinct seed is a distinct bake');
    assert.equal(canvases, 2);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('clonePlainUserData drops live render objects and keeps authored metadata', () => {
  withCanvasElement(() => {
    const { canvas, texture } = canvasBackedTexture();
    const material = new THREE.MeshStandardMaterial({ map: texture });
    const data = clonePlainUserData({
      spacefaceTags: { role: 'hull', lod: 'lod0' },
      sfDepthMark: { c: material, a: ['variant'] },
      geometry: new THREE.BoxGeometry(1, 1, 1),
      values: [1, null, 'two'],
    });
    assert.equal(canvas.toDataURLCalls, 0);
    assert.deepEqual(data.spacefaceTags, { role: 'hull', lod: 'lod0' });
    assert.equal(data.sfDepthMark.c, undefined);
    assert.equal(data.geometry, undefined);
    assert.deepEqual(data.values, [1, null, 'two']);
  });
});
