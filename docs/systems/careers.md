# Careers

Three non-binding careers (hauler, hunter, prospector). Each has a short first-dock origin chain and a longer ladder behind it. Adventure only.

## 1. What the player meets

On a new game, and again on a loaded save, careerOrigins seeds a flight-log offer. At the first dock it offers the three origin paths. All three are optional and none locks out another: a player can decline, take a different one, or take all of them.

An origin is a short chain. Hauler: three yard runs (Yard Manifest Trial, a route-risk run where the player picks Bonded Express or Open Manifest, then a market-spread run). Hunter: three steps (Mark the Mark, Hold the Line, Answer Clean). Prospector: three steps (appraise a deposit, extract under load, sell the take). Finishing one pays a small credit reward and fits a role kit into the Hitch's one utility slot.

Finishing an origin, or showing the skill it teaches (a completed cargo delivery, mining yield, a finished bounty hunt), soft-offers that career's ladder. The ladder is a longer chain of steps, each posted as a mission through the missions authored-offer port. Some steps ask the player to choose (pay the toll, run the guns, capture or execute, file the law or sell dark). A failed step goes into a timed recovery. The last rung of every ladder is owning the role hull (Mule, Wasp, Pelican). The player sees the ladder offer, progress, and choices on the mission log screen (`src/ui/screens/missionLog.js`, rendered with `src/ui/careerLadderView.js`).

Swarm has no careers. Both systems are scoped to Adventure in `src/runtime/authoritativeSystemManifest.js`.

## 2. How it works

