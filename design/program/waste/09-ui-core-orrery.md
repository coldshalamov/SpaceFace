# Waste audit 09 — UI root, orrery, asteroid, effects, ship, kit

**Auditor:** read-only subagent. **Date:** 2026-12-08. **Tree:** working tree at HEAD (line numbers as read today; the tree is shared and moving).
**Read first:** `AGENTS.md`, `.devshots/perf-audit-2026-12-07.md` (S/R/U/A/E/G/P/K), `.devshots/waste-audit-2026-12-08.md` (W1–W22), `plans/first-hour/jobs-v2.json`, and the other `design/program/waste/` reports (09 is the last folder report; 10/20/21/22/23 are cross-checked below).
**Scope:** 428 files, 192,326 lines: root 252/107,856; orrery 125/58,852; asteroid 14/17,765; effects 13/1,959; ship 11/4,156; kit 13/1,738.
**Method:** every file passed through the export/import census, the update/frame/tick body scan, the DOM-read/querySelector scan, the `state.ui` writer scan, the wall-clock/rAF scan, and the dead-declaration scan; every finding line was then read in context and its callers traced with `git grep`/Grep. Nothing changed. Findings from the two earlier reports are referenced, never re-proposed; a `Q` item is already a queued job and is listed only where this area adds a line or condition its brief should carry.

---

## 0. Coverage ledger

**READ** = every line read. **PART** = the cited regions plus every export/import/caller. **SWEPT** = the five scans above over every file; no line-by-line read.

| Folder | READ (every line) | PART (deep: cited regions + every declaration/caller) | SWEPT (five scans only) |
|---|---|---|---|
| root (252) | hudMeta, scrollExtent, uiFrameClock, quitGame, units, numberFormat | hud, galaxyMap (chart loops/place finder/remote marks), uiRoot (frame/mount), screenManager, input, radar, survivalHud, masslineHud, threatHalo, markerCanvas, comms, toasts, alerts, promptDeck, targetPanel, shipPreviewMount, dockArrival, sectorLawPresenter, cargoConscience, priceForecast, securityReadout, sectorPostcard, dockDenyBanner, watchlist, screenMemory, powerRail, floatingText, bandHud, hudAvoidRects | the remaining ~200 small modules and prompt adapters |
| orrery (125) | ledgerTape, motion, hoverTag, power-railLayouts | stationStandard (header/CSS injector), stationTabsLayouts (CSS helpers), shipworksLayouts, chainBeam, arcRail, constellation, constellationMedals, chartHub, chartInstruments, chartWorld, hudAdapter, flightCluster, helpInstruments, helpRig, saveFilmstrip, saveSortieTape, deathDial, hullRing, hullSchematic, lampKey, scrollExtent, settingsLayouts, settingsPreview, speedDial, visorHudSkin | the remaining ~95 pure CSS/layout sidecars |
| asteroid (14) | — | asteroidRenderer3d (header/legacy block/sync loops), asteroidScreen (updateHud/HUD caches/rock partings), asteroidRenderer2d, worksPartLoader | the 10 small build/inspector modules |
| effects (13) | index | effectRuntime, gaugeSettle, flickerGrid, rippleField, hexPattern, circularGauge, glyphMatrix, dockRail, routeBeam, morphLabel, supplyTree, commsTrace | — |
| ship (11) | — | shipStats, partFacts, loadoutPresets, shipSheet, fitReadout, traitTags, hullPoster | shipBandModels, calloutLayout, capabilityMilestone, shipScreen |
| kit (13) | index, sound | dom, bind, journalStrip, temperature, card, motion, focusLadder, holdVerb, objectiveLines, computedMaterial | — |

Per-class: **C** clean bill, **F** finding, **Q** already queued, **—** no surface.

| Folder | C1 runtime | C2 dead | C3 competing | C4 fragile | C5 context | C6 shouldn't | C7 save/load |
|---|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| root | F | F | F | F | F | F | C |
| orrery | F¹ | Q | Q | F | Q | Q | — |
| asteroid | C | Q | C | C | Q | Q | — |
| effects | C | F | — | C | C | F | — |
| ship | C | F | F | C | C | C | C |
| kit | C | C | C | C | C | C | — |

¹ via the shared `scrollExtent` helper; the orrery layout builders themselves are on-demand.

---

## 1. Ranked findings

Ranked by (player-felt benefit × confidence) ÷ (risk + migration). UI-1/UI-2 are player-felt; UI-3–UI-9 are structural risk and cleanup.

### UI-1 — Every scroll event in every long list forces two layouts: `scrollExtent.paint` reads after it writes

**[Class 1 / 4]** `src/ui/orrery/scrollExtent.js:13-85` (`paint`), wired at `:114-115` (`el.addEventListener('scroll', onScroll, { passive: true })`).

