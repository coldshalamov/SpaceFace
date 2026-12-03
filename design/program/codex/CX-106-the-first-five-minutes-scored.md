# CX-106: The first five rounds, scripted second by second. Five lessons, each one the easiest way to win, ending in a boss you feed

Chunk: C/D/I · Wave 3 · Director's cut · 2026-12-02 · Track B (order: `PRIORITIES.md`) (after CX-019, CX-181, CX-182, CX-018, CX-010)

Owners: `src/data/swarmCourse.js` (names, briefs), `src/data/swarmCourseCast.js` (casts, entrances; rounds 1-10 are
composed recipes), `src/data/foundryHall.js` (the room; CX-181), `src/data/swarmFloor.js` (floor shops),
`src/systems/swarmSafety.js` and `src/systems/waveMaterialization.js` (arrivals), the teaching layer (CX-057), the
Swarm bot (CX-007). Adventure's sheet at the bottom is unchanged and waits below the line.

**This replaces the 2026-12-01 "toybox" positions**, which used a hall that no longer exists (a start at `(0, -260)`
and a gate at `(1100, 0)`). The room is CX-181's. The rounds are the shipped rounds, re-staged.

**Wreck** in this plan means the hulk a kill already leaves (`src/systems/aftermathWrecks.js`). It is not a new
kind of body. CX-018 gap 2 makes it throwable.

## Why
The owner: "the Swarm mode to really be the addictive slam-bang that everyone plays at first." A stranger decides in
minutes. Today round 1 is ten specks on an empty floor, the room never kills anything (room-kill share: 0%), and the
run ends against a boss a perfect robot cannot beat.

## The shape: five rounds, five lessons

A lesson is never a sentence. It is a situation in which the verb is the easiest way to win.

| Round | Name (shipped) | The lesson | How the situation teaches it |
|---:|---|---|---|
| 1 | Doors Open | **Rope it and throw it.** | The first kill leaves a wreck at your feet with the latch prompt on it. Three Wasps stand in a row in the door's light. |
| 2 | Second Helpings | **Scrap buys the room.** | A gun pad lights beside you in the breath. Then packs come from two sides: the gun holds one, you bowl the other. |
| 3 | Hot Potato | **Their bomb is your bomb.** | One Dart steps out alone, slowly, lamp blinking. Rope it. Throw it home. |
| 4 | Mind the Gap | **The room kills for you.** | Two rivers of Wasps converge past the start press. One Shove puts four of them under the hammer. |
| 5 | Iron Maw | **Feed it everything.** | CX-113. Wrecks, slugs, rocks, live Darts: all of it goes in the jaw. |

## Before first control

- **Setup screen.** Strong as shipped (bench shot `crucible-door`, today's tree, 1280×720 and 1920×1080): gun, arena,
  difficulty, a turnable hull with its stat panel, one large `Launch round 1`. Keep the layout. Two exact fixes:
  1. **A word where a number belongs.** The stat panel reads `Firepower 6`, `Toughness 5`, `Speed 6`, `Handling 5`,
     `Power level`, `Muscle 5`. `level` means "the three hulls are within a point here"
     (`src/ui/ship/shipStats.js`, the `level` flag). To a new player it reads as a missing value. In
     `src/ui/ship/shipSheet.js` (about line 141) print `stat.value` in every row. Where `stat.level` is true, keep a
     class on the number (rename `is-word` to `is-even`), draw it in the muted ink (`--dp-ink-mute`), and give the
     row the tooltip and `aria-label` `Power 5 of 10. The same on all three hulls.` The ship sheet is shared: shoot
     `crucible-door`, `new-game` and `station-shipworks` and check all three.
  2. **The hull stands in front of a rack at 1280×720.** At 1920×1080 the hull has open floor behind it. At 1280×720
     the same stage puts a two-storey rack gantry directly behind the hull, and the silhouette is lost in the
     truss. Find the owner of this stage's camera (start at `src/ui/screens/stageHull.js` and the `crucible-door`
     scene in `src/render/uiStage.js`) and frame it so that, at both sizes, nothing taller than the hull is within
     one hull-length behind it on screen. Check by opening both shots.
- **The wait.** From the launch press to first control is CX-002's number (≤ 5 s). Today the veil holds 46 s on the
  owner's chip. CX-002 fixes that by cooking the Foundry while the title and the setup screen are up; nothing in this
  plan may add to it.

## Round 1, Doors Open (times from first control; `swarmCourseCast.js` round 1: 3 Wasps, then 7, gatehouse)

