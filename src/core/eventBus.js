// Synchronous event bus with a deferred queue (ARCHITECTURE §4). Most events fire
// synchronously; entity:destroyed is queued and flushed at the end of a sim step so the
// entity set is not mutated mid-iteration. entity:spawned emits synchronously inside the
// spawning call stack — handlers must not spawn or remove entities themselves.
//
// `sector:enter` may be count-sliced: the first budget of listeners still runs inside
// enterSector, leftover presentation listeners drain after present. Default budget 0
// keeps every emit fully synchronous (tests, boot, Continue).

import {
  notePacedFrameSpend,
  pacedFrameSpend,
  PACED_FRAME_BUDGET_MS,
} from './pacedSlice.js';
import { describeError } from './errorText.js';
import { reportFault } from './faultLog.js';

export const SECTOR_ENTER_LISTENER_BUDGET = 32;
export const SECTOR_ENTER_DRAIN_BUDGET = 4;
// Coalesced lifecycle observer receipt: every flush() that delivered at least one queued
// entity:destroyed payload emits ONE 'entity:destroyedBatch' — after the per-entity
// deliveries, same step — carrying { receipts, count }. Observers that only need to know
// WHICH corpses left (ecology bookkeeping, ledgers) subscribe to the batch and pay one
// dispatch per flush instead of one per corpse. Identity-critical subscribers — spawnBudget
// slot release, generation checks — keep the per-entity 'entity:destroyed' receipts, which
// are unchanged in order, count and timing.
export const ENTITY_DESTROYED_BATCH_EVENT = 'entity:destroyedBatch';
// The spawn-side twin. entity:spawned is synchronous (never queued), so receipts cannot
// collect inside flush(): they accumulate while a collection window is open — the sim-step
// window (beginStep→endStep, also opened by whole-sim steppers), a worker-reply replay
// window, or an explicit beginSpawnedBatchWindow/endSpawnedBatchWindow pair — and ONE
// 'entity:spawnedBatch' carrying { receipts, count } dispatches when the outermost window
// closes, after every individual 'entity:spawned' delivery inside it. An emit outside any
// window keeps the uniform contract: individual dispatch, then a one-receipt batch.
// Latest-wins dedupe: a receipt whose id is destroyed inside the same window drops out
// (the corpse arrives in destroyedBatch instead), and a re-spawned id keeps only its
// newest receipt — batch consumers read the live map and see the end-of-window state.
export const ENTITY_SPAWNED_EVENT = 'entity:spawned';
export const ENTITY_SPAWNED_BATCH_EVENT = 'entity:spawnedBatch';
// Presentation-tier listeners (bus.on(event, fn, { presentation: true })): burst events like
// entity:killed / entity:destroyed fan out to ~dozen presentation-pure tails that used to run
// inside the emit — mid-tick for synchronous events, inside the flush task for queued ones.
// Once a presentation runner claims the drain, those tails enqueue and run a bounded number
// per frame; the sim tail still executes in-tick exactly as before. Without a claim (headless
// sims, tests) presentation listeners dispatch inline at emit — identical to a plain listener.
export const PRESENTATION_LISTENER_DRAIN_BUDGET = 8;
// Sliced emits that stack up behind a drain that couldn't finish inside its wall-clock cap
// queue here rather than being lost. The queue is bounded — past the cap the oldest entry is
// delivered fully inline at push. That preserves the one contract the queue exists to keep
// (no listener is ever skipped); it does not promise that delivery stays sliced.
export const MAX_QUEUED_SLICED_EMITS = 8;

// SIM-RATE-TIERS-BREADTH — presentation-only names deferred inside the sim-step window.
// 'toast' is deliberately absent: src/systems/twoShipsOneMistakeRuntime.js listens
// sim-side, so it stays synchronous. Economy credit events are NOT here either — they
// need an owner-side intents queue landing in the same tick, a separate change.
export const STEP_DEFERRED_EVENTS = new Set([
  'audio:cue', 'comms:log', 'comms:popup', 'presentation:caption',
]);
// Per-step delivery cap (the physics:impact fan-out cap's bus-side equivalent) and the
// carry bound: past it an emit delivers inline at the call site — order kept, never lost.
export const STEP_DEFERRED_DRAIN_CAP = 48;
export const STEP_DEFERRED_CARRY_MAX = 256;

// A persistently-throwing listener on a hot event used to pay a full Error +
// stack serialization per emit — emit-rate volume for the rest of the session.
// Per-event storm dedup (the laneWarn shape): the first few faults log verbatim,
// the storm folds into a suppressed count re-summarized on a >=1 s heartbeat.
//
// Rows hang off the listener itself (WeakMap → [{ label, event, ... }]) — a
// re-registered listener folds into the same row because its fn identity never
// changes, and the per-fault path is one map hop + a === scan instead of the
// old `${label}|${event}|${token}` composite string mint per throw. Non-function
// listeners (none today — defensive) hold a parallel keyed Map so WeakMap key
// typing never breaks the fault path. The bounded index owns retained rows;
// eviction removes the listener lookup too, so a later fault is indexed anew.
const BUS_ERROR_VERBATIM = 8;
const BUS_ERROR_CAP = 256;
const BUS_ERROR_INDEX_CAP = 512;
const busErrorRows = new WeakMap(); // fn -> [{ label, event, logged, suppressed, faults, lastWarnAt, lastErrorHead }]
const busErrorRowsByKey = new Map(); // non-function listener key -> same rows
const busErrorIndex = new Set(); // every minted row, insertion-ordered, oldest-evict at cap

function rowsForBusListener(listener) {
  if (typeof listener === 'function') {
    let rows = busErrorRows.get(listener);
    if (!rows) { rows = []; busErrorRows.set(listener, rows); }
    return rows;
  }
  const key = listener === undefined ? '?' : listener;
  let rows = busErrorRowsByKey.get(key);
  if (!rows) {
    if (busErrorRowsByKey.size >= BUS_ERROR_CAP) {
      // Oldest-row evict, not clear(): a cap-hit wipe re-arms every storming
      // key's verbatim budget simultaneously and erases accrued suppressed
      // counts before their heartbeat can report them. The evicted key's rows
      // leave the index too — keeping them would double-count the re-minted
      // logical row once that listener faults again.
      const oldest = busErrorRowsByKey.keys().next();
      if (!oldest.done) {
        const evicted = busErrorRowsByKey.get(oldest.value);
        busErrorRowsByKey.delete(oldest.value);
        if (evicted) for (const row of evicted) busErrorIndex.delete(row);
      }
    }
    rows = [];
    busErrorRowsByKey.set(key, rows);
  }
  return rows;
}

// Fault history may suppress logs, never delivery: the next payload can be valid,
// and gameplay must not depend on a wall-clock cooldown or another bus's faults.
function invokeBusListener(fn, payload, event, label) {
  try { fn(payload, event); }
  catch (err) {
    try { noteBusHandlerError(event, err, label, fn); }
    catch (_) { /* Diagnostics, including the logger, must never interrupt delivery. */ }
  }
}

