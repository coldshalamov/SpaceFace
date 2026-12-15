# Sports: Kinetic League, physics venues and stunt scoring

Read this before changing the Kinetic League, the shared venue membrane, or the stunt
recognition and scoring code that rewards sport-like flying.

## 1. What the player meets

The Kinetic League is a twelve-event solo circuit of ball-and-puck sports played with the player's own
ship, flight controls and Massline rope. Four small courts (Bracket Yard, Cushion Hall, Long Ice, Field
Dock; ids `yard`, `house`, `slip`, `dock`) host six sports: keeper (beat a defending rival to a goal), bank (rebound off a marked rail), curl
(park a stone inside a pad), relay (hand a payload off with real rope cuts), magnet (let a field bend the
ball into a pocket) and contain (herd pucks inside a moving pen). Events sit in four tiers
(qualification, bronze, silver, champion); each tier opens when one event in the tier before is won.

BRACKET's scrapball match starting or finishing in Adventure marks the circuit discovered (it needs a
met, undestroyed BRACKET record). The only shipped way to start an event is the Physics challenges screen,
and that screen is a dev-build surface: its main-menu row is built only under `SF_DEV` (and shown with the
`?titleLab=1` ask) and its pause-menu row needs `SF_DEV` plus the same dev predicate (`devSurfacesOpen`).
The in-event HUD strip (Retry / Challenges / Leave event) and the hooks that turn a picked event into
`kinetic-league:enter` are also mounted only under `SF_DEV`. No in-world door in a player build starts a
match: `maybeEnterLeague`, `leagueGateWorld` and `discoveryCopy` in `discover.js` have no caller outside
that file. Picking an event from the screen starts a throwaway flight (`game:new` with
`physicsVenueSession: true`); a `kinetic-league:enter` sent during a live flight puts a court on a clear
patch of the current sector and returns the ship afterwards. Winning an event pays league scrip once.
Scrip never touches credits.

Stunts are the other face of the same physics: tricks done with rope, rocks, fields and rebounds are
recognised from physical evidence, named, scored as style and credited to the encounter's threat.

## 2. How it works

### Kinetic League (`src/sports/kineticLeague/`)

- `system.js` re-exports `createKineticLeague` from `live.js` (`createLiveKineticLeague`). It is
  declared as `kineticLeague` in `src/sim/schedule.js` (table clock, Adventure mode and event
  scope); the binding tables `src/runtime/nodeSystemFactoryTable.js` and
  `src/runtime/presentationRegistry.js` are generated from it by `scripts/generate-system-bindings.mjs` (`npm run generate`).
- `live.js` is the one live owner. It owns `state.kineticLeague` (career memory) and
  `state.physicsVenuePublic` (`{kind:'league', ...status()}` for the HUD). Methods: `beginMatch`
  (alias `enterMatch`), `retry`, `next`, `leave`, `status`, `serialize`, `deserialize`, `footprint`,
  `newGame`, `destroy`.
- Listens: `bracket:matchStarted`, `bracket:matchFinished` (discovery), `kinetic-league:enter`
  (`{eventId}`), `:retry`, `:next`, `:leave`, `physics-venues:records`, `collision`, `physics:impact`,
  `tether:attached`, `tether:broken`, `sector:exit`, `game:exitToMenu`, `save:restoring`,
  `game:newGame`. The four `kinetic-league:*` intents are in `src/core/mainToSimEventSurface.js`.
- Emits: `kinetic-league:discovered` (the discovery result), `kinetic-league:started` and
  `kinetic-league:finished` (each with `status()`).
- `circuit.js` exports `EVENTS` (twelve rows `kl-01`..`kl-12`), `WIN_KINDS`, `eventById`,
  `eventsInArena`, `arenaList`. `arenas.js` exports `ARENAS` (`yard`, `house`, `slip`, `dock`) and
  `arenaById`. `rivals.js` exports `RIVAL_IDS` (`wall`, `shade`, `watch`, `charge`) and `rivalForceFor`;
  each rival is a force on a real body, never a damage or hull edge.
- `session.js` is the pure rules object: `createSession`, `judgeAuthoritativeSession` (live; reads
  poses and contacts, judges, never integrates), `resultView`, `serializeSession`, `deserializeSession`,
  `runMatch`, `exhibitTrace`. `stepper.js` (`integrateMatch`) and `workerEntry.js` are the standalone
  Euler exhibit integrator used only for the fixed-seed regression tapes; live play never calls them.
- `memory.js` owns the record shape: `freshLeagueMemory`, `normalizeLeagueMemory`, `tierUnlocked`,
  `noteAttempt`, `noteResult`, `claimPurse`. `discover.js` owns `noteBracketDiscovery`,
  `maybeEnterLeague`, `leagueGateWorld`, `nextUnlockedEvent`, `discoveryCopy`.
