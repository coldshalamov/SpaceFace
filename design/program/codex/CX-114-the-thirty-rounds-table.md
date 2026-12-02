# CX-114: The thirty rounds, decided. Name → twist → cast → gates → the moment (the lead's table; Codex implements, never redesigns)

**Director's note · 2026-12-02:** rounds 1 to 5 are scored by CX-106 and are protected (`LEAD-ANSWERS.md`, CX-020). The Foundry’s round-to-phase cycle ships in `swarmArenaPhase` (`src/data/swarmMode.js`): round 1 `loose_plate`, 2 `furnace_active`, 3 `shutter_slow`, 4 `shutter_lane_close`, 5 `boss`, 6 `absorbent_screen`, then repeating with every fifth round a boss. Keep it.

Chunk: C · Wave 3 (implements CX-020 exactly; CX-089 scales the counts by difficulty) · Owners: `src/data/swarmCourse.js`
(the names are fixed), `src/data/swarmCourseCast.js`, `src/data/swarmTwists.js`, the survival wave planner, and CX-028's
roster

The names below are the game's own (from `swarmCourse.js`). Keep them. Counts are Normal difficulty; CX-089 scales
them. **"The moment"** is what the round's composition must make likely: CX-007's bots must see it in ≥ 3 of 10 runs, or
the layout gets the setup it needs (rock placement, gate timing). The plate line comes from COPY.md (by twist) or the
boss arrival.

