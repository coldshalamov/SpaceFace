# SIM-COST-1 — the world keeps full speed in a busy Swarm round (headroom for the sim step)

Seat: DeepSeek (OpenCode Go, max reasoning) or Devin. Files: whatever owns the cost — src/ai/stack.js and the
tactical think / sensor batch / classify path (src/systems/tacticalAI.js, src/ai/perception.js, src/ai/shipDecision.js),
src/core/physicsAuthority.js and the impacts fan-out / sync / projectile sweep, src/systems/fields*.js, plus tests and
scripts/bench-sim-fight.mjs (report lines only). NOT src/render/**, NOT src/ui/** (other lanes).

## Why
The owner's laptop (Intel Core Ultra 7 155U) runs the sim in a worker at a fixed 60 Hz (16.7 ms per step). In the
round-6 Swarm gate the worker step p50 is 13–15 ms, so any other load on the machine makes the worker shed steps and
the whole world runs slow: `world.pace` 0.912 on a busy machine, 0.97–0.99 quiet; the same commit gave 0.967 and 0.92
(`.devshots/perf/check-backend-*/summary.txt`, field `workerShedSteps` 200–650). The owner plays the game in front of
developers tomorrow evening, likely with screen sharing or recording running — the world must not slow down then.
Headless profile (busy machine, so absolute numbers are ~3× the in-game worker; the proportions hold):
`node scripts/bench-sim-fight.mjs --scene=swarm6 --steps=2400 --warm=600 --profile`
- physics 13.7 ms/step (physics.authority 11.4: worldStep 7.7, impacts 2.5 of which fan-out 2.1, post/sweepProjectiles
  1.7, sync 1.2; sg02 preStep 2.3 / worldStep 2.1 / publish 1.6)
- tacticalAI 11.4 (think 7.1 — already phased at 3 ticks, so ~1.4 ms per hull think; stack.sensorBatch 3.9;
  classify 2.1; decisionsAndManeuvers 1.7; apply 1.5)
- fields 4.0 (forces 1.8, members 0.9, query 0.7)
- 719 deaths / 783 spawns in 51 s sim (projectile churn).

## Do
1. Function-level profile: `node --cpu-prof --cpu-prof-dir=.devshots/sim-bench scripts/bench-sim-fight.mjs
   --scene=swarm6 --steps=2400 --warm=600` and `node scripts/cpu-profile-callers.mjs` on the result. Name the top
   self-time functions under think, sensorBatch, classify, impacts fan-out, sweepProjectiles, fields.forces.
2. Fix them with architecture, the way a shipped game does: shared spatial queries computed once per tick and read by
   every hull (not per-hull scans), cached per-think results reused between think ticks, typed arrays / reused
   scratch objects instead of per-step allocation, no repeated sorts or Map rebuilds per step, broadphase for
   projectile sweeps. Do NOT make the AI dumber, slow its reactions or cut the cast.
3. Target: swarm6 step p50 down by ≥ 30 % in a matched A/B (`--ab=<flag>` with the change behind a simCoreFlag while
   measuring, or two arms on before/after commits, `--rounds=2`, the machine is noisy — report both arms).

## Check (all required)
- `npm run check:sim`: a pure performance change must keep the top-level sha256 equal to baselineSha256. If a change
  moves it, it changed behaviour — find out why; only keep it if the behaviour change is intended and re-record the
  golden in the same commit saying so.
- `node scripts/bench-sim-fight.mjs --scene=swarm6 --hash` twice: same hash both runs (determinism).
- Focused tests for any cache (invalidated on spawn/death/teleport).
- `npm run check:backend` once (takes the game lock itself — do not wrap): report world pace, worker stepP50 and
  workerShedSteps before (latest capture in .devshots/perf/) and after. Exit 2 = machine busy → rerun later.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit each fix by exact paths. Receipt: the profile table before/after and the A/B arms.
