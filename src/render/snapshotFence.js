import { coastAlpha } from '../core/math.js';
export { coastAlpha, EXTRAPOLATION_DECAY_TAU_S } from '../core/math.js';
// Presentation snapshot fence. Render reads the latest complete packed frame,
// never live entity objects. Required before a simulation Worker.

import { createPresentationSnapshot, SNAPSHOT_COLUMNS } from './presentationSnapshot.js';

// E1 playout buffer: the presented moment plays at NEWEST − playoutDelay, so arrival
// jitter (worker replies at 2–10 Hz under load) lands inside history instead of on the
// drawn frame. 18 buffers ≈ 300 ms of packs at pack-per-tick — the delay plus the
// extrapolation window always have real history to interpolate against.
// ENGINE slice 1: 48 buffers (≈0.8 s at 60 fps, ≈1.4 s at 35 fps) so a bounded catch-up after a
// burst always has recorded history to play instead of re-seating past it.
export const SNAPSHOT_FENCE_BUFFERS = 48;
/**
 * Longest the presented moment may run past the latest completed pack (worker silence). This is the
 * game's ONE extrapolation owner (ONE WORLD CLOCK): bodies coast along their pair velocity for at
 * most this long, easing off with EXTRAPOLATION_DECAY_TAU_S, and then the presented clock holds.
 * Every world layer takes its delta from that clock (worldFrame.js), so past this bound the whole
 * world holds together and resumes together. A second of invented motion per layer is what let
 * layers drift apart during a stall.
 */
export const PRESENTATION_EXTRAPOLATION_S = 0.1;
/**
 * A forward gap larger than this re-seats (the correction blend heals each body over a few frames).
 * Smaller gaps are closed by the rate servo, which is capped close to 1x: the world never
 * fast-forwards to repay lost time, it loses the time.
 */
