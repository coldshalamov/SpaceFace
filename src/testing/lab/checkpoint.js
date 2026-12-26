// Semantic + deterministic-covered checkpoints (§14).
// KEEP canonicalStateHash (semantic). ADD deterministic-covered alongside.
//
// F10 COVERAGE BOUND (honest contract — do NOT promote to "exact"):
// - deterministic-covered uses round6 quantization and maps non-finite → 0 in the surface builder.
// - Full multi-stream RNG / system-private state is OMITTED (see DETERMINISTIC_OMITTED).
// - Two different IEEE-754 states can therefore share a deterministic-covered hash.
// - The determinism GATE uses deterministic-covered as a *coverage-bounded* identity check,
//   never as bit-exact reproducibility. Evidence must never label this hashKind as "exact".
// - exactWithin.crossRuntime remains false; sameCoverage is the strongest claim allowed.

import { createHash } from 'node:crypto';
import { canonicalStringify } from '../../core/simSnapshot.js';
import { fnv1a } from '../../save/checksum.js';
import {
  CHECKPOINT_COVERAGE_VERSION,
  DETERMINISTIC_COVERED,
  DETERMINISTIC_OMITTED,
  buildDeterministicSurface,
} from './deterministicSurface.js';

export {
  CHECKPOINT_COVERAGE_VERSION,
  DETERMINISTIC_COVERED,
  DETERMINISTIC_OMITTED,
  buildDeterministicSurface,
};

/**
 * Semantic checkpoint via Observatory canonicalStateHash.
 * @param {object} state
 * @param {object} [meta]
 */
export function buildSemanticCheckpoint(state, meta = {}) {
  const hash = canonicalStateHash(state);
  return {
    hashKind: 'semantic',
    hash,
    coverageVersion: 'observatory-canonical-v1',
    covered: ['canonicalStateSnapshot.rootKeys', 'entities.canonical'],
    omitted: ['rng', 'render', 'vfx', 'audio', 'wallTime', 'objectIdentity'],
    exactWithin: {
      sameBuild: true,
      sameRuntimeKind: true,
      sameEngineBinary: false,
      crossRuntime: false,
    },
    tick: state && (state.tick | 0),
    label: meta.label || null,
    scenarioDigest: meta.scenarioDigest || null,
    inputDigest: meta.inputDigest || null,
  };
}

/**
 * Deterministic-covered checkpoint with explicit omissions list.
 * @param {object} state
 * @param {object} [meta]
 */
export function buildDeterministicCoveredCheckpoint(state, meta = {}) {
  const surface = buildDeterministicSurface(state, meta);
  const hash = sha256(canonicalStringify(surface));
  return {
    hashKind: 'deterministic-covered',
    hash,
    coverageVersion: CHECKPOINT_COVERAGE_VERSION,
    covered: [...DETERMINISTIC_COVERED],
    omitted: [...DETERMINISTIC_OMITTED],
    exactWithin: {
      sameBuild: true,
      sameRuntimeKind: true,
      sameEngineBinary: true,
      crossRuntime: false,
    },
    tick: state && (state.tick | 0),
    label: meta.label || null,
    scenarioDigest: meta.scenarioDigest || null,
    inputDigest: meta.inputDigest || null,
    surface, // optional debug; strip at low verbosity
  };
}

/**
 * Build both checkpoint kinds for a state.
 */
export function buildCheckpoints(state, meta = {}) {
  return {
    semantic: buildSemanticCheckpoint(state, meta),
    deterministicCovered: buildDeterministicCoveredCheckpoint(state, meta),
  };
}

export function stripCheckpointDebug(checkpoint) {
  if (!checkpoint) return checkpoint;
  const { surface, ...rest } = checkpoint;
  return rest;
}

/**
 * Hash a deterministic surface the same way Node checkpoints do.
 * @param {object} surface
 */
export function hashDeterministicSurface(surface) {
  return sha256(canonicalStringify(surface));
}

function sha256(text) {
  return createHash('sha256').update(String(text)).digest('hex');
}

// Semantic checkpoints preserve the original Observatory ordering and both depth limits.
const CANONICAL_ROOT_KEYS = Object.freeze([
  'meta', 'mode', 'timeScale', 'tick', 'simTime', 'days', 'playerId', 'player', 'flight', 'fuel',
  'nav', 'world', 'combat', 'economy', 'factions', 'conflicts', 'missions', 'careers', 'scenario',
  'story', 'crafting', 'automation', 'sectorSim', 'interventions', 'interventionMeta', 'drill',
  'claims', 'traffic', 'jump',
]);