| # | Name | Twist | Cast (kind × count) | Gates | The moment |
|---|---|---|---|---|---|
| 1 | Doors Open | none: the toybox (CX-106) | Wasp ×8 in pairs | east gate only | the rolling rock flattens a Wasp pair in view in the first 15 s |
| 2 | Second Helpings | none | Wasp ×12, Raider ×1 | east + north | first throw kill: a rock into a pair |
| 3 | Hot Potato | `hot-potato` | Wasp ×12, Bruiser ×2 | east + west | the bomb thrown back into the pack that passed it |
| 4 | Mind the Gap | `mind-the-gap` | Raider ×6, Wasp ×8 | north + south (across the gap) | a Raider knocked into the gap |
| 5 | Iron Maw | boss (CX-113) | Iron Maw + Wasp ×6 escort | the boss gate (the north mouth) | a plate torn off with the Line |
| 6 | The Charge | none | Bruiser ×6 in two lines, Wasp ×6 | west, staggered 6 s | two Bruisers ram each other when you sidestep |
| 7 | Long Shots | none | Lancer ×4 behind cover, Wasp ×10 | far east, high | a thrown rock breaks a Lancer's charge |
| 8 | Breadcrumbs | none | Mine-Layer ×3, Wasp ×10 | the scrap trail leads to the south gate | Shove sends a mine field back into its layer |
| 9 | Tug of War | `magnet-storm` | Bruiser ×4, Wasp ×12 | east + west | a tug-of-war with a Bruiser won by a reel and a release |
| 10 | Corsair Wing | boss (CX-113) | Corsair pair + Raider ×4 | north + south together | the pinned raider towed into its partner |
| 11 | The Umbrella | none | Tender ×1 shielding Wasp ×12, Bruiser ×2 | west | the Tender ripped out of its pack by the Line |
| 12 | Delivery | `convoy` | freighter ×1 + escort Raider ×6 | the freighter crosses east to west | an escort Raider rams its own freighter after a Shove |
| 13 | Lights Out | `lights-out` | Wasp ×16, Lancer ×2 | all four, dark | Wasps read only by their muzzle flashes; a rock kill in the dark |
| 14 | Pinned Down | none | Warden ×2 linking shields over Wasp ×12, Lancer ×2 | north | Pin the linking Warden and the shield drops |
| 15 | Mirrorjaw Foreman | boss (CX-113) | the Foreman + Mine-Layer ×2 | the south mouth | the Foreman Pulls itself into its own mines |
| 16 | Rush Hour | none | neutral hauler ×3 crossing in lanes, Wasp ×16 | the lanes cross the arena | a hauler towed through a Wasp pack |
| 17 | No Small Change | `only-room-pays` | Wasp ×14, Bruiser ×4 | east + west | a crusher kill of two at once |
| 18 | Highway Robbery | none | Raider ×8 that grab your scrap pickups and flee | all four | a thief yanked back by the Line |
| 19 | The Law | none | Customs Cutter ×3 (calm until fired near), Raider ×10 | Cutters north, Raiders south | pirates lured into the Cutters' fire |
| 20 | The Yardmaster | boss (CX-113) | the Yardmaster drives the machines, + Wasp ×8 | the yard gate | the crusher he is driving takes him |
| 21 | The Wall | none | Bastion ×5 in a shield wall advancing, Wasp ×10 | west, as a line | the wall broken by a ploughed rock avalanche |
| 22 | Chain Gang | none | Wasp ×12 tethered in threes, Bruiser ×3 | east | one chain swung around a pylon, taking the whole chain |
| 23 | The Choir | none | Point-Defense screen ×3 (flak on bullets), Wasp ×16 | north arc | a thrown body through the flak kills a screen |
| 24 | Everything Must Go | `rock-rain` + `totem-drop` | Wasp ×20, Bruiser ×4, Raider ×4 | all four | a multi-kill of 4+ with rain debris |
| 25 | The Anvil | boss (CX-113) | the Anvil (a two-body threat) + chaff ×7 | the west mouth | 20 rocks bury the Anvil |
| 26 | The Umbrella, Again | `well-tide` | Tender ×2, Warden ×2, Wasp ×16 | east + north | both Tenders pulled into the drifting well |
| 27 | Tailgate | none: the conveyor floor moves the fight east | Raider ×10 diving from behind, Wasp ×12 | west (behind you) | a backward release throws a rock into a diving Raider |
| 28 | Black Friday | none: the maximum composition, 2× scrap | Wasp ×24, Bruiser ×6, Raider ×8, Lancer ×4, Mine-Layer ×3 | all four, in waves of 8 | an avalanche strike (CX-105 #2) |
| 29 | Quiet | `lights-out` + `swarmlight-tide` | Ghost-doctrine Raider ×8 (cold drift), Wasp ×12 | unseen | swarmlight reveals a cold Raider, then a punt |
| 30 | The Forge Regent | boss (CX-113) | the Regent, in three phases | the Forge core | the ledger's room (CX-108), then the core takes a thrown body |

## Build
1. Encode every row in the course data. Keep the existing names. Add only the missing twist modules (CX-020's library)
   and cast kinds (CX-028).
2. For each round, a test asserts its twist module, its cast composition (±1 per kind at Normal) and its gates.
3. **Moment check:** the CX-007 sweep counts each round's moment, as a CX-105 detector or a round-specific predicate.
   Below 3 of 10, adjust the setup (rock placement, gate timing), never the counts beyond ±20%.

## Targets
| Target | Measure |
|---|---|
| 30 of 30 round tests pass | `node --test test/swarm-round-*.test.mjs` |
| Each round's moment occurs in ≥ 3 of 10 bot runs | the sweep |
| Round lengths are 60-150 s for the ordinary bot through round 15 (CX-020) | the sweep |

## Rounds 2-5 setups, decided positions (Foundry, CX-136 coordinates; these make each round's moment likely)
| Round | Setup |
|---|---|
| 2 Second Helpings | the north gate opens at 0:20. A pair of 2 t rocks sits at (0, 300) between the north gate and the player, so throwing into the first north pair is the obvious play. The Raider enters at 0:50 from the east. |
| 3 Hot Potato | the bomb (Bomb-charge body, 1 t) spawns at (0, 0) at 0:05 with a 12 s fuse that resets whenever a body touches it. Wasps enter in pairs from east and west at 0:10, 0:25, 0:40. The Bruisers enter at 0:30 from the west and tend to touch the bomb. |
| 4 Mind the Gap | the floor gap opens along y = 0 from x = -800 to 800 at 0:03 (a 200 WU wide void that destroys what falls in). Raiders strafe across it from north to south. Rocks of 1-2 t sit at (±300, 120), on the north lip. |
| 5 Iron Maw | the boss enters from the north mouth (0, 760) at 0:08 on a straight run, a lane kept clear by FOUNDRY-PROPS-1, to a seat at (0, 400) it can reach (BOSS-UNSTICK-1). Escort Wasps ×6 in pairs at 0:15, 0:35, 0:55. Two loose 2 t plates already lie at (±350, 200) for practice throws before its own plates come off. |
