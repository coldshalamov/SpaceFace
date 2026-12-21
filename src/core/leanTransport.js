// Lean transport, main side (Track A, step A4): the main thread consumes the worker's lean
// publication. TARGET.md sections 3-4.
//
// Under SF_RENDER_PATH=lean the sim worker (wholeSimBrowserWorker.js, A3) never replies and never
// waits for an acknowledgement. It publishes three things (the wire contract is written out in
// simGameplayFactChannel.js):
//   1. the render table (renderTable.js): every body's pose after every fixed step, latest wins;
//   2. the event ring (simEventRing.js): every spawn, retirement, visual change, vitals patch and
//      bus event of each worker turn, in emission order;
//   3. one ordered `leanDurable` message per turn that has rare ordered items (save bytes, domain
//      updates, aux rows, acks, the applied-command watermark) plus the ring's spill.
// This module is the reader. Once per presented frame (and on a durable arrival or a fallback timer
// when no frame is drawing) it:
//   1. takes durable messages as they arrive, in order (their spill goes to the ring consumer first);
//   2. drains ring + spill by sequence inside a small wall budget (LEAN_FRAME_BUDGET_MS; the rest
//      waits for the next frame, nothing ever blocks). Each record goes through the same lane
//      functions the legacy reply apply (simLaneMain applyTickReply) used, in the same order:
//      save bytes and input publishes, spawns, retirements, weapon VFX, vitals, aux/domains/time
//      effects, the bus events (with the reply's coalescing and spawned-batch window), then acks,
//      the clock and the command watermark. Spawns, retirements and visual changes are also minted
//      as presentation-journal records (SPAWN / DESTROY / VISUAL, local sequences continuing the
//      init rebuild's), so the legacy renderer and publisher still see every birth and death;
//   3. copies the newest table slot's hot fields (pose, velocity, spin, hull and shield) into the
//      facade rows whose presented life matches the row.
// Nothing here sends anything to the worker: there are no ACKs on this path.
//
// Pure of DOM and Three.js. Every lane-specific effect is a hook supplied by simLaneMain, so the
// parity test can drive the same lane twice (legacy reply vs lean records) and compare.

import { EVENT_KIND } from './simEventRing.js';
import { RENDER_ROW, RENDER_ROW_STRIDE } from './renderTable.js';
import { LEAN_RECORD, restoreLeanPayload } from './simGameplayFactChannel.js';
import { PRESENTATION_JOURNAL_KINDS } from './presentationJournal.js';
import { applyFacadeHotFields } from '../sim/runtime/simReadModel.js';

/** Wall budget per presented frame for the ring drain (ms) while the ring keeps up. */
export const LEAN_FRAME_BUDGET_MS = 0.3;
/**
 * Catch-up: from LEAN_CATCHUP_START_TICKS behind the newest table tick the budget grows with the
 * lag, reaching LEAN_CATCHUP_BUDGET_MS (the legacy reply budget) at LEAN_CATCHUP_FULL_TICKS. A
 * fight whose listeners cost more than the base budget therefore settles a tick or two behind
 * instead of drifting a quarter second back (kill feed, hit sounds, explosions, new bodies).
 */
export const LEAN_CATCHUP_BUDGET_MS = 6;
export const LEAN_CATCHUP_START_TICKS = 2;
export const LEAN_CATCHUP_FULL_TICKS = 10;
/**
 * A turn holding a journal rebuild is not closed on a caught-up read while its last record is
 * structural and younger than this: the producer publishes record by record, so the read may have
 * caught the worker mid-turn, before the rebuild's spawn records. Bounded, never a wait.
 */
export const LEAN_TORN_TURN_HOLD_MS = 50;

// Record classes in the order one worker turn writes them (writeLeanTurnRecords). A record whose
// class is lower than the open turn's starts the next turn (turns without a durable message carry
// no markers).
const C_OPEN = 0;
const C_REBUILD = 1;
const C_RETIRED = 2;
const C_SPAWN = 3;
const C_VISUAL = 4;
const C_WEAPON_VFX = 5;
const C_VITALS = 6;
const C_PRE = 7;
const C_EVENT = 8;
const C_POST = 9;
const C_COMMAND = 10;
const C_SKIP = -1;

const JOURNAL_SPAWN = 1;
const JOURNAL_DESTROY = 2;
const JOURNAL_VISUAL = 4;
const JOURNAL_STRIDE = 18;
// Ring header cell holding the producer's next sequence (simEventRing.js H_WRITE_SEQ).
const RING_WRITE_SEQ = 2;
// A turn whose events include one of these replays whole (legacy replyEventsSliceable).
const WHOLE_EVENT = /^(sector:|save:|game:|mode:|run:|settings:|world:|session:)/;

