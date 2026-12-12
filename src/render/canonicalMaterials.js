import { restoreAuthoredMaterialResponse } from './industrialMaterialFamilies.js';
// Closed Canonical Shader / Material Warmup Catalog.
//
// Precompiles and permanently pins the canonical authored PBR, InstancedMesh, BatchedMesh,
// AlphaMask, CanopyGlass, and EmissiveUnlit program variants once at boot against both screen
// and linear HDR bloom targets so live flight incurs zero surprise gl.linkProgram() bricks.
// Also provides `enforceCanonicalMaterialContract(root)` to strip inactive zero-weight KHR
// physical extensions that otherwise mint unused shader permutations.

import * as THREE from 'three';
import { canonicalizeAuthoredProgramState } from './programCanon.js';

function canonicalNeutralTexture(rgba, colorSpace = THREE.NoColorSpace, isFloat = false) {
  const data = isFloat ? new Float32Array(rgba) : new Uint8Array(rgba);
  const texture = new THREE.DataTexture(
    data,
    1,
    1,
    THREE.RGBAFormat,
    isFloat ? THREE.FloatType : THREE.UnsignedByteType,
  );
  texture.colorSpace = colorSpace;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

function makeTinyTriangleGeometry({ withTangents = true, withVertexColors = false } = {}) {
  const geo = new THREE.PlaneGeometry(1, 1);
  if (withTangents && typeof geo.computeTangents === 'function') geo.computeTangents();
  if (withVertexColors) {
    const count = geo.attributes.position.count;
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  }
  return geo;
}

/**
 * Strip zero-weight optional MeshPhysicalMaterial extensions that otherwise mint rogue
 * Three.js shader permutations without changing a single rendered pixel.
 */
export function enforceCanonicalMaterialContract(root) {
  let normalized = 0;
  const seen = new Set();
  const visit = (material) => {
    if (!material || seen.has(material)) return;
    seen.add(material);
    // Unsupported and opted-out surfaces keep the original finish.
    if (material.userData?.spacefaceProgramCanonExempt
      || (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial)) {
      if (restoreAuthoredMaterialResponse(material)) normalized++;
      return;
    }
    let touched = false;
    if (material.isMeshPhysicalMaterial === true) {
      if (!(Number(material.clearcoat) > 0) && (material.clearcoatMap || material.clearcoatRoughnessMap || material.clearcoatNormalMap)) {
        material.clearcoatMap = null;
        material.clearcoatRoughnessMap = null;
        material.clearcoatNormalMap = null;
        touched = true;
      }
      if (!(Number(material.iridescence) > 0) && (material.iridescenceMap || material.iridescenceThicknessMap)) {
        material.iridescenceMap = null;
        material.iridescenceThicknessMap = null;
        touched = true;
      }
      if (!(Number(material.sheen) > 0) && (material.sheenColorMap || material.sheenRoughnessMap)) {
        material.sheenColorMap = null;
        material.sheenRoughnessMap = null;
        touched = true;
      }
      if (!(Number(material.anisotropy) > 0) && material.anisotropyMap) {
        material.anisotropyMap = null;
        touched = true;
      }
      if (!(Number(material.transmission) > 0) && (material.transmissionMap || material.thicknessMap)) {
        material.transmissionMap = null;
        material.thicknessMap = null;
        touched = true;
      }
    }
    if (touched) {
      material.needsUpdate = true;
      normalized += 1;
    }
  };
  if (root && typeof root.traverse === 'function') {
    root.traverse((obj) => {
      const list = Array.isArray(obj?.material) ? obj.material : obj?.material ? [obj.material] : [];
      for (const mat of list) visit(mat);
    });
  } else {
    visit(root);
  }
  const canonReport = canonicalizeAuthoredProgramState(root);
  return { normalized, canonReport };
}

/**
 * Build a tiny retained warmup group covering the closed canonical authored program catalog:
 *   1. OpaqueSurface (MeshStandard + MeshPhysical, single FrontSide/DoubleSide, +/- tangent, +/- vertexColor)
 *   2. OpaqueSurface_Instanced (InstancedMesh, +/- instanceColor)
 *   3. OpaqueSurface_Batched (THREE.BatchedMesh, +/- per-instance color — closes the programCanon gap)
 *   4. AlphaMaskSurface (alphaTest: 0.5, single + instanced, DoubleSide)
 *   5. EmissiveUnlit (MeshBasicMaterial single, instanced, additive transparent)
 */
export function createCanonicalShaderWarmupGroup() {
  const group = new THREE.Group();
  group.name = 'SF_Precompile_CanonicalUberCatalog_KeepAlive';

  const whiteSrgb = canonicalNeutralTexture([255, 255, 255, 255], THREE.SRGBColorSpace);
  const whiteLinear = canonicalNeutralTexture([255, 255, 255, 255], THREE.NoColorSpace);
  const flatNormal = canonicalNeutralTexture([0.5, 0.5, 1.0, 1.0], THREE.NoColorSpace, true);

  const canonPbrBase = () => ({
    color: 0xffffff,
    roughness: 0.65,
    metalness: 0.35,
    dithering: true,
    map: whiteSrgb,
    normalMap: flatNormal,
    roughnessMap: whiteLinear,
    metalnessMap: whiteLinear,
    aoMap: whiteLinear,
    emissiveMap: whiteSrgb,
  });

  const makeStd = (extra = {}) => {
    const m = new THREE.MeshStandardMaterial({ ...canonPbrBase(), ...extra });
    m.defines = { STANDARD: '' };
    return m;
  };
  const makePhys = (extra = {}) => {
    const m = new THREE.MeshPhysicalMaterial({ ...canonPbrBase(), ...extra });
    m.defines = { STANDARD: '', PHYSICAL: '' };
    return m;
  };

  const identity = new THREE.Matrix4();
  const white = new THREE.Color(0xffffff);

  const addMesh = (id, geometry, material, { instanced = false, instanceColor = false, batched = false } = {}) => {
    let mesh;
    if (batched && typeof THREE.BatchedMesh === 'function') {
      const vertCount = geometry.attributes.position.count;
      const idxCount = geometry.index ? geometry.index.count : vertCount;
      mesh = new THREE.BatchedMesh(1, vertCount, idxCount, material);
      const geoId = mesh.addGeometry(geometry);
      const instId = mesh.addInstance(geoId);
      mesh.setMatrixAt(instId, identity);
      if (instanceColor && typeof mesh.setColorAt === 'function') mesh.setColorAt(instId, white);
      geometry.dispose();
    } else if (instanced) {
      mesh = new THREE.InstancedMesh(geometry, material, 1);
      mesh.count = 1;
      mesh.setMatrixAt(0, identity);
      if (instanceColor) mesh.setColorAt(0, white);
    } else {
      mesh = new THREE.Mesh(geometry, material);
    }
    mesh.name = `SF_CanonicalProgram_${id}`;
    mesh.frustumCulled = false;
    mesh.userData.precompileRetainedPipeline = `canonical-${id}`;
    group.add(mesh);
    return mesh;
  };

  // 1. Canonical Opaque PBR (single mesh: Standard + Physical, Front/Double, tangent/tangentless, vertexColors).
  addMesh('opaque-std-front', makeTinyTriangleGeometry({ withTangents: true }), makeStd({ side: THREE.FrontSide }));
  addMesh('opaque-std-front-notangent', makeTinyTriangleGeometry({ withTangents: false }), makeStd({ side: THREE.FrontSide }));
  addMesh('opaque-std-double', makeTinyTriangleGeometry({ withTangents: true }), makeStd({ side: THREE.DoubleSide }));
  addMesh('opaque-std-vc', makeTinyTriangleGeometry({ withTangents: true, withVertexColors: true }), makeStd({ vertexColors: true }));
  addMesh('opaque-phys-front', makeTinyTriangleGeometry({ withTangents: true }), makePhys({ side: THREE.FrontSide, clearcoat: 0 }));
  addMesh('opaque-phys-clearcoat', makeTinyTriangleGeometry({ withTangents: true }), makePhys({ side: THREE.FrontSide, clearcoat: 0.6 }));

  // 2. Canonical InstancedMesh PBR (field rocks, dressing props, repeated crowd bodies).
  addMesh('opaque-std-instanced', makeTinyTriangleGeometry({ withTangents: true }), makeStd(), { instanced: true, instanceColor: false });
  addMesh('opaque-std-instanced-color', makeTinyTriangleGeometry({ withTangents: true }), makeStd(), { instanced: true, instanceColor: true });
  addMesh('opaque-std-instanced-notangent', makeTinyTriangleGeometry({ withTangents: false }), makeStd(), { instanced: true, instanceColor: true });

  // 3. Canonical BatchedMesh PBR (rigid-opaque BatchedMesh pool — standard + physical, +/- color).
  addMesh('opaque-std-batched', makeTinyTriangleGeometry({ withTangents: true }), makeStd(), { batched: true, instanceColor: false });
  addMesh('opaque-std-batched-color', makeTinyTriangleGeometry({ withTangents: true }), makeStd(), { batched: true, instanceColor: true });
  addMesh('opaque-std-batched-notangent', makeTinyTriangleGeometry({ withTangents: false }), makeStd(), { batched: true, instanceColor: false });
  addMesh('opaque-phys-batched', makeTinyTriangleGeometry({ withTangents: true }), makePhys(), { batched: true, instanceColor: false });

  // 4. Canonical AlphaMask (cutout scaffolds/grates/antennae, single + instanced).
  addMesh('alphamask-std-double', makeTinyTriangleGeometry({ withTangents: true }), makeStd({ alphaTest: 0.5, side: THREE.DoubleSide }));
  addMesh('alphamask-std-instanced', makeTinyTriangleGeometry({ withTangents: true }), makeStd({ alphaTest: 0.5, side: THREE.DoubleSide }), { instanced: true });

  // 5. Canonical Emissive/Unlit (plumes, beacons, nav lights, additive VFX).
  addMesh('unlit-basic-opaque', makeTinyTriangleGeometry({ withTangents: false }), new THREE.MeshBasicMaterial({ color: 0xffffff, dithering: true }));
  addMesh('unlit-basic-additive', makeTinyTriangleGeometry({ withTangents: false }), new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  addMesh('unlit-basic-instanced', makeTinyTriangleGeometry({ withTangents: false }), new THREE.MeshBasicMaterial({ color: 0xffffff }), { instanced: true, instanceColor: true });

  return group;
}
