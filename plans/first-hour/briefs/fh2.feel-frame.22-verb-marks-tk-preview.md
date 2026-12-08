# fh2-feel-frame-22-verb-marks-tk-preview: Telekinesis marks and power previews share the mark batch

- **Player gets:** Holding a power key no longer costs dozens of draws; previews read the same.
- **Feel / skill / environment:** Feel: smooth with every verb up. Skill: not applicable. Environment: not applicable.
- **Design call:** uf.unified-frame R1-7: telekinesis makeBatch x2 and powerPreview per-ribbon meshes move onto verbMarks.js (about 93 draws with a power key held become a handful). The look must stay identical: the box edges are restyled first by fh2-feel-verbs-tk-box-spray-edges (which replaced the old frame-24), and this job moves that styled result onto verbMarks without changing a pixel.
- **Build:**
  1. Port the TK corner brackets and predicted path ribbons to the batch.
  2. Port powerPreview ribbons to the batch; delete the per-ribbon meshes.
- **Files:** src/render/verbMarks.js, src/render/telekinesisVfx.js, src/render/powerPreview.js, test/verb-marks.test.mjs. **Lane:** render.
- **Deletes:** TK makeBatch x2 and powerPreview per-ribbon meshes.
- **Done means on:** Always.
- **Check:** node --test test/verb-marks.test.mjs test/telekinesis-vfx.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 80 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-21-verb-marks-one-draw, fh2-feel-verbs-tk-box-spray-edges
- **Wave:** 4