function classOf(rec) {
  switch (rec.kind) {
    case EVENT_KIND.SPAWN: return C_SPAWN;
    case EVENT_KIND.VITALS: return C_VITALS;
    case EVENT_KIND.COMMAND_APPLIED: return C_COMMAND;
    case EVENT_KIND.DESTROY:
    case EVENT_KIND.IMPACT:
    case EVENT_KIND.DAMAGE:
    case EVENT_KIND.KILL:
      return C_EVENT;
    case EVENT_KIND.BUS_EVENT: {
      const type = rec.type;
      if (typeof type !== 'string') return C_SKIP;
      if (type.charCodeAt(0) === 108 /* l */ && type.startsWith('lane:')) {
        switch (type) {
          case LEAN_RECORD.DURABLE: {
            const phase = rec.payload?.phase;
            return phase === 'open' ? C_OPEN : phase === 'pre' ? C_PRE : phase === 'post' ? C_POST : C_SKIP;
          }
          case LEAN_RECORD.JOURNAL_REBUILD: return C_REBUILD;
          case LEAN_RECORD.RETIRED: return C_RETIRED;
          case LEAN_RECORD.VISUAL: return C_VISUAL;
          case LEAN_RECORD.WEAPON_VFX: return C_WEAPON_VFX;
          default: return C_SKIP;
        }
      }
      return C_EVENT;
    }
    default:
      return C_SKIP; // ENCODE_FAILED
  }
}

function newTurn(scratch) {
  return {
    open: false, cls: -1, lg: null, ag: null, durable: null, rebuild: null,
    retired: scratch.retired, births: scratch.births, spawnInfos: [], vitals: [],
    events: [], eventTicks: scratch.eventTicks, eventIndex: 0, skip: null, atomic: false, lastRecordAtMs: 0,
    journalLo: -1, journalHi: -1, fullRebuild: false, rebuildGeneration: 0, fullRebuildStart: null,
    tick: -Infinity, simTime: NaN, post: false, records: 0,
  };
}

/**
 * @param {object} options
 * @param {import('./simEventRing.js').SimEventRingConsumer} options.consumer
 * @param {object|null} options.tableReader createRenderTableReader result, or null (no shared table)
 * @param {object} options.journal the lane's presentation journal (simLaneJournal.js)
 * @param {Map} options.entities the facade (readModel.entities)
 * @param {object} options.lane hooks into the lane (see simLaneMain createLeanLaneHooks)
 * @param {() => number} options.now wall clock in ms (performance.now)
 */