**Proof.** One scroll event runs `paint` synchronously. `paint` reads `scrollHeight`/`clientHeight` (`:16-17`), **writes** three style/dataset properties (`:22-25,31-32,35`), then calls `el.getBoundingClientRect()` (`:41`), scans sibling `getBoundingClientRect()` (`:55`), and hit-tests with `elementsFromPoint` (`:73`). The write at `:31-32` invalidates style; the read at `:41` and the hit test force the layout the browser was about to do. The module already has a `paintQueued` one-shot `requestAnimationFrame` for its post-render pass (`:122-129`) — the scroll handler bypasses it. `scroll` events fire at most once per frame in Chromium, so a fast scroll pays one paint (two forced layouts) per frame per list.

**Scale.** The helper is mounted by `screens/base.js:1150`, `screens/codex.js:2412,2642,2651`, `screens/help.js:994,1256,1327,1410,1475`, `screens/missionLog.js:2954`, `screens/physicsVenues.js:122`, `screens/raceBoard.js:387`, `screens/settings` via `orrery/settingsLayouts.js:1254`, `station/screens/shipworks.js:668,832,3913`, `station/screens/market.js:1936`, `station/screens/industry.js:293`, `station/screens/factions.js:212,394`, `station/screens/contracts.js:1047`, and the station bar. Every overflowing list on the ordinary dock, chart, codex and mission-log route.

**Convergence.** Coalesce scroll/ResizeObserver paints through the existing queue (`requestUiFrame` from `../uiFrameClock.js`, not a raw rAF), and split `paint` into a read pass (`scrollHeight`, `clientHeight`, one `getBoundingClientRect`, sibling rects, `elementsFromPoint`) followed by a write pass (`--orr-ext-*`, `data-overflow`, `data-ext-end`, foot top/left). The one-frame lag is invisible. On browsers with scroll-driven animations, the rail segment can instead be `animation-timeline: scroll()`; keep the DOM fallback. Keep the immediate `syncScrollExtent` paint for the first render.

**Risk.** Low; the cue may lag one frame while scrolling. The seat calculation depends on the current viewport, so read it after the frame's layout, not between writes.
**Guard.** A focused node test with a fake scroll element whose `scrollHeight` getter counts calls: dispatch three `scroll` events, pump one UI frame, assert one paint and zero reads before the first write. `ui-bench --shot=codex/help` for the cue.

---

### UI-2 — The floating-text pass walks every entity every overlay frame to find a handful of floor pads

**[Class 1 / 6]** `src/ui/floatingText.js:479-700` (`syncPadLabels`), called at the top of every `update()` (`:1026`) before the `activeCount` early-out; `nearestSwarmFloorPad` at `:488` walks the same map again.

**Proof.** `syncPadLabels()` begins `for (const e of state.entities.values())` (`:500`) before any pad exists; it pushes every entity into `padScratch`, then loops `padScratch` to build/position pad nodes. The guard at `:482` is only the loading shell; the guard at `:486` is only a missing `entities.values`. There is no mode or count latch: an Adventure flight with zero floor pads pays the full walk, and a Swarm run pays a second full walk in `data/swarmFloor.js:55-71` (`nearestSwarmFloorPad`). `update(dt)` is called from `hud.js:5816` on the overlay pass (`overlayTick`), so this is every overlay frame, not an event.

**Scale.** One full `Map.values()` walk per overlay pass. At 300 entities and ~30 overlay passes/s that is ~9,000 iterations/s, most of them discarded because `e.data.swarmFloorPad` is absent; a belt-sector Adventure flight or a Swarm wave pays it while the player is doing nothing with pads. The first audit's U2 fixed the identical shape for sense pips by reading the records map; the tagged-census job (`engine.tagged-census`) is the intended owner and currently names only `hud.js`.

**Convergence.** Have the pad owner publish a census (array or Set of floor-pad entities, plus the nearest eligible pad) on spawn/despawn/arming changes, or add a `swarmFloorPad` tag lane to the existing entity index and iterate that in both `syncPadLabels` and `nearestSwarmFloorPad`. At minimum, early-out when the run/arena has no pad plan and no ambient pad site; the ambient-label branch is the only reason Adventure walks the list at all. `uiflight.wm-floorpad-tags` already rewrites this pass for label cost — add the entity-walk census to that brief rather than opening a second job.

**Risk.** Low; pad labels are cosmetic and already tolerate a frame of latency. The selected/armed/denied predicates must use the same census membership as today.
**Guard.** A node test passes a `state.entities` Map whose `values()` increments a counter: with no pads and no run, `update()` must not iterate it; a Swarm fixture asserts the same pad ids/labels/expanded card as today.

---

### UI-3 — `powerRail.js` ships a dead DOM rail, a dead slot-claim event pair and ~100 lines of dead CSS beside the live model

**[Class 2 / 3 / 4 / 6]** `src/ui/powerRail.js`: dead view half `:740-942`; `applyClaims`/`worstState` `:321-360`; constants `:187-202`; live model `:498-630`.

