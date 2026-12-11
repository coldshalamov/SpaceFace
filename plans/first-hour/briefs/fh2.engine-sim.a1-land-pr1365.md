# fh2-engine-sim-a1-land-pr1365 — land Rebuild A stage 1a (cloud lane 1's AI core) onto master

**Lane:** sim. **Budget:** 90 minutes. **Wave:** 1. **Comes before:** fh2-engine-sim-15, -16, -17 (they build on `src/ai/core/brain.js`).

## What the player gets

Swarm rounds play the same. The enemy brain stops being a stack of layered pack files and becomes one AI core
(`src/ai/core/brain.js`, `steer.js`, `motor.js`) over a correct counting-sort neighbour grid (`src/core/csrGrid.js`).
This is the first step of the 2x sim speed-up. Rebuild A (`plans/first-hour/briefs/rebuild.A-ai-core.md`) is the
largest single block of the tick: tacticalAI is 7.2 of 21 ms at swarm12.

## The work, already written

Devin cloud lane 1 built stage 1a as GitHub PR 1365 (branch `lane1/rebuild-a-ai-core`, head `aae815751b8`; fetched
locally as `refs/remotes/pr/1365`). Read its description with `gh pr view 1365`. Both cloud lanes are out of credits,
so this lane lands it. The PR is 462 commits behind master. `git merge-tree --write-tree HEAD refs/remotes/pr/1365`
shows one conflict, in `scripts/bench-sim-fight.mjs`.

**Files (22):** `scripts/bench-sim-fight.mjs`, `scripts/sim-crowd-stress.mjs`, `src/ai/core/brain.js` (from
`src/ai/pack/packBrain.js`), `src/ai/core/motor.js` (new), `src/ai/core/steer.js` (from
`src/ai/pack/contextSteering.js`), `src/ai/fodderCohort.js`, `src/ai/squadFrame.js`, `src/core/csrGrid.js` (new),
`src/data/aiBehaviours.js` (from `src/data/packArchetypes.js`), `src/data/enemyJobs.js`, `src/systems/aiPorts.js`,
`src/systems/tacticalAI.js`, `src/ui/gameGraphModules.js`, `src/ui/gameGraphWaves.js`,
`src/ui/map/tacticalMapGrammar.js`, and 7 tests (`test/ai-cloak-lost-target`, `ai-core-nineteen-rows`,
`ai-core-roe-flee`, `ai-core-write-path`, `pack-hazard-gaps`, `pkg1-combat-feel-readability`, `swarm-late-rounds`).

## Lead's design call

1. **Take the PR's design as written.** The critic fixes 1, 2 and 5 in its description are binding:
   - steering and control writes run in the `aiPorts` slot after flight;
   - steering runs every step;
   - `--crowd=N` goes through the real `materializeWaveBatch`.
   - The old files are deleted in the same commit, not hidden behind a switch.
2. **Apply it onto today's master.** Do not merge the branch.
   - Start with `bash scripts/fleet/own-commit.sh begin <every path above, old and new>`.
   - Bring each file to "master plus the PR's change" with a three-way apply: `git diff <merge-base> refs/remotes/pr/1365 -- <path> | git apply --3way`. For the renames, write the new file and delete the old one.
   - Resolve `scripts/bench-sim-fight.mjs` by keeping both sides: master's later bench changes and the PR's `--crowd=N` flag.
   - Then `git grep` every name the PR removed (`packBrain`, `contextSteering`, `packArchetypes`) across src, test and scripts, and move any caller that master added since the PR's base.
   - `src/systems/tacticalAI.js` and `src/ai/fodderCohort.js` carry another agent's small uncommitted hunks from 12-08 12:42. Keep them, and let own-commit separate them.
3. **Plays the same.** This is a port, so AGENTS.md's port rule applies:
   - every replay is deterministic run to run;
   - nothing crashes;
   - event and population digests stay close to the old path (the PR promises ±25% on swarm-r1..r4 and r12-tape).
   - Run behaviour-lock with `--jobs=1` in a private `--dir=.devshots/lock/fh2-engine-sim-a1-land-pr1365`. Compare before (HEAD) and after; if the digests are within ±25%, re-record the moved Swarm and boss goldens in the same commit and say which ones moved.
   - The 47a `check:sim` golden must stay exact, or be re-recorded with the reason named.
   - A crash, a stuck or stationary enemy, or a digest outside ±25% means revert. Write two lines on why in notes, so the lead can re-brief.
