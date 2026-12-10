# BUILD BRIEF: perf.propulsion-result-pool — one pooled propulsion result tree and one pooled collision frame; no per-craft, per-tick result allocation

Lane SIM. Stage 3. First hour false. Priority P1. About 4 hours. movesSim true in shape only: the arithmetic, the field values and the order of operations do not change, so every replay must stay exact — if a hash moves, the change altered a value, not just an allocation, and it is a bug in this job. dependsOn none. Serves the audit cluster K1/K2 (`.devshots/perf-audit-2026-12-07.md`, Sim kernel section; the audit calls K1 "the single biggest allocator in the game"). Job row: `perf.propulsion-result-pool` in `plans/first-hour/jobs-v2.json` (added with this brief; no existing row covers the pooled result — `gameplay.flight-tune` and `gameplay.flight-stages` touch the same files for feel and staging, not for allocation, and must not be folded into this job).

## QUESTIONS FOR THE LEAD (defaults stated; build proceeds on them)

1. **Who may retain a result?** Today every caller gets a fresh tree, so any caller may legally hold it across ticks. The pool is only safe if no caller does. Default taken: the audit of callers in section 2 is the contract — `flightV3.js` copies the fields it keeps (`writePhysicsControl`, `assignPropulsionRuntime(entity, result.runtime, ...)`) inside the same tick, and `shipCapabilities.js:269` / `shipBandModels.js` read fields synchronously. The brief adds a test that steps two craft alternately into two pooled slots and asserts neither sees the other's values. If the lead knows a caller that retains, that caller gets an explicit clone at its boundary, named in the report — the pool does not grow a second "safe" copy path.
2. **Pool size.** Default: a small ring of retained result records owned by the kernel module (one per in-flight synchronous call depth, which is 1, plus one spare for the nested saucer/travel-drive reads), not per-craft records. Per-craft retained results would change identity semantics for any code that compares result objects; the ring does not.

## 1. What the player gets (plain words)

Nothing new to look at. In a busy fight — twenty to forty ships all flying at once — the simulation worker currently builds and throws away roughly ten to fifteen small objects for every ship on every tick (twenty to fifty thousand objects a second). That constant churn is what makes the garbage collector pause the worker, and a paused worker is a hitch the player feels as a stutter in flight. After this job the same flight maths runs into records that already exist and are reused, so a crowded fight holds its frame instead of micro-stuttering. The ships fly identically; the proof is that every recorded replay still matches exactly.

## 2. What exists today (verified at HEAD, 2026-12-08; every line re-read)

**K1 — the propulsion result tree.**
- `src/core/flight/propulsionKernel.js:1477-1517` `makeResult(...)`: allocates `force` (:1478), `torque` (:1483), `result` (:1489), `resourceDelta` (:1498), `telemetry` (:1504) plus a `...telemetry` spread (:1515) on every call.
- `src/core/flight/propulsionKernel.js:757-767` `rcsProfile = { ...profile, ... }` spread per RCS call; `:844` `events: [...transitionEvents(...), ...events]` double-array spread; the demand literal is built by the callers of `makeResult` (see the `demand,` argument at :843); `stepTorch`'s effective-profile spread at `:869-880` (`const effective = { ...profile, ... }`).
- The kernel already knows the fix for its inputs: `src/core/flight/propulsionKernel.js:1561-1580` is a retained scratch packet (`_packetBody`, `_packetInput`, …) whose comment says the kernel "is synchronous and non-reentrant" and the packet "is rewritten in place instead of allocating ~10 objects per craft tick" — but `makeResult`'s output tree was never given the same treatment, and `createPropulsionRuntime` (:1556) deliberately keeps the allocating path because its callers retain the runtime across ticks.
- `src/core/flight/propulsionCatalog.js:552-555`: the identity fast-path comment — "re-spreading it (stepPropulsion does this every tick) buys nothing" — the same waste, already named in the repo.
- Callers, every flying craft every tick: `src/systems/flightV3.js:341` `this._stepCraft(player, raw, dt, state, true)` and `:369-370` for every AI ship/drone, both reaching `stepPropulsion(_stepArgs)` at `src/systems/flightV3.js:685` with a caller-owned `_stepArgs`/`_stepEnv` scratch (the caller already demonstrates the pattern). `flightV3.js` adds its own per-tick literals around it: input re-spreads at `:663` and `:673` (`input = { ...input, ... }`), the `angularIntent` record at `:726-735`.
- Other synchronous readers: `src/systems/shipCapabilities.js:269` and `src/ui/ship/shipBandModels.js:452,472,532,551,617,636` call `stepPropulsion({ ... })` with fresh argument literals — those argument literals are once-per-call UI/capability reads, not the per-tick tree; leave them unless the pooled API makes them free to convert.

