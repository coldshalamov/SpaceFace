# D-WASTE-02-A — BATCH: no plant story, coin, ghost or bark fires over a Swarm win, and the plants share one run gate

Status: both jobs are done and in the tree (2026-12-25). Nothing left to build here.

Order: plan job fh2-engine-sim-01 (packet D-FH2-SEAT-17) also edits src/core/runState.js. If `git diff --quiet -- src/core/runState.js` is not clean, do the job without runState.js edits (import the existing liveSurvivalRun/isLiveSurvivalRun) or skip it and say so.
Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register #41 / #2 (twenty-five plant copies of the live-run gate, three omit victory) in design/program/waste/20-semantic-duplicates.md (F1); #45 note: isLiveSurvivalRun / liveSurvivalRun already exist in src/core/runState.js (W5 landed), use that file.

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag. Job 2 imports the function job 1 adds, so job 1 lands first.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Budget: 60 minutes.

## Job 1 — waste-plant-gate-victory: the Nightly ghost reads the shared run gate, which also refuses a won run (riskiest, do first)
Files: src/core/runState.js, src/systems/plants/nightlyGhostPlant.js, test/plants-live-run-gate-a.test.mjs, test/plants-pit.test.mjs
- src/core/runState.js is CRLF and has other agents' uncommitted edits: use scripts/fleet/own-commit.sh and keep CRLF. Add, directly after `liveSwarmRunUntilEnded` (~:335-344), using the file's local SWARM_RULESET_ID (~:323):
```js
// The one gate for a Swarm run content may still fire in: survival kind, Swarm ruleset, and a
// phase that is not inactive, ended or victory (the win window belongs to the results, not to
// story, coin or bark content). Same shape as the plants' old private _liveRun copies.
export function liveSwarmRunInProgress(state) {
  if (!state) return null;
  const run = state.run;
  if (!run || typeof run !== 'object' || run.kind !== 'survival') return null;
  if (run.ruleset !== SWARM_RULESET_ID) return null;
  const phase = run.phase;
  if (phase === 'inactive' || phase === 'ended' || phase === 'victory') return null;
  return run;
}
```
  It deliberately skips the per-tick validator (hand-built plant fixtures are not full run envelopes).
- The plant whose own gate omitted victory: nightlyGhostPlant.js (it tested only inactive|ended). Delete the line `import { isSwarmRuleset } from '../survivalSwarm.js';`, add `import { liveSwarmRunInProgress } from '../../core/runState.js';`, and replace the whole body of `_liveRun()` with `return liveSwarmRunInProgress(this.state);`. Leave `_onResults` ungated: the nightly lines are meant to go out during victory. `run:waveStarted` and `run:waveCleared` only fire while a round is active, so the player sees no change.
- Tests: nightlyGhostPlant is in the PLANTS table of test/plants-live-run-gate-a.test.mjs (inactive, ended and victory answer null; active answers the run), and test/plants-pit.test.mjs has a PL-223 case: a won run times no more rounds and still sends the nightly lines with the results.
Checks: `node scripts/test-kit/own-tree.mjs --own=src/core/runState.js,src/systems/plants/nightlyGhostPlant.js,test/plants-live-run-gate-a.test.mjs,test/plants-pit.test.mjs -- node --test test/plants-live-run-gate-a.test.mjs test/plants-pit.test.mjs test/run-state-tick-gate.test.mjs test/inference-plants-batch9.test.mjs` plus any other test `git grep -l "nightlyGhostPlant" -- test` names; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` (exact hash; a moved hash means a replay reaches a victory phase: report it, do not re-record).

## Job 2 — waste-plant-gate-swap-a: eight plants read the shared run gate instead of a private copy
Files: src/systems/plants/badMagnetPlant.js, src/systems/plants/crowdCoinPlant.js, src/systems/plants/freeForgePlant.js, src/systems/plants/gateGawkerPlant.js, src/systems/plants/loanerGunPlant.js, src/systems/plants/mascotPlant.js, src/systems/plants/medicMulePlant.js, src/systems/plants/onTheCallPlant.js, test/plants-live-run-gate-a.test.mjs
- These eight already exclude inactive, ended and victory (badMagnet :93-98, crowdCoin :150-155, freeForge :86-91, gateGawker :108-113, loanerGun :129-134, mascot :157-162, medicMule :128-133, onTheCall :75-80), so this swap changes nothing for the player. In each file: delete the line `import { isSwarmRuleset } from '../survivalSwarm.js';` (it is used only inside `_liveRun`; `git grep -n isSwarmRuleset -- <file>` must show nothing after), add `import { liveSwarmRunInProgress } from '../../core/runState.js';` beside the other imports (skip if the file already imports from that module: extend that import), and replace the whole body of `_liveRun()` with `return liveSwarmRunInProgress(this.state);`. The old body is: run = this.state && this.state.run; return null unless kind is survival and isSwarmRuleset(run.ruleset); return null on phase inactive, ended or victory; else return run. The new gate gives the same answer for every phase and every state shape (null state, null run, wrong kind, wrong ruleset).
- Create test/plants-live-run-gate-a.test.mjs (new) that, for each of these eight plants (exports badMagnetPlant, crowdCoinPlant, freeForgePlant, gateGawkerPlant, loanerGunPlant, mascotPlant, medicMulePlant, onTheCallPlant), asserts `_liveRun()` returns null for phases inactive, ended and victory and returns the run for active. After the swap, `git grep -n "isSwarmRuleset" -- <the eight files>` is empty.
Checks: `node scripts/test-kit/own-tree.mjs --own=<the nine files above> -- node --test test/plants-live-run-gate-a.test.mjs test/plants-pit.test.mjs test/plants-activation.test.mjs test/inference-plants-batch6.test.mjs test/inference-plants-batch9.test.mjs` plus any test `git grep -l "badMagnetPlant\|crowdCoinPlant\|freeForgePlant\|gateGawkerPlant\|loanerGunPlant\|mascotPlant\|medicMulePlant\|onTheCallPlant" -- test` names; `node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` (exact hash).

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, the six narrower plants (figureheadPlant, oneShotShortPlant, reversedRobberyPlant, rungPlant, sweeperRoutePlant, waveBackPlant: their phase rules are their own), liveSwarmRunUntilEnded and its three callers, and anything outside each job's files.
