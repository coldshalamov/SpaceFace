# Law, heat and the wanted ladder

How the world's law notices a crime, prices it, hunts the player and lets the player out. Adventure only: Swarm and lab runs never touch it.

## 1. What the player meets

Near a lawful station, shooting a patrol or a civilian hauler is seen. A hail line from CONTROL comes first, then a patrol is dispatched. Kill something clean in front of witnesses and the player is WANTED: the radar draws a search circle and the tier decides who comes. At the lowest tier the player pays a fine at a lawful dock. Next come hunters and two sweep ships, then tether-net roadblocks, then an impound yard that keeps the hull until the bill is paid, worked off or stolen back. A kill seen only by civilians is not yet a conviction: a witness courier has to reach a lawful berth first. A kill nobody saw stays free until a wreck scan finds it.

Smaller acts build suspicion: unwitnessed hits on a neutral stop just under WANTED, and an amber HUD line says what the player did. Escape is physical: leave the search circle, break a net or the sweep's sight, pay the sponsor station, or settle the bill. A sector security rating (0 to 1) sets how many patrols answer and how fast. Swarm has no law and no heat.

## 2. How it works

Writers (one per piece of state):

- `src/systems/heat.js`, system `heat`: the only writer of `player.heat` (0..1), `player.heatZone`, `player.wantedTier`, `player.heatLastIncident`, `player.heatIncidentsApplied`, `player.heatReportsApplied`, `player.heatRescueCooled`, `player.courtLawReceipts`. Other code sends it an event or calls `applyIncidentReceipt`.
- `src/systems/lawSecurity.js`, system `lawSecurity`: witnesses, incidents, dispatch, kill adjudication, fines, surrender, customs scans, and the physical wanted hunt (warrant, sweep, checkpoint, impound, high-security warrant). It never writes heat. It signs receipts; heat reads them. It owns `state.lawSecurity` and `state.lawSecurityRuntime`.
- `src/law/authorityResponse.js`: pure policy. `authorityResponsePolicy`, `rankLawfulResponders`, `reserveArrivalPoint`, `lawResponseTierFor`, `LAW_RESPONSE_TIER`.
- `src/law/protectedBodies.js`: `isLawfulEntity`, `isProtectedCivilian`, `isLawProtectedBody` (sim and UI).
- `src/data/warrantHunters.js`, `src/systems/warrantHunterWaves.js` (`createWarrantHunterWaves`): named hunter casts for nets and impound; `lawSecurity` hosts it and serializes its memory.
- `src/data/lawDeskTariff.js`: dock fine prices.
- Readers: `src/ui/wantedReason.js` (`wantedReasonText`, `suspicionLineText`, `WANTED_KIND_LABELS`), `src/ui/hud.js` (`syncSuspicionLine`), `src/ui/sectorLawPresenter.js`, `src/render/lawHeatTelegraphVfx.js`, `src/presentation/wantedSearchVolume.js`, `src/ai/engagementAuthority.js` (`isPlayerWanted` gates lawful fire).

Heat is raised by these, and only these:

- Law receipts: `lawSecurity` adjudicates every player kill (`_handleKilledAdjudication`), stolen cargo (`reportIncident`) and wreck discoveries, then emits `law:reportIncidentReceipt`. `heat.applyIncidentReceipt` accepts only receipts with `source: 'lawSecurity'`, `accepted: true` and a validated crime, once per receipt id and report id. Kinds: `lawful_kill`, `unlawful_kill`, `reckless_kill`, `payload_theft`, `vessel_theft`.
- `law:witnessedAssault` (hits in a protected jurisdiction), `combat:damage` (unwitnessed chips), `contraband:scanned` (bust), `customs:weirBolt`, `faction:aggro`, `wreckCourt:lawFact`.

Heat is lowered by: the zone clock in `heat.update`; `heat:clear`; `law:wantedCheckpointBroken`; `law:impoundRecovered`; `law:wantedSweepEscaped`; `law:sponsorSettled`; `bounty:cleared` (economy owns the bounty); `survivorPod:rescued`; `heat:scrubRequested`.

