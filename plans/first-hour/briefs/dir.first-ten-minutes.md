# The first ten minutes, beat by beat (DIRECT-FIRST-TEN-MINUTES)

**What the player gets:** from either door, ten minutes in which every beat hands them the next one. In
Swarm, a crate and a file of Wasps set up a first throw they think of themselves. In Adventure, a stranger's
dropped load, a clerk who has already filed you, and a sample that weighs more than its ticket says.

**Files it touches (through the jobs below):** `src/data/foundryArenaPlan.js`, `src/systems/survivalArena.js`,
`src/render/visualFactory.js`, `src/data/swarmTeaching.js`, `src/ui/swarmTeaching.js`, `src/data/swarmCourse.js`,
`src/ui/screens/crucible.js`, `src/ui/screens/newGame.js`, `src/systems/onboarding.js`, `src/data/narrative.js`,
`src/ui/station/stationArrival.js`.

**What to check in play (the lead, once per batch):** press SWARM on the title, do nothing for five seconds,
then play to the round-3 breath. Press ADVENTURE, take the defaults, and play to the 47-A latch. Every row
below must happen in its order and time window. Before the pilot's first stick or key input, the screen shows
only the fight and that beat's one line.

## Conventions

- **0:00 is first control**: the first frame where the ship answers the stick. Title and setup are pre-roll,
  shown as negative times. The warm load after the door press takes 5 s or less (04_SWARM §2).
- **Real clocks.**
  - Swarm round 1's opening beat ends on the first kill, 10 s after the pilot's first act, or at 20 s,
    whichever comes first (`SWARM_OPENING_BEAT_ACTED_S` and `SWARM_OPENING_BEAT_CEILING_S`,
    `src/systems/survivalWave.js:130-131`).
  - The seven owed Wasps then follow through the same door along the start-press approach:
    door, then hall (-150, 280), then (0, 350) (`FOUNDRY_OPENING_PRESS_CAST`, `src/data/swarmCourseCast.js`).
  - The Foundry crane's first billet warns at 6 s and drops near 11.5 s (`FOUNDRY_CRANE`).
  - A round is about 45 s, plus a breath of about 10 s.
- **Key glyphs** in lines are the live binding, drawn as a chip. `[F]` is the Rope key and `[RMB]` the
  telekinesis button. Touch and pad show their own chip (World recipe 14, `controlPrompt` in
  `src/ui/controlPrompts.js`). Never hard-code "Press F".
- **"New idea"** means a new verb or a new threat in the fight, at most one per clock minute. A breath offers
  at most one new choice (a card or a bet), and no two choices share a breath.
- **Built by** names one of three things: the open row that delivers the beat; `landed`, for code already in
  the game; or `NEW`, for a row from this brief's spec.

## Swarm, 0:00 to 10:00

The setting is the Foundry.
- The pilot starts in the start pocket at hall (0, 260).
- The gatehouse door faces them 280 WU to the west (its face is at x -280). The start press stands at (0, 430).
- A **spill crate** (NEW) rests on the deck at hall (-170, 235). It is a riveted olive parts crate, 29 WU
  across, with amber corner straps. It is stencilled `KILN & DAUGHTERS · THIS SIDE UP`, and someone has
  sprayed a magenta line through `UP` and added a magenta smiley.
- The crate sits 8 degrees off the line from the pilot to the door, about 11 WU clear of the owed Wasps'
  path out of it. From the first frame, anything that comes out of that door passes *just behind the crate*.

