# Waste audit 06 — combat, AI, characters

**Scope:** `src/combat/**` (85 js, ~24.8k lines), `src/ai/**` (68 js, ~26.4k), `src/characters/**` (22 js, ~1.7k).
**HEAD:** `87857a047b7` (working tree read; no code changed).
**Read first:** `.devshots/perf-audit-2026-12-07.md` (64 findings) and
`.devshots/waste-audit-2026-12-08.md` (22). Neither is re-reported; where a finding extends one
it says so. `plans/first-hour/jobs-v2.json` checked: `gameplay.del-ai-test-hooks`,
`gameplay.del-bench-setters`, `gameplay.del-dead-combat`, `gameplay.del-tether-legacy` are landed;
`engine.tagged-census` is open (owns the `playerHoldsLine` / per-tick entity-walk family) and
`F9-ONE-BRAIN` is pending (owns the stack rewrite). Findings below avoid those queued surfaces.

**Method:** read the hot-path files in full; for the large AI files read the header, exports,
`update`/`step`/`plan` bodies and scanned the remainder; every file in the three folders was at
least token- and export-scanned, and its importers/callers were traced with `git grep`/Grep.
Coverage ledger at the bottom names the difference.

---

## Ranked findings

### F1 — Combat trace canonicalises every event on the default lean path, for a digest it does not compute
**[Class 1]** `src/combat/trace.js:40-61` (append), `:188-190` (read).

**What:** `appendCombatTrace` runs `isCanonicallyEncodable(raw)` (recursive `Object.keys` walk) and
then `canonicalizeInPlace(raw)` (a second recursive walk with a fresh `Object.keys` array at every
object node) on **every** appended event, even when `combatTraceDigest` is off. The default is off
(`src/core/simCoreFlags.js:128`). With digest off nothing consumes that canonicalised form at append
time: `readCombatTrace` re-canonicalises its output anyway (`trace.js:189`), and the in-src gameplay
readers (`aiFireIntent.js:641`, `activityRuntime.js:595`, `aiPorts.js:2041`,
`sg03ActionPort.js:225`) read fields directly.

**Proof:** lean-path test `test/sim-waste-trace-digest.test.mjs` already says "the eager JSON-encode
+ FNV digest only runs when a golden/differential arm asks for it"; it still leaves the two
canonicalisation walks unconditional. `git grep combatTraceDigest` shows one default `false`, one
opt-in script.

**Scale:** every `damage.routed`, `physics.impulse`, `status.*`, `action.*`, `attachment.*` event.
A wave appends several per tick; `damage.routed` alone carries `origin`, `channels`, `before`,
`after` (4 nested objects). Two full walks + key arrays per event; hundreds of short-lived arrays per
second in a brawl, on the sim worker.

**Convergence:** when `digestOn` is false, push the raw event (skip both walks). Keep the eager path
byte-identical when the flag is on. `readCombatTrace` already provides canonical output; any script
that needs canonical stored events can call `canonicalize`.

**Risk:** low-medium. Scripts that read `state.combat.trace.events` directly (`check-47a-*`,
`sf-sim-cli`) may see unrounded floats; they compare fields, not bytes, and `check-combat-grammar`
sets the flag on. Run those checks.
**Guard:** extend `test/sim-waste-trace-digest.test.mjs`: on the lean path, append an event with a
value that canonicalisation would change (e.g. `-0` or `1.23456789`) and assert it is retained
unmodified; digest-on test stays exact.

---

### F2 — `sumChannels` allocates via `Object.values` on every damage channel sum, 5–7× per routed hit
**[Class 1]** `src/combat/damage.js:1325-1329`; call sites `:215`, `:346`, `:349`, `:531`,
`:1221`, `:1231` (helper use).

**What:** the file's own comment (`:1200-1206`) says the `*Into` helpers removed "~6 transient
channel objects per call"; the remaining `sumChannels` still does
`for (const amount of Object.values(channels || {}))`, minting a fresh 5–6-element array each call.
It is called for the raw total, the held-body grip read, the pre-gate emptiness test, the subsystem
share, armour-flat scaling, overflow proportional add, and the periodic-status path.