export const PLAYOUT_RESEAT_GAP_S = 0.5;
/** A stream restart landing within this of the drawn moment keeps the clock monotone (no hop back). */
const PLAYOUT_SOFT_RESTART_S = 0.25;
/** A backlog behind the wall-paced target larger than this re-seats instead of trailing for seconds. */
export const PLAYOUT_BACKLOG_RESEAT_S = 0.5;
/** A raw (unclamped) frame longer than this is a re-entered tab: re-seat instead of catching up. */
export const PLAYOUT_RESEAT_FRAME_S = 1.0;
/** Correction blending: discontinuities above JUMP heal over DECAY; above TELEPORT they snap. */
export const BLEND_DECAY_S = 0.15;
/** Critically damped heal rate (1/s): ~90 % of a correction heals in 0.3 s, starting at rest. */
const BLEND_HEAL_OMEGA = 13;
const BLEND_JUMP_WU = 0.05;
const BLEND_TELEPORT_WU = 150;
const BLEND_YAW_JUMP_RAD = 0.01;
const BLEND_SETTLE_WU = 0.02;
function wrapPi(angle) {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
/**
 * Fastest the presented clock may run while closing a backlog. Close to 1x on purpose: a 2x replay
 * is the "blip" — the whole picture lurching forward after a stall.
 */
export const PLAYOUT_CATCHUP_RATE_MAX = 1.25;
/** Phase error at which catch-up starts to exceed the ordinary +20 % servo, and where it saturates. */
const PLAYOUT_CATCHUP_START_S = 0.08;
const PLAYOUT_CATCHUP_FULL_S = 0.4;
/** How fast the widened catch-up/settle share may change (rate units per second). */
const PLAYOUT_CATCHUP_SLEW_PER_S = 1.5;
/** Ahead of target (after a coast), the clock may slow to this rate as the error grows to FULL. */
const PLAYOUT_SETTLE_RATE_MIN = 0.8;
/** A dry commit counts only when the clock overran the newest sample by less than this. */
const PLAYOUT_DRY_DEPTH_S = 0.05;
/**
 * Adaptive playout delay. The target moment is the wall-paced estimate of the newest sim moment
 * minus this delay, and the presented clock then advances by the frame — so the drawn moment sits
 * (delay − one frame) behind it. The jitter buffer below prices the delay from how late packs
 * really arrive: a clean 60 Hz stream draws a few ms behind the newest pack, a jittery one by its
 * usual lateness. This is the number the player feels as input latency on his own ship and on
 * the camera that rides it, so it is bounded and measured, never unbounded. A fresh fence starts
 * at a safe 50 ms and gives it back within about 0.2 s, once the stream has priced itself.
 */
export const PLAYOUT_DELAY_MIN_S = 1 / 60 + 0.001;
export const PLAYOUT_DELAY_MAX_S = 0.1;
export const PLAYOUT_DELAY_START_S = 0.05;
const PLAYOUT_CONFIGURED_MS = Object.freeze({
  minMs: PLAYOUT_DELAY_MIN_S * 1000,
  maxMs: PLAYOUT_DELAY_MAX_S * 1000,
  startMs: PLAYOUT_DELAY_START_S * 1000,
});
/**
 * The adaptive delay is sized from the observed pack cadence, not parked at the configured
 * 100 ms ceiling. At a 124 ms reply interval the newest pack itself steps 124 ms of sim time
 * every arrival; a 100 ms reserve leaves the presented moment past the newest sample for part
 * of every cycle at 60 fps and drains to ~19 ms at 12.3 fps. The floor therefore tracks the
 * worst recent pack interval plus a margin, and the effective ceiling grows with it. The
 * configured healthy floor keeps a tick plus a small jitter margin in reserve; sparse or
 * jittery streams raise the floor from their measured cadence. `playoutDelayMaxMs` reports
 * the effective ceiling in the trace.
 */
const PLAYOUT_DELAY_INTERVAL_MARGIN_S = 0.002;
const PLAYOUT_DELAY_DYNAMIC_HEADROOM_S = 0.03;
const PLAYOUT_INTERVAL_RING = 32;
/** A forward gap is a delta beyond this multiple of the learned reply interval (and the re-seat floor). */
const PLAYOUT_SILENCE_INTERVAL_FACTOR = 2.5;
/**
 * Longest reply interval the interval ring learns as cadence rather than silence. Covers the
 * documented 2–10 Hz worker reply floor (500 ms) with jitter; a multi-second gap is never learned
 * and therefore still re-seats.
 */
const PLAYOUT_INTERVAL_LEARN_MAX_S = 0.7;
/** Raw (unclamped) frame interval beyond which a frame is not a cadence/rate sample. */
const PLAYOUT_MAX_FRAME_GAP_S = 0.5;
/**
 * Phase-correction horizon for the presented clock (the PLL's proportional band). A
 * 100 ms phase error asks for the full ±20 % rate correction; the correction is bounded,
 * so the clock eases toward its delayed target over ~0.3–0.5 s instead of closing 43 % of
 * the gap in one frame (the old τ = 30 ms was ~3× too fast and read as a jump).
 */
export const PLAYOUT_CORRECTION_TAU_S = 0.1;
/**
 * Ordinary presented-rate correction bounds. Speeding up is held to a few percent (a fast-forward
 * is the blip); slowing down keeps its 20 % so the playout reserve rebuilds after a dry spell —
 * every world layer slows with it, which reads as one steady picture.
 */
const PLAYOUT_RATE_FAST = 1.08;
const PLAYOUT_RATE_SLOW = 0.8;
/** A measured stream rate below this is a slow stream (it re-seeds the rate quickly on recovery). */
const PLAYOUT_SLOW_STREAM_RATE = 0.8;
/** Applied-delay easing horizon (the target itself is bounded and moves in small steps). */
const PLAYOUT_DELAY_TAU_S = 0.08;
/**
 * Jitter buffer (CLOCK-2). The reserve is sized from how late packs actually arrive, never from
 * the reserve itself. Every commit records the largest staleness the stream showed since the
 * previous commit — the wall-paced estimate of "now" minus the newest pack, i.e. how long the
 * presented clock had to run on old history. The delay target is a high quantile of those
 * samples, plus one presented frame (the clock advances by the frame after the target is read),
 * plus a small margin. A clean 60 Hz stream therefore draws about one margin behind the newest
 * pack; a jittery one draws behind it by its usual lateness. An arrival later than the quantile
 * is covered by the bounded extrapolation and healed by the correction blend; it does not move
 * the reserve. The target rises at once when the quantile rises and falls quickly when it falls.
 */
const PLAYOUT_JITTER_RING = 32;
const PLAYOUT_JITTER_QUANTILE = 0.85;
const PLAYOUT_JITTER_MARGIN_S = 0.003;
/** Samples needed before the target may fall below its start (a cold ring cannot price jitter). */
const PLAYOUT_JITTER_MIN_SAMPLES = 8;
/** Share of the excess over the priced need given back per commit while the reserve shrinks. */
const PLAYOUT_DELAY_DECREASE_SHARE = 0.2;
/** Presented-frame horizon for the frame term of the reserve (an EMA, so a frame spike is not priced). */
const PLAYOUT_FRAME_EMA_S = 0.25;
/** The delay floor is sized from this quantile of recent pack intervals, not the single worst. */
const PLAYOUT_INTERVAL_QUANTILE = 0.9;
/**
 * Rate modulation past the newest sample (CLOCK-2). Up to COAST_CLOCK_FREE_S past it — ordinary
 * arrival jitter the shallow reserve does not cover — the clock runs at full rate, so a late
 * reply never dips the speed of the world. Beyond that — a worker silence — the clock eases off
 * exponentially with COAST_CLOCK_TAU_S, so the world glides into the hold at the end of the
 * coast window over roughly 150 ms of wall time instead of running into it at speed. History
 * ahead of the clock plays at full rate: the reserve is no longer slowed through on approach
 * (that slowdown alone held the presented moment ~35 ms behind the newest pack).
 */
const COAST_CLOCK_FREE_S = 0.033;
const COAST_CLOCK_TAU_S = 0.06;
const COAST_CLOCK_RATE_MIN = 0.05;
/**
 * Sim-rate measurement window. A bursty worker (four ticks in one reply, then silence) must
 * not be mistaken for a fast clock: the EMA averages the sim-time the newest pack gained per
 * presented wall second over a full second before it can move the playback rate far.
 */
const PRESENTATION_RATE_WINDOW_S = 1.0;
const PRESENTATION_RATE_MAX = 1.1; // the worker never repays more than a few ticks of debt, so the stream itself stays near 1x
const PRESENTATION_RATE_IDLE_S = 0.3;
const PRESENTATION_SLOW_RATE_INTERVALS = 3;
const PRESENTATION_FAST_RESEED_S = 0.2;
/**
 * Bounded velocity extrapolation past the newest pack, measured in the pair's OWN hop. A
 * 390 wu/s hull at 60 Hz hops 6.5 wu per tick; the old fixed 40 wu cap rejected that
 * legitimate extrapolation at the 150 ms window boundary and snapped the hull back.
 * Reject only a hop that is itself teleport-sized, and clamp the extrapolation parameter
 * to the hop count the 150 ms window can reach (9 hops at 60 Hz, 12 gives headroom).
 */
const EXTRAPOLATION_MAX_HOPS = 24;
/** Bytes written into the packed columns for one entity. All column kinds are 4-byte. */
export const PACKED_BYTES_PER_ENTITY = Object.values(SNAPSHOT_COLUMNS)
  .reduce((total, spec) => total + spec.stride, 0) * 4;
/** Bytes recorded for one journal event: kind + index + payload, all u32. */
export const PACKED_BYTES_PER_JOURNAL_EVENT = 12;
/** Commits of byte counts kept for p50/p95 reporting. Preallocated — no per-frame allocation. */
export const PACK_BYTES_RING = 64;

// E10/E1 diagnostic seam: the fence instance lives inside the renderer, so the most recent
// fence registers itself here for the frame-truth recorder (and any future probe). Read-only —
// registration must never affect presentation.
let latestCreatedFence = null;
export function getLatestSnapshotFence() {
  return latestCreatedFence;
}

function readonlyColumns(columns) {
  // Ownership is the immutability boundary: only the writer slot can call
  // write(), and commit rotates to another slot before the next pack. Do not
  // proxy typed-array element reads on the render hot path. The facade is built once per buffer;
  // getters resolve the current typed-array value because presentationSnapshot grows by replacing
  // columns[name] when a population spike exceeds capacity.
  const facade = {};
  for (const name of Object.keys(columns || {})) {
    Object.defineProperty(facade, name, {
      enumerable: true,
      configurable: false,
      get() { return columns[name]; },
    });
  }
  return Object.freeze(facade);
}

export function createSnapshotFence(options = {}) {
  const buffers = Array.from({ length: SNAPSHOT_FENCE_BUFFERS }, () => {
    const snapshot = createPresentationSnapshot({
      capacity: options.capacity || 256,
      journalCapacity: options.journalCapacity,
    });
    const indexByEntityId = new Map();
    const publishedColumns = readonlyColumns(snapshot.columns);
    const state = {
      snapshot,
      indexByEntityId,
      sealed: true,
      simTime: 0,
      sequence: 0,
      // Interpolation epoch. Two packs may only be interpolated against each other when the pose
      // stream between them is continuous; a sector jump or a mirror rebuild reassigns slots and
      // teleports every body, so packs on either side of one are not comparable.
      poseEpoch: 0,
      // Slot→packed-row hint table for the pack that committed this buffer. The mesh
      // apply resolves a row by one typed-array read instead of an identity-map probe;
      // every read is verified against the entityId column and misses fall back to the
      // map, so the table is a pure accelerator — semantics stay fail-closed.
      slotRows: new Int32Array(0),
      // When true the identity map does not describe this buffer's latest pack (the
      // membership-stable fast path left it stale on purpose). The first identity
      // lookup rebuilds it from the entityId column — a pure derivation, so callers
      // that never probe pay nothing.
      indexStale: false,
      // Diagnostic: how many times the identity map was rebuilt. The presented-pose reader
      // scans the entityId column for a stale pack instead of minting the whole Map; this
      // counter proves the recorder does not rebuild ~150 entries per presented frame.
      indexRebuilds: 0,
      // Direct-mapped probe cache for the stale-column path. A sealed pack's row order never
      // changes, so one scan per entity per pack is enough; repeated anchor/recorder reads
      // (tether endpoints, player pose) hit this cache instead of walking the id column.
      probeIds: new Uint32Array(16),
      probeRows: new Int32Array(16).fill(-1),
      probeSeqs: new Int32Array(16).fill(-1),
      presentedScans: 0,
    };
    function ensureSlotRows(slots) {
      const needed = Math.max(0, Math.floor(Number(slots) || 0));
      if (state.slotRows.length >= needed) return;
      let next = state.slotRows.length || 64;
      while (next < needed) next *= 2;
      state.slotRows = new Int32Array(next);
    }
    function rebuildIndex() {
      indexByEntityId.clear();
      const ids = snapshot.columns.entityId;
      const n = snapshot.count | 0;
      for (let i = 0; i < n; i++) indexByEntityId.set(ids[i] >>> 0, i);
      state.indexStale = false;
      state.indexRebuilds++;
    }
    const publishedIndexByEntityId = Object.freeze({
      get(entityId) { if (state.indexStale) rebuildIndex(); return indexByEntityId.get(entityId); },
      has(entityId) { if (state.indexStale) rebuildIndex(); return indexByEntityId.has(entityId); },
      get size() { if (state.indexStale) rebuildIndex(); return indexByEntityId.size; },
    });
    state.publishedIndexByEntityId = publishedIndexByEntityId;
    state.publishedColumns = publishedColumns;
    const writable = {
      get schema() { return snapshot.schema; },
      get columns() { return snapshot.columns; },
      get count() { return snapshot.count; },
      get capacity() { return snapshot.capacity; },
      get generation() { return snapshot.generation; },
      get journalDropped() { return snapshot.journalDropped; },
      get slotRows() { return state.slotRows; },
      beginFrame(expectedCount, slotCapacity = 0) {
        if (state.sealed) state.sealed = false;
        indexByEntityId.clear();
        state.indexStale = false;
        ensureSlotRows(slotCapacity);
        if (slotCapacity > 0) state.slotRows.fill(-1, 0, slotCapacity);
        return snapshot.beginFrame(expectedCount);
      },
      // Membership-stable fast pack: the identity map is left stale rather than
      // cleared+re-minted — the bulk column blit already produced identical rows,
      // and any later identity probe rebuilds the map on first access. slotRows is
      // left for the caller to adopt from the previous pack's table.
      beginFrameReuse(expectedCount, slotCapacity = 0) {
        if (state.sealed) state.sealed = false;
        state.indexStale = true;
        ensureSlotRows(slotCapacity);
        return snapshot.beginFrame(expectedCount);
      },
      blitColumnsFrom(...args) {
        if (state.sealed) throw new Error('Presentation snapshot fence buffer is sealed');
        return snapshot.blitColumnsFrom(...args);
      },
      rewriteAt(...args) {
        if (state.sealed) throw new Error('Presentation snapshot fence buffer is sealed');
        return snapshot.rewriteAt(...args);
      },
      write(...args) {
        if (state.sealed) throw new Error('Presentation snapshot fence buffer is sealed');
        const index = snapshot.write(...args);
        state.indexByEntityId.set(args[0] >>> 0, index);
        return index;
      },
      copyRow(previousSnapshot, sourceIndex) {
        if (state.sealed) throw new Error('Presentation snapshot fence buffer is sealed');
        const index = snapshot.copyRow(previousSnapshot.columns, sourceIndex);
        state.indexByEntityId.set(previousSnapshot.columns.entityId[sourceIndex] >>> 0, index);
        return index;
      },
      setTint(...args) {
        if (state.sealed) throw new Error('Presentation snapshot fence buffer is sealed');
        return snapshot.setTint(...args);
      },
      setLean(...args) {
        if (state.sealed) throw new Error('Presentation snapshot fence buffer is sealed');
        return snapshot.setLean(...args);
      },
      setGeneration(...args) {
        if (state.sealed) throw new Error('Presentation snapshot fence buffer is sealed');
        return snapshot.setGeneration(...args);
      },
      record(...args) {
        if (state.sealed) throw new Error('Presentation snapshot fence buffer is sealed');
        return snapshot.record(...args);
      },
      drainJournal(...args) { return snapshot.drainJournal(...args); },
    };
    const published = Object.freeze({
      schema: snapshot.schema,
      columns: publishedColumns,
      get count() { return snapshot.count; },
      get capacity() { return snapshot.capacity; },
      get generation() { return snapshot.generation; },
      get journalDropped() { return snapshot.journalDropped; },
      get simTime() { return state.simTime; },
      get sequence() { return state.sequence; },
      get poseEpoch() { return state.poseEpoch; },
      get indexByEntityId() { return state.publishedIndexByEntityId; },
      get slotRows() { return state.slotRows; },
    });
    state.writable = Object.freeze(writable);
    state.published = published;
    return state;
  });
  let write = 0;
  let latest = -1;
  let previous = -1;
  let sequence = 0;
  let packCount = 0;
  const packBytesRing = new Float64Array(PACK_BYTES_RING);
  let packBytesIndex = 0;
  let packBytesCount = 0;
  let lastBytesPacked = 0;
  let lastPackMembership = null;
  let presentedTime = NaN;
  let presentedSequence = -1;
  let presentedEpoch = -1;
  let presentedSnapshotTime = NaN;
  let presentationRate = 1;
  let rateWallS = 0;
  let rateSimS = 0;
  // E1 playout state: the adaptive delay and the buffer pair the presented moment
  // interpolates between (buffer indices, re-resolved every sample). The pair object is
  // allocated once at fence creation and only its fields move — the per-frame path must not
  // mint a bracket object per present.
  let playoutDelayS = PLAYOUT_DELAY_START_S;
  let servoExtra = 0;                // slewed catch-up/settle share beyond the ordinary servo
  let playoutDelayTargetS = PLAYOUT_DELAY_START_S;
  const presentedPair = { a: -1, b: -1, alpha: 1 };
  let presentedValid = false;        // a presented sample has run at least once
  let playoutDryEvents = 0;          // commits that landed with the buffer already dry
  // The minimum applied lead (newest − presented) seen since the last commit. A commit
  // prices the delay the viewer just experienced: the trough of the lead, not the value
  // in the instant the new pack lands (which includes the pack's own advance).
  let delayMinSinceCommitS = Infinity;
  // Raw newest-pack lead trough since the last commit: the clock reached/passed the newest
  // sample before the reply landed. This is the honest "dry buffer" detector; the wall-paced
  // lead is used for the reserve target because it does not swing with the reply staircase.
  let packLagMinSinceCommitS = Infinity;
  let rateSeeded = false;            // first real sim interval has set the playback rate
  let rateSeedSimS = 0;              // sim seconds accumulated for the seed
  let rateSeedWallS = 0;             // presented seconds accumulated for the seed
  let reseedFastRate = false;        // a confirmed slow stream needs prompt recovery on fast replies
  let packElapsedS = 0;              // presented time since the last observed reply
  let rateIdleS = 0;                 // presented time since the newest pack last advanced
  let slowRateSimS = 0;
  let slowRateWallS = 0;
  let slowRateIntervals = 0;
  // Wall-paced playout timeline (E1): the presented moment must not chase the newest pack's
  // staircase. `packAgeS` is the presented time elapsed since that pack landed; the estimated
  // sim moment is `newest + packAgeS * playbackRate`, so the target advances between replies
  // instead of sitting still and draining the reserve. Diagnostics report the lead against
  // THIS wall-paced moment; the raw newest-pack lead is still available as packLagMs.
  let packAgeS = 0;
  let gapResets = 0;
  let lastGapResetGapS = NaN;
  let lastGapResetSimTimeS = NaN;
  let lastGapResetRawElapsedS = NaN;
  // Worst recent pack interval (sim seconds) sizes the adaptive delay floor; the same value is
  // the learned cadence the silence detector multiplies, so a steady 400/500/600 ms stream is
  // never mistaken for a worker silence.
  const packIntervalRing = new Float64Array(PLAYOUT_INTERVAL_RING);
  const packIntervalSorted = new Float64Array(PLAYOUT_INTERVAL_RING);
  let packIntervalIndex = 0;
  let packIntervalCount = 0;
  let recentCadenceS = 0;
  // Jitter buffer: per-commit staleness samples (sim seconds) and the presented-frame EMA.
  const jitterRing = new Float64Array(PLAYOUT_JITTER_RING);
  const jitterSorted = new Float64Array(PLAYOUT_JITTER_RING);
  let jitterIndex = 0;
  let jitterCount = 0;
  let stalenessMaxSinceCommitS = 0;
  let frameEmaS = NaN;
  let jitterNeedS = NaN;
  // The cadence floor: one p90 pack interval plus a margin. It bounds how far the wall-paced
  // estimate of now may run past the newest pack and widens the ceiling for slow streams; the
  // reserve itself is priced by the jitter buffer and may sit below it.
  let effectiveDelayFloorS = PLAYOUT_DELAY_MIN_S;
  let effectiveDelayMaxS = PLAYOUT_DELAY_MAX_S;
  // Last commit the sampler observed. The pack delta is derived here (not from presentedTime)
  // so the first interval after boot is learnable and a restart rewind is ignored.
  let lastPackSequence = -1;
  let lastPackSimTimeS = NaN;
  // Scratch for the newest→oldest sealed-buffer ordering (no per-frame allocation).
  const bracketOrder = new Int32Array(SNAPSHOT_FENCE_BUFFERS);

  function clearPresentedPair() {
    presentedPair.a = -1;
    presentedPair.b = -1;
    presentedPair.alpha = 1;
  }

  function setPresentedPair(a, b, alpha) {
    presentedPair.a = a;
    presentedPair.b = b;
    presentedPair.alpha = alpha;
  }

  function resetSlowRateWindow() {
    slowRateSimS = 0;
    slowRateWallS = 0;
    slowRateIntervals = 0;
  }

  function notePackInterval(deltaS) {
    if (!(deltaS > 0)) return;
    packIntervalRing[packIntervalIndex] = deltaS;
    packIntervalIndex = (packIntervalIndex + 1) % PLAYOUT_INTERVAL_RING;
    if (packIntervalCount < PLAYOUT_INTERVAL_RING) packIntervalCount++;
    // p90 of the ring (ENGINE slice 4): one burst-sized delta (a main-thread stall that landed as
    // one pack) is not the cadence; sizing the floor from it drew the whole picture 300+ ms late.
    for (let i = 0; i < packIntervalCount; i++) packIntervalSorted[i] = packIntervalRing[i];
    const sorted = packIntervalSorted.subarray(0, packIntervalCount);
    sorted.sort();
    const worst = sorted[Math.min(packIntervalCount - 1,
      Math.floor(PLAYOUT_INTERVAL_QUANTILE * packIntervalCount))];
    // One p95+ interval of reserve keeps the presented moment inside recorded history even
    // at 12.3 fps; the configured 100 ms ceiling only holds while replies arrive at 60 Hz.
    effectiveDelayFloorS = Math.max(PLAYOUT_DELAY_MIN_S, worst + PLAYOUT_DELAY_INTERVAL_MARGIN_S);
    effectiveDelayMaxS = Math.max(
      PLAYOUT_DELAY_MAX_S, effectiveDelayFloorS + PLAYOUT_DELAY_DYNAMIC_HEADROOM_S,
    );
    recentCadenceS = worst;
    if (playoutDelayTargetS > effectiveDelayMaxS) playoutDelayTargetS = effectiveDelayMaxS;
  }

  // Price the reserve from one commit's staleness sample. Allocation-free (preallocated rings).
  function noteJitterSample(stalenessS) {
    if (!Number.isFinite(stalenessS)) return;
    jitterRing[jitterIndex] = Math.max(0, stalenessS);
    jitterIndex = (jitterIndex + 1) % PLAYOUT_JITTER_RING;
    if (jitterCount < PLAYOUT_JITTER_RING) jitterCount++;
    // Insertion sort of at most 32 values into the preallocated scratch (no view object per commit).
    for (let i = 0; i < jitterCount; i++) {
      const v = jitterRing[i];
      let j = i - 1;
      while (j >= 0 && jitterSorted[j] > v) { jitterSorted[j + 1] = jitterSorted[j]; j--; }
      jitterSorted[j + 1] = v;
    }
    const lateness = jitterSorted[Math.min(jitterCount - 1, Math.floor(PLAYOUT_JITTER_QUANTILE * jitterCount))];
    const frameS = Number.isFinite(frameEmaS) ? frameEmaS : 1 / 60;
    const need = Math.max(PLAYOUT_DELAY_MIN_S,
      Math.min(effectiveDelayMaxS, lateness + frameS + PLAYOUT_JITTER_MARGIN_S));
    jitterNeedS = need;
    if (need >= playoutDelayTargetS) {
      // Lateness rose: the reserve follows at once (the applied delay still eases, so no jump).
      playoutDelayTargetS = need;
    } else if (jitterCount >= PLAYOUT_JITTER_MIN_SAMPLES) {
      // Headroom: give the excess back quickly, never below the priced need.
      playoutDelayTargetS = Math.max(need,
        playoutDelayTargetS - (playoutDelayTargetS - need) * PLAYOUT_DELAY_DECREASE_SHARE - 0.0005);
    }
  }

  // The wall-paced estimate of the sim moment: the newest pack plus the presented time since
  // it landed, capped at one interval plus the extrapolation window so a worker silence cannot
  // invent an unbounded future. Both the servo target and diagnostics read this one quantity.
  function estimatedSimNowS(current) {
    const capS = effectiveDelayFloorS + PRESENTATION_EXTRAPOLATION_S;
    const ageS = Math.min(Math.max(0, packAgeS), capS);
    return current.simTime + ageS * presentationRate;
  }

  // Sealed buffers ordered newest→oldest by commit sequence (n ≤ SNAPSHOT_FENCE_BUFFERS).
  function orderedSealedBuffers() {
    let count = 0;
    for (let i = 0; i < buffers.length; i++) {
      const buffer = buffers[i];
      if (buffer.sealed && buffer.sequence > 0) bracketOrder[count++] = i;
    }
    for (let i = 1; i < count; i++) {
      const value = bracketOrder[i];
      let j = i - 1;
      while (j >= 0 && buffers[bracketOrder[j]].sequence < buffers[value].sequence) {
        bracketOrder[j + 1] = bracketOrder[j];
        j--;
      }
      bracketOrder[j + 1] = value;
    }
    return count;
  }

  function sameEpochPair(olderIdx, newerIdx) {
    return olderIdx >= 0 && newerIdx >= 0
      && buffers[olderIdx].poseEpoch === buffers[newerIdx].poseEpoch;
  }

  // Row lookup that honors a stale identity map without rebuilding it. The fast pack
  // (beginFrameReuse) leaves the map stale on purpose because membership did not move; the
  // recorder/anchor path only needs one id, so a column scan is cheaper than minting the
  // whole Map every presented frame. A sealed pack's row order is immutable, so the scan
  // result is cached per (pack sequence, id): repeated anchor reads pay one scan per pack,
  // not one per call.
  function presentedRowIndex(buffer, entityId) {
    if (!buffer) return -1;
    if (buffer.indexStale) {
      const want = entityId >>> 0;
      const lane = (Math.imul(want, 2654435761) >>> 0) & 15;
      const seq = buffer.sequence | 0;
      if (buffer.probeSeqs[lane] === seq && buffer.probeIds[lane] === want) {
        return buffer.probeRows[lane];
      }
      const ids = buffer.published.columns.entityId;
      const n = buffer.published.count | 0;
      let row = -1;
      for (let i = 0; i < n; i++) {
        if (ids[i] === want) { row = i; break; }
      }
      buffer.probeSeqs[lane] = seq;
      buffer.probeIds[lane] = want;
      buffer.probeRows[lane] = row;
      buffer.presentedScans++;
      return row;
    }
    return snapshotIndexOf(buffer.published, entityId);
  }

  // Raw (uncorrected) pose of one body for a bracket pair {a, b, alpha}.
  function rawPoseForPair(pair, entityId, out, slotHint = -1) {
    if (!pair || pair.b < 0) return null;
    const b = buffers[pair.b];
    if (!b || !b.sealed) return null;
    const a = pair.a >= 0 ? buffers[pair.a] : null;
    // The bracket resolver only ever pairs one pose stream; re-check here because callers can
    // restore a pair.
    if (a && (!a.sealed || a.poseEpoch !== b.poseEpoch)) return null;
    const rowB = slotHint >= 0
      ? snapshotRowForSlot(b.published, slotHint, entityId)
      : presentedRowIndex(b, entityId);
    if (rowB < 0) return null;
    const alpha = Number.isFinite(pair.alpha) ? pair.alpha : 1;
    const rowA = a && alpha !== 1
      ? (slotHint >= 0
        ? snapshotRowForSlot(a.published, slotHint, entityId)
        : presentedRowIndex(a, entityId))
      : -1;
    const pose = resolvePoseInto(
      b.published, rowA >= 0 ? a.published : null, entityId, alpha, -1, out, rowB, rowA,
    );
    if (!pose) return null;
    pose.rot = -2 * Math.atan2(pose.qy, pose.qw);
    return pose;
  }

  function presentedPoseInto(entityId, out, slotHint = -1) {
    if (!presentedValid) return null;
    const pose = rawPoseForPair(pairFor(entityId >>> 0), entityId, out, slotHint);
    if (!pose) return null;
    // The drawn pose carries this frame's correction offset (ENGINE slice 1), so every anchor
    // (tether, beam, trail, VFX) and every "what the player saw" reader agrees with the mesh.
    const rec = drawnRecords.get(entityId >>> 0);
    if (rec && rec.frame >= blendFrame - 1 && (rec.ox !== 0 || rec.oz !== 0 || rec.oyaw !== 0)) {
      pose.x += rec.ox;
      pose.z += rec.oz;
      if (rec.oyaw !== 0) {
        pose.rot = wrapPi(pose.rot + rec.oyaw);
        pose.qy = Math.sin(-pose.rot * 0.5);
        pose.qw = Math.cos(-pose.rot * 0.5);
      }
    }
    pose.valid = true;
    return pose;
  }

  /**
   * Resolve the history pair bracketing `timeS` into `out` ({a, b, alpha}) and return the alpha.
   * Pure with respect to fence state (it only reorders the scratch bracket list), so the blender
   * can ask where a body WAS under the current history without moving the presented pair.
   */
  function resolveBracketInto(timeS, fallbackAlpha, out) {
    const count = orderedSealedBuffers();
    if (count === 0) {
      out.a = -1; out.b = -1; out.alpha = 1;
      return fallbackAlpha;
    }
    const newestIdx = bracketOrder[0];
    const newest = buffers[newestIdx];
    const epoch = newest.poseEpoch;
    // A zero-step publication can replace data at the same moment. Keep the latest pack
    // for that stamp, and find an earlier time for the velocity pair. Packs stamped ahead
    // of the newest are a rewound/restarted stream, not history.
    let priorOfNewest = -1;
    for (let i = 1; i < count; i++) {
      const idx = bracketOrder[i];
      if (buffers[idx].poseEpoch !== epoch) break;
      if (buffers[idx].simTime < newest.simTime) { priorOfNewest = idx; break; }
    }
    if (priorOfNewest < 0) {
      // No blend source in this epoch (boot, or the first pack after a teleport):
      // draw the arriving pose exactly instead of guessing.
      out.a = -1; out.b = newestIdx; out.alpha = 1;
      return 1;
    }
    if (!(timeS < newest.simTime)) {
      // Extrapolation zone: the newest pair carries the freshest known velocity.
      // Coast, not a straight line into a wall (ENGINE slice 1): the pair velocity decays.
      const span = newest.simTime - buffers[priorOfNewest].simTime;
      const alpha = span > 0 ? coastAlpha(timeS - newest.simTime, span) : 1;
      out.a = priorOfNewest; out.b = newestIdx; out.alpha = alpha;
      return alpha;
    }
    // Walk only within the newest epoch. The first older pack from another epoch ends the
    // window: serving across it is exactly the old-sector ghost this contract forbids. A
    // same-epoch pack stamped ahead of the newest belongs to a rewound stream — skip it.
    let oldestSameEpoch = -1;
    let previousIdx = newestIdx;
    for (let i = 1; i < count; i++) {
      const idx = bracketOrder[i];
      if (buffers[idx].poseEpoch !== epoch) break;
      const newerIdx = previousIdx;
      const newer = buffers[newerIdx];
      const older = buffers[idx];
      if (!(older.simTime < newer.simTime)) continue;
      oldestSameEpoch = idx;
      if (timeS >= older.simTime && timeS <= newer.simTime) {
        const span = newer.simTime - older.simTime;
        const alpha = span > 0 ? (timeS - older.simTime) / span : 1;
        out.a = idx; out.b = newerIdx; out.alpha = alpha;
        // Guard the register: a must always be the older member (L4).
        if (buffers[out.a].sequence >= buffers[out.b].sequence) {
          out.a = -1;
        }
        return alpha;
      }
      previousIdx = idx;
    }
    // Behind all same-epoch history (clock lagged past the ring after a long hold): serve
    // the oldest pack of THIS epoch at alpha 0; the servo re-seats without a rewind.
    if (oldestSameEpoch >= 0) {
      out.a = -1; out.b = oldestSameEpoch; out.alpha = 0;
      return 0;
    }
    out.a = -1; out.b = newestIdx; out.alpha = 1;
    return 1;
}

  // ---- Drawn-pose correction blending (ENGINE slice 1) -------------------------------------
  // When new history lands, the pose it gives a body at the moment drawn LAST frame can differ from
  // what was drawn (its coast guess was wrong, or a correction arrived). Drawing the new pose raw is
  // the "blip". Instead each body keeps an offset: on a frame whose history changed, the offset
  // absorbs exactly that discontinuity (new-history pose at last frame's presented time minus last
  // frame's raw pose), so the drawn pose is continuous; the offset then decays over BLEND_DECAY_S.
  // Ordinary interpolation, catch-up and coasting never trip it: they are continuous in time. A
  // discontinuity beyond the teleport bar (respawn, dock, sector hop) snaps. Presentation only.
  const drawnRecords = new Map();
  let blendFrame = 0;
  let blendDt = 0;
  let blendPrevPresentedS = NaN;   // presented time of the previous drawn frame
  let blendHistoryChanged = false; // a pack committed since the previous drawn frame
  // A backlog re-seat moved the presented moment forward this frame. Each body is then somewhere
  // else for a good reason; its drawn pose keeps last frame's place and the heal carries it over a
  // few frames instead of teleporting it (a jump past BLEND_TELEPORT_WU still snaps).
  let blendReseatHeal = false;
  let blendSeenSequence = -1;
  let blendPrevValid = false;
  const blendPrevPair = { a: -1, b: -1, alpha: 1 };
  // ONE PRESENTED MOMENT: the player's ship uses the same bracket pair and clock as every
  // other body; identity never selects a separate time stream.
  const pairFor = () => presentedPair;
  const blendScratch = { x: 0, y: 0, z: 0, qy: 0, qw: 1, rot: 0, t: 1, index: -1, prev: -1 };
  function blendDrawnPoseInto(entityId, generation, x, z, yaw, out, slotHint) {
    const id = entityId >>> 0;
    const gen = Number.isInteger(generation) ? generation : -1;
    let rec = drawnRecords.get(id);
    const fresh = !rec || rec.gen !== gen || rec.frame < blendFrame - 1;
    if (fresh) {
      if (!rec) {
        rec = { gen, frame: 0, rx: 0, rz: 0, ryaw: 0, ox: 0, oz: 0, oyaw: 0, wx: 0, wz: 0, wyaw: 0,
          dx: 0, dz: 0, sx: 0, sz: 0, sv: false };
        drawnRecords.set(id, rec);
      }
      rec.gen = gen; rec.ox = 0; rec.oz = 0; rec.oyaw = 0; rec.wx = 0; rec.wz = 0; rec.wyaw = 0;
    } else if (rec.frame !== blendFrame) {
      if (blendReseatHeal) {
        const jx = rec.dx - x;
        const jz = rec.dz - z;
        const jump = Math.hypot(jx, jz);
        if (jump > BLEND_JUMP_WU && jump <= BLEND_TELEPORT_WU) {
          rec.ox = jx; rec.oz = jz;
          rec.wx = 0; rec.wz = 0;
        } else {
          rec.ox = 0; rec.oz = 0; rec.wx = 0; rec.wz = 0;
        }
        const dyaw = wrapPi((rec.ryaw + rec.oyaw) - yaw);
        rec.oyaw = Math.abs(dyaw) > BLEND_YAW_JUMP_RAD && Math.abs(dyaw) < Math.PI * 0.75 ? dyaw : 0;
        rec.wyaw = 0;
      } else if (blendHistoryChanged && blendPrevValid) {
        const was = rawPoseForPair(blendPrevPair, id, blendScratch, slotHint);
        if (was) {
          const dx = was.x - rec.rx;
          const dz = was.z - rec.rz;
          const jump = Math.hypot(dx, dz);
          if (jump > BLEND_TELEPORT_WU) {
            rec.ox = 0; rec.oz = 0; rec.oyaw = 0; rec.wx = 0; rec.wz = 0; rec.wyaw = 0;
          } else if (jump > BLEND_JUMP_WU) {
            rec.ox -= dx; rec.oz -= dz;
            // Match velocity too (C1): the offset starts moving so the drawn body keeps last
            // frame's speed, then the heal eases it onto the stream's own speed.
            if (blendDt > 0 && rec.sv) {
              rec.wx = (rec.sx - (x - was.x)) / blendDt;
              rec.wz = (rec.sz - (z - was.z)) / blendDt;
            }
          }
          const dyaw = wrapPi(was.rot - rec.ryaw);
          if (Math.abs(dyaw) > BLEND_YAW_JUMP_RAD && Math.abs(dyaw) < Math.PI * 0.75) rec.oyaw = wrapPi(rec.oyaw - dyaw);
        }
      }
      // Critically damped heal (exact step): the offset starts healing at zero speed and eases
      // in and out, so absorbing a correction never adds a velocity step to the drawn pose.
      if (blendDt > 0 && (rec.ox !== 0 || rec.oz !== 0 || rec.oyaw !== 0 || rec.wx !== 0 || rec.wz !== 0 || rec.wyaw !== 0)) {
        const w = BLEND_HEAL_OMEGA;
        const e = Math.exp(-w * blendDt);
        const kx = rec.wx + w * rec.ox; const kz = rec.wz + w * rec.oz; const ky = rec.wyaw + w * rec.oyaw;
        rec.ox = (rec.ox + kx * blendDt) * e; rec.wx = (rec.wx - w * kx * blendDt) * e;
        rec.oz = (rec.oz + kz * blendDt) * e; rec.wz = (rec.wz - w * kz * blendDt) * e;
        rec.oyaw = (rec.oyaw + ky * blendDt) * e; rec.wyaw = (rec.wyaw - w * ky * blendDt) * e;
        if (Math.abs(rec.ox) + Math.abs(rec.oz) < BLEND_SETTLE_WU && Math.abs(rec.wx) + Math.abs(rec.wz) < BLEND_SETTLE_WU * 10) {
          rec.ox = 0; rec.oz = 0; rec.wx = 0; rec.wz = 0;
        }
        if (Math.abs(rec.oyaw) < 1e-4 && Math.abs(rec.wyaw) < 1e-3) { rec.oyaw = 0; rec.wyaw = 0; }
      }
    }
    const drawnX = x + rec.ox;
    const drawnZ = z + rec.oz;
    if (!fresh && rec.frame === blendFrame - 1 && blendDt > 0) {
      rec.sx = drawnX - rec.dx; rec.sz = drawnZ - rec.dz; rec.sv = true;
    } else if (fresh) {
      rec.sv = false;
    }
    rec.dx = drawnX; rec.dz = drawnZ;
    rec.rx = x; rec.rz = z; rec.ryaw = yaw; rec.frame = blendFrame;
    out.x = drawnX; out.z = drawnZ; out.yaw = rec.oyaw === 0 ? yaw : wrapPi(yaw + rec.oyaw);
    return out;
  }

  const fence = {
    /** Start one drawn frame for correction blending; the heal clock is the presented delta. */
    beginBlendFrame() {
      blendFrame++;
      const presentedDelta = Number.isFinite(blendPrevPresentedS) && Number.isFinite(presentedTime)
        ? presentedTime - blendPrevPresentedS : 0;
      blendDt = presentedDelta > 0 ? Math.min(presentedDelta, 0.25) : 0;
      // Where the history now says each body was at the previous drawn moment.
      blendPrevValid = blendHistoryChanged && presentedValid && Number.isFinite(blendPrevPresentedS)
        && resolveBracketInto(blendPrevPresentedS, 1, blendPrevPair) !== undefined
        && blendPrevPair.b >= 0;
      if ((blendFrame & 255) === 0) {
        for (const [id, rec] of drawnRecords) if (rec.frame < blendFrame - 256) drawnRecords.delete(id);
      }
    },
    /**
     * Blend one body's raw presented pose (world x/z, yaw) into the pose to draw this frame.
     * `out` receives {x, z, yaw}. Call once per drawn body per frame, after beginBlendFrame.
     */
    blendDrawnPose(entityId, generation, x, z, yaw, out = {}, slotHint = -1) {
      return blendDrawnPoseInto(entityId, generation, x, z, yaw, out, slotHint);
    },
    /** The presented pose WITHOUT the correction offset — what applySnapshotPoseToMesh writes raw. */
    presentedRawPose(entityId, out = {}, slotHint = -1) {
      if (!presentedValid) return null;
      const pose = rawPoseForPair(pairFor(entityId >>> 0), entityId, out, slotHint);
      if (pose) pose.valid = true;
      return pose;
    },
    /** Forget every drawn record (epoch change, session reset). */
    clearDrawnPoses() { drawnRecords.clear(); },
    /** Current correction offset magnitude for an id (tests/probes). */
    drawnOffset(entityId) {
      const rec = drawnRecords.get(entityId >>> 0);
      return rec ? Math.hypot(rec.ox, rec.oz) : 0;
    },
    beginPack(expectedCount, simTime = 0, poseEpoch = 0, slotCapacity = 0) {
      const buffer = buffers[write];
      buffer.writable.beginFrame(expectedCount, slotCapacity);
      buffer.simTime = Number.isFinite(simTime) ? simTime : 0;
      buffer.sequence = sequence + 1;
      buffer.poseEpoch = Number.isFinite(poseEpoch) ? poseEpoch : 0;
      return buffer.writable;
    },
    // Same begin, for the membership-stable fast pack: the identity map is left
    // stale (first probe rebuilds it from the entityId column) and slotRows is
    // adopted from the previous pack's table instead of re-minted.
    beginPackReuse(expectedCount, simTime = 0, poseEpoch = 0, slotCapacity = 0) {
      const buffer = buffers[write];
      buffer.writable.beginFrameReuse(expectedCount, slotCapacity);
      buffer.simTime = Number.isFinite(simTime) ? simTime : 0;
      buffer.sequence = sequence + 1;
      buffer.poseEpoch = Number.isFinite(poseEpoch) ? poseEpoch : 0;
      return buffer.writable;
    },
    // Membership stamp the fast pack's eligibility compares against. The pack
    // records the world's allocations/retirements counters at every commit; a
    // stamp that still matches the world's counters proves the live set (and
    // therefore the packed row order) is unchanged.
    notePackMembership(diagnostics) {
      if (!diagnostics || !Number.isInteger(diagnostics.allocations)
        || !Number.isInteger(diagnostics.retirements)) {
        lastPackMembership = null;
        return;
      }
      lastPackMembership = {
        allocations: diagnostics.allocations | 0,
        retirements: diagnostics.retirements | 0,
      };
    },
    get packMembership() { return lastPackMembership; },
    commit() {
      const buffer = buffers[write];
      if (buffer.sealed) throw new Error('Presentation snapshot fence commit without beginPack');
      sequence++;
      previous = latest;
      latest = write;
      buffer.sealed = true;
      buffer.sequence = sequence;
      write = (write + 1) % SNAPSHOT_FENCE_BUFFERS;
      packCount++;
      lastBytesPacked = buffer.snapshot.count * PACKED_BYTES_PER_ENTITY
        + buffer.snapshot.journalCount * PACKED_BYTES_PER_JOURNAL_EVENT;
      packBytesRing[packBytesIndex] = lastBytesPacked;
      packBytesIndex = (packBytesIndex + 1) % PACK_BYTES_RING;
      if (packBytesCount < PACK_BYTES_RING) packBytesCount++;
      // E1 adaptive playout delay. The pack that just landed prices the delay the viewer
      // ACTUALLY experienced: the trough of the applied lead since the previous commit.
      // Reading the headroom at landing time overstates it by the pack's own advance (and
      // a coalesced burst prices the same gap once). A trough below the effective floor means
      // history ran dry; a comfortable trough above the band eases the delay back down.
      // The adjustment is bounded in both directions, so the delay stays inside the effective band.
      if (Number.isFinite(buffer.simTime) && presentedValid && Number.isFinite(presentedTime)) {
        if (buffer.poseEpoch !== presentedEpoch) {
          clearPresentedPair();
        } else if (Number.isFinite(delayMinSinceCommitS)) {
          // The presented clock reached the newest sample before this reply (it ran on
          // extrapolation): counted for the trace. A clock deep in coast is riding out a silence.
          if (Number.isFinite(packLagMinSinceCommitS) && packLagMinSinceCommitS <= 0
            && packLagMinSinceCommitS > -PLAYOUT_DRY_DEPTH_S) {
            playoutDryEvents++;
          }
          // Jitter buffer: how stale the stream got before this reply priced the reserve. A
          // silence long enough to leave the coast window is a stall, not jitter.
          if (stalenessMaxSinceCommitS < effectiveDelayFloorS + PRESENTATION_EXTRAPOLATION_S - 1e-6) {
            noteJitterSample(stalenessMaxSinceCommitS);
          }
        }
        delayMinSinceCommitS = Infinity;
        packLagMinSinceCommitS = Infinity;
        stalenessMaxSinceCommitS = 0;
      }
      return sequence;
    },
    /**
     * The newer pack of the pair the presented moment currently interpolates between
     * (E1 playout). Falls back to the newest committed pack before the first presented
     * sample. The PACK WRITERS must not consume this — they need `newestSnapshot()`.
     */
    latestSnapshot() {
      if (presentedValid && presentedPair && presentedPair.b >= 0
          && buffers[presentedPair.b].sealed) {
        return buffers[presentedPair.b].published;
      }
      if (latest < 0) return null;
      return buffers[latest].published;
    },
    /**
     * The older pack of the presented pair, or null when there is none. Guards the pose
     * epoch like the pack-stream predecessor it replaces.
     *
     * A sector jump teleports every body thousands of world units and reassigns mirror slots, so
     * the pack taken before the jump is not a pose the pack after it may be blended against.
     * Blending them anyway drew the player's own hull partway between the two sectors and, because
     * a standing-still root is neither dirty nor pose-delta, that wrong pose then froze for the
     * rest of the session. Packs only interpolate inside one continuous pose epoch.
     */
    previousSnapshot() {
      // While a presented sample is active the pair is the contract: if the bracket has no
      // older member (boot, the first pack of an epoch, a restart re-seat, or a clock lagging
      // past the oldest same-epoch pack), there is NO blend source. Falling through to the
      // newest previous/latest pair here handed the mesh a pack NEWER than its latest while
      // presentedPose drew `b` at alpha 0 — the mesh and its anchors disagreed by up to a
      // whole pack (E1 pair-selection hole). Serve null so both readers draw `b` exactly.
      if (presentedValid && presentedPair) {
        if (presentedPair.a < 0 || presentedPair.b < 0) return null;
        if (buffers[presentedPair.a].sealed && buffers[presentedPair.b].sealed
            && sameEpochPair(presentedPair.a, presentedPair.b)) {
          return buffers[presentedPair.a].published;
        }
        return null;
      }
      if (packCount < 2 || previous < 0 || latest < 0) return null;
      if (buffers[previous].poseEpoch !== buffers[latest].poseEpoch) return null;
      return buffers[previous].published;
    },
    /** The true newest committed pack — the pack writers' copy base. */
    newestSnapshot() {
      if (latest < 0) return null;
      return buffers[latest].published;
    },
    /**
     * The PRESENTED pose (position + heading + validity) of one entity on the ONE
     * presentation-space clock: the presented bracket pair blended at the presented alpha
     * (extrapolation included — alpha > 1 extends along A→B). This is what the meshes drew
     * this frame; the mirrored facade row answers the newest authoritative pose instead, so
     * every presentation anchor (tether/beam/trail/VFX) and every diagnostic that means
     * "what the player saw" must read here (E1/E10).
     */
    presentedPose(entityId, out = {}, slotHint = -1) {
      return presentedPoseInto(entityId, out, slotHint);
    },
    /** Position-only view of presentedPose, for the frame-truth recorder. */
    presentedRowPose(entityId, out = {}, slotHint = -1) {
      return presentedPoseInto(entityId, out, slotHint);
    },
    /**
     * Per-slot presented-sample token (E1 stop freeze-short). The render walk only re-posed a
     * row on a sim dirty bit or a `poseHasDelta`, so a hull that stopped while the presented
     * clock was still ~1–3 ticks behind froze at its last moving pose and snapped forward on
     * the next input; the tether anchor then led the hull by the whole reserve. The token
     * changes whenever the PRESENTED sample for this slot changes — a new bracket pair, an
     * alpha step, or a pose-byte change — and is stable for a genuinely static row, so a clean
     * row is re-posed while the presented clock approaches its stop and then left alone.
     *
     * `slotHint` resolves both bracket rows through the pack's slot table (two typed-array
     * reads) instead of scanning the entityId column.
     */
    presentedSampleToken(slot, entityId) {
      if (!presentedValid || !presentedPair || presentedPair.b < 0) return 0;
      const b = buffers[presentedPair.b];
      if (!b || !b.sealed) return 0;
      const rowB = slot >= 0
        ? snapshotRowForSlot(b.published, slot, entityId)
        : presentedRowIndex(b, entityId);
      if (rowB < 0) return 0;
      const a = presentedPair.a >= 0 ? buffers[presentedPair.a] : null;
      const alpha = Number.isFinite(presentedPair.alpha) ? presentedPair.alpha : 1;
      const rowA = a && a.sealed && a.poseEpoch === b.poseEpoch && alpha !== 1
        ? (slot >= 0
          ? snapshotRowForSlot(a.published, slot, entityId)
          : presentedRowIndex(a, entityId))
        : -1;
      const moving = rowA >= 0
        && rowPoseDiffers(a.published.columns, rowA, b.published.columns, rowB);
      // A row still healing a correction offset must be re-posed every frame until it settles.
      const rec = drawnRecords.get(entityId >>> 0);
      const healing = rec && (rec.ox !== 0 || rec.oz !== 0 || rec.oyaw !== 0);
      if (healing) return (Math.imul(rowPoseHash(b.published.columns, rowB) ^ blendFrame, 16777619) >>> 0) || 1;
      if (!moving) return rowPoseHash(b.published.columns, rowB);
      let hash = Math.imul(rowPoseHash(a.published.columns, rowA), 16777619)
        ^ rowPoseHash(b.published.columns, rowB);
      const alphaStep = Math.round(Math.max(0, Math.min(64, alpha)) * 512);
      hash = Math.imul(hash ^ alphaStep, 16777619);
      return (hash >>> 0) || 1;
    },
    // Sample once per drawn frame (elapsedS = wall frame time already scaled by the game time
    // scale). E1 playout buffer: the presented moment is a wall-clock-driven playback of
    // RECORDED history, NOT a chase of the newest state. Per frame:
    //   1. a wall-paced timeline advances by elapsed * rate (rate = measured sim-seconds per
    //      presented second, EMA over ~0.2 s windows) — a worker running at 0.67x draws as
    //      smooth 0.67x motion, and the target between replies does not sit still;
    //   2. the target moment is `estimatedSimNow − playoutDelay`, where estimatedSimNow is the
    //      newest pack's sim time plus the presented time elapsed since it landed. The delay
    //      floor tracks the observed pack interval, so a 124 ms reply cadence does not drain
    //      the reserve to ~19 ms between arrivals;
    //   3. the gap to that target closes with a no-overshoot exponential of fixed horizon
    //      (PLAYOUT_CORRECTION_TAU_S ≈ 90 ms to settle) — after extrapolation the clock
    //      re-seats smoothly; it never rewinds and never snaps;
    //   4. it may run past the newest sample by at most PRESENTATION_EXTRAPOLATION_S (150 ms):
    //      the returned alpha then exceeds 1 and applySnapshotPoseToMesh extrapolates each pose
    //      along its previous->latest velocity, bounded per row by EXTRAPOLATION_MAX_WU;
    //   5. a newest-pack sim delta beyond `max(PLAYOUT_MAX_GAP_S, 2.5 × learned interval)` (or a
    //      raw/unclamped hidden-tab frame) is a forward gap the buffer cannot stretch: the clock
    //      re-seats at `newest − delay` and reports `gapResets` instead of replaying a 3 s
    //      backlog for 12–14 s. A steady 400/500/600 ms cadence is learned instead, so it sizes
    //      the reserve and never re-seats.
    // The pair of history packs bracketing the presented moment is what latestSnapshot()/
    // previousSnapshot() serve until the next sample. Presentation only: the simulation stays
    // authoritative. `rawElapsedS` is the unclamped wall frame delta from the loop; it is a
    // separate argument because the fence's presented elapsed is clamped (0.25 s) and time-scaled.
    samplePresentationAlpha(elapsedS, accumulatorS, fixedDt, fallbackAlpha = 1, rawElapsedS = elapsedS, displayTimeS = NaN) {
      if (latest < 0) return fallbackAlpha;
      const current = buffers[latest].published;
      const rawElapsed = Number.isFinite(elapsedS) ? Math.max(0, elapsedS) : 0;
      const elapsed = Math.min(rawElapsed, 0.25);
      const rawFrameElapsed = Number.isFinite(rawElapsedS) ? Math.max(0, rawElapsedS) : rawElapsed;
      // Blend bookkeeping: the moment drawn last frame, and whether history changed since.
      blendPrevPresentedS = presentedValid ? presentedTime : NaN;
      blendHistoryChanged = current.sequence !== blendSeenSequence;
      blendReseatHeal = false;
      blendSeenSequence = current.sequence;
      // A paced worker already has a committed display tick. The visual pack
      // supplies its structural/appearance rows; it must not pace the fight a
      // second time or coast past the newest committed position.
      if (Number.isFinite(displayTimeS)) {
        const reset = !presentedValid || presentedEpoch !== current.poseEpoch
          || current.simTime < presentedSnapshotTime;
        if (reset && presentedValid) gapResets++;
        const target = Math.min(displayTimeS, current.simTime);
        presentedTime = reset ? target : Math.min(current.simTime, Math.max(presentedTime, target));
        presentedSnapshotTime = current.simTime;
        presentedEpoch = current.poseEpoch;
        presentedValid = true;
        let alpha = resolveBracketInto(presentedTime, 1, presentedPair);
        if (presentedPair.a < 0) {
          // First slot, jump or history overrun. Hold the current world,
          // never interpolate across a missing life or a different sector.
          presentedTime = current.simTime;
          setPresentedPair(-1, latest, 1);
          alpha = 1;
        }
        presentedSequence = buffers[presentedPair.b].sequence;
        return alpha;
      }
      // Learn the reply cadence before the silence decision. A new commit's sim delta is the
      // cadence sample (not the presented-clock delta, which is 0 on frames between replies and
      // NaN before the first sample). Intervals up to the 2 Hz floor are cadence; a multi-second
      // silence is never learned, so it still trips the gap detector below.
      packElapsedS += elapsed;
      // A single long interval cannot price the playback rate. A sustained slow stream
      // prices whole reply intervals below, avoiding partial windows between sparse replies.
      const afterIdle = rateIdleS > PRESENTATION_RATE_IDLE_S;
      const simDeltaS = current.simTime - presentedSnapshotTime;
      const reset = presentedEpoch !== current.poseEpoch
        || current.simTime < presentedSnapshotTime || !Number.isFinite(presentedTime);
      if (current.sequence !== lastPackSequence) {
        const previousPackSimTimeS = lastPackSimTimeS;
        const packIntervalElapsedS = packElapsedS;
        const packSequenceDelta = current.sequence - lastPackSequence;
        lastPackSequence = current.sequence;
        lastPackSimTimeS = current.simTime;
        packElapsedS = 0;
        const packDeltaS = current.simTime - previousPackSimTimeS;
        // A burst of commits between two samples is a backlog (a withheld-pack gate, a hidden
        // tab, a test's coalesced burst), not a reply cadence: its newest delta is several
        // replies wide. Learning it would hide the very gap the re-seat exists for.
        const coalescedBurst = packSequenceDelta > 1;
        const learnedInterval = !coalescedBurst && Number.isFinite(packDeltaS) && packDeltaS > 0
          && packDeltaS <= PLAYOUT_INTERVAL_LEARN_MAX_S;
        const deliveryElapsedS = rateIdleS + elapsed;
        if (learnedInterval && !reset && rawFrameElapsed <= PLAYOUT_MAX_FRAME_GAP_S
            && afterIdle && deliveryElapsedS <= PLAYOUT_INTERVAL_LEARN_MAX_S) {
          slowRateSimS += packDeltaS;
          slowRateWallS += deliveryElapsedS;
          slowRateIntervals++;
          if (slowRateIntervals >= PRESENTATION_SLOW_RATE_INTERVALS) {
            presentationRate = Math.min(PRESENTATION_RATE_MAX, slowRateSimS / slowRateWallS);
            reseedFastRate = presentationRate < PLAYOUT_SLOW_STREAM_RATE;
            rateSeeded = !reseedFastRate;
            resetSlowRateWindow();
          }
        } else if (packDeltaS !== 0) {
          resetSlowRateWindow();
        }
        if (learnedInterval) {
          notePackInterval(packDeltaS);
          // Seed the playback rate from a short run of replies (not one frame-boundary
          // interval): the presented elapsed is quantised to whole frames, so one interval can
          // read 0.756x at 0.109x. Summing until 100 ms of presented time averages the
          // quantisation out, and a coalesced reply still gains its ticks over the same window.
          if (!rateSeeded && !reset && rawFrameElapsed <= PLAYOUT_MAX_FRAME_GAP_S) {
            // The seed window must look like a reply interval, not a stall: a 320 ms idle
            // carrying one 16.7 ms tick is not a 0.05x playback rate. Slow steady cadences
            // (hundreds of ms) still qualify because the learned cadence is equally slow.
            // Once the stream really was slow, two tenths of frequent replies can restore
            // the rate without letting the normal one-second EMA build a visible backlog.
            const seedWindowS = reseedFastRate
              ? PRESENTATION_FAST_RESEED_S / 2
              : Math.max(recentCadenceS * 2, 0.05);
            if (packIntervalElapsedS > seedWindowS || (reseedFastRate && afterIdle)) {
              rateSeedSimS = 0;
              rateSeedWallS = 0;
            } else {
              rateSeedSimS += packDeltaS;
              rateSeedWallS += packIntervalElapsedS;
            }
            // Average whole reply intervals until the window is long enough that one frame of
            // quantisation cannot bias the seed: 1 s of presented time, and at least four
            // replies at a slow cadence.
            const seedMinS = reseedFastRate
              ? PRESENTATION_FAST_RESEED_S
              : Math.max(PRESENTATION_RATE_WINDOW_S, recentCadenceS * 4);
            if (rateSeedWallS >= seedMinS) {
              presentationRate = Math.max(0, Math.min(
                PRESENTATION_RATE_MAX, rateSeedSimS / rateSeedWallS,
              ));
              rateSeeded = true;
              reseedFastRate = false;
              rateWallS = 0;
              rateSimS = 0;
            }
          }
        }
      }
      // Forward gap the playout timeline cannot absorb: the newest pack is more than 2.5x the
      // learned reply interval ahead (never less than the 350 ms floor), or this is the first
      // frame after a hidden/occluded interval. A steady 2–10 Hz cadence stays below the learned
      // threshold and is priced into the reserve instead of re-seating every reply. Replaying a
      // true silence is the 12–14 s recovery the reviewer measured; re-seat in one frame instead.
      // ENGINE slice 1: only a teleport-sized backlog (> 2 s of sim) or a re-entered tab (> 1 s raw
      // frame) re-seats. Smaller bursts stay inside the 48-pack history and the rate servo plays
      // them out at a capped rate close to 1x; a larger backlog re-seats through the correction blend.
      const silenceThresholdS = Math.max(
        PLAYOUT_RESEAT_GAP_S, recentCadenceS * PLAYOUT_SILENCE_INTERVAL_FACTOR,
      );
      // A backlog the capped servo would trail for seconds re-seats too (one blended correction).
      const backlogS = presentedValid ? (current.simTime - playoutDelayS) - presentedTime : 0;
      const gapReset = !reset && presentedValid && (
        (Number.isFinite(simDeltaS) && simDeltaS > silenceThresholdS)
        || (Number.isFinite(backlogS) && backlogS > PLAYOUT_BACKLOG_RESEAT_S)
        || rawFrameElapsed > PLAYOUT_RESEAT_FRAME_S);
      if (reset || gapReset) {
        if (gapReset) {
          gapResets++;
          lastGapResetGapS = Number.isFinite(simDeltaS) ? simDeltaS : NaN;
          lastGapResetSimTimeS = current.simTime;
          lastGapResetRawElapsedS = rawFrameElapsed;
        }
        // A new epoch or an authoritative clock restart can re-seat anywhere. A delayed
        // frame inside the same stream may only re-seat forward: if no newer pack arrived,
        // the delayed target is behind the pose we already drew.
        const target = current.simTime - playoutDelayS;
        // A restart that lands within a quarter second of the moment already on screen (a pose
        // epoch bump from a journal rebuild, a newest pack stamped a hair earlier) is the same
        // stream, not a new one. It used to re-seat at the delayed target, which sits BEHIND the
        // drawn moment: every few seconds of a fight the whole picture hopped back 2-75 ms and
        // every body snapped. The clock stays monotone there and the drawn poses heal.
        const softRestart = reset && Number.isFinite(presentedTime)
          && Math.abs(target - presentedTime) < PLAYOUT_SOFT_RESTART_S;
        const hardRestart = reset && !softRestart;
        presentedTime = hardRestart ? target : Math.max(presentedTime, target);
        // A new stream forgets every drawn pose. A re-seat inside one stream keeps them: the
        // drawn-pose blend heals each body from where it was last drawn (see blendReseatHeal).
        if (hardRestart) drawnRecords.clear();
        blendReseatHeal = !hardRestart;
        blendPrevPresentedS = NaN;
        clearPresentedPair();
        rateWallS = 0;
        rateSimS = 0;
        rateSeeded = false;
        rateSeedSimS = 0;
        rateSeedWallS = 0;
        rateIdleS = 0;
        resetSlowRateWindow();
        delayMinSinceCommitS = Infinity;
        packLagMinSinceCommitS = Infinity;
        stalenessMaxSinceCommitS = 0;
        packAgeS = 0;
      } else {
        // Ease the applied delay toward its bounded adaptive target.
        playoutDelayS += (playoutDelayTargetS - playoutDelayS)
          * Math.min(1, elapsed / PLAYOUT_DELAY_TAU_S);
        // Sim-rate measurement over >= 1 s of presented frames: sim-seconds the newest pack
        // gained per presented wall second. The one-time seed from a short run of replies is
        // taken with the cadence sample above; this window keeps the EMA honest afterwards.
        if (Number.isFinite(simDeltaS) && simDeltaS >= 0) {
          if (simDeltaS > 0) {
            if (afterIdle) {
              // Sparse replies use the whole-interval window above. Keep them out of the
              // fast window so an isolated late reply cannot spike it to the 1.5x cap.
              rateWallS = 0;
              rateSimS = 0;
            } else {
              rateWallS += elapsed;
              rateSimS += simDeltaS;
            }
            // The cadence sample was learned above (from the commit delta), including the
            // 400/500/600 ms steady streams; this branch only prices the reserve.
            packAgeS = 0;
            rateIdleS = 0;
          } else {
            // Worker silence. Count the wall time so a pack arriving after a short gap is
            // priced over the real delivery interval, but never let a long silence drive the
            // measured rate (and therefore the playback rate) to zero.
            rateIdleS += elapsed;
            rateWallS += elapsed;
            packAgeS += elapsed;
          }
          if (rateWallS >= PRESENTATION_RATE_WINDOW_S) {
            if (rateSimS > 0 && !afterIdle) {
              const sample = rateSimS / rateWallS;
              presentationRate += (Math.max(0, Math.min(PRESENTATION_RATE_MAX, sample))
                - presentationRate) * 0.5;
            }
            rateWallS = 0;
            rateSimS = 0;
          }
        }
        // The wall-paced estimate of the sim moment this frame sits at. Using it as the
        // target reference keeps the reserve from draining against a staircase that only
        // moves when a reply lands; `packLagMs` in diagnostics still reports the raw
        // newest-pack lag.
        const estimatedNowS = estimatedSimNowS(current);
        // Jitter buffer inputs: how long the clock has been running on this pack, and the frame.
        const stalenessS = estimatedNowS - current.simTime;
        if (stalenessS > stalenessMaxSinceCommitS) stalenessMaxSinceCommitS = stalenessS;
        if (elapsed > 0) {
          const step = elapsed * presentationRate;
          frameEmaS = Number.isFinite(frameEmaS)
            ? frameEmaS + (step - frameEmaS) * Math.min(1, elapsed / PLAYOUT_FRAME_EMA_S)
            : step;
        }
        const target = estimatedNowS - playoutDelayS;
        // The delay may reach back past the recorded history (boot, after a rewind/reset,
        // or a fixture with shallow history): the clock then plays from the oldest pack
        // instead of holding before it. Live play keeps > 250 ms of packs, so the clamp
        // only releases once real history exists to play.
        let oldestSameEpoch = current.simTime;
        for (let i = 0; i < buffers.length; i++) {
          const buffer = buffers[i];
          if (buffer.sealed && buffer.sequence > 0 && buffer.poseEpoch === current.poseEpoch
              && buffer.simTime <= current.simTime && buffer.simTime < oldestSameEpoch) {
            oldestSameEpoch = buffer.simTime;
          }
        }
        const boundedTarget = Math.max(target, oldestSameEpoch);
        // Playback rate modulation: as the runway ahead of the presented clock drains
        // (history + the extrapolation window), play the remaining motion SLOWER instead of
        // arriving at a hard hold. A deep stall then reads as brief slow motion — never as a
        // frozen ship — and a healthy buffer plays at full rate. This is what lets a sub-gap
        // 400 ms burst ride out with zero held frames: the reserve+window stretches over ~1 s.
        const coastS = presentedTime - current.simTime;
        const runwayFactor = coastS > COAST_CLOCK_FREE_S
          ? Math.max(COAST_CLOCK_RATE_MIN, Math.exp(-(coastS - COAST_CLOCK_FREE_S) / COAST_CLOCK_TAU_S))
          : 1;
        // Symmetric bounded rate servo around the wall-paced target. Positive phase error
        // (behind) speeds the clock up; negative error (ahead) slows it down. It never
        // rewinds and stays within a few percent of the measured sim rate, so the reserve
        // cannot collapse to a chase-the-newest clock, and a catch-up burst cannot jump.
        // Never lag further behind recorded history than one playout delay: a clock that fell past
        // the oldest same-epoch pack would serve that pack frozen at alpha 0 (a hold). With 48
        // packs this only binds after a backlog longer than the history.
        if (Number.isFinite(presentedTime) && presentedTime < oldestSameEpoch - playoutDelayS) {
          presentedTime = oldestSameEpoch - playoutDelayS;
        }
        const phaseErrorS = boundedTarget - presentedTime;
        // Bounded catch-up: the ordinary ceiling widens smoothly to PLAYOUT_CATCHUP_RATE_MAX as the clock falls
        // further behind, so a burst plays out as a short fast-forward, never a one-frame leap.
        const catchupShare = Number.isFinite(phaseErrorS)
          ? Math.max(0, Math.min(1, (phaseErrorS - PLAYOUT_CATCHUP_START_S)
            / (PLAYOUT_CATCHUP_FULL_S - PLAYOUT_CATCHUP_START_S)))
          : 0;
        const fastCeiling = (PLAYOUT_RATE_FAST - 1)
          + (PLAYOUT_CATCHUP_RATE_MAX - PLAYOUT_RATE_FAST) * catchupShare;
        // Symmetric for a clock that coasted ahead of the stream: settle back faster than the
        // ordinary -20 % so the picture rejoins recorded history within a second or so.
        const settleShare = Number.isFinite(phaseErrorS)
          ? Math.max(0, Math.min(1, (-phaseErrorS - PLAYOUT_CATCHUP_START_S)
            / (PLAYOUT_CATCHUP_FULL_S - PLAYOUT_CATCHUP_START_S)))
          : 0;
        const slowFloor = (1 - PLAYOUT_RATE_SLOW) + (PLAYOUT_RATE_SLOW - PLAYOUT_SETTLE_RATE_MIN) * settleShare;
        const correction = Number.isFinite(phaseErrorS)
          ? Math.max(-slowFloor, Math.min(fastCeiling,
            phaseErrorS / PLAYOUT_CORRECTION_TAU_S))
          : 0;
        // The widened catch-up/settle share beyond the ordinary ±20 % servo is slewed, so the
        // presented clock changes speed smoothly instead of lurching into a fast-forward.
        const ordinary = Math.max(-(1 - PLAYOUT_RATE_SLOW), Math.min(PLAYOUT_RATE_FAST - 1, correction));
        const extraTarget = correction - ordinary;
        const slew = PLAYOUT_CATCHUP_SLEW_PER_S * elapsed;
        servoExtra += Math.max(-slew, Math.min(slew, extraTarget - servoExtra));
        if (Math.sign(servoExtra) !== Math.sign(extraTarget) && extraTarget !== 0) servoExtra = 0;
        let next = presentedTime
          + elapsed * presentationRate * (1 + ordinary + servoExtra) * runwayFactor;
        // Past the newest sample by more than the extrapolation window the clock holds; the
        // sim catches up to it. It never rewinds.
        const cap = current.simTime + PRESENTATION_EXTRAPOLATION_S;
        if (next > cap) next = cap;
        presentedTime = Math.max(presentedTime, next);
        // Price the reserve on the wall-paced moment, not the stale newest pack: at 124 ms
        // replies the raw pack lag swings by most of a reply even when the reserve is perfect.
        const appliedLeadS = estimatedNowS - presentedTime;
        if (Number.isFinite(appliedLeadS) && appliedLeadS < delayMinSinceCommitS) {
          delayMinSinceCommitS = appliedLeadS;
        }
        const rawLeadS = current.simTime - presentedTime;
        if (Number.isFinite(rawLeadS) && rawLeadS < packLagMinSinceCommitS) {
          packLagMinSinceCommitS = rawLeadS;
        }
      }
      presentedSequence = current.sequence;
      presentedEpoch = current.poseEpoch;
      presentedSnapshotTime = current.simTime;
      presentedValid = true;
      const alpha = this.resolvePresentedBracket(presentedTime, fallbackAlpha);
      // ONE PRESENTED MOMENT: no independent wall-paced player clock is advanced here.
      // The playout reserve stays deep enough to keep a real interpolation bracket, bounded
      // extrapolation covers jitter, and the player, enemies, bolts and targeting read one moment.
      // The fence's sequence reads as the PRESENTED bracket's commit sequence while a
      // presented sample is active: the pose-apply compares this against the served
      // snapshot's sequence to choose the presented alpha (renderer contract, unchanged).
      if (presentedPair && presentedPair.b >= 0) {
        presentedSequence = buffers[presentedPair.b].sequence;
      }
      return alpha;
    },

    /**
     * Resolve the history pair bracketing the presented moment and return the blend parameter.
     * Every member — including the behind-history fallback — must carry the NEWEST pack's pose
     * epoch. Ordered newest→oldest, so a member on the other side of a sector jump ends the
     * search; the old-sector pair may never be served just because the presented clock lags
     * inside the new stream. Past the newest sample the newest pair blends (freshest velocity)
     * with alpha > 1; behind the oldest same-epoch pack that pack serves at alpha 0.
     */
    resolvePresentedBracket(timeS, fallbackAlpha = 1) {
      return resolveBracketInto(timeS, fallbackAlpha, presentedPair);
    },
  // E10 playout telemetry: the presented clock's latency behind the wall-paced sim moment,
  // the extrapolation past it, the depth of history under the presented moment, and the
  // adaptive playout delay state. `out` is caller-owned scratch: the live per-frame caller
  // (presentationRunner) reuses one object, so this is allocation-free there. Callers that
  // omit it get a fresh object at their (report/export) cadence.
  getPlayoutDiagnostics(out = {}) {
    const result = out && typeof out === 'object' ? out : {};
    const current = latest >= 0 ? buffers[latest].published : null;
    if (!current) {
      result.delayMs = null;
      result.leadMs = null;
      result.packLagMs = null;
      result.extrapolateMs = null;
      result.bufferDepthPacks = 0;
      result.bracketDepthPacks = 0;
      result.historyPacks = 0;
      result.historySpanMs = 0;
      result.playoutDelayMs = playoutDelayS * 1000;
      result.playoutDelayTargetMs = playoutDelayTargetS * 1000;
      result.playoutConfiguredMs = PLAYOUT_CONFIGURED_MS;
      result.playoutDelayMaxMs = effectiveDelayMaxS * 1000;
      result.playoutDelayFloorMs = effectiveDelayFloorS * 1000;
      result.playoutJitterNeedMs = Number.isFinite(jitterNeedS) ? jitterNeedS * 1000 : null;
      result.playoutDryEvents = playoutDryEvents;
      result.presentedTimeS = NaN;
      result.estimatedSimTimeS = NaN;
      result.latestSimTimeS = NaN;
      result.packAgeMs = 0;
      result.playbackRate = presentationRate;
      result.poseEpoch = null;
      result.packCount = packCount;
      result.gapResets = gapResets;
      result.lastGapResetGapMs = Number.isFinite(lastGapResetGapS)
        ? lastGapResetGapS * 1000 : null;
      result.lastGapResetSimTimeS = Number.isFinite(lastGapResetSimTimeS)
        ? lastGapResetSimTimeS : null;
      result.lastGapResetRawElapsedMs = Number.isFinite(lastGapResetRawElapsedS)
        ? lastGapResetRawElapsedS * 1000 : null;
      result.presentedScans = 0;
      return result;
    }
    const presented = Number.isFinite(presentedTime) ? presentedTime : current.simTime;
    // The wall-paced estimate of the sim moment: newest pack + presented time since it landed,
    // capped so silence cannot invent an unbounded future. The raw pack lag is reported
    // separately so a staircase arrival cannot masquerade as a collapsing reserve.
    const estimatedNowS = estimatedSimNowS(current);
    // Depth of the presented bracket below the newest commit (commit order), plus the full
    // same-epoch history under the presented moment. `historyPacks` is the reserve the clock
    // can still play; `bracketDepthPacks` is how many commits the bracket trails the newest.
    let depth = 0;
    if (presentedPair && presentedPair.b >= 0) {
      const bracketSequence = buffers[presentedPair.b].sequence;
      depth = Math.max(0, current.sequence - bracketSequence);
    }
    let historyPacks = 0;
    let oldestSimTime = current.simTime;
    const epoch = buffers[latest].poseEpoch;
    for (let i = 0; i < buffers.length; i++) {
      const buffer = buffers[i];
      if (!buffer.sealed || buffer.sequence <= 0 || buffer.poseEpoch !== epoch) continue;
      if (buffer.simTime > current.simTime) continue;
      historyPacks++;
      if (buffer.simTime < oldestSimTime) oldestSimTime = buffer.simTime;
    }
    let presentedScans = 0;
    for (let i = 0; i < buffers.length; i++) presentedScans += buffers[i].presentedScans | 0;
    result.delayMs = Math.max(0, (estimatedNowS - presented) * 1000);
    result.leadMs = (estimatedNowS - presented) * 1000;
    result.packLagMs = (current.simTime - presented) * 1000;
    result.extrapolateMs = Math.max(0, (presented - estimatedNowS) * 1000);
    result.bufferDepthPacks = depth;
    result.bracketDepthPacks = depth;
    result.historyPacks = historyPacks;
    result.historySpanMs = Math.max(0, (current.simTime - oldestSimTime) * 1000);
    result.playoutDelayMs = playoutDelayS * 1000;
    result.playoutDelayTargetMs = playoutDelayTargetS * 1000;
    result.playoutConfiguredMs = PLAYOUT_CONFIGURED_MS;
    result.playoutDelayMaxMs = effectiveDelayMaxS * 1000;
    result.playoutDelayFloorMs = effectiveDelayFloorS * 1000;
    result.playoutJitterNeedMs = Number.isFinite(jitterNeedS) ? jitterNeedS * 1000 : null;
    result.playoutDryEvents = playoutDryEvents;
    result.presentedTimeS = presented;
    result.estimatedSimTimeS = estimatedNowS;
    result.latestSimTimeS = current.simTime;
    result.packAgeMs = packAgeS * 1000;
    result.playbackRate = presentationRate;
    result.poseEpoch = epoch;
    result.packCount = packCount;
    result.gapResets = gapResets;
    result.lastGapResetGapMs = Number.isFinite(lastGapResetGapS)
      ? lastGapResetGapS * 1000 : null;
    result.lastGapResetSimTimeS = Number.isFinite(lastGapResetSimTimeS)
      ? lastGapResetSimTimeS : null;
    result.lastGapResetRawElapsedMs = Number.isFinite(lastGapResetRawElapsedS)
      ? lastGapResetRawElapsedS * 1000 : null;
    result.presentedScans = presentedScans;
    return result;
  },
    // The presented bracket's commit sequence while a presented sample is active (see
    // samplePresentationAlpha); the raw commit counter otherwise.
    get sequence() {
      if (presentedValid && presentedPair && presentedPair.b >= 0
          && buffers[presentedPair.b].sealed) {
        return presentedSequence;
      }
      return sequence;
    },
    get packCount() { return packCount; },
    /** Times the presented moment re-seated (new stream, backlog, re-entered tab). The WorldFrame marks those frames as jumps. */
    get gapResets() { return gapResets; },
    /** The presented sim time the meshes are drawn at (NaN before the first presented sample). The WorldFrame's t: src/render/worldFrame.js. */
    get presentedTimeS() { return presentedValid ? presentedTime : NaN; },
    /**
     * The sim time the player's ship, muzzle and bolts belong to. There is no separate lead:
     * this is the one presented moment every body uses.
     */
    get leadTimeS() {
      return presentedValid ? presentedTime : NaN;
    },
    /** Identity-map rebuilds across every ring buffer (diagnostic; a stale fast pack scans). */
    get indexRebuildCount() {
      let total = 0;
      for (let i = 0; i < buffers.length; i++) total += buffers[i].indexRebuilds | 0;
      return total;
    },
    /** Bytes packed by the most recent commit. 0 before the first pack. */
    get lastBytesPacked() { return lastBytesPacked; },
    /** Column scans performed by the presented-pose reader across the ring (diagnostic). */
    get presentedScanCount() {
      let total = 0;
      for (let i = 0; i < buffers.length; i++) total += buffers[i].presentedScans | 0;
      return total;
    },
    /**
     * p50/p95 of bytes packed per commit over the retained ring. Sorts a scratch copy — call
     * from a witness/report cadence, not per frame.
     */
    bytesPackedStats() {
      if (packBytesCount === 0) return { samples: 0, last: 0, p50: 0, p95: 0, max: 0, mean: 0 };
      const scratch = Array.prototype.slice.call(packBytesRing, 0, packBytesCount).sort((a, b) => a - b);
      const pick = (q) => scratch[Math.min(scratch.length - 1, Math.max(0, Math.ceil(q * scratch.length) - 1))];
      let total = 0;
      for (let i = 0; i < scratch.length; i++) total += scratch[i];
      return {
        samples: scratch.length,
        last: lastBytesPacked,
        p50: pick(0.5),
        p95: pick(0.95),
        max: scratch[scratch.length - 1],
        mean: total / scratch.length,
      };
    },
  };
  latestCreatedFence = fence;
  return fence;
}

export function snapshotIndexOf(snapshot, entityId) {
  if (!snapshot || entityId == null) return -1;
  if (snapshot.indexByEntityId && typeof snapshot.indexByEntityId.get === 'function') {
    const indexed = snapshot.indexByEntityId.get(entityId >>> 0);
    return indexed == null ? -1 : indexed;
  }
  const ids = snapshot.columns && snapshot.columns.entityId;
  if (!ids) return -1;
  const want = entityId >>> 0;
  const n = snapshot.count | 0;
  for (let i = 0; i < n; i++) if (ids[i] === want) return i;
  return -1;
}

/**
 * Resolve an entity's packed row via its world slot. The slot table is a hint
 * only: a hit is verified against the entityId column, and a miss (or a
 * snapshot without the table — test doubles, raw writes) falls back to the
 * identity map, so callers keep fail-closed semantics for stale/recycled slots.
 */
export function snapshotRowForSlot(snapshot, slot, entityId) {
  if (!snapshot || !Number.isInteger(slot)) return -1;
  const slotRows = snapshot.slotRows;
  if (slotRows && slot >= 0 && slot < slotRows.length) {
    const row = slotRows[slot];
    const ids = snapshot.columns && snapshot.columns.entityId;
    if (row >= 0 && ids && ids[row] === (entityId >>> 0)) return row;
  }
  return snapshotIndexOf(snapshot, entityId);
}

// A completed pack can outlive the body that owned an id while the next stepped
// pack is still in flight. Only that body's current generation can authorize a
// pose; pre-column snapshots and callers without a generation retain id lookup.
export function snapshotHasEntityGeneration(snapshot, entityId, expectedGeneration, slotHint = -1) {
  const index = slotHint >= 0
    ? snapshotRowForSlot(snapshot, slotHint, entityId)
    : snapshotIndexOf(snapshot, entityId);
  if (index < 0) return false;
  const generations = snapshot.columns && snapshot.columns.generation;
  return !generations || !Number.isInteger(expectedGeneration)
    || generations[index] === (expectedGeneration >>> 0);
}

// A recycled entityId inside one pose epoch names a different body — the
// previous pack's row may only feed a blend (or the fence pack's copy path)
// when its generation matches the current row's. Snapshots lacking the
// generation column (test doubles, pre-column packs) keep index-only lookup.
function snapshotSameGenerationRow(previous, snapshot, entityId, index, slotHint = -1) {
  const prev = slotHint >= 0
    ? snapshotRowForSlot(previous, slotHint, entityId)
    : snapshotIndexOf(previous, entityId);
  if (prev < 0) return -1;
  const prevGens = previous.columns && previous.columns.generation;
  const curGens = snapshot.columns && snapshot.columns.generation;
  if (prevGens && curGens && prevGens[prev] !== curGens[index]) return -1;
  return prev;
}

/**
 * Pose blend parameter for the previous→latest pack span, normalized by that span's real length.
 *
 * The raw render alpha is accumulator/fixedDt — a fraction of ONE sim tick — and it is only the
 * correct blend while every present advances exactly one step, keeping the previous pack exactly
 * one tick behind the latest. On any frame that completes k > 1 steps (a missed vsync, a long
 * frame, present-first recovery after a late present) the previous pack sits k ticks back, and a
 * one-tick alpha across a k-tick span lands near the STALE previous pose: the hull holds last
 * frame's position for a whole present, then snaps the entire span forward on the next one. That
 * freeze-then-jump cadence is the visible judder under load. The rendered moment is always
 * latest.simTime + accumulator − fixedDt, so normalizing by the actual span
 *
 *   t = 1 + (accumulator − fixedDt) / (latest.simTime − previous.simTime)
 *
 * reduces to accumulator/fixedDt for a one-tick span and otherwise spreads catch-up motion across
 * the span at correct world speed. Degenerate spans (no predecessor, equal stamps, clock resets)
 * return the fallback alpha unchanged.
 */
export function poseSpanAlpha(latest, previous, accumulatorS, fixedDt, fallbackAlpha = 1) {
  if (!latest || !previous) return fallbackAlpha;
  const dt = Number.isFinite(fixedDt) && fixedDt > 0 ? fixedDt : 0;
  if (!(dt > 0)) return fallbackAlpha;
  const span = latest.simTime - previous.simTime;
  if (!Number.isFinite(span) || span <= 0) return fallbackAlpha;
  const acc = Number.isFinite(accumulatorS) ? accumulatorS : 0;
  const t = 1 + (acc - dt) / span;
  return t < 0 ? 0 : (t > 1 ? 1 : t);
}

/**
 * Resolve the drawn alpha for a previous→latest pose pair.
 *
 * Extrapolation is bounded RELATIVE to the pair's own hop, never by an absolute distance the
 * pair did not earn: a 390 wu/s hull hops 6.5 wu per 60 Hz tick, and the 150 ms window may
 * legitimately extend that pair by 9 hops. Rejecting that as "40 wu of travel" snapped the
 * hull backwards and then held it. The only true discontinuity is a hop that is itself
 * teleport-sized for the pair's span (a same-tick respawn/relocation is >40 wu in one tick;
 * a 400 ms coalesced pack is allowed 40 wu per tick of its own span). Overshoot is CLAMPED
 * to the window's hop count, never reset to 1, so a boosted hull keeps moving.
 */
const EXTRAPOLATION_MAX_HOP_WU = 40;

export function resolveExtrapolationAlpha(alpha, prevX, prevZ, x, z, spanS = 0) {
  let t = Number.isFinite(alpha) ? alpha : 1;
  if (t < 0) t = 0;
  const dx = Number(x) - Number(prevX);
  const dz = Number(z) - Number(prevZ);
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return 1;
  const hop = Math.hypot(dx, dz);
  const span = Number.isFinite(spanS) && spanS > 0 ? spanS : 0;
  // 40 wu per sim tick is the teleport bar; a span of k ticks may legitimately hop 40*k wu
  // (a coalesced pack). The old `40 + 2400*span` allowance was 80 wu at a ONE-tick span, so a
  // 41–80 wu same-tick relocation/respawn blended half-way instead of drawing the arriving
  // pose. Scale the bar by the pair's own tick count instead of adding a fixed extra hop.
  const teleportLimit = EXTRAPOLATION_MAX_HOP_WU * Math.max(1, span * 60);
  // A teleport/respawn is not a blend source in EITHER direction: draw the arriving pose.
  if (hop > teleportLimit) return 1;
  const maxT = 1 + EXTRAPOLATION_MAX_HOPS;
  return t > maxT ? maxT : t;
}

// Reused pose scratch for the mesh writer (one drawn row at a time; never retained).
const _poseWriteScratch = {
  x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, rot: 0, t: 1, index: -1, prev: -1, valid: false,
};

/** True when the packed pose bytes of two bracket rows differ (the row animates as alpha runs). */
function rowPoseDiffers(columnsA, rowA, columnsB, rowB) {
  const pa = rowA * 3;
  const pb = rowB * 3;
  if (columnsA.position[pa] !== columnsB.position[pb]
    || columnsA.position[pa + 1] !== columnsB.position[pb + 1]
    || columnsA.position[pa + 2] !== columnsB.position[pb + 2]) return true;
  const qa = rowA * 4;
  const qb = rowB * 4;
  if (columnsA.quaternion[qa] !== columnsB.quaternion[qb]
    || columnsA.quaternion[qa + 2] !== columnsB.quaternion[qb + 2]
    || columnsA.quaternion[qa + 1] !== columnsB.quaternion[qb + 1]
    || columnsA.quaternion[qa + 3] !== columnsB.quaternion[qb + 3]) return true;
  if (columnsA.bank && columnsB.bank && columnsA.bank[rowA] !== columnsB.bank[rowB]) return true;
  if (columnsA.pitch && columnsB.pitch && columnsA.pitch[rowA] !== columnsB.pitch[rowB]) return true;
  return false;
}

/** Stable hash of one packed row's pose bytes (FNV-1a over 1/256-wu and 1/65536-quat steps). */
function rowPoseHash(columns, row) {
  let hash = 2166136261;
  const p = row * 3;
  const q = row * 4;
  hash = Math.imul(hash ^ (Math.round(Number(columns.position[p]) * 256) | 0), 16777619);
  hash = Math.imul(hash ^ (Math.round(Number(columns.position[p + 1]) * 256) | 0), 16777619);
  hash = Math.imul(hash ^ (Math.round(Number(columns.position[p + 2]) * 256) | 0), 16777619);
  hash = Math.imul(hash ^ (Math.round(Number(columns.quaternion[q + 1]) * 65536) | 0), 16777619);
  hash = Math.imul(hash ^ (Math.round(Number(columns.quaternion[q + 3]) * 65536) | 0), 16777619);
  if (columns.bank) {
    hash = Math.imul(hash ^ (Math.round(Number(columns.bank[row]) * 4096) | 0), 16777619);
  }
  if (columns.pitch) {
    hash = Math.imul(hash ^ (Math.round(Number(columns.pitch[row]) * 4096) | 0), 16777619);
  }
  return (hash >>> 0) || 1;
}

/**
 * ONE pose resolver for the mesh writer, the diagnostics recorder, and the presentation-anchor
 * service. Returns the blended/extrapolated pose for `entityId` at `alpha`, or null when the
 * row is absent. Generation-recycled rows fail closed to the latest pose exactly (never blend
 * a dead body's pose into the replacement).
 */
function resolvePoseInto(snapshot, previous, entityId, alpha, slotHint, out, rowHint = -1, prevRowHint = -1,
  expectedGeneration) {
  const index = rowHint >= 0
    ? rowHint
    : (slotHint >= 0
      ? snapshotRowForSlot(snapshot, slotHint, entityId)
      : snapshotIndexOf(snapshot, entityId));
  if (index < 0 || index >= (snapshot.count | 0)) return null;
  if (Number.isInteger(expectedGeneration)) {
    const generations = snapshot.columns.generation;
    if (generations && generations[index] !== (expectedGeneration >>> 0)) return null;
  }
  const p = index * 3;
  const q = index * 4;
  let x = snapshot.columns.position[p];
  let y = snapshot.columns.position[p + 1] || 0;
  let z = snapshot.columns.position[p + 2];
  let qx = snapshot.columns.quaternion[q];
  let qy = snapshot.columns.quaternion[q + 1];
  let qz = snapshot.columns.quaternion[q + 2];
  let qw = snapshot.columns.quaternion[q + 3];
  let t = Number.isFinite(alpha) ? alpha : 1;
  let prev = -1;
  if (previous && t !== 1) {
    if (prevRowHint >= 0) {
      const prevGens = previous.columns && previous.columns.generation;
      const curGens = snapshot.columns && snapshot.columns.generation;
      if (!prevGens || !curGens || prevGens[prevRowHint] === curGens[index]) prev = prevRowHint;
    } else {
      prev = snapshotSameGenerationRow(previous, snapshot, entityId, index, slotHint);
    }
  }
  if (prev >= 0) {
    const pp = prev * 3;
    const pq = prev * 4;
    const px = previous.columns.position[pp];
    const pz = previous.columns.position[pp + 2];
    const spanS = Number(snapshot.simTime) - Number(previous.simTime);
    t = resolveExtrapolationAlpha(t, px, pz, x, z, spanS);
    x = px + (x - px) * t;
    z = pz + (z - pz) * t;
    // Height blends like x/z (a falling body draws on the same clock as its slide).
    const py = previous.columns.position[pp + 1] || 0;
    if (py !== y) y = py + (y - py) * t;
    const prevQx = previous.columns.quaternion[pq];
    const prevQy = previous.columns.quaternion[pq + 1];
    const prevQz = previous.columns.quaternion[pq + 2];
    const prevQw = previous.columns.quaternion[pq + 3];
    // Opposite quaternion signs can encode adjacent headings at the ±π wrap.
    if (prevQx * qx + prevQy * qy + prevQz * qz + prevQw * qw < 0) {
      qx = -qx;
      qy = -qy;
      qz = -qz;
      qw = -qw;
    }
    qx = prevQx + (qx - prevQx) * t;
    qy = prevQy + (qy - prevQy) * t;
    qz = prevQz + (qz - prevQz) * t;
    qw = prevQw + (qw - prevQw) * t;
  }
  out.x = x;
  out.y = y;
  out.z = z;
  out.qx = qx;
  out.qy = qy;
  out.qz = qz;
  out.qw = qw;
  out.t = t;
  out.index = index;
  out.prev = prev;
  return out;
}

export function applySnapshotPoseToMesh(mesh, snapshot, entityId, origin, previous = null, alpha = 1, slotHint = -1,
  expectedGeneration) {
  if (!mesh || !mesh.position || !snapshot) return false;
  const pose = resolvePoseInto(
    snapshot, previous, entityId, alpha, slotHint, _poseWriteScratch, -1, -1, expectedGeneration,
  );
  if (!pose) return false;
  const ox = origin && Number.isFinite(origin.x) ? origin.x : 0;
  const oy = origin && Number.isFinite(origin.y) ? origin.y : 0;
  const oz = origin && Number.isFinite(origin.z) ? origin.z : 0;
  mesh.position.x = pose.x - ox;
  mesh.position.y = pose.y - oy;
  mesh.position.z = pose.z - oz;
  const flagsColumn = snapshot.columns.flags;
  const ud = mesh.userData || (mesh.userData = {});
  if (flagsColumn && (flagsColumn[pose.index] & FREE_ATTITUDE_FLAG) !== 0) {
    const n = Math.hypot(pose.qx, pose.qy, pose.qz, pose.qw) || 1;
    mesh.quaternion.set(-pose.qx / n, -pose.qy / n, -pose.qz / n, pose.qw / n);
    ud.freeAttitude = true;
    if (mesh.matrixAutoUpdate === false) mesh.updateMatrix();
    return true;
  }
  if (ud.freeAttitude === true) {
    // Back in the plane (the law went off): drop the tilt, keep the heading below.
    mesh.rotation.x = 0;
    mesh.rotation.z = 0;
    ud.freeAttitude = false;
  }
  mesh.rotation.y = -2 * Math.atan2(pose.qy, pose.qw);
  // Static-presentation roots keep matrixAutoUpdate=false (PERF-59): compose the pose here or
  // the walk never sees it.
  if (mesh.matrixAutoUpdate === false) mesh.updateMatrix();
  const hull = mesh.userData && mesh.userData.hull;
  if (hull && snapshot.columns.bank && snapshot.columns.pitch) {
    const index = pose.index;
    const prev = pose.prev;
    const t = pose.t;
    let bank = snapshot.columns.bank[index] || 0;
    let pitch = snapshot.columns.pitch[index] || 0;
    if (prev >= 0 && previous.columns.bank && previous.columns.pitch) {
      bank = previous.columns.bank[prev] + (bank - previous.columns.bank[prev]) * t;
      pitch = previous.columns.pitch[prev] + (pitch - previous.columns.pitch[prev]) * t;
    }
    hull.rotation.x = bank;
    hull.rotation.z = pitch;
  }
  return true;
}

/**
 * Membership-stable fast-pack eligibility. The previous committed pack may serve
 * as a byte-exact base only when EVERY packed row still names the same entity at
 * the same position: the world's allocations/retirements counters — which cover
 * every allocateRecord/retireSlot path — must not have moved since that commit,
 * and the pose epoch must match (a remap or sector jump makes rows incomparable).
 * Worlds lacking the counters, slotGenerations, entityIds, or the packDirty mask
 * (test doubles) get null and run the classic walk.
 */
function fastPackPrevious(world, fence, poseEpoch) {
  // The pack base is always the TRUE newest commit — never the presented bracket the
  // pose-apply accessors serve (E1): copying clean rows from a playout-delayed pack
  // would move them backwards in time.
  const previous = typeof fence.newestSnapshot === 'function'
    ? (fence.newestSnapshot() || (typeof fence.latestSnapshot === 'function'
      ? fence.latestSnapshot() : null))
    : (typeof fence.latestSnapshot === 'function' ? fence.latestSnapshot() : null);
  if (!previous || previous.poseEpoch !== poseEpoch || !previous.slotRows) return null;
  const stamp = fence.packMembership;
  if (!stamp || typeof world.getDiagnostics !== 'function') return null;
  const diagnostics = world.getDiagnostics();
  if (!diagnostics
    || (diagnostics.allocations | 0) !== stamp.allocations
    || (diagnostics.retirements | 0) !== stamp.retirements) return null;
  if (!world.packDirty || !world.entityIds || !world.slotGenerations || !world.alive) return null;
  return previous;
}

// Shared row rewrite for the fast pack: same bytes the classic walk's write +
// setLean + setGeneration sequence produces, at the row the slot already owns.
// FLOOR-GRAVITY-1: the packed quaternion for a slot. A planar body packs its yaw (0, sin, 0, cos of
// rot/2); a free body (falling, tumbling) packs the conjugate of its physics attitude, which is
// the same convention for an upright body, and raises FREE_ATTITUDE so the mesh writer applies the
// whole rotation. Consumers that only read the yaw pair still get the body's heading.
const FREE_ATTITUDE_FLAG = 1 << 5;
const _packedQuatScratch = { x: 0, y: 0, z: 1, w: 1, flag: 0 };
function packedAttitude(world, slot, out) {
  const a = world.attitude;
  if (a) {
    const o = slot * 4;
    const ax = a[o]; const ay = a[o + 1]; const az = a[o + 2]; const aw = a[o + 3];
    if (ax !== 0 || ay !== 0 || az !== 0 || aw !== 0) {
      out.x = -ax; out.y = -ay; out.z = -az; out.w = aw; out.flag = FREE_ATTITUDE_FLAG;
      return out;
    }
  }
  if (world.yawSin && world.yawCos) {
    out.y = world.yawSin[slot];
    out.w = world.yawCos[slot];
  } else {
    const rot = world.rot ? Number(world.rot[slot]) || 0 : 0;
    const half = rot * 0.5;
    out.y = Math.sin(half);
    out.w = Math.cos(half);
  }
  out.x = 0; out.z = 0; out.flag = 0;
  return out;
}

function rewritePackedRow(snapshot, world, slot, row, entityId) {
  const packedQ = packedAttitude(world, slot, _packedQuatScratch);
  snapshot.rewriteAt(
    row,
    entityId,
    world.typeCodes ? world.typeCodes[slot] : 0,
    world.x[slot],
    world.y[slot],
    world.z[slot],
    packedQ.x, packedQ.y, packedQ.z, packedQ.w,
    1, 1, 1,
    (world.flags[slot] | packedQ.flag) >>> 0,
  );
  if (typeof snapshot.setLean === 'function') {
    snapshot.setLean(
      row,
      world.bank ? Number(world.bank[slot]) || 0 : 0,
      world.pitch ? Number(world.pitch[slot]) || 0 : 0,
    );
  }
  if (typeof snapshot.setGeneration === 'function') {
    snapshot.setGeneration(
      row,
      world.slotGenerations ? world.slotGenerations[slot] : 0,
    );
  }
}

export function packPresentationWorldToFence(world, fence, simTime = 0, poseEpoch = 0) {
  if (!world || !fence) return 0;
  const diagnostics = typeof world.getDiagnostics === 'function' ? world.getDiagnostics() : null;
  const active = diagnostics && Number.isInteger(diagnostics.active) ? diagnostics.active : 0;
  const slotCap = Number.isInteger(world.capacity)
    ? world.capacity
    : (world.packDirty ? world.packDirty.length : active);
  // Membership-stable fast pack: the previous commit is already a byte-exact
  // base, so one contiguous column blit plus rewrites of only the pack-dirty
  // rows replaces the O(active) row walk and the identity-map rebuild. The
  // atomic twin cannot observe mid-pack world churn, so no re-check is needed.
  const fastPrevious = fastPackPrevious(world, fence, poseEpoch);
  if (fastPrevious) {
    const snapshot = fence.beginPackReuse(Math.max(1, active), simTime, poseEpoch, slotCap);
    const slotRows = snapshot.slotRows;
    const previousRows = fastPrevious.slotRows;
    slotRows.set(previousRows.subarray(0, Math.min(previousRows.length, slotRows.length)));
    snapshot.blitColumnsFrom(fastPrevious.columns, fastPrevious.count);
    const dirty = world.packDirty;
    const scan = Math.min(dirty.length, slotRows.length);
    let bail = false;
    for (let slot = 0; slot < scan; slot++) {
      if (dirty[slot] === 0) continue;
      if (world.alive[slot] !== 1) continue;
      const row = slotRows[slot];
      const entityId = world.entityIds[slot] >>> 0;
      // A miss means the premise was wrong — never write a guess into the
      // snapshot; fall back to the classic walk for this frame instead.
      // The dirty bit clears only on commit: a bail must leave every bit set
      // so the classic walk re-packs what this discarded buffer consumed (G1a).
      if (row < 0 || row >= snapshot.count
        || fastPrevious.columns.entityId[row] !== entityId) { bail = true; break; }
      rewritePackedRow(snapshot, world, slot, row, entityId);
    }
    if (!bail) {
      dirty.fill(0, 0, scan);
      fence.commit();
      fence.notePackMembership(diagnostics);
      return snapshot.count;
    }
  }
  const snapshot = fence.beginPack(Math.max(1, active), simTime, poseEpoch, slotCap);
  // Dirty-column pack: the mask still holds every pose/visual write since the
  // last frame's consume when this runs (the pack precedes the sync pass), so a
  // clean slot's packed bytes are identical to the LATEST committed pack's row —
  // copy them verbatim instead of re-reading a dozen columns + re-deriving the
  // yaw pair + re-stamping lean. The latest pack must share this pack's pose
  // epoch: a slot remap (sector jump, mirror rebuild) teleports every row and
  // always falls back to the full write. (newestSnapshot is the pack minted
  // last frame — the presented bracket the pose accessors serve is playout-delayed
  // and would reintroduce poses dirtied since.)
  const previous = typeof fence.newestSnapshot === 'function'
    ? (fence.newestSnapshot() || (typeof fence.latestSnapshot === 'function'
      ? fence.latestSnapshot() : null))
    : (typeof fence.latestSnapshot === 'function' ? fence.latestSnapshot() : null);
  const previousIndex = previous && previous.poseEpoch === poseEpoch
    ? (previous.indexByEntityId || null) : null;
  let packed = 0;
  for (let index = 0; index < active; index++) {
    const slot = world.activeSlots[index];
    if (world.alive[slot] !== 1) continue;
    const entityId = world.entityIds[slot] >>> 0;
    // The pack owns its dirty bit: only writers that can change packed bytes
    // set it, so never-visited slots (allocated ALL for life) and byte-identical
    // BINDING/VISIBILITY/VISUAL marks copy verbatim instead of paying the scalar
    // write per presented frame. The generation term keeps a recycled id from
    // copying the prior body's row inside a shared epoch.
    if (previousIndex && world.packDirty && world.packDirty[slot] === 0) {
      const previousRow = previousIndex.get(entityId);
      const previousGenerations = previous.columns && previous.columns.generation;
      if (previousRow !== undefined && previousRow >= 0
          && (!previousGenerations || !world.slotGenerations
            || previousGenerations[previousRow] === (world.slotGenerations[slot] >>> 0))) {
        snapshot.slotRows[slot] = snapshot.copyRow(previous, previousRow);
        world.packDirty[slot] = 0;
        packed++;
        continue;
      }
    }
    // Prefer presentation-world half-yaw cache (filled on rot write). Fall back to sin/cos
    // for worlds that predate the cache columns or omit them in tests.
    const packedQ = packedAttitude(world, slot, _packedQuatScratch);
    const packedIndex = snapshot.write(
      entityId,
      world.typeCodes ? world.typeCodes[slot] : 0,
      world.x[slot],
      world.y[slot],
      world.z[slot],
      packedQ.x, packedQ.y, packedQ.z, packedQ.w,
      1, 1, 1,
      (world.flags[slot] | packedQ.flag) >>> 0,
    );
    if (typeof snapshot.setLean === 'function') {
      snapshot.setLean(
        packedIndex,
        world.bank ? Number(world.bank[slot]) || 0 : 0,
        world.pitch ? Number(world.pitch[slot]) || 0 : 0,
      );
    }
    if (typeof snapshot.setGeneration === 'function') {
      snapshot.setGeneration(
        packedIndex,
        world.slotGenerations ? world.slotGenerations[slot] : 0,
      );
    }
    snapshot.slotRows[slot] = packedIndex;
    if (world.packDirty) world.packDirty[slot] = 0;
    packed++;
  }
  fence.commit();
  fence.notePackMembership(diagnostics);
  return packed;
}

/**
 * Loading-only stepped twin. With a stable source it matches the atomic pack.
 * A parked iterator reads mutable rows on later presents, so it cannot supply
 * a coherent completed-tick pose while gameplay advances. Live presentation
 * must use packPresentationWorldToFence, independent of admission pacing.
 */
export function* packPresentationWorldToFenceSteps(world, fence, simTime = 0, poseEpoch = 0, sliceEvery = 256) {
  if (!world || !fence) return 0;
  const diagnostics = typeof world.getDiagnostics === 'function' ? world.getDiagnostics() : null;
  const active = diagnostics && Number.isInteger(diagnostics.active) ? diagnostics.active : 0;
  // Structural counters captured at mint: while neither moves, no row can have
  // been appended, swap-moved, or recycled, and the post-mint sweeps are pure
  // re-verification — a quiet pack skips the O(active) membership walk.
  const allocationsAtMint = diagnostics ? (diagnostics.allocations | 0) : 0;
  const retirementsAtMint = diagnostics ? (diagnostics.retirements | 0) : 0;
  const every = Math.max(1, Math.floor(Number(sliceEvery) || 1));
  const slotCap = Number.isInteger(world.capacity)
    ? world.capacity
    : (world.packDirty ? world.packDirty.length : active);
  // Membership-stable fast pack: identical bytes and commit to the atomic
  // output — one column blit plus rewrites of only the pack-dirty rows. A
  // mid-park membership churn (allocations/retirements moved, or a slot-table
  // miss proving the premise wrong) discards the in-flight buffer and falls
  // through to the classic walk, still paced across the same yields.
  const fastPrevious = fastPackPrevious(world, fence, poseEpoch);
  if (fastPrevious) {
    const fastSnapshot = fence.beginPackReuse(Math.max(1, active), simTime, poseEpoch, slotCap);
    const slotRows = fastSnapshot.slotRows;
    const previousRows = fastPrevious.slotRows;
    slotRows.set(previousRows.subarray(0, Math.min(previousRows.length, slotRows.length)));
    fastSnapshot.blitColumnsFrom(fastPrevious.columns, fastPrevious.count);
    const dirty = world.packDirty;
    const scan = Math.min(dirty.length, slotRows.length);
    let bail = false;
    // Each mark is consumed as it is processed (W143-BG-1): the driver parks
    // mid-walk, so a mark landing on an already-scanned slot must survive to
    // the next pack — the classic walk's mark-after-process ⇒ next-pack-rewrite
    // self-heal, bounding staleness to one pack. A trailing fill would clear it
    // without ever having packed it (final-write-in-window ⇒ stale pose forever).
    const consumedDirty = [];
    let fastCommitted = false;
    try {
      for (let slot = 0; slot < scan; slot++) {
        if ((slot % every) === 0 && slot > 0) yield;
        if (dirty[slot] === 0) continue;
        dirty[slot] = 0;
        consumedDirty.push(slot);
        if (world.alive[slot] !== 1) continue;
        const row = slotRows[slot];
        const entityId = world.entityIds[slot] >>> 0;
        if (row < 0 || row >= fastSnapshot.count
          || fastPrevious.columns.entityId[row] !== entityId) { bail = true; break; }
        rewritePackedRow(fastSnapshot, world, slot, row, entityId);
      }
      if (!bail) {
        const postDiagnostics = typeof world.getDiagnostics === 'function'
          ? world.getDiagnostics() : null;
        if (postDiagnostics
          && (postDiagnostics.allocations | 0) === allocationsAtMint
          && (postDiagnostics.retirements | 0) === retirementsAtMint) {
          fence.commit();
          fence.notePackMembership(postDiagnostics);
          fastCommitted = true;
          return fastSnapshot.count;
        }
      }
    } finally {
      // ANY non-commit exit — bail, counters mismatch, throw, or a superseding
      // .return() — discards the consumed marks' rewrites, so restore their
      // bits (W144-BG-1: the finally is what covers fault/abandon paths the
      // old commit-gated fill never needed). Write through `world.packDirty`,
      // not the captured `dirty` alias: a mid-park capacity grow reallocates
      // the mask and growTyped copies the post-consume zeros, so a restore
      // into the old array would be a dead write (W144-BG-1b). The classic
      // walk reads packDirty===0 as "copy last committed row" and would
      // otherwise ship the stale row.
      if (!fastCommitted) {
        for (const slot of consumedDirty) world.packDirty[slot] = 1;
      }
    }
    // beginFrame re-clears the index, refills slotRows, and every live
    // row re-packs — byte-identical to the atomic output, just paced.
  }
  const snapshot = fence.beginPack(Math.max(1, active), simTime, poseEpoch, slotCap);
  // Same rule as the fast pack: copy base is the TRUE newest commit, never the
  // playout-delayed presented bracket.
  const previous = typeof fence.newestSnapshot === 'function'
    ? (fence.newestSnapshot() || (typeof fence.latestSnapshot === 'function'
      ? fence.latestSnapshot() : null))
    : (typeof fence.latestSnapshot === 'function' ? fence.latestSnapshot() : null);
  const previousIndex = previous && previous.poseEpoch === poseEpoch
    ? (previous.indexByEntityId || null) : null;
  let packed = 0;
  // Identity coverage of the sweeps: a mid-park allocation swap-moved into
  // the frozen prefix escapes the minted list, and only this set can prove the
  // row was actually packed (positions lie once swap-remove runs mid-park). The
  // key is slot+generation, not slot alone — a retire+realloc mid-park reuses
  // the slot number for a new entity, and that row must still pack.
  const packedSlotGens = new Map();
  const packRow = (slot) => {
    if (world.alive[slot] !== 1) return;
    const slotIdentity = world.slotGenerations
      ? world.slotGenerations[slot] >>> 0
      : world.entityIds[slot] >>> 0;
    if (packedSlotGens.get(slot) === slotIdentity) return;
    const entityId = world.entityIds[slot] >>> 0;
    if (previousIndex && world.packDirty && world.packDirty[slot] === 0) {
      const previousRow = previousIndex.get(entityId);
      const previousGenerations = previous.columns && previous.columns.generation;
      if (previousRow !== undefined && previousRow >= 0
          && (!previousGenerations || !world.slotGenerations
            || previousGenerations[previousRow] === (world.slotGenerations[slot] >>> 0))) {
        snapshot.slotRows[slot] = snapshot.copyRow(previous, previousRow);
        world.packDirty[slot] = 0;
        packedSlotGens.set(slot, slotIdentity);
        packed++;
        return;
      }
    }
    const packedQ = packedAttitude(world, slot, _packedQuatScratch);
    const packedIndex = snapshot.write(
      entityId,
      world.typeCodes ? world.typeCodes[slot] : 0,
      world.x[slot],
      world.y[slot],
      world.z[slot],
      packedQ.x, packedQ.y, packedQ.z, packedQ.w,
      1, 1, 1,
      (world.flags[slot] | packedQ.flag) >>> 0,
    );
    if (typeof snapshot.setLean === 'function') {
      snapshot.setLean(
        packedIndex,
        world.bank ? Number(world.bank[slot]) || 0 : 0,
        world.pitch ? Number(world.pitch[slot]) || 0 : 0,
      );
    }
    if (typeof snapshot.setGeneration === 'function') {
      snapshot.setGeneration(
        packedIndex,
        world.slotGenerations ? world.slotGenerations[slot] : 0,
      );
    }
    snapshot.slotRows[slot] = packedIndex;
    if (world.packDirty) world.packDirty[slot] = 0;
    packedSlotGens.set(slot, slotIdentity);
    packed++;
  };
  // Freeze the slot list at mint: activeSlots is live while this pack parks —
  // a retireSlot swap-moves an unvisited tail row into the visited prefix, and
  // the row is then absent from the committed snapshot entirely (a 1+ frame
  // pop-out). Frozen slots are packed by identity, not position.
  const mintedSlots = active > 0 ? world.activeSlots.slice(0, active) : [];
  for (let index = 0; index < mintedSlots.length; index++) {
    if ((index % every) === 0 && index > 0) yield;
    packRow(mintedSlots[index]);
  }
  // Rows allocated or retired while the pack was parked escape any positional
  // bound: appends land past the frozen mint slice, and a retire swap-moves a
  // live row into territory already swept (while the rescanned stale tail can
  // carry a duplicate that a later alloc then clobbers). Membership, not
  // position, is exact — the live id→slot index is position-free, and Map
  // iteration visits mid-walk inserts while skipping deleted keys, so a churn
  // burst inside one parked pack can neither miss a spawn nor pack a corpse.
  // Only worth paying when the world mutated mid-park: a quiet pack's frozen
  // slice already covered every live row (packRow is a no-op for a retired
  // row, and dedupes anything the minted sweep already packed).
  const postDiagnostics = typeof world.getDiagnostics === 'function'
    ? world.getDiagnostics() : null;
  const worldChurned = postDiagnostics === null
    ? true
    : ((postDiagnostics.allocations | 0) !== allocationsAtMint
      || (postDiagnostics.retirements | 0) !== retirementsAtMint);
  if (worldChurned && typeof world.liveSlotValues === 'function') {
    let scanned = 0;
    for (const slot of world.liveSlotValues()) {
      if ((scanned % every) === 0 && scanned > 0) yield;
      scanned += 1;
      packRow(slot);
    }
  }
  fence.commit();
  fence.notePackMembership(postDiagnostics);
  return packed;
}

export function packEntityIntoSnapshot(snapshot, entity, options = {}) {
  if (!snapshot || !entity || entity.alive === false) return -1;
  const pos = entity.pos || {};
  const flags = options.flags || 0;
  return snapshot.write(
    entity.id >>> 0,
    options.archetype || 0,
    Number(pos.x) || 0,
    Number(pos.y) || 0,
    Number(pos.z) || 0,
    0, 0, 0, 1,
    1, 1, 1,
    flags >>> 0,
  );
}
