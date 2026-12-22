# Contract 47-A, Books 0 to 3, as scenes a pilot plays

> **22 December 2026.** The [world pages](../../../design/overhaul/world/README.md) win over this sheet wherever they describe the same place. Books 0 to 3 stand. The strange crate at the first dock shows itself by pulling sparks off your pointer, and nobody names its weight ([the city](../../../design/overhaul/world/blocks/helios.md)).

Director brief DIRECT-47A-SCENES, 2026-12-20. Builder jobs: `.devshots/fleet/lead-1220/specs/DIRECT-47A-SCENES.spec.mjs`.

**What the player gets.** The first two hours of Adventure are thirteen scenes the pilot flies, one for each live step of Books 0 to 3. Each scene has a verb, a load and some pressure. Each reveal is something on a body or a wall the pilot sees, never a line that explains. Each Book ends on something the pilot did with the Rope or the guns, and that decides who calls next. The crate on Scale 4 reads heavier with the pilot's own ship beside it. That is the first time the game hints that the pilot's ship is part of the story.

**Files.** This brief, plus five jobs in the spec. Each job names its files. The skeleton is the live step list in `src/story/campaign47a/embodiedMissions.js` (`EMBODIED_MISSIONS`, ~:119). The packet names `src/data/embodiedMissions.js`, which does not exist. Step ids, story tags, completion methods and signals stay exactly as they are, because they are saved and validators pin them. What happens inside each step is what changes.

**What to check in play (the lead, once, after the batch lands).** Start a new Adventure:
- Lose the black-ship tug on purpose by letting go of the Rope. Mira, not Kessler, should call you into Book 1.
- Dock the alloy crate at walking pace, then fly into the Scale 4 ring. The Scale 4 lamp pulses slow red and Kessler says the scale's fine. Stop beside the crate: the lamp double-flashes red and Kessler notices your ship on his plate.
- Burn all three furnace pods. Kessler, not Rook, opens Book 2.
- Reel Elroy in. Wex calls, the airlock wall reads THIRD TAG MEANS SOMEBODY READ THE FINE PRINT., and the medicine line never appears.

## Scene rules (every card below obeys them)

- Each card passes this test sentence: "you [verb] the [thing] to [place] while [pressure]".
- No unit, code or reference number reaches a beginner in speech, briefs or aim tags. The Scale 4 tally board and the weighed pod's tag keep bare readings with no unit ("plate 37.6 · stamp 40.0"): that board is the paperwork people argue over. Everything else with a figure lives on the slip, the receipt or the Log.
- Radio: at most three lines per moment, sentence case, at most 12 words a line (`MAX_COMMS_WORDS`, embodiedDialogue.js). Clerks speak in under 10 words, name one concrete object and give no instruction. Kiln speaks in 8 words or fewer.
- Glossary: Rope (never Line or Massline), Wanted, relic, the lane, credits. F attaches the Rope, and F again lets go with a small launch. Briefs say "let go", never "sling" or "throw".
- A reward is a part or a person (CONTENT-STORY-PAYS hands the parts over).

## The four numbers, reconciled once

| Figure | Where the pilot meets it | Shown as |
|---|---|---|
| The ticket: twelve-four | Kessler at the first dock ("It'll weigh twelve-four. Bring it anyway.", PLAY-KESSLER-WEIGHS-IT) and on the sample's stencil | spoken once as a name for the load, never with a unit |
| The live sample: 1.8 times the ticket | Book 0, on the Rope | the aim tag reads TUG, and the Rope pulls the ship off line |
| The skim: ordinary freight reads 6% light (`plateFactor 0.94`, src/data/kessler.js) | Scale 4, any pod | the lamp stays steady amber; Kessler says "Tolerance." |
| The piece: 47-A cargo reads over its stamp, and further over with the pilot's ship alongside | Scale 4, the Book 1 crate | the lamp is a slow red pulse, then a red double flash when the pilot stops beside the crate |

The seed asks for "3.1 kg heavy". Kilograms never reach the glass. The excess is the 3.1 of the Tessera's composite (dir.relic-sites.md), carried as plate excess 0.31 for the desk read and 0.62 alongside (job PLAY-SCALE-4-READS-HEAVY). Ordinary freight keeps the 0.94 skim. Only cargo that carries a piece reads heavy, so the two lies never contradict each other: the scale cheats light, and the old technology pushes it heavy.

