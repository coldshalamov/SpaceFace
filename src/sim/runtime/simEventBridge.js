// simEventBridge.mjs — stage 2 deep-flat event bridge.
//
// Every sim-emitted event projected onto the wire must be structuredClone-safe.
// The bridge applies a depth-bounded flat projection: cloneable scalars pass
// through (undefined included — structuredClone preserves it), arrays/objects
// flatten recursively to depth EVENT_BRIDGE_DEPTH, and live sim objects
// (entities/rows — a live flag or a pose AND velocity plus a numeric id)
// collapse to { entityRef: <id> } tokens the main-side read model resolves.
// Payloads whose live members don't project cleanly (non-plain objects like the
// cargo singleton's Map-backed store) get explicit per-type adapters; a payload
// that still can't flatten is dropped — classified 'unintentional' only when
// nothing explains the rejection (adapter-fallback is always unintentional:
// the adapter exists and still failed).

import { FRACTURE_PRESENTATION } from '../../data/hullFractureSeams.js';
import { CRYO_LEVEL_ID } from '../../data/cryoLevel.js';
import { FOUNDRY_ARENA_ID } from '../../data/swarmArenaLayout.js';
import { SHIPBREAKING_YARD_EVENT_BRIDGE_ADAPTERS } from '../../features/shipbreakingYard/bridge.js';
import { SWARM_FORTIFY_EVENT_BRIDGE_ADAPTERS } from '../../data/swarmFortifyView.js';

export const EVENT_BRIDGE_DEPTH = 4;

// The worker's cargo listener settles these mutable pickup requests synchronously.
// Projecting at request time loses the accepted amount and reports rejected ore as held.
function needsSettledReceipt(type, payload) {
  return type === 'save:restoreCommitted'
    || (type === 'pickup:collected' && (payload?.kind === 'ore' || payload?.kind === 'cargo'));
}

// These stamps belong to the local forwarding boundary. The command and
// event rings already own transport ordering, independently of bus activity.
export function observeBridgeTraffic(bus, { source, state, incarnation, suppressedTypes, onEcho }, forward) {
  const worker = source === 'worker';
  const unsubscribe = bus.observe(record => {
    const { type, kind } = record;
    if (typeof type !== 'string') return;
    // Historical contacts are paint only. A replay must never become a new intent.
    if (kind === 'presentationOnly' && (!worker || type !== 'physics:impact')) return;
    if (suppressedTypes.get(type) > 0) {
      onEcho?.();
      return;
    }
    forward(record);
  }, {
    source, incarnation, getTick: () => state.tick,
    afterEmit: worker ? needsSettledReceipt : undefined,
  });
  return () => {
    unsubscribe();
    bus.cancelSlicedEmits({ presentation: true });
  };
}

// Presentation-lane types: on the real architecture these drain through main's
// presentationQueue rather than dispatching synchronously at tick receipt.
export const PRESENTATION_LANE_TYPES = new Set([
  'presentation:powerOutcome', 'presentation:cue', 'presentation:cueApplied', 'presentation:cueSuppressed',
  'presentation:vfxCue', 'presentation:audioCue', 'presentation:uiCue',
  'presentation:cameraCue', 'presentation:caption', 'audio:cue', 'alert',
]);

const REJECT = Symbol('sf.bridge.reject');

export function isSimObjectRef(value) {
  return !!(value && typeof value === 'object'
    && Number.isFinite(value.id)
    && ('alive' in value || ('pos' in value && 'vel' in value)));
}

function sameOccupant(row, generation) {
  return !Number.isSafeInteger(generation) || row.occupantGeneration === generation;
}

// A receipt can outlive the occupant of its numeric slot.
export function resolveEventEntityRef(value, entities) {
  if (!value || typeof value !== 'object' || !Number.isFinite(value.entityRef)) return value;
  const row = typeof entities?.get === 'function' ? entities.get(value.entityRef) : null;
  return row && sameOccupant(row, value.occupantGeneration) ? row : value;
}

