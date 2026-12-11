# Codex drive: how to keep building the game (live file)

Any agent continuing the first-hour plan reads this first. Work list: `plans/first-hour/fh2-jobs.json`. Status:
`node plans/first-hour/fh2-status.mjs --json`. One brief per job in `plans/first-hour/briefs/`.

**The goal is a good game the player actually meets. Spend effort where a player would notice; skip checks that
guard against nothing real.** The few hard rules below each prevent a loss that already happened and cost seconds
to follow. Everything else is your judgment.

## Now (12-11 checkpoint)

- Checkpoint: tag checkpoint-2026-12-11 (6e6187ec30fc8be5f495759f98d7d8dcf1275a03), check:sim and all 17 replays green.
- **State:** 476 jobs landed, 231 open. Master is pushed. The 12-10 release is live on Vercel; master is not
  deployed.
- **Order of work:**
  1. Re-record the 47-A golden once the current sim batch settles (check:sim is red at HEAD until then). The
     sweep restore and the Adventure door chooser (Continue / New / Load) landed 12-11 and were played.
  2. PARTIAL follow-ups, and `catalog/built-but-off.md` rows still off: finish the row and turn it on, or delete
     it.
  3. The rest of the list, by `perfStage`, then `playerValue`.
- **Owner calls that stand:**
  - The keyboard flies and the mouse aims. The pointer is never the default steering.
  - Native 1080 stays off until the T4 GPU bench shows 11 ms or less.