## Book 0: Cold start (Helios). Caller: Kessler

| Step | Test sentence | Place | Radio | Pressure | What goes wrong | Reveal (shown) | Reward | Sets up |
|---|---|---|---|---|---|---|---|---|
| `mine` | You cut the 47-A sample off its marker rock at Helios while the rock tumbles under your laser. | Helios starter field (`f_helios_starter`) | Kessler | the rock spins as it is cut, and the sample is bolted to its face | no fail state: the first verb only costs time (PLAY-ONE-OPENER owns it) | the sample's aim tag reads TUG, and the Rope pulls harder than a crate that size should | person: Kessler, who names the load | the tow |
| `skim` | You Rope the sample home to Helios while a black ship Ropes it from the other side. | the Helios lane | none; the black ship is silent | a pursuer pulling on the same load (`contract_47a_tug_outcome`) | the black ship wins the pull, or the pilot lets go | the black ship's aim tag reads UNIDENTIFIED SHIP: no name, no registry (missionStoryOps.js ~:2093). It wins if it out-pulls the pilot for 20 seconds (`_stepBlackLineTug`, missionObjectiveOps.js ~:129) | held: full pay; lost: 60% and a recovery job at Ceres | **Book end** (below) |
| `dock` | You bring the sample into Bay 7 at Helios while its weight swings your ship off the approach. | Helios Bay 7 | Wex | the load swings the hull on the final approach | none beyond the swing; the bay always takes the sample | Wex has already filed the bay: "Tessera. Bay 7. Filed before you got here." | part: the mining laser (CONTENT-STORY-PAYS, B0 unlock) | Book 1 |

**Book 0 ends** on the tug. If the pilot holds the sample, Kessler calls into Book 1. If the sample is lost, or the pilot lets go, Kessler goes quiet and Mira calls instead. Saved state: the existing `contract_47a_tug_outcome`.

## Book 1: Honest work (Tethys, Ceres). Caller: Kessler, or Mira

| Step | Test sentence | Place | Radio | Pressure | What goes wrong | Reveal (shown) | Reward | Sets up |
|---|---|---|---|---|---|---|---|---|
| `alloy_run` | You carry the sealed crate to Tethys while the seal cracks above walking pace. | Helios to the Tethys dock | Kessler or Mira | a fragile load (`ALLOY_SEAL`) | dock hot and the seal cracks (450 instead of 600) | the crate the pilot loaded as sealed alloys sits on Scale 4 tagged "Household minerals". Nobody mentions it | 600 credits; person: Mira, who now knows your face | Scale 4 |
| `scale_4` | You hold your ship alongside the crate on Scale 4 while the plate takes its count. | Tethys, the Scale 4 ring | Kessler, not looking up | the plate reads only a ship at rest, dead slow, inside a ring meant for crates | drift and the read waits; leave the ring and it never comes | when the pilot enters the ring, the lamp pulses slow red (over the stamp). Stop beside the crate and it double-flashes red (further over) | part: six frag charges for the furnace (CONTENT-STORY-PAYS) | the furnace; the pilot's own ship is heavy (Book 4 onward) |
| `infested` | You Rope three ore pods into the Ceres furnace while repair mites weld them back onto the dead hauler. | Ceres refinery, the furnace ring | Kessler's desk | the mites keep re-welding the pods | a pod breaks open and counts as a loss | the coupling cable on pod 1 is cold, cut and not torn (the cable sliver) | part: the cable sliver keepsake (`furnaceCableSliver`) | **Book end** |

**Book 1 ends** at the furnace. If all three pods burn (`furnaceOutcome === 'full_disposal'`), Kessler vouches for the pilot and calls into Book 2. If any pod was lost, Rook calls on his own, because he likes a pilot whose loads come up short. Saved state: the existing `spine.solved['1'].furnaceOutcome`.

## Book 2: First blood (Charon). Caller: Kessler, or Rook