**K2 — the collision sweep frame.**
- `src/core/collisionProxySweep.js:40-47` `frame(p)` returns a fresh 6-key object and re-derives `Math.hypot` + `cos/sin` per call; it is called twice per hit primitive (`:51` in `primitiveEntry`, `:104` in the normal reconstruction). `:74-75` mints a closure (`const local = p => ({ ... })`) plus two result literals per hull sweep.
- The file's own contract at `src/core/collisionProxySweep.js:21`: "Keep the slab test allocation-free" — `frame()` defeats it.
- Reachability: called from the per-projectile candidate loop in physics every tick, and from the workfleet / pallet-jack / line-of-sight readers the audit traced (`physics.js`, `ceresWorkfleet`, `palletJack`, `lineOfSight` — re-anchor by the `sweepConvexHull` / proxy-sweep import in each before editing; do not trust the audit's line numbers there).

## 3. The design call (made; do not reopen)

One pooled result, the way a shipping engine does it: the kernel owns a retained result record — `force`, `torque`, `resourceDelta`, `telemetry`, `events` as preallocated sub-records and a preallocated events array whose length is reset, never re-minted — and `stepPropulsion` writes into it and returns it. The record is documented as *borrowed*: valid only until the next `stepPropulsion` call on the same kernel; a caller that must keep a value copies the scalar fields it needs in the same tick (as `flightV3` already does). The RCS profile and the torch effective-profile become module-level static assist literals merged by field copy, not spread; the events array is filled by index (`transitionEvents` writes into a caller-supplied array) instead of two spreads. `makeResult` gains an `out` parameter following the repo's existing scratch idiom (`_stepArgs`, the `_packet*` family at `propulsionKernel.js:1567-1580`); `createPropulsionRuntime` keeps allocating, because its contract is retention, and says so in its comment. For K2: one module scratch frame (`_frame = { x, z, c, s, hx, hz }`) that `frameInto(p, out)` fills, and the capsule/box cos/sin are cached on the memoized primitive at build time (their rotation is world-baked, per the audit) so `frameInto` copies instead of recomputing trig. No new files, no new exports beyond the `out` parameters, no behaviour change: every numeric field is computed by the same expression in the same order.

## 4. Files owned, and files not to touch

Owned: `src/core/flight/propulsionKernel.js` (`makeResult`, the RCS profile build, the events fill, `stepTorch`'s effective profile, the `out` parameters), `src/core/collisionProxySweep.js` (`frame` → scratch, primitive trig cache), `src/systems/flightV3.js` (only the `_stepCraft` result-consumption hunks and the `:663/:673` input re-spreads if they feed the pooled call; nothing else), `test/propulsion-result-pool.test.mjs` (new).

Not to touch: `src/core/flight/propulsionCatalog.js` (the fast path already exists; `gameplay.flight-tune` owns feel values there), `src/systems/shipCapabilities.js` and `src/ui/ship/shipBandModels.js` (synchronous readers; convert only if the pooled return breaks them, and then only their read hunks), the physics/workfleet/pallet-jack callers of the sweep (they consume `out` records already — verify, do not edit unless a signature forces it), any golden or expected file.

## 5. Steps (each lands alone; the game works after each)

1. **Pool the result tree (K1).** Add the retained record and `out` parameters; make `stepPropulsion` fill and return it; convert `flightV3._stepCraft` to consume it in-tick. Keep `createPropulsionRuntime` allocating. The borrowed-record contract goes in one header comment on the pool.
2. **Static profiles and the events fill (K1 remainder).** Field-copy the RCS and torch profiles from static literals; fill `events` by index. Delete the spreads.
3. **Scratch the sweep frame (K2).** `frameInto` + primitive trig cache + the `:74-75` closure becomes a module helper writing into a scratch point. No caller changes unless a type forces one.

## 6. Stale-output hazard (what goes wrong if reuse is wrong, and what must invalidate it)

The hazard is not a cache that goes stale over time; it is a *borrowed record read after the next call overwrote it*. If any caller retains `result`, `result.telemetry`, `result.events` or `result.runtime` past the next `stepPropulsion` call, it silently reads another craft's thrust, heat or drive state — a ship would fly with its neighbour's numbers for a tick, with no error. The events that must invalidate a borrow are therefore: the next `stepPropulsion` call itself, and any re-entrant call from inside a step (the kernel is synchronous and non-reentrant today — the test in section 7 steps two craft alternately and asserts isolation, and a debug assertion on a re-entrancy counter is acceptable in tests only, never a per-tick branch in shipping code). A second hazard: the `events` array's reset must happen on *every* return path including the early returns; a missed reset leaks the previous craft's transition events (a boost or drive-state edge fires for the wrong ship — heard as a wrong engine cue). The isolation test covers both by alternating two craft with different drive states and asserting each sees only its own events.

## 7. Tests: add, keep green

Add `test/propulsion-result-pool.test.mjs`: (a) two craft with different profiles/inputs stepped alternately — each returned record, copied out immediately, deep-equals the values a fresh allocating reference implementation (kept in the test only, deleted nowhere in shipping code) produces; (b) identity: two consecutive calls return the same object (`===`) and the same `telemetry` sub-object; (c) events isolation per section 6; (d) the sweep: a capsule and a box primitive swept twice give identical `out` records and the frame scratch is the same object across calls.

Keep green unchanged: `test/ceres-workfleet-propulsion.test.mjs`, `test/propulsion-spawned-ship-authority.test.mjs`, `test/thruster-propulsion-vocabulary.test.mjs`, `test/vp220-propulsion-family.test.mjs`, `test/collision-proxy-manifest.test.mjs`, plus the massline/flight tests that consume propulsion results transitively (run the focused set in section 8; a red there is this job's until proven otherwise).

## 8. Checks (builder boots nothing; heavy checks through the game lock, one at a time)

- `node --check` on every file edited (one file per call).
- Focused tests via `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 test/propulsion-result-pool.test.mjs test/ceres-workfleet-propulsion.test.mjs test/propulsion-spawned-ship-authority.test.mjs test/thruster-propulsion-vocabulary.test.mjs test/vp220-propulsion-family.test.mjs test/collision-proxy-manifest.test.mjs` (6 files).
- `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim` — must pass **exact**: record the printed hash before the change and after; identical is success, any difference is a bug in this job (this job changes allocation, never a value). Never run it concurrently with another heavy check.
- Lead after landing: `node scripts/fleet/game-lock.mjs run -- node scripts/engine/behaviour-lock.mjs check` — 17/17.

## 9. Done means (numbers)

- Zero allocations on the steady-state per-craft path as pinned by the identity assertions in the new test (`result`, `force`, `torque`, `resourceDelta`, `telemetry`, `events` are the same objects across calls); the RCS/torch spreads and the events double-spread are gone (`git grep -n "\.\.\.profile\|\.\.\.transitionEvents" -- src/core/flight/propulsionKernel.js` prints nothing on the tick path).
- `frame()` no longer returns a fresh object: `git grep -n "function frame(" -- src/core/collisionProxySweep.js` is replaced by the scratch fill, and the trig is read from the primitive cache.
- Every test in section 8 green; `check:sim` hash identical before/after; behaviour-lock 17/17 by the lead.
- Report in this order: what the player now feels (steadier crowded fights, identical flight), what was checked and the hashes, what is still unverified (any caller the lead suspects of retaining a result).
