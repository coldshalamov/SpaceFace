# BUILD BRIEF: perf.sim-full-list-walks — S1/S3/S5 on the one tagged census; no new job row (this brief is the build spec for `engine.tagged-census`)

Lane SIM. Stage 3. First hour false. Priority P1. About 4 hours (the owning job's estimate). movesSim true in shape only: membership, order and every value a system reads must be identical, so every replay stays exact. dependsOn none. **Job row: do not add one.** `plans/first-hour/jobs-v2.json` already carries `engine.tagged-census` (stage 3, SIM, open) whose intent names this exact cluster (audit S1 S2 A3 A4 U2); this brief is that job's build specification for its S1/S3/S5 portion, written from the 12-07 audit (`.devshots/perf-audit-2026-12-07.md`). The A3/A4/U2 portions of that job are specified in `perf.audio-story-logbook.md` (A3/A4) and `perf.hud-feed-stamps.md` (U2) so the job lands in three reviewable steps, one per brief, with no file edited by two steps.

## 1. What the player gets (plain words)

In a lived-in sector the simulation currently re-walks the entire list of everything in the world about ten times a second-tick, for every faction trick, desk, lamp and calendar errand that only ever cares about a handful of bodies — and re-sorts and re-counts them from scratch each time. On a small sector nobody notices; in a busy one it is steady worker load that competes with flight and fighting. After this job those systems ask one shared census "who are yours?" and get the answer that is already maintained, the way the engine already answers for ships and stations. The world behaves identically — same squads, same lamps, same killcam — it just stops re-counting the whole world to find them.

## 2. What exists today (verified at HEAD, 2026-12-08; every line re-read)

The indexed machinery already ships and is used correctly in places:
- `src/core/coreSystem.js:988-1069` `ensureEntityIndex`: the `entityIndex` record with lanes `ships`, `shipLike`, `stations`, `dockStations`, `collidables` (and more), `byType`/`byTag` maps (:1062-1063) and lane version counters. Built/maintained by the core; not the work of this job.
- `src/core/entityQuery.js:663` `queryTagged(state, tag, out)` — the registered-tag query, already used correctly by `src/systems/faction_helix.js:98-99` (`helixTagged`: "The tag lane in list order when the pass reads the live entity list").
- The cached-census idiom exists in-repo: `faction_vael`'s stride-gated cached census and `docket.js`'s cached-id lookup (re-anchor by symbol in `src/systems/docket.js`; the audit's `:103,232-233` have moved).

**S1 — the hand-rolled full walks (the ~10 per-tick walks).**
- `entityListOf` is defined four times identically: `src/systems/faction_concord.js:35`, `src/systems/faction_drift.js:158`, `src/systems/faction_helix.js:72`, `src/systems/faction_meridian.js:201` (a fifth copy sits in `src/systems/massSignature.js:104`, outside the audit's four — include it only if it walks per tick for the same membership question; otherwise name it in the report as left).
- `src/systems/faction_concord.js:133` takes the full list, `:140-145` walks it to group `faction_scn` squads (usually zero hulls present), `:231-232` a per-tick `filter().map()` + `new Set` even when empty, `:257` a nested full re-scan per tender per tick.
- `src/systems/faction_drift.js:194` the full list, `:197` the pylon walk, `:228` a nested full re-scan per landed pylon.
- `src/systems/faction_meridian.js:705` the full list, `:710-718` the spine grouping into a fresh `Map` + array per tick, `:722` a re-`sort()` of every spine's members per tick though membership only changes on coupler events, `:815` a second full walk for cargo tickers.
- Calendar-family single-actor scans (walk the whole list to find one known, rarely-moving entity): `src/systems/tallyho.js:441,447,450` (and further walks at :497, :1175, :1259 — convert only the per-tick actor lookup, name the rest), `src/systems/mop.js:83,89`, `src/systems/bellhop.js:124,130,133`, `src/systems/gravedigger.js:516,522,525`, `src/systems/quill.js:461,467,473`, `src/systems/receipt.js:92,98`. Each file already has the cheap path in reach — `return s?.entities?.get?.(id) || (s?.entityList || []).find(...)` (e.g. `bellhop.js:121`, `gravedigger.js:513`, `quill.js:449`, `receipt.js:89`) — the per-tick walks beside it are the waste.
- Lamplighter (audit S2; its literal duplicate is already gone at HEAD — do not re-fix it): `src/systems/lamplighter.js:578-588` `_deadAlive()` / `_lampsAlive()` / `_ambient(tag)` are full-list `filter`s allocating a fresh array per call; `_lampsBySlot()` (:591-598) rescans; `_housekeep()` (:749) already reuses its one `_deadAlive()` result (:762-766) — what remains is that every caller (`:753`, and the `_tickAsks`/`_tickBurn`/`_tickAmbient` family, re-anchor by name) pays a fresh full-list filter instead of reading one census.

**S3 — stringify-as-change-detection.**
- `src/systems/faction_helix.js:2101-2108` `_tickServiceOffer` (called every tick from :2066): `serviceOfferFor(state)` (:2073) builds a fresh offer object — including `hx.fines.filter(...).map(...)` at :2080 — then `JSON.stringify(offer)` at :2104 is compared to the last signature and discarded. While parked near a Helix desk this stringifies 60×/s.

**S5 — killcam rescan per death.**
- `src/sim/killcamTape.js:240-253`: after each sample, every track not seen in the sample calls `findAlive(list, id)` (:242), a full `entityList` walk defined at :284-291. A wave barrage closing dozens of tracks in one sample pays deaths × list-length comparisons on the worst frame.

## 3. The design call (made; do not reopen)

One census owner, on top of the lanes that already exist — no second index. (a) Each hand-rolled walk moves onto `queryTagged` / an `entityIndex` lane with the membership predicate registered once, reading into a caller-owned reused `out` array; where a system's members are not a registered tag, register the tag in `entityQuery.js` beside its siblings, never a private list. (b) The calendar-family actor lookups become the docket pattern: cache the entity (or its id + occupant generation) on first find, serve the cache while the entity is alive and generation-matched, and re-scan at most on a 2 s stride gate or on a cache miss — the scan remains only as the recovery path. (c) Lamplighter keeps one cached census of lamps/dead/ambient refreshed on its existing stride gate, and every reader reads that census. (d) S3: the offer's inputs carry a revision — the fines list and the warrant/manifest state bump a counter on their one writer (`ensureHelixState`'s mutators; find them by the writes to `hx.fines` / `hx.manifest` / the warrant record) — and `_tickServiceOffer` compares `(revision, serviceKind, clerkId)` scalars and only builds the offer object when they move. `JSON.stringify` leaves the tick path. (e) S5: a track records `lastSeenTick` when a sample sees it; "missing since" is `sampleSeq - lastSeenSeq` compared against the recorder's window — O(1) per death, no list walk; `findAlive` is deleted, not kept as a fallback. The four (five) `entityListOf` copies are deleted in the same change; callers that need list order keep it because `queryTagged` preserves it (faction_helix.js:96-99 documents exactly this).

## 4. Files owned, and files not to touch

Owned (the `engine.tagged-census` row's files, S1/S3/S5 portion): `src/core/entityQuery.js` (tag registrations only), `src/systems/faction_concord.js`, `src/systems/faction_drift.js`, `src/systems/faction_meridian.js`, `src/systems/faction_helix.js` (walks + S3), `src/systems/lamplighter.js`, `src/systems/tallyho.js`, `src/systems/mop.js`, `src/systems/bellhop.js`, `src/systems/gravedigger.js`, `src/systems/quill.js`, `src/systems/receipt.js`, `src/sim/killcamTape.js`, and one new focused test per converted system (section 7).

Not to touch: `src/core/coreSystem.js` (the index is built there; this job consumes it — if a lane is genuinely missing, say so in the report instead of editing the core), `src/characters/*Rules.js` and `src/ui/hud.js` / `src/ai/adventureSenses.js` (the same job's A3/A4/U2 portions, owned by the other two briefs), `src/systems/faction_vael.js` (the pattern's source; read it, do not edit it), any golden.

## 5. Steps (each lands alone; the game works after each)

1. **Faction walks (S1 core).** Concord, drift, meridian (and helix's remaining raw walks) onto lanes/tags; delete their `entityListOf` copies. Meridian's spine sort moves to membership change (coupler/spawn/despawn events), not per tick.
2. **Calendar actors + lamplighter (S1 remainder).** Cached-id lookups; one lamplighter census on the stride gate.
3. **Helix offer stamp (S3)** and **killcam missing-since (S5)**. Independent, either order.

## 6. Stale-output hazard (what goes wrong if a cache is not invalidated, and the event that must invalidate it)

A census or cached actor that survives its member's death is the whole risk: a squad that keeps "seeing" a dead commander never freezes, a lamp census that keeps a destroyed lamp never tops up the rim, a cached calendar actor that points at a recycled id delivers its errand to the wrong body. Every cache in this job therefore keys on identity plus `occupantGeneration` (the core already stamps it — see `coreSystem.js`'s generation reads) and is invalidated by the despawn/death event for its member, by sector change, and by save load; the stride-gated re-scan is the backstop, not the mechanism, and the per-system test in section 7 must kill the cached member and assert the system notices on the next tick, not the next gate. For S5 the symmetric hazard: a track marked dead while merely unsampled (a sample gap, not a death) would freeze a live ship's wreck-flash early — the missing-since threshold must be the recorder's own sample window, and the test drives a gap shorter than the window and asserts no close.

## 7. Tests: add, keep green

Add one focused test per converted system (name them `test/census-<system>.test.mjs` or extend the system's existing test file where one exists — find it first): old membership vs new membership over a scripted spawn/despawn sequence must agree exactly, including list order; the kill-the-cached-member case from section 6; for S3, mutating each offer input (a fine opens, a fine settles, the warrant appears, the manifest expires) moves the emission exactly once and an unchanged tick emits nothing; for S5, the barrage case (many tracks closing in one sample) and the sample-gap case.

Keep green: the existing tests for every touched system (find by `git grep -l "<system-name>" -- test`), `test/killcam-tape.test.mjs`, and the faction/calendar suites. A red in an untouched system's test is reported, not chased.

## 8. Checks (builder boots nothing; heavy checks through the game lock, one at a time)

- `node --check` on every file edited (one file per call).
- Focused: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1` with the new census tests plus `test/killcam-tape.test.mjs` and the touched systems' existing tests, at most 8 files per call.
- `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim` — exact: hash identical before/after (membership and order are unchanged, so a moved hash is a bug here). One heavy check at a time.
- Lead after landing: `node scripts/fleet/game-lock.mjs run -- node scripts/engine/behaviour-lock.mjs check` — 17/17.

## 9. Done means (numbers)

- `git grep -n "function entityListOf" -- src` prints nothing (or only `massSignature.js:104`, named in the report with its reason); no per-tick `entityList` walk remains in the section 2 files (`git grep -n "entityList" -- src/systems/faction_concord.js src/systems/faction_drift.js src/systems/faction_meridian.js src/systems/lamplighter.js` shows only fixture/fallback reads, each commented).
- `JSON.stringify` is gone from `faction_helix.js`'s tick path; `findAlive` is deleted from `killcamTape.js`.
- Every converted system has its membership-equivalence test green; `check:sim` hash identical; behaviour-lock 17/17 by the lead.
- The job row `engine.tagged-census` is the record this lands under; its A3/A4/U2 files are landed by the sibling briefs, and the row closes only when all three briefs have landed.
- Report in this order: what the player gets (a busier sector at the same frame cost), what was checked and the hashes, what is still wrong or unverified.
