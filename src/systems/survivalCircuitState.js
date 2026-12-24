// Circuit route, status and record identity. Save readers validate journeys without loading the fight or loadout builder.

import { COMBAT_LAB_ARENAS } from '../data/combatLabSetups.js';
import { isRetiredSwarmRoom } from '../data/swarmLadder.js';

// Used by the run owner, outside the public records API.
export { isPlainObject };

// ---------------------------------------------------------------------------
// SWARM-08 B5 — the finite journey.
// ---------------------------------------------------------------------------

export const CIRCUIT_VERSION = 1;
export const CIRCUIT_STAGE_COUNT = 4;
export const CIRCUIT_ROUNDS_PER_STAGE = 4;
export const CIRCUIT_TOTAL_ROUNDS = CIRCUIT_STAGE_COUNT * CIRCUIT_ROUNDS_PER_STAGE;

/**
 * One event card offered beside a stage's rooms. Picking it asks a two-answer question on the
 * same draft; it is not a fifth destination and it does not remember anything after the run.
 */
export const CIRCUIT_EVENT = Object.freeze({
  id: 'derelict',
  label: 'Derelict signal',
  line: 'A derelict is broadcasting — salvage it or leave it.',
  salvageCost: 30,
});

/**
 * Service stops sit beside the rooms. They are not arenas and they do not field a wave.
 * Repair's cost is the armory weld price. Treasure's price is the legendary it sells.
 */
export const CIRCUIT_SERVICES = Object.freeze([
  Object.freeze({
    id: 'armory',
    label: 'Bench stop',
    line: 'Skip a stage.',
  }),
  Object.freeze({
    id: 'repair',
    label: 'Repair dock',
    line: 'Top the hull for run credits. No wave is fought here.',
    cost: 40,
  }),
  Object.freeze({
    id: 'treasure',
    label: 'Treasure',
    line: 'Buy one seeded room legendary for its purse. No wave is fought here.',
  }),
]);

/**
 * SEED-SW-34 — the mystery box is a stage offer whose stage still fights: picking it commits
 * an ordinary room where the run already stands and puts one sealed card on the service
 * counter. The card's pull is seeded by run seed + stage, like every draft.
 */
export const CIRCUIT_MYSTERY = Object.freeze({
  id: 'mystery_box',
  label: 'Mystery box',
  line: 'A sealed crate. Buy it and take one fitting the hull can mount; refuse and the stage fights anyway.',
  cost: 40,
});

/**
 * The two authored space levels a Circuit stage can travel to. Swarm keeps its three physical
 * rooms (ruling 12-08): the run launches in one of them, and every later stage offers the pair of
 * space levels, so each stage is still a choice of room and no stage hops back into the Foundry
 * hall mid-run. Keyed by the stage being entered — stage one uses the arena the run launched in.
 */
const CIRCUIT_SPACE_DESTINATIONS = Object.freeze([
  Object.freeze({
    arenaId: 'lagrange_crucible',
    nodeId: 'lagrange_crucible',
    label: 'Lagrange Rift',
    line: 'A collapsed core and a burning planet pull the room. Weight your passes.',
  }),
  Object.freeze({
    arenaId: 'cryo_drift',
    nodeId: 'cryo_drift',
    label: 'Cryo Graveyard',
    line: 'Thermal islands in a cold drift. Bowl the loose ice down the channels.',
  }),
]);

export const CIRCUIT_DESTINATIONS = Object.freeze({
  2: CIRCUIT_SPACE_DESTINATIONS,
  3: CIRCUIT_SPACE_DESTINATIONS,
  4: CIRCUIT_SPACE_DESTINATIONS,
});

const destinationById = new Map(CIRCUIT_SPACE_DESTINATIONS.map(dest => [dest.arenaId, dest]));

