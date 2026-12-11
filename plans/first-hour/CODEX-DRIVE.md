# Codex drive: how manager agents run Ember and Codex through the plan (live file; the lead edits it)

A **manager** is a Sonnet agent. It never writes game code itself. It keeps several builders working in parallel,
reviews each result as it lands, and lands or reverts it. Re-read this file before every job you start: the lead
edits it while managers run, and the newest version wins.

## Lead notes (newest first; they override anything below)

- **12-11 08:00: OWNER: Claude usage is low; Codex runs the loop.** Two Codex terra builder-managers (packets CX-codex-manager-sim and CX-codex-manager-render) build jobs themselves, one at a time per lane, and get outside reviews from Ember (screens, tier 2) or a READ-ONLY terra run (tier 3 sim). No Sonnet managers. Keep the machine safe: the 06:53 session crashed the PC; at most one review run and one check:sim alive per manager. Never commit with the shared index holding other agents' staged files: 26760d7294f swept 43 files in and deleted a live module (restored at e66725665).

- **12-11 04:40: check:sim green at a4db86e96e5.** 47-A golden unchanged; all 17 behaviour-lock replays re-recorded (15 at d37ef8dd0a8, swarm-chain and swarm-tether-throw at 0d9a24593fb after the Chain Reactor / Overclock wild cards), all deterministic.

- **12-11 02:05: check:sim green at cbe1d19b91c.** Goldens re-recorded after the overnight sim ports (47-A 260853ef…, all 17 behaviour-lock replays deterministic). Never run `git add -N` or `git add .`: a stray intent-to-add of 387 files was cleaned up at 02:05.

- **12-11 01:40: terra packets. Learned overnight (Manager R).**
  - Terra stops early on big tier-3 packets and reports a plan instead of code. Every terra build packet carries
    this line under the title: `Manager note: implement now, in this run. Do not stop at a plan. If own-commit.sh
    stalls, commit your exact paths with git commit -m "<msg>" -- <paths>.`
  - A job that stops twice with no code is too wide. Split it into slices of one deliverable each (new job ids,
    with dependsOn chains) before the third try.
  - A manager's plan-file edits (`fh2-jobs.json`, briefs) are committed by the manager when it makes them,
    without an `[fh2:]` tag. Never leave them for the lead.

- **12-10 23:55: a commit tag means "landed".** `fh2-status` counts any commit carrying `[fh2:<id>]` as that job landed.
  - A commit that only adds or edits a brief or a jobs.json entry must NOT carry the tag. One did, and the Mule ram
    and Pelican lane wiring silently counted as done; it is back as `fh2-wire-hull-params`.
  - Run every test and sim gate through `own-tree`, never in the bare working tree: other builders' half-finished
    edits crash it.
  - check:sim and all 17 behaviour-lock replays are green at HEAD (23:55).

- **12-10 23:15: OWNER: "continue running through all our build plans with agentic review pipeline and don't leave
  anything un-wired, just march forwards until you have the completed game".**
  - **March.** Managers run until the open list is empty. A skipped or reverted job still needs finishing: write
    its changed approach into the brief and pick it up again later in the run. Leave a job blocked only on a
    `dependsOn` that is still open.
  - **Wired-in is a review gate, every tier.** Before landing, the manager answers in the log line: *where does the
    player meet this on the default launch?* Name the screen, door, round or system tick.
    - Built but unreached, behind a switch, a second path left alive, or a module with no live importer means
      the job is NOT done: one fix round, then revert.
    - A "PARTIAL" landing must name the follow-up job id it created in `fh2-jobs.json` (with a brief), so the
      rest gets built too.
  - **The built-but-off catalog joins the pool.** `plans/first-hour/catalog/built-but-off.md` rows whose plan job
    is landed or missing are work. The lead's hourly wiring audit turns each one still off into a job in
    `fh2-jobs.json` with a brief. Managers take them like any other job (sim rows to P/S, render rows to R/U).
  - **The lead's hourly pipeline:**
    - push master;
    - full check:sim, then re-record goldens when the moves are intended ports;
    - a wiring audit over the last hour's landed commits;
    - findings become fix jobs, and dead managers are relaunched.

- **12-10 18:10: EVENING RUN. OWNER: "use 6.1 terra in codex, and ember to finish all the plans starting with the
  perf work".** The checkpoint shipped to the web at 2e4c883e039. The 16:00 cutoff and the checkpoint bank lists
  below are void; the pool is now **every open job** in `fh2-status.mjs --json`.
  - **Seats.** Code builds run on `terra` (gpt-6.1-terra), never `codex` (sol). Ember runs on `ember11b` first, then
    `muse11`; run.mjs fails over between Ember routes by itself. Ember takes tier 1-2 jobs (screens, copy, assets,
    docs, tests, deletes of unreachable code); terra takes tier 3 and anything in the sim or render core.
    Refutations for tier 3 go to `terra` with a packet whose first line after the title says
    `READ-ONLY: change no tracked file`.
  - **Order: perf first.** Jobs with a `perfStage` (91 open: 54 sim, 35 render, 2 screens) go first, lowest
    stage first, per the loop below. Non-perf managers run beside them only on jobs that share no file with any
    open perf job; when perf is done, everyone takes the whole list.
  - **Managers and lanes.**
    - **P:** sim perf.
    - **R:** render and screens perf.
    - **S:** sim non-perf.
    - **U:** screens, assets and render non-perf, Ember-heavy.
    - Up to 3 builders per manager at once; never wait between jobs.
  - **Lead calls on the two held jobs.**
    - `fh2-perf-native-default` is open to Manager R. Follow its own brief's branch: run the GPU bench once, and
      flip the default only if 1080 is within 11 ms.
    - `fh2-engine-sim-a1-land-pr1365` is open to Manager P. Land it only if `node scripts/bench-sim-fight.mjs
      --profile` shows the AI row at or below the old path; otherwise revert it and write the changed approach
      into the brief. The jobs that depend on it wait for that answer.
  - **Gates.**
    - Sim jobs: `check:sim:quick` twice with the same hash. Moved replays are expected for ports; the lead
      re-records goldens after each batch.
    - Full boots only through game-lock, and only when a brief says to.
  - **Stability.** A builder still running after its budget + 20 is killed by PID and its own hunks reverted.
  - **Handoff.** A manager whose context is getting long writes one handoff line to `.devshots/codex-drive/log.md`
    (jobs in flight, with their PIDs) and ends; the lead starts a fresh one.