**Proof.**
- `createPowerRail` (`:834-942`) has **no `src` caller**. Its only importer is `test/fixtures/orbital-interface.js:8,143`; the live HUD rail is the ORRERY Cluster (`hud.js:93` imports `mountOrreryCluster` from `orrery/hudAdapter.js`).
- The dead view pulls `sweepSvg`, `slotMarkup`, `baseSlots`, `render`, `startSweep`, `applyClaims`, `worstState`, `SWEEP_R`, `SWEEP_CIRCUMFERENCE`, `BAND_ORDNANCE`, `BAND_FIELDWORK` and `SUPPORT_SLOT` with it. `SWEEP_CIRCUMFERENCE` is duplicated as `stroke-dashoffset:81.68` in `views/hudStyles.js:1609`; the comment itself says the two drift silently and the test pins them.
- `promptDeck.js:285-307` emits `hud:slotClaim`/`hud:slotRelease` on every deck change. There is **no subscriber**: `git grep` finds the names only in promptDeck, the dead rail and `core/mainToSimEventSurface.js:299-300`. The live Cluster does not need them — `hudAdapter.js:847,878` reads `getPromptDeck()?.claimedDigits` directly, and `:849-852` is the live ordnance refresh gate.
- The dead CSS still ships: `.sf-prail`/`.sf-pslot` blocks at `views/hudStyles.js:985-991,1464-1502,1613-1669,1735-1859`; `.sf-prail__slots` is in `hudAvoidRects.js:17` and is measured by every avoid-rect refresh though it never exists. `forkInstrument.js:10` calls the dead factory "the createPowerRail pattern".

**Scale.** ~250 lines of JS + ~100 lines of CSS + one zero-consumer event pair. The model is live (`hudAdapter.readOrdnanceModel:229` → `readRailModel`), so the module cannot simply be deleted; after `uiflight.pub-rail-model` moves the model it becomes 90% dead.

**Convergence.** Land `uiflight.pub-rail-model` first (moves `readRailModel` to `systems/powerRailModel.js` and repoints hudAdapter/powerPreview/swarmTeaching). Then delete `createPowerRail` and its dead helpers/constants, delete `.sf-prail`/`.sf-pslot` CSS and the `hudAvoidRects` selector, remove the `hud:slotClaim`/`hud:slotRelease` emit from `promptDeck.syncClaim` (keep `claimedDigits`, which hudAdapter reads), and update/delete `test/power-rail.test.mjs` and the QA fixture. Keep `power-railLayouts.js` — it styles the live `.orr-cluster__key` sockets and is not part of the dead rail.

**Risk.** Low: the only runtime consumer is a fixture. Update `test/crucible-focus.test.mjs:55` and `test/hud-contact-roster-visibility.test.mjs` selector lists if `.sf-prail` is removed from the CSS.
**Guard.** `git grep -n "createPowerRail" src` = 0; `git grep -n "hud:slotClaim" src` returns either a producer+consumer pair or nothing; a prompt-deck test proves Digit answers still work and `claimedDigits` still changes.

---

### UI-4 — Twelve writer-only `state.ui` fields and two whole publisher systems: cargo conscience and price forecast are computed and never read

**[Class 2 / 6, extends 00b W2 with new fields only]** `src/ui/cargoConscience.js:160`, `src/ui/priceForecast.js:105`, and the field list below.

**Proof.** Each field appears only at its writer (plus a test assertion where noted); no `src` reader. `state.ui` is not part of the replay hash and is not serialized except the explicit screen-memory/watchlist bags, so these are false state, not save-shape risk.

| Field | Writer | Production reader | Test pin |
|---|---|---|---|
| `state.ui.cargoConscience` | `cargoConscience.js:160` | none | `test/cargo-conscience-surface.test.mjs:63` |
| `state.ui.priceForecast` | `priceForecast.js:105` | none | — |
| `state.ui.dockDeny` | `dockDenyBanner.js:78` | none | `test/proteus-den-access-guidance.test.mjs:122` |
| `state.ui.sectorPostcard` | `sectorPostcard.js:303` | none | `test/sector-arrival-plate.test.mjs:139` |
| `state.ui.contextWheelOpen` | `contextWheel.js:309,328,362` | none | — |
| `state.ui.commsRadialOpen` | `commsRadial.js:597,617,993` | none | `test/d210-lane-parity-comms.test.mjs:121` |
| `state.ui.wingmanRadialOpen` | `wingmanRadial.js:239,262` | none | — |
| `state.ui.rockPartings` | `asteroidScreen.js:3423` | none | — |
| `state.ui.lastRockParting` | `asteroidScreen.js:3427` | none | — |
| `state.ui.impoundPayPrompt` | `impoundPayPrompt.js:171` (delete `:215`) | none | `test/impound-pay-prompt.test.mjs:133,138` |
| `state.ui.lawFinePrompt` | `impoundPayPrompt.js:241` (delete `:424`) | none | — |
| `state.ui.warrantOfferPrompt` | `warrantOfferPrompt.js:62` (delete `:126`) | none | `test/world-remembers-hunter-offer.test.mjs:117...` |

