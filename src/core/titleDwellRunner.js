// TITLE DWELL RUNNER: one scheduler for everything the game prepares while the player sits on
// the title (and for the few warms that keep running at pause / dock / loading).
//
// The rule it enforces: a tick of main-thread work is at most `budgetMs` of MEASURED time (8 ms for
// the shared runner: the title draws a still scene), charged from the injected clock around every
// step, never from what a lane says it spent. Work charged after the tick (a resumed waiter) first
// uses up what the tick left of its budget. Work that overspends is carried as debt and paid out of
// the next ticks. The tick is driven by ONE frame request (the UI frame clock), not by N timers, and
// an idle runner schedules nothing.
//
// Lanes (see titleDwellLanes.js) are plain objects:
//   { id, door, priority, persistent, hasWork(), step(budgetMs, out), abort?(), handOver?() }
//   - door: 'swarm' | 'continue' | 'adventure' | null (global). A focused door's lanes go first.
//   - persistent: true for lanes that also run outside the dwell (canvas drain, screen prewarm);
//     they are not touched by abortAndHandOver and are not gated by start(). Dwell lanes
//     (persistent false) run only between start() and abortAndHandOver()/reset().
//   - step(budgetMs, out): do about budgetMs of work then return; set out.done when finished for
//     good, out.wait when it issued something it must wait for (the lane wakes the runner itself).
//   - handOver(): pending items to finish behind the loading veil (called once, on abort).
//
// Presentation-side only. No Math.random, no wall time except the injected `now`.

import { requestUiFrame } from '../ui/uiFrameClock.js';
import { notePacedFrameSpend } from './pacedSlice.js';
import { wallNowMs as defaultNow } from './wallNow.js';

const DOORS = ['continue', 'swarm', 'adventure'];
const HOVER_DEBOUNCE_MS = 150;
const FRAME_RING = 256;

function defaultHidden() {
  return typeof document !== 'undefined' && document && document.visibilityState !== undefined
    && document.visibilityState !== 'visible';
}

