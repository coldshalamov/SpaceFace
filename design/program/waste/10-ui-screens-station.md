# Waste audit 10 — UI: screens, station, views, map, deckplate, icons, sim, panels, fieldBuild, navigation, sandbox, prompts, presenters, market, line

**Auditor:** read-only subagent. **Date:** 2026-12-08. **Tree:** working tree at HEAD (line numbers as read today).
**Read first:** `AGENTS.md`, `.devshots/perf-audit-2026-12-07.md` (S/R/U/A/E/G/P/K), `.devshots/waste-audit-2026-12-08.md` (W1–W22), `plans/first-hour/jobs-v2.json` (141 jobs touch this scope: 24 landed, 116 queued, 1 open).
**Scope:** 15 folders, 162 files (3 SVGs), 103,002 lines: screens 35/48,307; station 48/26,178; views 19/6,542; map 16/7,149; deckplate 18/3,984; icons 5/1,026; sim 8/1,735; panels 3/586; fieldBuild 3/2,673; navigation 2/792; sandbox 1/1,585; prompts 1/271; presenters 1/574; market 1/045; line 1/555.
**Method:** import-graph census for every file and every export; exact-body/identifier scans for the named families; then hand-read every file below marked FULL, the cited regions of every PART, and a pattern sweep (timers, rAF, wall clock, storage, state writes, JSON/stringify, quote/formatters, `stageRequest`, screen routes) over all 162. Nothing changed. Findings from the two earlier reports are referenced, never re-proposed. A `Q` finding is already a queued job; it is listed only where this area adds a concrete line or condition the brief should include.

---

## 1. Coverage ledger

**FULL** = every line read. **PART** = the named regions read, plus the file's exports/imports/callers. **SWEPT** = import/export census + the pattern sweeps above; no line-by-line read.

