// Semantic kill causality shared by campaign combat and consequence readers.
//
// `entity:killed.presentation` owns a richer immutable presentation receipt: vectors, impact
// telemetry, and hit geometry. That receipt is deliberately transient. This module extracts only
// the compact facts simulation systems may retain or serialize without smuggling render-shaped
// data into GameState.

import { IMPULSE_PROVENANCE_MAX_AGE_TICKS } from './impulseKernel.js';

export const KillCause = Object.freeze({
  GENERIC: 'generic',
  KINETIC: 'kinetic',
  EXPLOSIVE: 'explosive',
  TERRAIN_COLLISION: 'terrain_collision',
  SHIP_COLLISION: 'ship_collision',
  BODY_COLLISION: 'body_collision',
});

// A hull contact the pilot's own body made. A throw is a different body carrying their cause.
const DIRECT_IMPACT_TAGS = new Set(['direct_contact', 'ram_plate', 'tow_flail']);
const INDIRECT_IMPACT_TAGS = new Set(['massline_throw', 'massline', 'rope_throw', 'massline_whip']);

/**
 * "You threw what hit them": the impulse tags a body carries when the Massline set it flying.
 * The law card's indirect class reads this set; physical owners that answer a thrown body
 * (the mine fence's strike fuze) read the same set instead of keeping a copy.
 */
export function isThrownMassTag(tag) {
  return typeof tag === 'string' && INDIRECT_IMPACT_TAGS.has(tag);
}

// A shot can set off the same warhead. Only a Dart redirected by the
// pilot's field or throw earns the return, on its actual lethal packet.
export function returnedDartBlast(payload) {
  const origin = payload?.provenance;
  return origin?.kind === 'impulse_charge' && origin.chargeId === 'detonator_dart'
    && (origin.rootVerb === 'power_field' || origin.rootVerb === 'tether_throw');
}

// The pilot's own ball broke this ship: still on his Rope, or after F let it go. The collision that
// kills it says so on its origin, because the body is a rock and every other fact reads as a wall.
export const HAUL_BALL_TAG = 'haul_ball';
export const HAUL_THROW_TAG = 'haul_throw';

/** Which of the two broke the ship an `entity:killed` payload names, or null for any other end. */
export function haulKillTag(payload) {
  const tag = payload?.provenance?.tag;
  return tag === HAUL_BALL_TAG || tag === HAUL_THROW_TAG ? tag : null;
}

const CANONICAL_CAUSES = new Set(Object.values(KillCause));

// The surfaces the collision-consequence receipt admits (src/systems/collisionConsequences.js
// collisionPresentationSurface): a station is not a rock, and the durable record must say which.
export const KillSurface = Object.freeze({
  TERRAIN: 'terrain',
  CRAFT: 'craft',
  STRUCTURE: 'structure',
});

const CANONICAL_SURFACES = new Set(Object.values(KillSurface));

const FAMILY_BY_KILL_CAUSE = Object.freeze({
  [KillCause.GENERIC]: 'direct',
  [KillCause.KINETIC]: 'direct',
  [KillCause.EXPLOSIVE]: 'explosive',
  [KillCause.TERRAIN_COLLISION]: 'terrain',
  [KillCause.SHIP_COLLISION]: 'collision',
  [KillCause.BODY_COLLISION]: 'collision',
});

export function isCanonicalKillCause(value) {
  return typeof value === 'string' && CANONICAL_CAUSES.has(value);
}

export function isCanonicalKillSurface(value) {
  return typeof value === 'string' && CANONICAL_SURFACES.has(value);
}

export function normalizeKillCause(value) {
  return isCanonicalKillCause(value) ? value : KillCause.GENERIC;
}

export function killCauseFromPayload(payload) {
  const presentation = payload && payload.presentation;
  const candidates = [
    presentation && presentation.cause,
    payload && payload.cause,
  ];
  for (const candidate of candidates) {
    if (isCanonicalKillCause(candidate)) return candidate;
  }
  return KillCause.GENERIC;
}

const COMPACT_CAUSALITY_CACHE = new WeakMap();