export function createTitleDwellRunner({
  now = defaultNow,
  requestFrame,
  budgetMs = 4,
  ledger = null,
  isHidden = defaultHidden,
  defaultDoor = () => 'swarm',
  coolDownFrameMs = 33,
  starveMs = 10000,
} = {}) {
  const lanes = [];
  const laneState = new Map(); // lane -> { done, handedOver }
  const out = { done: false, wait: false };
  let started = false;
  let aborted = false;
  let scheduled = false;
  let chained = false; // the frame being scheduled follows a tick, so its gap is a real frame time
  let lastTickAt = -1;
  let coolSince = -1;
  let debtMs = 0;
  let spareMs = 0; // what the last tick left of its budget: charged work uses this up first
  let chargedOutside = 0;
  let tickNo = 0;
  let focused = null;
  let pendingHover = null;
  let pendingHoverAt = 0;
  let order = null; // lanes sorted for the current door, rebuilt on change only
  let handedItems = [];
  const stats = {
    ticks: 0, workedTicks: 0, coolDownSkips: 0, hiddenSkips: 0, stepsRun: 0,
    spentMs: 0, worstTickMs: 0, worstFrameGapMs: 0, framesOver33: 0, overspends: 0,
    overspendList: [], handedOver: 0, handOverReason: null, itemsDone: 0, debtMs: 0,
    frameCostMax: 0, frameCostP95: 0, frameCostSamples: 0, door: null, started: false,
  };
  const frameRing = new Float32Array(FRAME_RING);
  let frameRingN = 0;

  const dwellLive = () => started && !aborted;
  const eligibleLane = (lane) => {
    const st = laneState.get(lane);
    if (!st || st.done) return false;
    if (!lane.persistent && !dwellLive()) return false;
    return true;
  };
  const activeDoor = () => focused || defaultDoor() || 'swarm';

  function rebuildOrder() {
    const door = activeDoor();
    stats.door = door;
    order = lanes.slice().sort((a, b) => {
      const ad = a.door === door ? 0 : 1;
      const bd = b.door === door ? 0 : 1;
      if (ad !== bd) return ad - bd;
      return (a.priority || 0) - (b.priority || 0);
    });
  }

  function anyWork() {
    if (debtMs > 0) return true;
    // A hover waiting out its debounce is work: the tick that applies it must still come when idle.
    if (pendingHover) return true;
    for (let i = 0; i < lanes.length; i++) {
      const lane = lanes[i];
      if (eligibleLane(lane) && lane.hasWork()) return true;
    }
    return false;
  }

  function schedule() {
    if (scheduled || typeof requestFrame !== 'function') return;
    scheduled = true;
    requestFrame(tick);
  }

  function wake() {
    if (scheduled) return;
    chained = false;
    schedule();
  }

  function applyHover(t) {
    if (pendingHover && t - pendingHoverAt >= HOVER_DEBOUNCE_MS) {
      focused = pendingHover;
      pendingHover = null;
      order = null;
    }
  }

  function tick() {
    scheduled = false;
    tickNo++;
    stats.ticks++;
    const t = now();
    const hadGap = chained && lastTickAt >= 0;
    const gap = hadGap ? t - lastTickAt : 0;
    lastTickAt = t;
    chained = false;
    spareMs = 0;

    if (isHidden()) {
      stats.hiddenSkips++;
      coolSince = -1;
      if (anyWork()) { chained = false; schedule(); }
      return;
    }
    if (dwellLive() && hadGap) {
      if (gap > stats.worstFrameGapMs) stats.worstFrameGapMs = gap;
      if (gap > coolDownFrameMs) stats.framesOver33++;
    }
    applyHover(t);
    const cool = hadGap && gap > coolDownFrameMs;
    if (cool) {
      stats.coolDownSkips++;
      if (coolSince < 0) coolSince = t;
      else if (dwellLive() && t - coolSince >= starveMs) { handOverDwell('starved'); coolSince = -1; }
    } else coolSince = -1;

    let avail = budgetMs - debtMs;
    let used = 0;
    if (avail <= 0) {
      debtMs -= budgetMs;
      avail = 0;
    } else {
      debtMs = 0;
      if (!order) rebuildOrder();
      let worked = false;
      for (let i = 0; i < order.length && avail - used > 0; i++) {
        const lane = order[i];
        if (!eligibleLane(lane) || !lane.hasWork()) continue;
        if (cool && !lane.persistent) continue;
        const give = avail - used;
        out.done = false; out.wait = false;
        const t0 = now();
        try { lane.step(give, out); } catch (error) {
          out.done = true;
          if (typeof console !== 'undefined') console.warn('[title-dwell] lane failed', lane.id, error);
        }
        const spent = Math.max(0, now() - t0);
        used += spent;
        worked = true;
        stats.stepsRun++;
        if (spent > give * 2 && spent > 1) {
          stats.overspends++;
          if (stats.overspendList.length < 16) stats.overspendList.push({ id: lane.id, ms: spent });
        }
        if (out.done) { laneState.get(lane).done = true; stats.itemsDone++; }
      }
      if (worked) stats.workedTicks++;
      if (used > avail) debtMs = used - avail;
      else if (!cool) spareMs = avail - used;
    }
    const total = used + chargedOutside;
    chargedOutside = 0;
    stats.spentMs += used;
    if (used > stats.worstTickMs) stats.worstTickMs = used;
    stats.debtMs = debtMs;
    if (total > 0 && ledger && typeof ledger.note === 'function') ledger.note(total);
    if (anyWork()) { chained = true; schedule(); }
  }

  function handOverDwell(reason) {
    const items = [];
    for (const lane of lanes) {
      if (lane.persistent) continue;
      const st = laneState.get(lane);
      if (!st || st.handedOver) continue;
      st.handedOver = true;
      try { lane.abort?.(); } catch { /* an abort never blocks the hand-over */ }
      if (!st.done) {
        let got = null;
        try { got = lane.handOver?.(); } catch { got = null; }
        if (Array.isArray(got)) for (const item of got) items.push(item);
      }
    }
    aborted = true;
    stats.handedOver += items.length;
    stats.handOverReason = reason;
    handedItems = items;
    // Unfinished work goes to the loading veil: the owner registers each item as a hard gate.
    if (items.length && handOverSink) { try { handOverSink(items); } catch { /* the sink never blocks Play */ } }
    return items;
  }

  const runner = {
    registerLane(lane) {
      if (!lane || typeof lane.step !== 'function' || !lane.id) throw new Error('title dwell lane needs id and step');
      if (typeof lane.hasWork !== 'function') lane.hasWork = () => true;
      const at = lanes.findIndex((l) => l.id === lane.id);
      if (at >= 0) { lanes.splice(at, 1); }
      lanes.push(lane);
      laneState.set(lane, { done: false, handedOver: false });
      order = null;
      wake();
      return () => runner.unregisterLane(lane.id);
    },
    unregisterLane(id) {
      const at = lanes.findIndex((l) => l.id === id);
      if (at < 0) return;
      laneState.delete(lanes[at]);
      lanes.splice(at, 1);
      order = null;
    },
    /** The title is interactive: dwell lanes may run. A door focused earlier is honoured. */
    start() {
      started = true; aborted = false; stats.started = true; handedItems = [];
      for (const lane of lanes) { const st = laneState.get(lane); if (st) st.handedOver = false; }
      order = null;
      wake();
    },
    /** A lane's work is done or new work arrived. Cheap; safe to call from anywhere. */
    wake,
    focusDoor(door, { source = 'focus' } = {}) {
      if (!DOORS.includes(door)) return;
      if (source === 'hover') {
        if (focused === door) { pendingHover = null; return; }
        if (pendingHover !== door) { pendingHover = door; pendingHoverAt = now(); }
        wake();
        return;
      }
      pendingHover = null;
      if (focused === door) return;
      focused = door;
      order = null;
      wake();
    },
    /** Play pressed. Synchronous. Dwell lanes stop and return what they did not finish. */
    abortAndHandOver() {
      if (aborted) return [];
      return handOverDwell('play');
    },
    handedOverItems() { return handedItems; },
    /** Start failed / back at the title: idle again, door focus cleared, ready for start(). */
    reset() {
      started = false; aborted = false; focused = null; pendingHover = null; handedItems = [];
      debtMs = 0; spareMs = 0; coolSince = -1; order = null;
      for (const lane of lanes) {
        const st = laneState.get(lane);
        if (st) { st.done = false; st.handedOver = false; }
        try { lane.reset?.(); } catch { /* ignore */ }
      }
      stats.started = false;
    },
    /**
     * A lane did measured work outside its step (a parked generator's slice): debit it. Only what
     * does not fit in the last tick's spare is debt, and only that part is billed to the shared
     * frame ledger. The rest ran in its own frame, so the next frame's slicers must not pay it too.
     */
    charge(ms) {
      const v = Math.max(0, Number(ms) || 0);
      if (!v) return;
      const covered = Math.min(spareMs, v);
      spareMs -= covered;
      debtMs += v - covered;
      chargedOutside += v - covered;
      stats.spentMs += v;
    },
    noteFrameCost(ms) {
      const v = Math.max(0, Number(ms) || 0);
      frameRing[frameRingN % FRAME_RING] = v;
      frameRingN++;
      if (v > stats.frameCostMax) stats.frameCostMax = v;
    },
    isStarted: () => started,
    isHidden: () => isHidden(),
    isAborted: () => aborted,
    activeDoor,
    /** The door the player focused or hovered (null until they do; `activeDoor` falls back to the default). */
    focusedDoor: () => focused,
    laneIds: () => lanes.map((l) => l.id),
    /** Lane ids in the order a tick would run them (tests, report). */
    order() { if (!order) rebuildOrder(); return order.map((l) => l.id); },
    report() {
      const n = Math.min(frameRingN, FRAME_RING);
      if (n) {
        const sorted = Array.from(frameRing.subarray(0, n)).sort((a, b) => a - b);
        stats.frameCostP95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
      }
      stats.frameCostSamples = frameRingN;
      return {
        ...stats,
        overspendList: stats.overspendList.slice(),
        budgetMs,
        note: `budget is ${budgetMs} ms of measured work per tick; one bounded paintWarm may exceed it (see overspends)`,
      };
    },
  };
  return runner;
}

let singleton = null;
let handOverSink = null;

/**
 * Where unfinished dwell work goes on Play. Items are `{ id, finish() -> Promise }`; the sink
 * (main.js) registers each as a named hard admission gate the loading veil waits on (R27).
 */
export function setTitleHandOverSink(fn) { handOverSink = typeof fn === 'function' ? fn : null; }

/**
 * The one runner. Created on first use with the UI frame clock, the glTF paced-spend ledger and the
 * default door; main.js, uiRoot.js and the lanes all reach it here, so there is never a second one.
 * `configure` only applies on the creating call.
 */
export function getTitleDwellRunner(configure) {
  if (!singleton) {
    singleton = createTitleDwellRunner({
      requestFrame: (fn) => requestUiFrame(fn),
      ledger: { note: notePacedFrameSpend },
      budgetMs: 8,
      ...(typeof configure === 'function' ? configure() : (configure || {})),
    });
  }
  return singleton;
}

/** Test seam. */
export function resetTitleDwellRunnerForTests() { singleton = null; }