- **Orchestrator note 12-11 10:55 (newest, overrides the render manager's job choice):** the last render run tried
  `fh2-u-mining-noise-meter` and `fh2-converge-gun-recoil-by-family` and reverted both for real reasons, so do not
  retake them until their briefs are rewritten. Mining moves the `adv-econ-mining` replay at tick 40, so it is a
  tier 3 sim job for the sim lane with a re-record, not a render job. Recoil's family map does not drive the hull
  nudge that `resolveGunHullNudge` owns, so its brief needs that owner named first. A run that attempts two jobs and
  stops is not a finished run: take the next job at once. Render order now: `fh2-engine-render-micro-motion-offsets-ships`,
  `fh2-look-world-arena-circuit-signage`, `fh2-look-world-foundry-gate-light-shafts`,
  `fh2-feel-environment-totem-read-space`, `fh2-look-world-particle-route-shield-debris-smoke`,
  `fh2-engine-render-instance-rocks` and the remaining instance jobs. Pull a job only after its `dependsOn` landed.
  Shader or model work goes to a Sonnet brief note, not to you. The 47-A golden is stale at HEAD: the sim manager
  re-records it, and nobody else touches it.
- **Orchestrator note 12-11 11:20 (sim lane):** run 1 landed two jobs and released four whose files other agents are editing (new-pilot-ramp, death-makes-a-job, build-round-trip, living food web). Do not retake those until their brief notes are cleared. Take self-contained jobs first, one new file plus its test each, nobody else writing them: `fh2-u-shelf-drop`, `fh2-u-blackout-courier`, `fh2-u-ceres-freight-disaster`, `fh2-u-countersign`, `fh2-u-fourth-toll` (encounter data under src/data/encounters), then `fh2-engine-sim-44`, `fh2-engine-sim-51`, `fh2-perf-static-solids-query` and the other jobs whose files `git status` shows clean. Check for dirty files with `git status --short -- <job files>` before claiming; a dirty file means pick another job, not a claim and release. Each encounter job: read the existing encounters in that folder as the pattern, make it play on the ordinary Adventure route, add one test that drives the real spawner.
- **Owner-reported bugs without a job yet:**
  - pad B on the radio log also shoves the ship;
  - the Foundry crane is silent;
  - the docked Skip is unreachable by pad;
  - the Corsair bar jumps to 100%.

## Who runs it

- **Two Codex lane managers** build jobs themselves, one at a time:
  - `bash scripts/fleet/lead/codex-lane-loop.sh sim` and `... render`;
  - packets `CX-codex-manager-sim.md` and `-render.md` in `design/program/fleet/packets/`.

  The loop restarts a manager when it stops, and ends when two runs in a row land nothing.
- **Reviews** for tier 2 and 3 come from a different model: Ember (`ember11b`) for screens, and a READ-ONLY terra
  run for simulation work.
- **3D work** (models, shaders, looks) goes to Sonnet.
- **Packets:** `run.mjs` needs `Changes:`, `Number:` and `Budget:` lines. Terra packets start with: `Manager note:
  implement now, in this run. Do not stop at a plan.`

## Per job

1. **Pick** the next open job in your lane that you can finish in this run.
   - If it is too big, split it into slices in `fh2-jobs.json` and build the first.
   - If it needs a game boot or the T4, skip it, with one line in its brief.
2. **Build** it wired into the ordinary route, with the old path deleted and no off switch.
3. **Check:** `node --check`, plus the job's few focused tests through `own-tree`:
   `node scripts/test-kit/own-tree.mjs --own=<files> -- <cmd>`.
   - Simulation code: `npm run -s check:sim:quick` twice, with the same hash both times.
   - Anything visible: one still, and look at it.
4. **Review:** one outside read for tier 2 and 3, one fix round, then land or revert.
5. **Land:** commit your exact paths with `[fh2:<id>]` in the subject.
   - A partial landing gets a follow-up job.
   - A revert is a commit whose subject starts `Revert` with the same tag.
6. **Log** one line to `.devshots/codex-drive/log.md`.

**After a batch lands**, someone plays the start of the game for a minute: title, both doors, first flight. The
owner found two broken basics in two seconds that every test had missed.

## Hard rules (each one prevents a loss we already had)

- **Commit only your own paths.** Several agents share one checkout; a commit made through the shared index once
  swept in 43 other files and broke the game. Use the private-index recipe below, then check
  `git show --stat HEAD`.
  ```
  I=$(mktemp); OLD=$(git rev-parse HEAD); GIT_INDEX_FILE=$I git read-tree $OLD
  GIT_INDEX_FILE=$I git update-index --add <paths>; T=$(GIT_INDEX_FILE=$I git write-tree)
  C=$(printf '<msg>' | git commit-tree $T -p $OLD); git update-ref refs/heads/master $C $OLD   # retry if HEAD moved
  git add -- <paths>
  ```
- **A file you import must be committed.** Twice, HEAD imported a file that only existed on one disk. Check with
  `git ls-files --error-unmatch <file>`.
- **Only the commit that lands the code carries the `[fh2:<id>]` tag.** A tagged plan edit marks the job done.
- **Never run these:**
  - `git add -A`, `-N` or `.`;
  - merge, pull, rebase, stash, reset, clean;
  - a restore list built from `git status`;
  - `grep -r` from the repo root, or `git log -S`.

  Each of these has wiped work or hung the machine.
- **Goldens.** A simulation change that moves 47-A or a behaviour-lock replay is re-recorded by one agent after
  the batch, then announced here.
  - If event counts jump or crash by 3x, that is a bug, not a re-record.
  - A change meant to alter nothing must keep the quick hash identical.
- **Machine:**
  - at most two lane loops;
  - one `check:sim` at a time;
  - no game boots by builders;
  - kill a test stuck for 30 minutes, by PID.

  The PC has crashed twice under load.
- **A default that costs frame time** waits for its bench. Make it a `dependsOn` on the bench job.

## Codex rules (paste into every build packet)

- Build exactly what the brief says: the smallest change that puts the deliverable on the ordinary route, with the
  old path deleted. No extra flags, options or abstractions.
- Edge cases a player never meets get one line in the receipt, not code. The exception is anything that crashes,
  loses input or corrupts a save.
- Write one to three tests that drive the real producer. Never set the field by hand.
- Commit only your own paths (recipe above). Never push.
- A golden you moved by accident: report it and stop. A test that was already red is not yours.
- Never write the word "demo". The house style is neon clockwork: never fantasy, never steam.
- End with the receipt (`design/program/fleet/PROTOCOL.md`).
