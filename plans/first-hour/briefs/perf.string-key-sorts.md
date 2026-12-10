# BUILD BRIEF: perf.string-key-sorts — string-key sorts, quadratic dedupes and per-entity slice/freeze on tick paths become decorate-once sorts, ring buffers and stamp-keyed caches

Lane SIM. Stage 3. First hour false. Priority P2. About 5 hours. movesSim true in shape only: sort order, dedupe outcome, provenance history and every decision value must be identical, so every replay stays exact. dependsOn none. Job row: `perf.string-key-sorts` in `plans/first-hour/jobs-v2.json` (added with this brief; searched — no existing row names the P1/P3–P8 sites; `engine.contact-buffer` and the impulse/massline gameplay rows touch neighbouring files for different intents and are not this job). Cluster: audit P1, P3, P4, P5, P6, P7, P8 (`.devshots/perf-audit-2026-12-07.md`, Sim pattern pass 2). P2 and P9 are excluded: they are in the nine small deletions landing separately, and this brief must not re-do them.

## 1. What the player gets (plain words)

In the thick of a fight — rocks grinding in a gravity well, a volley of seekers splitting across a room, thirty enemies re-deciding at once — the simulation spends part of every tick building little text labels just to sort by them, copying lists just to add one entry, and re-freezing records that did not change. Each cost is small; together, at sixty ticks a second, they are a steady tax on exactly the frames that are already busiest. After this job the same decisions come out in the same order from work that is done once and reused: contacts sort by numbers they already carry, provenance keeps a fixed ring instead of copying its history, and unchanged decisions are replayed without being rebuilt. The fight plays identically and the busiest frames get cheaper.

## 2. What exists today (verified at HEAD, 2026-12-08; every line re-read)

**P1 — reactive-matter contact sort (extends the S4 family; the S4 duplicate itself is a separate small deletion, not this job).**
- `src/matter/reactive/step.js:189-193` `planElastic`: the contact sort comparator builds `` `${a.aId}\0${a.bId}` `` and the same for `b` **per comparison** — at the 128-contact cap that is ~900 string allocations per tick.
- `src/matter/reactive/step.js:199-201`: `[a, b].filter(...).sort(byId)` — three allocations per contact to pick one of two bodies.
- `src/matter/reactive/step.js:45-51` `sortedBodies`/`sortedMachines` are spread-plus-sort; `:136` `sortedMachines(world).filter(...)` runs per tick inside `planFerro`; the step entry calls `sortedBodies` at `:595` and again at `:606` (the audit's S4 observation — the second call's necessity is the deletion job's question; this job's cached snapshot in section 3 makes both calls read one snapshot either way).
- Caller: `src/systems/reactiveMatter.js:607` `stepReactiveMatter(world, stepInput)` per flight tick.

**P3 — impulse provenance slice + freeze per impulse.**
- `src/combat/impulseKernel.js:678-700` builds the frozen provenance record literal; `:703-706` then does `history.slice(...)` + `push` + `Object.freeze(next)` per provenanced impulse.
- Hot caller verified: `src/core/fields/fieldStepAccelerator.js:1516-1522` calls `recordImpulseProvenance` per affected entity per tick, itself with a spread (`...evidence.provenance`) and `Math.hypot` — every body sitting in a provenance-carrying field (gravity wells, boost fields) pays 3–4 allocations per tick; 100 rocks in a well is ~300 allocations/tick.

**P4 — AI decision records re-spread + re-frozen per member per tick.**
- `src/ai/stack.js:787` `function retickDecision(decision, tick, doctrine)`; its replay callers re-spread and re-freeze: `:308` (phased path, with a second spread+freeze at `:329`), `:395` (batch path, second at `:408`), and `clearCachedDoctrineEdges` re-spreads the doctrine at `:820-828`.
- Scale: ~2–3 allocations × ~30 ships × 60 Hz ≈ 5,400 allocations/s even when nothing changed. Cadence: the stack is driven per fixed tick by `src/systems/tacticalAI.js` (imports `TacticalAIStack` at :14).

**P5 — massline def objects rebuilt per tether per tick.**
- `src/combat/attachments.js:366` `masslineDefFor(def, tetherPolicy, automaticBreak)` builds a fresh policy def; `:1147-1148` per tether per tick: `scaleMasslineDefForClass(masslineDefFor(def, { ...activePolicy, break: breakPolicy }, automaticBreak), lineClassIndex)` — the policy spread plus two fresh def objects (the scaler is `src/core/constraints/masslineController.js:295`); the telemetry literal is rebuilt at `attachments.js:1164-1173`.
- The controller then re-normalizes: `src/core/constraints/masslineController.js:80-83` `stepMassline` calls `normalizeDef` (:284), `normalizeRuntime`, `normalizeTelemetry`, `normalizeCommand` per call — the def it normalizes is static per attachment (audit K6 is the same observation from the kernel side; this brief owns the fix once, here, and K6 must not be briefed again).

