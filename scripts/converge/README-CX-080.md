# The convergence scoreboard (CX-080)

The bar in `design/overhaul/01_THE_GAME.md` §8 turned into a scoreboard the loop can climb every
hour, and a frame review the loop can grade with vision against a fixed rubric. Nothing here is a
new game system: every number comes from an owner that already exists.

`README.md` in this folder belongs to the ten-minute-card harness (CX-090). This file owns the
scoreboard; the two share the folder, not the files.

```
node scripts/converge/score.mjs --profile=quick     # run the panel + gate, write score.json + DAILY.md
node scripts/converge/capture.mjs --out=<dir>       # photograph the screen moments (no game boot)
node scripts/converge/review.mjs --frames=<dir> --out=<dir> --sheet
                                                    # write the rubric sheet; a vision model fills it
node scripts/converge/review.mjs --frames=<dir> --out=<dir> --judgments=<filled.json>
                                                    # validate it; failures become tickets
node scripts/converge/noise.mjs --runs=3            # measure the deterministic metrics' band
node scripts/converge/rule.mjs --score=<new> --baseline=auto
                                                    # the merge rule on its own
node scripts/converge/score.mjs --profile=daily --with-boot --write-baseline
                                                    # save a green run as the durable baseline
```

`--with-boot` adds the real player boot to CX-006. The default gate omits it and labels the report
incomplete. Skipping the panel or gate is useful for diagnostics. The standalone merge rule and
`--write-baseline` require complete evidence, including current hardware frame and load numbers.
A diagnostic run can finish successfully while its report still says `INCOMPLETE`.

`--write-baseline` writes `scripts/converge/baseline.json` after a complete and unblocked run.
A complete run compares against the newest complete run of its profile, or the committed baseline.

## Where each number comes from

| Metric | Owner of the measurement | This tool's part |
|---|---|---|
| Ten-second test % | CX-007 `runBotSession` (`tenSecondTest`) | runs the fixed panel, pools windows |
| Room-kill share | CX-007 `runBotSession` (`kills.roomShareVsBullets`) | adds room and bullet kills over the panel |
| Verbs used | CX-007 `verbUse` + the pilot's intent lines | counts Pull, Shove, Pin, Bomb, Plow, Line, guns |
| Throws that land | CX-007 `runBotSession` (`throwHitWithin2s`) | pools releases and solid/crushing hostile hits; keeps the one-cause miss log |
| First throw hit | CX-007 `runBotSession` (`firstThrowS`) | median of the session values |
| Release grade | CX-007 `runBotSession` (`releaseGradeMix`) | share of deliberate releases clean or razor; full mix in detail |
| Hummingbird share | CX-007 `runBotSession` (`hummingbird`) | share of latched time with `lineRelation` ANCHOR |
| Danger-read median | CX-007 `dangerReads` | pools every telegraph→evade reading |
| Dead ends | CX-007 `stuckAndDeadEnds` | sums the panel |
| Frame p95 / p99, load | `npm run check:smooth` and its retained capture `report.json` | uses the selected route and verified hardware capture |
| Gate steps | CX-006 show-route gate | reads the exact invocation receipt and reports its coverage and first failure |
| Density test | CX-015 `scripts/density-test.mjs` | **unbuilt**: recorded as unavailable, never 0 |
| Placeholders | CX-053 live scene census | **unbuilt**: `collect/static.mjs` keeps a diagnostic only |
| Presented-hidden | CX-004 residency counters (`player-truth --presented-hold=report`) | **unbuilt here**: recorded as unavailable |
| Wrong-mode lines | CX-061 mode-tagged barks | **unbuilt**: `collect/static.mjs` reports whether tags exist yet |

A metric whose tool does not exist is written into `unavailable` with its owner and the exact tool,
and is never turned into a zero: a zero would pass a merge that broke it. Frame and load numbers are
read for the selected route. Software renderers, instrumented runs, loaded hosts and captures
without an identifiable renderer are excluded. The default age limit is three days.

## The merge rule

A merge must not lower a scoreboard number by more than its noise band. Deterministic numbers (all
the bot metrics and the gate count) carry a band of 0: the panel uses fixed seeds and a fixed session
list, and `noise.mjs` verifies that identical sessions produce identical numbers. Frame and load
numbers carry the spread of three hardware captures on the same clean revision, route and settings.
With fewer repeats, the band stays unmeasured and the rule keeps its 5% fallback. Measurements with
different gate coverage or capture conditions are reported as unmatched.

`--allow=id:reason` records an explained drop: it prints as `EXPLAINED` and does not block, and the
same reason must go into the receipt. A measurement that disappears between runs is treated as a
drop.

## The frame review

`scripts/converge/moments.json` fixes the 24 moments: the screen or beat, the tool that reaches it,
and the criteria that apply. `scripts/converge/rubric.json` holds the questions and the seven
blockers from `FUN_CONVERGENCE_LOOP.md` §3.3. A moment with no frame is `MISSING`, never a pass; a
verdict without the frame that proves it is a sheet error, not a verdict; a failed criterion raises
its blocker automatically and any raised blocker fails the moment.

Screen moments are photographed by `capture.mjs` through the real ui-bench screen modules (no game
boot, no lock). Play moments need a sim run and a beat driver; until one exists they are reported as
missing with the beat still owed.

## Panels

| Profile | Swarm | Adventure | Use |
|---|---|---|---|
| `quick` | 2 personas × 1 seed, rounds 1–3 | — | hourly smoke, minutes |
| `daily` (default) | 6 personas × 1 seed, rounds 1–5 | 2 routes | the daily report |
| `full` | 6 personas × 2 seeds, rounds 1–10 | 1 route per seed | the CX-080 panel when the machine is quiet |

Each session runs in its own child process through CX-007's documented `runBotSession`; a fault
costs one row and is scored as a lost session, not a lost run. The headless sim's speed is a property
of the machine under its current load, so the wall time is printed and judged against the plan's
25-minute bar on every run — never assumed.