- `ADAPTER.md` beside the code is the integration contract and is current.

### Venue membrane (`src/gallery/orbital/venue.js`)

`createPhysicalVenue(ctx, {id, bodies, solids, fields, markers, shipAt, center})` is shared with the
orbital gallery. It spawns court bodies, rail OBBs, goal markers and magnet fields through the ordinary
entity helpers and the fields owner (`registerEnvironmental`), so Rapier, Flight and Massline stay the
only physics owners. It picks a clear centre with `chooseClearVenueCenter`, moves the ship with
`world.relocatePlayerInSector`, and on `close()` removes every owned entity, cuts lines on them
(`venue-exit`), unregisters fields and returns the ship when the return point is clear. It writes
`state.physicsVenue = {id, active, returnPosition, sectorId}` (ephemeral, never saved) and sets
`data.physicsVenueId` on spawned bodies. Only the league and the gallery write it.

### Gating on a venue

`state.physicsVenue.active` is read by `encounterDirector.js` (no encounters spawn) and by
`saveSystem.js` (autosave refused). `state.kineticLeague.active` is read by `shipbreakingYard/model.js`,
`rigWorkshop/runtime.js` and `shipjack/model.js` so those offers hide during a match.

### UI

`src/ui/physicsVenues.js` (SF_DEV-gated hooks and HUD, see section 1) holds `stagePhysicsVenue`, `installPhysicsVenueHooks`, `venueLaunchNeedsConfirm`
and `mountPhysicsVenueHud` (Retry / Challenges / Leave event). `src/ui/screens/physicsVenues.js`
is the challenge list. League records are also mirrored to `localStorage` key `sf.physicsVenues.v1`.

### Save

`saveSystem.js` serialises `kineticLeague` in the save payload (`data.kineticLeague`) through
`_callSerialize`/`_callDeserialize`. Payload is `{memory, session}`; `session` is present only while a
match is in `play` or `result`, marked `authoritative`, with the sector id; `deserialize` rejects it on
a sector mismatch, non-finite numbers or more than 64 bodies, and rebuilds the court through `_mount`.

### Stunts (`src/combat/stunt*.js`, `src/systems/stuntGrammar.js`)

- `stuntGrammar` (registered in `core/registry.js`) is the one live owner: it feeds the detector,
  banks style and emits `stunt:bridge`, `stunt:styleBanked`, `stunt:arenaLawBounty`,
  `stunt:salvageRights`, `stunt:salvageRightsClaimed`, `stunt:lineContractCompleted`. It is saved as
  `data.stunts` (`STUNT_SYSTEM_SCHEMA_VERSION`, payload bounded by `STUNT_SAVE_PAYLOAD_LIMIT`).
- `stuntEvidence.js` is the physical journal (`bindStuntEvidence`, `observeAppliedImpulse`,
  `observeConstraint`, `observeContact`, `observeRelease`, `serializeStuntEvidence`);
  `stuntProjectileEvidence.js` and `stuntFlightEvidence.js` add shots and flight intercepts.
- `stuntRecognition.js` is the vocabulary and classifier: `TRICK_DEFINITIONS`, `KNOWN_TRICK_IDS`,
  `STUNT_CONSTANTS`, `classifyStuntEvidence`, `createStuntDetector`, `stuntVariantFor`.
- `stuntScoring.js` is pure accounting: `THREAT_REWARDS`, `admitStuntThreat`, `PRIMARY_SCORING`,
  `executionFactor`, `candidateStyle`, `allocateStyle`.
- `stuntWitnesses.js` decides who saw it (`observeStuntWitnesses`, `sampledStuntWitnesses`), titles
  and reports; `stuntRunRules.js` stamps rule revisions and the assist profile; `stuntSaveReferences.js`
  remaps ids on load.

## 3. Rules and numbers in force

League:
- Frame step `DT = 1/60`, `MAX_DT = 0.25` (`geometry.js`); judge refuses `dt` outside `(0, 0.25]`.
- Purses by tier: qualification 0, bronze 8, silver 12 (kl-10: 14), champion 20 (`EVENTS[].purse`).
  `claimPurse` pays once per event and only for a non-practice win.
- Per-event clocks: `shotSeconds` 6.5 to 14, `maxTicks` 600 to 1600. Keeper events: 3 shots, need 2.
- `tetherReach` 20 (28 in contain). Massline created as `tether_standard`, `restLength` 18.
- Court leave radius per arena (`leaveRadius`): yard 128, house 120, slip 140, dock 132. Leaving cancels the match.
- A contact on the same solid is debounced 0.15 s. Touching the ball with the hull or a line sets
  `playerTouched`; a rival `charge` touch sets `stolen` and clears `legalTransfers`.
