// Local, privacy-safe telemetry sink (no network, no consent, no PII). Subscribes to real gameplay
// events on the bus and maintains (1) a bounded ring buffer of recent meaningful events and (2)
// per-SESSION aggregates: trade volume by side/commodity, credits earned/spent (via the SOLE money
// channel `credits:changed`), kills, deaths-by-cause, ore mined by type, missions by type+outcome,
// onboarding-funnel milestone timestamps, verbs used, and a death/lifespan log. Aggregates are persisted to
// the page profile record under a versioned, append-only-per-session entry with a hard cap on stored
// sessions (oldest rotated out). Storage access is wrapped in try/catch so quota / SSR (no profile
// handle) all degrade to in-memory only; no browser localStorage is used.
//
// Design correctness (see design/EVENT_TAXONOMY.md):
//   - "first mine" keys off `mining:yield` (player ore release), NOT `economy:tradeCompleted` — a
//     buy-and-resell of ore would otherwise false-trigger the mining funnel step.
//   - credits earned/spent come ONLY from `credits:changed`; trade settlements, bounties, loot and
//     mission rewards all already flow through it, so we never also add `tradeCompleted.total` etc.
//     into the money buckets (that would double-count). Trade *volume* is a separate aggregate.
//   - kills are filtered to `killerId === playerId` (most `entity:killed` are NPC-vs-NPC).
//   - first-hour onboarding funnel (build_map.md §15.4 / PQ-167): first flight, first swing,
//     first shove, first dock, first heat, plus difficulty-ramp and career progression milestones.
//   - encounter exposure (DUST P1c): per-authored-module presentation counts keyed off the
//     `encounter:telegraph` seam. `encounter:spawned` only fires when a cast spawns, so squadless
//     authored vignettes would read dark; the telegraph fires once for EVERY encounter that goes
//     live. The payload `encounterId` is a per-firing instance id — the module identity is `kind`
//     (the authored shapeId), which is what gets counted.
//
// Entry point: createTelemetry(bus, state, options). No-op-safe singleton (a second call disposes
// the prior instance). Mirrors to window.__SF_TELEMETRY__ for dev.

import {
  buildSessionReportData,
  renderSessionReportMarkdown,
  exportSessionReportJson,
} from '../observability/sessionReport.js';
import {
  pairLeftoverDeathTelegraph,
  leftoverTelegraphKind,
  CONTINUOUS_TELEGRAPH_KINDS,
} from '../ui/threatHalo.js';
import { projectStorySoFar } from './shipLedger.js';
import { compactKillCausality } from '../combat/killCausality.js';
import { pageProfile } from '../save/store/saveFileStore.js';
import STORAGE_KEYS from '../save/storageKeys.json' with { type: 'json' };

const STORAGE_KEY = STORAGE_KEYS.pageKeys.telemetry;
const SCHEMA_VERSION = 1;
const RING_CAP = 2000;        // recent-event ring buffer cap (no unbounded growth)
const TELEGRAPH_LOG_CAP = 256; // recent ai:telegraph cues held for death pairing (PQ-161.01)
const MAX_SESSIONS = 25;      // stored-session cap; oldest rotated out
const MAX_DEATH_LOG = 200;    // per-session death/lifespan log cap
export const EXPOSURE_ID_CAP = 512;  // distinct encounter module ids itemized per session (DUST P1c)
const SAVE_DEBOUNCE_MS = 4000;

// Module-level singleton handle (per the no-op-safe requirement).
let _instance = null;

const hasWindow = typeof window !== 'undefined';

function now() {
  if (hasWindow && window.performance && typeof window.performance.now === 'function') {
    return Math.round(window.performance.now());
  }
  return Date.now();
}

function profileStore() {
  try {
    const store = pageProfile();
    return store && typeof store.getItem === 'function' && typeof store.setItem === 'function'
      ? store : null;
  } catch (_err) {
    return null;
  }
}

function genSessionId() {
  const r = Math.floor(Math.random() * 0xffffffff).toString(36);
  return 's_' + Date.now().toString(36) + '_' + r;
}

function emptyAggregates() {
  return {
    schema: SCHEMA_VERSION,
    sessionId: genSessionId(),
    startedAt: Date.now(),          // wall-clock (for human-readable session listing)
    startedSimMark: now(),          // monotonic mark for duration math
    endedAt: 0,
    durationMs: 0,

    trades: { buy: 0, sell: 0, byCommodity: {} },          // counts + per-commodity {buy,sell,qty}
    credits: { earned: 0, spent: 0, byReason: {} },         // sole source: credits:changed
    kills: { total: 0, byVictimClass: {}, byFaction: {} },  // player kills only
    // `telegraphed` counts deaths a matching ai:telegraph preceded by 0.5-1 s (PQ-161.01).
    deaths: { total: 0, byCause: {}, telegraphed: 0, unannounced: 0 },
    ore: { unitsTotal: 0, byType: {} },                      // mining:yield qty by commodityId
    missions: { accepted: 0, completed: 0, failed: 0, expired: 0, byType: {} },
    progression: { techResearched: 0, factionTierUps: 0, techNodes: [], tierUps: [] },
    navigation: { docks: 0, jumps: 0, sectorsVisited: [] },
    // Encounter exposure (DUST P1c): which authored modules the player crossed, keyed by the
    // encounter:telegraph `kind` (authored shapeId). Bounded: at most EXPOSURE_ID_CAP distinct
    // ids are itemized; presentations of novel ids past the cap fold into `overflow` so the
    // localStorage footprint stays compact. `byTier` carries the category split for the digest.
    exposure: { presentations: 0, distinctCount: 0, byEncounter: {}, byTier: {}, overflow: 0 },
    verbs: {
      thrust: 0, brake: 0, boost: 0, latch: 0, reel: 0,
      release: 0, throw: 0, shove: 0, well: 0, stroke: 0,
      fire: 0, dock: 0, mine: 0, trade: 0, jump: 0,
    },

    // First-occurrence timestamps (monotonic ms since session start). -1 = not yet reached. We use
    // -1 (not 0) so that a step reached on the exact rebase tick — offset 0ms — still reads as reached.
    funnel: {
      // Core first-hour onboarding funnel (build_map.md §15.4 / PQ-167)
      firstFlightAt: -1, firstSwingAt: -1, firstShoveAt: -1, firstDockAt: -1, firstHeatAt: -1,
      // Gameplay milestones
      firstTradeAt: -1, firstMineAt: -1, firstKillAt: -1,
      firstMissionAcceptAt: -1, firstMissionCompleteAt: -1, firstJumpAt: -1, firstTierUpAt: -1,
      // First-hour difficulty-ramp milestones (spec2/03 §4): first time reaching 1000cr cumulative
      // earnings, and first module acquired (equipped or bought). Additive — no existing key changed.
      first1000crAt: -1, firstModuleAt: -1,
    },

    deathLog: [],   // [{ atMs, simTime, cause, killerId, killerType, killerFaction, killerName, pos:{x,z}, lifespanMs }]

    // GATE-STRANGER-LOG: firsts and counts a stranger playtest is read from. Times are ms
    // from the first game:new; -1 = never. launches is filled at serialize time.
    stranger: {
      firstShotAt: -1, firstRopeAt: -1, firstSwingKillAt: -1, haulThreeAt: -1, haulMax: 0,
      tools: { rope: -1, telekinesis: -1, shove: -1, pull: -1, bomb: -1, pin: -1, plow: -1 },
      longestDry: { ms: 0, round: null },
      refusals: { telekinesis: 0, bomb: 0, pin: 0, beam: 0, countermeasure: 0 },
      failedLaunches: [],
      quit: null,
      launches: [],
    },
  };
}

