# Adventure set pieces

The authored, physical places of Adventure: the five "pro five" expeditions, the Ceres worksites and the Pallas/Tethys venues. Each one is a fixed place with its own owner system, built from real bodies, ropes and receivers. This page covers the owners, their numbers and the open gate problems.

## 1. What the player meets

In Adventure the player finds optional jobs in fixed spots, each solved by physical work. Nothing here is a menu.

- **Ceres Belt** has the most: the Shipbreaking Yard (strip a hull by releasing clamps and towing parts to a ring), the Hinge Works (three industrial accidents to defuse), Breakwater Spur (restore two cartridges and run a freight spur), the SWITCHBACK convoy (escort or steal one freight carriage) and the Kinetic Catalysts bench.
- **Vesta Forge** has TOWJAW (a borrowed-hull boss with armor plates), BLACKBOX RUNS (a finite wreck holding a flight recorder and a reactor memory core) and GLASSWAKE (carry samples through a moving storm front).
- **Pallas Drift** has the Counterweight Circuit, seven timed skill events at one apron.
- **Tethys Junction** has the Cinderglass Job (a disputed freight pod) and the Anvil Orchard (a finite ledger of gas pods).
- **Helios and Ceres** can offer the Morrowlight salvage tender. The RATCHET rig workshop has no sector gate. The salvage outfits (rival tow crews with a memory) are offered in Ceres and Vesta.
- Hubs advertise the five expeditions: bar rumors and Chart leads read `PRO_FIVE_SIGNPOSTS`.
- Every site offers several ways to solve it (Pull, Shove, Pin, Bomb, Rig, guns, the Massline). Pay follows the confirmed physical result, never possession alone.
- Swarm does not use these. The five Crucible arena laws are reused as Adventure sites as ambient machinery, not jobs.

## 2. How it works

**Registration.** `src/features/proExperienceSystems.js` exports `createProExperienceSystemEntries`. It builds fresh owners for the yard, rigWorkshop, salvageTender (+Prompt), counterweightCircuit (+Prompt), breakwaterSpur (+Prompt), salvageOutfits (+Prompt), industrialDisasters and cinderglassJob (+Prompt). `src/core/registry.js` spreads it, and `src/runtime/nodeSystemFactoryTable.js` does too. The pro-five owners are added directly, with the same factories, in both `src/core/registry.js` and `src/runtime/nodeSystemFactoryTable.js`: `convoyRaid` (`createConvoyRaidProductionSystem`), `towjaw` (`createTowjawSystem`), `derelictExpedition` (`createDerelictExpeditionSystem`), `stormChase` (`createStormChaseSystem`) and `kineticCatalysts` (`createKineticCatalystsRuntime`). Init, update, clock and scope tables live in `src/runtime/authoritativeSystemManifest.js`. The pro-five owners and cinderglassJob are flight-only by mode scope with the Adventure event set; rigWorkshop's mode scope is Adventure.

**Browser side.** `src/features/proExperiencesBrowser.js` exports `mountProExperiencesBrowser` (called by `src/ui/uiRoot.js`), `presentProExperiencesFrame` and `releaseProExperiencesPresentation` (called by the render update phase). It owns only presentation: prompt cards, Three meshes and audio cues. It borrows the registered `*Prompt` systems and drops its meshes on `save:restoring`, `sector:exit`, `game:new` and `game:newGame`. Gameplay decisions go back as intents over the main-to-sim events listed in `src/core/mainToSimEventSurface.js` (for example `shipbreakingYard:action`, `breakwaterSpur:action`, `cinderglassJob:action`, `convoyRaid:command`, `counterweightCircuit:action`, `industrialDisasters:command`, `rigWorkshop:choose`, `salvageOutfits:choose`, `salvageTender:action`). The worker projects bounded read views back (`src/runtime/laneSystemFacades.js`, for example `state.derelictExpeditionView`).

