# fh2-engine-render-zero-presented-hidden: A body once shown is never hidden again

- **Player gets:** No body blinks out and back in during a fight, including when a new tier arrives.
- **Feel / skill / environment:** Feel: the world is continuous. Skill: none. Environment: none.
- **Design call:**
- Absorbs `overhaul-late.vanish-presented-hidden` and `codex.zero-presented-hidden`: gate presented-hidden-again at zero; the only legal hide is a deliberate one (death, cloak, off-screen cull).
- After the residency fold the hide paths are few: remove the `entityMeshVisibility.js` holds and the stand-in swap hides.
- Single-writer note: `frameTruth.js` was created by `load-step-hooks`; this job only adds the hidden-after-shown counter beside `drawMisses` and is the sole other writer.
- **Build:**
1. Delete the hold logic in `entityMeshVisibility.js`; keep only the deliberate-hide API.
2. Add `drawMisses.hiddenAgain` counter and a test that fails if a drawn body is hidden for any other reason (synthetic trace over the frame record).
- **Files:** src/render/entityMeshVisibility.js, src/render/renderer.js, src/core/frameTruth.js, test/zero-presented-hidden.test.mjs (new). **Lane:** render
- **Deletes:** Hold paths in entityMeshVisibility.js.
- **Done means on:** Always.
- **Check:** `node --test test/zero-presented-hidden.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-residency-fold, fh2-engine-render-load-step-hooks
- **Wave:** 3
