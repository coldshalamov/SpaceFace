// Run modifier records for the ten-wave shell (PQ-133.02 / CRU-016).
//
// The queue row for PQ-133.02 names `src/data/runModifiers.js` as the draft-modifier
// owner. In v0 a "modifier" is exactly one draft pick: the immutable record the draft
// owner emits (`run:modifierRecordRequested`) and runSession stamps into
// `state.run.modifiers` verbatim — never a stat slider. This module owns the record
// shape and its validator so producers (survivalDraft) and consumers
// (survivalResults, the draft/refit screens) agree without importing each other.
//
// LIVE SHAPE (src/systems/survivalDraft.js `resolvePick`): the `verb` is the DISPLAY
// verb the player read on the card ('Throw', 'Bank', …), `offerId` is the catalog id
// ('throw', 'bank'), and `slotIndex`/`replaced` say where it landed. There is no
// schemaVersion on live records — runSession stores whatever object it is handed.
// Pure data + pure functions: no bus, no registry, no state, no RNG. The verb list
// is literal on purpose (importing the draft catalogs would drag systems/ships into
// data/); `test/crucible-ten-wave-shell.test.mjs` cross-checks it against both live
// catalogs so drift fails loudly.

/**
 * Every display verb either draft pool can offer. Arc pool
 * (src/data/survivalDraft.js): Throw Tag Bind Mine Unsteer Scramble Screen Seek
 * Pierce Sustain Burn Volume Cadence Sidearm. Swarm additions
 * (src/data/swarmDraft.js): Bank Punch Fork Twin Arc Weight Short Freeze Fan Ram
 * Reel Cool Charges Harden Burst Drive Pull Whip Sweep Snare Spool Chaff Web Trap
 * (Burn, Screen, and Ram overlap the arc pool). Authored armory guns
 * (SEED-SW-18…23): Carom Flight Cone Knot Ring Return — Ring is defensive and carries
 * no build family on purpose. Tumble (the Tumbler gun) joined with its Swarm card.
 */
export const RUN_MODIFIER_VERBS = Object.freeze([
  'Throw',
  'Tag',
  'Bind',
  'Mine',
  'Unsteer',
  'Scramble',
  'Screen',
  'Seek',
  'Pierce',
  'Sustain',
  'Burn',
  'Volume',
  'Accelerate',
  'Shred',
  'Cadence',
  'Sidearm',
  'Bank',
  'Punch',
  'Fork',
  'Twin',
  'Arc',
  'Weight',
  'Short',
  'Freeze',
  'Fan',
  'Ram',
  'Reel',
  'Cool',
  'Charges',
  'Harden',
  'Burst',
  'Drive',
  'Pull',
  'Whip',
  'Sweep',
  'Snare',
  'Spool',
  'Chaff',
  'Web',
  'Trap',
  // Armory card face that also travels the run-modifier record.
  'Scorch',
  'Incinerate',
  // Authored armory guns (SEED-SW-18…23) — live weapon defs whose verbs are their card faces.
  'Carom',
  'Flight',
  'Cone',
  'Knot',
  'Ring',
  'Return',
  'Tumble',
  // Named-synthesis records (kind: 'evolution') — the build converts parts into an evolved item.
  'Evolve',
]);

const VERB_SET = new Set(RUN_MODIFIER_VERBS);

function issue(path, message) {
  return { path, message };
}

/**
 * Validate one immutable run-modifier record.
 * Shape: { kind, offerId, verb, defId, wave, slotIndex?, replaced? }. `kind` is a
 * non-empty string ('weapon' on every live record), `offerId` the catalog id,
 * `verb` a known display verb, `defId` a non-blank weapon/module id, `wave` the
 * 1-based wave that offered it. Extra fields are ignored (forward-compat).
 */
export function validateRunModifier(entry) {
  try {
    return validateRunModifierInner(entry);
  } catch {
    return { ok: false, issues: [issue('', 'invalid run modifier')] };
  }
}

