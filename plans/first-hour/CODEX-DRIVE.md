# Codex drive: how to keep building the game without the lead (live file)

This is the run file for any agent that continues the first-hour plan: a Codex lane manager, a Sonnet session, or
a new lead. It condenses everything learned on the 12-09 to 12-11 runs (about 500 landed jobs, two machine crashes,
several silent breakages). Read it in full before your first job, and re-read **Lead notes** before every job.

The work list is `plans/first-hour/fh2-jobs.json`. Status comes from `node plans/first-hour/fh2-status.mjs --json`
(`{landed, open}`). Each job has a brief in `plans/first-hour/briefs/`. The goal never changes: **make a good game,
wired in** (AGENTS.md).

## Lead notes (newest first; they override everything below)

- **12-11 owner, within 2 seconds of play: "it's obviously screwed up."** Two faults shipped unseen: the
  default steering flew the ship at the pointer (fixed at 85458c9df45: Pilot is the default, keyboard flies and
  mouse aims), and the Adventure door started a game with no Continue/New/Load choice
  (`fh2-fix-adventure-door-chooser`). Rule: **once per landed batch, someone plays the ordinary route for one
  minute and looks**: title, then each door, from a profile WITH a save and one without, the first 30 seconds of
  flight with keyboard and mouse. Use the in-app browser preview (`.claude/launch.json`, `sf-verify`) or the
  Electron launcher; no capture campaign, just eyes. Tests and stills never replace this. The pointer is never a
  flight-direction control in any scheme the game defaults to.
- **12-11 checkpoint (lead stops here).** State at the stop: 476 jobs landed and 231 open. The 12-10 release is
  live on Vercel. Master is newer, pushed, and not deployed.
  - **First, if still open:**
    - `fh2-wire-r4-sweep-restore`: re-commit the hunks that 26760d7294f swept away. The working tree holds the
      right content.
    - Re-record the 47-A golden, then post `check:sim green at <sha>` here.
  - **Next:**
    - every PARTIAL follow-up job;
    - every row of `catalog/built-but-off.md` that is still off. Finish the row and turn it on, or delete it.
  - **Then:** the rest of the list, by `perfStage`, then `playerValue`.
  - **Native 1080:** it stays off until the T4 GPU bench (`fh2-perf-composite-clean-bench`) shows a frame total of
    11 ms or less. It measured 15.6 ms; the flip was reverted at a134cc77bde, and the job now depends on the bench.
- **Owner caveats with no producer yet.** Each needs a job if none exists:
  - pad B on the radio log also shoves the ship;
  - the Foundry crane has no sound producer;
  - the docked Skip cannot be reached by pad;
  - the Corsair bar jumps to 100%;
  - nobody has tried the tether by hand since the aim fix.

## Who runs the work

- **Codex lane managers.** Two of them build jobs themselves, one job at a time per lane:
  - packets `design/program/fleet/packets/CX-codex-manager-sim.md` and `CX-codex-manager-render.md`;
  - started with `bash scripts/fleet/lead/codex-lane-loop.sh <sim|render>`.

  The loop relaunches a manager whenever it stops, and ends after two runs in a row that land nothing. Run at most
  these two loops at once.
- **Reviews come from other models, never from the builder itself:**
  - Ember (`ember11b`) for screens and tier 2;
  - a READ-ONLY terra run for tier 3 simulation work;
  - Sonnet builders (Claude) for 3D work only (models, shaders, looks, VFX), since terra and Ember do poorly at it.
- **Seats:** `terra` = gpt-6.1-terra (code); `ember11b` / `ember11` / `muse11` = Ember 1.1 (screens, reviews, copy).
  - `run.mjs` refuses any packet without `Changes:`, `Number:` and `Budget:` lines.
  - Every terra packet carries this line under its title: `Manager note: implement now, in this run. Do not stop at
    a plan.`

## The loop (per job)

1. **Pick** the next open job in your lane whose `dependsOn` have all landed, and which you can finish **in this
   run**.
   - Skip any job whose brief needs a game boot, a played session or the T4 GPU, and leave one line in its brief.
   - Too big for one run? Split it in `fh2-jobs.json` (new ids chained by `dependsOn`), commit the split, and build
     slice a at once.
   - A job that stopped twice with no code is too wide: split it.
2. **Claim** it in `fh2-jobs.json` and commit the claim with no `[fh2:]` tag. Never touch a job claimed by the other
   lane.
3. **Build** it, wired into the ordinary route. The old path is deleted in the same change, and no off switch is
   added.
4. **Check** through own-tree (`node scripts/test-kit/own-tree.mjs --own=<files> -- <cmd>`):
   - `node --check`;
   - one to three focused tests that drive the live producer;
   - for simulation code, `npm run -s check:sim:quick` twice, with both hashes equal.
   - Visible change: shoot a still (`node scripts/ui-bench.mjs --shot=<id>` or `scripts/engine/world-stills.mjs`)
     and open it.
5. **Review.** Tier 2 and 3 get one outside read through a READ-ONLY packet `CX-<id>-R.md`. The review asks:
   - Where does the player meet this on the default launch?
   - Is the old path deleted? Is there any new off switch or orphan module?
   - What does the player see if this is wrong?

   One fix round, then land or revert. Never a third round.
6. **Land:** commit by exact path with `[fh2:<id>]` in the subject.
   - A PARTIAL landing creates its follow-up job with a brief in the same hour.
   - Revert = a commit whose subject starts `Revert` and carries the same tag. `fh2-status` then reopens the job.
7. **Log** one line to `.devshots/codex-drive/log.md`:
   `<time> <lane> <id> landed|reverted <sha> - <where the player meets it>`.