function busErrorHead(error) {
  try {
    const message = error?.message;
    return (typeof message === 'string' ? message : String(error)).slice(0, 160);
  } catch (_) {
    return '(unprintable thrown value)';
  }
}

// Two listeners on one event are two faults. The throwing frame tells them apart and, unlike the
// function's identity, stays the same when a run subscribes a fresh closure.
function busFaultSite(event, listener, error) {
  const [frame] = describeError(error).stack.split(' | ');
  return `"${event}" listener ${frame || listener?.name || 'anonymous'}`;
}

function noteBusHandlerError(event, err, label, listener) {
  const now = (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now() : Date.now();
  // Per-listener row: an event-level row let one storming handler consume the
  // verbatim budget for every faulting listener on that event — the second
  // distinct fault's identity never appeared verbatim.
  const rows = rowsForBusListener(listener);
  let entry = null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.label === label && row.event === event) { entry = row; break; }
  }
  if (!entry) {
    if (busErrorIndex.size >= BUS_ERROR_INDEX_CAP) {
      const oldest = busErrorIndex.values().next();
      if (!oldest.done) {
        const retired = oldest.value;
        busErrorIndex.delete(retired);
        retired.rows.splice(retired.rows.indexOf(retired), 1);
      }
    }
    entry = { rows, label, event, logged: 0, suppressed: 0, faults: 0, lastWarnAt: -Infinity, lastErrorHead: null, heartbeatMs: 1000,
      site: busFaultSite(event, listener, err) };
    rows.push(entry);
    busErrorIndex.add(entry);
  }
  entry.faults += 1;
  entry.lastErrorHead = busErrorHead(err);
  reportFault(entry.site, err);
  // Refresh recency: Set.add alone does not reorder, so without the delete a
  // row that keeps storming drifts to the oldest end of the index and gets
  // evicted mid-storm — invisible to busFaultSummary, and the splice that
  // follows would re-arm its verbatim budget.
  busErrorIndex.delete(entry);
  busErrorIndex.add(entry);
  if (entry.logged < BUS_ERROR_VERBATIM) {
    entry.logged += 1;
    console.error(`[bus] ${label} for "${event}":`, err);
    return;
  }
  entry.suppressed += 1;
  // Exponentially-backing-off heartbeat (1 s doubling to a 30 s cap — the
  // same shape as warnDedup/tryPresentedCall): a persistently-faulting
  // listener's storm still reports its volume without paying a flat ~1
  // console.error+stack-serialize per second for the whole storm.
  // Heal proxy: a >60 s quiet gap re-arms the short cadence so a fresh
  // storm doesn't inherit the previous one's backed-off interval.
  if (now - entry.lastWarnAt >= 60000) entry.heartbeatMs = 1000;
  if (now - entry.lastWarnAt >= entry.heartbeatMs) {
    entry.lastWarnAt = now;
    entry.heartbeatMs = Math.min(entry.heartbeatMs * 2, 30000);
    console.error(
      `[bus] ${label} for "${event}": ${entry.suppressed} further fault(s) suppressed; latest:`,
      err,
    );
    entry.suppressed = 0;
  }
}

// Name the hot throwing listeners — the dominant per-fault cost (Error+stack
// inside the thrower) is only fixable once forensics can see WHO storms. Top-N
// by total faults, read by render diagnostics next to laneFaults.
export function busFaultSummary(limit = 8) {
  const rows = [];
  for (const entry of busErrorIndex) {
    if (entry.faults > 0) {
      rows.push({
        label: entry.label,
        event: entry.event,
        faults: entry.faults,
        suppressed: entry.suppressed,
        lastErrorHead: entry.lastErrorHead,
        lastWarnAt: entry.lastWarnAt,
      });
    }
  }
  rows.sort((a, b) => b.faults - a.faults);
  return rows.slice(0, Math.max(0, limit | 0));
}

function dispatchRange(fns, payload, event, start, end) {
  const last = Math.min(fns.length, end);
  let i = start;
  for (; i < last; i++) {
    invokeBusListener(fns[i], payload, event, 'handler error');
  }
  return i;
}

const PROFILED_IMPACT_EVENTS = new Set(['physics:impact', 'projectile:hit', 'combat:damage', 'entity:killed', 'entity:destroyed']);
const IMPACT_PROFILE_LISTENER_LIMIT = 192;
// Hot gameplay events eligible for mode-scoped dispatch partitioning. Lifecycle, reset, save,
// sector, and UI events are deliberately excluded so mode transitions always reach every owner.
const HOT_MODE_SCOPED_EVENTS = new Set([
  'physics:impact',
  'projectile:hit',
  'combat:damage',
  'entity:killed',
  'entity:destroyed',
  'entity:destroyedBatch',
  'entity:spawned',
  'entity:spawnedBatch',
  'combat:fire',
]);

