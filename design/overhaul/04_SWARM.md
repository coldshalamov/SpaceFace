# 04 — Swarm: the Pit, rebuilt for "one more run"

For current first-run decisions follow [the opening](../bible/areas/opening.md), [the round order](../bible/areas/rounds.md) and [the foundation order](../../build_map.md). The older design below supplies detail where it agrees.

**Director, 2026-11-18.** Doc 12 (the Pit) stays the content: the floor, drops, freight, fifteen
enemies, thirty named rounds, bosses, Madame Kiln. This page changes **the loop around it** — how you
get stronger inside a run, what money is for, what you see — to the owner's frame: *Crimsonland's fast
specialisation, Zombies' floor, replay value from builds.*

## 1. What a run is

You fly into a lit industrial room with the hull and starting equipment you selected. Things come through the gates.
Every kill pays Scrap (to spend on the floor) and experience (to level your pilot). Every level gives
you a pick from three cards out of the Pilot Tree, and by round ten your build has a name. Every fifth
round a boss; every tenth the room changes and you may refit. Win at thirty, or keep going. Die, press
Enter, and you are back in round one inside five seconds with a different build in mind.

A first win should take several tries (doc 10 §5.8). A good run lasts 20–25 minutes to the win.

## 2. The loop, second by second

| When | What the player sees and does | Notes |
|---|---|---|
| Title → SWARM → **Launch** | New pilots get the Foundry and a ready tug. Launch has focus and **Choose ship & gun** is already available. | §7 |
| Round one | One loose crate and the warning from the gate. Three Wasps approach first. Seven join later. | [Opening](../bible/areas/opening.md) |
| First throw | The pilot chooses when to swing, fire or release. Leave room for a second try in either direction. | Never turn an early hit into a spawn deadline. |
| Every kill | Scrap pops out as physical chips you fly through; XP ticks the bar. Kills by the room pay 2.5× both. | Chips exist (PERF-HOT-03); make them readable (they are 5–8 px today). |
| Level up | A chime, the bar flashes, "LEVEL 4" rides the bar. **No pause.** A pick is banked. | |
| Mid-round | Fly to a lit pad, read the offer, then select it and cross the pad to buy. | Wall guns, the Crate, Taps, doors, traps and the Forge use the room rather than a shop screen. |
| The breath (4 s) | Banked picks are offered: three cards over the dimmed room. Press 1/2/3 or click. The breath stretches up to 10 s while picks wait. Re-roll costs Scrap. | Ruling R3. A setting lets players pick at once in 15 %-speed slow motion instead. |
| Rounds 5, 10, 15, 20, 25, 30 | Six boss encounters. The first two are Iron Maw and Corsair Wing. | [RUN-01](../bible/areas/rounds.md) |
| After 10 and 20 | The room changes. The Bench offers refit, change ship or cash out after the boss. | |
| Death | Run Over (§8). **Again** under Enter; back in round 1 inside 5 s. | |

**Retired:** the between-round **Armory / "Ship equipment"** screen (3 featured items, Rearrange,
Fortify, Re-roll, **Browse all** and its 101-item catalogue). Seen at 301d3fb074 (`02` B13). Gear is
on the floor; skills are on cards.

## 3. The Pilot Tree inside a run

The tree itself is in `06_PROGRESSION_AND_ECONOMY.md` §2. How Swarm uses it:

- **The engine already exists and is dead.** `src/systems/runSession.js` adds XP and emits
  `run:levelUp`; only an announcer and the HUD listen. Make the level-up bank a pick.
- **XP sources:** a gun kill 1, a room kill 2.5, each chain link +0.5 rising, a round cleared 10 × the
  round, a boss 100. (Starting values; tune by play.)
- **Level curve (target):** level 2 about 25 s into round 1; ~6 by round 3; ~14 by round 10; ~26 by
  round 20; ~32 by round 30. Faster early, so the build forms while the run is young. Today's curve
  (`RUN_XP_LEVEL_BASE` 100, `RUN_XP_LEVEL_STEP` 60, `src/core/runState.js`) is the knob.