/** Label for any arena id seen in a route that is not an authored destination (stage one). */
export function circuitArenaLabel(arenaId) {
  if (typeof arenaId !== 'string' || arenaId.length === 0) return 'Arena';
  const dest = destinationById.get(arenaId);
  if (dest) return dest.label;
  return arenaId.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** The authored destination line, or a plain fallback for the launch arena. */
export function circuitArenaLine(arenaId) {
  const dest = destinationById.get(arenaId);
  return dest ? dest.line : null;
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

const CIRCUIT_STATUSES = new Set(['running', 'route', 'finale', 'overtime', 'completed']);
const CIRCUIT_ARENA_IDS = new Set(COMBAT_LAB_ARENAS.map((arena) => arena.id));

/** Bounded rules identity; shared by telemetry validation and idempotent record stamping. */
export function circuitRecordIdentity(raw) {
  if (!isPlainObject(raw) || raw.version !== CIRCUIT_VERSION
    || !CIRCUIT_ARENA_IDS.has(raw.startArenaId)
    || !Array.isArray(raw.route) || raw.route.length < 1 || raw.route.length > CIRCUIT_STAGE_COUNT) return null;
  const route = [];
  for (const [index, entry] of raw.route.entries()) {
    const stage = index + 1;
    if (!isPlainObject(entry) || entry.stage !== stage) return null;
    if (stage === 1) {
      if (entry.arenaId !== raw.startArenaId || entry.nodeId !== raw.startArenaId) return null;
    } else if (entry.nodeKind === 'service') {
      const known = CIRCUIT_SERVICES.some((svc) => svc.id === entry.nodeId && entry.arenaId === entry.nodeId);
      if (!known) return null;
    } else if (entry.nodeId === CIRCUIT_MYSTERY.id) {
      // The box stop keeps an ordinary room's arena; only its node is the crate.
      if (typeof entry.arenaId !== 'string') return null;
    } else if (!CIRCUIT_DESTINATIONS[stage].some(dest =>
      dest.arenaId === entry.arenaId && dest.nodeId === entry.nodeId)
      // A journey filed before the cut may name a retired room; its record keeps its route.
      && !(isRetiredSwarmRoom(entry.arenaId) && entry.nodeId === entry.arenaId)) return null;
    const row = { stage, arenaId: entry.arenaId, nodeId: entry.nodeId };
    if (entry.nodeKind === 'service') row.nodeKind = 'service';
    if (entry.fight === 'elite' || entry.fight === 'challenge' || entry.fight === 'champion') {
      row.fight = entry.fight;
    }
    route.push(row);
  }
  return { version: CIRCUIT_VERSION, startArenaId: raw.startArenaId, route };
}

// A live result must prove a consistent status before its route can be stamped.
export function liveCircuitRecordIdentity(raw) {
  const identity = circuitRecordIdentity(raw);
  if (!identity || !CIRCUIT_STATUSES.has(raw.status)) return null;
  const { route } = identity;
  const clearedStages = raw.clearedStages;
  if (!Number.isInteger(clearedStages) || clearedStages < 0 || clearedStages > CIRCUIT_STAGE_COUNT) return null;
  if (raw.revision != null && (!Number.isSafeInteger(raw.revision) || raw.revision < 1)) return null;
  const status = raw.status;
  if (status === 'running' || status === 'route') {
    if (raw.wonAtWave != null) return null;
    if (status === 'running' && (clearedStages >= CIRCUIT_STAGE_COUNT || route.length !== clearedStages + 1)) return null;
    if (status === 'route' && (clearedStages < 1 || clearedStages >= CIRCUIT_STAGE_COUNT || route.length !== clearedStages)) return null;
  } else if (clearedStages !== CIRCUIT_STAGE_COUNT || route.length !== CIRCUIT_STAGE_COUNT
    || raw.wonAtWave !== CIRCUIT_TOTAL_ROUNDS) return null;
  return identity;
}

export function normalizeCircuitState(raw) {
  const identity = liveCircuitRecordIdentity(raw);
  if (!identity) return null;
  const { status, clearedStages } = raw;
  const card = circuitCardOf(raw, status, clearedStages);
  const service = circuitServiceOf(raw, status, clearedStages);
  return {
    ...identity,
    clearedStages,
    revision: raw.revision ?? 1,
    status,
    wonAtWave: raw.wonAtWave ?? null,
    ...(card ? { card } : {}),
    ...(service ? { service } : {}),
  };
}

/** An open bench is only legal on the route it was offered for. */
function circuitServiceOf(raw, status, clearedStages) {
  if (status !== 'route' || !isPlainObject(raw.service)) return null;
  const stage = clearedStages + 1;
  const known = CIRCUIT_SERVICES.some((svc) => svc.id === raw.service.id);
  if (!known || raw.service.stage !== stage) return null;
  return { id: raw.service.id, stage };
}

/** A derelict card is only legal while the route is still owed. Anything else is stripped. */
function circuitCardOf(raw, status, clearedStages) {
  if (status !== 'route' || !isPlainObject(raw.card)) return null;
  const stage = clearedStages + 1;
  if (raw.card.id !== CIRCUIT_EVENT.id || raw.card.stage !== stage) return null;
  return { id: CIRCUIT_EVENT.id, stage };
}