export function createTelemetry(bus, state, options) {
  // No-op-safe singleton: dispose any prior instance before constructing a new one.
  if (_instance && typeof _instance.dispose === 'function') {
    try { _instance.dispose(); } catch (_err) { /* ignore */ }
    _instance = null;
  }
  if (!bus || typeof bus.on !== 'function') {
    throw new Error('[telemetry] createTelemetry(bus, state): a bus with .on() is required');
  }

  const store = profileStore();
  const unsubs = [];
  const ring = [];               // bounded ring buffer of recent meaningful events
  let ringSeq = 0;
  let session = emptyAggregates();
  let lastSpawnMark = now();     // lifespan anchor (game start / respawn)
  let saveTimer = null;
  let disposed = false;

  // Recent ai:telegraph cues, held only long enough to pair the next player death (PQ-161.01).
  // This is the live done-when instrument: the death site records whether a matching announcement
  // led it by 0.5-1 s over the real cause taxonomy. Bounded like the ring — no unbounded growth.
  const telegraphLog = [];

  // ----------------------------------------------------------------------------------------------
  // ring buffer (cap RING_CAP, drop-oldest)
  // ----------------------------------------------------------------------------------------------
  function pushRing(type, data) {
    ring.push({ seq: ringSeq++, atMs: now() - session.startedSimMark, simTime: simNow(), type, data });
    if (ring.length > RING_CAP) ring.splice(0, ring.length - RING_CAP);
  }

  function simNow() {
    return (state && typeof state.simTime === 'number') ? state.simTime : 0;
  }

  function markFunnel(key) {
    if (session.funnel && session.funnel[key] < 0) {
      session.funnel[key] = Math.max(0, now() - session.startedSimMark);
    }
  }

  // GATE-STRANGER-LOG clocks: ms from the first game:new on this page.
  let strangerAnchor = null;
  let dryWindow = null; // { round, lastKillAt } between wavePlanned and waveCleared/death
  const lastRefusalAt = new Map();
  function strangerNow() {
    return strangerAnchor == null ? 0 : Math.max(0, now() - strangerAnchor);
  }
  function markStranger(key) {
    const s = session.stranger;
    if (s && s[key] < 0) s[key] = strangerNow();
  }
  function markTool(name) {
    const t = session.stranger && session.stranger.tools;
    if (t && t[name] < 0) t[name] = strangerNow();
  }
  function countRefusal(tool, p) {
    const owner = p && (p.ownerId != null ? p.ownerId : p.minerId != null ? p.minerId : p.shipId);
    if (owner != null && state && state.playerId != null && owner !== state.playerId) return;
    const t = strangerNow();
    const last = lastRefusalAt.get(tool);
    if (last != null && t - last < 1000) return;
    lastRefusalAt.set(tool, t);
    session.stranger.refusals[tool] += 1;
    scheduleSave();
  }



  // ----------------------------------------------------------------------------------------------
  // persistence — debounced; flush also bound to page lifecycle below
  // ----------------------------------------------------------------------------------------------
  function scheduleSave() {
    if (!store || disposed) return;
    if (saveTimer !== null) return;            // already pending
    if (hasWindow && typeof window.setTimeout === 'function') {
      saveTimer = window.setTimeout(() => { saveTimer = null; persist(); }, SAVE_DEBOUNCE_MS);
    } else {
      persist();
    }
  }

  function readAllSessions() {
    if (!store) return [];
    try {
      const raw = store.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.schema !== SCHEMA_VERSION || !Array.isArray(parsed.sessions)) return [];
      return parsed.sessions;
    } catch (_err) {
      return [];   // corrupt / unreadable → treat as empty, never throw
    }
  }

  function persist() {
    if (!store || disposed) return;
    session.endedAt = Date.now();
    session.durationMs = Math.max(0, now() - session.startedSimMark);
    try {
      const sessions = readAllSessions().filter((s) => s && s.sessionId !== session.sessionId);
      sessions.push(serializeSession());
      // rotate oldest beyond the cap
      while (sessions.length > MAX_SESSIONS) sessions.shift();
      store.setItem(STORAGE_KEY, JSON.stringify({ schema: SCHEMA_VERSION, sessions }));
    } catch (_err) {
      // quota / private-mode / serialization — drop this write, keep running in memory
    }
  }

  // Strip transient monotonic marks from the persisted copy (keep storage stable + small).
  function serializeSession() {
    const s = session;
    const dur = Math.max(0, now() - s.startedSimMark);
    const end = dur > 0 ? Date.now() : s.endedAt;
    return {
      schema: SCHEMA_VERSION, sessionId: s.sessionId,
      startedAt: s.startedAt, endedAt: s.endedAt || end, durationMs: s.durationMs || dur,
      trades: s.trades, credits: s.credits, kills: s.kills, deaths: s.deaths,
      ore: s.ore, missions: s.missions, progression: s.progression,
      navigation: s.navigation, verbs: s.verbs || {}, funnel: s.funnel,
      exposure: s.exposure,
      deathLog: s.deathLog,
      stranger: {
        ...(s.stranger || {}),
        launches: (state && state.hitchRecorder && typeof state.hitchRecorder.launches === 'function')
          ? state.hitchRecorder.launches() : (s.stranger && s.stranger.launches) || [],
      },
    };
  }

  // ----------------------------------------------------------------------------------------------
  // small aggregate helpers
  // ----------------------------------------------------------------------------------------------
  function bump(obj, key, by) {
    if (key == null) key = 'unknown';
    obj[key] = (obj[key] || 0) + (by == null ? 1 : by);
  }
  function pushUnique(arr, val) {
    if (val != null && arr.indexOf(val) === -1) arr.push(val);
  }

  // ----------------------------------------------------------------------------------------------
  // death-cause derivation — `player:death` only carries {pos, killerId}; there is NO native cause
  // field. The killer entity outlives the victim, so we read it from state at handler time.
  // ----------------------------------------------------------------------------------------------
  // Named hulls write data.name (lane contacts, scripted ships, ace bosses) and often
  // data.callsign on the same body. The owned player hull writes data.shipName. makeEntity
  // also copies a top-level spec name when a spawn sets one.
  function killerHullName(killer) {
    const data = killer && killer.data && typeof killer.data === 'object' ? killer.data : null;
    const raw = (killer && killer.name)
      || (data && data.name)
      || (data && data.callsign)
      || (data && data.shipName)
      || '';
    if (typeof raw !== 'string') return null;
    const name = raw.trim();
    return name || null;
  }

  function deriveDeathCause(killerId) {
    if (killerId == null) return { cause: 'environmental', type: null, faction: null, name: null };
    if (state && state.playerId != null && killerId === state.playerId) {
      return { cause: 'self', type: 'ship', faction: null, name: null };
    }
    const killer = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(killerId) : null;
    if (!killer) return { cause: 'unknown', type: null, faction: null, name: null };
    const data = killer.data || {};
    const klass = data.shipClass || killer.type || 'unknown';
    const cause = killer.type === 'ship' ? ('ship:' + (data.shipClass || 'generic'))
      : killer.type === 'asteroid' ? 'collision:asteroid'
      : killer.type === 'station' ? 'collision:station'
      : killer.type || 'unknown';
    return { cause, type: klass, faction: killer.factionId || null, name: killerHullName(killer) };
  }

  // ----------------------------------------------------------------------------------------------
  // telegraph instrument (PQ-161.01 done-when). `ai:telegraph` is the only live announcement
  // channel. We keep the recent cues so the death site can ask "was there a matching warning
  // 0.5-1 s earlier?" over the live cause taxonomy instead of a hand-picked fixture.
  // ----------------------------------------------------------------------------------------------
  function telegraphTickOf(payload) {
    if (Number.isInteger(payload.tick)) return payload.tick;
    return Number.isInteger(state && state.tick) ? state.tick : 0;
  }

  /**
   * Continuous hazards (mines / snares) stay lit until they trigger, so their cue is not a
   * one-tick pulse. When the payload does not declare a duration, read it off the live hazard
   * entity so the death site can tell "still lit in the final second" from a stale placement.
   */
  function hazardDurationTicksFor(payload, kind) {
    const declared = Number(payload.durationTicks);
    if (Number.isFinite(declared) && declared > 0) return Math.floor(declared);
    if (!CONTINUOUS_TELEGRAPH_KINDS.has(kind)) return undefined;
    const mineId = payload.mineId != null ? payload.mineId : null;
    const entity = mineId != null && state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(mineId) : null;
    const data = entity && entity.data;
    if (data && Number.isFinite(data.placedAt) && Number.isFinite(data.armedAt)) {
      const ticks = Math.round((data.armedAt - data.placedAt) * 60);
      if (ticks > 0) return ticks;
    }
    return undefined;
  }

  function recordTelegraph(payload) {
    if (!payload) return;
    const kind = leftoverTelegraphKind(payload);
    if (!kind) return;
    const tick = telegraphTickOf(payload);
    if (tick < 0) return;
    const durationTicks = hazardDurationTicksFor(payload, kind);
    const record = {
      kind,
      tick,
      entityId: payload.entityId != null ? payload.entityId : null,
      mineId: payload.mineId != null ? payload.mineId : null,
      actorId: payload.actorId != null ? payload.actorId : null,
      sourceId: payload.sourceId != null ? payload.sourceId : null,
      ownerId: payload.ownerId != null ? payload.ownerId : null,
    };
    if (durationTicks != null) record.durationTicks = durationTicks;
    telegraphLog.push(record);
    if (telegraphLog.length > TELEGRAPH_LOG_CAP) {
      telegraphLog.splice(0, telegraphLog.length - TELEGRAPH_LOG_CAP);
    }
  }

  function telegraphMatchForDeath(payload) {
    if (telegraphLog.length === 0) return null;
    return pairLeftoverDeathTelegraph({
      tick: Number.isInteger(payload.tick) ? payload.tick
        : (Number.isInteger(state && state.tick) ? state.tick : 0),
      killerId: payload.killerId != null ? payload.killerId : payload.attackerId,
      mineId: payload.mineId != null ? payload.mineId
        : (payload.origin && payload.origin.kind === 'mine' ? payload.origin.id : null),
      origin: payload.origin,
    }, telegraphLog);
  }

  // ----------------------------------------------------------------------------------------------
  // subscriptions — every name below is verified against an emit site in src/ (see EVENT_TAXONOMY).
  // ----------------------------------------------------------------------------------------------
  function sub(event, fn) { unsubs.push(bus.on(event, fn)); }

  sub('ai:telegraph', recordTelegraph);

  // game lifecycle — reset the lifespan anchor so death lifespans are measured from spawn. We also
  // re-base the funnel/ring time origin (`startedSimMark`) to actual play start, so "time to first
  // dock/trade/..." excludes time spent in the main menu before a run began (the sink may be
  // constructed at boot, well before game:started).
  function rebaseToPlayStart() { session.startedSimMark = now(); lastSpawnMark = now(); }
  sub('game:started', rebaseToPlayStart);
  sub('save:loaded', rebaseToPlayStart);
  sub('game:new', () => { if (strangerAnchor == null) strangerAnchor = now(); });
  sub('player:respawn', () => { lastSpawnMark = now(); });

  // FLIGHT & PROPULSION VERBS (PQ-167)
  let lastThrustActive = false;
  let lastBrakeActive = false;
  let lastBoostActive = false;

  sub('ship:thrust', (p) => {
    p = p || {};
    if (state && state.playerId != null && p.shipId != null && p.shipId !== state.playerId) return;
    markFunnel('firstFlightAt');
    const thrustActive = (p.throttle > 0.05 || Math.abs(p.strafe || 0) > 0.05);
    const brakeActive = (p.reverse > 0.05);
    const boostActive = !!p.boost;

    let changed = false;
    if (thrustActive && !lastThrustActive) {
      bump(session.verbs, 'thrust');
      changed = true;
    }
    if (brakeActive && !lastBrakeActive) {
      bump(session.verbs, 'brake');
      changed = true;
    }
    if (boostActive && !lastBoostActive) {
      bump(session.verbs, 'boost');
      changed = true;
    }

    lastThrustActive = thrustActive;
    lastBrakeActive = brakeActive;
    lastBoostActive = boostActive;

    if (changed) scheduleSave();
  });
  sub('ship:boostStart', (p) => {
    p = p || {};
    if (state && state.playerId != null && p.shipId != null && p.shipId !== state.playerId) return;
    markFunnel('firstFlightAt');
    bump(session.verbs, 'boost');
    lastBoostActive = true;
    scheduleSave();
  });
  sub('ship:dash', (p) => {
    p = p || {};
    if (state && state.playerId != null && p.shipId != null && p.shipId !== state.playerId) return;
    markFunnel('firstFlightAt');
    bump(session.verbs, 'stroke');
    scheduleSave();
  });
  sub('flight:modeChanged', () => {
    markFunnel('firstFlightAt');
  });

  // TETHER & SWING VERBS (PQ-167)
  sub('tether:latched', () => {
    markFunnel('firstSwingAt');
    bump(session.verbs, 'latch');
    scheduleSave();
  });
  sub('tether:attached', (p) => {
    markFunnel('firstSwingAt');
    bump(session.verbs, 'latch');
    if (p && state && state.playerId != null && p.actorId === state.playerId) markTool('rope');
    scheduleSave();
  });
  sub('tether:reel', () => {
    bump(session.verbs, 'reel');
    scheduleSave();
  });
  sub('tether:released', () => {
    markFunnel('firstSwingAt');
    bump(session.verbs, 'release');
    scheduleSave();
  });
  sub('tether:releaseRated', () => {
    // Only mark funnel milestone; verb bump is owned by tether:released/broke/cut to avoid double-counting
    markFunnel('firstSwingAt');
  });
  sub('tether:cut', () => {
    markFunnel('firstSwingAt');
    bump(session.verbs, 'release');
    scheduleSave();
  });
  sub('tether:broke', () => {
    markFunnel('firstSwingAt');
    bump(session.verbs, 'release');
    scheduleSave();
  });
  sub('massline:selfSling', () => {
    markFunnel('firstSwingAt');
    bump(session.verbs, 'throw');
    scheduleSave();
  });

  // SHOVE & IMPULSE VERBS (PQ-167)
  sub('combat:shove', () => {
    markFunnel('firstShoveAt');
    bump(session.verbs, 'shove');
    scheduleSave();
  });
  sub('tether:whipImpact', () => {
    markFunnel('firstShoveAt');
    bump(session.verbs, 'shove');
    scheduleSave();
  });
  sub('fields:deployed', (p) => {
    p = p || {};
    // Production emits sourceId = the field emitter's entity id, stamped ownerId = the deployer —
    // never the player id itself. Resolve ownership through the emitter the same way onboarding
    // does, or every real player deploy reads as foreign and the funnel goes silent.
    if (p.npc === true) return;
    const source = p.sourceId != null && state && state.entities && state.entities.get
      ? state.entities.get(p.sourceId) : null;
    const isPlayer = p.isPlayer
      || p.sourceId === (state && state.playerId)
      || (source && source.ownerId === (state && state.playerId))
      || (!p.planted && p.sourceId == null);
    if (!isPlayer) return;
    if (p.kind === 'repulsor') {
      markFunnel('firstShoveAt');
      markTool('shove');
      bump(session.verbs, 'shove');
      scheduleSave();
    } else if (p.kind === 'well') {
      markTool('pull');
      bump(session.verbs, 'well');
      scheduleSave();
    }
  });
  sub('field:repulsor', () => {
    markFunnel('firstShoveAt');
    bump(session.verbs, 'shove');
    scheduleSave();
  });
  sub('field:well', () => {
    bump(session.verbs, 'well');
    scheduleSave();
  });
  sub('weapons:mineDetonated', () => {
    markFunnel('firstShoveAt');
    bump(session.verbs, 'shove');
    scheduleSave();
  });

  // HEAT & LAW ESCALATION (PQ-167)
  sub('heat:changed', (p) => {
    if (!p) return;
    const val = Number.isFinite(p.value) ? p.value : 0;
    const lvl = p.level;
    if (val > 0 || (lvl && lvl !== 'clean' && lvl !== 'low')) {
      markFunnel('firstHeatAt');
      scheduleSave();
    }
  });

  // GENERIC PLAYER VERB ACTIVATION (PQ-167 / PQ-173)
  sub('verb:used', (p) => {
    if (!p) return;
    const verb = p.verb || p.name;
    if (verb) {
      bump(session.verbs, verb);
      if (verb === 'thrust' || verb === 'boost' || verb === 'brake') markFunnel('firstFlightAt');
      if (verb === 'latch' || verb === 'release' || verb === 'swing' || verb === 'throw') markFunnel('firstSwingAt');
      if (verb === 'shove') markFunnel('firstShoveAt');
      scheduleSave();
    }
  });
  sub('player:verb', (p) => {
    if (!p) return;
    const verb = p.verb || p.name;
    if (verb) {
      bump(session.verbs, verb);
      if (verb === 'thrust' || verb === 'boost' || verb === 'brake') markFunnel('firstFlightAt');
      if (verb === 'latch' || verb === 'release' || verb === 'swing' || verb === 'throw') markFunnel('firstSwingAt');
      if (verb === 'shove') markFunnel('firstShoveAt');
      scheduleSave();
    }
  });

  // ECONOMY — trade volume (NOT money). economy.js:504
  sub('economy:tradeCompleted', (p) => {
    if (!p) return;
    const side = p.side === 'sell' ? 'sell' : 'buy';
    session.trades[side] += 1;
    const c = session.trades.byCommodity[p.commodityId] ||
      (session.trades.byCommodity[p.commodityId] = { buy: 0, sell: 0, qty: 0 });
    c[side] += 1;
    c.qty += Math.abs(p.qty || 0);
    markFunnel('firstTradeAt');
    bump(session.verbs, 'trade');
    pushRing('economy:tradeCompleted', { side, commodityId: p.commodityId, qty: p.qty, total: p.total });
    scheduleSave();
  });

  // CREDITS — the SOLE money channel. economy.js:548 / 559
  sub('credits:changed', (p) => {
    if (!p) return;
    const delta = p.delta || 0;
    if (delta > 0) session.credits.earned += delta;
    else if (delta < 0) session.credits.spent += -delta;
    const r = session.credits.byReason[p.reason || 'unknown'] ||
      (session.credits.byReason[p.reason || 'unknown'] = { earned: 0, spent: 0 });
    if (delta > 0) r.earned += delta; else if (delta < 0) r.spent += -delta;
    // First-hour ramp (spec2/03 §4): first time cumulative earnings cross 1000cr.
    if (session.funnel.first1000crAt < 0 && session.credits.earned >= 1000) markFunnel('first1000crAt');
    // not ring-buffered: high-frequency and fully captured by aggregates
    scheduleSave();
  });

  // First-hour ramp (spec2/03 §4): first module acquired (equipped or bought). ships.js emits these.
  sub('module:equipped', () => markFunnel('firstModuleAt'));
  sub('ui:buyModule', () => markFunnel('firstModuleAt'));

  // COMBAT — player kills only. combat.js:156
  sub('entity:killed', (p) => {
    if (!p) return;
    if (state && state.playerId != null && p.killerId !== state.playerId) return; // NPC-vs-NPC: ignore
    if (compactKillCausality(p, state && state.playerId).throwKind != null) markStranger('firstSwingKillAt');
    if (dryWindow) {
      const at = simNow();
      if (dryWindow.lastKillAt != null) {
        const gapMs = Math.round((at - dryWindow.lastKillAt) * 1000);
        if (gapMs > session.stranger.longestDry.ms) {
          session.stranger.longestDry = { ms: gapMs, round: dryWindow.round };
        }
      }
      dryWindow.lastKillAt = at;
    }
    session.kills.total += 1;
    bump(session.kills.byVictimClass, p.victimClass || p.type);
    bump(session.kills.byFaction, p.factionId);
    markFunnel('firstKillAt');
    pushRing('entity:killed', { victimClass: p.victimClass || p.type, factionId: p.factionId, bountyCr: p.bountyCr });
    scheduleSave();
  });

  // COMBAT FIRE & SHOVE WEAPONS (weapons.js:659)
  sub('combat:fire', (p) => {
    p = p || {};
    if (state && state.playerId != null && p.ownerId != null && p.ownerId !== state.playerId) return;
    markStranger('firstShotAt');
    bump(session.verbs, 'fire');
    const wId = String(p.weaponId || '');
    if (wId.includes('concussion') || wId.includes('vector_mine') || wId.includes('lance') || p.shove) {
      markFunnel('firstShoveAt');
      bump(session.verbs, 'shove');
    }
    scheduleSave();
  });

  // PLAYER DEATH — deaths-by-cause + death/lifespan log. combat.js:194
  // The telegraph pairing happens HERE, at the death site, against the recent ai:telegraph cues.
  sub('player:death', (p) => {
    p = p || {};
    dryWindow = null;
    const c = deriveDeathCause(p.killerId);
    const telegraph = telegraphMatchForDeath(p);
    session.deaths.total += 1;
    bump(session.deaths.byCause, c.cause);
    if (telegraph) session.deaths.telegraphed += 1;
    else session.deaths.unannounced += 1;
    const atMs = now() - session.startedSimMark;
    const entry = {
      atMs, simTime: simNow(), cause: c.cause, round: state && state.run ? (state.run.wave ?? null) : null,
      killerId: p.killerId == null ? null : p.killerId,
      killerType: c.type, killerFaction: c.faction, killerName: c.name,
      telegraphed: !!telegraph,
      telegraphKind: telegraph ? telegraph.kind : null,
      telegraphLeadTicks: telegraph ? telegraph.leadTicks : null,
      pos: p.pos ? { x: p.pos.x, z: p.pos.z } : null,
      lifespanMs: now() - lastSpawnMark,
    };
    session.deathLog.push(entry);
    if (session.deathLog.length > MAX_DEATH_LOG) session.deathLog.splice(0, session.deathLog.length - MAX_DEATH_LOG);
    pushRing('player:death', entry);
    persist();   // deaths are rare + important — flush immediately, don't debounce
  });

  // GATE-STRANGER-LOG firsts, refusals, dry stretches and quits.
  sub('telekinesis:cast', (p) => { if (p && p.thrown > 0) markTool('telekinesis'); });
  sub('bombs:dropped', (p) => {
    if (p && state && state.playerId != null && p.ownerId === state.playerId) markTool('bomb');
  });
  sub('massSeed:stakeCast', (p) => {
    if (p && state && state.playerId != null && p.ownerId === state.playerId) markTool('pin');
  });
  sub('fields:plowCaptured', () => markTool('plow'));
  sub('haul:grew', (p) => {
    const count = p && Number.isInteger(p.count) ? p.count : 0;
    if (count > session.stranger.haulMax) session.stranger.haulMax = count;
    if (count >= 3) markStranger('haulThreeAt');
  });
  sub('run:wavePlanned', (p) => {
    dryWindow = { round: p && p.wave != null ? p.wave : (state && state.run ? (state.run.wave ?? null) : null), lastKillAt: null };
  });
  sub('run:waveCleared', () => { dryWindow = null; });
  sub('telekinesis:refused', (p) => {
    if (p && p.reason === 'orbit_mass_cap') return;
    countRefusal('telekinesis', p);
  });
  sub('bombs:denied', (p) => countRefusal('bomb', p));
  sub('massSeed:deployDenied', (p) => countRefusal('pin', p));
  sub('beam:denied', (p) => countRefusal('beam', p));
  sub('countermeasure:denied', (p) => countRefusal('countermeasure', p));
  sub('game:startFailed', (p) => {
    session.stranger.failedLaunches.push({ atMs: strangerNow(), stage: (p && p.stage) || null });
    if (session.stranger.failedLaunches.length > 50) session.stranger.failedLaunches.splice(0, session.stranger.failedLaunches.length - 50);
    scheduleSave();
  });
  const markQuit = () => {
    session.stranger.quit = {
      atMs: strangerNow(),
      round: state && state.run ? (state.run.wave ?? null) : null,
    };
    scheduleSave();
  };
  sub('game:exitToMenu', markQuit);
  sub('game:sessionNoteSaved', markQuit);

  // MINING — player ore release (qty-bearing). mining.js:213 / 335. Drones emit mining:tick (no qty)
  // and are intentionally excluded from "ore mined".
  sub('mining:yield', (p) => {
    if (!p) return;
    const qty = p.qty || 0;
    session.ore.unitsTotal += qty;
    bump(session.ore.byType, p.commodityId, qty);
    markFunnel('firstMineAt');   // correct funnel anchor — NOT economy:tradeCompleted
    bump(session.verbs, 'mine');
    pushRing('mining:yield', { commodityId: p.commodityId, qty });
    scheduleSave();
  });

  // MISSIONS — by type + outcome. missions.js:413 / 662 / 679 / 696
  sub('mission:accepted', (p) => {
    p = p || {};
    session.missions.accepted += 1;
    bumpMissionType(p.type, 'accepted');
    markFunnel('firstMissionAcceptAt');
    pushRing('mission:accepted', { missionId: p.missionId, type: p.type });
    scheduleSave();
  });
  sub('mission:completed', (p) => {
    p = p || {};
    session.missions.completed += 1;
    bumpMissionType(p.type, 'completed');
    markFunnel('firstMissionCompleteAt');
    pushRing('mission:completed', { missionId: p.missionId, type: p.type, factionId: p.factionId });
    scheduleSave();
  });
  sub('mission:failed', (p) => {
    p = p || {};
    session.missions.failed += 1;
    bumpMissionType(p.type, 'failed'); // type may be absent on failed payload — folds to 'unknown'
    pushRing('mission:failed', { missionId: p.missionId, reason: p.reason });
    scheduleSave();
  });
  sub('mission:expired', (p) => {
    p = p || {};
    session.missions.expired += 1;
    bumpMissionType(p.type, 'expired');
    pushRing('mission:expired', { missionId: p.missionId, reason: p.reason });
    scheduleSave();
  });

  function bumpMissionType(type, outcome) {
    const key = type || 'unknown';
    const t = session.missions.byType[key] ||
      (session.missions.byType[key] = { accepted: 0, completed: 0, failed: 0, expired: 0 });
    t[outcome] += 1;
  }

  // PROGRESSION — tech unlocks (ships.js:431) + faction rep tier-ups (factions.js:232, tierChanged).
  // NOTE: there is no overarching player-progression-tier event (see EVENT_TAXONOMY gaps).
  sub('tech:researched', (p) => {
    p = p || {};
    session.progression.techResearched += 1;
    pushUnique(session.progression.techNodes, p.nodeId);
    markFunnel('firstTierUpAt');
    pushRing('tech:researched', { nodeId: p.nodeId });
    scheduleSave();
  });
  sub('faction:repChanged', (p) => {
    if (!p || !p.tierChanged) return;   // only the rep *tier* crossing is a milestone
    session.progression.factionTierUps += 1;
    session.progression.tierUps.push({ atMs: now() - session.startedSimMark, factionId: p.factionId, newTier: p.newTier });
    markFunnel('firstTierUpAt');
    pushRing('faction:repChanged', { factionId: p.factionId, newTier: p.newTier });
    scheduleSave();
  });

  // NAVIGATION — dock + jump milestones. input.js:29 (dock:docked) / world.js:500 (jump:arrive)
  sub('dock:docked', (p) => {
    p = p || {};
    session.navigation.docks += 1;
    markFunnel('firstDockAt');
    bump(session.verbs, 'dock');
    pushRing('dock:docked', { stationId: p.stationId });
    scheduleSave();
  });
  sub('jump:arrive', (p) => {
    p = p || {};
    session.navigation.jumps += 1;
    pushUnique(session.navigation.sectorsVisited, p.sectorId);
    markFunnel('firstJumpAt');
    bump(session.verbs, 'jump');
    pushRing('jump:arrive', { sectorId: p.sectorId, interdicted: p.interdicted, ambushCount: p.ambushCount });
    scheduleSave();
  });

  // Session rhythm timeline (PQ-149.00). Live-only ring print: simTime, phase, dwellS.
  sub('rhythm:phase', (p) => {
    p = p || {};
    const simTime = Number.isFinite(p.simTime) ? p.simTime : simNow();
    const phase = typeof p.phase === 'string' ? p.phase : 'unknown';
    const dwellS = Number.isFinite(p.dwellS) ? p.dwellS : 0;
    pushRing('rhythm:phase', { simTime, phase, dwellS });
  });

  // Escalation seeds (PQ-149.01). Cause-cited future beats: delay, place, never on the player.
  sub('escalation:seeded', (p) => {
    p = p || {};
    pushRing('escalation:seeded', {
      simTime: Number.isFinite(p.seededAt) ? p.seededAt : simNow(),
      cause: p.cause, beat: p.beat, causeId: p.causeId, delayS: p.delayS,
      place: p.place ? { x: p.place.x, z: p.place.z, zoneId: p.place.zoneId } : null,
    });
  });
  sub('escalation:arrived', (p) => {
    p = p || {};
    pushRing('escalation:arrived', {
      simTime: Number.isFinite(p.arrivedAt) ? p.arrivedAt : simNow(),
      cause: p.cause, beat: p.beat, causeId: p.causeId,
      place: p.place ? { x: p.place.x, z: p.place.z, zoneId: p.place.zoneId } : null,
    });
  });

  // ENCOUNTER EXPOSURE (DUST P1c) — per-authored-module presentation counters. The hook is
  // `encounter:telegraph` (encounterDirector._fire): it fires exactly once per encounter that
  // goes live, unconditionally, and the player-facing presentation cascade (audio cue, authored
  // motion rigs, entry bark) hangs off it — exposure = the player could see this module. Read-only
  // counters; no state writes, no new events, existing names/semantics untouched.
  sub('encounter:telegraph', (p) => {
    if (!p) return;
    const ex = session.exposure;
    ex.presentations += 1;
    bump(ex.byTier, p.tier || 'unknown');
    const id = (typeof p.kind === 'string' && p.kind)
      || (typeof p.shape === 'string' && p.shape)
      || 'unknown';
    if (ex.byEncounter[id] != null) {
      ex.byEncounter[id] += 1;
    } else if (ex.distinctCount < EXPOSURE_ID_CAP) {
      ex.byEncounter[id] = 1;
      ex.distinctCount += 1;
    } else {
      ex.overflow += 1;   // novel id beyond the itemization cap — counted, not itemized
    }
    scheduleSave();
  });

  // PQ-155.02 — session sink stories. Economy writes the debit; this ring only prints it.
  sub('economy:sinkCharged', (p) => {
    if (!p || !p.kind || !p.cause) return;
    pushRing('economy:sinkCharged', {
      kind: p.kind,
      cause: p.cause,
      amount: p.amount,
      reason: p.reason,
      simTime: Number.isFinite(p.at) ? p.at : simNow(),
    });
    scheduleSave();
  });

  // ----------------------------------------------------------------------------------------------
  // page-lifecycle flush — there is NO session-end gameplay event (see EVENT_TAXONOMY gaps), so we
  // lean on the browser to flush a final snapshot. These are browser listeners, not file edits.
  // ----------------------------------------------------------------------------------------------
  let onVisibility = null;
  let onPageHide = null;
  if (hasWindow && typeof window.addEventListener === 'function') {
    onVisibility = () => { if (document && document.visibilityState === 'hidden') persist(); };
    onPageHide = () => persist();
    try {
      window.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('beforeunload', onPageHide);
    } catch (_err) { /* ignore */ }
  }

  // ----------------------------------------------------------------------------------------------
  // query API
  // ----------------------------------------------------------------------------------------------
  function getSessionStats() {
    return JSON.parse(JSON.stringify(serializeSession()));
  }

  function getCareerStats() {
    // career = persisted sessions + the live (not-yet-persisted) one, merged.
    const persisted = readAllSessions().filter((s) => s && s.sessionId !== session.sessionId);
    const all = persisted.concat([serializeSession()]);
    const career = {
      sessions: all.length,
      trades: { buy: 0, sell: 0 },
      credits: { earned: 0, spent: 0 },
      kills: 0, deaths: 0,
      ore: { unitsTotal: 0, byType: {} },
      missions: { accepted: 0, completed: 0, failed: 0, expired: 0 },
      progression: { techResearched: 0, factionTierUps: 0 },
      navigation: { docks: 0, jumps: 0 },
      verbs: {},
      totalPlaytimeMs: 0,
    };
    for (const s of all) {
      if (!s) continue;
      career.trades.buy += (s.trades && s.trades.buy) || 0;
      career.trades.sell += (s.trades && s.trades.sell) || 0;
      career.credits.earned += (s.credits && s.credits.earned) || 0;
      career.credits.spent += (s.credits && s.credits.spent) || 0;
      career.kills += (s.kills && s.kills.total) || 0;
      career.deaths += (s.deaths && s.deaths.total) || 0;
      career.ore.unitsTotal += (s.ore && s.ore.unitsTotal) || 0;
      if (s.ore && s.ore.byType) for (const k in s.ore.byType) bump(career.ore.byType, k, s.ore.byType[k]);
      if (s.missions) {
        career.missions.accepted += s.missions.accepted || 0;
        career.missions.completed += s.missions.completed || 0;
        career.missions.failed += s.missions.failed || 0;
        career.missions.expired += s.missions.expired || 0;
      }
      if (s.progression) {
        career.progression.techResearched += s.progression.techResearched || 0;
        career.progression.factionTierUps += s.progression.factionTierUps || 0;
      }
      if (s.navigation) {
        career.navigation.docks += s.navigation.docks || 0;
        career.navigation.jumps += s.navigation.jumps || 0;
      }
      if (s.verbs) {
        for (const v in s.verbs) bump(career.verbs, v, s.verbs[v]);
      }
      career.totalPlaytimeMs += s.durationMs || 0;
    }
    return career;
  }

  // Onboarding funnel: ordered steps with reached-flag + first-reach offset (ms since session start).
  function getFunnel() {
    const f = session.funnel;
    const steps = [
      ['firstFlight', f.firstFlightAt],
      ['firstSwing', f.firstSwingAt],
      ['firstShove', f.firstShoveAt],
      ['firstDock', f.firstDockAt],
      ['firstHeat', f.firstHeatAt],
      ['firstTrade', f.firstTradeAt],
      ['firstMine', f.firstMineAt],
      ['firstKill', f.firstKillAt],
      ['firstMissionAccept', f.firstMissionAcceptAt],
      ['firstMissionComplete', f.firstMissionCompleteAt],
      ['firstJump', f.firstJumpAt],
      ['firstTierUp', f.firstTierUpAt],
      // First-hour ramp milestones (spec2/03 §4).
      ['first1000cr', f.first1000crAt],
      ['firstModule', f.firstModuleAt],
    ];
    return steps.map(([key, at]) => ({ step: key, reached: at >= 0, atMs: at >= 0 ? at : null }));
  }

  // Death heatmap: world positions + cause for a spatial overlay. CAREER-WIDE (persisted sessions +
  // the live one) — grouped with getCareerStats(), a heatmap is conventionally cumulative. Pass
  // `sessionOnly === true` for just the current session.
  function getDeathHeatmap(sessionOnly) {
    const logs = sessionOnly
      ? session.deathLog
      : readAllSessions()
          .filter((s) => s && s.sessionId !== session.sessionId)
          .reduce((acc, s) => acc.concat(s.deathLog || []), [])
          .concat(session.deathLog);
    return logs
      .filter((d) => d && d.pos)
      .map((d) => ({ x: d.pos.x, z: d.pos.z, cause: d.cause, lifespanMs: d.lifespanMs, simTime: d.simTime }));
  }

  function getRecentEvents(limit) {
    const n = limit && limit > 0 ? Math.min(limit, ring.length) : ring.length;
    return ring.slice(ring.length - n);
  }

  function getStorySoFar() {
    return renderStorySoFarFromRing(ring);
  }

  // Explicitly record a player verb activation (PQ-167 / PQ-173).
  function recordVerb(verb, amount = 1) {
    if (!verb) return;
    bump(session.verbs, verb, amount);
    if (verb === 'thrust' || verb === 'boost' || verb === 'brake') markFunnel('firstFlightAt');
    if (verb === 'latch' || verb === 'release' || verb === 'swing' || verb === 'throw') markFunnel('firstSwingAt');
    if (verb === 'shove') markFunnel('firstShoveAt');
    scheduleSave();
  }

  function findSession(sessionId) {
    if (!sessionId || sessionId === session.sessionId) return serializeSession();
    const stored = readAllSessions();
    return stored.find((s) => s && s.sessionId === sessionId) || null;
  }

  // Session report generator (PQ-167 Leaf .00). Returns Markdown and JSON reports for any session.
  function getSessionReport(sessionId) {
    const s = findSession(sessionId);
    if (!s) return null;
    return {
      data: buildSessionReportData(s),
      markdown: renderSessionReportMarkdown(s),
      json: exportSessionReportJson(s),
    };
  }

  function exportSessionReport(sessionId) {
    const s = findSession(sessionId);
    if (!s) return null;
    return exportSessionReportJson(s);
  }

  // PQ-161.01 done-when readout: how many recorded player deaths a matching ai:telegraph led by
  // 0.5-1 s. Death-cause telemetry is the instrument; this is the number it prints.
  function getTelegraphCoverage() {
    const total = session.deaths.total;
    const preceded = session.deaths.telegraphed;
    return {
      preceded,
      unannounced: session.deaths.unannounced,
      total,
      percent: total === 0 ? 0 : Math.round((preceded / total) * 1000) / 10,
    };
  }

  // Reset: clear the LIVE session aggregates + ring (does NOT wipe persisted history; pass true to also
  // clear the stored sessions). A fresh session id is minted so the next persist() appends cleanly.
  function reset(clearStored) {
    session = emptyAggregates();
    ring.length = 0;
    telegraphLog.length = 0;
    ringSeq = 0;
    lastSpawnMark = now();
    lastThrustActive = false;
    lastBrakeActive = false;
    lastBoostActive = false;
    if (clearStored && store) {
      try { store.removeItem(STORAGE_KEY); } catch (_err) { /* ignore */ }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (saveTimer !== null && hasWindow && typeof window.clearTimeout === 'function') {
      window.clearTimeout(saveTimer); saveTimer = null;
    }
    persist();   // final flush
    for (const u of unsubs) { try { u(); } catch (_err) { /* ignore */ } }
    unsubs.length = 0;
    if (hasWindow && typeof window.removeEventListener === 'function') {
      try {
        if (onVisibility) window.removeEventListener('visibilitychange', onVisibility);
        if (onPageHide) { window.removeEventListener('pagehide', onPageHide); window.removeEventListener('beforeunload', onPageHide); }
      } catch (_err) { /* ignore */ }
    }
    if (hasWindow && window.__SF_TELEMETRY__ === api) {
      try { delete window.__SF_TELEMETRY__; } catch (_err) { window.__SF_TELEMETRY__ = undefined; }
    }
    if (_instance === api) _instance = null;
  }

  const api = {
    name: 'telemetry',
    getSessionStats, getCareerStats, getFunnel, getDeathHeatmap,
    getRecentEvents, getStorySoFar, reset, dispose,
    getTelegraphCoverage,
    recordVerb, getSessionReport, exportSessionReport,
    getAllSessions: () => readAllSessions().filter((s) => s && s.sessionId !== session.sessionId).concat([serializeSession()]),
    // live handles for dev inspection
    get sessionId() { return session.sessionId; },
  };

  _instance = api;
  if (hasWindow) {
    try { window.__SF_TELEMETRY__ = api; } catch (_err) { /* ignore */ }
  }
  return api;
}

