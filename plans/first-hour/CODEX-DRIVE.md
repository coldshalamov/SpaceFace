# Codex drive: how a driver agent runs Codex through the plan (live file; the lead edits it)

A **driver** is a Sonnet agent. It never writes game code itself. It picks jobs, hands each one to Codex (or to Ember
for grunt work), reviews what comes back, and lands or reverts it. Re-read this file before every job: the lead edits
it while drivers run, and the newest version wins.

## Lead notes (newest first; they override anything below)

- **12-10 08:30: THREE BUILDER SEATS; PICK BY JOB.**
  - **Seats:**
    - `codex` (GPT 6.2 Sol): every 3D or look job, every tier 3 job, and perf stages 2, 4 and 5 (the structural
      rebuilds).
    - `terra` (GPT 6.1 Terra, faster and cheaper): tier 1 and 2 code jobs, including perf stage 3, 6 and 7 slots.
    - `ember11` (Muse Ember 1.1, very fast, near Sonnet-level at code, weak at 3D): tier 1 and 2 code jobs the
      same as terra.
  - **Seat trial (until the lead closes it).**
    - Each driver alternates its tier 1-2 jobs between terra and ember11.
    - Each sim and render-perf driver also runs **one** tier 3 non-3D job on ember11 as a trial. Its review must
      include the codexro refutation.
    - Mark every log line `seat=<seat>`, plus `fixes=<0|1>` and `reverted=<y|n>`. The lead reads these and widens
      or narrows each seat.
  - **A seat that fails a job (reverted, or a second fix round needed) loses that job.** The job goes to the next
    seat up: ember11 or terra, then codex.
- **12-10 08:10.** The OpenCode Ember run restarts beside you, at up to 4 agents, on screens and assets jobs and on
  light (risk 1-2, no perfStage) sim and render jobs. It writes the same `.devshots/claims/` files: respect them.
  - The screens driver keeps going until its current batch ends.
  - Codex drivers favour `perfStage` jobs and tier 3 jobs, where Codex's care pays.
- **12-10, after the machine crash.** Three jobs were mid-build when the machine went down:
  `fh2-engine-boot-save-input-40-first-run-graphics-preset`, `fh2-engine-sim-48b` and
  `fh2-look-world-helios-planet-read`. Their files hold that job's own unfinished Codex edits, so the dirty-file rule
  does not block these three.
  - The driver that picks one tells Codex the edits in the job's files (`git diff -- <files>`) are its own
    unfinished work from a crashed run: finish from them, or remove them hunk by hunk if they are wrong.
  - Never `git checkout` a whole file without first checking that `git diff` shows only this job's hunks.
- **12-10.** The drive starts. Lanes and their owners:
  - **sim** and **render**: Codex drivers. This includes 3D looks: Codex's 3D work is the strongest available.
  - **screens** and **assets**: the Ember driver.
  - The Ember OpenCode run has stopped. If it restarts, it takes only lanes screens and assets.

## The loop (one job at a time per driver)

1. **Pick.** Run `node plans/first-hour/fh2-status.mjs --json`. From the open jobs in your lane, keep those where:
   - every `dependsOn` id has landed;
   - none of the job's `files` show in `git status --short`, because another agent is mid-edit there;
   - there is no claim file `.devshots/claims/<id>`.

   Order them by `perfStage` (lowest first; jobs without one come after all perf jobs), then `perfSlot`, then
   `wave`, then highest `playerValue`. Read `plans/first-hour/PERFORMANCE-PLAN.md` once at the start: it is the
   plan of record for speed.
2. **Claim.** Write `.devshots/claims/<id>` containing your lane and the time. Delete it when the job ends,
   landed or not.
3. **Packet.** Write `design/program/fleet/packets/CX-<id>.md`. run.mjs refuses a packet without these three
   top-level lines:

   ```
   # CX-<id> — <job title>
   **Changes:** <one sentence: what the player gets>
   **Number:** <the brief's Done-when number or check>
   **Budget:** <job budgetMin> minutes.
   ```

   Then add the job entry as JSON, the brief path with the instruction "read it in full first", and the **Codex
   rules** below, pasted verbatim.
