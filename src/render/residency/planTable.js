// One owner for residency deadlines (the four deadline classes and the one frame wallet) and
// the table of resource lifecycle states and Plans.
//
// A Plan is a key set with a deadline class and an `until` state, made from a manifest level
// stack, never from a live scan. The table owns only the lifecycle state per key and Plan
// membership; owners and bytes are read through the injected `registry` port over
// assetResidency, never copied, so there is one refcount. A row never carries owners or bytes.

import {
  FORCED_FRAME_BUDGET_MS, PACED_FRAME_BUDGET_MS,
  forcedFrameSpend, noteForcedFrameSpend, notePacedFrameSpend, pacedFrameSpend,
} from '../../core/pacedSlice.js';

/**
 * What a loader leg may spend of the one frame, by how soon the player needs its result.
 *  - BLOCKING: the veil is up and the player waits; the per-turn allowance is unbounded (each leg
 *    still yields after every file and keeps its own slice cap), but the spend is still debited so
 *    non-veiled lanes see it.
 *  - GLASS: needed inside the first seconds of sight; the forced wallet's allowance.
 *  - RUNWAY: a jump charge, crossing, recovery or mission destination; the paced wallet.
 *  - BACKGROUND: everything else; the paced wallet.
 */
export const DEADLINE_CLASS = Object.freeze({ BLOCKING: 'BLOCKING', GLASS: 'GLASS', RUNWAY: 'RUNWAY', BACKGROUND: 'BACKGROUND' });
const DEADLINE_RANK = Object.freeze({ BACKGROUND: 0, RUNWAY: 1, GLASS: 2, BLOCKING: 3 });

/**
 * The one frame wallet every loader leg reads. The ledger itself is the leaf in core/pacedSlice.js
 * (the event bus and the title read it and may not import render); this decides how much of it each
 * deadline class may spend. The four ledger functions are injectable so a test uses a fake ledger.
 * A lane that gets 0 still does its minimum item, so nothing starves and nothing waits for a frame
 * it cannot get.
 */
export function createFrameWallet({
  paced = pacedFrameSpend, forced = forcedFrameSpend,
  notePaced = notePacedFrameSpend, noteForced = noteForcedFrameSpend,
} = {}) {
  return {
    allowanceMs(deadlineClass) {
      if (deadlineClass === DEADLINE_CLASS.BLOCKING) return Infinity;
      if (deadlineClass === DEADLINE_CLASS.GLASS) return Math.max(0, FORCED_FRAME_BUDGET_MS - forced());
      return Math.max(0, PACED_FRAME_BUDGET_MS - paced());
    },
    spend(ms, deadlineClass) {
      if (deadlineClass === DEADLINE_CLASS.GLASS) noteForced(ms);
      else notePaced(ms);
    },
  };
}

// A file can finish decoding long before any renderer exists. Upload and link
// are independent facts about a device layout, never ranks above DECODED.
export const RESOURCE_STATE = Object.freeze({
  REQUESTED: 'REQUESTED', DECODED: 'DECODED', FAILED: 'FAILED',
});
const STATE_RANK = Object.freeze({ REQUESTED: 1, DECODED: 2 });
const DEFAULT_PLAN_FILE_BYTES = 1.3 * 1024 * 1024;

// A device generation owns no Three resources. Geometry and material retirement
// retire their rows too. Two instances can share a link but never an instance
// buffer, and even identical static draws need their own fitted attachment.
function createGpuGeneration() {
  const layouts = new WeakMap();
  const buffers = new WeakMap();
  const attachments = new WeakMap();
  let live = true;

  function layout(geometry, material, key) {
    let materials = layouts.get(geometry);
    if (!materials) layouts.set(geometry, materials = new WeakMap());
    let variants = materials.get(material);
    if (!variants) materials.set(material, variants = new Map());
    let row = variants.get(key);
    if (!row) {
      row = { linked: false, uploads: new WeakSet() };
      variants.set(key, row);
    }
    return row;
  }

  function ready({ row, buffer }) {
    return live && row.linked && row.uploads.has(buffer);
  }

  function attach(entry, leaf, life, input) {
    if (!ready(entry) || !life.current(leaf) || !input) return false;
    attachments.set(leaf, { row: entry.row, life, input });
    return true;
  }

  function attached(entry, leaf, input) {
    const stamp = attachments.get(leaf);
    return !!stamp && stamp.row === entry.row && ready(entry)
      && stamp.life.current(leaf) && stamp.input === input;
  }

  return {
    get live() { return live; },
    retire() { live = false; },
    layout, ready, attach, attached,
    hasBuffer(resource, identity) { return live && buffers.has(resource) && buffers.get(resource) === identity; },
    noteBuffer(resource, identity) { if (live) buffers.set(resource, identity); },
    noteLinked({ row }) { if (live) row.linked = true; },
    noteUploaded({ row, buffer }) { if (live) row.uploads.add(buffer); },
  };
}

