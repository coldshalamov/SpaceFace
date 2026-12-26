# Racing

Racing is gated circuits flown with the ordinary flight model, a chase camera and the ordinary
mission owner. There is no second flight, physics, mission or save stack.

## 1. What the player meets

A player build does not show racing on the title screen. The **Circuits** entry (screen
`raceBoard`) is part of the dev lab row of `src/ui/screens/mainMenu.js` (built only when `SF_DEV` is
on, shown when `devSurfacesOpen()` asks, e.g. `?titleLab=1`), plus a phone pause
entry in `src/ui/screens/pause.js` under the same test. What a player meets in Adventure is the six
station-board "speed" jobs (escape, windows, wake, cold chain, lifeline, listener), which reuse the
authored gate owner and pay credits.

The circuit board lists nine circuits with route maps, lap counts and clean local bests. The player
picks a format (Time trial, Pack race, Circuit cup), an opponent level (Rookie, Club, Expert), one
of the starter hulls, one of three drives (Standard ion, Sprint, Endurance), and a ghost on/off
switch. Launch starts a **temporary in-memory flight** (`game:new` with `racingSession: true`): it
never opens a campaign slot, and every kind of save is suppressed for its whole life.

A run has a 3.2 s grid hold, then green. The player flies through ordered vertical gates in their
forward direction. Pack races and cups put two physical rival pilots on the grid. Time trials show
a translucent ghost of the player's own compatible best. Backslash (`\`) toggles the chase camera
(R3 on a pad); F8 restarts a time trial; Recover returns the ship to the last cleared gate and
spoils the clean best. Two Tethys courses are "section" missions (Burned canopy, Pace light) that
lock the chase view while the course runs.

## 2. How it works

**Data** (frozen):
- `src/data/raceLevels.js`: `RACE_LEVELS` (Textile Belt, Tally Circuit, Veil Wash),
  `SECTOR_RACE_LEVELS` (Pallas Reef, Vesta Furnace, Ceres Sluice, Haumea Fissure, Kepler Scar, Sker Wreckrun), `RACING_CIRCUITS` (all nine), `RACE_CONTRACTS`, `racingOfferFor(contractId)`
  (builds the mission offer and its `params`), `raceGateGlobals`, `startLineFor`,
  `medalForCourseTime`, `racingSeedFor`. Courses are authored closed polylines in sector-local
  space.
- `src/data/raceCourses.js`: the older derived lane/ring chord course for procedural board races
  (`raceCourseForSector`, `raceBandForElapsed`, `RACE_BAND_MULT`).
- `src/data/racingLoadouts.js` (`RACING_DRIVES`, `applyRacingLoadout`), `racingCosmetics.js`
  (`RACING_COSMETICS`), `racingSetPieces.js` (`RACING_SET_PIECES`: anchors, crossing, shutter,
  debris wave per course), `racingCircuitLayouts.js` (`RACING_CIRCUIT_LAYOUTS`: corridor fields).
- Procedural board races (mission type `race` in `MISSION_TYPES`, `src/data/missionsData.js`)
  come from `src/systems/missionBoardOps.js`, which only posts one where `raceCourseForSector`
  has a course. They have no `racingContractId` and take the legacy `_driveRace` path.

**Mission owner.** `src/systems/missions.js` is the only writer of race mission state. Authored
circuits (`params.racingContractId` set) go through `_driveAuthoredRace`: grid hold, then
`advanceCircuit` (`src/systems/racingGeometry.js`) turns the player's path into ordered
plane-cross events; the driver updates `params` (`nextGate`, `lap`, `lapTimesS`, `raceElapsedS`,
`raceBand`, `raceClean`, `resetCount`, `phase`), pays through the normal complete/fail paths, and
writes the local best. `_resetAuthoredRace` (Recover), `_restartAuthoredRace`,
`_dnfAuthoredRaces` and `_onDockedAuthoredRaces` handle the other exits. A campaign save
restores a section mission at its saved `phase`.

**Pure helpers.** `src/systems/racingGeometry.js` (gates, progress, `planeCrossFraction`);
`src/systems/racingSteer.js` (steering view, `RACING_RIG_DEFAULT`, `resolveSteeringView`,
`raceGridHolding`, `racingAssistIntents` for burn rings, `sampleRacingWake` for the pace beacon,
`readRaceTape`, record keys); `src/systems/racingPrecision.js` (`scoreRacingPrecision`, the
precision charge chain; flight owns the resulting boost energy via `flight:racePrecision` and
`consumePrecisionBoostIntent`).

