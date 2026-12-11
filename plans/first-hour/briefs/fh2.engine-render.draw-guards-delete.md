# fh2-engine-render-draw-guards-delete: The "may I draw this" guards around every draw are gone

- **Player gets:** A little frame time back every frame and nothing blinking out on a late-ready body.
- **Feel / skill / environment:** Feel: steadier frames. Skill: none. Environment: none.
- **Design call:**
- Absorbs `render-frame.draw-guards-delete`. After residency is complete before the veil drops, per-draw wrappers prove nothing. Delete `installUnreadyDrawGuard` (`bloom.js` about 1780, installed about 2260, armed with `disarmOnSettle`), the `renderBufferDirect` patches, and `leanDrawProof.js`'s guard.
- Keep the per-draw attribution of shader links that the hitch classifier needs: `renderer.js` perf-counter wrapper (only installed when counters are requested) stays; a shader link in flight increments `drawMisses.lateCompile` instead.
- Also deletes `PASSES_LEAN_DEFAULT` and `SF_LEAN_PASSES` (moved here from lean-gates-delete-render) together with the draw guards, in `leanDrawProof.js`.
- **Build:**
1. Delete the guard install and its helpers in `bloom.js`; keep `bloom.js` composite untouched (the post job owns that).
2. Delete the unready-draw hunks in `renderer.js` (find by `git grep -n "unready\|Unready" -- src/render/renderer.js`).
3. Re-point `test/lean-passes-*` tests to the counter.
- **Files:** src/render/bloom.js, src/render/renderer.js, src/render/leanDrawProof.js, src/render/startupGpuResidency.js, test/lean-passes-proof.test.mjs, test/lean-passes-residency.test.mjs. **Lane:** render
- **Deletes:** installUnreadyDrawGuard, renderBufferDirect patches, the proof guard.
- **Done means on:** No flag; the guard was the fallback.
- **Check:** `node --test test/lean-passes-proof.test.mjs test/lean-passes-residency.test.mjs`.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-in-flight-build-queue-delete, fh2-engine-boot-save-input-09-programs-one-compile-gate, fh2-perf-program-table-gate, fh2-perf-frame-bench
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Do not land before the program table feeds the loader: installUnreadyDrawGuard (bloom.js:1775) is the only thing turning a missing program into a skipped draw instead of a 100-460 ms driver link. Decide drawn-or-not at spawn (bodyDrawn(id) from in-flight-build-queue-delete), not at draw time. Land only after one played 10-minute session per door shows drawMisses.lateCompile = 0 and popIn = 0.
- **Depends on:** fh2-engine-render-in-flight-build-queue-delete, fh2-engine-boot-save-input-09-programs-one-compile-gate, fh2-perf-program-table-gate, fh2-perf-frame-bench

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=foundry-r12-t700 at medium; read-proof drawMisses`
- Before number (source): Draw ms before, once; lateCompile and popIn from a played session.
- Target: Draw ms down at most about 1 ms; lateCompile = 0 and popIn = 0 or the job does not land.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 80 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.

2026-12-11: Skipped by CX-codex-manager-render: the required played sessions are excluded by the manager packet.