| Time | On screen | Hands | Line (voice, glyph) | Sound | A stranger could misread | What in the scene prevents it | Built by |
|---|---|---|---|---|---|---|---|
| -0:08 | Title, then the Swarm card: "Madame Kiln presents: thirty rounds, no refunds." / "Kills pay Scrap. Every level, a card." | Click SWARM, then Launch Swarm (Enter / A) | none | Door clunk, the hall drone rising | "Another wave-survival game" | Kiln's billing reads as a show with a host and a house rule, not "survive waves" | NEW CONTENT-DOOR-WORDS |
| -0:05 | Loading card on the house kit: hull, Rope, telekinesis, one line each | Wait (5 s or less) | Card: "[F] rope it. Tap [F] again to let go." | Escapement ticks under the load | "I must read this to play" | The card leaves on its own when the game is warm, with no button to press | landed (`src/ui/loadingFlightCard.js`) |
| 0:00 | First frame: the ship in the start pocket, the crate in the foreground, the lit door behind it, three Wasps idling in the roofed bay. No banner, no plate, no bet panel. | First touch of the stick | none | Hall drone; the door lamp hums | "Wait for a countdown?" | The Wasps already move in the bay and the ship already answers; nothing covers the floor | PLAY-OPEN-QUIET (no bet in round 1); SIM-ROUND-HONEST; NEW SIM-SPILL-CRATE |
| 0:04 | The three Wasps leave the bay at the pilot, past the crate on either side | Fly, fire (LMB) | none | Wasp whine, gun ticks | "Guns are the game" | Guns chip a Wasp slowly (hull 55, shield 25), and the crate sits right on their way out, bigger than any of them | landed (opening beat) + NEW SIM-SPILL-CRATE |
| 0:06 | The crane horn warns, the trolley runs, and a white-hot billet drops near 11.5 s on the far side | Keep flying | none | Crane horn, trolley rumble, clang | "Attacked from above" | A warn lamp and the trolley run on a visible rail; the drop lands away from the start pocket | landed (`FOUNDRY_CRANE`) |
| 0:12 | First Wasp kill, by guns or by a rock the pilot found | Fire | First-facts strip, once: "Scrap. Buys guns on the floor." | Pop, Scrap chime | "Scrap is score" | The strip names what Scrap buys | PLAY-TEACH-BY-DOING (in flight) |
| 0:14–0:20 | The opening beat ends (first kill, 10 s after first act, or 20 s). The owed seven stream out of the door in a column, along the press approach, *just behind the crate* | Fly, look | none | Second door lamp, the gate grinding | "More enemies: run" | From the start pocket the column is lined up behind one heavy painted box: bodies on a line with something to throw in front of them | landed (owed release, press route) + NEW SIM-SPILL-CRATE |
| 0:24 | Only if no telekinesis cast yet, 4.0 s after the beat ended: one line under the crate | Hold RMB | "Hold [RMB] — box the crate." | Soft lens hum when the box opens | "I am told to throw" | The line names the crate, never a throw, and never shows to a pilot who has boxed anything already | NEW PLAY-SPILL-CRATE-LESSON (after PLAY-TEACH-BY-DOING) |
| 0:30–0:40 | **The seed.** The head of the column is lined up behind the crate. The pilot boxes the crate (or a rock, or a Wasp), drags, and lets go. The crate goes down the column. | Hold RMB, drag, release | Only while boxed, not yet released: "Drag. Let go." | Crate strikes: metal crunches about 0.15 s apart | "The crate was scenery" | It is the only painted, box-shaped body on the floor, and it sits on the Wasps' way out | NEW SIM-SPILL-CRATE + NEW PLAY-SPILL-CRATE-LESSON |
| 0:40 | First throw kill. The frame holds 0.25 s at quarter speed (drawn only), then Kiln speaks once | Nothing | Kiln, by what was thrown: crate "Shipping and handling." / rock "Rocks are free. Hulls aren't." / Wasp "That was his friend." / Dart "Return to sender." | One low stamp under the crunch | "Did I do that or did the game?" | The hold sits on the thrown body at contact, and Kiln names the object the pilot picked | FX-LAST-KILL-BEAT + CONTENT-KILN-LINE-BANK (changes below) |
| 0:42 | The rest of the column. The pilot throws on purpose now: rocks, the crate again, Wasps into Wasps | Box, drag, release; fly | none | Crunches, Scrap chimes | "Throwing has a long cooldown" | The crate and six start rocks are all within a second's flight, and the recharge ring refills in view | landed (rocks, telekinesis recharge) |
| 0:50 | Round 1 clears and the crate leaves with the room. The breath: the first card (level 2 came at the fifth kill) | Pick a card (click / 1-3 / pad) | none | Music drops to the escapement tick | "A shop; I'm losing time" | The hall stays visible behind one row of cards; there is no timer | PLAY-FIRST-PICK; FX-R-GAP-BETWEEN-ROUND-PLATE |
| 1:00 | Round 2 "Second Helpings": Wasps front and rear, two Lancers holding at range | Fly | Plate, after the round's first input: "Lancers at range. Swing in." | Lancer charge whine | "Lancers are out of reach" | Loose rocks ride near the start, and the Lancers hold still long enough to be swung at | PLAY-TEACH-BY-DOING (round 2) |
| 1:10 | **Minute-1 idea: the Rope.** The pilot latches a rock, swings, and lets go at a Lancer | [F], fly a curve, [F] | After the latch: "[F] again — let go." | Latch kick and clack; launch whoosh | "F throws" | The let-go is a small launch along the swing, so the distance comes from the curve, not the key | PLAY-ROPE-TELLS; FX-VERB-SOUNDS-WHOLE; landed (PLAY-SWING) |
| 1:50 | Round 2 clears. Breath: **Kiln's first bet**, one line and one key | Take it or ignore it (one key) | Kiln, under the plate: "No hull hits next round. Double Scrap." | A chip clack | "I have to bet" | Ignoring it is the default and costs nothing | PLAY-OPEN-QUIET (moved, see changes); PLAY-FIRST-STAKE |
| 2:05 | **Minute-2 idea: the Dart.** Round 3 "Hot Potato": one Dart, alone, fuse lit, coming straight in | Box the Dart, throw it back | Plate: "Catch the Dart. Throw it home." | Fuse tick rising | "Darts must be shot" | The first Dart comes alone and slowly on one bearing, with the Wasps behind it on the same line | PLAY-FIRST-DART |
| 3:05 | **Minute-3 idea: plate.** Round 4 "Mind the Gap": a plated Bruiser; the freight lane opens at z 800 | Throw rocks at its bow, or shoot its stern | Plate: "Heavy plate shrugs guns. Throw the rocks." | Freight horn, Bruiser grind | "The lane is a wall" | The freight carries rocks *to* the pilot, and the Bruiser's bare stern glows | CONTENT-ROOM-CASTS |
| 4:05 | **Minute-4 idea: the boss.** Round 5 "Iron Maw" enters; its jaw opens after a broadside | Throw a Dart into the jaw | Plate: "Throw right after its broadside." | Boss horn, broadside boom | "I need more damage" | The open jaw glows, and the staged Dart sits within reach | PLAY-BOSS-ENTRANCE; CONTENT-BOSS-SPOILS-FIGHT |
| 5:25 | **Minute-5 idea: the charge.** Round 6 "The Charge" | Sidestep, and let them hit the press or the wall | Plate: "They charge straight. Be somewhere else." | Charge roar | "I must out-shoot them" | The press and the walls are in view and stop a charger dead | CONTENT-R-CONTENT-FIRST-HOUR-ROUNDS-6-9-ANSWER-ROCKS |
| 6:25 | **Minute-6 idea: cover.** Round 7 "Long Shots": four Lancers; a drifting plate to hide behind | Hide, Tab, pick off the edges | Plate: "Hide behind rocks. Pick off the edges." | Lancer whine x4 | "Range beats me" | Rocks between pilot and Lancers block their shots | same row |
| 7:25 | **Minute-7 idea: mines are ammo.** Round 8 "Breadcrumbs" | Box a mine, throw it back | Plate: "Their mines are yours. Throw them back." | Mine chirp | "Mines are traps only" | The first mines are dropped away from the pilot, armed light blinking slowly | same row |
| 8:25 | **Minute-8 idea: being hooked.** Round 9 "Tug of War": enemies Rope the pilot | Pull harder, then throw the hooker | Plate: "They hook you. Pull harder. Throw them." | An enemy Rope clack in a lower pitch | "I'm stuck" | The pull is a fight of thrust the pilot can win, shown on the Rope's colour | same row |
| 9:25 | Round 10 "Corsair Wing" | Break the wing | Plate: "Break the wing. Then mind the crusher." | Wing radio chatter | "These are all the same" | Every round so far opened one new problem, and the cards have changed the ship | CONTENT-ROOM-CASTS |
| any | **Death.** Run Over: the stamp, the count, two buttons | Press Again (Enter / A) | Kiln, eight words or fewer | Stamp | "I lost everything" | Run Over shows what was kept; Again lands back in round 1 within 5 s, crate and all | PLAY-BETWEEN-RUNS; FX-R-X-ART-SCREENS |

