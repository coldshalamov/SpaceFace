// Run-owned radio state and the save projection shared by both capture lanes.
import { entityIndexVersion, entityIndexLaneVersion } from '../world/livingWorldViews.js';
import { observerProfile } from '../combat/stuntWitnesses.js';

/** Membership lanes for the quiet latch — the census walks living actors (shipLike,
 * stations, wrecks); projectile/pickup/asteroid churn no longer wakes it. */
const BARK_QUIET_LANES = ['shipLike', 'stations', 'wrecks'];

export function barkMembership(state) {
  const version = entityIndexLaneVersion(state, BARK_QUIET_LANES);
  return version === -1 ? entityIndexVersion(state) : version;
}

export function freshState() {
  return {
    entities: Object.create(null),
    postCombatSilenceUntil: 0,
    ambientBySector: Object.create(null),
    suppressed: [],
    recentLines: Object.create(null),
    hullRecognition: freshHullRecognition(),
    stuntRecognition: freshStuntRecognition(),
    cargoSpill: freshCargoSpill(),
  };
}

function freshCargoSpill() {
  return { lastKey: null, lastAt: 0, lastOwnerId: null, count: 0, seen: [] };
}

export function cargoSpillRecord(own) {
  if (!own.cargoSpill || typeof own.cargoSpill !== 'object') {
    own.cargoSpill = freshCargoSpill();
  }
  return own.cargoSpill;
}

// Finite by construction. `postCombatSilenceUntil: 0` is the sibling convention in this same
// slice, and -Infinity does not survive JSON (it reads back as null), so the gate would silently
// change meaning the moment anything serialized this record. `nextAt: 0` reads as "never spoken":
// the gate is `nextAt > now` and sim time is never negative.
function freshHullRecognition() {
  return { lastAt: 0, nextAt: 0, lastEntityId: null, count: 0 };
}

export function hullRecognitionRecord(own) {
  if (!own.hullRecognition || typeof own.hullRecognition !== 'object' || Array.isArray(own.hullRecognition)) {
    own.hullRecognition = freshHullRecognition();
  }
  const record = own.hullRecognition;
  // Same normalization idiom as the stunt record: a corrupt nextAt wedges the suppression
  // gate forever (nextAt > now never false for Infinity), non-finite lastAt/count mint NaN.
  if (!Number.isFinite(record.lastAt)) record.lastAt = 0;
  if (!Number.isFinite(record.nextAt)) record.nextAt = 0;
  if (!Number.isFinite(record.count)) record.count = 0;
  return record;
}

function freshStuntRecognition() {
  return { lastAt: 0, nextAt: 0, lastEntityId: null, count: 0, pending: [], recentTicks: [], deliveredIds: [], speakers: Object.create(null), safeSince: null };
}

export function stuntRecognitionRecord(own) {
  if (!own.stuntRecognition || typeof own.stuntRecognition !== 'object') {
    own.stuntRecognition = freshStuntRecognition();
  }
  const record = own.stuntRecognition;
  if (!Array.isArray(record.pending)) record.pending = [];
  // Entries always carry a finite expiresTick by construction — a foreign queue can hold
  // null/primitive/shapeless entries that crash the expiry sweep or wedge the head of the
  // queue forever (no expiresTick means they can never expire and never speak).
  if (record.pending.length) record.pending = record.pending.filter((q) => q && typeof q === 'object' && !Array.isArray(q) && Number.isFinite(q.expiresTick));
  if (!Array.isArray(record.recentTicks)) record.recentTicks = [];
  if (record.recentTicks.length) record.recentTicks = record.recentTicks.filter(Number.isFinite);
  if (!Array.isArray(record.deliveredIds)) record.deliveredIds = [];
  // A restored non-finite nextTick wedges the queue permanently (tick < NaN/Infinity gates the
  // advance forever); normalize to 0 — a finite-but-far value is shape-valid corruption.
  if (!Number.isFinite(record.nextTick)) record.nextTick = 0;
  // A restored non-finite safeSince never satisfies the 72-tick settle gate — the queue drains
  // by expiry without ever speaking. null means "not settled" and re-arms on the next tick.
  if (record.safeSince != null && !Number.isFinite(record.safeSince)) record.safeSince = null;
  // speakers keys on record-derived observer identities — a restored plain-proto bag re-opens
  // the '__proto__'/'toString' read seam, so re-home it as null-prototype.
  if (!record.speakers || typeof record.speakers !== 'object' || Object.getPrototypeOf(record.speakers) !== null) {
    record.speakers = Object.assign(Object.create(null), record.speakers);
  }
  return record;
}