function validateRunModifierInner(entry) {
  const issues = [];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return { ok: false, issues: [issue('', 'modifier must be an object')] };
  }
  if (typeof entry.kind !== 'string' || entry.kind.length === 0) {
    issues.push(issue('kind', 'kind must be a non-empty string'));
  }
  if (typeof entry.offerId !== 'string' || entry.offerId.length === 0) {
    issues.push(issue('offerId', 'offerId must be a non-empty string'));
  }
  if (typeof entry.verb !== 'string' || !VERB_SET.has(entry.verb)) {
    issues.push(issue('verb', 'unknown verb'));
  }
  if (typeof entry.defId !== 'string' || entry.defId.trim().length === 0) {
    issues.push(issue('defId', 'defId must be a non-empty string'));
  }
  if (entry.slotIndex != null && (!Number.isInteger(entry.slotIndex) || entry.slotIndex < 0)) {
    issues.push(issue('slotIndex', 'slotIndex must be a non-negative integer'));
  }
  if (!Number.isInteger(entry.wave) || entry.wave < 1) {
    issues.push(issue('wave', 'wave must be an integer >= 1'));
  }
  return { ok: issues.length === 0, issues };
}

/**
 * What one pick says about how the run kills (SF-072). Three families, matching the vocabulary
 * `applyBuildPressure` already speaks in survivalWavePlanner: `collision` is mass-as-weapon —
 * thrown hulls, lines, rams, and the room doing the killing. `orbit` is gunnery — the build
 * wins on shots and positioning. `chain` is multiplication — one hit that spreads, primes, or
 * herds a pack. Purely defensive cards (Screen/Harden/Chaff) and synthesis records carry no
 * family on purpose: armor is not a way of killing, and a run that only bought defense has no
 * dominant verb to test.
 */
const VERB_BUILD_FAMILY = Object.freeze({
  Throw: 'collision',
  Tag: 'collision',
  Bind: 'collision',
  Weight: 'collision',
  Ram: 'collision',
  Pull: 'collision',
  Whip: 'collision',
  Reel: 'collision',
  Charges: 'collision',
  Spool: 'collision',
  Sweep: 'collision',
  Snare: 'collision',
  Bank: 'orbit',
  Fan: 'orbit',
  Seek: 'orbit',
  Pierce: 'orbit',
  Punch: 'orbit',
  Sustain: 'orbit',
  Burn: 'orbit',
  Volume: 'orbit',
  Cadence: 'orbit',
  Sidearm: 'orbit',
  Burst: 'orbit',
  Drive: 'orbit',
  Cool: 'orbit',
  Arc: 'chain',
  Fork: 'chain',
  Twin: 'chain',
  Web: 'chain',
  Freeze: 'chain',
  Short: 'chain',
  Scramble: 'chain',
  Unsteer: 'chain',
  Mine: 'chain',
  Trap: 'chain',
  // One authored hit that spreads, caroms, herds, or multiplies.
  Carom: 'chain',
  Flight: 'chain',
  Cone: 'chain',
  Knot: 'chain',
  Return: 'chain',
  // 'Ring' intentionally absent: debris orbit is a shield, not a way of killing.
});

export const RUN_BUILD_FAMILIES = Object.freeze(['collision', 'orbit', 'chain']);

/** The build family a display verb belongs to, or null for defensive/untyped picks. */
export function verbBuildFamily(verb) {
  return typeof verb === 'string' && Object.hasOwn(VERB_BUILD_FAMILY, verb)
    ? VERB_BUILD_FAMILY[verb]
    : null;
}

/**
 * The run's build summary — the input `planWave` buildSummary was shaped for.
 *
 * Reads `state.run.modifiers` verbatim: only the verb on each immutable record is read, so a
 * stale save or a hand-authored record can never produce a family the catalog does not name.
 * `dominant` is the family the most picks feed; a tie goes to the family of the most RECENT
 * pick among the tied families, because the last card bought is the build the player is
 * actually flying now. A run with no family-bearing picks (or only defense) returns
 * `dominant: null` — nothing to test, nothing to pressure.
 */
export function summarizeRunBuild(modifiers) {
  const tally = { collision: 0, orbit: 0, chain: 0 };
  const recency = { collision: -1, orbit: -1, chain: -1 };
  let picks = 0;
  const list = Array.isArray(modifiers) ? modifiers : [];
  for (let i = 0; i < list.length; i++) {
    const family = verbBuildFamily(list[i] && list[i].verb);
    if (!family) continue;
    picks += 1;
    tally[family] += 1;
    recency[family] = i;
  }
  let dominant = null;
  let best = 0;
  for (const family of RUN_BUILD_FAMILIES) {
    const n = tally[family];
    if (n > best || (n === best && n > 0 && dominant != null && recency[family] > recency[dominant])) {
      best = n;
      dominant = family;
    }
  }
  return { dominant, tally, picks };
}

/** Build a live-shaped record. Pure: never writes state.
 * Incomplete or null input yields a structurally complete but INVALID record —
 * callers must run it through validateRunModifier. */