| Step | Test sentence | Place | Radio | Pressure | What goes wrong | Reveal (shown) | Reward | Sets up |
|---|---|---|---|---|---|---|---|---|
| `cinder_board` | You Rope a cinder wasp hull to Rook's ring at Expanse while its two wingmates shoot at the tow. | Charon lane, then the Expanse ring | Rook | pursuers firing at the load | the hull breaks up under fire, and clearance pays nothing | the paper slip carries two payers' marks for one hull ("One name. Two payers.") | 700 credits; part: the pulse laser (CONTENT-STORY-PAYS, B2 unlock) | the register |
| `compost` | You drag dead mass into the receiving garden while it grows toward the load. | the Understory garden, Charon | Rook | a heavy load in a lane the wasps patrol | the load drifts past the garden and feeds nothing | the garden grows only on mass the pilot brings | person: Rook, who gives the Nest's position | the Nest |
| `nest` | You fight or slip past the Nest carrier in the radiation lane while its wasps launch. | the south radiation lane | Rook | launching wasps and radiation | the carrier escapes and stays a threat in the lane | its launch bays are cargo couplings: the carrier was a hauler once (the receipt line names the couplings) | part: the first grip gift (`fitStoryGrip`) | the register |
| `elroy` | You reel the marked ship to the custody berth at Expanse while its tag flickers civilian, or you kill it. | the Ashfall approach | Rook, then nobody | the choice window: kill or reel | the reel breaks under fire, or the shot lands before the scan | for half a second the tag reads CIVILIAN VESSEL — REGISTERED. The wall says what the pilot did, after the pilot did it (job CONTENT-ELROY-WALL-AFTER-THE-DEED) | force: the wreck's sealed medicine as salvage; custody: Elroy alive | **Book end** |

**Book 2 ends** on Elroy. Force means Slate calls into Book 3 (Tethys refit yard). Custody means Wex calls (Helios evidence yard). Saved state: the existing `campaign47aOutcomeKey(state)` and `getBiggerBoatRoute`.

## Book 3: Bigger boat (Ceres, Vesta). Caller: Slate, or Wex

| Step | Test sentence | Place | Radio | Pressure | What goes wrong | Reveal (shown) | Reward | Sets up |
|---|---|---|---|---|---|---|---|---|
| `delivery` | You swing the slag core round the gantry to the Ceres beacon while its mass drags your light hull. | northwest of the Ceres refinery | Slate or Wex | a load heavier than the ship | the core hits the gantry or overshoots the beacon | Slate's yard counts the strain spikes on the live Rope (`variance_seam_spikes`). The fourth spike is the weld's limit | 1,000 credits; person: Slate's yard opens to the pilot | the Maw |
| `feed_the_maw` | You swing three hot-slag pods into the Furnace Maw, then drag it off the reactor approach while it snaps at your ship. | the Ceres reactor approach | Ceres traffic | a 120-mass animal that moves only when stunned | lose a pod and the detail is void | stunned and dragged off the lane, the Maw drifts away to den: an animal, not a machine (the LANE TRAFFIC line, missionStoryOps.js ~:1943) | 900 credits | the Foreman |
| `foreman` | You throw the yard's own ballast into the Foreman at Vesta Forge while its mirrored prow shrugs off your guns. | Vesta Forge yard | yard feed | the Foreman's locked charge and the stern vent | the ballast pins the pilot's light hull instead | VARIANCE ADJUSTMENT is moored off the apron. Hail it and its record reads RASK → BIMA → SLATE | part: a grip gift (`fitStoryGrip`); 2,200 credits | **Book end** |

**Book 3 ends** on how the Foreman fell. If it was thrown into the ballast (`throw_the_capital`), Callum of Meridian calls into Book 4: Meridian notices people who move mass. If it was gunned down (`outgun_the_capital`), Vale opens Book 4 as today. Saved state: the existing completion method, logged once as its own `spine_foreman` choice-log row (job CONTENT-47A-WHO-CALLS); the Book 3 solution pair stays the slag-core tow, which reckoning reads. Vale's "Your recent work has been noted." arrives either way.

The optional `gate_audit_kepler` step is untouched.

## Who calls: the exact lines

All lines are sentence case and 12 words or fewer. Lines marked "default" replace the live primary text through CONTENT-BRIEFS-IN-VERBS. Lines marked "branch" are new, built by CONTENT-47A-WHO-CALLS.

