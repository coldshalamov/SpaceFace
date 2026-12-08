# Runtime hot paths — cross-cutting pass, third sweep (2026-12-08)

**What this is.** The runtime-waste lens over the paths the first two audits did not own: registered
systems, UI frame work, feature runtimes, save/load, data-driven loops, event dispatch, order and
validation passes, and the worker/main boundary. **Read first:**
[`00a-perf-audit-2026-12-07.md`](00a-perf-audit-2026-12-07.md) (64 findings) and
[`00b-waste-audit-2026-12-08.md`](00b-waste-audit-2026-12-08.md) (22 findings). Neither is re-reported
below. Where a finding extends one of their families it says so and links the ID.

**Method.** Trace every candidate from its real entry point (fixed-step queue, rAF frame, event
registration, save boundary) to the cost in the live working tree at `d14ea468379` (scripts dirty,
`src/` clean). `git grep`/Grep only; no boot, no capture, no probe, no test suite. Counts are
static visit/allocation counts per tick/frame/impact, never milliseconds. A "clean bill" below means
the path was read, not that it was measured.

---

## 0. Coverage ledger

Code: **C** = swept, clean bill; **F** = finding(s), IDs; **Q** = already queued in
`plans/first-hour/jobs-v2.json`; **—** = no surface.

| Entry point | What was traced | Verdict |
|---|---|---|
| Fixed step | `authoritativeSimStep.js:44` → `postInputPartitions` → `updateQueueForThisStep`; TABLE/NEAR/CALENDAR partition (`catchupPolicy.js`, `runtime/authoritativeSystemManifest.js:564-724`) | C except F1-F5, F10, F12-F13 |
| Core | `coreSystem.js` `preStep` / `lifetimeSweep`; entity index; activity classification | C |
| Registered systems | Every 60 Hz owner with a per-tick loop was scanned for full-list/attachment/string work; representative owners read line-by-line across combat, ordnance, attachments, world, law, npcJobs, traffic, plants, swarm | F1-F5, F7, F10, F13 |
| AI | `tacticalAI.update` → `stack.update` → `aiPorts` roster/sensor/attachment paths | C except F3 (and F1 convergence) |
| UI frame | `presentationRunner.frame` → `uiRoot.frame` → `hud.frame` → orrery adapter, HUD instruments, marker canvas, prompt deck, comms, logbook | C (no new finding; U1-U6 accepted) |
| UI screens | Open-screen 18-frame refresh, station/market/contracts/black-flag signatures, save/load screen | C (signatures are low-frequency; no finding promoted) |
| Feature runtimes | Pro-experience browser driver, breakwater, cinderglass, industrial disasters, counterweight, salvage tender, shipbreaking, rig workshop, derelict, towjaw, storm chase | F8, F9, F11; E5 family extended |
| Save/load | `saveSystem.update` gate, serializer boundaries, journal, restore, worker protocol, card projections | C (W11/W22 own the twin risk; no new runtime waste) |
| Event dispatch | `eventBus.emit` / `emitAll` / snapshot / deferred / presentation queue / impact fan-out | C structure; F6 is breadth |
| Order/validation | Manifest validation, clock declarations, run-gate validators, condition passes, execution-order contracts | C (W5 already owns the run-gate duplication) |
| Data-driven loops | `plantsRuntime` doors/hub/stride; encounter tick drivers; special500/moralMemory read passes | C except F7 |
| Worker/main boundary | `laneSimulationService` vitals/diff, `simLaneMain` reply ownership, `leanTransport` non-SAB lane | C — accepted first-audit clean bill; not re-opened |

---

## 1. Ranked findings

Ranked by (player-felt benefit × confidence) ÷ (removal risk + migration size). F1-F6 and F10 are
default-route or every-fight work; F7-F9 and F11-F13 are conditional but cheap to remove.

### F1 — `rockCore` rebuilds the whole line census, a `Set` and a mapped array every tick for a rating that only moves on attachment/link events  [class 1; TABLE 60 Hz]
`src/systems/rockCore.js:124-141` (`update`), `:49-65` (`playerLineBodies`).

**Proof.** Every fixed tick, `playerLineBodies` walks *every* entry in `state.combat.attachments.byId`
(active or not, NPC tows included) to find the player's endpoints; then `:133` allocates
`new Set(bodies.map(...))` and `:138-139` re-sums tonnage. The rating, tier and camera scales only
change when an attachment is created/cut or a flail link is added/released — events the attachment
roster already counts.