- Result pause before the next serve `resultLeft` about 0.6 s; the ship is re-placed with reason
  `kinetic-league:serve`.
- Discovery: `noteBracketDiscovery` needs `state.bracket` version 1, met and not destroyed. BRACKET bus
  events count without a scan; any other path needs a valid player-scanner scan within
  `min(info.radius, hailRadius)`. `LEAGUE_GATE = {dx:36, dz:28}` from the BRACKET anchor, and
  `maybeEnterLeague` (player within 26 of the gate and 10 closer than to the keeper), are defined but
  unused by live code.
- Memory is capped on load: scrip 1e7, attempts 1e6 per event. `LEAGUE_VERSION = 1`.

Stunts:
- `THREAT_REWARDS` base score and style budget: none 0, fodder 100, skirmisher 200, heavy 400,
  elite 600, boss 2000; credits are score / 10.
- `PRIMARY_SCORING` base style by trick: 50 (rock_discovery), 90 (bolas, wrecking_ball, tow_kill,
  bank_job, ore_shotgun), 140 (clothesline, well_golf, dead_mans_mass, return_to_sender, kickstart,
  needle_thread, one_two), 200 (slingshot_golf). Rarity follows base score (200 legendary, 140 rare,
  90 uncommon, else common). `collateral`, `near_miss`, `razor_release` never pay alone.
- `candidateStyle` = repetition * (base * `executionFactor` + razor 20 or clean 5 + 15 per extra
  collateral up to 4 + 10 close-shave bridge), capped at 300. `executionFactor` is
  1 + 0.15*clamp(log2(payload/hull mass), 0, 2) + 0.20*clamp((k-0.30)/0.70, 0, 1), floored to 3 places.
- `STUNT_CONSTANTS`: impulse window 480 ticks, sling window 480, chain window 180.
  `EVIDENCE_LIMITS`: 32 episodes, 32 nodes, 8 terminals, 4 edges, horizon 480, gap 180.
- Witnesses: `MAX_WITNESS_RANGE = 450`, `MAX_LOS_CHECKS_PER_PASS = 16`.
- Only threats admitted as `runCohort === 'survival'` and reward-eligible earn; admission is fixed at
  materialisation (`admitStuntThreat`), so later level, mass or loadout changes cannot promote a life.
- Rule stamp: `STUNT_RULE_REVISIONS` (`scoringRevision '2'`). `stuntAssistProfile` is `cinematic` or
  `flow` from `settings.gameplay.stuntMoments`.

## 4. Decided, not yet built

Nothing recorded. The owner rulings and the game description do not mention sports or the Kinetic
League; a player-build door into the circuit is simply not built yet (section 1).

## 5. Traps

- Live play never calls `runMatch`, `stepSession` or `integrateMatch`. They are the isolated
  exhibit integrator; a second integrator would fork the physics clock.
- `judgeAuthoritativeSession` trusts poses. Do not clamp body speed against the old cap; it raises
  `maxSpeed` from the live speed so collision-earned speed is accepted.
- Practice runs (`practice: true`) never pay. `beginMatch` builds the session as practice, then sets
  the real flag after mounting; keep that order or attempts and purses double count.
- `venue.close()` runs on `leave`, `sector:exit`, `game:exitToMenu` and `save:restoring`. A court
  left behind leaves bodies tagged `physicsVenueId` in the sector and blocks autosave.
- A newly saved match resumes only if the sector id matches; old private exhibit sessions are dropped.
- The orbital gallery and the league evict each other (`leave()` on the other registry entry); both
  share `state.physicsVenue`.
- Witness reports, titles and barks are Adventure-shaped: `adventureStunts` is true only with no run or an adventure run, and those paths return early otherwise.
- Evidence is bounded and pruned (`pruneEvidence`); a trick that needs older evidence than the
  horizon is lost, not extended.

## 6. Where to change X

- Add or retune a league event: `EVENTS` in `circuit.js` (and the court in `ARENAS`).
- Change a rival: `rivals.js` forces, id in `RIVAL_IDS`.
- Change what counts as a win per sport: `evaluate` in `session.js`; the contact tags it reads are
  set in `live.js` `_contact`.
- Change the league's save shape: `memory.js` (`normalizeLeagueMemory`, bump `LEAGUE_VERSION`).
- Change court placement or cleanup: `createPhysicalVenue` / `chooseClearVenueCenter` in `venue.js`.
- Change trick names, families or base scores: `rows` in `stuntRecognition.js` and `PRIMARY_SCORING`
  in `stuntScoring.js` (keep both in step).
- Change threat payouts: `THREAT_REWARDS` and `admitStuntThreat` in `stuntScoring.js`.
- Change who witnesses a trick: `stuntWitnesses.js`.