**Proof:** `git grep -n "sumChannels(" src/combat/damage.js` — seven call sites; every one passes a
plain channel record whose key order is the catalog `channelOrder`.
**Scale:** per accepted hit, 5–7 arrays of 5 strings. At 10 hits/s = 70 arrays/s; a wave with
several shooters and splash can be several hundred/s. Small objects, but it is the exact garbage the
surrounding comment claims to have removed.
**Convergence:** iterate `for (const key in channels)` (zero allocation, insertion order equals the
channel order) or pass `channelOrder` and loop that. Arithmetic and float order unchanged.
**Risk:** none (same iteration order; `Object.values` on a null-prototype record still yields own
keys). **Guard:** unit test that `sumChannels` equals an ordered sum for each catalog channel order;
existing damage/replay tests.

---

### F3 — The attachment ordered-view cache is bypassed on the default (worker) lane, so every pass re-sorts the whole roster
**[Class 1/4]** `src/combat/attachments.js:406-426`.

**What:** `orderedAttachments` deliberately caches `orderedCache` / `activeCache` by
`attachments.revision`, but the first branch is
`if (context.simLane === 'worker' || !Number.isSafeInteger(revision))` and returns
`Object.values(map)` + `rows.filter(isActiveAttachment)` + `.sort(byId)` on every call. The
authoritative simulation runs in the worker by default (`src/core/simLaneMain.js:310-380`; `main`
is the escape hatch), so production always takes the uncached branch.
**Proof:** `simLaneMain.js` comment "worker lane serves by default"; the cache branch is only
reachable on `?simLane=main` or a non-integer revision. `git grep orderedAttachments` shows it is
called from `reconcilePhysics` (which calls `breakOrphans`), the recreate loop,
`updateTelemetryAndBreak`, `listForEntity`/`listControlledBy` on destroy, and `create` aim checks.
**Scale:** 3+ full map materialisations, filters and sorts per tick while any tether exists. With
20 attachments that is ~60 short arrays and 3 sorts/s × 20; with 40 (fleet/raid) it doubles. The
cache exists and is never used in the shipped lane.
**Convergence:** key the cache on `container.revision` in the authoritative realm; keep the live
read only for the presentation facade whose mirror merges rows in place (add an explicit
`context.presentationFacade === true`, or have that facade publish a revision). The comment already
names the facade as the reason; the condition tests the wrong realm.
**Risk:** medium — the facade's repeated revision after a restore is the correctness case; keep that
path live and cover it with a test.
**Guard:** a test that two consecutive calls with an unchanged revision return the same arrays and
do not call `Object.values` (wrap/spy); a facade test with merged rows still sees live membership.

---

### F4 — HUD status chips rebuild the fitted-modifier signature (and allocate sets/maps per weapon) on every target, every frame
**[Class 1]** `src/combat/contactClassifier.js:162-188`; caller `src/ui/targetPanel.js:1374`.

**What:** `fittedExploitedStatuses` has a `WeakMap` cache keyed by a string, but it builds that key
first: for every fitted weapon it calls `collectAttackModifiers` → `attackModifiersFromFit`
(`adventureAttackReaders.js:42-67`: a `bag` array, a `seen` Set, `normalizeModifierStacks` with a
Map and array), then `.map(row => ...).join(',')` and concatenates. Only after that does it compare
`cached.key === key`. When unchanged it returns the cached Set but has already paid for the entire
fit analysis.
**Proof:** `targetPanel.js:1374` calls `exploitableStatusChips(state, t)` for the selected target
from the per-frame panel update; `exploitableStatusChips` calls `fittedExploitedStatuses` on every
call (`:198`).
**Scale:** per frame per target: one bag + Set + Map + arrays per fitted weapon (typically 2–4), plus
the signature strings. ~60 × 3 × 5 = ~900 short-lived objects/s while the panel is open, for a
result that changes only on refit.
**Convergence:** stamp a `weaponsFitRevision` where fittings/run perks are written (the same
"volatile input carries a revision" contract as `ui-hud.feed-change-stamps`) and key the cache on
`(player weapon array identity, fitRevision)`. The expensive compile stays behind the cache.
**Risk:** low; the one writer of fittings must bump the stamp. A missed bump shows a stale chip,
which the test below catches.
**Guard:** test that two calls with unchanged fittings return the same Set object and allocate no
modifier bags; mutate the fit and assert the Set changes.