- **The three cards:**
  - at least one from your deepest branch (so commitment always pays);
  - at least one from a branch you have not touched (so a pivot is always possible);
  - the third weighted toward what combines with what you have;
  - a **capstone** card appears only once a branch holds 5 points; an **evolution** card (two branches'
    prerequisites met — e.g. Hose + light-hull Rigging = *Orbital Saw*) can appear from 8 points.
- **A card is one line that changes your hands.** An icon, a name, one sentence: *"Thrown bodies keep
  going through the first thing they kill."* No percentage unless it is a threshold the player can see.
- **No respec inside a run.** Spreading points gives a capable generalist; depth gives the capstones.
  That is the replay value.

## 4. The style meter is the run's heartbeat

A real style meter exists today (`02` B8: "IGNITION 14 · MIXED +2 · NEXT FLARE 25 · DOUBLE", and a
second copy in the left panel). Keep the mechanic; fix how it speaks:

- **One place:** top centre, under the round name. Delete the left-panel copy.
- **Plain words:** the tier is a multiplier (×2, ×3, ×4) and a name Kiln would say at the top tier.
  Kinds of kills are said once in her voice — *"Off the wall."* *"That was his friend."* — not "MIXED
  +2 · TERRAIN +2 · DIRECT +2".
- **It multiplies Scrap and XP** and it drives the music's next layer (`09`) and the heat of your
  engine trail. The player hears and sees the meter climbing without reading it.

## 5. One economy, and fourteen systems become four

**Scrap** is the only money in a run. Doc 17 §3's numbers are the starting scale (gun kill 10, room kill
25, round 50 × n, boss 1,000; wall gun 500, Crate 950, Taps 1,500–3,000, doors 750–2,000, trap 400,
Forge 5,000). **Every run starts at zero Scrap.** Equipment offers a free compatible opening gun
after hull selection, shows its slot and permits an empty launch if the pilot chooses it. Difficulty
(Generous / Fair / Cruel) changes the enemy count and pressure while keeping the pilot's flight
physics and opening purse consistent (doc 19).

Code read at 301d3fb074 (`02` B14–B15). What happens to each system:

| System | File | Becomes |
|---|---|---|
| Starting purses 2,400 / 750 / 250 / 0 | `src/data/swarmStakes.js` | **Kiln's mood** — pressure, earn and score only; purse fixed at 0 |
| Armory prices from 18 cr; between-round shop | `src/data/survivalDraft.js`, `swarmDraft.js`, `swarmCatalog.js` | **Cut** from Swarm. Their verb-shaping fittings (heavier line, ram plate, whip snap…) become **Pilot Tree nodes or floor Taps**. The synthesised catalogue goes. |
| Weapon levels (+12 % rate per level) | `src/data/swarmWeaponLevels.js` | **Cut** (stat soup). The Forge is the gun upgrade. |
| Evolutions (consume parts → one evolved item) | `src/data/survivalEvolutions.js` | **Pilot Tree evolution cards** (cross-branch) |
| Perks (2-slot loadout earned by stars) | `src/data/swarmPerks.js` | **Fold** into account unlocks: stars unlock *starting* options (a hull, a starting card), never stats |
| Hangar (persistent +5 % hull/shield, +100 purse, price, rerolls, magnet per rank, paid in Bounty) | `src/data/swarmHangar.js` | **Cut.** It is stat inflation that makes skill matter less. Existing ranks convert to cosmetic marks; Bounty stops accruing. |
| Run XP / level | `src/core/runState.js`, `src/systems/runSession.js` | **The Pilot Tree engine** (§3) |
| Floor pads, Crate, Forge, Taps, doors, traps | `src/data/swarmFloor.js`, `swarmMods.js` | **Keep** — in every arena, on the one Scrap scale. Finish the five missing Forged forms (`form: null` rows). |
| Fortify (tower defence while paused) | `src/data/swarmFortify.js` | **Moves to Adventure** as yard defence (`05` §4). In Swarm, traps are floor levers (doc 12). |
| Drops (Full Rack, Heavy Hands, Dead Weight…) | `src/data/swarmDrops.js` | **Keep** |
| Ladder, zones, stars, daily seed | `src/data/swarmLadder.js` | **Keep** |
| Account unlocks | `src/data/survivalUnlocks.js` | **Keep** (possibility, never power) |
| Crossover ledger | `src/data/swarmCrossover.js` | **Keep and widen**: every item used in a run enters Adventure's catalogue |

