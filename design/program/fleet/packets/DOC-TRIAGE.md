# DOC-TRIAGE — sort the old planning documents and keep every good idea

Owner rule (2026-12-17): the repo has far too many old planning documents and nobody can tell which are current. We want it
readable, but we must not lose valuable ideas. A document deleted from git is as good as lost if nobody knows it existed, so:
sort first, harvest the ideas, and leave an index of everything that would be removed. This job deletes nothing: a stronger
reviewer checks your sort, then deletes.

The list of documents is already made. Do not make your own. The files .devshots/fleet/doc-triage/chunk-01.txt, chunk-02.txt
and so on each hold up to 60 document paths. Documents the code reads, the foundation plan, the engine pages and anything
about VFX or animation are already left out; they stay as they are.

Decide for each document:
- CURRENT: still describes the live game or the live plan. Leave it, write nothing.
- HARVEST: out of date, but holds something worth keeping: a design never built, an owner ruling, a lesson or trap, a
  measurement, a number, a name for something. Its ideas go into docs/IDEAS-KEPT.md.
- EMPTY: superseded and nothing worth keeping: dated status logs, queue states, receipts, progress notes, duplicates.
When unsure choose CURRENT or HARVEST, never EMPTY. A wrongly kept document costs nothing; a lost idea is gone.

How, for each chunk in order, skipping any that has a matching chunk-NN.done file:
1. Give the chunk to a subagent and WAIT for it: run subagents in the foreground, never in the background, and never more than
   two at a time (the laptop crashes under heavy disk load). The subagent reads every document in the chunk fully and returns
   one table row per document: path | what it was in 8 words | CURRENT, HARVEST or EMPTY | for HARVEST, the ideas in 1 to 5
   lines with exact numbers, names and the owner's own wording.
2. Spot-check 8 of its EMPTY calls yourself by opening the documents. If two are wrong, send the chunk back.
3. Straight away, append the HARVEST and EMPTY rows to docs/RETIRED-DOCS.md and the HARVEST ideas to docs/IDEAS-KEPT.md
   (headed by the source path), then create .devshots/fleet/doc-triage/chunk-NN.done. Doing this per chunk means a crash
   loses at most one chunk, and rerunning this job continues where it stopped.
Do not end your turn while any subagent is running or any chunk is left: ending your turn ends the whole job and kills the
readers. Keep going until every chunk is done.

At the end: docs/RETIRED-DOCS.md must start with the HEAD hash from when you began (git rev-parse HEAD) and the line
"Read any retired document with: git show <hash>:<path>". Regroup docs/IDEAS-KEPT.md by theme (flight, rope and physics,
powers, swarm, adventure, economy, art and UI, audio, engine, tooling, other), keeping every idea and its source path.
Neither file is a plan document; write no other new document. No tests, builds or game boots; one command at a time. Do not
commit, delete or move anything.

Changes: docs/IDEAS-KEPT.md, docs/RETIRED-DOCS.md
Number: every chunk has a .done file and every EMPTY or HARVEST document has a row in docs/RETIRED-DOCS.md; nothing is deleted
Budget: 300 minutes

Receipt: counts per decision, your three hardest calls and why, and any chunk you did not finish.