---

### F5 — `state.combatRuntime.quietLatched` has two writers and no reader; `postPhysicsQuietSkipped` has one writer and no reader
**[Class 2/4]** `src/combat/kernel.js:30-38`; `src/systems/combat.js:84-87`.

**What:** both the combat kernel and the registered combat system publish a quiet-latch boolean into
the same `state.combatRuntime` bag, every tick. The kernel also writes `postPhysicsQuietSkipped`.
`git grep` across `src test scripts tools` finds no read of `combatRuntime.quietLatched` or
`combatRuntime.postPhysicsQuietSkipped`; the readers named `quietLatched` belong to other bags
(`tacticalAiRuntime`, `fieldsRuntime`, `countermeasureRuntime`). So two owners write one field that
nobody reads, and whichever system runs later wins.
**Proof:** grep output for `quietLatched` shows the two writers plus unrelated bags; no
`combatRuntime.quietLatched` read. The kernel's own latch decision uses its closure `quietLatch`,
not this field.
**Scale:** one state write per system per tick (2/tick), plus a `{}` creation if absent; the real
cost is the false single-writer contract — a future reader would silently see the combat system's
value, not the kernel's.
**Convergence:** delete both mirror writes. If a probe needs the kernel latch, expose one
`__SPACEFACE_DEV__`-gated field with one owner.
**Risk:** none to gameplay if no reader; verify no external state dump consumes it.
**Guard:** a tick test asserting neither key exists; grep ratchet.

---

### F6 — Field repair arms a subsystem transition without waking the kernel quiet latch, delaying the re-enable up to 0.5 s
**[Class 4]** `src/combat/subsystems.js:294-318`, `src/combat/kernel.js:251-266`,
`src/systems/combat.js:1428-1432`.

**What:** `combat.update` calls `kernel.stepPlayerFieldRepair()` every fixed tick; that calls
`stepFieldRepair`, which calls `repairSubsystem` and `scheduleSubsystemTransition` directly. None of
those paths call `noteCombatPrePhysicsWake`. On the next tick `kernel.prePhysics` sees the armed
`quietLatch` and returns at `:251-266` **before** `applyPendingSubsystemTransitions`; only the
0.5 s `COMBAT_PREPHYSICS_QUIET_RESCAN_S` reopens the walk. `combatRuntimeBusy()` checks
`pendingTransition`, but the latch early-return runs before that check.
**Proof:** the kernel's wake set is explicit and every other mutator uses a wrapper
(`kernel.js:105-145`, `:422`, `:522`); `repairSubsystem` has no wake. `stepFieldRepair` is the only
caller that mutates destroyed state outside the wrapper path.
**Scale:** player hull, only while a field-repairable subsystem is destroyed and healing; the
re-enable lands 0–0.5 s late, and the pending count stays non-zero across the latch window.
**Convergence:** have `scheduleSubsystemTransition`/`repairSubsystem` call the kernel's wake hook
(one owner: pass a `noteWake` callback in the context), or include
`pendingSubsystemTransitionCount > 0` in the latch early-return test. The first is the existing
pattern.
**Risk:** low; waking only re-runs the normal walk.
**Guard:** arm the latch, field-repair a zeroed drive, tick once, assert `effectiveDisabled === false`
and the pending count is 0; `check:sim` exact.

---

### F7 — Every AI update builds the public `squads` result (frozen rows + directive arrays) for scripts only; the game reads only `decisions`
**[Class 6]** `src/ai/stack.js:247-292`, `:449-458`.