**Rivals and set pieces** (temporary, owned by missions, no save or reward authority):
`src/missions/racingOpponents.js` (`createRacingOpponents`, `rankRacingEntrants`) spawns two
real hulls driven by `src/ai/racingDriver.js` (`RACING_PERSONALITIES`: Mira Vale, Rook Six, Sable
Reed; `createRacingDriver`, `racingDriverIntent`). The driver only publishes ordinary flight
inputs. `src/missions/racingDraft.js` (`RACING_DRAFT`, `stepRacingDraft`) applies drafting to
player and rivals alike. `src/missions/racingSetPieces.js` (`createRacingSetPieces`) runs the
scheduled shutter, workfleet crossing and debris wave. `src/missions/racingSectorHazards.js`
(`projectRacingSectorHazards`) reads live sector hazard phase for the six sector circuits.

**World.** `src/world/racingCorridor.js` (`configureRacingCorridorSession`,
`isRacingCorridorSession`, `racingCorridorPlan`, `createRacingCorridorArranger`) clears a
corridor at world-generation time for temporary circuit sessions only; `src/core/newGameBoot.js`
calls it when `game:new` carries `racingSession: true`. `src/world/racingGridArrival.js`
(`armRacingGrid`) places a contract launched inside its sector.

**Career and ghosts.** `src/systems/racingCareer.js` holds cup staging, points, medals, rival
meeting history and the chosen livery (`readRacingCareer`, `stageRacingCupHeat`,
`finishRacingCupHeat`, `awardCourseMedal`, `recordRaceMeeting`). `src/systems/racingGhosts.js`
records and replays clean-best tapes (`observeRacingGhost`, `getRacingGhostPlayback`,
`raceGhostSplitDelta`).

**Presentation.** `src/render/racingCameraBlend.js` (`RACING_CAMERA`, `stepRacingCameraBlend`)
feeds the camera in `src/render/camera.js`; `racingCourseView.js` (gates, rings, rope markers,
wake, created lazily when a race is active), `racingGhostView.js`, `racingDraftView.js`.
UI: `src/ui/racingHud.js` (`mountRacingHud`, the flight instrument and results),
`racingLaunch.js` (`stageRacingLaunch`, `armRacingContract`), `racingControls.js`
(`toggleSteeringView`), `racingCoach.js`, `racingRecognition.js`, and the board
`raceBoard.js`. The chart draws race gates as a layer in `src/ui/chart/chartLayers.js`.

**Events.** Emitted: `race:armed`, `race:launchFailed`, `race:ended`, `race:restarted`,
`race:takedown`, `race:rivalFinished`, `race:rivalAnchorUsed`, `race:setPieceWarning`,
`mission:gateCleared`, `mission:updated`, `flight:racePrecision`. Listened to by the mission
owner: `race:reset`, `race:restart`, `race:abort`, `game:exitToMenu`, `save:restoring`,
`settings:changed` (key `racingGhost`). `race:toggleView`, `race:restart`, `race:reset`,
`race:abort`, `race:launchFailed`, `race:armed` cross from the main thread to the sim through
`src/core/mainToSimEventSurface.js`.

**Saved state.** Campaign saves hold the mission and its `params`. Temporary circuits use
`_ephemeralRacing` and `_campaignAutosaveSuppressed` in `src/save/saveSystem.js`. Cup progress, medals,
meetings and livery still use `spaceface.racingCareer.v1` in browser storage.

**Personal bests.** The page opens `profile/racing.sfs` through `src/save/store/saveFileStore.js`.
Desktop IPC and the browser Play and Dev launchers share the Electron userData saves folder.
The launchers, `npm start` and `npm run serve` pass `--player-saves`. A plain `node server.js`
mounts `/__spaceface_saves` in a temporary folder removed on exit. Disposable servers
leave the origin's legacy records and import marker alone. A nonempty
`SPACEFACE_PLAYER_STORE_DIR` always puts the files under that directory's `saves/`.
Hosted web stores the same file and backup in one IndexedDB transaction.

On each open, `racingProfile.js` compares the origin's `spaceface.raceRecords.v2` and
`spaceface.racingGhosts.v1` with `spaceface.racingImported.v1`. The pinned Play build can
still set a best after an earlier import. The marker holds the origin's records and ghost
durations by key, without samples. The faster time and faster ghost win. Clearing a ghost
in Play removes a matching copy from the file and leaves any faster copy alone. The marker
keeps the time to beat even after a clear, so only a faster tape can bring a deleted ghost back.

