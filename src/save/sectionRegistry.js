// Adventure entropy is a versioned section. Only these bindings can write through
// to the simulation. Never interpret a key from an imported save as a property path.
import { hash32, mulberry32FromContinuation } from '../core/rng.js';

const SCHEMA = 'spaceface.entropyContinuation.v2';
const uint = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const continuation = value => uint(value?.seed0) && uint(value.state) && uint(value.draws);
const system = (save, name) => save.registry?.get?.(name);
const seedOf = state => (state.meta?.seed >>> 0) || 1;

// A seed advanced in place (drawSeeded) and a private Mulberry closure
// have different continuation formats. In particular sectorSim owns BOTH.
function seed(name, owner, key = 'rngSeed') {
  return {
    name, validate: uint,
    capture: save => owner(save.state)?.[key] ?? null,
    restore(save, value) {
      const target = owner(save.state, true);
      if (target) target[key] = value;
    },
  };
}

function stream(name, owner, key) {
  return {
    name, validate: continuation,
    capture(save) {
      const rng = owner(save)?.[key];
      if (rng == null) return null;
      return rng.getState?.();
    },
    restore(save, value) {
      const target = owner(save);
      if (target) target[key] = mulberry32FromContinuation(value);
    },
  };
}

const bindings = [
  {
    name: 'core', validate: continuation,
    capture({ state }) {
      if (state.rng?.getState) return state.rng.getState();
      if (state.rng) return undefined;
      return initial(seedOf(state), state.meta?.rngDraws);
    },
    restore({ state }, value) {
      state.rng = mulberry32FromContinuation(value);
      if (state.meta) state.meta.rngDraws = value.draws;
    },
  },
  {
    name: 'weapons',
    validate: value => value?.stream === 'weapons' && uint(value.seed0) && uint(value.draws),
    capture({ state }) {
      const row = state.weaponsEntropy;
      return row ? { seed0: row.seed0, draws: row.draws, stream: 'weapons' } : null;
    },
    restore(save, value) {
      save.state.weaponsEntropy = { seed0: value.seed0, draws: value.draws, stream: 'weapons' };
      system(save, 'weapons')?.restoreEntropyFromState?.();
    },
  },
  seed('trafficRngSeed', s => s.traffic),
  seed('automation.meta.rngSeed', s => s.automation?.meta),
  seed('claims.meta.rngSeed', (s, create) => {
    if (create && s.claims) s.claims.meta ??= {};
    return s.claims?.meta;
  }),
  seed('sectorSim.meta.rngSeed', s => s.sectorSim?.meta),
  seed('interventionMeta.rngSeed', (s, create) => {
    if (create) s.interventionMeta ??= {};
    return s.interventionMeta;
  }),
  seed('economy.rngSeed', s => s.economy),
  seed('story.rngSeed', s => s.story),
  seed('sites.meta.rngSeed', s => s.sites?.meta),
  stream('sectorSim.rng', save => system(save, 'sectorSim'), 'rng'),
  stream('terrainAnchors._rng', save => system(save, 'terrainAnchors'), '_rng'),
  stream('world.rng', save => save.state.world, 'rng'),
];

for (const row of bindings) Object.freeze(row);
Object.freeze(bindings);
// Immutable dispatch metadata for the static streams, built once here (the
// owner of the binding table). Per-run session streams layer on top of this
// in streamsFor/registerSessionStream and are never written into it, so a
// save or load reads the shared rows/names instead of rescanning `bindings`
// or copying the schema map per run. SCHEMA_STREAM_NAMES is handed out by
// migration as `covered`; nothing may mutate it (captureEntropy pushes to
// its own fresh arrays, never to this one).
const SCHEMA_STREAM_NAMES = Object.freeze(bindings.map(row => row.name));
const schemaStreams = new Map(bindings.map(row => [row.name, row]));
const sessionStreams = new WeakMap();
const sessionId = name => typeof name === 'string' && /^[a-zA-Z_][\w.-]*$/.test(name)
  && !['schema', 'covered', 'uncovered', '__proto__', 'constructor', 'prototype'].includes(name);

// Owners with closure-private state register on the run, never on a global
// singleton. Capture returns a detached continuation or null while inactive.
export function registerSessionStream(state, binding) {
  const { name, capture, validate, restore } = binding;
  if (!name || typeof name !== 'string' || [capture, validate, restore].some(fn => typeof fn !== 'function')) {
    throw new TypeError('A session stream needs a name, capture, validate and restore');
  }
  if (streamsFor(state).has(name) || !sessionId(name)) {
    throw new Error('Duplicate or reserved session stream ' + name);
  }
  const streams = ownStreamsFor(state);
  const row = { name, capture, validate: value => continuation(value) && validate(value), restore };
  streams.set(name, row);
  return () => streams.get(name) === row && streams.delete(name);
}

