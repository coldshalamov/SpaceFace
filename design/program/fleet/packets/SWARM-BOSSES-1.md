# SWARM-BOSSES-1 — five bosses, five tricks, each beaten by the room faster than by guns

Seat: DeepSeek. `design/game/12_SWARM_THE_PIT.md` gives each boss one trick. Build map Chunk C item 6 says today's late
bosses are "five ordinary elites with a missile-only trick, plus escorts". The round-5 Iron Maw is the show's boss and is
NOT yours: rounds 1-9 must not change by one byte. SWARM-LATE-ROUNDS-1 runs beside you on the non-boss rounds.

## The bosses (the lead's design, from doc 12; build exactly these tricks)
| Round | Boss | The trick | The physical answer | Test |
|---|---|---|---|---|
| 10 | **Corsair Wing** | five ships that fly as one mind: one formation, one shared aim, turning together | tie two together with the Line (or a Coupler) and the formation tears itself apart; a body thrown through the formation scatters it | formation holds within 60 WU spacing at full HP; two tied members break formation for every member within 2 s |
| 15 | **Mirrorjaw Foreman** (`mirrorjaw_foreman`) | copies the last gun that hit it and fires it back at you | it cannot copy a rock: thrown bodies hurt it; its forward shield reflects shots, its back does not | after a pulse hit it fires pulse; a thrown rock deals ≥ 3× the damage of a 1-s gun burst |
| 20 | **The Yardmaster** | a crane on rails that controls the freight; the lanes change direction mid-fight | derail it with its own containers: a container thrown or rammed into the crane at speed staggers it and opens its core | lane direction flips at the scripted beats; a container hit ≥ the threshold staggers it for 3 s |
| 25 | **The Anvil** | too heavy to move, does not dodge, barely notices guns | move everything else into it: thrown rocks, freight, enemies; damage scales with the thrown body's momentum | gun DPS on it is ≤ 10 % of a Wasp's; a thrown 40 t rock at 300 WU/s deals ≥ 8 % of its hull |
| 30 | **The Forge Regent** (`forge_regent`) | three stages: (1) it feeds the room to the furnace (bodies are dragged toward the furnace mouth); (2) it feeds the furnace to the room (slag lanes and furnace bursts across the floor); (3) it comes out itself | (1) keep things off the belt, or feed it what hurts it; (2) lure enemies through the slag; (3) lure it over its own slag; the crown cracks when it overheats | stage transitions fire at 66 % and 33 % hull; the overheat crack opens the weak spot for 4 s |

Each boss gets:
- a 2-3 s entrance through the gate, like the round-5 Iron Maw;
- a boss bar with its name;
- one line from Madame Kiln, at most 8 words. Mark it `// DRAFT copy`; the lead rewrites it.
- a death that breaks into heavy chunks you can keep throwing (moment M27). The round-5 death presentation is the
  pattern.

## Do
1. **Golden first:** rounds 1-9 serialised for every arena's default seed, byte-identical after.
2. **Reuse before you build.** Use `src/data/enemies.js` (`mirrorjaw_foreman`, `forge_regent` exist), the capital-boss
   encounter `src/data/encounters/capital-boss.js` and `capitalBossOrders.js`, the freight owner and the furnace and
   room machinery of the Foundry. Add only the piece each trick needs. One owner per piece of state.
3. **A sim test per trick**, as in the table: deterministic, sim time only.
4. Boss AI must never wedge on the hall's pillars. BOSS-UNSTICK-1 has just fixed this for the round-5 capital: read its
   receipt, `.devshots/director/marathon/BOSS-UNSTICK-1.RECEIPT.md`, once it exists, and reuse its seat validation and
   stuck fallback.
5. **Lock turns:** one capture per boss, e.g. `--start-round=15 --rounds=1`
   (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=<n>
   --max-min=5 --out=.devshots/director/marathon/swarm-bosses-1/r<n>`).
   - Write the frames out; the lead looks.
   - Keep each turn short. The lock is shared by ~20 agents.

## Checks
- `npm run check:sim` (sha256 unchanged), `node scripts/check-swarm-causality.mjs --waves=3 --seconds=30`,
  `npm run check:src-syntax`, your tests.
- Receipt: `.devshots/director/marathon/SWARM-BOSSES-1.RECEIPT.md`, containing one row per boss: trick built, test,
  frames, DRAFT lines.

## Rules
- Shared checkout; commit by exact paths; never stash, reset, amend or rebase.
- Do not touch round 5 or rounds 1-9, the launch path, or SHIP-TRIAD data.
- Never write the word "demo".
