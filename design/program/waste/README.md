# Waste and inefficiency analysis — the full-repo register

**What this is.** A read-only audit of work the game does that it does not need, code that exists
for nothing, competing implementations of one idea, fragile contracts, context sinks, and save/load
waste. It is a **findings register, not a queue**: work still lands through
[`build_map.md`](../../../build_map.md), the
[first-hour plan](../../../plans/first-hour/README.md) and the
[INFERENCE board](../../INFERENCE_IDEAS.md). Its purpose is to stop a rebuild from re-inventing a
second system or deleting a still-live consumer.

**Read this before** a chunk rebuilds, moves, deletes or "optimises" a system: open the report for
that folder (table below) and the matching cross-cutting pass. If your change contradicts a
finding, say why in the commit. If a finding is already fixed, mark it fixed here with the commit
rather than deleting the history.

**Line numbers are a snapshot.** The reports were read from the shared working tree during
2026-12-08 while other agents were landing changes; several switches and files moved mid-sweep.
Re-grep the symbol or file before editing. A report that says "zero callers" is a lead to verify
at HEAD, not a licence to delete blind.

**Two historical audits live beside this file:**
- [`00a-perf-audit-2026-12-07.md`](00a-perf-audit-2026-12-07.md) — 64 per-frame/per-tick/draw-call
  findings (the first pass).
- [`00b-waste-audit-2026-12-08.md`](00b-waste-audit-2026-12-08.md) — 22 second-pass findings
  (dead exports, accessors, sentinel/version, dead state, save worker twin, flight-legacy trap).

The 2026-12-08 directory sweep below re-read the code folder by folder and then re-read it through
five cross-cutting lenses. The per-folder reports are the detailed evidence; this page is the index
and the cross-area summary.

## Coverage map

| Area | Report | Covers |
|---|---|---|
| Core, sim, matter, world, Rust crowd core | [`01-core-sim-matter-world.md`](01-core-sim-matter-world.md) | `src/core`, `src/sim`, `src/matter`, `src/world`, `engine/crowd-core` |
| Survival, Swarm, run systems | [`02-systems-survival-swarm.md`](02-systems-survival-swarm.md) | `survival*`, `swarm*`, `runSession`, `killReplay`, achievements/titles |
| Flight, weapons, combat systems | [`03-systems-flight-combat.md`](03-systems-flight-combat.md) | `flight*`, weapons, bombs, fields, tether/massline, physics-adjacent |
| World, economy, missions systems | [`04-systems-world-meta.md`](04-systems-world-meta.md) | world, economy, missions, factions, law, npcJobs, traffic, sectorSim |
| Plants, spectrum, mobile | [`05-systems-plants-spectrum-mobile.md`](05-systems-plants-spectrum-mobile.md) | `systems/plants`, spectrum, mobile, encounterScripts |
| Combat, AI, characters | [`06-combat-ai-characters.md`](06-combat-ai-characters.md) | `src/combat`, `src/ai`, `src/characters` |
| Render core / VFX / weapons | [`07-render-core.md`](07-render-core.md) | renderer, partsLibrary, vfx, visualFactory, asset/residency, vfx/weapons/combat renderers |
| Rest of render | [`08-render-rest.md`](08-render-rest.md) | arenaSets, ships, characters, nocturne, thruster, instanceLayer, runtime |
| UI root / orrery | [`09-ui-core-orrery.md`](09-ui-core-orrery.md) | `src/ui/*.js`, orrery, asteroid, effects, ship, kit |
| UI screens / station / map | [`10-ui-screens-station.md`](10-ui-screens-station.md) | screens, station, views, map, deckplate, icons, sim, panels, fieldBuild |
| Data: encounters / special500 | [`11-data-encounters-special500.md`](11-data-encounters-special500.md) | `data/encounters`, `special500`, `flavor`, `factions` |
| Data: root catalogs | [`12-data-root.md`](12-data-root.md) | all other `src/data` |
| Features, missions, story, careers | [`13-features-missions-story-careers.md`](13-features-missions-story-careers.md) | `src/features`, `missions`, `story`, `careers`, `balance`, `contracts` |
| Audio, presentation, localization | [`14-audio-presentation-localization.md`](14-audio-presentation-localization.md) | audio, presentation, localization, input, chronicler, onboarding |
| Save, runtime, testing, small areas | [`15-save-runtime-testing-small.md`](15-save-runtime-testing-small.md) | save, runtime, testing, observability, economy, law, shipjack, sports, gallery, response, main |
| Cross-cutting: semantic duplicates | [`20-semantic-duplicates.md`](20-semantic-duplicates.md) | one concept, many implementations; the one-authority register |
| Cross-cutting: dead and unwired | [`21-dead-unwired.md`](21-dead-unwired.md) | non-export dead code, flags, data tables, assets, save fields, routes |
| Cross-cutting: runtime hot paths | [`22-runtime-hot-paths.md`](22-runtime-hot-paths.md) | per-tick/per-frame work not in the first audit |
| Cross-cutting: context and docs | [`23-context-docs.md`](23-context-docs.md) | >1,500-line files, duplicate comments, stale line refs, living docs vs code |
| Cross-cutting: hitch and GC | [`24-hitch-gc.md`](24-hitch-gc.md) | production swarm6 long steps are work bursts (physics, fields, tacticalAI, actions), not GC; GC pauses sit under the worst few spikes; 12-08 |

