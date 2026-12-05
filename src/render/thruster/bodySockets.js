// Body socket reader (lean frame E3): thruster nozzles from the body query, not from view objects.
//
// The fleet plume, RCS and bow-retro writers in vfx.js used to find their nozzles by walking each
// ship's view (root.traverse / getObjectByName) and composing every socket Object3D's matrixWorld.
// On the lean bodies path a crowd ship has no per-entity view: its hull is an instance-layer member,
// so the answer has to come from the body query instead (track B: bodyQuery.socketsOf). This file is
// the effects side of that seam: it asks the query, copies the answer into preallocated records the
// writers own, and reports "the query does not know this body" so the caller keeps today's view
// path. No THREE, no allocation after construction.
//
// THE CONTRACT the body query answers (track B builds the query; this is what effects read):
//
//   bodyQuery.socketsOf(id, role) -> null | undefined | ArrayLike<SocketPose>
//
//     null / undefined   the query does not know the body (or the role): the writer falls back to
//                        the view walk, exactly as before.
//     [] (length 0)      the body is known and authors no socket for that role: the writer uses its
//                        own census fallback (named socket helper, then allocator / hull-back pose).
//     [pose, ...]        the authored sockets, in the order below.
//
//   SocketPose (fields read; anything else is ignored):
//     x, y, z            socket origin in render-frame (scene) space: the same space as the socket
//                        Object3D's matrixWorld translation on the legacy path. The writers convert
//                        to galactic and spawn-local space themselves.
//     qx, qy, qz, qw     socket world rotation (render-frame space), as the matrixWorld would give.
//                        Both are the PRESENTED pose: body pose composed with presentation bank and
//                        pitch (shipMicroMotion rotates the hull child, not the root: turn bank,
//                        flinch, recoil, idle breath, sub-tumble) and every gimbal on the way (retro
//                        packs pitch and yaw on their own pivots). Body pose times a cooked local
//                        offset is NOT enough: a plume would sit off its nozzle whenever the hull
//                        banks. test/lean-effects-thrusters.test.mjs banks the hull per pose.
//     forward            the socket's AUTHORED LOCAL forward (userData.forward of the cooked socket:
//                        [x, y, z] or {x, y, z}), or null when the socket authors none. It is NOT
//                        pre-rotated: each writer applies its own default (plume [-1,0,0], retro
//                        x = 1, RCS none) and rotates by the quaternion, as on the legacy path.
//     retroIris          optional, a retro socket's userData.retroIris (passed through as is).
//
//   The query may reuse its own scratch between calls: this reader copies every pose before the
//   next socketsOf call, so the writers never alias a query's storage.
//
//   Roles (BODY_SOCKET_ROLES):
//     'plume'   drive nozzles, ordered: SOCKET_Engine_* (nozzle sort), else SOCKET_Trail_* (trail
//               sort), else drive-plume anchors. The same pick _trailSocketObjects makes.
//     'wake'    recorded-wake stations: SOCKET_Trail_*, else nozzles, else drive-plume anchors.
//     'rcs-bow-port' | 'rcs-bow-starboard' | 'rcs-stern-port' | 'rcs-stern-starboard'
//               corner RCS quads (SOCKET_RCS_Bow_Port ... SOCKET_RCS_Stern_Starboard).
//     'retro-port' | 'retro-starboard'
//               bow retro pair (SOCKET_Retro_Port | SOCKET_Retro_Left, SOCKET_Retro_Starboard |
//               SOCKET_Retro_Right).
//   The rcs/retro role names are THRUSTER_ROLES values, so an allocator firing's role is the key.

export const BODY_SOCKET_ROLES = Object.freeze({
  PLUME: 'plume',
  WAKE: 'wake',
  RCS_BOW_PORT: 'rcs-bow-port',
  RCS_BOW_STARBOARD: 'rcs-bow-starboard',
  RCS_STERN_PORT: 'rcs-stern-port',
  RCS_STERN_STARBOARD: 'rcs-stern-starboard',
  RETRO_PORT: 'retro-port',
  RETRO_STARBOARD: 'retro-starboard',
});

const ROLE_LIST = Object.freeze(Object.values(BODY_SOCKET_ROLES));

/** Most poses kept per role (the fleet writes at most 4 plume sockets per ship). */
export const BODY_SOCKET_SLOTS = 8;

