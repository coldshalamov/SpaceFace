import { askForNativePose, physicsBodyNativeReady } from '../core/physicsAuthority.js';

const finite = Number.isFinite;
const finite3 = v => finite(v.x) && finite(v.y) && finite(v.z);

// The solve skips reading back a sleeping body. It has not moved, so its last read still stands.
export const bodyReadCurrent = (record, tick) => record._postStepReadTick === tick
  || !!(record._postStepSleepSkip && record.body.isSleeping());

// A moving service can only arrive on a recent solve with every original
// collider still attached. A fixed seam face needs no dynamic readback.
export function nativeJobPose(state, registry, entity, allowFixed = false) {
  askForNativePose(entity, state.simTime);
  const physics = registry?.get('physics'), native = physics?._sg02;
  const row = native?.records?.get(entity.id), body = row?.body;
  if (physics?._nativeRestorePending || physics?._nativeRestoreDeferred || !physicsBodyNativeReady(entity)
    || row?.entity !== entity || !body || !Number.isInteger(native._simTick)
    || state.tick - native._simTick < 0 || state.tick - native._simTick > 2) return null;
  try {
    if (!body.isEnabled() || native.world.getRigidBody(body.handle) !== body
      || !row.colliders?.length || body.numColliders() !== row.colliders.length) return null;
    if (!bodyReadCurrent(row, native.tick) && !(allowFixed && row.spec.dynamic === false)) return null;
    for (let i = 0; i < row.colliders.length; i++) {
      const c = row.colliders[i];
      if (!c.isEnabled() || body.collider(i) !== c || native.world.getCollider(c.handle) !== c
        || c.parent() !== body) return null;
    }
    const p = body.translation(), v = body.linvel(), w = body.angvel(), q = body.rotation();
    if (!finite3(p) || !finite3(v) || !finite3(w) || !finite3(q) || !finite(q.w)) return null;
    const origin = native._frameOrigin;
    return { pos: { x: p.x + (origin ? origin.x : 0), z: p.z + (origin ? origin.z : 0) },
      vel: { x: v.x, z: v.z } };
  } catch { return null; }
}
