// The open pit below the Ceres flare rack. The shop resolves the stationary
// key and occlusion, including the light through the truss, before packing.
// A single read-only vertex buffer serves every visit. No flight colliders.
import * as THREE from 'three';
import { globalToFrame } from '../core/coordinates.js';
import { getReadyRockSurfaceTextures } from './rockSurfaceLibrary.js';
import { dedupError } from '../core/warnDedup.js';
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { SECTOR_ANCHORS } from '../data/sectorAnchors.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';

export const CUT_SECTOR = 'sector_ceres_belt';
const CUT = 'assets/background/ceres-cut.bin';
const Q = 16;
let request;

export function openCeresCut(bytes) {
  const head = new Int16Array(bytes, 0, 6);
  const count = head[1] & 65535, end = 12 + count * 16;
  if (head[0] !== 6 || !count || end >= bytes.byteLength || (bytes.byteLength - end) % 6) {
    throw new Error('Invalid Ceres underlay');
  }
  const data = new THREE.InterleavedBuffer(new Int16Array(bytes, 12, count * 8), 8);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(data, 3, 0));
  geometry.setAttribute('color', new THREE.InterleavedBufferAttribute(data, 3, 3, true));
  geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(data, 2, 6, true));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes, end), 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3().fromArray(head, 2), head[5] & 65535);
  return geometry;
}

// A jump lease and a direct Continue may request the same destination.
// Keep only the packed bytes between visits. The GPU buffer belongs to the visit.
export function prepareCeresCut(id) {
  if (id !== CUT_SECTOR || typeof document === 'undefined'
      || typeof DecompressionStream !== 'function') return null;
  if (!request) {
    request = fetch(runtimeAssetUrl(CUT, import.meta.url), {
      priority: 'low', signal: globalThis.AbortSignal?.timeout?.(20000),
    })
      .then(response => {
        if (!response.ok) throw new Error('Ceres underlay ' + response.status);
        return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      })
      .catch(error => {
        request = null;
        dedupError('ceres-cut.load', '[background] Ceres mine unavailable', error);
        return null;
      });
  }
  return request;
}

export function placeCeresCut(cut, frameOrigin) {
  // A direct resume can place the cut before the common rock finishes
  // decoding. Take its ready texture on the first eligible placement.
  const paint = cut.mesh.material;
  if (!paint.map) {
    const map = getReadyRockSurfaceTextures()?.baseColor;
    if (map) {
      paint.map = map;
      paint.color.setRGB(4.5, 7.35, 11.25);
      paint.needsUpdate = true;
    }
  }
  const x = frameOrigin?.x ?? 0, z = frameOrigin?.z ?? 0;
  if (x === cut.origin.x && z === cut.origin.z) return;
  cut.origin.x = x;
  cut.origin.z = z;
  const local = globalToFrame(cut.anchor, cut.origin, cut.position);
  cut.mesh.position.set(local.x, 0, local.z);
  cut.mesh.updateMatrix();
}

// +S runs down the mining lane. +T is across it. The flare rack was built
// on the inside face, 123 units from the middle of the broken span.
export function createCeresCut(geometry, material, frameOrigin) {
  const rack = SECTOR_ANCHORS[CUT_SECTOR].pois.find(p => p.id === 'poi_ceres_flare_rack');
  const anchor = sectorLocalToGlobalForSector(rack.pos, CUT_SECTOR);
  anchor.x += 123;
  anchor.z -= 35;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Ceres / Shaft 06';
  mesh.rotation.y = Math.atan2(1850, 2970);
  mesh.scale.setScalar(1 / Q);
  mesh.matrixAutoUpdate = false;
  const cut = { mesh, anchor, position: { x: 0, z: 0 }, origin: { x: NaN, z: NaN } };
  placeCeresCut(cut, frameOrigin);
  return cut;
}

export function disposeCeresCut(cut) {
  if (!cut || cut.disposed) return;
  cut.disposed = true;
  cut.mesh.removeFromParent();
  cut.mesh.material.dispose();
  cut.mesh.geometry.dispose();
}
