# Again starts the next run, every time

**Player gets.** After a Swarm run, Again drops the pilot straight back into the Foundry and the ship flies. Today it
fails: the new run never starts and the ship cannot move.

**Evidence** (director boot, 12-13 13:00, player bundle built from the tree at `c79e79ceab5`, hardware D3D11 Electron,
`.devshots/director-boot/probe.log`, stills in `.devshots/play-route/director-1213b/`): Swarm launched (54 s cold),
flew, paused and retired fine; Again lifted its veil in 1,075 ms but `SWARM_AGAIN_THRUST` read speed 0 → 0, canvas
change 1.7%, and the console logged `[SpaceFace] new game startup failed GameStartReadinessError: mobile opening
submission plan is incomplete` (thrown at `src/render/pipelineReadiness.js:735`). Codex's AST-X2 warm run at
`564e4ffe7b2` passed Again (1,039 ms, thrust ok), so a commit since then broke it. Render-side candidates landed since:
`fc674310aed` (crowd draw: carriers hidden until admission, generation reuse), `4ba8b6318f9`..`5b59a475d2b` (Foundry
crane trolley, hoist house and billet melt drawn through renderer.js and foundrySet.js), `9baf4365aea`/`63e225065c0`
(Induction Crucible model and its prewarm in precompile.js), `f2f154037b1`..`913313a725b` (bolt streaks and hostile
plume warmth).

**Design call** (director): the opening plan must be complete for the second run exactly as for the first. Whatever
the second run's opening scene holds that the plan did not cover (a carrier, a crane part, a crucible, a warm plume
variant) is admitted by the same readiness owner before the reveal; never relax the completeness check and never add a
second path or retry loop around it.

First: make the thrown error carry its reason (`render.openingPlanCaptureFailure` / the `why` the sibling throw at
line 509 already formats), then rebuild and boot once with `--route-only --swarm-again-only` to read it. Fix that cause.

**Acceptance.** `node scripts/build-bundle.mjs`, then `SPACEFACE_EVIDENCE_HARDWARE_GPU=1 node scripts/fleet/game-lock.mjs
run -- node scripts/probe-player-build.mjs --electron --route-only --swarm-again-only --again-cycles=3
--label=again-starts`: every Again cycle flies (thrust rises) with no console error. At most four boots, all inside
game-lock. A focused node test that drives a second opening through the live readiness owner and asserts the plan is
complete.

**Rules.** Root AGENTS.md. Codex is editing src/runtime/*, src/data/featureFlags.js, src/combat/attachments.js,
src/systems/tetherGameplay.js and the other files in its W4 packet: do not edit them. renderer.js and foundrySet.js may
carry uncommitted edits: `git status --porcelain -- <f>` first and own-commit begin before editing a dirty file.

**Check** the acceptance boot · tier 3 · seat Opus

**Files:** src/render/pipelineReadiness.js, src/render/renderer.js, src/render/flightCook.js, src/render/instanceLayer/instanceLayer.js, src/render/precompile.js, src/render/arenaSets/foundrySet.js