const OMIT_CANONICAL_KEYS = new Set([
  'rng', 'mesh', 'view', 'obj', 'prevPos', 'prevRot', 'render', 'audio',
  'observatory', 'observatoryHooks', '_observatory',
]);

export function canonicalStateSnapshot(state) {
  const out = {};
  for (const key of CANONICAL_ROOT_KEYS) {
    if (!state || !Object.prototype.hasOwnProperty.call(state, key)) continue;
    out[key] = canonicalClone(state[key]);
  }
  const entities = Array.isArray(state && state.entityList)
    ? state.entityList.filter(Boolean).map(canonicalEntity).sort(compareEntity)
    : [];
  out.entities = entities;
  return out;
}

export function canonicalStateHash(state) {
  const snapshot = canonicalStateSnapshot(state);
  const encoded = JSON.stringify(cloneValue(snapshot, 0, 12, 4096, new WeakSet(), false));
  let digest = '';
  for (let lane = 0; lane < 8; lane += 1) digest += fnv1a(`observatory:${lane}:${encoded}`);
  return digest;
}

function canonicalEntity(entity) {
  return canonicalClone({
    id: entity && entity.id,
    type: entity && entity.type,
    alive: entity && entity.alive,
    team: entity && entity.team,
    factionId: entity && entity.factionId,
    pos: entity && entity.pos,
    vel: entity && entity.vel,
    rot: entity && entity.rot,
    angVel: entity && entity.angVel,
    radius: entity && entity.radius,
    mass: entity && entity.mass,
    hull: entity && entity.hull,
    hullMax: entity && entity.hullMax,
    shield: entity && entity.shield,
    shieldMax: entity && entity.shieldMax,
    cap: entity && entity.cap,
    capMax: entity && entity.capMax,
    flags: entity && entity.flags,
    data: entity && entity.data,
    physicsBody: entity && entity.physicsBody,
  });
}

function canonicalClone(value) {
  return cloneValue(value, 0, 18, 16384, new WeakSet(), true);
}

function cloneValue(value, depth, maxDepth, maxArray, seen, canonical) {
  if (value == null) return value;
  if (depth > maxDepth) return '[depth]';
  const type = typeof value;
  if (type === 'number') return round6(value);
  if (type === 'string' || type === 'boolean') return value;
  if (type === 'bigint') return String(value);
  if (type === 'undefined' || type === 'function' || type === 'symbol') return undefined;
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.slice(0, maxArray).map((entry) => {
        const next = cloneValue(entry, depth + 1, maxDepth, maxArray, seen, canonical);
        return next === undefined ? null : next;
      });
    }
    if (value instanceof Map) {
      const entries = [...value.entries()].sort((a, b) => codeUnitCompare(String(a[0]), String(b[0])));
      if (entries.every(([key]) => typeof key === 'string')) {
        const object = {};
        for (const [key, entry] of entries.slice(0, maxArray)) {
          if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
          const next = cloneValue(entry, depth + 1, maxDepth, maxArray, seen, canonical);
          if (next !== undefined) object[key] = next;
        }
        return object;
      }
      return entries.slice(0, maxArray).map(([key, entry]) => [
        cloneValue(key, depth + 1, maxDepth, maxArray, seen, canonical),
        cloneValue(entry, depth + 1, maxDepth, maxArray, seen, canonical),
      ]);
    }
    if (value instanceof Set) {
      return [...value].map((entry) => cloneValue(entry, depth + 1, maxDepth, maxArray, seen, canonical))
        .sort((a, b) => codeUnitCompare(stableScalar(a), stableScalar(b)))
        .slice(0, maxArray);
    }
    if (value instanceof Date) return value.toISOString();
    if (value.isObject3D || value.isMesh || value.isMaterial || value.isTexture) return undefined;
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      if (canonical && OMIT_CANONICAL_KEYS.has(key)) continue;
      let next;
      try { next = cloneValue(value[key], depth + 1, maxDepth, maxArray, seen, canonical); }
      catch (_error) { next = '[unreadable]'; }
      if (next !== undefined) out[key] = next;
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

function compareEntity(a, b) {
  const ai = Number.isFinite(a && a.id) ? a.id : Number.MAX_SAFE_INTEGER;
  const bi = Number.isFinite(b && b.id) ? b.id : Number.MAX_SAFE_INTEGER;
  if (ai !== bi) return ai - bi;
  return codeUnitCompare(String(a && a.id || ''), String(b && b.id || ''));
}

function codeUnitCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function stableScalar(value) {
  try { return JSON.stringify(value); } catch (_error) { return String(value); }
}

function round6(value) {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
}
