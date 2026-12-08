# D-FH2-FIXSOON-B8 — BATCH: the target card's slow readings, the lean HUD's dead old arms, the towed-coil test

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (at most 3 jobs; commit each job the moment its checks pass; at minute 40 start nothing new). Do not push. No game boots.
Checklist row: gate 23 (.devshots/director/gates/gate23.md): 76ede99ca98 fix-soons and nit, 0f675a0502f nits.

Changes: three small file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree.

Budget: 45 minutes. Commit each job as soon as it is green; never hold a finished job for the others.

## Job 1 — fix8-target-card-slow: the target card keeps refreshing its timed readings, and the stale glance test goes
Files: src/ui/hud.js, test/swarm-glance-chrome.test.mjs, test/helpers/hudElementQueryStandIns.mjs
- 76ede99ca98 changed the target card's slow-readings flag from `targetPanelSlowDue || (hudLean !== null && leanCardSlow) || (++targetPanelRuns % 2 === 0)` to `targetPanelSlowDue || leanCardSlow` (hud.js ~5018, counter removed ~4994). With a live timed status on a target whose range and bearing hold still, the card's timer readings stop ticking. Restore `let targetPanelRuns = 0;` and `const slow = targetPanelSlowDue || leanCardSlow || (++targetPanelRuns % 2 === 0);`. Nothing else in hud.js.
- test/swarm-glance-chrome.test.mjs:44-63 ('an absent round panel is looked up at a fixed 4 Hz, never per call') copies `function contactCrunElement() {` out of hud.js, which 76ede99ca98 deleted; master is red on it. Delete that one test (the rule is pinned by 'lean: steady flight runs no document query...' in test/lean-presentation-hud.test.mjs) and the unused contactCrunElement stand-in in test/helpers/hudElementQueryStandIns.mjs:26.
- hud.js is often dirty with other agents' lines: commit only your hunk with scripts/fleet/own-commit.sh.
Checks: test/swarm-glance-chrome.test.mjs, test/lean-presentation-hud.test.mjs and up to 4 other tests that name the target card (`git grep -l targetPanel -- test`) through own-tree.

## Job 2 — fix8-lean-dead-arms: the lean HUD loses its dead legacy branches
Files: src/ui/floatingText.js, src/ui/orrery/flightCluster.js, src/ui/views/hudStyles.js, test/hud-power-bar.test.mjs, src/runtime/renderPath.js
- After 76ede99ca98, floatingText.js (~343) and orrery/flightCluster.js (~358) hard-code `lean = true` and keep dead else-arms. Fold each `lean ? x : legacy` to x and delete the legacy arm and anything only it used.
- The .sf-cmark CSS in src/ui/views/hudStyles.js (~647-672) is dead; delete it and its pin at test/hud-power-bar.test.mjs:240.
- src/runtime/renderPath.js:5 still names PRESENTATION_LEAN_DEFAULT: remove the name if nothing reads it (`git grep -n PRESENTATION_LEAN_DEFAULT`); leave it if something does.
- Leave src/ui/masslineHud.js alone (another job owns it today). Behaviour on screen must not change: these arms never run.
Checks: `node --check` on each file; test/hud-power-bar.test.mjs and the tests that import floatingText or flightCluster (`git grep -l "floatingText\|flightCluster" -- test`, at most 8) through own-tree.

## Job 3 — fix8-towed-coil-test: the towed-coil test says what it measures and runs alone
Files: test/hazard-totem-floor-law.test.mjs, test/tiers/reference.txt
- Reword the towing test's title, assert message and comment to the measured truth: a whip or a hard corner can hop the drum about 6 WU, up to about 1.2 WU above the hover plane (bound hoverY + 2 stays).
- Drop the stale header sentence and the `process.env.SF_HAZARD_TOTEMS = '1'` line (HAZARD_TOTEMS_DEFAULT_ON is already true).
- In 'towed coil under floor law replays identically', set `towOnce ??= await tow(true)` so it runs alone.
- Add test/hazard-totem-floor-law.test.mjs to test/tiers/reference.txt (it takes ~3 minutes; not the fast tier).
Checks: that file through own-tree once (about 3 minutes), plus `--test-name-pattern "replays identically"` alone.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/ui/masslineHud.js, src/ui/swarmTeaching.js, src/ui/screens/crucible.js, src/ui/loadingPresenter.js, styles/intro.css, src/core/, and anything outside each job's files.