export function compactKillCausality(payload, playerId = null) {
  const cacheable = payload && typeof payload === 'object';
  if (cacheable) {
    const cached = COMPACT_CAUSALITY_CACHE.get(payload);
    if (cached && cached.playerId === playerId && cached.presentation === payload.presentation
      && cached.cause === payload.cause && cached.killerId === payload.killerId
      && cached.tick === payload.tick && cached.id === payload.id) {
      return cached.result;
    }
  }
  const presentation = payload && payload.presentation;
  const cause = killCauseFromPayload(payload);
  const playerCaused = presentation && typeof presentation.playerCaused === 'boolean'
    ? presentation.playerCaused
    : playerId != null && !!payload && payload.killerId === playerId;
  // Prefer the receipt's own surface (terrain | craft | structure); derive from the cause only
  // when the emitter did not say. Deriving always would record a station kill as a rock kill.
  const receiptSurface = presentation && presentation.surface;
  const surface = isCanonicalKillSurface(receiptSurface)
    ? receiptSurface
    : cause === KillCause.TERRAIN_COLLISION
      ? KillSurface.TERRAIN
      : cause === KillCause.SHIP_COLLISION ? KillSurface.CRAFT : null;

  // The verified throw kind, read once here so recap/feed readers never re-derive
  // it from cause strings (FX-R-RECAP-VERBS): the compact record carries the verdict
  // only — no impactLink copy rides every destruction record. Readers that need the
  // link itself call impactLinkFromPresentation on the live receipt. Null when the
  // kill carried no verified link — an unknown cause is omitted, never inferred.
  const result = Object.freeze({
    version: 1,
    cause,
    playerCaused,
    surface,
    throwKind: playerThrowKind(payload, playerId),
  });
  if (cacheable) {
    COMPACT_CAUSALITY_CACHE.set(payload, {
      playerId,
      presentation,
      cause: payload.cause,
      killerId: payload.killerId,
      tick: payload.tick,
      id: payload.id,
      result,
    });
  }
  return result;
}

export function killCauseFamily(cause) {
  return FAMILY_BY_KILL_CAUSE[normalizeKillCause(cause)];
}

function finiteTick(value) {
  return Number.isFinite(value) ? value : null;
}

function impactIsCurrent(facts, tick, window) {
  const impactTick = finiteTick(tick);
  const appliedTick = finiteTick(facts.appliedTick);
  const holdUntilTick = finiteTick(facts.holdUntilTick);
  const windowTicks = finiteTick(window) ?? IMPULSE_PROVENANCE_MAX_AGE_TICKS;
  const age = impactTick != null && appliedTick != null ? impactTick - appliedTick : 0;
  const held = holdUntilTick != null && impactTick != null && impactTick <= holdUntilTick;
  return age >= 0 && (held || age <= windowTicks);
}

/**
 * Why a collision is or is not the pilot's. The same facts always return the same class.
 * A held throw stays indirect for the whole flight; a lapsed window with no hold is stale.
 * Direct is the pilot's own hull. Anything whose actor is not the pilot is accidental.
 */
export function classifyImpactResponsibility(facts = {}) {
  const playerId = facts.playerId ?? null;
  const actorId = facts.actorId ?? null;
  const tag = typeof facts.tag === 'string' ? facts.tag : '';
  if (playerId == null || actorId !== playerId) {
    return Object.freeze({
      class: 'accidental',
      responsible: false,
      line: 'Not your cause. You are not responsible.',
    });
  }
  if (!impactIsCurrent(facts, facts.impactTick, facts.windowTicks)) {
    return Object.freeze({
      class: 'stale',
      responsible: false,
      line: 'That cause is stale. You are not responsible for this collision.',
    });
  }
  if (DIRECT_IMPACT_TAGS.has(tag)) {
    return Object.freeze({
      class: 'direct',
      responsible: true,
      line: 'Your hull hit them. This collision is yours.',
    });
  }
  if (tag === 'chain_impact') {
    return Object.freeze({
      class: 'indirect',
      responsible: true,
      line: 'You knocked that hull into them. This collision is yours.',
    });
  }
  if (INDIRECT_IMPACT_TAGS.has(tag)) {
    return Object.freeze({
      class: 'indirect',
      responsible: true,
      line: 'You threw what hit them. The collision is still yours.',
    });
  }
  // A fresh cause the pilot owns, but not their own hull: a blast, a shove, a body they set moving.
  return Object.freeze({
    class: 'indirect',
    responsible: true,
    line: 'Your cause is still on what hit them. The collision is yours.',
  });
}

/** The compact cause the law card classifies. Null when the kill carried no collision link. */
export function impactLinkFromPresentation(presentation, { impactTick = null, playerId = null } = {}) {
  const raw = presentation && presentation.impactLink;
  if (!raw || typeof raw !== 'object') return null;
  return Object.freeze({
    actorId: raw.actorId ?? null,
    tag: typeof raw.tag === 'string' ? raw.tag : '',
    appliedTick: finiteTick(raw.appliedTick),
    holdUntilTick: finiteTick(raw.holdUntilTick),
    impactTick: finiteTick(impactTick),
    playerId,
  });
}