- **12-10 17:24: check:sim green at be4f3f094f1.** Goldens re-recorded.
- **12-10 16:00: CUTOFF.** No new jobs start.
  - Fixes from the bug hunts and the wrap-up boots (the lead's sweep agent) continue until 17:15. Each must be small:
    one cause, one file or two, under 30 minutes.
  - At 17:15 every builder stops. What is not landed by then is reverted to its own hunks.

- **12-10 15:30: A and C join the bug hunt (B rests; its list is blocked).** Same method as D and E: read-only `codexro`
  hunts over today's commits, then one builder per real player-facing finding. Do not overlap D (sim, flight,
  combat, save, input) or E (render, UI, audio, camera).
  - **Manager A: boot, loading, settings, Electron, and the web build.** Cold start to title, title to first fight in
    each door, Continue, settings changes taking effect, quality presets, and the 60 fps cap path. Also
    `test/model-truth-prompts.test.mjs`, red at HEAD on the "Press E to dock again" toast: fix the code or the pin,
    whichever is right.
  - **Manager C: the Swarm run end to end, as a player meets it today.** Hand, ranks, champions with tricks, Tumbler,
    pair names, the clear tally, rank-up, Run Over, and the first-hour Adventure episodes. Hunt contradictions
    between today's many Swarm commits: two announcements at once, a word hiding another, a card that does nothing.
    One builder per real fix.
  - Off limits as before: the tether, orbit and aim code. **No new features. No new jobs after 16:00;** fixes in
    flight finish by 17:15.

- **12-10 15:10: the golden re-record moves to ~16:50.** The tether fix and the sweep's bug fixes still land after
  15:00 and will move replays, so re-recording now would just be redone. Until then, a sim fix's gate is
  `check:sim:quick` twice with the same hash. The full check:sim and the behaviour-lock reds are known and expected
  until the lead posts "check:sim green at <sha>".

- **12-10 15:05: D and E pools = bug hunt over today's work.** Today landed ~150 commits, and the show needs them to
  work together.
  - **Manager D: sim, flight, combat, save, input.** Run read-only `codexro` hunts over today's commits in those
    areas (`git log --since=06:00 -- src/core src/systems src/sim src/ai src/combat src/save src/systems/input.js`).
    Split them into 3-4 packets by area, each asking "what breaks for a player on the ordinary first-hour route?".
    Fix every real, player-facing finding with one builder each. Also regenerate
    `design/program/engine/inventory.json`, `src/ui/gameGraphModules.js` and the localization catalog from HEAD.
  - **Manager E: render, UI, audio, camera.** Do the same over `src/render src/ui src/audio`. Include the doc
    leftovers (`ADAPTER.md`, `presentation/AGENTS.md`, `physics.md`) as tier 1.
  - **Off limits:** tetherGameplay, orbitAssist, flightV3 aim and input latch code. The lead's tether agent holds
    them.
  - Gate per fix: focused tests through the live route, plus `check:sim:quick` twice with the same hash for sim
    files. **No new jobs after 16:00.** Fixes from the sweep continue to 17:15.

- **12-10 14:45: OWNER: "there's almost never any reason for agents to queue."** NO WAITING, from now on:
  - **The lock is only for full boots.** `game-lock` is ONLY for a full game boot (check:play-route, gate:show,
    Electron). Run tests, `check:sim:quick`, replays and ui-bench directly. Never wrap them in game-lock, never wait
    on a lock, a slot or another manager.
  - **Don't wait between jobs.** Launch the next job while the last one is in review; review and build in parallel.
  - **If a launch is deferred, retry it at once.** Use another Ember route or codex, never sleep.
  - **No batched check:sim.** The lead re-records all goldens once at the end. Each sim job's gate is
    `check:sim:quick` twice with the same hash.
  - Memory admission now only refuses when the machine is genuinely short (about 2 GB free RAM).
- **12-10 14:45: OWNER PRIORITY for everything that starts from now on: performance, stability, bugs, and general
  functionality and UX/playability.** No new look or feature jobs start. Finish the ones in flight.
  - The lead's agent is fixing the tether: F grabs what you point at, and a held tethered spin holds without
    drifting. Nobody else touches tetherGameplay, orbitAssist or flightV3 aim.
  - **Every manager, between jobs, looks for playability bugs in its own area and fixes them:** controls that don't
    do what the player expects, wrong targets, drift, dead buttons, stuck states, hitches. Use the owner's tether
    complaint as the model of what matters.

