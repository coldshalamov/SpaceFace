# CX-fh2-engine-sim-a1-land-pr1365 — AI core (brain, steer, motor, worldView) lands from PR 1365 and the old pack files are deleted
**Changes:** AI core (brain, steer, motor, worldView) lands from PR 1365 and the old pack files are deleted.
**Number:** the brief's Done-when number or check
**Budget:** 90 minutes.

Manager note: implement now, in this run. Do not stop at a plan. If own-commit.sh stalls, commit your exact paths with git commit -m "<msg>" -- <paths>.

## Job entry

```json
{
 "id": "fh2-engine-sim-a1-land-pr1365",
 "title": "AI core (brain, steer, motor, worldView) lands from PR 1365 and the old pack files are deleted",
 "area": "engine-sim",
 "side": "backend",
 "kind": "rebuild",
 "brief": "plans/first-hour/briefs/fh2.engine-sim.a1-land-pr1365.md",
 "lane": "sim",
 "seat": "lane",
 "files": [
  "src/ai/core/brain.js",
  "src/ai/core/motor.js",
  "src/ai/core/steer.js",
  "src/ai/core/worldView.js",
  "src/ai/aiPorts.js",
  "src/systems/tacticalAI.js",
  "src/ai/pack/packBrain.js",
  "src/ai/contextSteering.js",
  "src/ai/packArchetypes.js",
  "test/ai-core-brain.test.mjs"
 ],
 "dependsOn": [
  "fh2-engine-sim-a1-land-pr1365-grid",
  "fh2-engine-sim-a1-bench-crowd"
 ],
 "budgetMin": 90,
 "wave": 0,
 "playerValue": 5,
 "risk": 3,
 "perfStage": 2
}
```

Brief: `plans/first-hour/briefs/fh2.engine-sim.a1-land-pr1365.md`. **Read it in full first, including any "Changed approach" section at its end.** Risk tier 3.
Files you may edit: src/ai/core/brain.js, src/ai/core/motor.js, src/ai/core/steer.js, src/ai/core/worldView.js, src/ai/aiPorts.js, src/systems/tacticalAI.js, src/ai/pack/packBrain.js, src/ai/contextSteering.js, src/ai/packArchetypes.js, test/ai-core-brain.test.mjs (plus new files the brief names).

Other agents are editing this checkout right now. See NOW.md. Their half-done edits are normal: don't be alarmed, don't revert them, don't wait for them. Commit only your own hunks. If a conflict breaks your work, fix it in your next tool call and keep going.

## Manager instructions

Attempt 6. The lead call is at the end of the brief: re-apply the port from the prepared candidate over current HEAD, then take three alternating bench reads each and compare medians. Implement now; budget includes the six bench runs (each takes a couple of minutes). Do not run check:sim yourself unless the brief requires it for landing; the manager runs the sim gate.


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