Events out of heat: `heat:changed`, `bounty:cooled`, `survivorPod:heatCooled`. Events out of lawSecurity include `law:incidentOpened`, `law:dispatchStarted`, `law:distressRaised`, `law:incidentResolved`, `law:killedAdjudicated`, `law:witnessedAssault`, `law:witnessReport{Queued,Filed,Lost}`, `law:wanted{Warrant,Sweep}{Posted,Released,Deferred}`, `law:wantedCheckpoint{Posted,Released}`, `law:wantedCheckpointBroken`, `law:wantedSweepEscaped`, `law:impound{Posted,Recovered,Released,Worked,PayOffer}`, `law:sponsor{Offer,Posted,Settled}`, `law:fineAssessed`, `law:surrender{Accepted,Hold,Refused}`, `law:heatChallenge`, `customs:*`, `lawfulInspection:*`. Intents it listens to: `law:fineChoice`, `law:impoundPay`, `lawfulInspection:choose` (all three on the main-to-sim surface, `src/core/mainToSimEventSurface.js`), plus `law:sponsorPay`, `law:playerSurrender`, `law:audit`, `customs:submit`. It also reads combat, kill, dock, sector-exit, wreck-scan, salvage, pod and cargo facts.

One ladder. The response tier is the heat tier. An incident the player causes carries `playerLadder`; each tick `_updateIncident` reads `lawResponseTierFor(player.heat)`: warning, hail, or intercept. Only intercept starts the dispatch delay and authorizes weapons. Dropping below it cancels the countdown.

Wanted tiers (`WANTED_TIER`, `heatLevelFor`, `wantedTierFor`): level = ceil(heat x 5), 1 to 5.

| Level | Tier | Physical content (lawSecurity `_syncWanted*`) | Escape |
|---|---|---|---|
| 1 | scan | dock fine | leave the zone, or pay or work the fine |
| 2 | bounty | warrant hunter (`_postWantedWarrant`), two sweep ships (`WANTED_SWEEP_SHIPS`), sponsor station | leave zone, break the sweep, pay the sponsor |
| 3, 4 | nets | tether-net checkpoint (`_postWantedCheckpoint`), hunter waves | break the net by mass, speed or decoy |
| 5 | impound | yard and clerk (`_postWantedImpound`), crewed hunter waves | pay, work, or steal the hull back |

Security comes from `effectiveLawSecurity(state)` (sector `security`, default 0.5, regional modifiers). A jump leaves the old search circle behind: `heatZoneInCurrentSector` is null in another sector.

Saves: `player.*` heat fields ride the player save wholesale. `lawSecurity.serialize` writes `unreportedKills`, and lazily `reportedIncidents`, `witnessReports`, `memorialSites`, `composed`, `fineSettled`, `customsTrust`, `fineOffer`, `openingRockCollateral`, `warrantHunters`. Lazy keys stay absent until used so the sim replay compare holds. The version is `LAW_SECURITY_VERSION`. Both are in `src/runtime/authoritativeSystemManifest.js`; `lawSecurity` runs at 10 Hz and only in flight mode.

## 3. Rules and numbers in force

Heat prices (`heat.js`):

- `KILL_NONHOSTILE` 0.28 times a victim class multiplier (`KILL_CLASS_MULT`: station 1.0; capital, ship, frigate, hauler, freighter 0.6; large 0.4; fighter 0.25; default 0.15). `lawful_kill` is 0.28 x 1.3. `reckless_kill` is the class price x `RECKLESS_KILL_FRACTION` 0.5. Theft (`THEFT_INCIDENT`) 0.22. Unpriced kinds: `INCIDENT_HEAT_DEFAULT` 0.12.
- `HIT_NONHOSTILE` 0.012 per unprovoked hit, at most `HIT_CAP_PER_S` 0.06 per second. Unwitnessed chips stop at `HIT_SUSPICION_MAX` (0.15 x 0.95). Witnessed assault is priced at the same chip but is not capped by that plateau.
- `BUST_CONTRABAND` 0.16. `FactionsAggroAdd` 0.20.
- `WANTED_THRESHOLD` (exported as `THRESHOLD`) 0.15. Level value is level/5, never below the threshold.
- Search circle radius by level `HEAT_RADIUS_BY_LEVEL`: 1200, 1700, 2300, 3000, 3700. Seconds outside to drop a level `HEAT_CLEAR_SECONDS_BY_LEVEL`: 5, 6, 7, 8, 10. The clock runs only in flight, never docked or at impound.
- `ACTIONABLE_EVIDENCE_S` 120: the convicting-incident explanation expires; heat stays.
- Cooling: `BOUNTY_PAID_COOL_PER_CR` 0.0004 per credit, cap `BOUNTY_PAID_COOL_MAX` 0.5. Rescue `RESCUE_COOL_PER_POD` 0.08, max 0.2 per `RESCUE_COOL_WINDOW_S` 60. Scrub `SCRUB_COOL_LEVELS` 1 per `SCRUB_COOLDOWN_S` 3600, floor `SCRUB_NETS_FLOOR_LEVEL` 3. A broken net always lands below the nets floor.
- Run seal: while `isRunSealed(state)` (survival or lab run active) no heat is written in either direction.

