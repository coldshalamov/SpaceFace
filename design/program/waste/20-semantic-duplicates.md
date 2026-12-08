# 20 — Semantic duplicates: the one-authority register

**Read-only audit, 2026-12-08.** Tree read: `d14ea468379` plus the working tree (other agents'
edits are live). No build, boot, or test was run; every claim is a code read plus caller trace.
This pass does not re-report the 64 findings in `00a` or the 22 in `00b`. It starts from the
families those reports named (W3/W4/W5/W10/W14/W15/W19/W20) and covers **one concept implemented
in more than one place where the copies are not byte-identical** — the gap `00b` §6 admits.

**Status corrections to `00b` found while tracing callers:** **W5 has landed** —
`core/runState.js` exports `isLiveSurvivalRun` (`:355`) and `liveSurvivalRun` (`:372`), and the
eight files `00b` named import it; there are no private copies left, so do **not** schedule W5
again. **W10 is under-counted by one** — `roleFor` has a fourth copy at `systems/economy.js:680`
(see F8). **W11/W14/W19/W20 and W3/W4 are unchanged** (no `saveCard.js`, `wallNow.js`,
`core/plain.js`, `core/entityAccess.js`, `core/entityIndexRead.js`).

## 0. Headline counts (this pass)

| Metric | Count | How measured |
|---|---:|---|
| Concepts registered (one row each) | 28 | §1 |
| Concepts with **no** single authority | 9 | §1 rows marked `none` |
| Concepts already **divergent today** | 10 | §1 rows marked `DIVERGENT` |
| Run/survival phase predicates | 26 `_liveRun` + 55 inline | `git grep` + read |
| Sim-clock helper definitions | 50+ | name census (`simNow` 34, `simTimeOf` 13, …) |
| Guarded `state.simTime` reads / tick-fallback reads | 663 / 185 | literal census |
| `state.ui.docked === true` checks | 122 | literal census |
| Commodity-name definitions | 16 | name census |
| Station-record lookup definitions | 8 | name census |
| FNV-1a literal implementations | 69 | `2166136261` census |
| Run-seed readers | 12+ | name census |

## 1. The one-authority register

Legend: **Authority** = the implementation that should win (or `none`). **Copies** = other
implementations, not every call site. **Risk** = what drifts if one copy changes.
`Q` = already covered by an open job in `plans/first-hour/jobs-v2.json`; not re-proposed.

| # | Concept | One authority (or none) | Copies (exemplars) | Risk today | Mechanical migration |
|---|---|---|---|---|---|
| 1 | Simulation seconds | `state.simTime`, written once in `core/coreSystem.js:696` | 50+ named helpers (`simNow`/`simNowOf` ×34, `simTimeOf` ×13, `simTickOf`, `currentTick` ×2, tick-only ×3) + 185 tick-fallback expressions | **DIVERGENT**: tick/60 vs simTime after frozen ticks | one `simNowS`/`simTick` in `core/clock.js` |
| 2 | Frame / presentation clock | `render/worldFrame.js` + `presentedTick` (`Q` engine.frame-clock-*) | render-side `performance.now` clocks, HUD clocks | Q | Q |
| 3 | Wall clock `now()` | `core/clock.nowMs` → `perfRuntime.perfNow` | 25 copies, 4 shapes (W14) | latent; W14 open | W14 |
| 4 | Live survival run | `core/runState.isLiveSurvivalRun` (`:355`), `liveSurvivalRun` (`:372`) | 26 `_liveRun` (25 plants + runSession) + 55 inline `run.kind === 'survival'` | **DIVERGENT**: victory treated differently | §F1 |
| 5 | Run terminal phase | `core/runState.RUN_PHASES` (`:12`) | 3 plants omit `victory`; `survivalRewards` ended-only | **DIVERGENT** | `isRunTerminalPhase` in runState |
| 6 | Docked state | **none** (six representations) | 122 `docked === true` sites, five predicates | **DIVERGENT** | `core/dockState.js`, §F3 |
| 7 | Entity / player access | **none** (`core/entityAccess.js` absent) | 60+ `entityById`/`playerEntity`/`playerOf` (W3) | W3 open | W3 |
| 8 | Entity-index readiness | **none** (`core/entityIndexRead.js` absent) | 233 `__spacefaceEntityIndexV1` checks, 9 version helpers (W4) | W4 open | W4 |
| 9 | Player record vs player ship | `state.player` (record) vs `state.entities.get(state.playerId)` (ship) | mixed names; `vfxWakeRegistry.playerOf` returns the record | W3 | rename, W3 |
| 10 | Settings defaults | `core/defaultSettings.defaultSettings` | `save/saveSystem.js:280-287,10543`, `ui/screens/settings.js:1428,1806`, `ui/input.js:1670` | latent (values equal today) | export constants, §F10 |
| 11 | Feature setting keys | **none** | `showDamageNumbers` vs `gameplay.damageNumbers` | **DIVERGENT** | §F4 |
| 12 | Run seed | **none** (`state.meta.seed` de facto) | 12+ `seedOf` readers, 0/1/`state.seed` fallbacks | **DIVERGENT** on partial states | `core/rng.runSeed`, §F9 |
| 13 | Market role | `economy/marketModel.roleFor` (`:562`) | `systems/economy.js:680`, `ui/market/tradeLogic.js:221`, `ui/navigation/cargoDeck.js:69` | latent (identical today) | §F8 |
| 14 | Commodity display name | `ui/commodityNames.commodityDisplayName` (`:81`) | 16 definitions, four fallbacks | **DIVERGENT** | §F7 (Q F11-TEXT) |
| 15 | Station record lookup | **none** | 8 definitions, three shapes | **DIVERGENT** for runtime berths | §F6 |
| 16 | Station service availability | `systems/economy.stationOffersService` (`:311`) | 30+ direct `services.includes`, enqueue gate, two UI summaries | **DIVERGENT** on empty list | §F2 |
| 17 | Station / sector names | `data/sectors.STATION_BY_ID` (`:1554`), `SECTOR_BY_ID` | 2 `stationNameFor`, 2 `sectorLabel`, `cargoDeck.stationNameById` | latent | `placeNames.js` |
| 18 | Current sector accessor | `state.world.currentSectorId` | ~20 local `currentSectorId(state)` helpers + 40 inline | latent | one accessor in `core/worldRead.js` |
| 19 | Sim-to-main event names | generated `core/mainToSimEventSurface.js` + per-owner constant tables | raw strings in `systems/story.js`; `tether:broke` alias | **DIVERGENT** (2 dead listeners) | §F11/F12 |
| 20 | Event bus | `core/eventBus.createBus` (`:232`) | one class; no second bus | none | keep |
| 21 | Save version reader | `data/saveVersion.CURRENT_VERSION` + `readSaveVersion` | 3 copies (W11) | W11 open | W11 |
| 22 | Save card projection | **none** | 4 shapes (W11/W22) | W11 open | W11 |
| 23 | Math / clone / freeze | `core/math.js`; no `core/plain.js` | 56 freeze / 80 clone / 379 math (W20) | W20 open | W20 |
| 24 | Stable serialize / numeric parity / pose alpha | **none** | 2 copies each (W19) | W19 open | W19 |
| 25 | FNV-1a hash | **none** | 69 literal implementations | latent (content/replay keys) | `core/hash.js`, §F15 |
| 26 | Order / owner tables | `runtime/authoritativeSystemManifest.js`, `ui/screens/settings.js:164` | no second system list; settings table guarded by test | none found | keep |
| 27 | Localization lookup | `localization/sourceText.localizeText` (`:119`) | no second path; no direct catalog readers outside `localization/` | none | keep |
| 28 | Cargo capacity | `data/cargoSlots.js` + `systems/cargo.slotFitFor` (`:290`) | market imports both; no divergent slot math | none | keep |

