# fh2-converge-render-probe-arms-delete: Probe arms, the camera shake husk and the ACES arm leave

- **Player gets:** Nothing changes. Dead probe branches in the draw path and the old shake residue stop costing a branch per draw and a reading minute per agent.
- **Feel / skill / environment:** n/a (backend). Impact still shows on the thing hit; the screen still never shakes for it.
- **Design call:** Converge packets D-R4, D-R5. Render writer: `renderer.js:20846-20852` camera:shake residue and the unused `createShakeAdmission` import (`:119`); KEEP `shakeAdmission.js` (the live camera gate). The sim half (the `camera:shake` event name) is `fh2-converge-camera-shake-event-delete`, a sim job that runs after this one. Also delete the order-comment at `renderer.js` "do not auto-enable until" (Grep that phrase; known near line 9582), and keep its behaviour. Then partsLibrary: `partsLibrary.js:219-221` and `:1955-1994` (move `liveSolidGlbCatalog` to `scripts/lib`; `LAST_SHIFT_PLACE_FILES` is LIVE, keep); `bodyHitRead.js:16-24` `bodyHitEnabled` and the `vfx.js` off arms; `bloom.js:492-499` ACES arm; `masslineReleaseArc.js:159-408` if no importer; `foundryVisualReservePlan.js:128`. Items covered by `fh2-engine-render-render-dead-delete` (submit lanes, old asteroid renderers, trail texture) are not repeated: skip what that job took.
- **Build:** 1. Grep each name and line at HEAD (the numbers are a snapshot). 2. Delete proven-dead items. 3. node --check each file.
- **Files:** `src/render/renderer.js`, `src/render/partsLibrary.js`, `src/render/bodyHitRead.js`, `src/render/vfx.js`, `src/render/bloom.js`, `src/render/masslineReleaseArc.js`, `src/runtime/foundryVisualReservePlan.js`. **Lane:** render
- **Deletes:** ~200 lines of dead render arms and the shake residue.
- **Done means on:** The flight scene renders as before.
- **Check:** node --check on each file; npm run -s check:sim (exact); `node scripts/engine/world-stills.mjs` still of one arena before and after (open both PNGs).
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-render-dead-delete
- **Wave:** 4