**Owners.** Declared once in `src/sim/schedule.js` as `careerOrigins`, `careerLadders` and `liveCareerLadderBranches`; the binding tables `src/runtime/nodeSystemFactoryTable.js` and `src/runtime/presentationRegistry.js` are generated from it by `scripts/generate-system-bindings.mjs` (`npm run generate`) — see [architecture guard](architecture-guard.md#system-bindings).

- `src/careers/origins/careerOrigins.js`: `careerOrigins` (`createCareerOriginsSystem`). Owns `state.careers.origins` (`hauler`, `hunter`, `prospector`, `__meta`). `CAREER_IDS`, `CAREER_ORIGINS_EVENTS`, `serializeCareerOrigins`, `deserializeCareerOrigins`, `offerCareerOriginsAtDock`, `offerCareerOriginsInFlight`, `getCareerOfferView`, `getCareerProgress`. The three origin FSMs are plain modules it calls and are never registered: `haulerOriginChain.js`, `hunterOrigin.js`, `prospectorOrigin.js` (data in `*OriginData.js`, `prospectorOriginDefs.js`, state in `*OriginSchema.js`, `hunterOriginSave.js`, `prospectorOriginState.js`). `careerOriginContracts.js` holds `ORIGIN_ROLE_KITS`, `CAREER_ORIGIN_CONTRACTS`, `careerStarterModuleIds`.
- `src/careers/ladders/careerLadders.js`: `careerLadders` (`createCareerLaddersSystem`). The one ladder and ladder-save authority. Owns `state.careers.ladders` (one leaf per careerId plus `__meta` with `skillProof` and `registeredIds`). Definitions live in a process-local registry: `registerLadderDefinition`, `getLadderDefinition`, `listLadderDefinitions`. System methods: `offer`, `accept`, `decline`, `abandon`, `choose`, `recover`, `applySignal`, `getOfferView`, `getProgress`.
- `src/careers/ladders/ladderShared.js`: the pure state machine. `LADDER_STATUS`, `STEP_STATUS`, `CAREER_LADDER_EVENTS`, `validateLadderDefinition`, `evaluatePrerequisite`, the `transition*` functions, `buildRewardIntents`, `progressPayload`. `ladderSchema.js`: `ensureCareerLaddersState`, `ensureLadderLeaf`, `serializeCareerLadders`, `deserializeCareerLadders`, `migrateCareerLaddersBlob`.
- `src/careers/ladders/liveCareerLadderBranches.js`: `liveCareerLadderBranches`. Registers the three branch definitions and binds `createHaulerLadderSystem`, `createHunterLadderFsm`, `createProspectorLadderSystem` once. It holds no durable state and has no serialize. Branch FSMs listen for live game events and call `careerLadders.applySignal`. Defs: `haulerLadderDefs.js`, `hunterLadderDefs.js`, `prospectorLadderDefs.js`.
- Public-route measurement: `scripts/lib/balance/careerCohorts.js` (`runCareerCohorts`, `CAREER_BANDS`, `assertCareerReceipt`) and `courierPublicRoute.js`, `hunterPublicRoute.js`, `prospectorPublicRoute.js`. These drive the registered systems; they are harnesses and write nothing of their own.
- Chronicle record: `src/chronicler/normalize.js` turns `career:ladder:completed` into one story fact per career (dedupe key `deed:ladder:<careerId>`). The event is listed in `FACT_EVENTS` in `src/chronicler/schema.js`. The only writer of `state.chronicler` is `src/systems/chronicler.js`. `src/systems/story.js` records `career:ladder:*` events into its own career notes. `src/systems/bandRadio.js` reacts to `career:ladder:completed`.

**Events in (ladders).** `career:ladder:accept`, `decline`, `abandon`, `choose`, `recover` (`CAREER_LADDER_EVENTS`). The mission log emits accept, decline, choose, recover and abandon. Hunter choices and any choice with `requires` are skipped by the framework listener and resolved by the branch FSM.

**Events out (ladders).** `career:ladder:offered`, `stepActive`, `stepDone`, `stepFailed`, `stepRecovered`, `completed`, `progress`, `choiceResolved`.

**Events (origins).** In: `career:origin:accept`, `choose`, `decline`, `reoffer`, `abandon`. Out: `career:origins:offered`, `accepted`, `declined`, `abandoned`, `progress`, and `career:origin:completed`. Origins also listen to `game:started`, `save:loaded`, `mode:changed`, `dock:docked`, `mission:completed`, `mission:failed`, `economy:tradeCompleted`, `scan:completed`, `mining:yield`, `cargo:full`, `tether:latched`, `tether:broke`, `combat:damage`, `heat:changed`, `ai:telegraph`, `entity:killed`.

**Rewards are intents only.** `LADDER_REWARD_EVENTS`: `economy:grantCredits`, `economy:chargeCredits`, `faction:repDelta`, `ships:grantModule`. Careers never write credits, cargo, heat, reputation or `story.beatIndex`. `validateLadderDefinition` rejects `LADDER_FORBIDDEN_REWARD_KEYS` (cargo, heat, beatIndex, direct player fields) and any heat event.

**Prerequisite types** (`evaluatePrerequisite`): `always`, `never`, `and`, `or`, `minSimTime`, `originStatus`, `originCompleted`, `ladderStatus`, `ladderStepDone`, `skillProof`. Each ladder unlocks on `originCompleted` or a `skillProof` key (`HAULER_SKILL_PROOF_KEY` = `cargo_delivery_complete`, `PROSPECTOR_SKILL_PROOF_KEY` = `mining_yield_u`, hunter: `HUNTER_LADDER_SKILL_PROOF.BOUNTY_HUNT_COMPLETE`).

**Ladder steps (by id).**
- Hauler: `broker_desk`, `bonded_convoy`, `risk_lane_tax` (choices `pay_toll`, `run_guns`, `veer_slip`), `spread_counterplay`, `lane_infrastructure`, `role_hull_capstone` (Mule Command).
- Hunter: `warrant_desk`, `doctrine_pursuit`, `escalation_package`, `capture_window` (choices `capture`, `execute`), `ledger_choice` (choices `file_law`, `sell_dark`), `role_hull_capstone` (Wasp Command).
- Prospector: `survey_circuit`, `seam_fracture_mastery`, `claim_stake`, `claim_conflict`, `refinery_sector_consequence`, `role_hull_capstone` (Pelican Command).

**Save.** `saveSystem` writes `data.careerOrigins` (schema id `spaceface.careerOrigins.v1`) and `data.careerLadders` (`CAREER_LADDERS_SCHEMA_ID` = `spaceface.careerLadders.v1`). Both systems set `saveSnapshotOwned`. Live save version is 11. A save with no `data.careerLadders` loads as an empty container (`migrateCareerLaddersBlob`), and `deserialize` hydrates a latent leaf for every registered definition. Saved leaves with no registered definition still show in `getLadderProgress` as `orphan`.

**Time and chance.** All timing uses `simTime`; the ladder RNG seed is `computeLadderRngSeed(masterSeed, careerId)` from the run seed. No wall clock, no `Math.random`.

## 3. Rules and numbers in force

- `LADDER_STATUS`: latent, offered, active, step_failed, recovering, completed, declined, abandoned.
- `HISTORY_CAP` 24 entries per leaf. `ATTEMPT_MULT_TABLE` [1, 0.85, 0.7], floor `ATTEMPT_MULT_FLOOR` 0.7: each failed attempt cuts the next step's reward. `DEFAULT_RECOVERY_COOLDOWN_S` 30 (steps may set their own).
- Recovery is never automatic. When `recoverReadyAtS` passes, `update` emits one `progress` event and waits for a recover call.
- Origin rewards: hauler `HAULER_COMPLETION_REWARD` 800 cr and +5 rep with `faction_mts`; hunter `HUNTER_ORIGIN_REWARD` 650 cr; prospector `PROSPECTOR_REWARD` 450 cr (`peerCapCr` 600).
- Hauler origin: `HAULER_STEPS` pay 1,120 / 1,100 / 950 base. Route-risk choices: Bonded Express 1,100 cr, 80 cr bond, 180 s slack; Open Manifest 920 cr, no bond, 300 s slack. `HAULER_REOFFER_COOLDOWN_S` 45, `HAULER_FAIL_RETRY_COOLDOWN_S` 12, `HAULER_MAX_FAILURES_PER_STEP` 3.
- Hunter origin and ladder: pursuit needs 270 contact ticks (4.5 s at 60 Hz; `HUNTER_LADDER_PURSUIT_CONTACT_TICKS`). Legal mark word `HOSTILE`; PATROL, TRADER, MINER, ALLY, WINGMAN are forbidden marks. `HUNTER_ORIGIN_CLEAN_GROSS_ENVELOPE_CR` 2100.
- Prospector origin: `PROSPECTOR_EXTRACT_TARGET_U` 3, minimum appraisal grade `fair`, `PROSPECTOR_REOFFER_COOLDOWN_S` 120, `PROSPECTOR_MAX_OFFERS` 4, the mass-strain warning fires at 0.65 of hold mass.
- Ladder step credit rewards: hauler 280 / 360 / 420 / 200 / 500 (capstone pays none); hunter first three steps 120 / 180 / 320; prospector 200 / 250 / 150 / 400, capstone none, `completionBonus` 1,000 cr + 6 rep with `faction_mts`; hauler `completionBonus` is 1,200 cr + 8 rep with `faction_mts`. Hunter `completionBonus` is 0 (the terminal choice pays).
- Role kits fill the Hitch's single utility slot, replacing `mod_drill_amp` (`CAREER_STARTER_DISPLACED_UTILITY`): hauler `mod_market_data_s`, hunter `mod_ram_plate`, prospector `mod_winch_hd`.
- Balance bands (`CAREER_BANDS`, cr/min): hauler lo 100, hi 8 x `A_T1`; hunter lo 0.25 x `A_T1`, hi 2.4 x `A_T1`; prospector lo 0.28 x `A_T1`, hi 1.5 x `A_T1`. `DEFAULT_HORIZONS_MIN` is 30, 60, 90.

## 4. Decided, not yet built

- Fold the three origin chains into their ladders and delete the three ladder FSMs, so one data-driven chain runner owns every step (`content.careers-chain-runner`, `content.careers-fold-hauler`, `content.careers-fold-hunter`, `content.careers-fold-prospector`, `meta.careers-02`, `meta.careers-03`). Careers save migration from origins into ladders: `content.careers-save-migration`. Folding `careerContracts` and `starterJobs` into ladder steps: `content.careers-contracts-fold`.
- Every way of earning pays within a third of every other, and a kill by collision pays more than a kill by gun (17_THE_LADDER_AND_THE_LONG_GAME). Today `CAREER_BANDS` still allows hauler up to roughly three times hunter.
- Kiln's Dares: three optional dares offered at the start of a Swarm run, paid in Scrap and something to wear (17_THE_LADDER_AND_THE_LONG_GAME). Nothing in `src` implements them.
- The Nightly: one arena, one ship, one twist per date, with a shareable result code and ghost scores (17_THE_LADDER_AND_THE_LONG_GAME). Not in `src`.
- Marks: things done show on the ship and on boards, never a stat (17_THE_LADDER_AND_THE_LONG_GAME). Not in `src`.
- The yard long game: claim, hopper, line, works, walls and traps, turrets, then a named Swarm raid on the player's ground (17_THE_LADDER_AND_THE_LONG_GAME, R4 in `00_RULINGS.md`). It belongs to the asteroid works, not careers.

Superseded by the rulings: the claim "the ladder is the only thing that goes up" and the rope-class-only framing of progression. `00_RULINGS.md` R1 sets three ladders (Pilot Tree, Line Class, ship and gear). Rope classes (`LINE_CLASSES` in `src/data/lineProgression.js`) have different tonnage thresholds from the doc's table. Swarm money now starts at zero (the rulings' decision list), so the Scrap price table in 17_THE_LADDER_AND_THE_LONG_GAME is a tuning input for the Swarm page, not a careers rule.