Four systems remain in a player's head: **Scrap** (spend on the floor), **levels** (pick a card),
**stars** (open rooms and starting options), **the crossover** (what Adventure now sells).

- **Saves:** old Swarm profiles load; removed currencies are converted as above and stop accruing.
- **Tests that move:** every test pinning the removed shop, purse or hangar values. Rewrite or retire
  with the reason "superseded by `design/overhaul/04_SWARM.md` §5".

## 6. The room is a place you can see

**The biggest gap in Swarm** (`02` B1): the PLAY screen shows a lit factory floor with trusses,
conveyors, a furnace and panel banks; in flight the player sees black space, a nebula, rocks and flat
tan slabs. The room's walls, lanes, gates and machinery cannot be read. The key art is the target —
**the game must look like its own menu.**

### 6.1 A run happens in its own space

A Swarm round today runs inside the Helios sector (lead note 2026-11-15), and campaign life leaks in:
the AFTERMATH card, Helios ships counted as hostiles, Contract 47-A on the pause screen, a bot chasing
Helios traffic 16 k u away (`02` B18). Whack-a-mole gating (SWARM-LEAK-01, FIX-05) treats symptoms.

- **Requirement:** no campaign entity, notice, objective, count or voice exists in a run. A census at
  round start lists only run-spawned bodies and the arena set.
- **Constraint:** INV-08 measured that a clean-world rebuild must not add load time (the Swarm-only
  load tax was 28.7 s). The implementation belongs to the engine owner (`10_ENGINE.md` §3) within that
  budget; the Helios backdrop may stay as a sky.

### 6.2 Build the Foundry as a set

- **A deck under the fight.** The play plane sits above a lit factory floor 40–90 WU below it —
  plating, rails, conveyors carrying crates, the furnace mouth glowing and **lighting the deck around
  it**, pools of work-lamp light. It is scenery for light to land on, not collision.
- **Walls you can read.** The hard banks rise from the deck to the play plane with lit edges and
  hazard paint; bodies bounce off what the player can see.
- **Gates.** Each gate is a lit frame with a door that opens a second before arrivals.
- **The floor is legible from across the room.** Pads sit under their own lamps with a price sign
  readable at the default zoom; the freight lane has amber lane lights and a horn (A01-02).
- **Paid pads wait for a choice.** The nearest reachable offer shows its price and any equipment
  it will replace. Use Interact to select that offer and fly across its pad while selected. Ordinary
  transit leaves the loadout and purse alone. Scrap still collects on contact.
- **One sun** for the room (a high shop lamp) casting the shadows of bodies onto the deck (`07` §2).
- **Then the other arenas**, one at a time (doc 15), each with its own set and its own hazard light.

### 6.3 The camera in a run

- The player's ship is at least **3 % of the frame width** at the default zoom and always the
  brightest-rimmed body on screen (`07` §6).
- At least one wall of the room is in view most of the time, so the player knows where they are.
- Speed still opens the camera (FEEL_CONTRACT §C).

## 7. The front door

- **New pilot.** Title → Swarm → Launch. Offer **Choose ship & gun** beside the quick start. Put the fitted model on the turntable and keep its gun on the same mount in flight. The first visit needs no room or difficulty decision. Remember a pilot’s chosen fit for each hull.

- **Gone from the front:** the match-setup page's four modes, four purses, nine arenas, zone, weekly
  challenges and "seed, perks, hangar & records" (`02` A5). Gauntlet, Foundry Block, Daily, Practice
  and records live behind one **More** button.
- **Copy:** no "pressure %", no "Armory every round · Refit & boss every 10/5", no "Crucible" on any
  player-facing string.