export function createBus() {
  // Observe requests, never their internal delivery (flush, step drains, batches or
  // sliced callbacks). A retained emit/queue reference always uses the live bindings.
  // Copy on subscription changes only. Retiring a channel invalidates even an
  // in-flight snapshot, unlike the ordinary gameplay listener contract.
  let observers = [];
  let observationSequence = 0;
  function observe(fn, { source = 'local', incarnation = 0, getTick, afterEmit, onlyType } = {}) {
    const entry = { fn, source, incarnation, getTick, afterEmit, onlyType };
    observers = [...observers, entry];
    return () => {
      if (!entry.fn) return;
      entry.fn = null;
      observers = observers.filter(other => other !== entry);
    };
  }

  function notifyObservers(kind, type, payload) {
    const snapshot = observers;
    const sequence = ++observationSequence;
    let pending = null;
    for (let i = 0; i < snapshot.length; i++) {
      const entry = snapshot[i];
      // Skip unrelated requests before sampling a tick or allocating a record.
      if (!entry.fn || (entry.onlyType != null && entry.onlyType !== type)) continue;
      const record = { kind, type, payload, source: entry.source, sequence,
        tick: entry.getTick?.() ?? 0, incarnation: entry.incarnation };
      // A commit receipt can require settled local state. Preserve its request
      // stamp but wait for the synchronous emit to return before projecting it.
      if (kind === 'emit' && (typeof entry.afterEmit === 'function'
        ? entry.afterEmit(type, payload) : type === entry.afterEmit)) (pending ??= []).push({ entry, record });
      else entry.fn(record);
    }
    return pending;
  }

  const listeners = new Map(); // event -> Set<fn>
  const listenerSnapshots = new Map(); // event -> { dirty, fns }
  const listenerModes = new Map(); // event -> Map<fn, Set<mode>> (hot events only)
  const modeSnapshots = new Map(); // event -> Map<mode, { dirty, fns }>
  let activeInitModes = null;
  let dispatchMode = null;
  const presentationSets = new Map(); // event -> Set<fn> (presentation-tier listeners)
  const presentationSnaps = new Map();
  const committedPresentationSets = new Map();
  const committedPresentationSnaps = new Map();
  let capturePresentation = null;
  let impactDispatchProfile = null;

  function dispatchImpactRange(fns, payload, event, channel) {
    const profile = impactDispatchProfile;
    if (!profile || !PROFILED_IMPACT_EVENTS.has(event)) {
      return dispatchRange(fns, payload, event, 0, fns.length);
    }
    for (let ordinal = 0; ordinal < fns.length; ordinal++) {
      const fn = fns[ordinal];
      let name = null;
      try {
        const label = Object.getOwnPropertyDescriptor(fn, 'name')?.value;
        if (typeof label === 'string' && label) name = label.slice(0, 80);
      } catch (_) { /* A callable proxy need not expose a useful label. */ }
      const key = JSON.stringify([event, channel, ordinal, name]);
      let row = profile.rows.get(key);
      if (!row && profile.rows.size < IMPACT_PROFILE_LISTENER_LIMIT) {
        row = { event, channel, ordinal, name, calls: 0, inclusiveNs: 0, selfNs: 0 };
        Object.defineProperty(row, 'listener', { value: fn });
        profile.rows.set(key, row);
      }
      const parent = profile.current;
      const frame = { childrenNs: 0 };
      const started = profile.now();
      profile.current = frame;
      try {
        invokeBusListener(fn, payload, event, 'handler error');
      } finally {
        const elapsed = profile.now() - started;
        profile.current = parent;
        if (parent) parent.childrenNs += elapsed;
        if (row) {
          row.calls++;
          row.inclusiveNs += elapsed;
          row.selfNs += Math.max(0, elapsed - frame.childrenNs);
        } else {
          profile.omittedCalls++;
        }
      }
    }
  }

  function emitProfiledImpact(payload, profile, event = 'physics:impact') {
    const previous = impactDispatchProfile;
    impactDispatchProfile = previous || profile;
    try { emit(event, payload); }
    finally { impactDispatchProfile = previous; }
  }
  const presentationQueue = []; // [{ event, payload, fns, index }] — drained per frame
  // Lifecycle-class events drain ahead of cosmetic slices: entity:destroyed carries the
  // corpse-mesh unbind (plus tag/doctrine/residency cleanup) — a starved frame that
  // dropped its slice would leave a dead hull on the glass until the residency poll
  // self-healed. Whole-event promotion keeps in-event FIFO; only cross-event order moves.
  const PRESENTATION_PRIORITY_EVENTS = new Set(['entity:destroyed']);
  const presentationPriorityQueue = [];
  // Once-only cosmetic events (spawn tails carry materializeT0/spiralDone stamps whose loss
  // is a permanent pop-in) get their own overflow floor above the generic cosmetic one — a
  // sustained destroyed burst sheds lifecycle slices long before it can evict the last
  // once-only stamps. Tracked as a count so the trim scan stays O(1) on the common path.
  const PRESENTATION_ONCE_ONLY_EVENTS = new Set(['entity:spawned']);
  const PRESENTATION_PRIORITY_INTERLEAVE = 8;
  // A short frame can fit a single listener. Count turns across drains
  // while cosmetic work is waiting so a busy frame never resets its place.
  let priorityRun = 0;
  let presentationOnceOnlyCount = 0;
  const presentationSlicePool = [];
  // Pooled-payload events (physics:impact, combat:damage refill one record per emit) register
  // an emit-time snapshotter: a queued presentation tail must read the fields a synchronous
  // listener saw — not the values the next emit refilled before the frame drain ran.
  const payloadSnapshots = new Map(); // event -> payload => clonedPayload
  const payloadReleasers = new Map(); // event -> payload => void (owner pool release)
  let presentationDrainClaimed = false;
  let deferred = [];
  const deferredPool = [];
  const sliceBudgets = new Map();
  let emitSlice = null;
  let sliceGeneration = 0;
  // Sliced emits that arrived while a predecessor tail still lived past its
  // wall-clock cap — started in order when that tail finishes.
  const pendingSlicedEmits = [];
  // The frame-loop owner suspends slicing while no presented frame exists to
  // protect (loading, hidden, suspended): slicing's only purpose is to bound a
  // task inside a frame, so while suspended emits deliver inline and anything
  // already parked flushes at the transition.
  let emitSliceSuspended = false;
  // Bumped by clear(): a flush mid-stack that captured its batch pre-teardown must not deliver
  // the rest of it into listeners bound on the new bus.
  let generation = 0;

  function invalidateSnapshot(snaps, event) {
    const snap = snaps.get(event);
    if (snap) snap.dirty = true;
    if (snaps === listenerSnapshots) {
      const mSnaps = modeSnapshots.get(event);
      if (mSnaps) {
        for (const ms of mSnaps.values()) ms.dirty = true;
      }
    }
  }

  function withInitModeScope(modes, fn) {
    const prev = activeInitModes;
    activeInitModes = modes instanceof Set ? modes : (Array.isArray(modes) ? new Set(modes) : null);
    try {
      return fn();
    } finally {
      activeInitModes = prev;
    }
  }

  function setDispatchMode(mode) {
    const prev = dispatchMode;
    dispatchMode = typeof mode === 'string' && mode ? mode : null;
    return prev;
  }

  function getDispatchMode() {
    return dispatchMode;
  }

  function on(event, fn, opts = null) {
    const committed = opts?.committedPresentation === true;
    const presentation = opts?.presentation === true;
    const table = committed ? committedPresentationSets : presentation ? presentationSets : listeners;
    const snaps = committed ? committedPresentationSnaps : presentation ? presentationSnaps : listenerSnapshots;
    let set = table.get(event);
    if (!set) { set = new Set(); table.set(event, set); }
    set.add(fn);
    if (!committed && !presentation && HOT_MODE_SCOPED_EVENTS.has(event)) {
      const scopedModes = opts?.modes
        ? (opts.modes instanceof Set ? opts.modes : new Set(opts.modes))
        : activeInitModes;
      if (scopedModes) {
        let evModes = listenerModes.get(event);
        if (!evModes) { evModes = new Map(); listenerModes.set(event, evModes); }
        evModes.set(fn, scopedModes);
      } else {
        const evModes = listenerModes.get(event);
        if (evModes) evModes.delete(fn);
      }
    }
    invalidateSnapshot(snaps, event);
    return () => off(event, fn);
  }

  function off(event, fn) {
    for (const [table, snaps] of [[listeners, listenerSnapshots], [presentationSets, presentationSnaps],
      [committedPresentationSets, committedPresentationSnaps]]) {
      const set = table.get(event);
      if (!set) continue;
      if (set.delete(fn)) {
        if (table === listeners) {
          const evModes = listenerModes.get(event);
          if (evModes) {
            evModes.delete(fn);
            if (evModes.size === 0) listenerModes.delete(event);
          }
        }
        invalidateSnapshot(snaps, event);
      }
      if (set.size === 0) table.delete(event);
    }
  }

  function once(event, fn) {
    // The fired guard must be set BEFORE unsubscribing: an earlier listener that recursively
    // re-emits snapshots this wrapper while it is still subscribed, and the outer dispatch's
    // captured copy must find it already spent. Snapshot semantics are preserved — the wrapper
    // may still be invoked by an in-flight array, it just no-ops.
    let fired = false;
    const unsub = on(event, (p, e) => {
      if (fired) return;
      fired = true;
      unsub();
      fn(p, e);
    });
    return unsub;
  }

  function snapshotListeners(table, snaps, event) {
    const set = table.get(event);
    if (!set || set.size === 0) return null;
    if (table === listeners && dispatchMode !== null) {
      const evModes = listenerModes.get(event);
      if (evModes && evModes.size > 0) {
        let mSnaps = modeSnapshots.get(event);
        if (!mSnaps) { mSnaps = new Map(); modeSnapshots.set(event, mSnaps); }
        let mSnap = mSnaps.get(dispatchMode);
        if (!mSnap) {
          mSnap = { dirty: true, fns: null };
          mSnaps.set(dispatchMode, mSnap);
        }
        if (mSnap.dirty) {
          const fns = [];
          const mode = dispatchMode;
          set.forEach((fn) => {
            const allowed = evModes.get(fn);
            if (!allowed || allowed.has(mode)) fns.push(fn);
          });
          mSnap.fns = fns.length ? fns : null;
          mSnap.dirty = false;
        }
        return mSnap.fns;
      }
    }
    let snap = snaps.get(event);
    if (!snap) {
      snap = { dirty: true, fns: null };
      snaps.set(event, snap);
    }
    if (snap.dirty) {
      // Publish a NEW array instead of mutating snap.fns in place: an emit already iterating the
      // old array (re-entrant emit of the same event, or a listener that on/off's mid-dispatch)
      // keeps its captured set, exactly like a per-emit copy — without the per-emit copy.
      const fns = new Array(set.size);
      let i = 0;
      set.forEach((fn) => { fns[i++] = fn; });
      snap.fns = fns;
      snap.dirty = false;
    }
    return snap.fns;
  }

  function dispatchPresentation(event, payload) {
    const fns = snapshotListeners(presentationSets, presentationSnaps, event);
    if (!fns) return;
    if (!presentationDrainClaimed) {
      // No runner owns the frame pump — dispatch inline so headless sims and tests observe the
      // same synchronous listener contract they always had.
      dispatchImpactRange(fns, payload, event, 'presentation');
      return;
    }
    const slice = presentationSlicePool.pop() || { event: null, payload: null, fns: null, index: 0 };
    slice.event = event;
    slice.payload = snapshotPayload(event, payload);
    slice.fns = fns;
    slice.index = 0;
    const priority = PRESENTATION_PRIORITY_EVENTS.has(event);
    (priority ? presentationPriorityQueue : presentationQueue).push(slice);
    if (!priority && PRESENTATION_ONCE_ONLY_EVENTS.has(event)) presentationOnceOnlyCount += 1;
    // A claimed-but-unpumped drain (hidden tab, suspended shell) must not accumulate
    // unboundedly: drop the oldest slices past the cap — losing a mid-burst visual tail is
    // cheaper than minutes of deferred drain when the pump resumes. Cosmetic slices drop
    // first, but only down to a floor: spawn tails carry once-only stamps (materializeT0,
    // spiralDone) whose loss is a permanent pop-in, while a dropped lifecycle slice leaves a
    // dead hull the residency poll self-heals. Once-only cosmetics get their own deeper
    // floor — while it holds, the priority lane sheds its own oldest instead of evicting
    // the last spawn stamps.
    const COSMETIC_OVERFLOW_FLOOR = 16;
    const ONCE_ONLY_OVERFLOW_FLOOR = 32;
    let overflow = presentationQueue.length + presentationPriorityQueue.length - 64;
    while (overflow-- > 0) {
      const dropCosmetic = presentationPriorityQueue.length === 0
        || presentationQueue.length > COSMETIC_OVERFLOW_FLOOR;
      if (dropCosmetic) {
        let dropIndex = -1;
        // Prefer the oldest non-once-only cosmetic whether or not the priority lane is
        // populated — a lifecycle slice self-heals (the residency poll re-stamps), while
        // a once-only spawn stamp is a permanent pop-in.
        for (let i = 0; i < presentationQueue.length; i++) {
          if (!PRESENTATION_ONCE_ONLY_EVENTS.has(presentationQueue[i].event)) {
            dropIndex = i;
            break;
          }
        }
        // Every retained cosmetic is once-only: shed its oldest only past the deeper
        // floor; below it the priority lane pays instead (self-healing hull residue
        // before permanent spawn-stamp loss).
        if (dropIndex === -1 && presentationOnceOnlyCount > ONCE_ONLY_OVERFLOW_FLOOR) {
          dropIndex = 0;
        }
        // Belt-and-braces: a floor that could stall the trim reintroduces the unbounded
        // drain debt the cap exists to prevent — with no priority lane to pay, the cap
        // forces the shed anyway.
        if (dropIndex === -1 && presentationPriorityQueue.length === 0) dropIndex = 0;
        if (dropIndex !== -1) {
          const dropped = presentationQueue.splice(dropIndex, 1)[0];
          recyclePresentationSlice(dropped);
          continue;
        }
      }
      recyclePresentationSlice(presentationPriorityQueue.shift());
    }
  }

  function recyclePresentationSlice(slice) {
    if (!slice) return;
    if (!PRESENTATION_PRIORITY_EVENTS.has(slice.event)
        && PRESENTATION_ONCE_ONLY_EVENTS.has(slice.event)) {
      presentationOnceOnlyCount -= 1;
    }
    slice.event = null;
    slice.payload = null;
    slice.fns = null;
    slice.index = 0;
    presentationSlicePool.push(slice);
  }

  // Deferred listeners and replay observers must not retain a pooled record.
  function snapshotPayload(event, payload) {
    const snapshot = payloadSnapshots.get(event);
    return snapshot ? snapshot(payload) : payload;
  }

  // Emitter-side pooled-payload contract: registers the snapshot a deferred tail should read.
  // Registering the same fn again is a no-op, so pool owners may re-arm cheaply after clear().
  function setPayloadSnapshot(event, fn) {
    if (typeof fn !== 'function') { payloadSnapshots.delete(event); return; }
    if (payloadSnapshots.get(event) === fn) return;
    payloadSnapshots.set(event, fn);
  }

  // The pooled-payload contract's other half: registers the callback that returns a record
  // to its owner's pool once the bus has FINISHED delivering it — queued receipt dispatch,
  // the destroyedBatch fanout and the deferred-presentation snapshot all land first, so the
  // owner can safely refill it for the next corpse. Payloads the releaser does not own
  // (foreign emitters' literals) are ignored by the owner-side lease check.
  function setPayloadRelease(event, fn) {
    if (typeof fn !== 'function') { payloadReleasers.delete(event); return; }
    if (payloadReleasers.get(event) === fn) return;
    payloadReleasers.set(event, fn);
  }

  function emitAll(event, payload) {
    const committed = listenersForUncapturedPresentation(event, payload);
    const fns = snapshotListeners(listeners, listenerSnapshots, event);
    if (fns) dispatchImpactRange(fns, payload, event, 'listener');
    dispatchPresentation(event, payload);
    if (committed) dispatchImpactRange(committed, payload, event, 'committed');
  }

  function listenersForUncapturedPresentation(event, payload) {
    if (!committedPresentationSets.size) return null;
    const fns = snapshotListeners(committedPresentationSets, committedPresentationSnaps, event);
    return fns && capturePresentation?.(event, payload) !== true ? fns : null;
  }

  function emitCommittedPresentation(event, payload) {
    const fns = snapshotListeners(committedPresentationSets, committedPresentationSnaps, event);
    if (fns) dispatchImpactRange(fns, payload, event, 'committed');
  }

  // A cross-lane fact whose frame-timed paint is carried separately. This reaches ordinary
  // gameplay/receipt listeners without also firing presentation-tier tails early.
  function emitGameplayFact(event, payload) {
    const fns = snapshotListeners(listeners, listenerSnapshots, event);
    if (fns) dispatchImpactRange(fns, payload, event, 'listener');
  }

  // The paint half of an emit, for a fact whose gameplay half already ran from an earlier lane.
  function emitPresentationOnly(event, payload) {
    if (observers.length) notifyObservers('presentationOnly', event, payload);
    const committed = listenersForUncapturedPresentation(event, payload);
    dispatchPresentation(event, payload);
    if (committed) dispatchImpactRange(committed, payload, event, 'committed');
  }

  function installCommittedPresentationCapture(capture) {
    // The in-process gameplay step can stage visible cues without delaying simulation listeners.
    capturePresentation = capture;
    return () => { if (capturePresentation === capture) capturePresentation = null; };
  }

  // SIM-RATE-TIERS-BREADTH — presentation-only names requested from inside a sim step are
  // collected and delivered once per step at drainStepDeferred() (after the last system,
  // before the lifetime sweep), in emit order, capped per tick with carry-over — the
  // physics:impact receipt pattern moved to the bus so 1,100 emit sites keep their shape.
  // A name only joins the set when no sim-side listener exists ('toast' is excluded:
  // src/systems/twoShipsOneMistakeRuntime.js subscribes and must stay same-tick), and a
  // payload that names the live player goes now — player-facing feedback never waits.
  let stepDeferredActive = false;
  let stepDeferredPlayerId = null;
  const stepDeferredQueue = [];

  // entity:spawnedBatch collection state. Depth > 0 means a step window, a
  // worker-reply replay window, or an explicit pair is collecting receipts;
  // the batch dispatches when the outermost window closes. Receipts keyed by
  // id give latest-wins dedupe for free: a same-window re-spawn of an id moves
  // to the newest position, and a same-window destroy deletes the row.
  let spawnBatchDepth = 0;
  const spawnedReceiptsById = new Map(); // id -> payload (latest wins, insertion-ordered)
  let spawnedReceiptsNoId = [];          // payloads without an id field (defensive)
  let spawnReceiptReleaser = null;       // pooled-payload owner callback, captured at collect

  function collectSpawnReceipt(payload) {
    // The releaser is re-read per receipt like the destroyed path re-reads it
    // per emit: an owner may register between windows and every collected
    // payload is released under the newest registered lease.
    spawnReceiptReleaser = payloadReleasers.get(ENTITY_SPAWNED_EVENT) || null;
    const id = payload && payload.id;
    if (id == null) { spawnedReceiptsNoId.push(payload); return; }
    // Latest position wins for a recycled id: delete+set moves the row to the
    // newest slot so the batch order mirrors the newest delivery order.
    if (spawnedReceiptsById.has(id)) spawnedReceiptsById.delete(id);
    spawnedReceiptsById.set(id, payload);
  }

  function noteWindowEntityDestroyed(payload) {
    const id = payload && payload.id;
    if (id == null) return;
    // Ids recycle the moment a body is removed, and a queued corpse flushes at the end of
    // the sweep, after a later spawn may already hold the same id. Only the corpse of the
    // receipt's own occupant supersedes it; a receipt or corpse without an entity ref falls
    // back to the id match.
    const receipt = spawnedReceiptsById.get(id);
    if (!receipt) return;
    const occupant = receipt.entity;
    const corpse = payload.entity;
    if (occupant && corpse && occupant !== corpse) return;
    spawnedReceiptsById.delete(id);
  }

  function flushSpawnedBatch() {
    if (spawnedReceiptsById.size === 0 && spawnedReceiptsNoId.length === 0) {
      spawnReceiptReleaser = null;
      return;
    }
    const receipts = new Array(spawnedReceiptsById.size + spawnedReceiptsNoId.length);
    let i = 0;
    for (const receipt of spawnedReceiptsById.values()) receipts[i++] = receipt;
    for (const receipt of spawnedReceiptsNoId) receipts[i++] = receipt;
    spawnedReceiptsById.clear();
    spawnedReceiptsNoId = [];
    const release = spawnReceiptReleaser;
    spawnReceiptReleaser = null;
    // Depth is already 0 here: a listener that emits entity:spawned inside this
    // fanout takes the one-receipt direct path instead of joining this batch.
    emitAll(ENTITY_SPAWNED_BATCH_EVENT, { receipts, count: receipts.length });
    // Delivery complete — individual dispatch and the batch fanout landed;
    // pooled receipts return to their owner now, same lease rule as destroyed.
    if (release) for (const receipt of receipts) release(receipt);
  }

  /**
   * Open a spawn-receipt collection window: entity:spawned payloads emitted
   * while it is held coalesce into one entity:spawnedBatch at the close of the
   * OUTERMOST window. Windows nest (a step inside a reply replay); only the
   * last close dispatches. The sim step window opens one via beginStep.
   */
  function beginSpawnedBatchWindow() {
    spawnBatchDepth += 1;
  }

  function endSpawnedBatchWindow() {
    if (spawnBatchDepth <= 0) return;
    spawnBatchDepth -= 1;
    if (spawnBatchDepth > 0) return;
    flushSpawnedBatch();
  }

  function payloadTouchesPlayer(payload, playerId) {
    if (playerId == null || payload === null || typeof payload !== 'object') return false;
    return payload.player === true
      || payload.entityId === playerId || payload.playerId === playerId
      || payload.targetId === playerId || payload.shipId === playerId
      || payload.aId === playerId || payload.bId === playerId;
  }

  /** Stepper hook: marks the sim-step window; deferred-set emits inside it queue. */
  function beginStep(playerId) {
    stepDeferredActive = true;
    stepDeferredPlayerId = playerId != null ? playerId : null;
    // The step is also a spawn-batch window: spawned receipts collect across
    // the whole step and coalesce at endStep — after every individual delivery
    // including the lifetime sweep's deferred spawn jobs.
    beginSpawnedBatchWindow();
  }

  /**
   * Drain the collected presentation emits, in order, up to the per-tick cap. Items past
   * the cap keep their order and deliver on the next step's drain (carry-over); a queue
   * past CARRY_MAX delivers its head inline at emit instead of growing without bound.
   */
  function drainStepDeferred() {
    let delivered = 0;
    let i = 0;
    while (i < stepDeferredQueue.length) {
      if (delivered >= STEP_DEFERRED_DRAIN_CAP) break;
      const item = stepDeferredQueue[i];
      emitAll(item.event, item.payload);
      item.event = null;
      item.payload = null;
      deferredPool.push(item);
      delivered += 1;
      i += 1;
    }
    if (i === stepDeferredQueue.length) stepDeferredQueue.length = 0;
    else if (i > 0) stepDeferredQueue.splice(0, i);
    return delivered;
  }

  /** End the step window; anything left delivers inline so a stepper that skipped the
   *  drain (aborted step, legacy host) can never strand cosmetic feedback. */
  function endStep() {
    stepDeferredActive = false;
    stepDeferredPlayerId = null;
    while (stepDeferredQueue.length) {
      const item = stepDeferredQueue.shift();
      emitAll(item.event, item.payload);
      item.event = null;
      item.payload = null;
      deferredPool.push(item);
    }
    // Leftover drains above could still emit entity:spawned — the window stays
    // open through them and closes here, so the batch lands after the very
    // last individual dispatch of the step.
    endSpawnedBatchWindow();
  }

  function pendingStepDeferredCount() {
    return stepDeferredQueue.length;
  }

  function startEmitSlice(event, payload, budget, maxMs) {
    const started = sliceGeneration;
    // A second sliced emit while a predecessor still has a deferred tail used to discard that
    // tail outright — every listener past the cut never heard the first sector:enter. Drain the
    // remainder synchronously so no listener is ever skipped — but bound the flush to one
    // thin slice: a tail that outlives the wall-clock cap queues the NEW emit behind the
    // drain (ordering still holds emit-by-emit) instead of holding this frame hostage.
    // A bounded caller threads its remaining deadline in maxMs — both the forced flush and
    // the fresh slice must fit inside it, or a ≤4ms pump call pays a whole first slice inline.
    const flushCap = Number.isFinite(maxMs) && maxMs > 0 ? Math.min(4, maxMs) : 4;
    // One deadline shared by the forced flush, the fresh slice, and any listenerless queued
    // restart — forwarding the original maxMs down the chain would re-mint a full window per
    // hop and overspend the caller's bound by up to a window each hop.
    const windowEnd = Number.isFinite(maxMs) && maxMs > 0
      ? performance.now() + maxMs
      : Infinity;
    const remainingMs = () => Number.isFinite(windowEnd)
      ? Math.max(0.001, windowEnd - performance.now())
      : Infinity;
    if (emitSlice) drainEmitSlice(Number.MAX_SAFE_INTEGER, flushCap);
    if (started !== sliceGeneration) return;
    if (emitSlice) {
      if (pendingSlicedEmits.length >= MAX_QUEUED_SLICED_EMITS) {
        // Backlog bounded: the oldest queued emit is delivered fully inline so a pathological
        // stack of enters can't grow the queue without bound (see MAX_QUEUED_SLICED_EMITS).
        const oldest = pendingSlicedEmits.shift();
        emitAll(oldest.event, oldest.payload);
        if (started !== sliceGeneration) return;
      }
      pendingSlicedEmits.push({ event, payload, budget });
      return;
    }
    const committed = listenersForUncapturedPresentation(event, payload);
    const fns = snapshotListeners(listeners, listenerSnapshots, event);
    if (!fns) {
      dispatchPresentation(event, payload);
      if (committed) dispatchRange(committed, payload, event, 0, committed.length);
      if (pendingSlicedEmits.length) {
        const next = pendingSlicedEmits.shift();
        startEmitSlice(next.event, next.payload, next.budget, remainingMs());
      }
      return;
    }
    emitSlice = { event, payload, fns, index: 0 };
    drainEmitSlice(budget, remainingMs());
    if (started !== sliceGeneration) return;
    dispatchPresentation(event, payload);
    if (committed) dispatchRange(committed, payload, event, 0, committed.length);
  }

  function emit(event, payload) {
    const pending = observers.length && notifyObservers('emit', event, payload);
    dispatchEmit(event, payload);
    if (pending) for (const { entry, record } of pending) entry.fn?.(record);
  }

  function dispatchEmit(event, payload) {
    // Step-deferred presentation set: queue during the window, deliver once at the drain.
    // Player-named payloads and an over-cap backlog bypass the queue (never delayed/lost).
    if (stepDeferredActive && STEP_DEFERRED_EVENTS.has(event)
        && !payloadTouchesPlayer(payload, stepDeferredPlayerId)
        && stepDeferredQueue.length < STEP_DEFERRED_CARRY_MAX) {
      const item = deferredPool.pop() || { event: null, payload: null };
      item.event = event;
      item.payload = payload;
      stepDeferredQueue.push(item);
      return;
    }
    const budget = emitSliceSuspended ? 0 : sliceBudgets.get(event) | 0;
    // sector:exit joins the slice set for the restore session specifically: inside a
    // restore the sim is frozen, departure listeners observe no arrival state, and the
    // restore generator itself drains the parked tail at its yields.
    if (budget > 0 && (event === 'sector:enter' || event === 'save:loaded' || event === 'sector:exit'
        || event === 'mode:changed')) {
      startEmitSlice(event, payload, budget);
      return;
    }
    // Captured before dispatch: a listener that clear()s the bus empties the releaser map,
    // but this payload's owner still needs the record back.
    const destroyedRelease = event === 'entity:destroyed' ? payloadReleasers.get(event) : null;
    const spawnedRelease = event === ENTITY_SPAWNED_EVENT ? payloadReleasers.get(event) : null;
    emitAll(event, payload);
    // A direct (non-queued) destroyed receipt must reach batch subscribers exactly like a
    // flushed one — teardown emitters (run reset, restore cleanup, ejection) bypass the
    // deferred queue, and batch subscribers subscribe to the uniform corpse contract.
    if (event === 'entity:destroyed') {
      // Latest-wins: a pending spawn receipt for this id is stale — the corpse
      // wins inside the window and reports through destroyedBatch instead.
      if (spawnBatchDepth > 0) noteWindowEntityDestroyed(payload);
      emitAll(ENTITY_DESTROYED_BATCH_EVENT, { receipts: [payload], count: 1 });
      // Delivery complete — synchronous dispatch, batch fanout and any deferred-presentation
      // snapshots all landed above; a pooled receipt can return to its owner now.
      if (destroyedRelease) destroyedRelease(payload);
    }
    // The spawn twin: inside a collection window the receipt joins the window's
    // batch; outside one the direct emit keeps the uniform contract — individual
    // dispatch above, one-receipt batch here, releaser after both.
    if (event === ENTITY_SPAWNED_EVENT) {
      if (spawnBatchDepth > 0) {
        collectSpawnReceipt(payload);
      } else {
        emitAll(ENTITY_SPAWNED_BATCH_EVENT, { receipts: [payload], count: 1 });
        if (spawnedRelease) spawnedRelease(payload);
      }
    }
  }

  // Non-presenting tasks have no frame deadline to overrun, so unlike
  // drainEmitSlice this ignores the paced ledger and runs each tail to
  // completion — the point is to finish before the caller's task ends.
  function flushSlicedEmits() {
    let guard = 0;
    while (emitSlice || pendingSlicedEmits.length) {
      if (guard++ > 64) break; // a listener that keeps re-emitting can't wedge the flush
      if (emitSlice) {
        const slice = emitSlice;
        while (emitSlice === slice && slice.index < slice.fns.length) {
          const fn = slice.fns[slice.index];
          slice.index += 1;
          invokeBusListener(fn, slice.payload, slice.event, 'handler error');
        }
        if (emitSlice === slice) emitSlice = null;
        else break; // clear() or a re-entrant sliced emit swapped the global — stop here
      }
      if (pendingSlicedEmits.length) {
        const next = pendingSlicedEmits.shift();
        emitAll(next.event, next.payload);
      }
    }
  }

  function setEmitSliceSuspended(suspended) {
    emitSliceSuspended = suspended === true;
    if (emitSliceSuspended) flushSlicedEmits();
  }

  function setEmitSliceBudget(event, budget) {
    const n = Math.max(0, Math.floor(Number(budget) || 0));
    if (n <= 0) sliceBudgets.delete(event);
    else sliceBudgets.set(event, n);
    return n;
  }

  function drainEmitSlice(budget = SECTOR_ENTER_DRAIN_BUDGET, maxMs = Infinity) {
    // Capture the slice locally: a listener that clear()s the bus (screen teardown mid-present)
    // or starts a re-entrant sliced emit nulls/replaces `emitSlice` while this drain is on the
    // stack — writing through the global here crashed on the stale null (seen on glass would be
    // a hard TypeError inside the frame).
    const slice = emitSlice;
    if (!slice) return 0;
    const base = Math.max(1, Math.floor(Number(budget) || SECTOR_ENTER_DRAIN_BUDGET));
    // Depth-scaled like the presentation drain: a fixed count makes a ~100-listener backlog
    // take ~25 frames while the wall-clock deadline (not the count) is what actually bounds
    // each frame's spend. ceil/4 keeps per-frame cost identical at small depths.
    const limit = Math.max(base, Math.ceil(pendingEmitSliceCount() / 4));
    // Optional wall-clock budget alongside the listener count: a single heavyweight listener
    // can blow a count-only slice past the paint deadline. Checked after each listener so at
    // least one always runs per drain call (listener order is unchanged either way).
    const deadline = Number.isFinite(maxMs) && maxMs > 0
      ? performance.now() + maxMs
      : Infinity;
    const drainStart = performance.now();
    let ran = 0;
    while (emitSlice === slice && ran < limit && slice.index < slice.fns.length) {
      const fn = slice.fns[slice.index];
      slice.index += 1;
      ran += 1;
      invokeBusListener(fn, slice.payload, slice.event, 'handler error');
      // The caller's deadline plus the shared paced ledger — a frame that already
      // spent its paced budget doesn't also get this drain's whole wallet.
      if (performance.now() >= deadline || pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) break;
    }
    if (ran > 0) notePacedFrameSpend(performance.now() - drainStart);
    if (emitSlice === slice && slice.index >= slice.fns.length) {
      emitSlice = null;
      if (pendingSlicedEmits.length) {
        const next = pendingSlicedEmits.shift();
        // The restart shares this drain's remaining window — a queued emit's first slice
        // can't spend past the caller's deadline (it still runs ≥1 listener per the
        // checked-after-each contract, so progress is guaranteed). The epsilon floor keeps
        // an expired window from widening back to Infinity — 0 would fail maxMs > 0.
        const remainingMs = Number.isFinite(deadline)
          ? Math.max(0.001, deadline - performance.now())
          : Infinity;
        startEmitSlice(next.event, next.payload, next.budget, remainingMs);
      }
    }
    return ran;
  }

  // Restore cancellation leaves presentation alone. Channel retirement also
  // drops the old world's parked paint callbacks, keeping the page subscriptions.
  function cancelSlicedEmits({ presentation = false } = {}) {
    sliceGeneration++;
    emitSlice = null;
    pendingSlicedEmits.length = 0;
    if (presentation) {
      priorityRun = 0;
      while (presentationQueue.length) recyclePresentationSlice(presentationQueue.pop());
      while (presentationPriorityQueue.length) recyclePresentationSlice(presentationPriorityQueue.pop());
    }
  }

  function pendingEmitSliceCount() {
    return (emitSlice ? emitSlice.fns.length - emitSlice.index : 0)
      + pendingSlicedEmits.length;
  }

  /** The frame-loop owner claims the presentation drain; headsless contexts stay inline. */
  function claimPresentationDrain() {
    presentationDrainClaimed = true;
  }

  function drainPresentationTail(budget = PRESENTATION_LISTENER_DRAIN_BUDGET, maxMs = Infinity) {
    const base = Math.max(1, Math.floor(Number(budget) || PRESENTATION_LISTENER_DRAIN_BUDGET));
    // Depth-scaled floor: a fixed 8/frame budget makes a kill clump or sector re-entry lag
    // linearly (~200ms at ~100 pending). Scaling with queued invocations caps per-emit lag at
    // ~4 frames while still spending only what the caller's frame-ms gate allows.
    const limit = Math.max(base, Math.ceil(pendingPresentationCount() / 4));
    // Wall-clock bound alongside the count: a backlog scales the count limit into hundreds of
    // listener invocations on one monotask, which is exactly the frame it must not run in.
    // Checked after each listener so at least one always drains (order unchanged either way);
    // undrained slices stay queued for the next frame's drain.
    const deadline = Number.isFinite(maxMs) && maxMs > 0
      ? performance.now() + maxMs
      : Infinity;
    const drainStart = performance.now();
    let ran = 0;
    // Bounded interleave: strict priority let a sustained destroyed burst starve the
    // cosmetic lane for the burst's whole duration. After PRIORITY_INTERLEAVE consecutive
    // priority invocations the cosmetic head drains once (per-lane FIFO kept, priority
    // stays the major share), bounding cosmetic latency at K invocations while the burst
    // still drains ~8x faster than cosmetics.
    while (ran < limit) {
      const takePriority = presentationPriorityQueue.length > 0
        && (priorityRun < PRESENTATION_PRIORITY_INTERLEAVE || presentationQueue.length === 0);
      const queue = takePriority ? presentationPriorityQueue
        : presentationQueue.length ? presentationQueue
        : null;
      if (!queue) break;
      if (takePriority && presentationQueue.length) priorityRun += 1;
      else priorityRun = 0;
      const head = queue[0];
      const fn = head.fns[head.index];
      head.index += 1;
      ran += 1;
      invokeBusListener(fn, head.payload, head.event, 'presentation handler error');
      // A listener can clear/rebind the bus or emit a burst that retires this slice.
      // The queue head after that callback belongs to the new work.
      if (queue[0] === head && head.index >= head.fns.length) recyclePresentationSlice(queue.shift());
      if (performance.now() >= deadline || pacedFrameSpend() >= PACED_FRAME_BUDGET_MS) break;
    }
    if (ran > 0) notePacedFrameSpend(performance.now() - drainStart);
    return ran;
  }

  function pendingPresentationCount() {
    let n = 0;
    for (const slice of presentationPriorityQueue) n += slice.fns.length - slice.index;
    for (const slice of presentationQueue) n += slice.fns.length - slice.index;
    return n;
  }

  /** Defer an event to the next flush() (end of sim step). */
  function queue(event, payload) {
    if (observers.length) notifyObservers('queue', event, payload);
    const item = deferredPool.pop() || { event: null, payload: null };
    item.event = event;
    item.payload = payload;
    deferred.push(item);
  }

  function flush() {
    if (!deferred.length) return;
    const batch = deferred;
    deferred = [];
    const batchGeneration = generation;
    // The receipts this flush delivers, collected for the one coalesced observer event at
    // the tail. Same-step delivery is preserved: the batch lands after the per-entity
    // deliveries inside this same flush call, so a migrated listener observes the identical
    // corpse set — it just pays one dispatch for the whole step instead of one per corpse.
    let destroyedReceipts = null;
    // Captured BEFORE dispatch: a mid-flush clear() empties the releaser map, but the
    // records this batch carries were minted by the owner that registered it — their
    // release must still reach that owner's pool whether they deliver or drop.
    const destroyedRelease = payloadReleasers.get('entity:destroyed');
    // entity:spawned never queues today (synchronous contract), but a foreign or
    // future queue() caller gets the same batch semantics: receipts delivered in
    // this flush join the open window, or coalesce per-flush when none is.
    // The releaser is captured pre-dispatch for the same mid-flush clear() reason.
    const flushedSpawnRelease = payloadReleasers.get(ENTITY_SPAWNED_EVENT);
    let flushedSpawnReceipts = null;
    for (let i = 0; i < batch.length; i++) {
      const item = batch[i];
      if (generation !== batchGeneration) {
        // clear() ran while this batch was on the stack: everything still in it predates the
        // teardown and must not reach listeners (re)bound on the new bus. Recycle the slot;
        // events queued after clear() live in the new deferred array and flush normally.
        // A pooled payload still owes its pool the release even though it never delivered.
        if (item.event === 'entity:destroyed' && destroyedRelease) destroyedRelease(item.payload);
        item.event = null;
        item.payload = null;
        deferredPool.push(item);
        continue;
      }
      emitAll(item.event, item.payload);
      if (item.event === 'entity:destroyed') {
        (destroyedReceipts || (destroyedReceipts = [])).push(item.payload);
        // Latest-wins: this corpse supersedes any same-window spawn receipt.
        if (spawnBatchDepth > 0) noteWindowEntityDestroyed(item.payload);
      }
      if (item.event === ENTITY_SPAWNED_EVENT) {
        if (spawnBatchDepth > 0) collectSpawnReceipt(item.payload);
        else (flushedSpawnReceipts || (flushedSpawnReceipts = [])).push(item.payload);
      }
      item.event = null;
      item.payload = null;
      deferredPool.push(item);
    }
    batch.length = 0;
    // Generation re-checked: a clear() inside a listener must not let a pre-teardown
    // corpse set reach post-teardown batch subscribers.
    if (destroyedReceipts) {
      if (generation === batchGeneration) {
        emitAll(ENTITY_DESTROYED_BATCH_EVENT, {
          receipts: destroyedReceipts,
          count: destroyedReceipts.length,
        });
      }
      // The receipts' deliveries — individual dispatch and the batch fanout — are complete
      // (delivered or generation-dropped); pooled records return to their owner now.
      if (destroyedRelease) for (const receipt of destroyedReceipts) destroyedRelease(receipt);
    }
    if (flushedSpawnReceipts) {
      if (generation === batchGeneration) {
        emitAll(ENTITY_SPAWNED_BATCH_EVENT, {
          receipts: flushedSpawnReceipts,
          count: flushedSpawnReceipts.length,
        });
      }
      if (flushedSpawnRelease) for (const receipt of flushedSpawnReceipts) flushedSpawnRelease(receipt);
    }
  }

  function clear() {
    for (const entry of observers) entry.fn = null;
    observers = [];
    listeners.clear();
    listenerSnapshots.clear();
    listenerModes.clear();
    modeSnapshots.clear();
    activeInitModes = null;
    dispatchMode = null;
    presentationSets.clear();
    presentationSnaps.clear();
    committedPresentationSets.clear();
    committedPresentationSnaps.clear();
    presentationQueue.length = 0;
    presentationPriorityQueue.length = 0;
    priorityRun = 0;
    presentationOnceOnlyCount = 0;
    presentationSlicePool.length = 0;
    payloadSnapshots.clear();
    // Undelivered queued payloads still owe their pools a release — the receipts were minted,
    // they just never reached listeners. The releaser map itself clears below, so capture it
    // before dropping the array (re-arm is the owners' job, same rule as payload snapshots).
    for (const item of deferred) {
      const release = payloadReleasers.get(item.event);
      if (release) release(item.payload);
    }
    deferred = [];
    deferredPool.length = 0;
    stepDeferredActive = false;
    stepDeferredPlayerId = null;
    stepDeferredQueue.length = 0;
    // Spawn-window receipts collected but never batched still owe their owner a
    // release — the batch they belonged to dies with the teardown. Captured at
    // collect time; fall back to the map in case a lease registered mid-window.
    const spawnRelease = spawnReceiptReleaser || payloadReleasers.get(ENTITY_SPAWNED_EVENT);
    if (spawnRelease) {
      for (const receipt of spawnedReceiptsById.values()) spawnRelease(receipt);
      for (const receipt of spawnedReceiptsNoId) spawnRelease(receipt);
    }
    spawnedReceiptsById.clear();
    spawnedReceiptsNoId = [];
    spawnReceiptReleaser = null;
    spawnBatchDepth = 0;
    payloadReleasers.clear();
    sliceBudgets.clear();
    cancelSlicedEmits();
    generation += 1;
  }

  return {
    on, off, once, observe, emit, emitProfiledImpact, queue, flush, clear,
    installCommittedPresentationCapture, emitCommittedPresentation, emitGameplayFact, emitPresentationOnly,
    setEmitSliceBudget, drainEmitSlice, pendingEmitSliceCount, cancelSlicedEmits,
    setEmitSliceSuspended, flushSlicedEmits,
    claimPresentationDrain, drainPresentationTail, pendingPresentationCount,
    setPayloadSnapshot, setPayloadRelease, snapshotPayload,
    beginStep, drainStepDeferred, endStep, pendingStepDeferredCount,
    beginSpawnedBatchWindow, endSpawnedBatchWindow,
    withInitModeScope, setDispatchMode, getDispatchMode,
    _listeners: listeners,
  };
}

export const EventBus = createBus; // alias per manifest

/** Emit on anything that can, and stay quiet when it cannot. */
export function safeEmit(bus, name, payload) {
  if (bus && typeof bus.emit === 'function') bus.emit(name, payload);
}
