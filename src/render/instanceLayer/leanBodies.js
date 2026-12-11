// Lean bodies (track B): the one owner of the instance layer for crowd bodies.
//
// B1 (this file today): the archetype registry. At load, for every visual key a crowd body of the
// run can spawn with, ONE exemplar is built with the renderer's own factory call (never added to
// the scene), inspected by bodyArchetypes.js, and registered with the instance layer as
// "<visualKey>@lod<n>". freeze() runs once after the walk; the layer's meshes live in a group named
// "sf-lean-bodies" that the renderer adds to the scene only when the lean bodies path is on.
// Nothing feeds members yet (B2), so every key mesh has count 0 and draws nothing.
//
// A visual key that cannot register (the synchronous build is an authored stand-in, a bespoke leaf
// type, an id-seeded body whose twin build differs, a builder that throws, a driver that faults
// while probed, an input the key cannot name) is recorded in `fallbackKeys` with the reason and
// stays on today's per-entity path: never undrawn.
//
// The visual key is what the build READ, found by recording, not by a field list
//   The exemplar is built through a recording proxy over the spec: every property the factory (and
//   the renderer's decoration) reads, at any depth, is recorded with the value it saw, and so is
//   every `in` test, own-property test and key listing. The key is the body type plus those reads.
//   A live body files under an archetype when it gives the same answers to the same reads: the
//   build is deterministic in what it reads, so it would follow the same path and build the same
//   body. A field the build never reads (AI state, mission tags, cargo) never splits a key; a field
//   it reads (appearance, isPlayer, team, volatileClass, vesper, radius, fracture and hulk inputs)
//   always does. A value the key cannot name (a Map, a class instance, a function) fails the body
//   to the per-entity path ("unkeyed-input:<path>").
//   What the build WRITES onto its entity (presentationAdmission, presentationFallbackVisible: the
//   factory's own bookkeeping) is not an input: the build runs on a private copy of the spec, and a
//   written field is left out of the key entirely, so a live body files under the same key before
//   and after its own mount wrote that field.
//   Two inputs are handled outside the reads: the entity id (the twin build below proves the body
//   does not depend on it, except through the id-derived term: a rock's displacement variant, a
//   wreck's packaged file), and a rock's radius (rocks share one archetype per variant and scale
//   with radius; the twin is built at a different radius and must match the primary scaled).
//
// Budgets are Phase 0 family budgets (TARGET.md: 60 ships, 300 rocks); the layer itself doubles
// every budget for headroom, so the numbers here are the Phase 0 numbers, not the doubled ones.
import * as THREE from 'three';
import { archetypeIndexOf } from '../../data/archetypeKeys.js';
import { createInstanceLayer } from './instanceLayer.js';
import { INSTANCE_OWNED_ATTRIBUTES } from './instanceAppearance.js';
import { buildBodyArchetypeSteps, disposeArchetypeParts } from './bodyArchetypes.js';

export const BODIES_LEAN_DEFAULT = false;

export function leanBodiesEnabled() {
  return BODIES_LEAN_DEFAULT;
}

export const LEAN_BODIES_GROUP_NAME = 'sf-lean-bodies';

/** Phase 0 family budgets per archetype (the layer doubles each for headroom). */
export const LEAN_BODY_FAMILY_BUDGETS = Object.freeze({
  ship: 60,
  drone: 60,
  asteroid: 300,
  pickup: 120,
  payload: 60,
  wreck: 60,
  mine: 40,
  vectormine: 40,
});

/** Entity types the instance layer owns (crowd bodies). Everything else keeps its own path. */
export const LEAN_BODY_TYPES = Object.freeze(Object.keys(LEAN_BODY_FAMILY_BUDGETS));

/** Types whose archetype serves every radius by uniform scale (proved per key by the twin). */
export const RADIUS_SCALED_TYPES = Object.freeze(['asteroid']);
const RADIUS_SCALED = new Set(RADIUS_SCALED_TYPES);

/** The twin of a radius-scaled body is built this much larger and must match the primary scaled. */
export const TWIN_RADIUS_SCALE = 1.375;

/** Same FNV-1a as visualFactory's hashId (id-seeded variants pick by it). */
export function bodyHashId(id) {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0);
}

/** Rock displacement variants per type (visualFactory.buildAsteroid: hashId(id) % 5). */
export const ASTEROID_VARIANTS = 5;

// ---------------------------------------------------------------------------------------------
// Recorded reads