| Time | On the glass | Sound | Rule |
|---:|---|---|---|
| 0.0 | You have control. The hall is dark except the hearth's dull grate below you and the fire layer. | A low room tone; the hearth ticking | Control is never withheld |
| 0.0-1.2 | **The house lights come up**, bank by bank, from the far wall toward you (CX-181 dial `a`). The first screen appears (CX-181 §1): the gatehouse at the right edge, pallets and rocks on the left, the start press above you, the hearth's rim below. | A heavy breaker thrown; lamp banks thunking on, one per 0.2 s | — |
| 1.2 | Round plate: `ROUND 1 · Doors Open` and `Ten Wasps, one gate. Throw a rock.` (shipped). Kiln's roof board lights: `1`, ten lamps. Kiln says nothing in round 1. | The plate's soft machined click | ≤ 3 s on screen |
| 1.5 | The gatehouse lamps spin red. | A rising klaxon, quiet | `FOUNDRY_GATE_LAMP_S` 1.0 |
| 2.5 | The door grinds open. The wedge of furnace light crosses the floor toward you with **three long shadows** in it. | Metal on metal, 0.9 s | `FOUNDRY_GATE_GRIND_S` 0.9 |
| 3.4 | Three Wasps drift out, side by side, 60 WU apart, and **hold** in the light, engines idling. | Three small engines | Calm until touched (R11), shipped |
| 3.4 | One callout on the nearest slag rock: `RMB / F · Latch`. | — | One callout only (CX-138) |

**The fuse. Whatever the player does first, something physical happens within 5 s:**

| First act | What happens |
|---|---|
| Shoots a Wasp | It dies in 2-3 hits and leaves a wreck (CX-018). The callout jumps to the wreck. The other two wake and begin fly-by passes. |
| Latches a rock or a pallet | The Line snaps taut; the word `TOW`. The shipped dashed path (CX-010) shows where the body will meet them and turns gold when the window opens. A release bowls through them: `Pile-up 2` or `Pile-up 3` (CX-018 gap 3). |
| Presses a power | Shove flings the three back through their own door; Pull heaps them; Plow gathers the slag rocks. Each is funny at once. |
| Boosts at them | A ram at 55 WU/s or more is a `solid` blow (`masslineImpacts.js`): the Wasp tumbles (CX-013) into the gatehouse wall. |
| Nothing, for 8 s | The seven arrive anyway (next row). |

| Time | On the glass | Rule |
|---:|---|---|
| when the three are touched, or 8 s after they appear | **The river under the hammer.** The other seven pour out of the gatehouse in a river that loops up the screen past the start, **through the start press's throat** (the throat runs up and down the screen; CX-181 §1). Release them on the tick that puts the third Wasp of the river inside the throat on a stamp. It is stamped flat: a press print on the floor (CX-182), slag, one roof-board lamp goes dark. | The one authored exception in the run. It is the room's own advertised cycle (R11, CX-012). It is uncredited and pays nothing |
| after | Six Wasps and whatever is left of the three make fly-by passes. Wrecks pile up among the rocks and pallets of the start court. | — |
| last kill | **The vacuum (CX-018 gap 4: drawn only; the pay is the shipped sweep)** (see The breath). | — |

Target length: 60-80 s.

## The room in rounds 1 to 5, as shipped (score the rounds against this room)
From `swarmArenaPhase` in `src/data/swarmMode.js`. **Step 1 of scoring:** print the phase and the toys of rounds 1 to
5 from a seeded run. An authored act row can override the cycle (`src/systems/survivalWavePlanner.js`, about line
785); if one does, correct this table before scoring.

| Round | Phase | What the room adds |
|---:|---|---|
| 1 | `loose_plate` | Up to 8 opening rocks and the 4 court pebbles. Nothing in the room is hostile. The start press bites from 12 s (CX-181 §2) |
| 2 | `furnace_active` | A solid furnace core, radius 34, on the hearth, and a push field of radius 430 around it. **The field reaches the start.** Room fields wait 4 s before they switch on. The first wall gun |
| 3 | `shutter_slow` | Two moving shutters, 230 WU either side of the centre, across the lane. They stop shots and bodies. A wall gun |
| 4 | `shutter_lane_close` | Up to 4 mines at the mouth of the arrival lane. The freight line's first train at 20 s, then every 40 s, 1,420 WU up the screen from the start |
| 5 | `boss` | The furnace core and its push field again, with the Iron Maw |

Two things follow. In rounds 2 and 5 the furnace bends every throw that passes near the hearth, so report the bot's
throw-hit rate for those rounds by themselves. And no round's description below may promise an empty floor where
this table puts a machine.