## 2. Findings

### F1 — 25 plant copies of the live-run gate; three still run after a Swarm **victory**
**[3/4]** `src/systems/plants/*.js` — 26 `_liveRun()` definitions (`runSession.js:1131` is the
owner; the other 25 are plants), plus `survivalRewards.js:118 liveRun` and `killReplay.js:39 liveRun`.
The authority now exists: `core/runState.js:324 liveSwarmRun`, `:335 liveSwarmRunUntilEnded`,
`:355 isLiveSurvivalRun`, `:372 liveSurvivalRun` (W5 landed — the eight copies it named are gone).

**Proof / scale:** the 25 plant gates share `run.kind === 'survival'` + `isSwarmRuleset`, then
split into five phase policies: `inactive|ended|victory` (16 plants), `inactive|ended`
(`broodShortcutPlant.js:75`, `dingPlant.js:103`, `nightlyGhostPlant.js:73`), `phase !== 'active' &&
!== 'wave_intro'` (`figureheadPlant.js:122`), `phase !== 'active'` (`oneShotShortPlant.js:73`,
`reversedRobberyPlant.js:113`, `rungPlant.js:75`), and an allow-list (`sweeperRoutePlant.js:144`,
`waveBackPlant.js:114`). `liveSwarmRunUntilEnded` (`runState.js:340`) excludes `ended` but **not**
`victory`, so its three callers (`swarmChain.js:38`, `swarmElites.js:55`, `swarmJuice.js:36`) run
through a win. Every Swarm tick, 25 plants; the three `inactive|ended` gates stay live through the
`victory` phase (the results window) and can fire a scene over it — player-felt at the win.

**Convergence:** add one `liveSwarmRunInProgress(state)` to `core/runState.js` (kind + ruleset +
validator, phase not `inactive|ended|victory`). Move all 25 plants to it; a plant that genuinely
needs a narrower phase passes a predicate, not a copied gate. Make `liveSwarmRunUntilEnded` also
exclude `victory` (or rename it `liveSwarmRunNotEnded` and document the victory exception).
Keep `liveSwarmRun` for the rewards/telemetry path that must settle after a win.

**Risk:** low. The validator is tick-cached; the phase test is a string compare. A plant whose
authored content really wants to play over the victory screen (none says so) would need an explicit
exception.
**Guard:** a table test over every `RUN_PHASES` row × the three run kinds asserting the gate answer;
a test that a `{kind:'survival', ruleset:'swarm', phase:'victory'}` state makes every plant
`_liveRun()` return null.