- **12-10 14:15: round-2 calls.**
  - **The Foundry gatehouse reveal stays first.** It is the opening moment. Close `fh2-feel-environment-foundry-first-frame`
    by decision; do not rerun it.
  - **Manager A: your list is exhausted, so your pool is now the tidy list below, in order.** Codex and Ember as usual;
    all tier 1-2.
    1. `test/swarm-juice-hitstop-rearm.test.mjs`: rewrite "champion defeat owns one 50 ms chase hold" to the new rule
       (one 45 ms world stop through timeBeats, no camera hold), with that rule named in the test message.
    2. The comms strip (`fh2-gap-comms-line`) uses hard-coded Space/R keys. Make it read the player's bindings and the
       active pad, as every other prompt does.
    3. Regenerate `src/ui/gameGraphModules.js` (`node scripts/gen-game-graph-waves.mjs`) so the new audio worker modules
       preload.
    4. The leftover `src/render/renderer.js` time-beats hunk (`_timeBeats` → `lifecycle.onDestroy`): commit it if its
       tests pass, otherwise drop only that hunk.
    5. The red Twin-row draft test from curve-09b, and the pickup "collection resolves…" test: fix the code or rewrite the
       pin to today's rule, whichever is right.
    6. Curve-30 announces a clear twice (tally plus objective banner) in later rounds. Keep one: the stencilled clear.
  - **Sim freeze at 15:00 as planned.** After 15:00, no job that moves a replay. The lead re-records 47-A and the
    behaviour-lock replays then.

- **12-10 13:25: new pools for D and E (the Show list is done).** These pools replace the 09:25 note for D and E.
  - **Manager D: early bug sweep first, then Manager C's overflow.**
    - First, shoot every first-hour screen with `node scripts/ui-bench.mjs --shot=<id>`: title, setup, armory, Swarm
      HUD, round end, Run Over, pause, settings, Helios board, hangar or loadout, chart, credits. Open each PNG
      yourself.
    - Fix what a player would notice (clipped, overlapping, unreadable, wrong words, dead controls) with one builder
      per screen. This pulls the 16:00 sweep forward.
    - Then take jobs from the **bottom** of Manager C's bank list upward.
  - **Manager E: Manager B's overflow.** Take jobs from the **bottom** of Manager B's bank list upward.
    `fh2-feel-verbs-flight-never-ignores` comes first if unclaimed.
  - **Claim before launch.** Before launching, write your NOW.md line and check that no other line names the job.
    A/B/C work top down, D/E bottom up, so they meet in the middle.
  - **Log per manager.** Log files are `.devshots/codex-drive/<id>.<manager>.log`; a shared path let one manager
    overwrite another's.
  - The lead does not relaunch jobs any more; that caused today's duplicates.