**P6 — spectrum pose model + public snapshot rebuilt per tick, snapshot computed twice while braking.**
- `src/systems/spectrum/live.js:45-78` `refreshSpectrumBodies`: a fresh `Map` over all bindings (:47), spread-per-occluder (:58), spread-per-reflector (:66), and at `:74-75` a walk of **every combat attachment in the world** per prop per tick (`Object.values(state.combat?.attachments?.byId || {}).some(...)`).
- `src/systems/spectrum/model.js:520-545` `publicSpectrum`: fresh object with `model.log.slice()` and `model.receipts.slice()` (:537-538) plus cloned points per call.
- `src/systems/spectrum/index.js:137` and `:149`: `state.spectrumPublic = publicSpectrum(model)` is computed **twice in one update** when braking (the second overwrites the first, whose work is discarded).

**P7 — reactive contact ingest string key + row spread per tick.**
- `src/systems/reactiveMatter.js:594-597`: `` `${row.tick}:${String(row.aId)}:${String(row.bId)}` `` plus `{ ...row, ... }` per pending contact row per tick. The tick prefix is constant within a step.

**P8 — missile-volley seeker dedupe is quadratic per volley.**
- `src/systems/weapons.js:2306-2316`: `.map((c) => c.id).sort()` at :2310-2312 building the candidate id list, then `seekTargets.includes(id)` inside the candidate loop at :2315 — O(candidates²) per missile fired with the swarmSeekers legendary. Low frequency; included so the pattern leaves the file.

## 3. The design call (made; do not reopen)

