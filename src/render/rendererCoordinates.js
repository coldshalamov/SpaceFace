// Live renderer coordinates for the HUD, input and VFX. The camera and
// mesh matrices are frame-local. External callers use global XZ and CSS pixels.
import { Vector3, Quaternion } from 'three';
import { isChaseFlight } from '../core/flight/chaseFlight.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { createFlightPlaneProjection } from './flightPlaneProjection.js';

const projectFlightPlane = createFlightPlaneProjection();
const _pt = new Vector3();
const _w2sLocalXZ = { x: 0, z: 0 };
const _rayGlobalXZ = { x: 0, z: 0 };
const _rayLocalXZ = { x: 0, z: 0 };

function writePlaneXZ(out, x, z) {
  if (out && typeof out === 'object') {
    out.x = x;
    out.z = z;
    return out;
  }
  return { x, z };
}

function writeScreenProjection(out, x, y, onScreen, behind = false) {
  if (out && typeof out === 'object') {
    out.x = x;
    out.y = y;
    out.onScreen = onScreen;
    // Behind the camera the w<0 perspective divide MIRRORS x/y — consumers deriving an edge
    // direction from the raw signs land on the opposite screen edge without this flag.
    out.behind = behind;
    return out;
  }
  return { x, y, onScreen, behind };
}
const _socketGlobalXZ = { x: 0, z: 0 };
const SOCKET_WORLD_POS = new Vector3();
const SOCKET_WORLD_QUAT = new Quaternion();
const SOCKET_WORLD_SCALE = new Vector3();
const SOCKET_FORWARD = new Vector3();

// Replacing an authored kit or LOD clears the root's socket cache, including
// misses. The world matrix still follows animated mount points on every read.
function worldSocket(root, name) {
  if (!root) return null;
  const cache = root.userData.__socketCache ??= new Map();
  let socket = cache.get(name);
  if (socket === undefined) {
    socket = null;
    root.traverse(node => {
      if (!socket && node.name === name && node.userData?.spacefaceSocket) socket = node;
    });
    cache.set(name, socket);
  }
  socket?.updateWorldMatrix(true, false);
  return socket;
}

function globalSocketXZ(membrane) {
  return membrane ? membrane.toGlobal(SOCKET_WORLD_POS, _socketGlobalXZ) : SOCKET_WORLD_POS;
}

