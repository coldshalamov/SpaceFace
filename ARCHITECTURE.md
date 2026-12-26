# SpaceFace architecture

A player action crosses three boundaries. The page captures a command, the simulation
worker decides the outcome, and the page draws a committed world. When a result looks
wrong, trace the first boundary where it changes.

| What the player sees | Start here | Follow it to |
|---|---|---|
| Rope misses a press | [Input capture](src/core/inputCapture.js) and [command ring](src/core/inputRing.js) | [Input](src/systems/input.js) → [Rope controls](src/systems/masslineInputGrammar.js) → [tether update](src/systems/tetherGameplay.js) |
| A wreck pulls the wrong way or hits the wrong ship | [Attachments](src/combat/attachments.js) and [springs](src/core/physics/attachmentSprings.js) | [Body solve](src/core/sg02DynamicBodyOwner.js) → [impact consequences](src/systems/collisionConsequences.js) → [damage](src/combat/damage.js) |
| The hit is right but the line or sparks lag | [Published poses](src/core/renderTable.js) and [ordered events](src/core/leanTransport.js) | [Sample selection](src/render/snapshotFence.js) → [presented poses and sockets](src/render/presentedFrameRecord.js) → [renderer](src/render/renderer.js) |
| A save loads the wrong ship or cargo | [Save system](src/save/saveSystem.js) and [schema](SAVE_SCHEMA.md) | [Migrations](src/save/migrations.js) → [ship](src/systems/ships.js) and [cargo](src/systems/cargo.js) owners |
| Loading finishes but flight stays covered | [Launch session](src/core/loadSession.js) | [Presentation freeze](src/core/presentationFreeze.js) → [frame preparation](src/core/renderUpdatePhase.js) → [reveal](src/core/presentationRunner.js) |

For a name, run `node scripts/sf.mjs where flight`. Substitute a file path, function or
event such as `physics:impact`. The [engine guide](design/program/engine/TARGET.md)
distinguishes current behavior from planned work. Its [invariants](design/program/engine/INVARIANTS.md)
cover the handoffs in detail.

## 0. Conventions and ownership

### 0.1 Coordinates and 0.2 units

Fly in XZ with +Y up. At yaw zero the ship faces +X. Forward in the plane is
`(cos rot, sin rot)`. [Ship models](src/render/ships/AGENTS.md) use the opposite sign
for Three.js Y rotation. Keep world coordinates separate from screen pixels and
[sector-local coordinates](src/data/sectorCoordinates.js).

Simulation time is in seconds, distances in world units (wu), speed in wu/s and angles
in radians. Cargo volume (u), mass (t) and credits (cr) are separate quantities.

### 0.3 Events and 0.4 identity

Use the producer's exact event name, including case and colon, such as `physics:impact`
or `economy:grantCredits`. See §4.4 for listeners. Content keys such as `ship_kestrel`
and `sector_helios_prime` survive saves. A runtime entity number can be reused. A delayed
action needs the world and occupant it targeted (§3.4.1).

### 0.5 Determinism

[createGameState](src/core/gameState.js) initializes `meta.seed`. Use simulation time,
`state.rng` and the owning system's seeded streams. Preserve draw order and the order of
candidates, listeners and spawns. Moving one random draw into a camera-dependent branch
can change later encounters. Keep cosmetics outside simulation state.

### 0.6 Single writers

Systems request changes through the owner. A request can be refused. Display or record
the actual result before marking a trade, mission or reward complete.

| Change | Owner and entry point |
|---|---|
| Credits | [Economy](src/systems/economy.js) handles `economy:grantCredits` and `economy:chargeCredits`. A charge request alone does not prove payment. |
| Reputation and contested sector ownership | [Factions](src/systems/factions.js) handles `faction:repDelta`, applies standing and spillover, and resolves wars. |
| Inventory and cargo totals | [Cargo](src/systems/cargo.js) applies `addCargo` and `removeCargo`. [Hold layout](src/systems/cargoHold.js) determines what fits. |
| Equipment and derived ship stats | [Ships](src/systems/ships.js) applies the fit. The outfitting screen previews it. |
| Player thrust and NPC decisions | [Player flight](src/systems/flightV3.js) uses the propulsion catalog. [Tactical AI](src/systems/tacticalAI.js) acts through [AI ports](src/systems/aiPorts.js). Tune their handling separately. |

### 0.7–0.13 Gameplay values

- **0.7 Health.** Read hull, armor, shield and capacitor from the live ship. Follow
  [damage resolution](src/combat/damage.js) for absorption and hull loss.
- **0.8 Security.** [Sectors](src/data/sectors.js) stores security on a 0–1 scale.
  `dangerTier` converts it to 0–5 with lower security giving higher danger.
