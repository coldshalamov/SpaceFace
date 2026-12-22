# The first ten minutes, beat by beat (DIRECT-FIRST-TEN-MINUTES)

> **22 December 2026.** Two beats changed. Nobody names the weight of the 47-A crate: it pulls sparks off your pointer. And you fly into the dock yourself, and are docked when the clamps close ([the city](../../../design/overhaul/world/blocks/helios.md)).

**What the player gets:** from either door, ten minutes in which every beat hands them the next one. In
Swarm, a crate, a Rope and ten Wasps make a wrecking ball before the first minute is out. In Adventure, a stranger's
dropped load, a clerk who has already filed you, and a sample that weighs more than its ticket says.

**Files it touches (through the jobs below):** `src/data/foundryArenaPlan.js`, `src/systems/survivalArena.js`,
`src/render/visualFactory.js`, `src/data/swarmTeaching.js`, `src/ui/swarmTeaching.js`, `src/data/swarmCourse.js`,
`src/ui/screens/crucible.js`, `src/ui/screens/newGame.js`, `src/systems/onboarding.js`, `src/data/narrative.js`,
`src/ui/station/stationArrival.js`.

**What to check in play (the lead, once per batch):** press SWARM on the title, do nothing for five seconds,
then play to the round-3 breath and once to the door after round 10. Press ADVENTURE, take the defaults, and play to the 47-A latch. Every row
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

Rewritten 21 December 2026 for [the hit game](dir.hit-game.md), whose numbers win. The Rope is the first verb, the crate is
the first core, and every round has one job for the haul.

The setting is the Foundry.
- The pilot starts in the start pocket at hall (0, 260). The camera rests at 160, so about 133 WU show to
  each side, 90 up and 68 down.
- A **spill crate** rests on the deck at hall (-95, 248), beside the ship and on the pack's way in. It is a riveted olive
  parts crate, 29 WU across, with amber corner straps. It is stencilled `KILN & DAUGHTERS · THIS SIDE UP`. Someone has
  sprayed a magenta line through `UP` and added a magenta smiley.
- The **house ball** hangs on its chain partly in the first frame: eight dead ships in a lump, one sprayed smiley, and
  nobody mentions it.
- The gatehouse door faces the pilot from the west. A pack comes through it as one clump.