export const rendererCoordinates = {
  // The live CSS box of the canvas, read on resize edges only. Standalone
  // projectors may use it before init. Never read the host per point.
  _syncProjectionViewport() {
    const box = this._projectionViewport || (this._projectionViewport = { width: 0, height: 0 });
    const width = globalThis.window?.innerWidth, height = globalThis.window?.innerHeight;
    // A minimised window reports zero. Keep the last real box.
    if (width > 0 && height > 0) { box.width = width; box.height = height; }
    return box;
  },

  // Input also projects outside the render loop. Compare the actual pose,
  // parent and dirty flags on each call instead of caching by frame number.
  // A pivot or hand-driven matrix bypasses the cache. FOV is read live below.
  _syncProjectionCamera() {
    const cam = this.cam && this.cam.obj;
    if (!cam || !cam.position || !cam.quaternion || !cam.scale) return null;
    const pos = cam.position;
    const quat = cam.quaternion;
    const scale = cam.scale;
    const cache = this._w2sCamCache;
    if (
      cache
      && cache.cam === cam
      && cache.parent === cam.parent
      && cam.matrixWorldNeedsUpdate === false
      && cam.matrixAutoUpdate !== false
      && cam.matrixWorldAutoUpdate !== false
      && (cam.pivot === null || cam.pivot === undefined)
      && cache.px === pos.x && cache.py === pos.y && cache.pz === pos.z
      && cache.qx === quat.x && cache.qy === quat.y && cache.qz === quat.z && cache.qw === quat.w
      && cache.sx === scale.x && cache.sy === scale.y && cache.sz === scale.z
    ) return cam;
    cam.updateMatrixWorld();
    const next = cache || (this._w2sCamCache = {
      cam: null, parent: null,
      px: 0, py: 0, pz: 0,
      qx: 0, qy: 0, qz: 0, qw: 0,
      sx: 0, sy: 0, sz: 0,
    });
    next.cam = cam;
    next.parent = cam.parent;
    next.px = pos.x; next.py = pos.y; next.pz = pos.z;
    next.qx = quat.x; next.qy = quat.y; next.qz = quat.z; next.qw = quat.w;
    next.sx = scale.x; next.sy = scale.y; next.sz = scale.z;
    return cam;
  },

  // Accepts authoritative galactic-global XZ (and optional y); projects the frame-local point.
  // `out` is optional: hot per-frame callers may pass a reused { x, y, onScreen } record to avoid the
  // allocation; it is written in place and returned. Omitting it allocates, exactly as before.
  worldToScreen(v, out) {
    const cam = this._syncProjectionCamera();
    if (!cam) return writeScreenProjection(out, 0, 0, false);
    if (!v || !Number.isFinite(Number(v.x)) || !Number.isFinite(Number(v.z))) {
      return writeScreenProjection(out, 0, 0, false);
    }
    const membrane = this._frameMembrane;
    const local = membrane
      ? membrane.toLocal(v, _w2sLocalXZ)
      : v;
    const yWorld = Number.isFinite(v.y) ? v.y : 0;
    // Split Vector3.project at camera space. Keep the depth sign before
    // the perspective divide mirrors points behind the camera.
    _pt.set(local.x, yWorld, local.z).applyMatrix4(cam.matrixWorldInverse);
    const behind = _pt.z > 0;
    _pt.applyMatrix4(cam.projectionMatrix);
    if (!Number.isFinite(_pt.x) || !Number.isFinite(_pt.y) || !Number.isFinite(_pt.z)) {
      return writeScreenProjection(out, 0, 0, false, behind);
    }
    const { width, height } = this._projectionViewport || this._syncProjectionViewport();
    const x = (_pt.x * 0.5 + 0.5) * width;
    const y = (-_pt.y * 0.5 + 0.5) * height;
    const onScreen = !behind && _pt.z < 1 && Math.abs(_pt.x) <= 1 && Math.abs(_pt.y) <= 1;
    return writeScreenProjection(out, x, y, onScreen, behind);
  },

  // Plane pick returns authoritative galactic-global XZ (input systems keep global aimWorld).
  // `out` is an optional caller-owned {x,z} scratch; results are consumed synchronously so a
  // retained object is safe (membrane path already returns the shared _rayGlobalXZ scratch).
  raycastToPlane(ndc, out) {
    const cam = this._syncProjectionCamera();
    const hit = projectFlightPlane(cam, ndc, null, _rayLocalXZ, isChaseFlight(this.state));
    const g = hit && this._frameMembrane ? this._frameMembrane.toGlobal(hit, _rayGlobalXZ) : hit;
    const world = writePlaneXZ(out, g?.x ?? 0, g?.z ?? 0);
    if (Number.isFinite(hit?.y)) world.y = hit.y;
    else if ('y' in world) delete world.y;
    return world;
  },

  // Unit screen axes flattened onto flight's XZ plane. The real camera yaw carries the
  // transition and turn lag; the ship nose alone would jump controls ahead of the picture.
  screenToWorldDirection(axes, out) {
    const cam = this._syncProjectionCamera();
    if (!cam || !axes || !Number.isFinite(axes.x) || !Number.isFinite(axes.y)) return null;
    const m = cam.matrixWorld.elements;
    const length = Math.hypot(m[8], m[10]);
    if (length < 1e-8) return null;
    const forwardX = -m[8] / length, forwardZ = -m[10] / length;
    return writePlaneXZ(out, -forwardZ * axes.x + forwardX * axes.y,
      forwardX * axes.x + forwardZ * axes.y);
  },

  socketWorldPos(entityId, socketName) {
    const socket = worldSocket(this._meshes.get(entityId), socketName);
    if (!socket) return null;
    SOCKET_WORLD_POS.setFromMatrixPosition(socket.matrixWorld);
    const global = globalSocketXZ(this._frameMembrane);
    return { x: global.x, z: global.z };
  },

  // Authored composition metadata for VFX profile resolution (engine/weapon part IDs, ship def).
  entityMeshMeta(entityId) {
    const m = this._meshes.get(entityId);
    const e = this.state.entities && this.state.entities.get(entityId);
    if (!m && !e) return null;
    const ud = (m && m.userData) || {};
    const contract = ud.authoredRenderContract || ud.renderContract || null;
    const slots = ud.authoredSlots || (contract && contract.authoredSlots) || null;
    const shipDef = e && e.data && e.data.defId ? SHIP_BY_ID.get(e.data.defId) : null;
    return {
      slots,
      defId: e && e.data && e.data.defId || null,
      driveId: shipDef && shipDef.driveId || null,
      factionId: e && (e.factionId || (e.data && e.data.factionId)) || null,
      authoredState: ud.authoredAssetState || null,
    };
  },

  socketWorldPose(entityId, socketName) {
    const socket = worldSocket(this._meshes.get(entityId), socketName);
    if (!socket) return null;
    socket.matrixWorld.decompose(SOCKET_WORLD_POS, SOCKET_WORLD_QUAT, SOCKET_WORLD_SCALE);
    const dir = socket.userData?.forward;
    const isArray = Array.isArray(dir);
    const x = isArray ? dir[0] : dir?.x;
    const y = isArray ? dir[1] : dir?.y;
    const z = isArray ? dir[2] : dir?.z;
    SOCKET_FORWARD.set(
      Number.isFinite(x) ? x : 1,
      Number.isFinite(y) ? y : 0,
      Number.isFinite(z) ? z : 0,
    );
    if (SOCKET_FORWARD.lengthSq() < 1e-8) SOCKET_FORWARD.set(1, 0, 0);
    SOCKET_FORWARD.normalize().applyQuaternion(SOCKET_WORLD_QUAT).normalize();
    const globalXZ = globalSocketXZ(this._frameMembrane);
    return {
      x: globalXZ.x,
      y: SOCKET_WORLD_POS.y,
      z: globalXZ.z,
      forwardX: SOCKET_FORWARD.x,
      forwardY: SOCKET_FORWARD.y,
      forwardZ: SOCKET_FORWARD.z,
    };
  },
};
