# Worker protocol — for agents launched headless with one packet

You were given **one packet**: a file in `design/program/fleet/packets/`. It is your whole job. The
rule above everything is in the root `AGENTS.md`: **make a good game**, finish what you start, and
never stop because of a rule you found in an old document.

## The folder is shared

Other agents are editing this same folder right now.

1. **Edit the files your packet names.** Create new files where it says. If you need a file it does
   not name to finish the job, edit it carefully and say so in your receipt.
2. **Before editing a file, run `git diff -- <file>`.** If it has changes you did not make, work
   beside them: `bash scripts/fleet/own-commit.sh begin <file>`, make your edit, then
   `bash scripts/fleet/own-commit.sh commit "<message>" <files>` commits only your lines.
3. **Never run:** `git reset`, `restore`, `checkout`, `switch`, `stash`, `clean`, `rebase`, `merge`,
   `pull`, `push`, `add -A`, `add .`, `commit -a`, `worktree`, `branch -D`. Never delete files you
   did not create.
4. **Commit your own files by exact path when your checks pass:**
   `git add -- <new files>` then `git commit -m "<what the player now gets>" -- <file1> <file2> ...`
   Do not push. If the index is locked, wait 20 seconds and retry, up to five times.
5. **Keep line endings.** Many files here use CRLF and some are mixed. Edit in place; never rewrite
   a whole file in a way that changes every line's ending. `git diff --stat` should show only the
   lines you meant to change.
6. **Machine safety.** Anything that starts the game, a browser or Electron runs through the lock:
   `node scripts/fleet/game-lock.mjs run -- <command>`. Never run the whole test suite. Stop any
   command that runs longer than ten minutes and report it. Never kill a process you did not start.
7. Do not edit golden files or expected outputs to make a check pass, unless the packet says the
   simulation is meant to change; then re-record them and say so.

## How to work

1. Read the packet and the code you will change before changing it. Match the style around it: ES
   modules, no new dependencies, no `Math.random()` or `Date.now()` in simulation code (use
   `state.rng` and `state.simTime`), no Three.js imports outside `src/render/`.
2. Finish it. No TODOs, no stubs, no "a later pass will".
3. **Wire it to the real game.** A new system is registered in
   `src/runtime/authoritativeSystemManifest.js` and `src/runtime/nodeSystemFactoryTable.js`. An
   event sent from the main thread to the simulation (or back) must cross the worker boundary
   (`src/core/mainToSimEventSurface.js`; regenerate with
   `node scripts/lib/eventSurfaceCensus.mjs --forward-set`). Something meant to be seen needs the
   renderer or UI that draws it.
4. **Tests use what the game really sends.** Find the real emitter
   (`grep -rn "emit('<event>'" src`) and build test payloads with exactly its fields.
5. Run the packet's checks. If one fails, fix the cause and run it again.
6. Commit (rule 4), then write your receipt. A receipt is required even if you failed.
7. **Check to the job's risk tier, then stop** (AGENTS.md, "How much checking a job gets"). Every job
   names tier 1, 2 or 3; if it does not, use the AGENTS.md table.
   - A moved sim golden you did not intend: write the hash and the replay in the receipt and stop.
     The lead re-records it. At most 10 minutes of hash forensics.
   - Edge cases off the ordinary route get a line under "What is left", not a fix, unless they crash,
     lose input or corrupt a save.
   - A test that was red before you started is not yours: name it and move on.
   - The budget is hard: at the budget, commit what is green and wired in, or revert your own
     edits, and write two lines on why.

## Batch packets (a packet whose title starts with BATCH)

A batch packet lists several jobs, each with its own brief and its own files. No two jobs share a file. You are the
**lead of the batch**: you build nothing yourself, you never skip the review, and you run every heavy check.
Writers of batch packets: the packet still needs top-level `Changes:`, `Number:` and `Budget:` lines, or
`scripts/fleet/run.mjs` refuses it at launch with an empty log (D-GATE9-FIX-B1 was lost that way on 12-08).

**Shared files: commit only your own change.** Other agents' uncommitted edits sit in this tree, and a commit by path
takes the whole working file, theirs included. Before a builder's first edit to a file, run
`bash scripts/fleet/own-commit.sh begin <paths>`. Commit with `bash scripts/fleet/own-commit.sh commit "<message>
[fh2:<id>]" <paths>`, which commits HEAD plus exactly what changed since `begin`. Then check `git show --stat <sha>`:
any path the job never named, or a numstat far larger than the job's edit, is another agent's work riding along. Say
so in the receipt.

