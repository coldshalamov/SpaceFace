// Run-cycle flat counts — pressing Again must not grow anything the game keeps:
// no bus listener, tracked Map/Set entry, or list row may survive from one run
// into the next. Driven through the live producer: the real headless Swarm boot,
// then six repeats of the Again boot path (runNewGameSimBoot + game:started),
// 600 ticks each, footprint taken after every cycle.
//
// Scope, stated honestly: bus listeners on the sim bus, top-level Map/Set/Array
// on state and on each registered system, and collections/dicts ONE level into
// plain-object values on those owners (e.g. sys:aiPorts:_attachmentIndexCache.byEntity).
// Out of scope: module-level and closure state, WeakMap entries (unobservable),
// plain dictionaries beyond one level (key-counted, never walked deeper), DOM,
// any other bus, and render/UI/audio (not in the headless runtime registry).
//
// Same-seed repeats are a deliberate deterministic approximation of Again's
// fresh seed: with a fresh seed some collections would legitimately differ in
// size, so the gate repeats one seed and demands exact flatness instead.
//
// Cycle counting: F0 = initial boot, F1..F6 = the six Again cycles. F1 may
// warm lazily (it is the first repeat of a booted runtime), so the assertion
// is F2..F6 each equal F1 for every entry, except ALLOWED_VARIES below.
import assert from 'node:assert/strict';
import test from 'node:test';

import { bootHeadlessGame, swarmLaunchConfig } from '../src/testing/bots/harness.js';
import { runNewGameSimBoot } from '../src/core/newGameBoot.js';
import { applySandboxSetup } from '../src/ui/sandbox/sandboxSetup.js';

const SEED = 73311;
const TICKS_PER_CYCLE = 600;
const AGAIN_CYCLES = 6;
const DT = 1 / 60;

// Entries allowed to vary between same-seed cycles, each with a one-line reason
// naming the owner. Everything not listed here must stay exactly flat.
const ALLOWED_VARIES = {
  // Core entity-id free-list (newGameBoot resets it to empty every boot): the
  // size left at the sample tick is transient spawn/kill churn, observed
  // oscillating 1..2 across cycles instead of growing. The endpoint guard in
  // the assertion below (F6 must not exceed F2) keeps this from masking a leak.
  'state:freeIds': 'core (newGameBoot/gameState) — recyclable-id surplus at the sample tick; reset every boot, bounded churn, not retained growth',
};

// Registry facade copied exactly from src/testing/bots/harness.js:13-22 so the
// repeat boot binds systems the same way the harness's own boot does.
function registryFacade(rt) {
  return {
    get: (name) => rt.getSystem(name),
    ctx: { state: rt.state, bus: rt.bus, helpers: rt.getHelpers() },
  };
}

function botContext(rt) {
  const registry = registryFacade(rt);
  return { state: rt.state, bus: rt.bus, helpers: rt.getHelpers(), registry };
}

function collectionSize(value) {
  if (value instanceof Map || value instanceof Set) return value.size;
  if (Array.isArray(value)) return value.length;
  return null;
}

// Plumbing back-references, never owned collections: the game state and ctx
// (seeded in `seen`, below), the bus (counted directly), helpers and registry.
const PLUMBING_KEYS = new Set(['state', 'ctx', 'bus', 'helpers', 'registry']);