## The breath (after every round)
**What the gap is in the code (2026-12-02):** 0.75 s of cleanup and a 1.5 s round intro, about **2.25 s** when no
pick is banked. With a pick banked, "Pick one" opens and the game is paused until it closes. (`SWARM_BREATH_TICKS`,
4 s, is a different thing: a pause between groups inside a round.) **Keep those lengths.** So nothing in this
section may ask for more than 2 s of a player's attention unless the cards are up, and a pad that glows in the gap
stays lit and buyable through the first 10 s of the next round.

| Time | What |
|---:|---|
| 0.0 | The last kill's chunks fly 1.5× as far. The house lights swell 15% for 0.6 s. |
| 0.0-1.5 | **The vacuum (CX-018 gap 4: drawn only; the pay is the shipped sweep):** every scrap piece in the room streams to the player. Each arrival ticks, and the tick rises one semitone per piece up to an octave, then holds. |
| 1.5 | If picks are waiting, the LV chip is pulsing and the "Pick one" screen is offered now (CX-144). It never opened by itself during the fight. |
| 1.5 → | Floor shop pads that the player can afford glow (`swarmFloor.js`). The frame tightens to Rest (CX-019). |
| any time fewer than 4 throwable bodies lie within 400 WU of the start | **The crane restocks.** A hook's shadow crosses the floor, grows, and sets a pallet or two slag rocks down inside the start court with a clank. Nothing appears from nowhere (CX-004). **Shipped today:** `swarmArena.js` tops loose rocks up to 14 (cap 20) at each wave start and seeds at least 3 pebbles in round 1. Keep that rule and its numbers; the crane is how the top-up is shown, and this row only adds the mid-round trigger. |
| end | The shipped breath length and ready rule stand. |

## Round 2, Second Helpings (`'Two gates. Let the wall gun work.'`; 5 Wasps front, 5 rear, 12 ticks apart)

- In the breath before it, the nearest wall-gun pad to the start glows and its price is no more than round 1 pays.
  Flying over it buys it: the gun rises out of the floor on a column, turns once, and settles facing the nearer door.
- Kiln (shipped): `Second helpings, darling. Mind both doors.`
- Both doors do the lamp-and-grind reveal. The bought gun opens fire on the pack on its side. Its tracers light the
  floor. The player has one pack to deal with and a floor full of round 1's wrecks.
- If the player did not buy the gun, the round is harder but the same: nothing is withheld, nothing is explained.
- Teaching card, once, if no throw has happened by 20 s into the round (COPY.md, CX-057): the Line's card.

Target length: 60-80 s.

## Round 3, Hot Potato (`'Catch the dart. Throw it home.'`; 1 Dart alone, 3 + 3 Wasps, 3 Darts at tick 252)

- Kiln (shipped): `Hot potato. Hands quick, heart quicker.` At the round's start she also names the player's style
  so far, one line (CX-068).
- The debut Dart comes through the gatehouse **alone**, at half its normal speed for its first 4 s, lamp blinking
  slowly, straight at the player. The callout sits on it: `RMB / F · Latch`.
- **Decided, for every Dart in the game:** a Dart on the Line cannot go off. Its fuse lamp turns from red to the
  Line's cyan while held. After release it arms in 0.25 s and bursts on its first contact. A held Dart is the safest
  thing in the room and a thrown one is the most dangerous.
- The six Wasps arrive in two rivers of three. A Dart thrown into a river is the first big blast of the run:
  `Pile-up 3` or better (the shipped word, CX-018 gap 3), a scorch 140 WU across that stays all run.
- The three later Darts come in an arc. By then the player knows what they are.

Target length: 70-90 s.

## Round 4, Mind the Gap (re-staged for the Foundry: the gap is the press)

- **Check first.** Run the Swarm bot through round 4 and log the distance from the pilot to the freight line
  (`FOUNDRY_FREIGHT_LANE_Z` is 1,680; the start is at z = 260). If the line is within 400 WU of the pilot for more
  than a third of the round, the shipped round already works: keep its words and skip the changes below. The
  director's reading of the hall is that the line is about 1,400 WU from the fight, so the shipped brief describes
  something the player cannot see. That would date from 2026-11-30, when the hall was enlarged.
- **Change the brief** in `swarmCourse.js` for the Foundry (`helios_core`): twist `'The press kills for you. Mind the
  gap.'`, question `'Mind the gap. It bites both ways.'` (the shipped question, kept). The freight line still starts
  running this round as shipped, but it is 1,400 WU away; its own lesson is round 12, Delivery.
