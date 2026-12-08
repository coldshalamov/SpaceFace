# fh2-feel-frame-21-verb-marks-one-draw: Sigil and pointer draw as one mark batch

- **Player gets:** Nothing looks different; crowded fights keep more frame time because the pointer and circle stop costing several draws.
- **Feel / skill / environment:** Feel: the instrument is free. Skill: not applicable. Environment: not applicable.
- **Design call:** uf.unified-frame R1-6: src/render/verbMarks.js owns one instanced quad batch for sigil layers and the pointer (about 7 draws become 2). The sigil keeps its SDF shader; targetReticle feeds instances. Pointer particles never enter gpuParticlePool (the pointer freeze returns if they do before the pool clock work).
- **Build:**
  1. Create verbMarks.js with a pooled instance buffer and the shared material.
  2. Move the sigil layers and the reticle onto it; delete the four sigil drawables and the cloned material.
  3. The draw-census test shows the drop.
- **Files:** src/render/verbMarks.js, src/render/selectionSigil.js, src/render/targetReticle.js, test/verb-marks.test.mjs. **Lane:** render.
- **Deletes:** The sigil four drawables and cloned material; the reticle Points as a separate draw.
- **Done means on:** Always.
- **Check:** node --test test/verb-marks.test.mjs test/selection-circle-follows-frame.test.mjs test/selection-sigil-reach.test.mjs through own-tree; still via node scripts/capture-selection-sigil.mjs (identical look). Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 90 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-20-pointer-ray-render-adopt, fh2-feel-frame-15-rope-prompt-in-sigil
- **Wave:** 4