- **0.9 Reputation.** Factions converts standing to tiers and aggression. Initial
  standing varies by faction.
- **0.10 Start.** [New Game defaults](src/data/newGameDefaults.js) supplies the Adventure
  starter, credits, hold defaults and initial sector. [Swarm profiles](src/data/swarmStarterProfiles.js)
  supply the fast run.
- **0.11 Mining.** Separate the beam's work on rock from the amount of ore released
  and the amount collected. Follow [mining data](src/data/mining.js) into
  [mining](src/systems/mining.js), then check how much cargo accepted.
- **0.12 Commodities and 0.13 capacity.** [Commodity definitions](src/data/commodities.js)
  feed hold layout. Slots constrain admission. `items`, used volume and used mass are
  derived from the hold. Editing a total directly leaves the slot contents behind.

### 0.14–0.19 Presentation, bodies and equipment

- **0.14 Camera.** [Camera](src/render/camera.js) follows position independently of ship
  yaw. [Glide](src/render/cameraGlide.js) adjusts for obstacles. Check pointer aim against
  the camera used to draw the visible frame.
- **0.15 Entities and 0.16 shots.** The roster, spatial candidates and projectile columns
  answer different questions. See §3.4.1 for lifetime and §2.3 for contact.
- **0.17 Catalogs and 0.18 fitting.** Match [hull slots](src/data/ships.js) to
  [weapons](src/data/weapons.js) and [modules](src/data/modules.js) with
  [fits](src/data/rigShelves.js). [Tech](src/data/tech.js) describes unlocks.
  [Weapons](src/systems/weapons.js) handles firing.
- **0.19 Pilot and ship.** `state.player` holds the pilot's inventory, money and selection.
  Resolve `state.playerId` through `state.entities` for the ship currently in space.

## 1. Tech stack and boot

**1.1 Hosts.** Browser and Electron share the player page. JavaScript modules run the
game, Rapier handles physical bodies and Three.js draws the WebGL2 scene. The
[platform guide](docs/systems/platforms.md) covers host services.

**1.2 Layers.** [index.html](index.html) hosts the canvas and DOM overlay. Keep interactive
text and focus in the UI. [UI owners](src/ui/AGENTS.md) lists layer ordering, pointer
handling, screen mounts and the flight message surfaces.

**1.3 Launch.** [main.js](src/main.js) checks [boot capability](src/core/bootCapability.js)
including isolation, shared memory and WebGL2. The page opens the player profile and
connects the [worker bridge](src/core/simLaneMain.js) to the
[simulation worker](src/core/wholeSimBrowserWorker.js). Trace a fresh start through
[newGameBoot](src/core/newGameBoot.js) and restoration through §4.5. A late completion
from a superseded launch must never publish its world or reveal another session.

## 2. Fixed steps and display frames

**2.1 Rate and 2.2 clocks.** The worker's [flight clock](src/core/flightPacing.js) earns
fixed 60 Hz simulation steps. A page animation callback may see zero, one or several
new steps. Separate worker progress, publication time and the interval between visible
frames when diagnosing a hitch.

### 2.3 Simulation order

[Schedule declarations](src/sim/schedule.js) set initialization rank, update order,
mode and clock. [Dispatch](src/core/authoritativeSimStep.js) applies input and calls
the scheduled systems. Use the [generated order](docs/SYSTEM_REGISTRY.md) to find
neighbors. Changing init rank can change listener order even if the update slot stays put.

For example, flight runs before weapons. Physics handles an existing Rope spring before
the solver. Combat and the tether gameplay update follow physics. A newly requested
attachment and an already taut line therefore have different timing.

[Spatial queries](src/core/spatialQuery.js) gather candidates from the [grid](src/core/csrGrid.js).
Choose a radius or segment and the relevant domain. Keep mid-step births and movement
visible. Apply the exact distance, intersection or eligibility test after gathering.
[Projectile flight](src/core/projectileFlight.js) integrates plain bullets outside
Rapier. [Physics](src/core/physics.js) sweeps for hits.

### 2.4 Presentation

[Publication](src/core/leanTurnPublish.js) pairs replaceable render data with ordered
events and durable results. A dropped picture must never drop a save acknowledgment
or repeat a payout. The [page runner](src/core/presentationRunner.js) schedules
presentation. [Frame preparation](src/core/renderUpdatePhase.js) places the VFX update
between preparation and draw. Use the same pictured life for hull, line sockets and
contact cues. Cut interpolation across a world change or a reused entity id.

## 3. State and persistence

**3.1 Root, 3.2 metadata and 3.3 settings.** Start with [game state](src/core/gameState.js)
for defaults and the owning system's initialization for live fields. Use the
[save schema](SAVE_SCHEMA.md) to check what survives a reload. The
[player profile](src/save/store/playerProfile.js) holds settings and cross-run records.

