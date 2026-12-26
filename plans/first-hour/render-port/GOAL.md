# SpaceFace two-day performance sprint

You lead implementation. Make both Swarm and Adventure start sooner, respond immediately and hold a smooth 60 Hz at full authored quality. Preserve simulation, saves, art, effects, cameras, HUD, device support and recovery. Keep the pointer under the hand. No trading away resolution, actors, LOD, effects, simulation rate or frames. Execute the work now.

## Start once

Read the root and relevant local AGENTS files. Use the intended playable checkout with this kit. From GitHub use `foundation/repair-26` or a current descendant. Run `node scripts/engine/render-port/queue.mjs --start`. This pins the committed starting SHA, runs the small CPU and loading checks, measures one handoff and prints A0. Keep the SHA as BASE in the first commit body. Keep a separate last passing SHA as you go. Resume with `--job=A0` or the next unfinished ID. No repeated bootstrap.

Read one job at a time with `node scripts/engine/render-port/queue.mjs --job=A1` and use [CHECKS](CHECKS.md) for exact commands. `--list` shows all 20 jobs. Start with the dependency delaying the next correct picture in each mode. Do not wait for a graphics port to fix slow simulation or presentation.

## Work in parallel

- **Day 1, lead** · A0 and the A6 baseline immediately. Own integration, shared boundaries, inputs and boot. Give independent builders disjoint paths and one passing example each. Keep one local game through game-lock. Use GitHub for wide checks while coding. No extra paid launches.
- **CPU** · A1 publication and A2 hot loops in parallel. Prepare the A3 equivalence fixture now. Compare serial and persistent workers once inputs are stable. A4 removes main-thread preparation and submission waste. Test A5 only for remaining contention.
- **Graphics and loading** · Reuse R0 when unchanged. R1–R2 replay one real frame. R3–R5 and C0 can proceed independently once inputs are fixed. Compare the same workload at R6 before broad conversion. Coordinate shared draw code with A4.
- **Day 2** · Finish winning CPU work, C0 and A6. Expand a competitive renderer through R7–R9. If WebGPU loses, keep portable wins on WebGL and spend the remaining time on the measured bottleneck. Reserve the last quarter for A6, R10 and R11.

## Maintain speed

Start with 2–4 related edits per check. After two clean batches try six. When red, rerun the named test, split the batch in half and narrow to one change until green. Use `--since` for committed regressions. Keep authority, input, synchronization, save and device changes individually testable. Add a direct test for new behavior. Share expensive comparisons across the batch.

Commit checked work by exact path with job ID, scope, result and next gap. Push only isolated owned changes. Never publish mixed HEAD, Play or releases. Resume from the commit messages. No new report files. Remove superseded code. If blocked, advance an independent job.

Return checked commits, active path and fallback, matched results for both modes, input and visual findings, remaining gaps and exactly where to resume. Distinguish an optimization win from a complete port. Never promise a performance result the measurements did not establish.
