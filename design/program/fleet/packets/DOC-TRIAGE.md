# DOC-TRIAGE — sort the old planning documents and keep every good idea

Owner rule (2026-12-17): the repo has about 2,600 markdown files, about 1,200 under plans/, and nobody can tell which are
current. We want it readable, but we must not lose valuable ideas. A document deleted from git is as good as lost if nobody
knows it existed, so: sort first, harvest the ideas, and leave an index of everything removed. This job deletes nothing: a
stronger reviewer checks your sort, then deletes.

Scope: every tracked .md under plans/ and design/ except the keep list. Everything else is read-only.
Keep list (always CURRENT, never edit): AGENTS.md, CLAUDE.md, docs/, design/overhaul/, design/program/engine/,
design/program/fleet/packets/, plans/first-hour/foundation/, plans/first-hour/README.md,
plans/first-hour/PERFORMANCE-PLAN.md, plans/first-hour/briefs/, anything about VFX or animation (another agent is revising
those), and any document that code, tests or scripts read (git grep -F its path).

Decide for each document:
- CURRENT: still describes the live game or the live plan. Leave it.
- HARVEST: out of date, but holds something worth keeping: a design never built, an owner ruling, a lesson or trap, a
  measurement, a number, a name for something. Copy what matters (1 to 5 lines, exact numbers and names) into
  docs/IDEAS-KEPT.md under the right theme, with the source path.
- EMPTY: superseded and nothing worth keeping: dated status logs, queue states, receipts, progress notes, duplicates of a
  kept document.
When unsure choose CURRENT or HARVEST, never EMPTY. A wrongly kept document costs nothing; a lost idea is gone.

How: list with git ls-files. Spawn subagents, at most two at a time (the laptop crashes under heavy disk load), one folder
chunk each; they only read. Give each the rules above and ask for a table: path | what it was in 8 words | decision | ideas
worth keeping. Spot-check 20 of each subagent's EMPTY calls yourself before accepting its table. No tests, builds or game
boots; one command at a time; use git ls-files and git grep only.

Write two new files and edit nothing else:
1. docs/IDEAS-KEPT.md: ideas grouped by theme (flight, rope and physics, powers, swarm, adventure, economy, art and UI,
   audio, engine, tooling, other), each with its source path and the owner's own wording where it exists.
2. docs/RETIRED-DOCS.md: starts with the HEAD hash when you began (git rev-parse HEAD) and the line "Read any retired
   document with: git show <hash>:<path>". Then one row per EMPTY and HARVEST document: path | what it was in 8 words |
   EMPTY or HARVEST. This is the index that tells the next person it existed.
Neither is a plan document; write no other new document. Do not commit, delete or move anything.

Changes: docs/IDEAS-KEPT.md, docs/RETIRED-DOCS.md
Number: every document in scope is left CURRENT or has a row in docs/RETIRED-DOCS.md, and nothing is deleted
Budget: 240 minutes

Receipt: counts per decision, your three hardest calls and why, and any folder you did not finish.