Two of these are whole registered systems whose **only output is the unread field**:

- `cargoConscience` (`178` lines): registered at `core/registry.js:629`, `runtime/nodeSystemFactoryTable.js:566`, `runtime/authoritativeSystemManifest.js:93` (init-only). `_refresh` runs on every cargo change, dock, save load and new game, computes `conscienceGlyph` (which internally runs `holdSentiment`) and then runs `holdSentiment` a **second** time (`:156-157`). The test's own comment (`cargo-conscience-surface.test.mjs:13`) says the field "ran on every cargo change with zero readers"; it asserts the dead write rather than a visible surface. Its pure `holdLeanChips` is a ready vocabulary for the cargo panel — the test claims the panel renders it, but no production file imports it.
- `priceForecast` (`125` lines): registered at `core/registry.js:631`, `nodeSystemFactoryTable.js:568`, manifest `:93`; `_refresh` scans the current sector and every neighbour on sector enter/dock. The pure `forecastFor` is live in `marketDriverPresenter.js:9,196`; the system and state write are not.

`securityReadout` and `sectorArrivalPlate` are already the `ui-screens.delete-unread-ui-publishers` job; this finding is the remainder, not a re-report.

**Scale.** Two event-driven systems on every dock/sector/cargo change, 12 dead fields, and tests that protect the dead writes. No save migration is needed because none of these fields is serialized.

**Convergence.** Delete the two system entries and the 12 writes. For `priceForecast`, move `forecastFor` to a pure data/read module or keep the import in `marketDriverPresenter` and delete only the system. For `cargoConscience`, prefer wiring `holdLeanChips` into the cargo panel (one direct call, no state field); if the panel is not wanted, delete the file with the system. Rewrite the five tests to assert the visible effect (lean chips in the cargo panel, the impound/warrant prompt appearing, the postcard card) or delete the assertions.

**Risk.** Low; the fields are unread today. `cargoConscience`'s test is the only thing that will fail, and it is asserting the bug. Update the manifest count test (`test/authoritative-manifest.test.mjs:213` neighborhood) when systems are removed.
**Guard.** A writer-only grep ratchet for these field names; a cargo-panel test asserting lean chips render from the same vocabulary; a prompt test that the impound/warrant offer still opens.

---

### UI-5 — Four unused effect factories still ship through the effects barrel; the job deletes only three

**[Class 2 / 6]** `src/ui/effects/index.js:12-20,43-53`.

**Proof.** The barrel imports all ten factories and puts every one in the `EFFECTS`/`EFFECT_CUES` registry. Live use is only:
- `createRouteBeam` — `station/screens/shipworks.js:99,904`, `screens/range.js:24,3048`.
- `createMorphLabel` — direct import in `contactHailPrompt.js:12`.
- `createCommsTrace` — direct import in `comms.js:30`.

Unused in `src`: `flickerGrid` (152 lines), `hexPattern` (103), `circularGauge` (109), `supplyTree` (195) — 559 lines — plus `dockRail` (391), `glyphMatrix` (154), `rippleField` (116), already named by `uiflight.cut-dead-modules`; `gaugeSettle` (118) is W18's test-only module and is not in the barrel. Because `effects/index.js` is imported by shipworks and range, the seven unused factories are in the production graph and bundle for a barrel that exists to serve one primitive; four have no owning job.

**Scale.** ~559 lines of dead module + the CSS strings they carry; constant bundle/context cost, no runtime cost (factories are not constructed). The barrel is legitimate (23 §6); the waste is the unconstructed factories registered behind it.

**Convergence.** Import `createRouteBeam` directly from `./effects/routeBeam.js` in shipworks/range and delete the barrel entries for the four unowned unused factories (the job removes the other three). Delete the four modules, their CUE rows and any CSS. **Fix the job file entry**: `uiflight.cut-dead-modules` lists the folder `src/ui/effects`; its intent names only dockRail/glyphMatrix/rippleField, so a literal builder must not delete `routeBeam`/`morphLabel`/`commsTrace` — change the entry to the three named files.

**Risk.** Low; the only callers are proven. `scripts/check-ui-effects.mjs` walks `EFFECTS`, so update its expected table or it will fail on the missing rows.
**Guard.** `git grep -n "create(FlickerGrid|HexPattern|CircularGauge|SupplyTree)(" src` = 0; `check-ui-effects` passes with the trimmed registry; a shipworks/range shot to prove the live beam still mounts.

---

### UI-6 — The retired STABLE LOAD / phase HUD lie is still built, subscribed, styled and kept out of every placement pass