function isPlainObject(value) {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function plainKeyCount(value) {
  try { return Object.keys(value).length; } catch { return 0; }
}

// Records one owner's collections into `footprint`. The caller has already put
// `owner` in the footprint-wide `seen` set; every object recorded or walked
// here is added to that same set, so a collection reachable under two names
// (system aliases, shared caches, sys.state back-references) is counted once,
// under its first path — never double-counted under a second prefix. Plain
// object values are counted by their keys and walked ONE level deep: Map/Set/
// Array children are recorded under dotted paths, plain-dict children are
// counted by keys, and nothing is walked deeper than that.
function recordCollections(footprint, prefix, owner, seen) {
  if (!owner || (typeof owner !== 'object' && typeof owner !== 'function')) return;
  let keys;
  try { keys = Object.keys(owner); } catch { return; }
  for (const key of keys) {
    if (PLUMBING_KEYS.has(key)) continue;
    let value;
    try { value = owner[key]; } catch { continue; }
    if (!value || typeof value !== 'object') continue;
    if (seen.has(value)) continue;
    const size = collectionSize(value);
    if (size !== null) {
      footprint[`${prefix}:${key}`] = size;
      seen.add(value);
      continue;
    }
    if (!isPlainObject(value)) continue;
    seen.add(value);
    footprint[`${prefix}:${key}`] = plainKeyCount(value);
    let childKeys;
    try { childKeys = Object.keys(value); } catch { continue; }
    for (const childKey of childKeys) {
      if (PLUMBING_KEYS.has(childKey)) continue;
      let child;
      try { child = value[childKey]; } catch { continue; }
      if (!child || typeof child !== 'object') continue;
      if (seen.has(child)) continue;
      const childSize = collectionSize(child);
      if (childSize !== null) {
        footprint[`${prefix}:${key}.${childKey}`] = childSize;
        seen.add(child);
      } else if (isPlainObject(child)) {
        footprint[`${prefix}:${key}.${childKey}`] = plainKeyCount(child);
        seen.add(child);
      }
    }
  }
}

// Footprint = bus listeners (per event + total), state.entities size (as part
// of the state collections), every top-level Map/Set/Array size on state and
// on each registered system, plus one level into plain-object values on those
// owners (see recordCollections). One `seen` set spans the whole footprint,
// seeded with rt.state so sys.state/ctx back-references never re-enter it.
function footprint(rt) {
  const fp = {};
  let total = 0;
  const listeners = rt.bus && rt.bus._listeners;
  if (listeners instanceof Map) {
    for (const [event, set] of listeners) {
      const n = set ? set.size : 0;
      total += n;
      if (n > 0) fp[`bus:${event}`] = n;
    }
  }
  fp['bus:total'] = total;
  const seen = new Set([rt.state]);
  recordCollections(fp, 'state', rt.state, seen);
  for (const name of rt.debugSystemNames()) {
    let system;
    try { system = rt.getSystem(name); } catch { continue; }
    if (!system || (typeof system !== 'object' && typeof system !== 'function')) continue;
    if (seen.has(system)) continue; // alias names share one object; count it once
    seen.add(system);
    recordCollections(fp, `sys:${name}`, system, seen);
  }
  return fp;
}

function stepCycle(rt) {
  for (let i = 0; i < TICKS_PER_CYCLE; i++) rt.step(DT);
}

// One Again cycle, mirroring the harness boot shape (harness.js:52-71):
// run:ended first (runNewGameSimBoot never fires it; the death/Again path
// does), then the same crucible boot with awaitPhysicsPrep and the sandbox
// setup applied before the scene is prepared, then flight + game:started.
async function againCycle(rt, launch) {
  rt.bus.emit('run:ended', { outcome: 'defeat', reason: 'player_death', kind: 'survival' });
  const boot = await runNewGameSimBoot({
    state: rt.state,
    helpers: rt.getHelpers(),
    bus: rt.bus,
    registry: registryFacade(rt),
    opts: { seed: SEED, crucibleLaunch: true, crucibleSetup: launch },
    awaitPhysicsPrep: true,
    beforeScenePrepared: async () => {
      const applied = applySandboxSetup(botContext(rt), launch);
      return applied && applied.ok === true;
    },
  });
  assert.equal(boot && boot.ok, true, `Again boot failed: ${JSON.stringify(boot)}`);
  rt.state.mode = 'flight';
  rt.bus.emit('game:started', { headlessBot: true });
}

test('six Again cycles keep bus listeners and top-level plus one-level plain-object collections flat', async () => {
  const launch = swarmLaunchConfig({ seed: SEED });
  const rt = await bootHeadlessGame({ seed: SEED, swarm: true, config: launch });
  try {
    const cycles = [];
    stepCycle(rt);
    cycles.push(footprint(rt)); // F0 — initial boot (informational)
    for (let i = 0; i < AGAIN_CYCLES; i++) {
      await againCycle(rt, launch);
      stepCycle(rt);
      cycles.push(footprint(rt)); // F1..F6
    }

    const baseline = cycles[1]; // F1 may warm lazily; F2..F6 must equal it
    const mismatches = [];
    for (let c = 2; c < cycles.length; c++) {
      const fp = cycles[c];
      const keys = new Set([...Object.keys(baseline), ...Object.keys(fp)]);
      for (const key of keys) {
        if (Object.hasOwn(ALLOWED_VARIES, key)) continue;
        const want = baseline[key] ?? 0;
        const got = fp[key] ?? 0;
        if (got !== want) mismatches.push(`F${c} ${key}: ${want} -> ${got}`);
      }
    }
    // Allowlisted entries may oscillate but must never grow end to end.
    // Endpoint-only limit, stated plainly: this compares F2 against F6 only,
    // so a spike that returns by F6 would pass — for allowlisted entries only,
    // whose owners reset them every boot; everything else is compared per cycle.
    for (const key of Object.keys(ALLOWED_VARIES)) {
      const first = cycles[2][key] ?? 0;
      const last = cycles[cycles.length - 1][key] ?? 0;
      if (last > first) mismatches.push(`ALLOWED_VARIES growth ${key}: F2 ${first} -> F${cycles.length - 1} ${last}`);
    }
    assert.deepEqual(
      mismatches,
      [],
      `footprint entries that moved between Again 1 and a later Again:\n${mismatches.join('\n')}`,
    );
  } finally {
    rt.dispose();
  }
});
