# SIM-SWITCHES-1 — two built-but-off sim speedups are either the default or gone

Seat: DeepSeek (OpenCode). Measure headless, decide by the rule below, build, commit by exact paths. Do not push.
No game boots. Never commit replay goldens (the lead re-records once per batch).

Changes: `src/core/simCoreFlags.js` ships two finished speed paths switched off:
- `simLean` (default false, ~line 175): the tactical AI decides on a 10 Hz schedule with the steering motor
  (read in `src/ai/stack.js`) instead of every hull every tick.
- `s0BodySleep` (default false, ~line 45): resting bodies sleep in physics (`src/core/physics.js`), with saved-state guards.
The Adventure sim step costs ~14 ms p50 against an 8 ms budget (tacticalAI ~30%, physics ~22%). The owner's rule:
built-but-off is not allowed — each one becomes the default or is deleted.

Number: Adventure sim step p50 and p95 (ms) from `node scripts/fleet/game-lock.mjs run -- node scripts/bench-sim-fight.mjs --scene=adventure --profile`,
and the same for `--scene=swarm12`: before → after. Target: Adventure p50 under 10 ms.

Budget: 90 minutes.

## Build
1. Measure: `node scripts/fleet/game-lock.mjs run -- node scripts/bench-sim-fight.mjs --scene=adventure --ab=simLean` and `--ab=s0BodySleep` (the bench's
   own A/B arms; alternate OFF/ON), then both together, then the same on `--scene=swarm12`. Two runs each. Record the
   numbers in the receipt.
2. Decide per flag: if ON is faster beyond run-to-run noise in either scene AND the behaviour-lock replays stay
   deterministic run to run with ON (`node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/sim-switches`
   twice gives the same digests; they may differ from the committed goldens — that is expected) AND nothing throws,
   then WIRE IT IN: make it the default, delete the OFF branch and the flag (every reader, the override plumbing,
   `SF_SIM_LEAN`), and update tests that pinned the old default with the new rule in their message. Otherwise DELETE
   the ON path and the flag the same way. Never leave a switch.
3. Say in the receipt which replays moved (names) and why, so the lead's re-record can cite it.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests for touched files>` (≤8 files per call).
- the 47-A hash compare under the machine lock, `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2` (once with `--own=` empty for the base, once with your files; compare the hashes; never the 20-repeat check:sim, which starved the machine 12-07 and is red until the golden re-record) — the 47-A golden already moved at
  HEAD from other intended changes; report whether YOUR change moves it further, do not re-record.

## Do not touch
`src/systems/telekinesis.js`, `src/core/{clock,timeEffects,wholeSimBrowserWorker,inputCapture,registry,gameState}.js`,
`src/systems/input.js`, `src/combat/{autoTargetMode,targetAcquisition,aimPoint,targetSelect,masslineTargetScoring,aimAssist}.js`,
`src/render/**`, `src/ui/**` (other builders hold them now).
