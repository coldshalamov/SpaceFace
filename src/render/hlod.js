// Stable station LOD ownership. Render-only: collision, physics, and gameplay radius stay unchanged.
import * as THREE from 'three';
import { attachLodState, LOD_THRESHOLDS } from './lod.js';

function stationVisualRadius(entity) {
  const data = entity && entity.data || {};
  for (const value of [data.visualRadius, data.dockRadius, data.stationRadius, entity && entity.radius]) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return Math.max(40, n);
  }
  return 72;
}

export function isFarDetailSurface(object) {
  if (!object || object.isMesh !== true) return false;
  const tags = (object.userData && object.userData.spacefaceTags) || {};
  if (tags.greeble || tags.decal || tags.navLight || tags.fan || tags.antenna) return true;
  const name = String(object.name || '');
  return /greeble|decal|navlight|nav_light|antenna|antennae|pennant|bunting/i.test(name);
}

/** Hide authored flourishes at LOD2 without swapping the station/place identity. */
export function applyProjectedDetailLod(root, level) {
  if (!root || typeof root.traverse !== 'function') return 0;
  const hide = level === 'lod2';
  let changed = 0;
  root.traverse((object) => {
    // At a few dozen pixels the opaque surfaces write their own depth more
    // cheaply than submitting the station a second time. Leave tier and
    // damage visibility to the authored bindings, including merged casters.
    if (object.userData?.spacefaceDepthRole === 'station-occluder') {
      const data = object.userData;
      if (level !== 'lod0' && data._stationDepthLayers === undefined) {
        data._stationDepthLayers = object.layers.mask;
        object.layers.disableAll();
      } else if (level === 'lod0' && data._stationDepthLayers !== undefined) {
        object.layers.mask = data._stationDepthLayers;
        delete data._stationDepthLayers;
      }
      return;
    }
    if (!isFarDetailSurface(object)) return;
    // A pool-adopted asteroid detail leaf keeps `visible=false` for the direct draw its
    // instanced chunk replaces; hlod then toggles the poolLeafVisible proxy flag the
    // pool's submit gate reads, preserving the same hide/show cycle.
    const pooled = object.userData.asteroidInstanceAdopted === true;
    const now = pooled ? object.userData.poolLeafVisible !== false : object.visible !== false;
    // `_hlodHidden` marks a hide WE made so restore can tell it apart from the owner's own
    // visibility: a node the owner hides at our first observation used to record
    // base=false and stay hidden at every later un-hide even after the owner showed it.
    // While we hold no hide, `now` IS the owner's state — refresh the base from it.
    const hlodHidden = object.userData._hlodHidden === true;
    if (hide) {
      if (hlodHidden) return;
      object.userData._hlodBaseVisible = now;
      if (!now) return;
      if (pooled) object.userData.poolLeafVisible = false;
      else object.visible = false;
      object.userData._hlodHidden = true;
      changed += 1;
    } else if (hlodHidden) {
      const next = object.userData._hlodBaseVisible !== false;
      if (now !== next) {
        if (pooled) object.userData.poolLeafVisible = next;
        else object.visible = next;
        changed += 1;
      }
      object.userData._hlodHidden = false;
    } else {
      object.userData._hlodBaseVisible = now;
    }
  });
  return changed;
}

// A chase camera can see through to the next sector. Its stations can be
// mounted and drawn long before the XZ presentation query first visits them.
// Track just those roots, handing each off at the first ordinary LOD write.
const distantStations = new WeakMap();
const stationClip = new THREE.Matrix4(), stationView = new THREE.Frustum(), stationSphere = new THREE.Sphere();
const viewCenter = new THREE.Vector3();

// Exact horizontal and vertical tangent spans of the station's bounding
// sphere. At the edge of a chase shot the sum of axial and lateral extents
// kept sites ten kilometres away on the medium tier.
function projectedStationDiameter(pos, r, camera, viewport) {
  const { x, y, z } = viewCenter.copy(pos).applyMatrix4(camera.matrixWorldInverse);
  const p = camera.projectionMatrix.elements;
  const sx = Math.abs(p[0]) * (viewport.width || viewport.height), sy = Math.abs(p[5]) * viewport.height;
  if (camera.isOrthographicCamera) return r * Math.max(sx, sy);
  if (-z <= r + camera.near) return Infinity;
  const span = z*z - r*r;
  return r * Math.max(sx * Math.sqrt(span + x*x), sy * Math.sqrt(span + y*y)) / span;
}

function watchStation(root) {
  let scene;
  function unbind() {
    if (!scene) return;
    const roots = distantStations.get(scene);
    roots.delete(root);
    if (!roots.size) {
      distantStations.delete(scene);
      delete scene.userData.updateDistantStations;
    }
    scene = null;
  }
  function bind() {
    if (!root.parent?.isScene) return;
    scene = root.parent;
    let roots = distantStations.get(scene);
    if (!roots) {
      roots = new Set();
      distantStations.set(scene, roots);
      scene.userData.updateDistantStations = (camera, viewport) => updateDistantStations(roots, camera, viewport);
    }
    roots.add(root);
  }
  root.addEventListener('added', bind);
  root.addEventListener('removed', unbind);
  bind();
  return unbind;
}