- **12-10 12:45: Ember fails over by itself.** A run on `ember11`, `ember11b` or `muse11` that hits 3 rate-limit errors
  hands the packet to the next untried Ember route.
  - The handover is a fresh start that keeps the working-tree diff. The first run's process waits for the new run
    and exits with its code, so a manager waiting on it sees one run.
  - **Launch Ember jobs on `ember11b` or `muse11` first.** `ember11` (the owner's account) is the most throttled.
    Never leave a builder sitting in a retry loop.
  - The lead relaunched `fh2-show-reload-deadline` and `fh2-show-legacy-cpu-trail` (they died on the `ember11` limit).
    The lead reviews them; managers leave them alone.

- **12-10 12:45: THREE Ember routes now: `ember11`, `ember11b` and `muse11`.**
  - `muse11` is Ember 1.1 through the Muse app subscription. The owner added usage, and the probe answered.
  - Every manager runs up to **three Ember builders, one per route**, and rotates jobs across them. Codex takes 3D,
    the tier 3 structural rebuilds, and anything Ember failed.
  - A stalled route (15 minutes with no progress) hands its job to another Ember route before codex.
  - `ember11m` (the API key) is still blocked on a billing check: do not use it.
  - Total builders stay under the free-memory guard.

- **12-10 12:35: lead calls on round-1 blockers.**
  - **Intended replay moves are fine today.** The lead re-records every golden (47-A and the 17 behaviour-lock
    replays) once, after the 15:00 sim freeze.
    - A job whose brief demands "exact replays" may move them when the move is the job's intended behaviour and
      `check:sim:quick` gives the same hash twice. Note the replay and the hash in the log.
    - So **Manager B: commit the held `fh2-feel-verbs-time-beats-presentation` diff now**, if its own tests are
      green. The 45 ms heavy-kill world stop is the design call.
  - `fh2-perf-body-passes-roster` stays: it is the base the in/out passes need.
  - Edge AA (FXAA) gets its first real look in the 16:00 sweep stills.
  - A new seat, `ember11m` (Ember 1.1 through the owner's own Muse API key), exists but fails on a billing check.
    Use it only after a lead note says it works.

- **12-10 12:20: Ember has two accounts now: seats `ember11` and `ember11b`.** `ember11b` is the same Ember 1.1 model on
  the second OpenCode Go account, so the two seats carry separate rate limits.
  - Every manager may run **one builder on each** (up to two Ember builders per manager), alternating between them.
  - When one seat stalls (15 minutes with no progress), move that job to the other Ember seat before falling back to
    codex.
  - The Muse app route to Ember is out of allowance until 12-14; do not use it.
- **12-10 12:10: Ember is rate-limited.** The free tier throttles when the whole fleet uses it at once.
  - **At most one ember11 builder per manager;** every other slot runs codex.
  - An Ember builder with no progress in 15 minutes is killed (by PID) and rerun on codex.
  - `fh2-show-first-light-answerer` landed as a deletion of the First Light prompt, which matches the 11:10
    call. `fh2-converge-first-light-offer-delete` is covered by it: skip that job.

- **12-10 11:10: Show list overlaps, settled by the lead.**
  - `fh2-show-first-light-answerer`: **do not build.** `fh2-converge-first-light-offer-delete` wins (one path, the
    prompt goes away).
  - `fh2-show-swarm-worker-death`: build it **on top of** the existing worker heartbeat and restart path
    (`fh2-engine-boot-save-input-17-worker-heartbeat-restart`; check whether it has landed). The restart must land
    the player in round 1 with the armory stop. Never add a second death handler.
  - `fh2-show-warm-shader-samples`: extend the **one** existing program table and warm-up path so it covers every
    variant a first fight uses. Never add a second warm-up.
  - The 49 new `fh2-u-*` jobs from the plan unification are **not today's work.**

- **12-10 10:40: A check:sim red is NOT a revert signal until the lead posts "check:sim green at <sha>" here.** Today's
  intended sim changes move the 47-A golden, and the golden is re-recorded by the lead only. When your batched
  check:sim is red, do two things and nothing more:
  - run `check:sim:quick` twice and confirm both hashes match (determinism is the real gate);
  - log the hash in the log line.

  Revert only on non-determinism (the two hashes differ), a crash, or a test of your own job going red.

- **12-10 09:40: TODAY IS BOUNDED (overrides the 09:25 "every open job" pool).** The owner does not want the
  game left half-built tonight.
  - **Managers D and E** take only the **Show list** at the end of this file. A scout is writing it now and will
    finish by about 10:30. Until it appears, D takes these first:
    - `fh2-content-first-hour-episode-take`;
    - `fh2-content-first-hour-episode-settle`;
    - `fh2-look-screens-sizes-draft-and-results`;
    - `fh2-feel-environment-delete-law-only-rooms-door`.

    E takes these first:
    - `fh2-feel-frame-camera-look-callers`;
    - `fh2-look-bodies-foundry-body-contact-shadow`.
  - **A, B and C:** when your list has nothing startable, take from the Show list. Never take anything else.
  - **Nothing outside the bank and the Show list starts today.**
  - **A chain that cannot finish today does not start.** If a job's later pieces (its dependents in the bank)
    cannot all land by 15:00, leave the whole chain for tomorrow. Every landing must leave the game whole on its own.
  - **New cutoffs (replace the 15:30 and 17:00 ones):**
    - no tier 3 or sim-lane job starts after 15:00;
    - no job at all starts after 16:00.
    - 16:00-17:15 is the **Wrap-up sweep** (section at the end): managers return by 16:00, and the sweep runs as
      its own round.
- **12-10 09:25: MORE LANES, WHOLE PLAN.** Two more managers join, each keeping 3 builders busy (Ember first):
  - **Manager D (the rest of the game):** every open job in lanes `sim`, `screens` and `assets` that is not on
    lists A or C.
  - **Manager E (the rest of the picture):** every open job in lane `render` that is not on list B.

  D and E pick by `playerValue` (highest first), then `wave`, and skip jobs whose `dependsOn` have not landed. As
  A, B and C land work, more of their jobs unlock. The same two holds apply (PR 1365 chain, native-default).

  A, B and C: when your own list has nothing startable, take from the D or E pool in your area rather than
  stopping.

  **Memory guard for every manager:** before starting a builder, check free memory:
  `powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"` (GB). Under 3
  GB, start nothing; review instead until it recovers.
- **12-10 09:20: SPEED FIRST. `NOW.md` REPLACES CLAIMS.**
  - The board is `NOW.md` at the repo root (untracked). Before a builder starts, the manager adds the line
    `HH:MM <manager>/<seat> <job id> <files>`, and deletes it when the job ends.
  - Read `NOW.md` only to avoid starting a job another agent is already on. Stop writing `.devshots/claims/`
    files (old ones may be deleted).
  - **The only lock is `game-lock` for a full game boot,** one agent at a time. Everything else runs freely:
    tests, check:sim, stills, builds.
  - **Every builder packet carries this line, verbatim:** "Other agents are editing this checkout right now. See
    NOW.md. Their half-done edits are normal: don't be alarmed, don't revert them, don't wait for them. Commit
    only your own hunks. If a conflict breaks your work, fix it in your next tool call and keep going."
  - Favour throughput: keep every builder slot full, review fast, and land.
- **12-10 09:05: AWARENESS, NOT LOCKS (owner: the rules were too rigid).** This note overrides every blocking rule
  below: the claim checks, "only claimed files block", the dirty-file rule and the 8-claim cap.
  - **Claims are notices, not locks.** Write `.devshots/claims/<id>` (your manager and the job's files) so others
    can see who is where. Two builders may work in the same file. Pick a different job only when another claimed
    job is rewriting the same function.
  - **Every builder packet must carry the collision rule, verbatim:** "Other agents edit this checkout at the same
    time. An edit you did not make is someone else's live work: never revert it, never `git checkout` or `restore`
    a file, never 'clean up' code you don't recognize. Commit only your own hunks (`own-commit.sh`). If their
    change breaks yours, fix forward on top of it."
  - **A collision is fixed forward,** not prevented in advance. A red caused by someone else's half-landed edit: name
    it in your receipt, work around it, and keep going.
  - **The only hard limits:**
    - at most two real game copies running at once (boots go through `game-lock`, which already serializes
      them, and the day needs almost none);
    - a stop if the machine shows memory pressure.
  - **Headless checks** (`node --test`, check:sim, replays) need no lock beyond `game-lock`'s headless slots, which
    are now 6. Plain `node --test` through own-tree needs no lock at all.
  - Prefer playgrounds over boots: the sim headless, ui-bench stills, world-stills, and focused tests on the live
    producer.

- **12-10 08:45: THE CHECKPOINT DAY. Speed of execution first; 6 pm is the deadline.**
  - **Any driver from the 08:00 round:** finish the job you are on, log it, and return. Start nothing new.
  - **Three managers, each keeping several builders busy at once,** 8 builders in all:
    - **Manager A** (engine speed and stability): 3 builders.
    - **Manager B** (picture, looks and 3D): 2 builders.
    - **Manager C** (the game, screens and clean-up): 3 builders.
  - Each manager works its own ordered list in the **Checkpoint bank** at the end of this file.
  - **Seats. Free first.**
    - `ember11` (Muse Ember 1.1 on OpenCode Go: free, very fast, near Sonnet-level at code) is the default
      builder for every job that is not 3D.
    - `codex` (GPT 6.2 Sol) builds:
      - every 3D model, material, shader or lighting look job;
      - the structural rebuilds in perf stages 2, 4 and 5 that are tier 3;
      - any job Ember failed once (reverted, or still wrong after its fix round).
    - Never use `terra` while Ember is answering. It is a fallback only for the case where Ember is down.
  - **Parallel, pipelined.**
    - Start each builder in the background:
      `node scripts/fleet/run.mjs CX-<id> <seat> --timeout-min=<budget+20> > .devshots/codex-drive/<id>.log 2>&1 &`.
    - Keep your builder count full. While builders run, review whichever one finished first.
    - Never wait on one builder while another slot is idle.
    - Two builders never hold the same file: check every claimed job's files before you start each one. A file that is dirty but not named by a claimed job does not block: the builder commits only its own hunks (`own-commit.sh begin` before its first edit).
    - **Global cap: 8 builders on the machine.** Before you start a builder, count `ls .devshots/claims | wc -l`. At 8 or more, review instead of starting one.
  - **Review stays to the tier** (the review step of the loop below), with these changes for speed:
    - The manager reads every diff itself.
    - Tier 3 also gets one `codexro` refutation (a read-only packet asking it to refute the commit).
    - Tier 1 gets no second reviewer.
    - One fix round, then land or revert.
  - **check:sim queues on the game lock.** Batch it: run it once after two or three sim commits land, not once
    per job. If it goes red, the newest sim commit is the suspect.
  - **No captures, no game boots.** The machine is too noisy for timing. A perf job lands on its tests, on its
    counter or bench row where the brief has one (taken once), and on review. It is not judged on frame timings
    from this machine.
  - **Log** every job in `.devshots/codex-drive/log.md` with `seat=`, `fixes=` and `reverted=`.
  - **Cutoffs.** Start no tier 3 job and no sim-lane job after 15:30. Start no job at all after 17:00.
  - **Not today:** `fh2-engine-sim-a1-land-pr1365` and every job that depends on it, which holds the AI chain (its
    port moved replays outside the band, not just timing). Also not today: `fh2-perf-native-default`; the lead
    makes the 1080 call himself.
  - **Stop condition.** At 17:15, land or revert whatever is open, release your
    claims and return.
- **12-10, after the machine crash.** Three jobs were mid-build when the machine went down:
  `fh2-engine-boot-save-input-40-first-run-graphics-preset`, `fh2-engine-sim-48b` and
  `fh2-look-world-helios-planet-read`. Their files hold that job's own unfinished Codex edits, so the dirty-file rule
  does not block these three.
  - The driver that picks one tells Codex the edits in the job's files (`git diff -- <files>`) are its own
    unfinished work from a crashed run: finish from them, or remove them hunk by hunk if they are wrong.
  - Never `git checkout` a whole file without first checking that `git diff` shows only this job's hunks.

## The loop (one job at a time per driver)

1. **Pick.** Run `node plans/first-hour/fh2-status.mjs --json`. From the open jobs in your lane, keep those where:
   - every `dependsOn` id has landed;
   - none of the job's `files` is named by a claimed job (an unclaimed dirty file is a stale leftover: build over it; own-commit commits only your own hunks);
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
   - Tier 3: also a read-only Codex refutation: `run.mjs CX-<id>-R codexro`, with a packet asking it to refute the
     commit. For sim commits, the manager runs `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim` once
     per two or three landed sim commits. If it is red, the newest sim commit is the suspect: revert it, then rerun.
   - Perf jobs: the structure named in the brief is in, the old path is gone, and any headless counter or bench row
     the brief names moved the right way (read once). Never judged on frame timings from this machine.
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
- Performance jobs: no timing captures on this machine (it is too noisy). Land the structure the brief names with
  the old path deleted, and report the brief's counter or bench row once if it has a headless one. Never re-run to
  chase a number, and never tune values back and forth.
- Do not run check:sim yourself; the manager batches it. Run only your focused tests.
- A moved sim golden you did not intend: report the replay and the hash, then stop. A test that was red before
  you started is not yours.
- **The budget is hard.** At the budget, commit what is green and wired in, or revert your own edits and report two
  lines on why. Never write the word "demo". House style is neon clockwork: never fantasy, never steam.
- Finish with the receipt (design/program/fleet/PROTOCOL.md format).

## Checkpoint bank, 12-10 (land by 17:30; the lead deploys at 18:00)

Each manager takes jobs from the top of its own list (skipping any not yet ready or claimed). Jobs reached after 17:00 do not start. A job not on these lists does not start today. `fh2-engine-sim-a1-land-pr1365` is held for a lead design call (the port measured +25% AI cost).

### Manager A: engine speed and stability (44 jobs)
1. `fh2-perf-bench-rows` (sim, r1, 60 min, perf 1)
2. `fh2-perf-p99-gate` (sim, r3, 80 min, perf 1)
3. `fh2-engine-render-worker-single-publish` (sim, r3, 60 min, perf 2)
4. `fh2-engine-sim-39` (sim, r3, 80 min, perf 2)
5. `fh2-engine-sim-32` (sim, r3, 90 min, perf 2)
6. `fh2-engine-sim-34` (sim, r3, 90 min, perf 2)
7. `fh2-engine-sim-36` (sim, r3, 90 min, perf 2)
8. `fh2-perf-classify` (sim, r3, 80 min, perf 2)
9. `fh2-engine-sim-33` (sim, r3, 80 min, perf 2)
10. `fh2-engine-sim-35` (sim, r3, 60 min, perf 2)
11. `fh2-perf-body-passes-roster` (sim, r3, 60 min, perf 2)
12. `fh2-perf-binary-vitals-columns` (sim, r3, 85 min, perf 2)
13. `fh2-engine-sim-15` (sim, r3, 80 min, perf 2)
14. `fh2-engine-sim-16` (sim, r3, 60 min, perf 2)
15. `fh2-perf-body-passes-in-out` (sim, r3, 90 min, perf 2)
16. `fh2-engine-render-in-flight-build-queue-delete` (render, r2, 90 min, perf 4)
17. `fh2-engine-boot-save-input-31-save-index-patch-on-write` (sim, r3, 60 min, perf 4)
18. `fh2-engine-boot-save-input-08-program-binary-cache-delete` (render, r2, 45 min, perf 4)
19. `fh2-engine-boot-save-input-09-programs-one-compile-gate` (render, r3, 90 min, perf 4)
20. `fh2-engine-render-fence-delete` (render, r3, 90 min, perf 4)
21. `fh2-engine-boot-save-input-32-save-chain-fixture-ladder` (sim, r3, 90 min, perf 4)
22. `fh2-gap-pool-caps-table` (sim, r3, 80 min, perf 4)
23. `fh2-perf-program-table-veil-feed` (render, r3, 80 min, perf 4)
24. `fh2-engine-render-residency-fold` (render, r3, 90 min, perf 4)
25. `fh2-engine-boot-save-input-07-sim-init-at-title` (sim, r3, 90 min)
26. `fh2-engine-boot-save-input-06a-worker-urls-to-core` (render, r3, 40 min)
27. `fh2-engine-boot-save-input-36a-save-restore-staged-validate-swap` (sim, r3, 75 min)
28. `fh2-engine-boot-save-input-33-save-crash-fuzz-gate` (sim, r3, 90 min)
29. `fh2-engine-boot-save-input-43-load-card-required-ship-meshes` (render, r3, 75 min)
30. `fh2-perf-fight-hud-bench` (screens, r2, 80 min, perf 5)
31. `fh2-perf-closed-hull-merge` (render, r2, 90 min, perf 5)
32. `fh2-engine-render-archetype-id-column` (sim, r3, 60 min, perf 5)
33. `fh2-engine-render-readiness-dead-lines-delete` (render, r2, 40 min, perf 5)
34. `fh2-engine-render-instance-table-feed` (render, r3, 90 min, perf 5)
35. `fh2-engine-render-facade-copy-delete` (render, r3, 90 min, perf 5)
36. `fh2-engine-render-instance-appearance-channels` (render, r3, 90 min, perf 5)
37. `fh2-engine-render-micro-motion-offsets` (render, r3, 90 min, perf 5)
38. `fh2-engine-sim-07` (sim, r3, 60 min, perf 6)
39. `fh2-engine-sim-54` (sim, r3, 80 min, perf 6)
40. `fh2-engine-sim-55a` (sim, r3, 60 min, perf 6)
41. `fh2-perf-audio-pcm-check` (sim, r1, 50 min, perf 6)
42. `fh2-perf-static-solids-query` (sim, r3, 80 min, perf 6)
43. `fh2-engine-sim-55b` (sim, r3, 45 min, perf 6)
44. `fh2-engine-sim-11` (sim, r3, 90 min, perf 6)

### Manager B: picture, looks and 3D (28 jobs)
1. `fh2-perf-edge-aa` (render, r2, 90 min, perf 3)
2. `fh2-perf-bloom-size-table` (render, r2, 70 min, perf 3)
3. `fh2-engine-render-wide-receivers-last` (render, r2, 45 min, perf 7)
4. ~~`fh2-perf-native-default`~~ (lead only) (render, r2, 60 min, perf 3)
5. `fh2-perf-graph-no-normal-pass` (render, r2, 90 min, perf 7)
6. `fh2-engine-render-particle-overdraw-budget` (render, r2, 60 min, perf 7)
7. `fh2-engine-render-ship-lod-all-hulls` (render, r2, 80 min, perf 7)
8. `fh2-feel-verbs-time-beats-presentation` (render, r3, 60 min)
9. `fh2-feel-verbs-verb-stills` (render, r2, 75 min)
10. `fh2-feel-swarm-curve-24` (assets, r2, 90 min)
11. `fh2-feel-environment-totem-models-foundry` (assets, r2, 90 min)
12. `fh2-look-world-lagrange-own-light` (render, r3, 80 min)
13. `fh2-look-world-place-light-rig-from-sky` (render, r3, 70 min)
14. `fh2-feel-verbs-tk-shatter-shards` (render, r2, 30 min)
15. `fh2-feel-verbs-impact-chain-table` (render, r3, 70 min)
16. `fh2-feel-swarm-curve-07` (render, r2, 60 min)
17. `fh2-feel-swarm-curve-08` (render, r2, 80 min)
18. `fh2-feel-frame-23-tk-colour-cutout-slow-time` (render, r3, 90 min)
19. `fh2-look-world-particle-pool-callers-move` (render, r3, 60 min)
20. `fh2-look-world-helios-arrival-frame` (render, r2, 45 min)
21. `fh2-feel-verbs-big-throw-shake` (render, r2, 40 min)
22. `fh2-feel-verbs-flight-never-ignores` (render, r2, 60 min)
23. `fh2-feel-swarm-curve-24b` (assets, r2, 90 min)
24. `fh2-look-world-helios-harbour-underlay` (render, r2, 90 min)
25. `fh2-engine-render-one-hitstop-writer` (render, r2, 45 min)
26. `fh2-engine-render-pace-assist-look` (render, r2, 45 min)
27. `fh2-feel-swarm-curve-25` (render, r2, 75 min)
28. `fh2-feel-verbs-rank-up-moment` (render, r2, 40 min)

### Manager C: the game, screens and clean-up (54 jobs)
1. `fh2-feel-swarm-curve-02` (sim, r3, 75 min)
2. `fh2-feel-swarm-curve-04` (sim, r3, 80 min)
3. `fh2-feel-swarm-curve-05` (screens, r3, 90 min)
4. `fh2-feel-swarm-curve-19` (sim, r3, 70 min)
5. `fh2-feel-environment-totems-on` (sim, r2, 40 min)
6. `fh2-content-first-hour-adventure-five-beats` (sim, r3, 75 min)
7. `fh2-feel-swarm-curve-12` (sim, r3, 70 min)
8. `fh2-feel-swarm-curve-27b` (sim, r2, 60 min)
9. `fh2-feel-environment-foundry-first-frame` (sim, r3, 60 min)
10. `fh2-content-first-hour-first-hand` (sim, r3, 45 min)
11. `fh2-feel-swarm-curve-34` (sim, r3, 40 min)
12. `fh2-feel-swarm-curve-32` (sim, r3, 60 min)
13. `fh2-feel-swarm-curve-16` (sim, r3, 75 min)
14. `fh2-feel-verbs-rope-live-spring` (sim, r3, 60 min)
15. `fh2-feel-swarm-curve-06` (sim, r3, 80 min)
16. `fh2-feel-swarm-curve-27` (sim, r3, 75 min)
17. `fh2-feel-environment-environment-verb-sounds` (assets, r2, 70 min)
18. `fh2-feel-environment-lagrange-mass-and-rim` (sim, r3, 80 min)
19. `fh2-engine-render-pace-assist` (sim, r3, 75 min)
20. `fh2-converge-kill-words-sim-marker` (sim, r3, 45 min)
21. `fh2-gap-comms-line` (screens, r3, 75 min)
22. `fh2-feel-frame-30-teach-lock-first-hostile` (screens, r2, 60 min)
23. `fh2-feel-swarm-curve-30` (screens, r2, 55 min)
24. `fh2-feel-swarm-curve-31` (screens, r2, 60 min)
25. `fh2-feel-swarm-curve-26` (sim, r2, 30 min)
26. `fh2-feel-environment-lagrange-slingshot` (sim, r3, 70 min)
27. `fh2-converge-tumbler-gun-in-the-hand` (sim, r3, 40 min)
28. `fh2-feel-verbs-silent-verbs-wiring` (screens, r2, 55 min)
29. `fh2-feel-swarm-curve-26b` (sim, r2, 30 min)
30. `fh2-feel-environment-cryo-mass-and-rim` (sim, r3, 75 min)
31. `fh2-feel-frame-16-delete-dom-reticle-and-pip` (screens, r2, 80 min)
32. `fh2-feel-frame-25-touch-tap-select` (sim, r3, 75 min)
33. `fh2-feel-environment-foundry-billet-prop` (sim, r3, 60 min)
34. `fh2-content-first-hour-adventure-skill-marks` (sim, r3, 45 min)
35. `fh2-content-first-hour-run-over-build-and-again` (screens, r2, 75 min)
36. `fh2-feel-frame-18-rope-one-mark-and-word` (screens, r2, 75 min)
37. `fh2-feel-swarm-curve-38` (sim, r1, 45 min)
38. `fh2-feel-swarm-curve-10b` (sim, r3, 60 min)
39. `fh2-content-first-hour-47a-towed-sample` (sim, r3, 90 min)
40. `fh2-content-first-hour-hull-first-chains` (sim, r2, 45 min)
41. `fh2-look-screens-run-over-best-moment` (screens, r2, 45 min)
42. `fh2-feel-verbs-pad-hero-rumble` (sim, r3, 25 min)
43. `fh2-converge-copied-helpers-one-export` (sim, r3, 45 min)
44. `fh2-converge-dead-input-rope-branches-delete` (sim, r3, 45 min)
45. `fh2-converge-dead-ui-modules-delete` (screens, r2, 60 min)
46. `fh2-converge-det-math-delete` (sim, r3, 30 min)
47. `fh2-converge-old-drill-screen-delete` (screens, r2, 60 min)
48. `fh2-converge-standing-reds-fixed` (sim, r2, 45 min)
49. `fh2-converge-title-attract-tape-delete` (sim, r3, 35 min)
50. `fh2-feel-environment-switches-closeout` (sim, r3, 35 min)
51. `fh2-feel-environment-floor-law-always-on` (sim, r3, 50 min)
52. `fh2-converge-dead-sim-data-modules-delete` (sim, r3, 60 min)
53. `fh2-converge-legacy-touch-delete` (screens, r3, 45 min)
54. `fh2-converge-station-signs-and-small-ui-exports-delete` (screens, r2, 30 min)

## Wrap-up sweep, 16:00-17:15 (run by the lead as its own round)

The goal is a first hour with no weird surprises when the owner shows it. One round, with fixes landing as found:
1. **One played route.** `npm run check:play-route` (both title doors), then `npm run gate:show`, each run once
   through `game-lock`. These are the only full boots of the day.
2. **Stills.** A `ui-bench --shot` of every screen on the first-hour route (title, both doors, HUD in a fight, level-up
   hand, Run Over, station, pause, settings, save), plus `world-stills` of Foundry, Helios and Lagrange. Each
   PNG is opened and looked at, for broken glyphs, overlaps, unreadable text, missing models and pink or black
   materials.
3. **Today's diffs.** One `codexro` batch review of every commit landed today. It asks only one question: what
   does the player see if this is wrong? Crash, lost input, broken save, a stuck screen, a visual glitch.
4. **Fix forward.** Every finding becomes a small fix packet on ember11 (codex for 3D), landed or reverted by
   17:15. A commit that cannot be fixed by then is reverted. Edge cases off the ordinary route get a note, not a
   fix.

## Show list (bounded; written by the show scout; Managers D and E build these)

0. `fh2-perf-hybrid-cpu-qos`: being built by the lead now; skip it.

(Scouted 12-10 from today's Noticed lines. ui-bench stills timed out on the busy machine, so the wrap-up sweep still owes a look.)

1. `fh2-show-contact-glyphs` (screens, r2, 40 min) — The HUD contact roster prints empty squares (missing glyph) after ALLY/HOSTILE tags → Every tag uses glyphs the HUD font draws, or plain text. Files: src/ui/hud.js, src/ui/contactCensus.js, src/ui/galaxyMap.js, test/hud-contact-glyphs.test.mjs. Check: ui-bench --shot=flight-contacts opened and read, plus a test that every roster string is in the font range.
2. `fh2-show-helios-traffic` (sim, r2, 45 min) — Flying around Helios you see one lone civilian ship → Several visibly different haulers and shuttles moving between stations. Files: src/systems/adventureTraffic.js, scripts/engine/world-stills.mjs, test/adventure-traffic.test.mjs. Check: adv-helios-traffic world-still shows 4+ civilians, test counts live producer output.
3. `fh2-show-credits-raw-key` (screens, r1, 20 min) — Credits shows 'rapier.rs' and '@dimforge/rapier3d-compat' as raw keys → Credits shows readable names (Rapier physics) with licence line. Files: src/ui/screens/credits.js, src/data/credits.js, test/credits-screen.test.mjs. Check: ui-bench --shot=credits still plus a test of display names.
4. `fh2-show-asteroid-hologram` (render, r2, 50 min) — Rocks near the station look see-through and icy → Solid rock with proper diffuse and rim, no transparency. Files: src/render/asteroid/, src/render/materials/asteroidMaterial.js. Check: helios world-still opened and looked at.
5. `fh2-show-engine-audio-remote` (sim, r2, 35 min) — Other ships fly past with almost no engine sound → NPC engines swell with throttle as the flight telemetry actually reports it. Files: src/audio/audioSystem.js, test/audio-npc-engine.test.mjs. Check: test feeds the live telemetry shape, not hand-set fields.
6. `fh2-show-perf-posture-note` (screens, r1, 25 min) — Settings advice contradicts the new Balanced@60 first-run pick; no 45 option → Settings note matches the Balanced pick; picker offers 30/45/60/uncapped. Files: src/ui/screens/settings.js, test/settings-video-note.test.mjs. Check: ui-bench --shot=settings-video still and a test.
7. `fh2-show-stale-frame-hashes` (screens, r1, 25 min) — Frame-reference ratchet fails so every UI change reports red → Hashes refreshed for outfittingGuidance in budgets and source manifest; sfq-b064 test green. Files: design/frontend/budgets.json, design/frontend/source-manifest.json, test/sfq-b064-fit-felt.test.mjs. Check: node --test on that file and check-module-risk.
8. `fh2-show-red-at-head` (sim, r2, 60 min) — Nothing visible, but the gate hides real breaks behind standing reds → Each red either fixed or its stale expectation rewritten with the new rule. Files: test/, scripts/check-launch-policy.mjs, test/propulsion-authority.test.mjs. Check: those tests green via own-tree.
9. `fh2-show-first-light-answerer` (sim, r2, 40 min) — New Game path carries a dead first-light flag and stray prompt wiring → One first-light path: dead writes and the stale answerer deleted. Files: src/main.js, src/systems/devSectorJump.js, scripts/player-truth/routes.mjs. Check: node --test on first-light tests, check:play-route source read.
10. `fh2-show-reload-deadline` (sim, r3, 50 min) — If the screen goes dark during the show, Reload may do nothing → Every reload has a deadline; a lost-GPU event during load keeps its retry. Files: electron/main.cjs, test/electron-reload.test.mjs. Check: node --test with the fake window harness.
11. `fh2-show-swarm-worker-death` (sim, r3, 50 min) — A rare crash drops the viewer to the title with no run → Recovery restarts round 1 and still shows the armory stop. Files: src/main.js, test/swarm-recovery.test.mjs. Check: node --test on the recovery path.
12. `fh2-show-warm-shader-samples` (render, r2, 45 min) — A first hit, throw or explosion stutters the frame → Warm samples cover every effect variant a first fight meets. Files: src/render/vfx.js, test/vfx-warm-samples.test.mjs. Check: test lists warmed variants against the variants the fight spawns.
13. `fh2-show-legacy-cpu-trail` (render, r2, 35 min) — Wasted work and doubled trails risk on ship wakes → One trail system; legacy renderer deleted, callers moved. Files: src/render/vfx.js, test/vfx-trails.test.mjs. Check: node --test and a flight-still.
14. `fh2-show-physics-doc-stale` (screens, r1, 15 min) — A reader (or agent) is told a deleted system exists → Doc describes only the Rapier path. Files: docs/systems/physics.md. Check: read the doc.
15. `fh2-show-ui-bench-time` (screens, r1, 25 min) — Tooling: timed shots silently ignore the flag → parseBenchArgs accepts --time and shots honour it. Files: scripts/lib/uiBenchBatch.mjs, test/ui-bench-args.test.mjs. Check: node --test on parseBenchArgs.
16. `fh2-show-parts-library-import` (assets, r2, 30 min) — Boss ship parts fail to load when built from HEAD → The export exists and is committed with its hunk. Files: src/data/partsLibrary.js, test/parts-library.test.mjs. Check: node --test through own-tree.
17. `fh2-show-settings-tabs-look` (screens, r1, 30 min) — Possible clipped or overlapping text on tabs nobody looked at → Each settings tab shot, opened, and any clipped text fixed. Files: src/ui/screens/settings.js. Check: ui-bench --shot settings-gameplay-end, settings-audio, settings-controls opened.