## 5. Traps

- Origins are not a lock. Never add a prerequisite that makes one origin exclude another; the contract is `nonBinding: true`.
- `careerLadders` is the save authority. The three branch FSMs must not serialize ladder state. `liveCareerLadderBranches` has no serialize on purpose.
- Do not put back a `stepId` that decline or abandon cleared when normalizing a save. A completed hunter chain keeps `stepIndex === STEPS.length`, so `stepDefAt` does not invent a step.
- Heat consequences are rejected at validation. Heat has no public intent listener, so ladder defs cannot advertise any.
- Do not add a second mission board. Step missions go through `postAndAcceptAuthoredOffer` in `src/systems/missions.js`.
- `careerOrigins` is reset by its own `game:started` listener, because the manual bootstrap does not call `newGame` on it. A desktop Continue holds mode `loading`, so the post-load offer waits for `mode:changed` to `flight`.
- Hunter choices on the ladder framework listener return early; resolving them there would pay the desk before the hunter FSM records the step.
- A new chronicle producer must be in `FACT_EVENTS` and handled in `normalize.js`, or the fact is dropped. A ladder completion files once per career (`deed:ladder:<careerId>`).
- Cohort harnesses must block `Math.random` and `Date.now` while measuring, and must move credits and cargo only through registered writers.

## 6. Where to change X

- A ladder step's text, reward, prerequisite or choices: the career's `*LadderDefs.js` (then check `validateLadderDefinition` still passes).
- Step behaviour (what event completes or fails a step): the career's `*LadderFsm.js`.
- A new career or a new ladder: add defs, register through `registerLadderDefinition`, bind in `liveCareerLadderBranches.js`, add the id to `CAREER_IDS` if it has an origin.
- Origin step pay, copy or cooldowns: `haulerOriginData.js`, `hunterOriginData.js`, `prospectorOriginDefs.js`. Role kits: `careerOriginContracts.js`.
- Ladder state shape or migration: `ladderSchema.js`; save key wiring is in `src/save/saveSystem.js` and `src/save/migrations.js`.
- Ladder UI (offer card, choices, progress): `src/ui/careerLadderView.js` and the career block of `src/ui/screens/missionLog.js`.
- What the chronicle records about a career: `normalize.js` (`career:ladder:completed` case).
- Pay balance across careers: `CAREER_BANDS` in `scripts/lib/balance/careerCohorts.js` measures; the pay itself lives in `src/data/missions.js`, the economy data, and the defs above.