function updateDistantStations(roots, camera, viewport) {
  if (!camera?.isCamera || !(viewport?.height > 0)) return;
  camera.updateWorldMatrix(true, false);
  stationClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  stationView.setFromProjectionMatrix(stationClip, camera.coordinateSystem, camera.reversedDepth);
  for (const root of roots) {
    const data = root.userData;
    if (data._appliedLodLevel != null) {
      data.hlod.endDistantWatch();
      continue;
    }
    if (!root.visible || data.authoredAssetState !== 'authored') continue;
    const { hlod, visualBounds } = data;
    const size = visualBounds?.size;
    const center = visualBounds?.center;
    const hull = data.hull?.userData;
    // The gate fits inside its mast sweep. The empty corners of a yawed
    // bounding box can be twice as far out as the outer ring.
    let drawn = hlod.visualRadius;
    if (hull?.gateDistanceCut && hull.authoredWorldScale > 0) {
      drawn = Math.max(drawn, 57 * hull.authoredWorldScale);
    } else if (size) {
      drawn = Math.max(drawn, Math.hypot(size[0], size[1], size[2]) * .5
        + Math.hypot(center?.[0] || 0, center?.[1] || 0, center?.[2] || 0));
    }
    // Clip the same sphere we project. Empty box corners crossing the near
    // plane would otherwise promote a gate already behind the camera.
    if (!stationView.intersectsSphere(stationSphere.set(root.position, drawn))) continue;
    const diameter = projectedStationDiameter(root.position, drawn, camera, viewport);
    // The armoured circle covers about 80% of the mast-to-keel span.
    // The 21k-triangle medium ring still carries both platforms and all coils.
    const medium = hull?.gateDistanceCut ? 154 : LOD_THRESHOLDS.LOD1_BELOW;
    const previous = hlod.lastDetailLevel;
    const level = diameter < LOD_THRESHOLDS.LOD2_BELOW + (previous === 'lod2' ? 16 : 0) ? 'lod2'
      : diameter < medium + (previous && previous !== 'lod0' ? 25 : 0) ? 'lod1'
      : 'lod0';
    if (level !== previous) data.updateLod(level);
  }
}

/**
 * Keep one authored station/place root through every LOD request. Far LOD hides greebles, decals,
 * and nav lights so triangle/submit cost scales with projected size. A generic silhouette proxy
 * must not swap bodies.
 */
export function attachStationHlod(root, entity) {
  if (!root || !root.isObject3D || !entity) return root;
  if (entity.type !== 'station' && entity.type !== 'fx' && entity.type !== 'planet') return root;
  if (root.userData && root.userData.hlodAttached) return root;

  const radius = stationVisualRadius(entity);
  const innerUpdateLod = root.userData && root.userData.updateLod;
  root.userData = root.userData || {};
  root.userData.kind = entity.type === 'station' ? 'station' : 'place';
  root.userData.hlodAttached = true;
  root.userData.hlod = {
    target: entity.type === 'station' ? 'station' : 'place',
    visualRadius: radius,
    detailedVisible: 1,
    proxyVisible: 0,
    swapped: false,
    farDetailHidden: 0,
    proxyDisabledReason: 'stable-authored-identity',
  };
  // Mirror shipKit: far-detail traverse only when the band changes.
  let stationLodLevel = null;
  root.userData.updateLod = function updateStationStableLod(level) {
    if (level === stationLodLevel) return;
    stationLodLevel = level;
    if (typeof innerUpdateLod === 'function') innerUpdateLod(level);
    // Stations hold one LOD for seconds-to-minutes; the detail-hide traverse + per-node regex
    // only pays off when the level actually changes.
    if (level === root.userData.hlod.lastDetailLevel) return;
    root.userData.hlod.lastDetailLevel = level;
    const hidden = applyProjectedDetailLod(root, level);
    root.userData.hlod.farDetailHidden = hidden;
    root.userData.hlod.detailedVisible = level === 'lod2' ? 0 : 1;
  };
  attachLodState(root);
  if (entity.type === 'station' && root.userData.authoredAssetState) {
    root.userData.hlod.endDistantWatch = watchStation(root);
  }
  return root;
}

export function attachPlaceHlod(root, entity) {
  return attachStationHlod(root, entity);
}

/** Headless contract probe: station LOD requests preserve one stable detailed identity. */
export function runStationHlodContractProbe(THREE_NS = THREE) {
  const detailed = new THREE_NS.Group();
  detailed.name = 'ProbeStation';
  detailed.add(new THREE_NS.Mesh(
    new THREE_NS.BoxGeometry(1, 1, 1),
    new THREE_NS.MeshStandardMaterial({ color: 0x8899aa }),
  ));
  const entity = {
    type: 'station',
    factionId: 'faction_scn',
    radius: 72,
    data: { stationId: 'station_probe', dockRadius: 72 },
  };
  const wrapped = attachStationHlod(detailed, entity);
  const rootUuid = wrapped.uuid;
  const beforeMeshCount = countMeshes(wrapped);
  wrapped.userData.updateLod('lod2');
  const afterVisible = countVisibleMeshes(wrapped);
  return {
    hasLodState: !!(wrapped.userData.lod && typeof wrapped.userData.lod.resolve === 'function'),
    rootStableAtLod2: wrapped.uuid === rootUuid,
    detailedVisibleAtLod2: wrapped.visible !== false,
    detailedMeshCount: countMeshes(wrapped),
    visibleMeshCountAtLod2: afterVisible,
    beforeMeshCount,
    proxyMeshCount: countNamed(wrapped, 'HLOD_StationProxy'),
    farDetailHidden: Number(wrapped.userData.hlod && wrapped.userData.hlod.farDetailHidden) || 0,
    diagnostics: { ...(wrapped.userData.hlod || {}) },
  };
}

function countVisibleMeshes(root) {
  let count = 0;
  root.traverse((object) => { if (object.isMesh && object.visible !== false) count++; });
  return count;
}

function countMeshes(root) {
  let count = 0;
  root.traverse((object) => { if (object.isMesh) count++; });
  return count;
}

function countNamed(root, token) {
  let count = 0;
  root.traverse((object) => { if (String(object.name || '').includes(token)) count++; });
  return count;
}
