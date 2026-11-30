# SpaceFace Module Map

> **What this is:** the single index of "which file does what, which implementation is LIVE,
> and where to start reading." If you don't know where something lives, start here.
> Companion to `AGENTS.md` (policy), `docs/README.md` (documentation routing), and
> `docs/COMMON_BUGS.md` (debugging playbooks).
>
> This map describes the working tree, not a recorded HEAD snapshot. Run `git status --short` and
> verify the relevant import/selection seam before editing; the shared tree changes continuously.
>
> **Live vs legacy:** the engine has flag-selected backend swaps (see `AGENTS.md` §5).
> Files marked 🟢 are default-on. Files marked ⚪ are fallback/test-fixture only — editing them
> has no effect in normal play. Defaults are `physicsBackend:'rapier-dynamic'`,
> `aiBackend:'sg06-tactical'`, and `flightBackend:'v3'`; `src/core/gameState.js` declares them and
> `src/save/saveSystem.js` force-stamps them during normalization.
>
> **System vs library:** a *system* is registered with the runtime manifest and its realm's registry.
> It receives its declared init, simulation, presentation or event hooks.
> A *library module* lives in `src/systems/` but is just imported by other code — it does NOT run
> on its own. Marked 📚 below.

---

## Plan of record & gates

Design truth: the [rulings](../design/overhaul/00_RULINGS.md) (owner's words settled into law),
[01 The game](../design/overhaul/01_THE_GAME.md), the [engine spec](../design/overhaul/10_ENGINE.md),
[23 backend program](../design/overhaul/23_BACKEND_PROGRAM.md), [24 finish program](../design/overhaul/24_FINISH_PROGRAM.md),
[25 first-hour plan](../design/overhaul/25_FIRST_HOUR_PLAN.md), [26 directions ledger](../design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md),
[27 duplicate systems](../design/overhaul/27_DUPLICATE_SYSTEMS.md), [28 performance targets](../design/overhaul/28_PERFORMANCE_TARGETS.md).
Open work: [build_map.md](../build_map.md) (big chunks) + the INFERENCE board. Worker lanes run from
`design/program/fleet/packets/` under the [fleet PROTOCOL](../design/program/fleet/PROTOCOL.md).
Gates (through the lock, never two game boots at once): `npm run gate`,
`npm run check:backend` (targets in doc 28),
`node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`,
`npm run check:sim`, `npm run check:src-syntax`, `npm run check:src-imports`.

## Boot & core

| File | Role | Notes |
|---|---|---|
| `index.html` | DOM shell + Three.js importmap. z-layered: canvas (0) < vignette (5) < hud (10) < modal-backdrop (90) < screens (100) < toasts (1000) < alerts (1100). | `#ui-root` is `pointer-events:none`; interactive children opt back in. |
| `src/main.js` | Boot + bootstrap. **Boots to Main Menu** (`state.mode='menu'`). On `game:new` → save transition deferral → `startNewGame()` → builds world → **hard gate: refuses flight if authored assets not ready** → `state.mode='flight'`. Token creation and startup both wait for any synchronous restore to drain. | Don't weaken the asset-ready gates — they prevent silent procedural-fallback ships. |
| `server.js` | Zero-dependency static dev server (port 8123). | Browser route is the primary player path. |
| `electron/main.cjs` | Optional desktop shell. Serves the SAME game route on private port 41788. Player saves also go to the shared loopback store both shells read. | Shell-only; must not change gameplay/assets/reachability. Isolated evidence must not use the player save directory. `check:launch-policy` enforces. |
| `src/core/gameState.js` | `createGameState(seed)` — the single flat `GameState`, including default backend flags and raw input axes (`actions.*` are added by input.js). | The one state object every system reads/writes. See `AGENTS.md` §6 for single-writer rules. |
| `src/core/eventBus.js` | The event bus. All cross-system comms. Event names: `domain:verb`, lowercase, `:`-delimited. | ARCHITECTURE §0.3, §4.4. |
| `src/core/registry.js` | Full browser registry for explicit main mode and worker fallback; selects flight/AI backends and materializes manifest init/update order. Worker callers delegate to the presentation registry. | Loaded asynchronously by main when the full browser simulation is needed. |
| `src/runtime/presentationRegistry.js` 🟢 | Default worker route's main-thread registry: presentation owners, read/intent facades, gamepad polling, render phase and keepalive forwarding. | The worker retains simulation ownership. Both registries share manifest identity and lifecycle code. |
| `src/runtime/laneSystemFacades.js` | Synchronous mirrored reads and existing command/RPC seams for worker-owned systems. | Shared by presentation callers; simulation mutations reach the worker owner. |
| `src/runtime/registryLifecycle.js` / `bindRuntimeToState.js` | Shared initialization, rollback, dependency-ordered one-shot teardown and lightweight state/runtime binding. | Binding does not import the authoritative system factories. |
| `src/core/loop.js` 🟢 | Facade over `simulationRunner.js` + `presentationRunner.js`. 60 Hz sim, render every frame, catch-up capped at 4 steps (`MAX_CATCHUP_STEPS`). | ARCHITECTURE §2. Order itself lives in `src/runtime/authoritativeSystemManifest.js`. |
| `src/core/timeEffects.js` 🟢 | Sole runtime writer of `state.timeScale`. Per-state singleton; minimum named request wins (`0` pause, fractions slow-time, `1` normal). | Requests are transient/nonserialized; owners clear only their own source. |
| `src/core/runTransitionGuard.js` 🟢 | Monotonic ownership for async New Game/load readiness. Privately branded token identity rejects forged/cloned generation objects; the issued current token commits once. | Complements save's synchronous latest-route deferral queue. |
| `src/core/sim.js` / `simSnapshot.js` | Deterministic sim harness + canonical serialization (for replay hashing). | `canonicalStringify` is the hash basis — change it and all goldens break. |
| `src/core/entity.js` | Entity factory + the single entity store (`state.entities: Map` + `entityList`). | ARCHITECTURE §0.15 — `combatants` is a derived per-tick index, NOT a separate store. |
| `src/core/physics.js` / `physicsAuthority.js` 🟢 / `rapierCollisionWorld.js` / `spatialHash.js` | Physics: Rapier dynamic bodies (live), the single-writer authority membrane (only thing that writes pos/vel/rot), core's spatial hash (cell 64 wu). | Everything else emits force/torque/impulse commands through `physicsAuthority`. |
| `src/core/rng.js` | mulberry32 + `hash32` helpers. `state.rng` is the core sim stream. | Determinism. Never `Math.random()` in sim. |
| `src/core/sg02DynamicBodyOwner.js` | SG-02 dynamic-body owner tracking (Rapier). | Used by physics authority + aiPorts. |
| `src/core/perfRuntime.js` | Per-system perf timing (`recordSystem`/`recordPhase`). | Powers the perf probes. |
| `src/core/math.js` | Shared math helpers. | |

---

## Shared presentation reads

These libraries expose the same reads used by their simulation owners, without importing the full
owner into the window's startup graph. They do not register simulation ticks. Existing owner exports
remain available for callers that already use them.

| Library | Shared read / owner |
|---|---|
| `src/core/flight/flightPresentationReads.js` | Autopilot target and docking approach, plus target-assist profile transforms; used by `flightV3.js`, route ribbons and combat targeting. |
| `src/combat/leadAngle.js` | Ballistic lead solver shared by weapons, targeting and the gunnery HUD. |
| `src/core/orchardPoseReader.js` | Current Orchard native-pose reader registration; physics registers, presentation reads. |
| `src/core/fields/fieldReadModel.js` | Field lifecycle, deployment/body prediction, collector fitting and published field snapshots; shared with `systems/fields.js`. |
| `src/systems/scannerReadModel.js` | Hostility, contact mass/threat tier and scanner range; shared with the scanner owner and its UI/render consumers. |
| `src/systems/miningBeamTargetingRead.js` | Beam eligibility/range and haul threshold; shared by mining, input and target UI. |
| `src/economy/stationMarketProfile.js` | Catalog/runtime station profiles and salvage contraband policy; shared by economy and cargo. |
| `src/ui/map/routePreview.js` | Pure charted-route preview and world-owned cost formatting; `galaxyMap.js` retains screen state and charting policy. |

## Flight (two implementations — V3 is live)

| File | Role | Live? |
|---|---|---|
| `src/systems/flightV3.js` 🟢 | **LIVE flight controller.** Production adapter over the propulsion stack. Writes force/torque/impulse through `physicsAuthority`. | YES — selected by default `flightBackend:'v3'`. |
| `src/systems/flight.js` ⚪ | Legacy flight controller. Directly edits `e.vel`/`e.rot` via `flightDynamics.js`. | Default-off fallback. Statically imported by `registry.js` and directly used by compatibility/sim checks; do not delete or edit for default gameplay. |
| `src/core/flight/propulsionCatalog.js` 🟢 | V3 propulsion profile catalog (thrust/drag/vmax per ship role). | YES — V3's math. |
| `src/core/flight/propulsionKernel.js` 🟢 | V3 force integration kernel. | YES. |
| `src/core/flight/flightTelemetry.js` 🟢 | V3 telemetry export for HUD/radar. | YES — read by `ui/hud.js`, `ui/radar.js`. |
| `src/core/flightDynamics.js` ⚪ | Legacy flight math (`resolveFlightProfile`, `stepPlayerFlight`). | NO for flight — BUT still imported by `src/systems/aiPorts.js` + legacy `check:sim` scripts. Do not assume it's fully dead. |
| `src/core/constraints/masslineController.js` | Tether/grapple constraint solver. Imported by `src/combat/attachments.js` (the tether system), NOT by either flight controller. | Live — used by tether. |
| `src/systems/cruise.js` | Cruise tier (3s charge, 4× speed, agility crush, drop on damage/mass-lock). Emits `cruise:dropped`. | Live. `check-cruise.mjs` exists. |
| `src/systems/impulseCharges.js` | Impulse charges (sticky lob Q/Y, R-detonate radial impulse). | Live. |

---

## AI (one stack — SG-06 tactical is live)

> The live stack is `tacticalAI.js` + `src/ai/` + `aiPorts.js`. The old compatibility
> `src/systems/ai.js` was deleted in Q4; there is no second AI backend to edit by mistake.

| File | Role | Live? |
|---|---|---|
| `src/systems/tacticalAI.js` 🟢 | **LIVE AI system** (thin factory). Wires the `src/ai/` stack into the registry under the `'ai'` slot. | YES — always selected. |
| `src/ai/stack.js` 🟢 | `TacticalAIStack.update` — the per-tick AI driver. | YES. |
| `src/ai/perception.js` 🟢 | Builds per-ship sensor frames; counts `hostileContacts`/`visibleThreat` feeding the director. | YES. |
| `src/ai/director.js` 🟢 | Encounter pacing — ramps pressure based on perceived threat, emits reinforcement requests. | YES. |
| `src/ai/squad.js` 🟢 | Contact merge and target voting. Its selection is advisory; final execution revalidates engagement authority. | YES — read `docs/COMMON_BUGS.md` §2. |
| `src/ai/shipDecision.js` / `maneuver.js` 🟢 | Per-ship action pick (attack/ranged/flee) + steering (INTERCEPT/ORBIT). | YES. |
| `src/ai/contracts.js` 🟢 | AI data contracts (sensor frames, contact kinds, director phases). Imported widely. | YES. |
| `src/ai/sg03ActionPort.js` / `inspection.js` / `trace.js` 🟢 | Action port (writes `intent.fire`/`intent.thrust`), test inspection endpoint, tracing. | YES. |
| `src/ai/engagementAuthority.js` 🟢 | Final fail-closed engagement authorization plus fresh hostility oracle. Revalidates motive, response window, doctrine phase, leash, station jurisdiction, and first-session attacker ownership. | YES — final-fire authority; critical for hostility debugging. |
| `src/systems/aiPorts.js` 🟢 | Bridges tactical decisions to physics/actions and consumes `engagementAuthority`. | YES. |
| `src/systems/aiEncounter.js` 🟢 | Consumes director reinforcement requests, spawns `REINFORCEMENT_PACKAGES` (all `team:1`). | YES. |

---

## Combat, weapons, heat

| File | Role | Notes |
|---|---|---|
| `src/systems/combat.js` 🟢 | The registered combat system → calls into `src/combat/` library. `makeEnemySpawnSpec` creates team-tagged NPC specs and carries authored lawful/motive/engagement context into AI state. | ARCHITECTURE §0.15. |
| `src/combat/` (`kernel.js`, `damage.js`, `actions.js`, `runtime.js`, `statuses.js`, `subsystems.js`, `attachments.js`, `geometry.js`, `persistence.js`, `trace.js`, `validate.js`, `index.js`) 🟢 | **Busy shared combat library** — imported by `combat.js`, `weapons.js`, `actions.js`, `ai.js`, `aiEncounter.js`, `impulseCharges.js`, `missions.js`, `onboarding.js`, `world.js`. `attachments.js` = tether (imports masslineController). `index.js` = barrel re-export. | Library, not a registered system. |
| `src/systems/weapons.js` 🟢 | Weapon firing + weapon heat. NPC firing consumes authorized intent. The `typeof window`-gated weapon vent preserves headless determinism; do not "fix" it casually. | Final AI-fire authority lives in `src/ai/engagementAuthority.js`. |
| `src/systems/heat.js` 🟢 | **WANTED heat** (`state.player.heat`, 0..1) — the only writer. Raised by faction/aggression events; exports canonical `isPlayerWanted(state)`. | Do not confuse with weapon heat or sector danger. |
| `src/systems/countermeasures.js` | Countermeasures (missile decoys). | Live. |
| `src/systems/dangerModel.js` 📚 | **Sector danger index kernel** — offscreen sector-field simulation. Imported only by `sectorSim.js`. **NOT a registered system, NOT combat threat.** `dangerIndex()` itself is in `src/data/sectors.js:254`. | Library module — do not edit expecting combat changes. |
| `src/data/combatDefs.js` / `enemies.js` | Combat definitions + enemy archetypes (swarmer/sniper/brawler/pirate/trader/capital) + `factionLawful` flag. | `enemies.js` `patrol_lawman` has `factionLawful:true` → spawns `ai.lawful:true` but still `team:1`. |

---

## Mining, cargo, economy

| File | Role |
|---|---|
| `src/systems/mining.js` | Beam mining, seams (deterministic 1-4/asteroid), fracture-into-chunks, vacuum buff, rich cores. `check:mining:2` gates it. |
| `src/systems/drill.js` + `src/ui/screens/drill.js` | Asteroid deep-core extraction grid: deterministic strata, drill heat/tier gates, gas hazards, cargo yield, and the seismic survey pulse. Separate from beam-mining rich cores. |
| `src/systems/cargo.js` | The ONLY writer of `state.player.cargo` (`addCargo`/`removeCargo`). Volume (`u`) is the only hard cap; mass is a handling penalty, not a second cap. |
| `src/systems/economy.js` (57KB) | The ONLY writer of `state.player.credits`. Per-station supply/demand market, price-from-stock, spreads, drift, events, contraband. 5s tick. |
| `src/systems/economyCycles.js` 📚 | Economic event cycles. Imported by `ui/screens/market.js`. Library module, not a registered system. |
| `src/data/commodities.js` | The ONE commodity registry (ores, refined goods, trade goods, contraband, salvage) — unified `cmdty_*` IDs. |
| `src/data/mining.js` | Ores→asteroids, beam tiers (`beam_mk1..beam_industrial`), recipes, fields. |
| `src/systems/economy.js` + `src/ui/station/screens/market.js` + `src/ui/views/marketPresentation.js` | Economy-owned market history, station lane backfill, and live chart rendering. |

---

## World, factions, traffic

| File | Role | Notes |
|---|---|---|
| `src/systems/world.js` (64KB) | Sectors, stations, hazards, asteroid fields, jump graph, fuel + jump drive, interdiction, fog-of-war. **`_spawnEnemies` (line ~584) sizes spawns; WANTED-hunter block (line ~606) is the only place heat currently gates lawful spawns.** | Critical for spawn debugging. |
| `src/systems/factions.js` | The ONLY writer of `state.factions[id].rep` + the `aggro` flag (`AGGRO_THRESHOLD = -150`). Emits `faction:aggro` → `heat.js` raises WANTED. The live combat AI reads `ai.lawful`/team/heat, **not** raw rep. | 8 factions, -1000..+1000 / 9 tiers. |
| `src/systems/traffic.js` | Ambient civilian traffic — all `team:2` (haulers, couriers, miners, even flavors named "patrol"/"escort"/"pirate"). Marked `ai.passive`. | Team 2 = neutral civilian. |
| `src/systems/sectorSim.js` | Offscreen sector simulation — consumes `dangerModel.js`, emits economy/faction intents on day boundaries. | Live. No per-frame work — day:tick / sector transitions / save:loaded only. |
| `src/systems/scanner.js` | Scanner pulse (C, 8s cd), seam highlight, wreck/anomaly ping, "?" markers. Feeds `recon_scan` missions. |
| `src/systems/claims.js` / `beacons.js` | Player bases/claims system + claim beacons (`actions.deployBeacon`). |
| `src/data/sectors.js` | Sectors, stations, hazards, POIs. `dangerTier`/`wealthIndex`/`dangerIndex` helpers (line ~254). Sector palettes. |
| `src/data/factions.js` | Faction defs + rep matrix + rep actions. |
| `src/data/sectorAnchors.js` / `narrative.js` | Sector narrative anchors + narrative content. |

---

## Missions, story, onboarding

| File | Role |
|---|---|
| `src/systems/missions.js` (93KB) | Deterministic station boards, 10 mission types, objective tracking. |
| `src/systems/story.js` | 8-beat story spine (co-owns `state.story` with missions.js). |
| `src/systems/onboarding.js` (42KB) | First-hour rail, attention arbiter (one-voice gate), tutorial. Reads state; it is not the last update — HUD glass, `voiceArbiter`, and `save` follow it. |
| `src/systems/telemetry.js` 📚 | Gameplay telemetry. Created in `main.js`, not a registry system. |
| `src/systems/scenarioRuntime.js` | Scenario/47a runtime. |
| `src/systems/intervention.js` | Dev/intervention hooks + salvage wreck pruning. |
| `src/data/missions.js` | Mission type defs + story beats. |
| `src/data/newGameDefaults.js` | New-game state seed (`NEW_GAME`). |

---

## Ships, modules, outfitting

| File | Role |
|---|---|
| `src/systems/ships.js` (39KB) | The ONLY writer of `entity.derived`/ship stat blocks (`getDerivedStats()`). Shipyard + outfitting logic. `makeShipEntitySpec` default `team:0` (line ~388). |
| `src/systems/shipjack.js` + `src/shipjack/` | Adventure-only custody/registry coordinator, generation-guarded physical takeover, exact-component provenance/resale quotes, yard jobs and finite retrieval. `shipControlTransfer.js` serves ships; economy, cargo, law and missions retain settlement authority. See [BLACK FLAG](BLACK_FLAG.md) for limits and owner crosswalk. |
| `src/systems/wingmen.js` | Wingmen — all `team:0`, same as player. |
| `src/systems/crafting.js` | Refining/manufacturing recipes + build queue. |
| `src/data/ships.js` | 13 ships (T0-T5), prices, slots, tech-gates. Starter = `ship_kestrel` (40u cargo). **No direct GLB reference** — the link is in `src/render/partsLibrary.js`. |
| `src/data/weapons.js` | ONE def per weapon: catalog fields (price/slot/tier/tech) + runtime fields (damageType/dmg/rof/energyCost/heat/projSpeed/range/spread/tracking). |
| `src/data/modules.js` | Modules + the 6-slot × 3-size grid. |
| `src/data/tech.js` | 28-node tech tree. |
| `src/data/flightTuning.js` | Flight tuning constants. |

---

## Render (the asset pipeline runtime side — see `assets/AGENTS.md`)

| File | Role | Notes |
|---|---|---|
| `src/render/renderer.js` (72KB) | WebGLRenderer setup, scene management, render frame (`renderFrame` / split `prepareFrame`+`drawPreparedFrame`). | Perf lane. |
| `src/render/assetLoader.js` | Fetches and validates authored GLB parts. `loadAuthoredPart` records failures and resolves `null`, retaining the caller's procedural fallback. | Use `getAuthoredAssetDiagnostic` to inspect the actual failure. |
| `src/render/partsLibrary.js` | Composes ships from parts. `WHOLE_SHIP_FILE_BY_DEF_ID` routes production Kestrel and Wasp bodies; `HULL_FILE_BY_DEF_ID` supplies modular hulls for other definitions. Pulls from release parts by default. | The ship-definition-to-GLB link lives here, not in `ships.js`. |
| `src/render/releaseMode.js` | `isReleaseAssetMode()` returns `true` unless overridden. | Release is the default game path. |
| `src/render/vfx.js` (131KB) | Pooled GPU particle cloud + closed-volume transient buckets. Purely cosmetic, event-driven, never writes sim state. Has a good header — read it. `EVENT_LIGHT_POOL_SIZE` is a shader cache key. Shared event carrier/shader and the deployed-field picture compiler live in `src/render/vfx/runtime/`. |
| `src/render/visualFactory.js` (131KB) | World prop / station / structure factory. `applyStructureProfile` controls shell opacity. |
| `src/render/spaceBackground.js` (66KB) / `parallaxLayers.js` / `bloom.js` / `feel.js` / `camera.js` | Background, starfield, parallax dust/motes, selective bloom (**never > 0.9 global**), game-feel (shake/trauma plus owned `feel:hit-stop` request), camera (position-follow only, never yaw). | Camera params canonical at ARCHITECTURE §0.14. |
| `src/render/precompile.js` | Shader precompile (hitch elimination). | Perf lane. |
| `src/render/adaptiveQuality.js` / `lod.js` | Dynamic resolution + LOD. |
| `src/render/materialLibrary.js` / `canvasTextures.js` | Material + runtime canvas texture factories. |
| `src/render/GLTFLoader.js` | Three.js GLTF loader (vendored). |
| `src/render/energy/` / `post/` / `ships/` | Energy volume materials, post-processing, ship-specific render helpers. |

---

## UI (DOM overlay)

| File | Role |
|---|---|
| `src/ui/uiRoot.js` (64KB) | Mounts `#ui-root`, manages screen lifecycle. |
| `src/ui/screenManager.js` | Modal caching/switching plus aggregate `ui:pausing-screen` request; nested screens/docking emit one pause/resume pair. |
| `src/ui/hud.js` (90KB) | Always-mounted flight HUD. **Has a good header — read it.** Reads state for display, never mutates sim. |
| `src/ui/radar.js` (33KB) | Radar glyph/IFF pass. |
| `src/ui/targetPanel.js` | Shield/armor/hull segmented bars + in-world target arcs. |
| `src/ui/comms.js` (30KB) | Comms barks (≤12 words, one-voice arbiter). |
| `src/ui/alerts.js` / `toasts.js` / `floatingText.js` / `damageIndicators.js` | Alert queue, toasts, floaters (money/loot/level only), damage numbers (off by default). |
| `src/ui/accessibility.js` | `motionReduce`/`flashReduce` — all shake/hit-stop/FOV effects ×0.25 or off. |
| `src/ui/input.js` / `bindings.js` / `controlPrompts.js` | **UI input handling.** NOT the LOCKED sim input contract — that's `src/systems/input.js` (lead-only). |
| `src/ui/screens/*` | Modal screens: `market.js`, `shipyard.js`, `outfitting.js`, `starmap.js`, `localmap.js`, `techTree.js`, `bar.js`, `missionLog.js`, `automationPanel.js`, etc. (`stationHub.js` was removed — the station shell owns its body; see `src/ui/station/`) |

---

## Save, audio, presentation

| File | Role |
|---|---|
| `src/save/saveSystem.js` | Versioned saves, autosave, migrations. Destructive restore owns one transient latest-route callback, releases ownership, then drains the winner. A failed superseded outer restore returns stale without publishing its error; only the winner owns failure output. Player slots also mirror to the shared loopback store so Browser and Electron Continue see the same campaign. |
| `src/audio/audioSystem.js` / `synth.js` | Shared Web Audio mix for synthesized and licensed authored sources. AudioContext is created lazily on first gesture. |
| `src/data/audioRecipes.js` | Synth recipes. |
| `src/systems/presentationOrchestrator.js` + `presentationAdapters.js` 🟢 | Registered presentation system: produces normalized cues, fans them to camera/audio/UI buses. |
| `src/presentation/cueRecipes.js` / `cueSchema.js` 📚 | Cue recipe/schema data (consumed by the orchestrator). Not a registered system. |

---

## Library modules in src/systems/ (NOT registered systems — editing won't change runtime behavior on their own)

These live in `src/systems/` but are imported by other code; they do NOT run every tick on their own:
- `src/systems/dangerModel.js` — imported by `sectorSim.js` only.
- `src/systems/economyCycles.js` — imported by `ui/screens/market.js`.
- `src/systems/alphabet.js` — imported by check scripts.
- `src/systems/gamepad.js` — imported by check scripts + input.js.
- `src/systems/telemetry.js` — instantiated in `main.js`, not the registry.
- `src/systems/touch.js` — touch input helper.

---

## Data catalogs (single-owner — ARCHITECTURE §0.17)

| File | Owner for |
|---|---|
| `src/data/ships.js` | Ships (13, tiers, prices, slots, tech-gates) |
| `src/data/weapons.js` | Weapons (catalog + runtime) |
| `src/data/modules.js` | Modules + slot grid |
| `src/data/tech.js` | Tech tree (28 nodes) |
| `src/data/commodities.js` | The ONE commodity registry |
| `src/data/mining.js` | Ores→asteroids, beams, recipes, fields |
| `src/data/sectors.js` | Sectors, stations, hazards, POIs, palettes, `dangerIndex` |
| `src/data/factions.js` | Factions, matrix, rep actions |
| `src/data/missions.js` | Mission types, story beats |
| `src/data/automation.js` | Drones/traders/outposts |
| `src/data/audioRecipes.js` | Audio synth recipes |
| `src/data/palettes.js` | Faction/sector visual palettes |
| `src/data/enemies.js` | Enemy archetypes + `factionLawful` |
| `src/data/combatDefs.js` | Combat definitions |
| `src/data/flightTuning.js` | Flight tuning constants |
| `src/data/impulseCharges.js` | Impulse charge defs |
| `src/data/blueprints.js` / `claimableBodies.js` | Blueprints + claimable bodies |
| `src/data/scenarios/` | 47a scenario contract + live scene. |

---

## Tooling & tests

| Path | Role |
|---|---|
| `tools/art/` | Asset authoring tools: `finalize_whole_ship.mjs` (npm `build:whole-ships`), `finalize_part.mjs`, `generate_ship_parts_library.py`. |
| `tools/blender/spaceface_export.py` | Blender export script. |
| `scripts/` | All `check:*` scripts, sim harnesses (`sf-sim.mjs`), probes (`probe-*`), build scripts (`build-sg04-release-assets.mjs`, `build-bundle.mjs`). ~100+ scripts — see `package.json` `scripts` for the canonical list. |
| `test/` | Golden telemetry (`47a.telemetry.expected.json` legacy + `47a.telemetry.v3.expected.json` V3), input tapes (`47a.inputs.json`), spec tests. **Never edit `*.expected.json` to pass — fix the code.** |
| `assets/QUEUE.md` | Asset work queue. Cross-check its claims against `assets/AGENTS.md`, manifests, runtime maps, and current asset checks. |

---

## Where things are NOT (common dead-ends)

- **`src/systems/flight.js` is not the default controller.** Defaults run V3, but the legacy file
  remains a statically imported fallback for compatibility fixtures. The legacy AI backend
  (`src/systems/ai.js`) was deleted in Q4; tactical is the only AI stack.
- **There is no `src/core/flight/flightDynamics.js`** despite some spec docs referencing it. V3 files are `propulsionCatalog.js`/`propulsionKernel.js`/`flightTelemetry.js` under that dir. `flightDynamics.js` lives one level up at `src/core/flightDynamics.js` (legacy, but still imported by `aiPorts.js`).
- **`WHOLE_SHIP_FILE_BY_DEF_ID` is active for Kestrel and Wasp.** Other ship definitions use
  modular `HULL_FILE_BY_DEF_ID` entries unless a production-validated complete body is deliberately wired.
- **`ai.playerWanted` is deprecated state, not authority.** The canonical wanted check is
  `heat.isPlayerWanted(state)`.
- **`dangerModel.js` is NOT combat threat** — it is the offscreen sector difficulty kernel. Final
  engagement and fresh hostility authority live in `src/ai/engagementAuthority.js`.
- **`combatants` is not a separate store** (ARCHITECTURE §0.15) — derived per-tick index over `state.entities`.
- **No CSS effect is globally forbidden by this map.** Attribute current compositor cost and follow
  `design/perf/PERF_BUDGET.md`; optimize without replacing the design with an inherited panel recipe.
- **`design/ARCHITECTURE.md` no longer exists** — it was a stale handoff blurb that collided with the authoritative repo-root `ARCHITECTURE.md`. It has been archived to `design/_ARCHIVE/handoff_architecture.md`. The repo-root `ARCHITECTURE.md` is the only authoritative architecture doc.
- **The working tree may differ materially from HEAD.** Always run `git diff <file>` before diagnosing;
  the fix or a newer architecture may already exist in shared work. See `AGENTS.md` §3.