## Failure modes we hit, and the guard for each

**Commits and the shared checkout** (several agents edit one folder):
- **Swept commit.** 26760d7294f committed with a shared index full of other agents' staged files. It took 43 of
  their files, deleted a module HEAD still imported, and undid three landed features.
  - **Guard:** commit through a private index. Stage only your paths onto HEAD:
    ```
    I=$(mktemp); OLD=$(git rev-parse HEAD)
    GIT_INDEX_FILE=$I git read-tree $OLD
    GIT_INDEX_FILE=$I git update-index --add <paths>
    T=$(GIT_INDEX_FILE=$I git write-tree)
    C=$(printf '<msg>' | git commit-tree $T -p $OLD)
    git update-ref refs/heads/master $C $OLD    # retry if HEAD moved
    git add -- <paths>                          # keep the shared index matching HEAD
    ```
  - Check `git show --stat HEAD` lists only your files.
- **Untracked import.** HEAD twice imported a file that was never committed (`rackBowl.js`, `adventureArrival.js`),
  so a clean checkout failed to load.
  - **Guard:** before committing, run `git ls-files --error-unmatch <file>` for every module your change imports.
- **Plan-only commit carrying a job tag.** Brief or jobs.json edits tagged `[fh2:<id>]` marked unbuilt jobs as
  landed.
  - **Guard:** only the commit that lands the code carries the tag.
- **Mass staging.** `git add -N .` once staged 387 files.
  - **Guard:** never `git add -A`, `-N` or `.`. Never merge, pull, rebase, stash, reset, clean, or build a
    restore list from `git status` or `git diff`.
- **Stale `.git/index.lock`.** It is left behind after a crash.
  - **Guard:** delete it only when no `git` process is running.

**Simulation and goldens:**
- **Goldens move with every landed simulation change.** 47-A (`test/47a.telemetry.save-v27.expected.json`) and 17
  behaviour-lock replays (`design/program/engine/replays/`).
  - **Guard:** one agent re-records, at a pinned HEAD, only after a batch lands:
    - `node scripts/engine/behaviour-lock.mjs record|check [--only=ids]`;
    - prove determinism with two checks;
    - for 47-A, edit `authoritativeHash` and add a note of 260 characters or fewer.
  - Then post `check:sim green at <sha>` in Lead notes.
  - An unintended move: write down the replay and hash, spend at most 10 minutes on it, then stop.
- **Event counts are the sanity check on a re-record.**
  - The overnight ports took `physics:impact` in swarm-chain from 887 to 6330.
  - The dedupe that followed cut crash consequences from 44 to 17, and a second fix was needed.
  - **Guard:** when a golden moves, compare event counts. A jump of 3x or a drop to a third is a bug until shown
    otherwise.
- **A "dead code" delete moved a hash** (0702d770415). Removing `input.autoTargetPath` changed the state the hash
  covers.
  - **Guard:** a delete meant to change nothing must keep `check:sim:quick` identical. Otherwise it is a sim
    change: say so and re-record.

**Builders:**
- **Terra stops early.** It reports a plan instead of code, or ends after one job, or refuses hunks it thinks
  belong to another worker.
  - **Guard:** the implement-now line; "a run that lands nothing is a failure"; name explicitly which
    uncommitted hunks the job owns.
- **Feature flips gated on measurement.** A manager flipped 1080p on by default against a standing call.
  - **Guard:** any default that trades frame time needs its bench row first. Encode it as a `dependsOn` on the
    bench job, not as prose.
- **Refutations can be wrong in both directions.** Overruled examples:
  - a stick-zone tap judged harmless: stick and HUD touches never select;
  - an "escalating shove can re-admit" nit: kept.
  - **Guard:** the lead or reviewer decides by player consequence.

**Machine safety** (the PC crashed on 12-06 and 12-11):
- At most two Codex lane loops, at most one review run per loop, and one `check:sim` at a time.
- No game boots by builders.
- Save tests run through own-tree sometimes hang for hours: kill them by PID after 30 minutes.
- Keep 4 GB or more free; the loop script waits when memory is low.
- Never run many Claude subagents at once (owner, 12-11). Claude usage is scarce.

**Spinning:**
- No measurement campaigns, re-runs inside noise, or probes instead of changes.
- A perf job lands the structure its brief names, with the old path deleted. It reads a headless counter once.
  Frame timings come only from the T4.
- The budget is hard: at the budget, commit what is green and wired in, or revert and write two lines on why.

## Codex rules (paste into every build packet)

- **Scope:** build exactly what the brief says. The design call is made: no redesign, and no abstractions, flags,
  config or future-proofing the brief did not ask for. Write the smallest change that lands the deliverable on the
  ordinary route with the old path deleted.
- **Edge cases:** an edge case off the ordinary route gets one receipt line, not code. Ordinary route means the
  default launch, a window of 1280x720 or more, and current-build saves. The exception is anything that crashes,
  loses input or corrupts a save.
- **Tests:** one to three focused tests that drive the live producer. Never set the field by hand.
- **Commits:** commit only your own paths (private-index recipe above, or
  `bash scripts/fleet/own-commit.sh commit "<msg> [fh2:<id>]" <paths>`), then check `git show --stat`. Never push.
  Never `grep -r` from the repo root or `git log -S`.
- **Running checks:** run tests against HEAD plus your edits through own-tree. `check:sim` is headless and needs
  no game lock.
- **Moved goldens and old reds:** a moved golden you did not intend: report it and stop. A test that was red before
  you started is not yours.
- **Style:** never write the word "demo". The house style is neon clockwork: never fantasy, never steam.
- **Finish:** end with the receipt (`design/program/fleet/PROTOCOL.md` format).