### F2 — "Which services does this berth offer?" has one quoted authority and three inverted readers
**[3/4]** `src/systems/economy.js:311 stationOffersService` is explicit:
*"A berth whose row is missing, or whose services list is absent or empty, offers nothing:
'unknown' must never read as 'all verbs'."*

**Proof / scale:** `systems/stationServices.js:522-527` only refuses when
`profile.services.length && !profile.services.includes(need)` — an **empty** list short-circuits
the refusal, so a runtime berth with no services can start a repair/refuel job (the comment on
`:523-524` claims it mirrors the quote layer; it does not). `ui/station/concourseModel.js:617`
treats `!services.length` as has-yard and prints the full stock summary;
`ui/dockArrival.js:538-540` returns `[]` gaps ("nothing missing"); `ui/station/stationApp.js:1252`
reads `resolveStation(ctx).services` directly and bypasses the Long Berth branch
`stationOffersService` handles at `:317-322`. `serviceQuotes.js:309,357,429,524` already uses
`stationOffersService`, so the quote layer and the enqueue gate disagree on the same berth. Every
dock and every repair/refuel/scan quote can quote "unavailable" and then accept the job (or the
reverse), or show a shipyard door the berth does not run.

**Convergence:** keep `stationOffersService` as the one gate. `stationServices.enqueuePlayerJob`
calls it instead of reading `profile.services`; `concourseModel`, `dockArrival`, `stationApp`
call it too. Delete the local `services.includes` checks that decide availability (keep
`services.includes` only where it is genuinely a data filter, not an offer gate).

**Risk:** low; the empty-list rule is already the written contract. The only regression is a berth
that *intends* "empty = legacy = all", which would then need an authored services row.
**Guard:** table test with `services: []`, `['repair']`, `['refuel']`, a Long Berth stage 0/3 row,
and a missing id; every consumer returns the same answer.


### F3 — "Docked" has six representations and five predicate shapes (122 checks)
**[3/4]** No authority. The state has `ui.docked`, `ui.dockedStationId`, `player.flags.docked`,
`player.dockedStationId`, `entity.flags.docked`, and `state.mode === 'dock'|'station'`.
Five shapes: strict `ui.docked === true` (most of the 122);
`ui.docked === true || ui.dockedStationId != null` (`systems/stageKillers.js:266`,
`systems/adventureArenaSites.js:238`, `systems/capitalBossRuntime.js:464`,
`systems/plants/pl07Witness.js:97`); `docked === true && hasStationId(dockedStationId)`
(`ui/uiRoot.js:338`); `docked === true || (docked == null && !!dockedStationId)`
(`ui/kit/journalStrip.js:47`); `docked === true || player.flags.docked`
(`systems/warrantHunterWaves.js:148`, `world/activityRuntime.js:542`).

**Proof / scale:** `git grep -c "docked === true"` = 122. Strict readers decide whether the world
ticks (`core/catchupPolicy.js:50`, `core/coreSystem.js:570`) and whether combat receipts fire
(`systems/combatOutcome.js:327`). A state with `dockedStationId` set but `docked === false` is
"docked" to four systems and "in flight" to the other 118; `journalStrip` treats `docked == null`
as docked when an id exists, `isDockedStationState` requires `docked === true`. Save restore, a
failed undock, or a runtime berth can produce that shape: the sim keeps ticking combat while the
station screen is mounted, or the station mounts for a ship the sim thinks is flying. Every
dock/undock, save restore and screen-stack pause.

**Convergence:** one leaf `src/core/dockState.js` (no imports):
`isDocked(state)` = `docked === true || (docked == null && validStationId(dockedStationId))`;
`dockedStationIdOf(state)`; `isDockedStationState(state)` (strict, for screen mount). Move the 122
sites by folder (core → systems → ui). Keep `ui.docked` as the only writer.
**Risk:** medium because 122 sites include save/restore and presentation freeze; batch by folder and
run the existing dock/save tests per batch.
**Guard:** a table test over the five shapes (`docked` true/false/null × stationId present/absent ×
player.flags.docked); a grep ratchet that `docked === true` appears only in `dockState.js` and the
writer.


### F4 — Two settings keys for damage numbers, with opposite defaults; the legacy key is a permanent veto
**[3/4]** `src/core/defaultSettings.js:10` `showDamageNumbers: true`; `:60`
`gameplay.damageNumbers: false`.
`src/ui/floatingText.js:728-729` and `:845-846` require **both** to be not-false.
`src/ui/screens/settings.js:1184` toggles only `gameplay.damageNumbers`.
`src/save/profileSettings.js:26` persists `showDamageNumbers` as a root key;
`:62` persists `damageNumbers` as a gameplay picker.
`src/save/saveSystem.js:10490` normalizes only `gameplay.damageNumbers`.

**Proof:** `git grep showDamageNumbers -- src` returns only `defaultSettings`, `profileSettings`,
`floatingText` (plus a review snapshot); there is **no writer and no migration** for the root key.
`profileSettingsSnapshot` (`saveSystem.js:10604-10607`) copies every `PROFILE_ROOT_KEYS` value into
the profile, so a legacy `showDamageNumbers: false` is stored forever.

