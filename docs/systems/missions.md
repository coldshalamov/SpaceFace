# Missions

The one reference for how contracts, jobs and set pieces are offered, accepted, tracked and settled.

## 1. What the player meets

In Adventure the player docks at a station with a contracts desk and reads its board. Each row names a client faction, a destination, a pay, a risk tier, a deadline and any physical terms. A starter hull gets a three-step opening job on the Helios board. The station screen recommends one row: the journey's next authored step first; otherwise readiness first, then reward over risk (and none while a live story beat owns the board, except a safe first job).

Most work is physical. A tow job asks the player to latch a slag core and bring it in or sling it. A demolition job asks for a wrecking-ball swing or guns. A rescue pulls pods. Haul, trade, smuggling, passenger, escort, bounty, patrol, mining, salvage, recon and race jobs fill the rest. Authored set pieces, heists, capital bosses and the story spine post their own rows.

A failed job usually turns into a new job rather than a dead end. A lost convoy leaves a wreck to salvage. A lapsed haul becomes a restitution debt. Finishing pays credits, standing with the client faction, and sometimes research points. In Swarm the campaign contracts are set aside for the run and come back after it.

## 2. How it works

**Owner.** `src/systems/missions.js` exports the `missions` system (registered as `missions` in `src/core/registry.js`). Its methods are spread in from four op files in `src/systems/` that share `this`: `missionBoardOps`, `missionObjectiveOps`, `missionSpawningOps`, `missionStoryOps`. Constants and helpers live in `src/systems/missionShared.js`; pure data in `src/data/missionsData.js` (re-exported by `src/data/missions.js`).

**State.** `state.missions` is `{ boards, active, completedLog, receipts, nextId, config }` plus optional ledgers (`starterJobStep`, `setPieceSettlements`, `yardContracts`, `tenderTally` and more). Only the missions system writes it. Missions never writes credits, cargo or standing.

**Board.** `ensureBoard(stationId)` builds a station's board when it is missing or its epoch changed. The epoch is `floor(world time / config.refreshSec)`. `_generateOffers` seeds `mulberry32(hash32(meta.seed, stationId, epoch))`, so a reload rolls the same rows. Each slot picks a type with `_pickType` from `OFFER_MIX` (by station profile and `offerMixForTier` in `src/economy/economyMissionTerms.js`), times the friendly-standing boost on signature types, times the career overlay `OFFER_HISTORY_MIX` for the tier from `_playerHistoryScore`. `_rollOffer` then picks a destination, a risk tier (clamped to the type's `riskTierRange`), params (`_rollParams`) and a price. `_withConditions` and `_withVariantClauses` stamp physical terms.

Authored and event rows are posted by the `_sync*Offer` methods that `ensureBoard` calls on every visit (story, set pieces, heist, breakaway, counterweight, yard, tender, capital boss, adventure speed, shortage, starter job, rank contract, captain orders, works contracts). Rows that carry progress (POI leads, landmark surveys, set-piece chains) survive an epoch refresh. Other systems can post a row with the `mission:offered` event (`_onExternalBoardOffer`).

**Types.** `MISSION_TYPES` in `missionsData.js` lists each type's `riskTierRange`, `chainable` and `proceduralWeight`. Procedural types: `cargo_delivery`, `bulk_trade`, `bounty_hunt`, `mining_quota`, `salvage_retrieval`, `escort`, `patrol_clear`, `smuggling_run`, `passenger_transport`, `recon_scan`, `tow_recovery`, `demolition`, `rescue_under_fire`, `race`, plus `bulk_haul` (`_rollBulkHaulOffer`, `BULK_HAUL_TYPE`). Authored-only (weight 0, never rolled): `authored_set_piece`, `capital_boss`, `breakaway_recovery`, `counterweight_watch`, `split_manifest`, `quiet_berth`, `tender_haul`, `heist_intercept`, `vessel_recovery`. `works_contract` (`WORKS_CONTRACT_TYPE` in `src/data/worksContracts.js`, driven by `src/missions/worksContractRuntime.js`) and `bulk_haul` are posted by their own code and are not `MISSION_TYPES` rows. Types that settle only by docking at the destination are in `DOCK_SETTLED_TYPES`. Types that must fit in free hold at accept are in `ONE_LOAD_CARGO_TYPES`.

**Accept.** `acceptMission(missionId)` runs on `ui:acceptMission`. It revalidates the row, refuses past `maxActive`, then calls `_acceptPreflight(offer)`. Preflight refuses on faction standing, rank step, destination berth refusal, a missing required module, a single-slot facility already committed (heist launcher, counterweight yard, one race at a time) and hold space. The UI mirrors this in `src/ui/missionPreflight.js` and `src/ui/station/stationMissionModel.js`. Collateral is charged through `economy:chargeCredits`.