// Both lanes bind direct fields and array members. Presentation receipts
// can also name the subject at the root, either as a token or by entityId.
// Resolve the latter last so we never walk the entity we just attached.
export function restoreEventReferences(payload, entities, presentation = false) {
  if (!payload || typeof payload !== 'object' || !entities) return payload;
  if (presentation && Number.isFinite(payload.entityRef)) return resolveEventEntityRef(payload, entities);
  for (const key in payload) {
    if (!Object.hasOwn(payload, key)) continue;
    const v = payload[key];
    if (!v || typeof v !== 'object') continue;
    if (Number.isFinite(v.entityRef)) payload[key] = resolveEventEntityRef(v, entities);
    else if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        if (Number.isFinite(v[i]?.entityRef)) v[i] = resolveEventEntityRef(v[i], entities);
      }
    }
  }
  if (presentation && payload.entity === undefined && Number.isFinite(payload.entityId)) {
    const row = entities.get(payload.entityId);
    if (row) {
      const generation = payload.occupantGeneration;
      payload.entity = sameOccupant(row, generation) ? row
        : { entityRef: payload.entityId, occupantGeneration: generation };
    }
  }
  return payload;
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Wave plans cross from the sim lane into the main presentation lane. Keep the
// player-facing objective and the exact hull identities used by the renderer's
// decode runway, without putting the planner's full schedule/ledger on the wire.
const waveText = value => typeof value === 'string' ? value.slice(0, 160) : null;
const waveNumber = value => Number.isFinite(value) ? value : null;
const waveIdFields = Object.freeze(['enemyId', 'factionId', 'trafficRole', 'characterScoreId']);
function wavePoint(value) {
  if (!value || typeof value !== 'object'
    || !Number.isFinite(value.x) || !Number.isFinite(value.z)
    || !Number.isFinite(value.radius) || value.radius < 0) return null;
  return { x: value.x, z: value.z, radius: value.radius };
}
function waveRows(value, cap = 256) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, cap).map((row) => {
    if (!row || typeof row !== 'object') return null;
    const out = {};
    for (const key of waveIdFields) {
      if (typeof row[key] === 'string') out[key] = row[key].slice(0, 160);
    }
    for (const key of ['role', 'gateGroup']) {
      if (typeof row[key] === 'string') out[key] = row[key].slice(0, 80);
    }
    for (const key of ['count', 'atTick', 'packageIndex', 'fromWave']) {
      if (Number.isSafeInteger(row[key])) out[key] = row[key];
    }
    for (const key of ['champion', 'debut', 'wall', 'rideFreight']) {
      if (typeof row[key] === 'boolean') out[key] = row[key];
    }
    // The Foundry reserve warm reads the roster's composition share across the bridge
    // (planFoundryVisualReserve streamWeight); hull identity alone is not enough there.
    if (Number.isFinite(row.weight)) out.weight = row.weight;
    return out;
  }).filter(Boolean);
}