**Drift consequence:** a player who turned damage numbers off before the OVH-06a rename can never
turn them on: the Settings toggle writes `gameplay.damageNumbers: true`, but the stale root veto
still returns early. New profiles carry a meaningless `true`, and the truth is split between two
keys with opposite defaults.

**Convergence / scale:** `gameplay.damageNumbers` is the authority; delete `showDamageNumbers` from
`defaultSettings` and `PROFILE_ROOT_KEYS`; add one migration that moves a legacy
`showDamageNumbers === false` into `gameplay.damageNumbers` (or deletes it under the R10 default-off
ruling); `floatingText` reads one key. Every damage number, session and legacy profile.
**Risk / guard:** low; restore a save with `showDamageNumbers: false`, turn the toggle on, assert a
number renders; grep ratchet that the old key is gone.


### F5 — "Sim now" has 50+ helpers and two clocks; frozen ticks advance one and not the other
**[3/4]** `core/coreSystem.js:695-696` `state.tick++` and `state.simTime += dt` are the writers.
`core/authoritativeSimStep.js:69` increments `state.tick` on the **frozen** (dock/menu/pause/
sector-cook) path and does not touch `simTime`. 663 guarded `simTime` reads; 185 expressions fall
back to `tick / 60`.
Name census: `simTimeOf` ×13 (`careers/ladders/ladderShared.js:112`, `careers/origins/careerOrigins.js:109`,
`systems/environmentalMachinery.js:168`, `systems/freightLane.js:96`, `systems/hazardTotems.js:64`,
`systems/survivalArena.js:973`, `systems/swarmBossTricks.js:62`, `systems/swarmChain.js:170`,
`systems/swarmCourseTwists.js:46`, `systems/swarmEvents.js:53`, `systems/swarmFloor.js:106`,
`systems/swarmJuice.js:63`, plus `swarmElites.js:136 simTickOf`); `simNow`/`simNowOf` ×34
(`combat/lifecycle.js:124`, `combat/targetSelect.js:114`, `data/arsenalPresentation.js:62`,
`data/powerPreview.js:79`, `data/throwForecast.js:27`, `systems/bombs.js:140`,
`systems/hullBurst.js:66`, `systems/lootShards.js:353`, `systems/lineProgression.js:29`,
`systems/impulseCharges.js:101`, `systems/swarmDrops.js:61`, `systems/dyingHull.js:123`,
`systems/choirReliefBerth.js:29`, `systems/scavengerOccupationSwitch.js:83`,
`systems/rescuedWorkerReturn.js:52`, `careers/origins/prospectorOrigin.js:80`,
`ai/ambientPredation.js:1263`, `audio/bombAudio.js:229`, `ui/promptDeck.js:262`, plus inline consts
in `ui/survivalHud`, `ui/swarmJuiceHud`, `render/lawArenaDressing`, `render/lineHardware`,
`runtime/laneSimulationService`); tick-only ×3 (`ai/playerAwareness.js:34`,
`ai/shovePanic.js:66`, `ai/ventPress.js:117`); `currentTick` ×2
(`systems/presentationAdapters.js:1037` uses `| 0`, `systems/presentationOrchestrator.js:1979`
uses `Math.trunc`).

**Proof:** the two fallback semantics are visible side by side: `ai/playerAwareness.js:34` returns
`state.tick / 60` whenever `tick` is an integer (tick-only, no `simTime`), while
`combat/lifecycle.js:124-128` returns `state.simTime` first and only falls back to `tick / 60`.
After a dock or menu freeze, `tick/60` is larger than `simTime` by the frozen duration, so the
tick-only timers (`playerAwareness.revealUntil`, `shovePanic`, `ventPress`) expire while the
simTime-based ones (`damage.lastDamageT`, `lifecycle.until/ruptureAt`) pause. The same event can
therefore be "old" to one system and "current" to another across a dock.
`currentTick`'s `| 0` wraps above 2^31 while `Math.trunc` does not, a second (unlikely) divergence.

**Scale:** every tick, every system that reads a cooldown/deadline. The bug window is every undock
and every menu close.
**Convergence:** add `simNowS(state)` and `simTick(state)` to `src/core/clock.js` (it already owns
`SIM_DT`/`TICKS_PER_SECOND`), with one documented fallback:
`Number.isFinite(state.simTime) ? state.simTime : (Number.isFinite(state.tick) ? state.tick / 60 : 0)`.
Replace the 50+ helpers. Keep tick-only reads only where the field is a tick counter (`startedTick`),
and label them `simTicksBetween`, not "now".
**Risk:** low; pure reads. Do not change the fallback to tick/60 in a system that previously
returned 0 on a partial state without checking its tests.
**Guard:** unit test with `{tick: 600, simTime: 5}`, `{tick: 600}`, `{}`; `check:sim` exact; grep
ratchet to one definition.