4. **Checks:**
   - the PR's tests plus `test/swarm-late-rounds.test.mjs`, through own-tree;
   - `node scripts/gen-game-graph-waves.mjs --check`;
   - `npm run -s check:sim` through game-lock;
   - one `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile` through game-lock. Report the `tacticalAI` and `tacticalAI.pack` ms/step before and after, as one read each, with no re-runs to chase noise.
5. One commit, message: `The enemy brain moves into one AI core over a correct neighbour grid; the layered pack files are deleted (Rebuild A stage 1a, from PR 1365) [fh2:fh2-engine-sim-a1-land-pr1365]`.
6. After the commit, comment on PR 1365 with the landing sha and close it: `gh pr comment 1365 --body ...` and `gh pr close 1365`.

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** This one job replaces 16b (same PR). Land in two commits: (1) src/core/csrGrid.js plus its tests with no caller moved (the one grid, cells 160 WU); (2) brain, motor, steer, aiPorts, tacticalAI and deletion of packBrain, contextSteering and packArchetypes. PR 1365 is 462 commits behind and conflicting: land it with merge-tree and commit-tree plumbing, resolving by hand. Dirty files held by another agent go through own-commit. Digests staying within 25 percent of the old path is the plays-the-same judge.
- **Split (2026-12-09):** this job is the final piece of a split of the original 120-minute job. The earlier piece fh2-engine-sim-a1-land-pr1365-grid lands src/core/csrGrid.js and the bench scripts; this piece lands everything else from the PR (the AI core and its callers, tests, and the deletion of the old files). The design call above is the whole design; do only the Build steps listed here.
- **Depends on (current):** none

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile (through game-lock)`
- Before number (source): tacticalAI and tacticalAI.pack ms per step, once (4.33 ms tacticalAI on the reference).
- Target: tacticalAI no higher than before at this stage; event digests within 25 percent; csrGrid exists and is the only grid.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Changed approach

- 12-10 attempt (candidate not committed): the PR's AI core ported cleanly (tests 31/31, check:sim:quick deterministic) but swarm12 tacticalAI rose 3.37 -> 4.23 ms/step (+25.7%, the post-flight steering slot adds 0.22 ms) and Corsair Wing (+75%) and tether-throw (-38%) final event counts left the 25% band. Next attempt: land the grid-backed steering inside tacticalAI first with no new slot, then move the Corsair/tether pack rules, and compare those two replays before touching the rest.
- Replay evidence is in `.devshots/lock/fh2-engine-sim-a1-land-pr1365/before` and the receipt in `.devshots/fleet/runs/CX-fh2-engine-sim-a1-land-pr1365.codex.*`.

- 12-11 attempt (reverted): replacing the pack brain neighbor hash with CSR inside the existing tacticalAI slot measured 0.708 -> 0.744 ms/step through own-tree, failing the no-regression gate. Both runs ended with one ship and no active run; pack mean was 0.04 ms/step, so this bench does not represent the intended crowded fight. Next approach: first repair the swarm12 benchmark so its measured span keeps the run active and a representative crowd, then repeat the in-slot CSR port and the Corsair/tether replay comparison before moving the remaining core.

- 12-11 attempt (reverted): PR core candidate recorded Corsair Wing 1,490 -> 2,678 events (+79.7%) and tether-throw 1,792 -> 7,787 (+334.5%), outside the 25% band. Swarm12 tacticalAI was 38.301 -> 20.800 ms/step and pack 4.216 -> 2.473, but heavy load changed and shared HEAD advanced including physics and flight, so these are not an isolated attribution.
- Next approach: compare on a stable common HEAD, then carry forward the in-slot CSR and Corsair/tether rules before moving the rest; do not re-record goldens until the replay band holds.

- 12-11 02:20 (Manager P2): third attempt reverted on the replay gate, but the gate was polluted: HEAD moved between the before and after recordings, and at that HEAD `physics:impact` was inflated about 7x (6330 vs 887 in swarm-chain) by a physics fix still in flight (fh2-wire-impact-event-dedupe). Tether-throw's +334% events is that inflation, not the AI port. Next attempt: (1) wait until fh2-wire-impact-event-dedupe has landed; (2) record the BEFORE replays and the AFTER replays on the same HEAD in one sitting (before = HEAD, after = HEAD + the port, nothing else moving), (3) compare the event digests with `physics:impact` and `physics:contactsCompleted` excluded, (4) bench: with the repaired crowd bench the first read was tacticalAI 38 ms vs 21 ms candidate (noisy machine); take before and after back to back. Corsair Wing +80% is the one real open question: compare its final event counts per type and find which rule moved.

- 12-11 03:05 (P2): fourth attempt made no change: the builder aborted three baseline recordings because other agents' commits kept moving HEAD. HEAD moving is normal in this shared checkout and is NOT a reason to restart. Record the BEFORE replays and the profile bench now, apply the port, record the AFTER ones straight away (same hour is enough; unrelated commits do not move AI digests by 25 percent). Judge on event type counts excluding physics:impact and physics:contactsCompleted. Do not wait for a quiet HEAD; there will not be one.

- 12-11 05:20 (P2) attempt 5, reverted by the lead's gate (no commit). With impact events excluded all seven replays are inside the 25 percent band (r1 +17.3, r2 -12.2, r3 +5.7, r4 -4.1, r12 tape -2.6, Corsair +21.1, tether +13.1; populations within 3 percent), 31 focused tests green, and tacticalAI.pack went 3.779 to 3.535 ms/step. The only miss: total tacticalAI 30.211 to 32.865 ms/step (+8.8 percent) on one noisy read each. Lead call needed: that margin is inside this machine's run-to-run noise (other benches were running), so either accept the port on the replay band plus pack row, or re-read before/after three times back to back. Private candidate and recordings: .devshots/lock/CX-a1-terra/ and the receipt in .devshots/fleet/runs/CX-fh2-engine-sim-a1-land-pr1365.terra.2026-12-11T08-29-08. gen-game-graph-waves --check also reported oversized waves 1, 6 and 8 in the shared tree (cause not established).

## Lead call (12-11, Manager P3) for attempt 6: three reads each, alternating; land at or below the old median or within 3 percent
- Re-apply the port. A prepared candidate and the script that applied it are in `.devshots/lock/CX-a1-terra/` (`apply-port.py`, `candidate/`, `prepared/`). HEAD has moved since (55c changed `src/systems/aiPorts.js`; 11b, 33c touched physics/flight), so re-merge by hand, keeping 55c's step-grid sensor batch and cloak-track fix. `python3` on this machine is the Windows Store stub and hangs: use `/c/Python314/python` or port the script to node.
- Replay gate: seven replays within 25 percent excluding `physics:impact` and `physics:contactsCompleted` (attempt 5 already passed this).
- Bench gate: on the repaired crowd bench take THREE reads of `node scripts/bench-sim-fight.mjs --scene=swarm12 --profile` on the old path (HEAD) and THREE on the new, alternating old, new, old, new, old, new, back to back. Compare the MEDIANS of the total `tacticalAI` row. Land when the new median is at or below the old median, or within 3 percent above it. Otherwise revert (no commit) and write the six numbers into this brief. A single noisy read is not a verdict.
- Land in the one commit the Build section names; commit by exact paths with git commit -m ... -- <paths>.

- 12-11 attempt 6 (reverted): alternating swarm12 tacticalAI reads in ms/step were old 43.821, new 26.629, old 21.805, new 20.221, old 24.601, new 26.865. Medians: old 24.601, new 26.629 (+8.24%), outside the 3% landing allowance. The machine load varied considerably; the explicit median gate requires reverting, so no game change or PR closure landed.

## Changed approach (P3, 12-11, after attempt 6 gate failed: medians old 24.601 vs new 26.629, +8.24 percent)
Reads were old 43.8, 21.8, 24.6 and new 26.6, 20.2, 26.9; the spread is machine noise, but the lead's median rule is the gate and it failed, so no landing. The pack row improved (median 2.9 to 2.4 ms) and replays held within 25 percent, so the port itself is sound; the cost is in tacticalAI outside the pack row. Next attempt: profile which tacticalAI sub-row grew (steering post-slot, sensor batch) at equal crowd, remove that cost, then repeat the three alternating reads. Run the bench with no builder running beside it.

## Lead call (orchestrator, 12-11 12:55) for attempt 7: LAND IT. The median gate is withdrawn.
Six attempts were reverted over a bench whose identical reads swing 2x (21.8 to 43.8 ms/step); AGENTS.md says differences inside run-to-run noise are not wins and not worth a re-run. What is NOT noise: all seven replays held inside the 25 percent band (excluding physics:impact and physics:contactsCompleted), populations within 3 percent, the pack row improved (median 2.9 to 2.4 ms), 31 focused tests green. The structure is what TARGET.md asks for (one AI core over one grid). New landing rule: land when (1) the seven-replay band holds on the same HEAD (before and after in one sitting), (2) focused tests and `npm run -s check:sim:quick` twice are deterministic with the same hash, (3) one back-to-back bench pair shows no gross regression (new total tacticalAI no more than 25 percent above old on that pair). The GPU/T4 and a quiet-machine bench are taken once per landed batch by the lead, not per attempt. Then delete the old pack files in the same commit as the brief says. If the Corsair or tether replay leaves the band on the same-HEAD pair, fix that rule, do not abandon the port.