function projectSurvivalWavePlan(raw) {
  if (!raw || typeof raw !== 'object' || !raw.plan || !isPlainObject(raw.plan)) return undefined;
  const plan = raw.plan;
  const objective = plan.objective && typeof plan.objective === 'object' ? {
    kind: waveText(plan.objective.kind),
    population: waveText(plan.objective.population),
    supplementalPopulation: waveText(plan.objective.supplementalPopulation),
  } : null;
  const sourceSwarm = plan.swarm && typeof plan.swarm === 'object' ? plan.swarm : null;
  let swarm = null;
  if (sourceSwarm) {
    const newcomer = sourceSwarm.newcomer && typeof sourceSwarm.newcomer === 'object'
      ? { enemyId: waveText(sourceSwarm.newcomer.enemyId), name: waveText(sourceSwarm.newcomer.name) }
      : null;
    const circuitSource = sourceSwarm.circuit && typeof sourceSwarm.circuit === 'object'
      ? sourceSwarm.circuit : null;
    const circuit = circuitSource ? {
      stage: waveNumber(circuitSource.stage), localRound: waveNumber(circuitSource.localRound),
      kind: waveText(circuitSource.kind), commanderName: waveText(circuitSource.commanderName),
      zone: wavePoint(circuitSource.zone), gate: wavePoint(circuitSource.gate),
    } : null;
    const actSource = sourceSwarm.act && typeof sourceSwarm.act === 'object' ? sourceSwarm.act : null;
    swarm = {
      wave: waveNumber(sourceSwarm.wave),
      concurrent: waveNumber(sourceSwarm.concurrent),
      spawnCap: waveNumber(sourceSwarm.spawnCap),
      killTarget: waveNumber(sourceSwarm.killTarget), boss: sourceSwarm.boss === true,
      bossLabel: waveText(sourceSwarm.bossLabel), bossLine: waveText(sourceSwarm.bossLine),
      bossScoreId: waveText(sourceSwarm.bossScoreId), newcomer,
      pressureLine: waveText(sourceSwarm.pressureLine), wallLine: waveText(sourceSwarm.wallLine),
      act: actSource ? { question: waveText(actSource.question) } : null,
      circuit,
      roster: waveRows(sourceSwarm.roster),
      ...(sourceSwarm.foundryStage ? { foundryStage: waveText(sourceSwarm.foundryStage) } : {}),
      ...(sourceSwarm.late ? { late: waveRows(sourceSwarm.late) } : {}),
    };
  }
  return {
    wave: Number.isSafeInteger(raw.wave) ? raw.wave : null,
    tick: Number.isSafeInteger(raw.tick) ? raw.tick : null,
    plan: {
      ok: plan.ok !== false,
      mode: waveText(plan.mode),
      heaviesOnly: plan.heaviesOnly === true,
      openingLesson: !!plan.openingLesson,
      objective,
      packages: waveRows(plan.packages),
      schedule: waveRows(plan.schedule),
      swarm,
    },
  };
}

// Build a diagnostic path only when a leaf rejects. A normal hit carries
// many nested numbers and never needs a path string for any of them.
export function flattenEventPayload(value, depth = 0, hits = null, path = '') {
  const flat = flattenValue(value, depth, hits);
  if (flat === REJECT && hits) hits.path = (path + (hits.path || '')).replace(/^\./, '') || '(root)';
  return flat;
}

function flattenValue(value, depth, hits) {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'number') return Number.isFinite(value) ? value : 0;
  if (t === 'string' || t === 'boolean' || t === 'bigint') return value;
  if (t !== 'object') {
    if (hits) { hits.typed++; hits.ctor = `typeof:${t}`; }
    return REJECT;
  }
  return flattenObject(value, depth, hits);
}

function flattenObject(value, depth, hits) {
  if (isSimObjectRef(value)) {
    const generation = value.occupantGeneration;
    return Number.isSafeInteger(generation) ? { entityRef: value.id, occupantGeneration: generation } : { entityRef: value.id };
  }
  if (depth >= EVENT_BRIDGE_DEPTH) {
    if (hits) hits.depth++;
    return REJECT;
  }
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i++) {
      const flat = flattenValue(value[i], depth + 1, hits);
      if (flat === REJECT) {
        if (hits) hits.path = `[${i}]${hits.path || ''}`;
        return REJECT;
      }
      out[i] = flat;
    }
    return out;
  }
  if (!isPlainObject(value)) {
    // Renderer and simulation vectors both expose their coordinates as own keys.
    const keys = Object.keys(value);
    if (keys.length >= 2 && keys.length <= 4
        && keys.every(k => (k === 'x' || k === 'y' || k === 'z' || k === 'w') && Number.isFinite(value[k]))) {
      const vector = {};
      for (const k of keys) vector[k] = value[k];
      return vector;
    }
    if (hits) {
      hits.typed++;
      hits.ctor = value.constructor && value.constructor.name || '(anonymous)';
    }
    return REJECT;
  }
  const out = {};
  // The list holds own keys only, so no field has to be asked whether it is the record's own.
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const flat = flattenValue(value[key], depth + 1, hits);
    if (flat === REJECT) {
      if (hits) hits.path = '.' + key + (hits.path || '');
      return REJECT;
    }
    out[key] = flat;
  }
  return out;
}