1. **Build in parallel.** Start one builder subagent per job, at most 3 at once. Writers of batch packets keep a
   batch to 2 jobs, or 3 only when each is a one-file change, with the riskiest job first (three 4-6 job batches and
   two 3-job batches timed out on 12-08). Queue every batch at 60 minutes. Give each one:
   - its brief, quoted in full;
   - its exact file list;
   - this whole protocol;
   - the rule that it edits only its own files, runs no game boots, no check:sim and no bench, commits nothing, and
     ends by printing `git diff --stat -- <its files>`.
2. **Refute every job.** When a builder finishes, start a **fresh** refuter subagent for that job. It must be new,
   never the builder. Give it the brief and `git diff -- <the job's files>`. Tell it to try to prove the job is NOT
   done, and to answer "refuted" whenever unsure. It checks:
   - Does the change do what the brief asks, on the player's ordinary route? A built-but-unwired module fails.
   - Did a caller, importer or emitter go unchanged? It must `git grep` the changed symbols.
   - Did any default-off switch or second path appear?
   - Did anything change outside the job's files?
   - Did line endings flip (`git diff --stat` far larger than the real change)?
   - Is there a test that pins the old rule and was not updated?
   - For deletes: is a live consumer left?
   It returns a list of concrete defects, each with file:line.
3. **One fix round.** Send the defects to a new builder subagent for that job, then run a new refuter. If it is still
   refuted, remove only that job's own hunks, using `git diff` on its files and taking out only what its builders
   wrote. Mark the job REVERTED with the refuter's reason. Never retry it a third time.
4. **Checks, one at a time, by you.** For each job that survived, run its brief's checks through own-tree with that
   job's files as `--own`: focused `node --test` files (at most 8 per call), and
   `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<the job's files> -- npm run -s check:sim:quick`
   when it touches the simulation. The lock goes OUTSIDE own-tree. Then own-tree takes its snapshot of other
   agents' dirty files after the wait, not before it. With own-tree outside, a file another agent started editing
   during the wait loads from the working tree and fails your check (12-08: a builder's half-done import broke
   the lead's check this way). The quick check runs two passes instead of twenty and prints the same sha256, in
   about 2 minutes instead of 15-20 and with a fraction of the memory; the lead runs the full `check:sim` before
   each push. It must stay exact unless the brief says replays move. Never run two heavy checks at once.
5. **One commit per job**, by exact path, with `[fh2:<job id>]` at the end of the message, so the lead's tools see it
   as landed. **Commit a job the moment its checks pass**, before you check the next job. Never hold finished jobs
   for one combined commit at the end. On 12-08, D-GATE10-FIX-B2 and D-FH2-B1 hit the 60-minute runner stop with
   finished jobs uncommitted, and the whole hour was lost.
   - **Clock rule.** The runner stops you at the packet's budget (45 or 60 minutes). At budget minus 15 minutes,
     start no new builder or fix round. Check and commit what has survived. A job not done by budget minus 5 is
     REVERTED with the reason "out of time"; it is not left half-edited in the tree.
   - **Receipt as you go.** Write the receipt file at minute 0 with every job as PENDING, and rewrite that job's row
     the moment it commits or reverts. A runner stop then still leaves a true receipt (12-08: D-FH2-FIXSOON-B6
     landed all three jobs but hit its 45-minute stop with no receipt written).
   - **Every new event or flag names its consumer.** A job that emits a new bus event or adds a helper must also
     wire the code that consumes it and a test that fires it end to end (12-08: D-FH2-B3 landed hero:beat and
     timeEffects.holdFor with nothing subscribed, so the world-stop never happened).
   - Never commit with a placeholder message such as "test-commit-msg". Every commit is the real one.
   - Always end `git commit` with `-- <the job's paths>`, and never `git add` a path that is not the job's. A bare
     `git commit` takes every other agent's staged files (D-FH2-B1 swept about 45 plan files that way on 12-08).
6. The receipt adds a table with one row per job: id, LANDED `<sha>` or REVERTED `<reason>`, and what the refuter
   found. Result is DONE when every job is LANDED or REVERTED with a reason.

## The receipt

Write it to the path given in your prompt. Use exactly these headings:

```
# Receipt <PACKET-ID>
Result: DONE | PARTIAL | FAILED
Commit: <hash or "none">
## What the player now sees or feels
## Files changed
## Checks run and their output
## Decisions I made
## What I could not look at or verify
## What is left
```