**Invitations.** Most owners are offered by an encounter in `src/data/encounters/`: `8101-pro-five-towjaw.js`, `8102-pro-five-derelict-expedition.js`, `8103-pro-five-convoy-raid.js`, `8104-pro-five-storm-chase.js`, `8105-pro-five-kinetic-catalysts.js`, `8201-pro-yard.js`, `8202-pro-rig-workshop.js`, `8203-pro-salvage-tender.js`, `8204-pro-salvage-outfits.js`, `8205-pro-industrial-disasters.js`. Each is a `selfRegistered` trigger whose `runtime` (`fire`/`choose`/`tick`) is owned by the feature. The encounter owns only the offer. The feature owner owns every body, custody record, reward and save row. `src/systems/encounterDirector.js` filters the trigger by `gates.sectorIds`.

**One owner per state.** Each feature writes only its own key. Cargo owns stock transfer, economy owns credits and exactly-once settlement, combat owns damage. Features send intents to those owners.

| Feature (dir under `src/features/`) | Where | Save key |
|---|---|---|
| `shipbreakingYard` (`SHIPBREAKING_YARD_SITE`, `SHIPBREAKING_LAYOUTS`) | Ceres, near `station_ceres` | `shipbreakingYard` |
| `industrialDisasters` (`SITE`, `SCENARIOS`) | Ceres, local (-1520, 240) | `industrialDisasters` |
| `breakwaterSpur` (`BREAKWATER_*`) | Ceres, local (-1250, -1650) | `world.breakwaterSpur` |
| `convoyRaid` (`SWITCHBACK`) | Ceres, local (-1500, -700) | run-scoped, cleared by `runReset` |
| `kineticCatalysts` (`TRIAL_CONFIG`, `KINETIC_CATALYSTS`) | Vesta, local (920, -1260) | run-scoped |
| `towjaw` (`TOWJAW`) | Vesta | run-scoped |
| `derelictExpedition` (`BLACKBOX_RUNS_SITE`) | Vesta, local (1660, -1600) | run-scoped |
| `stormChase` (`STORM_CHASE_SITE`) | Vesta, local (1500, -1650) | run-scoped |
| `counterweightCircuit` (`VENUE_SECTOR_ID`, `VENUE_LOCAL`) | Pallas, local (1800, -600) | `world.counterweightCircuit` |
| `cinderglassJob` (`CINDERGLASS_JOB_SECTOR_ID`) | Tethys | `world.cinderglassJob` |
| `rigWorkshop` (Ceres bench), `salvageTender`, `salvageOutfits` | Adventure flight | `rigWorkshop`, `salvageTender`, `salvageOutfits` (each a top-level save key) |

`src/core/runReset.js` lists the run-scoped owners (`convoyRaid`, `towjaw`, `derelictExpedition`, `stormChase`, `kineticCatalysts`) and the rest, so New Game clears them. Restores validate before they change anything and never respawn lost bodies or reissue paid rewards.

**Other authored places.**
- `src/data/adventureArenaSites.js` and `src/systems/adventureArenaSites.js` (`ADVENTURE_ARENA_SITE_RADIUS` 520, `updateAdventureArenaSites`, `activeAdventureArenaSiteAt`) turn Crucible laws into Adventure sites, such as the Forge in Vesta.
- `src/data/anvilOrchard.js` (`ANVIL_ORCHARD`, `createOrchardRecord`, `normalizeOrchardRecord`) is the Orchard's saved ledger, with native bodies in `src/core/anvilOrchardNative.js`.
- The Iron Maw capital boss lives in `src/data/encounters/capital-boss/iron-maw.js` (`IRON_MAW`, `IRON_MAW_JAW_BEATS`).

**Signposts.** `src/data/expeditionSignposts.js` (`PRO_FIVE_SIGNPOSTS`, `expeditionSignpostsForSector`, `expeditionBarRumorRowsForSector`) is read by `src/ui/chart/chartScreen.js` and `src/ui/station/screens/bar.js`.

## 3. Rules and numbers in force