## 8. Run Over — the screen that sells the next run

Today (`02` B17): strong bones, buried under ledger prose and unknowns. Rebuild to doc 19's sentence:

1. **Kiln's line** — eight words, about what you did.
2. **What killed you, named and shown:** the kind, the direction, a still of it. "Unknown weapon fire"
   and "?" hit bars are defects: the damage owner must always know its source.
3. **Your best moment in one sentence:** *"You put a Bruiser through the furnace door."*
4. Round, kills, best chain, time — big.
5. **Your build in one line:** *"Hummingbird — Rigger 9 · Gunner 4."*
6. **Again** (Enter) — back in round 1 inside 5 s. Then Change ship, Main menu (the Swarm Hangar is cut, section 5).

**Delete:** "5 cr banked into the hangar — the bounty now stands at 15522 cr", faction names on Swarm
enemies, "Converged on Starter loadout", "No draft taken".

## 9. What a run leaves behind

Stars open arenas and starting options. Records go on Berth Boards in Adventure towns. Every item used
enters Adventure's catalogue with where to get it. Tonnes moved count toward Rope Class. Kiln's Dares
and the Nightly (doc 17 §5) come after the Course is winnable. Nothing makes the next run statistically
stronger.

## 10. Rounds one to ten must sing

The Course is written (doc 12) and cast (C01-04). The checks:

- Round 1 puts something in the player's hands to throw; the freight lane runs by round 4 with Wasps
  on both sides; Iron Maw at 5 has its trick; the room changes at 10.
- Every round's name matches what the round *is* (doc 12 name test).
- The director looks at rounds 1, 3, 5, 7, 10 with a real pilot before any later round is touched.

## 10A. Director's pass · 20 December 2026

A review of the run against this page found the bones right and the payoffs missing: a run has few
peaks, nothing tells a pilot they were clever, and dying changes nothing about the next run. Each
part below names its jobs in [the work list](../../plans/first-hour/fh2-jobs.json). How to add a card,
a round, a boss or an unlock is fight recipes 1 to 11 in [the build recipes](../../docs/BUILD_RECIPES.md).

### 10A.1 The first three minutes

- **Round one opens on the fight.** No bet, no panel, nothing over the room before the pilot has
  moved. Kiln's bet moves to the breath after round one: one line under the round plate, one key to
  take it, for example "No hull hits next round. Double Scrap." A bet won doubles that round's Scrap.
  A bet lost costs nothing. (PLAY-OPEN-QUIET)
- **A new pilot starts on the standard difficulty** with the normal stake. The ten Wasps are the round's cast. Use the approach and second rush above. (PLAY-FIRST-STAKE)
- **The first level-up lands at the fifth kill of round one.** It banks without a pause and is taken
  in the breath, so something has changed by the second fight. Today two picks arrive together after
  the round. (PLAY-FIRST-PICK)
- **One thing to try per round**, shown beside the thing it is about, gone the moment it is done.
  (PLAY-TEACH-BY-DOING)
- **The first Dart arrives alone and slowly**, with double fuse time and no escort for six seconds,
  so a pilot can learn that a bomb ship is ammunition: "[rope] it. Swing it into them." (PLAY-FIRST-DART)
- **What the glass says is true.** The round, the ships left and the Scrap match what the simulation
  holds. (SIM-ROUND-HONEST)

### 10A.2 Cards

- **No pick is only a number going up.** The last rank of every stacking card adds something the
  pilot can do or see. (CONTENT-CARDS-DO)
- **Pairs are new verbs.** Two cards held together name a combination and change behaviour, the way
  the best run games do it. (CONTENT-DUO-CARDS)
- **The hand shows what you have, what you gain and what you pass up.** A build strip above the cards
  states three or four facts about the live ship in plain words, with no multipliers. Focusing a card
  lights the fact it changes. (FX-CARD-MOMENT-WHOLE)
- **Card words follow the voice:** one line that says what changes in the hands. (CONTENT-CARD-WORDS)
- **Each power has its bends**, and a relic in Adventure grants the same bend a legendary grants
  here: build it once, grant it two ways. (CONTENT-POWERS-WHOLE, `05` section 9A.1)