Response (`src/law/authorityResponse.js`):

- `LAW_RESPONSE_HAIL_HEAT` 0.08, `LAW_RESPONSE_INTERCEPT_HEAT` 0.15 (equals the wanted threshold).
- Policy by security: responder cap 3 at 0.85 or more, 2 at 0.5 or more, else 1. Dispatch delay 1.25 + (1 - security) x 5 s, to the quarter. Reserves at 0.55 or more. Challenge window 1 + (1 - security) x 0.75 s.
- Reserves launch from the jurisdiction station when it is a real body in reach, else on a ring of at least 2000 wu (`RESERVE_STATION_LAUNCH_CLEARANCE_WU` 40, `_MIN_LEG_WU` 150).
- A wanted-sweep hull (`data.wantedSweepUnit`) never doubles as a responder.

Witnesses and verdicts (`src/systems/lawSecurity.js`):

- Witness radius 450 (`LAW_INCIDENT_WITNESS_RADIUS`, also used for kills), `LAW_INCIDENT_RESPONDER_MARGIN` 1000, `LAW_INCIDENT_WITNESS_CAP` 8. Stations, asteroids, planets, wrecks and debris occlude witnesses; the victim cannot testify.
- A kill of a clearly hostile, non-lawful victim is free. A lawful-network victim is always `lawful_kill` if seen. A collision kill is `reckless_kill` unless 3 or more player harm events hit the victim in 10 s (`SUSTAINED_HARM_MIN_EVENTS`, `SUSTAINED_HARM_WINDOW_S`), which makes it `unlawful_kill`. One ram counts once per 0.75 s (`COLLISION_PASS_GAP_S`); a single chip opens no incident. Inert bodies (`INERT_IMPACTOR_TYPES`) never count as aggressors.
- In the opening, the pilot's contact harm (a ram or a thrown mass) is an accident (`openingContactGrace`, `src/onboarding/openingQuiet.js`); gunfire never is.
- Civilian-only witnesses queue a report; it files when a surviving carrier reaches a lawful berth within `WITNESS_REPORT_BERTH_WU` 60. Cap `WITNESS_REPORT_CAP` 16. Unseen kills sit in `unreportedKills` (cap 24) and convict on a wreck scan.
- `LAW_DOCK_FINE_BASE_CR` 150 plus `LAW_DOCK_FINE_PER_LEVEL_CR` 100 per heat level, for the scan and bounty tiers only. Surrender: stay still `LAW_SURRENDER_HOLD_S` 4 s at speed at most `LAW_SURRENDER_MAX_SPEED` 0.75.
- Sponsor fee: 3000 + 1500 x heat level credits.
- Standing challenge: a lawful patrol that acquires a wanted hull within `LAW_HEAT_CHALLENGE_ACQUIRE_WU` 450 keeps a standoff at 220 wu, releases after 6 s outside twice the acquire range. It never fires on its own.
- High-security warrant: wanted in a sector of security 0.6 or more; exposure 45 s plus up to 60 s, at least 900 wu from arrival.
- Nets: standoff 320, radius 22, break mass 80 or speed 70 . Impound: standoff 360, yard radius 36, pad 14 (`WANTED_IMPOUND_*`).
- Hunter waves (`WARRANT_WAVE_RHYTHM`): nets min gap 2, guaranteed at 3, chance 0.5, cooldown 180 s, hunter only; impound min gap 1, guaranteed at 2, chance 0.8, cooldown 75 s, with crew up to `WARRANT_CREW_MAX` 2. Jump arrival delay 60 s, undock delay 10 s, a wave that cannot land in 180 s is dropped, hail range 1500 wu, offer window 25 s (hunter fire is paused for it), recovery after a disable 600 s plus 300 s per repeat, max 2400.
- NPC-on-NPC harm is a grudge (`NPC_GRUDGE_S` 12), not a law case.

