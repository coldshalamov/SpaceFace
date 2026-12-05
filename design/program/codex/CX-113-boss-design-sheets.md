# CX-113: Boss design sheets. Exact phases, telegraphs, timings, weak points and deaths for all six (implements CX-021)

Chunk: C · Wave 3 · Director's cut for the rules and Iron Maw · 2026-12-02 · Owners: the capital boss code (`src/combat/capitalBoss*`, `src/ai/combatDoctrine.js`), the Pit
champions from SWARM-BOSSES-1 (landed 2026-12-01: read its receipt), and CX-018's impact kit. The rule: **each boss
is beaten by its verb**. Guns alone deal ≤ 15% of its health per minute. Its verb opens a 6-10 s window of 5× damage.
**Telegraphs** are on the body (CX-015): lights charging, its pose, a short streak. All times are sim seconds.

## Director's rules for every boss (2026-12-02; these win over any sheet below that says otherwise)

1. **The verb is the best answer, never the only one.** Any thrown or towed mass that strikes a boss hurts it, by
   momentum (CX-177), anywhere on its hull. The boss's verb opens a window that multiplies that. Guns alone still
   deal ≤ 15% of its health per minute.
2. **Nothing is ever refused.** No boss spits a throw back, shrugs one off with a toast, or is immune without a part
   you can see being the reason. A throw that arrives outside the window still counts at ×1.
3. **The game agrees with what you meant.** A release aimed within 14° of an open weak point bends to it, and the
   arc on the floor turns gold before you let go (CX-010).
4. **A stuck fight un-sticks itself.** At 120 s of fight time the boss's weak point stays open until it dies. No
   round ever times out into a loss.
5. **Every boss arrives through a door reveal** (CX-181 §6), shadow first. Round 5 and round 10 use the gatehouse.
6. **The wreck stays.** A dead boss's halves are heavy real bodies that remain as terrain through the next round.
7. **No rings.** A weak point is a part of the body that glows. A pattern on the deck is paint or light on the deck.
8. **Proof.** A CX-007 pilot with ordinary aim (release error ±10°, reaction 250 ms) wins in ≥ 6 of 10 seeds. A
   perfect pilot wins in 10 of 10.

## Iron Maw (round 5): a furnace door with engines. Feed it.

**Director's cut · 2026-12-02.** This replaces both the plate-tearing sheet written on 2026-12-01 and the shipped
Swarm rule (`swarmMouth` in `src/data/encounters/capital-boss/iron-maw.js`; `trySwarmMawIntake` in
`src/systems/capitalBossEncounters.js`).

**What is wrong today.** The Maw takes damage only from a live Detonator Dart, thrown within a short time of its
release, into a circle 14.4 WU in radius (`radiusScale 0.24` × radius 60), during one recovery window. Any other body
is thrown back at the player with the toast "Iron Maw spat your throw back." Codex's pilot, with real input: 8
latches, 2 valid throws, 0 feeds, boss hull 5,917 of 6,000 after 75 s. The first boss of the game is a lock with one
tiny key. It must be a mouth that is fun to feed.

**The one-line fight.** It shouts, then its jaw drops open. Throw anything in.

### Body
`dreadnought_boss` on `ship_leviathan`, collision radius 60, mass 2,000. Its bow is a furnace door: two jaw plates
that hinge apart. Behind them is the firebox, white-orange, the brightest thing in the room when open. Two side
batteries with visible barrels. Do not change its mass or radius.

### Health is counted in bites
**Built (2026-12-02).** `mawBiteFor` in `src/systems/capitalBossEncounters.js` sorts a swallowed body into four kinds:
a live Dart, a pallet or plate, a ship or wreck (its key is `husk`), and a slug or slag rock. That matches the table
below. Check the four `open` values in `mawSpec.bites` against the right-hand column and list any difference in the
receipt; do not rebuild the sorter.

One bar, four segments (CX-138). Set the hull, armour and shield numbers so these hold, then never show the player a
raw number.

| What strikes it | Jaw closed (anywhere on the hull) | Jaw open, into the jaw (swallowed) |
|---|---:|---:|
| A wreck (a dead Wasp), thrown at ≥ 250 WU/s | 2% of the bar | **10%** |
| A slug (see below) or a slag rock | 3% | **14%** |
| An ingot pallet or a torn plate | 4% | **20%** |
| A live Detonator Dart | 6% | **25%**, and the jaw stays open 2 s longer |
| Guns | at most 15% per minute, total | the same |

- **The jaw target** is a disc of radius **40 WU** (was 14.4) centred 70 WU ahead of the hull's centre. A body counts
  as swallowed if any part of it crosses that disc while the jaw is open, at any speed above 80 WU/s, however it got
  there: thrown, towed, shoved, pulled, or knocked in by another body. The boss is beaten by the pilot's verb:
  a body on or released from the player's Line pays the full row, one shot into the jaw pays 0.35 of it, and drift
  pays 0.12 (lead ruling 2026-12-04).