// Name the tool in feedback without changing damage, credit or the saved cause.
// The same thrown body may end in a hull impact or a terrain impact.
export function playerThrowKind(payload, playerId) {
  if (!payload || playerId == null || payload.id === playerId) return null;
  if (payload.killerId != null && payload.killerId !== playerId) return null;
  if (payload.cause === 'massline_whip' && payload.killerId === playerId) return 'rope';
  const p = payload.presentation;
  const cause = p?.cause ?? payload.cause;
  if (cause !== KillCause.TERRAIN_COLLISION && cause !== KillCause.SHIP_COLLISION
    && cause !== KillCause.BODY_COLLISION) return null;
  const link = p?.impactLink;
  if (link?.actorId !== playerId) return null;
  // line_throw is a release kick. It does not broaden the tags used by the mine fuze.
  const kind = link.tag === 'telekinesis' ? 'telekinesis'
    : isThrownMassTag(link.tag) || link.tag === 'line_throw' ? 'rope' : null;
  return kind && impactIsCurrent(link, payload.tick) ? kind : null;
}

// Transient death-to-physical-wreck join. State-scoped ownership avoids save/entity mutations; the
// pending map is bounded and only an immediate aftermath bind can carry a witness forward.
const chainWitnessStores = new WeakMap();
const CHAIN_WITNESS_CAP = 32;
export const CHAIN_WITNESS_WINDOW_S = 6;
function witnessStore(state) {
  let store = chainWitnessStores.get(state);
  if (!store) { store = { pending: new Map(), bodies: new Map() }; chainWitnessStores.set(state, store); }
  return store;
}
export function clearChainWreckWitnesses(state) { if (state) chainWitnessStores.delete(state); }
export function rememberChainDeath(state, markerId, payload, victim) {
  if (!state || !markerId || payload?.type !== 'ship' || payload.killerId !== state.playerId
    || !victim || victim.id !== payload.id || !Number.isSafeInteger(victim.occupantGeneration)
    || !Number.isFinite(state.simTime)) return null;
  const witness = Object.freeze({ firstId: victim.id, firstGeneration: victim.occupantGeneration, deathTime: state.simTime });
  const pending = witnessStore(state).pending;
  pending.set(markerId, witness);
  while (pending.size > CHAIN_WITNESS_CAP) pending.delete(pending.keys().next().value);
  return witness;
}
export function bindChainWreck(state, markerId, wreck) {
  if (!state || !markerId || !wreck || wreck.type !== 'wreck' || wreck.alive === false
    || !Number.isSafeInteger(wreck.occupantGeneration)) return null;
  const store = witnessStore(state), death = store.pending.get(markerId);
  // The kill-wreck mint may drain on the deferred spawn lane a step (or a burst queue) after the
  // kill emit, so the bind accepts any death still inside the witness window rather than demanding
  // the same simTime the synchronous mint used to see. A future or expired death still refuses.
  if (!death || !Number.isFinite(state.simTime)) return null;
  const age = state.simTime - death.deathTime;
  if (age < 0 || age > CHAIN_WITNESS_WINDOW_S) return null;
  const witness = Object.freeze({ ...death, wreckId: wreck.id, wreckGeneration: wreck.occupantGeneration });
  for (const [body, old] of store.bodies) {
    if (body.alive === false || state.entities?.get?.(body.id) !== body
      || body.occupantGeneration !== old.wreckGeneration
      || state.simTime - old.deathTime > CHAIN_WITNESS_WINDOW_S) store.bodies.delete(body);
  }
  store.bodies.set(wreck, witness);
  while (store.bodies.size > CHAIN_WITNESS_CAP) store.bodies.delete(store.bodies.keys().next().value);
  store.pending.delete(markerId);
  return witness;
}
export function currentChainWreckWitness(state, wreck) {
  const bodies = state && chainWitnessStores.get(state)?.bodies;
  const witness = wreck && bodies?.get(wreck);
  if (!witness) return null;
  if (wreck.alive === false || state.entities?.get?.(wreck.id) !== wreck
    || wreck.id !== witness.wreckId || wreck.occupantGeneration !== witness.wreckGeneration
    || !Number.isFinite(state.simTime) || state.simTime - witness.deathTime > CHAIN_WITNESS_WINDOW_S
    || state.simTime < witness.deathTime) { bodies.delete(wreck); return null; }
  return state.simTime > witness.deathTime ? witness : null;
}