/** Legacy _rcsSocketObjects cache property for an rcs/retro role (null for plume/wake/unknown). */
export const LEGACY_RCS_SOCKET_KEY = Object.freeze({
  'rcs-bow-port': 'bowPort',
  'rcs-bow-starboard': 'bowStarboard',
  'rcs-stern-port': 'sternPort',
  'rcs-stern-starboard': 'sternStarboard',
  'retro-port': 'retroPort',
  'retro-starboard': 'retroStarboard',
});

/** A reader-owned pose record. `isBodySocketPose` is how the writers tell it from an Object3D. */
export function createBodySocketPose() {
  return {
    isBodySocketPose: true,
    x: 0, y: 0, z: 0,
    qx: 0, qy: 0, qz: 0, qw: 1,
    forward: null,
    retroIris: undefined,
    _forwardStore: [0, 0, 0],
  };
}

export function isBodySocketPose(socket) {
  return !!(socket && socket.isBodySocketPose === true);
}

/** The authored local forward of a socket object or a pose record (raw: callers apply defaults). */
export function socketAuthoredForward(socket) {
  if (!socket) return undefined;
  if (socket.isBodySocketPose === true) return socket.forward;
  return socket.userData && socket.userData.forward;
}

/** retroIris of a socket object or a pose record. */
export function socketRetroIris(socket) {
  if (!socket) return undefined;
  if (socket.isBodySocketPose === true) return socket.retroIris;
  return socket.userData && socket.userData.retroIris;
}

function num(value) {
  return typeof value === 'number' ? value : Number(value);
}

function copyPose(dst, src) {
  dst.x = num(src.x); dst.y = num(src.y); dst.z = num(src.z);
  const qw = src.qw;
  if (qw === undefined || qw === null) {
    dst.qx = 0; dst.qy = 0; dst.qz = 0; dst.qw = 1;
  } else {
    dst.qx = num(src.qx); dst.qy = num(src.qy); dst.qz = num(src.qz); dst.qw = num(qw);
  }
  const f = src.forward;
  if (f === undefined || f === null) {
    dst.forward = null;
  } else {
    // Copy the values (never the query's array): non-finite entries stay non-finite so each
    // writer's own default applies exactly as it does for a socket object's userData.forward.
    const store = dst._forwardStore;
    if (Array.isArray(f) || ArrayBuffer.isView(f)) {
      store[0] = f[0]; store[1] = f[1]; store[2] = f[2];
    } else {
      store[0] = f.x; store[1] = f.y; store[2] = f.z;
    }
    dst.forward = store;
  }
  dst.retroIris = src.retroIris;
}

/**
 * Reader over an injected body query. One preallocated pose list per role, so a writer holding the
 * bow-port answer is not overwritten by the bow-starboard ask, and nothing allocates per frame.
 */
export function createBodySocketReader({ slots = BODY_SOCKET_SLOTS } = {}) {
  const lists = new Map();
  for (const role of ROLE_LIST) {
    const list = [];
    const pool = [];
    for (let i = 0; i < slots; i++) pool.push(createBodySocketPose());
    lists.set(role, { list, pool });
  }
  const stats = { asks: 0, answered: 0, unknown: 0, faults: 0 };

  /**
   * Ask `query` for `id`'s sockets in `role`. Returns the reader-owned list (valid until the next
   * read of the same role), or null when the query cannot answer (caller keeps the view path).
   */
  function read(query, id, role) {
    if (!query || typeof query.socketsOf !== 'function' || id === undefined || id === null) return null;
    const slot = lists.get(role);
    if (!slot) return null;
    stats.asks++;
    let answer;
    try {
      answer = query.socketsOf(id, role);
    } catch (err) {
      if (stats.faults++ === 0 && typeof console !== 'undefined') {
        console.warn('[bodySockets] bodyQuery.socketsOf threw; thrusters fall back to the view path', err);
      }
      return null;
    }
    if (answer === null || answer === undefined || typeof answer.length !== 'number') {
      stats.unknown++;
      return null;
    }
    const { list, pool } = slot;
    const n = Math.min(pool.length, answer.length | 0);
    let w = 0;
    for (let i = 0; i < n; i++) {
      const src = answer[i];
      if (!src) continue;
      copyPose(pool[w], src);
      list[w] = pool[w];
      w++;
    }
    list.length = w;
    stats.answered++;
    return list;
  }

  return { read, stats, roles: ROLE_LIST };
}