**[Class 2 / 6 / 5]** `src/ui/hudMeta.js:38-57,70-77,155-164`; `src/ui/views/hudStyles.js:3363,3373`.

**Proof.**
- `stableLoad` is created and appended to `#hud` (`hudMeta.js:38-45`), but `#hud .sf-stableload` is force-hidden globally (`views/hudStyles.js:3363`), `showStableLoad()` (`:50-53`) has no caller, and `setVisible` always sets it to `display:none` (`:228`). The `hud:phase` handler (`:155-164`) keeps it hidden and only writes the hidden `47-A: PENDING` text in the `phase3_freeze` branch.
- `phaseReadout` (`:70-77`) is also force-hidden and `hud:phase` only hides it.
- `onResize = () => {}` is registered and removed (`:54-57,247-249`) — a no-op window listener for the session.
- `stuntCallout.js:54` exports `STABLE_LOAD_SELECTOR = '.sf-stableload--visible'`, and `:710` puts it in the callout keep-clear list. The class is never added, so the entry can never match.
- `hud.js:5618` still bumps the objectives version on `hud:phase`, repainting an objective family for a hidden lie.
- What is live: `tagFlicker` (`story.js:739` emits `hud:tagFlicker`), `manifestGhost`, and `legacyReadout`. Do **not** delete those.

**Scale.** ~60 lines of dead DOM/JS + ~20 lines of dead CSS + one hidden subtree (2 elements) + a session resize listener + a per-frame key check in `tick` already carried by 00a U5. The story surface is misleading: the comments promise a phase lie the player cannot see.

**Convergence.** Delete `stableLoad`, `phaseReadout`, `showStableLoad`, the no-op resize listener, the `hud:phase` subscription and the hidden selectors in `hudStyles.js`; remove `STABLE_LOAD_SELECTOR` and its entry in `stuntCallout.js:710`; remove `hud:phase` from the `hud.js:5618` bump list. Keep the `hud:phase` **emit** in `story.js` — it is in the 47a telemetry goldens and removing it needs a separate re-record. Keep `tagFlicker`/`manifestGhost`/`legacyReadout` handlers. `ui-hud.feed-change-stamps` owns the tick key; this is the DOM/CSS deletion beside it.

**Risk.** Low; nothing visible changes. Verify whether the 47-A PENDING line has another visible source (mission log/Codex); if this hidden write is the only source, move the text to that visible surface before deleting it, otherwise delete it with the hidden element.
**Guard.** A shot/test that the B2 civilian tag still shows and the 47-A objective still reads PENDING where the player sees it; a grep ratchet that `sf-stableload`/`sf-hudphase` have no production writer.

---

### UI-7 — 13 unscheduled dead exports and ~17 dead internal declarations, plus two checks that pin one of them

**[Class 2]** The following have **zero** references in `src`, `test`, `scripts` and `tools` after the declaration (verified by word-boundary grep):

| Export | File:line | Note |
|---|---|---|
| `statValueFor` | `ship/shipStats.js:171` | 3-line wrapper; `statTenthsFor` is the live path |
| `partFactsForIds` | `ship/partFacts.js:394` | batch helper; no chooser imports it |
| `intentLabelFor` | `ship/partFacts.js:428` | 6-line alias; no caller |
| `canSavePresetForHull` | `ship/loadoutPresets.js:377` | duplicates the `canSave` block at `:347-357` |
| `isControlGunDefId` | `ship/loadoutPresets.js:389` | 2-line predicate |
| `PHYSICS_RACE_LAYOUT_CSS` | `orrery/physics-raceLayouts.js:358` | export only; the injector reads its private `CSS` |
| `WATCHLIST_SCHEMA_VERSION`, `WATCH_KINDS` | `watchlist.js:21,34` | schema words nothing reads |
| `shipStatRows` | `ship/shipSheet.js:251` | 4-line builder |
| `turnRadiusSentence` | `ship/fitReadout.js:165` | 7-line sentence |
| `signedTenthsText` | `ship/traitTags.js:22` | 16-line formatter |
| `canvasFontScaled` | `canvasFonts.js:80` | 16-line scaled variant |
| `isDesktopQuitAvailable` | `quitGame.js:42` | exact alias of `canQuit` (`:35`) |