## Adventure, 0:00 to 10:00

The Pit apron off Helios, at 14 degrees and 60 percent light (vibe-04). The ship is the Tessera, VHL-4471-T,
the 7741 hull. The ten minutes hold one rail, one rope, one raid, one dock, one clerk and one sample.

| Time | On screen | Hands | Line (voice, glyph) | Sound | A stranger could misread | What in the scene prevents it | Built by |
|---|---|---|---|---|---|---|---|
| -0:10 | New Game: Wren, Standard, Teach me, Launch. The pitch: "I went to prison for moving things I shouldn't. They gave me a ship that can move anything." | Press Launch (one press) | none | Ticket punch | "I must build a character" | Defaults are already chosen and Launch has first focus | NEW CONTENT-DOOR-WORDS |
| 0:00 | First frame: the Tessera in the apron, a loose rock ahead, Helios small on the horizon, the Directorate Tower lit in rows like a ledger | Stick | KAEL: "She's yours. Don't ask what happened to the last crew." | Hull wake-up, cabin fan | "Where do I go?" | The rock is the nearest thing and the only lit edge, and the rail says one thing | FX-HELIOS-FIRST-FRAME; PLAY-ONE-OPENER |
| 0:04 | Rail beside the rock | Fly at it | "Rope it. [F]" | none | "F shoots" | The aim tag on the rock reads TOW, and nothing else is targetable | PLAY-ONE-OPENER; landed (PLAY-READ) |
| 0:10 | Latch | [F] | "[F] again — let go." | Rope kick and clack | "Now I'm stuck to it" | The rock follows the ship's curve at once: it is light | PLAY-ROPE-TELLS; FX-VERB-SOUNDS-WHOLE |
| 0:18 | The dock's radio, once | Fly a curve | HELIOS DOCKMASTER: "That's the 7741 ship." | Radio click | "Who's talking?" | The speaker label and the dock are in view, and no reply is asked | PLAY-ONE-OPENER |
| 0:22 | Let go: the rock leaves the curve with a small launch | [F] | none | Launch whoosh | "That was a throw button" | The launch is small; only the swing gave it speed | landed (F toggle) |
| 0:30 | The raid. A Claim Jumper is working over a hauler, the **Lark**, flown by **Orla Fenn**. A throw rock sits 150 WU past the raider, and the Jumper's wing is staged off the tow | Choose | "Rope the raider [F] or fly away." | Raider guns on the hauler | "I'm the target" | The raider faces the hauler, and the wing holds fire until the Rope latches | PLAY-ONE-OPENER; landed (`_spawnRaidCast`) |
| 0:50 | Latch the raider; swing it at the rock | [F], fly a curve, [F] | "Swing it at the rock. [F] again — let go." Wing: "Hands off his boat." | Rope strain, then the crunch | "I need guns" | The rock sits on the raider's release line | landed |
| 1:05 | The raid is over: the raider is dead or gone, and the pilot's Rope is free. The Lark runs, and a cargo pod tumbles off its stern | Look | (wing, if it breaks off: "Not for his cut. I'm gone.") | Pod clamp bang | "The pod is loot to shoot" | The pod has no hull bar, and its aim tag reads TOW and its name, `Orla's load` | NEW PLAY-DROPPED-POD |
| 1:11 | Orla on the radio, 6 s after the drop | Fly | ORLA FENN: "Cut it loose to run. Bring it to the arm and it's two hundred. Or don't." | Radio click | "A quest marker" | No marker is added; the pod and the dock are the only lit things | NEW PLAY-DROPPED-POD |
| 1:30 | **The seed.** The pilot ropes the pod, and it comes easily | [F] | KAEL: "It's not heavy. It's just not yours." | A light clack (a TOW latch) | "I'm stealing" | KAEL says it out loud; the choice is visibly the pilot's | NEW PLAY-DROPPED-POD |
| 2:00 | The choice, made by flying: toward Helios with the pod, or away with it | Fly | Rail: "Dock at Helios Station." | Engine bed | "Only one answer" | Both are flyable, and nothing stops the pilot keeping the pod | CONTENT-HELIOS-WANTS (scene 1; see changes) |
| 2:30 | The run in. Helios grows, and the Tower's rows light one by one like a ledger being filled; the Lantern mirror glints | Fly; the pod swings behind on the Rope | none | Sector bed swells | "Empty space" | The pod's swing answers every turn, so the flight itself is the Rope | FX-HELIOS-FIRST-FRAME; FX-SECTOR-WONDER |
| 3:30 | Traffic crosses the apron: haulers in lanes, one of them flashing its lamps at the 7741 hull | Fly through or around | none | Passing engines | "I'll be attacked" | The traffic keeps its lanes and fires nothing | landed (sector traffic) |
| 5:00 | The dock arm swings out of the station face | Fly to the marker | none | Arm servos | "I'll crash" | The approach is skippable, 3 s at most, and the clamps take the ship | FX-DOCK-APPROACH (priority raised, see changes) |
| 6:00 | **The seed.** The clamps close and a stamp lands. Wex at Bay 7 speaks without looking up | Nothing | WEX, Bay 7: "Tessera. Bay 7. Filed before you got here." | Clamps clack, then the stamp | "I'm welcome here" | He names the ship, not the pilot; the bay was filed before the pilot arrived, so the paperwork is ahead of you | NEW CONTENT-FIRST-CLERK |
| 6:10 | If the pod came, the arm takes it: a receipt for 200 cr | Nothing | Receipt: "Orla's load. 200 cr." | Coin drop | "Quest reward" | The receipt is a dock form, not a banner | CONTENT-HELIOS-WANTS |
| 6:20 | Kessler on the radio names the 47-A leg the pilot already carries (450 cr) | Nothing; the berth strip names Jobs | KESSLER: "It'll weigh twelve-four. Bring it anyway." | Radio click | "A fetch quest" | Kessler states the weight before you lift anything, so the number is the hook | PLAY-ONE-OPENER (see changes) |
| 6:40 | Undock at walking pace; the 47-A marker rock is on the chart | Fly | none | Clamps open | "Where now?" | There is one marker and one job | landed |
| 7:30 | The marker rock: a pale stone with a sealed canister bolted to it, stencilled VALE-ALA-47A, a spray tag over the seal | Fly there | none | Wind of the apron, the canister's faint tick | "A pickup" | It is bolted on, and its aim tag is already lit | landed (47-A install) |
| 9:00 | The pilot ropes the 47-A sample | [F] | none | Clack, then a cable groan | "Small means light" | The aim tag reads **TUG**, not TOW: the sample is 22.3 t live against the 12.4 t on the ticket and the Hitch's 18 t | landed (`missions.js` 1.8x spawn; `src/ui/lineRelation.js`) |
| 10:00 | The ship leans on the cable and the sample drags its own way | Fly home | none | Strain hum | "My ship is broken" | KAEL and Kessler both named the weight, the tag says TUG, and the pilot wants the scale | CONTENT-STORY-PAYS (the weigh-in) |