A successful commit advances the marker to the results read at open. Unchanged results
write nothing. An empty first import needs only a marker. The old `1` flag has no times to
compare, so that origin merges once from an empty baseline.

The page stages the two racing fields at worker init, race arm and save/load. It commits
the record and tape from one worker reply together. After a failed startup read, it must
reopen the file and merge pending finishes before writing. The desktop quit flush retries
unsaved results once and reports a persistent failure once per changed result. With a live
worker, a failed racing flush cancels the prepared save before achievements prepare for quit.

Each handle is scoped to profile, Swarm or a single campaign. The SFS1 prefix frames a JSON
card and gzip payload. SHA-256 covers prefix, header and payload. Listing verifies the files
without inflating them. A writer locks the saves folder, flushes the temporary file, checks
the current schema and generation, moves a valid primary to `.bak` and installs the new file.
If only the backup survives it remains readable and is marked as a recovery.

## 3. Rules and numbers in force

- Gate radius is per course (`gateRadiusWU`: 80, 90 or 110 on the three original circuits, 90 on the
  sector circuits); derived chord courses use `RACE_GATE_RADIUS_WU` = 90 and 6 gates
  (`RACE_GATE_COUNT`). Authored courses are closed; the last gate reuses the start plane.
- Grid hold `GRID_HOLD_S` = 3.2 s. Authored reference pace `AUTHORED_RECORD_WU_S` = 520 WU/s;
  chord courses use `RACE_RECORD_SPEED_WU_S` = 120. Band caps: razor 1.15x, standard 1.9x record
  (`RAZOR_CAP_MULT`, `STANDARD_CAP_MULT`). `GRID_HOLD_S`, `AUTHORED_RECORD_WU_S`,
  `MEDAL_PACE_WU_S` and the caps are module-private to `raceLevels.js` (caps also in `raceCourses.js`).
  Band payout multipliers `RACE_BAND_MULT`: razor 1.5, standard 1.0, finish 0.55.
- Medal paces `MEDAL_PACE_WU_S`: gold 680, silver 520, bronze 390 WU/s over course length.
- Contract rewards (cr): practice 250; Textile qualifying 900; Burned canopy 1100; Veil ribbon
  1600 (3 laps); Vesper's mark 1400 (tightened bands); Pace light 1200; The tallyman's rematch
  1500 (2 laps); Reef window 1100, Foundry windows 1200, Sluice window 1200, Fissure line 1300,
  Scar descent 1400, Wreckrun 1400. Time limits 900 s (1200 or 1400 for multi-lap).
- Sector circuits are `temporaryOnly` and time-trial only (`raceModes`).
- Section missions have phases approach, grid, chase, handoff. The
  approach releases to grid within 70 WU of the line, at 8 WU/s or less, aligned within about
  37 degrees (dot >= 0.8), with no tether. Payment happens on docking at `destStationId`.
- Pace light: `draftRequiredS` 2.0, `paceSpeedWU` 260 (clamped 80..640 by `racingPaceSpeed`);
  wake window 18..150 WU behind, 45 WU half-width; finishing short fails `race_wake_incomplete`.
- Drafting `RACING_DRAFT`: minSpeed 70, length 300, widthNear 34, widthFar 54, alignment 0.94,
  buildS 0.65, acceleration 18, speedAdvantage 28. Time trials have no draft.
- Precision chain `RACING_PRECISION`: coreRadiusFraction 0.25, minSpeed 120, minAlignment 0.94,
  baseEnergy 2, maxEnergy 5.
- Rival difficulty scale `RACING_DIFFICULTIES` (in `src/ai/racingDriver.js`; `racingCareer.js`
  has a separate id/name list of the same three ids): rookie 0.68, club 0.86, expert 1. Pack and cup
  have 2 opponents (`raceOpponents`). Shutter takedown costs a rival `RACING_TAKEDOWN_LOSS_S` = 2 s.
- Cup: 3 heats (`CUP_HEATS`, the original three circuits), points 6/3/1, cup medal thresholds 3 Bronze,
  9 Silver, 15 Gold (`cupMedal`; below 3 is "Finish"). Earned paint `RACING_COSMETICS`: Copper Current 3, Glacier Line 9, Solar
  Crown 15 points, never changes handling.