| Folder | FULL | PART | SWEPT (not line-read) |
|---|---|---|---|
| screens/ (35) | base.js | market.js (imports, 448–487, 645–724, 760–889, 1490–1600, 1620–1760, 1840–1919, 2542–2614, 3040–3148), shipworks.js (1100–1219, 5900–5980), contracts.js (1760–1830), mainMenu.js (250–320), newGame.js (290–350), missionLog.js (2700–2760), pause.js (226–280, 320–410) | achievements, automationPanel, codex, codexRecord, credits, crucible, crucibleDraft, crucibleLabControls, crucibleLabTelemetry, drill, flightFootageCapture, footageVideoCodec, footprint, gameOver, help, manifest, physicsVenues, pilotTree, raceBoard, range, resultsSheet, sandbox, saveLoad, saveNotices, settings, shareCode, stageHull, statistics, techTree |
| station/ (48) | stationApp, stationScreen, serviceQuotes, stationLife, stationArrival, screens/concourse | station/screens/{market,shipworks,contracts,bar,industry,factions,ledger}, concourseModel, barContacts (283–300, 440–580, 1010–1045), dock (130–209), stationEffects, stationDepartureModel, stationHubModel, stationHubFormatters, stationMissionModel, stationBindingMap, stationStyles, tradeReceipt, adBoard (150–209), lawFineDesk, launderService, outfittingGuidance, fenceContact, closedFileRead, conversations | art/*.svg, moduleCardMetrics, icons, stationArt, stationScreen helpers |
| views/ (19) | commodityGlyphs, contractPresentation, fhGlyphs, flightInstruments, hudStylesheet, identity, menuFrames, saveFrame, targetFrame, stationFrames | marketPresentation (1–100 + row/supply callers), navigationFrame, settingsControls, hullIntegrity, velocityRail | hudStyles (3,411 CSS), navigationStyles, hullIntegrityStyles, velocityRailStyles |
| map/ (16) | holoField, mapParityBridge | tacticalMapGrammar (descriptors), flightMinimap (timers/loop sites), mapCamera (exports) | atlasRelief, careersReadout, chartTradeRead, contactVisibility, harborPlan, mapControlMap, mapNavContext, mapRouteRibbon, mapWorkbenchCss, rockFieldRegion, routePreview |
| deckplate/ (18) | — | tokens, icons/index, css, screens (exports/imports) | attend, components, hardware, iconPaths, layout, light, markPaths, marks, materials, motion, paint, shipSheetStyles, transition |
| icons/ (5) | index, commodityGlyphs | itemThumbnails (1–100 + callers) | missionGlyphs, stationGlyphs |
| sim/ (8) | — | stableSelection (120–155) | codexPages, custodyProjection, discoveryKnowledge, missionNextAction, missionRecap, restoredDefeatIntent, tradeTruth |
| panels/ (3) | — | — | handlingProfile, massDelta, moduleRisk (all three are live presenters; no timers) |
| fieldBuild/ (3) | fieldBuildMode (958–1076) | fieldBuildMode (imports, 176–220), fieldArchitectPanels/fieldTacticalCanvas (imports only) | fieldArchitectPanels body, fieldTacticalCanvas body |
| navigation/ (2) | cargoDeck | localSpaceMapModel (exports) | localSpaceMapModel body |
| sandbox/ (1) | — | — | sandboxSetup (dev-only route; hidden by landed job) |
| prompts/ (1) | — | bulkHaulTag (state writes) | bulkHaulTag body |
| presenters/ (1) | — | engineeringPreview (exports/imports) | body |
| market/ (1) | — | tradeLogic (role/stationInfoFor) | tradeLogic body |
| line/ (1) | model (1–120) | model exports/constants | model body (121–555) |

Every one of the 162 files was opened at least at its export/import surface; every live module has at least one traced caller. No file in the scope has zero `src` importers except the three build-time sources (`deckplate/css.js` → `deckplate/screens.js`, `views/hudStyles.js` → CSS sidecar builder) and `station/moduleCardMetrics.js` (tests only; Q).

---

## 2. Ranked findings

Ranked by (player-felt benefit × confidence) ÷ (risk + migration). **F1–F4 are player-felt or correctness-adjacent; F5–F7 are structural; F8–F12 are context/cleanup.**

### F1 — Market: every visible row is priced through the live economy 4× per render, and the change signature recomputes the payload it guards
**[Class 1 / 3]** `src/ui/station/screens/market.js`.

**Proof.**
- The screen shadows the module-level cheap unit readers (`marketQuoteValue(entry, def, side)`, `:660-661`) with `unitBuy`/`unitSell` that call `counterQuote` → `ctx.registry.get('economy').quote(stationId, id, side, 1)` (`:1543-1554`).
- `renderList`'s change signature calls `unitBuy` + `unitSell` + `priceHistory(...).at(-1)` + `heldProfitPct(sell)` for **every visible row** (`:1887-1894`). `commodityRowHtml` then calls `unitBuy`, `unitSell`, `priceHistory`, `presentMarketDrivers` and builds the sparkline for the same row again (`:1706-1727`).
- `renderAll` (`:2542-2549`) runs `renderList` + `renderStage` + `renderConsole` + routes + pulse on every trade (`onTradeFailed` `:2579`, `onHistoryWorldReset` `:2596`), every credits/service event through `stationApp.refresh` (`stationApp.js:1864-1893`) and every 15 s history ACK (`MARKET_HISTORY_REFRESH_MS :670`; ACK → `onChange` → `renderAll` `:836-864`, `:1678-1680`).
- The quote is not a mirror read: `laneSystemFacades.js:203-232` runs the real `economy.quote` on a prototype view over the mirrored root (and may fire `economyMintListing`). `economy.quote` does stationInfo, standing/conditions, `marketContextFor`, `eventsAffecting`, price math (`systems/economy.js:2549-2650`).
- The module-level cheap pair is now **dead code**: every `unitBuy(` / `unitSell(` call in the file is inside `createMarketScreen`, so it resolves to the shadowing functions; `marketQuoteValue` is imported only for those two dead functions (`:42`).

**Scale.** A station market carries an entry for every legal commodity (`ensureMarket`; `tradedList` uses the table keys, `:1495-1508`), ~50–60 rows. Default view `buy`/filter `all` means ~50–60 visible rows: ~100–120 quotes for the signature + ~100–120 for the HTML = **~200–240 full economy quotes per render**, plus ~20 more from `maxAffordableQuantity`'s O(log N) search for the selected row (`economy/tradePlanning.js:17-28`) and the console's selected quote. Repeated on every trade and every 15 s while the Market is open. This is the most-used dock screen.

**Convergence.** Build one row model per render: quote each row once, then derive both the change signature and the row HTML from that model (a cheap scalar signature; no `priceHistory` re-parse). Keep the authoritative `economy.quote` for the selected console and the order confirm; the list may read the mirrored `entry.lastBuy/lastSell` (what the module-level pair did) because the console is where the player commits. Delete the dead module-level pair and the unused `marketQuoteValue` import either way.

**Risk.** Medium: list prices would lag the till by the mirror cadence. That is already visible elsewhere and is corrected by the console quote and the `expectedTotal` guard on execute. If the lead wants the list authoritative, the "one model per render" half still halves the cost with no behaviour change.
**Guard.** Instrument `economy.quote` with a counter in a focused node test that mounts the market with a 55-row fixture and asserts calls ≤ rows + selected-console budget (today ~4×rows). A snapshot test that the row HTML and the console agree on the selected lot.

### F2 — Field-build pill: a full asteroid-lane distance scan every presented frame, in menus and docked too
**[Class 1]** `src/ui/fieldBuild/fieldBuildMode.js:1018-1057`, called unconditionally per UI frame from `src/ui/uiRoot.js:2217`.

**Proof.** `frame()` computes `nearSiteOrClaimable = active || hasNearbyClaimableOrOwnedBody(state)` (`:1031`) before its `if (!active) return` (`:1045`) and regardless of `inFlight`. `hasNearbyClaimableOrOwnedBody` (`:181-217`) walks `state.sites.order` (with an `entities.get` per site) and then **every asteroid** in `entityIndex.asteroids` (or the whole `entityList`), computing a squared distance per rock, returning true only on a hit. In a belt sector with hundreds of rocks, a no-hit frame is a full scan. `uiRoot.frame` runs on every presented frame, so this is ~60 full scans/s while the player flies anywhere, sits at the title, or is docked.

**Scale.** ~60 × asteroid-lane length distance checks per second, idle included, for a pill whose visibility changes on a scale of hundreds of milliseconds. The first audit's U2 fixed the analogous HUD sense-pip walk; this one sits in `fieldBuild/` and was missed.

**Convergence.** (a) Early-out: `if (!inFlight && !active) { hide pill; return }` before any proximity work. (b) Refresh the proximity verdict on the existing low cadence (a 250 ms stride latch, the house `strideDt`/quiet-latch pattern) or read the radar/sense owner's already-computed nearby set instead of a second scan. Keep the pill's behaviour identical.

**Risk.** Low; the pill can appear up to 250 ms later.
**Guard.** A node test calls `frame()` 120× in menu/docked state with an instrumented `hasNearby…` and asserts zero scans; a belt fixture asserts the pill appears within one stride after the ship arrives.

### F3 — "Station by id" exists six ways in this area; the chart's copy scans a different table and cannot see a runtime berth
**[Class 3 / 4]** The authoritative resolver already exists: `src/systems/missionShared.js:90-131` (`stationInfoFor`: authored `STATION_INFO` then the runtime `state.content.sectors` registry). The area re-implements it:

| Site | Source it reads | Shape |
|---|---|---|
| `station/stationApp.js:85-86` `STATION_REC`, `:255-289 resolveStation` | authored `SECTORS`, then `stationInfoFor` fallback | map at import + per-call |
| `station/barContacts.js:283-299 barStationInfo` (+ module `STATION_INDEX`) | authored `SECTORS`; projected `content.sectors` only for Borrowed Sun | map/scan |
| `navigation/cargoDeck.js:36-67` `findStationRecord`, `stationSectorIdById`, `stationPositionById`, `stationNameById` | `state.world.sectors` only | 4 linear scans |
| `station/adBoard.js:195-209 stationForState` | `entityIndex.stations`, then `activeSector.stations` | scan |
| `market/tradeLogic.js:203-221 stationInfoFor` | `activeSector`, then `world.sectors` | scan |
| `sim/stableSelection.js:132-150 findStationByStationId` | `entityIndex.byStationId`, then ship-like iteration | map + scan |

**Scale / proof of waste.** `cargoDeck.buildTradeLanesModel` is O(S²): `modelAndMemoryBeacons` (`:164-196`) loops every station and calls `buildModelBeacon` → `stationInfoForBeacon` → `findStationRecord` (a full `world.sectors` scan, `:36-43`) per station; `nearestStationIdToPlayer` (`:198-216`) loops stations × `stationPositionById` (another scan, `:54-62`); `travelEstimator` (`:286-291`) scans twice per route. ~40 stations → ~1,600 comparisons per model build, plus per-route scans. Called from the chart economy tab (`galaxyMap.js:7070`) and the keyed cargo-deck rebuild (`:7849`, keyed on 5 s bucket/hold/intel). Cost is per open/tab, not per frame; the correctness risk is the reason to converge.
**Correctness risk (convergence argument, not yet reproduced):** a runtime-registered berth (`state.content.sectors`, e.g. a claimed Long Berth) resolves in `stationApp` through `stationInfoFor`, but `cargoDeck.findStationRecord` never falls back to that registry, so a route to/from it can print the raw id, no sector, or no position while the dock names it correctly. Same class for `market/tradeLogic` if the berth only lives in `content.sectors`. This is the "one concept, six answers" failure the professional test rejects.

**Convergence.** One leaf `src/ui/station/stationRecord.js` (or direct import of `systems/missionShared.stationInfoFor`) exposing `stationRecord(state, id)`, `stationPosition(state, id)` (entity index `byStationId` first), `stationSector(state, id)`; migrate the six sites, delete `STATION_REC`, `STATION_INDEX`, and the four cargoDeck scans. `barContacts` needs the sector record, so extend the resolver to return `{ …info, sector }`.
**Risk.** Medium: the six sites read three different data sets today, so a table test must prove each old answer equals the new one for authored, projected and vacant ids.
**Guard.** One test per data source (authored SECTORS, `content.sectors` only, entity-index-only, missing id) × the four fields (name/type/services/position), plus a code ratchet on `function .*Station.*(For|By)`.

### F4 — `state.ui.stageRequest` has four writers against a comment that says it has one
**[Class 4]** `src/ui/screenManager.js:421-423` states "the manager is the only writer of `state.ui.stageRequest`". Actual writers:
- `screenManager.js:478,487` (owner),
- `station/stationApp.js:149` `ctx.state.ui.stageRequest = { ...request, hullDefId }` and in-place mutation at `:156-159` (`request.berthCovered = …; request.__lastStatus = …`),
- `station/screens/shipworks.js:1302,1319` replace it with `{ ...request, hullDefId, shipworksPreviewDecalId }` / `{ ...rest, hullDefId }`,
- `screens/crucible.js:4301,4542,4852` null it for the killcam.

**Proof / risk.** The manager's `syncStageRequest` early-returns when `stageOwnerId === topId` and the scene matches (`:472-484`), so after a screen replaces the object it will not re-add fields it owns; each spread is the only thing keeping `onStatus` alive. A screen that constructs a fresh object instead of spreading (or a new screen doing the same) silently loses the stage status callback / cover flag; `uiStage`/renderer read whichever object is last (`render/uiStage.js:309,386`; `renderer.js:22017`). The comment then tells the next agent the opposite of the truth.
**Convergence.** Manager exports narrow mutators — `setStageHull(defId)`, `setStageCovered(bool)`, `clearStage(scene)` — and screens call those; the request object is replaced only inside screenManager. This is the one-writer rule applied to the one field, not a new system.
**Risk.** Low-medium; the mutators must preserve the current object identity semantics (uiStage compares objects).
**Guard.** Dev assertion (in `syncStageRequest`) that `state.ui.stageRequest` object identity changes only in screenManager during a screen move; a test that switches hull in Shipworks and asserts the berth's `hullDefId` follows and `onStatus` still fires.

### F5 — 3.3 Hz station/concourse rebuilds and the 15 s market ACK: full model + full HTML string, then a string compare *(Q, with the extra lines the queued briefs should name)*
**[Class 1, Q]** `uiRoot.js:2298-2303` calls `def.refresh(ctx,{periodic:true})` every 18 presented frames; `stationApp.refresh` (`:1864-1894`) runs `renderStatus()` before the periodic gate (so the periodic pass pays it), then `concourseScreen.refresh()` (`:1878-1880`). `renderStatus` (`:1597-1781`) builds the full vitals array and HTML strings, 9 service quotes (`actionCosts :1226-1294`), `departureNow`, `munitionsService`, `buildDockArrival` and the handoff; then compares the whole vitals HTML to a signature (`:1723-1729`). `concourse.render` (`screens/concourse.js:83-293`) rebuilds identity, `buildServiceBundle` (quotes), news, handoff, doors and a multi-KB HTML string and compares it (`:290-293`). The market history ACK re-renders all rows unconditionally every 15 s (`F1` above).

Queued jobs: `ui-screens.shell-event-refresh` (delete refreshTop every 18 frames + per-screen 3 Hz timers) and `ui-screens.station-session-model` (revision-invalidated session; concourse stops recomputing contacts/quotes at 3 Hz). **Add to their briefs:** (a) the concourse/renderStatus string rebuild is itself the payload — gate on a cheap scalar revision or event, do not re-mint HTML to discover nothing changed; (b) the market history ACK should only re-render when the history rows differ (compare a per-commodity length/last-sample stamp); (c) `stationApp.refresh` should test `options.periodic` before `renderStatus`, not after.

### F6 — Test-only production: `PAUSING_SCREENS` has no runtime reader, and `isLiveOverlay()` is a constant false with live callers
**[Class 2 / 6]** `src/ui/screenManager.js:22-28` declares a 24-id `Set` whose own comment says it is "retained as an auditable product contract and for audio-policy probes". It has **no runtime reader**: pause behaviour is stack-occupancy based (`:566-581`). Two tests parse the source text to enumerate it (`test/asteroid-sound-routing.test.mjs:135-140,228,306`; `test/tactical-map-second-generation.test.mjs:207`), so the "contract" tests the presence of a list, not any runtime guarantee, and it already names screens with no route (`automation`, `techTree` — Q deletions).
`isLiveOverlay` (`:849-853`) returns `false` by definition; callers still branch on it (`uiRoot.js:1491-1495,2185-2186`; `worldObjectInteraction.js:285`), so three dead branches ship.

**Convergence.** Move the pausing-screen inventory into the test fixture that needs it (the two tests already know how to parse a literal); delete `PAUSING_SCREENS` from production. Delete `isLiveOverlay` and the three caller branches (all unreachable).
**Risk.** Low; tests keep their own list, and the runtime rule (any stack screen pauses) is the one that actually executes.
**Guard.** The rewritten tests assert "any registered screen id pushed onto the stack emits sim:pause" by driving `pushScreen` for each id, not by parsing a Set.

### F7 — Dead exports / dead code in this area (area detail for W6/W21; four fully dead)
**[Class 2]** Census: 111 exports in the 162 files have no occurrence outside their declaration file. Split by whether a job names the file: **22 in files no job names** (18 are used only inside their own file, so the *export* is redundant; 4 are fully dead), **88 in files a queued job names** (do not touch from here; the owning job deletes them).

Fully dead (no reference anywhere in `src`, `test`, `scripts`, `tools`):
- `station/icons.js:71 ICON_NAMES`
- `views/fhGlyphs.js:45 FH_GLYPH_NAMES`
- `views/fhGlyphs.js:48 hasFhGlyph`
- `views/menuFrames.js:30 TITLE_PLATE_SRC`
Plus dead module-level code: `market.js:42 marketQuoteValue` import and `:660-661 unitBuy/unitSell` (shadowed everywhere; see F1).

In job-named files, worth naming because a queued split will otherwise carry them along: `views/flightInstruments.js:6 KIT_BAR_SEGS`, `:8 hullMarkSvg`, `:29 radarKitMarkup`, `:51 setKitBar` (only `mountRadarKit` is imported by `hud.js:111`; the rest are test/fixture surface); `line/model.js` 11 exports used only in-file (`MARK_PREDICTION_S`, `DENIAL_NEXT_ACTION`, `BRACKET_DENIAL_REASON`, `LINE_BREAK_REASONS/_SET`, `LINE_SEVER_REASONS/_SET`, `LINE_LOAD_*`, `offscreenDirection`) — useful to tests? No: the identifier census includes `test/` and these have zero external hits.
Test-only production: `screens/saveLoad.js:890 roundTripSavePortrait` (two tests only — move to a test helper); `station/moduleCardMetrics.js` (Q `ui-screens.del-stage-one-dead` names it).
**Removal/guard:** defer to W6's `scripts/check-dead-exports.mjs` baseline; add these four declarations and the market pair to the first deletion batch. No behaviour change.

### F8 — Two commodity-glyph families, and the market throws one away per row
**[Class 3 + 1]** `src/ui/views/commodityGlyphs.js:14 COMMODITY_GLYPHS` / `:32 commodityGlyphHtml` (15 categories, 1.35 stroke) is the row author's glyph (`views/marketPresentation.js:6`, used for every market row) and the help dial's (`screens/help.js:43,1300`). `src/ui/icons/commodityGlyphs.js:35 COMMODITY_CATEGORY_GLYPHS` / `:116-121 applyCommodityGlyph` (16 categories, 1.8 stroke, grade bar) then regex-replaces the row's `<svg class="of-commodity-icon">…</svg>` with a second drawing for the same category (`market.js:1718`). So every market row builds an SVG that is immediately discarded; and help's price dial draws a *different* set (the views table lacks `bioresource` and `protocol`, so those fall back to `consumer` on help but get their own glyph in the market).
**Scale.** ~50–60 row SVG builds + regex replaces per market render; one visible contradiction between two screens for the same commodity. Not in W6/W10/W15/W18.
**Convergence.** Keep `src/ui/icons/commodityGlyphs.js` (the newer DUST set, with the grade keel); make `views/marketPresentation.js` accept `glyph`/`glyphFor` (it already takes a presentation object) or import the icons set directly; point `help.js` at the same set; delete `views/commodityGlyphs.js` and the replacement step in `market.js`.
**Risk.** Visual: the two drawings differ. The lead should pick the shipped one with a market+help still (`ui-bench --shot=station-market` and `--shot=help`).
**Guard.** Grep ratchet: one `COMMODITY_` glyph table; a fixture row rendered by both the presenter and the screen asserts identical SVG.

### F9 — Fuel/hull fraction reads exist three times with different empty-state answers
**[Class 3]** `station/stationApp.js:248-249` (`hullFrac`, `fuelFrac`; max 0 → 1), `station/serviceQuotes.js:158-172` (`fuelFraction`, `protectionFraction`; max 0 → 1), `station/screens/concourse.js:95-97` (`fuelPct`, `hullPct`; max 0 → 100%). Held/hold fraction adds `stationApp.js:250 cargoFrac` and `concourse.js:92-94` (slots vs volume).
**Risk.** A hull/fuel record with `max: 0` or a missing entity reads 100 % in two places and 0 %/“—” in a third today only if one path changes; the three copies are the classic drift. Low player impact but exactly the "one read model" rule.
**Convergence.** One `station/resourceReads.js` (or fold into the queued `station-session-model`) exporting `fuelFraction(state)`, `hullFraction(state, entity)`, `holdFraction(state)`; all three screens import it. `station-session-model` already names these files.
**Guard.** Table test across `max=0`, missing fuel, dead entity, slots vs volume.

### F10 — Contracts: accept-after-sale polls the sim at 50 ms for up to 2 s
**[Class 4]** `station/screens/contracts.js:245-246` (`SALE_SETTLE_TIMEOUT_MS = 2000`, `SALE_SETTLE_POLL_MS = 50`), `:1796-1801 waitForHoldClear` loops `missionDossierReadiness` every 50 ms after emitting `ui:sell` for the opening salvage lots, `:1825` call site. The comment admits the fixed wait raced the sim reply. It is bounded and only on the recommended first job, but it is a polling substitute for the `economy:tradeCompleted`/cargo-changed event the market already consumes.
**Convergence.** Resolve the promise on the existing trade/cargo event (with the 2 s timeout as the fallback); the market's `pendingTrade` lifecycle is the model.
**Risk.** Low; keep the timeout path so a lost reply still accepts/fails honestly.
**Guard.** Existing accept-after-sale test with the reply delayed beyond the old fixed wait.

### F11 — Docs drift: `src/ui/AGENTS.md` still states the 12 px floor twice, while the script ratchets 14
**[Class 5]** `src/ui/AGENTS.md:15` ("The 12px machine floor remains enforced…") and `:22` ("do not shrink text below the 12px floor"). Live: `scripts/check-type-floor.mjs:32-36` `FLOOR = 12`, `RATCHET_FLOOR = 14`, every file not on the shrinking `UNDER_14` list answers 14; the landed jobs `uiflight.style-floor-ratchet` and `ui-screens.etch-alias-retire` raised the flight skins and retired the etch role. The note is the first thing a UI agent reads and it tells them the opposite of the check.
**Fix.** Two sentences: "14 px at the 1080p reference; the 12 px floor survives only in the files listed in `check-type-floor.mjs` `UNDER_14`" and "never shrink below the file's enforced floor".
**Guard.** A one-line docs check is overkill; the comment in the script is the authority.

### F12 — Chart parity bridge reaches into the chart's private `_clickTargets` every frame *(Q job; coupling detail)*
**[Class 4, Q]** `map/mapParityBridge.js:190-228` runs a rAF loop while the chart root is visible, reading `screenModule._clickTargets` (`:206-210`) from a dynamic import of `galaxyMap.js` (`:177-184`) and writing an SVG transform. If galaxyMap renames that private array the bracket silently disappears (the `Array.isArray` fallback yields no targets). The loop itself is visibility-observed and stops when hidden (good). `ui-screens.chart-routes-and-works` folds the module into the chart render once the second-generation map lands; its brief should carry the private-field note (the chart must expose a typed read model or draw the bracket itself).

### F13 — Market enforces its 15 s history refresh even when nothing changed *(fold into F1/Q)*
`market.js:670` + `:836-864` + `:1678-1680`: the ACK clears/rebuilds the cache and calls `onChange` unconditionally, which calls `renderAll`. With F1 that is the full ~200-quote render every 15 s for a history ring that gains at most one sample per 15 s. Gate on a per-commodity (length,last-t) stamp. Low standalone, high when combined with F1.

---

## 3. Convergence shortlist

1. **One market row model, one quote per row** (F1): quote once, derive signature+HTML; mirror price for the list if the console keeps the authoritative quote; delete the shadowed pair. First cut of the biggest main-thread cost in this area.
2. **One station resolver** (F3): `systems/missionShared.stationInfoFor` + `entityIndex.byStationId`; migrate six sites; delete `STATION_REC`/`STATION_INDEX`/four cargoDeck scans.
3. **One commodity glyph set** (F8): keep `icons/commodityGlyphs.js`; delete `views/commodityGlyphs.js` and the regex replace.
4. **One stage-request mutator** (F4): `setStageHull/setStageCovered/clearStage` in screenManager; delete the three screen-side writers.
5. **Cadence owners** (F5/F13, Q jobs): no `refreshTop` %18, no 3.3 Hz concourse/renderStatus rebuild, no unconditional 15 s market re-render. The briefs already exist; add the string-rebuild and periodic-before-render details.
6. **Test contracts out of production** (F6/F7): `PAUSING_SCREENS` to its tests; `isLiveOverlay` deleted; `roundTripSavePortrait` to a test helper; four dead constants deleted under W6's ratchet.
7. **Field-build proximity once per stride** (F2): stride latch plus mode early-out, or reuse the radar's nearby set.

---

## 4. Suspicions (unproven)

1. **Runtime berth invisible to the cargo deck** (F3 correctness half): the claimed Long Berth/GOLD-HOME lives in `content.sectors`, which `cargoDeck.findStationRecord` never reads. Needs a save with a claimed berth to prove the route/name degradation; the resolver divergence is proven, the player symptom is not.
2. **F1's cost is the felt hitch**: the quote count is proven (≈200–240/render), the millisecond price is not. One T4 market open/trade would settle it; do not build a benchmark campaign.
3. **`economyMintListing` RPC storm** on first market open: `laneSystemFacades.quote` fires one when a row is missing; `tradedList` usually lists only keys present in the mirror, so a storm is unlikely, but a partially mirrored market could emit one per untraded row per render. Unproven.
4. **First-run splash** (`newGame.js:297-349`) writes `sf.firstRunIntroSeen` outside the save envelope and shows a 2.5 s skippable line once per install. This may be the "first-run wall" the owner's `del-first-light` rule targets; the job does not name this flag. Product call, not waste.
5. **`barContacts` import-time listeners/state writes** (`:166-232`) install when the module is first imported, and write `state.ui.barGhostConvoys/barOreLots/_…Bound`. `ui-screens.station-session-model` already moves rumour listeners to session build; check it owns deletion of the `_…Bound` flags too.
6. **`stationApp` vitals patch**: `patchVitals` creates one `<template>` and compares `outerHTML` for three sub-elements per vital per periodic pass (`:1530-1566`). It is inside the F5 cadence; if the job keeps any periodic path, replace the template+outerHTML compare with per-field writes.
7. **Screen exit timer 200 ms hard-coded to the CSS 0.2 s** (`screenManager.js:632`) — the queued `ui-screens.shell-transition-owner` replaces it; until then a CSS timing change desyncs the hide.
8. **`isLiveOverlay` callers** outside this scope (uiRoot/worldObjectInteraction) are dead branches; deleting the API should be done by whoever owns those files.

---

## 5. Clean bills (checked, no finding)

- **`map/holoField.js`**: the hologram is genuinely engineered — 2.5 ms time-sliced proxy resolve, nearest-first queue, a settled offscreen layer redrawn only on view settle/move, `WeakMap` shape cache, no per-frame rebuild. The only nit is its private wall-clock copy (W14 family).
- **`screenManager.js` focus/scroll/visibility**: one focus trap listener, snapshot/restore, strict `inert`/`aria-hidden` sync, prewarm/paintWarm with explicit single-frame layout, exit-timer cancel on reopen. Good guards; findings F4/F6 are contract/dead-code only.
- **`screens/base.js`**: mounts once, renders on show/action only, field canvas repaints on resize, no timers held, no per-frame work.
- **`station/stationLife.js` / `stationArrival.js`**: 500 ms bounded tick, generation tokens on every async reply, timers cancelled on hide/invalidate, receipt arbitration with a 60 s fail-open. No leak found.
- **`icons/itemThumbnails.js`**: raster WebP map with SVG fallbacks, cached style id, no per-row network or canvas work; only the glyph family (F8) overlaps.
- **`views/flightInstruments.js` / `identity.js` / `contractPresentation.js` / `stationFrames.js`**: pure string builders; dead exports are F7, no runtime waste.
- **`deckplate/` generators** (`screens.js`, `tokens.js`, `css.js`, `components.js`, …): build-time CSS sources consumed by `scripts/lib/buildUiCssSidecars.mjs` and tests; no runtime import. The queued `ui-screens.style-legacy-sweep`/sidecar jobs own their retirement.
- **`map/tacticalMapGrammar.js`, `map/contactVisibility.js`, `map/harborPlan.js`**: pure descriptors/geometry, no timers or state.
- **`panels/`**: pure presenters (`handlingProfile`, `massDelta`, `moduleRisk`), all three live, no timers.
- **`sim/`**: pure read models (and already queued for `ui-screens.read-models-to-core`); no new waste.
- **`market/tradeLogic.js` route math**: pure over state; the stationInfoFor copy is F3, the role classifier is W10.
- **`saveLoad.js` slot data memo**: generation-keyed, capped at 6, avoids multi-MB parses on re-pick (`:903-916`); the localStorage fallback is the queued `ui-screens.save-index-consumers`, not a new finding.

---

## 6. Counts

- Files: 162 (159 JS + 3 SVG). Lines: 103,002.
- Findings new to this report: 13 (F1–F13); of these 2 are runtime/player-felt (F1, F2), 1 correctness+convergence (F3), 1 one-writer (F4), 1 cadence Q-extension (F5), 1 test-contract/dead API (F6), 1 dead-export list (F7), 1 competing-drawing (F8), 1 readout family (F9), 1 polling coupling (F10), 1 docs drift (F11), 1 private-field coupling (F12), 1 low render gate (F13).
- Queued (not re-proposed): F5 (2 jobs), F12 (1 job), plus the market/station/render jobs listed in F5/F13; `ui-screens.del-automation`, `del-stage-one-dead`, `station-onto-stack`, `station-session-model`, `shell-event-refresh`, `format-and-names`, `kit-helpers-one`, `save-index-consumers`, `station-quotes-shared`, `market-optimistic-trade` already own their files.
- Dead exports: 111 in area; 4 fully dead; 18 export-only in no-job files; 88 in job-named files. Test-only production exports named: 2 (`roundTripSavePortrait`, `moduleCardMetrics` module is Q).
- Verified unused import: 1 (`marketQuoteValue`, F1).
- Unchanged: nothing written except this file.