## Gap list: beats no open row builds

1. The spill crate on the round-1 floor, on the owed Wasps' way out: **SIM-SPILL-CRATE** (design).
2. How the spill crate looks: **FX-SPILL-CRATE-LOOK** (art). It lands before or with the crate.
3. The crate lesson line. It shows only if the pilot has cast nothing 4.0 s after the opening beat ends:
   **PLAY-SPILL-CRATE-LESSON** (design).
4. The words on both doors, the Swarm card and the New Game pitch: **CONTENT-DOOR-WORDS** (ember).
5. Orla Fenn, her dropped pod, her radio and KAEL's line: **PLAY-DROPPED-POD** (design).
6. The first clerk at the first dock, and the arrival lines in the clerk voice: **CONTENT-FIRST-CLERK** (ui).

## Disagreements (one line each; I built on the call anyway)

- The 0:40 seed says a *drifting* crate, but the Foundry floor has gravity 150 and friction (R26,
  `src/data/arenaFloorLaw.js`), so nothing drifts there. The crate rests on the deck and the Wasps do the moving.
- PLAY-TEACH-BY-DOING teaches round 1 with "Drag — throw.", but the packet says no line instructs the first
  throw. The crate lesson keeps that row's machinery, never says "throw", and waits 4.0 s.
- PLAY-FIRST-PICK and PLAY-OPEN-QUIET both put a new choice in the round-1 breath, so the bet moves to round 2's.
- Round 4 debuts both the plated Bruiser and the freight lane (04_SWARM). I keep it, because the lane only
  carries that round's answer (rocks) to the pilot.