// Runs with no session streams read the shared schema map directly; the
// per-run copy is materialized only when a session stream registers on that
// state (copy-on-write), so hosts never see another host's receivers and a
// state that registers nothing retains nothing here.
function streamsFor(state) {
  if (state === null || (typeof state !== 'object' && typeof state !== 'function')) return ownStreamsFor(state);
  return sessionStreams.get(state) ?? schemaStreams;
}

function ownStreamsFor(state) {
  let streams = sessionStreams.get(state);
  if (!streams) {
    streams = new Map(schemaStreams);
    sessionStreams.set(state, streams);
  }
  return streams;
}

export function captureEntropy(save) {
  const entropy = { schema: SCHEMA, covered: [], uncovered: [] };
  for (const row of streamsFor(save.state).values()) {
    const value = row.capture(save);
    const missing = value === null && (
      (row.name === 'weapons' && system(save, 'weapons')) ||
      (row.name === 'terrainAnchors._rng' && system(save, 'terrainAnchors')) ||
      (row.name === 'sectorSim.rng' && system(save, 'sectorSim'))
    );
    if (missing || (value !== null && !row.validate(value))) {
      entropy.uncovered.push(row.name);
      continue;
    }
    entropy.covered.push(row.name);
    entropy[row.name] = value;
  }
  return entropy;
}

function initial(seed0, draws = 0) {
  return mulberry32FromContinuation({ seed0, draws }).getState();
}

// Section-local migration. v1 held some scalar seeds in their owners' bags,
// and never saved private draw positions. Derive absent streams from the
// incoming campaign, never from the run being abandoned.
export function migrateEntropy(old, data) {
  if (old != null && old.schema != null && old.schema !== 'spaceface.entropyContinuation.v1') return old;
  const seed = seedOf(data);
  const core = old?.core;
  return {
    schema: SCHEMA, covered: SCHEMA_STREAM_NAMES, uncovered: [],
    core: core?.state != null ? core : initial(core?.seed0 ?? seed, core?.draws),
    weapons: old?.weapons ?? { seed0: hash32(seed, 'weapons'), draws: 0, stream: 'weapons' },
    trafficRngSeed: old?.trafficRngSeed ?? data.traffic?.rngSeed ?? null,
    'automation.meta.rngSeed': data.automation?.meta?.rngSeed ?? null,
    'claims.meta.rngSeed': data.claims?.meta?.rngSeed ?? null,
    'sectorSim.meta.rngSeed': data.sectorSim?.meta?.rngSeed ?? null,
    'interventionMeta.rngSeed': hash32(seed, 'intervention'),
    'economy.rngSeed': data.economy?.rngSeed ?? null,
    'story.rngSeed': data.missions?.story?.rngSeed ?? hash32(seed, 'story'),
    'sites.meta.rngSeed': data.sites?.meta?.rngSeed ?? null,
    'sectorSim.rng': initial(data.sectorSim?.meta?.rngSeed || hash32(seed, 'sectorSim')),
    'terrainAnchors._rng': initial(hash32(seed, 'terrainAnchors')),
    'world.rng': null,
  };
}

export function validateEntropy(value) {
  if (value?.schema !== SCHEMA || !value.core || !Array.isArray(value.uncovered) || value.uncovered.length) return false;
  // Private streams carry a full continuation. Only restore binds those
  // identifiers to live owners. Detached readers need no outgoing session.
  if (!Array.isArray(value.covered) || Object.keys(value).length !== value.covered.length + 3) return false;
  const covered = new Set(value.covered);
  if (covered.size !== value.covered.length || SCHEMA_STREAM_NAMES.some(name => !covered.has(name))) return false;
  for (const name of covered) {
    const row = schemaStreams.get(name);
    if (!Object.hasOwn(value, name) || (!row && !sessionId(name))) return false;
    if (value[name] !== null && !(row ? row.validate : continuation)(value[name])) return false;
  }
  return true;
}

export function restoreEntropy(save, entropy) {
  if (!entropy) return;
  for (const row of streamsFor(save.state).values()) {
    const value = entropy[row.name];
    if (value != null) row.restore(save, value);
  }
}
