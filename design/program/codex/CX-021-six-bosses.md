# CX-021: Six bosses that each teach a verb and die like a set piece

Chunk: C · Wave 3 · Owners: the capital boss code (`src/combat/capitalBoss*`, `src/ai/combatDoctrine.js`), the
course, and SWARM-BOSSES-1's receipt (`.devshots/director/marathon/SWARM-BOSSES-1.RECEIPT.md`, which may have built
parts of this)

## The cast (doc 12)
| Round | Boss | The verb it teaches | Its death |
|---|---|---|---|
| 5 | **Iron Maw** | the Line: latch its loose armour plates and rip them off to expose the core | its jaw plate tears off, and the hull splits along the seam |
| 10 | **Corsair Wing** (a pair of fast raiders) | Pin: pin one and the other turns to rescue it, which is your opening | the pinned raider is towed into its partner, and both tumble (CX-013) |
| 15 | **Mirrorjaw Foreman** | Shove and Pull: it copies your last power after 3 s, so you bait it | it Pulls itself into its own mine field |
| 20 | **Yardmaster** | the room: it drives the arena's machines, and you must turn them against it | the crusher it is driving takes it |
| 25 | **Anvil** | Plow and mass: unkillable by bullets from the front, so you must plough rocks into its flank | twenty-five rocks bury it, and it caves in |
| 30 | **Forge Regent** | everything: three phases using each lesson above | the Forge overloads, and the arena's lights die except its core, which you throw something into |

## Creative call (made)
- **Contextualize:** a Swarm boss is a test of a verb, not an HP sponge (the craft floors: never scale hit points).
- **Amplified:** **a boss is unkillable without its verb.** Bullets chip at it slowly, at most 15% of its health per
  minute from guns alone. Its verb opens a 6-10 s window in which damage is 5×. The bot proves each boss can be killed
  in under 3 min with the verb, and takes over 8 min without it.
- **Anchor:** the bosses of The Legend of Zelda: each uses the dungeon's item. And Hades' bosses' readable phase
  telegraphs.

## Build (one boss per commit, show-route boss first)
1. **Iron Maw (round 5):** today it leaves the gate and fights (BOSS-UNSTICK-1, 2026-12-01). Add:
   - the latchable armour plates (4, each 2 tonnes, physical, torn off by a reel at more than X tension);
   - its weak-point core exposed while plates are missing;
   - its death set piece.

   It must arrive on time: BOSS-RESERVE-1 found the boss shipped late. Prove 52/52 reserve.
2. **Corsair Wing, Mirrorjaw Foreman, Yardmaster, Anvil, Forge Regent,** in that order.
3. **Each boss** gets:
   - an arrival (a named entrance with the round plate's guest line, copy from `CX-021-boss-lines.md` or
     `COPY-PENDING`);
   - telegraphs on its body (CX-015);
   - one music sting (CX-065);
   - a death set piece in a 12-frame filmstrip.

## Targets
| Target | Measure |
|---|---|
| The verb bot (a persona weighted to the boss's verb) kills each boss in under 3 min | `bot-run --round=<n>` ×5 |
| The guns-only bot takes over 8 min, or dies | the same |
| The boss engages within 15 s of spawning and never stalls over 20 s | the bot log |
| No boss arrives late: the residency reserve is full before its round | the probe |

## Don'ts
- No HP scaling to make a boss "harder". No invulnerability bubbles (they are rings).

## Lead ruling (2026-12-01, from TRUTH-AUDIT-1)
Wave 25 (the Anvil) is one body short of `swarmPressureAt(25)` (7 chaff + 3 boss bodies = 10 against 11). **Ruling:
count the stationary Anvil as a two-body threat in the pressure contract. Do not add chaff.** A boss round's pressure
is the boss, and extra chaff only adds noise.