## How to read a finding

Each report uses the same budget format:

```
[class] file:line — what it is
Proof: the one sentence a reviewer can check
Scale: per tick / frame / spawn / save / constant context
Convergence/removal: the one authority, the callers, the mechanical migration
Risk: what could break; test to guard the change
```

Classes: **1** runtime waste, **2** dead code, **3** competing implementations, **4** fragile
coupling, **5** context sinks, **6** things the game shouldn't do, **7** save/migration/loading.

## The 15 findings to read first

These are the ones with a player consequence or the largest repeated cost. The full evidence is in
the linked report.

1. **Heists do not raise WANTED heat** — four plants emit `heat:add`, nothing consumes it (00b W1).
2. **Three plant run-gates omit `victory`**, so content can fire after the win (20).
3. **The station service gate reads an empty list as “none” in the authority but “all” in the
   enqueue gate and two UI surfaces**; Long Berth is the live case (20).
4. **Frozen ticks advance `tick` but not `simTime`**, so `tick/60` and `simTime` diverge across a
   dock or menu (20).
5. **The VFX accessibility gate is reimplemented eight ways with divergent keys**, so flash-only
   users get frozen hazard flames/arcs (07).
6. **Two day clocks run in the plants** (240 s vs 600 s) with six night-band copies (05).
7. **Two damage-number settings keys have opposite defaults**, and a legacy
   `showDamageNumbers: false` is a permanent veto (20).
8. **780 emitted event names have no consumer anywhere**; tests are the only listeners for most,
   so a missing consumer like `heat:add` is invisible (21).
9. **The whole 367-module encounter catalogue is parsed, double-frozen and compiled at boot**,
   though only a fraction is ever met (11).
10. **Every wallet/counter event JSON-clones the whole run envelope 3–4× per kill** (02).
11. **`survivalWave` walks the whole cohort 6–7× per active tick** and mints a `String(id)` per
    member per walk (02).
12. **Every save stringifies the payload twice and the worker parses it twice more**; one save
    invalidates the whole slot index (15).
13. **The market re-prices every visible row ~4× per render** (~200–240 full quotes) (10).
14. **`renderer.js`'s `init` is a 12,492-line function**; 1,925 of 2,031 emitted event names are
    missing from the “master” `ARCHITECTURE §4.4` and 7 of 8 sampled doc anchors are wrong (23).
15. **The duplicate families are still the biggest structural risk**: 86 entity/player accessors,
    233 inline entity-index sentinel checks, 652 unused exports, 61 live `ForBench` seams
    (00b W3/W4/W6/W7).

## Full cross-area list

Every finding below is cross-area or repeated enough to matter; the per-folder reports carry the
rest, including their clean bills.

1. **`heat:add` has producers and no consumer** — heists do not raise WANTED heat. See 00b W1.
2. **Dead state that looks like a feature** — endgame stash, favour flags, corridor station id,
   per-frame render diagnostics. See 00b W2/W9.
3. **Entity/player accessor sprawl** — 86 implementations in 58 variants, two different "player"
   objects. See 00b W3 and 20.
4. **Entity-index magic string** — 233 inline `__spacefaceEntityIndexV1` checks, 9 version helpers.
   See 00b W4 and 20.
