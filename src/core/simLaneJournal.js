// The page retains transferred rebuild columns and journal ranges assembled
// from lean records until presentation acknowledges them or a rebuild replaces
// them. A suspended reader must notice if its range was released.
import { PRESENTATION_JOURNAL_KINDS } from './presentationJournal.js';

const JOURNAL_SCALAR_STRIDE = 18;
const KIND_BY_CODE = Object.freeze({
  1: PRESENTATION_JOURNAL_KINDS.SPAWN,
  2: PRESENTATION_JOURNAL_KINDS.DESTROY,
  3: PRESENTATION_JOURNAL_KINDS.TRANSFORM,
  4: PRESENTATION_JOURNAL_KINDS.VISUAL,
});

export function createSimLaneJournal() {
  // Contiguous-by-construction segments [start, end) carrying the wire columns.
  const segments = [];
  let writeSequence = 0;
  let closed = false;
  let rebuildPending = false;
  let lastRebuildStart = 0;
  let lastRebuildEnd = 0;
  let rebuildGeneration = 0;
  let ackHook = null;
  let rebuildHook = null;
  let ackedThrough = 0;
  const stats = { appliedPacks: 0, evictedPacks: 0, rebuildPacks: 0 };

  // Dropping the buffer references is the release: a visit parked on a snapshot
  // may still hold the (small) segment tombstone, but never the released arrays.
  function releaseSegment(seg) {
    seg.released = true;
    seg.scalars = null;
    seg.kinds = null;
    seg.typeIndex = null;
    seg.typeTable = null;
  }

  function releaseAll() {
    for (const seg of segments) releaseSegment(seg);
    segments.length = 0;
  }

  // Segments stay sorted by start and non-overlapping (contiguous construction),
  // so ends ascend with starts: eviction only ever consumes a head prefix, and a
  // partial ack landing inside the head segment touches nothing.
  function evictThrough(end) {
    let evicted = 0;
    while (evicted < segments.length && segments[evicted].end <= end) {
      releaseSegment(segments[evicted]);
      stats.evictedPacks++;
      evicted++;
    }
    if (evicted) segments.splice(0, evicted);
  }

  return {
    // ---- journal reader surface (consumer parity) ----
    getWriteSequence: () => writeSequence,
    getPendingCount() {
      const first = segments[0];
      return first && first.start < writeSequence ? writeSequence - first.start : 0;
    },
    getOldestSequence: () => (segments.length ? segments[0].start : writeSequence),
    hasRange(start, end) {
      if (end <= start) return true;
      let cursor = start;
      for (const seg of segments) {
        if (seg.end <= cursor) continue;
        if (seg.start > cursor) return false;
        cursor = seg.end;
        if (cursor >= end) return true;
      }
      return false;
    },
    visitRange(start, end, scratch, visit) {
      if (!visit) return 0;
      let applied = 0;
      // Snapshot the segment list: an ack/rebuild landing mid-visit (from the
      // visitor callback) must not shift the walk under it — the released flag
      // on the current segment is what stops the visit.
      for (const seg of segments.slice()) {
        const lo = Math.max(start, seg.start);
        const hi = Math.min(end, seg.end);
        for (let seq = lo; seq < hi; seq++) {
          if (seg.released) {
            throw new Error(`SimLaneJournal record ${seq} is not retained`);
          }
          const i = seq - seg.start;
          const o = i * JOURNAL_SCALAR_STRIDE;
          const s = seg.scalars;
          scratch.tick = s[o];
          scratch.sequence = s[o + 1];
          scratch.entityId = s[o + 2];
          scratch.generation = s[o + 3];
          scratch.revision = s[o + 4];
          scratch.x = s[o + 5];
          scratch.y = s[o + 6];
          scratch.z = s[o + 7];
          scratch.prevX = s[o + 8];
          scratch.prevY = s[o + 9];
          scratch.prevZ = s[o + 10];
          scratch.rot = s[o + 11];
          scratch.bank = s[o + 12];
          scratch.pitch = s[o + 13];
          scratch.prevRot = s[o + 14];
          scratch.prevBank = s[o + 15];
          scratch.prevPitch = s[o + 16];
          scratch.visualRevision = s[o + 17];
          scratch.kind = KIND_BY_CODE[seg.kinds[i]] || PRESENTATION_JOURNAL_KINDS.TRANSFORM;
          scratch.entityType = seg.typeTable[seg.typeIndex[i]] || null;
          visit(scratch);
          applied++;
        }
      }
      return applied;
    },
    // Stepped twin — same segment walk as visitRange, yielding every sliceEvery
    // applied records. The publisher drives this at a per-frame ms budget; without
    // it a coalesced backlog (crowd + slow presents) drains as one atomic apply.
    *visitRangeSteps(start, end, scratch, visit, sliceEvery = 256) {
      if (!visit) return 0;
      const every = Math.max(1, Math.floor(Number(sliceEvery) || 1));
      let applied = 0;
      // Snapshot, same as visitRange: evicting an already-visited head segment
      // while this visit is parked must not shift the segment walk and skip
      // the next segment in silence. Release of a segment the visit still owes
      // throws via the per-record check below, at any suspension point.
      for (const seg of segments.slice()) {
        const lo = Math.max(start, seg.start);
        const hi = Math.min(end, seg.end);
        for (let seq = lo; seq < hi; seq++) {
          // An ack or rebuild invalidates a visit suspended between frames.
          if (seg.released) {
            throw new Error(`SimLaneJournal record ${seq} is not retained`);
          }
          const i = seq - seg.start;
          const o = i * JOURNAL_SCALAR_STRIDE;
          const s = seg.scalars;
          scratch.tick = s[o];
          scratch.sequence = s[o + 1];
          scratch.entityId = s[o + 2];
          scratch.generation = s[o + 3];
          scratch.revision = s[o + 4];
          scratch.x = s[o + 5];
          scratch.y = s[o + 6];
          scratch.z = s[o + 7];
          scratch.prevX = s[o + 8];
          scratch.prevY = s[o + 9];
          scratch.prevZ = s[o + 10];
          scratch.rot = s[o + 11];
          scratch.bank = s[o + 12];
          scratch.pitch = s[o + 13];
          scratch.prevRot = s[o + 14];
          scratch.prevBank = s[o + 15];
          scratch.prevPitch = s[o + 16];
          scratch.visualRevision = s[o + 17];
          scratch.kind = KIND_BY_CODE[seg.kinds[i]] || PRESENTATION_JOURNAL_KINDS.TRANSFORM;
          scratch.entityType = seg.typeTable[seg.typeIndex[i]] || null;
          visit(scratch);
          applied++;
          if ((applied % every) === 0) yield;
        }
      }
      return applied;
    },
    discardThrough(end) {
      if (closed || !Number.isSafeInteger(end) || end <= 0) return;
      evictThrough(end);
      // The ack frontier only ever advances: duplicate or backwards acks still
      // evict (a late pack below the frontier), but never re-report.
      if (end > ackedThrough) {
        ackedThrough = end;
        if (ackHook) { try { ackHook(end); } catch (_) { /* ack reporting is advisory */ } }
      }
    },
    needsRebuild: () => rebuildPending,
    requestRebuild() {
      if (closed || rebuildPending) return;
      rebuildPending = true;
      if (rebuildHook) { try { rebuildHook(); } catch (_) { /* best effort */ } }
    },
    // The runner's local-rebuild path maps onto a worker rebuild directive:
    // locally minted records would mint local sequences the worker's ack map
    // never heard of, so the range must arrive through the wire instead.
    // Returning false keeps needsRebuild()'s pending state on the consumer —
    // the real range installs when the worker's rebuild pack arrives.
    rebuildFrom() {
      this.requestRebuild();
      return false;
    },
    getLastRebuildStart: () => lastRebuildStart,
    getLastRebuildEnd: () => lastRebuildEnd,
    getRebuildGeneration: () => rebuildGeneration,
    isClosed: () => closed,
    close() {
      closed = true;
      releaseAll();
      // Callback ownership ends with the journal: nothing registered here may
      // fire (or be retained) after close.
      ackHook = null;
      rebuildHook = null;
    },
    // ---- lane plumbing ----
    // Normal tick pack: append into the segment store. Caller guarantees the
    // range is contiguous with writeSequence (a gap would fail hasRange on the
    // consumer side exactly like the in-process journal's window sliding).
    applyPack(pack) {
      if (closed || !pack || !Number.isSafeInteger(pack.count) || pack.count <= 0
        || !Number.isSafeInteger(pack.start) || !Number.isSafeInteger(pack.end)) return false;
      // A short pack must not apply: out-of-bounds reads mint undefined/NaN pose scalars
      // instead of tripping the not-retained rebuild path. The span must match the
      // count for the same reason — a wider span would read past the pack's records.
      const count = pack.count;
      if (pack.end - pack.start !== count
        || !pack.scalars || pack.scalars.length < count * JOURNAL_SCALAR_STRIDE
        || !pack.kinds || pack.kinds.length < count
        || !pack.typeIndex || pack.typeIndex.length < count) return false;
      const seg = {
        start: pack.start,
        end: pack.end,
        scalars: pack.scalars,
        kinds: pack.kinds,
        typeIndex: pack.typeIndex,
        typeTable: pack.typeTable || [],
        released: false,
      };
      // Keep segments sorted by start so a late gap-filling pack lands in sequence
      // order (hasRange and the visits walk in array order). The contiguous append
      // — the only order the live producers emit — stays O(1).
      const last = segments[segments.length - 1];
      if (!last || last.end <= seg.start) {
        segments.push(seg);
      } else {
        let at = segments.length;
        while (at > 0 && segments[at - 1].start > seg.start) at--;
        segments.splice(at, 0, seg);
      }
      if (pack.end > writeSequence) writeSequence = pack.end;
      stats.appliedPacks++;
      return true;
    },
    // Rebuild pack: replaces the retained set. The worker emits this on init
    // and after a rebuild directive; generation ticks so consumers clear.
    applyRebuildPack(rebuild) {
      if (closed || !rebuild || !rebuild.pack) return false;
      releaseAll();
      lastRebuildStart = rebuild.start;
      lastRebuildEnd = rebuild.end;
      rebuildGeneration++;
      rebuildPending = false;
      const ok = this.applyPack(rebuild.pack);
      stats.rebuildPacks++;
      return ok;
    },
    onAck(cb) { if (!closed) ackHook = cb; },
    onRebuildRequest(cb) { if (!closed) rebuildHook = cb; },
    getDiagnostics: () => ({ ...stats, retainedSegments: segments.length, writeSequence }),
  };
}
