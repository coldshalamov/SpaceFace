// The content manifest's registration seam. A leaf: it imports nothing, so a data module (swarm
// tables, a future F11 content pack) can register the rows it owns without importing anything
// from src/render, and src/render/contentManifest.js can read them without a cycle.
//
// A source is a pure function `(ctx) -> plain row objects`. The same ctx gives the same rows, so a
// worker or a build script computes the same manifest. Rows are frozen on the way out.
//
// Freeze rule: a second registration of a kind replaces the first, but only until the first read.
// After the first `rows()` call any registration throws, so a late domain cannot silently change
// a manifest a level has already been told about. Register at module load or at boot, never lazily
// (F11 content packs register from their own module before the first level is built). Readers read
// lazily too: never call `rows()` while a module is being evaluated.

export function createManifestRegistry() {
  const sources = new Map();
  const cache = new Map();
  let frozen = false;

  function register(kind, fn) {
    if (typeof kind !== 'string' || kind === '') throw new TypeError('[manifestRegistry] kind must be a non-empty string');
    if (typeof fn !== 'function') throw new TypeError(`[manifestRegistry] source "${kind}" must be a function`);
    if (frozen) throw new Error(`[manifestRegistry] source "${kind}" registered after the manifest was first read`);
    sources.set(kind, fn);
  }

  function kinds() {
    return [...sources.keys()].sort();
  }

  function fnFor(kind) {
    return sources.get(kind) || null;
  }

  function rowsFor(kind, ctx = {}) {
    const fn = sources.get(kind);
    if (!fn) return Object.freeze([]);
    frozen = true;
    const cacheKey = `${kind}|${JSON.stringify(ctx || {})}`;
    const hit = cache.get(cacheKey);
    if (hit) return hit;
    const out = [];
    for (const row of fn(ctx || {}) || []) {
      if (row && typeof row === 'object') out.push(Object.freeze({ ...row }));
    }
    const rows = Object.freeze(out);
    cache.set(cacheKey, rows);
    return rows;
  }

  return Object.freeze({
    register,
    kinds,
    fnFor,
    rows: rowsFor,
    isFrozen: () => frozen,
  });
}

const shared = createManifestRegistry();

/** Add a source. Same kind again replaces it, until the first read; then it throws. */
export function registerManifestSource(kind, fn) {
  shared.register(kind, fn);
}

/** Every registered source kind, sorted. */
export function manifestSourceKinds() {
  return shared.kinds();
}

/** The registered function for a kind (the purity test calls it twice), or null. */
export function manifestSourceFn(kind) {
  return shared.fnFor(kind);
}

/** The frozen rows one source gives for a ctx; the first call freezes the registry. */
export function manifestSourceRows(kind, ctx = {}) {
  return shared.rows(kind, ctx);
}

export function manifestRegistryFrozen() {
  return shared.isFrozen();
}
