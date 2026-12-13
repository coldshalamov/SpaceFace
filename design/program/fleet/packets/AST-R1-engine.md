# AST-R1-engine · READ-ONLY design review: simulation, AI and destruction

Read-only. Change no tracked file. Write findings to your RECEIPT.md (you may also write scratch files under `.devshots/ast/`).
Budget: 75 minutes
Changes: none (read-only investigation)
Number: none

## Who is asking and why

The owner hired you (GPT-6.3 Astra, xhigh) as a technical partner to a Claude director. An earlier Codex session wrote most of
the current plans (`build_map.md`, `plans/first-hour/README.md`, `PERFORMANCE-PLAN.md`, `design/program/engine/TARGET.md`,
the 103 assignments in `plans/first-hour/fh2-jobs.json`). **Assume those plans have blind spots.** Do not defend or restate them.
Think from first principles about what this game needs, then say where the plans are right, wrong or missing something.

The game: read `design/overhaul/01_THE_GAME.md` (the owner's vision, verbatim at the end) and `build_map.md`. A top-down physics
dogfighter where the room is the weapon: rope a ship, throw it into others, plough rocks into a carrier.

## The facts on the table (12-13, Intel Core Ultra 7 155U laptop, integrated graphics)

- Adventure simulation runs at **71% of real time**: worker step median 16.4 ms against a 16.7 ms budget. Swarm 4.2 ms, 88% real time.
- Profiles: `.devshots/director-aapgz-112/adv.json`, `adv2.json`, `adventure.cpuprofile`, `CPU.*.cpuprofile`. The headless Adventure
  sample averaged 2.62 ms physics, 2.60 ms tactical AI, 0.80 ms activity classification; repeated work in `runActivityOwnerPass`,
  `bodySettled`, `bodyLocalBits`, `bodyMissionCritical`.
- `src/` has ~3,950 files and 12.5 MB of source. There are known duplicate AI paths (old `src/ai/stack.js` / doctrine runtime beside
  the newer actor rows / crowd core) that still have real callers.
- The owner badly wants **destruction physics** ("god damn would that be cool if some things could blow up") but fears performance.
  The current plan *cut* live full-scene breakage. Re-decide that from scratch.

## Questions (answer each with a design call, not options)

1. **Adventure at full speed.** What structural changes take the Adventure worker step from ~16 ms to ≤ 6 ms at today's population,
   with headroom for twice the crowd? Name 3–6 changes, ordered by player-felt gain. For each: the owner module, the data layout
   or scheduling change, what gets deleted, and the evidence in the profiles that it is the right target. Read the profiles yourself
   (a small node script that sums self-time by function/file from the .cpuprofile is fine; it must not boot the game).
2. **One AI.** Map the AI paths that exist today (who calls what per tick, for Swarm and Adventure). Say which single architecture
   should survive, and the exact migration order that deletes the rest without breaking an attacked trader, a wing losing its leader,
   or a boss broadside.
3. **Destruction that fits.** Design the destruction system this game should have: what breaks (authored seams? pre-fractured slabs?
   hull sections that come off and keep spinning?), how many consequential pieces may exist, how cosmetic debris lives, how pieces
   interact with the rope, throw and credit systems, and how it stays deterministic in the 60 Hz worker. Say what shipped A-list
   games do for this exact problem and size it for this engine. Give the moments a player would remember.
4. **What to delete.** The ten biggest sim/AI/physics deletions or merges available now (two implementations of one idea, dead
   branches, per-tick scans that should be indexes), each with caller count and the replacement.
5. **Where the current plans are wrong.** Bullet list, blunt, with file evidence.

## Rules

- No tests, benches, boots, browsers, `npm run`, `git log -S`, or root-wide `grep -r`. Use `git grep` and reading. Keep it light: the
  laptop crashes under heavy load.
- RECEIPT.md: use the protocol headings, but put the substance under "Decisions I made" as numbered proposals:
  `title · player outcome · design · files · deletes · risk tier (1-3) · size (S/M/L) · how to check`.