- **SWITCHBACK** (`SWITCHBACK`): entry radius 360, offer 75 s, 4 carriages (min 3, max 5), speed 26, run 300 s, latch range 32 / speed 12 / hold 1.2 s, receiver speed 14 / hold 1.5 s / player range 150, escort pay 720, defense bonus 240, theft pay 1650, 200 off per lost or collateral item, abandon range 1700 / 14 s grace, at most 2 raiders and 3 escorts.
- **BLACKBOX RUNS**: offer 90 s (`OFFER_S`), invitation radius 1350, resume radius 1800, layout cap 40 bodies (`MAX_EXPEDITION_BODIES`), receiver radius 26, dwell 2.5 s, receiver max speed 10, pressure 0.11 per second (`EXPEDITION_LIMITS`), default rewards 900 (recorder) and 1400 (core), obstacle pressure shutter 7 / vent 10 / relay 13. Variants are `split_keel`, `shear_step`, `hooked_stern`.
- **GLASSWAKE** (`STORM_LIMITS`, `STORM_CHASE_SITE`): 6 samples, extraction radius 76, sample charge 4 s (`STORM_LIMITS`); offer range 1600, return grace 90 s, 17 owned bodies (`STORM_CHASE_SITE`). Patterns: `lee_arc`, `cross_shear`, `return_hook`.
- **Kinetic Catalysts** (`TRIAL_CONFIG`): offer 75 s, trial 240 s, leave radius 850, 4 bodies. Three catalysts (`CATALYST_IDS`): `orbital_magazine` (3 bodies, 36 orbit radius), `aftershock_core` (12 capacitor up front, 1.15 s delay, 10 s cooldown), `load_bridge` (link cost 6). All three share one exclusive module group.
- **TOWJAW** (`TOWJAW`): 3-6 armor plates, leash 780, disengage range 650, max fight 240 s, spring 4.2 / damping 3.8.
- **Hinge Works** (`SITE`): radius 220, discover 560, three scenarios `drift`, `corridor`, `cascade`. Pay is capped at 1000, 180 per person saved, 80 per equipment, 120 per cargo. Reputation is capped at 5.
- **Shipbreaking Yard**: three layouts (`lark` fee 80, `bellwether`, `vesper` fee 520), discovery 560, work range 95, receiver radius 38 / speed 7, at most 3 open jobs.
- **Breakwater Spur**: two 18 t cartridges (`BREAKWATER_CARTRIDGES`, hull 900), commission cost 4 scrap + 1 electronics, cooperative jobs pay 90 / 160 / 180, bonded charter bond 100 and pay 220, discovery radius 650, action radius 150, offer 20 s.
- **Counterweight Circuit**: seven events (`soft_berth` to `counterweight_finale`), first completion pays 60 cr (`REWARD_CR`) and the finale 150 cr (`REWARD_CR_FINALE`), repeats are practice, offer range 160, discover range 760, at most 12 dynamic bodies.
- **Cinderglass Job**: 18 t pod `CG-7`, latch hull 60, deposit 150, Tala pays 450 intact or 300 damaged (hull below 0.9), broker pays 300.
- **RATCHET** (`RIG_JOB_DEFS`, `RIG_JOB_LIMITS`, `RIG_LIMITS`): jobs `needle` (pay 180), `kiln` (300), `relay` (220, needs the other two settled), min travel 180, receiver radius 75, 2 rigs, 8 parts per rig.
- **Morrowlight** (`TENDER_CONFIG`, `TENDER_STAGES`): discover 650, offer 210, service range 100 / speed 8, four stages with costs 45 cr + 1 electronics, then 180 cr + 4 scrap + 2 electronics, then 320 cr + 6 scrap + 3 electronics.
- **Salvage outfits** (`SALVAGE_OUTFITS_LIMITS`, `OUTFITS`): offer range 650, delivery radius 65 / speed 12, tow deadline 240 s, up to 3 active meetings. Crews: `keel` (Keel Union) and `latch` (Latchkey). Each opportunity has three towable originals (drive cradle 280 t / 12 scrap, radiator frame 100 t / 7, tooling rack 35 t / 4). The player is paid 8 cr per remaining scrap unit delivered. The cooperation bonus starts at 80 cr, a rescue bargain pays 50 cr extra.
- Anvil Orchard (`ANVIL_ORCHARD`, Tethys): 3 sockets, 4 cycles each, 48 units, calm 600 / forecast 120 / gust 300 ticks.