### F6 — Eight station-record lookups, three shapes; runtime berths disappear in half of them
**[3/4]** Eight: `economy/stationMarketProfile.stationInfo:16` (runtime content then static
`STATION_INFO`; no id/name/record), `systems/missionShared.stationInfoFor:90` (runtime content; full
record shape), `ui/market/tradeLogic.stationInfoFor:203` (active sector → all sectors → live entity),
`ui/navigation/cargoDeck.findStationRecord:36` (sector records only; **no live entity/runtime
berth**), `ui/galaxyMap.findStationRecord:3504` (own copy),
`ui/station/barContacts.barStationInfo:283` (`STATION_INDEX`, runtime scan only for the borrowed-sun
berth), `ui/station/stationApp.resolveStation:255` (`ctx.station` → `STATION_REC` →
`stationInfoFor`), `systems/economy.stationOffersService:311` (Long Berth special case).

**Proof / drift:** `economy.stationInfo` returns `{type,size,factionId,sectorId,tier,neighbors,
security,services,marketEquilibriumFactors}`; `missionShared.stationInfoFor` returns
`{id,name,type,...,record}`; two different maps are built from `SECTORS`
(`stationMarketProfile.js:4-14`, `missionShared.js:87`). `cargoDeck.findStationRecord` scans
`sectorRecords` and never asks the live entity, so the claimed Long Berth is `null` there while
`stationApp`/`economy` resolve it. The same berth id can have a name on the concourse, no name in
the cargo deck hint, a catalog price in one path and a live price in another, and no services on one
screen but the full set on another. Every station screen, chart, cargo deck and market quote.
**Convergence:** one `src/world/stationLookup.js` exporting `stationRecord(state, id)` with one
precedence (live entity → runtime `content.sectors` → static `STATION_BY_ID`),
`stationInfo(state, id)` (normalized fields), `stationName(state, id)`, `stationSectorId(state, id)`.
Move the eight callers; delete the private maps/scans. `stationOffersService` stays on top as the
service gate. `missionShared.ALL_STATIONS` can be built from the same source.
**Risk:** medium — the shape changes, so migrate one caller per commit with the screen's test.
**Guard:** table test over static station, Long Berth, live-only station, missing id; every consumer
returns the same id/name/services.


