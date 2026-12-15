// SaveRegistry: the one ordered list of everything a save slot (or the player profile) holds.
//
// A section is {key, version, scope, phase, capture, validate, restore, migrate?, afterRestore?, after?}.
//   key      the envelope key it writes (data[key]); unique inside one registry.
//   scope    "slot" (rides every save slot's data bag) or "profile" (player-wide, persisted by the
//            profile store; capture loops over slots never visit it).
//   phase    diagnostic label(s) reported by tools after the projection has been sealed.
//   capture  (save, state) => value. Runs inside the capture loop, in table order.
//   validate (value, save) => boolean, on the detached candidate before any live writes.
//   restore  (save, value, session) => void or generator, in world dependency order.
//   restoreAt  owner extensions run at "start" or "pre-loaded".
//   after    key this section is placed directly behind. Without it the section goes last.
//   into     "world": nest the section inside that host section's bag instead of writing a new
//            envelope key (no checksum-order change). Requires `after`'s key to be the host.
// Checksum order is table order, so the order here IS the byte layout of every saved file.
//
// `owner` scopes a registration to one save object (the feature adapters install per save owner and
// hand back a disposer); owner-less registrations are shared by every save owner.

// Absent sections are normal in older slots. Owners can require a stricter shape.
function validSection(value) { return value == null || typeof value === 'object'; }

export const SAVE_SCOPES = Object.freeze(['slot', 'profile']);

export function createSaveSectionRegistry() {
  const sections = [];
  let revision = 0;
  const ownerless = new Map();
  const tableCache = { get: (o) => (o == null ? ownerless : weakCache.get(o)), has: (o) => (o == null ? true : weakCache.has(o)), set: (o, v) => weakCache.set(o, v) };
  const weakCache = new WeakMap();

  function register(def, { owner = null, detached = false } = {}) {
    if (!def || typeof def !== 'object') throw new TypeError('registerSaveSection needs a section definition');
    const { key, version, scope, phase = null, capture, validate = validSection, restore, restoreAt = 'start', migrate, afterRestore, after = null, into = null } = def;
    if (typeof key !== 'string' || !key) throw new TypeError('save section key must be a non-empty string');
    if (!SAVE_SCOPES.includes(scope)) throw new TypeError(`save section "${key}" scope must be "slot" or "profile"`);
    if (!Number.isInteger(version) || version < 0) throw new TypeError(`save section "${key}" version must be a non-negative integer`);
    if (typeof capture !== 'function') throw new TypeError(`save section "${key}" needs a capture function`);
    if (typeof validate !== 'function') throw new TypeError('save section needs a validator');
    if (scope === 'slot' && typeof restore !== 'function') throw new TypeError('save section needs a restore function');
    if (!['start', 'pre-loaded'].includes(restoreAt)) throw new TypeError('unknown save restore phase');
    for (const [name, fn] of [['restore', restore], ['migrate', migrate], ['afterRestore', afterRestore]]) {
      if (fn != null && typeof fn !== 'function') throw new TypeError(`save section "${key}" ${name} must be a function`);
    }
    if (phase != null && typeof phase !== 'string' && !(Array.isArray(phase) && phase.every((p) => typeof p === 'string'))) {
      throw new TypeError(`save section "${key}" phase must be a label, a list of labels or null`);
    }
    if (into != null && (into !== 'world' || !after)) throw new TypeError(`save section "${key}" into needs after:"world"`);
    if (after != null && typeof after !== 'string') throw new TypeError(`save section "${key}" after must be a key`);
    if (sections.some((s) => s.key === key && (s.owner === owner || s.owner == null || owner == null))) {
      throw new Error(`save section "${key}" is already registered`);
    }
    const entry = Object.freeze({
      key, version, scope, phase, capture, validate, restoreAt, restore: restore || null, migrate: migrate || null,
      afterRestore: afterRestore || null, after, into, owner, detached,
    });
    sections.push(entry);
    revision++;
    return function unregisterSaveSection() {
      const at = sections.indexOf(entry);
      if (at >= 0) { sections.splice(at, 1); revision++; }
    };
  }

  /** Ordered sections of one scope visible to `owner`: base order, each `after` section directly behind
   *  its anchor (several behind one anchor keep registration order), unanchored ones last. */
  function table(scope = 'slot', owner = null) {
    const cacheKey = scope;
    if (owner != null && typeof owner !== 'object' && typeof owner !== 'function') owner = null;
    const cached = tableCache.get(owner)?.get(cacheKey);
    if (cached && cached.revision === revision) return cached.rows;
    const visible = sections.filter((s) => s.scope === scope && (s.owner == null || s.owner === owner));
    const roots = visible.filter((s) => !s.after);
    const byAnchor = new Map();
    for (const s of visible) {
      if (!s.after) continue;
      if (!byAnchor.has(s.after)) byAnchor.set(s.after, []);
      byAnchor.get(s.after).push(s);
    }
    const rows = [];
    const placed = new Set();
    const place = (s) => {
      if (placed.has(s)) return;
      placed.add(s);
      if (!s.into) rows.push(s);
      for (const child of byAnchor.get(s.key) || []) place(child);
    };
    for (const s of roots) place(s);
    const orphans = visible.filter((s) => !placed.has(s));
    if (orphans.length) {
      throw new Error(`save section(s) ${orphans.map((s) => `"${s.key}"`).join(', ')} come after a key that is not registered (${[...new Set(orphans.map((s) => s.after))].join(', ')})`);
    }
    if (!tableCache.has(owner)) tableCache.set(owner, new Map());
    tableCache.get(owner).set(cacheKey, { revision, rows: Object.freeze(rows) });
    return rows;
  }

  /** Sections nested into `host` (all of them when host is null), in registration order. */
  function nested(host = null, owner = null) {
    return sections.filter((s) => s.into && (host == null || s.after === host)
      && s.scope === 'slot' && (s.owner == null || s.owner === owner));
  }

  // A revision pins both the checksum order and the nested adapters. A disposer
  // invalidates the next projection without changing one already in progress.
  function projection(owner) {
    const rows = table('slot', owner);
    const cache = tableCache.get(owner);
    const previous = cache.get('projection');
    if (previous?.revision === revision) return previous;
    const children = Object.freeze(nested('world', owner));
    const page = Object.freeze({ revision, rows, children });
    cache.set('projection', page);
    return page;
  }

  return { register, table, nested, projection, get size() { return sections.length; } };
}