- **A swallowed body is gone.** The firebox flares, the hull swells 6% and settles (drawn only, by the same squash owner as CX-018 gap 1), fire spits
  from the side seams for 0.4 s, and the bar drops. Never a spit-back. Delete that branch and its toast.

### The loop (sim seconds)
| Time | The Maw | The read |
|---:|---|---|
| 0.0 | A side battery begins to glow, barrel by barrel, 2.5 s (`tellTicks 150`, shipped) | Its side is a wedge of danger; the deck under the wedge takes a red wash from one of the live lights |
| 2.5 | Broadside: 20 kinetic in the wedge (shipped packet) | You are not in the wedge because you crossed its bow |
| 2.5 | **Three slugs** (spent shell cases: mass 20, radius 8, life 20 s) clatter to the floor inside the wedge it just fired into | The boss hands you ammunition by attacking |
| 3.0 | **The jaw drops open for 5.0 s** (set `recoverTicks` 300 for the two batteries in Swarm) | The firebox lights the floor in front of it. The alert line: `Jaw open — throw anything in` |
| 8.0 | Jaw shuts over 0.4 s | — |
| 8.0-10.5 | It turns at 0.3 rad/s toward you | — |
| 10.5 | The other battery begins its tell | — |

Port and starboard alternate. One broadside every 10.5 s. The first one is the weak sounding shot (6 kinetic,
shipped), so the first lesson costs little.