export function runModifierRecord(args) {
  const src = args || {};
  const record = {
    kind: typeof src.kind === 'string' ? src.kind : null,
    offerId: typeof src.offerId === 'string' ? src.offerId : null,
    verb: typeof src.verb === 'string' ? src.verb : null,
    defId: typeof src.defId === 'string' ? src.defId : null,
    slotIndex: Number.isInteger(src.slotIndex) ? src.slotIndex : null,
    replaced: typeof src.replaced === 'string' ? src.replaced : null,
    wave: Number.isInteger(src.wave) ? src.wave : 0,
  };
  // Evolution notes remember the parts they spent. A hole in that list drops the
  // field entirely so a weapon note keeps the seven keys the draft already locks.
  const consumes = src.consumes;
  const cleanConsumes = Array.isArray(consumes)
    && consumes.length > 0
    && consumes.every((id) => typeof id === 'string' && id.length > 0);
  if (cleanConsumes) record.consumes = consumes.slice();
  return record;
}

// ── Ability and modifier pipeline over captured hit facts ──────────────────────────────────
//
// One ordered application for existing player abilities and run modifiers. Producers capture
// the fact that actually happened (shot, tow, power, death or a fitted ability's own trigger)
// as a frozen snapshot; the pipeline resolves the definitions owned right now in authored order,
// applying each stable content id at most once per fact, honouring stack limits and exclusions.
// A queued fact is resolved against current ownership when it applies, so unequipping a card
// drops its effect and feedback; next round, new run, load and reset clear the fact ledger.

export const HIT_FACT_SCHEMA_VERSION = 1;
export const HIT_FACT_KINDS = Object.freeze(['shot', 'tow', 'power', 'death', 'ability']);
const HIT_FACT_KIND_SET = new Set(HIT_FACT_KINDS);
const DEFINED_MODIFIERS = new WeakSet();
const ORDERED_SETS = new WeakMap();
const EMPTY_APPLICATION = Object.freeze({
  fact: null, applied: Object.freeze([]), results: Object.freeze([]),
});
const EMPTY_FLUSH = Object.freeze({ applied: Object.freeze([]), results: Object.freeze([]) });
const MAX_FACT_CLAIMS = 1024;

