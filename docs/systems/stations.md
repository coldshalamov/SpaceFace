# Stations

The docked station: how a ship reaches a berth, what the player sees once docked, and who owns each
piece of state on the way in, while docked, and on the way out.

## 1. What the player meets

In Adventure the player flies up to a station and a prompt appears inside the dock range. Pressing
the interact key docks. A short veil carries the arrival (the first dock of a session names the berth on it), and the player lands
in the **Concourse**: a calm hub over the lit bay, with the player's own hull in the berth. A
stranger's first dock opens on the Jobs door instead, with the recommended job selected.

The station is **four doors plus Undock**: Jobs, Market, Shipyard, People (keys 1 to 4). The same
four sit on the hub and on the rail inside every door. Works, Factions and the Ledger are
doors too, but they never stand on the rail; they open from links that name them. Hull, fuel,
repair and rearm are services on the vital they change, plus one "Service ship" bundle on the
hub. Repair and refuel are timed yard jobs.

Some berths charge a toll, run a customs scan, or refuse the ring (faction rules, or a grudge after
three dock slams in a day). Undock shows a Departure Check (READY, CHECK or RISK). A warning never
blocks undock, but an Esc or backdrop exit always asks first. A loaded save comes back flying, not
docked. Swarm runs do not dock at stations; they use floor pads and their own between-round menu.

## 2. How it works

**Approach and range.**
- `physics.updateDockRange` (`src/core/physics.js`) calls `resolveDockRange` (`src/core/dockRange.js`)
  each tick and emits `dock:range` `{ stationId, shipId, inRange }` on enter and leave. The prompt keeps a 15 percent exit band (`DOCK_PROMPT_EXIT_HYSTERESIS`).
- A station whose resolved manifest has a `docking` block (`resolveCollisionProxyManifest`,
  `resolveDockAnchor` in `src/data/collisionProxyManifests.js`) docks at its berth anchor and needs a
  slow approach. Every other station docks by a plain radius band.
- `dockingCorridor` (`src/systems/dockingCorridor.js`, registered in `src/core/registry.js`) runs
  just before physics. For manifest stations it classifies the ship against the corridor and capture
  volumes and queues a bounded assist impulse through `queuePhysicsImpulse`. It publishes
  `state.dockingCorridor` for the HUD and never seizes control.
- `stepDockCollar` (`src/systems/dockCollar.js`, called from `src/systems/world.js`) scrapes the hull
  once when a ship is inside the berth pocket above the speed gate (`DOCK_BUMP_CAP` 9).

**The dock command.**
- `createUiInput` (`src/ui/input.js`) tracks `dock:range`, and its `doDock` builds the intent with
  `createDockIntent` (`src/core/dockIntent.js`), emits `dock:attempt`, checks `resolveDockDeny`
  (`src/core/dockAccess.js`; the reason text comes from `dockDenyReason` in `src/data/dockDeny.js`), then emits
  `dock:docked`. `world.js` emits the same event with `via: 'tow'` for a tow delivery.
- `dockIntentStatus` marks an intent stale if the ship, station, sector epoch, menu or jump
  state changed since it was issued.
- `uiRoot` (`src/ui/uiRoot.js`) is the one owner of the flight-to-station transition. It calls
  `commitDockedUiState` (`src/ui/dockStateCommit.js`), which writes `ui.docked` and
  `ui.dockedStationId` through `laneInputWrite` and emits `dock:committed`. It then shows the arrival
  veil, warms the station screen and pushes it.
- Many systems listen to `dock:docked` and `dock:undocked` (economy, combat, mining,
  factionPresence, lawSecurity, autosave, audio). Only `uiRoot` and
  `commitDockedUiState` write the docked flags.

**The station screen** (`src/ui/station/`).
- `stationScreen` is the screen adapter (`mount`, `onShow`, `onEscape`, `navigate`, `onKey`). It builds
  `createStationApp` (`stationApp.js`), which owns the shell: the hub, the `DESTINATIONS` table
  (`contracts`, `market`, `shipworks`, `bar`, plus `industry`, `factions`, `ledger`), `RAIL_ORDER`,
  `navigate`, `back`, `handleKey`, `requestStationExit` and `commitUndock`.
- Screens are in `src/ui/station/screens/` (`concourse`, `contracts`, `market`, `shipworks`, `bar`,
  `industry`, `factions`, `ledger`, `comms`, `events`). Labels and key bindings come from
  `STATION_CONTROLS` in `stationBindingMap.js`. `STATION_HELP` holds the one-line gloss per door.
- Pure models: `concourseModel.js` (service bundle, news, doors), `stationHubModel.js`,
  `stationDepartureModel.js` (departure chips, first-dock handoff),
  `serviceQuotes.js` (`serviceQuote`, `playerYardSummary`), `barContacts.js` (`generateContacts`),
  `stationArrival.js` (`buildStationArrivalGreeting`). `stationLife.js` here is the presenter
  (`createStationLifePresenter`); the profile, bay calls and public-address lines are in `src/data/stationLife.js`.
- The berth picture is the game's own renderer: `stationBerthStage` and `stationArrivalDestination`
  (`src/presentation/stationBerthStage.js`) pick the stage and the arrival door.
