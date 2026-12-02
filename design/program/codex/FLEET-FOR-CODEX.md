# FLEET FOR CODEX: the other agents on this machine, how to direct them, and how to review their work like the lead did

You are not alone. The owner has several agent seats with their own usage. Use them as grunt workers. You stay the
reviewer and integrator: **every result they produce is a claim until you verify it** (the lead's practice all week).
They follow exact direction well and invent poorly, exactly like you, so give them packets as exact as this library.

## The seats (as of 2026-12-01 evening; check each before relying on it)
| Seat (`run.mjs` backend) | What it is | Use it for | Limits and known traps |
|---|---|---|---|
| `deepseek` | OpenCode with DeepSeek V4 (two Go accounts, large usage) | most grunt coding, test repair, data entry, tooling, audits, grounding | **no vision**. About 1 GB RAM per lane; 8-11 lanes is the safe max with captures running. Lanes time out at `--timeout-min`, so tell them to commit each tested slice immediately (several lost hours of work by waiting for a capture). An occasional opencode `Failed to execute statement`: relaunch with a continue note |
| `glm` | OpenCode with GLM 5.3 (the Go plan) | an alternative coder to DeepSeek | no vision; shares the Go plan's limits |
| `devin3` | Devin SWE (cloud compute, light locally) | long multi-file tasks, tools, test suites, docs | its receipts were sometimes optimistic: verify. One session at a time (its seat queue) |
| `zcode` | GLM 5.3 Flash on the Z.ai plan, **has vision** | frame reviews, UI shots, visual QA | needs the owner signed in to the ZCode desktop app (it failed with "No usable ZCode credential" on 12-01). About 20-30 min of work per 5 h window, plus banked resets. Its `--keep-going` resume can fail with "A prompt is already running": relaunch |
| `neon1`, `neon2` | Gemini Neon via agy, **the strongest vision/3D seat** | look work: effects, powers, tumble, HUD polish | limited credits ("a few tasks"). It did excellent work on 12-01 (PRO-POWERS-LOOK-1). Use it only for the hardest look tasks |
| `ember` | muse Ember (writing and investigation) | reports, audits, doc work | its weekly allowance was nearly spent on 12-01. Not for 3D |
| `dsx` | Cursor DeepSeek | avoid: Cursor's memory spikes once crashed the host | — |
| `grok*` | — | **never** (the owner's rule: it eats his Cursor usage) | — |

Owner seat rules: only the seats above. Never Claude subagents from your side. Never create accounts or log in for any
seat; sign-ins are the owner's.

## The machinery (all in `scripts/fleet/`)
- **One run:** `node scripts/fleet/run.mjs <PACKET-ID> <seat> --timeout-min=<n>` reads
  `design/program/fleet/packets/<PACKET-ID>.md`, builds the prompt, runs the seat, and writes
  `.devshots/fleet/runs/<PACKET-ID>.<seat>.<time>/` (`run.log`, `EXIT.json`, `RECEIPT.md`, `CHANGED.txt`).
  - Exit 4 means the fleet is at capacity or Windows has too little free RAM or commit headroom for another start.
    The log gives the reason. Retry after 2 min.
  - Active runs are `.devshots/fleet/active/<PACKET>.<seat>.json`, holding the runner's pid.
- **Seat queues:** `node scripts/fleet/seat-queue.mjs <seat>` runs `.devshots/fleet/queues/<seat>.txt` lines
  (`PACKET-ID timeout`) one at a time, rewriting them `done:` or `failed:`. Create `<seat>.stop` to stop it.
- **The DeepSeek pool** (several parallel lanes): the lead's script `ds-pool.sh` (saved at `scripts/fleet/lead/ds-pool.sh`; rebuild
  it if lost: a loop that launches the next `PACKET timeout` line of `.devshots/fleet/queues/ds-pool.txt` while the
  active DeepSeek count is below `ds-pool.max` and commit headroom is ≥ 9 GB).
- **The game lock:** `node scripts/fleet/game-lock.mjs run -- <command>` lets ONE game boot at a time (a FIFO queue
  with heartbeats). `SF_LOCK_URGENT=1` jumps the queue; use it only for your own verification. The UI bench
  (`scripts/ui-bench.mjs`) never needs the lock.
- **Windows Electron checks** use software WebGL in an isolated profile. On a suitable host, opt into hardware
  with `SPACEFACE_EVIDENCE_HARDWARE_GPU=1` for desktop frame-time and latency acceptance.
- **Memory:**
  - the pagefile is system-managed and grows on demand;
  - the lock's guard aborts a capture under 512 MiB of commit headroom or 1 GiB of available RAM;
  - with 10+ lanes, cold boots took 4-13 min and captures died, so do verification captures on a quiet machine (stop
    the lanes first).
- **Stopping a lane:** kill its runner pid from the active marker, after verifying the process command line contains
  `fleet/run.mjs` (`taskkill /PID <pid> /T /F`). **Never kill by path or name match:** that once killed other agents'
  processes.

## Writing a packet they can follow (the lead's format; copy it)
```
# <ID> — <the player-visible outcome in one line>
Seat: <seat>. <why it matters; the owner's words if any>
## The truth / what exists (paths, commits, receipts to read first)
## Do (numbered, exact; the files to touch; what "done" looks like per step)
## Checks (exact commands; check:sim rule; the lock command for any boot; the receipt path)
## Rules (shared checkout: commit by exact paths, never stash/reset/rebase; files owned by other lanes; never write the word "demo")
```
- One packet per lane. Name the files it owns, and the files other running lanes own (to avoid).
- **"Commit each tested slice immediately."** Lanes that waited for a capture lost hours.
- **A continue note** when relaunching: append `## Continue (<date> <time>)` with what the last run did and where to
  resume.
- **Copy and taste:** point them at COPY.md, TASTE-RULES.md and the decided sheets. Never let a grunt worker invent copy
  or look.

## Reviewing their work (what the lead did; do the same)
1. **Read the receipt, then the diff,** not the summary. Check claims against the code.
2. **Run the gate yourself:** `npm run check:play-route` for changes to `src/`, `styles/`, `index.html` or `electron/`,
   `npm run check:sim` (the sha256), the focused tests the receipt names,
   `check:src-syntax` and `check:src-imports`, and the clean-build check (CX-104). A lane once committed a file that
   imported a function from its own uncommitted edits. The tree built, but a clean checkout did not.
3. **Look at the frames yourself** for anything visible (you have vision). Lanes without vision report "frames
   captured", which is not "frames good".
4. **Orphans:** when a lane ends or is stopped, `git status` for its uncommitted hunks. Keep them if coherent and
   tested; otherwise save a patch (`.devshots/codex/orphans/`) and restore the file.
5. **Never trust "DONE".** The lead found real regressions in "done" lanes (a boss data import crash, a fourth free
   gun on the Swarm door, a stand-in renderer import). Audit lanes such as TRUTH-AUDIT-1 are worth their cost.

## Already scheduled tonight (2026-12-01)
- **22:00:** `CX-GROUND-A..F` (DeepSeek ×6) annotate every plan with real file paths, numbers and contradictions.
- **23:30:** `CX-CONSISTENCY-1` (DeepSeek) resolves contradictions between plans by the library's rules.

Read their receipts (`.devshots/codex/CX-GROUND-*.RECEIPT.md`, `CX-CONSISTENCY-1.RECEIPT.md`) on day one. Their
`LEAD-QUESTION:` items are yours to settle with TASTE-RULES §10.

## The lead's scripts (committed for you)
- `scripts/fleet/lead/ds-pool.sh` keeps N DeepSeek lanes running from `ds-pool.txt` (start it with `bash`, and stop it
  with `ds-pool.stop`).
- `scripts/fleet/lead/freeze.sh` is the show freeze: stop the lanes by verified pid, clean-export HEAD, build, run
  deploy-web's verify and a private preview, snapshot, and run the captures. Its fixed start time (16:20) and paths are
  examples; edit them before using.

## Ready-made grunt packets (launch these on DeepSeek on day one; you review)
`design/program/fleet/packets/DATA-*.md` hold one packet per decided sheet. Each enters that sheet's tables into the
game's data, with tests:
- **Parallel-safe (UI and data only):** `DATA-COPY`, `DATA-NAMES`, `DATA-TOWNS`.
- **One at a time (they may move the sim golden):** `DATA-ROUNDS`, `DATA-GUNS`, `DATA-HULLS`, `DATA-TREE`,
  `DATA-POWERS`, `DATA-ECONOMY`.

Example: `printf 'DATA-COPY 240\nDATA-NAMES 240\nDATA-TOWNS 240\n' >> .devshots/fleet/queues/ds-pool.txt`, then the sim
ones one by one as each lands.
