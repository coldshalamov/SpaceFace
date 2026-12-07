# FH1-VERIFY-ROWS — every scout claim about the first hour checked against the code at HEAD before anyone builds it

Seat: deepseek.

Changes: no code. Scouts walked the first hour and wrote finding rows; several of today's claims were false, stale or already fixed by the time a builder read them. You check each claim against the code at HEAD so the lead builds only true problems.

Input rows (each has title, playerSees, cls, evidence = file:line, fix): `.devshots/codex/deep-review/sweep-0107/rows/walk-adventure.json` and `.devshots/codex/deep-review/sweep-0107/rows/walk-swarm.json`. Skip any row whose cited file is `src/ui/swarmTeaching.js`, `src/data/swarmTeaching.js` or `src/systems/survivalAnnounce.js` (the round-1 teaching job owns those and will check them itself).

For every other row:
1. Read the cited lines at HEAD (`git show HEAD:<path>` or the Read tool) and follow the code path far enough to know whether a player really meets what the row claims, on the ordinary route (default settings, default hull, keyboard and mouse).
2. Verdict: `true` (the player meets it today), `false` (the code does not do that; say what it does), `stale` (it was true but a commit fixed it; name the commit from `git log --oneline -20 -- <path>`), or `unsure` (say exactly what would settle it, e.g. one boot step).
3. For a true row, say the smallest correct fix in one or two sentences and the exact files; say if the fix would move the simulation (files under src/core, src/systems, src/sim, src/ai, src/combat, src/data, src/missions, src/onboarding).

Write `.devshots/codex/deep-review/sweep-0107/verified/walk-rows.json`: an array of `{ source, index, title, verdict, evidence, fix, files, movesSim }` (index is the row's 0-based position in its file). Write it as you go so a cut session keeps its work.

Number: rows checked out of rows in scope (target all); verdict counts.
Budget: 60 minutes.

Files: only the one JSON file above (create the folder). Do not edit code.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots. Search with `git grep` (never `grep -r` from the repo root; never `git log -S`, `-G` or `--all`).

## Rules
- Read-only in the repo: never edit, checkout, restore, reset, stash, add or commit anything.

## Report
Lead with done or not done. Then the verdict counts, the true rows in one line each (worst first), and the file path.