| Time | On screen | Hands | Line | Sound | A stranger could misread | What in the scene prevents it |
|---|---|---|---|---|---|---|
| -0:08 | Title: "Every wreck sticks to your wrecking ball." Then the Swarm door: one picture, one line, Launch | Click SWARM, then Launch | "Thirty rounds. One Rope. No refunds." | Door clunk, the hall drone rising | "Another survival game" | The line says what you do that no other game does |
| -0:05 | Loading card: three keys, fly, shoot, Rope | Wait | "{key} ropes a thing. Again lets go." | Escapement ticks | "I must read this to play" | It leaves on its own |
| 0:00 | First frame: the ship, the crate at its shoulder, the ball on its chain, a lit door. One slot on the glass: the Rope. No bet, no panel | First touch of the stick | none | Hall drone | "Wait for a countdown?" | The ship already answers |
| 0:02 | One line beside the crate | F | "{key} — rope the crate." | A soft clack when it takes | "I am being told to press F" | The crate is the only painted thing in reach |
| 0:04 | Three Wasps leave the door in a clump | Fly in a curve | Once roped: "Swing it into them." | Wasp whine, the Rope's rising hum | "Guns are the game" | Guns chip a Wasp; the crate folds one in half |
| 0:12 | **The first break.** The Wasp comes apart, and its hull sticks to the crate with a clang | Keep swinging | A pilot on the radio, small, beside it: "Oi." | Clang, a bass note that stays | "It got stuck, a bug" | It eases into a seat and the bass comes in |
| 0:20 | The owed seven follow through the same door | Swing | Two aboard: "Is that Dez?" "Hi, Dez." | The clang climbs a step each time | "Just more enemies" | Everything that comes in is something to add |
| 0:35 | Three aboard. LITTERING pops beside the lump for 0.8 s | F, when ready | "{key} lets go." | Drums join | "F throws" | It leaves with the speed of the swing and nothing more |
| 0:40 | **The first burst.** The lump crosses the glass, hits the last of the pack and comes apart into them. LITTERING stamps once | Watch | none | The band stops; one bass line | "Did I do that?" | The camera opened to follow it and nothing else is happening |
| 0:50 | Round 1 clears. The breath: one hand of three cards | Pick one | none | Escapement tick | "A shop; I'm losing time" | No timer; the hall stays in view |
| 1:00 | Round 2, all fodder, clumps of five to eight. **Telekinesis** stamps onto the glass | RMB, or keep swinging | "Hold {key} — box them." | Lens hum | "The Rope was only for round 1" | Clumps this size make LARCENY likely |
| 2:05 | Round 3, Darts. **Shove** stamps on | The key, as they come in | "{key} — send them back." | Fuse tick rising | "Darts must be shot" | The first comes alone, slowly, on one bearing |
| 3:05 | Round 4, one Bruiser and a crowd. **Pull** stamps on. Too heavy for anything but a full haul | Gather, grow, throw | "{key} — bunch them." | Bruiser grind | "I need more gun" | The Bruiser shrugs off three. Eight folds it |
| 4:05 | Round 5. The lights drop a third. **The Iron Maw** breathes in | Feed it three, three, five | Plate: its name and one line of billing | Its four notes | "I need more damage" | It is eating the Wasps in front of you |
| 6:00 | Its last mouthful. The hull splits and the jaw is yours for a round | Rope the jaw | Kiln, once | Its four notes, falling | "Is that it?" | The next round starts with a core that weighs 170 |
| 6:30 | Round 6, chargers. **Bomb** stamps on | Stick it to one, press again | "{key} — stick it. Press again." | Charge roar | "I must out-shoot them" | They come in straight lines, and a bomb on the haul goes off when it bursts |
| 7:25 | Round 7, Lancers, for the first time. **Pin** stamps on | Stake one, swing through it | "{key} — stake one." | Lancer whine | "Range beats me" | A Lancer aims at your haul before it aims at you |
| 8:20 | Round 8, mines. **Plow** stamps on | Gather and let go | "{key} — gather. Let it go." | Mine chirp | "Mines are only traps" | The first are laid away from the pilot |
| 9:10 | Round 9, Raiders with Ropes of their own. Target lock's slot | Pull harder | "{key} — your guns lead it." | A lower Rope clack | "I'm stuck" | It is a fight of thrust the pilot can win |
| 10:00 | Round 10, **the Corsair Wing.** Five aces, one Rope | Catch them one at a time | "Full set." | Five voices, one fewer each time | "These are all the same" | Each one caught flies worse and complains more |
| 11:00 | **Kiln opens the door.** Walk out with a third of the deposit, or stay on the floor and risk it | Choose | "Walk out" / "Stay on the floor" | The door's motor | "The game is over" | It says what each one keeps |
| any | **Death.** The charge sheet: what you did, "SENTENCE: 41 YEARS. SERVED: 4:12." | Again | One verdict | Stamp | "I lost everything" | It is funny, and Again is under the thumb |

The times are for a pilot who has never seen it. They say what order things happen in. Nobody tunes to them.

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

1. The spill crate at (-95, 248) on the round-1 floor: **SIM-SPILL-CRATE** (design), with **FX-SPILL-CRATE-LOOK** (art).
2. The three crate lines: **PLAY-ROPE-FIRST-LESSON** (design). The later rounds' lines: **CONTENT-LESSONS-ONE-A-ROUND**.
3. Everything the Swarm table says about the haul, the freight, the ball, the door after round 10 and the charge sheet has
   its own row in the `hit` groups of the work list.
4. The words on both doors, the Swarm card and the New Game pitch: **CONTENT-DOOR-WORDS** (ember).
5. Orla Fenn, her dropped pod, her radio and KAEL's line: **PLAY-DROPPED-POD** (design).
6. The first clerk at the first dock, and the arrival lines in the clerk voice: **CONTENT-FIRST-CLERK** (ui).

## Disagreements (one line each; I built on the call anyway)

- 05_ADVENTURE §9A.2 says one clerk at 5 to 10 minutes. Wex is the clerk at the berth and Kessler speaks
  only on the radio as the 47-A contact, so the counter still has one face.

## Changes to existing rows (the lead applies these)

- **CONTENT-HELIOS-WANTS**: scene 1's load is the pod that PLAY-DROPPED-POD drops (`data.raidRole === 'pod'`),
  and its hauler is Orla Fenn of the Lark.
  - Pay 200 cr when the pod reaches the Helios dock arm, with the receipt "Orla's load. 200 cr."
  - Keeping the pod stays legal.
  - Do not spawn a second snapped-tow load.
- **FX-DOCK-APPROACH**: priority 27 becomes 14. It is the 5:00 beat of the first ten minutes.
- **PLAY-ONE-OPENER**: Kessler's radio line naming 47-A at the first dock becomes
  "It'll weigh twelve-four. Bring it anyway." (speaker KESSLER, category personal).