export function ensureState(state) {
  if (!state.barkDirector || typeof state.barkDirector !== 'object') state.barkDirector = freshState();
  // entities/ambientBySector key on record-derived ids (entity.id, sectorId) — re-home restored
  // plain-prototype bags so a '__proto__'-class id reads/writes an own key, not the prototype.
  if (!state.barkDirector.entities || typeof state.barkDirector.entities !== 'object') {
    state.barkDirector.entities = Object.create(null);
  } else if (Object.getPrototypeOf(state.barkDirector.entities) !== null) {
    state.barkDirector.entities = Object.assign(Object.create(null), state.barkDirector.entities);
  }
  if (!state.barkDirector.ambientBySector || typeof state.barkDirector.ambientBySector !== 'object') {
    state.barkDirector.ambientBySector = Object.create(null);
  } else if (Object.getPrototypeOf(state.barkDirector.ambientBySector) !== null) {
    state.barkDirector.ambientBySector = Object.assign(Object.create(null), state.barkDirector.ambientBySector);
  }
  if (!Array.isArray(state.barkDirector.suppressed)) state.barkDirector.suppressed = [];
  hullRecognitionRecord(state.barkDirector);
  stuntRecognitionRecord(state.barkDirector);
  cargoSpillRecord(state.barkDirector);
  return state.barkDirector;
}