- **Change the answer line** in `swarmCourseCast.js` round 4: `'Shove the pack into the press'`.
- Staging: the two rivers (4 Wasps + 1 Zealot; 5 Wasps) enter from the two partition doors up-screen and converge on
  the start along paths that pass within 120 WU of the start press, one on each side of it.
- Teaching card, once, when four or more enemies are within 220 WU of the player and no power has been cast this
  run: Shove's card (COPY.md, CX-057) with its key.
- Put the pack between the pilot and the press so Shove pushes them through the throat. With the stamp every 1.9 s and 0.32 s
  lethal, two or three die under it and the rest tumble into the far ingots. Each credited press kill pays 2.5×.
- Pull at the throat and Pin under the ram both work. Do not hint them. Let them be found.

Target length: 70-90 s.

## Round 5, Iron Maw
CX-113. It comes out of the gatehouse, jaw first.

## The beat sheet (novice persona, median of 20 seeded runs, times from first control)

| Beat | Threshold | Today |
|---|---|---|
| The door reveal completes with shadows in the wedge | ≤ 4 s, 100% | not built |
| First latch-and-release | ≤ 20 s in ≥ 70% | — |
| The room kills one in view (the river under the hammer) | ≤ 30 s, 100% | 0% |
| First kill by thrown mass | ≤ 45 s in ≥ 70% | — |
| Round 1 cleared | 60-80 s | — |
| First floor shop bought | by the end of round 2, ≥ 60% | — |
| A `Pile-up 3` or better seen | by the end of round 3, ≥ 50% | — |
| First power cast | by the end of round 4, 100% | — |
| A credited press kill | in round 4, ≥ 70% | 0% |
| Room-or-throw share of kills, rounds 1-5 | ≥ 50% | 0% |
| Iron Maw reached | ≤ 5:30 | reached; not beaten |
| Iron Maw beaten (ordinary pilot) | ≥ 60% | 0% |
| The novice does not die before round 4 | ≥ 90% | — |
| Throwable bodies within 400 WU of the player, sampled each second | ≥ 2 in ≥ 95% of samples | — |

## Build
1. The beat harness: `node scripts/beat-sheet.mjs --door=swarm` runs the novice persona 20 times and writes each
   row's median and rate to `.devshots/codex/CX-106/beats.json`. If the script exists, extend it to these rows. CX-080
   adds it to the daily scoreboard. Record **today's** column before changing anything.
2. Round 1: the three-in-the-light hold (shipped), the callout rules, the river under the hammer.
3. The breath: the vacuum (CX-018 gap 4: drawn only; the pay is the shipped sweep), the crane restock, pad glow.
4. Round 2's pad pricing and gun rise. Round 3's lone slow Dart and the held-Dart rule (sim change: re-record the
   golden). Round 4's brief, answer line, routing and card.
5. One filmstrip per round, 12 frames, at the play camera, on the owner's laptop. One sentence per frame.

## Don'ts
- No text tutorial, no pause, no arrow pointing at anything, nothing that cannot be skipped.
- No second callout on screen. No Kiln line in round 1.
- Never make a lesson mandatory. A player who shoots everything still clears rounds 1-4.

## How this was chosen
- **Diverge:** (A) a cold open mid-fight; (B) a tutorial gauntlet; (C) a watch-then-do by an ally; (D) the first
  round as a toybox; (E) five rounds as five situations.
- **Chosen:** E, with D as round 1 and one line of C: the room shows itself: the start press stamps its empty bed in plain view, lamps blinking, before anyone is under it.
- **Anchor:** *Portal.* Each early chamber is one idea, and the chamber is built so that the idea is the first thing
  that works. Nobody is told anything.

---

## Adventure: the beat sheet (unchanged from 2026-12-01; below the line in PRIORITIES)
| Time | Beat | Target |
|---|---|---|
| 0:00-0:10 | Undock into a lit, busy Reach: traffic doing work (CX-091), Helios sunlit (CX-042) | ≥ 4 work signatures in view |
| 0:10-1:00 | The opening rock lesson: latch, swing and throw the yard's loose rock into a target crate | first throw ≤ 60 s |
| 1:00-2:30 | Fly to Helios: the lane boost (CX-097) and one road-cast sighting (CX-031) | something to do every 30 s |
| 2:30-3:30 | Dock: the clamps close, then the station screen (CX-042), with no black frame | dock ≤ 3:30 |
| 3:30-4:30 | Take the first job (one obvious offer) and undock | job accepted ≤ 4:30 |
| 4:30-5:00 | The road warns (ambushArmed) | warning shown ≤ 5:00 |

`node scripts/beat-sheet.mjs --door=adventure` measures it the same way.