Internal declarations with no caller (and no dynamic string reference): `galaxyMap.js:220 FONT_DISPLAY`, `:3789 pressureColor`, `:13098 legibleHue`, `:13177 mutedZoneColor`; `hud.js:463 mtWaypointDistance`, `:783 mtMarkerLine`, `:4324 setTargetArcDash`; `hudMeta.js:50 showStableLoad`; `factionStanding.js:187 relationSummary`, `:200 standingEffect`; `crests.js:23 onOrbit`; `chartWorld.js:81 rgbStr`; `routeOrrery.js:331 onRim`; `miningHud.js:118 viewportExtent`; `shipPreviewMount.js:250-251 WPN_BY_ID/MOD_BY_ID`; `worldObjectInteraction.js:28 hasOwn`. (`asteroidRenderer3d.js:5947 legacyProceduralOverlayBuild` is already catalogued built-but-off #26 and owned by `rc.asteroid-works-look`; `stopDial`/`chartInstruments`/`archiveInstruments`/`stationTabsLayouts` dead exports are owned by `ui-screens.del-orrery-and-deck-dead`; `powerRail`’s dead exports are UI-3.)

**The false pin.** `scripts/check-professional-first-hour-one-voice.mjs:259` and `test/objective-navigation-hierarchy.test.mjs:193` assert the source contains `mtWaypointDistance(state, wp)`. That regex matches the **declaration** (`function mtWaypointDistance(state, wp)`), not a call. The objective surface actually uses `objectiveTravelReadout`/`objectiveMarkerLine`. A test that pins dead code gives false assurance that the waypoint distance is live.

`miningHud.viewportExtent` is also the third copy of the same helper (`massSeedHud.js:72`, `masslineHud.js:2560`, `miningHud.js:118`); only the mining one is dead.

**Scale.** ~270 lines of dead declarations; two checks that must be rewritten rather than deleted; no player effect.
**Convergence.** Delete the 13 unscheduled exports and the internal declarations; fold the viewport helper into one kit/dom helper if the remaining two callers want it; rewrite the two checks to assert the actual objective line (`objectiveTravelReadout`/`objectiveMarkerLine`) renders, so they fail if the visible objective disappears. Do not touch the job-owned files.
**Risk.** Low; all proven by identifier census and read in context. The `galaxyMap`/`hud` leftovers sit in files whose dead-code job already landed, so they are post-job residue, not a conflicting job.
**Guard.** The `scripts/check-dead-exports.mjs` ratchet from 00b W6, plus the two rewritten source checks; run `node --test test/objective-navigation-hierarchy.test.mjs`.

---

### UI-8 — The “one UI frame clock” has thirteen native `requestAnimationFrame` bypasses in orrery relayouts

**[Class 3 / 4]** `uiFrameClock.js:3-7` states the invariant: “There is no second requestAnimationFrame chain in the UI.”

**Proof / sites.** One-shot relayouts still schedule their own frame (and several carry a `setTimeout(fn, 16)` fallback): `orrery/chartHub.js:363,416`, `orrery/chartInstruments.js:879`, `orrery/constellationMedals.js:786,951`, `orrery/deathDial.js:342`, `orrery/helpInstruments.js:242`, `orrery/hullSchematic.js:198,645`, `orrery/lampKey.js:232`, `orrery/scrollExtent.js:122`, `orrery/settingsPreview.js:860`, `orrery/pipSpannerPreview.js:202`. Several files already import `requestUiFrame` and use both.

**Scale.** Most are one-shot relayouts (one per open/resize), so the millisecond cost is small; `pipSpannerPreview` hands a live motion driver a native rAF, so that one can run for the life of the preview. The contract cost is real: an occluded/hidden tab can execute these outside the presented-frame pump; a bench host that pumps `uiFrameClock` but not native rAF sees half the layouts; and several debounce/fallback shapes must be reasoned about. The first audit's `check:ui-frame-sleep` and the `F5-HUD` work assume one clock.

**Convergence.** Replace each with `requestUiFrame`/`cancelUiFrame` from `uiFrameClock.js` (the file already exists in half the imports), delete the local `setTimeout(16)` fallbacks, and keep the existing disposed/frame-id guards. Where the schedule exists only to let a CSS transition start, use `requestUiFrame(() => el.classList.add(...))`. No behavior change is intended.

**Risk.** Low; in a bench that does not pump the clock, the layout waits for the next pump (add the pump to `scripts/ui-bench.mjs` if missing). The one-shot jobs already tolerate a frame of latency.
**Guard.** A grep ratchet on `requestAnimationFrame` in `src/ui` excluding boot/loading and the frame clock; `node scripts/check-ui-frame-sleep.mjs` (or the existing check) must stay green.

---

### UI-9 — Two HUD feeds still scan the world every frame/rebuild instead of reading a published count or census

**[Class 1; supporting, lower scale]**

1. **`bandHud.quiessenceCensusProgress`** (`bandHud.js:17-29`, called at `:285`) builds a `Set` and scans `state.v2Flavor.presentedReceipts` (capped at 256, `systems/v2FlavorRuntime.js:14`) **every presented frame** while the radio is tuned to `landmark_quiessence`; `bandHud.update` runs from `uiRoot.js:2216` whenever the flight HUD is visible. The count changes only when a receipt is presented. Cache it on the receipt list's length/last id, or compute it on the `v2Flavor` receipt event and read the cached value.
2. **`powerRail.readRailModel`** calls `swarmHostiles(s)` (`powerRail.js:532-538`), which walks **every** entity and allocates an array of every run-owned hostile (`:409-419`). `readOrdnanceModel` rebuilds during every firing/hold window (`hudAdapter.js:849-853`), so a Swarm fight pays a full entity walk per rebuild just to answer “is any hostile alive/what is the nearest well pack”. The run already tracks its cohort; read that census/count, or cache the hostiles per tick. This extends the first audit's U3 (ordnance model rebuild) and S1 (hand-rolled scans).

**Scale.** ~256-receipt scan + Set per frame in the first case; ~N-entity walk + array per ordnance rebuild in the second. Both are dwarfed by UI-1/UI-2 but are the same “computed for a settled frame” pattern.
**Convergence.** A receipt-length/last-id stamp for the radio census; the tagged/cohort census for rail hostiles. No new system. Both files are already named by landed/queued layout/rail jobs (`uiflight.layout-short-window` for bandHud; `uiflight.pub-rail-model`/`cl-rail-vitals` for powerRail), so add these read-side details to those briefs rather than opening a second job.
**Risk.** Low; both are read-only and tolerate a frame of lag.
**Guard.** A node test that calls `quiessenceCensusProgress` twice with the same receipts and counts the scan; a Swarm HUD fixture showing the live well/line pulses unchanged.

---

## 2. Convergence shortlist

Ordered by benefit per risk. Each is one job, not a program.

1. **Scroll paint: one coalesced read/write pass** (UI-1) — `requestUiFrame` in `scrollExtent`, reads before writes, one paint per scroll frame; keep the rail cue.
2. **One floor-pad census** (UI-2) — extend `engine.tagged-census` or a pad-owned array; `syncPadLabels` and `nearestSwarmFloorPad` read it; no entity walk when the census is empty. Add the rail hostile census to the same job (UI-9).
3. **Finish the power-rail split** (UI-3) — after `uiflight.pub-rail-model`, delete the DOM factory, claim bus, dead CSS and the QA fixture’s use; keep `readRailModel` and `claimedDigits`.
4. **UI state purge** (UI-4) — delete the 12 writer-only fields and the cargo/price publisher systems; wire `holdLeanChips` into the cargo panel if the panel is wanted; keep `forecastFor`.
5. **Effects barrel prune** (UI-5) — direct-import `routeBeam`; delete the four unowned unused factories; correct the `cut-dead-modules` file entry.
6. **Dead export/helper sweep + false-pin rewrite** (UI-7) — 13 exports + 17 internals; rewrite the two source checks to assert the objective line.
7. **One frame clock for relayout** (UI-8) — replace the 13 native rAF sites with `requestUiFrame`.
8. **HUD-meta lie removal** (UI-6) — delete the hidden STABLE LOAD/phase half; keep the live B2 tag, manifest ghost and legacy readout; leave `hud:phase` emission for the telemetry re-record.

---

## 3. Suspicions (unproven leads, not findings)

1. **`#gm-place-results` has two writers** — `galaxyMap.js:5121` (place finder) and `orrery/chartHub.js:507` (palette) hold the same rows node and the comment warns that replacing children leaves the other handler writing to a detached list. `ui-screens.del-dead-maps` (landed) already says it deletes the duplicate place finder; verify that landed hunk covers this exact node before opening a new finding.
2. **`uiflight.cut-dead-modules` file lists** include the whole `src/ui/effects` folder and `src/ui/accessibility.js`, while the intent narrows to three effect modules and the first-light gate. A literal builder must not delete the live `routeBeam`/`morphLabel`/`commsTrace` modules or the live accessibility module (`hud.js`, `flightCluster`, `forkInstrument`, `radar` import it). The brief’s file entry should be narrowed.
3. **Two more wall-clock helpers** not in 00b W14’s 25: `uiFrameClock.js:21 clockNow` and `gameGraphWaves.js:88 now = () => Date.now()` (the latter is a title-stream seam). They are presentation-only, but the “one now” invariant is still nominally 27 copies; decide whether `uiFrameClock` should import `core/clock`.
4. **Radar probe globals** `window.__SF_MINIMAP_STATS__` (`radar.js:1874`) and `window.__SF_CAST_ANNOUNCED__` (`:2213`) are not dev-gated, unlike `uiRoot.__sfTeachLane` (`:845`). The radar job may delete the minimap path; if not, gate both under `__SPACEFACE_DEV__`.
5. **`hud:phase` is in the 47a telemetry goldens** — delete the HUD consumer, not the story emit, unless the telemetry fixtures are re-recorded in the same change.
6. **`cargoConscience` double work** — if the vocabulary is kept instead of deleted, `_refresh` runs `holdSentiment` twice (`conscienceGlyph` then `holdSentiment`). Wire `holdLeanChips` from one sentiment read, not two.
7. **`screenMemory`/`watchlist` save path** — bounded and normalized on write (`saveSystem._serializeScreenMemory:1376`, `_serializeWatchlist:1393`); no new waste found. The dead `state.ui` fields above are not serialized, so deleting them needs no migration.
8. **Post-job residue** — the landed `uiflight.cut-hud-dead-paths` note says `.sf-vtape`, `.sf-objectives` and `.sf-nav-readout` selectors remain in `hudStyles.js`, `mobileCssSource.js`, `visorHudSkin.js`, `domBridge.js` and `hudAvoidRects.js`; `hudAvoidRects.js:14` still measures `.sf-nav-readout` every TTL. Finish under that job, not here.

---

## 4. Clean bills (read, no finding)

- **`src/ui/kit/`** — the binder setters are compare-before-write (`kit/bind.js`), `dom.js` renders on call only, `journalStrip` updates on state change, no timers or per-frame work; the only unreferenced module is the jobbed `kit/lab.js` bench page (00b W18).
- **Effects runtime** — `effectRuntime.createRafDriver` parks when its window ends, deterministic RNG, token-only colours, reduced-motion; the only problem is the unused factories (UI-5), not the drivers.
- **`hudAvoidRects.js` read phase** — TTL + dirty-coalescing + `afterLayout` batching + one shared query; `refreshDueAvoidRects` calls it every frame but `get()` returns the cached rows unless due. This is the model the scroll path should copy.
- **HUD dirty-checked writers** — first audit's clean bill stands; `flightCluster` compares per socket and writes on change; `swarmHudLayer` uses `hudSkipUnchanged`; `bandHud`/`travelVectorHud`/`hoverTag` compare cached text/transform before writing.
- **Orrery layout builders** — `ledgerTape`, `chainBeam`, `constellationMedals`, `arcRail`, `deathDial`, `hullRing` use a `drawnKey`/ResizeObserver, rebuild only on change, and stop springs at rest. No per-frame DOM rebuild found.
- **Asteroid screen HUD** — `asteroidScreen.updateHud` caches each gauge/arc/assay key before writing (`hudCache`), and the 3D board's per-frame work is owned by `rc.asteroid-works-look`; no new waste here.
- **Save/load in this area** — `screenMemory` caps 16 screens × 24 keys, sanitizes by shape on write; `watchlist` normalizes on save/load; `saveSystem` serializes both explicitly. Dead `state.ui` fields are not saved, so UI-4 is save-safe.
- **Entity-index sentinel** — no `__spacefaceEntityIndexV1` inline checks in this scope; the accessor copies (`berthOffer`, `commsRadial`, `galaxyMap`, `hailTarget`, `pirateParleyPrompt`, `sectorLawPresenter`) are all 00b W3's family, not re-reported.
- **Sim purity** — the UI modules read `state.simTime` for clocks; the wall-clock reads found are presentation-only (aim windows, probes, loading), not sim state.

---

## 5. Counts / limits

- Files: 428. Lines: 192,326. Read in full: 13 small/medium files named in the ledger; deep part-reads: ~70; swept: the rest via the five scans.
- Findings new to this report: 9 (UI-1–UI-9); 2 player-felt runtime (UI-1, UI-2), 1 structural dead rail (UI-3), 1 dead-state/publisher family (UI-4), 1 unused-module family (UI-5), 1 retired HUD surface (UI-6), 1 dead-export/helper sweep (UI-7), 1 clock-contract (UI-8), 1 lower-scale HUD scan (UI-9).
- Dead exports verified: 48 declaration-only; 35 are in job-named files, 13 unscheduled (UI-7). Plus `createPowerRail` and ~17 dead internals that the identifier census misses because a comment or dead caller names them.
- Queued, not re-proposed: W3 accessors, W7 radar bench seams, W10 market role, W14 clock copies, W15 style injection (~128 `style.id` sites in this scope), W12/23 context splits (`hud`, `galaxyMap`, `asteroidRenderer3d`), W18 `flightPreview`/`gaugeSettle`, `uiflight.cut-dead-modules` (three effects, command bar/refit/fence), `ui-screens.del-orrery-and-deck-dead` (stopDial/chartInstruments/archiveInstruments/hoverTag measured mode/routeOrrery/settingsPreview/stationTabsLayouts/visorHudSkin), `ui-screens.delete-unread-ui-publishers` (securityReadout/sectorArrivalPlate), `uiflight.pub-rail-model` (readRailModel move), `ui-screens.del-dead-maps` (place-finder duplicate), and the first audit’s U1–U6 HUD feeds.
- **No runtime measurement.** No boot, capture, GPU timing or GC measurement; the scale numbers are structural (per-frame/per-scroll counts), not milliseconds. The scroll and pad findings should be priced on the next rationed T4 boot if the lead wants a before/after.
- **The tree is shared and moving.** Line numbers are today’s working tree; re-grep the symbol before editing. If a finding is already fixed by a landing agent, mark it fixed in this file with the commit rather than deleting the history.