const shared = createSaveSectionRegistry();

export function registerSaveSection(def, options) { return shared.register(def, options); }
export function saveSectionTable(scope, owner) { return shared.table(scope, owner); }
export function nestedSaveSections(host, owner) { return shared.nested(host, owner); }
export const sharedSaveSectionRegistry = shared;
export function saveProjection(owner) { return shared.projection(owner); }

// Capture order is checksum order. Restore order follows world dependencies.
function slotSections(save) {
  return [...saveSectionTable('slot', save), ...nestedSaveSections(null, save)];
}

export function prepareSaveSections(save, data) {
  for (const row of slotSections(save)) {
    const bag = row.into ? data[row.into] : data;
    if (!bag) continue;
    try {
      if (row.migrate) bag[row.key] = row.migrate(bag[row.key], data);
      if (row.validate(bag[row.key], save)) continue;
    } catch { /* refuse malformed sections before opening a restore session */ }
    return { ok: false, reason: 'invalid_' + row.key };
  }
  return { ok: true };
}

export function bindSectionRestore(save, session) {
  const rows = slotSections(save);
  const byKey = new Map(rows.map(row => [row.key, row]));
  function restore(key) {
    const row = byKey.get(key);
    const bag = row.into ? session.data[row.into] : session.data;
    return row.restore(save, bag?.[key], session);
  }
  function* extensions(phase) {
    for (const row of rows) {
      if (row.owner !== save || row.restoreAt !== phase) continue;
      const steps = restore(row.key);
      if (steps?.next) yield* steps;
    }
  }
  return { restore, extensions };
}
