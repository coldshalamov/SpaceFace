# SWARM-LATE-ROUNDS-1 — rounds 11 to 29 each deliver what their name promises

Seat: DeepSeek. Swarm is winnable at round 30 (`design/overhaul/01_THE_GAME.md` §2).

All thirty rounds already exist by name in `src/data/swarmCourse.js` (`courseRound(n, name, line, twist)`).
`design/game/12_SWARM_THE_PIT.md` §"The Course" says what each round IS. Build map Chunk C item 6 says the casts behind
rounds 11-30 were never composed to match.

Tonight's show plays rounds 1-5 only, so rounds 1-9 must not change by one byte. The bosses (rounds 10, 15, 20, 25, 30)
belong to SWARM-BOSSES-1, which runs beside you. Do not touch boss rounds.

## The rule (doc 12)
"A name is a promise about what the round IS; more of the same enemy is never the twist."

## Do
1. **Golden first.** Before any change, write a test that serialises the composed roster, timings and words of rounds
   1-9 for the default seed of every arena. It must stay byte-identical after your change.
2. **Audit every non-boss round 11-29** (11-14, 16-19, 21-24, 26-29). For each, write a receipt table row with:
   - its name;
   - what doc 12 says it is;
   - the cast and twist the code actually composes. Read the recipe and wave machinery: `swarmCourse.js`,
     `swarmCourseCast.js`, `survivalWaves.js` and the twist handlers;
   - **delivers / partly / no**;
   - what is missing.

   Prove each claim with the headless sim for that round (`simulateCrucibleSwarm` in
   `scripts/lib/bench/crucibleBench.mjs`, or the start-at-round path), and print the cast that actually spawns.
3. **Make every "partly" or "no" round deliver its name**, with the existing machinery and no parallel system. Examples
   from doc 12:
   - **12 Delivery** — enemies arrive ON the freight; cut the container loose before it stops.
   - **13 Lights Out** — the arena dims; Ghosts; only your lamps and the lane lights.
   - **16 Rush Hour** — both lanes, double traffic, a full pack.
   - **18 Highway Robbery** — Reavers steal Scrap and run for the gates; kill one and it all falls out.
   - **19 The Law** — Lawmen and Cutters box you in, and stop for the lane lights.
   - **22 Chain Gang** — every enemy is tethered to another.
   - **24 Everything Must Go** — prices halved, enemies doubled, ninety seconds.
   - **27 Tailgate** — a heavy rides the freight and can only be hit from the lane.
   - **28 Black Friday** — every drop type and every enemy type at once.
   - **29 Quiet** — forty seconds of nothing, then all gates open together.

   Every enemy kind keeps its one job, its tell and its best answer (doc 12 cast table; ruling R19).
4. **Each twist gets a sim test.** Add the round's name test too: with its name hidden, the round's printed cast and
   twist identify it uniquely.
5. **Checks:**
   - the golden for rounds 1-9;
   - `node scripts/check-swarm-causality.mjs --waves=3 --seconds=30`;
   - a headless run of rounds 11-29 at the default seed that reports enemies alive per second. Flag any second over the
     gate's frame budget.
6. **One lock turn:** `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm
   --start-round=12 --rounds=2 --max-min=5 --out=.devshots/director/marathon/swarm-late-rounds-1/r12`. Write the frames
   out; the lead looks.

## Checks
- `npm run check:sim`: the sha256 stays unchanged (Adventure must not move).
- `npm run check:src-syntax`.
- Receipt: `.devshots/director/marathon/SWARM-LATE-ROUNDS-1.RECEIPT.md`, containing the audit table before and after.

## Rules
- Shared checkout: commit by exact paths; never stash, reset, amend or rebase.
- Do not touch rounds 1-9, boss rounds, the launch path, or SHIP-TRIAD data.
- Keep the existing round names and lines; they are the lead's.
- Never write the word "demo".