- 05_ADVENTURE §9A.2 says one clerk at 5 to 10 minutes. Wex is the clerk at the berth and Kessler speaks
  only on the radio as the 47-A contact, so the counter still has one face.

## Changes to existing rows (the lead applies these)

- **PLAY-OPEN-QUIET**: Kiln's first bet moves from the breath after round 1 to the breath after round 2.
  - The round-1 breath carries the first card only.
  - Rule 1 becomes "never during a round, never in the round-1 breath".
  - The example line stays.
- **PLAY-TEACH-BY-DOING**: no change to its build. PLAY-SPILL-CRATE-LESSON runs after it. It rewires the
  round-1 lesson to the crate with the words "Hold {tk} — box the crate." and "Drag. Let go.", and changes
  the round-1 twist from 'One gate. Box and throw.' to 'Ten of them. One of you.'
- **FX-LAST-KILL-BEAT**: add a third hold for the first *thrown* kill of each run, meaning any body the pilot
  released from telekinesis or the Rope.
  - It lasts 0.25 s at quarter speed, is drawn only (no sim change), and sits on the thrown body.
  - It plays once per run, obeys R10 (0.8 s cooldown) and never stacks with the round's last-kill hold.
- **CONTENT-KILN-LINE-BANK**: add first-throw-kill lines keyed by what was thrown, each spoken once per run.
  - crate: "Shipping and handling."
  - rock: "Rocks are free. Hulls aren't."
  - Wasp: "That was his friend."
  - Dart: "Return to sender." (already in the bank: reuse it).
- **CONTENT-HELIOS-WANTS**: scene 1's load is the pod that PLAY-DROPPED-POD drops (`data.raidRole === 'pod'`),
  and its hauler is Orla Fenn of the Lark.
  - Pay 200 cr when the pod reaches the Helios dock arm, with the receipt "Orla's load. 200 cr."
  - Keeping the pod stays legal.
  - Do not spawn a second snapped-tow load.
- **FX-DOCK-APPROACH**: priority 27 becomes 14. It is the 5:00 beat of the first ten minutes.
- **PLAY-ONE-OPENER**: Kessler's radio line naming 47-A at the first dock becomes
  "It'll weigh twelve-four. Bring it anyway." (speaker KESSLER, category personal).
