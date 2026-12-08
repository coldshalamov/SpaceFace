# fh2-feel-frame-09-delete-gyre-camera-branch: The Gyre Snare camera branch is deleted

- **Player gets:** Nothing visible; no hidden second composition runs when a Gyre is live.
- **Feel / skill / environment:** Feel: no lurching frame around a Gyre clump. Skill: none. Environment: the clump is framed by the same fit as everything else (a Line to the mouth).
- **Design call:** The telekinesis brief orders the Gyre Snare removed; the camera side (about 58 lines in camera.js: state.gyreSnare composition and _contextMinZoom branch near the "Gyre SNARE owns the frame" comments) goes now, and it runs BEFORE 08a because camera.js still calls resolveChaseComposition from the Gyre branch (near line 1284, the gyreComp call) and from the gyreActiveNow guard (near line 1143): deleting those first lets 08a delete the function with no live caller. The Gyre Snare system stays registered until the Gyre delete step in plans/first-hour/briefs/tk.telekinesis.md, which also owns the other readers of state.gyreSnare (src/audio/fieldAudio.js, src/data/arsenalPresentation.js, src/data/powerPreview.js and the input action); this job removes only the camera reads.
- **Build:**
  1. Delete the gyreActiveNow guard (near 1143), the gyreComp resolveChaseComposition call and its branch (near 1284), and every other state.gyreSnare read in src/render/camera.js, including the _contextMinZoom branch; git grep gyre in src/render/camera.js must show zero reads. The ordinary composition call at 1143 stays for 08a.
  2. Update gyre-camera-composition test: delete it if it pins only the branch.
- **Files:** src/render/camera.js, test/arsenal-presentation-surfaces.test.mjs (only if it pins the camera branch). **Lane:** render.
- **Deletes:** Gyre Snare camera composition in camera.js.
- **Done means on:** Always.
- **Check:** node --test test/cx-019-camera-framing.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 60 minutes. **Seat:** deepseek.
- **Depends on:** fh2-feel-frame-07-group-fit-into-framing
- **Wave:** 3
