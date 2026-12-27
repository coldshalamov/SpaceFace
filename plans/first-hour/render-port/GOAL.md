# Adventure performance · active assignment

Resume on `foundation/ember-perf` in this checkout. This file supersedes earlier sprint prompts, HANDOFF-EMBER.md and the 20-card queue. Preserve existing commits, tests and unfinished changes. Do not reset, replay the backlog, stop for review size or switch branches. The small model implements. Use **Claude Sonnet xhigh or zcode GLM 5.4 max** to review the measured proposal before a risky edit, after five ordinary packets, and the last candidate before integration. One independent reviewer at a time, no reviewer of the reviewer. No need to discover or benchmark models.

## First experiment

Get a measurable improvement in moving Adventure at 720p Balanced. Use the current branch as A, including its current art. Pin `$base = git rev-parse HEAD` before the first game edit. Keep this fixed. Ensure A and B differ only in the intended experiment. Leave the two old runtime changes separate from any recommendation to integrate. Your current goal is faster gameplay, not completing cards.

Run the two paired probes below on a free machine. Each runs the whole picture first and then isolates a group. If already run on the same revision, reuse the results. Use one game at a time. Each invocation replaces `gpu-bench.json`, so read its output before continuing.

```powershell
$base = git rev-parse HEAD
$scene = 'adv-helios-traffic-t800'
$env:WS_RESOLUTION = '720'
$env:WS_VIEWPORT = '1920x1080'
node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs gpu $scene --hide=actors
node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs gpu $scene --hide=particles
```

For each run subtract the hidden sample's `graphScene` median from its own control. Check total GPU time moved in the same direction across the three 80-frame windows. Ignore a zero hidden count, disjoint queries, software rendering or a changing draw list within an arm. Require a signal bigger than control variation. Hiding identifies a cost ceiling, never a shippable change. If the host defers, review the relevant code and prepare the direct test while waiting. Do not repeatedly launch.

## Follow the result

Take just the largest supported opportunity. Ask the reviewer to challenge the specific choice and check that the affected objects really participate. If the prerequisite fails, skip the edit. No other performance agent owns this branch.

**Actors dominate.** In `src/render/opaqueStateSort.js`, inspect the tick-800 opaque segments in `createOpaqueStateSort`. Check whether differently shaded near hulls are behind farther ones in submission order within the same renderOrder, wide-receiver class and shader program. Confirm the affected group contains real overlapping hulls, not only transparent draws or a single batch. If present, test ordering **contiguous whole material runs** by their nearest depth inside that group. Reuse the existing sorted list. Keep a run intact, keep the original order on equal depths and never increase program or material switches. Restrict the trial to ordinary depth-writing opaque hulls. Preserve all barriers, author order, sky, underlays, stencil, prepasses, transparent ordering and mixed instance variants. Keep the existing default intact outside the proven case. No new per-frame allocations. Test near/far, ties and barriers in `test/opaque-state-sort.test.mjs`. Do not weaken any existing assertion. Reject changed coplanar surfaces or flicker.

**Particles dominate.** Verify that stretched sparks are actually drawing and consuming meaningful coverage. The particles switch hides more than sparks. If sparks contribute materially, target only the spark geometry in `src/render/vfx/gpuParticlePool.js`. The fragment has zero intensity outside `abs(2*v-1) <= 0.14+0.86*u`. Keep the four vertices, indices and head. At the tail (`u=0`), narrow local Y to ±0.075 and set UV.y to local Y + 0.5. Keep the existing vertex and fragment equations and leave the ember, puff and streak geometries untouched. This trims transparent corners with a small margin. Confirm the geometry survives resizing. Add a support-bound test to `test/gpu-particle-spark-ember.test.mjs` and compare a live spark burst. A smaller polygon is not itself a speed win.

**Neither dominates or both edits are inapplicable.** Stop these hypotheses. Use one moving Adventure capture with `--frame-ledger` to distinguish draw, CPU preparation, UI and stalls. Give the reviewer the slowest actual stack and the two probe deltas. Request one concrete replacement with a named function, invariant and cheap check. Implement that one change. Do not return to generic micro-optimizations, broad port work or new tooling.

## Keep or reject

1. Run the involved test with the edited module using `npm test -- src/path.js test/name.test.mjs`. Re-run the frozen Helios comparison with no hiding. For CPU cost use `node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs time --only=$scene --resolution=720 --frames=60`. Compare a matched picture at play size. Keep the authored count, quality and controls.
2. Only when the affected cost falls beyond measurement noise, run `npm run flight -- $base --order=AB`. If promising, repeat with `--order=BA`. Compare the same settings and machine. The same Adventure p95 gap or hitch measure must improve outside normal variation in both orders. Require no material regression in p99, pace, input, startup, visuals or Swarm. The historical 66.54 ms p95 is a clue, not this run's baseline. The long-term target is 18 ms.
3. Keep useful work and tests. Reject a losing candidate by removing only your own unshipped experiment. Do not delete prior work for review size. After two failed independent experiments, get one senior diagnosis before further changes. Never churn indefinitely on the same approach.
4. Commit checked changes by exact path. Push only owned work to the candidate branch. Use `node scripts/engine/render-port/ci.mjs --ref=<pushed-SHA> --branch=foundation/ember-perf --focus`. Boot, gameplay parity and architecture are the core checks. Review wider failures against the same named cases on A. Fix new regressions. Older unrelated failures do not block progress. Never claim full CI is green unless it is.
5. Use direct review in the authorized senior model's terminal or `review.mjs` for Sonnet. Its limit is per page. Partial review remains partial. A direct independent review is valid without an automated marker. No direct master, Play or release pushes. Report the winning SHA, actual A/B numbers and unresolved limitations. Then repeat only against the next measured bottleneck.