**What:** `TacticalAIStack.update` builds `squads.push(freeze({ squadId, tick, tactic,
focusTargetId, directives: freeze([...squadResult.directives.values()]) }))` for every squad on every
update. No `src` file reads `result.squads` (only `result.decisions` at
`src/systems/tacticalAI.js:943,949` and `lastResult.decisions` in the save); five bench/probe
scripts read it (`check-sg06-ai.mjs`, `check-depth-program-k1-behavior.mjs`, `sf-sim-cli.mjs`, ...).
**Proof:** grep `result.squads` in `src` = zero; in `scripts` = those probes. `inspect()` already
exposes `commander` state (`stack.js:477`), so the projection can move there.
**Scale:** per squad per tick (production ~1–3 squads, 60 Hz): one wrapper object + one directive
value array, plus the freeze walk. It is a probe-only allocation on the shipped think path, the
same class as the owner's "delete test hooks from shipping paths" rule (W7 family, but this seam is
not named there).
**Convergence:** remove `squads` from the update result; move the row projection into `inspect()`
(derive from `lastSquadResults`) and update the five scripts to call `inspect`. If a script needs
per-tick history, add an explicit debug collector behind `__SPACEFACE_DEV__`.
**Risk:** low-mechanical; scripts must move in the same change.
**Guard:** a test that `update()` returns decisions (and director/telemetry) only; scripts use
`inspect`; `check-sg06-*` stay green.

---

### F8 — AI stack mints a synthetic owner record and a fresh options object per active member per tick just to ask the scheduler
**[Class 1]** `src/ai/stack.js:587-611`.

**What:** `_sleepInactiveMembers` builds `const owner = { id, isPlayer, team, alive, pos, ai:
{ combatant, passive }, activity }` and an options literal
`{ playerId, playerTeam, origin, authorityRadius, sleepPeriodTicks, activePeriodTicks,
nearPeriodTicks }` for every selected member, then calls `shouldOwnerThink(tick, owner, {...})`.
`shouldOwnerThink` only reads those fields synchronously; it retains nothing
(`src/core/activityScheduler.js:132`).
**Proof:** `stack.js:591-608`; scheduler code confirms read-only. The stack already keeps every
other per-tick scratch (`orderedMemberScratch`, `seenMemberScratch`, `perceptionsByEntityScratch`).
**Scale:** production batch is 3 members/tick (`tacticalAI.js:416-426`) plus urgent members; two
objects per member → ~360 objects/s idle, more in a fight. Small but pure nursery churn on the
hottest AI path.
**Convergence:** retain one `sleepOwnerScratch` and one `sleepOptionsScratch` on the stack; refill
the fields before each call. The scheduler's contract is "read now", so no copy escapes.
**Risk:** none if the scheduler does not retain; it does not.
**Guard:** an allocation-free repeat call test (or a spy that asserts the same owner object identity
is seen); `check:sim` exact.

---

### F9 — Characters: seven copies of the same "drift home through the impulse membrane" law
**[Class 3]** `src/characters/bellhopRules.js:61`, `bouncerRules.js:50`, `gravediggerRules.js:71`,
`holdfastRules.js:82`, `lamplighterRules.js:83`, `quillRules.js:48`, plus the same spring in
`mopRules.js:60`/`receiptRules.js:46` (`*SteerDeltaV`). Solstice/ravel use a different servo, not this law.

**What:** each copy is "if distance > leash return `(dir*speed - vel)`; if inside half the leash and
moving, brake; else null", with body constants only. Gravedigger already delegates to its own
`SteerDeltaV`; the others repeat the body.
**Proof:** `git grep -n "DriftHome\|SteerDeltaV" src/characters` — the seven bodies differ only in
default leash/speed and one `d < leash * 0.5` vs `d <= leash` boundary.
**Scale:** ~7 × 12 lines, pure duplication; a change to the membrane contract (e.g. a station-keeping
deadband or a zero-speed guard) must be made seven times. Not a per-frame cost today.
**Convergence:** one leaf `driftHomeDeltaV(entity, post, { leash, speed, brakeInside = leash / 2 })`
in a characters motion module; each named rule becomes a one-line wrapper preserving its authored
constants. Do not fold `boundedServo` (different gains/semantics) or the player `playerHoldsLine`
family (queued in `engine.tagged-census`).
**Risk:** low; constants stay per character; test each returned vector at leash boundary.
**Guard:** a table test over each character's defaults: outside / inside / at rest.