### 10A.3 Peaks

- **A boss arrives like the main event.** Two seconds, skippable by any input: the room lights drop
  a third, the boss's name on stencil plate with one line of billing, its four-note figure, lights
  up. Control never leaves the pilot. No screen shake. One bar at the top, notched at each phase
  boundary read from the boss's own phase table. (PLAY-BOSS-ENTRANCE)
- **Kill a boss and its weapon is yours for the next round.** The hook at boss scale. The Yardmaster's
  crane hook grabs and flings the nearest heavy. The Iron Maw's intake swallows small ships and spits
  them as shot. The Foreman's mirror plate returns the next thing thrown at it. (CONTENT-BOSS-SPOILS-FIGHT)
- **The last kill of a round is held for a breath:** 0.35 seconds at quarter speed on the killing
  contact, drawn only. A boss's death is held 0.9 seconds while the hull splits along its real seams.
  The simulation never pauses and the pilot keeps control. (FX-LAST-KILL-BEAT)
- **Beat a round the clever way and the game says so and pays.** Each named round has one flourish, a
  plain test over facts the round already knows, a line of six words or fewer in the past tense, and
  a tenth of the round's pay. One stamp in the breath. (PLAY-TRICK-RECEIPT)
- **The room watches.** Gallery lamps run a wave of light along a chain, longer for a longer chain. A
  near miss draws a gasp and a spark off the hull, and Run Over counts close calls. Small figures of
  light on the freight platform scatter from a pileup and come back. (FX-ARENA-REACTS)
- **What you hold is a shield.** A roped or carried body blocks shots and beams until it breaks. A
  held live enemy takes the hits meant for the pilot. (SIM-HELD-BODY-BLOCKS)

### 10A.4 Rooms and casts

Each room has its own cast and its own law, so the Foundry, Lagrange and Cryo play differently, and
rounds 16 to 30 are not rounds 6 to 15 with bigger numbers. (CONTENT-ROOM-CASTS, `review-late-rounds`,
`review-other-rooms`.) Missiles join the cast, and every tool has an answer to them (`03` section 12).

### 10A.5 Between runs

- **Run Over, in this order:** Kiln's verdict in eight words. What killed you: name, bearing, a still.
  Your best moment, with a replay on request. Your build as a sentence: "Hitch · Bounce 3 · Firestorm ·
  Wrecking Ball". Then Again, which is the default and always wins over a replay; Change ship; Main menu.
- **One thing unlocks per run and is shown as an object:** "New in the Crate: Tumbler." An unlock
  widens the pool and never adds power: a gun for the floor Crate, a legendary for the deal, a hull, a
  room, a starting card. The first eight are ordered so each of a new pilot's first eight runs opens
  something to try.
- **Rooms are earned.** The Foundry is open. Lagrange opens on the first Iron Maw kill. Cryo opens on
  the first clear of round 15. A locked room shows its picture and its one-line law.

Jobs: PLAY-BETWEEN-RUNS, STRUCT-SWARM-LEFTOVERS, the `review-after-the-round` and `review-card-deal` groups.

### 10A.6 Cut from Swarm

The Swarm Hangar, Fortify and the older Boss Circuit are cut and their code is deleted. Section 5's
table already says why. Nothing persistent is bought between runs.

## 11. Done when (the Swarm bar)

1. PLAY leads straight into round 1's fight; the first throw arrives at a moment the player chooses
   and can read, not after a wait.
2. A stranger plays three runs, wants a fourth, and describes three different builds.
3. A gun-only build and a room-only build both win at Fair; the room build wins faster and richer.
4. The spending test (doc 12): ≥ 6 floor purchases in a ten-round run, all made by flying.
5. The census finds no campaign artifact in a run.
6. Round 20 holds 60 fps on the owner's laptop, preset low.
7. Every screen in the run passes the fresh-eyes look at 1280×720 and on a phone.
8. The owner ticks the card five out of five.