- Camera rig `RACING_RIG_DEFAULT`: distance 80, height 42, lookAhead 24. `RACING_CAMERA` blends
  yaw follow (0.13 s, 0.075 s reduced motion), pullBack 0.3, lift 0.22, speedTop 460.
- Clean best only if no Recover (`resetCount` 0) and no fit change (`raceFitChanged` false).
  Record key = course, revision, contract, laps, `fit5-...` loadout category, plus pack
  difficulty for race and cup (`raceRecordKey`, `racingLoadoutCategory`). Stored max 128 keys.
- Ghost tape limits `RACING_GHOST_LIMITS`: 8 tapes, 1 MiB, 600 s, sample interval 0.1 s; tuning
  tag `RACING_GHOST_TUNING` = `circuit-flight-v3-3`. Change the tag when racing physics or assist
  tuning changes, so old tapes stop competing.
- Course validation: `validateRacingCircuit` (`src/data/raceCourses.js`) checks finite gates, closure
  and seam, short legs, braking and reversal feasibility, gate radius against hull radius, solids
  blocking a gate or the grid strip, and accepts an optional `branchGraph`. `racingLaunch.js` runs
  it before a launch.
- Gate crossing is the path's intersection with the gate plane, in order and forward only; many
  gates may clear in one tick. Crossing before green counts nothing.
- Any exit from an authored race (leave run, undock elsewhere, jump, death, wrong sector, expiry)
  fails the mission with zero collateral.

## 4. Decided, not yet built

These come from the older racing program notes and are not in the code. Nothing here contradicts
`design/overhaul/00_RULINGS.md` or `01_THE_GAME.md`, which do not mention racing.

- Hull-aware racing handling profiles (steering response, lateral stabilization, braking) with
  explicit caps and an off state, and measured per-hull camera envelopes. (RACING_FLIGHT_PROGRAM)
- Optional route branches in real courses, only through an explicit ordered route graph with fair
  length accounting (the validator accepts a `branchGraph`, but no authored course has one). (RACING_FLIGHT_PROGRAM)
- Course dressing: edge pylons, chevrons, start/finish gantries. (RACING_FLIGHT_PROGRAM)
- Per-ship-class records and cups, unlockable route variants (records are not split by class).
  (RACING_FLIGHT_PROGRAM, RACING_MODE)
- RCS pit tuning between cup heats; only drive choice exists. (RACING_FLIGHT_PROGRAM)
- Station-dialogue reactions to cup results and rival history; courier-memory reuse of ghost tapes
  in story content; ambient-world scheduling of the workfleet crossing. (RACING_FLIGHT_PROGRAM)
- Gamepad and touch rebinding parity for every racing action, and measured mobile and GPU budgets
  for course assets. (RACING_FLIGHT_PROGRAM)
- Five more chase-section Adventure missions (salvage Needle Run, Dead Reckoning, Wake Thief,
  Whiteout Relay, Pursuit Extraction). Only the two Tethys section contracts and six speed jobs
  exist. (RACING_FLIGHT_PROGRAM)

## 5. Traps

- Temporary circuits must never write a campaign save. Anything new that saves must respect
  `_campaignAutosaveSuppressed`; `racingSession` on `game:new` is what sets it.
- The corridor clearing only exists for temporary sessions (`isRacingCorridorSession`). A contract
  armed inside a live campaign sector flies the normal terrain.
- Keep records and tapes together. A ghost deleted on the board must also disappear from the
  worker snapshot before the next race, including a trial armed inside an existing flight.
- A change to physics, flight assist or rival tuning that moves lap times needs a bump of
  `RACING_GHOST_TUNING` or `courseRevision`, or old tapes and bests compare against new runs.
- Rival and set-piece code is deterministic sim code (`state.simTime`, `state.rng`); rivals stay on
  ordinary flight inputs (no pose edits or catch-up speed).
- Restart (F8) works for time trials only and refuses once the course is finished or in handoff.
- Two active races cannot coexist; reset and restart take the first active authored race.
- Adventure speed jobs share mission type `race` and `advanceCircuit`, but have `adventureSpeedId`
  and skip ghost, record and loadout-category logic; check that flag when editing the shared driver.
- The course view is built lazily when a race is active (eagerly if one already is at scene setup);
  keep it off-scene otherwise, since Swarm creates the owner too.