- Each station record comes from the sector chart (`STATION_BY_ID` in `src/data/sectors.js`): `id`,
  `name`, `type`, `factionId`, `size` (S, M or L), `services`. Runtime-registered berths such as the
  Long Berth (`src/systems/longBerth.js`) resolve through `stationInfoFor` (`src/systems/missionShared.js`).

**Exit.** `installStationExitGate` (`stationHubModel.js`) wraps the bus. A bare `dock:undocked` while
docked, without `committed: true`, becomes `station:exitRequest`. The registered owner
(`setStationExitOwner`, set by `stationApp`) opens the Departure pop or calls `commitStationUndock`,
which emits the one real `dock:undocked`. `stationExitNeedsConfirm` decides when to ask. `uiRoot`
then clears `ui.docked` and `ui.dockedStationId` and pops the screen.

**Intents the station sends** (all cross to the sim through `src/core/mainToSimEventSurface.js`). The
owning system does the work:

| Player action | Event | Owner |
|---|---|---|
| Buy or sell cargo | `ui:buy`, `ui:sell` | `economy` |
| Repair, refuel, rearm, wash, decant | `ui:service`, `service:decantRequest` | `economy` prices and charges; `stationServices` delivers |
| Buy or switch hull | `ui:buyShip`, `ui:setActiveShip` | `ships` (via `shipworksStationAccess`) |
| Buy, fit or remove a module | `ui:buyModule`, `ui:fitModule` | `ships` (via `shipworksStationAccess`) |
| Accept or abandon a job | `ui:acceptMission`, `ui:abandonMission` | `missions` |

**Yard.** `stationServices` (`src/systems/stationServices.js`) owns berth pads, yard crews, the seeded
NPC clients per station-day (`planYardClients`), and the player's yard jobs in
`state.stationServices`. It never writes credits; `economy` charges up front. It emits
`service:queued`, `service:started`, `service:progress`, `service:completed`, `service:aborted`, `station:yardChanged` and `fuel:changed`. It saves
through `serialize` and `deserialize`, and an unfinished job resumes when the player re-docks at its yard.

**Berth conditions.** `src/economy/stationConditions.js` reads per-station outage, strike, boom and
grudge records from `state.economy.stationConditions` (`economy` is the one writer). A blockade is
not stored; it is derived on read from an active war front. They change prices, yard speed and dock access.

**Contacts and life.** `stationContacts` (`src/systems/stationContacts.js`) keeps durable contact memory; the bar roster is authored contacts plus `generateContacts`. `stationBroadcast`, `stationSideEventDirector` and `src/data/stationLife.js` are cosmetic or voice-only and touch no economy state. `stationBroadcast` evaluates on the existing `economy:tick` bus cadence (~5 s sim time) on every lane; it has no wall-clock timer and installs neither DOM nor page globals.

**Saving.** `ui.docked` is not restored on load (`saveSystem` clears it), so Continue always returns
to flight. `stationServices` saves through `serialize`; `stationConditions` saves with `economy`. Contact memory saves
through the player envelope (`stationContactLoadBoundary.js`).

## 3. Rules and numbers in force

- Plain dock band: `((dockRadius || radius || 80) + player.radius) * 1.5`. Jump gates add 28 WU.
- `DOCK_PROMPT_EXIT_HYSTERESIS` = 1.15.
- Ring-hub manifest (`station_ring_hub` and the Helios manifest): corridor `halfWidthDeg` 22, `mouthRadius` 1.35,
  `speedGate` 55, `headingGateDeg` 42. Capture `outerRadius` 1.20, `halfWidth` 0.42, `speedGate` 26.
  Berth `dockRadius` 20 WU, `speedGate` 12 WU/s.
- Deny reasons (`DOCK_DENY_REASONS`): abandoned, private, military_only, under_construction,
  quarantine, hostile_rep. A live grudge refuses first with its own text.
- Station conditions (`STATION_CONDITION_LAW`): strike after 2 crew kills in 600 s, lasts 600 s, sell
  x0.85, service cost x1.25, yard rate x0.6. Boom lasts 600 s, service cost x0.8. Grudge after 3 slams in
  600 s, until the note is paid. Blockade buy x1.2, refuel fills to 0.6.
