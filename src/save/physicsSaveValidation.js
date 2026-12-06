// The one gate for the save envelope's `data.physics` section (I26). Import-free and self-contained:
// saveWorker.js carries a verbatim copy of this function inside its worker source string, and
// test/save-physics-body-records.test.mjs pins the two together.
//
// Shapes that pass:
//   null / undefined / { anchoredRecoil }       entity-side recoil only (and every v1.. envelope)
//   schema 5  (owner.exportBodyRecords())       checked field by field below, O(bodies)
//   schema 1 / 3 / 4 (retired solver snapshot)   plain-data bounds only; the loader reads their
//                                               per-body fields and never decodes the snapshot
// Every shape must be acyclic plain data with no accessors, no foreign prototypes and finite numbers.
export function validatePhysicsSavePayload(payload) {
  const fail = reason => ({ ok: false, reason: 'physics_save_' + reason });
  const own = (o, k) => Object.getOwnPropertyDescriptor(o, k);
  if (payload == null) return { ok: true, legacy: true };
  if (typeof payload !== 'object' || Array.isArray(payload)) return fail('shape');
  const schemaDescriptor = own(payload, 'schema');
  if (schemaDescriptor && !('value' in schemaDescriptor)) return fail('accessor');
  const schema = schemaDescriptor ? schemaDescriptor.value : undefined;
  if (schema !== 4 && own(payload, 'attestations')) return fail('mixed_format');
  const MAX_NODES = 200000, MAX_CHARS = 12 * 1024 * 1024, MAX_BODIES = 2048;
  let nodes = 0, chars = 0;
  const active = new Set();
  function visit(v, depth) {
    if (++nodes > MAX_NODES) throw Error('nodes');
    if (depth > 62) throw Error('depth');
    if (v === null || typeof v === 'boolean') return;
    if (typeof v === 'string') { chars += v.length; if (chars > MAX_CHARS) throw Error('bytes'); return; }
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw Error('type'); return; }
    if (typeof v !== 'object') throw Error('type');
    if (active.has(v)) throw Error('cycle');
    const array = Array.isArray(v), proto = Object.getPrototypeOf(v);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) throw Error('prototype');
    const keys = Reflect.ownKeys(v);
    if (keys.some(k => typeof k !== 'string')) throw Error('symbol');
    if (array ? (v.length > 50000 || keys.length !== v.length + 1) : keys.length > 50000) throw Error('collection');
    active.add(v);
    for (const k of keys) {
      if (array && k === 'length') continue;
      const d = own(v, k);
      if (!d || !('value' in d) || !d.enumerable || k === '__proto__' || k === 'constructor' || k === 'prototype') throw Error('descriptor');
      if (!array) chars += k.length;
      visit(d.value, depth + 1);
    }
    active.delete(v);
  }
  try { visit(payload, 0); } catch (error) { return fail(error.message || 'invalid'); }
  if (schema !== 5) {
    if (schema === 3 || schema === 4) {
      const bodies = payload.bodies;
      if (bodies != null && (typeof bodies !== 'object' || Array.isArray(bodies) || Object.keys(bodies).length > MAX_BODIES)) return fail('count');
    }
    return { ok: true, legacy: true };
  }
  const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const num = v => typeof v === 'number' && Number.isFinite(v);
  const nat = v => Number.isSafeInteger(v) && v >= 0;
  const only = (o, allowed) => Object.keys(o).every(k => allowed.includes(k));
  if (!only(payload, ['schema', 'backend', 'tick', 'accumulator', 'frameOrigin', 'frameOriginSeq', 'bodyOrder', 'bodies', 'anchoredRecoil', 'coreFlightAttitude'])) return fail('shape');
  if (payload.backend !== 'rapier-dynamic' || !nat(payload.tick) || !num(payload.accumulator) || payload.accumulator < 0
    || !nat(payload.frameOriginSeq) || !isObject(payload.frameOrigin) || !num(payload.frameOrigin.x) || !num(payload.frameOrigin.z)) return fail('header');
  const order = payload.bodyOrder, bodies = payload.bodies;
  if (!Array.isArray(order) || !isObject(bodies)) return fail('shape');
  if (order.length > MAX_BODIES || Object.keys(bodies).length !== order.length || new Set(order).size !== order.length) return fail('count');
  const allowed = ['x', 'z', 'vx', 'vz', 'yaw', 'wy', 'sleeping', 'sleepAllowed', 'sourceLife', 'entityType', 'stableKey', 'isPlayer', 'massScale', 'inertiaScale', 'tumble', 'contactEpisode', 'floor'];
  for (const id of order) {
    const d = typeof id === 'string' ? own(bodies, id) : null;
    if (!d) return fail('body_order');
    const row = d.value;
    if (!isObject(row) || !only(row, allowed)) return fail('body_shape');
    if (!['x', 'z', 'vx', 'vz', 'yaw', 'wy'].every(k => num(row[k])) || typeof row.sleeping !== 'boolean') return fail('body_state');
    if (!(row.sleepAllowed === null || typeof row.sleepAllowed === 'boolean')) return fail('body_state');
    if (!(row.sourceLife === null || nat(row.sourceLife))) return fail('body_state');
    if (!(row.entityType === undefined || (typeof row.entityType === 'string' && row.entityType.length <= 80))
      || !(row.stableKey === undefined || (typeof row.stableKey === 'string' && row.stableKey.length <= 240))) return fail('body_state');
    if (row.isPlayer !== undefined && row.isPlayer !== true) return fail('body_state');
    if (row.tumble !== undefined && row.tumble !== true) return fail('body_state');
    for (const k of ['massScale', 'inertiaScale']) if (row[k] !== undefined && !(num(row[k]) && row[k] > 0)) return fail('body_state');
    const c = row.contactEpisode;
    if (c !== undefined) {
      if (!isObject(c) || !only(c, ['lastTick', 'cumulativeDeltaV', 'impulseAgeTicks'])
        || !(c.lastTick === null || nat(c.lastTick)) || !num(c.cumulativeDeltaV) || c.cumulativeDeltaV < 0
        || (c.impulseAgeTicks !== undefined && !nat(c.impulseAgeTicks))) return fail('contact_episode');
    }
    const f = row.floor;
    if (f !== undefined) {
      if (!isObject(f) || !only(f, ['y', 'vy', 'q', 'w']) || !num(f.y) || !num(f.vy)
        || !Array.isArray(f.q) || f.q.length !== 4 || !f.q.every(num)
        || !Array.isArray(f.w) || f.w.length !== 3 || !f.w.every(num)) return fail('floor');
    }
  }
  return { ok: true, legacy: false };
}