function isPlain(value) {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return true;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Text of one read value, or null when the key cannot name it (opaque object, function, symbol). */
function valueText(value) {
  if (value === undefined) return 'u';
  if (value === null) return 'n';
  switch (typeof value) {
    case 'boolean': return value ? 'b1' : 'b0';
    case 'number': return Object.is(value, -0) ? 'd-0' : `d${value}`;
    case 'string': return `s${JSON.stringify(value)}`;
    case 'bigint': return `i${value}`;
    case 'object': return isPlain(value) ? (Array.isArray(value) ? 'a' : 'o') : null;
    default: return null;
  }
}

/** Canonical text of a whole plain value (sorted keys), or null when any part is opaque. */
function deepText(value, depth = 0) {
  if (depth > 32) return null;
  if (value !== null && typeof value === 'object') {
    if (!isPlain(value)) return null;
    if (Array.isArray(value)) {
      const items = [];
      for (const item of value) { const t = deepText(item, depth + 1); if (t === null) return null; items.push(t); }
      return `[${items.join(',')}]`;
    }
    const keys = Object.keys(value).sort();
    const items = [];
    for (const key of keys) { const t = deepText(value[key], depth + 1); if (t === null) return null; items.push(`${JSON.stringify(key)}:${t}`); }
    return `{${items.join(',')}}`;
  }
  return valueText(value);
}

function segmentText(segment) {
  return /^[A-Za-z0-9_$]+$/.test(segment) ? segment : JSON.stringify(segment);
}

const KIND_MARK = Object.freeze({ get: '', deep: '~', has: '?', own: '!', keys: '#' });

function entryName(kind, path) {
  return `${KIND_MARK[kind]}${path.map(segmentText).join('.')}`;
}

function textOfKeys(object, exclude = null) {
  const keys = Reflect.ownKeys(object).filter((k) => typeof k === 'string');
  return JSON.stringify(exclude && exclude.length ? keys.filter((k) => !exclude.includes(k)) : keys);
}

/**
 * A private copy of a spec for one build: plain objects and arrays are copied at every depth, any
 * other value (a Map, a class instance, a function) is kept by reference. The build writes onto
 * the copy (the factory sets presentationAdmission and other render bookkeeping on its entity), so
 * the caller's spec, and every twin made from it, stays exactly as given.
 */
export function copySpec(value, depth = 0) {
  if (depth > 32 || !isPlain(value)) return value;
  // A frozen object below the top cannot be written: it is shared as itself, and the tracker
  // keys it by its whole content, exactly as it would on a live body.
  if (depth > 0 && Object.isFrozen(value)) return value;
  if (Array.isArray(value)) return value.map((item) => copySpec(item, depth + 1));
  const out = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
  for (const key of Reflect.ownKeys(value)) {
    const desc = Reflect.getOwnPropertyDescriptor(value, key);
    if (!desc) continue;
    if ('value' in desc) {
      Object.defineProperty(out, key, {
        value: copySpec(desc.value, depth + 1), writable: true, enumerable: desc.enumerable, configurable: true,
      });
    } else {
      Object.defineProperty(out, key, { ...desc, configurable: true });
    }
  }
  return out;
}

function pathKeyOf(path) {
  return path.join('\u0000');
}

/**
 * Wrap `entity` in a recording proxy. Reads through `tracker.entity` are recorded until stop();
 * `ignore` names top-level fields that are handled outside the key (the id; a scaled rock's radius).
 * result() -> { entries: [{ name, kind, path, text, exclude? }] sorted by name, unkeyable: string|null }.
 *
 * Writes go through set / defineProperty / deleteProperty traps onto the target (the caller hands
 * in a private copy: see copySpec) and mark their path WRITTEN. A written path is the build's own
 * bookkeeping (presentationAdmission, a cached view, a lazily filled field), not an input: every
 * read of it or below it, before or after the write, is left out of the key, and so is the field
 * name in any key listing of its parent (the listing's `exclude`, applied to live bodies too). A
 * live body that the per-entity mount has already written to, or not yet, files under the same key.
 */
export function createReadTracker(entity, { ignore = ['id'] } = {}) {
  const ignored = new Set(ignore);
  const entries = new Map();
  const proxies = new Map();
  /** path key -> path, for every path the build wrote (set, defined or deleted). */
  const written = new Map();
  /** Every opaque read, in order: the first not under a written path makes the build unkeyable. */
  const opaque = [];
  let recording = true;

  function note(kind, path, text, extra = null) {
    if (!recording) return;
    if (text === null) {
      opaque.push(path);
      return;
    }
    const name = entryName(kind, path);
    if (!entries.has(name)) entries.set(name, { name, kind, path, text, ...(extra || {}) });
  }

  function markWritten(path) {
    if (!recording) return;
    written.set(pathKeyOf(path), path);
  }

  function topIgnored(path, prop) {
    return path.length === 0 && ignored.has(prop);
  }

  function wrap(target, path) {
    const pathKey = pathKeyOf(path);
    const cached = proxies.get(pathKey);
    if (cached && cached.target === target) return cached.proxy;
    const proxy = new Proxy(target, {
      get(t, prop, receiver) {
        const value = Reflect.get(t, prop, receiver);
        if (!recording || typeof prop === 'symbol') return value;
        if (topIgnored(path, prop)) return value;
        const at = path.concat(prop);
        if (!Object.prototype.hasOwnProperty.call(t, prop)) {
          // Inherited methods (array.map, toString) are not inputs; a missing field read is.
          if (value === undefined) note('get', at, 'u');
          return value;
        }
        if (value !== null && typeof value === 'object' && isPlain(value)) {
          const desc = Reflect.getOwnPropertyDescriptor(t, prop);
          if (desc && 'value' in desc && desc.configurable === false && desc.writable === false) {
            // A frozen field must be returned as itself: key its whole content instead.
            note('deep', at, deepText(value));
            return value;
          }
          note('get', at, Array.isArray(value) ? 'a' : 'o');
          return wrap(value, at);
        }
        note('get', at, valueText(value));
        return value;
      },
      // Writes land on the target itself (no receiver), so they never re-enter this proxy's
      // getOwnPropertyDescriptor trap: a write is not an own-check of the field it writes.
      set(t, prop, value) {
        const ok = Reflect.set(t, prop, value);
        if (typeof prop !== 'symbol' && !topIgnored(path, prop)) markWritten(path.concat(prop));
        return ok;
      },
      defineProperty(t, prop, desc) {
        const ok = Reflect.defineProperty(t, prop, desc);
        if (typeof prop !== 'symbol' && !topIgnored(path, prop)) markWritten(path.concat(prop));
        return ok;
      },
      deleteProperty(t, prop) {
        const ok = Reflect.deleteProperty(t, prop);
        if (typeof prop !== 'symbol' && !topIgnored(path, prop)) markWritten(path.concat(prop));
        return ok;
      },
      has(t, prop) {
        const result = Reflect.has(t, prop);
        if (recording && typeof prop !== 'symbol' && !topIgnored(path, prop)) {
          note('has', path.concat(prop), result ? 'b1' : 'b0');
        }
        return result;
      },
      ownKeys(t) {
        const keys = Reflect.ownKeys(t);
        // The listing is kept raw: result() drops the fields the build wrote before naming it.
        if (recording) note('keys', path, '', { keys: keys.filter((k) => typeof k === 'string') });
        return keys;
      },
      getOwnPropertyDescriptor(t, prop) {
        const desc = Reflect.getOwnPropertyDescriptor(t, prop);
        if (recording && typeof prop !== 'symbol' && !topIgnored(path, prop)) {
          note('own', path.concat(prop), desc ? 'b1' : 'b0');
        }
        return desc;
      },
    });
    proxies.set(pathKey, { target, proxy });
    return proxy;
  }

  /** The path is written, or sits under a written path. */
  function underWritten(path) {
    for (let n = 1; n <= path.length; n++) {
      if (written.has(pathKeyOf(path.slice(0, n)))) return true;
    }
    return false;
  }

  /** Field names written directly under `path` (dropped from a key listing of it). */
  function writtenChildren(path) {
    const out = [];
    for (const p of written.values()) {
      if (p.length !== path.length + 1) continue;
      let same = true;
      for (let i = 0; i < path.length; i++) if (p[i] !== path[i]) { same = false; break; }
      if (same) out.push(String(p[path.length]));
    }
    return out.sort();
  }

  const root = entity && typeof entity === 'object' ? wrap(entity, []) : entity;
  return {
    entity: root,
    /** The object the build wrote to (the caller's private copy). */
    target: entity,
    stop() { recording = false; },
    /** Paths the build wrote, as dotted text (diagnostics, tests). */
    writtenPaths() { return [...written.values()].map((p) => p.map(segmentText).join('.')).sort(); },
    result() {
      const out = [];
      for (const entry of entries.values()) {
        if (underWritten(entry.path)) continue;
        if (entry.kind === 'keys') {
          const exclude = writtenChildren(entry.path);
          const keys = exclude.length ? entry.keys.filter((k) => !exclude.includes(k)) : entry.keys;
          const listed = { name: entry.name, kind: 'keys', path: entry.path, text: JSON.stringify(keys) };
          if (exclude.length) listed.exclude = exclude;
          out.push(listed);
          continue;
        }
        out.push(entry);
      }
      const blocked = opaque.find((path) => !underWritten(path));
      return {
        entries: out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
        unkeyable: blocked ? (blocked.map(segmentText).join('.') || '<root>') : null,
      };
    },
  };
}

function resolvePath(root, path) {
  let cursor = root;
  for (const segment of path) {
    if (cursor === null || cursor === undefined || (typeof cursor !== 'object' && typeof cursor !== 'function')) {
      return { missing: true, value: undefined };
    }
    cursor = cursor[segment];
  }
  return { missing: false, value: cursor };
}

/** What `entity` answers to one recorded read (null when the key cannot name it). */
export function evaluateRead(entity, entry) {
  const { kind, path } = entry;
  if (kind === 'get' || kind === 'deep') {
    const at = resolvePath(entity, path);
    if (at.missing) return '∅';
    return kind === 'deep' ? deepText(at.value) : valueText(at.value);
  }
  if (kind === 'keys') {
    const at = resolvePath(entity, path);
    if (at.missing || at.value === null || typeof at.value !== 'object') return '∅';
    return textOfKeys(at.value, entry.exclude);
  }
  const parent = resolvePath(entity, path.slice(0, -1));
  if (parent.missing || parent.value === null || typeof parent.value !== 'object') return '∅';
  const prop = path[path.length - 1];
  if (kind === 'has') return prop in parent.value ? 'b1' : 'b0';
  return Object.prototype.hasOwnProperty.call(parent.value, prop) ? 'b1' : 'b0';
}

/** Key text from (name, text) answers. */
function keyText(type, term, answers) {
  return [String(type), term || '-', ...answers].join('|');
}

/** The visual key of a recorded build. */
export function visualKeyFromReads(type, term, entries) {
  return keyText(type, term, entries.map((e) => `${e.name}=${e.text}`));
}

/** The key `entity` files under for one recorded read set (null when it cannot be named). */
export function evaluateVisualKey(entity, term, entries) {
  const answers = [];
  for (const entry of entries) {
    const text = evaluateRead(entity, entry);
    if (text === null) return null;
    answers.push(`${entry.name}=${text}`);
  }
  return keyText(entity.type, term, answers);
}

/**
 * The id-derived part of a key: the rock displacement variant (hashId(id) % 5) and the wreck's
 * packaged body (visualFactory.wreckPackagedFile, passed as `wreckFile`; without it a wreck keys
 * on its own id, so no two wrecks share an archetype by accident). Everything else id-seeded is
 * caught by the twin build.
 */
export function idVisualTerm(entity, { wreckFile = null } = {}) {
  if (!entity) return '';
  if (entity.type === 'asteroid') return `v=${bodyHashId(entity.id) % ASTEROID_VARIANTS}`;
  if (entity.type === 'wreck') {
    let file = null;
    try { file = typeof wreckFile === 'function' ? wreckFile(entity) : null; } catch (_) { file = null; }
    return file ? `file=${file}` : `id=${entity.id}`;
  }
  return '';
}

/** Archetype name the layer knows a (key, LOD) by. */
export function archetypeName(visualKey, lod) {
  return `${visualKey}@${lod}`;
}

/** Expand per-type rock specs into one spec per displacement variant (ids picked to hit each). */
export function asteroidVariantSpecs(baseSpecs) {
  const out = [];
  for (const base of baseSpecs || []) {
    if (!base || base.type !== 'asteroid') continue;
    const covered = new Set();
    for (let i = 0; covered.size < ASTEROID_VARIANTS && i < 256; i++) {
      const id = `${base.id}:v${i}`;
      const variant = bodyHashId(id) % ASTEROID_VARIANTS;
      if (covered.has(variant)) continue;
      covered.add(variant);
      out.push({ ...base, id, data: { ...(base.data || {}) } });
    }
  }
  return out;
}

/**
 * A second spec with a different id and the SAME id-derived term (null if none is found); a
 * radius-scaled type's twin is also `radiusScale` times larger.
 */
export function twinSpecFor(spec, termOf = idVisualTerm, radiusScale = 1) {
  const term = termOf(spec);
  for (let i = 0; i < 512; i++) {
    // A deep copy of the plain parts: the twin's build writes onto its own entity only.
    const twin = copySpec(spec);
    twin.id = `${spec.id}#twin${i}`;
    if (!isPlain(twin.data)) twin.data = { ...(spec.data || {}) };
    if (radiusScale !== 1) twin.radius = Number(spec.radius) * radiusScale;
    if (termOf(twin) === term) return twin;
  }
  return null;
}

function familyBudget(spec, budgets) {
  const value = budgets[spec && spec.type];
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function lodRootSignatures(result) {
  return (result.lods || []).map((l) => `${l.lod}:${l.rootSignature}`).join('&&');
}

const clockNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

/**
 * The registry. options:
 *   build(spec)                 the renderer's factory call (vf.build); required
 *   decorate(root, spec)        what the renderer adds after a build (contact shadow metadata)
 *   motion(entity, root, t, dt) per-type motion trackers for probing (private trackers)
 *   hitFlash(id, root, now, reduced, level)  hull hit-flash driver for probing
 *   state                       the renderer state (or a getter) authored motion is probed with
 *   releaseProbe(id, root)      drop a probe id's records from the private motion trackers
 *   disposeExemplar(root)       the renderer's teardown (userData hooks, leases, residency)
 *   disposeOverlay(node)        teardown for a subtree a driver mounted while probed (default:
 *                               disposeExemplar, the same teardown a live body's subtree gets)
 *   proveDrawable(mesh)         track C's load-time proof, when it has landed (optional)
 *   wreckFile(entity)           visualFactory.wreckPackagedFile, so wreck keys name their body
 *   budgets                     per-type Phase 0 budgets (default LEAN_BODY_FAMILY_BUDGETS)
 *   twinCheck                   build a second exemplar to reject id-seeded bodies (default true)
 *   layerOptions                passed to createInstanceLayer
 *
 * A registered exemplar root is kept until dispose(): its parts draw from its geometry, and the
 * static-batch leases and asset residency it holds keep that geometry alive. Twin roots and the
 * roots of bodies that fall back are torn down as soon as the body is decided.
 */
export function createLeanBodies(options = {}) {
  if (typeof options.build !== 'function') throw new Error('createLeanBodies needs build(spec)');
  const budgets = options.budgets || LEAN_BODY_FAMILY_BUDGETS;
  const layerOptions = options.layerOptions || {};
  const layer = createInstanceLayer(layerOptions);
  const group = new THREE.Group();
  group.name = LEAN_BODIES_GROUP_NAME;
  group.userData.leanBodies = true;
  const archetypes = new Map();
  const visualKeyToArchetypeId = new Map();
  const fallbackKeys = new Map();
  /** type -> Map<read-set signature, entries>: the questions a live body is asked to find its key. */
  const readSets = new Map();
  /** type -> Set of fields builds wrote onto their entity (left out of keys; diagnostics). */
  const writtenPaths = new Map();
  const ownedLods = [];
  const exemplarRoots = [];
  const stats = {
    specs: 0, keys: 0, registered: 0, fallback: 0, archetypes: 0, aliases: 0, parts: 0,
    drivenParts: 0, mergedGroups: 0, mergeRejected: 0, withOverlays: 0, proven: 0, unproven: 0, buildMs: 0,
    maxSpecMs: 0, maxStepMs: 0, maxSliceMs: 0, exemplarsHeld: 0, exemplarsDisposed: 0, lateBuild: 0,
  };
  let frozen = false;
  let loadWindow = false;
  let adoptedKeys = 0;
  let disposed = false;
  const termResolvers = { wreckFile: typeof options.wreckFile === 'function' ? options.wreckFile : null };
  const termOf = (entity) => idVisualTerm(entity, termResolvers);

  /**
   * The key a body files under: a registered archetype's or a fallback's when the body gives the
   * same answers to some recorded build's reads; null when no recorded build matches it (it keeps
   * the per-entity path). A type outside the crowd families keys as its type.
   */
  function keyOf(entity) {
    if (!entity || !entity.type) return null;
    if (!familyBudget(entity, budgets)) return String(entity.type);
    const sets = readSets.get(entity.type);
    if (!sets) return null;
    const term = termOf(entity);
    for (const entries of sets.values()) {
      const key = evaluateVisualKey(entity, term, entries);
      if (key && (archetypes.has(key) || fallbackKeys.has(key))) return key;
    }
    return null;
  }

  function noteWritten(type, tracker) {
    const paths = tracker.writtenPaths();
    if (!paths.length) return;
    let set = writtenPaths.get(type);
    if (!set) writtenPaths.set(type, set = new Set());
    for (const path of paths) set.add(path);
  }

  function noteReadSet(type, entries) {
    let sets = readSets.get(type);
    if (!sets) readSets.set(type, sets = new Map());
    const signature = entries.map((e) => (e.exclude ? `${e.name}-${e.exclude.join(',')}` : e.name)).join('|');
    if (!sets.has(signature)) {
      sets.set(signature, entries.map((e) => (e.exclude
        ? { name: e.name, kind: e.kind, path: e.path, exclude: e.exclude }
        : { name: e.name, kind: e.kind, path: e.path })));
    }
  }

  const probeOptions = (spec) => ({
    label: `${spec.type}:${spec.id}`,
    motion: options.motion || options.microMotion,
    hitFlash: options.hitFlash,
    state: options.state,
    // A subtree a driver mounts while probed (a worked rock's fracture veins) gets the same
    // teardown a live body's subtree gets when its view leaves.
    disposeOverlay: typeof options.disposeOverlay === 'function' ? options.disposeOverlay
      : (typeof options.disposeExemplar === 'function' ? options.disposeExemplar : null),
  });

  function fail(key, reason) {
    if (!fallbackKeys.has(key)) { fallbackKeys.set(key, reason); stats.fallback = fallbackKeys.size; }
    return false;
  }

  function disposeExemplar(root) {
    if (!root) return;
    if (root.parent) root.parent.remove(root);
    if (typeof options.disposeExemplar === 'function') {
      try { options.disposeExemplar(root); } catch (_) { /* best effort teardown */ }
    }
    stats.exemplarsDisposed++;
  }

  function releaseProbe(id, root) {
    if (typeof options.releaseProbe !== 'function' || id == null) return;
    try { options.releaseProbe(id, root); } catch (_) { /* best effort */ }
  }

  /** Register one spec's visual key, as a generator (yields inside the body's build and probe). */
  function noteArchetypeId(key, spec) {
    const id = archetypeIndexOf(spec);
    if (!id) return;
    const previous = visualKeyToArchetypeId.get(key);
    visualKeyToArchetypeId.set(key, previous === undefined || previous === id ? id : 0);
  }

  function archetypeIdForVisualKey(key) {
    return visualKeyToArchetypeId.get(key) || 0;
  }

  function* registerSpecSteps(spec) {
    if (disposed || !spec || spec.id == null || !spec.type) return false;
    stats.specs++;
    const budget = familyBudget(spec, budgets);
    if (!budget) {
      if (!fallbackKeys.has(String(spec.type))) stats.keys++;
      return fail(String(spec.type), `not-a-crowd-type:${spec.type}`);
    }
    const known = keyOf(spec);
    if (known) {
      if (archetypes.has(known)) noteArchetypeId(known, spec);
      return archetypes.has(known);
    }
    const scaled = RADIUS_SCALED.has(spec.type) && Number(spec.radius) > 0;
    // The build runs on a private copy: what it writes onto its entity stays off `spec` (and off
    // the twin made from it), and the probe then sees the entity as the build left it, as the
    // per-entity frame sees a live body after its mount.
    const tracker = createReadTracker(copySpec(spec), { ignore: scaled ? ['id', 'radius'] : ['id'] });
    const built = tracker.target;
    const term = termOf(spec);
    let primary = null;
    let twin = null;
    let twinSpec = null;
    // Roots as soon as they exist: a walk abandoned inside a body's probe still tears them down.
    let primaryRoot = null;
    let twinRoot = null;
    let kept = false;
    let key = null;
    try {
      primary = yield* buildBodyArchetypeSteps(() => options.build(tracker.entity), built, {
        ...probeOptions(spec),
        signatureScale: scaled ? TWIN_RADIUS_SCALE : 1,
        decorate: typeof options.decorate === 'function' ? (root) => options.decorate(root, tracker.entity) : null,
        onBuilt: (root) => { tracker.stop(); primaryRoot = root; },
      });
      tracker.stop();
      const reads = tracker.result();
      noteWritten(spec.type, tracker);
      if (reads.unkeyable) {
        stats.keys++;
        return fail(`${spec.type}|${term || '-'}|unkeyable:${spec.id}`, `unkeyed-input:${reads.unkeyable}`);
      }
      key = visualKeyFromReads(spec.type, term, reads.entries);
      noteReadSet(spec.type, reads.entries);
      if (archetypes.has(key)) { noteArchetypeId(key, spec); return true; }
      if (fallbackKeys.has(key)) return false;
      stats.keys++;
      if (!primary.ok) return fail(key, primary.reason);
      if (options.twinCheck !== false) {
        // The twin is a different id with the same key (and, for a scaled type, a larger radius):
        // anything id-seeded, or not a uniform scale of the radius, shows up as a different part
        // list. Every LOD's root-relative signature is the comparison.
        twinSpec = twinSpecFor(spec, termOf, scaled ? TWIN_RADIUS_SCALE : 1);
        if (!twinSpec) return fail(key, 'twin-unavailable');
        twin = yield* buildBodyArchetypeSteps(options.build, twinSpec, {
          ...probeOptions(twinSpec),
          merge: false,
          decorate: typeof options.decorate === 'function' ? options.decorate : null,
          onBuilt: (root) => { twinRoot = root; },
        });
        if (!twin.ok) return fail(key, `twin-${twin.reason}`);
        if (lodRootSignatures(primary) !== lodRootSignatures(twin)) return fail(key, scaled ? 'id-or-radius-seeded' : 'id-seeded');
      }
      const lods = new Map();
      try {
        for (const entry of primary.lods) {
          if (entry.aliasOf) { lods.set(entry.lod, archetypeName(key, entry.aliasOf)); stats.aliases++; continue; }
          const name = archetypeName(key, entry.lod);
          layer.registerArchetype(name, entry.parts.map((p) => ({
            geometry: p.geometry,
            material: p.material,
            localMatrix: p.localMatrix,
            banks: p.banks === true,
            castShadow: p.castShadow,
            receiveShadow: p.receiveShadow,
            renderOrder: p.renderOrder | 0,
            label: p.label,
          })), { budget });
          lods.set(entry.lod, name);
          if (frozen) {
            // A sector load appends to the live layer: its new meshes join the lean group and are proven
            // now, behind the veil. A registration outside a load window is a key the load did not build:
            // it is still made (same code, this frame) and counted, never left undrawn.
            adoptNewMeshes();
            if (!loadWindow) { stats.lateBuild++; if (typeof options.onLateBuild === 'function') options.onLateBuild(key); }
          }
          stats.archetypes++;
          stats.parts += entry.parts.length;
          stats.drivenParts += entry.parts.filter((p) => p.driven).length;
        }
      } catch (error) {
        return fail(key, `register-threw:${String((error && error.message) || error)}`);
      }
      ownedLods.push(primary.lods);
      exemplarRoots.push(primaryRoot);
      stats.exemplarsHeld = exemplarRoots.length;
      kept = true;
      stats.mergedGroups += primary.stats.mergedGroups;
      stats.mergeRejected += primary.stats.mergeRejected | 0;
      if (primary.overlays && primary.overlays.length) stats.withOverlays++;
      archetypes.set(key, {
        key,
        instanceLayerOwnsFamily: false,
        type: spec.type,
        budget,
        lods,
        parts: new Map(primary.lods.map((entry) => [entry.lod, entry.parts])),
        hullRest: primary.hullRest,
        hullMotion: primary.hullMotion,
        overlays: primary.overlays || [],
        rootRest: primary.rootRest,
        scalesWithRadius: scaled,
        referenceRadius: Number(spec.radius) || 0,
        contactShadowRadius: primary.contactShadowRadius,
      });
      noteArchetypeId(key, spec);
      stats.registered = archetypes.size;
      return true;
    } catch (error) {
      // Anything unexpected inside one body (a geometry the merge or the part walk cannot read)
      // fails that body alone; the walk goes on and the body keeps the per-entity path.
      const why = `inspect-threw:${String((error && error.message) || error)}`;
      if (key) return fail(key, why);
      tracker.stop();
      const reads = tracker.result();
      stats.keys++;
      if (!reads.unkeyable) {
        // Filed under what the build read, so a body with the same inputs is not rebuilt.
        key = visualKeyFromReads(spec.type, term, reads.entries);
        noteReadSet(spec.type, reads.entries);
        return fail(key, why);
      }
      return fail(`${spec.type}|${term || '-'}|threw:${spec.id}`, why);
    } finally {
      tracker.stop();
      if (twinSpec) releaseProbe(twinSpec.id, twinRoot);
      if (twin) disposeArchetypeParts(twin.lods);
      if (twinRoot) disposeExemplar(twinRoot);
      releaseProbe(spec.id, primaryRoot);
      if (!kept) {
        if (primary) disposeArchetypeParts(primary.lods);
        if (primaryRoot) disposeExemplar(primaryRoot);
      }
    }
  }

  /** Register one spec synchronously. Returns true when registered (or already known). */
  function registerSpec(spec) {
    const started = clockNow();
    const steps = registerSpecSteps(spec);
    let step = steps.next();
    while (!step.done) step = steps.next();
    const spent = clockNow() - started;
    stats.buildMs += spent;
    if (spent > stats.maxSpecMs) stats.maxSpecMs = spent;
    return step.value;
  }

  /** Generator form of the walk: yields inside each body and 'spec' after each spec. */
  function* registerSpecsSteps(specs) {
    for (const spec of specs || []) {
      if (disposed) return;
      yield* registerSpecSteps(spec);
      yield 'spec';
    }
  }

  /**
   * Walk specs, yielding to the caller's `yieldToMain` whenever ~`sliceMs` of work has run. The
   * walk yields inside a body (between probe rows, LODs, merges, the twin), so the longest task is
   * one factory build. stats.maxStepMs / maxSpecMs / maxSliceMs measure what it cost.
   */
  async function registerSpecs(specs, { yieldToMain = null, sliceMs = 8, shouldContinue = null, load = false } = {}) {
    const steps = registerSpecsSteps(specs);
    const outerWindow = loadWindow;
    if (load) loadWindow = true;
    let lap = clockNow();
    let specMs = 0;
    try {
      for (;;) {
        if (typeof shouldContinue === 'function' && shouldContinue() === false) return false;
        const t0 = clockNow();
        const step = steps.next();
        const spent = clockNow() - t0;
        stats.buildMs += spent;
        specMs += spent;
        if (spent > stats.maxStepMs) stats.maxStepMs = spent;
        if (step.done) break;
        if (step.value === 'spec') {
          if (specMs > stats.maxSpecMs) stats.maxSpecMs = specMs;
          specMs = 0;
        }
        const sinceYield = clockNow() - lap;
        if (typeof yieldToMain === 'function' && sinceYield >= sliceMs) {
          if (sinceYield > stats.maxSliceMs) stats.maxSliceMs = sinceYield;
          await yieldToMain();
          lap = clockNow();
        }
      }
    } finally {
      loadWindow = outerWindow;
      // An abandoned walk unwinds the body in flight: its exemplar is restored and torn down.
      steps.return(undefined);
    }
    const tail = clockNow() - lap;
    if (tail > stats.maxSliceMs) stats.maxSliceMs = tail;
    return !disposed;
  }

  /** Materialise the layer once; meshes go into the lean group; prove each when track C allows. */
  function freeze() {
    if (frozen) return api;
    if (disposed) throw new Error('lean bodies are disposed');
    frozen = true;
    layer.freeze();
    adoptNewMeshes();
    return api;
  }

  /** Tag, group and prove every layer mesh not adopted yet (all of them at freeze, the new ones per append). */
  function adoptNewMeshes() {
    const keys = layer.keyList;
    for (; adoptedKeys < keys.length; adoptedKeys++) {
      const mesh = keys[adoptedKeys].mesh;
      if (!mesh) continue;
      mesh.userData.leanBodyMesh = true;
      group.add(mesh);
      if (typeof options.proveDrawable === 'function') {
        let proven = false;
        try { proven = !!(options.proveDrawable(mesh) || {}).proven; } catch (_) { proven = false; }
        if (proven) stats.proven++; else stats.unproven++;
      }
    }
  }

  /** The archetype a live body draws with at `lod` (alias-resolved), or null (fallback path). */
  function archetypeFor(visualKey, lod = 'lod0') {
    const record = archetypes.get(visualKey);
    if (!record) return null;
    return record.lods.get(lod) || record.lods.get('lod0') || null;
  }

  function attach(scene) {
    if (!scene || disposed) return false;
    if (group.parent !== scene) scene.add(group);
    return true;
  }

  function detach() {
    if (group.parent) group.parent.remove(group);
  }

  /** Free what the layer made for this registry: per-key wrapper geometries and material clones. */
  function disposeLayerResources() {
    const materials = new Set();
    for (const mesh of layer.meshes()) {
      const geometry = mesh.geometry;
      if (geometry) {
        // The wrapper shares the source geometry's attributes and index (live per-entity bodies
        // draw the same buffers); strip them so its dispose frees only the attributes it owns.
        for (const name of Object.keys(geometry.attributes)) {
          if (!INSTANCE_OWNED_ATTRIBUTES.includes(name)) geometry.deleteAttribute(name);
        }
        geometry.setIndex(null);
        geometry.dispose();
      }
      if (mesh.material && !Array.isArray(mesh.material)) materials.add(mesh.material);
    }
    layer.dispose();
    // Clones are the layer's own (cloneMaterials default true); without cloning the source
    // materials are the game's shared materials and stay alive.
    if (layerOptions.cloneMaterials !== false) for (const material of materials) material.dispose();
  }

  /**
   * Tear the registry down. `releaseGpu:false` (a lost WebGL context) drops every reference
   * without firing GPU dispose events through the dead context; exemplar teardown still runs, as
   * the renderer's own teardown is loss-safe.
   */
  function dispose({ releaseGpu = true } = {}) {
    if (disposed) return;
    disposed = true;
    detach();
    if (frozen && releaseGpu) {
      try { disposeLayerResources(); } catch (_) { /* best effort teardown */ }
    }
    if (releaseGpu) for (const lods of ownedLods) disposeArchetypeParts(lods);
    ownedLods.length = 0;
    for (const root of exemplarRoots) disposeExemplar(root);
    exemplarRoots.length = 0;
    stats.exemplarsHeld = 0;
    archetypes.clear();
    visualKeyToArchetypeId.clear();
    readSets.clear();
  }

  /**
   * What the registry holds, for the load-time proof line: exemplar roots that ended up in a scene
   * graph (must be 0: exemplars never draw), registered parts still holding a hit-flash clone or a
   * driver-swapped material (must be 0: the probe restores every material it touched), and the
   * authored state of each held exemplar.
   */
  function audit() {
    let exemplarsWithParent = 0;
    const authoredStates = {};
    for (const root of exemplarRoots) {
      if (!root) continue;
      if (root.parent) exemplarsWithParent++;
      const state = (root.userData && root.userData.authoredAssetState) || 'none';
      authoredStates[state] = (authoredStates[state] || 0) + 1;
    }
    let flashCloneParts = 0;
    let parts = 0;
    for (const record of archetypes.values()) {
      for (const list of record.parts.values()) {
        for (const p of list) {
          parts++;
          if (p.material && p.material.userData && p.material.userData.sfHitFlashClone === true) flashCloneParts++;
        }
      }
    }
    return { exemplarsHeld: exemplarRoots.length, exemplarsWithParent, flashCloneParts, parts, authoredStates };
  }

  const api = {
    audit,
    layer,
    group,
    archetypes,
    fallbackKeys,
    readSets,
    writtenPaths,
    stats,
    keyOf,
    registerSpec,
    registerSpecSteps,
    registerSpecsSteps,
    registerSpecs,
    freeze,
    archetypeFor,
    archetypeIdForVisualKey,
    attach,
    detach,
    dispose,
    get frozen() { return frozen; },
    get disposed() { return disposed; },
  };
  return api;
}