function idOrNull(value) {
  if (typeof value === 'string') return value.trim() ? value.trim() : null;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function finiteOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function stringOrNull(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function uniqueStrings(value) {
  const list = Array.isArray(value) ? value : [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (typeof item === 'string' && item.length > 0 && !out.includes(item)) out.push(item);
  }
  return out;
}

/**
 * Snapshot one hit fact. Invalid or unknown facts return null so callers fail closed.
 * `key` is the producer's identity for the event: a duplicate notification of the same fact
 * carries the same key and can only apply a definition once until the fact row is cleared.
 */
export function captureHitFact(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const kind = typeof input.kind === 'string' ? input.kind : '';
  if (!HIT_FACT_KIND_SET.has(kind)) return null;
  const tick = Number.isInteger(input.tick) && input.tick >= 0 ? input.tick : 0;
  const actorId = idOrNull(input.actorId);
  const sourceId = idOrNull(input.sourceId);
  const targetId = idOrNull(input.targetId);
  const otherId = idOrNull(input.otherId);
  const targetGeneration = input.targetGeneration ?? null;
  const otherGeneration = input.otherGeneration ?? null;
  const x = finiteOrNull(input.x ?? input.pos?.x);
  const z = finiteOrNull(input.z ?? input.pos?.z);
  const dx = finiteOrNull(input.dx) ?? 0;
  const dz = finiteOrNull(input.dz) ?? 0;
  const tag = stringOrNull(input.tag);
  const tags = uniqueStrings(input.tags);
  if (tag && !tags.includes(tag)) tags.push(tag);
  const effect = stringOrNull(input.effect);
  const power = stringOrNull(input.power);
  const otherType = stringOrNull(input.otherType);
  const targetHostile = input.targetHostile === true;
  const key = stringOrNull(input.key)
    || [kind, tick, actorId ?? '-', sourceId ?? '-', targetId ?? '-', targetGeneration ?? '-',
      otherId ?? '-', effect ?? '-', power ?? '-', x ?? '-', z ?? '-'].join('|');
  return Object.freeze({
    schemaVersion: HIT_FACT_SCHEMA_VERSION,
    key,
    kind,
    tick,
    actorId,
    sourceId,
    targetId,
    targetGeneration: targetGeneration ?? null,
    otherId,
    otherGeneration: otherGeneration ?? null,
    otherType,
    targetHostile,
    x,
    z,
    dx,
    dz,
    tag,
    tags: Object.freeze(tags),
    effect,
    power,
  });
}

/**
 * Normalize one authored ability/modifier definition. Stable `id` is the content id; `stackKey`
 * groups variants that share an authored stack budget; `maxStacks` caps how many definitions in
 * that group may apply to one fact; `excludes` names ids excluded once this one applies and
 * `excludesTags` refuses facts carrying those tags. `kinds`/`when`/`isActive` gate application.
 */
export function defineAbilityModifier(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new TypeError('ability modifier definition must be an object');
  }
  const id = typeof spec.id === 'string' ? spec.id.trim() : '';
  if (!id) throw new TypeError('ability modifier definition needs a stable id');
  const order = Number.isFinite(spec.order) ? Number(spec.order) : 0;
  const maxStacks = Number.isInteger(spec.maxStacks) && spec.maxStacks > 0 ? spec.maxStacks : 1;
  const kinds = spec.kinds == null
    ? null
    : Object.freeze(uniqueStrings(Array.isArray(spec.kinds) ? spec.kinds : [spec.kinds])
      .filter((kind) => HIT_FACT_KIND_SET.has(kind)));
  const frozen = Object.freeze({
    id,
    kind: typeof spec.kind === 'string' && spec.kind ? spec.kind : 'ability',
    order,
    stackKey: typeof spec.stackKey === 'string' && spec.stackKey ? spec.stackKey : id,
    maxStacks,
    excludes: Object.freeze(uniqueStrings(spec.excludes)),
    excludesTags: Object.freeze(uniqueStrings(spec.excludesTags)),
    kinds,
    sourceId: idOrNull(spec.sourceId),
    when: typeof spec.when === 'function' ? spec.when : null,
    isActive: typeof spec.isActive === 'function' ? spec.isActive : null,
    apply: typeof spec.apply === 'function' ? spec.apply : () => null,
  });
  DEFINED_MODIFIERS.add(frozen);
  return frozen;
}

/** Definitions in one deterministic authored order: `order`, then the caller's list order. */
export function orderedAbilityModifiers(definitions) {
  const list = Array.isArray(definitions) ? definitions : [];
  const cached = ORDERED_SETS.get(list);
  if (cached) return cached;
  const rows = [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object') continue;
    const def = DEFINED_MODIFIERS.has(raw) ? raw : defineAbilityModifier(raw);
    rows.push({ def, i });
  }
  rows.sort((a, b) => a.def.order - b.def.order || a.i - b.i);
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    if (seen.has(row.def.id)) continue;
    seen.add(row.def.id);
    out.push(row.def);
  }
  Object.freeze(out);
  if (Object.isFrozen(list) && list.every(def => DEFINED_MODIFIERS.has(def))) ORDERED_SETS.set(list, out);
  return out;
}

/**
 * Transient per-run pipeline: ordered facts in, once-per-fact applications out. Holds only the
 * pending queue and the bounded claim ledger; callers own live state and pass definitions/context.
 */
