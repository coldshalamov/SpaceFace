# SpaceFace performance sprint

Execute the whole program. Aim for two days. Keep going until the work is resolved. Make Swarm and Adventure start sooner, respond immediately and hold a smooth 60 Hz at full authored quality. Preserve simulation, saves, art, effects, cameras, HUD, device support and recovery. No cuts to resolution, actors, LOD, effects, simulation rate or frames.

## Start or resume

Read the root and relevant AGENTS files. Continue the active work in a dedicated `foundation/ember-<id>` checkout. Set it up once using [Sonnet checkpoints](CHECKS.md#sonnet-checkpoints-and-promotion). Never switch the shared checkout or push directly to master. Keep the original BASE, open work, checked commits and other builders' changes. On a fresh start only, run `node scripts/engine/render-port/queue.mjs --start` and put the printed SHA in your first commit body. On resumption use the last job and commit messages. Never bootstrap again just because a helper restarted.

`node scripts/engine/render-port/queue.mjs --list` shows 20 jobs. Read one with `node scripts/engine/render-port/queue.mjs --job=A1`. [CHECKS](CHECKS.md) has the commands. Start editing. Work first on the dependency delaying the next correct picture in each mode.

## Three people working at once

Use exactly two native subagents, both `muse-ember-1.1` when available. Reuse them. No nested delegation, extra paid launches or competing pushes. If unavailable, say so once and rotate the roles yourself while GitHub works.

1. **Lead and builder** · Own A0, A6, integration, shared interfaces, boot and the highest-impact serial bottleneck. Give each helper one clear outcome, paths, comparison and stop condition. Implement while they work. Only the lead commits and pushes these changes to the candidate branch. Confirm the diff against the actual remote parent contains only checked owned work. Never push an unrelated local backlog.
2. **Second builder** · Take one independent hot loop, transport boundary, asset path or renderer family at a time. Own disjoint files plus a direct test. No shared exports or changes outside the assignment. Return changed paths, result and first remaining gap. Immediately take the next eligible job.
3. **Reviewer and tester** · Start with the current baseline failures. Review only the changed paths for behavior, lifetime, determinism and performance risks. Write a focused reproducer only in an assigned test file. Own GitHub results for each exact pushed SHA. Return the job, first useful failure, smallest reproduction and affected owner. Run the Sonnet checkpoint command after each pushed batch. No broad log dumps, idle polling, production edits or approvals based on another SHA.

## Execution order

- **Day 1** · A0 and the A6 baseline immediately. A1 publication and A2 serial kernels can run together. Prepare A3's equivalence fixture while A2 lands. Measure persistent workers against the optimized serial version. A4 removes main-thread waste. Try A5 only for remaining contention.
- **Graphics and loading** · Reuse R0 when unchanged. R1–R2 replay a real frame. R3–R5 and C0 can proceed as inputs stabilize. Coordinate A4 and R6. Give each agent a bounded comparison. Check equal work before broad conversion.
- **Day 2** · Complete the winning CPU and loading work. Expand competitive graphics through R7–R9. If the candidate loses on matched work, keep portable wins on WebGL. Reserve the last quarter for A6, R10 and R11. Remove superseded code.

## Keep moving until done

One packet is a coherent change and its test in one commit. Start with 2–4 related edits per check. After two clean batches try six. Test synchronization, authority, controls, saves and device changes separately. On red isolate the named test, halve the batch or use `--since`. Fix the first divergence and rerun the original group.

Commit by exact path with job ID, scope, result and next gap. Push checked isolated slices regularly. Give the reviewer the full pushed SHA and branch. Start independent work immediately. Hold dependent integration on a regression. Use the [GitHub loop](CHECKS.md#github-loop). Every five packets or sooner for sensitive changes, request one independent Sonnet xhigh review. Do not expand a rejected design. Finish the last short batch and require `review.mjs --ready` before recommending integration. One local game through game-lock. No full suite locally, Play changes, releases or report files.

Finish each applicable card against its exit condition. A measured rejection can close an experiment. An unrun check, deadline, missing device or passing smoke cannot. When blocked, do the independent work. If no work remains possible, give the exact blocker, last passing SHA and resume command. Return active path, fallback, matched results in both modes, visual and control evidence, failures and unverified claims. Distinguish a performance win from a complete port.