5. **Survival-run gate copied 8×** — one authority exists in `core/runState.js`. See 00b W5.
6. **652 dead exports (~5,400 lines)** — 308 outside every queued job. See 00b W6 and 21.
7. **61 live `*ForBench` seams** — test-only behavior switches in shipping modules. See 00b W7.
8. **Legacy flight dynamics** — ~400 dead lines, and the queued delete would break five live
   `resolveFlightProfile` callers plus `ships.js`. See 00b W8.
9. **Save worker twins** — 22 functions duplicated between the module half and `SAVE_WORKER_SOURCE`,
   three `readSaveVersion`s, four card projections. See 00b W11.
10. **Faction dormancy still walks the entity list** — five-plus dormant systems per Swarm tick;
    queued as `F-FACTIONS-DORMANCY`, confirmed at HEAD. See 00b W16.

**Added by the 2026-12-08 folder sweep** (preliminary until every report lands; full evidence is in
the linked file):

11. **`runSession` deep-clones the run envelope 3–4× per kill** and deep-validates each clone
    (`runSession.js:74-76`, 17 call sites) — report 02.
12. **`survivalWave` walks the whole cohort 6–7× per active tick** and mints a `String(id)` per
    member per walk — report 02.
13. **`collisionConsequences.update` allocates a `Set` + attachments array every flight tick**
    before its own consequence gate (`collisionConsequences.js:161-165`) — report 03.
14. **`weapons._publishIncomingLock` does a second full weapon-ship scan every tick**, including a
    provably empty one on the quiet path — report 03.
15. **Combat trace canonicalises every event even when the digest is off**
    (`combat/trace.js:49-50`; `combatTraceDigest: false`), and the attachment ordered-view cache is
    bypassed on the default worker lane — report 06.
16. **The save path stringifies the payload twice and the worker parses it twice more**, invalidates
    the whole slot index on one save, and the shipped sim worker statically imports
    `src/testing/playerTruth` plus nine `scripts/lib` modules — report 15.
17. **384 data exports have no production importer**; six world-site descriptors carry save-version
    fields and discovery fields no code reads — report 12.
18. **`renderer.js`'s `init` is a 12,492-line function**; twelve functions alone hold 48,043 lines;
    1,925 of 2,031 emitted event names are missing from the “master” `ARCHITECTURE §4.4`, 72 of 297
    init ids are missing from `SYSTEM_REGISTRY`, and 7 of 8 sampled doc line anchors are wrong —
    report 23.
19. **The station catalog is rebuilt 16× in `systems/`** although `data/sectors.js` ships the
    authority; the WANTED gate `0.15` is hand-copied at 7 sites; the 600-second day is redefined in
    12 systems files — report 04.
20. **The market re-prices every visible row through the live economy ~4× per render** (~200–240
    full quotes), and its change signature recomputes the payload it is meant to guard
    (`ui/station/screens/market.js:1543-1554,1887-1894`) — report 10.
21. **The field-build pill runs a full asteroid-lane distance scan every presented frame**, including
    menus and docked (`ui/fieldBuild/fieldBuildMode.js:1018-1057`) — report 10.
22. **“Station by id” exists six ways** and the chart's copy reads a different table, so it cannot
    see runtime berths — report 10.
23. **`state.ui.stageRequest` has four writers** despite a comment claiming one; two commodity-glyph
    families draw the same row twice; `isLiveOverlay` is a constant false with live callers —
    report 10.
24. **The VFX accessibility gate is reimplemented eight times with divergent keys**, so flash-only
    users get frozen hazard flames/arcs while other effects move — report 07.
25. **`shipMarkers` walks the whole `entityList` every flight frame** although the type-index lanes
    already ship; the shield-collapse flash runs every break but can never draw — report 07.
26. **`precompilePipelines` is 263 dead test-only lines** in the opening module; `partsLibrary` ships
    a no-caller 2,000-frame microbench — report 07.
27. **Quiet-wake predicates in `latchNineVisuals`/`ceresWorkfleetVisuals` scan every entity every
    frame just to stay asleep**; the draw census clears/laps Maps and stringifies presets every
    frame even with no probe armed — report 08.
28. **The rock-variant hash exists three times** held together by “must match” comments; the
    visible-ancestor predicate is copied into twelve content drivers — report 08.
29. **The camera occluder duck and the pose pass both write `mesh.position.y`**, with correctness
    depending on call order — report 08.
30. **The non-English catalog build lowercases each of 18,569 messages once per phrase** (~3M
    full-string lowercases per locale) in `localization/pipeline.js` — report 14.