export function createLeanTransport({ consumer, tableReader = null, journal, entities, lane, now }) {
  const clock = typeof now === 'function' ? now : () => performance.now();
  const durables = new Map(); // sequence -> durable message, until its 'post' marker applies
  let lastDurableArrived = 0;
  let lastPostApplied = 0;
  // Ring epoch of the incarnation these durable watermarks belong to. A replacement
  // producer restarts durable sequences at 0/1, so a newer epoch resets them instead of
  // letting the old incarnation's watermark satisfy (or stale-skip) the new one's markers.
  let durablesEpoch = null;
  // Last ring sequence whose turn fully closed (structural facts flushed, events replayed,
  // post applied where there was one). A slot may be fed only once the closed prefix reaches
  // the turn it was published in: until then a delayed spill still holds that turn's
  // destruction/award records, and a newer slot must not overtake them.
  let closedThroughSeq = null;
  const initialCursor = consumer.nextSeq >>> 0;
  function prefixReady(required, end) {
    // Both ends are exclusive. The first empty turn and a turn ending at
    // uint32 wrap can both carry zero; neither is an unconditional bypass.
    const cursor = closedThroughSeq === null ? initialCursor : (closedThroughSeq + 1) >>> 0;
    return required <= lastPostApplied && ((cursor - end) | 0) >= 0;
  }
  let held = null; // a record taken from the consumer that has to wait (durable not here, events first)
  let heldCls = C_SKIP; // that record's class, fixed when it was taken: a waiting drain never
  // reinterprets the wire words (kind/type/phase) of a record it already consumed.
  let taken = null;
  const takeOne = (rec) => { taken = rec; };
  // Turn-private scratch the lane hooks never see (retired packs, births, event ticks): created
  // once per transport and emptied only by a completed closeTurn, so command-only turns allocate
  // no structural containers and a torn, budget-stopped or durable-held turn keeps its rows.
  const turnScratch = { retired: [], births: new Map(), eventTicks: [] };
  let turn = newTurn(turnScratch);
  // The presented lives: id -> { gen (journal generation), rev (last journal revision minted) }.
  const lives = new Map();
  let lastRecordTick = -Infinity;
  const tableOut = { slot: null };
  let tableSlot = null;
  let readPublish = -1;
  let copiedPublish = -1;
  let copiedEpoch = -1;
  const vitalsScratch = [null];
  // Small fixed rings so the wire-health report carries distributions, not just peaks:
  // one main-callback drain cost per presented frame and one mirror-age sample per drain
  // (ticks the presented stream sits behind the newest table tick at that moment).
  const DRAIN_RING = 256;
  const drainMsRing = new Float64Array(DRAIN_RING);
  const lagRing = new Float64Array(DRAIN_RING);
  let drainRingPos = 0;
  const stats = {
    drains: 0, records: 0, turns: 0, durablesReceived: 0, durablesApplied: 0, spills: 0,
    heldForDurable: 0, budgetStops: 0, catchUpFrames: 0, maxDrainMs: 0, lastDrainMs: 0,
    eventsReplayed: 0, eventSlices: 0, spawnRecords: 0, retiredRecords: 0, visualRecords: 0,
    journalSpawns: 0, journalDestroys: 0, journalVisuals: 0, journalRebuilds: 0, staleMarkers: 0,
    skippedRecords: 0, unpresentedDestroys: 0, tableCopies: 0, tableRowsCopied: 0, tableLifeMisses: 0, tableRecopies: 0,
    completedTicks: 0, cosmeticShed: 0, tornTurnHolds: 0, overflowHolds: 0,
  };

  // ---- presentation journal minting ---------------------------------------------------------
  const pending = { kinds: [], ids: [], gens: [], revs: [], ticks: [], types: [], visuals: [] };
  function queueJournal(kind, id, gen, rev, tick, type, visualRevision = 0) {
    pending.kinds.push(kind);
    pending.ids.push(id);
    pending.gens.push(gen);
    pending.revs.push(rev);
    pending.ticks.push(Number.isFinite(tick) ? tick : 0);
    pending.types.push(typeof type === 'string' ? type : '');
    pending.visuals.push(Number.isSafeInteger(visualRevision) && visualRevision >= 0 ? visualRevision : 0);
  }

  /** Append (or, for a rebuild, install) the queued records as one pack. Returns [start, end]. */
  function flushJournal(rebuild = false) {
    const n = pending.kinds.length;
    if (!n && !rebuild) return null;
    const start = journal.getWriteSequence();
    const end = start + n;
    const scalars = new Float64Array(Math.max(1, n) * JOURNAL_STRIDE);
    const kinds = new Uint8Array(Math.max(1, n));
    const typeIndex = new Uint16Array(Math.max(1, n));
    const typeTable = [];
    let typeSlots;
    for (let i = 0; i < n; i++) {
      const o = i * JOURNAL_STRIDE;
      const id = pending.ids[i];
      // Every record carries the body's current pose: applyVisual / allocateRecord write it.
      const row = entities.get(id);
      const pos = row?.pos;
      const prev = row?.prevPos || pos;
      const x = Number.isFinite(pos?.x) ? pos.x : 0;
      const y = Number.isFinite(pos?.y) ? pos.y : 0;
      const z = Number.isFinite(pos?.z) ? pos.z : 0;
      const rot = Number.isFinite(row?.rot) ? row.rot : 0;
      const bank = Number.isFinite(row?.bank) ? row.bank : 0;
      const pitch = Number.isFinite(row?.pitch) ? row.pitch : 0;
      scalars[o] = pending.ticks[i];
      scalars[o + 1] = start + i;
      scalars[o + 2] = id;
      scalars[o + 3] = pending.gens[i];
      scalars[o + 4] = pending.revs[i];
      scalars[o + 5] = x;
      scalars[o + 6] = y;
      scalars[o + 7] = z;
      scalars[o + 8] = Number.isFinite(prev?.x) ? prev.x : x;
      scalars[o + 9] = Number.isFinite(prev?.y) ? prev.y : y;
      scalars[o + 10] = Number.isFinite(prev?.z) ? prev.z : z;
      scalars[o + 11] = rot;
      scalars[o + 12] = bank;
      scalars[o + 13] = pitch;
      scalars[o + 14] = Number.isFinite(row?.prevRot) ? row.prevRot : rot;
      scalars[o + 15] = bank;
      scalars[o + 16] = pitch;
      scalars[o + 17] = pending.visuals[i];
      kinds[i] = pending.kinds[i];
      const type = pending.types[i] || row?.type || '';
      // Most bursts are a single type. Slot zero is already zeroed in typeIndex.
      if (!typeTable.length) typeTable.push(type);
      if (type === typeTable[0]) continue;
      typeSlots ??= new Map();
      let slot = typeSlots.get(type);
      if (slot === undefined) {
        slot = typeTable.length;
        typeTable.push(type);
        typeSlots.set(type, slot);
      }
      typeIndex[i] = slot;
    }
    const pack = { count: n, start, end, scalars, kinds, typeIndex, typeTable };
    for (const key in pending) pending[key].length = 0;
    if (rebuild) {
      journal.applyRebuildPack({ start, end, pack });
      stats.journalRebuilds++;
    } else {
      journal.applyPack(pack);
    }
    if (turn.journalLo < 0) turn.journalLo = start;
    turn.journalHi = end;
    return [start, end];
  }

  /**
   * The turn's structural facts, applied after its spawn run (legacy order: spawn infos first,
   * then the rebuild's retire-missing pass and the pack's retirements): a rebuild pack, the
   * retirements of lives not reborn this turn, and a SPAWN record for every birth.
   */
  function flushStructural(appendVisuals = false) {
    if (turn.rebuild) {
      const r = turn.rebuild;
      turn.rebuild = null;
      lives.clear();
      const ids = Array.isArray(r.ids) ? r.ids : [];
      const gens = Array.isArray(r.generations) ? r.generations : [];
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const gen = gens[i];
        const birth = turn.births.get(id);
        queueJournal(JOURNAL_SPAWN, id, gen, 1, birth ? birth.tick : turn.tick, birth ? birth.type : entities.get(id)?.type);
        lives.set(id, { gen, rev: 1 });
        if (birth && birth.jg === gen) turn.births.delete(id);
      }
      const range = flushJournal(true);
      stats.journalSpawns += ids.length;
      turn.fullRebuild = true;
      turn.rebuildGeneration = journal.getRebuildGeneration();
      turn.fullRebuildStart = range[0];
      turn.journalLo = range[0];
      lane.retireMissingFullRebuild(range[0], range[1]);
    }
    if (turn.retired.length) {
      const destroyIds = [];
      for (const { ids, generations, ticks, types } of turn.retired) {
        for (let i = 0; i < ids.length; ++i) {
          const id = ids[i];
          // A replacement with the same id keeps its facade row.
          if (!turn.births.has(id)) destroyIds.push(id);
          const life = lives.get(id);
          if (life && life.gen === generations?.[i]) {
            queueJournal(JOURNAL_DESTROY, id, life.gen, life.rev + 1, ticks?.[i], types?.[i]);
            lives.delete(id);
            stats.journalDestroys++;
          } else {
            stats.unpresentedDestroys++;
          }
        }
      }
      turn.retired.length = 0;
      if (destroyIds.length) lane.destroyEntities(destroyIds);
    }
    if (turn.births.size) {
      for (const [id, birth] of turn.births) {
        const life = lives.get(id);
        if (life && life.gen === birth.jg) continue;
        if (life) {
          // The retirement of the older life never reached the journal: end it first, so the
          // publisher never sees two lives under one id.
          queueJournal(JOURNAL_DESTROY, id, life.gen, life.rev + 1, birth.tick, birth.type);
          stats.journalDestroys++;
        }
        queueJournal(JOURNAL_SPAWN, id, birth.jg, 1, birth.tick, birth.type);
        lives.set(id, { gen: birth.jg, rev: 1 });
        stats.journalSpawns++;
      }
      turn.births.clear();
    }
    // A following visual record sees these same lives. Publish their ordered records
    // as one segment. The rebuild above always installs its own replacement pack.
    if (!appendVisuals) flushJournal(false);
  }

  function applyVisuals(v) {
    const ids = Array.isArray(v?.ids) ? v.ids : [];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const life = lives.get(id);
      // Only the life main presents: a change for a life the same turn retired or replaced is moot.
      if (!life || life.gen !== v.generations?.[i]) continue;
      life.rev++;
      queueJournal(JOURNAL_VISUAL, id, life.gen, life.rev, v.ticks?.[i], v.types?.[i], v.visualRevisions?.[i]);
      stats.journalVisuals++;
    }
    flushJournal(false);
  }

  // ---- turns ---------------------------------------------------------------------------------
  function turnLifecycle() {
    return Number.isSafeInteger(turn.lg) ? turn.lg : lane.lifecycleGeneration();
  }

  // `throughSeq` overrides the closed-prefix watermark when the record that triggered this
  // close already belongs to the next turn (class drop): the prefix then ends before it.
  function closeTurn(throughSeq = null) {
    if (!turn.open) return;
    flushStructural();
    lane.closeTurn({
      lifecycleGeneration: turnLifecycle(),
      tick: turn.tick,
      vitals: turn.vitals,
      durable: turn.post ? turn.durable : null,
    });
    const fullRebuild = turn.fullRebuild === true;
    const journalLo = turn.journalLo;
    const journalHi = turn.journalHi;
    if (turn.post || journalHi > journalLo || fullRebuild) {
      const writeSequence = journal.getWriteSequence();
      lane.pushCompletedTick({
        tick: Number.isFinite(turn.tick) ? turn.tick : null,
        simTime: turn.simTime,
        journalStart: journalLo >= 0 ? journalLo : writeSequence,
        journalEnd: journalHi >= 0 ? journalHi : writeSequence,
        fullRebuild,
        rebuildGeneration: fullRebuild ? turn.rebuildGeneration : 0,
        fullRebuildStart: fullRebuild ? turn.fullRebuildStart : null,
      });
      stats.completedTicks++;
    }
    if (turn.records > 0 && Number.isSafeInteger(consumer.nextSeq)) {
      closedThroughSeq = throughSeq !== null ? throughSeq >>> 0 : (consumer.nextSeq - 1) >>> 0;
    }
    stats.turns++;
    // Only a completed close empties the reusable scratch: the budget-stop, missing-durable
    // and torn-rebuild paths return before this with the rows still buffered for later records.
    turnScratch.retired.length = 0;
    turnScratch.births.clear();
    turnScratch.eventTicks.length = 0;
    turn = newTurn(turnScratch);
  }

  /** Replay the turn's buffered bus events. False when the budget ran out (the rest waits). */
  function replayEvents(deadline) {
    const events = turn.events;
    if (turn.eventIndex >= events.length) {
      events.length = 0;
      turn.eventTicks.length = 0;
      turn.eventIndex = 0;
      turn.skip = null;
      return true;
    }
    lane.reconcile();
    if (turn.eventIndex === 0) {
      // The lane takes this batch once: which indices to skip (both drop sets merged) and the
      // exact count it shed. Indices, so a sliced resume stays valid on the same answer.
      const batch = lane.takeEventBatch(events, tableSlot ? tableSlot.simTime : NaN, events.length > 8);
      stats.cosmeticShed += batch.stale;
      turn.skip = batch.skip;
    }
    const first = turn.eventIndex;
    let finished = true;
    lane.beginEvents();
    try {
      for (let i = first; i < events.length; i++) {
        if (i > first && !turn.atomic && clock() >= deadline) {
          turn.eventIndex = i;
          stats.eventSlices++;
          finished = false;
          break;
        }
        turn.eventIndex = i + 1;
        if (turn.skip && turn.skip.has(i)) continue;
        lane.replayEvent(events[i]);
        stats.eventsReplayed++;
      }
    } finally {
      lane.endEvents();
    }
    if (finished) {
      events.length = 0;
      turn.eventTicks.length = 0;
      turn.eventIndex = 0;
      turn.skip = null;
    }
    return finished;
  }

  function eventFromRecord(rec) {
    const { payload, envelope } = restoreLeanPayload(rec.payload, ['claimId']);
    const ev = { t: rec.type, p: payload };
    if (envelope) {
      for (const key in envelope) {
        if (key === 'claimId' || key === 'w' || !Object.hasOwn(envelope, key)) continue;
        ev[key] = envelope[key];
      }
    }
    return ev;
  }

  function applyRecord(rec, cls) {
    if (cls === C_SKIP) {
      stats.skippedRecords++;
      return;
    }
    if (turn.open && (cls < turn.cls || cls === C_OPEN)) {
      // The triggering record is already consumed and belongs to the next turn, so the
      // closed prefix ends at the sequence before it.
      closeTurn((consumer.nextSeq - 2) >>> 0);
    }
    turn.open = true;
    turn.cls = cls;
    turn.records++;
    // Only tornRebuildHold reads this stamp, and only while a rebuild awaits its spawn run:
    // sample at the rebuild record and at the retired/spawn records following it (through
    // C_SPAWN), never on ordinary records.
    if (cls === C_REBUILD || (turn.rebuild !== null && cls <= C_SPAWN)) turn.lastRecordAtMs = clock();
    if (Number.isFinite(rec.tick) && rec.tick > turn.tick) turn.tick = rec.tick;
    if (Number.isFinite(rec.tick)) lastRecordTick = rec.tick;
    stats.records++;
    switch (cls) {
      case C_OPEN: {
        const d = durables.get(rec.payload.sequence);
        turn.durable = d;
        if (Number.isSafeInteger(d.lifecycleGeneration)) turn.lg = d.lifecycleGeneration;
        if (Number.isFinite(d.simTime)) turn.simTime = d.simTime;
        lane.applyOpen(d);
        break;
      }
      case C_REBUILD:
        turn.rebuild = rec.payload;
        if (Number.isSafeInteger(rec.payload?.lifecycleGeneration)) turn.lg = rec.payload.lifecycleGeneration;
        break;
      case C_RETIRED: {
        const r = rec.payload || {};
        if (Number.isSafeInteger(r.lifecycleGeneration)) turn.lg = r.lifecycleGeneration;
        const ids = Array.isArray(r.ids) ? r.ids : [];
        // The ring decodes an owned payload. Keep its columns intact until the spawn
        // run completes instead of reconstructing a separate object for every death.
        if (ids.length) turn.retired.push(r);
        stats.retiredRecords += ids.length;
        break;
      }
      case C_SPAWN: {
        const { payload: info, envelope } = restoreLeanPayload(rec.payload);
        const lg = Number.isSafeInteger(envelope?.lg) ? envelope.lg : turnLifecycle();
        const ag = envelope ? envelope.ag : null;
        turn.lg = lg;
        turn.ag = ag;
        lane.applySpawnInfo(info, lg, ag);
        // The info's pose and vitals are this record's tick: the newest table slot goes back on
        // top this frame (one copy per slot would leave the older values until the next publish).
        copiedPublish = null;
        turn.spawnInfos.push(info);
        const jg = envelope ? envelope.jg : null;
        if (Number.isSafeInteger(jg) && info && Number.isSafeInteger(info.entityId)) {
          turn.births.set(info.entityId, { jg, tick: rec.tick, type: info.type });
        }
        stats.spawnRecords++;
        break;
      }
      case C_VISUAL:
        flushStructural(true);
        if (Number.isSafeInteger(rec.payload?.lifecycleGeneration)) turn.lg = rec.payload.lifecycleGeneration;
        applyVisuals(rec.payload);
        stats.visualRecords++;
        break;
      case C_WEAPON_VFX:
        flushStructural();
        lane.applyWeaponVfx(rec.payload?.rows, rec.payload?.simTime);
        break;
      case C_VITALS: {
        flushStructural();
        const { payload: fields, envelope } = restoreLeanPayload(rec.payload, ['entityId', 'occupantGeneration']);
        // An old ring event can drain after a new spawn reused its id.
        if (envelope?.occupantGeneration != null
            && entities.get(envelope.entityId)?.occupantGeneration !== envelope.occupantGeneration) break;
        const row = [envelope ? envelope.entityId : null, fields];
        vitalsScratch[0] = row;
        lane.applyVitals(vitalsScratch, turnLifecycle());
        vitalsScratch[0] = null;
        copiedPublish = null; // as for a spawn: the newest slot's hull and shield go back on top

        turn.vitals.push(row);
        break;
      }
      case C_PRE: {
        flushStructural();
        const d = durables.get(rec.payload.sequence);
        lane.applyPre(d, turn.spawnInfos);
        lane.reconcile();
        break;
      }
      case C_EVENT: {
        flushStructural();
        const ev = eventFromRecord(rec);
        if ((typeof ev.m === 'string' && ev.m !== 'flight') || WHOLE_EVENT.test(ev.t)) turn.atomic = true;
        turn.events.push(ev);
        turn.eventTicks.push(Number.isFinite(rec.tick) ? rec.tick : turn.tick);
        break;
      }
      case C_COMMAND: {
        flushStructural();
        const ack = rec.payload;
        if (ack?.lifecycleGeneration === lane.lifecycleGeneration() && Number.isSafeInteger(ack.sequence)) {
          lane.applyPost({ commandSequence: ack.sequence });
        }
        closeTurn();
        break;
      }
      case C_POST: {
        flushStructural();
        const sequence = rec.payload.sequence;
        const d = durables.get(sequence);
        if (Number.isFinite(d.simTime)) turn.simTime = d.simTime;
        lane.applyPost(d);
        durables.delete(sequence);
        if (sequence > lastPostApplied) lastPostApplied = sequence;
        stats.durablesApplied++;
        turn.durable = d;
        turn.post = true;
        closeTurn();
        break;
      }
      default:
        break;
    }
  }

  /** True when a marker can apply now; false when its durable message has not arrived. */
  function markerReady(rec) {
    const sequence = rec.payload?.sequence;
    // The shared ring may outrun postMessage on a worker replacement. Hold a
    // new epoch's first marker even when its sequence was spent by the old one.
    if (durablesEpoch !== null && Number.isSafeInteger(rec.epoch) && rec.epoch !== durablesEpoch) {
      return ((rec.epoch - durablesEpoch) | 0) > 0 ? false : null;
    }
    if (durables.has(sequence)) return true;
    if (!Number.isSafeInteger(sequence) || sequence <= lastPostApplied) {
      // A later durable may arrive first. Only a completed post proves this one stale.
      return null;
    }
    return false;
  }

  /**
   * True while a caught-up read must not close the open turn: it holds a journal rebuild whose
   * spawn run may still be unwritten (the last record read is structural and recent). A rebuild
   * minted early would present the rest of that run at the origin with no type.
   */
  function tornRebuildHold() {
    return turn.open && turn.rebuild !== null && turn.cls <= C_SPAWN
      && clock() - turn.lastRecordAtMs < LEAN_TORN_TURN_HOLD_MS;
  }

  /**
   * True while the consumer cannot deliver the next sequence yet (its record is in a spill
   * still in flight, or the producer's write sequence is ahead of the read sequence). The
   * records already consumed from the open turn are a durable prefix of a turn the producer
   * has not finished delivering: they stay buffered in that turn, unclosed, until the missing
   * record arrives. Closing here would release the turn's completed tick ahead of the missing
   * record's outcomes and mint the remaining suffix as a second turn.
   */
  function consumerWaiting() {
    if (consumer.waitingForSeq != null) return true;
    const header = consumer.header;
    return !!header && ((Atomics.load(header, RING_WRITE_SEQ) >>> 0) !== (consumer.nextSeq >>> 0));
  }

  /** True while the open turn already took its durable 'open' and its 'post' has not applied. */
  function awaitingDurablePost() {
    return turn.open && turn.durable != null && !turn.post;
  }

  function takeRecord() {
    taken = null;
    consumer.drain(takeOne, 1);
    const rec = taken;
    taken = null;
    return rec;
  }

  // ---- public surface ------------------------------------------------------------------------
  return {
    /** A `leanDurable` message arrived (postMessage or the reply ring): queue it, spill first. */
    receiveDurable(msg) {
      if (!msg || typeof msg !== 'object') return;
      stats.durablesReceived++;
      // A replacement incarnation (newer ring epoch) restarts durable sequences from zero:
      // reset the watermarks before queueing anything of its, and drop a held marker of the
      // old incarnation whose durable will never arrive. Messages without a ring epoch
      // (the in-process harness) keep the single-incarnation behavior.
      const ringEpoch = Number.isSafeInteger(msg.ringEpoch) ? msg.ringEpoch >>> 0 : null;
      let staleIncarnation = false;
      if (ringEpoch !== null && durablesEpoch !== null
          && ((ringEpoch - durablesEpoch) | 0) !== 0) {
        if (((ringEpoch - durablesEpoch) | 0) > 0) {
          durables.clear();
          lastDurableArrived = 0;
          lastPostApplied = 0;
          durablesEpoch = ringEpoch;
          if (held && ((held.epoch - ringEpoch) | 0) < 0
              && (heldCls === C_OPEN || heldCls === C_PRE || heldCls === C_POST)) {
            held = null;
            heldCls = C_SKIP;
            stats.staleMarkers++;
          }
        } else staleIncarnation = true;
      } else if (ringEpoch !== null && durablesEpoch === null) {
        durablesEpoch = ringEpoch;
      }
      if (msg.spill) {
        consumer.acceptSpill(msg.spill);
        stats.spills++;
      }
      const sequence = msg.sequence;
      if (!staleIncarnation && Number.isSafeInteger(sequence) && sequence > 0) {
        if (sequence > lastDurableArrived) lastDurableArrived = sequence;
        if (sequence > lastPostApplied) durables.set(sequence, msg);
      }
    },

    /**
     * Drain ring + spill in order for at most `budgetMs` (Infinity = everything available). At
     * least one record (or one event) is applied per call when one is available. Never waits.
     */
    drain(budgetMs = LEAN_FRAME_BUDGET_MS) {
      const started = clock();
      const deadline = Number.isFinite(budgetMs) ? started + Math.max(0, budgetMs) : Infinity;
      stats.drains++;
      let progressed = false;
      let caughtUp = false;
      let waiting = false;
      for (;;) {
        if (progressed && !turn.atomic && clock() >= deadline) { stats.budgetStops++; break; }
        let rec = held;
        held = null;
        let cls = heldCls;
        heldCls = C_SKIP;
        if (!rec) {
          rec = takeRecord();
          if (rec) cls = classOf(rec);
        }
        if (!rec) { caughtUp = true; break; }
        if (cls !== C_EVENT && turn.events.length) {
          // The turn's events come before anything after them.
          held = rec;
          heldCls = cls;
          // At least one event replays even past the deadline (replayEvents' own rule).
          const finished = replayEvents(deadline);
          progressed = true;
          if (!finished) { stats.budgetStops++; break; }
          continue;
        }
        if (cls === C_OPEN || cls === C_PRE || cls === C_POST) {
          const ready = markerReady(rec);
          if (ready === false) {
            held = rec;
            heldCls = cls;
            waiting = true;
            stats.heldForDurable++;
            break;
          }
          if (ready === null) {
            stats.staleMarkers++;
            progressed = true;
            continue;
          }
        }
        applyRecord(rec, cls);
        progressed = true;
      }
      if (!held && turn.events.length && (!progressed || clock() < deadline)) {
        // Caught up (or out of budget with no next record taken): the buffered events replay now,
        // still inside the budget (at least one when nothing else ran); the rest waits a frame.
        replayEvents(deadline);
      }
      if (caughtUp && !waiting && !held && !turn.events.length) {
        if (tornRebuildHold()) stats.tornTurnHolds++;
        // A split drain that ran dry mid-turn (a spill still in flight, or a durable turn
        // whose post record has not arrived) keeps the consumed prefix in its turn: the
        // turn closes only at its real terminator, or at a truly caught-up read.
        else if (!awaitingDurablePost() && !consumerWaiting()) closeTurn();
      }
      const spent = clock() - started;
      stats.lastDrainMs = spent;
      if (spent > stats.maxDrainMs) stats.maxDrainMs = spent;
      drainMsRing[drainRingPos % DRAIN_RING] = spent;
      lagRing[drainRingPos % DRAIN_RING] = this.lagTicks();
      drainRingPos++;
      return spent;
    },

    /**
     * Per frame: read the newest table slot once. Returns { tick, simTime } of the newest slot when
     * it advanced, else null.
     */
    readTable() {
      if (!tableReader) return null;
      tableReader.latest(tableOut);
      const slot = tableOut.slot;
      // Essential overflow never advances the facade copy source: the last
      // accepted slot stays the copy source until a complete replacement
      // pair lands. (The writer already holds such ticks; this guards any
      // directly published overflow slot.)
      if (slot?.valid && (slot.overflow || slot.groupOverflow)) {
        stats.overflowHolds++;
        return null;
      }
      tableSlot = slot || null;
      // The display may already have sampled this publication through the same reader.
      if (!slot || slot.publish === readPublish) return null;
      readPublish = slot.publish;
      return slot;
    },

    /** Swap in an activated expansion candidate's reader; copy cursors reset. */
    setTableReader(reader) {
      tableReader = reader ?? null;
      tableSlot = null;
      readPublish = -1;
      copiedPublish = null;
      copiedEpoch = -1;
    },

    prefixReady,
    slotReady(slot) {
      return !!slot?.valid && prefixReady(slot.requiredDurableSequence, slot.ringSeq);
    },

    /**
     * Ticks the presented stream is behind the newest table tick (0 when nothing waits): measured
     * at the next event still to replay when the turn has buffered events (what a listener hears
     * next), else at the last record read.
     */
    lagTicks() {
      if (!this.hasPendingWork()) return 0;
      // An accepted pose is necessarily behind a backed-up stream. Measuring
      // against it would keep the drain on its minimum budget forever.
      const produced = tableReader?.peekSealedTick?.() ?? tableSlot?.tick;
      const next = turn.eventIndex < turn.events.length ? turn.eventTicks[turn.eventIndex] : undefined;
      const at = Number.isFinite(next) && next < lastRecordTick ? next : lastRecordTick;
      const behind = produced - at;
      return Number.isFinite(behind) && behind > 0 ? behind : 0;
    },

    /** The budget for this frame: small while caught up, growing with the lag up to the legacy 6 ms. */
    frameBudgetMs() {
      const lag = this.lagTicks();
      if (lag < LEAN_CATCHUP_START_TICKS) return LEAN_FRAME_BUDGET_MS;
      stats.catchUpFrames++;
      const t = Math.min(1, (lag - LEAN_CATCHUP_START_TICKS + 1) / (LEAN_CATCHUP_FULL_TICKS - LEAN_CATCHUP_START_TICKS + 1));
      return LEAN_FRAME_BUDGET_MS + (LEAN_CATCHUP_BUDGET_MS - LEAN_FRAME_BUDGET_MS) * t;
    },

    /**
     * Copy the newest slot's hot fields into facade rows whose presented life matches the row.
     * `skipRow(row)` lets the lane keep rows another owner draws (the committed combat packet).
     */
    copyTableToFacade(skipRow = null) {
      const slot = tableSlot;
      if (!slot || !slot.valid) return 0;
      // Rows whose tick advanced: one copy per published slot.
      if (slot.publish === copiedPublish && slot.epoch === copiedEpoch) return 0;
      copiedPublish = slot.publish;
      copiedEpoch = slot.epoch;
      stats.tableCopies++;
      const rows = slot.rows;
      let copied = 0;
      let misses = 0;
      for (let r = 0, o = 0; r < slot.rowCount; r++, o += RENDER_ROW_STRIDE) {
        const id = rows[o + RENDER_ROW.ID];
        const life = lives.get(id);
        if (!life || life.gen !== rows[o + RENDER_ROW.GENERATION]) { stats.tableLifeMisses++; misses++; continue; }
        const row = entities.get(id);
        if (!row || row.alive === false || !row.pos) continue;
        if (skipRow && skipRow(row)) continue;
        if (applyFacadeHotFields(row,
          rows[o + RENDER_ROW.X], rows[o + RENDER_ROW.Y], rows[o + RENDER_ROW.Z],
          rows[o + RENDER_ROW.ROT], rows[o + RENDER_ROW.BANK], rows[o + RENDER_ROW.PITCH],
          rows[o + RENDER_ROW.VX], rows[o + RENDER_ROW.VZ], rows[o + RENDER_ROW.ANG],
          rows[o + RENDER_ROW.HULL], rows[o + RENDER_ROW.SHIELD],
          rows[o + RENDER_ROW.THROTTLE])) copied++;
      }
      stats.tableRowsCopied += copied;
      // A row the ring has not presented yet (its spawn record is still unread) is copied on a
      // later frame of this same slot: a paused worker publishes no newer slot to catch it.
      if (misses && this.hasPendingWork()) {
        copiedPublish = null;
        stats.tableRecopies++;
      }
      return copied;
    },

    /** Adopt the lives a journal range presents (the init rebuild pack shipped on `ready`). */
    adoptJournalRange(start, end) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start) return 0;
      const scratch = {};
      return journal.visitRange(start, end, scratch, (rec) => {
        const id = rec.entityId;
        if (rec.kind === PRESENTATION_JOURNAL_KINDS.SPAWN) lives.set(id, { gen: rec.generation, rev: rec.revision });
        else if (rec.kind === PRESENTATION_JOURNAL_KINDS.DESTROY) {
          if (lives.get(id)?.gen === rec.generation) lives.delete(id);
        } else {
          const life = lives.get(id);
          if (life && life.gen === rec.generation && rec.revision > life.rev) life.rev = rec.revision;
        }
      });
    },

    /** True when records, a held record, buffered events or spills are waiting. */
    hasPendingWork() {
      // A budget stop after the last ring record can still owe the turn close.
      if (held || turn.open || turn.events.length) return true;
      if (consumer.spills && consumer.spills.length) return true;
      return consumerWaiting();
    },

    lifeOf(id) { return lives.get(id) || null; },

    diagnostics() {
      return {
        ...stats,
        durablesQueued: durables.size,
        lastDurableArrived,
        lastPostApplied,
        durablesEpoch,
        closedThroughSeq,
        held: held ? { kind: held.kind, type: held.type, seq: held.seq } : null,
        openTurnRecords: turn.records,
        bufferedEvents: turn.events.length - turn.eventIndex,
        lives: lives.size,
        lagTicks: this.lagTicks(),
        ring: consumer.diagnostics(),
        table: tableReader ? tableReader.getStats() : null,
        // Wire health for the cutover acceptance: the main-callback drain cost distribution
        // and the mirror age distribution over the last DRAIN_RING presented frames.
        wireHealth: (() => {
          const n = Math.min(drainRingPos, DRAIN_RING);
          if (!n) return null;
          const drain = Array.from(drainMsRing.slice(0, n)).sort((a, b) => a - b);
          const lag = Array.from(lagRing.slice(0, n)).sort((a, b) => a - b);
          const pct = (arr, q) => arr[Math.min(arr.length - 1, Math.floor(q * arr.length))];
          return {
            samples: n,
            drainMs: { p50: pct(drain, 0.5), p95: pct(drain, 0.95), max: drain[drain.length - 1] },
            mirrorAgeTicks: { p50: pct(lag, 0.5), p95: pct(lag, 0.95), max: lag[lag.length - 1] },
          };
        })(),
      };
    },
  };
}