Four replacements, each the repo's own idiom, no new framework:
1. **Decorate-once numeric sorts (P1, P7, P8).** Contacts carry (or are assigned at ingest) a numeric pair key — the body's index in the tick's sorted snapshot — so the elastic sort compares two numbers; the ingest dedupe key becomes `tick * 2^32 + pairIndex` arithmetic (ids are monotonic per `engine.ids-monotonic`'s direction; if a site cannot prove id range, key the `seen` set on the counterpart object pair via a nested `Map<a, Set<b>>` instead — pick per site, never a template string). The volley dedupe uses a `Set` filled alongside the array, exactly as the bomb-targeting fix (P2, landing separately) does in its file.
2. **One cached snapshot per step (P1).** `sortedBodies`/`sortedMachines` results are computed once per `stepReactiveMatter` call and re-sorted only when `world.bodies.size` / `world.machines.size` changed since the snapshot (the drain-queue mutation point is where the size can move — re-anchor by the `drainQueue` call at `step.js:609`); both existing call sites read the snapshot.
3. **Ring buffer for provenance (P3).** Per entity, a fixed-capacity ring (capacity = the existing `IMPULSE_PROVENANCE_HISTORY_LIMIT`) with a head index; readers that need the ordered frozen history get a materialized frozen copy **only when they actually read it** — find the readers of `RECENT_IMPULSE_HISTORY` first (`git grep -n "RECENT_IMPULSE_HISTORY\|impulseProvenanceHistory" -- src test`) and keep their returned shape identical. The per-tick write path allocates nothing.
4. **Stamp-keyed reuse (P4, P5, P6).** Decisions: `retickDecision` mutates the tick/doctrine stamps on a retained record when the caller owns it, or returns the prior frozen record unchanged when only the tick moved and no reader compares identity across ticks — the builder must prove which by reading `lastDecisionByEntity` consumers; if identity is load-bearing anywhere, keep the freeze and instead skip the *second* spread (the doctrine-edge re-spread at stack.js:820-828 returns the same frozen doctrine when neither flag is set — it already early-returns unfrozen input, so the frozen re-spread fires only on real edge ticks; verify before touching). Massline: the normalized def is computed once at attachment creation (and on the events in section 6) and stored on the attachment; `stepMassline` trusts a pre-normalized def stamped with the current schema (the `normalizeProfile` identity fast path at `propulsionCatalog.js:552-555` is the model). Spectrum: the public snapshot is computed once per update — the braking path reuses the :137 result unless `applyBrake` actually appended a receipt, in which case it recomputes once; the attachment walk per prop becomes one latched-set built once per `refreshSpectrumBodies` call, not per prop.

## 4. Files owned, and files not to touch

Owned: `src/matter/reactive/step.js`, `src/systems/reactiveMatter.js` (ingest key only), `src/combat/impulseKernel.js` (history storage only), `src/core/fields/fieldStepAccelerator.js` (the :1516-1522 call's spread only, if the ring API makes it free), `src/ai/stack.js` (retick/doctrine paths), `src/combat/attachments.js` (def/telemetry construction), `src/core/constraints/masslineController.js` (normalized-def trust stamp), `src/systems/spectrum/live.js`, `src/systems/spectrum/model.js` (`publicSpectrum` only), `src/systems/spectrum/index.js` (double compute only), `src/systems/weapons.js` (volley dedupe only), plus new focused tests (section 7).

Not to touch: `src/systems/bombs.js` and `src/systems/planetRuntime.js` (P2/P9, the separate deletion/fix lane), `src/matter/reactive/` law logic (only ordering/storage changes), `src/systems/tacticalAI.js` (drives the stack; no edit unless the retick API forces a call-site line), save/load shapes (the provenance ring is in-memory only; if any history is persisted, stop and say so in the report), any golden.

## 5. Steps (each lands alone; the game works after each)

1. **P1 + P7** (reactive sorts and ingest key, one cached snapshot).
2. **P3** (provenance ring; readers' shapes proven identical first).
3. **P5** (massline def once per attachment) — lands before P4 if both are ready, because tethers are player-visible every tick.
4. **P4** (decision replay) and **P6** (spectrum snapshot once) and **P8** (volley `Set`), in any order.

## 6. Stale-output hazard (what goes wrong if a cache is not invalidated, and the event that must invalidate it)

- **Massline def cache (the dangerous one).** The def inputs change on: attachment creation, a Line-class change (`state.lineProgression.classIndex` — the player buying a class mid-flight), a policy/break change on the attachment def, and automatic-break arming. If the cached normalized def survives a class change, the rope keeps the old class's break envelope — the player feels a line that snaps (or refuses to snap) at the wrong load, with no error anywhere. The cache key must be `(attachment, classIndex, policySignature)` or the cache must be invalidated on the line-class writer's event; the test fits a line, changes class, and asserts the next `stepMassline` sees the new envelope.
- **Provenance ring.** A ring that wraps without the reader-visible ordering changing is safe; a ring shared across entities (a module-level ring reused per call) would attribute one body's kick to another — kill attribution and assist chains would credit the wrong actor. The ring is per entity, keyed exactly where `RECENT_IMPULSE_HISTORY` is keyed today, and cleared where that map is cleared (entity teardown — find the delete site and mirror it).
- **Decision reuse (P4).** If a retained decision record is mutated where a reader holds the prior tick's record (combat log, replay capture), history rewrites itself. That is why section 3 makes identity the deciding question and forbids mutation until every `lastDecisionByEntity` reader is listed in the report.
- **Spectrum snapshot.** Reusing the :137 snapshot after `applyBrake` appended a receipt would show the player a scan result one tick stale — acceptable only if receipts are flushed from the same data, which `_flushReceipts(before)` at index.js:147 already handles; the recompute-on-append rule in section 3 is the guard, and the test brakes and asserts the published snapshot contains the new receipt in the same update.

## 7. Tests: add, keep green

Add: `test/string-key-sorts.test.mjs` (or one test file per step where a system's suite already exists — find first): (a) contact order from the numeric sort deep-equals the string-sort order over generated contact sets including equal ids and reversed pairs; (b) provenance: after >capacity impulses, the reader-visible history equals the old slice+freeze result, in order, and attribution (`by`/`kickRoot`) survives the wrap; (c) massline class-change case from section 6; (d) spectrum braking case from section 6; (e) volley: seek targets identical (order included) to the `includes` version over generated candidate sets.

Keep green: `test/reactive-matter-*.test.mjs` (configurations, laws, production, safety), `test/killcam-tape.test.mjs` is not this job; the impulse set (`test/weapon-impulse-consequence.test.mjs`, `test/sfq-b183-impulse-throw-read.test.mjs`, `test/seam-jettison-impulse.test.mjs`), `test/spectrum-cases.test.mjs`, `test/spectrum-geometry.test.mjs`, `test/spectrum-production.test.mjs`, and the massline suite for the def change (at minimum `test/massline-control-lab.test.mjs`, `test/massline-normal-durability.test.mjs`, `test/works-massline-core-wire.test.mjs` — run in calls of ≤8 files).

## 8. Checks (builder boots nothing; heavy checks through the game lock, one at a time)

- `node --check` on every file edited (one file per call).
- Focused tests via `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1`, ≤8 files per call, groups as in section 7.
- `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim` — exact: hash identical before/after. One heavy check at a time.
- Lead after landing: `node scripts/fleet/game-lock.mjs run -- node scripts/engine/behaviour-lock.mjs check` — 17/17.

## 9. Done means (numbers)

- No template-string sort keys or dedupe keys remain on the tick paths: `git grep -n '\${a\.aId}\|\${row\.tick}' -- src/matter src/systems/reactiveMatter.js` prints nothing; `seekTargets.includes` is gone from `weapons.js`.
- `history.slice` + `Object.freeze(next)` is gone from `impulseKernel.js`'s write path; `publicSpectrum` is called at most once per spectrum update unless a receipt was appended; `masslineDefFor` + `scaleMasslineDefForClass` run at attachment events, not per tick (asserted by a counter in the new test, not by reading code).
- Every test in sections 7–8 green; `check:sim` hash identical; behaviour-lock 17/17 by the lead.
- Report in this order: what the player gets, what was checked and the hashes, what is still wrong or unverified (including the `lastDecisionByEntity` reader list that decided the P4 approach).