---

### F10 — Duplicate/dead branches and helpers left by refactors
**[Class 2]** Four mechanical deletions.

1. `src/combat/damage.js:376-396` and `:403` — the **second** `if (!packet.flags.allowAnyTarget &&
   !verbAcceptsType('damage', target.type) && ... ) return rejected('target_not_damageable', ...)` is
   unreachable: the first block has the identical predicate and returns unconditionally after
   optionally scheduling gravity marks. Proof: byte-identical conditions; no writes to `target`,
   `packet.flags` or any helper input between them. (The landed `gameplay.del-dead-combat` says it
   removed a `damage.js:403-404` duplicate guard; the duplicate is still at HEAD, so re-anchor the
   delete.)
2. `src/ai/sg03ActionPort.js:159-160` — the same
   `if (capabilities[capability] === false) return { ok: false, reason: 'disabled:' + capability };`
   appears twice consecutively inside the `requiresCapabilities` loop.
3. `src/combat/damage.js:1193-1198` (`applyArmorFlat`) and `:1319-1323` (`scaleChannels`) — private
   allocating helpers; `applyArmorFlat` has no caller (only `applyArmorFlatInto` is used), and it is
   `scaleChannels`' only caller. 26 lines of dead private code.
4. `src/ai/sg03ActionPort.js:277-280` `escapeAlignment` and `src/combat/attackLineage.js:297`
   `lineageRecordKey` — name census: declaration only in the whole repo (no caller, no internal use).

**Proof:** grep per name; the duplicate conditions are literal. **Scale:** context only; the
unreachable branch is also a misleading second damageability policy that a future edit could make
live in only one place. **Convergence:** delete the four blocks; no caller moves.
**Risk:** none. **Guard:** `node --check`, focused damage/action tests; `check:sim` exact.

*(Not re-proposed here: `combat/subsystems.js countTurretsLost/destroyTurret` — already named in
W6/W21 — and the global 652 dead-export census.)*

---

### F11 — Every AI fire authorisation scans the station list and re-mints station bubble rings
**[Class 1, extends E4]** `src/ai/engagementAuthority.js:182`, `:636-681`; `src/data/stationBubbles.js:59-77`.

**What:** `authorizeAIEngagement` calls `protectedStationAt(state, target)` for every non-arena
authorisation. That calls `stationEntities(state)` (filter/spread fallback) and, per lawful station,
`bubblesFor(station)` (4 fresh ring objects + a container) plus `Object.freeze` of the protection
record, even when the pair is nowhere near a station and even for AI-vs-AI shots. Callers:
`aiFireIntent.js:166` (per armed shooter), `aiPorts.js:1037,1100` (queued action commit),
`packBrain.js:857` (per pack member think), `counterplay`, `kilnback`, `lastArgument`.
**Proof:** `bubblesFor` is a pure function of `dockRadius/size/factionId` and allocates on every call;
the prior audit E4 named the player-shot path but not this AI authorisation path.
**Scale:** 3 due members/tick × 1–3 lawful stations → 12–36 ring objects/s minimum; a pack of 8
near a station/raid is ~8× that per think wave. The radius set never changes while the station lives.
**Convergence:** memoise bubbles per station record (identity + `dockRadius/size/faction`) or per
sector id, and do the cheap `dx²+dz² > maxRadius²` gate before building anything. Share the same
memo with E4's player-shot path (one station-bubble cache, not two).
**Risk:** low; radii are static; revalidate `stationId/factionId` on the memo.
**Guard:** AI-at-ring-edge allow/deny test; a repeat-authorisation test that returns the same frozen
record/bubbles.

