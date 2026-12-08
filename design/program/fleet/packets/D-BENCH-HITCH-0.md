# D-BENCH-HITCH-0 — the sim bench counts long steps and marks GC pauses (engine job zero)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: plans/first-hour/README.md, "Advisor call 4", ruling 1 (hitches first) and ruling 3 (tail).

Changes: Every bucket's max in the production bench (design/program/vm-results/lane1-prod-bench.md at HEAD: swarm12 p99 49 ms, max 128 ms) is 10-25x its own p95. That pattern looks like a pause landing on whichever system is running. Teach scripts/bench-sim-fight.mjs to say so:
1. In the summary, report the count of steps over 16.7 ms and over 33 ms. Also report the 10 worst steps, each with its tick, its total ms and its top 3 profile buckets.
2. Add a `--gc` flag. Use a perf_hooks PerformanceObserver on 'gc' entries to record every GC pause with its start time, duration and kind, and map each pause to the step it fell in. Report: the GC pause count, the total GC ms, and how many of the over-33 ms steps contain a GC pause of 5 ms or more, as a count and a fraction.
3. Read the bench code at HEAD and state in one paragraph exactly what "Tail mean ms" measures: bench-only bookkeeping, snapshot or diff publish, or something else. Name the function.
Then run once: `node scripts/fleet/game-lock.mjs run -- node scripts/bench-sim-fight.mjs --scene=swarm6 --profile --gc` with NODE_ENV=production. Write design/program/waste/24-hitch-gc.md containing: the command, the machine (this PC, other agents running, so absolute numbers are noisy), the long-step counts, the GC overlap fraction, the 10 worst steps table, and the tail paragraph. Commit the script change, the report and any test in one commit.

Number: The report states the over-33 ms count and the fraction of those steps that overlap a GC pause of 5 ms or more, plus a one-line verdict: "allocation" if the fraction is 0.5 or above, "bursts" if below.

Budget: 40 minutes.

## Files
scripts/bench-sim-fight.mjs
design/program/waste/24-hitch-gc.md (new)
test/bench-sim-fight-hitch-flags.test.mjs (new, optional: argument parsing and the step-to-pause mapping on synthetic data)

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

## Check
The new flags run end to end once through game-lock. Without --gc, the bench's existing output is unchanged apart from the two new count lines. No src change, so check:sim is unaffected; do not run it.

## Do not touch
Anything in src/. Anything outside the three files above.