// Per-type adapters for payloads outside the generic projection's shape.
// Adapters return the complete wire shape; returning
// undefined falls back to the generic deep-flat path.
export const EVENT_BRIDGE_ADAPTERS = {
  ...SHIPBREAKING_YARD_EVENT_BRIDGE_ADAPTERS,
  ...SWARM_FORTIFY_EVENT_BRIDGE_ADAPTERS,
  'hull:fractured': payload => {
    const flat = flattenEventPayload({ ...payload, ...payload?.[FRACTURE_PRESENTATION] });
    return flat === REJECT ? undefined : flat;
  },
  'run:wavePlanned': projectSurvivalWavePlan,
  // Composed-encounter cast announcement carries groups[i].cast[j] (depth 4), which exceeded
  // EVENT_BRIDGE_DEPTH and was dropped at the worker->main bridge. Project its bounded display
  // fields explicitly so the Swarm round card receives every live cast announcement.
  'encounter:castAnnounced': (p) => {
    if (!p || typeof p !== 'object') return undefined;
    const jobs = Array.isArray(p.jobs)
      ? p.jobs.slice(0, 16).filter((j) => typeof j === 'string' && j).map((j) => j.slice(0, 32))
      : [];
    const groups = Array.isArray(p.groups)
      ? p.groups.slice(0, 16).map((g) => {
        if (!g || typeof g !== 'object') return null;
        const cast = Array.isArray(g.cast)
          ? g.cast.slice(0, 24).map((c) => {
            if (!c || typeof c !== 'object') return null;
            return {
              enemyId: typeof c.enemyId === 'string' ? c.enemyId.slice(0, 80) : null,
              count: Number.isSafeInteger(c.count) ? c.count : 0,
            };
          }).filter(Boolean)
          : [];
        return {
          id: typeof g.id === 'string' ? g.id.slice(0, 80) : null,
          atS: Number.isFinite(g.atS) ? g.atS : 0,
          cast,
        };
      }).filter(Boolean)
      : [];
    return {
      wave: Number.isSafeInteger(p.wave) ? p.wave : null,
      recipeId: typeof p.recipeId === 'string' ? p.recipeId.slice(0, 120) : null,
      line: typeof p.line === 'string' ? p.line.slice(0, 200) : '',
      answer: typeof p.answer === 'string' ? p.answer.slice(0, 200) : '',
      jobs,
      groups,
      tick: Number.isSafeInteger(p.tick) ? p.tick : null,
    };
  },
  // Cryo's prop points are authored room geometry.
  // Project the room view as its own bounded subtree so those points survive
  // while the rest of the install receipt keeps the ordinary depth limit.
  'survivalArena:installed': (p) => {
    if (!isPlainObject(p) || !isPlainObject(p.roomSpec)) return undefined;
    const { roomSpec, ...receipt } = p;
    if (p.arenaId === FOUNDRY_ARENA_ID && Array.isArray(receipt.toySpecs)) {
      // Solid entities publish their own Nocturne lights. The install event carries toy geometry and clocks.
      receipt.toySpecs = receipt.toySpecs.map((toy) => {
        if (!isPlainObject(toy) || !('nocturne' in toy)) return toy;
        const { nocturne, ...spec } = toy;
        return spec;
      });
    }
    const flat = flattenEventPayload(receipt);
    const { at, thermal, islandRadius, fieldRadius, props, pylons, relays } = roomSpec;
    const cryo = p.arenaId === CRYO_LEVEL_ID;
    const room = flattenEventPayload({
      at, thermal: cryo ? null : thermal, islandRadius, fieldRadius, props, pylons, relays,
    });
    if (flat === REJECT || room === REJECT) return undefined;
    // The authored Cryo channel directions sit one level deeper than the room's prop poses.
    if (cryo) {
      const thermalMap = flattenEventPayload(thermal);
      if (thermalMap === REJECT) return undefined;
      room.thermal = thermalMap;
    }
    flat.roomSpec = room;
    return flat;
  },
  // The full Cinderglass view is a worker-owned mirrored domain. Its nested
  // contact/actions do not fit the generic event depth; this wakes the panel
  // after that mirror has been applied without shipping the view twice.
  'cinderglassJob:view': (p) => p && typeof p === 'object' && typeof p.token === 'string'
    ? { token: p.token.slice(0, 200), revision: Number.isSafeInteger(p.revision) ? p.revision : 0 }
    : undefined,
  // Chain receipts have a small scalar wire contract; do not project live entities.
  'combat:chainKill': (p) => p && typeof p === 'object' ? {
    firstId: typeof p.firstId === 'string' ? p.firstId.slice(0, 120) : Number.isSafeInteger(p.firstId) ? p.firstId : null,
    secondId: typeof p.secondId === 'string' ? p.secondId.slice(0, 120) : Number.isSafeInteger(p.secondId) ? p.secondId : null,
    cause: typeof p.cause === 'string' ? p.cause.slice(0, 40) : null,
    at: Number.isFinite(p.at) ? p.at : null, windowS: Number.isFinite(p.windowS) ? p.windowS : null,
    pos: Number.isFinite(p.pos?.x) && Number.isFinite(p.pos?.z) ? { x: p.pos.x, z: p.pos.z } : null,
  } : undefined,
  // The full result, including wreck and replay, travels in the authoritative
  // survivalResultsPublic snapshot before this wakeup. Deep wreck scars cannot
  // fit the event bridge's bounded generic projection. The page records the
  // pilot's best Swarm build from ruleset, score and buildName on this wakeup.
  'run:resultsReady': (p) => (p && typeof p === 'object' ? {
    outcome: p.outcome ?? null,
    ruleset: p.ruleset ?? null,
    score: Number.isInteger(p.score) ? p.score : null,
    buildName: typeof p.buildName === 'string' ? p.buildName : null,
    stopReason: p.stopReason ?? null,
    seed: Number.isInteger(p.seed) ? p.seed : null,
    arenaId: p.arenaId ?? null,
    wave: Number.isInteger(p.wave) ? p.wave : null,
    endedAtTick: Number.isInteger(p.endedAt?.tick) ? p.endedAt.tick : null,
  } : undefined),
  // entity:spawned carries the live entity — consumers resolve it via the
  // main-side read model by entityId (the spawn already rode the journal).
  'entity:spawned': (p) => (p && typeof p === 'object'
    ? { id: p.id ?? null, type: p.type ?? null, entityId: (p.entity && p.entity.id) ?? null,
      ...(Number.isSafeInteger(p.entity?.occupantGeneration)
        ? { occupantGeneration: p.entity.occupantGeneration } : {}) }
    : undefined),
  // cargo:changed carries the live cargo singleton (Map-backed; not
  // deep-flattenable). The volume/mass scalars are what listeners read.
  'cargo:changed': (p) => (p && typeof p === 'object'
    ? { usedU: Number.isFinite(p.usedU) ? p.usedU : 0, massT: Number.isFinite(p.massT) ? p.massT : 0 }
    : undefined),
  // save:loaded carries the tensionDirector arc snapshot — deeper than
  // EVENT_BRIDGE_DEPTH. Its only consumer is the tension director inside the
  // sim realm; the wire keeps the receipt fields (slot/flags/skip receipt).
  'save:loaded': (p) => {
    if (!p || typeof p !== 'object') return undefined;
    const economy = p.restoredEconomy;
    const sourceItems = economy?.cargoItems;
    const restoredEconomy = economy && Number.isFinite(economy.credits)
      && sourceItems && typeof sourceItems === 'object' && !Array.isArray(sourceItems)
      ? {
        credits: economy.credits,
        cargoItems: Object.fromEntries(Object.entries(sourceItems)
          .filter(([id, quantity]) => typeof id === 'string' && typeof quantity === 'number' && Number.isFinite(quantity))
          .sort(([a], [b]) => a.localeCompare(b))),
      }
      : null;
    const flat = flattenEventPayload({
      slot: p.slot ?? null,
      visualGatePending: p.visualGatePending === true,
      recovered: p.recovered === true,
      skippedNewer: p.skippedNewer ?? null,
      ...(restoredEconomy ? { restoredEconomy } : {}),
      tensionDirector: null,
    }, 0);
    return flat === REJECT ? undefined : flat;
  },
  // A cue that was not shown carries a full copy of the hit or kill behind it, which no page
  // listener reads. A crowded fight suppresses several a step, so only the receipt crosses.
  'presentation:cueSuppressed': (p) => (p && typeof p === 'object' ? {
    id: p.id ?? null,
    reason: p.reason ?? null,
    sourceEvent: p.sourceEvent ?? null,
    dedupeKey: p.dedupeKey ?? null,
    tick: p.tick ?? null,
  } : undefined),
  // sector:enter carries the whole sector object (stations/services exceed
  // depth). Main-side listeners read sectorId plus name/seed for display;
  // deep sector state still reaches them through the world mirror.
  'sector:enter': (p) => {
    if (!p || typeof p !== 'object') return undefined;
    const s = p.sector;
    const flat = flattenEventPayload({
      sectorId: p.sectorId ?? null,
      sector: s && typeof s === 'object'
        ? { id: s.id ?? null, name: s.name ?? null, seed: s.seed ?? null }
        : null,
      entryPoint: p.entryPoint ?? null,
      firstVisit: p.firstVisit,
      continuous: p.continuous,
      ...(p.gateArrival === true ? { gateArrival: true, enterEpoch: p.enterEpoch } : {}),
      noTeleport: p.noTeleport,
    }, 0);
    return flat === REJECT ? undefined : flat;
  },
};