**Scale.** Every Adventure flight, 60 Hz: with `A` attachments that is `A` visits + one array + one
`Set` per tick (`60A` visits/s, `120` throwaway objects/s) even while the player has no line. At
30 attachments: 1,800 attachment visits/s and 120 container allocations/s for an answer that usually
does not move. In a busy fight the `byId` walk also visits every NPC tow.

**Convergence.** Cache `{ratingT,tier,lineBodies,throwCable}` on
`state.combat.attachments.revision` (`src/combat/runtime.js:62-64`, bumped on create/cut/prune at
`src/combat/attachments.js:546,673,706`), plus the flail link list (event-driven). Recompute only when
that revision or the flail membership changes; `rc.ratingT` etc. remain the same owned fields.
This is the one attachment-census read the kernel can serve once per revision — see
[Convergence 1](#2-convergence-shortlist).

**Risk.** `revision` deliberately ignores reel/telemetry updates, which the rating also ignores — so
the gate is exact. A flail link can change outside attachment events; keep the explicit link-change
invalidation. **Guard:** a test that creates, reels, cuts and re-creates a line and asserts the
rating recomputes only on create/cut; `check:sim` exact (derived state is not saved separately).

### F2 — `collisionConsequences` pays an `Object.values` of the whole attachment map plus a `Set` every flight tick, unconditionally  [class 1; TABLE 60 Hz]
`src/systems/hullFracture.js:76-97` (`protectedPlatingIds`), called from
`src/systems/collisionConsequences.js:162` → `holdAttachedPlatingLifetimes` (`hullFracture.js:108-118`).

**Proof.** `protectedPlatingIds` starts with `const ids = new Set()` and then
`Object.values(state.combat?.attachments?.byId || {})` — materialising an array of every attachment
before the ordinary flight update does anything with consequences. The result only lets
`holdAttachedPlatingLifetimes` skip TTL decay for the endpoints of the few live lines. With no lines
and no plating the work is still done, and the empty `byId` still produces an empty array + `Set`.

**Scale.** Every flight tick: one object array of all attachments + one `Set` + a handful of
player-mirror reads; at 30 attachments 1,800 array element copies/s and 120 containers/s. The
function runs even when the player is nowhere near a wreck or a line.

**Convergence.** Walk `for (const key in byId)` and add only `state === 'active'` endpoints (no
array), and gate the whole call on `attachments.revision` + the player-mirror fields it also reads
(`miningTargetId`, `tether`, `remoteMassline`). The existing kernel `listForEntity(player.id)` is the
right way to get the player half; a small cached endpoint `Set` covers the NPC tows the comment calls
out. **Risk:** the attachment `revision` must bump on every active-state change (it does at
`attachments.js:546,673`); the mirror fields are outside it, so include them in the cache key.
**Guard:** a test that creates an NPC tow and a player line, advances a wreck TTL, and asserts the
plating is still held; another that cuts it and asserts the TTL resumes.

### F3 — `aiPorts` rebuilds an O(n) string roster key with a `JSON.stringify` per hull every tick, then compares it to itself  [class 1; aiSlot on the primary tick]
`src/systems/aiPorts.js:697-708` (quiet live path), `:2292-2311` (`liveRosterMembershipKey`),
`:2351-2369` (`profileSignature`, `JSON.stringify` at `:2362`); caller
`src/ai/stack.js:167-169` from `src/systems/tacticalAI.js:910-934`.

**Proof.** The comment at `:697-699` says the retained roster avoids "rebuilding rosterSignature
strings every tactical tick" — but the key that decides whether to retain is itself built from
scratch every tick: per candidate it does `String(...)` for doctrine/faction/squad/formation, joins
spacing/bound/role/doctrine, `caps.join('+')`, and `profileSignature` joins 13 values including
`JSON.stringify(value.firstFireAgainst)`. The key is usually byte-identical, and the retained roster
then refreshes mutable fields in `refreshLiveRosterMembers`.

**Scale.** `C` candidates × 60 Hz primary ticks. At 30 hulls: ~30 profile joins + 30 stringifies +
30 capability joins per tick (roughly 1-2 KB of transient key text per tick, 60-120 KB/s); at a
100-hull Swarm wave the key is ~100× that. It is paid before any early-out that could skip it.

**Convergence.** Stamp a per-entity roster revision (or `capabilitiesVersion`) when a writer changes
doctrine, formation, preferred role, faction behavior or capabilities; key the retained roster on
`(id, rosterRevision, team)` only. `refreshLiveRosterMembers` already keeps the per-tick mutable
fields fresh. The same "version, not signature" idiom is the repo's own quiet-latch rule (S3).
**Risk:** a roster field can be written directly by AI/encounter code; centralise the stamp in the
writers before deleting the string key. **Guard:** a test that mutates each covered field one at a
time and asserts the roster rebuilds; a second test that no field changes and asserts no rebuild.

### F4 — `impulseCharges` scans every ship-like hull every flight tick to find detonator darts; the candidate query per dart is already spatial  [class 1; TABLE 60 Hz]
`src/systems/impulseCharges.js:270-274` (`update`), `:529-538` (`_tickChain`), `:707-752`
(`_tickDetonatorFuses`); `:1316-1326` (repulsion trap).

**Proof.** `_tickDetonatorFuses` starts with `const shipLike = indexedShipLikeScan(state)` and walks
the whole lane looking for `dart.data.detonator`; in an ordinary fight there are zero darts, so the
entire walk is discarded. The per-dart proximity test already uses the spatial helper
`stickCandidatesNear` at `:731`; only the outer census is missing. A repulsion trap repeats the same
full `shipLike` walk per armed trap at `:1316-1326`.

**Scale.** `S` ship-like hulls × 60 Hz, every flight tick, plus `T` traps × `S` × 60 Hz while a
repulsion trap is armed. At 150 hulls that is 9,000 checks/s for nothing; a 300-hull Swarm fight pays
18,000/s. Neither scan allocates, but both are pure branch work on the default path.

**Convergence.** Keep a `_detonators` Set (dart entity or id) fed by `entity:spawned` when
`data.detonator` is present, pruned on detonation/death, rebuilt on `save:loaded`; then iterate the
set and keep the existing `stickCandidatesNear` query. The repulsion trap can use the same candidate
query or one batched `queryRadiusBatch` for all traps. **Risk:** darts spawned by other owners or
restored from a save must join the set; the spawn + save hooks cover both. **Guard:** a test with zero
darts asserts no ship-like walk (bench hook or a counter), and a save/load test with a live dart.

### F5 — each armed mine scans every ship-like hull per tick; the same file's strike fuse already uses the spatial query  [class 1; TABLE 60 Hz]
`src/systems/mines.js:233-235` (`update`), `:264` (call), `:390-441` (`_findTriggerVictim`);
existing idiom at `:463` (`queryNearbyEntities`).

**Proof.** For every mine that is armed and not triggered, `_findTriggerVictim` walks the entire
`shipLike` lane and does `Math.hypot` per candidate (`:408-429`). The file's own strike fuse
(`_findStrikingMass`, `:454-464`) already asks the spatial index for a bounded candidate list — the
proximity fuse never got that treatment.

**Scale.** `M` armed mines × `S` ship-like × 60 Hz. Four mines in a 200-hull fight: 800 hypot/tick =
48,000/s; a mine layer with 12 live mines: 144,000/s. The nearest-wins loop also runs for every mine
even when all candidates share one neighbourhood.

**Convergence.** One `queryRadiusBatch` request per armed mine per tick (or one merged request per
neighbourhood) through `state.spatialHash`, then the same nearest/stable-id tie-break over the small
candidate set. Keep the `TRIGGER_TYPES` and aid-chain/crossfire gates in the loop. **Risk:** the
spatial hash contains colliders; if a mine can trip on a `collides:false` scripted hull, supplement
with the same `shipLike` scan the massline threat owner uses (F10). **Guard:** a mine test with a
colliding hull, a non-colliding hull, and two equidistant hulls (stable id wins).

### F6 — `physics:impact` fans out to ~55 synchronous listeners per contact; dispatch has no entity interest index  [class 1/4; per impact]
`src/core/eventBus.js:558-564` (`emitAll`), `:419-460` (`snapshotListeners`), `:207-214`
(`dispatchRange`); representative listeners: `systems/collisionConsequences.js:137`,
`systems/weapons.js:741`, `systems/asteroidSites.js:876`, `systems/heistFacilities.js:325`,
`systems/lootShards.js:658`, `systems/plants/anselsDish.js:104`,
`render/shipMicroMotion.js:1734`, `audio/audioSystem.js:3114`.

**Proof.** Grep over `src` finds ~60 listener registrations; five are presentation-tier
(`{presentation:true}`) and the rest are synchronous. `snapshotListeners` returns the full listener
array for the event name; there is no per-entity or per-tag filtering anywhere in the bus (mode
filtering exists only for `HOT_MODE_SCOPED_EVENTS` at `:220-230`). Every impact therefore invokes
every listener, and each listener repeats its own `entities.get(aId/bId)` and relevance guards.

**Scale.** `N` impacts/tick × ~55 calls. A rock/debris fight that emits 30 impacts/tick pays ~1,650
listener invocations/tick (~99k/s); most early-out in a few branches, but the array walk, the call,
and the id lookups are not free. This is one of the largest *dispatch* populations on the hot lane.
It is ranked here, not top, because no boot has priced the actual per-listener cost.

**Convergence.** One physics contact table (the receipt producer already exists) drained by one
dispatch owner that buckets observers by entity id/tag; or extend `bus.on` with an `interest` set of
entity ids/tags, built once at init, and let `snapshotListeners` intersect it per payload. Keep
same-tick observers (`collisionConsequences`, `lootShards`) on the synchronous lane; move more of the
rest to the existing deferred/presentation tiers. **Risk:** listener order and same-tick receipts are
load-bearing; migrate the O(1) consumers first, then the presentation tails. **Guard:** `check:sim`
exact plus an impact-fanout test that records the per-listener order.

### F7 — ten plant predicates rebuild `Object.values(attachments.byId)` and stringify ids inside `.some`, each on its hashed update  [class 1/3; extends A4; plants 6 Hz]
`src/systems/plants/heistNinthMouthDoor.js:75-76,108-109`,
`heistWarshipPourPlate.js:70-71`, `heistVanesOwnHull.js:98-99`, `jobColdSideFurnace.js:121-122`,
`jobBorrowedAccordingToYou.js:166-167`, `jobBellLoad.js:111-112`, `jobWrongAddress.js:166-167`,
`jobVanesFavor.js:108-109`, `heistWholeString.js:74-75`, `jobSecondOwnerHull.js:93-94`.

**Proof.** Each site is inside its plant's `update` (verified for the exemplars) and does
`Object.values(state.combat.attachments.byId).some(att => ... String(att.targetId) === String(id) ...)`.
A4 already named the four character copies; these ten are the plant-bank copy of the same predicate.
`plantsRuntime` runs each flight plant at 6 Hz on a hashed slot (`plantsRuntime.js:677`), so this is
not per frame, but it is per plant per update for the whole live mission window.

**Scale.** `10 predicates × 6 Hz × A attachments`; at 30 attachments that is 1,800 attachment visits/s
and ~60 arrays/s, plus two `String()` mints per attachment in each predicate (up to 3,600 string
conversions/s). The mission windows are exactly when the player is near the hull, so this runs while
the attachment map is busiest.

**Convergence.** One `playerHoldsLine(state, targetId)` (or `lineEndpointOf(state, targetId, ownerId)`)
in the kernel/attachment authority: a `for...in` walk with numeric-aware id compare and no array.
Migrate all ten calls plus A4's four character copies; delete the private implementations.
**Risk:** id compare semantics (`String` equality makes number/string ids equivalent); preserve that
with one helper. **Guard:** a per-site test that the latch opens only on the intended owner/target,
and one that it closes on cut.

### F8 — industrial disasters republishes every body pose every fixed tick while the incident is near, allocating a row per body  [class 1; extends E5; TABLE 60 Hz]
`src/features/industrialDisasters/runtime.js:412` (`_publishPoses()` every update), `:459-462`;
`src/features/industrialDisasters/workerAdapter.js:103-124` (`publishIndustrialDisasterPoses`: bodyRows
map with 22 fields per body).

**Proof.** `update` calls `_publishPoses()` unconditionally after the physical step; the publisher
allocates `bodyRows` (`Object.entries(...).slice(...).filter(...).map(...)`) and one 22-field object
per body, plus the envelope, then emits. The rows carry `prevX/prevZ/prevRot`, so the main side
already interpolates across ticks — the 60 Hz republish buys nothing the 8-16 Hz cadence E5
recommends for its siblings does not.

**Scale.** 2-6 bodies × 60 Hz × 22 fields ≈ 2.6k-7.9k field copies/s and ~120-360 row objects/s while
the site is near. It is the one E5-family runtime the second audit did not list.

**Convergence.** Republish at 8-16 Hz (the feature already has `_publishClock` for the 1 Hz status;
pose needs only a faster bucket), or keep the cadence and reuse a scratch row array, writing only
changed scalars. **Risk:** mesh admission may expect every-tick pose rows on the browser lane; if it
does, reuse rows and keep 60 Hz. **Guard:** a pose-continuity test (no visible step at the new
cadence) plus the existing admission test.

### F9 — salvage tender chains three array allocations and a sort every tick just to know whether a crate is nearby  [class 1; TABLE 60 Hz]
`src/features/salvageTender/runtime.js:153-182` (`update`), `:223-227` (`_nearbyCrate`);
`src/features/salvageTender/physical.js:282-284` (`recoveryBodies`).

**Proof.** `update` calls `_nearbyCrate()` every tick while the row is discovered. `_nearbyCrate`
calls `recoveryBodies(row)`, which itself does `physical(row).recovery.map(...).filter(Boolean)`,
then chains `.filter(...)` and `.sort(...)` and takes `[0]`. Four short-lived arrays and an
`O(k log k)` sort per tick for a list of 1-4 crates, only to answer "is any crate within 110 WU".

**Scale.** In-sector 60 Hz: ~180 arrays/s and 60 sorts/s while the tender is known. CPU is small;
the nursery churn is the waste, and it competes with the combat allocation budget.

**Convergence.** One pass over `physical(row).recovery` that resolves the body, checks distance and
cargo condition, and keeps the nearest; no map/filter/sort. Cache the result for 0.25 s of sim time
(the answer cannot change faster than a ship approaches) and invalidate on crate spawn/despawn.
**Risk:** a quarter-second delay in the cargo prompt; the existing offer gate is already 1 s.
**Guard:** a test that a crate entering 110 WU is offered within one cache interval.

### F10 — massline threats scans every ship-like hull every tick to find the rare `collides:false` craft  [class 1; TABLE 60 Hz]
`src/systems/masslineThreats.js:80` (`update`), `:154-173`; spatial query already used at
`:154-160`.

**Proof.** The collision-course candidates already come from `state.spatialHash.queryRadius`. Then
`:166-168` walks the whole `shipLike` lane every tick and calls `_checkCollisionCourse` only for
`e.collides === false`; when no such hull exists the walk still visits every ship.

**Scale.** `S` ship-like × 60 Hz; at 100-300 hulls 6,000-18,000 predicate checks/s. No allocation.

**Convergence.** Maintain a tiny `nonCollidingCraft` census (updated on spawn/flag change) or an
entity-index lane/tag, and iterate only that; the exception population is small by construction.
**Risk:** a hull can flip `collides` at runtime; the lane must update on that write. **Guard:** a test
that spawns a colliding and a non-colliding hull and asserts both are threat candidates once.

### F11 — cinderglass admission change-detection stringifies the whole admission body list every 8 Hz pass  [class 1; extends U1/U3 signature family; TABLE 60 Hz owner, 8 Hz presenter]
`src/features/cinderglassJob/presentation.js:109-132` (`frame` 0.125 s gate), `:131`
(`JSON.stringify(admission)`).

**Proof.** `frame` returns every 0.125 s; `_admitWorld` stringifies the admission record (up to eight
bodies with ids, asset files, generations) before comparing it to `_admittedSignature`. Only when the
signature differs does it traverse meshes and URLs. While the job is active this is a fresh string
tree 8×/s even when nothing changed.

**Scale.** 8 Hz × ≤8 bodies × nested rows; modest (low KB/s), but it is the same "signature costs as
much as the rebuild" shape as U1/U3, and the job window is exactly when the renderer is also loading
authored meshes.

**Convergence.** Put a revision on `state.cinderglassJobView.admission` (the runtime already stamps
prompt/refusal revisions) and compare `(token, revision)`. **Risk:** a screen-side admission change
must bump the revision; include the token/epoch in the key. **Guard:** a test that changes one body
field and asserts one re-admit, and a quiet pass that asserts none.

### F12 — law security sorts the grudge victim set with string comparisons every 10 Hz tick while any grudge exists  [class 1; lawSecurity 10 Hz cadence]
`src/systems/lawSecurity.js:1659-1710` (`_expireNpcGrudges`), `:1692-1696`.

**Proof.** While `_grudgeVictims.size > 0`, every law tick does `Array.from(set).sort((a,b) => {
const sa = String(a), sb = String(b); ...})` and then loops the ids. The order is deterministic, but
the set changes only on grudge create/end, and expiries are a tiny time-ordered subset. Two strings
are minted per comparison.

**Scale.** 10 Hz × `V` victims (usually 0-3): negligible today, but it is the same "per-tick sort of a
rarely changing set" family as F3 and it is pure when one grudge lingers.

**Convergence.** Keep the set (or a small array) and compare only due `untilT` values, or maintain a
sorted-by-`untilT` list on insert; ids are numeric so no `String` is needed. **Risk:** deterministic
order of `_endNpcGrudge` calls; insertion order is deterministic. **Guard:** a test with two grudge
victims expiring on the same tick.

### F13 — swarm drop turrets scan the whole entity list per shot instead of the typed craft lane/spatial index  [class 1; low]
`src/systems/swarmDrops.js:110-124` (`update`), `:626-661` (`_tickTurrets`), `:649`
(`state.entityList`).

**Proof.** Each due turret shot walks the raw `entityList` (rock, debris, projectile, pickup included)
to find the nearest hostile ship/drone; every other weapons owner uses `entityIndex.shipLike` and,
where range-bounded, the spatial hash. Shots are spaced by `SWARM_DROP_CANNON.intervalS`.

**Scale.** `T` turrets × shots/s × `N` entities; two turrets × ~3 shots/s × 300 entities ≈ 1,800
checks/s. Low, but a full-list scan on a shot path in the fast mode.

**Convergence.** `indexedShipLikeScan(state)` plus `queryRadius` at cannon range (or a batched query
if several turrets share a tick). Keep the nearest/team/hostility rules. **Risk:** eligibility includes
drones; `shipLike` covers both. **Guard:** the existing turret test plus a non-colliding target.

---

## 2. Convergence shortlist

1. **One attachment census in the combat kernel** (F1, F2, F3's sensor index, F7, and A4's character
   copies). The kernel already owns `byId`, `revision`, `listForEntity` and the active-state bumps.
   Publish `active`/`byEntity`/`revision` once and delete the three independent per-tick walks plus
   the ten plant predicates. This is the "one system, one list" rule, not micro-tuning.
2. **One spatial trigger pass for ordnance** (F4, F5, F13). The hash and `queryRadiusBatch` already
   ship and are used by hull burst, massline threats and the AI sensor batch. Batch armed mines,
   detonator fuses and traps at their authored radii; keep nearest/stable-id tie-breaks.
3. **One contact dispatch owner** (F6) reading the existing physics receipt table, with observer
   bucketing by entity id/tag. Do not rewrite the bus; add the interest predicate and migrate the
   O(1) consumers first.
4. **Published views at their consumed cadence** (F8, extends E5). Pose rows interpolate; 8-16 Hz
   with reused scratch rows is the same contract the feature's status/clock already uses.
5. **Cache derived readings on the owner's revision** (F1, F3, F11, F12). The repo already uses
   version stamps for quiet latches; use them instead of rebuilding giant string keys or sets.
6. **One nearby-recovery iterator for feature prompts** (F9). A single pass plus a 0.25 s sim-clock
   latch replaces four arrays and a sort per tick.

---

## 3. Suspicions (unproven; listed so the next pass can price them)

1. **F6 may be cheaper in practice than the count suggests.** Most impact listeners early-out after
   one or two id checks; only a boot with a rock/debris fight can show whether the fan-out is a
   frame-time item or just code shape. Do not restructure on the count alone.
2. **F8's 60 Hz pose publish may be load-bearing for browser mesh admission.** The row carries prev
   pose, which implies interpolation is already intended; verify with the admission test before
   reducing cadence. Row reuse is the zero-risk half.
3. **F3's replacement needs every roster-field writer stamped.** `preferredRole`,
   `combatDoctrineId`, `factionBehavior`, formation spacing/bound and capabilities are written on
   spawn and by encounter/doctrine code; audit the writers before deleting the string key.
4. **F5's spatial hash excludes non-colliding hulls.** If mines are allowed to trip on scripted
   `collides:false` hulls, keep a supplement exactly like F10; otherwise the query is exact.
5. **`cinderglass` admission may contain nested arrays with no stable revision.** If so, add a
   view revision in the runtime rather than a shallow key in the presenter.
6. **The plants predicate family may also sit behind tests that pin the exact latch semantics.**
   Migrate one plant first with a per-plant test, then the other nine.
7. **`saveSystem` and `laneSimulationService` were not re-measured.** Their first-audit clean bills
   stand; the only new save-side observation is that the interval gate is a two-compare no-op and no
   per-tick `JSON.stringify` exists outside the journal boundary.

---

## 4. Clean bills (read, not re-audited against the first two reports)

- **Core fixed step and lifetime sweep** — `coreSystem.js:895-976`: quiet-clock lane gate, batched
  corpse compaction, one dirty collect, one `bus.flush`. No per-tick full-list work beyond the
  required corpse scan.
- **Activity classification** — `world/activityRuntime.js:2599-2666`: membership/version cache,
  same-tick projectile admission, Swarm stride; the lean presentation mirror is delta-maintained.
- **Loot shards** — `systems/lootShards.js:804-875`: empty-nets quiet latch, tag gate, typed
  payload/shipLike lanes, scratch arrays. The magnet scan is the only unconditional walk, and only
  with the mod fitted.
- **Docking corridor** — `systems/dockingCorridor.js:126-147,200-222`: far quiet latch with motion
  wake and retained readout; station walk runs only while approaching.
- **Tumble states / combat outcome** — `systems/tumbleStates.js:180-219`,
  `systems/combatOutcome.js:301-359`: both are full quiet-latch implementations (membership +
  impulse/event generation + rescans), not per-tick scans.
- **NPC jobs threat sensor** — `systems/npcJobsRuntime.js:4608-4726`: 15 Hz threat query on the
  deterministic clock, event dirty bypass, near-work slice, scratch byId/id list.
- **Law security order** — `systems/lawSecurity.js:637-685`: stride gates, poll intervals, scratch
  incident keys, per-actor ambient slice; F12 is the one small exception.
- **Plants runtime scheduling** — `systems/plants/plantsRuntime.js:663-715,747-787`: sector door
  lists, 6 Hz hashed flight slots, one multiplexed bus channel per event; F7 is inside the plants,
  not the scheduler.
- **HUD marker canvas** — `ui/markerCanvas.js:1119-1157` + `ui/hud.js:5836-5837`: pooled
  `contactMarkRecs`, scratch projections, no per-frame DOM query; U1-U6 remain the HUD findings.
- **AI sensor batch** — `systems/aiPorts.js:548-665`: retained ephemeral frames, shared mutable
  result arrays, per-tick capability cache; the roster key (F3) is the one uncovered cost.
- **Save/load** — `save/saveSystem.js:1054-1062`: two-compare interval gate; serialization only at
  the save boundary; the worker/card twin risks are W11/W22, not page cost.
- **Event bus machinery** — `core/eventBus.js:419-460,707-723,793-842`: snapshot-per-invalidate
  arrays, pooled deferred/spawn receipts, presentation slices with paced budgets. F6 is the listener
  population, not the dispatch structure.

---

## 5. Certification and limits

**Class 1 (runtime waste):** extended, not re-measured. F1-F5, F7-F13 are static per-tick/per-update
counts in the live tree; F6 is a static listener census. None has a millisecond price. The first
audit's 64 findings and the second audit's 22 remain the authority for anything already listed; this
pass only adds sites and families they did not cover.

**Class 3/4 (competing implementations / fragile coupling):** F1-F3 and F7 each point at an
authority the tree already has (`attachments.revision`/`listForEntity`, `entityIndex` lanes, the
spatial hash). No new module is proposed; every convergence is "move callers to the owner and delete
the copy".

**Not done:** no boot, no GPU/GC measurement, no probe, no route script, no test suite; no file other
than this report was written. Run-to-run noise and the T4 frame budget are still the only way to
price F6 and the allocation families. Runtime GPU/draw work is outside this lens and remains in
`00a` (R/G sections).