const STORY_SO_FAR_ORDINARY = new Set(['work', 'travel', 'quiet']);

/**
 * Blind story-so-far from the live rhythm / escalation ring. Same { doing, then, so, prose }
 * shape as the ledger projection. Does not read the sim.
 */
export function renderStorySoFarFromRing(events) {
  let phase = '';
  let ordinary = '';
  const escalations = [];
  const rows = Array.isArray(events) ? events : [];
  for (const event of rows) {
    if (!event || typeof event !== 'object') continue;
    const data = event.data && typeof event.data === 'object' ? event.data : {};
    if (event.type === 'rhythm:phase' && typeof data.phase === 'string') {
      phase = data.phase;
      if (STORY_SO_FAR_ORDINARY.has(data.phase)) ordinary = data.phase;
      continue;
    }
    if (event.type === 'economy:sinkCharged') {
      if (!data.cause || !data.kind) continue;
      const sinkAt = Number.isFinite(data.simTime) ? data.simTime : 0;
      escalations.push({
        cause: data.cause, beat: data.kind, at: sinkAt, arrivedAt: sinkAt, seededAt: sinkAt,
      });
      continue;
    }
    if (event.type !== 'escalation:seeded' && event.type !== 'escalation:arrived') continue;
    if (!data.cause || !data.beat) continue;
    const at = Number.isFinite(data.simTime) ? data.simTime : 0;
    escalations.push({ cause: data.cause, beat: data.beat, at, arrivedAt: at, seededAt: at });
  }
  return projectStorySoFar({ phase: ordinary || phase, escalations });
}

export default createTelemetry;