/**
 * Project one emitted event onto the wire.
 * Returns { flat, lane, dropped, unintentional, reason, hits } — flat is the
 * cloneable payload (or null when dropped). reason is 'adapter' | 'flat' on
 * success and 'unflattenable' | 'adapter-fallback' on a drop. unintentional is
 * true when the payload rejected with no classified cause (or an adapter fell
 * back) — the stage-2 gate requires unintentional === 0 across a run.
 */
export function projectBridgeEvent(type, payload, out = {}) {
  const adapter = EVENT_BRIDGE_ADAPTERS[type];
  const adapted = adapter ? adapter(payload) : undefined;
  const generic = adapted === undefined;
  // The worker lends the last successful result. Its diagnostics are pristine:
  // rejection is the only path that writes them. Public calls get private data.
  const hits = generic ? (!out.dropped && out.hits || { depth: 0, typed: 0, path: null, ctor: null }) : null;
  const flat = generic ? flattenEventPayload(payload, 0, hits) : adapted;
  const dropped = generic && flat === REJECT;
  out.flat = dropped || flat === undefined ? null : flat;
  out.lane = PRESENTATION_LANE_TYPES.has(type) ? 'presentation' : 'sim';
  out.dropped = dropped;
  out.unintentional = dropped && (!!adapter || (hits.depth === 0 && hits.typed === 0));
  out.reason = dropped ? (adapter ? 'adapter-fallback' : 'unflattenable') : generic ? 'flat' : 'adapter';
  out.hits = hits;
  return out;
}
