# SIM-STEP-1 — the simulation step fits its budget, so the world never slows

Seat: strongest available (Neon / Claude). Engine work in the simulation only. Read AGENTS.md (engineering
facts bind you) and design/overhaul/21_ONE_OWNER_PLAN.md (owner #5). Do NOT edit src/render/** or
src/ui/** (another builder owns the renderer). Commit in slices, staging ONLY your files by exact path
(`git add -- <paths>`; never add -A, reset, restore, stash, checkout -- . or clean), push to origin master
(merge, never rebase). Never run `git log -S/-G --all` (walks every asset blob). Write RECEIPT.md with RAW
numbers. Never end your turn before the receipt is written.

## What the player feels
The sim runs at a fixed 60 Hz in a worker (src/core/wholeSimBrowserWorker.js). Since ba1c4c76b9 the worker
carries only three ticks of debt, so when a step overruns the whole world slows down uniformly (by
design — no more freeze-then-fast-forward). Live round 6 (.devshots/director/polish/clock-after/summary.txt):
world pace 0.899 overall, **0.585 in the worst 10 s** — the world runs at 58% speed in heavy fighting.
Worker step p50 12.5 ms, p95 worst window 32.6 ms, p99 worst 39.7 ms, max 61 ms, 44 ships median, 520
entities max. Budget: complete step **≤ 8 ms p99** at that density (16.67 ms is the 60 Hz wall interval).

## Known anchors (verify; from design/overhaul/19_PERFORMANCE_EXECUTION_GUIDE.md §1)
- One projectile hit costing ~76 ms on one tick: projectile:hit → damage → entity:killed → nested kill
  callbacks (src/combat/damage.js, src/systems/combat.js, src/core/eventBus.js, aftermath/collision
  consequences, factions, loot, survival rewards).
- Tactical AI ticks of ~39 ms (src/systems/tacticalAI.js, src/ai/stack.js, src/systems/aiPorts.js,
  src/core/spatialHash.js): due cohorts, sensing, candidate queries.
- **Freight stowaways accumulating in Swarm:** 52 ships with keys pl61Stowaway, ridingContainerId,
  nonHostile, ai arrive about five every 40 s from 20 s and appear to stay; ships median doubled from 21 to 44.
  Find the spawner. Do they belong in a Swarm arena at all? Are they bounded and despawned? Do they run full
  AI while riding? An unbounded Adventure feature leaking into Swarm is a bug: fix the leak, not the cost.

## Method (what shipped games do)
1. Attribute first. Use the CPU tape replay and V8 profile (doc 19 "Authority-only exact tape and step
   phase profile"): `node scripts/fleet/game-lock.mjs run -- node scripts/runtime-engine-comparison/capture-tape.mjs --replay=<tape> --authority-zoom=235`
   with `--cpu-prof`, and `--system-tail-tick=` for the slow ticks. If no tape matches round 6, record one
   from a live round-6 run (the probe route below) or use the reference deep tape. Produce a per-system
   ms table: p50, p99 and max per tick.
2. Fix structurally. Staggered AI: each agent decides at 10–20 Hz in fixed staggered cohorts while motion
   and fire revalidation run every tick. Shared spatial queries per tick instead of per agent. One ordered
   consequence phase per kill instead of nested broadcast. No per-tick allocation in hot loops. No O(n²) scans.
   No system ticking for bodies that cannot matter (riding stowaways, far dormant actors) beyond a cheap
   deadline.
3. Determinism: `npm run check:sim` must print sha 4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc
   unless your change intends to move it. If it does, re-record the golden in the same commit and say why.
   Use state.rng and state.simTime only.

## Check
- Per-system table before and after on the same tape.
- Live: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=4 --out=.devshots/director/polish/sim-step-after-<n>`.
  The lock is shared: wait, don't loop. Read the worker line (step p99) and the world line (pace, worst 10 s).
  Target: pace worst 10 s ≥ 0.97 at round-6 density.