### F7 — Commodity display names: 16 definitions, four different fallbacks, one already returns the raw id
**[3]** Authority exists: `src/ui/commodityNames.js:81 commodityDisplayName` (documented "always a
non-empty string with no underscore; never the raw id").
Copies: `systems/cargo.js:196`, `crafting.js:40`, `fragileCargo.js:70`, `shipLedger.js:126`,
`boreDeadDrop.js:28`, `data/contactHail.js:1347`, `systems/stationContacts.js:112`,
`ui/asteroid/inspector.js:37`, `ui/marketNews.js:66`, `ui/missionPreflight.js:338`,
`ui/screens/automationPanel.js:2780`, `ui/screens/drill.js:724`, `ui/station/barContacts.js:1009`,
`ui/adventureDecisions.js:63`, `ui/pirateParleyPrompt.js:38`.

**Proof / drift:** `cargo.js` falls back to `String(commodityId || '')` (raw `cmdty_foo`);
`fragileCargo` to the raw id or ore name; `shipLedger` to `humanizeId(id,'unlisted cargo')`;
`inspector/drill/barContacts` to `commodityDisplayName`; `missionPreflight`/`adventureDecisions` to
`'cargo'`; `marketNews` to `'the market'`; `contactHail` to uppercase `'CARGO'`. The same
removed/unknown commodity reads `cmdty_foo`, "Cargo", "Unlisted cargo" or "CARGO" depending on the
screen. `F11-TEXT` is queued and says "18 commodityName copies"; this is the concrete list. Every
cargo/market/mission line.
**Convergence:** all 16 call `commodityDisplayName`; keep only the per-screen `toUpperCase()` at the
call site. Delete the private tables and fallbacks.
**Risk:** low; display-only. Some systems (cargo ledger) may want the raw id for a key — keep the
raw id at those call sites explicitly.
**Guard:** a table test with `cmdty_ore_iron`, a missing id, and `''` asserting the wrappers agree;
grep ratchet to one definition.


### F8 — `roleFor` has four copies; W10 named three (the economy owner is the fourth)
**[3]** `economy/marketModel.js:562 roleFor` (exports; guards `!stationType`),
`systems/economy.js:680 roleFor` (does not guard `stationType`; same output),
`ui/market/tradeLogic.js:221 stationRoleFor`, `ui/navigation/cargoDeck.js:69
stationRoleForCommodity`.
**Proof:** the four bodies are the same two `includes` tests; W10 lists only marketModel, tradeLogic,
cargoDeck. `systems/economy.js` is the credits/stock owner and the one place a role change is most
likely to start.
**Drift consequence:** a new station type alias or a third role (`both`, `refine`) is added to the
economy copy and not the UI copies; the market row is minted as `produce` while the trade screen
shows `consume`, or a `none` row is hidden. Visible contradiction on the same screen.
**Convergence / scale:** keep `marketModel.roleFor`; import it in `systems/economy.js`, `tradeLogic`,
`cargoDeck`; delete the three private copies. Every market row and trade-screen row.
**Risk / guard:** low, identical today; table over every station type × a produce/consume/none
commodity; one-definition ratchet.


### F9 — Run seed: 12+ readers, fallbacks 0, 1, and `state.seed`
**[3/4]** Fallback 1: `careerContracts.js:48` (also reads `state.seed`), `v2FlavorRuntime.js:491`,
`careerOrigins.js:113`, `aftermathWrecks.js:331` (`(seed >>> 0) || 1`), `lastArgument.js:11`
(`?? 1`, so 0 stays 0). Fallback 0: `surrenderRecovery.js:1072`, `hullIdentity.js:65`,
`aceMemory.js:2478`, `observability/sessionSamplers.js:222`, `warrantHunterWaves.js:92`,
`pirateDisguise.js:63`. `surveyFix.js:47-51` reads `state.seed` then 0.
**Proof / scale:** the twelve bodies above; only `careerContracts` and `surveyFix` read `state.seed`
when `meta.seed` is absent, and `lastArgument` treats 0 as present while `aftermathWrecks` treats it
as absent. A headless/test state with `{seed: 5}` or `{}` gives different procedural picks per
system; a save with `meta.seed = 0` is seed 1 to half the systems and 0 to the other half. Every
procedural offer/encounter/name and every replay.
**Convergence:** one `src/core/rng.js` (or `core/runSeed.js`) exporting `runSeed(state)` with one
rule (`meta.seed >>> 0`, else `state.seed >>> 0`, else `0`), and `seedUnit(...)`. Replace the 12+.
**Risk:** low; the live path always has `meta.seed`, so `check:sim` should not move.
**Guard:** a test that every consumer returns the same value for `{meta:{seed:0}}`, `{seed:7}`, `{}`;
`check:sim` exact.


### F10 — Settings defaults live in four files; a pad/autosave change must be made four times
**[3]** `core/defaultSettings.js:56` (autosave 300), `:71` (`orbitAssistStrength: 'standard'`),
`:101` (gamepad `{enabled:true, deadzone:0.12, invertY:false, scheme:'twinstick'}`).
`save/saveSystem.js:280-287` private `DEFAULT_FLIGHT_MODE/PHYSICS_BACKEND/CONTROL_SCHEME/
MASSLINE_RELEASE_ASSIST/ORBIT_ASSIST_STRENGTH/AUTOSAVE_INTERVAL_S`; `:10543` restates the gamepad
object. `ui/screens/settings.js:1428,1806` restate it; `ui/input.js:1670` falls back to 0.12;
`settings.js:1180` hardcodes the autosave options 0/60/120/300.
**Proof / drift:** values are identical today, so latent. Change the deadzone to 0.1 and a fresh
game uses 0.1, a restored profile with no gamepad object gets 0.12, the Settings row writes 0.12,
pad navigation uses 0.12; change autosave and the row still offers 300. `profileSettings.js` says
defaults live in gameState, the sanitizer comment (`saveSystem.js:10495`) says the same, while the
constants live in saveSystem. Every new game, profile restore and Settings open.
**Convergence:** export the six `DEFAULT_*` and one `DEFAULT_GAMEPAD` from
`core/defaultSettings.js` (or a leaf `core/settingsDefaults.js`); import them in saveSystem,
settings.js and input.js. Derive the autosave option list from one `AUTOSAVE_INTERVAL_OPTIONS`
array. `Q` partly: `audio-save.save-autosave-constants` covers autosave only.
**Risk:** low; values are equal today.
**Guard:** a test that `defaultSettings()` equals the sanitizer output for an empty profile, and that
every value in the Settings autosave row exists in the constant.


### F11 — `tether:broke` and `tether:broken`: two names for the end of the line
**[3/4]** `systems/tetherGameplay.js` emits `tether:broken` from the authority cut and `tether:broke` at
`:499` (target lost), `:1487` (boundary break), `:1508` (echo), `:2523` (accepted). `broken`
listeners: `render/vfx.js:3039`, `ui/masslineHud.js:1072`, `systems/volatileExposure.js:217`,
`systems/vesper.js:53`, `systems/impulseCharges.js:246`, `systems/ilexArk.js:47`,
`systems/encounterDirector.js:401`, `story/storyLedger.js:563`, `sports/kineticLeague/live.js:42`,
`gallery/orbital/system.js:32`, `features/counterweightCircuit/physical.js:436`,
`systems/capitalBossEncounters.js:603`, `tetherGameplay.js:317`. `broke` listeners:
`ui/stuntCallout.js:1000`, `systems/faction_understory.js:720` (and its `:730` list has both),
`systems/telemetry.js:435`, `tetherGameplay` internal.
**Proof / scale:** the two names live in the same file with different payload contracts
(`tether:broke` carries `reason: 'target_lost'|'accepted'`; `tether:broken` carries the authority
receipt). `masslineHud` listens only `broken`; `stuntCallout` only `broke`; `faction_understory`
both (`:720` and the `:730` list). A listener that wants "the line ended" picks one and silently
misses half the endings; a future reason on the wrong name is invisible to the other half. Every
tether release/break and every line-end VFX/voice/log.
**Convergence:** `tether:broken` is the one event (with `reason` including `target_lost`/`accepted`);
emit it at the four `broke` sites in the same order (the comments at `tetherGameplay.js:298-299`
already pin the order), move the `broke` listeners, delete the alias. If a strict migration window
is wanted, one `onLineEnded` adapter subscribes to both and is the only place the old name appears.
**Risk:** medium; the audio/vfx order depends on `broken` firing after the authority cut. Keep the
emit sites where they are; only rename.
**Guard:** a test that a deliberate cut and a target-lost release both call the same listener once;
a grep ratchet that `tether:broke` is gone.


### F12 — Career-origin names are re-typed in `story.js`; two listeners wait for names nobody emits
**[3]** `careers/origins/careerOrigins.js:92-103` defines `CAREER_ORIGINS_EVENTS`
(`OFFERED: 'career:origins:offered'`, `DECLINED: 'career:origins:declined'`,
`ACCEPT: 'career:origin:accept'`, `DECLINE: 'career:origin:decline'`, …).
`systems/story.js:199` listens `career:origin:offered` (singular, no emitter anywhere);
`:200` listens `career:origin:declined` (singular, no emitter). The owner emits the plural at
`careerOrigins.js:445,477` (offered) and `:777` (declined).
`story.js:201` and `:205` listen the correct plural, so the career ledger works today.
**Proof:** the producer/consumer census: `career:origin:offered` and `career:origin:declined` have
zero `emit` sites in `src/`; `career:origins:offered`/`declined` have emits and other listeners
(`ui/screens/missionLog.js:2803-2805`).
**Drift consequence:** the two singular listeners are dead today; the trap is that a future cleanup
sees "both spellings handled" and deletes the plural listener, silently stopping career facts. A
rename in `CAREER_ORIGINS_EVENTS` also leaves story.js on the old strings with no error.
**Convergence / scale:** import `CAREER_ORIGINS_EVENTS` in `story.js` and use `OFFERED`/`DECLINED`
(and the accepted/abandoned names at `:202-211`); delete the two singular listeners. Event-driven;
career ledger facts.
**Risk / guard:** low; grep ratchet that the career event strings appear only in `careerOrigins.js`
and the forward set; a test that declining an origin records exactly one fact.


### F13 — Credit readers: station header rounds, market floors, two `fmtCredits` copies
**[3]** `ui/station/stationApp.js:247` `credits` = `Math.max(0, Math.round(...))`;
`ui/station/screens/market.js:463` `credits` = `Math.max(0, Math.floor(...))`;
`ui/screens/mainMenu.js:381 fmtCredits` = `Math.round` + `' cr'`;
`ui/screens/saveLoad.js:296 fmtCredits` = the same body.
`core/numberFormat.js:67 formatCredits` is the declared formatter authority.
**Proof:** the station header (`stationApp`) and the market (`market.js`) are mounted together; the
two `fmtCredits` bodies are identical today but separate. `systems/economy.js:534 normalizeCredits`
rounds and `:607` reads with `Math.round`, so the live wallet is integer today; the drift is latent
until a fractional payout (a percentage, a partial refund, a loan interest) reaches the wallet.
**Drift consequence:** at a fractional balance the header says 101 cr and the market's affordable
quantity is computed from 100; the player sees a one-credit contradiction on the same screen, and
the save card/title can format differently.
**Convergence / scale:** one `creditsOf(state)` in `core/playerRead.js` (or `core/numberFormat`)
using the economy's `normalizeCredits` rule, and one `formatCredits`; delete the four. Every station
visit, save slot and the title. `Q` partly: `uiflight.tx-hud-formatters` and
`ui-screens.format-and-names` cover HUD/name formatters, not these station readers.
**Risk / guard:** low, display-only; formatter/reader test for 99.5, 0 and a negative; one-definition
ratchet.


### F14 — "Adventure" is defined by the absence of a survival run, five different ways
**[3]** `combat/stuntWitnesses.js:21` `!state.run || state.run.phase === 'inactive' || kind === 'adventure'`;
`response/mercyService/live.js:19` the same;
`systems/wreckCourt.js:867` the same (with `s.run`);
`systems/nestVisit.js:14` `!s.run?.kind || kind === 'adventure' || phase === 'inactive'`;
`systems/lanternWardWork.js:35` `state.run?.kind !== 'survival' || phase === 'inactive'`.
**Proof:** the five lines; `liveSwarmRun` and `liveSurvivalRun` already answer the survival half, so
the adventure half should be their negation.
**Drift consequence:** a `lab` run or a survival run whose `kind` is missing is "adventure" to some
systems and "not adventure" to others; a mercy/wreck-court/stunt scene can fire inside a non-Swarm
run. The `phase &&` guard is absent in two copies, so an `undefined` phase is treated as live.
**Convergence / scale:** add `isAdventureMode(state)` (and `isLiveRun(state)` if needed) to
`core/runState.js`: `const run = state.run; return !run || run.kind === 'adventure' ||
run.phase === 'inactive';` — one rule, the negation of `isLiveSurvivalRun`. Move the five.
Event-driven + per tick in the wreck/mercy paths.
**Risk / guard:** low; a table over no run, adventure, inactive survival, active survival, lab.


### F15 — FNV-1a is hand-written 69 times, with different seeds, returns and char handling
**[3]** `git grep -c 2166136261` = 69. Sim-adjacent: `core/activityScheduler.js:12`,
`core/frameTruth.js:108`, `core/simSnapshot.js:41`, `observability/sessionSamplers.js:105`,
`data/worldPressure.js:334`, `data/environmentMaterials.js:71`, `ai/stack.js:841`,
`data/raceLevels.js:837`, `data/rockSubstances.js:81`, `runtime/adventureStationRecipes.js:17`,
`runtime/adventureSpectrumRecipes.js:13`. Presentation: 50+ (`vfx.js:1175`,
`partsLibrary.js:1346,20986`, `fleetLook.js:104`, `nocturne/content.js:23`, …).
**Proof / drift:** variants are offset `2166136261` vs `2166136261 ^ seed` (`hullDustWake.js:45`,
`sectorWind.js:42`), `charCodeAt` vs `for..of` code points, `entityId` as offset
(`energyBoltPool.js:27`), and returns `>>> 0`, padded hex (`simSnapshot.js:48`) or `/4294967296`
(`combatContactVfx.js:21`). Two modules deriving the same stable key (material variant, sector code,
content id) can disagree after one copy is fixed or seeded; a replay golden or content hash moves
for a reason nobody can see. `Q`: `F-PRIMITIVES` names `hash`; 69 is the honest scope.
Sim/content copies are determinism-sensitive.
**Convergence:** one `src/core/hash.js` exporting `fnv1a32(textOrParts)`, `hashUnit(textOrParts)`
(0..1), `hashHex`; replace the sim/data/runtime copies first, then the render salts (mechanical).
Keep `hashCanonicalText` as a thin alias over `hashHex` so the replay ring's format is unchanged.
**Risk:** low if the chosen variant matches each existing output; do the sim copies with
`check:sim` and one golden re-record only if a hash is deliberately changed.
**Guard:** a property test that the leaf matches each replaced implementation over ASCII + non-ASCII
strings, then the golden.


## 3. Convergence shortlist (one authority wins, callers move, copies die)

1. **Run gates** — `runState.js` `liveSwarmRunInProgress`/terminal helpers; 25 plants + 55 inline (F1/F14).
2. **Dock state** — `core/dockState.js`; 122 sites, batched by folder (F3).
3. **Station record + service gate** — `world/stationLookup.js` + `stationOffersService` (F2/F6).
4. **Sim clock** — `core/clock.js` `simNowS`/`simTick`; 50+ helpers, 185 fallbacks (F5).
5. **Settings** — one defaults leaf + one damage-numbers key + one profile classification (F4/F10).
6. **Run seed** — `core/rng.runSeed`; 12+ readers (F9).
7. **Names** — `commodityDisplayName` for 16; `roleFor` for 4; `formatCredits` for 4 (F7/F8/F13).
8. **Event contract** — one `tether:broken`; career constants imported by story.js (F11/F12).
Runner-up: `core/hash.js` for the 69 FNV copies (F15), after the sim/data ones are listed.


## 4. Suspicions (unproven, do not schedule as fact)

1. **`state.mode === 'dock'` is a real mode.** `faction_meridian.js:1163` treats it as docked;
   `onboarding.js:1543` and `data/inputContexts.js:142` accept `'station'`; `titleEntry.js`/
   `gameState.js` only set `false`. If a save or host writes either value, those readers disagree
   with the 122 `ui.docked` readers. I found no writer in the live route.
2. **`showDamageNumbers` may be a deliberate legacy mirror.** No writer exists, but a review snapshot
   (`review/native-save-ghost-compat-v1/files/src/save/saveSystem.js:7298`) projected it; a probe or
   external tool could write it. The player-facing veto is proven regardless.
3. **`liveSwarmRunUntilEnded` allowing victory may be intentional** for victory juice
   (`swarmJuice`, `swarmChain`, `swarmElites`). The name and the three plant copies say otherwise.
   The design call is the lead's; the duplicate is not.
4. **`stationServices` empty-list allowance may be a legacy-berth fallback.** The authority's comment
   says the opposite, and two UI surfaces read empty as "all". Check the Long Berth stage rows before
   deleting it.
5. **`canonicalStateHash` vs `hashCanonicalText`** — two "canonical state hashes" with different
   scopes and FNV variants; a test that compares them would pin a false equivalence.

## 5. Clean bills (verified)

- **Event bus:** one `createBus` (`core/eventBus.js:232`); generated forward set; no second bus.
- **System order / clocks:** `runtime/authoritativeSystemManifest.js` one list; `update ⊆ init`,
  every update id in exactly one clock (`:643-770`).
- **Localization:** `sourceText.localizeText` (`:119`) one runtime path; no catalog readers outside
  `localization/`.
- **Cargo capacity:** `cargoSlots.freeSlotCount`/`slotUnitsFit` + `cargo.slotFitFor`; market imports both (`market.js:28-29`).
- **Heat tiers:** `heat.heatLevelFor`/`wantedTierFor`/`wantedTierInfo` only; every UI reader imports.
- **Motion preference:** `accessibility.applyMotionPreference` (`:265-277`) reconciles
  `motionPreference` and the `video.motionReduce` mirror.
- **Swarm ruleset id:** one literal, `data/swarmRuleset.SWARM_RULESET` (`:3`); raw `'swarm'` in data files is a register row, not a contradiction.

## 6. Limits

- Static read; no boot; claims are trace-based. Counts are censuses; a dynamic key would be missed.
  W3/W4/W11/W14/W15/W19/W20 remain open; W15 was not extended beyond the 00b exact-body scan.