---

### F12 — Orbit-node step allocates receipt arrays, candidate maps and filters, and sorts the node list every tick
**[Class 1]** `src/combat/orbitNodes.js:237-282`, `:288-305`.

**What:** `applyOrbitContacts` allocates `events`, `ignored`, `list = targets.map(asCandidate)`, a
filtered `nodes` array, an `inRange` array per node and an `ordered` array from `selectTargets`, then
`sortNodes` mutates/sorts `world.nodes` on every step. `stepOrbitWorld` sorts again at the end.
**Proof:** the system runs per fixed step while any orbit node lives; no early-out exists for
`world.nodes.length === 0` or `targets.length === 0`.
**Scale:** 8-node cap, 60 Hz, only while an orbit weapon is deployed — niche, but every tick is pure
garbage even when no target is in range.
**Convergence:** early-out when the world has no nodes or the target list is empty; keep
`events`/`ignored`/`inRange` scratch on `world` (the module already owns `world`); sort only on
spawn/removal, not per step (`sortNodes` is only needed for deterministic iteration).
**Risk:** low; receipts are consumed synchronously by `orbitNodeRuntime`/render.
**Guard:** existing orbit-cryo tests; a test that an idle orbit world allocates no arrays per step
(identity of returned arrays).

---

### F13 — Target truth is projected 6+ times per presented frame, and each projection resolves the tether target twice
**[Class 1]** `src/combat/targetTruth.js:149-150`; HUD call sites `src/ui/hud.js:3903,4094,4936,5077,5535,5798`,
`src/ui/targetPanel.js:544`, `src/render/selectionSigil.js:136`.

**What:** `projectTargetTruth` calls `resolvePlayerGunTarget(state)` (which itself calls
`tetheredGunTarget` + `lockedHostileBody`) and then calls `tetheredGunTarget(state)` again (`:150`).
Each of the six HUD modules holds its own `createTargetTruth()` record and re-runs the full
selection/identity/cloak/hostility projection in the same frame.
**Proof:** call-site grep; `resolvePlayerGunTarget` definition `autoTargetMode.js:92-94`.
**Scale:** ~7 projections/frame × 2 tether resolutions + selection recycle/cloak checks. Cheap per
call but repeated, and the duplication is structural (a new HUD panel adds another).
**Convergence:** compute one projection per presented frame in the frame owner (or memo on
`(state.tick, selectedId, selection generation, fit revision)`) and let the modules read the shared
record; at minimum have `projectTargetTruth` keep the tether result from `resolvePlayerGunTarget`.
**Risk:** low; the record is already caller-owned and all fields are overwritten.
**Guard:** test that the same state produces identical projections and that the second call in a
frame does not re-resolve (spy/count).

---

## Convergence shortlist (ordered by benefit ÷ risk)

1. **Lean trace append** (F1): one flag gate; removes two recursive walks from every combat event.
2. **Attachment ordered view** (F3): use the revision cache in the authoritative realm; 3+ full
   roster passes/tick become zero on the stable path.
3. **Channel sum without `Object.values`** (F2): one loop; deletes the last per-hit channel arrays.
4. **Fit revision for status chips** (F4): one stamp; removes per-frame fit analysis from the HUD.
5. **Field-repair wake** (F6): one wake call; removes a up-to-0.5 s re-enable delay.
6. **Delete the two dead quiet-latch mirrors** (F5): one owner, no false state.
7. **Move `squads` result to `inspect()`** (F7): removes a probe-only per-tick build from the AI.
8. **Scratch owner/options in `_sleepInactiveMembers`** (F8): allocation-free scheduler call.
9. **One drift-home helper** (F9): seven copies to one; no behaviour change.
10. **Station-bubble memo for AI jurisdiction** (F11) and **orbit scratch/early-out** (F12): both
    reuse an existing static input; E4's memo can be the one cache.