- Tolls and scans (`economy`, on `dock:docked`, when the berth's services include `toll` or `scan`): `DOCK_TOLL_BASE_CR` 50 plus `DOCK_TOLL_SECURITY_CR` 200 times the sector's security; `DOCK_SCAN_SECURITY` 0.98. An unpaid toll goes on the note.
- Service prices (`SERVICE_PRICES`): fuel 6 cr per unit, repair 0.9 cr per HP, ammo 12 cr per
  munition, hull wash 75 cr, salvage right 150 cr.
- Yard (S, M, L): `PADS_BY_SIZE` 3, 5, 7; `CREWS_BY_SIZE` 1, 2, 3; `CLIENTS_PER_DAY` 2-4, 3-6, 5-9.
  Base rates `REFUEL_U_PER_S` 4 and `REPAIR_HP_PER_S` 6, times standing (x1.2 at rep 100 or more,
  x0.8 at rep -50 or less). `DAY_SECONDS` 600.
- Shipworks access (`shipworksStationAccess` and `shipworksAccessForServices`, `src/systems/ships.js`):
  the `shipyard` service allows hulls and modules. A `module_craft` berth allows modules only.
- Departure Check chips: mission, cargo, fuel (bad under 25 percent, warn under 45), heat, hull
  (bad under 35, warn under 70), yard job. Worst chip sets READY, CHECK or RISK
  (`departureReadinessSummary`). Explicit undock on RISK needs the hold charge or a confirm
  (`stationExitNeedsConfirm`); implicit exits always confirm.
- Sell-what-you-hauled opens the Market in sell mode, and an empty hold gets its own explanation.
- Arrival veil: 900 ms, 350 ms under reduced motion; any key or press skips it after 250 ms.

## 4. Decided, not yet built

- Dock and undock run on one dock state machine; the uiRoot fades and cut-to-black go, the station
  mounts during approach (job `ui-screens.station-dock-transition`).
- One station session model built at dock replaces the four separate models
  (`ui-screens.station-session-model`); one pure quote module shared with economy
  (`ui-screens.station-quotes-shared`).
- Station doors move onto the surface stack; the private `navigate`, `back` and `screenCache` go
  (`ui-screens.station-onto-stack`).
- The Ledger and Factions screens fold into the job board and the bar; Industry stays a door only
  where the player owns works (`ui-screens.station-ledger-factions-fold`; design/overhaul/08_INTERFACE.md).
- The Concourse shows four doors, one Service strip and one lit next step
  (`ui-screens.station-first-hour-concourse`).
- A saved game that was docked comes back docked through the normal dock path
  (`audio-save.save-context-docked`).
- Shipworks is split over one fit model with the ship as the hero (`ui-screens.shipworks-split`,
  `ui-screens.shipworks-stage-hull`): the one hull-and-outfitting preview the station contract asks for.
- Conversations become data records the bar renders (`ui-screens.station-story-records`).
- Stations become look rows over authored place models and get a baked far mesh
  (`rc.flip-places`, `render-frame.station-hlod-bake`).
- A station is an embodied destination: a readable silhouette, collision that matches the visible
  geometry, at least two real verbs on its outside, visible state changes, traffic that explains
  its function, and a result that survives save and return. No job names this yet
  (WF-04_STATIONS_PLANETS_WORLD_SITES).
- Every shortcut into a door carries task mode, filter, selection and focus, not just the door
  (STATION_SHELL_CONTRACT). Sell-what-you-hauled does; the rest have not been audited.

## 5. Traps

- Never emit a bare `dock:undocked` to leave. While docked it is rewritten to `station:exitRequest`
  and does nothing until the exit owner commits. Use `commitStationUndock`.
- During play `ui.docked` is written only by `commitDockedUiState` and the undock handler in `uiRoot`. A new
  docking path must go through `createDockIntent` and `dock:docked`, or stale-intent checks and the
  arrival flow are skipped.
- A late `dock:docked` from a stale intent is dropped, not applied.
- Only manifest stations have a speed gate; a "too fast" refusal test on a plain station will not fire.
- Yard jobs are paid up front and undock cancels them without refund. The Departure Check warns, but
  does not block.
- Station type names disagree: the sector chart uses `blackmarket`, and `stationLifeProfile` keys its
  copy on `black_market`, so black-market berths get the trade-hub notice and crowd tone.
- Several modules keep their own station-info map (`economyContracts`, `aftermathWrecks`,
  `stationMarketProfile`; `missionShared` and `stationServices` also read `state.content.sectors`). A
  runtime-registered berth must reach all that read it.
- Mutation lives with the owner. Never write credits, cargo or hulls from a station screen; send the
  `ui:*` intent and show the real reason it was refused.

## 6. Where to change X

- Dock range, prompt band, corridor, berth geometry: `src/core/dockRange.js`, the `docking` block in
  `src/data/collisionProxyManifests.js`, runtime in `src/systems/dockingCorridor.js`.
- Who may dock, and the refusal words: `resolveDockDeny` (`src/core/dockAccess.js`),
  `src/data/dockDeny.js`, `stationGrudgeRefusal` (`src/economy/stationConditions.js`).
- Doors, rail order, labels, keys: `DESTINATIONS` and `RAIL_ORDER` in `stationApp.js`,
  `STATION_CONTROLS` in `stationBindingMap.js`, `stationTabPurpose` in `stationHubModel.js`.
- Departure Check rules or copy: `src/ui/station/stationDepartureModel.js`; exit confirmation:
  `stationExitNeedsConfirm` in `stationHubModel.js`.
- Service prices and yard speed: `SERVICE_PRICES` in `economy.js`, rates at the top of
  `stationServices.js`; shown quotes: `serviceQuote` in `serviceQuotes.js`.
- Look and layout: `design/frontend/STATION_STANDARD.md` and
  `src/ui/orrery/stationStandard.js`; check with `node scripts/ui-bench.mjs --shot=<id> --walk`.