| Into | When | Speaker | Line | Kind |
|---|---|---|---|---|
| Book 0 | always | KESSLER | The sample's bolted to a marker rock. | default (`comms.47a.b0.primary`) |
| Book 1 | tug held | KESSLER | You held it. I've a sealed crate for Tethys. | default (`comms.47a.b1.primary`) |
| Book 1 | sample lost | MIRA | Kessler won't call you. I will. Sealed crate, Tethys. | branch `b0_sample_lost` |
| Book 2 | any pod lost (and old saves) | ROOK | Heard the furnace came up short. I pay people like that. | default (`comms.47a.b2.primary`) |
| Book 2 | all three burned | KESSLER | I gave Rook your name. Said you weigh honest. | branch `b1_all_burned` |
| Book 3 | force (and old saves) | SLATE | Heard about the register. My yard has a bigger boat. | default (`comms.47a.b3.primary`) |
| Book 3 | custody | WEX | Your reel's in my bay. Helios has a hull. | branch `b2_custody` |
| Book 4 | gunned (and old saves) | V. DIRECTOR | Three doors. Each runs its own operation. Choose. | unchanged |
| Book 4 | thrown | CALLUM | You moved a capital with its own ballast. Meridian noticed. | branch `b3_thrown` |

Scale 4 (job PLAY-SCALE-4-READS-HEAVY), sender KESSLER DESK unless marked:

| Moment | Line |
|---|---|
| deck announce | Pods rest here. The plate reports. |
| pod still moving | Still moving. The plate waits. |
| first light read | Plate reads light. The stamp doesn't. Logged. |
| later light reads | Plate's a hair light. Tolerance. |
| the crate, pilot enters the ring (KESSLER) | Scale's fine. Scale's always fine. |
| the crate, pilot alongside (KESSLER) | Your ship's on my plate. |
| paired light reads (unchanged) | Twelve point four. Again. |

## Tradeoffs (one per call)

- **Skeleton = the live steps.** Builders keep every saved id and the beat sheets bend to the code. The cost is that canon places (Pit, Tycho, Cinder) stay renamed as Tethys, Ceres and Charon in play.
- **The pieces read heavy, ordinary freight reads light.** This adds a second rule to one scale. A single "always light" scale cannot show the old technology at all, and the seed needs it heavy.
- **The reading is a lamp, not digits.** A beginner reads amber against red at a glance. The pilot who wants the figure opens the slip. The cost is one more data field through the worker lanes (FX-SCALE-4-LAMP).
- **The Book 3 decision is how the Foreman fell, not a purchase.** Buying VARIANCE ADJUSTMENT is canon's ending, but a Hawser is 72,000 credits against a first-hour purse of about 2,000, and the berth is a static inspection ship. The way the pilot fought is a real choice the game already records. It costs nothing new and feeds the mass conspiracy. The purchase stays for Book 4 or later.
- **Callers come from BEAT_COMMS with a branch id, not a second table.** One list of radio lines. The cost is one selection function and four new lines in a shared file, so the job waits for CONTENT-PEOPLE-RETURN.
- **The Elroy wall moves after the deed.** Today the medicine line spoils the reveal at the start of Book 2. Moving it loses the "same-session residue" pin for a player who skips the dock. The B2-to-B3 wall stays as the backstop for force only.

## Disagreements

- The packet names `src/data/embodiedMissions.js`; the file is `src/story/campaign47a/embodiedMissions.js`.
- The packet lists `docs/worldbuilding/beats` as a deliverable; this job writes only the brief. The beat-sheet edits are under "For the lead".
- Version 1 is "Helios and its two neighbours". Book 2 plays at Charon (`registryWrit.js` and `cinderRoute.js` hardcode `sector_charon_expanse`), which is two jumps out through Vesta. Kept: moving it means rewriting two worksites, and the trip is the first long haul.
- The seed's crate reads heavy; the live scale reads everything 6% light. Resolved above: two rules, by cargo.
- Canon says Book 0 payment is withheld; live pays 450 (60% when lost). Kept live: a beginner must be paid for the first job.
- "Twelve-four" / "Twelve point four" is a spoken figure. Kept as the load's name, never with a unit. A unit would break the rule; a name does not.
- Code comments cite "§34.7" for Books 0 to 4. The only §34.7 in the repo is "Adventure acceptance test" in design/vision/CRUCIBLE_SURVIVAL_MASTER_PLAN.md:8243, which is not a Book spec. Treat those comments as stale.
- The packet asks for one builder job per beat. Books 0 and 3 get no new job: their staging is live (the tug, the slag core, the Maw, the Foreman) or owned by open rows (PLAY-ONE-OPENER, PLAY-KESSLER-WEIGHS-IT, PLAY-DROPPED-POD), and their words ride CONTENT-BRIEFS-IN-VERBS and CONTENT-47A-RADIO-PLAIN. A job that rebuilt them would duplicate open rows.
- Clerk register: the default lines that hand out a job (Kessler, Book 0 and Book 1) carry a destination, not an order. Every new radio line is under 10 words and names one object.