**Tick.** `update` runs inside a mission step (`armMissionStep` / `flushMissionStep` batches `mission:updated`). After a few upkeep steps it returns early unless `state.mode === 'flight'`. For each active mission it drives the type's runtime (Dione practice, works contracts, heist, counterweight, tender, escort, quiet passage and others), evaluates the deadline (`deadline_s`), and scores per-tick physical terms in `_evaluateMissionConditions`. Heist, counterweight and tender missions declare no `duration_s`: their windows are the runtime's own clock. `heistArbiter.js` is pure: the earliest terminal fact in a tick wins.

**Objectives.** Missions listens for events and advances `objectiveProgress` toward `objectiveTarget`. Main inputs: `dock:docked`, `economy:tradeCompleted`, `mining:yield`, `salvage:completed`, `entity:killed`, `scan:completed`, `pickup:collected`, `tether:*`, `massline:throw`, `heist:*`, `site:*` and `planet:harvest` (works contracts), `encounter:resolved`. A turn-in is refused while a blocking `require` term is unmet (`_refuseTurnInIfBlocked`). Terms live in `src/data/missionConditions.js` (`MISSION_CONDITIONS`, `TICK_CONDITION_IDS`, `TWIST_MUTATIONS`) and `src/data/contractClauses.js` (`CONTRACT_CLAUSES`, `settleContractClauses`).

**Settle.** `_completeMission` -> `_completeMissionBody`: settles clauses, emits `economy:grantCredits` (reward, then collateral refund), emits `mission:completed {missionId, type, factionId, repMult, rewardCr, ...}`, then records a receipt (`_recordMissionReceipt`, capped at `MISSION_RECEIPT_LIMIT`) and a debrief (`_emitMissionDebrief` -> `comms:popup`). Offering-faction standing is applied by factions from `repMult`; missions does not also emit a delta for it. `_failMission` and `_expireMission` emit `faction:repDelta` for the penalty and keep `mission:failed` / `mission:expired` free of `factionId`. `_settleOptional` runs the debrief, so a debrief error cannot unwind a payout.

**Failure mutation.** `_mutateInsteadOfFail` looks up the reason in `MISSION_MUTATIONS` (`missionMutationFor`) and posts a successor job (salvage, restitution haul, resumed escort, reposted bounty). `MUTATION_MAX_DEPTH` is 1. Reason words: `FAIL_REASON_WORD` in `src/data/missionFailReasons.js`.

**Pay.** The one price is `quoteMissionEconomics` (and `priceProceduralOffer`) in `src/economy/economyMissionTerms.js`, reading `ECONOMY_BALANCE.mission` from `src/data/economyDerived.js`. Bounty writs add head money (`withBountyHeadMoney`). The featured offer (`_markFeaturedOffer`) multiplies one plain row per station per day.

**Story.** `STORY_BEATS` (8 beats, `cold_start` to `deep_reach`) and the branch intros (`STORY_BRANCH_INTROS`) are posted as rows by `_syncEmbodiedStoryOffer`. Story-spine contracts cannot be abandoned (`isStorySpineContract`).

**Events emitted.** `mission:accepted`, `mission:completed`, `mission:failed`, `mission:expired`, `mission:updated`, `mission:condition*`, `mission:targetsProjected`, `mission:setPieceTransition`, plus `economy:grantCredits`, `economy:chargeCredits`, `faction:repDelta`, `research:pointsChanged`, `comms:popup`. **Events heard** (besides objectives above): `mission:offered` (posted by other systems), `mission:venueProof` / `venueFailure` (from wreck court and mercy service), `game:started`, `save:loaded`, `save:restoring`, `dock:undocked`, `faction:repChanged`, `ui:acceptMission` / `abandonMission` / `trackMission`, `tutorial:finished`, `poi:identified`.

**Save.** `serialize()` and `deserialize()` in `missionStoryOps.js`, called by `src/save/saveSystem.js` under the `missions` key. `serialize` strips live entity ids and reads the set-aside list during a Swarm run. `newGame({ campaign })` resets all of it; the Swarm boot calls it with `campaign: false` (`resetFreshRunSystems` in `src/core/runReset.js`).

**Swarm.** While a Crucible run is live, `_releaseCampaignNavForSwarm` moves `active` into `_swarmParkedActive`, clears mission waypoints and freezes contract clocks. It restores them when the run ends.

## 3. Rules and numbers in force

- `MISSION_TUNING.maxActive` = 8 active missions. `refreshSec` = 300.
- Board size: `S = clamp(3 + SIZE_TIER[size], 3, 9)` (station size S=0, M=1, L=2). Extras are prepended: one entry bounty writ (when bounty-capable, standing under 30 and no low-risk writ rolled), a bulk-haul row, a story-branch intro; the bulk-haul and intro prepends trim the board back to S. Helios also gets the starter job.
- `MISSION_TUNING.collateralPct` = 0.25. Collateral is charged at accept, refunded on completion, refunded on a voided failure (`target_lost`, `failed_external`), forfeited otherwise. Economy collateral is the lesser of 10% of cargo value and 35% of the wage.
- `MISSION_TUNING.RISK_MULT` runs 1 to 2.24 across risk tiers 0-4. `BASE_REP` is 2 to 6 per type.
- `MISSION_STANDING_LADDER` (min standing -> max risk): -149 -> 1, -29 -> 2, 30 -> 3, 150 -> 4, 400 -> 4 (Allied retainer). `standingWorkTier` raises combat-type risk with standing: 0, 1 (>=0), 2 (>=30), 3 (>=150), 4 (>=400).
- `ECONOMY_BALANCE.mission`: `cruiseWuPerS` 100, `deadlineSlack` 2.4, `minimumDeadlineS` 240.

