import * as THREE from 'three';
import { foundryPlateShape } from '../../data/foundryPlate.js';
import {
  FOUNDRY_FLOOR_TOP_Y, FOUNDRY_GATEHOUSE, FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z, FOUNDRY_HALL_SIDES, FOUNDRY_WALL_TOP_Y,
} from '../../data/foundryHall.js';
import { setBackdropSuppressed } from '../backdropSuppression.js';
import { FOUNDRY_GATE_GRIND_S, FOUNDRY_GATE_LAMP_S } from '../../data/foundryHall.js';
import { setCameraOccluderFloor } from '../cameraOccluders.js';
import {
  FOUNDRY_LEVEL_LIGHT_POOLS, FOUNDRY_LEVEL_LIGHT_SPOTS, FOUNDRY_LEVEL_PLAN, FOUNDRY_LEVEL_SCORCH, FOUNDRY_POOL_Y,
  LEVEL_COLORS, buildFoundryLevelRows, foundryFloorLight,
} from './foundryLevelArchitecture.js';
import { FOUNDRY_LIGHT } from '../../data/lookMoods.js';
import { FOUNDRY_ARENA_ID } from '../../data/swarmArenaLayout.js';
import { machinedBoxGeometry } from '../arenaFinish.js';
import { loadAuthoredPart } from '../assetLoader.js';
import { getAssetResidency } from '../assetResidency.js';
import { isReleaseAssetMode } from '../releaseMode.js';
import { instantiatePackagedPrimitives } from '../visualFactory.js';

/** The factory floor's top (FOUNDRY-HALL-1): one height for the deck, the props and the sim. */
export const FOUNDRY_DECK_Y = FOUNDRY_FLOOR_TOP_Y;
const BAY = 84;
const BELT_LENGTH = 314;
const BELT_HEIGHT = 13;
const CRATES_PER_BELT = 6;
const BANK_CAPACITY = 8;
const PROP_ROOT = 'assets/ships/parts/places/';
const RELEASE_PROP_ROOT = 'assets/ships/release/parts/places/';
// The floor runs to the walls and on past them under the structure, fading to dark.
const FLOOR_APRON_X = 700;
const FLOOR_APRON_NORTH = 650;
const FLOOR_APRON_SOUTH = 520;

// Two recessed conveyors carry cargo across the wing floors at the middle partition gaps (belt
// top flush with the floor, so ships hover over them and nothing on them pokes through the play
// plane); the bays' own conveyor runs stand on the floor as solid machines.
const CONVEYORS = [-1, 1].map(side => ({
  x: side * 1525, z: -60, yaw: Math.PI / 2, fit: BELT_LENGTH,
  y: FOUNDRY_DECK_Y - BELT_HEIGHT + 1, height: BELT_HEIGHT,
}));
// Tall authored machinery stands past the far (south) wall, where the camera sees it over the
// wall (the camera sits on the north side: +z is screen up).
const RACKS = [
  { x: -2250, z: FOUNDRY_HALL_HALF_Z + 150, yaw: Math.PI, fit: 91 },
  { x: -950, z: FOUNDRY_HALL_HALF_Z + 160, yaw: Math.PI, fit: 91 },
  { x: 1150, z: FOUNDRY_HALL_HALF_Z + 150, yaw: Math.PI, fit: 91 },
  { x: 2300, z: FOUNDRY_HALL_HALF_Z + 160, yaw: Math.PI, fit: 91 },
];
const GANTRIES = [
  { x: -300, z: FOUNDRY_HALL_HALF_Z + 175, yaw: Math.PI, fit: 95 },
  { x: 1750, z: FOUNDRY_HALL_HALF_Z + 175, yaw: 0, fit: 95 },
];
// Hall-local seat of every hall piece, so the set finds the hall's centre from any live piece.
const HALL_LOCAL = new Map(FOUNDRY_LEVEL_PLAN.solids.map(toy => [toy.id, toy.local]));
const LEVEL_ROWS = buildFoundryLevelRows(FOUNDRY_LEVEL_PLAN);
// Doors: how long a door takes to grind open/shut, and how long it stays open after its last arrival.
const DOOR_OPEN_S = FOUNDRY_GATE_GRIND_S;
const DOOR_HOLD_S = 2.6;
// A door's warning lamps spin up for this long before its leaves move (the gatehouse's round-one
// pack waits in the bay until the door stands open: src/systems/foundryGate.js).
const DOOR_LAMP_S = FOUNDRY_GATE_LAMP_S;
const DOOR_ARRIVAL_REACH = 260;
/** The gate door stays open while a run hull is this far (plus its radius) out of its plane. */
const GATE_CLEAR_MARGIN = 40;
/** The gate door opens for the pilot flying within this of its plane. */
const GATE_PILOT_REACH = 170;

function doorTop(door) {
  const side = FOUNDRY_HALL_SIDES[door.side];
  return FOUNDRY_WALL_TOP_Y[side ? side.top : 'north'] ?? 44;
}

const plateCorner = value => Math.sign(value) * (0.5 - (0.5 - Math.abs(value)) * 0.24);

