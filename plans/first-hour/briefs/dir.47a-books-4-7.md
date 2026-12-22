# Contract 47-A, Books 4 to 7 and the ending, as play

> **22 December 2026.** **Held.** [The moon's way home](../../../design/overhaul/world/blocks/story.md) is a different second half, and the owner has not said yes or no to it. The rows for Books 4 to 7 sit at 100 and nobody starts them. The tow, the shaft and the resting places are kept, changed to fit the moon.

Director brief DIRECT-47A-BACK-HALF, 2026-12-21. Builder jobs: `.devshots/fleet/lead-1220/specs/DIRECT-47A-BACK-HALF.spec.mjs` (group `47a-back-half`, sixteen jobs, priorities 62 to 79, all after version 1). The scene props reuse shipped part files (hazmat pod, container rack, salvage clamp, section cradle, dead hulk, measure plate, the 47-A spindle), so no new model is needed.

**What the player gets.** From hour 2 to hour 40 the story is one escalating discovery about the old technology: *you are a piece* (Book 4), *they read your weight to find the rest* (Book 5), *they bill you for it* (Book 6), *and the rest is in one place* (Book 7). Each Book ends on something the pilot moves, and how it ends decides who calls next. The Administrator never speaks. The pilot feels each move in the berths, the patrols and the prices. The game ends with a tow. The pilot lifts **Stowage 44**, the warehouse of every recovered piece, out of a shaft under Ash Cache and drags it past the tenders sent to keep it filed. Where the pilot lets it rest is the ending: five places for five canon endings. One of them is a freight plate that reads the whole pile at *twelve point four*, the first ticket's weight. *The mass is always the same. Only the manifest changes.*

**Files.** This brief, plus sixteen jobs in the spec. The skeleton stays the live one: `EMBODIED_MISSIONS` beats 4 to 7 (`src/story/campaign47a/embodiedMissions.js` ~:330-438), the five `ENDING_DEFS` (`src/story/endings/endingDefs.js`) and the one filing owner, `story._resolveEndgameDisposition` (`src/systems/story.js` ~:1089). Step ids, ending ids, saved flags and receipts do not change. New saved facts are plain `story.flags` keys. Each is named once below and read by the save as the flags bag already is.

**What to check in play (the lead, once, after the batch lands).** Use a late save at Book 4. Finish the patrol door, undock from Helios and tow the stamped cut past the clearing line: it follows you. At Book 5, undock from Tethys, rope Callum's chip out of the chute stream and dock with it. At Book 6, let go of the settlement pod into the courier: "Returned to sender. Filed anyway." At Book 7, cut the four shackles, haul the stowage up the shaft and break two tender lines. Set the pile on the Ash Cache plate and read 12.4.

## Rules every scene keeps

- The test sentence: "you [verb] the [thing] to [place] while [pressure]".
- Radio: three lines at most per moment, sentence case, 12 words or fewer. Clerks: under 10 words, one concrete object, no instruction. The Administrator (Vale, V. Director, Vale Holdings LLC) never appears on the radio in person. Only filings, clerks and couriers speak for the office.
- No unit, code or reference number in a fight. A tag on a body may carry a stamp ("REL 4471"), because the stamp is the paperwork people argue over.
- A reward is a part, a person or a place. Money only where canon fixes a figure.
- Glossary: Rope, let go, relic, the lane, credits, the yard, Wanted.

## The ladder (one reveal per Book, tied to DIRECT-RELIC-CANON)

| Book | Hours | Opens at | Relic it turns on | What the pilot now knows |
|---|---|---|---|---|
| 4 Three doors | 2 to 6 | Helios clearing desk (`station_helios`, live) | The Counterweight (Dione, TARE: `VHL-4471-T. CORE MASS: NOT OF THIS LANE.`) | My Rope core is a piece, and the crate they paid me in is one too |
| 5 Proving ground | 6 to 12 | Tethys exchange floor (`station_tethys`, live), Callum's booth | The Seal (Gate 3 crown, Hale: "Your slips run heavy.") | They find pieces by weighing pilots. Drawer 44 is empty: the slip says Ashfall |
| 6 Empire seed | 12 to 24 | Belt Outpost (`station_beltout`, live), the plot | The Handshake (Veil Revoked Transit: `SHUTTLE ABSENT. LOOM IDLE.`). The Equation is on the road | Gates are looms. The office takes the scale's six percent off my yard |
| 7 The Deep Reach | 24 to 40 | Ash Cache (`station_ashcache`, live), past the Iron Maw | The Eye (Pallas, Ravel: "The hull is coming back for the rest."). The Crook opens the Book (KAEL: "They paid me to keep the berth.") | Stowage 44 is under Ash Cache, and something enormous is following it |

## Book 4 · Three doors (hours 2 to 6). Caller: V. Director (gunned) or Callum (thrown)

| Part | The call |
|---|---|
| Overhead set piece | The door's live operation: Spine Break (traders, the moving train), The Weighing (patrol, the too-perfect pack at the weir) or Barn Raising (free, six modules into the frame). Each is many bodies on different clocks, which the overhead view reads best. Kept as built. |
| Chase set piece | TARE's scale pit at Dione (CONTENT-RELIC-SITE-COUNTERWEIGHT): fly down under the deck and watch the counterweight rise out of the dark. |
| The new beat | **The stamped cut.** When the door's operation completes, the door pays in kind. On the pilot's next undock from Helios (the Book 4 board's station), a 300-mass crate tagged `REL 4471 · Do not weigh` sits 90 wu off the stern. It drifts toward the ship at 3 wu/s from 60 to 200 wu away, because pieces pull on pieces, so it follows the ship like a dog. |
| Where lawful and outlaw part | **File it:** set it at rest in the clearing ring, 260 wu around the Helios station. The desk pays 900 cr: "Filed. Crate's lighter on paper." **Keep it:** tow it on the Rope past the clearing line, 1,800 wu from the station. It stays where you let go: the first heavy thing the pilot owns, for an anchor, a ram or a pivot. Its tag turns to `REL 4471 · Core mass: not of this lane`, the line TARE will speak at Dione. |
| Where they meet again | TARE's plate at Dione (the barge, CONTENT-RELIC-SITE-COUNTERWEIGHT). Both pilots hear the crate's line again in TARE's voice. Towed bodies do not cross gates, so the crate never has to. |
| The yard | The first raid (*Knock Knock*, DIRECT-YARD-LADDER) is the first thing in the game that comes to the pilot's own ground. Book 4 is when it starts. No new job. |
| The Administrator's move | **Berths.** From Book 4, every lawful berth charges 40 cr handling on dock. Clerk: "Handling, forty. REF 44-C is a drawer." At most once per station every 20 minutes of play, never in Swarm; a pilot short of 40 cr docks free. |
| Decision it ends on | Filed or kept. Saved as `story.flags.b4_cut = 'filed' \| 'kept'`. |

Clearing desk lines (sender `CLEARING DESK`): on the first Book 4 dock at Helios, "Three boards. One stamp. Same ink." When the free door is accepted: "Humanitarian relief. Ha. Stamped." The stamped cut is announced by the door's own voice: traders `MERIDIAN DESK`, patrol `HALE`, free `MIRA`, each saying "Your cut. It's stamped. Don't weigh it."

## Book 5 · Proving ground (hours 6 to 12). Caller by Book 4

| In Book 5, once the crate is settled | Speaker | Line |
|---|---|---|
| filed | HALE | Your crate filed clean. Your ship never does. |
| kept | MIRA | A stamped crate walked out of Helios. Callum heard. |
| neither (and old saves) | (none) | The live Book 5 opener stands. |

| Part | The call |
|---|---|
| Overhead set piece | **Callum's chute.** On the first undock from Tethys in Book 5, CALLUM: "That's not a conversation for the floor." Then: "Chute's open. Take it or don't." The station's trash chute spits seven bodies 120 wu off its apron: six refuse pods (mass 12) and one chip canister (mass 2, tag `Evidence transfer chip`), all drifting out at 9 wu/s toward a lane sweeper parked 520 wu out. The sweeper is a passive compactor drone. Anything that touches it is removed with a crush burst. Seven slow bodies against one mouth is the overhead view's job. |
| Chase set piece | The Seal at the Gate 3 crown (CONTENT-RELIC-SITE-SEAL): pin a body under the Auditor's die above the weir. |
| Decision it ends on | **Take the chip:** bring it within 260 wu of Tethys on the Rope. CALLUM: "That's the same thing, Wren." `story.flags.b5_chip = 'taken'`, and the Log gains "Callum's chip: evidence transfer, Drawer 44." **Refuse the payoff:** shoot the chip (hull 5). CALLUM: "Expensive way to say no." `b5_chip = 'refused'`. If the sweeper crushes it, LANE SWEEPER says "Compacted: one chute load." and the flag is `'lost'`. |
| Where lawful and outlaw part | The live branch chain (ledger runs, captains, sealed routes). |
| Where they meet again | **Drawer 44 in the Ledger Core** (Helios, DIRECT-DEEP-PLACES). The outlaw drops the counterweight (Runner job 6); the lawful pilot drops it the same way, because the shackle is the only key. Both find the drawer empty except one slip: `TRANSFERRED · LONG-TERM STOWAGE · ASH CACHE · 44`. See "Changes to existing rows". |
| The yard | The one place the weigh-cutter will not follow (below). |
| The Administrator's move | **Patrols.** From Book 5, on entering any sector with security 0.5 or more, a Concord weigh-cutter falls in 180 wu off the pilot's port beam and paces the ship. It never fires and cannot be hailed. It peels off when the pilot docks, leaves the sector, or comes within 800 wu of a body the pilot owns (`data.claimOwned`). Hail on arrival (sender `WEIGH-CUTTER`): "Pacing for plate. Heavy again." On peeling off: "Plate closed. Heavy. Logged." Killing it is assault, and the law answers as it always does. |

## Book 6 · Empire seed (hours 12 to 24). Caller: Vale's office, unchanged

| Part | The call |
|---|---|
| Overhead set piece | The yard raid *The Collection* (DIRECT-YARD-LADDER), which is the common raid by hour 20. It is the office collecting in person. |
| Chase set piece | The Handshake clamp under the Revoked Transit gate (CONTENT-RELIC-SITE-HANDSHAKE). |
| The new beat | **The settlement pod.** On the first flight tick after the Empire Seed asset is deployed (`story.flags.empire_seed_complete`), a Concord courier pulls up 260 wu ahead and drops a 20-mass pod, tag `47-A · Settlement · Payment pending`. COURIER: "Settlement for 47-A. Taking it is signing." The courier then holds station 140 wu behind the pod for 120 s. |
| Decision it ends on | **Keep:** bring the pod on the Rope within 260 wu of any station, which grants 450 cr (the first job's pay; canon: "the payment amount is correct"). COURIER: "Signed. Roster updated." `story.flags.b6_settlement = 'kept'`. **Return to sender:** let go of the pod so it strikes the courier at any speed. The pod is removed. COURIER: "Returned to sender. Filed anyway." The flag is `'returned'`. **Ignore it:** the courier leaves at 120 s and the flag is `'unsigned'`. Either way the registry line follows ("Tessera. Active. Operator unknown."). The system files you whether or not you sign. |
| Where lawful and outlaw part | At the pod. |
| Where they meet again | Both are filed as operator unknown, and both reach the Handshake gate. |
| The yard | It is the money the office taxes (below), and the net worth that opens Book 7's ending gate (100,000 cr counted with holdings, ruling 2026-11-27). |
| The Administrator's move | **Prices.** From Book 6, every passive yard credit clears through Vale Holdings at six percent, the same six percent the scale skims (`plateFactor 0.94`). The first time (sender `VALE HOLDINGS LLC`): "Cleared, six percent. Same as the scale." After that the cut moves silently (one `automation:cleared` event per clearing, no radio): passive credits land many times an hour, and a line each would bury the Log. |

## Book 7 · The Deep Reach and the Long Tow (hours 24 to 40). Caller by Book 6

| First entry to Ashfall in Book 7 | Speaker | Line |
|---|---|---|
| kept | ASHFALL REACH | Long-form transmission. Eleven years. Your name's in it. |
| returned, unsigned, old saves | (none) | The live Ashfall signal stands ("Long-form transmission. Eleven years. Receiving?" after CONTENT-BACK-HALF-RADIO). |

The live order stays the same: Ashfall's signal, the Iron Maw gate, the branch's Deep Reach climax (blockade, siege or evidence tow, as built), then the desk. The three kept seeds are the climaxes: swing the dead frigate through the patrol, put the tower's own counterweight through its throat, tow the evidence core under the moving scan. The fourth, the middle of a moving train, is Book 4's Spine Break. After the desk comes the new last act.

| Part | The call |
|---|---|
| The Administrator's move | **Berths.** From the end of the Deep Reach climax until an ending is filed (or the pilot chooses to keep playing), every Concord (`faction_scn`) berth refuses the pilot: "Operator unknown. Berth refused." Free, Quiet, Meridian and Vael berths stay open. |
| Chase set piece | **The shaft.** Stowage 44 is a deep place under the vault marker (`poi_vault`, Ashfall local (-1480, 320)): a square shaft 180 wu across and 300 deep. At its floor (y -300) the pile sits in a cradle held by four shackles. Each shackle is a 60-hull body that guns or the Rope can break. When the last one goes, the pile is free. Rope it and haul it up the shaft. It is 300 mass against a hull of 11 to 200, so the climb is slow, heavy and visible: the reason for the third-person view. |
| Overhead set piece | **The Long Tow.** The pile reaches the lane and three tenders come for it: two Concord audit tenders from the gate side and the Book 0 black ship from the dark. Its tag now reads `REF 44-C · Recovery`. Each tender closes to 180 wu, ropes the pile and pulls it toward the Auditor's cradle. The pilot breaks a tender's line by cutting the tender to half hull, by swinging the pile so the tender's line stretches past 420 wu, or by any power that moves the tender away. A parted tender backs off for 30 s and comes again, three latches each at most. They never fire: they want it warehoused, not wrecked. Every relic has a use here without a prompt: the Counterweight lets Telekinesis lift the pile itself, the Seal and the Coupler hold a tender, the Eye's strung Rope bounces one, the Crook rides one, the Equation's Catapult sends a tender back along its own line. A pilot with no relics still wins with a heavy hull's haul and guns. |
| Where lawful and outlaw part | At the Deep Reach climax, by branch, and again at the five resting places below. |
| Where they meet again | At the desk. Every branch reads the file dated six weeks before Cold Start (live `DESK_LINE`). |
| The yard | It pays for the gate: net worth with holdings. No new job. |
| Decision it ends on | Where the pile rests. That is the ending. |

**The five resting places** (Ashfall local coordinates; a "rest" means the pile is inside the ring with speed 4 wu/s or less for 2 s). Each one fires the existing confirm through `ui:endgameChoose`, once per entry into the ring.

| Ending | Place | Ring | Clerk or radio line on arrival | Confirm prompt |
|---|---|---|---|---|
| A The clean uniform | The **Auditor's cradle**, a Concord custody frame the tenders pull toward | (-1800, -3400), r 90 | AUDITOR'S CRADLE: "Cradle's open. Sign on contact." | Sign for the stowage? |
| B The same silence | The **hulk with no name**, the Quiet's dark tanker in the far debris | (2600, 1900), r 90 | sender `—`: "No name on this hull. None on yours." | Leave it with no name? |
| C The only honest option | Anywhere. Charge an unfiled jump with the pile on the Rope; the roped pile counts as the full load | (anywhere in Ashfall) | (live Choice C prompt) | Jump without destination? |
| D The ledger continues | **Beside the desk**, Ash Cache's apron (ledger held, as live) | (-820, 700), r 70 | THE KURTZ FIGURE: "Put it by the desk. I'll count it." | Keep the ledger and stay? |
| E The next run | **The Ash Cache freight plate** | (-560, 760), r 60 | ASH CACHE SCALE: "Plate twelve point four. Stamp twelve point four." Then the courier, as live: "Contract settled. New one's open." | Accept the next run? |

C, played: the jump lands at Helios as it does today. Ninety wu astern of the ship sits the 47-A sample can from the first job, tag `47-A sample · TUG`. KESSLER: "It'll weigh twelve-four. Bring it anyway." The HUD prints the live `CARGO: STABLE.`. The loop is a tow the pilot starts again by pressing F.

**The wonder saved for last.** When the pile first reaches the lane, a hull 2,400 wu long passes under Ashfall, 1,400 wu below the lane. It is the dark keel of the ship that took the moon. Along its spine are sixteen lamps, matching the loom's sixteen teeth. One lamp lights for every 20 s the pile spends on the pilot's Rope. When all sixteen are lit the hull turns its bow toward the pile and holds. It is never reachable and never fights. Players who look down see it. KAEL was right: "They never look down."

Stowage lines: shaft signpost at 1,500 wu (sender `ASH CACHE`) "Forty-four's below us. Nobody signs for it." First shackle broken (THE KURTZ FIGURE) "Four shackles. I counted them going on." Pile on the lane (THE KURTZ FIGURE) "Eleven years I watched it go down." Tenders arrive (AUDIT TENDER) "Stowage is filed. Let go of it." A tender's line parts (AUDIT TENDER) "Rope parted. Refiling." Three lines a moment at most; the black ship never speaks.

## Tradeoffs (one per call)

- **The ending is where the pile rests, not a menu.** The five canon endings keep their words, filings and world-after. Only the trigger changes. The cost: the A and B board rows are retired (STRUCT-ENDINGS-BY-TOW), so a pilot cannot file an ending from a station screen any more. That is the point.
- **Pile mass 300, not "the heaviest thing in the game".** At 300 it matches the relic barge, a light hull swings around it, the Atlas hauls it, and Telekinesis needs the Counterweight to lift it. A 1,200-mass pile would make every hull but one orbit helplessly and would turn the finale into the hull check it should not be.
- **Three tenders, never more.** Density against frame rate on the laptop: three passive AI ships, one pile and four shackles. Spectacle comes from the strain on four Ropes at once, not from a crowd.
- **The tenders never shoot.** A gunfight here would be one more fight. A tug-of-war against the office is the rhyme with Book 0's black ship, which a pilot will recognise.
- **The plate lies on purpose.** The pile is 300. The plate reads 12.4 because the office files what it decided long ago. This is the one number the ending shows, and it is the first ticket's.
- **The Vethari hull is a sight, not a boss.** Canon refuses closure, and DIRECT-RELIC-CANON rules out a quest to stop the ship. A view from below keeps the wonder and saves the meeting for another game.
- **The Administrator moves on berths, patrols, prices, berths.** Each is a small, felt cost the pilot can name. Handling is 40 cr, not a percentage, so a beginner reads it. The weigh-cutter is one passive ship, which costs one AI slot.
- **Callum's chip is a catch in a stream, not a conversation.** The canon reunion is two men not answering a question. Here the pilot answers with the Rope or the guns, and the canon lines stay word for word.
- **Book decisions change callers and lines, not branches.** The live branch structure (three doors, three chains, three climaxes) already multiplies content. New decisions do not add another branch. They change who speaks, plus one flag the final act reads.

## Disagreements (one line each, built on the call anyway)

- Canon E is "decline all four, then the courier". Here the plate also opens E, because the pilot then chooses it with a verb. The live courier path stays.
- Canon puts the clearing station in Io. Live puts the Book 4 board at Helios. Kept live.
- Canon puts Callum at Meridian Exchange, Ceres. Live Book 5 opens at Tethys. Callum's booth sits on the Tethys exchange floor.
- The packet seed says "every power they have collected". The finale must also be winnable with none, so no relic is required anywhere in it.
- Canon C requires a full cargo load. Here the roped pile counts as the load, because the pile is the load.

## Seeds from the old rows sweep

Kept: doors-spine (live Spine Break), deep-blockade, deep-siege and deep-evidence (the live Book 7 climaxes, unchanged), deep-return (live `reckoningCallbacks`), deep-desk (live `DESK_LINE`), and after-passage, whose "scale readout at the end" became the Ash Cache plate. Dropped as text-only or menu work: doors-price, doors-signature, doors-weir (the live Weighing covers it), doors-frame (live Barn Raising), doors-proof, doors-splice, deep-seed, deep-wake, deep-reckoning, after-uniform, after-silence, after-shift, after-loop.

## Changes to existing rows

**CONTENT-LEDGER-CORE-JOB.** Drawer 44's crate (the row's `REF 44-C` crate) also carries a slip. When the pilot takes it, add a log line (kind `story`) "Drawer forty-four. Empty. Slip says Ashfall." (sender `LEDGER CORE`), and set `story.flags.drawer44_slip = true`. The slip's text in the Log is `TRANSFERRED · LONG-TERM STOWAGE · ASH CACHE · 44`. If `story.flags.b5_chip === 'taken'`, add a second line: "Callum's chip matches the slip."

**CONTENT-47A-WHO-CALLS.** No change. CONTENT-B5-B7-CALLERS reuses its branch-selection function for Books 5 and 7.

**DIRECT-YARD-LADDER rows (The Collection raid).** Its arrival line becomes "Collection. Vale Holdings sends regards." (sender `COLLECTION TENDER`), so the raid reads as the office.

## For the lead (beat sheets)

Do not change step ids. In `docs/worldbuilding/sheets/chapters/B4.md` to `B7.md`, add a "played as" line copied from each Book's table above. In `docs/worldbuilding/story/ENDGAME-B7-REDESIGN.md`, add under the five choices: "Played as: where the pilot lets Stowage 44 rest (dir.47a-books-4-7.md)."

Also: STRUCT-SPLIT-MISSIONS may move the src/systems/missions.js anchors CONTENT-B4-STAMPED-CUT cites (two lines; the rows find them by their code, not their numbers). Whether a `flags.persistent` body survives a sector change is not proven in this repo, so the kept crate and the pile rows each respawn their body from saved scene state when it is missing.

Cold read, 21 Dec: the missions save is a whitelist, so every scene keeps its working state under one key, `state.missions.backHalf.<scene>`, which CONTENT-B4-STAMPED-CUT adds to the missions save and load (absent stays absent, so replays do not move). Scenes that need a dock or a kill subscribe lazily and register the unsubscribe with the missions owner. The four Stowage 44 shackles are mass 30, the Ledger Core shackle's mass, so the Rope can drag one off its seat (at 400 only guns could break them). The two Clearing Desk lines ride SIM-ADMIN-HANDLING-CLEARING. The live Choice C prompt and the `ashfall_arrival` comm in story.js lose their capitals in CONTENT-BACK-HALF-RADIO with the rest.

## Job list

| Id | Board | Priority | What the player gets |
|---|---|---|---|
| SIM-ADMIN-HANDLING-CLEARING | engine | 62 | Book 4 berths charge handling; Book 6 yard credits clear six percent to Vale Holdings |
| SIM-ADMIN-CLOSURE | engine | 63 | Book 7: Concord berths refuse an unknown operator |
| PLAY-WEIGH-CUTTER | engine | 64 | Book 5: a weigh-cutter paces the pilot in lawful sectors |
| CONTENT-B4-STAMPED-CUT | design | 66 | The door pays in a stamped crate that follows the ship: file it or put it on TARE's plate |
| CONTENT-B5-CALLUM-CHUTE | design | 67 | Callum's chip is roped out of a stream of refuse, or shot |
| CONTENT-B6-SETTLEMENT-POD | design | 68 | Vale's settlement arrives as a pod: keep it or return it to sender |
| CONTENT-B5-B7-CALLERS | design | 69 | Each Book's decision picks the next Book's first line |
| CONTENT-BACK-HALF-RADIO | ember | 70 | Books 4 to 7 radio and the five confirm prompts lose their capitals and codes |
| CONTENT-STOWAGE-SHAFT | design | 72 | The shaft under Ash Cache, its four shackles and the pile at the floor |
| PLAY-LONG-TOW-TENDERS | engine | 73 | Three tenders rope the pile and pull it toward the cradle |
| CONTENT-LONG-TOW-RESTING-PLACES | design | 74 | Where the pile rests files the ending; the plate reads twelve point four |
| STRUCT-ENDINGS-BY-TOW | engine | 75 | A and B are no longer board rows; the tow is the only way to file them |
| STRUCT-ENDGAME-BOARD-BUILDER-DELETE | ember | 76 | Nothing visible: the old board-row builder is deleted |
| CONTENT-LOOP-TUG | design | 77 | Choice C lands at Helios with the 47-A rock astern, tagged TUG |
| FX-VETHARI-KEEL | art | 78 | The Vethari keel passes beneath Ashfall; its sixteen lamps light as the pile is towed |
| FX-LONG-TOW-SOUND | sound | 79 | Tender lines clamp and snap, shackles crack, the plate stamps |