export const barkContinuation = {
  // The save owner clones this projection. Keep choices and deadlines, never
  // callbacks, diagnostic histories or the worker's membership/census caches.
  serialize() {
    const own = this.state.barkDirector ?? freshState();
    const radio = this.state.barkDirectorRuntime ?? {};
    const quiet = this._barkQuiet;
    const quietSinceTick = quiet && quiet.membership === barkMembership(this.state)
      && quiet.wakeSeq === this._barkWakeSeq ? quiet.armedTick : null;
    const entities = Object.create(null);
    for (const [id, row] of Object.entries(own.entities)) {
      if (!row) continue;
      entities[id] = { voiceSeed: row.voiceSeed ?? id, said: row.said, lastSituation: row.lastSituation,
        lastSpokenAt: Number.isFinite(row.lastSpokenAt) ? row.lastSpokenAt : null };
    }
    return {
      entities, ambientBySector: own.ambientBySector, postCombatSilenceUntil: own.postCombatSilenceUntil,
      recentLines: own.recentLines, hullRecognition: own.hullRecognition,
      stuntRecognition: own.stuntRecognition, cargoSpill: own.cargoSpill,
      voiceLedger: (radio.voiceLedger ?? []).map(({ t, text }) => ({ t, text })),
      speakerSpokeAt: radio.speakerSpokeAt ?? {}, eventSpokeAt: radio.eventSpokeAt ?? {},
      lastAttackTelegraphAt: radio.lastAttackTelegraphAt ?? null,
      voiceBusyUntil: this._voiceBusyUntil, stuntDangerUntil: this._stuntDangerUntil,
      laneHornBarkAt: this._laneHornBarkAt ?? null, laneHornDockAt: [...(this._laneHornDockAt ?? [])],
      stationPaAt: [...(this._stationPaAt ?? [])], adriftConfessionAt: [...(this._adriftConfessionAt ?? [])],
      counterplayAt: this._npcCounterplayAt ?? null, engagement: this._npcCounterplayEngagement ?? 0,
      spokenAt: this._npcCounterplaySpokenAt ?? null, pressing: this._npcCounterplayPressing,
      censusTick: this._npcCounterplayCensusTick, quietSinceTick,
      laneHornGrudges: [...(this._laneHornGrudges ?? [])],
    };
  },

  deserialize(data, remap) {
    const state = this.state;
    const d = data ?? {};
    const mapped = id => remap?.get(String(id));
    const own = state.barkDirector = freshState();
    for (const key of ['ambientBySector', 'recentLines', 'hullRecognition', 'stuntRecognition', 'cargoSpill']) {
      if (d[key] && typeof d[key] === 'object' && !Array.isArray(d[key])) own[key] = d[key];
    }
    own.postCombatSilenceUntil = Number.isFinite(d.postCombatSilenceUntil) ? d.postCombatSilenceUntil : 0;
    ensureState(state);
    // An unbound numeric id could now belong to a different hull.
    for (const [id, row] of Object.entries(d.entities ?? {})) {
      const next = mapped(id);
      if (next != null && row) own.entities[next] = { ...row, entityId: next, history: [] };
    }
    for (const rec of Object.values(own.ambientBySector)) {
      if (rec?.lastEntityId != null) rec.lastEntityId = mapped(rec.lastEntityId) ?? null;
    }
    for (const queued of own.stuntRecognition.pending) {
      const id = mapped(queued.speakerId);
      queued.speakerId = id ?? null;
      if (id != null) queued.speakerLife = observerProfile(state, state.entities.get(id))?.lifeId;
      if (queued.status === 'submitted') queued.status = 'queued';
    }
    const speakerSpokeAt = Object.create(null);
    for (const [key, at] of Object.entries(d.speakerSpokeAt ?? {})) {
      if (!key.startsWith('entity:')) speakerSpokeAt[key] = at;
      else {
        const id = mapped(key.slice(7));
        if (id != null) speakerSpokeAt['entity:' + id] = at;
      }
    }
    state.barkDirectorRuntime = {
      voiceLedger: Array.isArray(d.voiceLedger) ? d.voiceLedger : [],
      speakerSpokeAt, eventSpokeAt: Object.assign(Object.create(null), d.eventSpokeAt),
      lastAttackTelegraphAt: d.lastAttackTelegraphAt ?? null,
    };
    this._voiceBusyUntil = d.voiceBusyUntil ?? 0;
    this._stuntDangerUntil = d.stuntDangerUntil ?? 0;
    this._laneHornBarkAt = d.laneHornBarkAt ?? null;
    this._laneHornDockAt = new Map(d.laneHornDockAt);
    this._stationPaAt = new Map(d.stationPaAt);
    const hullTimes = rows => {
      const times = new Map();
      for (const [id, at] of rows ?? []) {
        const next = mapped(id);
        if (next != null) times.set(next, at);
      }
      return times;
    };
    this._adriftConfessionAt = hullTimes(d.adriftConfessionAt);
    this._laneHornGrudges = hullTimes(d.laneHornGrudges);
    this._npcCounterplayAt = d.counterplayAt ?? null;
    this._npcCounterplayEngagement = d.engagement ?? 0;
    this._npcCounterplaySpokenAt = d.spokenAt ?? null;
    this._npcCounterplayPressing = d.pressing ?? false;
    this._npcCounterplayCensusTick = d.censusTick ?? null;
    this._bodyNearMisses.clear();
    this._barkQuiet = Number.isInteger(d.quietSinceTick) && d.quietSinceTick <= state.tick
      ? { armedTick: d.quietSinceTick, membership: barkMembership(state), wakeSeq: this._barkWakeSeq } : null;
  },
};