// The horizontal deck occupies almost the entire screen. Its fixed, tightly fitted
// map needs one bilinear hardware comparison per fragment. The stock five-tap filter
// remains on the ships, rocks and authored prop materials.
function useDeckShadowFilter(material) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', `
      #if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
        #define getShadow getDefaultShadow
      #endif
      #include <shadowmap_pars_fragment>
      #if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
        #undef getShadow
        float getShadow( sampler2DShadow map, vec2 size, float intensity,
            float bias, float radius, vec4 coord ) {
          if (intensity <= 0.0) return 1.0;
          vec3 sampleCoord = coord.xyz / coord.w;
          sampleCoord.z += bias;
          if (any(lessThan(sampleCoord.xy, vec2(0.0))) ||
              any(greaterThan(sampleCoord, vec3(1.0)))) return 1.0;
          return mix(1.0, texture(map, sampleCoord), intensity);
        }
      #endif
    `);
  };
}

export function isFoundrySetEntry(event, arenaId, runKind = null) {
  return arenaId === FOUNDRY_ARENA_ID
    && (event === 'swarm:arenaEntered' || (event === 'sector:enter' && runKind === 'survival'));
}

function freezeStaticMatrix(object) {
  object.updateMatrix();
  object.matrixAutoUpdate = false;
  return object;
}

function buildSimpleBoxGeometry() {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  if (geometry.getAttribute('uv')) geometry.deleteAttribute('uv');
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-simple-box';
  return geometry;
}

function buildDeckPlateGeometry() {
  // Exact chamfered-corner unit slab matching plateCorner's corner cut at far fewer triangles
  // than the beveled ExtrudeGeometry (28 tris vs 60 tris per plate across 169 floor bays).
  const c = 0.03;
  const h = 0.5;
  const ring = [
    [-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c],
    [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c],
  ];
  const positions = [];
  const normals = [];
  const pushTri = (ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  };
  for (let i = 1; i < ring.length - 1; i++) {
    const a = ring[0], b = ring[i], d = ring[i + 1];
    pushTri(a[0], h, a[1], d[0], h, d[1], b[0], h, b[1], 0, 1, 0);
  }
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const len = Math.hypot(ex, ez) || 1;
    const nx = ez / len, nz = -ex / len;
    pushTri(a[0], -h, a[1], b[0], -h, b[1], b[0], h, b[1], nx, 0, nz);
    pushTri(a[0], -h, a[1], b[0], h, b[1], a[0], h, a[1], nx, 0, nz);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  const uv = [];
  for (let i = 0; i < positions.length; i += 3) uv.push(positions[i] + 0.5, positions[i + 2] + 0.5);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = 'sf-foundry-deck-plate';
  return geometry;
}

/** A small radial falloff (white centre, clear rim) shared by the light-pool and scorch decals. */
function radialFalloffTexture() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const dx = (i + 0.5) / size * 2 - 1;
      const dz = (j + 0.5) / size * 2 - 1;
      const r = Math.min(1, Math.hypot(dx, dz));
      const a = Math.round(255 * (1 - r) * (1 - r) * (1 - r * 0.35));
      const o = (j * size + i) * 4;
      data[o] = 255; data[o + 1] = 255; data[o + 2] = 255; data[o + 3] = a;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  texture.name = 'sf-foundry-radial-falloff';
  return texture;
}

function blocks(root, name, geometry, material, rows, receives = true, casts = false) {
  const batch = new THREE.InstancedMesh(geometry, material, rows.length);
  batch.name = name;
  batch.receiveShadow = receives;
  batch.castShadow = casts;
  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  rows.forEach(([x, y, z, width, height, depth, hex, yaw = 0], i) => {
    pose.position.set(x, y, z);
    pose.scale.set(width, height, depth);
    pose.rotation.y = yaw;
    pose.updateMatrix();
    batch.setMatrixAt(i, pose.matrix);
    if (hex != null) batch.setColorAt(i, color.setHex(hex));
  });
  freezeStaticMatrix(batch);
  root.add(batch);
  return batch;
}

function buildDeck(root, planeMaterial, steel, simpleBox, plateGeometry, trimOut) {
  const minX = -(FOUNDRY_HALL_HALF_X + FLOOR_APRON_X);
  const maxX = FOUNDRY_HALL_HALF_X + FLOOR_APRON_X;
  const minZ = -(FOUNDRY_HALL_HALF_Z + FLOOR_APRON_NORTH);
  const maxZ = FOUNDRY_HALL_HALF_Z + FLOOR_APRON_SOUTH;
  const foundation = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX, maxZ - minZ), planeMaterial);
  foundation.name = 'Foundry deck foundation';
  foundation.rotation.x = -Math.PI / 2;
  foundation.position.set((minX + maxX) / 2, FOUNDRY_DECK_Y - 1.25, (minZ + maxZ) / 2);
  foundation.castShadow = false;
  foundation.receiveShadow = true;
  // The grout plane lies under the whole screen, beneath the steel plates. Drawn first it shaded
  // every deck pixel twice; drawn after them, early depth rejects all but the visible joints. The
  // opaque state sort (opaqueStateSort.js) orders by renderOrder first, and it is also mounted after
  // the plates.
  foundation.renderOrder = 1;
  freezeStaticMatrix(foundation);

  const plate = [];
  const finishes = [0x454743, 0x494945, 0x464946, 0x484b48, 0x444644];
  const tone = new THREE.Color();
  const light = { r: 1, g: 1, b: 1 };
  const cols = Math.ceil((maxX - minX) / BAY);
  const rowsN = Math.ceil((maxZ - minZ) / BAY);
  for (let r = 0; r < rowsN; r++) {
    const stagger = r % 2 === 0 ? 0 : BAY / 2;
    for (let c = 0; c < cols; c++) {
      const x = minX + BAY / 2 + c * BAY + stagger;
      const z = minZ + BAY / 2 + r * BAY;
      if (x > maxX + BAY / 2) continue;
      const finish = (Math.abs(r * 19 + c * 13) + c * c) % finishes.length;
      // The square plate silhouette is unchanged by quarter turns, while its worn
      // surface no longer repeats in the same orientation on every bay.
      const yaw = ((r * 17 + c * 29 + r * c * 7) % 4) * Math.PI / 2;
      // Baked light: warm sodium pools under the level's lamps, dark between and beyond the walls.
      foundryFloorLight(x, z, light);
      tone.setHex(finishes[finish]);
      tone.r = Math.min(1, tone.r * light.r * 1.9);
      tone.g = Math.min(1, tone.g * light.g * 1.9);
      tone.b = Math.min(1, tone.b * light.b * 1.9);
      plate.push([x, FOUNDRY_DECK_Y - 0.6, z, BAY - 1, 1.2, BAY - 1, tone.getHex(), yaw]);
    }
  }
  blocks(root, 'Foundry steel plating', plateGeometry, steel, plate, true, false);
  return foundation;
}

/** The effects lab shares the level's instanced plating and worn-steel surface. */
export async function createFoundryDeck(scene) {
  const root = new THREE.Group();
  root.name = 'Foundry industrial deck';
  const floor = new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0x252322, shininess: 19 });
  const grout = new THREE.MeshLambertMaterial({ color: 0x252729 });
  useDeckShadowFilter(floor); useDeckShadowFilter(grout);
  const box = buildSimpleBoxGeometry(), plates = buildDeckPlateGeometry();
  const foundation = buildDeck(root, grout, floor, box, plates);
  const texture = await new THREE.TextureLoader().loadAsync('assets/background/foundry-worn-steel-v2.png');
  texture.colorSpace = THREE.SRGBColorSpace; floor.map = texture; floor.needsUpdate = true;
  scene.add(root);
  return { root, dispose() {
    root.removeFromParent(); foundation.geometry.dispose(); box.dispose(); plates.dispose();
    floor.dispose(); grout.dispose(); texture.dispose();
  } };
}

function buildMachinery(root, steel, simpleBox, fixtures) {
  const rows = LEVEL_ROWS.blocks.slice();
  const { hot, lamps, openings } = LEVEL_ROWS;
  const y = FOUNDRY_DECK_Y;
  // The recessed conveyor beds in the wings (belts flush with the floor).
  for (const belt of CONVEYORS) {
    rows.push([belt.x, y - 6, belt.z, 25, 12, BELT_LENGTH + 30, 0x1d2124]);
    for (const edge of [-1, 1]) rows.push([belt.x + edge * 14, y + 0.6, belt.z, 3, 1.2, BELT_LENGTH + 30, LEVEL_COLORS.hazard]);
  }
  blocks(root, 'Foundry machinery and trusses', simpleBox, steel, rows, true, false);
  // Floor zones: bay outlines, lanes, door chevrons, gap thresholds, smelter grates (flat paint).
  blocks(root, 'Foundry floor paint', simpleBox, fixtures.paint, LEVEL_ROWS.paint, true, false);
  blocks(root, 'Foundry door openings', simpleBox, steel, openings, false, false);
  blocks(root, 'Foundry furnace cores', simpleBox, fixtures.hot, hot, false, false);
  blocks(root, 'Foundry work-lamp lenses', simpleBox, fixtures.lamp, lamps, false, false);
  return blocks(root, 'Foundry gatehouse roof', simpleBox, steel, LEVEL_ROWS.roof, true, false);
}

// The arena camera never brings these set pieces close: a cargo pod is ~40-100 px on screen, a
// rack or gantry a few hundred. The set mounts the packages' authored LOD1 bodies (~40 % of the
// LOD0 triangles, same silhouette and materials), the way the whole-ship LOD picks LOD1 below 240 px.
// Pieces that never move are merged into one mesh per material (mountStaticChunksMerged).
const SET_PIECE_LOD = 'lod1';
const STATIC_PROP_LOD = 'lod1';
// The level's bay machines number in the dozens and are seen at 60-150 px: their LOD2 bodies keep
// the silhouettes and materials at about a third of LOD1's triangles.
const LEVEL_PROP_LOD = 'lod2';

function primitiveLod(primitive) {
  const tag = primitive && primitive.tags && primitive.tags.lod;
  if (tag) return String(tag).toLowerCase();
  const match = /LOD([012])[_-]/i.exec(String(primitive && primitive.name || ''));
  return match ? `lod${match[1]}` : null;
}

// One derived record per (source record, lod): the merged-geometry cache in visualFactory is keyed
// by record identity, so re-entering the Foundry reuses the merged buffers instead of minting new ones.
const lodRecords = new WeakMap();

/** The record re-expressed at one authored LOD (presented as lod0 so the merge path applies). */
export function recordAtLod(record, lod = SET_PIECE_LOD) {
  const primitives = record && Array.isArray(record.primitives) ? record.primitives : null;
  if (!primitives || !primitives.some((p) => primitiveLod(p) === lod)) return record;
  let byLod = lodRecords.get(record);
  if (!byLod) lodRecords.set(record, byLod = new Map());
  if (byLod.has(lod)) return byLod.get(lod);
  const picked = [];
  for (const primitive of primitives) {
    const level = primitiveLod(primitive);
    if (level === null) { picked.push(primitive); continue; }
    if (level !== lod) continue;
    picked.push({
      ...primitive,
      name: String(primitive.name || '').replace(/LOD[012]([_-])/i, 'LOD0$1'),
      tags: { ...(primitive.tags || {}), lod: 'lod0' },
    });
  }
  const derived = { ...record, primitives: picked };
  byLod.set(lod, derived);
  return derived;
}

function recordAtPreferredLod(record, preferredLod = STATIC_PROP_LOD) {
  const picked = recordAtLod(record, preferredLod);
  return picked !== record ? picked : recordAtLod(record, SET_PIECE_LOD);
}

function textureIdentityKey(texture) {
  if (!texture) return 'none';
  const sourceKey = texture.userData?.spacefaceSharedImageSourceKey
    || texture.source?.uuid
    || texture.image?.src
    || texture.uuid;
  return `${sourceKey}:${texture.wrapS}:${texture.wrapT}:${texture.channel || 0}`;
}

function staticMaterialKey(material) {
  if (!material || Array.isArray(material) || material.transparent || material.alphaTest > 0) return null;
  if (!material.isMeshStandardMaterial && !material.isMeshBasicMaterial
      && !material.isMeshPhongMaterial && !material.isMeshLambertMaterial) return null;
  const programKey = typeof material.customProgramCacheKey === 'function'
    ? String(material.customProgramCacheKey()) : '';
  const emissiveHex = material.emissive ? material.emissive.getHexString() : '000000';
  const emissiveIntensity = Number.isFinite(material.emissiveIntensity) ? material.emissiveIntensity : 0;
  const lampChannel = material.userData?.spacefaceLampBusChannel || material.userData?.lampBus || '';
  const role = material.userData?.spacefaceMaterialRole || '';
  const textures = [
    textureIdentityKey(material.map),
    textureIdentityKey(material.normalMap),
    textureIdentityKey(material.roughnessMap),
    textureIdentityKey(material.metalnessMap),
    textureIdentityKey(material.aoMap),
    textureIdentityKey(material.emissiveMap),
  ].join('/');
  const isLambert = material.isMeshLambertMaterial === true;
  return [
    material.type,
    programKey,
    isLambert ? '' : role,
    lampChannel,
    isLambert ? '0' : Number(material.roughness ?? 1).toFixed(3),
    isLambert ? '0' : Number(material.metalness ?? 0).toFixed(3),
    isLambert ? '0' : Number(material.envMapIntensity ?? 1).toFixed(3),
    material.dithering ? 1 : 0,
    material.flatShading ? 1 : 0,
    emissiveHex,
    emissiveHex === '000000' ? '0.000' : emissiveIntensity.toFixed(3),
    textures,
  ].join('|');
}

const _mergeVec = new THREE.Vector3();
const _mergeNormal = new THREE.Vector3();
const _mergeNormalMat = new THREE.Matrix3();

function mergeStaticChunkGeometries(chunks, bakeVertexColors) {
  const first = chunks[0].geometry;
  const candidateAttrs = ['position', 'normal', 'tangent', 'uv'];
  const attrNames = candidateAttrs.filter((name) => {
    const ref = first.getAttribute(name);
    if (!ref) return false;
    return chunks.every(({ geometry }) => {
      const a = geometry.getAttribute(name);
      return !!a && a.itemSize === ref.itemSize;
    });
  });
  if (!attrNames.includes('position')) return null;

  let vertexTotal = 0;
  let indexTotal = 0;
  for (const { geometry } of chunks) {
    const pos = geometry.getAttribute('position');
    if (!pos || pos.count <= 0) return null;
    // A package geometry whose CPU arrays were released after upload cannot be read back: leave
    // those pieces unmerged (they draw from their own GPU buffers through the fallback path).
    for (const name of attrNames) {
      const a = geometry.getAttribute(name);
      if (!a.array || a.array.length < a.count * a.itemSize) return null;
    }
    if (geometry.index && (!geometry.index.array || geometry.index.array.length < geometry.index.count)) return null;
    vertexTotal += pos.count;
    indexTotal += geometry.index ? geometry.index.count : pos.count;
  }
  if (vertexTotal <= 0 || vertexTotal > 2000000) return null;

  const out = {};
  for (const name of attrNames) {
    out[name] = new Float32Array(vertexTotal * first.getAttribute(name).itemSize);
  }
  if (bakeVertexColors) out.color = new Float32Array(vertexTotal * 3);
  const index = vertexTotal <= 65535 ? new Uint16Array(indexTotal) : new Uint32Array(indexTotal);

  let vOffset = 0;
  let iOffset = 0;
  for (const { geometry, matrix, material } of chunks) {
    const pos = geometry.getAttribute('position');
    const count = pos.count;
    const det = matrix.determinant();
    const flipWinding = det < 0;
    _mergeNormalMat.getNormalMatrix(matrix);

    for (const name of attrNames) {
      const a = geometry.getAttribute(name);
      const size = a.itemSize;
      const dst = out[name];
      for (let v = 0; v < count; v++) {
        const o = (vOffset + v) * size;
        if (name === 'position') {
          _mergeVec.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix4(matrix);
          dst[o] = _mergeVec.x; dst[o + 1] = _mergeVec.y; dst[o + 2] = _mergeVec.z;
        } else if (name === 'normal') {
          _mergeNormal.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix3(_mergeNormalMat).normalize();
          dst[o] = _mergeNormal.x; dst[o + 1] = _mergeNormal.y; dst[o + 2] = _mergeNormal.z;
        } else if (name === 'tangent' && size === 4) {
          _mergeNormal.set(a.getX(v), a.getY(v), a.getZ(v)).transformDirection(matrix);
          dst[o] = _mergeNormal.x; dst[o + 1] = _mergeNormal.y; dst[o + 2] = _mergeNormal.z;
          dst[o + 3] = flipWinding ? -a.getW(v) : a.getW(v);
        } else {
          for (let c = 0; c < size; c++) {
            dst[o + c] = c === 0 ? a.getX(v) : c === 1 ? a.getY(v) : c === 2 ? a.getZ(v) : a.getW(v);
          }
        }
      }
    }

    if (bakeVertexColors) {
      const tint = material.color;
      const r = tint ? tint.r : 1;
      const g = tint ? tint.g : 1;
      const b = tint ? tint.b : 1;
      const srcColor = geometry.getAttribute('color');
      const dst = out.color;
      for (let v = 0; v < count; v++) {
        const o = (vOffset + v) * 3;
        if (srcColor) {
          dst[o] = srcColor.getX(v) * r;
          dst[o + 1] = srcColor.getY(v) * g;
          dst[o + 2] = srcColor.getZ(v) * b;
        } else {
          dst[o] = r; dst[o + 1] = g; dst[o + 2] = b;
        }
      }
    }

    if (geometry.index) {
      const srcIdx = geometry.index;
      if (flipWinding) {
        for (let k = 0; k < srcIdx.count; k += 3) {
          index[iOffset + k] = srcIdx.getX(k) + vOffset;
          index[iOffset + k + 1] = srcIdx.getX(k + 2) + vOffset;
          index[iOffset + k + 2] = srcIdx.getX(k + 1) + vOffset;
        }
      } else {
        for (let k = 0; k < srcIdx.count; k++) index[iOffset + k] = srcIdx.getX(k) + vOffset;
      }
      iOffset += srcIdx.count;
    } else if (flipWinding) {
      for (let k = 0; k < count; k += 3) {
        index[iOffset + k] = vOffset + k;
        index[iOffset + k + 1] = vOffset + k + 2;
        index[iOffset + k + 2] = vOffset + k + 1;
      }
      iOffset += count;
    } else {
      for (let k = 0; k < count; k++) index[iOffset + k] = vOffset + k;
      iOffset += count;
    }
    vOffset += count;
  }

  const merged = new THREE.BufferGeometry();
  for (const name of attrNames) {
    merged.setAttribute(name, new THREE.BufferAttribute(out[name], first.getAttribute(name).itemSize));
  }
  if (bakeVertexColors) merged.setAttribute('color', new THREE.BufferAttribute(out.color, 3));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

// The integrated/software tier draws the hall's authored props on Lambert (one light response,
// no PBR IBL) instead of Standard. Lambert shades the same normal and AO maps as Standard, so
// the authored surface detail — the racks' ribs and fasteners, the pods' panel seams — survives
// the demotion; only roughness and metalness go, and these props are painted steel whose read is
// their normal/colour detail, not a highlight.
export function demoteStaticMaterialForIntegrated(material, own) {
  if (!material || !material.isMeshStandardMaterial || material.transparent || material.alphaTest > 0
      || material.userData?.spacefaceLampBusChannel || material.userData?.lampBus) {
    return material;
  }
  const next = own(new THREE.MeshLambertMaterial({
    color: material.color ? material.color.clone() : new THREE.Color(0xffffff),
    map: material.map || null,
    normalMap: material.normalMap || null,
    aoMap: material.aoMap || null,
    aoMapIntensity: Number.isFinite(material.aoMapIntensity) ? material.aoMapIntensity : 1,
    emissive: material.emissive ? material.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: material.emissiveMap || null,
    emissiveIntensity: Number.isFinite(material.emissiveIntensity) ? material.emissiveIntensity : 1,
    vertexColors: !!material.vertexColors,
    side: material.side,
    flatShading: !!material.flatShading,
    fog: material.fog !== false,
    dithering: !!material.dithering,
    name: material.name || '',
  }));
  if (next.normalMap && material.normalScale && material.normalScale.isVector2) {
    next.normalScale.copy(material.normalScale);
  }
  if (material.userData) next.userData = { ...material.userData };
  return next;
}

function coalesceMaterialBuckets(chunks, own, keepSingleInFallback = false, integratedTier = false) {
  const buckets = new Map();
  const fallback = [];
  const demoted = integratedTier ? new Map() : null;
  const demote = (material) => {
    if (!integratedTier || !material) return material;
    let cached = demoted.get(material);
    if (!cached) {
      cached = demoteStaticMaterialForIntegrated(material, own);
      demoted.set(material, cached);
    }
    return cached;
  };
  const mergePostDemote = integratedTier;
  for (const chunk of chunks) {
    const mat = mergePostDemote ? demote(chunk.material) : chunk.material;
    const key = staticMaterialKey(mat);
    if (!key || !chunk.geometry?.isBufferGeometry) {
      fallback.push(integratedTier ? { ...chunk, material: demote(chunk.material) } : chunk);
      continue;
    }
    let bucket = buckets.get(key);
    if (!bucket) { bucket = []; buckets.set(key, bucket); }
    bucket.push(mergePostDemote ? { ...chunk, material: mat } : chunk);
  }
  const merged = [];
  for (const bucket of buckets.values()) {
    const baseMaterial = bucket[0].material;
    const baseColorHex = baseMaterial.color ? baseMaterial.color.getHex() : 0xffffff;
    const hasDistinctColors = bucket.some((c) => (c.material.color ? c.material.color.getHex() : 0xffffff) !== baseColorHex);
    const hasAnyVertexColors = bucket.some((c) => !!c.geometry.getAttribute('color'));
    const bakeVertexColors = hasDistinctColors || hasAnyVertexColors;
    if (keepSingleInFallback && bucket.length === 1 && !bakeVertexColors) {
      const single = bucket[0];
      fallback.push(integratedTier ? { ...single, material: demote(single.material) } : single);
      continue;
    }
    const mergedGeometry = mergeStaticChunkGeometries(bucket, bakeVertexColors);
    if (!mergedGeometry) {
      for (const item of bucket) fallback.push(integratedTier ? { ...item, material: demote(item.material) } : item);
      continue;
    }
    own(mergedGeometry);
    let material = baseMaterial;
    if (bakeVertexColors && typeof baseMaterial.clone === 'function') {
      material = own(baseMaterial.clone());
      if (material.color) material.color.setHex(0xffffff);
      material.vertexColors = true;
      material.needsUpdate = true;
    }
    material = demote(material);
    merged.push({ name: bucket[0].name, geometry: mergedGeometry, material });
  }
  return { merged, fallback };
}

function mountStaticChunksMerged(root, chunks, own, integratedTier = false) {
  const { merged, fallback } = coalesceMaterialBuckets(chunks, own, false, integratedTier);
  for (const item of merged) {
    const mesh = new THREE.Mesh(item.geometry, item.material);
    mesh.name = 'Foundry static props';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    freezeStaticMatrix(mesh);
    root.add(mesh);
  }
  for (const item of fallback) {
    const mesh = new THREE.Mesh(item.geometry, item.material);
    mesh.name = item.name || 'Foundry static prop';
    mesh.applyMatrix4(item.matrix);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    freezeStaticMatrix(mesh);
    root.add(mesh);
  }
}

function mountPart(root, record, placements, name, batches, own, staticChunks = null, preferredLod = STATIC_PROP_LOD, integratedTier = false) {
  const model = new THREE.Group();
  model.name = name;
  const mountedRecord = recordAtPreferredLod(record, preferredLod);
  instantiatePackagedPrimitives(mountedRecord, model);
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) return false;
  const centre = bounds.getCenter(new THREE.Vector3());
  centre.y = bounds.min.y;
  const size = bounds.getSize(new THREE.Vector3());
  const pose = new THREE.Object3D();
  const anchor = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const moving = name === 'Foundry cargo';
  const poses = placements.map(({ x, y = FOUNDRY_DECK_Y, z, yaw = 0, fit, height }) => {
    const scale = fit / Math.max(size.x, size.y, size.z);
    pose.scale.set(scale, height && size.y > 0 ? height / size.y : scale, scale);
    pose.rotation.y = yaw;
    pose.position.set(x, y, z).sub(anchor.copy(centre).multiply(pose.scale).applyQuaternion(pose.quaternion));
    pose.updateMatrix();
    return pose.matrix.clone();
  });
  if (!moving && staticChunks) {
    for (const mesh of model.children) {
      mesh.updateMatrix();
      for (const poseMatrix of poses) {
        staticChunks.push({
          name,
          geometry: mesh.geometry,
          material: mesh.material,
          matrix: new THREE.Matrix4().multiplyMatrices(poseMatrix, mesh.matrix),
        });
      }
    }
    return model.children.length > 0 && poses.length > 0;
  }
  const localChunks = model.children.map((mesh) => {
    mesh.updateMatrix();
    return {
      name,
      geometry: mesh.geometry,
      material: mesh.material,
      matrix: mesh.matrix.clone(),
    };
  });
  const { merged, fallback } = coalesceMaterialBuckets(localChunks, own, true, integratedTier);
  const entries = [
    ...merged.map((item) => ({ ...item, primitive: null })),
    ...fallback.map((item) => ({ ...item, primitive: item.matrix })),
  ];
  for (const { geometry, material, primitive } of entries) {
    const batch = own(new THREE.InstancedMesh(geometry, material, placements.length));
    batch.name = name;
    batch.receiveShadow = true;
    // The authored kits contain fine ribs and fasteners. The structural silhouettes cast.
    batch.castShadow = false;
    if (moving) {
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.frustumCulled = false;
      batches.push({ batch, poses, primitive });
    } else {
      poses.forEach((poseMatrix, i) => batch.setMatrixAt(i, primitive ? matrix.multiplyMatrices(poseMatrix, primitive) : poseMatrix));
    }
    freezeStaticMatrix(batch);
    root.add(batch);
  }
  return entries.length > 0 && placements.length > 0;
}

function* createFoundrySetSteps(scene, {
  renderer, nocturne, loadPart = loadAuthoredPart, loadDeckTexture = null, gpu = null, shadows = true,
  requireAuthoredProps = false, signal,
} = {}) {
  if (requireAuthoredProps && !renderer) throw new Error('Foundry authored props require a renderer');
  const root = new THREE.Group();
  root.name = 'Foundry industrial deck';
  const integratedTier = gpu?.tier === 'integrated' || gpu?.tier === 'software';
  const cheapMat = integratedTier;
  const shareDeckProgram = cheapMat && !shadows;
  const center = { x: 0, z: 0 };
  const local = { x: 0, z: 0 };
  const resources = new Set();
  const own = resource => { resources.add(resource); return resource; };
  let disposed = false;
  const canLoadDeckTexture = loadDeckTexture !== null || (typeof document !== 'undefined' && typeof Image !== 'undefined');
  // The level's walls and machines are dark steel. The shared triplanar finish
  // (src/render/arenaSurface.js) is NOT applied here: measured in game (probe-diag2, a page hook
  // that recompiled the batch without it mid-run), the patched batch drew near-white while the
  // same batch unpatched drew the dark steel its instance colours ask for; an isolated three r186
  // page draws the patch correctly, so the in-game interaction is still to be found.
  const steel = own(cheapMat
    ? new THREE.MeshLambertMaterial({ color: 0xffffff })
    : new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.12, color: 0xffffff }));
  // A closed hall has no sky. The shared deep-space environment (normalised bright for hull
  // reflections) lit the level's dark steel near-white and pale blue; the level is lit only by its
  // key, its practicals and its pools, so the steel takes none of it.
  if (steel.isMeshStandardMaterial) steel.envMapIntensity = 0;
  // Floor paint is flat worn paint: no sheen, no panel seams, no sky.
  const paint = own(new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const floor = shareDeckProgram && !canLoadDeckTexture
    ? steel
    : own(cheapMat
      ? new THREE.MeshLambertMaterial({ color: 0xffffff })
      : new THREE.MeshPhongMaterial({ color: 0xffffff, specular: 0x252322, shininess: 19 }));
  const grout = own(new THREE.MeshLambertMaterial({ color: 0x252729 }));
  if (!shareDeckProgram) {
    useDeckShadowFilter(floor);
    useDeckShadowFilter(grout);
  }
  const fixtures = {
    hot: own(new THREE.MeshBasicMaterial({ color: new THREE.Color(FOUNDRY_LIGHT.furnaceCore).multiplyScalar(3.4) })),
    // Lenses sit in a dark housing (foundryLevelArchitecture's lamp rows) and read as warm glass,
    // not as a blown-out card: just above the paint ceiling, and the bloom carries the glow.
    lamp: own(new THREE.MeshBasicMaterial({ color: new THREE.Color(FOUNDRY_LIGHT.lampCore).multiplyScalar(1.15) })),
  };
  const box = machinedBoxGeometry();
  const simpleBox = own(buildSimpleBoxGeometry());
  const plateGeometry = own(buildDeckPlateGeometry());
  const foundation = buildDeck(root, grout, floor, simpleBox, plateGeometry);
  own(foundation.geometry);
  yield 'foundation';
  const deckTexturePath = 'assets/background/foundry-worn-steel-v2.png';
  let deckReady = null;
  if (loadDeckTexture) {
    deckReady = Promise.resolve().then(() => loadDeckTexture(deckTexturePath)).then(texture => {
      if (texture?.isTexture !== true) throw new Error('Foundry deck texture is unavailable');
      if (disposed) return texture.dispose();
      texture.colorSpace = THREE.SRGBColorSpace;
      floor.map = own(texture);
      floor.needsUpdate = true;
    });
  } else if (canLoadDeckTexture) {
    // Keep the original finish until the small shared surface image is ready; a failed
    // image load leaves the deck readable instead of installing an empty texture.
    const texture = own(new THREE.TextureLoader().load(deckTexturePath, () => {
      if (disposed) return;
      floor.map = texture;
      floor.needsUpdate = true;
    }));
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  fixtures.paint = paint;
  yield 'materials';
  const gateRoof = buildMachinery(root, steel, simpleBox, fixtures);
  yield 'machinery';
  // Light pools (additive) and scorch (dark) as flat decals over the plates: the floor reads warm
  // sodium pools on dark steel without a light per pool. One radial texture, two draws.
  const poolTexture = own(radialFalloffTexture());
  const poolGeometry = own(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const poolMaterial = own(new THREE.MeshBasicMaterial({
    map: poolTexture, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  poolMaterial.name = 'sf-foundry-light-pool';
  const scorchMaterial = own(new THREE.MeshBasicMaterial({
    map: poolTexture, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false,
  }));
  scorchMaterial.name = 'sf-foundry-scorch';
  const poolTones = { sodium: new THREE.Color(0xffa24a), furnace: new THREE.Color(0xff5a1c) };
  const poolRows = FOUNDRY_LEVEL_LIGHT_POOLS.map((p) => {
    const tint = poolTones[p.tone] || poolTones.sodium;
    const k = p.k * 0.3;
    return [p.x, FOUNDRY_POOL_Y, p.z, p.r * 2, 1, p.r * 2,
      new THREE.Color(tint.r * k, tint.g * k, tint.b * k).getHex()];
  });
  const pools = blocks(root, 'Foundry light pools', poolGeometry, poolMaterial, poolRows, false, false);
  pools.renderOrder = 2;
  const scorch = blocks(root, 'Foundry scorch', poolGeometry, scorchMaterial,
    FOUNDRY_LEVEL_SCORCH.map((p) => [p.x, FOUNDRY_POOL_Y - 0.2, p.z, p.r * 2, 1, p.r * 2, 0xffffff]), false, false);
  scorch.renderOrder = 2;
  root.add(foundation);
  for (const object of root.children) if (object.isInstancedMesh) own(object);
  yield 'level-rows';

  const blank = [0, 0, 0, 1, 1, 1, 0xffffff];
  const blankUncolored = [0, 0, 0, 1, 1, 1];
  const walls = own(blocks(root, 'Foundry bank foundations', box, steel,
    Array(BANK_CAPACITY * 9).fill(blank), true, true));
  const bankLenses = own(blocks(root, 'Foundry bank marker lenses', simpleBox, fixtures.lamp,
    Array(BANK_CAPACITY * 2).fill(blankUncolored), false, false));
  walls.count = bankLenses.count = 0;
  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const cargo = [];
  let elapsed = 0;
  let bankWave = null;
  const owner = 'foundry-arena-set';
  // Blast doors: two leaves (each with a chevron band) and two warning lamps per door, animated
  // in place from hall-local seats. One dynamic instanced draw for all leaves, one for all lamps.
  const doors = FOUNDRY_LEVEL_PLAN.doors.map(door => ({
    door, open: 0, target: 0, closeAt: 0, lampsAt: 0, top: doorTop(door),
  }));
  const gateDoor = doors.find(d => d.door.opening === true) || null;
  const leaves = own(blocks(root, 'Foundry blast door leaves', simpleBox, steel,
    Array(doors.length * 4).fill(blank), true, false));
  const doorLamps = own(blocks(root, 'Foundry blast door lamps', simpleBox, fixtures.lamp,
    Array(doors.length * 2).fill(blankUncolored), false, false));
  for (const mesh of [leaves, doorLamps]) {
    mesh.matrixAutoUpdate = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
  }
  const seenArrivals = new Set();
  let arrivalWave = null;
  let hallAnchorEntity = null;
  let hallFound = false;
  // A fixed set of practical lights: the hearth plus the sodium floods of each area. The lighting
  // director keeps its own bounded budget; the set's count never changes during a run.
  const lightSources = FOUNDRY_LEVEL_LIGHT_SPOTS.map(spot => spot.kind === 'furnace'
    ? { x: spot.x, y: FOUNDRY_DECK_Y + 18, z: spot.z, ...FOUNDRY_LIGHT.furnace,
      range: 260, intensity: FOUNDRY_LIGHT.furnace.intensity * 2.2 }
    : { x: spot.x, y: FOUNDRY_DECK_Y + 70, z: spot.z, ...FOUNDRY_LIGHT.workLamp,
      range: 300, intensity: FOUNDRY_LIGHT.workLamp.intensity * 2.6 });
  // Without the lighting director the scene's own light count is part of every program key, so
  // the fallback keeps three practicals (the hearth and two floods) and never more.
  const lights = (nocturne ? lightSources : lightSources.slice(0, 3)).map(({ color: tint, intensity, range, priority }, i) => {
    if (nocturne) return nocturne.createLight(`foundry-set:${i}`, 'point', {
      color: tint, intensity, range, priority, stationary: true,
    });
    const light = own(new THREE.PointLight(tint, intensity, range, 2));
    light.name = `Foundry practical ${i + 1}`;
    root.add(light);
    return light;
  });
  scene.add(root);
  yield 'lights';
  const active = () => !disposed && !signal?.aborted;
  const assetRoot = isReleaseAssetMode() ? RELEASE_PROP_ROOT : PROP_ROOT;
  const jobs = [
    ['place_conveyor_truss', CONVEYORS, 'Foundry conveyor truss', STATIC_PROP_LOD],
    ['place_container_rack', RACKS, 'Foundry panel racks', STATIC_PROP_LOD],
    ['place_maintenance_gantry', GANTRIES, 'Foundry maintenance gantries', STATIC_PROP_LOD],
    // The bays' authored machines (racks, gantries, conveyor trusses), at the camera's LOD, drawn
    // INSTANCED: one draw per prop primitive for all of them. (Merging them into the static chunk
    // pool failed whenever the package had released its CPU arrays, which left every primitive of
    // every placement a mesh of its own: +110 draw calls on the gate fight.)
    ['place_container_rack', LEVEL_ROWS.props.racks, 'Foundry bay racks', LEVEL_PROP_LOD, true],
    ['place_maintenance_gantry', LEVEL_ROWS.props.gantries, 'Foundry bay gantries', LEVEL_PROP_LOD, true],
    ['place_conveyor_truss', LEVEL_ROWS.props.trusses, 'Foundry bay conveyors', LEVEL_PROP_LOD, true],
    // The conveyor lines' cargo is the authored pod, not a flat painted box: the same body the
    // wing belts carry, instanced on the same six material leaves for every pod on the floor.
    ['place_cargo_pod_standard', LEVEL_ROWS.props.cargo, 'Foundry bay cargo', LEVEL_PROP_LOD, true],
    ['place_cargo_pod_standard', CONVEYORS.flatMap(belt => Array.from({ length: CRATES_PER_BELT }, () =>
      ({ x: belt.x, z: 0, y: FOUNDRY_DECK_Y + 1, yaw: belt.yaw, fit: 12 }))), 'Foundry cargo', STATIC_PROP_LOD],
  ];
  const propsReady = renderer ? Promise.all(jobs.map(async ([file, placements, name, preferredLod, instanced = false]) => {
    const record = await loadPart(`${assetRoot}${file}.glb`, {
      renderer, slot: 'place', optional: !requireAuthoredProps, signal,
      residencyOwner: owner, isResidencyOwnerActive: active,
    });
    return { record, placements, name, preferredLod, instanced };
  })).then((loaded) => {
    if (!active()) return;
    const staticChunks = [];
    for (const { record, placements, name, preferredLod, instanced } of loaded) {
      const mounted = record?.primitives?.length
        && mountPart(root, record, placements, name, cargo, own, instanced ? null : staticChunks, preferredLod, cheapMat);
      if (requireAuthoredProps && !mounted) throw new Error(`${name} did not mount authored geometry`);
    }
    if (staticChunks.length > 0) mountStaticChunksMerged(root, staticChunks, own, cheapMat);
  }) : Promise.resolve();
  const ready = deckReady ? Promise.all([propsReady, deckReady]).then(([props]) => props) : propsReady;

  function setBankBlock(batch, index, bank, x, y, z, width, height, depth, hex) {
    const { rot, pos } = bank;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    pose.position.set(pos.x - center.x + x * cos + z * sin, y, pos.z - center.z - x * sin + z * cos);
    pose.rotation.y = rot;
    pose.scale.set(width, height, depth);
    pose.updateMatrix();
    batch.setMatrixAt(index, pose.matrix);
    if (hex != null) batch.setColorAt(index, color.setHex(hex));
  }

  return {
    root, center, ready,
    installBanks(entities, wave = 0) {
      // 1) The hall: find its centre once from any live hall piece (pos minus hall-local seat).
      if (!hallFound || !hallAnchorEntity || hallAnchorEntity.alive === false) {
        hallFound = false;
        for (const entity of entities) {
          const id = entity?.data?.foundryHallPiece ? entity.data.roomToyId : null;
          const seat = id ? HALL_LOCAL.get(id) : null;
          if (!seat || entity.alive === false || !entity.pos) continue;
          center.x = entity.pos.x - seat.x;
          center.z = entity.pos.z - seat.z;
          hallAnchorEntity = entity;
          hallFound = true;
          // The level is the whole world in here: no sky, no space, nothing ducks into the floor.
          setBackdropSuppressed(owner, true);
          setCameraOccluderFloor(owner, FOUNDRY_DECK_Y);
          break;
        }
      }
      // 2) Blast doors: a pack arriving in a door's mouth grinds that door open.
      if (hallFound) {
        if (arrivalWave !== wave) { arrivalWave = wave; seenArrivals.clear(); }
        for (const entity of entities) {
          if (!entity || entity.type !== 'ship' || entity.alive === false || entity.data?.runCohort !== 'survival') continue;
          if (seenArrivals.has(entity.id)) continue;
          seenArrivals.add(entity.id);
          const lx = entity.pos.x - center.x;
          const lz = entity.pos.z - center.z;
          let best = null;
          let bestD = DOOR_ARRIVAL_REACH;
          for (const d of doors) {
            const dd = Math.hypot(lx - d.door.local.x, lz - d.door.local.z);
            if (dd < bestD) { bestD = dd; best = d; }
          }
          if (best) {
            if (best.target !== 1 && best.open < 0.001) best.lampsAt = elapsed;
            best.target = 1;
            best.closeAt = elapsed + DOOR_LAMP_S + DOOR_HOLD_S;
          }
        }
        // The gate door never shuts on a hull: it stands open while anything of the run is still in
        // the gatehouse bay or across its door plane (a boss takes seconds to clear it), and it
        // opens for the pilot flying up to it, so its leaves never close through a ship.
        if (gateDoor) {
          const door = gateDoor.door;
          let busy = false;
          let pilotOnly = true;
          for (const entity of entities) {
            if (!entity || entity.alive === false || !entity.pos) continue;
            const pilot = entity.isPlayer === true;
            if (!pilot && (entity.type !== 'ship' || entity.data?.runCohort !== 'survival')) continue;
            const r = Math.max(0, Number(entity.radius) || 0);
            const lx = entity.pos.x - center.x - door.local.x;
            const lz = entity.pos.z - center.z - door.local.z;
            const s = lx * door.normal.x + lz * door.normal.z;
            const a = lx * door.along.x + lz * door.along.z;
            const reach = pilot ? GATE_PILOT_REACH : r + GATE_CLEAR_MARGIN;
            if (s > reach || s < -2 * FOUNDRY_GATEHOUSE.hx - r || Math.abs(a) > FOUNDRY_GATEHOUSE.hz + r) continue;
            busy = true;
            if (!pilot) pilotOnly = false;
          }
          if (busy) {
            if (gateDoor.target !== 1 && gateDoor.open < 0.001) {
              // A hull arriving gets the warning beat; the pilot's own approach opens at once.
              gateDoor.lampsAt = pilotOnly ? elapsed - DOOR_LAMP_S : elapsed;
            }
            gateDoor.target = 1;
            gateDoor.closeAt = Math.max(gateDoor.closeAt, elapsed + DOOR_HOLD_S);
          }
        }
      }
      // 2b) The gatehouse roof lifts away while the pilot is inside the bay (the gate door opens
      // for the pilot, so the bay is a dark alcove the pilot may enter).
      if (hallFound) {
        let inBay = false;
        for (const entity of entities) {
          if (!entity || entity.isPlayer !== true || !entity.pos) continue;
          const lx = entity.pos.x - center.x;
          const lz = entity.pos.z - center.z;
          inBay = Math.abs(lx - FOUNDRY_GATEHOUSE.x) <= FOUNDRY_GATEHOUSE.hx + 8
            && Math.abs(lz - FOUNDRY_GATEHOUSE.z) <= FOUNDRY_GATEHOUSE.hz + 8;
          break;
        }
        gateRoof.visible = !inBay;
      }
      // 3) The round's own bank plates stand on foundations down to the floor.
      if (bankWave === wave) return false;
      const banks = [];
      for (const entity of entities) {
        if (!entity || entity.alive === false || entity.data?.roomKind !== 'plate' || entity.data.foundryHallPiece) continue;
        const id = entity.data.roomToyId;
        if (entity.data.roomSolidId && !entity.data.roomSolidId.startsWith(`survival-room-w${wave}-`)) continue;
        if (!id?.startsWith('foundry_plate_')) continue;
        banks.push(entity);
      }
      if (!hallFound && banks.length === 0) return false;
      bankWave = wave;
      let i = 0;
      let j = 0;
      for (const bank of banks.slice(0, BANK_CAPACITY)) {
        const shape = foundryPlateShape(bank);
        const { halfWidth: w, halfDepth: d, halfHeight: h } = shape;
        const height = -FOUNDRY_DECK_Y - h;
        setBankBlock(walls, i++, bank, 0, FOUNDRY_DECK_Y + height / 2, 0, w * 2, height, d * 2, 0x484d51);
        setBankBlock(walls, i++, bank, 0, -h - 2, 0, w * 2, 4, d * 2, 0x70573c);
        for (let panel = -2; panel <= 2; panel++) {
          setBankBlock(walls, i++, bank, panel * w * 0.36, FOUNDRY_DECK_Y + height * 0.55, d - 1, w * 0.29, height * 0.6, 2, 0x6a6862);
        }
        for (const edge of [-1, 1]) {
          setBankBlock(walls, i++, bank, edge * w * 0.88, -h - 8, d - 1, w * 0.13, 6, 2, 0xb18a41);
          setBankBlock(bankLenses, j++, bank, edge * w * 0.73, -h - 3, d, 4, 1.6, 1.2);
        }
      }
      walls.count = i;
      bankLenses.count = j;
      for (const mesh of [walls, bankLenses]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
      return true;
    },
    frame(dt, membrane) {
      elapsed += dt;
      if (membrane) membrane.toLocal(center, local);
      else { local.x = center.x; local.z = center.z; }
      root.position.set(local.x, 0, local.z);
      for (let i = 0; i < lights.length; i++) {
        const light = lights[i];
        const source = lightSources[i];
        light.position.set(source.x + (nocturne ? local.x : 0), source.y, source.z + (nocturne ? local.z : 0));
      }
      for (const { batch, poses, primitive } of cargo) {
        for (let i = 0; i < poses.length; i++) {
          const belt = CONVEYORS[Math.floor(i / CRATES_PER_BELT)];
          const phase = (elapsed * 11 + (i % CRATES_PER_BELT) * BELT_LENGTH / CRATES_PER_BELT) % BELT_LENGTH;
          matrix.copy(poses[i]);
          matrix.elements[14] += belt.z + (belt.x < 0 ? 1 : -1) * (phase - BELT_LENGTH / 2);
          batch.setMatrixAt(i, primitive ? matrix.multiply(primitive) : matrix);
        }
        batch.instanceMatrix.needsUpdate = true;
      }
      // Doors grind open over DOOR_OPEN_S, hold while packs keep coming, then grind shut.
      const step = dt / DOOR_OPEN_S;
      let li = 0;
      let ki = 0;
      for (const d of doors) {
        if (d.target === 1 && elapsed > d.closeAt) d.target = 0;
        // The lamps spin up first; the leaves only start to grind once they have warned.
        const warned = d.target === 1 && elapsed - d.lampsAt >= DOOR_LAMP_S;
        if (d.target === 1 ? warned : true) {
          d.open = d.target > d.open ? Math.min(1, d.open + step) : Math.max(0, d.open - step);
        }
        const eased = d.open * d.open * (3 - 2 * d.open);
        const door = d.door;
        const w = door.halfWidth;
        const h = d.top - FOUNDRY_DECK_Y - 8;
        const alongX = Math.abs(door.along.x) > 0.5;
        for (const s of [-1, 1]) {
          const slide = s * (w / 2 + eased * (w + 2));
          const px = door.local.x + door.along.x * slide + door.normal.x * 3;
          const pz = door.local.z + door.along.z * slide + door.normal.z * 3;
          pose.position.set(px, FOUNDRY_DECK_Y + h / 2, pz);
          pose.scale.set(alongX ? w + 1 : 5, h, alongX ? 5 : w + 1);
          pose.updateMatrix();
          leaves.setMatrixAt(li, pose.matrix);
          leaves.setColorAt(li++, color.setHex(LEVEL_COLORS.leaf));
          pose.position.set(px + door.normal.x * 2.6, FOUNDRY_DECK_Y + h * 0.42, pz + door.normal.z * 2.6);
          pose.scale.set(alongX ? w + 1 : 1, 7, alongX ? 1 : w + 1);
          pose.updateMatrix();
          leaves.setMatrixAt(li, pose.matrix);
          leaves.setColorAt(li++, color.setHex(LEVEL_COLORS.hazard));
        }
        // Warning lamps over the door blink while it moves or stands open.
        // Blinking while warning, moving or standing open; the warning beat blinks faster.
        const warning = d.target === 1 && d.open < 0.001;
        const lit = (d.open > 0.001 || warning) && Math.floor(elapsed * (warning ? 6 : 3)) % 2 === 0;
        for (const s of [-1, 1]) {
          pose.position.set(door.local.x + door.along.x * s * (w + 12) + door.normal.x * 6, d.top + 2,
            door.local.z + door.along.z * s * (w + 12) + door.normal.z * 6);
          pose.scale.set(lit ? 6 : 0.0001, lit ? 3 : 0.0001, lit ? 6 : 0.0001);
          pose.updateMatrix();
          doorLamps.setMatrixAt(ki++, pose.matrix);
        }
      }
      leaves.instanceMatrix.needsUpdate = true;
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
      doorLamps.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      setBackdropSuppressed(owner, false);
      setCameraOccluderFloor(owner, null);
      root.removeFromParent();
      root.traverse(object => { if (object.castShadow) object.castShadow = false; });
      if (nocturne) for (const light of lights) light.dispose();
      for (const resource of resources) resource.dispose();
      getAssetResidency(renderer)?.releaseOwner(owner, 'foundry-set-exit');
    },
  };
}


export function createFoundrySet(scene, options = {}) {
  const steps = createFoundrySetSteps(scene, options);
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}

/** Same construction, bounded behind the caller's frame slicer. Every yield point is a
 * authored phase boundary; the sync fallback above remains for the live event path. */
export async function createFoundrySetSliced(scene, options = {}, { yieldToMain = null } = {}) {
  const steps = createFoundrySetSteps(scene, options);
  const pace = typeof yieldToMain === 'function' ? yieldToMain : () => new Promise((resolve) => setTimeout(resolve, 0));
  let result = steps.next();
  while (!result.done) {
    await pace(result.value);
    result = steps.next();
  }
  return result.value;
}
