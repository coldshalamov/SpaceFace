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
- **Depends on:** fh2-engine-render-in-flight-build-queue-delete
- **Wave:** 2