## 4. Decided, not yet built

- No job may be a menu plus empty travel; cargo is carried visibly or towed and routes can be ambushed (`design/overhaul/00_RULINGS.md` R2). The code still offers dock-settled hauls (`DOCK_SETTLED_TYPES`).
- One Job schema for everything that offers work: `{id, source, giver, steps[], terms}` (job `content.jobs-schema`).
- One spelling `rewardCr`; `payCr` and `payoutCr` retire; `quoteMissionEconomics` is the only quote (job `content.jobs-rewardcr-b`).
- One transactional `settle()` for contracts (job `meta.settle-01`).
- One ledger of spawned targets per contract replaces ad hoc target fields (job `meta.target-ledger-01`).
- Missions save by whitelist instead of the object-rest blacklist in `serialize` (job `meta.mission-save-01`).
- One MissionView feeds the Mission Log, pause brief and chart (job `ui-screens.mission-view`).
- A board of 6 to 14 jobs with at least four kinds at every station on the first-hour map, tested (`CX-099-jobs-are-physical`). The code rolls 3 to 9 with no kind-mix guarantee.
- Eight job kinds (haul, tow, escort, clear, salvage, sabotage, survey, race) each with a seeded generator and a completion predicate; Sabotage has no mission type yet (`CX-099-jobs-are-physical`).
- Jobs carry no timer that fails them outright; the code still fails or expires on `deadline_s` (and then mutates).
- Activity packages need a placed scene, live participants at a density that can go wrong, at least two approaches, one complication, one routed consequence, and some activities that exist before the board notices them (`WF-08`). Only some types meet this today.
- Scene scale comes from measured current hull radius, turn radius and camera depth, not static-editor intuition (`PLAYSPACE_AND_BALANCE`).
- Difficulty escalates by heavier anchors, fragile freight, specialist enemies and second duties, not enemy health. Payouts are judged net of repair, ammo and travel, and recovery work stays available after a failure without becoming a refund exploit (`PLAYSPACE_AND_BALANCE`).

## 5. Traps

- A condition-free mission must write no condition state or events; a default term changes sim hashes.
- `serialize` preserves absence for optional ledgers (`yardContracts`, `tenderTally`, `careerContracts`). Materialising an empty key after reload moves the sim hash.
- Authored-only types have `proceduralWeight` 0 and no `_rollParams` case. `_pickType` and `_rollOffer` must never return one.
- `update` is frozen while docked or paused. Anything that must settle while docked needs a decision tick it supplies itself (abandoning a heist passes `decisionTick`).
- Do not emit a `faction:repDelta` for the offering faction on completion. `mission:completed.repMult` already does it. Putting `factionId` on `mission:failed` or `mission:expired` double-penalises.
- Do not abandon a heist or counterweight run through `_failMission`. Go through the arbiter or `counterweightRuntime.abandon`, or the run settles with no terminal receipt.
- A new `_sync*Offer` must be idempotent and report whether it changed, or boards churn and ids drift across saves.
- Saved accepted contracts keep their quoted terms. Re-reading the live quote at settle makes old saves pay differently.
- `seedHeliosOfferTrap` finds one plain `cargo_delivery` or `passenger_transport` row on the Helios board; renaming those types breaks it.

## 6. Where to change X

- A new procedural job type: `MISSION_TYPES`, `OFFER_MIX` and `MISSION_TUNING.BASE_REP` in `src/data/missionsData.js`; a work row in `ECONOMY_BALANCE.mission.work`; `_rollParams` in `missionBoardOps.js`; objective handling in `missionObjectiveOps.js`; spawns in `missionSpawningOps.js`.
- Pay or deadline: `quoteMissionEconomics` and `ECONOMY_BALANCE.mission`, not `MISSION_TUNING.BASE` (generated compatibility values).
- Accept refusals and the board's readiness text: `_acceptPreflight` in `missions.js` and `src/ui/missionPreflight.js` (keep both in step).
- What happens when a job fails: `MISSION_MUTATIONS` in `missionShared.js`, words in `missionFailReasons.js`.
- A physical term on a contract: `MISSION_CONDITIONS` (`missionConditions.js`) or `CONTRACT_CLAUSES` (`contractClauses.js`).
- A new authored row: a `_sync*Offer` in `missionBoardOps.js`, called from `ensureBoard`; runtime in `src/missions/`.
- The starter job: `STARTER_JOBS` in `src/data/starterJobs.js`.
