# SWARM-LATE-ROUNDS-1 — rounds 11 to 30 composed, with real bosses at 15, 25 and 30

Seat: DeepSeek. Swarm is winnable at round 30 (`design/overhaul/01_THE_GAME.md` §2). Today the course is authored to
round 10 (build map Chunk C item 6). The design (`design/overhaul/04_SWARM.md` §2, which outranks the build map) is:
a boss with a trick at rounds 5, 15 and 25; at rounds 10 and 20 the room changes and the Bench opens. Tonight's show
plays rounds 1-5 only, so rounds 1-10 must not change by one byte.

## The lead's design (implement this; draft only the words)
- **Every round is a composed encounter (ruling R19).** A small cast of kinds whose abilities interact; the mix is
  what the player reads and answers with the verbs. Never "more of the same ship". Use the existing bestiary
  (`src/data/enemies.js`, `design/program/finish/bible/BESTIARY.md`): every kind has one job, one tell and one best
  answer.
- **The arc:**
  - **10 and 20:** keep the design: the room changes and the Bench opens. Round 10 is not touched; build round 20 on
    whatever round 10 does.
  - **11-13:** two-kind mixes that force the rope (a shield-bearer in front of gunners; a tug that ropes you while
    rammers line up).
  - **14:** a breather before the boss: a fodder crowd plus rocks, the screen-clear round (moment M25).
  - **16-19:** three-kind mixes plus room hazards live (crushers, doors, conveyors).
  - **21-24:** elites with affixes.
  - **26-29:** the hardest mixes; round 28 brings back the round-5 Iron Maw with plate armour that the Line can shed
    into throwable bodies (moment M27).
- **Bosses.** Each boss is beaten by the physics path faster than by guns:
  - **15 — Mirrorjaw Foreman** (`mirrorjaw_foreman`). His shields reflect your shots back, forward only. The answer:
    swing behind him on the Line, or throw rocks, which do not reflect.
  - **25 — Forge Regent** (`forge_regent`). He pours molten slag lanes. The answer: lure him over his own slag, and the
    crown cracks when he overheats. His slag pools stay as hazards for the rest of the run.
  - **30 — "The Management":** the Foreman and the Regent together. The reflect plus slag combination is the puzzle.
    Winning ends the run as a WIN screen with the run's best moment.
- **Words:** each round gets a name and one line in Madame Kiln's voice. Copy the register of rounds 1-10 in
  `src/data/swarmCourse.js` (amber, dry, a little cruel, at most 10 words). Mark every new line `// DRAFT copy` so the
  lead rewrites them.

## Do
1. **Before any change**, write a golden test that serialises the composed roster, timings and words of rounds 1-10 for
   the default seeds of every arena. It must stay byte-identical after your change.
2. Author rounds 11-30 in the course owner (`src/data/swarmCourse.js` and its siblings), reusing the wave and recipe
   machinery. No parallel system.
3. Boss behaviour: reuse what `enemies.js` and the capital-boss encounter (`src/data/encounters/capital-boss.js`)
   already give these kinds. Add only the missing piece each boss needs to be beaten by its physics answer, and give
   each piece a sim test:
   - Foreman: reflection forward only;
   - Regent: slag pools that persist, and the overheat crack;
   - Maw: plates become throwable bodies.
4. **Tests:**
   - the golden for 1-10;
   - each boss's answer works in a sim test (for example, a thrown rock damages the Foreman, and a shot reflects);
   - `node scripts/check-swarm-causality.mjs --waves=3 --seconds=30`;
   - a headless sim of rounds 11-30 at the default seed reports enemies alive per second against the frame budget the
     gate uses.
5. **One lock turn:** `--start-round=15` and `--start-round=25` captures (`probe-owner-baseline.mjs`). Write the frames
   out; the lead looks.

## Checks
- `npm run check:sim`: sha256 unchanged (Adventure must not move).
- `npm run check:src-syntax`.
- Receipt: `.devshots/director/marathon/SWARM-LATE-ROUNDS-1.RECEIPT.md`, containing the round table and all DRAFT
  lines in one list.

## Rules
- Shared checkout; commit by exact paths; never stash, reset, amend or rebase.
- Do not touch rounds 1-10, the launch path, or SHIP-TRIAD data.
- Never write the word "demo".