## Changes to existing rows

**CONTENT-BRIEFS-IN-VERBS** (text only; it owns `embodiedMissions.js` and `narrative.js`). Use these exact briefs: three lines each, written as one string with a space between lines. Leave titles as noted.

| Contract (`stepId`) | Title | Brief |
|---|---|---|
| `alloy_run` | Sealed crate for Tethys | Sealed crate for Tethys. Kessler's desk wants it whole. Dock at walking pace or the seal cracks. A cracked seal still pays, just less. |
| `infested` | Furnace detail | Three pods off a dead hauler at Ceres. Burn them. Repair mites weld them back. Blast the mites first. Six frag charges ride in your hold. |
| `cinder_board` | Cinder marks | Three wasps hold the Charon lane. Clear them. Rope one hull home to Rook's ring at Expanse. Bring it in dead slow. A wreck in pieces pays nothing. |
| `elroy` | Registry writ | A marked ship holds off the Ashfall approach. Scan it before you shoot. The register decides the pay. Kill it, or reel it in on the Rope. |
| `delivery` | Tow the slag core | Slate staged a slag core northwest of Ceres. A gantry blocks the straight run. Swing wide. Let go early when the core points at the beacon. |
| `feed_the_maw` | Feed the Maw | Three hot-slag pods sit beside the Furnace Maw. Swing a pod into it three times. Then Rope the Maw and drag it to the west beacon. |
| `foreman` | The Foreman | The Foreman runs Vesta Forge's yard. Guns slide off its prow. Cross its charge and work the stern. Pull the yard's ballast slow and let go early. |

The `infested` line "Six frag charges ride in your hold." is true only after CONTENT-STORY-PAYS lands its frag grant. If BRIEFS-IN-VERBS lands first, use "Frag charges are on the Tethys shelf." until then. The B0 to B3 primary lines are in the "Who calls" table above. In `narrative.js` BEAT_CONTENT, replace the told `hint` lines for beats 1, 2 and 3 with the matching default caller line, so the hint never explains the reveal.

**CONTENT-STORY-PAYS** (it owns `missionStoryOps.js`): no change of scope. Name the rewards the cards above promise: the mining laser at the B0 dock step, six frag charges with the B1 `infested` post, and the pulse laser at B2 `cinder_board`.

**CONTENT-PEOPLE-RETURN**: KAEL's second call ("a warning before Book 2's customs scale") is moved to the Scale 4 crate read, because that is the customs scale in play. One line, said once on the first undock after the `scale_4` step: "Your ship weighed in too. Don't stop on plates."

## For the lead (beat sheets)

Do not change the step ids in `docs/worldbuilding/beats/` (opener, honest-work, first-blood, bigger-boat JSONs). Change the prose to match the cards:
- Book 1's "Scale 4 reads 3.1 heavy" becomes the lamp read, with the alongside second read.
- Book 2's location becomes Charon, not Pit.
- Book 3's decision becomes how the Foreman fell. The VARIANCE ADJUSTMENT purchase moves to Book 4 or later.
- Each sheet gains a "who calls next" line copied from the table above.

## Job list

| Id | Board | Priority | What the player gets |
|---|---|---|---|
| PLAY-SCALE-4-READS-HEAVY | design | 14 | The Book 1 crate reads over its stamp, and further over with the pilot's ship alongside. Kessler's lines have no units |
| FX-SCALE-4-LAMP | art | 15 | The Scale 4 lamp shows the reading: steady amber when light, a slow red pulse when over, a red double flash when alongside |
| CONTENT-ELROY-WALL-AFTER-THE-DEED | design | 20 | The medicine wall appears only after a kill. Custody gets its own wall, and the after-action line loses its capitals and reference code |
| CONTENT-47A-WHO-CALLS | design | 21 | The decision that ends each Book picks the next caller (Mira, Kessler, Wex, Callum) |
| CONTENT-47A-RADIO-PLAIN | ember | 22 | The Book 0 to 3 radio popups in the mission code lose their units, codes and capitals |

Book 0 and Book 3 staging ride rows already on the board: PLAY-ONE-OPENER, PLAY-KESSLER-WEIGHS-IT and PLAY-DROPPED-POD for Book 0; the landed slag, Maw and Foreman worksites for Book 3. The text changes for both are above.