**Below half the bar** it adds the shipped Keelbreaker between broadsides: engines flare for 2.6 s, then it lunges
560 WU in a straight line. If the lunge ends against a press column, a pillar, a wall or its own earlier wreckage, it
is stunned for 4 s **with the jaw open**. The furnace core stands on the hearth in a boss round (CX-106's room table): a lunge that ends against it stuns the same way. The start
press and the hearth are both within 300 WU of where this fight begins (CX-181 §1). That is why they are there.

### Its company (shipped cast, kept)
Four Darts at once, one staged Dart at 335 WU with time to latch, four Wasps (`swarmCourseCast.js`, round 5). Every
one of them is food once dead, and a live Dart is the best food. While fewer than two throwable bodies lie within
500 WU of the player, one more Wasp comes through the gatehouse every 6 s. The player is never without something to
throw.

### Arrival
The round plate reads `ROUND 5 · Iron Maw`. Kiln: `Patience, darling. Let it shout first.` The gatehouse lamps spin
for 1.0 s, the door grinds for 0.9 s, and the wedge of light on the floor is almost entirely filled by one shadow.
Then the bow comes through the door, jaw first. The boss bar appears when its hull clears the door.

### Death
The last bite jams the jaw open. Fire runs along the keel seam from bow to stern over 0.8 s (light on the body and on
the floor under it, no screen effect). The hull splits along the keel into two halves that tumble apart (CX-013) as
real bodies of mass 600 each. They stay through round 6. Sixty scrap pieces fountain from the firebox and are drawn
to the player (the scrap flight, CX-018 gap 4). The house lights go to full for 2 s. Kill feed: COPY.md.

### Kiln (at most three lines during the fight; the two lines before it, round start and the intro beat, are shipped and do not count)
| When | Line |
|---|---|
| Round start | `Patience, darling. Let it shout first.` (shipped) |
| The boss intro beat | `Somebody feed it.` (shipped, `KILN_BOSS_LINES` in `src/data/swarmJuice.js`; keep it) |
| The first swallow | `Seconds?` |
| A live Dart swallowed (once) | `Spicy.` |
| Death (replaces the third if all three were used) | `Indigestion.` |

### Words to change (add to COPY.md; remove the old ones from the encounter data)
| Old | New |
|---|---|
| `Mouth open` | `Jaw open` |
| `Throw the Detonator into the ring.` | `Throw anything in.` |
| `Latch the Detonator, then throw it into the ring.` | `Latch something. Throw it in.` |
| `Use the opening to hit the hull.` | `Ram it while it is open.` |
| `Iron Maw spat your throw back.` | (deleted) |

### Build
1. Read `iron-maw.js`, `capitalBossEncounters.js` (`trySwarmMawIntake`, `canStartMawCast`, the supply admission) and
   `capitalBossGeometry.js` (`readIronMawMouth`). Write what each does today in the receipt.
2. Jaw disc radius 40, any body, any route in, no release-time rule, no spit-back.
3. The bite table as data. Tune hull, armour and shield so the table holds; test each row.
4. Slugs on each broadside. The food guarantee. The 120 s rule.
5. Keelbreaker stun against solids; the hearth bite.
6. Arrival through the gatehouse; the death split; the halves persist into round 6.
7. Re-record the sim golden (this changes the sim) and say so.
8. Ten seeded runs each with the ordinary pilot and the perfect pilot. A 12-frame strip of one whole loop and an
   8-frame strip of the death. One sentence per frame.

### Targets
| Target | Measure |
|---|---|
| The ordinary pilot wins ≥ 6 of 10; the perfect pilot 10 of 10 | `.devshots/codex/CX-113/iron-maw-runs.json` from the CX-007 Swarm bot started at round 5 |
| Median win time 60-90 s for the ordinary pilot; never over 150 s | the same file |
| ≥ 3 swallows per win; 0 spit-backs exist in code | the same file; a grep |
| Each bite row within ±1% of the bar | sim tests |
| The jaw-open frame: the firebox is the brightest region on screen and lights the floor before it | the strip, opened |

### How this was chosen
- **Diverge:** (A) a precision feed with one right ammunition (shipped); (B) tear plates with the Line, then shoot
  the core (the 2026-12-01 sheet); (C) a mouth that eats any mass; (D) a pure ram fight; (E) kill it with the room.
- **Chosen:** C as the spine, with E as the second half and B left in as a bonus for a player who finds it (a torn
  plate is simply a 20% meal).
- **Anchor:** *Katamari Damacy.* Everything in the room is the same kind of thing, something to be taken up, and the
  joy is that nothing is refused. The Maw is the hole you roll it all into.

## Corsair Wing (round 10): teaches Pin
- **Body:** two fast raiders, Port and Starboard, at 40% of a capital's health each.
- **Behaviour:**
  - they strafe in mirrored arcs and swap sides every 8 s;
  - each fires twin lasers, telegraphed by a 0.8 s wing-light chase.
- **The verb:**
  - Pin one: the other breaks off to rescue it, flying a predictable straight line to its partner for 4 s, and takes
    5× damage while rescuing;
  - a thrown or towed partner hitting the other stuns both for 2 s.
- **Death:** the first kill makes the survivor enrage (+30% speed, no new attacks). The last kill shows both wrecks
  tumbling into each other if they are within 400 WU.

## Mirrorjaw Foreman (round 15): teaches Shove and Pull (baiting)
- **Body:** a medium heavy with a mirrored dish jaw.
- **Behaviour:**
  - 3 s after you use a power, it uses the same power from its own position (Pull, Shove, Pin, Bomb or Plow
    equivalents);
  - it lays mines in a ring pattern. The ring is laid flat on the deck, as an arc of mines, not a drawn ring.
- **The verb:**
  - bait it: Pull near its mine field, and its copy Pulls itself and the mines together;
  - its own mines deal 5× to it;
  - Shove its mines back at it.
- **Telegraph:** before copying, its jaw dish glows the copied power's colour for 2 s (CX-052 colours).
- **Death:** its mines chain across its hull, and the dish cracks.

## The Yardmaster (round 20): teaches the room
- **Body:** a command tug fused to the arena's control crane.
- **Behaviour:**
  - it drives the arena's machines: crushers stamp in its chosen pattern, conveyors push, saws cycle;
  - it hides behind machinery and is untargetable by guns from the front;
  - its machine patterns are telegraphed by warning lights on the machines 1.5 s ahead.
- **The verb:**
  - throw or tow bodies into its machines while they are under its control: each machine hit by a thrown body jams for
    6 s and exposes the Yardmaster's cab (5×);
  - lure it over a crusher it is about to stamp, and it takes its own hit.
- **Death:** the crusher it is driving takes it. Its cab is flattened (the Press moment, CX-105 #12).

## The Anvil (round 25): teaches Plow and mass
- **Body:** a stationary fortress, counted as a two-body threat in the pressure contract (CX-021 ruling).
- **Behaviour:**
  - bullets bounce off its front (it is immune from the front 120° arc);
  - it fires slow, heavy shells that become physical rocks when they land (ammunition for you);
  - every 15 s it slams, a shockwave on the deck (a surface wave, no ring) that pushes light bodies away.
- **The verb:** Plow gathers 10+ rocks into a wall. A rock wall hitting its flank at speed deals heavy damage scaled by
  mass. 20 rocks bury it (the moment).
- **Death:** it caves in under the rocks, its lights dying in sections.

## The Forge Regent (round 30): everything
- **Body:** the Forge's core machine, three phases.
- **Phase 1:**
  - armour plates (the Iron Maw lesson);
  - escorts in a Corsair pair (the Pin lesson).
- **Phase 2:**
  - it copies powers (the Mirrorjaw lesson);
  - it drives the arena's machines (the Yardmaster lesson).
- **Phase 3:**
  - frontal immunity, and a rock storm it creates (the Anvil lesson);
  - the arena's lights die except its core (`lights-out`).
- **The finish:** throw any body into its exposed core (the last 10% takes thrown bodies only).
- **Death:** the Forge overloads in three timed light bursts on the core (never full-screen), and the arena lights
  return in sections. Then the CX-108 ledger room, in Adventure context only. In Swarm, the run is won: the Run Over
  screen with `Run won` (COPY: the round plate uses `Production halted.`).

## Build
For each boss: phases as a deterministic state machine, a test per phase transition and per verb window, a
guns-only bot test (it must take over 8 min or fail) and a verb bot test (under 3 min), plus a 12-frame death
filmstrip.

## Targets
CX-021's targets, per boss.