11. **Mechanical deletions** (F10) plus the export-surface trim (F14).

---

### F14 — 193 exports in scope have no reader outside their declaring file (extension of W6, inventory only)
**[Class 2/5]** All three folders; clusters: `masslineTargetScoring` (14 constants/helpers),
`opticField` (rekindle helpers + constants), `hullScars` (band constants), `cryoLock`, `turretSubsystems`,
`combat/chainKills`, `ai/reflexes` constants, `ai/fodderCohort` weights, `ai/maneuver` tuning,
`ai/tensionWindow`, `ai/ventPress`, `characters` three (`redKiteSegmentDistance`, `spinOf`,
`shepherd12PatrolPoint`).

**Proof:** export census (every `export function|const|class` in the three folders) against all
`src test scripts tools` tokens: 193 names have zero occurrence in another file. Most are used
**inside** their own file and merely exported; only a small set are declaration-dead (F10.4 names,
plus the already-known `subsystems` pair). Do not bulk-delete on the census alone.
**Scale:** context/public-surface only; ~1.5k lines of declaration surface, most of it running
normally. This is an extension of W6, not a second count of it.
**Convergence:** drop `export` for internal-only symbols; delete the declaration-dead few; keep the
census as a baseline that only shrinks. **Risk:** low; a dynamic string reference would be missed —
check the top clusters by hand. **Guard:** `scripts/check-dead-exports.mjs` (W6) scoped per folder.

---

## Suspicions (unproven; effort-capped)

1. **F3's worker bypass may be a deliberate facade guard.** The comment says "presentation facade
   merges combat rows in place. Its worker's revision can repeat across a restore" — confirm which
   realm owns that facade before changing the condition; the authoritative worker's revision is
   trustworthy (it increments in `noteAttachmentRosterChanged`).
2. **F10.1's duplicate guard may be a bad merge.** `git log -L` the block before deleting; the landed
   `gameplay.del-dead-combat` brief says a duplicate guard was already removed at these lines.
3. **F5 may have an external state-dump reader.** `window.SF.state` probes could read
   `combatRuntime.quietLatched` generically; grep found none, but a capture tool could.
4. **F4's cache key may be defensive.** Fittings can mutate in place; identify the one writer before
   replacing the signature with a revision.
5. **`squadFrame.assignTokensAndLanes`** (`src/ai/squadFrame.js:783-806`) builds `defaultMap`,
   `closeSockets`, `holders` and two filter arrays per squad per tick even when the phase is not
   attacking. Small (1–3 squads); fold into the same scratch pass if F7 lands.
6. **`tetherWebs.tickArcWires`** (`src/combat/tetherWebs.js:168-202`) walks every attachment every
   tick to find `arcWire` rows; a `hasArcWires` counter on the attachment roster would early-out.
7. **`bossArmorPlates.lineClassMultiplier`** (`:132-137`) allocates an 8-key `TABLE` object per call
   while a player pulls a plate. Move it to a module constant; negligible alone.
8. **AI perception cache across recycled ids.** `perceptionCache`/`lastDecisionByEntity` are
   forgotten on roster removal; verify the same-id replacement path (entity:spawned) also calls
   `forgetEntity`, or a recycled hull can inherit a stale sensor frame. Not proven.
9. **Files not line-read in full** and therefore not certified: most small AI modules (`gunnery`,
   `lootSweep`, `podHunt`, `pdScreen`, `tension*`, `enemyMind/*`, `counterplay/*`, `specialistPlans`,
   `swarmSpecialistRuntime`, `tacticalRuntimeSave`) and the small pure combat helpers
   (`attackChain/Lineage/Payload/Propagation`, `capital*`, `cryoLock`, `thermalShock`,
   `projectileFlight`, `masslineReleaseGeometry`). Their exports and callers were scanned; a
   line-level finding could still hide there.

---

## Clean bills (read, no waste found)

- `src/combat/lineOfSight.js` — scalar allocation-free geometry, occluder plans memoised by index
  version/collides epoch, per-witness-pass dressing cohort, spatial buckets. Exemplary.