31. **Bomb-status audio scans every combat entity at 20 Hz** and allocates key arrays even with zero
    statuses; the anomaly-evidence book is re-keyed every frame — report 14.
32. **The capital-boss overlay rebuilds the full boss record and telegraph outlines every frame**
    during a fight — report 14.
33. **The arrangement tempo is hard-coded three times** (`MUSIC_STEMS`, `scoreDirector.STEM_BPM`,
    `audioSystem`) against the data file's “one tempo” contract — report 14.
34. **Two day clocks run in the plants** (67 plants at 240 s vs 4 at 600 s plus radio) with six
    night-band copies; the same dock-radius fallback is repeated 31× with three bases (72/90/80) —
    report 05.
35. **696 `plants:*` event constants exist and only 26 are consumed**; ~500 copied plant helpers,
    335 tuning objects and 95 test factories — report 05.
36. **Desktop players pay inactive-touch serialization every frame**, and five more zero-reader
    plant “handoff” stamps still write — report 05.
37. **23 plant station lookups hand-scan entities** although `plantStationById` already exists —
    report 05.
38. **Single-corpse removal walks the whole entity list** clearing id pointers and pays per-bucket
    `indexOf`/`splice`, though the batch path that avoids it already exists (`coreSystem.js`) —
    report 01.
39. **`stampNearWorkBudget` walks the whole `shipLike` lane every tick** whenever fewer than 16
    non-awake near ships exist (`activityScheduler.js`) — report 01.
40. **A `JSON.stringify` runs per worker turn** for a time-effects key that already carries
    `generation|revision` (`leanTurnPublish.js`) — report 01.
41. **Twenty-five plant copies of the live-run gate, three omitting `victory`**, so content can
    fire over the win — report 20.
42. **The station service gate reads an empty list as “none” in the authority but “all” in the
    enqueue gate and two UI surfaces** (Long Berth is the live case); “docked” has six
    representations and five predicates across 122 checks — report 20.
43. **Two damage-number settings keys with opposite defaults**, and a legacy
    `showDamageNumbers: false` is a permanent veto — report 20.
44. **“Sim now” has 50+ helpers; frozen ticks advance `tick` but not `simTime`**, so `tick/60` and
    `simTime` diverge across a dock or menu — report 20.
45. **A fourth `roleFor` copy exists in `systems/economy.js`** (00b W10 missed it); `W5`
    (`liveSurvivalRun`) has landed since 00b — do not reschedule it — report 20.
46. **Towjaw builds its full view tree twice per 60 Hz tick** — `step()` already returns it and
    `update()` rebuilds and discards it — report 13.
47. **Breakwater Spur rebuilds its ~18-object status and mirrored view every in-sector tick** with
    no gate — report 13.
48. **Feature save hooks stack four ad hoc wrappers on `save._restoreChunks`/`world.serialize`**,
    and the queued cleanup job names files that do not exist — report 13.
49. **`getCareerProgress` projects all three careers per call**; correction: the ladder screen never
    calls it (it reads careerLadders.getProgress, or pureProgress in worker mode), and nothing in
    src or scripts calls it, so it is dead; 26 private clone helpers mix JSON and structuredClone semantics — report 13.
50. **`rockCore` rebuilds the whole attachment census, a `Set` and a mapped array every 60 Hz
    tick** for a rating that only changes on attachment events — report 22.
51. **`aiPorts` rebuilds an O(n) roster string key with `JSON.stringify` per AI hull every tick**,
    then compares it to itself; `impulseCharges` and each armed mine walk every ship-like hull every
    flight tick for objects that usually do not exist — report 22.
52. **About 55 synchronous `physics:impact` listeners run per contact** with no entity-interest
    dispatch — report 22.
53. **Attachment scans are duplicated across ten plant predicates** and the whole attachment map is
    materialised every flight tick — reports 03/22.
54. **The whole 367-module encounter catalogue (3.3 MB, 176 generated lived vignettes) is parsed,
    double-frozen and compiled on every boot**, though only a fraction is ever met — report 11.
55. **780 emitted event names (32% of all) have no consumer anywhere**; the faction/world receipt
    fleet is the bulk, and tests are the only listeners for most — report 21.
56. **Three dead bus subscriptions and two dead handlers** (`ui:restockBombRack`, `ui:endgameConfirm`,
    `ui:heliosBay7Scan`) still ship with tests that exercise only the dead path — report 21.
