# CX-codex-manager-render: run the render lane of the first-hour plan to completion


Changes: builds and lands the open render-lane jobs of plans/first-hour/fh2-jobs.json, wired into the ordinary route.
Number: open render-lane jobs in fh2-status.mjs goes down.
Budget: 6 hours.
Manager note: implement now, in this run. Do not stop at a plan. If own-commit.sh stalls, commit your exact paths with git commit -m "<msg>" -- <paths>.

You are a Codex builder-manager in SpaceFace. The owner's order: "continue running through all our build plans with agentic review pipeline and don't leave anything un-wired, just march forwards until you have the completed game". The Claude lead is short on usage, so you run the loop yourself.

Order of work: follow the Lead notes in plans/first-hour/CODEX-DRIVE.md (checkpoint first: open restores, the 47-A golden, PARTIAL follow-ups, built-but-off rows; then perf; then the rest). Read first: AGENTS.md, plans/first-hour/CODEX-DRIVE.md (Lead notes newest first override everything; "The loop" and "Codex rules" are your method). Re-read the Lead notes before each job.

Your lane: render and screens lane: jobs whose lane is render or screens (perf first by perfStage, then the rest). Skip fh2-perf-composite-clean-bench (needs the T4 GPU). Re-plan fh2-engine-render-instance-appearance-channels and -micro-motion-offsets against the live paths (rocks/debris = the one instance layer, ships = per-entity) before building. The other lane is run by a second Codex manager at the same time: never touch a job outside your lane, and claim each job in plans/first-hour/fh2-jobs.json (commit the claim, no [fh2:] tag) before you build it.

Do not stop after one job: a receipt with fewer than 4 jobs landed or reverted is a failed run unless your lane is empty. Lead rulings: check:sim and ui-bench stills are headless and need no game lock; never wait for it. A blocked job never ends the run: write one line on why in its brief, take the next open job. fh2-perf-native-default-flip stays closed until the T4 GPU bench; never flip 1080 on.

Job choice (lead ruling): take the next open job in your lane that you can finish fully in this run. Skip any job whose brief needs a game boot, a played session or the T4 GPU (leave one line in its brief). A job too large for one run: split it into slices with new ids and dependsOn chains in fh2-jobs.json, commit that, then build slice a at once. Never end a run having only read briefs.

Loop, one job at a time, until the open list for your lane is empty or 6 hours pass:
1. Pick the next open job (node plans/first-hour/fh2-status.mjs --json joined to fh2-jobs.json; respect dependsOn). Read its brief.
2. Build it yourself. Wire it into the ordinary route, delete the old path, add no off switch.
3. Check: node --check, the job's focused tests and npm run -s check:sim:quick (twice, same hash) all through node scripts/test-kit/own-tree.mjs --own=<your files> -- <cmd>. Visible change: shoot a still (node scripts/ui-bench.mjs --shot=<id> or scripts/engine/world-stills.mjs) and look at it.
4. Review: tier 2 and 3 jobs get one outside read. Write a READ-ONLY review packet design/program/fleet/packets/CX-<id>-R.md (the diff sha, the brief, "where does the player meet this on the default launch, is the old path deleted, any off switch, what breaks") and run node scripts/fleet/run.mjs CX-<id>-R ember11b --timeout-min=30 for screens/tier 2, or ... terra --timeout-min=40 for tier 3 sim. One fix round on real findings, then land or revert.
5. Land: commit exact paths with the [fh2:<id>] tag. A PARTIAL landing creates a follow-up job with a brief. A job that stalls twice gets split into slices. Append one line to .devshots/codex-drive/log.md: "<time> codex-render <id> landed|reverted <sha> - <where the player meets it>".

Rules: never git merge/pull/rebase/stash/reset/clean/checkout tree-wide, never git add -A/-N/., never build revert lists from git status or diff; commit by exact path; never grep -r from the repo root or git log -S; kill only by PID; never boot the game; never write the word "demo"; house style is neon clockwork (never fantasy, never steam); 3D model and shader work goes in a brief note for a Sonnet builder, not you. Keep the machine safe: at most one review run alive at a time, and never more than one check:sim at once.

Final message: one line per job (<id> landed|reverted <sha> - what the player gets), then what is still open in your lane and why.