### 3.4.1 Entity lifetime

[Entity creation](src/core/entity.js) stamps the occupant generation. [Transform columns](src/core/transformTable.js)
store position, previous position and velocity. The simulation's entity index is a view of
the live roster. Slots may be reused while spawn order stays stable. Keep the occupant
generation with a delayed hit, selected target or cached mesh.

Each world has its own [projectile store](src/core/projectileStore.js).
`projectileStoreFor(state)` resolves it, `restoreProjectileStore` rebuilds the live order
and `releaseProjectileStore` frees it on teardown. A slot in one world cannot identify
a bolt in another.

### 3.5–3.14 Finding state by outcome

| State | Where to trace a change |
|---|---|
| 3.5 Pilot, 3.6 economy, 3.6.1 commodity IDs | See §0.6 and §0.12 for writers. Check both the accepted quantity and the charge. |
| 3.7 Combat | Follow [combat](src/systems/combat.js) and the active ship, then check §2.3 for the moment of impact. |
| 3.8 World, jump and navigation | [World](src/systems/world.js) owns sector transitions. Match the entering sector to the active launch before accepting asynchronous work. |
| 3.9 Automation | Follow [automation](src/systems/automation.js) for ongoing jobs and [the schedule](src/sim/schedule.js) for elapsed simulation time. |
| 3.10 Factions and conflicts | [Faction data](src/data/factions.js) defines relationships. The factions system applies changes to the run. |
| 3.11 Missions and story | [Missions](src/systems/missions.js) coordinates [offer and outcome helpers](src/missions/AGENTS.md). [Story](src/story/AGENTS.md) distinguishes recorded actions from progression. |
| 3.12 UI, 3.13 content, 3.14 transient state | Keep static definitions in [data](src/data/AGENTS.md). Rebuild views from committed state. Cosmetic flags in `entity.data` can change replay hashes and saves. |

## 4. System contracts

**4.1 Lifecycle and 4.2 binding.** Declare a scheduled system in the schedule. The
[manifest](src/runtime/authoritativeSystemManifest.js) validates names and binds factories.
[Runtime notes](src/runtime/AGENTS.md) explain the worker, page and Node tables.
Release listeners and owned resources when a context ends. [Plant runtime](src/runtime/plantRuntime.js)
handles encounter restarts so individual scenes can focus on player actions.

**4.3 Helpers.** Follow the context supplied by the active host. A helper available in a
focused Node fixture can have a different lifetime in a browser worker. Resolve the
current world at the call site.

### 4.4 Event table

Use the [generated event routes](docs/EVENT_ROUTING.md) for producers and listeners.
Check the emitter for payload fields and the [bus](src/core/eventBus.js) for delivery.
A system can be constructed for a mode yet have no scheduled update there. Init-time
listeners on hot events also have mode filters. Preserve event order, causal actor and
contact speed across the worker boundary.

### 4.5 Save and load

[Save system](src/save/saveSystem.js) coordinates capture. The simulation uses a
[client](src/save/saveClient.js) and the page owns [the writer](src/save/pageSaveHost.js).
Keep the connection and request identity through completion. On restore, check the
format and [version window](src/save/saveVersionWindow.js), verify the checksum, migrate
and normalize before applying once. Reject a corrupt or unsupported save before changing
the live run. [Save notes](src/save/AGENTS.md) cover migrations, backups and transport.

## 5. UI and input

**5.1–5.4 Screens, HUD, docking and Back.** [Screen manager](src/ui/screenManager.js)
owns navigation. Follow [UI root](src/ui/uiRoot.js) for mounting and
[prompt deck](src/ui/promptDeck.js) for timed flight choices. A decision needs one
input owner. Returning from a nested screen should restore the caller and its controls.

**5.5 Updates and 5.6 input.** [UI input](src/ui/input.js) handles screens and menu
actions. Flight commands follow the capture path at the top of this page. Preserve
discrete presses between continuous aim samples. UI may write selection such as
`state.player.targetId`. Gameplay consequences belong to the simulation.
[The UI bench](docs/UI_VISUAL_ITERATION.md) can show layout and focus. A live flight
is needed to check returning control to the ship.

## 6. Finding files

Use the [module map](docs/MODULE_MAP.md) for folders, [system registry](docs/SYSTEM_REGISTRY.md)
for execution order and [event routes](docs/EVENT_ROUTING.md) for communication.
[Common bugs](docs/COMMON_BUGS.md) covers recurring failure modes.

## 7. Cross-system invariants

The [engine contracts](design/program/engine/INVARIANTS.md) describe what each handoff
must preserve. For a delayed result, identify the world and occupant that caused it,
the system allowed to commit it, and which later consumers need the fact even if they
skip a frame.