## 4. Decided, not yet built

- One pure collision verdict (`src/law/collisionVerdict.js`, does not exist): accident unless two or more hostile hits fall in the sustained window or the ram speed is lethal; `lawSecurity` and heat both call it and the verdict carries a typed cause (job `meta.law-verdict-01`).
- A ram is told once: the law card uses the collision wording, standing changes fold into the one charge card, and the wanted line reads "rammed <name> · leave the search zone" (packet `W1-LAW-ONE-STORY`; docked wording job `content.onb-wanted-line`).
- Law responders steer through the AI control lease instead of direct `ai.*` writes.
- Law and warrant-hunter waves ask the director for spawn room.
- Dead law paths are deleted: the `law:voice` emit with no listener, the always-true chase flag, stride wrappers (the bench-only law latches are already gone).
- Typed notices replace hand-built law, heat and standing toast text (job `uiflight.nt-codemod-combat-law`).
- Ruling R15 (swarm is a horde) stands: Swarm has no law ladder, which matches the code.

## 5. Traps

- Never set `player.heat` outside `heat.js`; send `law:reportIncidentReceipt`, `heat:clear` or the named escape events.
- A kill must not write heat. Only a receipt signed by `lawSecurity` convicts; `applyIncidentReceipt` refuses the rest.
- Receipt and report ids are recorded before heat is raised, so a relay that drops the discovered label cannot re-charge a priced report.
- A sealed run refuses receipts without spending their id, so a replay after the seal lifts still convicts. Do not move the seal check after the ledger write.
- New heat and law keys on saved state must stay lazy, or the sim replay compare diverges across a save.
- Keep `HIT_SUSPICION_MAX` below `WANTED_THRESHOLD`: unwitnessed chips must never reach WANTED alone.
- Entity ids recycle. Law records use generation checks (`incidentOccupant`) and marker flags (`wantedImpoundYard`, `wantedImpoundLock`, `wantedImpoundClerk`, `wantedSweepUnit`); compare those, not just aliveness.
- The impound band has no zone escape and no net: do not add a distance-based drop there.
- Law stands down in a survival run: `lawSecurity` paths early-out on `state.run.kind === 'survival'` and heat writes go through `isRunSealed`. A new law path must keep one of them.
- `wantedReasonText` and `suspicionLineText` print only what the stored incident carries; never invent a witness.
- Responder `ai.*` fields are borrowed (`LAW_RESPONSE_AI_FIELDS`); restore what you borrow.

## 6. Where to change X

- A crime's price or a new kind: `INCIDENT_HEAT_BY_KIND`, `KILL_CLASS_MULT` in `heat.js`; its label in `WANTED_KIND_LABELS`.
- Tier radii, clear times, escape rules: `HEAT_RADIUS_BY_LEVEL`, `HEAT_CLEAR_SECONDS_BY_LEVEL`, `WANTED_TIER_BY_LEVEL`, `_onCheckpointBroken` and siblings in `heat.js`.
- Who answers, how fast, from where: `src/law/authorityResponse.js`; dispatch in `lawSecurity._dispatchIncident`.
- Who saw a kill and the verdict: `lawWitnessesNear`, `_handleKilledAdjudication`. Fine, surrender, sponsor: `_chooseFine`, `_beginPlayerSurrender`, `_payWantedSponsor`; fine prices in `src/data/lawDeskTariff.js`.
- Hunter casts and wave timing: `src/data/warrantHunters.js`, `src/systems/warrantHunterWaves.js`.
- The amber line and WANTED alert: `src/ui/wantedReason.js`, `syncSuspicionLine` in `src/ui/hud.js`.