## 4. Decided, not yet built

- Fix the GLASSWAKE gate and port Towjaw and stormChase onto the manifest; every venue offers two or more solutions, enforced by a lint on the descriptor.
- Port shipbreakingYard, salvageTender and salvageOutfits to the site job runner (job `content.sites-carryjob-ports`).
- Port circuit, convoy, breakwater and cinderglass to the site job runner and delete the per-venue settle code and identity caches (job `content.sites-job-ports`).
- One owned-entity roster and save-remap helper for the set-piece features, Towjaw first (job `gameplay.setpiece-roster`).
- The Foundry set-piece kit art (billet stack, press column, gatehouse arch, smelter bank) is a planned art job (job `rc.foundry-kit-art`).
- Open verification, not code: ordinary-camera play of Breakwater, Counterweight Circuit and Cinderglass, cold-load Continue in the browser worker, and BLACKBOX RUNS pacing of 8-12 minutes.

## 5. Traps

- **Three expedition gates disagree with their sites.** `encounterDirector` filters triggers by `gates.sectorIds`, while the owner's own check wants Vesta. GLASSWAKE (`8104`) is gated to `sector_pallas_drift` while `STORM_CHASE_SITE` and its `wrong_sector` guard want `sector_vesta_forge`. BLACKBOX RUNS (`8102`) is gated to `sector_io_reach` while `BLACKBOX_RUNS_SITE` and its `fire` want Vesta. Kinetic Catalysts (`8105`) is gated to `sector_ceres_belt` while `TRIAL_CONFIG` wants Vesta. As written, none of the three can be offered by the director. `PRO_FIVE_SIGNPOSTS` also points the bar and Chart at those gate sectors, so a pilot is sent where it cannot be offered. Job `content.sites-last-venues` covers the fix.
- The signpost for GLASSWAKE uses encounter id `pro_five_storm_chase`, while the trigger id is `glasswake_storm_chase` (`STORM_CHASE_ENCOUNTER_ID`).
- Occupant generations are fresh after Continue. Custody binds back only through each save owner's remap with exact tags. Binding by entity id alone is wrong.
- Rewards settle through keyed, one-time receipts (`rewardReceipts`, paid records). A new payout path goes through the economy owner, with no caller-supplied amount.
- A body that has left the sector is lost, not respawned. Restore code does not mint a replacement original.
- Presentation modules stay out of the Node table: `nodeSystemFactoryTable.js` takes only sim owners, never `shipbreakingYard/browser.js` or Three.js code.
- The prompt systems are registered once. `mountProExperiencesBrowser` borrows the registered instance and builds its own only when mounted without a registry; a second prompt owner would double every card.
- Presentation admission: Counterweight Circuit, Industrial Disasters and Cinderglass have `presentationReady` events in the main-to-sim surface. Counterweight Circuit's presentation emits it for admission, so a headless host has to supply it.

## 6. Where to change X

- Pay, radii, timers for one venue: that feature's `definition.js` or `catalog.js` (SWITCHBACK in `convoyRaid/catalog.js`, Breakwater in `breakwaterSpur/definition.js`, Hinge Works in `industrialDisasters/scenarios.js`).
- Where or when a venue is offered: its `src/data/encounters/8xxx-pro-*.js` trigger (`gates`, `zoneTypes`, `cooldownS`) plus the owner's own sector check.
- A new venue: add a feature dir, register in `proExperienceSystems.js` or `registry.js`, then add its ids to `authoritativeSystemManifest.js` (init order, update order, mode scope, event scope), `runReset.js` and `mainToSimEventSurface.js`.
- Prompt cards and meshes: the feature's `presentation.js` / `prompts.js`, via `proExperiencesBrowser.js`.
