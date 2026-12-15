# Story

The 47-A campaign: eight books, three branch doors, five endings, and the memory layers (deeds, facts, the Mechanic's ledger, contact lines) that let the world cite what the pilot did. Read this before changing a beat, a line of story comms, an ending, or the Record.

## 1. What the player meets

Adventure opens on Contract 47-A. The pilot (Wren, flying the Tessera) must sample a 12.4 tonne mass discrepancy and dock at Helios. The campaign is eight books: Cold Start, Honest Work, First Blood, Bigger Boat, Pick a Side, Proving Ground, Empire Seed, The Deep Reach. Each book posts physical contracts on the board, every one with two ways to solve it. Contacts speak in comms lines of twelve words or fewer. Failing a leg does not end the story. The board re-posts it scarred and harder, and says so.

At Book 4 the pilot picks a door: traders, patrol or free. That door sets the Book 5 chain and the opposing faction. Six interludes sit between books as authored encounters on the route. At the end, five endings (A to E) open at the Ashfall desk, gated on net worth and standing.

Alongside the campaign, the Record keeps what the pilot did: dock slams, kills, rescues, warrants. Stations, fences and hails bring one deed up in their own voice. Unique wrecks leave story items that named buyers purchase for credits and rep. The Codex unlocks pages as the story advances.

Swarm has no campaign. All of this is Adventure.

## 2. How it works

**Beat cursor and pay.** The `missions` system (`src/systems/missions.js`, with the story methods in `src/systems/missionStoryOps.js`, `_advanceStory`) owns `state.story.beatIndex`, `branch`, `chainProgress` and beat rewards. It reads the live beat table `STORY_BEATS` in `src/data/missionsData.js` (objective, `headlineVerb`, `reward`, `next`). It emits `story:beatAdvanced { fromIndex, toIndex, branch }`. The save system listens and requests an autosave (`src/save/saveSystem.js`).

**Overlay.** `src/systems/story.js` (`story`) runs after missions in the update order declared in `src/sim/schedule.js`. It owns no money, cargo or rep. On `story:beatAdvanced` it fires that beat's devices from `src/data/narrative.js` (`BEAT_CONTENT`, `COMMS`, `GRAFFITI`, `CHARACTER_INTERRUPTS`, `COLD_START`, `SHIP`). It emits `comms:popup`, `graffiti:show`, `hud:phase`, and later `story:postEndingProgress`, `story:replayHookUnlocked`, `story:postEndingContinuity`, `story:continuationAccess`, `story:newGamePlusStarted`, `story:kurtzLedger`. It also listens to `story:elroyResolved`, `story:playerChoiceRecorded`, `story:vergeEvidenceRecorded`, `story:vergeValeGatesRevoked`, `game:started`, `save:loaded`, `encounter:resolved`, `signal:investigated` and `ui:talkContact`. It writes `story.phase`, `seenComms`, `ambientQueue`, `ambientTimerS`, `rngSeed`, `scheduled`, `graffitiShown`, `endgameChoice`, `endgameOffered`, `endgameDeclined`, `writtenFinale` and `postEnding`. Its `serialize()` returns `{ story: state.story }`, so one object saves everything below.

**Campaign data library.** `src/story/campaign47a/` is pure data and helpers. Its public face is `index.js`.
- `campaignData.js`: `CAMPAIGN_BEATS` (steps, verbs, `rewardDoc`), `BRANCH_IDS`, `BRANCH_FACTION`, `BRANCH_OPPOSING`, `BRANCH_CHAIN`, `STORY_BRANCH_INTROS`, `ENDINGS`, `OUTPOST_SPECIALIZATIONS`.
- `campaignSchema.js`: `createCampaign47aState`, `migrateCampaign47aState`, `validateCampaign47aState`.
- `campaignTransitions.js`: `recordBeatStep`, `failEncounter`, `recoverEncounter`, `observeEndgameGate`.
- `campaignReceipts.js` and `campaignIntents.js`: receipts and described consequences.
- It writes only `state.story.campaign47a`. It never advances the spine or pays.
- `embodiedMissions.js`: `EMBODIED_MISSIONS`, `buildMissionBoardContract`, `buildEndgameBoardOffers`, `getDeepReachOperation`, `getBiggerBoatRoute`. Its story contracts carry the tag prefix `STORY_CONTRACT_PREFIX`.
- `embodiedDialogue.js`: `BEAT_COMMS`, `CONTACT_CARDS`, `DIALOGUE_VARIANTS`, `commsForBeat`, with a validator that rejects over-long lines.
- `interludes.js`: `CAMPAIGN_INTERLUDES` (unknown_vessel, the_hand, second_client, the_ticker, the_drawer, the_smell_ticket).
- `elroyLedger.js`: the Elroy moral hinge, reconciled by story.js.
- `storySpine.js` is the only writer of `campaign47a.flags.spine`. It stores the verb used, the solution method, the door taken and refused, and the open miss. `adjustBoardOffer` applies the scar (`SCAR`, `SCAR_HARD`, `OPEN_BRIEF`, `SCAR_DELTA`) to the next offer when the caller passes `options.state`.

**Spine contracts cannot be abandoned.** `isStorySpineContract` in `src/data/storySpine.js` tests the `campaign47a:` tag prefix (`STORY_SPINE_TAG_PREFIX`). `missions.js` refuses abandon and `src/ui/screens/missionLog.js` shows `STORY_SPINE_KEEP_TEXT` instead of an Abandon word. Both read this one definition.

**Endings.** `src/story/endings/` is the live catalog: `ENDING_DEFS` (A to E, plus `SANDBOX_DEF` which is not a sixth ending), `evaluateEndingEligibility` (pure, reads `readLifeLedger`), `planEndingResolution`, `createPostEndingContinuity`, `advancePostEndingContinuity`, and the written finale (`createWrittenFinale`, `advanceWrittenFinale` in `finaleRuntime.js`, text in `finaleContent.js`). A and B are board contracts. C, D and E are embodied actions (C is the wormhole jump). Story applies the plan through `faction:repDelta`, `heat:clear` and `economy:grantCredits`. `campaignData.ENDINGS` is a descriptor sidecar, not a second payer.

**Story facts.** `src/story/storyFacts.js` (`recordStoryFact`, `recallStoryFact`, `recordCareerDecision`, `normalizeStoryFacts`) is the only writer of `state.story.facts`. Story.js calls it from the choice, Verge and Kurtz handlers. `src/story/storyLedger.js` builds the Mechanic's "I was X, so Y" lines from the beat history (`leftoverLedgerLine`, `retellLedger`).

**The Record.** `src/systems/deedRecord.js` (`deedRecord`) is a listener-only ledger under `state.story.record`, created lazily by `ensureDeedRecord`. It exposes `recordDeed`, `deedsFor`, `notorietyIn`, `standingWith`, `pickDeedToTell`, `deedToneFor`, `markTold`, `markNoted`, `deedTally`. Kinds live in `DEED_KINDS`. Each kind has a law sign, a street sign and a weight. `src/data/deedPhrases.js` (`deedLine`, `deedKindLabel`) turns a deed into one line in a neutral, grievance or praise voice. The variant is picked by `hash32` over the deed id. `src/data/contactDeedMemory.js` (`contactDeedMemory`, `castLastCall`) gives contacts counter-based memory lines. The only writer of those counters is `src/systems/stationContacts.js`.

**Story reward buyers.** `src/data/storyRewardBuyers.js` (`STORY_REWARD_BUYERS`, `storyBuyerOffersAt`, `storyBuyerRow`) is pure data. It names who buys a unique wreck's story item, at which berth type, for how many credits, and which rep moves. The bar shows the buyer under the contact prefix `STORY_BUYER_CONTACT_PREFIX`. The sim owner `src/systems/uniqueWrecks.js` settles the sale and writes `player.uniqueWrecks.storyRewards[rewardId].disposition`.

**Codex and chronicle.** `src/data/codexPages.js` (`CODEX_PAGES`, `codexPageGate`, `codexFigureUnlockBeat`) gates pages by beat. `src/systems/chronicler.js` (`createChronicler`) digests the world and cites story facts. Its pure read model `src/chronicler/digestReadModel.js` (`CHRONICLER_DIGEST_WEEK_S`, `chroniclerDigestWeek`, `selectWeeklyDigest`, `priority`) owns the weekly digest ranking that `src/ui/dockArrival.js` reads without importing the writer. `src/story/beatStandard.js` and `factionRegisters.js` read `docs/worldbuilding`, and tools use them. They stay out of the sim loop.

**Weight evidence.** `src/systems/masslineTelemetry.js` (`_stepMassWeighing`) turns a loaded, moving tow against a manifest declaration into a weight slip. The weight-slip conversation at the bar (`src/ui/station/massSlipConversation.js`) is the player-facing side.

**Saving.** `state.story` saves whole. Its keys: `beatIndex`, `branch`, `flags`, `chainProgress` (missions), the narrative keys above (story.js), `campaign47a`, `facts`, `record`, `writtenFinale`, `postEnding`. Saves must keep loading, so any new key needs a default in `story._ensureState` and a migration in `migrateCampaign47aState` if it lives in the sidecar.

## 3. Rules and numbers in force

- Comms lines and contact blurbs: 12 words at most (`MAX_COMMS_WORDS`, `MAX_CONTACT_BLURB_WORDS` in `embodiedDialogue.js`).
- Campaign schema version `CAMPAIGN_SCHEMA_VERSION` = 2 (sidecar key `campaign47a`, path `story.campaign47a`).
- Failure: `FAIL_RECOVERY_COOLDOWN_S` = 12, `MAX_FAILURES_PER_BEAT` = 8.
- Endgame gate: `ENDGAME_NET_WORTH_CR` = 100000, `ENDGAME_REP_MIN` = 50.
- Branch chains (`BRANCH_CHAIN`): traders three `bulk_trade`, patrol two `patrol_clear`, free two `smuggling_run`. Opposing faction: patrol faces free, free faces Concord (`faction_scn`), traders face `faction_dmc`.
- Beat pay is the live `STORY_BEATS` table (credits): B0 450 (plus home-faction rep 5 and the `mod_mining_laser_s` unlock), B1 600, B2 800, B3 1000, B4 1200 (rep +15 chosen faction, -10 opposing), B5 2500, B6 3000, B7 5000. The sidecar `rewardDoc` rows are descriptors and differ (B0 400, B7 0); missions pays.
- Story ambient comms: one every 45 to 90 s (`AMBIENT_MIN_S`, `AMBIENT_MAX_S`), 120 to 240 s in phase 3. A pilot who read every popup gets cadence times `AMBIENT_RESPECT_MULT` = 1.25. A fight on the player quiets the story channel for `STORY_CALM_GAP_S` = 8 s (`narrativeCalmUntilS`), and ambient lines are skipped until it ends. Character interrupts poll every `CHARACTER_INTERRUPT_POLL_S` = 5.
- Story facts cap: 64 rows (`FACT_CAP`). A repeat id returns the old row and does not move `atS`. At the cap the oldest row drops.
- Deed record: `DEED_CAP` = 64, `DEED_HALF_LIFE_S` = 1800 sim seconds (weight halves). Near-miss dodge counts only at closing speed 120 or more, once per 45 s (`NEAR_MISS_DODGE_MIN_SPEED`, `NEAR_MISS_DODGE_WINDOW_S`).
- Weight slip: 0.5 s of qualifying motion (`MASS_WEIGH_DWELL_S`, 30 ticks), target speed at least 2 wu/s.
- Weekly chronicle digest (`src/chronicler/digestReadModel.js`): `CHRONICLER_DIGEST_WEEK_S` = 4200 (seven sim days at 600 s). The dock screen reads the selection from this pure read model, never from `src/systems/chronicler.js`.
- Bay 7 proximity: `HELIOS_BAY7_PROXIMITY_WU` = 320.
- Ending ids are `ENDING_IDS` = A to E. `TOW_CLASS_MIN` is `'medium'`.
- No `Math.random` and no wall clock in story code. Receipt ids come from `hash32` and the caller's `simTime`.

## 4. Decided, not yet built

- The Kestrel Yard "ticket" arc: a HUD line `Ticket owed: {n} cr` that rolls to zero and crossfades to `Ticket closed`, a stamped PAID decal, and the crusher lights going amber (CX-142). No code carries the HUD ticket line (the shipbreaking yard has its own one-off `Ticket closed.` yard line, a different thing). Jobs-v2 has no job for it.
- The raid warning two in-game hours before a yard raid, with Mara and Kiln radio lines and a `Defend {yard}` objective countdown (CX-142).
- Wingman command replies ("On your six.", "Going in.", "Latching.", "Holding.", "Heading in.", "Taking hits. Backing off.") (CX-142). Not present in `src`.
- The sixteen-mission Acts I to V table (Shift Start through The Ledger) with exact radio lines and the rule that failure mutates the situation instead of failing the campaign (CX-125). The live campaign is the eight 47-A books. Only the failure-mutation idea exists, as the scar in `storySpine.js`.
- Staging each book as a physical beat, not a popup: the weighted sample tow and the Skim in B0, Kessler's scale flipping the board, Elroy resolving to CIVILIAN on scan, a final physical act per ending door, and faces at windows for the cast (`design/game/16_THE_STORY_SHOWN.md`). Rule: if a popup can deliver it, it is not staged. No fh2-jobs job names this.
- Dropped as contradicting the live catalog: CX-142's Burn, Keep and Return endings with Ash, Ledger and Audit hull trims. The shipped endings are A to E in `ENDING_DEFS`. The trims and raid multipliers are not carried.

## 5. Traps

- `campaign47a/index.js` header says "not registered". That is right: the sidecar is a library. The live owners are `missions.js` (cursor, pay) and `story.js` (delivery, endings).
- `recordBeatStep` must not advance the spine or pay. Pay goes through missions only.
- Story fact ids are deduplicated by id. Reusing an id for new text silently keeps the old row (the only replace is the declined-career case in `recordCareerDecision`).
- `buildMissionBoardContract` applies a miss to an offer only when the caller passes `options.state`. Without it the offer is never scarred.
- A headline verb is not a solution. `storySpine.js` records a method only when it is one of the beat's two solutions.
- `story.js` listens to `story:beatAdvanced`. The registry runs story after missions so the listener is ready the same tick. Moving it earlier loses the beat's devices.
- `beatStandard.js` and `factionRegisters.js` read the worldbuilding docs. Do not import them from the sim loop.
- Deed and fact caps (64 each) drop the oldest row. Anything that needs a permanent record must use its own saved key, not these lists.
- A passing `check:sim` golden is the guard for story timing. If a story change moves it on purpose, say so and name the moved replay; the lead re-records.

## 6. Where to change X

- A beat's objective, pay or unlock: `STORY_BEATS` in `src/data/missionsData.js`, and the matching `CAMPAIGN_BEATS` row in `campaignData.js`.
- A comms line or contact blurb: `BEAT_COMMS` or `CONTACT_CARDS` in `embodiedDialogue.js` (12-word limit) or `src/data/narrative.js` for popups, graffiti and ambient lines.
- A book's contracts and two solutions: `embodiedMissions.js`. Scar and re-offer text: `SCAR` and `OPEN_BRIEF` in `campaign47a/storySpine.js`.
- An ending's text, gates or consequences: `src/story/endings/endingDefs.js`, `eligibility.js`, `finaleContent.js`.
- A new deed kind: `DEED_KINDS` in `deedRecord.js` plus its lines in `deedPhrases.js`. Add the listener in `deedRecord.init`.
- A new story-item buyer: `STORY_REWARD_BUYERS` in `storyRewardBuyers.js`. Settlement stays in `uniqueWrecks.js`.
- A Codex page unlock: `CODEX_PAGES` and `codexPageGate` in `src/data/codexPages.js`.