4. **Run.**
   - Codex: `node scripts/fleet/run.mjs CX-<id> codex --timeout-min=<budget + 20>`.
   - Ember: `node scripts/fleet/run.mjs CX-<id> ember11 --timeout-min=<budget + 20>`.

   Start it in the background with output to `.devshots/codex-drive/<id>.log`. Wait without sleeping:
   `timeout 590 tail --pid=<pid> -f /dev/null`, repeated until the process exits. Then read
   `.devshots/fleet/runs/CX-<id>.*/EXIT.json` and `RECEIPT.md`.
5. **Review** to the job's risk tier (AGENTS.md, "How much checking a job gets"). You did not write the code, so
   review it like a skeptic. Read `git show <sha>` and the brief, and ask of every finding: **what does the player
   see if this is wrong?**
   - Every tier: the job's tests through own-tree; the commit's files are within the job's files (`git show --stat`);
     no line-ending flip (hundreds of numstat lines for a small edit); no 0x08 bytes; no new off switch; the old path
     is deleted when the brief says so.
   - Tier 2: also check that a test drives the live producer, and that the brief's Done-when holds on the ordinary
     route.
   - Tier 3: also run `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` twice (the hashes must
     match). Run a second, read-only review by Codex: `run.mjs CX-<id>-R codexro`, with a packet asking it to refute
     the commit.
   - Perf jobs: the brief's one bench must show the number moved past noise (before vs after, once each). If it did
     not, revert.
   - **Over-engineering is a finding.** Flag new abstractions, configuration or flags the brief did not ask for,
     handling for off-route edge cases, test matrices, or more than about twice the code the deliverable needs.
     The fix is "delete it".
6. **One fix round.** If review found real problems, write `CX-<id>-F.md` listing the exact fixes, run Codex once
   more, and review again. Then land or revert. Never a third round.
7. **Land or revert.**
   - Land means the commit stays.
   - Revert means `git revert --no-edit <sha>` of that job's own commits, newest first. Then add two lines under
     "## Changed approach" at the end of the brief, saying what to do differently.
8. **Log** one line to `.devshots/codex-drive/log.md`:
   `<time> <lane> <id> landed|reverted|skipped <sha> — <what the player gets / why not>`.

## Codex rules (paste verbatim into every packet)

- Build exactly what the brief says. The design call is already made: do not reopen it, do not redesign around it,
  and do not add abstractions, options, flags, config or "future-proofing" the brief does not ask for. The best
  result is the smallest change that lands the brief's deliverable on the ordinary route with the old path deleted.
- Edge cases a player never meets on the ordinary route get one line in your receipt, not code. Ordinary route
  means the default launch with no debug flags, a window of at least 1280x720, and saves from current builds. The
  exception is anything that would crash, lose input or corrupt a save.
- Tests: one to three focused tests that drive the live producer (the real event, input or system), never a test
  that sets the field by hand. No test matrices.
- Commit only your own change. Run `bash scripts/fleet/own-commit.sh begin <paths>` before your first edit. When the
  checks are green, run `bash scripts/fleet/own-commit.sh commit "<one sentence on what the player now gets> [fh2:<id>]" <paths>`,
  then check that `git show --stat` lists only your files. Never push, merge, pull, rebase, stash, reset, clean, or
  `git add -A`. Never `grep -r` from the repo root.
- Run tests against HEAD plus your edits:
  `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 files>`.
  Anything that boots the game or runs a sim check goes through `node scripts/fleet/game-lock.mjs run -- <cmd>`.
- Performance jobs: run the brief's one bench once before and once after, and report both numbers. Never re-run to
  chase a number, never start a capture campaign, never tune values back and forth.
- A moved sim golden you did not intend: report the replay and the hash, then stop. A test that was red before
  you started is not yours.
- **The budget is hard.** At the budget, commit what is green and wired in, or revert your own edits and report two
  lines on why. Never write the word "demo". House style is neon clockwork: never fantasy, never steam.
- Finish with the receipt (design/program/fleet/PROTOCOL.md format).