- `src/combat/kernel.js` roster path — index-lane version + revision + tick triple, retained source
  scratch, sorted-cache short-circuit; quiet pre/post walk logic is sound apart from F5/F6.
- `src/ai/perception.js` — production `freezeResults:false` uses `liveSnapshot` with reused
  contact/snapshot arrays; contact-key cache is bounded; no per-refresh object churn.
- `src/ai/fodderCohort.js` and `src/ai/pack/packBrain.js` — typed-array grids, mass scratch slots,
  stable-id membership; no per-member allocation found in the step bodies.
- `src/ai/squad.js` / `squadFrame.js` — scratch maps/sets, cached contact merges; only the small
  `assignTokensAndLanes` residue above.
- `src/combat/persistence.js` — one save schema, durable entity refs, generation re-stamp, bounded
  pending-Ceres handling; no migration or load waste found. `COMBAT_SAVE_SCHEMA_VERSION` is
  exported but only used in-file (part of F14).
- `src/characters/**` rule purity — no state, bus, DOM, wall clock or `Math.random`; only F9's
  duplication. `playerHoldsLine` copies are already queued in `engine.tagged-census`, not re-proposed.
- `src/combat/statuses.js` quiet-empty path and due scratch; `autoTargetMode` marker reuse;
  `pylonShieldQuery` `hasBlockingPanels` early-out; `impulseKernel` WeakMap provenance/assist memos
  (P3's history allocation remains the known open item, not re-reported).

---

## Coverage ledger

Status: **R** = read in full; **H** = header/exports plus update/step/plan and hot sections read,
remainder scanned; **S** = every file token-scanned for exports, plus importer/caller tracing; not
line-certified.

| Folder | Files | R | H | S |
|---|---:|---:|---:|---:|
| `src/combat` | 85 | 28 | 4 | 53 |
| `src/ai` | 68 | 8 | 7 | 53 |
| `src/characters` | 22 | 22 | 0 | 0 |

**R combat:** `kernel`, `damage`, `attachments`, `statuses`, `runtime`, `actions`, `playerDefeat`,
`persistence`, `opticField`, `aimPoint`, `targetIdentity`, `targetTruth`, `autoTargetMode`,
`attackHit`, `lineOfSight`, `physicalEffects`, `subsystems`, `trace`, `targetSelect`,
`tetherFireControl`, `contactClassifier`, `adventureAttackReaders`, `stuntWitnesses`, `tetherWebs`,
`orbitNodes`, `hullScars`, `bossArmorPlates`, `shockwaveSweep`.
**H combat:** `impulseKernel` (1–1003), `masslineTargetScoring` (gate/rank/stabilize/tail),
`pylonShieldQuery` (mirror/relation half), `attackSpec` (top + compile/digest).
**R ai:** `stack`, `engagementAuthority`, `fireDiscipline`, `reflexes`, `shipDecision`,
`sg03ActionPort`, `perception`, `trace`.
**H ai:** `maneuver` (plan/steering goal), `combatDoctrine` (update/phase/snapshot),
`squadFrame` (step/phase/slots), `fodderCohort` (step/detect/steer), `pack/packBrain` (step/think),
`squad` (update/tactics), `ambientPredation` (entry/maintenance).
**R characters:** all 22 rule files (bracket, ravel, rubric, solstice, ruckus, redKite, docket,
holdfast, mop, receipt, bellhop, bouncer, shepherd12, gateThree, gravedigger, kessler, lamplighter,
quill, rook, slate, tallyho, tare).

**Not measured:** frame time/GC on the T4 (house rule); this is static evidence plus caller tracing.
**Queued work respected:** S1/S2/A3/A4 (tagged census), P3/P4/P5 (AI/massline allocations),
W5/W6/W19 (run gate, dead exports, numericParity) are not re-proposed. The third `numericParity`
copy in `src/combat/shockwaveSweep.js:212` was noted for W19's migration but is not a separate
finding.