57. **Photo mode has no player entry**: ~120 lines of camera/render code and every `photoMode` guard
    are test-only, behind `PHOTO_FILTERS_DEFAULT = false` — report 21.
58. **Hand-written encounter ticks re-scan every entity every tick** (the Weighing, Breaker Derby,
    Mine Garden) and one rebuilds a `JSON.stringify` manifest every tick — report 11.
59. **`floorGravity` is already true but its flag, zero-g arm and stale baseline entry remain**;
    `DECAY_POSITIVE` is an uncatalogued always-false switch with a dead branch — report 21.
60. **Six save keys are written and never read**, and the 73-file inventory is stale in both
    directions; `F8-ROPE-TEST` still describes the deleted `masslineInvariants` system — report 21.
61. **The encounter index parses and compiles all 367 modules at boot**; the catalogue is 3.3 MB and
    the generated lived vignettes duplicate their choice/copy text — report 11.
62. **`scrollExtent.paint` reads layout after writing on every scroll event across 13+ list
    screens**; coalesce through `requestUiFrame` and split the read/write — report 09.
63. **`floatingText.syncPadLabels` walks every entity on every overlay pass**, even with zero floor
    pads — report 09.
64. **`powerRail.js` ships a dead DOM rail factory, a zero-consumer `hud:slotClaim` pair and ~100
    lines of dead `.sf-prail` CSS** beside the live model — report 09.
65. **Twelve writer-only `state.ui` fields and two whole unread systems** (`cargoConscience`,
    `priceForecastSystem`) still tick; several tests pin the dead writes — report 09.
66. **Four unused effect factories still ship through the effects barrel**, and retired STABLE
    LOAD/phase HUD machinery is still mounted — report 09.
67. **Private rAF relayouts bypass `uiFrameClock`**, and two HUD feeds still scan world data per
    frame/rebuild — report 09.

## Built but off — the 12-08 rule

The repo now requires a feature to land **switched ON and wired into the ordinary route**, or not
land at all. `test/no-new-off-switches.test.mjs` fails on any new default-off feature switch and
holds a baseline that may only shrink; the authoritative switch inventory is
[`plans/first-hour/catalog/built-but-off.md`](../../../plans/first-hour/catalog/built-but-off.md)
(31 rows, each judged ON / FIX / DELETE). The reports below cross-check that catalog and add the
code-level proof for switches it missed; they are not a competing queue and do not re-judge its
rows. A default-off path that still ships is now a rule violation, not a preference.

**The guard has blind spots (23-context-docs §10).** It scans column-0 constants and the
`simCoreFlags` table, so it cannot see the indented `COMMAND_BAR_IN_FLIGHT = false`
(`src/ui/uiRoot.js:1091`), instance fields such as `_opaqueBatchEnabled`
(`src/render/renderer.js:9587`), or settings defaults such as `pursuitSlotAssist: false`
(`src/core/defaultSettings.js:75`, exposed in Settings). `COMMAND_BAR_IN_FLIGHT` is a live off
feature under the new rule; `pursuitSlotAssist` is a director call (comfort option or feature gate).
The catalog is also moving: rows 5 and 16 are already flipped in the tree
(`PRESENTATION_LEAN_DEFAULT = true`, `floorGravity: true`), which the baseline allows but does not
show. The baseline should drop `floorGravity` (12 → 11); two switches it misses are
`PHOTO_FILTERS_DEFAULT` (photo mode has no player entry, report 21) and `DECAY_POSITIVE`
(`factions.js:63`, true branch unreachable). Read the catalog and the tree together, and fix the
guard before trusting it as the only check.

## Status

- **2026-12-08, sweep complete.** All 15 folder reports (01–15) and all 5 cross-cutting reports
  (20–24) are written, plus the two historical audits (00a/00b). Every `src` folder is assigned to
  a folder report; the cross-cutting passes re-read the same code through duplicates, dead/unwired,
  hot-path, context/docs and hitch/GC lenses — the last finds long steps are work bursts, not GC.
  Each report carries its own coverage ledger.
- **Not covered:** runtime GPU/load measurements (boots are rationed; report 24 measured GC once
  headless), and semantic duplicates
  that are not textually identical beyond what the cross-cutting pass finds. The per-folder reports
  state their own coverage ledger.
- **The tree is moving.** Several switches and files changed during the sweep (e.g.
  `PRESENTATION_LEAN_DEFAULT` and `floorGravity` were flipped on while the reports were being
  written). Re-grep before acting on a line number.