export function createHitFactPipeline() {
  const pending = [];
  const claims = new Map();

  function pruneClaims() {
    while (claims.size > MAX_FACT_CLAIMS) claims.delete(claims.keys().next().value);
  }

  function resolveFact(factOrInput) {
    return factOrInput && factOrInput.schemaVersion === HIT_FACT_SCHEMA_VERSION
      && typeof factOrInput.key === 'string'
      ? factOrInput
      : captureHitFact(factOrInput);
  }

  function stackCountFor(claim, stackKey) {
    let n = 0;
    for (const meta of claim.values()) if (meta.stackKey === stackKey) n += 1;
    return n;
  }

  function applyOne(fact, def, context) {
    if (def.kinds && !def.kinds.includes(fact.kind)) return null;
    if (def.excludesTags.length && def.excludesTags.some((tag) => fact.tags.includes(tag))) return null;
    if (typeof context.isActive === 'function' && !context.isActive(def, fact)) return null;
    if (def.isActive && !def.isActive(fact, context)) return null;
    if (def.when && !def.when(fact, context)) return null;
    let claimed = claims.get(fact.key) || null;
    if (claimed && claimed.has(def.id)) return null;
    if (claimed && stackCountFor(claimed, def.stackKey) >= def.maxStacks) return null;
    if (claimed && def.excludes.some((id) => claimed.has(id))) return null;
    if (claimed) {
      for (const meta of claimed.values()) {
        if (meta.excludes && meta.excludes.includes(def.id)) return null;
      }
    }
    if (!claimed) {
      claimed = new Map();
      claims.set(fact.key, claimed);
      pruneClaims();
    }
    claimed.set(def.id, { stackKey: def.stackKey, excludes: def.excludes });
    const result = def.apply(fact, context);
    return { id: def.id, kind: def.kind, stackKey: def.stackKey, result };
  }

  function apply(factOrInput, definitions, context = {}) {
    const fact = resolveFact(factOrInput);
    if (!fact) return EMPTY_APPLICATION;
    const ordered = orderedAbilityModifiers(definitions);
    const applied = [];
    const results = [];
    for (let i = 0; i < ordered.length; i++) {
      const outcome = applyOne(fact, ordered[i], context);
      if (!outcome) continue;
      applied.push(outcome.id);
      results.push(outcome);
    }
    return Object.freeze({
      fact,
      applied: Object.freeze(applied),
      results: Object.freeze(results),
    });
  }

  function queue(input, meta = null) {
    const fact = resolveFact(input);
    if (!fact) return null;
    pending.push({
      fact,
      meta: meta && typeof meta === 'object' ? Object.freeze({ ...meta }) : Object.freeze({}),
    });
    return fact;
  }

  function drainOwned(owner) {
    if (pending.length === 0) return [];
    if (owner == null) return pending.splice(0, pending.length);
    const entries = [];
    // Keep other owners in order without shifting the entire queue on every hit.
    let keep = 0;
    for (const entry of pending) {
      if (entry.meta.owner === owner) entries.push(entry);
      else pending[keep++] = entry;
    }
    pending.length = keep;
    return entries;
  }

  function flush(definitionsFor, context = {}) {
    if (pending.length === 0) return EMPTY_FLUSH;
    const owner = typeof context.owner === 'string' ? context.owner : null;
    const entries = drainOwned(owner);
    if (entries.length === 0) return EMPTY_FLUSH;
    const current = typeof context.isCurrent === 'function'
      ? entries.filter((entry) => context.isCurrent(entry, context))
      : entries;
    if (current.length === 0) return EMPTY_FLUSH;
    const applied = [];
    const results = [];
    if (context.definitionMajor === true && typeof definitionsFor !== 'function') {
      const ordered = orderedAbilityModifiers(definitionsFor);
      for (let i = 0; i < ordered.length; i++) {
        const def = ordered[i];
        for (let j = 0; j < current.length; j++) {
          const entry = current[j];
          const outcome = applyOne(entry.fact, def, { ...context, meta: entry.meta });
          if (!outcome) continue;
          const result = { fact: entry.fact, ...outcome };
          applied.push({ fact: entry.fact, id: outcome.id });
          results.push(result);
        }
      }
    } else {
      for (let i = 0; i < current.length; i++) {
        const entry = current[i];
        const definitions = typeof definitionsFor === 'function'
          ? definitionsFor(entry, context)
          : definitionsFor;
        if (!definitions || (Array.isArray(definitions) && definitions.length === 0)) continue;
        const outcome = apply(entry.fact, definitions, { ...context, meta: entry.meta });
        for (const id of outcome.applied) applied.push({ fact: outcome.fact, id });
        for (const result of outcome.results) results.push({ fact: outcome.fact, ...result });
      }
    }
    return Object.freeze({
      applied: Object.freeze(applied),
      results: Object.freeze(results),
    });
  }

  function clearPending(owner = null) {
    if (owner == null) {
      pending.length = 0;
      return;
    }
    for (let i = pending.length - 1; i >= 0; i--) {
      if (pending[i].meta && pending[i].meta.owner === owner) pending.splice(i, 1);
    }
  }

  function forget(factKey = null) {
    if (factKey == null) claims.clear();
    else claims.delete(factKey);
  }

  return Object.freeze({
    apply,
    queue,
    flush,
    clearPending,
    forget,
    reset() {
      pending.length = 0;
      claims.clear();
    },
    pendingCount(owner = null) {
      if (owner == null) return pending.length;
      let n = 0;
      for (let i = 0; i < pending.length; i++) if (pending[i].meta?.owner === owner) n += 1;
      return n;
    },
    claimedCount() {
      return claims.size;
    },
    hasClaim(factKey, id) {
      const claim = claims.get(factKey);
      return !!claim && claim.has(id);
    },
    definitions: orderedAbilityModifiers,
  });
}