/**
 * The one table of resource lifecycle states, and the Plans (a key set with a deadline class, made
 * from a manifest level stack, never from a live scan) that ask whether a load is finished.
 *
 * The table owns exactly what nothing else has: the lifecycle state per key and Plan membership.
 * Owners and bytes are read through the injected `registry` port ({ ownerCount, bytes, has }) over
 * assetResidency, never copied, so there is one refcount. A row never carries owners or bytes.
 *
 * R27: `gate` is a read; nothing here releases a key because a Plan was cancelled (a cancelled Plan
 * drops its claims, the keys it finished stay cached and evictable); a FAILED key never holds a
 * gate.
 */
export function createResidencyPlanTable({ registry = null, fileBytesEstimate = DEFAULT_PLAN_FILE_BYTES } = {}) {
  let gpu = createGpuGeneration();
  const rows = new Map(); // key -> { state }
  const plans = new Set();
  const keysBySector = new Map(); // sectorId -> Set<key> (what the sector's loads and casts decoded)
  let planMisses = 0;
  const norm = (key) => String(key || '').toLowerCase();
  const rank = (state) => STATE_RANK[state] || 0;

  function stateOf(key) { return rows.get(norm(key))?.state || null; }
  function isResident(key) { return rank(stateOf(key)) >= STATE_RANK.DECODED; }

  function notePlanKey(key, state, { sectorId = null } = {}) {
    const k = norm(key);
    if (!k || !(state in RESOURCE_STATE)) return false;
    const row = rows.get(k);
    if (!row) rows.set(k, { state });
    else if (row.state === RESOURCE_STATE.FAILED) row.state = state; // a retry may start again
    else if (state === RESOURCE_STATE.FAILED) { if (rank(row.state) < STATE_RANK.DECODED) row.state = state; }
    else if (rank(state) > rank(row.state)) row.state = state; // never backward
    if (sectorId && rank(rows.get(k).state) >= STATE_RANK.DECODED) {
      const sid = String(sectorId);
      if (!keysBySector.has(sid)) keysBySector.set(sid, new Set());
      keysBySector.get(sid).add(k);
    }
    return true;
  }

  /** Eviction is the only way a row leaves. */
  function noteEvicted(key) {
    const k = norm(key);
    rows.delete(k);
    for (const set of keysBySector.values()) set.delete(k);
  }

  function createPlan({ id, keys, deadlineClass = DEADLINE_CLASS.BACKGROUND, owner = null, until = RESOURCE_STATE.DECODED, sectorId = null } = {}) {
    const plan = {
      id: String(id || ''),
      keys: Object.freeze([...new Set([...(keys || [])].map(norm).filter(Boolean))]),
      deadlineClass: DEADLINE_RANK[deadlineClass] === undefined ? DEADLINE_CLASS.BACKGROUND : deadlineClass,
      owner,
      until,
      sectorId: sectorId == null ? null : String(sectorId),
      cancelled: false,
    };
    plans.add(plan);
    return plan;
  }

  /** A Plan's class only ever rises while it is live. */
  function promotePlan(plan, deadlineClass) {
    if (!plan || plan.cancelled || DEADLINE_RANK[deadlineClass] === undefined) return plan?.deadlineClass ?? null;
    if (DEADLINE_RANK[deadlineClass] > DEADLINE_RANK[plan.deadlineClass]) plan.deadlineClass = deadlineClass;
    return plan.deadlineClass;
  }

  /** The loader's own step back when the lease that raised a Plan goes while files are still pending. */
  function demotePlan(plan, deadlineClass) {
    if (!plan || plan.cancelled || DEADLINE_RANK[deadlineClass] === undefined) return plan?.deadlineClass ?? null;
    if (DEADLINE_RANK[deadlineClass] < DEADLINE_RANK[plan.deadlineClass]) plan.deadlineClass = deadlineClass;
    return plan.deadlineClass;
  }

  function keyDone(plan, key) {
    const state = stateOf(key);
    return state === RESOURCE_STATE.FAILED || rank(state) >= rank(plan.until);
  }

  /**
   * Plan result. `settled` means every planned key is terminal (reached `until` or failed), so
   * nothing is still in flight; `complete` means successful completion of the whole required set
   * (settled with no failed key). A terminal failed key still opens the gate so the veil never
   * waits on a file that cannot load, but it never reports success, so a required failure reaches
   * the loading owner as `complete: false` and `failed > 0`. `open` only ever blocks a live
   * BLOCKING plan; a cancelled plan is never open or complete.
   */
  function gate(plan) {
    let pending = 0;
    let failed = 0;
    for (const key of plan.keys) {
      const state = stateOf(key);
      if (state === RESOURCE_STATE.FAILED) failed += 1;
      else if (rank(state) < rank(plan.until)) pending += 1;
    }
    const settled = pending === 0;
    const cancelled = plan.cancelled === true;
    return {
      open: !cancelled && (settled || plan.deadlineClass !== DEADLINE_CLASS.BLOCKING),
      complete: !cancelled && settled && failed === 0,
      settled: !cancelled && settled,
      pending,
      failed,
    };
  }

  /** A key's planned cost is fixed the first time a Plan prices it, so progress never goes backward. */
  function costOf(plan, key) {
    if (!plan.costs) plan.costs = new Map();
    let cost = plan.costs.get(key);
    if (cost === undefined) {
      const registryBytes = registry && typeof registry.bytes === 'function' && isResident(key) ? Number(registry.bytes(key)) : 0;
      const estimate = typeof fileBytesEstimate === 'function' ? Number(fileBytesEstimate(key)) : fileBytesEstimate;
      cost = Number.isFinite(registryBytes) && registryBytes > 0 ? registryBytes : (Number.isFinite(estimate) && estimate > 0 ? estimate : 1);
      plan.costs.set(key, cost);
    }
    return cost;
  }

  /** Finished cost over planned cost, 0..1: a 40 MB hull moves it more than a lamp. */
  function progress(plan) {
    let total = 0;
    let done = 0;
    for (const key of plan.keys) {
      const cost = costOf(plan, key);
      total += cost;
      if (keyDone(plan, key)) done += cost;
    }
    return total > 0 ? Math.min(1, done / total) : 1;
  }

  /** The Plan drops its claims and nothing else: finished keys stay cached and evictable. */
  function cancelPlan(plan) {
    if (!plan) return false;
    plan.cancelled = true;
    return plans.delete(plan);
  }

  function ownerCount(key) {
    return registry && typeof registry.ownerCount === 'function' ? registry.ownerCount(norm(key)) : 0;
  }

  function snapshot() {
    const byState = {};
    for (const row of rows.values()) byState[row.state] = (byState[row.state] || 0) + 1;
    return {
      rows: rows.size,
      byState,
      planMisses,
      plans: [...plans].map((plan) => ({ id: plan.id, deadlineClass: plan.deadlineClass, progress: progress(plan), ...gate(plan) })),
    };
  }

  return {
    get gpu() { return gpu; },
    invalidateGpu() {
      gpu.retire();
      gpu = createGpuGeneration();
    },
    createPlan, promotePlan, demotePlan, cancelPlan, gate, progress, snapshot,
    notePlanKey, noteEvicted, isResident, stateOf, ownerCount,
    has: (key) => rows.has(norm(key)),
    residentCount() { let n = 0; for (const row of rows.values()) if (rank(row.state) >= STATE_RANK.DECODED) n += 1; return n; },
    trackedSectors: () => keysBySector.size,
    forEachSectorKey(sectorId, visit) { keysBySector.get(sectorId)?.forEach(visit); },
    sectorResident(sectorId) {
      const set = keysBySector.get(String(sectorId));
      return !!set && set.size > 0;
    },
    noteMiss() { planMisses += 1; return planMisses; },
    get planMisses() { return planMisses; },
  };
}
