# fh2-engine-render-lean-gates-delete-render: The render lean switches are deleted: one profile

- **Player gets:** No visible change; the renderer has one profile and no environment override can put the game on a different path.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Global plan R2: absorbs "the five lean gates into one profile". At HEAD (checked with `git grep "_LEAN_DEFAULT =" HEAD`): TRANSPORT, PASSES, EFFECTS and PRESENTATION are already `true`; only BODIES is `false` (deleted in `fh2-engine-render-instance-flip-delete`). So the C and E tracks are delete jobs, not switch-ons. Advisor call 3: switch deletes wait until the 08:00 play keeps each flip; this job lands only after it.
- Constants and overrides only: delete the `EFFECTS_LEAN_DEFAULT` constant (`vfx/gpuParticlePool.js` 58), the `SF_LEAN_PASSES` and `SF_RENDER_PATH` env reads and `runtime/renderPath.js` `leanEnabled`; the lean arm stays as the body. Every non-lean arm and CPU integrator deletion in `vfx.js` moves to `fh2-engine-render-vfx-cpu-integrators-delete` (no two jobs edit the same vfx.js lines). `leanDrawProof.js` and `PASSES_LEAN_DEFAULT` are deleted by `fh2-engine-render-draw-guards-delete`, not here.
- Quarks and the volume-smoke fallback are not touched here (the particle jobs own them).
- **Build:**
1. Remove each constant and its override read; keep the lean arm as the body.
2. Check with `git grep` that no caller still reads a deleted constant.
3. Rewrite tests that pinned the switch with the new rule in the message.
- **Files:** src/render/vfx/gpuParticlePool.js, src/runtime/renderPath.js, test/lean-effects-pool.test.mjs. **Lane:** render
- **Deletes:** EFFECTS_LEAN_DEFAULT, SF_LEAN_PASSES and SF_RENDER_PATH reads, `leanEnabled`.
- **Done means on:** Already on; this deletes the switch. Lands only after the 08:00 play keeps each flip.
- **Check:** `node --test test/lean-effects-pool.test.mjs test/no-new-off-switches.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 2

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
